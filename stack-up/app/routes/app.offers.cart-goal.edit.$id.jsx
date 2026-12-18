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
import { syncAllActiveCartGoalOffersToShopMetafield, getCartGoalConfiguration } from "../utils/cartGoalMetafields.server";
import { checkThemeBlockStatus } from "../utils/themeBlockStatus.server";
import { validateAndPrepareOfferActivation } from "../utils/productConflicts.server";
import CartGoalForm from "./components/offers-form/CartGoalForm";

export const loader = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const idOrNumericId = params.id;

  let masterStatus = null;
  try {
    masterStatus = await ensureMasterDiscounts(admin);
  } catch (err) {
    console.warn("[CartGoalEdit:Loader] Could not verify master discounts:", err);
  }

  const shopTimezone = await getShopTimezone(admin, shop);
  if (shop && shopTimezone) {
    setShopTimezoneCache(shop, shopTimezone);
  }
  const timezoneAbbr = getTimezoneAbbr(shopTimezone);
  const currentTime = getShopCurrentTime(shopTimezone);

  // Find offer in database
  const cleanShop = shop.replace(".myshopify.com", "");
  const offer = await prisma.offer.findFirst({
    where: {
      type: "CART_GOAL",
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
            { id: idOrNumericId },
            { numericId: idOrNumericId },
          ],
        },
      ],
    },
  });

  if (!offer) {
    throw new Response("Cart Goal Campaign Not Found", { status: 404 });
  }

  const configuration = getCartGoalConfiguration(offer);

  const computedStatus = computeOfferStatus({
    startsAt: offer.startsAt,
    endsAt: offer.endsAt,
    status: offer.status,
  });

  const startsAtDate = offer.startsAt ? formatDateInShopTimezone(offer.startsAt, shopTimezone) : "";
  const startsAtTime = offer.startsAt ? formatTimeInShopTimezone(offer.startsAt, shopTimezone, "00:00:00") : "00:00:00";
  const hasEndDate = Boolean(offer.endsAt);
  const endsAtDate = offer.endsAt ? formatDateInShopTimezone(offer.endsAt, shopTimezone) : "";
  const endsAtTime = offer.endsAt ? formatTimeInShopTimezone(offer.endsAt, shopTimezone, "23:59:59") : "23:59:59";

  // Fetch saved widget settings & currency for live preview sync
  let widgetSettings = null;
  let shopCurrency = "";
  try {
    const metaRes = await admin.graphql(
      `#graphql
      query GetCartGoalWidgetSettings {
        shop {
          currencyCode
          metafield(namespace: "stack_up", key: "cart_goal_widget_settings") {
            value
          }
        }
      }`
    );
    const metaJson = await metaRes.json();
    shopCurrency = metaJson.data?.shop?.currencyCode || "";
    const rawVal = metaJson.data?.shop?.metafield?.value;
    if (rawVal) {
      widgetSettings = JSON.parse(rawVal);
    }
  } catch (e) {
    console.warn("[CartGoalEdit:Loader] Failed to fetch cart_goal_widget_settings:", e);
  }

  // Check if theme app block for Cart Goal Progress Bar is added to cart page
  const themeBlockStatus = await checkThemeBlockStatus(admin, "cartGoal", shop);

  return {
    shopTimezone,
    timezoneAbbr,
    currentTime,
    shop,
    shopCurrency,
    isFunctionDeployed: Boolean(masterStatus?.cartGoalMaster),
    widgetSettings,
    themeBlockStatus,
    offer: {
      ...offer,
      computedStatus,
      startsAtDate,
      startsAtTime,
      hasEndDate,
      endsAtDate,
      endsAtTime,
    },
    configuration,
  };
};

export const action = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const idOrNumericId = params.id;
  const formData = await request.formData();
  const intent = formData.get("intent") || "update";

  const cleanShop = shop.replace(".myshopify.com", "");
  const existingOffer = await prisma.offer.findFirst({
    where: {
      type: "CART_GOAL",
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
            { id: idOrNumericId },
            { numericId: idOrNumericId },
          ],
        },
      ],
    },
  });

  if (!existingOffer) {
    return redirect("/app/offers");
  }

  // Handle Deactivate
  if (intent === "deactivate") {
    try {
      await prisma.offer.update({
        where: { id: existingOffer.id },
        data: { status: "EXPIRED" },
      });
      const syncRes = await syncAllActiveCartGoalOffersToShopMetafield(admin, shop);
      if (!syncRes.success) {
        return { error: syncRes.error || "Offer was deactivated, but couldn't sync to your store. Please try again." };
      }
      return { success: "deactivated" };
    } catch (err) {
      console.error("[CartGoalEdit:DeactivateAction] Error:", err);
      return { error: err instanceof Error ? err.message : "Failed to deactivate offer." };
    }
  }

  // Handle Activate
  if (intent === "activate") {
    try {
      const check = await validateAndPrepareOfferActivation({ shop, admin, offer: existingOffer });
      if (!check.ok) {
        return { error: check.error };
      }
      await prisma.offer.update({
        where: { id: existingOffer.id },
        data: check.updateData,
      });
      const syncRes = await syncAllActiveCartGoalOffersToShopMetafield(admin, shop);
      if (!syncRes.success) {
        return { error: syncRes.error || "Offer was activated, but couldn't sync to your store. Please try again." };
      }
      return { success: "activated" };
    } catch (err) {
      console.error("[CartGoalEdit:ActivateAction] Error:", err);
      return { error: err instanceof Error ? err.message : "Failed to activate offer." };
    }
  }

  // Handle Delete
  if (intent === "delete") {
    try {
      await prisma.offer.delete({ where: { id: existingOffer.id } });
      const syncRes = await syncAllActiveCartGoalOffersToShopMetafield(admin, shop);
      if (!syncRes.success) {
        return { error: syncRes.error || "Offer was deleted, but your store could not be updated. Please click Sync discounts in Settings." };
      }
      return redirect("/app/offers?deleted=true");
    } catch (err) {
      console.error("[CartGoalEdit:DeleteAction] Error:", err);
      return { error: "Failed to delete promotion. " + (err.message || "") };
    }
  }

  // Handle Update
  const title = (formData.get("title") || "").trim();
  const widgetTitle = (formData.get("widgetTitle") || "").trim();
  const applyTo = String(formData.get("applyTo") || "ALL").toUpperCase();

  const collectionsRaw = formData.get("collections") || "[]";
  const productsRaw = formData.get("products") || "[]";

  let collections = [];
  let products = [];
  try { collections = JSON.parse(collectionsRaw); } catch { /* Ignore malformed JSON and use defaults. */ }
  try { products = JSON.parse(productsRaw); } catch { /* Ignore malformed JSON and use defaults. */ }

  if (applyTo !== "COLLECTIONS") {
    collections = [];
  }
  if (applyTo !== "PRODUCTS") {
    products = [];
  }

  const tiersJsonRaw = formData.get("tiers") || "[]";
  let tiers = [];
  try {
    tiers = JSON.parse(tiersJsonRaw);
  } catch {
    return { error: "Invalid tiers configuration data." };
  }

  if (!title) {
    return { error: "Please enter an offer title." };
  }
  if (applyTo === "COLLECTIONS" && (!Array.isArray(collections) || collections.length === 0)) {
    return { error: "Please select at least one collection." };
  }
  if (applyTo === "PRODUCTS" && (!Array.isArray(products) || products.length === 0)) {
    return { error: "Please select at least one product." };
  }

  if (!Array.isArray(tiers) || tiers.length === 0) {
    return { error: "Please configure at least one tier for the cart goal." };
  }

  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const minVal = parseFloat(t.minAmount);
    if (isNaN(minVal) || minVal <= 0) {
      return { error: `Tier ${i + 1} must have a minimum cart value greater than 0.` };
    }
    const hasDiscount = Boolean(t.hasDiscount && parseFloat(t.discountValue) > 0);
    const hasShipping = Boolean(t.hasFreeShipping);
    const hasGift = Boolean(t.freeGift && (t.freeGift.variantId || t.freeGift.id || t.freeGift.productId));
    if (!hasDiscount && !hasShipping && !hasGift) {
      return { error: `Tier ${i + 1} must have at least one reward selected (Discount, Free Shipping, or Free Gift).` };
    }
    if (!t.hasDiscount) {
      t.discountValue = 0;
    }
  }

  const startsAtDate = (formData.get("startsAtDate") || formData.get("startsAt") || "").trim();
  const startsAtTime = (formData.get("startsAtTime") || "00:00:00").trim();
  const hasEndDate = formData.get("hasEndDate") === "true";
  const endsAtDate = hasEndDate ? (formData.get("endsAtDate") || formData.get("endsAt") || "").trim() : null;
  const endsAtTime = hasEndDate ? (formData.get("endsAtTime") || "23:59:59").trim() : null;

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

  const shopTimezone = await getShopTimezone(admin, shop);
  const effectiveStartsAt = dateToShopISO(startsAtDate, startsAtTime, shopTimezone) || new Date().toISOString();
  const effectiveEndsAt = hasEndDate && endsAtDate ? dateToShopISO(endsAtDate, endsAtTime, shopTimezone) : undefined;

  const configuration = {
    applyTo,
    collections,
    products,
    tiers,
    widgetTitle,
  };

  try {
    await prisma.offer.update({
      where: { id: existingOffer.id },
      data: {
        title,
        status: existingOffer.status,
        startsAt: effectiveStartsAt,
        endsAt: effectiveEndsAt,
        configuration: JSON.stringify(configuration),
      },
    });

    // Ensure Master Automatic Discount exists in Shopify Admin before syncing collectionIds
    await ensureMasterDiscounts(admin).catch((e) => {
      console.warn("[CartGoalEdit:Action] ensureMasterDiscounts non-blocking error:", e.message);
    });

    // Synchronize active Cart Goal offers to shop metafield & master discount config
    const syncRes = await syncAllActiveCartGoalOffersToShopMetafield(admin, shop);
    if (!syncRes.success) {
      return { error: syncRes.error || "Changes were saved, but couldn't sync to your store. Please try saving again." };
    }

    return { success: "saved" };
  } catch (err) {
    console.error("[CartGoalEdit:Action] Error updating offer:", err);
    return { error: `Failed to update Cart Goal campaign: ${err.message}` };
  }
};

export default function CartGoalEditRoute() {
  const loaderData = useLoaderData();
  return <CartGoalForm mode="edit" {...loaderData} />;
}
