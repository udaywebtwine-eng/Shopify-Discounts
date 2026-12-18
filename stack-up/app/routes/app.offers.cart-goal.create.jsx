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
import { syncAllActiveCartGoalOffersToShopMetafield } from "../utils/cartGoalMetafields.server";
import CartGoalForm from "./components/offers-form/CartGoalForm";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";

  // Ensure Cart Goal Master Discount node exists in Shopify Admin
  let masterStatus = null;
  try {
    masterStatus = await ensureMasterDiscounts(admin);
  } catch (err) {
    console.warn("[CartGoalCreate:Loader] Could not verify master discounts:", err);
  }

  const shopTimezone = await getShopTimezone(admin, shop);
  if (shop && shopTimezone) {
    setShopTimezoneCache(shop, shopTimezone);
  }
  const timezoneAbbr = getTimezoneAbbr(shopTimezone);
  const currentTime = getShopCurrentTime(shopTimezone);

  const cleanShop = shop.replace(".myshopify.com", "");

  // Fetch count of existing Cart Goal offers for clean auto-titling
  const cartGoalCount = await prisma.offer.count({
    where: {
      type: "CART_GOAL",
      OR: [
        { shop },
        { shop: cleanShop },
        { shop: `${cleanShop}.myshopify.com` },
      ],
    },
  });

  // Check if there is already an existing or active Cart Goal offer
  const existingActiveOffer = await prisma.offer.findFirst({
    where: {
      type: "CART_GOAL",
      status: { not: "DEACTIVATED" },
      OR: [
        { shop },
        { shop: cleanShop },
        { shop: `${cleanShop}.myshopify.com` },
      ],
    },
    select: { id: true, numericId: true, title: true, status: true },
    orderBy: { createdAt: "desc" },
  });

  // Fetch saved widget settings for live preview sync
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
    console.warn("[CartGoalCreate:Loader] Failed to fetch cart_goal_widget_settings:", e);
  }

  return {
    shopTimezone,
    timezoneAbbr,
    currentTime,
    shop,
    shopCurrency,
    nextOfferNumber: cartGoalCount + 1,
    hasExistingActiveOffer: Boolean(existingActiveOffer),
    existingActiveOffer,
    isFunctionDeployed: Boolean(masterStatus?.cartGoalMaster),
    widgetSettings,
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const cleanShop = shop.replace(".myshopify.com", "");
  const formData = await request.formData();

  const title = (formData.get("title") || "").trim();
  const widgetTitle = (formData.get("widgetTitle") || "").trim();
  const status = formData.get("status") || "ACTIVE";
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
    const numericId = Date.now().toString();
    const discountNodeId = `gid://shopify/DiscountAutomaticNode/${numericId}`;

    const duplicateConflict = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cart_goal:${cleanShop}`}))`;

      const existingActiveOffer = await tx.offer.findFirst({
        where: {
          type: "CART_GOAL",
          status: { not: "DEACTIVATED" },
          OR: [
            { shop },
            { shop: cleanShop },
            { shop: `${cleanShop}.myshopify.com` },
          ],
        },
        select: { id: true, title: true },
      });
      if (existingActiveOffer) {
        return existingActiveOffer;
      }

      await tx.offer.create({
        data: {
          shop,
          discountId: discountNodeId,
          numericId,
          title,
          type: "CART_GOAL",
          status,
          combinesWithOrder: true,
          combinesWithProduct: true,
          combinesWithShipping: true,
          startsAt: effectiveStartsAt,
          endsAt: effectiveEndsAt,
          configuration: JSON.stringify(configuration),
        },
      });
      return null;
    });

    if (duplicateConflict) {
      return {
        error: `A Cart Goal campaign ("${duplicateConflict.title}") already exists for this store. Only 1 Cart Goal campaign is allowed. Please edit or delete the existing campaign.`,
      };
    }

    // Ensure Master Automatic Discount exists in Shopify Admin before syncing collectionIds
    await ensureMasterDiscounts(admin).catch((e) => {
      console.warn("[CartGoalCreate:Action] ensureMasterDiscounts non-blocking error:", e.message);
    });

    // Synchronize active Cart Goal offers to shop metafield & master discount config
    const syncRes = await syncAllActiveCartGoalOffersToShopMetafield(admin, shop);
    if (!syncRes.success) {
      return { error: syncRes.error || "Offer was saved, but couldn't sync to your store. Please try saving again." };
    }

    return redirect("/app/offers");
  } catch (err) {
    console.error("[CartGoalCreate:Action] Error creating offer:", err);
    return { error: `Failed to save Cart Goal campaign: ${err.message}` };
  }
};

export default function CartGoalCreateRoute() {
  const loaderData = useLoaderData();
  return <CartGoalForm mode="create" {...loaderData} />;
}
