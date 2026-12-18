import {
    useLoaderData,
    redirect,
} from "react-router";
import { authenticate } from "../shopify.server";
import SelectedProductsForm from "./components/offers-form/SelectedProductsForm";
import prisma from "../db.server";
import {
    getShopTimezone,
    getTimezoneAbbr,
    formatDateInShopTimezone,
    formatTimeInShopTimezone,
    dateToShopISO,
    setShopTimezoneCache,
} from "../utils/timezone";
import {
    syncAllActiveSelectedOffersToShopMetafield,
    removeSelectedMetafieldFromProducts,
    getSelectedTargetProductsFromOffer,
    toProductGid,
} from "../utils/selectedOffersMetafields.server";
import { getActiveMainProductsMap, checkMainProductConflicts, validateAndPrepareOfferActivation } from "../utils/productConflicts.server";
import { syncRecentOrdersFromShopify } from "../utils/orders.server";
import { checkThemeBlockStatus } from "../utils/themeBlockStatus.server";

export const loader = async ({ request, params }) => {
    const t0 = performance.now();
    const { admin, session } = await authenticate.admin(request);
    const numericId = params.id;
    const shop = session?.shop || "";


    // Fetch offer from DB (Master Engine architecture: DB is the single source of truth)
    const cleanShop = shop.replace(".myshopify.com", "");
    const [dbFallback, shopTimezoneRes] = await Promise.all([
        prisma.offer.findFirst({
            where: {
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
                            { discountId: `gid://shopify/SelectedOffer/${numericId}` },
                            { discountId: `gid://shopify/DiscountAutomaticNode/${numericId}` },
                        ],
                    },
                ],
            },
            include: {
                orders: {
                    take: 5,
                    orderBy: { createdAt: "desc" },
                },
            },
        }),
        getShopTimezone(admin, shop),
    ]);

    if (!dbFallback) {
        throw new Response("Selected Product Offer Not Found", { status: 404 });
    }

    const shopTimezone = shopTimezoneRes || "UTC";
    if (shop && shopTimezone) setShopTimezoneCache(shop, shopTimezone);

    // Fetch widget settings and sync recent orders in background
    let widgetSettings = null;
    let shopCurrency = "";
    try {
        const metaRes = await admin.graphql(
            `#graphql
            query GetSelectedWidgetSettings {
                shop {
                    currencyCode
                    metafield(namespace: "stack_up", key: "selected_widget_settings") {
                        value
                    }
                }
            }`
        );
        const metaJson = await metaRes.json();
        shopCurrency = metaJson.data?.shop?.currencyCode || "";
        const rawWidgetMetafield = metaJson.data?.shop?.metafield?.value;
        if (rawWidgetMetafield) {
            try {
                widgetSettings = JSON.parse(rawWidgetMetafield);
            } catch {
                // Invalid widget settings JSON should fall back to defaults.
            }
        }
    } catch (e) {
        console.warn("Could not query widget settings:", e);
    }

    if (shop) {
        syncRecentOrdersFromShopify(admin, shop).catch((e) =>
            console.warn("Could not sync recent orders in edit loader:", e)
        );
    }

    let rawTargets = [];
    let rawOffered = [];
    try {
        rawTargets = JSON.parse(dbFallback.targetProducts || "[]");
        rawOffered = JSON.parse(dbFallback.offeredProducts || dbFallback.products || "[]");
    } catch {
        // Use empty product selections if stored JSON is malformed.
    }

    const allProductIds = [
        ...new Set([
            ...rawTargets.map((p) => p.id),
            ...rawOffered.map((p) => p.id),
        ]),
    ].filter(Boolean);

    // Fetch live product details including variants from Shopify GraphQL
    const productsMap = {};
    if (allProductIds.length > 0) {
        try {
            const prodResponse = await admin.graphql(
                `#graphql
                query GetProductDetails($ids: [ID!]!) {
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
                                    price
                                }
                            }
                        }
                    }
                }`,
                { variables: { ids: allProductIds } }
            );
            const prodJson = await prodResponse.json();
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
                        variants: n.variants?.nodes?.map((v) => ({ id: v.id })) || [],
                    };
                }
            });
        } catch (err) {
            console.warn("Could not query live product details:", err);
        }
    }

    const initialTargetProducts = rawTargets.map((p) => {
        const live = productsMap[p.id];
        const savedVariantIds = Array.isArray(p.variants) && p.variants.length > 0
            ? new Set(p.variants.map((v) => String(typeof v === "object" ? v.id : v)))
            : null;
        const filteredVariants = savedVariantIds && live?.variants
            ? live.variants.filter((v) => savedVariantIds.has(String(v.id)))
            : (live?.variants || p.variants || []);
        return {
            id: p.id,
            title: live?.title || p.title || `Product (${String(p.id).split("/").pop()})`,
            handle: live?.handle || p.handle || "",
            image: live?.image || p.image || "",
            price: live?.price || p.price || "",
            variants: filteredVariants,
        };
    });

    const initialOfferedProducts = rawOffered.map((p) => {
        const live = productsMap[p.id];
        const savedVariantIds = Array.isArray(p.variants) && p.variants.length > 0
            ? new Set(p.variants.map((v) => String(typeof v === "object" ? v.id : v)))
            : null;
        const filteredVariants = savedVariantIds && live?.variants
            ? live.variants.filter((v) => savedVariantIds.has(String(v.id)))
            : (live?.variants || p.variants || []);
        return {
            id: p.id,
            title: live?.title || p.title || `Product (${String(p.id).split("/").pop()})`,
            handle: live?.handle || p.handle || "",
            image: live?.image || p.image || "",
            price: live?.price || p.price || "",
            quantity: Math.max(1, parseInt(p.quantity, 10) || 1),
            variants: filteredVariants,
        };
    });

    const tEnd = performance.now();

    // Check if theme app block for Selected Products / Add-ons is added to theme
    const themeBlockStatus = await checkThemeBlockStatus(admin, "selected", shop);

    // Load products already used as Main/Target in OTHER active offers
    const usedMainMap = await getActiveMainProductsMap({
        shop,
        offerType: "SELECTED",
        excludeDiscountId: dbFallback.discountId,
        excludeNumericId: numericId,
    });
    const usedMainProducts = Array.from(usedMainMap.entries()).map(([numId, info]) => ({
        numericId: numId,
        offerTitle: info.offerTitle,
        offerType: info.offerType,
        offerNumericId: info.numericId,
        editUrl:
            info.offerType === "PAIRED"
                ? `/app/offers/paired/edit/${info.numericId}`
                : `/app/offers/selected/edit/${info.numericId}`,
    }));

    const startsAtDate = dbFallback.startsAt ? formatDateInShopTimezone(dbFallback.startsAt, shopTimezone) : "";
    const startsAtTime = dbFallback.startsAt ? formatTimeInShopTimezone(dbFallback.startsAt, shopTimezone, "00:00:00") : "00:00:00";
    const endsAtDate = dbFallback.endsAt ? formatDateInShopTimezone(dbFallback.endsAt, shopTimezone) : "";
    const endsAtTime = dbFallback.endsAt ? formatTimeInShopTimezone(dbFallback.endsAt, shopTimezone, "23:59:59") : "23:59:59";

    return {
        numericId,
        discountNodeId: dbFallback.discountId || `gid://shopify/SelectedOffer/${numericId}`,
        shopifyStatus: dbFallback.status || "ACTIVE",
        title: dbFallback.title || "",
        widgetTitle: dbFallback.widgetTitle || "",
        percentage: String(dbFallback.percentage || "10"),
        combinesWith: {
            orderDiscounts: Boolean(dbFallback.combinesWithOrder),
            productDiscounts: Boolean(dbFallback.combinesWithProduct),
            shippingDiscounts: Boolean(dbFallback.combinesWithShipping),
        },
        startsAtDate,
        startsAtTime,
        endsAtDate,
        endsAtTime,
        startsAt: startsAtDate,
        endsAt: endsAtDate,
        hasEndDate: Boolean(dbFallback.endsAt),
        shopTimezone,
        timezoneAbbr: getTimezoneAbbr(shopTimezone),
        initialTargetProducts,
        initialOfferedProducts,
        usedMainProducts,
        widgetSettings,
        analytics: {
            usageCount: dbFallback.usageCount || 0,
            totalRevenue: dbFallback.totalRevenue || 0,
            totalDiscountAmount: dbFallback.totalDiscountAmount || 0,
            recentOrders: dbFallback.orders || [],
        },
        themeBlockStatus,
        shop,
        shopCurrency,
    };
};

export const action = async ({ request, params }) => {
    const { admin, session } = await authenticate.admin(request);
    const numericId = params.id;
    const shop = session?.shop || "";
    const cleanShop = shop.replace(".myshopify.com", "");
    const formData = await request.formData();
    const intent = formData.get("intent") || "update";

    const offerWhere = {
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
                    { discountId: `gid://shopify/SelectedProductOffer/${numericId}` },
                    { discountId: `gid://shopify/DiscountAutomaticNode/${numericId}` },
                    { id: numericId },
                ],
            },
        ],
    };

    // Deactivate offer
    if (intent === "deactivate") {
        try {
            const existing = await prisma.offer.findFirst({ where: offerWhere });
            if (existing) {
                const targets = getSelectedTargetProductsFromOffer(existing);
                if (targets.length > 0) {
                    await removeSelectedMetafieldFromProducts(admin, targets.map((p) => p.id));
                }
            }
            await prisma.offer.updateMany({
                where: offerWhere,
                data: { status: "EXPIRED" },
            });
            const syncResult = await syncAllActiveSelectedOffersToShopMetafield(admin);
            if (syncResult && syncResult.success === false) {
                return { error: syncResult.error || "Failed to sync Selected Products deactivation to Shopify." };
            }
            return { success: "deactivated" };
        } catch (err) {
            return { error: err instanceof Error ? err.message : "Failed to deactivate offer." };
        }
    }

    // Activate offer
    if (intent === "activate") {
        try {
            const existing = await prisma.offer.findFirst({ where: offerWhere });
            const check = await validateAndPrepareOfferActivation({ shop, admin, offer: existing });
            if (!check.ok) {
                return { error: check.error };
            }
            await prisma.offer.updateMany({
                where: offerWhere,
                data: check.updateData,
            });
            const syncResult = await syncAllActiveSelectedOffersToShopMetafield(admin);
            if (syncResult && syncResult.success === false) {
                if (existing) {
                    await prisma.offer.updateMany({ where: offerWhere, data: { status: existing.status, startsAt: existing.startsAt } }).catch(() => { });
                }
                return { error: syncResult.error || "Failed to sync Selected Products activation to Shopify." };
            }
            return { success: "activated" };
        } catch (err) {
            return { error: err instanceof Error ? err.message : "Failed to activate offer." };
        }
    }

    // Delete offer
    if (intent === "delete") {
        try {
            const existing = await prisma.offer.findFirst({ where: offerWhere });
            if (existing) {
                const targets = getSelectedTargetProductsFromOffer(existing);
                if (targets.length > 0) {
                    await removeSelectedMetafieldFromProducts(admin, targets.map((p) => p.id));
                }
            }
            await prisma.offer.deleteMany({
                where: offerWhere,
            });
            const syncResult = await syncAllActiveSelectedOffersToShopMetafield(admin);
            if (syncResult && syncResult.success === false) {
                return { error: syncResult.error || "Offer deleted, but failed to sync Selected Products rules to Shopify. Please run Sync Discounts in Settings." };
            }
            return redirect("/app/offers?deleted=true");
        } catch (err) {
            return { error: err instanceof Error ? err.message : "Failed to delete offer." };
        }
    }

    // Update offer
    if (intent === "update") {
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
            return { error: "Please select at least one Recommended Add-On Product." };
        }

        // Conflict Guard: Ensure target products are not already used in other active offers (allow draft saves for EXPIRED/DEACTIVATED offers)
        const currentOffer = await prisma.offer.findFirst({ where: offerWhere, select: { status: true } });
        if (currentOffer?.status !== "EXPIRED" && currentOffer?.status !== "DEACTIVATED") {
            const conflictCheck = await checkMainProductConflicts({
                products: targetProducts,
                shop: session?.shop,
                offerType: "SELECTED",
                excludeNumericId: numericId,
            });
            if (conflictCheck.hasConflict) {
                const names = conflictCheck.conflictingProducts
                    .map((cp) => `"${cp.title || cp.numericId}" (in offer: "${cp.offerTitle}")`)
                    .join(", ");
                return {
                    error: `${names} already has an active offer. To use it in this offer, please deactivate or remove it from the existing offer first.`,
                };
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
        const effectiveEndsAt = hasEndDate && endsAtDate ? dateToShopISO(endsAtDate, endsAtTime, shopTimezone) : null;

        try {
            const existing = await prisma.offer.findFirst({ where: offerWhere });
            if (existing) {
                const oldTargets = getSelectedTargetProductsFromOffer(existing);
                const newTargetGids = new Set(sanitizedTargetProducts.map((p) => toProductGid(p.id)));
                const removedGids = oldTargets.map((p) => toProductGid(p.id)).filter((gid) => !newTargetGids.has(gid));
                if (removedGids.length > 0) {
                    await removeSelectedMetafieldFromProducts(admin, removedGids);
                }
            }

            await prisma.offer.updateMany({
                where: offerWhere,
                data: {
                    title,
                    widgetTitle: widgetTitle || null,
                    percentage,
                    combinesWithOrder,
                    combinesWithProduct,
                    combinesWithShipping,
                    startsAt: effectiveStartsAt ? new Date(effectiveStartsAt) : undefined,
                    endsAt: effectiveEndsAt ? new Date(effectiveEndsAt) : null,
                    targetProducts: JSON.stringify(sanitizedTargetProducts),
                    offeredProducts: JSON.stringify(sanitizedOfferedProducts),
                },
            });
            // Sync Shop Metafield for instant storefront rendering & checkout evaluation
            const syncResult = await syncAllActiveSelectedOffersToShopMetafield(admin);
            if (syncResult && syncResult.success === false) {
                return { error: syncResult.error || "Failed to sync updated Selected Products rules to Shopify. Please try again." };
            }

            return { success: "saved" };
        } catch (err) {
            console.error("-------------------> [SelectedProducts: UpdateAction] Update error:", err);
            return {
                error: err instanceof Error ? err.message : "Failed to update offer.",
            };
        }
    }

    return null;
};

export default function EditSelectedProductOffer() {
  const loaderData = useLoaderData();
  return <SelectedProductsForm mode="edit" {...loaderData} />;
}
