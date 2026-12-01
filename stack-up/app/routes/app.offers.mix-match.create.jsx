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
import {
  syncAllActiveMixMatchOffersToShopMetafield,
  normalizeMixMatchTiers,
} from "../utils/mixMatchMetafields.server";
import { DEFAULT_MIX_MATCH_WIDGET_SETTINGS } from "../utils/mixMatchConstants";
import {
  getActiveMainProductsMap,
  checkMainProductConflicts,
  getActiveMixMatchCollectionsMap,
  checkMixMatchCollectionConflicts,
  checkAnchorProductCollectionOverlaps,
  checkCollectionAnchorProductOverlaps,
} from "../utils/productConflicts.server";
import MixMatchForm from "./components/offers-form/MixMatchForm";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";

  // Ensure Mix & Match Master Discount exists in Shopify Admin
  try {
    await ensureMasterDiscounts(admin);
  } catch (err) {
    console.warn("[MixMatchCreate:Loader] Could not verify master discounts:", err);
  }

  const shopTimezone = await getShopTimezone(admin, shop);
  if (shop && shopTimezone) {
    setShopTimezoneCache(shop, shopTimezone);
  }
  const timezoneAbbr = getTimezoneAbbr(shopTimezone);
  const currentTime = getShopCurrentTime(shopTimezone);

  // Products already used in other active Mix & Match offers (including collection products)
  const usedMainMap = await getActiveMainProductsMap({ shop, admin, offerType: "MIX_MATCH" });
  const usedMainProducts = Array.from(usedMainMap.entries()).map(([numericId, info]) => ({
    numericId,
    offerTitle: info.offerTitle,
    offerType: info.offerType,
    offerNumericId: info.numericId,
    editUrl: `/app/offers/mix-match/edit/${info.numericId}`,
  }));

  // Collections already targeted in other active Mix & Match offers under ALL_ELIGIBLE
  const usedCollectionsMap = await getActiveMixMatchCollectionsMap({ shop });
  const usedCollections = Array.from(usedCollectionsMap.entries()).map(([collectionId, info]) => ({
    collectionId,
    collectionTitle: info.collectionTitle,
    offerTitle: info.offerTitle,
    offerType: info.offerType,
    offerNumericId: info.numericId,
    editUrl: `/app/offers/mix-match/edit/${info.numericId}`,
  }));

  // Fetch saved widget settings and shop currency for live preview
  let widgetSettings = null;
  let shopCurrency = "";
  try {
    const metaRes = await admin.graphql(
      `#graphql
      query GetMixMatchWidgetSettings {
        shop {
          currencyCode
          metafield(namespace: "stack_up", key: "mix_match_widget_settings") {
            value
          }
        }
      }`
    );
    const metaJson = await metaRes.json();
    shopCurrency = metaJson.data?.shop?.currencyCode || "";
    const rawVal = metaJson.data?.shop?.metafield?.value;
    if (rawVal) {
      try {
        widgetSettings = JSON.parse(rawVal);
      } catch (e) {
        console.warn("[MixMatchCreate:Loader] Failed to parse mix_match_widget_settings:", e);
      }
    }
  } catch (err) {
    console.warn("[MixMatchCreate:Loader] Could not fetch mix_match_widget_settings:", err);
  }

  return {
    shopTimezone,
    timezoneAbbr,
    currentTime,
    shop,
    shopCurrency,
    usedMainProducts,
    usedCollections,
    widgetSettings: widgetSettings || DEFAULT_MIX_MATCH_WIDGET_SETTINGS,
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();

  const title = (formData.get("title") || "").trim();
  const widgetTitle = (formData.get("widgetTitle") || "").trim();
  const widgetSubtitle = (formData.get("widgetSubtitle") || "").trim();
  const description = (formData.get("description") || "").trim();
  const displayMode = (formData.get("displayMode") || "SPECIFIC_PRODUCTS").trim();

  const minItems = parseInt(formData.get("minItems") || "3", 10);
  const maxItems = parseInt(formData.get("maxItems") || "6", 10);
  const allowDuplicates = true;
  const rawMaxQty = formData.get("maxQuantityPerProduct");
  const maxQuantityPerProduct = rawMaxQty ? parseInt(rawMaxQty, 10) : null;

  const eligibleProductsRaw = formData.get("eligibleProducts") || "[]";
  const eligibleCollectionsRaw = formData.get("eligibleCollections") || "[]";
  const targetProductsRaw = formData.get("targetProducts") || "[]";
  const tiersRaw = formData.get("tiers") || "[]";

  const status = formData.get("status") === "DRAFT" ? "DRAFT" : "ACTIVE";
  const combinesWithOrder = formData.get("combinesWithOrder") === "true";
  const combinesWithProduct = formData.get("combinesWithProduct") === "true";
  const combinesWithShipping = formData.get("combinesWithShipping") === "true";

  const startsAtDate = (formData.get("startsAtDate") || formData.get("startsAt") || "").trim();
  const startsAtTime = (formData.get("startsAtTime") || "00:00:00").trim();
  const hasEndDate = formData.get("hasEndDate") === "true";
  const endsAtDate = hasEndDate ? (formData.get("endsAtDate") || formData.get("endsAt") || "").trim() : null;
  const endsAtTime = hasEndDate ? (formData.get("endsAtTime") || "23:59:59").trim() : null;

  // Validation: Title
  if (!title) {
    return { error: "Please enter an offer title." };
  }

  // Parse products & collections
  let eligibleProducts = [];
  try {
    eligibleProducts = JSON.parse(eligibleProductsRaw);
  } catch {
    eligibleProducts = [];
  }

  let eligibleCollections = [];
  try {
    eligibleCollections = JSON.parse(eligibleCollectionsRaw);
  } catch {
    eligibleCollections = [];
  }

  let targetProducts = [];
  try {
    targetProducts = JSON.parse(targetProductsRaw);
  } catch {
    targetProducts = [];
  }

  if (eligibleProducts.length === 0 && eligibleCollections.length === 0) {
    return { error: "Please add at least one product or collection to the eligible product pool." };
  }

  if (displayMode === "SPECIFIC_PRODUCTS" && targetProducts.length === 0) {
    return { error: "Please select at least one anchor product to display the bundle widget on." };
  }

  // Box rules validation
  if (isNaN(minItems) || minItems < 1) {
    return { error: "Minimum items must be a valid integer greater than 0." };
  }
  if (isNaN(maxItems) || maxItems < minItems) {
    return { error: "Maximum items must be greater than or equal to minimum items." };
  }
  if (maxQuantityPerProduct !== null && (isNaN(maxQuantityPerProduct) || maxQuantityPerProduct < 1)) {
    return { error: "Max quantity per product must be at least 1." };
  }

  // Tiers validation
  let rawTiers = [];
  try {
    rawTiers = JSON.parse(tiersRaw);
  } catch {
    rawTiers = [];
  }

  const normalizedTiers = normalizeMixMatchTiers(rawTiers);
  if (normalizedTiers.length === 0) {
    return { error: "Please configure at least one discount tier." };
  }

  // Check duplicate tier item counts & ranges
  const tierCountSet = new Set();
  for (const t of normalizedTiers) {
    if (tierCountSet.has(t.items)) {
      return { error: `Duplicate tier requirement: ${t.items} items is defined more than once.` };
    }
    tierCountSet.add(t.items);

    if (t.items < minItems || t.items > maxItems) {
      return { error: `Tier requirement (${t.items} items) must be between minimum (${minItems}) and maximum (${maxItems}) items.` };
    }

    if (t.discountType === "PERCENTAGE" && (t.discountValue <= 0 || t.discountValue > 100)) {
      return { error: `Percentage discount for ${t.items} items must be between 1% and 100%.` };
    }
    if (t.discountType === "FIXED_AMOUNT" && t.discountValue <= 0) {
      return { error: `Fixed discount for ${t.items} items must be greater than 0.` };
    }
  }

  // Conflict validations for active offers
  if (status === "ACTIVE") {
    // 1. Direct product conflicts on anchor products (if specific) or eligible products (if all eligible)
    const productsToCheckForConflict = displayMode === "SPECIFIC_PRODUCTS" ? targetProducts : eligibleProducts;
    if (productsToCheckForConflict.length > 0) {
      const conflictCheck = await checkMainProductConflicts({
        products: productsToCheckForConflict,
        shop: session?.shop,
        admin,
        offerType: "MIX_MATCH",
      });
      if (conflictCheck.hasConflict) {
        const names = conflictCheck.conflictingProducts
          .map((cp) => `"${cp.title || cp.numericId}" (in offer: "${cp.offerTitle}")`)
          .join(", ");
        return {
          error: `${names} already has an active Mix & Match offer. Please deactivate or adjust the existing offer first.`,
        };
      }
    }

    // 2. Direct collection conflicts when displayMode is ALL_ELIGIBLE
    if (displayMode === "ALL_ELIGIBLE" && eligibleCollections.length > 0) {
      const colConflictCheck = await checkMixMatchCollectionConflicts({
        collections: eligibleCollections,
        shop: session?.shop,
      });
      if (colConflictCheck.hasConflict) {
        const names = colConflictCheck.conflictingCollections
          .map((c) => `"${c.title}" (in offer: "${c.offerTitle}")`)
          .join(", ");
        return {
          error: `Collection ${names} is already targeted in an active offer with "All eligible product pages". Please choose another collection or deactivate the existing offer.`,
        };
      }
    }

    // 3. Cross-check: If SPECIFIC_PRODUCTS, ensure anchor products do not belong to active ALL_ELIGIBLE collections
    if (displayMode === "SPECIFIC_PRODUCTS" && targetProducts.length > 0) {
      const activeColsMap = await getActiveMixMatchCollectionsMap({ shop: session?.shop });
      if (activeColsMap.size > 0) {
        const overlapCheck = await checkAnchorProductCollectionOverlaps({
          admin,
          targetProducts,
          activeCollectionsMap: activeColsMap,
        });
        if (overlapCheck.hasConflict) {
          const first = overlapCheck.conflicts[0];
          return {
            error: `Product "${first.productTitle}" belongs to collection "${first.collectionTitle}", which is already targeted in active offer "${first.offerTitle}" with "All eligible product pages". Please choose another anchor product or adjust the existing offer.`,
          };
        }
      }
    }

    // 4. Cross-check: If ALL_ELIGIBLE, ensure eligible collections do not contain any active anchor products
    if (displayMode === "ALL_ELIGIBLE" && eligibleCollections.length > 0) {
      const activeAnchorsMap = await getActiveMainProductsMap({ shop: session?.shop, offerType: "MIX_MATCH" });
      if (activeAnchorsMap.size > 0) {
        const colOverlapCheck = await checkCollectionAnchorProductOverlaps({
          admin,
          eligibleCollections,
          activeAnchorProductsMap: activeAnchorsMap,
        });
        if (colOverlapCheck.hasConflict) {
          const first = colOverlapCheck.conflicts[0];
          return {
            error: `Collection "${first.collectionTitle}" includes product "${first.productTitle}", which already has an active anchor offer "${first.offerTitle}". Please adjust the collection or deactivate the existing offer.`,
          };
        }
      }
    }
  }

  // Dates validation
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

  const shopTimezone = await getShopTimezone(admin, session?.shop);
  const effectiveStartsAt = dateToShopISO(startsAtDate, startsAtTime, shopTimezone) || new Date().toISOString();
  const effectiveEndsAt = hasEndDate && endsAtDate ? dateToShopISO(endsAtDate, endsAtTime, shopTimezone) : undefined;

  const numericId = Date.now().toString();
  const discountId = `gid://shopify/MixMatchOffer/${numericId}`;
  const maxDiscountPct = normalizedTiers
    .filter((t) => t.discountType === "PERCENTAGE")
    .reduce((max, t) => Math.max(max, t.discountValue), 0);

  const sanitizedEligibleProducts = eligibleProducts.map((p) => ({
    id: p.id,
    title: p.title || "",
    handle: p.handle || "",
    image: p.image || "",
    price: p.price || "",
    variants: Array.isArray(p.variants)
      ? p.variants.map((v) => ({ id: typeof v === "object" ? v.id : v, title: v.title, price: v.price }))
      : [],
  }));

  const sanitizedTargetProducts = targetProducts.map((p) => ({
    id: p.id,
    title: p.title || "",
    handle: p.handle || "",
    image: p.image || "",
    price: p.price || "",
  }));

  // Resolve collection products to store in configuration for instant conflict detection
  let collectionProductIds = [];
  if (displayMode === "ALL_ELIGIBLE" && eligibleCollections.length > 0) {
    for (const col of eligibleCollections) {
      const colId = typeof col === "object" && col !== null ? col.id : String(col);
      if (!colId) continue;
      const fullGid = String(colId).startsWith("gid://") ? colId : `gid://shopify/Collection/${colId}`;
      try {
        const colRes = await admin.graphql(
          `#graphql
          query GetCollectionProductIdsOnCreate($id: ID!) {
            collection(id: $id) {
              products(first: 250) {
                nodes {
                  id
                }
              }
            }
          }`,
          { variables: { id: fullGid } }
        );
        const colJson = await colRes.json();
        const nodes = colJson.data?.collection?.products?.nodes || [];
        nodes.forEach((n) => {
          if (n?.id) {
            collectionProductIds.push(String(n.id).split("/").pop());
          }
        });
      } catch (colErr) {
        console.warn("[MixMatchCreate:Action] Error fetching collection products on save:", colErr);
      }
    }
  }

  const offerConfiguration = {
    minItems,
    maxItems,
    allowDuplicates,
    maxQuantityPerProduct,
    displayMode,
    eligibleProducts: sanitizedEligibleProducts,
    eligibleCollections,
    collectionProductIds: Array.from(new Set(collectionProductIds)),
    targetProducts: sanitizedTargetProducts,
    tiers: normalizedTiers,
    widgetTitle: widgetTitle || null,
    widgetSubtitle: widgetSubtitle || null,
    description: description || null,
  };

  try {
    await prisma.offer.create({
      data: {
        shop: session.shop,
        discountId,
        numericId,
        title,
        type: "MIX_MATCH",
        widgetTitle: widgetTitle || null,
        percentage: maxDiscountPct,
        status,
        combinesWithOrder,
        combinesWithProduct,
        combinesWithShipping,
        startsAt: effectiveStartsAt ? new Date(effectiveStartsAt) : new Date(),
        endsAt: effectiveEndsAt ? new Date(effectiveEndsAt) : null,
        targetProducts: JSON.stringify(sanitizedTargetProducts),
        configuration: JSON.stringify(offerConfiguration),
      },
    });

    console.log("[MixMatchCreate:Action] Successfully created MIX_MATCH offer:", numericId);

    // Sync to Shopify Metafields
    const syncRes = await syncAllActiveMixMatchOffersToShopMetafield(admin);
    if (!syncRes.success) {
      console.warn("[MixMatchCreate:Action] Shopify sync failed:", syncRes.error);
      return { error: `Offer created in database, but Shopify metafield sync failed: ${syncRes.error}. Please re-save to sync.` };
    }

    return redirect("/app/offers?created=true");
  } catch (err) {
    console.error("[MixMatchCreate:Action] Error saving offer:", err);
    return { error: err instanceof Error ? err.message : "Failed to create Mix & Match offer." };
  }
};


export default function MixMatchCreateRoute() {
  const loaderData = useLoaderData();
  return <MixMatchForm mode="create" {...loaderData} />;
}
