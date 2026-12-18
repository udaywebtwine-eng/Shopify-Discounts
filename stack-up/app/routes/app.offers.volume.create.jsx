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
import { syncAllActiveVolumeOffersToShopMetafield, normalizeTierToCompact, getDefaultTierIndex } from "../utils/volumeMetafields.server";
import { getActiveMainProductsMap, checkMainProductConflicts } from "../utils/productConflicts.server";
import VolumeDiscountForm from "./components/offers-form/VolumeDiscountForm";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";

  // Ensure Volume Master Discount exists in Shopify Admin
  try {
    await ensureMasterDiscounts(admin);
  } catch (err) {
    console.warn("[VolumeCreate:Loader] Could not verify master discounts:", err);
  }

  const shopTimezone = await getShopTimezone(admin, shop);
  if (shop && shopTimezone) {
    setShopTimezoneCache(shop, shopTimezone);
  }
  const timezoneAbbr = getTimezoneAbbr(shopTimezone);
  const currentTime = getShopCurrentTime(shopTimezone);

  // Products already used in other active volume offers
  const usedMainMap = await getActiveMainProductsMap({ shop, offerType: "VOLUME" });
  const usedMainProducts = Array.from(usedMainMap.entries()).map(([numericId, info]) => ({
    numericId,
    offerTitle: info.offerTitle,
    offerType: info.offerType,
    offerNumericId: info.numericId,
    editUrl: `/app/offers/volume/edit/${info.numericId}`,
  }));

  // Fetch saved widget settings and shop currency for live preview sync
  let widgetSettings = null;
  let shopCurrency = "";
  try {
    const metaRes = await admin.graphql(
      `#graphql
      query GetVolumeWidgetSettings {
        shop {
          currencyCode
          metafield(namespace: "stack_up", key: "volume_widget_settings") {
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
        console.warn("[VolumeCreate:Loader] Failed to parse volume_widget_settings:", e);
      }
    }
  } catch (err) {
    console.warn("[VolumeCreate:Loader] Could not fetch volume_widget_settings:", err);
  }

  return { shopTimezone, timezoneAbbr, currentTime, shop, shopCurrency, usedMainProducts, widgetSettings };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();

  const title = (formData.get("title") || "").trim();
  const widgetTitle = (formData.get("widgetTitle") || "").trim();
  const productsRaw = formData.get("products") || "[]";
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

  let products = [];
  try {
    products = JSON.parse(productsRaw);
  } catch {
    products = [];
  }

  if (!Array.isArray(products) || products.length === 0) {
    return { error: "Please select at least one Product for this volume discount." };
  }

  let rawTiers = [];
  try {
    rawTiers = JSON.parse(tiersRaw);
  } catch {
    rawTiers = [];
  }

  const defaultIdx = getDefaultTierIndex(rawTiers);
  const compactTiers = rawTiers
    .map((t, i) => normalizeTierToCompact({ ...t, isDefault: i === defaultIdx, df: i === defaultIdx ? true : undefined }, i, true))
    .filter((t) => t.mq > 0);

  if (compactTiers.length === 0) {
    return { error: "Please add at least one discount tier." };
  }

  // Check for duplicate quantities
  const qtySet = new Set();
  for (const t of compactTiers) {
    if (qtySet.has(t.mq)) {
      return { error: `Duplicate tier quantity: Buy ${t.mq} is defined more than once.` };
    }
    qtySet.add(t.mq);
    if (t.d < 0 || (t.t === "P" && t.d > 100)) {
      return { error: `Discount for Buy ${t.mq} must be between 1 and 100%.` };
    }
  }

  // Check product conflicts
  const conflictCheck = await checkMainProductConflicts({
    products,
    shop: session?.shop,
    offerType: "VOLUME",
  });
  if (conflictCheck.hasConflict) {
    const names = conflictCheck.conflictingProducts
      .map((cp) => `"${cp.title || cp.numericId}" (in offer: "${cp.offerTitle}")`)
      .join(", ");
    return {
      error: `${names} already has an active volume offer. Please deactivate or remove it from the existing offer first.`,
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

  const sanitizedProducts = products.map((p) => ({
    id: p.id,
    title: p.title || "",
    handle: p.handle || "",
    image: p.image || "",
    price: p.price || "",
    variants: Array.isArray(p.variants)
      ? p.variants.map((v) => ({ id: typeof v === "object" ? v.id : v }))
      : [],
  }));

  const shopTimezone = await getShopTimezone(admin, session?.shop);
  const effectiveStartsAt = dateToShopISO(startsAtDate, startsAtTime, shopTimezone) || new Date().toISOString();
  const effectiveEndsAt = hasEndDate && endsAtDate ? dateToShopISO(endsAtDate, endsAtTime, shopTimezone) : undefined;

  const numericId = Date.now().toString();
  const discountId = `gid://shopify/VolumeOffer/${numericId}`;
  const maxDiscountPct = compactTiers.reduce(
    (max, t) => (t.t === "P" ? Math.max(max, Math.min(100, t.d)) : max),
    0
  );

  try {
    try {
      await prisma.offer.create({
        data: {
          shop: session.shop,
          discountId,
          numericId,
          title,
          type: "VOLUME",
          widgetTitle: widgetTitle || null,
          percentage: maxDiscountPct,
          status: "ACTIVE",
          combinesWithOrder,
          combinesWithProduct,
          combinesWithShipping,
          startsAt: effectiveStartsAt ? new Date(effectiveStartsAt) : new Date(),
          endsAt: effectiveEndsAt ? new Date(effectiveEndsAt) : null,
          volumeProducts: JSON.stringify(sanitizedProducts),
          volumeTiers: JSON.stringify(compactTiers),
          configuration: null,
        },
      });
    } catch (createErr) {
      // If the running dev server holds an older in-memory Prisma client that hasn't reloaded the new columns yet
      if (createErr?.message?.includes("volumeProducts") || createErr?.message?.includes("volumeTiers")) {
        console.warn("[Volume:CreateAction] Prisma client in memory does not yet recognize volumeProducts column, saving in configuration fallback...");
        await prisma.offer.create({
          data: {
            shop: session.shop,
            discountId,
            numericId,
            title,
            type: "VOLUME",
            widgetTitle: widgetTitle || null,
            percentage: maxDiscountPct,
            status: "ACTIVE",
            combinesWithOrder,
            combinesWithProduct,
            combinesWithShipping,
            startsAt: effectiveStartsAt ? new Date(effectiveStartsAt) : new Date(),
            endsAt: effectiveEndsAt ? new Date(effectiveEndsAt) : null,
            configuration: JSON.stringify({
              volumeProducts: sanitizedProducts,
              volumeTiers: compactTiers,
            }),
          },
        });
      } else {
        throw createErr;
      }
    }


    // Sync to Shopify Metafields
    const syncResult = await syncAllActiveVolumeOffersToShopMetafield(admin);
    if (syncResult && syncResult.success === false) {
      await prisma.offer.deleteMany({ where: { shop: session.shop, numericId } }).catch(() => { });
      return {
        error: syncResult.error || "Failed to sync Volume Discount rules to Shopify. Please try again.",
      };
    }

    return redirect("/app/offers?created=true");
  } catch (err) {
    console.error("[Volume:CreateAction] Error saving offer:", err);
    return { error: err instanceof Error ? err.message : "Failed to create volume offer." };
  }
};

export default function VolumeCreate() {
  const { shopTimezone, timezoneAbbr, currentTime, shop, shopCurrency, usedMainProducts, widgetSettings } = useLoaderData();

  return (
    <VolumeDiscountForm
      mode="create"
      shop={shop}
      shopCurrency={shopCurrency}
      shopTimezone={shopTimezone}
      timezoneAbbr={timezoneAbbr}
      currentTime={currentTime}
      usedMainProducts={usedMainProducts}
      widgetSettings={widgetSettings}
    />
  );
}
