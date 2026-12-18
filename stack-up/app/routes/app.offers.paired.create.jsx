import { useLoaderData, redirect } from "react-router";
import { authenticate } from "../shopify.server";
import PairedProductsForm from "./components/offers-form/PairedProductsForm";
import prisma from "../db.server";
import {
  getShopTimezone,
  getShopCurrentTime,
  getTimezoneAbbr,
  dateToShopISO,
  setShopTimezoneCache,
} from "../utils/timezone";
import { syncAllActiveOffersToShopMetafield } from "../utils/bundleMetafields.server";
import { getActiveMainProductsMap, checkMainProductConflicts } from "../utils/productConflicts.server";

// In-memory cache for functionId (Shopify Function IDs are static per app installation)
let cachedFunctionId = null;

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";

  let functionId = cachedFunctionId;
  let shopTimezone = "UTC";
  let shopCurrency = "";
  let widgetSettings = null;

  try {
    // Single batched GraphQL request for functions, timezone, and widget settings
    const response = await admin.graphql(
      `#graphql
      query GetCreateOfferData {
        shopifyFunctions(first: 25) {
          nodes {
            id
            title
            apiType
          }
        }
        shop {
          ianaTimezone
          currencyCode
          metafield(namespace: "stack_up", key: "paired_widget_settings") {
            value
          }
        }
      }`
    );
    const json = await response.json();
    const data = json.data;
    shopCurrency = data?.shop?.currencyCode || "";

    // 1. Resolve functionId
    if (data?.shopifyFunctions?.nodes) {
      const functions = data.shopifyFunctions.nodes || [];
      const matched = functions.find(
        (fn) =>
          fn.title?.toLowerCase().includes("paired") ||
          fn.apiType === "cart_lines_discounts_generate" ||
          fn.apiType === "order_discounts"
      );
      functionId = matched?.id || functions[0]?.id || null;
      if (functionId) {
        cachedFunctionId = functionId;
      }
    }

    // 2. Resolve shop timezone and prime the cache
    if (data?.shop?.ianaTimezone) {
      shopTimezone = data.shop.ianaTimezone;
      setShopTimezoneCache(shop, shopTimezone);
    } else {
      shopTimezone = await getShopTimezone(admin, shop).catch(() => "UTC");
    }

    // 3. Resolve widget settings
    const rawMetafield = data?.shop?.metafield?.value;
    if (rawMetafield) {
      try {
        widgetSettings = JSON.parse(rawMetafield);
        if (
          !widgetSettings?.content?.heading ||
          widgetSettings?.content?.heading === "Frequently Bought Together"
        ) {
          if (!widgetSettings.content) widgetSettings.content = {};
          widgetSettings.content.heading = "{widgettitle}";
        }
      } catch {
        widgetSettings = null;
      }
    }
  } catch (err) {
    console.warn("Could not query create offer data in single GraphQL call:", err);
    shopTimezone = await getShopTimezone(admin, shop).catch(() => "UTC");
  }

  const timezoneAbbr = getTimezoneAbbr(shopTimezone);
  const currentTime = getShopCurrentTime(shopTimezone);

  // Load products already used as Main/Target in other active offers
  const usedMainMap = await getActiveMainProductsMap({ shop, offerType: "PAIRED" });
  const usedMainProducts = Array.from(usedMainMap.entries()).map(([numericId, info]) => ({
    numericId,
    offerTitle: info.offerTitle,
    offerType: info.offerType,
    offerNumericId: info.numericId,
    editUrl:
      info.offerType === "PAIRED"
        ? `/app/offers/paired/edit/${info.numericId}`
        : `/app/offers/selected/edit/${info.numericId}`,
  }));

  return { functionId: functionId || cachedFunctionId, shopTimezone, timezoneAbbr, currentTime, shop, shopCurrency, widgetSettings, usedMainProducts };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();

  const title = (formData.get("title") || "").trim();
  const widgetTitle = (formData.get("widgetTitle") || "").trim();
  const percentageStr = formData.get("percentage") || "";
  const percentage = parseFloat(percentageStr);
  const mainProductIdsRaw = formData.get("mainProductIds") || "[]";
  const subProductIdsRaw = formData.get("subProductIds") || "[]";

  const mainProductsRaw = formData.get("mainProducts") || "[]";
  const subProductsRaw = formData.get("subProducts") || "[]";

  const combinesWithOrder = formData.get("combinesWithOrder") === "true";
  const combinesWithProduct = formData.get("combinesWithProduct") === "true";
  const combinesWithShipping = formData.get("combinesWithShipping") === "true";
  const startsAtDate = (formData.get("startsAtDate") || formData.get("startsAt") || "").trim();
  const startsAtTime = (formData.get("startsAtTime") || "00:00:00").trim();
  const hasEndDate = formData.get("hasEndDate") === "true";
  const endsAtDate = hasEndDate ? (formData.get("endsAtDate") || formData.get("endsAt") || "").trim() : null;
  const endsAtTime = hasEndDate ? (formData.get("endsAtTime") || "23:59:59").trim() : null;
  // eslint-disable-next-line no-unused-vars
  const functionId = formData.get("functionId");

  if (!title) {
    return { error: "Please enter an offer title." };
  }

  if (isNaN(percentage) || percentage <= 0 || percentage > 100) {
    return { error: "Please enter a valid discount percentage between 1 and 100." };
  }

  let mainProductIds = [];
  let subProductIds = [];
  let mainProducts = [];
  let subProducts = [];
  try {
    mainProductIds = JSON.parse(mainProductIdsRaw);
    subProductIds = JSON.parse(subProductIdsRaw);
    mainProducts = JSON.parse(mainProductsRaw);
    subProducts = JSON.parse(subProductsRaw);
  } catch {
    mainProductIds = [];
    subProductIds = [];
    mainProducts = [];
    subProducts = [];
  }

  if (mainProductIds.length === 0) {
    return { error: "Please select at least one Main Product." };
  }

  if (subProductIds.length === 0) {
    return { error: "Please select at least one Sub / Add-on Product." };
  }

  // Conflict Guard: Ensure main products are not already used in active offers
  const conflictCheck = await checkMainProductConflicts({
    products: mainProducts,
    shop: session?.shop,
    offerType: "PAIRED",
  });
  if (conflictCheck.hasConflict) {
    const names = conflictCheck.conflictingProducts
      .map((cp) => `"${cp.title || cp.numericId}" (in offer: "${cp.offerTitle}")`)
      .join(", ");
    return {
      error: `${names} already has an active bundle offer. To use it in this offer, please deactivate or remove it from the existing offer first.`,
    };
  }

  if (!startsAtDate) {
    return { error: "Please enter a start date." };
  }

  if (hasEndDate && !endsAtDate) {
    return { error: "Please enter an end date." };
  }

  if (hasEndDate && endsAtDate && startsAtDate) {
    if (endsAtDate < startsAtDate) {
      return { error: "End date must be on or after start date." };
    }
    if (endsAtDate === startsAtDate && endsAtTime <= startsAtTime) {
      return { error: "End time must be after start time on the same day." };
    }
  }

  const sanitizedMainProducts = mainProducts.map((p) => ({
    id: p.id,
    quantity: Math.max(1, parseInt(p.quantity, 10) || 1),
    variants: Array.isArray(p.variants)
      ? p.variants.map((v) => ({ id: typeof v === "object" ? v.id : v }))
      : [],
  }));

  const sanitizedSubProducts = subProducts.map((p) => ({
    id: p.id,
    quantity: Math.max(1, parseInt(p.quantity, 10) || 1),
    variants: Array.isArray(p.variants)
      ? p.variants.map((v) => ({ id: typeof v === "object" ? v.id : v }))
      : [],
  }));

  // eslint-disable-next-line no-unused-vars
  const configPayload = {
    discountType: "PAIRED_PRODUCTS",
    percentage,
    title,
    widgetTitle,
    mainProductIds,
    subProductIds,
    mainProducts: sanitizedMainProducts,
    subProducts: sanitizedSubProducts,
  };

  const shopTimezone = await getShopTimezone(admin, session?.shop);
  const effectiveStartsAt = dateToShopISO(startsAtDate, startsAtTime, shopTimezone) || new Date().toISOString();
  const effectiveEndsAt = hasEndDate && endsAtDate ? dateToShopISO(endsAtDate, endsAtTime, shopTimezone) : undefined;

  // Generate unique internal ID for this offer (Single Master Engine Architecture)
  const numericId = Date.now().toString();
  const discountId = `gid://shopify/PairedOffer/${numericId}`;

  try {
    await prisma.offer.create({
      data: {
        shop: session.shop,
        discountId,
        numericId,
        title,
        type: "PAIRED",
        widgetTitle: widgetTitle || null,
        percentage,
        status: "ACTIVE",
        combinesWithOrder,
        combinesWithProduct,
        combinesWithShipping,
        startsAt: effectiveStartsAt ? new Date(effectiveStartsAt) : new Date(),
        endsAt: effectiveEndsAt ? new Date(effectiveEndsAt) : null,
        mainProducts: JSON.stringify(sanitizedMainProducts),
        subProducts: JSON.stringify(sanitizedSubProducts),
      },
    });

    // Sync to Shop Metafield for instant storefront rendering & checkout evaluation
    const syncResult = await syncAllActiveOffersToShopMetafield(admin);
    if (syncResult && syncResult.success === false) {
      await prisma.offer.deleteMany({ where: { shop: session.shop, numericId } }).catch(() => { });
      return {
        error: syncResult.error || "Failed to sync Paired Products rules to Shopify. Please try again.",
      };
    }

    return redirect("/app/offers?created=true");
  } catch (err) {
    console.error("-------------------> [PairedProducts: CreateAction] Error saving offer:", err);
    return {
      error:
        err instanceof Error
          ? err.message
          : "An unexpected error occurred while saving the offer.",
    };
  }
};

export default function CreatePairedProductsOffer() {
  const loaderData = useLoaderData();
  return <PairedProductsForm mode="create" {...loaderData} />;
}
