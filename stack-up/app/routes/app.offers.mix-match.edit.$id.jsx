import { useState, useEffect, useMemo } from "react";
import {
  useLoaderData,
  useActionData,
  useNavigation,
  useSubmit,
  useSearchParams,
  redirect,
} from "react-router";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  getShopTimezone,
  getShopTodayDate,
  getShopCurrentTime,
  formatDateInShopTimezone,
  formatTimeInShopTimezone,
  formatTime12h,
  getTimezoneAbbr,
  generateTimeOptions,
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
} from "../utils/productConflicts.server";
import { checkThemeBlockStatus } from "../utils/themeBlockStatus.server";
import { syncRecentOrdersFromShopify } from "../utils/orders.server";
import MixMatchWidgetPreview from "./components/Preview/MixMatchWidgetPreview";
import ThemeBlockStatusBanner from "./components/ThemeBlockStatusBanner";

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
  let shopCurrency = "USD";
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
    shopCurrency = metaJson.data?.shop?.currencyCode || "USD";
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
      eligibleCollections: cfg.eligibleCollections || [],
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

      return redirect(`/app/offers/mix-match/edit/${numericId}?deactivated=true`);
    } catch (err) {
      console.error("[MixMatchEdit:Action] Error deactivating offer:", err);
      return { error: err instanceof Error ? err.message : "Failed to deactivate offer." };
    }
  }

  // Handle Activate
  if (intent === "activate") {
    try {
      await prisma.offer.updateMany({
        where: offerWhere,
        data: { status: "ACTIVE" },
      });
      const syncRes = await syncAllActiveMixMatchOffersToShopMetafield(admin);
      if (!syncRes.success) {
        return { error: `Offer activated in database, but Shopify sync failed: ${syncRes.error}` };
      }

      return redirect(`/app/offers/mix-match/edit/${numericId}?activated=true`);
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
  const allowDuplicates = formData.get("allowDuplicates") === "true";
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

    console.log("[MixMatchEdit:Action] Successfully updated MIX_MATCH offer:", numericId);

    // Sync to Shopify Metafields
    const syncRes = await syncAllActiveMixMatchOffersToShopMetafield(admin);
    if (!syncRes.success) {
      console.warn("[MixMatchEdit:Action] Shopify sync failed:", syncRes.error);
      return { error: `Offer updated in database, but Shopify metafield sync failed: ${syncRes.error}. Please re-save to sync.` };
    }

    return redirect(`/app/offers/mix-match/edit/${numericId}?saved=true`);
  } catch (err) {
    console.error("[MixMatchEdit:Action] Error saving offer:", err);
    return { error: err instanceof Error ? err.message : "Failed to update Mix & Match offer." };
  }
};

function getCurrencySymbol(code) {
  if (!code) return "$";
  try {
    const parts = new Intl.NumberFormat("en-US", { style: "currency", currency: code }).formatToParts(0);
    const part = parts.find((p) => p.type === "currency");
    return part ? part.value : "$";
  } catch {
    return "$";
  }
}

export default function MixMatchEdit() {
  const {
    offer,
    shopTimezone,
    timezoneAbbr,
    shop,
    shopCurrency,
    usedMainProducts,
    usedCollections,
    widgetSettings,
    themeBlockStatus,
  } = useLoaderData();

  const usedColsMap = useMemo(
    () => new Map((usedCollections || []).map((c) => [String(c.collectionId), c])),
    [usedCollections]
  );

  const actionData = useActionData();
  const navigation = useNavigation();
  const submit = useSubmit();
  const [searchParams, setSearchParams] = useSearchParams();
  const shopify = useAppBridge();

  const currencySymbol = useMemo(() => getCurrencySymbol(shopCurrency), [shopCurrency]);
  const todayStr = useMemo(() => getShopTodayDate(shopTimezone), [shopTimezone]);
  const timeOptions = useMemo(() => generateTimeOptions(), []);

  // Toast notifications for redirect actions
  useEffect(() => {
    if (searchParams.get("deactivated") === "true") {
      shopify.toast.show("Offer deactivated successfully!");
      shopify.modal.hide("deactivate-offer-modal");
      const modal = document.getElementById("deactivate-offer-modal");
      if (modal?.hideOverlay) {
        modal.hideOverlay();
      }
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete("deactivated");
        return next;
      }, { replace: true });
    }
    if (searchParams.get("activated") === "true") {
      shopify.toast.show("Offer activated successfully!");
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete("activated");
        return next;
      }, { replace: true });
    }
    if (searchParams.get("saved") === "true") {
      shopify.toast.show("Mix & Match offer updated successfully!");
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete("saved");
        return next;
      }, { replace: true });
    }
  }, [searchParams, shopify, setSearchParams]);

  // Initial State derived from loader offer
  const initialTiers = useMemo(() => {
    return offer.tiers && offer.tiers.length > 0
      ? offer.tiers
      : [
        { items: 3, discountType: "PERCENTAGE", discountValue: 10, label: "Pick 3, save 10%" },
        { items: 4, discountType: "PERCENTAGE", discountValue: 15, label: "Pick 4, save 15%" },
        { items: 6, discountType: "PERCENTAGE", discountValue: 20, label: "Pick 6, save 20%" },
      ];
  }, [offer.tiers]);

  const [title, setTitle] = useState(offer.title || "");
  const [widgetTitle, setWidgetTitle] = useState(offer.widgetTitle || "");
  const [widgetSubtitle, setWidgetSubtitle] = useState(offer.widgetSubtitle || "");
  const [description, setDescription] = useState(offer.description || "");
  const [displayMode, setDisplayMode] = useState(offer.displayMode || "SPECIFIC_PRODUCTS");

  const [eligibleProducts, setEligibleProducts] = useState(offer.eligibleProducts || []);
  const [eligibleCollections, setEligibleCollections] = useState(offer.eligibleCollections || []);
  const [targetProducts, setTargetProducts] = useState(offer.targetProducts || []);

  const [minItems, setMinItems] = useState(offer.minItems || 3);
  const [maxItems, setMaxItems] = useState(offer.maxItems || 6);
  const [allowDuplicates, setAllowDuplicates] = useState(offer.allowDuplicates !== false);
  const [maxQuantityPerProduct, setMaxQuantityPerProduct] = useState(offer.maxQuantityPerProduct ? String(offer.maxQuantityPerProduct) : "");

  const [tiers, setTiers] = useState(initialTiers);
  const [expandedIndices, setExpandedIndices] = useState({ 0: true });

  const [combinesWithProduct, setCombinesWithProduct] = useState(Boolean(offer.combinesWithProduct));
  const [combinesWithOrder, setCombinesWithOrder] = useState(Boolean(offer.combinesWithOrder));
  const [combinesWithShipping, setCombinesWithShipping] = useState(Boolean(offer.combinesWithShipping));

  const [startsAtDate, setStartsAtDate] = useState(offer.startsAtDate || "");
  const [startsAtTime, setStartsAtTime] = useState(offer.startsAtTime || "00:00:00");
  const [hasEndDate, setHasEndDate] = useState(Boolean(offer.hasEndDate));
  const [endsAtDate, setEndsAtDate] = useState(offer.endsAtDate || "");
  const [endsAtTime, setEndsAtTime] = useState(offer.endsAtTime || "23:59:59");

  // Sync state if offer changes from server
  useEffect(() => {
    setTitle(offer.title || "");
    setWidgetTitle(offer.widgetTitle || "");
    setWidgetSubtitle(offer.widgetSubtitle || "");
    setDescription(offer.description || "");
    setDisplayMode(offer.displayMode || "SPECIFIC_PRODUCTS");
    setEligibleProducts(offer.eligibleProducts || []);
    setEligibleCollections(offer.eligibleCollections || []);
    setTargetProducts(offer.targetProducts || []);
    setMinItems(offer.minItems || 3);
    setMaxItems(offer.maxItems || 6);
    setAllowDuplicates(offer.allowDuplicates !== false);
    setMaxQuantityPerProduct(offer.maxQuantityPerProduct ? String(offer.maxQuantityPerProduct) : "");
    setTiers(initialTiers);
    setCombinesWithProduct(Boolean(offer.combinesWithProduct));
    setCombinesWithOrder(Boolean(offer.combinesWithOrder));
    setCombinesWithShipping(Boolean(offer.combinesWithShipping));
    setStartsAtDate(offer.startsAtDate || "");
    setStartsAtTime(offer.startsAtTime || "00:00:00");
    setHasEndDate(Boolean(offer.hasEndDate));
    setEndsAtDate(offer.endsAtDate || "");
    setEndsAtTime(offer.endsAtTime || "23:59:59");
    setIsSaving(false);
    shopify.saveBar?.hide("edit-mix-match-offer-save-bar");
  }, [offer, initialTiers, shopify]);

  const toggleAccordion = (index) => {
    setExpandedIndices((prev) => ({
      ...prev,
      [index]: !prev[index],
    }));
  };

  const [isSaving, setIsSaving] = useState(false);
  const isRedirecting = navigation.state === "loading" && navigation.location?.pathname !== `/app/offers/mix-match/edit/${offer.numericId}`;
  const isSubmitting = (isSaving || navigation.state === "submitting" || (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post")) && !isRedirecting;
  const submittingIntent = navigation.formData?.get("intent");
  const isDeactivating = isSubmitting && submittingIntent === "deactivate";
  const isDeleting = isSubmitting && submittingIntent === "delete";
  const isActivating = isSubmitting && submittingIntent === "activate";

  // Conflict banner state (matching Paired / Add-ons offers)
  const [conflictBanner, setConflictBanner] = useState(null);

  // Helper to format selection IDs and variants for Shopify App Bridge ResourcePicker
  const buildResourceSelection = (products) =>
    products.map((p) => {
      const item = { id: p.id };
      if (Array.isArray(p.variants) && p.variants.length > 0) {
        item.variants = p.variants.map((v) => ({ id: typeof v === "string" ? v : v.id }));
      }
      return item;
    });

  // Product Picker for Eligible Pool
  const handleOpenEligibleProductPicker = async () => {
    try {
      const selection = buildResourceSelection(eligibleProducts);

      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        action: "select",
        filter: { archived: false, draft: false, query: "status:active" },
        selectionIds: selection,
        initialSelectionIds: selection,
      });

      if (selected && Array.isArray(selected)) {
        let validSelected = selected;

        if (displayMode === "ALL_ELIGIBLE") {
          const usedIdMap = new Map((usedMainProducts || []).map((u) => [String(u.numericId), u]));
          const conflictingItems = [];
          validSelected = [];
          let firstConflictLink = null;

          selected.forEach((p) => {
            const numId = String(p.id).split("/").pop();
            if (usedIdMap.has(numId)) {
              const conflict = usedIdMap.get(numId);
              conflictingItems.push(`"${p.title}" (in offer: "${conflict.offerTitle}")`);
              if (!firstConflictLink && conflict.editUrl) {
                firstConflictLink = conflict.editUrl;
              }
            } else {
              validSelected.push(p);
            }
          });

          if (conflictingItems.length > 0) {
            setConflictBanner({
              message: `${conflictingItems.join(", ")} already has an active bundle offer. A product can only have one active bundle at a time. To use it here, please remove or deactivate it from the other offer first.`,
              url: firstConflictLink,
            });
          } else {
            setConflictBanner(null);
          }
        }

        setEligibleProducts(
          validSelected.map((p) => {
            const image =
              p.images?.[0]?.originalSrc ||
              p.images?.[0]?.src ||
              p.featuredImage?.url ||
              p.image?.src ||
              "";
            const rawPrice = p.variants?.[0]?.price ?? p.price ?? "";
            const price = rawPrice
              ? (String(rawPrice).startsWith("$") ? String(rawPrice) : `$${rawPrice}`)
              : "";
            return {
              id: p.id,
              title: p.title,
              handle: p.handle || "",
              image,
              price,
              variants: (p.variants || []).map((v) => ({ id: v.id, title: v.title, price: v.price })),
            };
          })
        );
      }
    } catch (err) {
      console.warn("Eligible product picker error or cancelled:", err);
    }
  };

  const handleRemoveEligibleProduct = (productId) => {
    setEligibleProducts((prev) => {
      const next = prev.filter((p) => p.id !== productId);
      if (displayMode === "ALL_ELIGIBLE") {
        const usedIdMap = new Map((usedMainProducts || []).map((u) => [String(u.numericId), u]));
        const remainingConflicts = next.filter((p) => usedIdMap.has(String(p.id).split("/").pop()));
        if (remainingConflicts.length === 0) {
          setConflictBanner(null);
        }
      }
      return next;
    });
  };

  // Collection Picker for Eligible Pool
  const handleOpenCollectionPicker = async () => {
    try {
      const selected = await shopify.resourcePicker({
        type: "collection",
        multiple: true,
        action: "select",
      });

      if (selected && Array.isArray(selected)) {
        if (displayMode === "ALL_ELIGIBLE") {
          const conflictingCols = [];
          const validSelected = [];
          let firstConflictLink = null;

          selected.forEach((c) => {
            const normId = String(c.id).split("/").pop();
            if (usedColsMap.has(normId)) {
              const conflict = usedColsMap.get(normId);
              conflictingCols.push(`"${c.title}" (in offer: "${conflict.offerTitle}")`);
              if (!firstConflictLink && conflict.editUrl) firstConflictLink = conflict.editUrl;
            } else {
              validSelected.push(c);
            }
          });

          if (conflictingCols.length > 0) {
            setConflictBanner({
              heading: "Collection already targeted in an active offer",
              message: `Collection ${conflictingCols.join(", ")} is already targeted in an active offer with "All eligible product pages". Please choose another collection or deactivate the existing offer.`,
              url: firstConflictLink,
            });
          } else {
            setConflictBanner(null);
          }

          setEligibleCollections(
            validSelected.map((c) => ({
              id: c.id,
              title: c.title,
              handle: c.handle || "",
            }))
          );
        } else {
          setEligibleCollections(
            selected.map((c) => ({
              id: c.id,
              title: c.title,
              handle: c.handle || "",
            }))
          );
        }
      }
    } catch (err) {
      console.warn("Collection picker error or cancelled:", err);
    }
  };

  const handleRemoveCollection = (collectionId) => {
    setEligibleCollections((prev) => {
      const next = prev.filter((c) => c.id !== collectionId);
      if (displayMode === "ALL_ELIGIBLE") {
        const remainingConflicts = next.filter((c) => usedColsMap.has(String(c.id).split("/").pop()));
        if (remainingConflicts.length === 0) {
          setConflictBanner(null);
        }
      }
      return next;
    });
  };

  // Anchor Product Picker for Specific Product Display
  const handleOpenAnchorProductPicker = async () => {
    try {
      const selection = buildResourceSelection(targetProducts);

      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        action: "select",
        filter: { archived: false, draft: false, query: "status:active" },
        selectionIds: selection,
        initialSelectionIds: selection,
      });

      if (selected && Array.isArray(selected)) {
        const usedIdMap = new Map((usedMainProducts || []).map((u) => [String(u.numericId), u]));
        const conflictingItems = [];
        const validSelected = [];
        let firstConflictLink = null;

        selected.forEach((p) => {
          const numId = String(p.id).split("/").pop();
          if (usedIdMap.has(numId)) {
            const conflict = usedIdMap.get(numId);
            conflictingItems.push(`"${p.title}" (in offer: "${conflict.offerTitle}")`);
            if (!firstConflictLink && conflict.editUrl) {
              firstConflictLink = conflict.editUrl;
            }
          } else {
            validSelected.push(p);
          }
        });

        if (conflictingItems.length > 0) {
          setConflictBanner({
            heading: "Product already has an active offer",
            message: `${conflictingItems.join(", ")} already has an active bundle offer. A product can only have one active bundle at a time. To use it here, please remove or deactivate it from the other offer first.`,
            url: firstConflictLink,
          });
        } else {
          setConflictBanner(null);
        }

        setTargetProducts(
          validSelected.map((p) => {
            const image =
              p.images?.[0]?.originalSrc ||
              p.images?.[0]?.src ||
              p.featuredImage?.url ||
              p.image?.src ||
              "";
            const rawPrice = p.variants?.[0]?.price ?? p.price ?? "";
            const price = rawPrice
              ? (String(rawPrice).startsWith("$") ? String(rawPrice) : `$${rawPrice}`)
              : "";
            return {
              id: p.id,
              title: p.title,
              handle: p.handle || "",
              image,
              price,
            };
          })
        );
      }
    } catch (err) {
      console.warn("Anchor product picker error or cancelled:", err);
    }
  };

  const handleRemoveAnchorProduct = (productId) => {
    setTargetProducts((prev) => {
      const next = prev.filter((p) => p.id !== productId);
      if (displayMode === "SPECIFIC_PRODUCTS") {
        const usedIdMap = new Map((usedMainProducts || []).map((u) => [String(u.numericId), u]));
        const remainingConflicts = next.filter((p) => usedIdMap.has(String(p.id).split("/").pop()));
        if (remainingConflicts.length === 0) {
          setConflictBanner(null);
        }
      }
      return next;
    });
  };

  // Handle switching Display Mode with conflict check
  const handleDisplayModeChange = (newMode) => {
    setDisplayMode(newMode);
    const usedIdMap = new Map((usedMainProducts || []).map((u) => [String(u.numericId), u]));

    if (newMode === "ALL_ELIGIBLE") {
      const conflictingProducts = [];
      const conflictingCols = [];
      let firstConflictLink = null;

      (eligibleProducts || []).forEach((p) => {
        const numId = String(p.id).split("/").pop();
        if (usedIdMap.has(numId)) {
          const conflict = usedIdMap.get(numId);
          conflictingProducts.push(`"${p.title}" (in offer: "${conflict.offerTitle}")`);
          if (!firstConflictLink && conflict.editUrl) firstConflictLink = conflict.editUrl;
        }
      });

      (eligibleCollections || []).forEach((c) => {
        const numId = String(c.id).split("/").pop();
        if (usedColsMap.has(numId)) {
          const conflict = usedColsMap.get(numId);
          conflictingCols.push(`"${c.title}" (in offer: "${conflict.offerTitle}")`);
          if (!firstConflictLink && conflict.editUrl) firstConflictLink = conflict.editUrl;
        }
      });

      if (conflictingProducts.length > 0 || conflictingCols.length > 0) {
        const allItems = [...conflictingProducts, ...conflictingCols];
        setConflictBanner({
          heading: "Item already targeted in an active offer",
          message: `${allItems.join(", ")} already has an active bundle offer with "All eligible product pages". A product or collection can only be targeted by one active offer at a time. Please remove or deactivate the other offer first.`,
          url: firstConflictLink,
        });
      } else {
        setConflictBanner(null);
      }
    } else {
      const conflictingItems = [];
      let firstConflictLink = null;
      (targetProducts || []).forEach((p) => {
        const numId = String(p.id).split("/").pop();
        if (usedIdMap.has(numId)) {
          const conflict = usedIdMap.get(numId);
          conflictingItems.push(`"${p.title}" (in offer: "${conflict.offerTitle}")`);
          if (!firstConflictLink && conflict.editUrl) firstConflictLink = conflict.editUrl;
        }
      });
      if (conflictingItems.length > 0) {
        setConflictBanner({
          heading: "Product already has an active offer",
          message: `${conflictingItems.join(", ")} already has an active bundle offer. A product can only have one active bundle at a time. To use it here, please remove or deactivate it from the other offer first.`,
          url: firstConflictLink,
        });
      } else {
        setConflictBanner(null);
      }
    }
  };

  // Tier operations
  const handleAddTier = () => {
    setTiers((prev) => {
      const last = prev[prev.length - 1];
      const nextItems = last ? Math.min(maxItems, last.items + 1) : minItems;
      const nextDisc = last ? Math.min(100, last.discountValue + 5) : 10;
      const nextIdx = prev.length;
      setExpandedIndices((exp) => ({ ...exp, [nextIdx]: true }));
      return [
        ...prev,
        {
          items: nextItems,
          discountType: "PERCENTAGE",
          discountValue: nextDisc,
          label: `Pick ${nextItems}, save ${nextDisc}%`,
        },
      ];
    });
  };

  const handleUpdateTier = (index, field, value) => {
    setTiers((prev) => {
      const copy = [...prev];
      const current = { ...copy[index], [field]: value };
      if (field === "items" || field === "discountValue" || field === "discountType") {
        const items = field === "items" ? value : current.items;
        const dVal = field === "discountValue" ? value : current.discountValue;
        const dType = field === "discountType" ? value : current.discountType;
        current.label = dType === "PERCENTAGE"
          ? `Pick ${items}, save ${dVal}%`
          : `Pick ${items}, save ${currencySymbol}${dVal}`;
      }
      copy[index] = current;
      return copy;
    });
  };

  const handleRemoveTier = (index) => {
    if (tiers.length <= 1) return;
    setTiers((prev) => prev.filter((_, i) => i !== index));
    setExpandedIndices((prev) => {
      const next = {};
      Object.keys(prev).forEach((k) => {
        const kNum = Number(k);
        if (kNum < index) next[kNum] = prev[kNum];
        else if (kNum > index) next[kNum - 1] = prev[kNum];
      });
      return next;
    });
  };

  // Max discount for display
  const maxDiscountPct = useMemo(() => {
    return tiers
      .filter((t) => t.discountType === "PERCENTAGE")
      .reduce((max, t) => Math.max(max, Number(t.discountValue || 0)), 0);
  }, [tiers]);

  // Dirty State & SaveBar
  const isDirty = Boolean(
    title !== (offer.title || "") ||
    widgetTitle !== (offer.widgetTitle || "") ||
    widgetSubtitle !== (offer.widgetSubtitle || "") ||
    description !== (offer.description || "") ||
    displayMode !== (offer.displayMode || "SPECIFIC_PRODUCTS") ||
    JSON.stringify(eligibleProducts) !== JSON.stringify(offer.eligibleProducts || []) ||
    JSON.stringify(eligibleCollections) !== JSON.stringify(offer.eligibleCollections || []) ||
    JSON.stringify(targetProducts) !== JSON.stringify(offer.targetProducts || []) ||
    minItems !== (offer.minItems || 3) ||
    maxItems !== (offer.maxItems || 6) ||
    allowDuplicates !== (offer.allowDuplicates !== false) ||
    maxQuantityPerProduct !== (offer.maxQuantityPerProduct ? String(offer.maxQuantityPerProduct) : "") ||
    JSON.stringify(tiers) !== JSON.stringify(initialTiers) ||
    combinesWithProduct !== Boolean(offer.combinesWithProduct) ||
    combinesWithOrder !== Boolean(offer.combinesWithOrder) ||
    combinesWithShipping !== Boolean(offer.combinesWithShipping) ||
    startsAtDate !== (offer.startsAtDate || "") ||
    startsAtTime !== (offer.startsAtTime || "00:00:00") ||
    hasEndDate !== Boolean(offer.hasEndDate) ||
    endsAtDate !== (offer.endsAtDate || "") ||
    endsAtTime !== (offer.endsAtTime || "23:59:59")
  );

  const showSaveBar = (isDirty || isSubmitting) && !isRedirecting;

  useEffect(() => {
    if (isRedirecting) {
      setIsSaving(false);
      shopify.saveBar?.hide("edit-mix-match-offer-save-bar");
    }
  }, [isRedirecting, shopify]);

  useEffect(() => {
    if (navigation.state === "idle") {
      setIsSaving(false);
    }
  }, [navigation.state]);

  useEffect(() => {
    return () => {
      shopify.saveBar?.hide("edit-mix-match-offer-save-bar");
    };
  }, [shopify]);

  const handleDiscard = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    setTitle(offer.title || "");
    setWidgetTitle(offer.widgetTitle || "");
    setWidgetSubtitle(offer.widgetSubtitle || "");
    setDescription(offer.description || "");
    setDisplayMode(offer.displayMode || "SPECIFIC_PRODUCTS");
    setEligibleProducts(offer.eligibleProducts || []);
    setEligibleCollections(offer.eligibleCollections || []);
    setTargetProducts(offer.targetProducts || []);
    setMinItems(offer.minItems || 3);
    setMaxItems(offer.maxItems || 6);
    setAllowDuplicates(offer.allowDuplicates !== false);
    setMaxQuantityPerProduct(offer.maxQuantityPerProduct ? String(offer.maxQuantityPerProduct) : "");
    setTiers(initialTiers);
    setCombinesWithProduct(Boolean(offer.combinesWithProduct));
    setCombinesWithOrder(Boolean(offer.combinesWithOrder));
    setCombinesWithShipping(Boolean(offer.combinesWithShipping));
    setStartsAtDate(offer.startsAtDate || "");
    setStartsAtTime(offer.startsAtTime || "00:00:00");
    setHasEndDate(Boolean(offer.hasEndDate));
    setEndsAtDate(offer.endsAtDate || "");
    setEndsAtTime(offer.endsAtTime || "23:59:59");
    setIsSaving(false);
    shopify.saveBar?.hide("edit-mix-match-offer-save-bar");
  };

  useEffect(() => {
    if (actionData?.error) {
      setIsSaving(false);
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  const handleSubmit = (intent = "update") => {
    if (intent === "update") {
      if (!title.trim()) {
        shopify.toast.show("Please enter an offer title", { isError: true });
        return;
      }
      if (eligibleProducts.length === 0 && eligibleCollections.length === 0) {
        shopify.toast.show("Please select at least one Product or Collection", { isError: true });
        return;
      }
      if (displayMode === "SPECIFIC_PRODUCTS" && targetProducts.length === 0) {
        shopify.toast.show("Please select at least one anchor product to display widget", { isError: true });
        return;
      }
      if (tiers.length === 0) {
        shopify.toast.show("Please add at least one discount tier", { isError: true });
        return;
      }
      if (!startsAtDate || !startsAtDate.trim()) {
        shopify.toast.show("Please enter a start date", { isError: true });
        return;
      }
      if (hasEndDate && (!endsAtDate || !endsAtDate.trim())) {
        shopify.toast.show("Please enter an end date", { isError: true });
        return;
      }
      if (hasEndDate && endsAtDate && startsAtDate) {
        if (endsAtDate < startsAtDate) {
          shopify.toast.show("End date must be on or after start date", { isError: true });
          return;
        }
        if (endsAtDate === startsAtDate && endsAtTime <= startsAtTime) {
          shopify.toast.show("End time must be after start time on the same day", { isError: true });
          return;
        }
      }
    }

    setIsSaving(true);
    try {
      shopify.loading(true);
    } catch (_err) {
      // ignore
    }

    const formData = new FormData();
    formData.append("intent", intent);
    formData.append("title", title.trim());
    formData.append("widgetTitle", widgetTitle.trim());
    formData.append("widgetSubtitle", widgetSubtitle.trim());
    formData.append("description", description.trim());
    formData.append("displayMode", displayMode);
    formData.append("minItems", String(minItems));
    formData.append("maxItems", String(maxItems));
    formData.append("allowDuplicates", String(allowDuplicates));
    if (maxQuantityPerProduct) {
      formData.append("maxQuantityPerProduct", String(maxQuantityPerProduct));
    }
    formData.append("eligibleProducts", JSON.stringify(eligibleProducts));
    formData.append("eligibleCollections", JSON.stringify(eligibleCollections));
    formData.append("targetProducts", JSON.stringify(targetProducts));
    formData.append("tiers", JSON.stringify(tiers));
    formData.append("combinesWithOrder", String(combinesWithOrder));
    formData.append("combinesWithProduct", String(combinesWithProduct));
    formData.append("combinesWithShipping", String(combinesWithShipping));
    formData.append("startsAtDate", startsAtDate);
    formData.append("startsAtTime", startsAtTime);
    formData.append("hasEndDate", String(hasEndDate));
    if (hasEndDate && endsAtDate) {
      formData.append("endsAtDate", endsAtDate);
      formData.append("endsAtTime", endsAtTime);
    }

    submit(formData, { method: "post" });
  };

  const handleDeactivateOffer = () => {
    handleSubmit("deactivate");
  };

  const handleDeleteOffer = () => {
    handleSubmit("delete");
  };

  const handleActivateOffer = () => {
    handleSubmit("activate");
  };

  const isDeactivatedOrExpired = offer.status !== "ACTIVE";

  const statusBadgeTone =
    offer.computedStatus === "ACTIVE"
      ? "success"
      : offer.computedStatus === "SCHEDULED"
        ? "info"
        : "attention";

  return (
    <s-page heading={title || "Edit Build a Box Bundle"}>
      <s-link slot="breadcrumb-actions" href="/app/offers">
        All Discounts
      </s-link>

      {/* Polaris Web Component More Actions Menu */}
      <s-button
        slot="secondary-actions"
        commandFor="offer-actions"
        loading={isActivating ? "true" : undefined}
        disabled={isSubmitting ? "true" : undefined}
      >
        More actions
      </s-button>

      <s-menu id="offer-actions" accessibilityLabel="Offer actions">
        {isDeactivatedOrExpired ? (
          <s-button onClick={handleActivateOffer} loading={isActivating ? "true" : undefined} disabled={isSubmitting ? "true" : undefined}>
            Activate
          </s-button>
        ) : (
          <s-button
            commandFor="deactivate-offer-modal"
            command="--show"
            disabled={isSubmitting ? "true" : undefined}
          >
            Deactivate
          </s-button>
        )}

        <s-button
          tone="critical"
          commandFor="delete-offer-modal"
          command="--show"
          disabled={isSubmitting ? "true" : undefined}
        >
          Delete
        </s-button>
      </s-menu>

      {/* Deactivate Confirmation Modal */}
      <s-modal id="deactivate-offer-modal" heading="Deactivate offer?">
        <s-stack gap="base">
          <s-paragraph>
            Are you sure you want to deactivate <b>&ldquo;{title || offer.title}&rdquo;</b>? Customers will no longer receive this discount at checkout.
          </s-paragraph>
          {isDirty && (
            <s-paragraph tone="caution">
              Note: Any unsaved changes you made will be discarded.
            </s-paragraph>
          )}
        </s-stack>

        <s-button
          slot="primary-action"
          variant="primary"
          onClick={handleDeactivateOffer}
          loading={isDeactivating ? "true" : undefined}
          disabled={isSubmitting ? "true" : undefined}
        >
          Deactivate
        </s-button>
        <s-button
          slot="secondary-actions"
          variant="secondary"
          commandFor="deactivate-offer-modal"
          command="--hide"
          disabled={isSubmitting ? "true" : undefined}
        >
          Cancel
        </s-button>
      </s-modal>

      {/* Delete Confirmation Modal */}
      <s-modal id="delete-offer-modal" heading="Delete offer?">
        <s-stack gap="base">
          <s-paragraph>
            Are you sure you want to delete <b>&ldquo;{title || offer.title}&rdquo;</b>?
          </s-paragraph>
          <s-paragraph tone="critical">
            This action cannot be undone.
          </s-paragraph>
        </s-stack>

        <s-button
          slot="primary-action"
          variant="primary"
          tone="critical"
          commandFor="delete-offer-modal"
          command="--hide"
          onClick={handleDeleteOffer}
          loading={isDeleting ? "true" : undefined}
          disabled={isSubmitting ? "true" : undefined}
        >
          Delete offer
        </s-button>
        <s-button
          slot="secondary-actions"
          variant="secondary"
          commandFor="delete-offer-modal"
          command="--hide"
          disabled={isSubmitting ? "true" : undefined}
        >
          Cancel
        </s-button>
      </s-modal>

      <SaveBar id="edit-mix-match-offer-save-bar" open={showSaveBar}>
        <button
          type="button"
          variant="primary"
          onClick={() => handleSubmit("update")}
          loading={isSubmitting ? "true" : undefined}
          disabled={isSubmitting ? "true" : undefined}
        >
          Save
        </button>
        <button
          type="button"
          onClick={handleDiscard}
          disabled={isSubmitting ? "true" : undefined}
        >
          Discard
        </button>
      </SaveBar>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit("update");
        }}
      >
        <s-stack gap="base">
          {themeBlockStatus && (
            <ThemeBlockStatusBanner
              isBlockAdded={themeBlockStatus.isBlockAdded}
              deepLinkUrl={themeBlockStatus.deepLinkUrl}
              blockName={themeBlockStatus.blockName}
              description={themeBlockStatus.description}
            />
          )}

          {actionData?.error && (
            <s-banner tone="critical" heading="Could not update offer">
              <s-paragraph>{actionData.error}</s-paragraph>
            </s-banner>
          )}

          {conflictBanner && (
            <s-banner
              tone="critical"
              heading={typeof conflictBanner === "object" && conflictBanner.heading ? conflictBanner.heading : "Item already has an active offer"}
              dismissible
              onDismiss={() => setConflictBanner(null)}
            >
              <s-paragraph>
                {typeof conflictBanner === "object" ? conflictBanner.message : conflictBanner}
              </s-paragraph>
              {typeof conflictBanner === "object" && conflictBanner.url && (
                <s-button slot="secondary-actions" href={conflictBanner.url}>
                  View conflicting offer
                </s-button>
              )}
            </s-banner>
          )}

          {/* Section: Offer details */}
          <s-section heading="Offer details">
            <s-grid
              gridTemplateColumns="repeat(10, 1fr)"
              gap="small"
              justifyContent="center"
            >
              <s-grid-item gridColumn="span 7">
                <s-text-field
                  label="Discount title (Internal & Checkout)"
                  name="title"
                  placeholder="e.g. Build a Box / Mix & Match Bundle"
                  value={title}
                  onInput={(e) => setTitle(e.target.value)}
                  details="Shown at checkout and in Shopify Admin when this discount applies."
                  required
                ></s-text-field>
              </s-grid-item>
              <s-grid-item gridColumn="span 3">
                <s-number-field
                  label="Max discount"
                  name="percentage"
                  min="1"
                  max="100"
                  step="1"
                  suffix="%"
                  placeholder="20"
                  value={maxDiscountPct}
                  readOnly
                  details="Auto-calculated from highest tier"
                ></s-number-field>
              </s-grid-item>

              <s-grid-item gridColumn="span 10">
                <s-text-field
                  label="Widget title (Displayed on Product Page)"
                  name="widgetTitle"
                  placeholder="e.g. Build Your Custom Box (leave blank for default)"
                  value={widgetTitle}
                  onInput={(e) => setWidgetTitle(e.target.value)}
                  details="Custom heading shown above the mix & match bundle builder on the storefront."
                ></s-text-field>
              </s-grid-item>

              <s-grid-item gridColumn="span 10">
                <s-text-field
                  label="Widget subtitle"
                  name="widgetSubtitle"
                  placeholder="e.g. Select your favorite items to unlock bundle discounts"
                  value={widgetSubtitle}
                  onInput={(e) => setWidgetSubtitle(e.target.value)}
                  details="Subheading displayed below the widget title."
                ></s-text-field>
              </s-grid-item>

              <s-grid-item gridColumn="span 10">
                <s-text-field
                  label="Description (Optional)"
                  name="description"
                  placeholder="e.g. Additional instructions or terms for shoppers..."
                  value={description}
                  onInput={(e) => setDescription(e.target.value)}
                  multiline="3"
                  details="Additional instructions or terms displayed in the bundle widget."
                ></s-text-field>
              </s-grid-item>
            </s-grid>
          </s-section>

          {/* Section 1: 1. Select Eligible Product(s) */}
          <s-section heading="1. Select Eligible Product(s)">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Choose the products or collections that shoppers can pick from to build their box.
              </s-paragraph>

              <s-stack gap="base">
                <s-stack
                  background="subdued"
                  padding="small"
                  borderRadius="base"
                  direction="inline"
                  justifyContent="space-between"
                  alignItems="center"
                >
                  <s-text weight="bold">
                    {eligibleProducts.length} Product(s), {eligibleCollections.length} Collection(s) selected
                  </s-text>
                  <s-stack direction="inline" gap="small">
                    <s-button type="button" variant="primary" onClick={handleOpenEligibleProductPicker}>
                      Browse Products
                    </s-button>
                    <s-button type="button" variant="secondary" onClick={handleOpenCollectionPicker}>
                      Browse Collections
                    </s-button>
                  </s-stack>
                </s-stack>

                {/* Collections list */}
                {eligibleCollections.length > 0 && (
                  <s-box padding="small-300" background="subdued" borderRadius="base">
                    <s-stack gap="small">
                      <s-text weight="semibold" size="small">Selected Collections :</s-text>
                      <s-stack direction="inline" gap="small" wrap="wrap">
                        {eligibleCollections.map((col) => (
                          <s-clickable-chip
                            key={col.id}
                            color="strong"
                            accessibilityLabel={`Remove collection ${col.title}`}
                            removable
                            onClick={() => handleRemoveCollection(col.id)}
                            onRemove={() => handleRemoveCollection(col.id)}
                          >
                            <s-icon slot="graphic" type="collection"></s-icon>
                            {col.title}
                          </s-clickable-chip>
                        ))}
                      </s-stack>
                    </s-stack>
                  </s-box>
                )}

                {/* Products list */}
                {eligibleProducts.length > 0 ? (
                  <s-box>
                    {eligibleProducts.map((p, idx) => (
                      <div key={p.id}>
                        {idx > 0 && <s-divider />}
                        <s-box padding="small-300">
                          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                            <s-stack direction="inline" gap="base" alignItems="center">
                              {p.image ? (
                                <s-thumbnail
                                  id={idx}
                                  src={p.image}
                                  alt={p.title}
                                  size="small"
                                />
                              ) : (
                                <s-thumbnail
                                  id={idx}
                                  alt={p.title}
                                  size="small"
                                />
                              )}
                              <s-stack gap="extra-tight">
                                <s-text weight="semibold">{p.title}</s-text>
                                {p.price && (
                                  <s-text tone="subdued" size="small">
                                    {p.price}
                                  </s-text>
                                )}
                              </s-stack>
                            </s-stack>

                            <s-button
                              type="button"
                              variant="primary"
                              tone="critical"
                              icon="delete"
                              accessibilityLabel={`Remove ${p.title}`}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleRemoveEligibleProduct(p.id);
                              }}
                            />
                          </s-stack>
                        </s-box>
                      </div>
                    ))}
                  </s-box>
                ) : eligibleCollections.length === 0 ? (
                  <s-paragraph tone="subdued">
                    No products or collections selected yet. Click &quot;Browse Products&quot; or &quot;Browse Collections&quot; to pick items.
                  </s-paragraph>
                ) : null}
              </s-stack>
            </s-stack>
          </s-section>

          {/* Section 2: 2. Box Rules & Capacity */}
          <s-section heading="2. Box Rules & Capacity">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Configure box capacity, minimum items, and product limits for shoppers.
              </s-paragraph>

              <s-grid gridTemplateColumns="repeat(2, 1fr)" gap="base">
                <s-grid-item gridColumn="span 1">
                  <s-number-field
                    label="Minimum items"
                    min="1"
                    step="1"
                    value={String(minItems)}
                    onInput={(e) => setMinItems(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    details="Shoppers must select at least this many items to complete their box."
                    required
                  ></s-number-field>
                </s-grid-item>

                <s-grid-item gridColumn="span 1">
                  <s-number-field
                    label="Maximum items"
                    min={String(minItems)}
                    step="1"
                    value={String(maxItems)}
                    onInput={(e) => setMaxItems(Math.max(minItems, parseInt(e.target.value, 10) || minItems))}
                    details="Maximum capacity of items that can fit into the custom box."
                    required
                  ></s-number-field>
                </s-grid-item>

                <s-grid-item gridColumn="span 2">
                  <s-checkbox
                    label="Allow duplicate products in box"
                    checked={allowDuplicates}
                    onChange={(e) => setAllowDuplicates(Boolean(e.target?.checked ?? e.currentTarget?.checked ?? e.detail?.checked))}
                    onInput={(e) => setAllowDuplicates(Boolean(e.target?.checked ?? e.currentTarget?.checked ?? e.detail?.checked))}
                    details="Allow shoppers to pick multiple units of the same product or variant."
                  />
                </s-grid-item>

                {allowDuplicates && (
                  <s-grid-item gridColumn="span 1">
                    <s-number-field
                      label="Max quantity per product"
                      min="1"
                      step="1"
                      placeholder="e.g. 2 (leave blank for unlimited)"
                      value={maxQuantityPerProduct}
                      onInput={(e) => setMaxQuantityPerProduct(e.target.value)}
                      details="Limit how many times any single product can be added into the box."
                    ></s-number-field>
                  </s-grid-item>
                )}
              </s-grid>
            </s-stack>
          </s-section>

          {/* Section 3: 3. Discount Options */}
          <s-section heading="3. Discount Options">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Define tiered savings unlocked as shoppers add more items to their box.
              </s-paragraph>

              <s-box borderRadius="base" border="base" background="base">
                {tiers.map((tier, idx) => {
                  const isExpanded = Boolean(expandedIndices[idx]);
                  const discLabel = tier.discountType === "PERCENTAGE"
                    ? `${tier.discountValue}% off`
                    : `${currencySymbol}${tier.discountValue} off`;

                  return (
                    <s-box key={idx}>
                      {idx > 0 && <s-divider color="strong" />}

                      {/* Header Row */}
                      <s-clickable
                        onClick={() => toggleAccordion(idx)}
                        accessibilityLabel={`Toggle Option ${idx + 1}`}
                        padding="base"
                      >
                        <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                          <s-stack direction="inline" gap="small-300" alignItems="center">
                            <s-icon type={isExpanded ? "chevron-up" : "chevron-down"} />
                            <s-text weight="bold" size="small">
                              Option {idx + 1}
                            </s-text>
                            <s-badge tone="info">{tier.items} items</s-badge>
                            <s-text tone="subdued" size="small">
                              • {discLabel}
                            </s-text>
                            {tier.label && (
                              <s-text tone="subdued" size="small">
                                [{tier.label}]
                              </s-text>
                            )}
                          </s-stack>
                          <s-button
                            accessibilityLabel={`Remove Option ${idx + 1}`}
                            variant="primary"
                            tone="critical"
                            icon="delete"
                            disabled={tiers.length <= 1 ? "true" : undefined}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveTier(idx);
                            }}
                          />
                        </s-stack>
                      </s-clickable>

                      {/* Collapsible Content */}
                      <s-box
                        padding="base"
                        paddingBlockStart="none"
                        display={isExpanded ? "auto" : "none"}
                      >
                        <s-box paddingBlockStart="small">
                          <s-box padding="base" background="subdued" borderRadius="base">
                            <s-stack gap="base">
                              {/* Row 1: Items required, Discount type, Value */}
                              <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                                <s-number-field
                                  label="Items required"
                                  min={String(minItems)}
                                  max={String(maxItems)}
                                  step="1"
                                  value={String(tier.items || minItems)}
                                  onInput={(e) => handleUpdateTier(idx, "items", parseInt(e.target.value, 10) || minItems)}
                                  details={`Must be between ${minItems} and ${maxItems}`}
                                ></s-number-field>

                                <s-select
                                  label="Discount type"
                                  value={tier.discountType || "PERCENTAGE"}
                                  onChange={(e) => handleUpdateTier(idx, "discountType", e.target.value)}
                                >
                                  <s-option value="PERCENTAGE">% discount</s-option>
                                  <s-option value="FIXED_AMOUNT">Fixed amount discount</s-option>
                                </s-select>

                                <s-number-field
                                  label="Discount value"
                                  min="0"
                                  max={tier.discountType === "PERCENTAGE" ? "100" : undefined}
                                  step="1"
                                  prefix={tier.discountType === "FIXED_AMOUNT" ? currencySymbol : undefined}
                                  suffix={tier.discountType === "PERCENTAGE" ? "%" : undefined}
                                  value={String(tier.discountValue ?? 0)}
                                  onInput={(e) => handleUpdateTier(idx, "discountValue", parseFloat(e.target.value) || 0)}
                                ></s-number-field>
                              </s-grid>

                              {/* Row 2: Tier label */}
                              <s-grid gridTemplateColumns="1fr" gap="base">
                                <s-text-field
                                  label="Tier label"
                                  placeholder={`Pick ${tier.items}, save ${tier.discountValue}%`}
                                  value={tier.label || ""}
                                  onInput={(e) => handleUpdateTier(idx, "label", e.target.value)}
                                  details="Badge or callout shown to shoppers in the bundle widget."
                                ></s-text-field>
                              </s-grid>
                            </s-stack>
                          </s-box>
                        </s-box>
                      </s-box>
                    </s-box>
                  );
                })}
              </s-box>

              <div>
                <s-button type="button" onClick={handleAddTier} variant="secondary">
                  + Add option
                </s-button>
              </div>
            </s-stack>
          </s-section>

          {/* Section 4: 4. Widget Display & Targeting */}
          <s-section heading="4. Widget Display & Targeting">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Choose where shoppers will see and interact with this mix & match bundle builder.
              </s-paragraph>

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "10px",
                    padding: "12px",
                    borderRadius: "8px",
                    border: `1.5px solid ${displayMode === "SPECIFIC_PRODUCTS" ? "#111827" : "#e5e7eb"}`,
                    background: displayMode === "SPECIFIC_PRODUCTS" ? "#f9fafb" : "#ffffff",
                  }}
                >
                  <input
                    id="display-mode-specific"
                    type="radio"
                    name="displayModeRadio"
                    checked={displayMode === "SPECIFIC_PRODUCTS"}
                    onChange={() => handleDisplayModeChange("SPECIFIC_PRODUCTS")}
                    style={{ marginTop: "3px", accentColor: "#111827", cursor: "pointer" }}
                  />
                  <div>
                    <label
                      htmlFor="display-mode-specific"
                      style={{ display: "block", fontWeight: 600, fontSize: "14px", color: "#111827", cursor: "pointer" }}
                    >
                      Specific product page(s) (Anchor product)
                    </label>
                    <div style={{ fontSize: "12px", color: "#6b7280", marginTop: "2px" }}>
                      Display the bundle widget on dedicated anchor product pages (e.g. &ldquo;Build Your Box&rdquo; bundle product).
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "10px",
                    padding: "12px",
                    borderRadius: "8px",
                    border: `1.5px solid ${displayMode === "ALL_ELIGIBLE" ? "#111827" : "#e5e7eb"}`,
                    background: displayMode === "ALL_ELIGIBLE" ? "#f9fafb" : "#ffffff",
                  }}
                >
                  <input
                    id="display-mode-all-eligible"
                    type="radio"
                    name="displayModeRadio"
                    checked={displayMode === "ALL_ELIGIBLE"}
                    onChange={() => handleDisplayModeChange("ALL_ELIGIBLE")}
                    style={{ marginTop: "3px", accentColor: "#111827", cursor: "pointer" }}
                  />
                  <div>
                    <label
                      htmlFor="display-mode-all-eligible"
                      style={{ display: "block", fontWeight: 600, fontSize: "14px", color: "#111827", cursor: "pointer" }}
                    >
                      All eligible product pages
                    </label>
                    <div style={{ fontSize: "12px", color: "#6b7280", marginTop: "2px" }}>
                      Display the bundle builder on every product page included in the eligible product pool.
                    </div>
                  </div>
                </div>
              </div>

              {displayMode === "SPECIFIC_PRODUCTS" && (
                <s-stack gap="base">
                  <s-stack
                    background="subdued"
                    padding="small"
                    borderRadius="base"
                    direction="inline"
                    justifyContent="space-between"
                    alignItems="center"
                  >
                    <s-text weight="bold">
                      {targetProducts.length} Anchor Product(s) selected
                    </s-text>
                    <s-button type="button" variant="primary" onClick={handleOpenAnchorProductPicker}>
                      Browse Anchor Products
                    </s-button>
                  </s-stack>

                  {targetProducts.length > 0 ? (
                    <s-box>
                      {targetProducts.map((p, idx) => (
                        <div key={p.id}>
                          {idx > 0 && <s-divider />}
                          <s-box padding="small-300">
                            <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                              <s-stack direction="inline" gap="base" alignItems="center">
                                {p.image ? (
                                  <s-thumbnail
                                    id={`anchor-${idx}`}
                                    src={p.image}
                                    alt={p.title}
                                    size="small"
                                  />
                                ) : (
                                  <s-thumbnail
                                    id={`anchor-${idx}`}
                                    alt={p.title}
                                    size="small"
                                  />
                                )}
                                <s-stack gap="extra-tight">
                                  <s-text weight="semibold">{p.title}</s-text>
                                  {p.price && (
                                    <s-text tone="subdued" size="small">
                                      {p.price}
                                    </s-text>
                                  )}
                                </s-stack>
                              </s-stack>

                              <s-button
                                type="button"
                                variant="primary"
                                tone="critical"
                                icon="delete"
                                accessibilityLabel={`Remove ${p.title}`}
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  handleRemoveAnchorProduct(p.id);
                                }}
                              />
                            </s-stack>
                          </s-box>
                        </div>
                      ))}
                    </s-box>
                  ) : (
                    <s-paragraph tone="subdued">
                      No anchor products selected yet. Please select at least one anchor product to display the widget.
                    </s-paragraph>
                  )}
                </s-stack>
              )}
            </s-stack>
          </s-section>

          {/* Section 5: 5. Active dates */}
          <s-section heading="5. Active dates">
            <s-stack gap="base">
              {shopTimezone && (
                <s-paragraph tone="subdued">
                  Times are based on your store timezone ({shopTimezone}).
                </s-paragraph>
              )}
              <s-grid gridTemplateColumns="repeat(2, 1fr)" gap="base">
                <s-grid-item gridColumn="span 1">
                  <s-date-field
                    label="Start date"
                    value={startsAtDate || ""}
                    allow={`${todayStr}--`}
                    onChange={(e) => setStartsAtDate(e.target.value)}
                  ></s-date-field>
                </s-grid-item>

                <s-grid-item gridColumn="span 1">
                  <s-select
                    label={`Start time (${timezoneAbbr})`}
                    value={startsAtTime}
                    onChange={(e) => setStartsAtTime(e.target.value)}
                  >
                    {timeOptions.map((opt) => (
                      <s-option key={opt.value} value={opt.value}>
                        {opt.label}
                      </s-option>
                    ))}
                  </s-select>
                </s-grid-item>

                <s-grid-item gridColumn="span 2">
                  <s-checkbox
                    label="Set end date"
                    checked={hasEndDate}
                    onChange={(e) => {
                      const checked = e.currentTarget.checked;
                      setHasEndDate(checked);
                      if (!checked) {
                        setEndsAtDate("");
                        setEndsAtTime("23:59:59");
                      }
                    }}
                  ></s-checkbox>
                </s-grid-item>

                {hasEndDate && (
                  <>
                    <s-grid-item gridColumn="span 1">
                      <s-date-field
                        label="End date"
                        value={endsAtDate || ""}
                        allow={`${startsAtDate || todayStr}--`}
                        onChange={(e) => setEndsAtDate(e.target.value)}
                      ></s-date-field>
                    </s-grid-item>

                    <s-grid-item gridColumn="span 1">
                      <s-select
                        label={`End time (${timezoneAbbr})`}
                        value={endsAtTime}
                        onChange={(e) => setEndsAtTime(e.target.value)}
                      >
                        {timeOptions.map((opt) => (
                          <s-option key={opt.value} value={opt.value}>
                            {opt.label}
                          </s-option>
                        ))}
                      </s-select>
                    </s-grid-item>
                  </>
                )}
              </s-grid>
            </s-stack>
          </s-section>

          {/* Section 6: 6. Combinations */}
          <s-section heading="6. Combinations">
            <s-grid
              gridTemplateColumns="auto minmax(0, 1fr)"
              gap="base"
              alignItems="start"
            >
              <s-box
                padding="small"
                background="subdued"
                borderRadius="base"
              >
                <s-icon type="settings" />
              </s-box>

              <s-stack gap="small-100">
                <s-heading type="strong">
                  Managed store-wide in App Settings
                </s-heading>

                <s-paragraph color="subdued">
                  Discount combinations (Product, Order, and Shipping)
                  apply globally across all offers. You can configure
                  them anytime in{" "}
                  <s-link href="/app/settings">
                    Settings → Combinations
                  </s-link>.
                </s-paragraph>
              </s-stack>
            </s-grid>
          </s-section>
        </s-stack>
      </form>

      {/* Right side Sidebar: Summary in slot="aside" */}
      <s-section slot="aside" heading="Summary">
        <s-badge slot="supplemental" tone={statusBadgeTone}>
          {offer.computedStatus}
        </s-badge>
        <s-stack gap="base">
          <s-stack gap="tight">
            <s-text weight="bold">Offer title</s-text>
            <s-paragraph tone={title.trim() ? "default" : "subdued"}>
              {title.trim() || "No title set"}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Box capacity</s-text>
            <s-paragraph tone="subdued">
              • Min {minItems} - Max {maxItems} items {allowDuplicates ? "(Duplicates allowed)" : "(No duplicates)"}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Max discount</s-text>
            <s-paragraph tone="subdued">
              • {maxDiscountPct > 0 ? `${maxDiscountPct}% off (highest tier)` : "No discount configured"}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Eligible pool</s-text>
            {eligibleProducts.length > 0 || eligibleCollections.length > 0 ? (
              <>
                {eligibleCollections.length > 0 && (
                  <s-paragraph tone="subdued">
                    • {eligibleCollections.length} collection(s): {eligibleCollections.map((c) => c.title).join(", ")}
                  </s-paragraph>
                )}
                {eligibleProducts.length > 0 && (
                  eligibleProducts.slice(0, 3).map((p) => (
                    <s-paragraph key={p.id} tone="subdued">
                      • {p.title}
                    </s-paragraph>
                  ))
                )}
                {eligibleProducts.length > 3 && (
                  <s-paragraph tone="subdued">
                    • +{eligibleProducts.length - 3} more product(s)
                  </s-paragraph>
                )}
              </>
            ) : (
              <s-paragraph tone="subdued">• No products or collections selected</s-paragraph>
            )}
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Display targeting</s-text>
            <s-paragraph tone="subdued">
              {displayMode === "SPECIFIC_PRODUCTS"
                ? `• Specific: ${targetProducts.length} anchor product(s)`
                : "• All eligible product pages"}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Configured options</s-text>
            {tiers.length > 0 ? (
              tiers.map((t, i) => {
                const discLabel = t.discountType === "PERCENTAGE"
                  ? `${t.discountValue}% off`
                  : `${currencySymbol}${t.discountValue} off`;
                return (
                  <s-paragraph key={i} tone="subdued">
                    • Pick {t.items}: {discLabel} {t.label ? `[${t.label}]` : ""}
                  </s-paragraph>
                );
              })
            ) : (
              <s-paragraph tone="subdued">• No options configured</s-paragraph>
            )}
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Active dates</s-text>
            <s-paragraph tone="subdued">
              • Starts {startsAtDate || todayStr} at {formatTime12h(startsAtTime)} ({timezoneAbbr})
              {hasEndDate && endsAtDate ? ` • Ends ${endsAtDate} at ${formatTime12h(endsAtTime)} (${timezoneAbbr})` : ""}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Combinations</s-text>
            <s-paragraph tone="subdued">
              • Managed store-wide in <s-link href="/app/settings">Settings</s-link>
            </s-paragraph>
          </s-stack>

          <s-stack background="subdued" padding="small" borderRadius="base" gap="small">
            <s-text size="small" weight="bold">How it applies:</s-text>
            <s-paragraph size="small" tone="subdued">
              Shoppers build a bundle by selecting between {minItems} and {maxItems} items. When checkout requirements are met, the bundle discount applies automatically.
            </s-paragraph>
          </s-stack>
        </s-stack>
      </s-section>

      {/* Right side Sidebar: Live Widget Preview */}
      <MixMatchWidgetPreview
        title={title}
        widgetTitle={widgetTitle}
        widgetSubtitle={widgetSubtitle}
        minItems={minItems}
        maxItems={maxItems}
        allowDuplicates={allowDuplicates}
        tiers={tiers}
        eligibleProducts={eligibleProducts}
        eligibleCollections={eligibleCollections}
        targetProducts={targetProducts}
        displayMode={displayMode}
        shopDomain={shop}
        shopCurrency={shopCurrency}
        currencySymbol={currencySymbol}
        widgetSettings={widgetSettings}
      />

      {/* Performance & Usage Analytics */}
      <s-section slot="aside" heading="Performance">
        <s-stack gap="base">
          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
            <s-text tone="subdued">Times used</s-text>
            <s-text weight="bold">{offer?.usageCount || 0} times</s-text>
          </s-stack>
          <s-divider />
          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
            <s-text tone="subdued">Total sales</s-text>
            <s-text weight="bold">${(offer?.totalRevenue || 0).toFixed(2)}</s-text>
          </s-stack>
          <s-divider />
          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
            <s-text tone="subdued">Total discount</s-text>
            <s-text weight="bold">${(offer?.totalDiscountAmount || 0).toFixed(2)}</s-text>
          </s-stack>
        </s-stack>
      </s-section>
    </s-page>
  );
}
