import { useLoaderData, redirect } from "react-router";
import { authenticate } from "../shopify.server";
import SelectedProductsForm from "./components/offers-form/SelectedProductsForm";
import prisma from "../db.server";
import {
  getShopTimezone,
  getShopCurrentTime,
  getTimezoneAbbr,
  dateToShopISO,
  setShopTimezoneCache,
} from "../utils/timezone";
import { syncAllActiveSelectedOffersToShopMetafield } from "../utils/selectedOffersMetafields.server";
import { getActiveMainProductsMap, checkMainProductConflicts } from "../utils/productConflicts.server";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";

  let functionId = null;
  let widgetSettings = null;
  let shopCurrency = "";
  try {
    const response = await admin.graphql(
      `#graphql
      query GetFunctionIdAndWidgetSettings {
        shopifyFunctions(first: 25) {
          nodes {
            id
            title
            apiType
          }
        }
        shop {
          currencyCode
          metafield(namespace: "stack_up", key: "selected_widget_settings") {
            value
          }
        }
      }`
    );
    const json = await response.json();
    shopCurrency = json.data?.shop?.currencyCode || "";
    const functions = json.data?.shopifyFunctions?.nodes || [];
    const matched = functions.find(
      (fn) =>
        fn.title?.toLowerCase().includes("selected") ||
        fn.handle?.toLowerCase().includes("selected")
    );
    functionId = matched?.id || functions[0]?.id || null;

    const rawMetafield = json.data?.shop?.metafield?.value;
    if (rawMetafield) {
      try {
        widgetSettings = JSON.parse(rawMetafield);
      } catch {
        widgetSettings = null;
      }
    }
  } catch (err) {
    console.warn("Could not query shopifyFunctions:", err);
  }

  const shopTimezone = await getShopTimezone(admin, shop);
  if (shop && shopTimezone) {
    setShopTimezoneCache(shop, shopTimezone);
  }
  const timezoneAbbr = getTimezoneAbbr(shopTimezone);
  const currentTime = getShopCurrentTime(shopTimezone);

  // Load products already used as Main/Target in other active offers
  const usedMainMap = await getActiveMainProductsMap({ shop, offerType: "SELECTED" });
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

  return { functionId, shopTimezone, timezoneAbbr, currentTime, shop, shopCurrency, usedMainProducts, widgetSettings };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();

  const title = (formData.get("title") || "").trim();
  const widgetTitle = (formData.get("widgetTitle") || "").trim();
  const percentageStr = formData.get("percentage") || "";
  const percentage = parseFloat(percentageStr);

  const targetProductsRaw = formData.get("targetProducts") || "[]";
  const offeredProductsRaw = formData.get("offeredProducts") || "[]";

  const combinesWithOrder = formData.get("combinesWithOrder") === "true";
  const combinesWithProduct = formData.get("combinesWithProduct") === "true";
  const combinesWithShipping = formData.get("combinesWithShipping") === "true";
  const startsAtDate = (formData.get("startsAtDate") || formData.get("startsAt") || "").trim();
  const startsAtTime = (formData.get("startsAtTime") || "00:00:00").trim();
  const hasEndDate = formData.get("hasEndDate") === "true";
  const endsAtDate = hasEndDate ? (formData.get("endsAtDate") || formData.get("endsAt") || "").trim() : null;
  const endsAtTime = hasEndDate ? (formData.get("endsAtTime") || "23:59:59").trim() : null;

  if (!title) {
    return { error: "Please enter an offer title." };
  }

  if (isNaN(percentage) || percentage <= 0 || percentage > 100) {
    return { error: "Please enter a valid discount percentage between 1 and 100." };
  }

  let targetProducts = [];
  let offeredProducts = [];
  try {
    targetProducts = JSON.parse(targetProductsRaw);
    offeredProducts = JSON.parse(offeredProductsRaw);
  } catch {
    targetProducts = [];
    offeredProducts = [];
  }

  if (!Array.isArray(targetProducts) || targetProducts.length === 0) {
    return { error: "Please select at least one Main / Target Product where this widget will appear." };
  }

  if (!Array.isArray(offeredProducts) || offeredProducts.length === 0) {
    return { error: "Please select at least one Recommended Add-On Product to offer." };
  }

  // Conflict Guard: Ensure target products are not already used in active offers
  const conflictCheck = await checkMainProductConflicts({
    products: targetProducts,
    shop: session?.shop,
    offerType: "SELECTED",
  });
  if (conflictCheck.hasConflict) {
    const names = conflictCheck.conflictingProducts
      .map((cp) => `"${cp.title || cp.numericId}" (in offer: "${cp.offerTitle}")`)
      .join(", ");
    return {
      error: `${names} already has an active offer. To use it in this offer, please deactivate or remove it from the existing offer first.`,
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

  const sanitizedTargetProducts = targetProducts.map((p) => ({
    id: p.id,
    title: p.title || "",
    handle: p.handle || "",
    image: p.image || "",
    price: p.price || "",
    variants: Array.isArray(p.variants)
      ? p.variants.map((v) => ({ id: typeof v === "object" ? v.id : v }))
      : [],
  }));

  const sanitizedOfferedProducts = offeredProducts.map((p) => ({
    id: p.id,
    title: p.title || "",
    handle: p.handle || "",
    image: p.image || "",
    price: p.price || "",
    quantity: Math.max(1, parseInt(p.quantity, 10) || 1),
    variants: Array.isArray(p.variants)
      ? p.variants.map((v) => ({ id: typeof v === "object" ? v.id : v }))
      : [],
  }));

  const shopTimezone = await getShopTimezone(admin, session?.shop);
  const effectiveStartsAt = dateToShopISO(startsAtDate, startsAtTime, shopTimezone) || new Date().toISOString();
  const effectiveEndsAt = hasEndDate && endsAtDate ? dateToShopISO(endsAtDate, endsAtTime, shopTimezone) : undefined;

  // Generate unique internal ID for this offer (Single Master Engine Architecture)
  const numericId = Date.now().toString();
  const discountId = `gid://shopify/SelectedOffer/${numericId}`;

  try {
    await prisma.offer.create({
      data: {
        shop: session.shop,
        discountId,
        numericId,
        title,
        type: "SELECTED",
        widgetTitle: widgetTitle || null,
        percentage,
        status: "ACTIVE",
        combinesWithOrder,
        combinesWithProduct,
        combinesWithShipping,
        startsAt: effectiveStartsAt ? new Date(effectiveStartsAt) : new Date(),
        endsAt: effectiveEndsAt ? new Date(effectiveEndsAt) : null,
        targetProducts: JSON.stringify(sanitizedTargetProducts),
        offeredProducts: JSON.stringify(sanitizedOfferedProducts),
      },
    });

    // Sync to Shop Metafield for instant storefront rendering & checkout evaluation
    const syncResult = await syncAllActiveSelectedOffersToShopMetafield(admin);
    if (syncResult && syncResult.success === false) {
      await prisma.offer.deleteMany({ where: { shop: session.shop, numericId } }).catch(() => { });
      return {
        error: syncResult.error || "Failed to sync Selected Products rules to Shopify. Please try again.",
      };
    }

    return redirect("/app/offers?created=true");
  } catch (err) {
    console.error("-------------------> [SelectedProducts: CreateAction] Error saving offer:", err);
    return {
      error:
        err instanceof Error
          ? err.message
          : "An unexpected error occurred while saving the offer.",
    };
  }
};

export default function CreateSelectedProductsOffer() {
  const loaderData = useLoaderData();
  return <SelectedProductsForm mode="create" {...loaderData} />;
}
