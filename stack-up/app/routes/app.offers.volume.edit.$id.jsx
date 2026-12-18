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
  syncAllActiveVolumeOffersToShopMetafield,
  removeVolumeMetafieldFromProducts,
  getVolumeProductsFromOffer,
} from "../utils/volumeMetafields.server";
import { getActiveMainProductsMap, checkMainProductConflicts, validateAndPrepareOfferActivation } from "../utils/productConflicts.server";
import { checkThemeBlockStatus } from "../utils/themeBlockStatus.server";
import VolumeDiscountForm from "./components/offers-form/VolumeDiscountForm";

function normalizeTier(tier, idx = 0, hasExplicitDefault = false) {
  const minQty = Number(tier.mq ?? tier.quantity ?? (idx + 1));
  const discountType = String(tier.discountType ?? tier.t ?? "percent").toLowerCase();

  let t = "P";
  if (discountType === "none" || discountType === "no discount" || discountType === "n") {
    t = "N";
  } else if (discountType === "fixed" || discountType === "f" || discountType === "fixed amount discount") {
    t = "F";
  } else {
    t = "P";
  }

  const discount = t === "N" ? 0 : Number(tier.d ?? tier.value ?? tier.discount ?? 0);
  const badge = String(tier.b ?? tier.badge ?? "").trim();
  const label = String(tier.s ?? tier.label ?? tier.subtitle ?? "").trim();
  const title = String(tier.title ?? (minQty === 1 ? "Buy 1" : (minQty === 3 ? "Buy 3+" : `Buy ${minQty}`))).trim();
  const hasDf = tier.df === true || tier.df === "true" || tier.isDefault === true || tier.isDefault === "true";
  const isDefault = hasDf || (!hasExplicitDefault && idx === 0);

  return {
    mq: minQty,
    quantity: minQty,
    d: discount,
    value: discount,
    t: t,
    discountType: t === "N" ? "none" : (t === "F" ? "fixed" : "percent"),
    b: badge,
    badge: badge,
    s: label,
    label: label,
    title: title,
    isDefault: isDefault,
    df: isDefault ? true : undefined,
  };
}

const normalizeTierToCompact = normalizeTier;

export const loader = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const { id: numericId } = params;

  if (!numericId) {
    return redirect("/app/offers");
  }

  // Ensure Volume Master Discount exists in Shopify Admin
  try {
    await ensureMasterDiscounts(admin);
  } catch (err) {
    console.warn("[VolumeEdit:Loader] Could not verify master discounts:", err);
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
      type: "VOLUME",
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
            { discountId: `gid://shopify/VolumeOffer/${numericId}` },
          ],
        },
      ],
    },
  });

  if (!offer) {
    return redirect("/app/offers");
  }

  let products = [];
  try {
    if (offer.volumeProducts) {
      products = JSON.parse(offer.volumeProducts);
    } else if (offer.configuration) {
      const cfg = JSON.parse(offer.configuration);
      products = cfg.volumeProducts || [];
    }
  } catch {
    products = [];
  }

  let tiers = [];
  try {
    if (offer.volumeTiers) {
      tiers = JSON.parse(offer.volumeTiers);
    } else if (offer.configuration) {
      const cfg = JSON.parse(offer.configuration);
      tiers = cfg.volumeTiers || [];
    }
  } catch {
    tiers = [];
  }

  const computedStatus = computeOfferStatus({
    startsAt: offer.startsAt,
    endsAt: offer.endsAt,
    status: offer.status,
  });

  const startsAtDate = offer.startsAt ? formatDateInShopTimezone(offer.startsAt, shopTimezone) : "";
  const startsAtTime = offer.startsAt ? formatTimeInShopTimezone(offer.startsAt, shopTimezone, "00:00:00") : "00:00:00";
  const endsAtDate = offer.endsAt ? formatDateInShopTimezone(offer.endsAt, shopTimezone) : "";
  const endsAtTime = offer.endsAt ? formatTimeInShopTimezone(offer.endsAt, shopTimezone, "23:59:59") : "23:59:59";

  // Check used products excluding current offer
  const usedMainMap = await getActiveMainProductsMap({
    shop,
    offerType: "VOLUME",
    excludeNumericId: numericId,
    excludeDiscountId: offer.discountId,
  });
  const usedMainProducts = Array.from(usedMainMap.entries()).map(([numId, info]) => ({
    numericId: numId,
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
        console.warn("[VolumeEdit:Loader] Failed to parse volume_widget_settings:", e);
      }
    }
  } catch (err) {
    console.warn("[VolumeEdit:Loader] Could not fetch volume_widget_settings:", err);
  }

  // Check if theme app block for Volume Discounts is added
  const themeBlockStatus = await checkThemeBlockStatus(admin, "volume", shop);

  return {
    offer: {
      id: offer.id,
      numericId: offer.numericId,
      discountId: offer.discountId,
      title: offer.title,
      widgetTitle: offer.widgetTitle || "",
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
      products,
      tiers: tiers.map((t, i) => normalizeTier(t, i)),
    },
    shopTimezone,
    timezoneAbbr,
    currentTime,
    shop,
    shopCurrency,
    usedMainProducts,
    widgetSettings,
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
    type: "VOLUME",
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
          { discountId: `gid://shopify/VolumeOffer/${numericId}` },
        ],
      },
    ],
  };

  const existingOffer = await prisma.offer.findFirst({ where: offerWhere });
  if (!existingOffer) {
    return redirect("/app/offers");
  }

  // Deactivate
  if (intent === "deactivate") {
    try {
      await prisma.offer.updateMany({
        where: offerWhere,
        data: { status: "EXPIRED" },
      });

      const prods = getVolumeProductsFromOffer(existingOffer);
      if (prods.length > 0) {
        await removeVolumeMetafieldFromProducts(admin, prods.map((p) => p.id));
      }
      const syncResult = await syncAllActiveVolumeOffersToShopMetafield(admin);
      if (syncResult && syncResult.success === false) {
        return { error: syncResult.error || "Failed to sync Volume deactivation to Shopify." };
      }

      return { success: "deactivated" };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Failed to deactivate offer." };
    }
  }

  // Activate
  if (intent === "activate") {
    try {
      const check = await validateAndPrepareOfferActivation({ shop, admin, offer: existingOffer });
      if (!check.ok) {
        return { error: check.error };
      }
      await prisma.offer.updateMany({
        where: offerWhere,
        data: check.updateData,
      });
      const syncResult = await syncAllActiveVolumeOffersToShopMetafield(admin);
      if (syncResult && syncResult.success === false) {
        await prisma.offer.updateMany({ where: offerWhere, data: { status: existingOffer.status, startsAt: existingOffer.startsAt } }).catch(() => { });
        return { error: syncResult.error || "Failed to sync Volume activation to Shopify." };
      }

      return { success: "activated" };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Failed to activate offer." };
    }
  }

  // Delete
  if (intent === "delete") {
    try {
      const prods = getVolumeProductsFromOffer(existingOffer);
      if (prods.length > 0) {
        await removeVolumeMetafieldFromProducts(admin, prods.map((p) => p.id));
      }

      await prisma.offer.deleteMany({ where: offerWhere });
      const syncResult = await syncAllActiveVolumeOffersToShopMetafield(admin);
      if (syncResult && syncResult.success === false) {
        return { error: syncResult.error || "Offer deleted, but failed to sync Volume rules to Shopify. Please run Sync Discounts in Settings." };
      }

      return redirect("/app/offers?deleted=true");
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Failed to delete offer." };
    }
  }

  // Update
  const title = (formData.get("title") || "").trim();
  const widgetTitle = (formData.get("widgetTitle") || "").trim();
  const productsRaw = formData.get("products") || "[]";
  const tiersRaw = formData.get("tiers") || "[]";

  const combinesWithOrder = formData.get("combinesWithOrder") === "true";
  const combinesWithProduct = formData.get("combinesWithProduct") === "true";
  const combinesWithShipping = formData.get("combinesWithShipping") === "true";
  const startsAtDate = (formData.get("startsAtDate") || "").trim();
  const startsAtTime = (formData.get("startsAtTime") || "00:00:00").trim();
  const hasEndDate = formData.get("hasEndDate") === "true";
  const endsAtDate = hasEndDate ? (formData.get("endsAtDate") || "").trim() : null;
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

  const defaultIdx = rawTiers.reduce(
    (acc, t, idx) => (t?.isDefault === true || t?.isDefault === "true" || t?.df === true || t?.df === "true" ? idx : acc),
    -1
  );
  const resolvedDefaultIdx = defaultIdx >= 0 ? defaultIdx : 0;
  const compactTiers = rawTiers
    .map((t, i) => normalizeTierToCompact({ ...t, isDefault: i === resolvedDefaultIdx, df: i === resolvedDefaultIdx ? true : undefined }, i, true))
    .filter((t) => t.mq > 0);

  if (compactTiers.length === 0) {
    return { error: "Please add at least one discount tier." };
  }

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

  // Check product conflicts excluding current offer (allow draft saves for EXPIRED/DEACTIVATED offers)
  if (existingOffer.status !== "EXPIRED" && existingOffer.status !== "DEACTIVATED") {
    const conflictCheck = await checkMainProductConflicts({
      products,
      shop: session?.shop,
      offerType: "VOLUME",
      excludeNumericId: numericId,
      excludeDiscountId: existingOffer.discountId,
    });
    if (conflictCheck.hasConflict) {
      const names = conflictCheck.conflictingProducts
        .map((cp) => `"${cp.title || cp.numericId}" (in offer: "${cp.offerTitle}")`)
        .join(", ");
      return {
        error: `${names} already has an active volume offer. Please remove it from the other offer first.`,
      };
    }
  }

  if (!startsAtDate) {
    return { error: "Please enter a start date." };
  }

  if (hasEndDate && !endsAtDate) {
    return { error: "Please enter an end date." };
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
  const maxDiscountPct = compactTiers.reduce(
    (max, t) => (t.t === "P" ? Math.max(max, Math.min(100, t.d)) : max),
    0
  );

  try {
    const oldProds = getVolumeProductsFromOffer(existingOffer);
    const newGidSet = new Set(sanitizedProducts.map((p) => p.id));
    const removedGids = oldProds.map((p) => p.id).filter((id) => !newGidSet.has(id));
    if (removedGids.length > 0) {
      await removeVolumeMetafieldFromProducts(admin, removedGids);
    }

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
          volumeProducts: JSON.stringify(sanitizedProducts),
          volumeTiers: JSON.stringify(compactTiers),
          configuration: null,
        },
      });
    } catch (updateErr) {
      if (updateErr?.message?.includes("volumeProducts") || updateErr?.message?.includes("volumeTiers")) {
        console.warn("[Volume:UpdateAction] Prisma client in memory does not yet recognize volumeProducts column, saving in configuration fallback...");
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
            configuration: JSON.stringify({
              volumeProducts: sanitizedProducts,
              volumeTiers: compactTiers,
            }),
          },
        });
      } else {
        throw updateErr;
      }
    }

    const syncResult = await syncAllActiveVolumeOffersToShopMetafield(admin);
    if (syncResult && syncResult.success === false) {
      return { error: syncResult.error || "Failed to sync updated Volume rules to Shopify. Please try again." };
    }

    return { success: "saved" };
  } catch (err) {
    console.error("[Volume:UpdateAction] Error updating offer:", err);
    return { error: err instanceof Error ? err.message : "Failed to update volume offer." };
  }
};

export default function VolumeEdit() {
  const { offer, shop, shopCurrency, shopTimezone, timezoneAbbr, currentTime, usedMainProducts, widgetSettings, themeBlockStatus } = useLoaderData();

  return (
    <VolumeDiscountForm
      mode="edit"
      offer={offer}
      shop={shop}
      shopCurrency={shopCurrency}
      shopTimezone={shopTimezone}
      timezoneAbbr={timezoneAbbr}
      currentTime={currentTime}
      usedMainProducts={usedMainProducts}
      widgetSettings={widgetSettings}
      themeBlockStatus={themeBlockStatus}
    />
  );
}
