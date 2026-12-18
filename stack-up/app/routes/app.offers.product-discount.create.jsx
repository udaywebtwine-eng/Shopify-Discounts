import { useLoaderData, redirect } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  getShopTimezone,
  getShopCurrentTime,
  getTimezoneAbbr,
  dateToShopISO,
  computeOfferStatus,
  setShopTimezoneCache,
} from "../utils/timezone";
import { ensureMasterDiscounts } from "../utils/masterDiscount.server";
import { syncAllActiveProductDiscountOffersToShopMetafield } from "../utils/productDiscountMetafields.server";
import {
  getActiveProductDiscountConflicts,
  checkProductDiscountConflicts,
} from "../utils/productConflicts.server";
import ProductDiscountForm from "./components/offers-form/ProductDiscountForm";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const cleanShop = shop.replace(".myshopify.com", "");

  let masterStatus = null;
  try {
    masterStatus = await ensureMasterDiscounts(admin);
  } catch (err) {
    console.warn("[ProductDiscountCreate:Loader] Could not verify master discounts:", err);
  }

  const shopTimezone = await getShopTimezone(admin, shop);
  if (shop && shopTimezone) {
    setShopTimezoneCache(shop, shopTimezone);
  }
  const timezoneAbbr = getTimezoneAbbr(shopTimezone);
  const currentTime = getShopCurrentTime(shopTimezone);

  let shopCurrency = "USD";
  let widgetSettings = null;
  try {
    const res = await admin.graphql(
      `#graphql
      query GetCurrency {
        shop {
          currencyCode
          widgetSettings: metafield(namespace: "stack_up", key: "product_discount_widget_settings") {
            value
          }
        }
      }`
    );
    const json = await res.json();
    shopCurrency = json.data?.shop?.currencyCode || "USD";
    const rawSettings = json.data?.shop?.widgetSettings?.value;
    if (rawSettings) {
      try {
        widgetSettings = JSON.parse(rawSettings);
      } catch {
        widgetSettings = null;
      }
    }
  } catch (err) {
    console.warn("[ProductDiscountCreate:Loader] Failed to fetch currency:", err);
  }

  const count = await prisma.offer.count({
    where: {
      type: "PRODUCT_DISCOUNT",
      OR: [{ shop }, { shop: cleanShop }, { shop: `${cleanShop}.myshopify.com` }],
    },
  });

  const conflictData = await getActiveProductDiscountConflicts({ shop });

  return {
    shopTimezone,
    timezoneAbbr,
    currentTime,
    shopCurrency,
    shopDomain: shop,
    widgetSettings,
    nextOfferNumber: count + 1,
    isFunctionDeployed: Boolean(masterStatus?.productDiscountMaster),
    conflictData,
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const formData = await request.formData();

  const title = (formData.get("title") || "").trim();
  const discountType = formData.get("discountType") === "FIXED" ? "FIXED" : "PERCENTAGE";
  const rawVal = parseFloat(formData.get("discountValue") || "0");
  const discountValue =
    discountType === "PERCENTAGE"
      ? Math.min(100, Math.max(0, Number.isFinite(rawVal) ? rawVal : 0))
      : Math.max(0, Number.isFinite(rawVal) ? rawVal : 0);

  const applyTo = ["ALL", "COLLECTIONS", "PRODUCTS"].includes(formData.get("applyTo"))
    ? formData.get("applyTo")
    : "ALL";

  let products = [];
  let collections = [];
  let excludedProductIds = [];
  try {
    products = JSON.parse(formData.get("products") || "[]");
  } catch {
    products = [];
  }
  try {
    collections = JSON.parse(formData.get("collections") || "[]");
  } catch {
    collections = [];
  }
  try {
    excludedProductIds = JSON.parse(formData.get("excludedProductIds") || "[]");
  } catch {
    excludedProductIds = [];
  }

  const startsAtDate = (formData.get("startsAtDate") || "").trim();
  const startsAtTime = (formData.get("startsAtTime") || "00:00:00").trim();
  const hasEndDate = formData.get("hasEndDate") === "true";
  const endsAtDate = hasEndDate ? (formData.get("endsAtDate") || "").trim() : null;
  const endsAtTime = hasEndDate ? (formData.get("endsAtTime") || "23:59:59").trim() : null;

  const showAnnouncementBar = formData.get("showAnnouncementBar") !== "false";
  const announcementText = (formData.get("announcementText") || "").trim();
  const announcementPages = formData.get("announcementPages") === "TARGET" ? "TARGET" : "ALL";

  const combinesWithOrder = true;
  const combinesWithProduct = false;
  const combinesWithShipping = true;

  if (!title) return { error: "Please enter an offer title." };
  if (discountValue <= 0) {
    return {
      error:
        discountType === "PERCENTAGE"
          ? "Percentage must be between 1 and 100."
          : "Fixed discount amount must be greater than 0.",
    };
  }
  if (applyTo === "PRODUCTS" && (!Array.isArray(products) || products.length === 0)) {
    return { error: "Please select at least 1 product." };
  }
  if (applyTo === "COLLECTIONS" && (!Array.isArray(collections) || collections.length === 0)) {
    return { error: "Please select at least 1 collection." };
  }
  if (!startsAtDate) return { error: "Please select a start date." };
  if (hasEndDate && !endsAtDate) return { error: "Please select an end date." };
  if (hasEndDate && endsAtDate && startsAtDate) {
    if (endsAtDate < startsAtDate) return { error: "End date must be on or after start date." };
    if (endsAtDate === startsAtDate && endsAtTime <= startsAtTime) {
      return { error: "End time must be after start time on the same day." };
    }
  }

  try {
    const shopTimezone = await getShopTimezone(admin, shop);
    const effectiveStartsAt = new Date(dateToShopISO(startsAtDate, startsAtTime, shopTimezone));
    const effectiveEndsAt =
      hasEndDate && endsAtDate
        ? new Date(dateToShopISO(endsAtDate, endsAtTime, shopTimezone))
        : null;

    const status = computeOfferStatus({
      startsAt: effectiveStartsAt,
      endsAt: effectiveEndsAt,
      status: formData.get("status") === "DEACTIVATED" ? "DEACTIVATED" : "ACTIVE",
    });

    if (status !== "DEACTIVATED") {
      const conflictCheck = await checkProductDiscountConflicts({
        shop,
        admin,
        applyTo,
        products,
        collections,
        excludedProductIds,
      });
      if (conflictCheck.hasConflict) {
        return { error: conflictCheck.error };
      }
    }

    const numericId = String(Date.now());
    const discountId = `stackup://product-discount/${numericId}`;

    const configuration = {
      discountType,
      discountValue,
      applyTo,
      products,
      collections,
      excludedProductIds,
      showAnnouncementBar,
      announcementText,
      announcementPages,
    };

    const createdOffer = await prisma.offer.create({
      data: {
        shop,
        discountId,
        numericId,
        title,
        type: "PRODUCT_DISCOUNT",
        percentage: discountType === "PERCENTAGE" ? discountValue : 0,
        status,
        combinesWithOrder,
        combinesWithProduct,
        combinesWithShipping,
        startsAt: effectiveStartsAt,
        endsAt: effectiveEndsAt,
        configuration: JSON.stringify(configuration),
      },
    });

    const syncResult = await syncAllActiveProductDiscountOffersToShopMetafield(admin);
    if (syncResult && syncResult.success === false) {
      await prisma.offer.delete({ where: { id: createdOffer.id } }).catch(() => { });
      return {
        error: syncResult.error || "Failed to sync Product Discount rules to Shopify. Please try again.",
      };
    }
    await ensureMasterDiscounts(admin).catch(() => { });

    return redirect("/app/offers");
  } catch (err) {
    console.error("[ProductDiscountCreate:Action] Error:", err);
    return { error: `Failed to create Product Discount offer: ${err.message}` };
  }
};

export default function ProductDiscountCreate() {
  const {
    shopTimezone,
    timezoneAbbr,
    shopCurrency,
    shopDomain,
    widgetSettings,
    nextOfferNumber,
    isFunctionDeployed,
    conflictData,
  } = useLoaderData();

  return (
    <ProductDiscountForm
      mode="create"
      shopTimezone={shopTimezone}
      timezoneAbbr={timezoneAbbr}
      shopCurrency={shopCurrency}
      shopDomain={shopDomain}
      widgetSettings={widgetSettings}
      nextOfferNumber={nextOfferNumber}
      isFunctionDeployed={isFunctionDeployed}
      conflictData={conflictData}
    />
  );
}
