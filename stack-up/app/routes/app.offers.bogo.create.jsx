import { useLoaderData, redirect } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  getShopTimezone,
  getShopCurrentTime,
  getTimezoneAbbr,
  dateToShopISO,
  setShopTimezoneCache,
} from "../utils/timezone";
import { ensureMasterDiscounts } from "../utils/masterDiscount.server";
import { syncAllActiveBogoOffersToShopMetafield } from "../utils/bogoMetafields.server";
import { getActiveMainProductsMap, checkMainProductConflicts } from "../utils/productConflicts.server";
import BogoForm from "./components/offers-form/BogoForm";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";

  // Ensure BOGO Master Discount exists in Shopify Admin
  try {
    await ensureMasterDiscounts(admin);
  } catch (err) {
    console.warn("[BogoCreate:Loader] Could not verify master discounts:", err);
  }

  const shopTimezone = await getShopTimezone(admin, shop);
  if (shop && shopTimezone) {
    setShopTimezoneCache(shop, shopTimezone);
  }
  const timezoneAbbr = getTimezoneAbbr(shopTimezone);
  const currentTime = getShopCurrentTime(shopTimezone);

  // Load widget settings & shop currency
  let widgetSettings = null;
  let shopCurrency = "";
  try {
    const res = await admin.graphql(
      `#graphql
      query GetBogoWidgetSettings {
        shop {
          currencyCode
          metafield(namespace: "stack_up", key: "bogo_widget_settings") {
            value
          }
        }
      }`
    );
    const json = await res.json();
    shopCurrency = json.data?.shop?.currencyCode || "";
    const rawVal = json.data?.shop?.metafield?.value;
    if (rawVal) {
      widgetSettings = JSON.parse(rawVal);
    }
  } catch (err) {
    console.warn("Could not load bogo_widget_settings:", err);
  }

  // Products already used in active BOGO offers
  const usedMainMap = await getActiveMainProductsMap({ shop, offerType: "BOGO" });
  const usedMainProducts = Array.from(usedMainMap.entries()).map(([numericId, info]) => ({
    numericId,
    offerTitle: info.offerTitle,
    offerType: info.offerType,
    offerNumericId: info.numericId,
    editUrl: `/app/offers/bogo/edit/${info.numericId}`,
  }));

  // Fetch count of existing BOGO offers for auto-titling
  const bogoCount = await prisma.offer.count({
    where: { shop, type: "BOGO" },
  });

  return {
    shopTimezone,
    timezoneAbbr,
    currentTime,
    shop,
    shopCurrency,
    usedMainProducts,
    widgetSettings,
    nextOfferNumber: bogoCount + 1,
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();

  const title = (formData.get("title") || "").trim();
  const widgetTitle = (formData.get("widgetTitle") || "").trim();
  const dealType = formData.get("dealType") || "BOGO"; // "BUY_X_GET_Y" | "BUY_X_GET_X" | "BOGO"
  const buyQty = Math.max(1, parseInt(formData.get("buyQty") || "1", 10));
  const getQty = Math.max(1, parseInt(formData.get("getQty") || "1", 10));
  const discountType = formData.get("discountType") || "PERCENTAGE";
  const discountValue = dealType === "BOGO" ? 100 : Math.max(0, parseFloat(formData.get("discountValue") || "100"));
  const bogoSameItem = formData.get("bogoSameItem") !== "false";
  const status = formData.get("status") || "ACTIVE";

  const buyProductsRaw = formData.get("buyProducts") || "[]";
  const getProductsRaw = formData.get("getProducts") || "[]";

  const startsAtDate = (formData.get("startsAtDate") || "").trim();
  const startsAtTime = (formData.get("startsAtTime") || "00:00:00").trim();
  const hasEndDate = formData.get("hasEndDate") === "true";
  const endsAtDate = hasEndDate ? (formData.get("endsAtDate") || "").trim() : null;
  const endsAtTime = hasEndDate ? (formData.get("endsAtTime") || "23:59:59").trim() : null;

  if (!title) {
    return { error: "Please enter an offer title." };
  }

  let buyProducts = [];
  try {
    buyProducts = JSON.parse(buyProductsRaw);
  } catch {
    buyProducts = [];
  }

  if (!Array.isArray(buyProducts) || buyProducts.length === 0) {
    return { error: "Please select at least one Product for Customer Buy (X)." };
  }

  const needsRewardProduct = dealType === "BUY_X_GET_Y" || (dealType === "BOGO" && !bogoSameItem);
  let getProducts = [];
  if (needsRewardProduct) {
    try {
      getProducts = JSON.parse(getProductsRaw);
    } catch {
      getProducts = [];
    }
    if (!Array.isArray(getProducts) || getProducts.length === 0) {
      return { error: "Please select a Reward Product for Customer Get (Y)." };
    }
  }

  // Check product conflicts on Buy products
  const conflictCheck = await checkMainProductConflicts({
    products: buyProducts,
    shop: session?.shop,
    offerType: "BOGO",
  });
  if (conflictCheck.hasConflict) {
    const names = conflictCheck.conflictingProducts
      .map((cp) => `"${cp.title || cp.numericId}" (in offer: "${cp.offerTitle}")`)
      .join(", ");
    return {
      error: `${names} already has an active promotion. A product can only have one active promotion at a time.`,
    };
  }

  if (!startsAtDate) {
    return { error: "Please select a start date." };
  }

  if (hasEndDate && !endsAtDate) {
    return { error: "Please select an end date." };
  }

  if (hasEndDate && endsAtDate && startsAtDate) {
    if (endsAtDate < startsAtDate) {
      return { error: "End date must be on or after start date." };
    }
    if (endsAtDate === startsAtDate && endsAtTime <= startsAtTime) {
      return { error: "End time must be after start time on the same day." };
    }
  }

  const shopTimezone = await getShopTimezone(admin, session?.shop);
  const effectiveStartsAt = dateToShopISO(startsAtDate, startsAtTime, shopTimezone) || new Date().toISOString();
  const effectiveEndsAt = hasEndDate && endsAtDate ? dateToShopISO(endsAtDate, endsAtTime, shopTimezone) : undefined;

  const numericId = Date.now().toString();
  const discountId = `gid://shopify/BogoOffer/${numericId}`;

  const configuration = {
    dealType,
    buyQty: dealType === "BOGO" ? 1 : buyQty,
    getQty: dealType === "BOGO" ? 1 : getQty,
    discountType: dealType === "BOGO" ? "PERCENTAGE" : discountType,
    discountValue,
    sameItem: dealType === "BUY_X_GET_Y" ? false : dealType === "BUY_X_GET_X" ? true : bogoSameItem,
  };

  try {
    await prisma.offer.create({
      data: {
        shop: session.shop,
        discountId,
        numericId,
        title,
        widgetTitle: widgetTitle || null,
        type: "BOGO",
        status,
        percentage: discountType === "PERCENTAGE" ? discountValue : 0,
        combinesWithOrder: true,
        combinesWithProduct: false,
        combinesWithShipping: true,
        startsAt: effectiveStartsAt ? new Date(effectiveStartsAt) : new Date(),
        endsAt: effectiveEndsAt ? new Date(effectiveEndsAt) : null,
        mainProducts: JSON.stringify(buyProducts),
        subProducts: needsRewardProduct ? JSON.stringify(getProducts) : null,
        configuration: JSON.stringify(configuration),
      },
    });


    // Sync to Shopify Product Metafields
    const syncResult = await syncAllActiveBogoOffersToShopMetafield(admin);
    if (syncResult && syncResult.success === false) {
      await prisma.offer.deleteMany({ where: { shop: session.shop, numericId } }).catch(() => { });
      return {
        error: syncResult.error || "Failed to sync BOGO rules to Shopify. Please try again.",
      };
    }

    return redirect("/app/offers?created=true");
  } catch (err) {
    console.error("[Bogo:CreateAction] Error saving offer:", err);
    return { error: "Failed to save promotion. " + (err.message || "") };
  }
};


export default function BogoCreate() {
  const loaderData = useLoaderData();
  return <BogoForm mode="create" {...loaderData} />;
}
