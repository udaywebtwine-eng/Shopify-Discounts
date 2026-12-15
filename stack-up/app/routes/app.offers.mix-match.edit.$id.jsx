import { useLoaderData, redirect } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  getShopTimezone,
  getShopCurrentTime,
  formatDateInShopTimezone,
  formatTimeInShopTimezone,
  getTimezoneAbbr,
  dateToShopISO,
  setShopTimezoneCache,
  computeOfferStatus,
} from "../utils/timezone";
import { ensureMasterDiscounts } from "../utils/masterDiscount.server";
import {
  syncAllActiveMixMatchOffersToShopMetafield,
  removeMixMatchMetafieldFromProducts,
  getMixMatchConfiguration,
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
  validateAndPrepareOfferActivation,
} from "../utils/productConflicts.server";
import { checkThemeBlockStatus } from "../utils/themeBlockStatus.server";
import { syncRecentOrdersFromShopify } from "../utils/orders.server";
import MixMatchForm from "./components/offers-form/MixMatchForm";

export const loader = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const { id: numericId } = params;

  if (!numericId) {
    return redirect("/app/offers");
  }

  // Ensure Mix & Match Master Discount exists in Shopify Admin
  try {
    await ensureMasterDiscounts(admin);
  } catch (err) {
    console.warn("[MixMatchEdit:Loader] Could not verify master discounts:", err);
  }

  const shopTimezone = await getShopTimezone(admin, shop);
  if (shop && shopTimezone) {
    setShopTimezoneCache(shop, shopTimezone);
  }
  const timezoneAbbr = getTimezoneAbbr(shopTimezone);
  const currentTime = getShopCurrentTime(shopTimezone);

  const cleanShop = shop.replace(".myshopify.com", "");
  const offer = await prisma.offer.findFirst({
    where: {
      type: "MIX_MATCH",
      AND: [
        {
          OR: [
            { shop },
            { shop: cleanShop },
            { shop: `${cleanShop}.myshopify.com` },
          ],
        },
        {
          OR: [
            { numericId },
            { id: numericId },
            { discountId: `gid://shopify/MixMatchOffer/${numericId}` },
          ],
        },
      ],
    },
  });

  if (!offer) {
    return redirect("/app/offers");
  }

  const cfg = getMixMatchConfiguration(offer);

  const computedStatus = computeOfferStatus({
    startsAt: offer.startsAt,
    endsAt: offer.endsAt,
    status: offer.status,
  });

  const startsAtDate = offer.startsAt ? formatDateInShopTimezone(offer.startsAt, shopTimezone) : "";
  const startsAtTime = offer.startsAt ? formatTimeInShopTimezone(offer.startsAt, shopTimezone, "00:00:00") : "00:00:00";
  const endsAtDate = offer.endsAt ? formatDateInShopTimezone(offer.endsAt, shopTimezone) : "";
  const endsAtTime = offer.endsAt ? formatTimeInShopTimezone(offer.endsAt, shopTimezone, "23:59:59") : "23:59:59";

  // Check used products excluding current offer (including collection products)
  const usedMainMap = await getActiveMainProductsMap({
    shop,
    admin,
    offerType: "MIX_MATCH",
    excludeNumericId: numericId,
    excludeDiscountId: offer.discountId,
  });
  const usedMainProducts = Array.from(usedMainMap.entries()).map(([numId, info]) => ({
    numericId: numId,
    offerTitle: info.offerTitle,
    offerType: info.offerType,
    offerNumericId: info.numericId,
    editUrl: `/app/offers/mix-match/edit/${info.numericId}`,
  }));

  // Check used collections excluding current offer
  const usedCollectionsMap = await getActiveMixMatchCollectionsMap({
    shop,
    excludeNumericId: numericId,
    excludeDiscountId: offer.discountId,
  });
  const usedCollections = Array.from(usedCollectionsMap.entries()).map(([collectionId, info]) => ({
    collectionId,
    collectionTitle: info.collectionTitle,
    offerTitle: info.offerTitle,
    offerType: info.offerType,
    offerNumericId: info.numericId,
    editUrl: `/app/offers/mix-match/edit/${info.numericId}`,
  }));

  // Fetch saved widget settings and shop currency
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
        console.warn("[MixMatchEdit:Loader] Failed to parse mix_match_widget_settings:", e);
      }
    }
  } catch (err) {
    console.warn("[MixMatchEdit:Loader] Could not fetch mix_match_widget_settings:", err);
  }

  // Check if theme app block for Mix & Match is added
  const themeBlockStatus = await checkThemeBlockStatus(admin, "mixMatch", shop);

  let targetProducts = [];
  try {
    if (offer.targetProducts) {
      targetProducts = JSON.parse(offer.targetProducts);
    } else if (cfg.targetProducts) {
      targetProducts = cfg.targetProducts;
    }
  } catch {
    targetProducts = [];
  }

  // Sync recent orders from Shopify Admin to backfill analytics in real time
  syncRecentOrdersFromShopify(admin, shop).catch((e) =>
    console.warn("[MixMatchEdit:Loader] Order sync warning:", e)
  );

  // Ensure collection handles and latest product pool are synced to product metafields
  if (computedStatus === "ACTIVE") {
    syncAllActiveMixMatchOffersToShopMetafield(admin, shop).catch((e) =>
      console.warn("[MixMatchSync] Loader background sync error:", e)
    );
  }

  let hydratedCollections = Array.isArray(cfg.eligibleCollections) ? cfg.eligibleCollections : [];
  const missingImageIds = hydratedCollections
    .filter((c) => c && c.id && !c.image)
    .map((c) => (String(c.id).startsWith("gid://") ? c.id : `gid://shopify/Collection/${c.id}`));

  if (missingImageIds.length > 0) {
    try {
      const colRes = await admin.graphql(
        `#graphql
        query HydrateMixMatchCollectionImages($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on Collection {
              id
              image {
                url
              }
            }
          }
        }`,
        { variables: { ids: missingImageIds } }
      );
      const colJson = await colRes.json();
      const imageMap = new Map();
      (colJson?.data?.nodes || []).forEach((n) => {
        if (n?.id && n?.image?.url) {
          imageMap.set(n.id, n.image.url);
          imageMap.set(String(n.id).split("/").pop(), n.image.url);
        }
      });
      hydratedCollections = hydratedCollections.map((c) => {
        if (!c || c.image) return c;
        const foundUrl = imageMap.get(c.id) || imageMap.get(String(c.id).split("/").pop()) || "";
        return foundUrl ? { ...c, image: foundUrl } : c;
      });
    } catch (imgErr) {
      console.warn("[MixMatchEdit:Loader] Collection image hydration warning:", imgErr);
    }
  }

  return {
    offer: {
      id: offer.id,
      numericId: offer.numericId,
      discountId: offer.discountId,
      title: offer.title,
      widgetTitle: offer.widgetTitle || cfg.widgetTitle || "",
      widgetSubtitle: cfg.widgetSubtitle || "",
      description: cfg.description || "",
      displayMode: cfg.displayMode || "SPECIFIC_PRODUCTS",
      minItems: cfg.minItems || 3,
      maxItems: cfg.maxItems || 6,
      allowDuplicates: cfg.allowDuplicates !== false,
      maxQuantityPerProduct: cfg.maxQuantityPerProduct || "",
      eligibleProducts: cfg.eligibleProducts || [],
      eligibleCollections: hydratedCollections,
      targetProducts,
      tiers: normalizeMixMatchTiers(cfg.tiers || []),
      status: offer.status,
      computedStatus,
      combinesWithOrder: offer.combinesWithOrder,
      combinesWithProduct: offer.combinesWithProduct,
      combinesWithShipping: offer.combinesWithShipping,
      startsAtDate,
      startsAtTime,
      hasEndDate: Boolean(offer.endsAt),
      endsAtDate,
      endsAtTime,
      usageCount: offer.usageCount || 0,
      totalRevenue: offer.totalRevenue || 0,
      totalDiscountAmount: offer.totalDiscountAmount || 0,
    },
    shopTimezone,
    timezoneAbbr,
    currentTime,
    shop,
    shopCurrency,
    usedMainProducts,
    usedCollections,
    widgetSettings: widgetSettings || DEFAULT_MIX_MATCH_WIDGET_SETTINGS,
    themeBlockStatus,
  };
};

export const action = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const { id: numericId } = params;
  const shop = session?.shop || "";
  const cleanShop = shop.replace(".myshopify.com", "");
  const formData = await request.formData();
  const intent = formData.get("intent") || "update";

  const offerWhere = {
    type: "MIX_MATCH",
    AND: [
      {
        OR: [
          { shop },
          { shop: cleanShop },
          { shop: `${cleanShop}.myshopify.com` },
        ],
      },
      {
        OR: [
          { numericId },
          { id: numericId },
          { discountId: `gid://shopify/MixMatchOffer/${numericId}` },
        ],
      },
    ],
  };

  const existingOffer = await prisma.offer.findFirst({ where: offerWhere });
  if (!existingOffer) {
    return redirect("/app/offers");
  }

  // Handle Deactivate
  if (intent === "deactivate") {
    try {
      await prisma.offer.updateMany({
        where: offerWhere,
        data: { status: "EXPIRED" },
      });

      const cfg = getMixMatchConfiguration(existingOffer);
      const pids = [];
      (cfg.eligibleProducts || []).forEach((p) => pids.push(p?.id || p));
      (cfg.targetProducts || []).forEach((p) => pids.push(p?.id || p));
      if (pids.length > 0) {
        await removeMixMatchMetafieldFromProducts(admin, pids);
      }
      const syncRes = await syncAllActiveMixMatchOffersToShopMetafield(admin);
      if (!syncRes.success) {
        return { error: `Offer deactivated in database, but Shopify sync failed: ${syncRes.error}` };
      }

      return { success: "deactivated" };
    } catch (err) {
      console.error("[MixMatchEdit:Action] Error deactivating offer:", err);
      return { error: err instanceof Error ? err.message : "Failed to deactivate offer." };
    }
  }

  // Handle Activate
  if (intent === "activate") {
    try {
      const check = await validateAndPrepareOfferActivation({ shop, admin, offer: existingOffer });
      if (!check.ok) {
        return {
          error: check.error,
          conflictItems: check.conflictItems || [],
          conflictUrl: check.conflictUrl || null,
        };
      }
      await prisma.offer.updateMany({
        where: offerWhere,
        data: check.updateData,
      });
      const syncRes = await syncAllActiveMixMatchOffersToShopMetafield(admin);
      if (!syncRes.success) {
        return { error: `Offer activated in database, but Shopify sync failed: ${syncRes.error}` };
      }

      return { success: "activated" };
    } catch (err) {
      console.error("[MixMatchEdit:Action] Error activating offer:", err);
      return { error: err instanceof Error ? err.message : "Failed to activate offer." };
    }
  }

  // Handle Delete
  if (intent === "delete") {
    try {
      const cfg = getMixMatchConfiguration(existingOffer);
      const pids = [];
      (cfg.eligibleProducts || []).forEach((p) => pids.push(p?.id || p));
      (cfg.targetProducts || []).forEach((p) => pids.push(p?.id || p));
      if (pids.length > 0) {
        await removeMixMatchMetafieldFromProducts(admin, pids);
      }
      await prisma.offer.deleteMany({ where: offerWhere });
      const syncRes = await syncAllActiveMixMatchOffersToShopMetafield(admin);
      if (!syncRes.success) {
        return { error: `Offer deleted in database, but Shopify sync warning: ${syncRes.error}` };
      }

      return redirect("/app/offers?deleted=true");
    } catch (delErr) {
      console.error("[MixMatchEdit:Action] Error deleting offer:", delErr);
      return { error: "Failed to delete offer." };
    }
  }

  // Handle Update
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

  if (isNaN(minItems) || minItems < 1) {
    return { error: "Minimum items must be a valid integer greater than 0." };
  }
  if (isNaN(maxItems) || maxItems < minItems) {
    return { error: "Maximum items must be greater than or equal to minimum items." };
  }
  if (maxQuantityPerProduct !== null && (isNaN(maxQuantityPerProduct) || maxQuantityPerProduct < 1)) {
    return { error: "Max quantity per product must be at least 1." };
  }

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

  // Conflict validations for active offers excluding current offer
  if (existingOffer.status === "ACTIVE") {
    // 1. Direct product conflicts on anchor products (if specific) or eligible products (if all eligible)
    const productsToCheckForConflict = displayMode === "SPECIFIC_PRODUCTS" ? targetProducts : eligibleProducts;
    if (productsToCheckForConflict.length > 0) {
      const conflictCheck = await checkMainProductConflicts({
        products: productsToCheckForConflict,
        shop: session?.shop,
        admin,
        offerType: "MIX_MATCH",
        excludeNumericId: numericId,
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
        excludeNumericId: numericId,
        excludeDiscountId: existingOffer.discountId,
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
      const activeColsMap = await getActiveMixMatchCollectionsMap({
        shop: session?.shop,
        excludeNumericId: numericId,
        excludeDiscountId: existingOffer.discountId,
      });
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
      const activeAnchorsMap = await getActiveMainProductsMap({
        shop: session?.shop,
        offerType: "MIX_MATCH",
        excludeNumericId: numericId,
        excludeDiscountId: existingOffer.discountId,
      });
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
          query GetCollectionProductIdsOnUpdate($id: ID!) {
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
        console.warn("[MixMatchEdit:Action] Error fetching collection products on update:", colErr);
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
    await prisma.offer.updateMany({
      where: offerWhere,
      data: {
        title,
        widgetTitle: widgetTitle || null,
        percentage: maxDiscountPct,
        combinesWithOrder,
        combinesWithProduct,
        combinesWithShipping,
        startsAt: effectiveStartsAt ? new Date(effectiveStartsAt) : new Date(),
        endsAt: effectiveEndsAt ? new Date(effectiveEndsAt) : null,
        targetProducts: JSON.stringify(sanitizedTargetProducts),
        configuration: JSON.stringify(offerConfiguration),
      },
    });


    // Sync to Shopify Metafields
    const syncRes = await syncAllActiveMixMatchOffersToShopMetafield(admin);
    if (!syncRes.success) {
      console.warn("[MixMatchEdit:Action] Shopify sync failed:", syncRes.error);
      return { error: `Offer updated in database, but Shopify metafield sync failed: ${syncRes.error}. Please re-save to sync.` };
    }

    return { success: "saved" };
  } catch (err) {
    console.error("[MixMatchEdit:Action] Error saving offer:", err);
    return { error: err instanceof Error ? err.message : "Failed to update Mix & Match offer." };
  }
};


export default function MixMatchEditRoute() {
  const loaderData = useLoaderData();
  return <MixMatchForm mode="edit" {...loaderData} />;
}
