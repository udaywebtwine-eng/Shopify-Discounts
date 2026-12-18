import { useLoaderData, redirect } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  getShopTimezone,
  getTimezoneAbbr,
  dateToShopISO,
  formatDateInShopTimezone,
  formatTimeInShopTimezone,
  computeOfferStatus,
  setShopTimezoneCache,
} from "../utils/timezone";
import { ensureMasterDiscounts } from "../utils/masterDiscount.server";
import {
  getProductDiscountConfiguration,
  syncAllActiveProductDiscountOffersToShopMetafield,
} from "../utils/productDiscountMetafields.server";
import {
  getActiveProductDiscountConflicts,
  checkProductDiscountConflicts,
  validateAndPrepareOfferActivation,
} from "../utils/productConflicts.server";
import ProductDiscountForm from "./components/offers-form/ProductDiscountForm";

export const loader = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const cleanShop = shop.replace(".myshopify.com", "");
  const numericId = params.id;

  const offer = await prisma.offer.findFirst({
    where: {
      numericId,
      type: "PRODUCT_DISCOUNT",
      OR: [{ shop }, { shop: cleanShop }, { shop: `${cleanShop}.myshopify.com` }],
    },
  });

  if (!offer) {
    throw new Response("Product Discount offer not found", { status: 404 });
  }

  const shopTimezone = await getShopTimezone(admin, shop);
  if (shop && shopTimezone) {
    setShopTimezoneCache(shop, shopTimezone);
  }
  const timezoneAbbr = getTimezoneAbbr(shopTimezone);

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
    console.warn("[ProductDiscountEdit:Loader] Failed to fetch currency:", err);
  }

  const cfg = getProductDiscountConfiguration(offer);
  const startDateStr = formatDateInShopTimezone(offer.startsAt, shopTimezone);
  const startTimeStr = formatTimeInShopTimezone(offer.startsAt, shopTimezone, "00:00:00");
  const endDateStr = offer.endsAt ? formatDateInShopTimezone(offer.endsAt, shopTimezone) : startDateStr;
  const endTimeStr = offer.endsAt ? formatTimeInShopTimezone(offer.endsAt, shopTimezone, "23:59:59") : "23:59:59";

  const conflictData = await getActiveProductDiscountConflicts({
    shop,
    excludeNumericId: numericId,
  });

  return {
    offer: {
      id: offer.id,
      numericId: offer.numericId,
      title: offer.title,
      status: offer.status,
      combinesWithOrder: Boolean(offer.combinesWithOrder),
      combinesWithProduct: Boolean(offer.combinesWithProduct),
      combinesWithShipping: Boolean(offer.combinesWithShipping),
      discountType: cfg.discountType || "PERCENTAGE",
      discountValue: String(cfg.discountValue ?? offer.percentage ?? 0),
      applyTo: cfg.applyTo || "ALL",
      products: Array.isArray(cfg.products) ? cfg.products : [],
      collections: Array.isArray(cfg.collections) ? cfg.collections : [],
      excludedProductIds: Array.isArray(cfg.excludedProductIds) ? cfg.excludedProductIds : [],
      showAnnouncementBar: cfg.showAnnouncementBar !== false,
      announcementText: cfg.announcementText || "",
      announcementPages: cfg.announcementPages || "ALL",
      startsAtDate: startDateStr,
      startsAtTime: startTimeStr,
      hasEndDate: Boolean(offer.endsAt),
      endsAtDate: endDateStr,
      endsAtTime: endTimeStr,
    },
    shopTimezone,
    timezoneAbbr,
    shopCurrency,
    shopDomain: shop,
    widgetSettings,
    conflictData,
  };
};

export const action = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const cleanShop = shop.replace(".myshopify.com", "");
  const numericId = params.id;
  const formData = await request.formData();
  const intent = formData.get("intent");

  const existing = await prisma.offer.findFirst({
    where: {
      numericId,
      type: "PRODUCT_DISCOUNT",
      OR: [{ shop }, { shop: cleanShop }, { shop: `${cleanShop}.myshopify.com` }],
    },
  });

  if (!existing) {
    return { error: "Offer not found." };
  }

  if (intent === "delete") {
    await prisma.offer.delete({ where: { id: existing.id } });
    const syncResult = await syncAllActiveProductDiscountOffersToShopMetafield(admin);
    if (syncResult && syncResult.success === false) {
      return {
        error: syncResult.error || "Offer deleted, but failed to sync rules to Shopify. Please run Sync Discounts in Settings.",
      };
    }
    return redirect("/app/offers");
  }

  if (intent === "toggleStatus") {
    const nextStatus = existing.status === "ACTIVE" ? "DEACTIVATED" : "ACTIVE";
    let updateData = { status: nextStatus };
    if (nextStatus === "ACTIVE") {
      const check = await validateAndPrepareOfferActivation({ shop, admin, offer: existing });
      if (!check.ok) {
        return { error: check.error };
      }
      updateData = check.updateData;
    }
    await prisma.offer.update({
      where: { id: existing.id },
      data: updateData,
    });
    const syncResult = await syncAllActiveProductDiscountOffersToShopMetafield(admin);
    if (syncResult && syncResult.success === false) {
      await prisma.offer.update({
        where: { id: existing.id },
        data: { status: existing.status, startsAt: existing.startsAt },
      }).catch(() => { });
      return {
        error: syncResult.error || "Failed to sync Product Discount status to Shopify. Please try again.",
      };
    }
    return { success: true, toggledStatus: nextStatus };
  }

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

  const combinesWithOrder = existing.combinesWithOrder;
  const combinesWithProduct = existing.combinesWithProduct;
  const combinesWithShipping = existing.combinesWithShipping;

  if (!title) return { error: "Please enter an offer title." };
  if (discountValue <= 0) return { error: "Discount value must be greater than 0." };
  if (applyTo === "PRODUCTS" && products.length === 0) {
    return { error: "Please select at least 1 product." };
  }
  if (applyTo === "COLLECTIONS" && collections.length === 0) {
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
        excludeNumericId: numericId,
      });
      if (conflictCheck.hasConflict) {
        return { error: conflictCheck.error };
      }
    }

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

    await prisma.offer.update({
      where: { id: existing.id },
      data: {
        title,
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
      return {
        error: syncResult.error || "Failed to sync Product Discount rules to Shopify. Please try again.",
      };
    }
    await ensureMasterDiscounts(admin).catch(() => { });

    return { success: true };
  } catch (err) {
    console.error("[ProductDiscountEdit:Action] Error:", err);
    return { error: `Failed to update offer: ${err.message}` };
  }
};

export default function ProductDiscountEdit() {
  const { offer, shopTimezone, timezoneAbbr, shopCurrency, shopDomain, widgetSettings, conflictData } = useLoaderData();

  return (
    <ProductDiscountForm
      mode="edit"
      offer={offer}
      shopTimezone={shopTimezone}
      timezoneAbbr={timezoneAbbr}
      shopCurrency={shopCurrency}
      shopDomain={shopDomain}
      widgetSettings={widgetSettings}
      conflictData={conflictData}
    />
  );
}
