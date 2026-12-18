import { useLoaderData, redirect } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  getShopTimezone,
  formatDateInShopTimezone,
  formatTimeInShopTimezone,
  getTimezoneAbbr,
  dateToShopISO,
  setShopTimezoneCache,
  computeOfferStatus,
} from "../utils/timezone";
import { ensureMasterDiscounts } from "../utils/masterDiscount.server";
import {
  syncAllActiveBogoOffersToShopMetafield,
  removeBogoMetafieldFromProducts,
  getBogoBuyProducts,
} from "../utils/bogoMetafields.server";
import { getActiveMainProductsMap, checkMainProductConflicts, validateAndPrepareOfferActivation } from "../utils/productConflicts.server";
import { checkThemeBlockStatus } from "../utils/themeBlockStatus.server";
import BogoForm from "./components/offers-form/BogoForm";

export const loader = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const { id: numericId } = params;

  if (!numericId) {
    return redirect("/app/offers");
  }

  // Ensure BOGO Master Discount exists in Shopify Admin
  try {
    await ensureMasterDiscounts(admin);
  } catch (err) {
    console.warn("[BogoEdit:Loader] Could not verify master discounts:", err);
  }

  const shopTimezone = await getShopTimezone(admin, shop);
  if (shop && shopTimezone) {
    setShopTimezoneCache(shop, shopTimezone);
  }
  const timezoneAbbr = getTimezoneAbbr(shopTimezone);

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

  const cleanShop = shop.replace(".myshopify.com", "");
  const offer = await prisma.offer.findFirst({
    where: {
      type: "BOGO",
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
            { discountId: `gid://shopify/BogoOffer/${numericId}` },
          ],
        },
      ],
    },
  });

  if (!offer) {
    return redirect("/app/offers");
  }

  let buyProducts = [];
  try {
    if (offer.mainProducts) {
      buyProducts = JSON.parse(offer.mainProducts);
    }
  } catch {
    buyProducts = [];
  }

  let getProducts = [];
  try {
    if (offer.subProducts) {
      getProducts = JSON.parse(offer.subProducts);
    }
  } catch {
    getProducts = [];
  }

  let config = {};
  try {
    if (offer.configuration) {
      config = JSON.parse(offer.configuration);
    }
  } catch {
    config = {};
  }

  // Hydrate product details (title, handle, image, price) from Shopify GraphQL
  const allProductIds = [
    ...new Set([
      ...buyProducts.map((p) => p.id),
      ...getProducts.map((p) => p.id),
    ]),
  ].filter(Boolean);

  let productsMap = {};
  if (allProductIds.length > 0) {
    try {
      const prodRes = await admin.graphql(
        `#graphql
        query GetBogoProductDetails($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on Product {
              id
              title
              handle
              featuredImage {
                url
              }
              variants(first: 50) {
                nodes {
                  id
                  title
                  price
                }
              }
            }
          }
        }`,
        { variables: { ids: allProductIds } }
      );
      const prodJson = await prodRes.json();
      const nodes = prodJson.data?.nodes || [];
      nodes.forEach((n) => {
        if (n && n.id) {
          const rawPrice = n.variants?.nodes?.[0]?.price;
          const price = rawPrice
            ? (String(rawPrice).startsWith("$") ? String(rawPrice) : `$${rawPrice}`)
            : "";
          productsMap[n.id] = {
            title: n.title,
            handle: n.handle || "",
            image: n.featuredImage?.url || "",
            price,
            variants: n.variants?.nodes?.map((v) => ({ id: v.id, title: v.title, price: v.price })) || [],
          };
        }
      });
    } catch (err) {
      console.warn("[BogoEdit:Loader] Error fetching product details from Shopify:", err);
    }
  }

  const enrichedBuyProducts = buyProducts.map((p) => {
    const details = productsMap[p.id] || {};
    return {
      id: p.id,
      title: details.title || p.title || "",
      handle: details.handle || p.handle || "",
      image: details.image || p.image || "",
      price: details.price || p.price || "",
      variants: p.variants && p.variants.length > 0
        ? p.variants.map((v) => {
          const vObj = details.variants?.find((dv) => dv.id === (typeof v === "object" ? v.id : v));
          return {
            id: typeof v === "object" ? v.id : v,
            title: vObj?.title || (typeof v === "object" ? v.title : "") || "Default Title",
            price: vObj?.price || (typeof v === "object" ? v.price : "") || "",
          };
        })
        : details.variants || [],
    };
  });

  const enrichedGetProducts = getProducts.map((p) => {
    const details = productsMap[p.id] || {};
    return {
      id: p.id,
      title: details.title || p.title || "",
      handle: details.handle || p.handle || "",
      image: details.image || p.image || "",
      price: details.price || p.price || "",
      variants: p.variants && p.variants.length > 0
        ? p.variants.map((v) => {
          const vObj = details.variants?.find((dv) => dv.id === (typeof v === "object" ? v.id : v));
          return {
            id: typeof v === "object" ? v.id : v,
            title: vObj?.title || (typeof v === "object" ? v.title : "") || "Default Title",
            price: vObj?.price || (typeof v === "object" ? v.price : "") || "",
          };
        })
        : details.variants || [],
    };
  });

  const inferredDealType = config.dealType || (
    (getProducts && getProducts.length > 0) || (offer.percentage && offer.percentage !== 100)
      ? "BUY_X_GET_Y"
      : "BOGO"
  );

  const inferredDiscountValue = config.discountValue ?? (
    offer.percentage !== null && offer.percentage !== undefined
      ? offer.percentage
      : (inferredDealType === "BOGO" ? 100 : 50)
  );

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
    offerType: "BOGO",
    excludeNumericId: numericId,
    excludeDiscountId: offer.discountId,
  });
  const usedMainProducts = Array.from(usedMainMap.entries()).map(([numId, info]) => ({
    numericId: numId,
    offerTitle: info.offerTitle,
    offerType: info.offerType,
    offerNumericId: info.numericId,
    editUrl: `/app/offers/bogo/edit/${info.numericId}`,
  }));

  // Check if theme app block for BOGO Deals is added
  const themeBlockStatus = await checkThemeBlockStatus(admin, "bogo", shop);

  return {
    offer: {
      id: offer.id,
      numericId: offer.numericId,
      discountId: offer.discountId,
      title: offer.title,
      widgetTitle: offer.widgetTitle || "",
      status: offer.status,
      computedStatus,
      dealType: inferredDealType,
      sameItem: config.sameItem !== undefined ? Boolean(config.sameItem) : inferredDealType !== "BUY_X_GET_Y",
      buyQty: config.buyQty || 1,
      getQty: config.getQty || 1,
      discountType: config.discountType || "PERCENTAGE",
      discountValue: inferredDiscountValue,
      startsAtDate,
      startsAtTime,
      hasEndDate: Boolean(offer.endsAt),
      endsAtDate,
      endsAtTime,
      buyProducts: enrichedBuyProducts,
      getProducts: enrichedGetProducts,
    },
    shopTimezone,
    timezoneAbbr,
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
  const formData = await request.formData();
  const intent = formData.get("intent") || "update";

  const cleanShop = shop.replace(".myshopify.com", "");
  const offer = await prisma.offer.findFirst({
    where: {
      type: "BOGO",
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
            { discountId: `gid://shopify/BogoOffer/${numericId}` },
          ],
        },
      ],
    },
  });

  if (!offer) {
    return redirect("/app/offers");
  }

  // Handle Deactivate
  if (intent === "deactivate") {
    try {
      await prisma.offer.update({
        where: { id: offer.id },
        data: { status: "EXPIRED" },
      });
      const buyProducts = getBogoBuyProducts(offer);
      if (buyProducts.length > 0) {
        await removeBogoMetafieldFromProducts(admin, buyProducts);
      }
      const syncResult = await syncAllActiveBogoOffersToShopMetafield(admin);
      if (syncResult && syncResult.success === false) {
        return { error: syncResult.error || "Failed to sync BOGO deactivation to Shopify." };
      }
      return { success: "deactivated" };
    } catch (err) {
      console.error("[BogoEdit:DeactivateAction] Error:", err);
      return { error: err instanceof Error ? err.message : "Failed to deactivate offer." };
    }
  }

  // Handle Activate
  if (intent === "activate") {
    try {
      const check = await validateAndPrepareOfferActivation({ shop, admin, offer });
      if (!check.ok) {
        return { error: check.error };
      }
      await prisma.offer.update({
        where: { id: offer.id },
        data: check.updateData,
      });
      const syncResult = await syncAllActiveBogoOffersToShopMetafield(admin);
      if (syncResult && syncResult.success === false) {
        await prisma.offer.update({ where: { id: offer.id }, data: { status: offer.status, startsAt: offer.startsAt } }).catch(() => { });
        return { error: syncResult.error || "Failed to sync BOGO activation to Shopify." };
      }
      return { success: "activated" };
    } catch (err) {
      console.error("[BogoEdit:ActivateAction] Error:", err);
      return { error: err instanceof Error ? err.message : "Failed to activate offer." };
    }
  }

  // Handle Deletion
  if (intent === "delete") {
    try {
      const buyProducts = getBogoBuyProducts(offer);
      await prisma.offer.delete({ where: { id: offer.id } });
      if (buyProducts.length > 0) {
        await removeBogoMetafieldFromProducts(admin, buyProducts);
      }
      const syncResult = await syncAllActiveBogoOffersToShopMetafield(admin);
      if (syncResult && syncResult.success === false) {
        return { error: syncResult.error || "Offer deleted, but failed to sync BOGO rules to Shopify. Please run Sync Discounts in Settings." };
      }
      return redirect("/app/offers?deleted=true");
    } catch (err) {
      console.error("[BogoEdit:DeleteAction] Error:", err);
      return { error: "Failed to delete promotion. " + (err.message || "") };
    }
  }

  // Handle Update
  const title = (formData.get("title") || "").trim();
  const widgetTitle = (formData.get("widgetTitle") || "").trim();
  const dealType = formData.get("dealType") || "BOGO";
  const buyQty = Math.max(1, parseInt(formData.get("buyQty") || "1", 10));
  const getQty = Math.max(1, parseInt(formData.get("getQty") || "1", 10));
  const discountType = formData.get("discountType") || "PERCENTAGE";
  const discountValue = dealType === "BOGO" ? 100 : Math.max(0, parseFloat(formData.get("discountValue") || "100"));
  const bogoSameItem = formData.get("bogoSameItem") !== "false";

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

  // Conflict Check (allow draft saves for EXPIRED/DEACTIVATED offers)
  if (offer.status !== "EXPIRED" && offer.status !== "DEACTIVATED") {
    const conflictCheck = await checkMainProductConflicts({
      products: buyProducts,
      shop: session?.shop,
      offerType: "BOGO",
      excludeNumericId: numericId,
      excludeDiscountId: offer.discountId,
    });
    if (conflictCheck.hasConflict) {
      const names = conflictCheck.conflictingProducts
        .map((cp) => `"${cp.title || cp.numericId}" (in offer: "${cp.offerTitle}")`)
        .join(", ");
      return {
        error: `${names} already has an active promotion. A product can only have one active promotion at a time.`,
      };
    }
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

  const configuration = {
    dealType,
    buyQty: dealType === "BOGO" ? 1 : buyQty,
    getQty: dealType === "BOGO" ? 1 : getQty,
    discountType: dealType === "BOGO" ? "PERCENTAGE" : discountType,
    discountValue,
    sameItem: dealType === "BUY_X_GET_Y" ? false : dealType === "BUY_X_GET_X" ? true : bogoSameItem,
  };

  try {
    const oldBuyProducts = getBogoBuyProducts(offer);

    await prisma.offer.update({
      where: { id: offer.id },
      data: {
        title,
        widgetTitle: widgetTitle || null,
        status: offer.status,
        percentage: discountType === "PERCENTAGE" ? discountValue : 0,
        startsAt: effectiveStartsAt ? new Date(effectiveStartsAt) : new Date(),
        endsAt: effectiveEndsAt ? new Date(effectiveEndsAt) : null,
        mainProducts: JSON.stringify(buyProducts),
        subProducts: needsRewardProduct ? JSON.stringify(getProducts) : null,
        configuration: JSON.stringify(configuration),
      },
    });

    // Cleanup old products no longer in this offer
    const newProductIds = new Set(buyProducts.map((p) => String(p.id).split("/").pop()));
    const removedProducts = oldBuyProducts.filter((p) => {
      const pid = String(p.id).split("/").pop();
      return !newProductIds.has(pid);
    });
    if (removedProducts.length > 0) {
      await removeBogoMetafieldFromProducts(admin, removedProducts);
    }

    // Sync active offers
    const syncResult = await syncAllActiveBogoOffersToShopMetafield(admin);
    if (syncResult && syncResult.success === false) {
      return { error: syncResult.error || "Failed to sync updated BOGO rules to Shopify. Please try again." };
    }

    return { success: "saved" };
  } catch (err) {
    console.error("[BogoEdit:UpdateAction] Error:", err);
    return { error: "Failed to update promotion. " + (err.message || "") };
  }
};


export default function BogoEdit() {
  const loaderData = useLoaderData();
  return <BogoForm mode="edit" {...loaderData} />;
}
