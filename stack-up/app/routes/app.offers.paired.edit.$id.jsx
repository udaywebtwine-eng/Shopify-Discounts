import { useLoaderData, redirect } from "react-router";
import { authenticate } from "../shopify.server";
import PairedProductsForm from "./components/offers-form/PairedProductsForm";
import prisma from "../db.server";
import {
    getShopTimezone,
    formatDateInShopTimezone,
    formatTimeInShopTimezone,
    getTimezoneAbbr,
    dateToShopISO,
    setShopTimezoneCache,
} from "../utils/timezone";
import {
    syncAllActiveOffersToShopMetafield,
    removePairedMetafieldFromProducts,
    getMainProductsFromOffer,
    toProductGid,
} from "../utils/bundleMetafields.server";
import { getActiveMainProductsMap, checkMainProductConflicts, validateAndPrepareOfferActivation } from "../utils/productConflicts.server";
import { syncRecentOrdersFromShopify } from "../utils/orders.server";
import { checkThemeBlockStatus } from "../utils/themeBlockStatus.server";

export const loader = async ({ request, params }) => {
    const t0 = performance.now();
    const { admin, session } = await authenticate.admin(request);
    const numericId = params.id;
    const shop = session?.shop || "";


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
                            { discountId: `gid://shopify/PairedOffer/${numericId}` },
                            { discountId: `gid://shopify/DiscountAutomaticNode/${numericId}` },
                            { id: numericId },
                        ],
                    },
                ],
            },
        }),
        getShopTimezone(admin, shop).catch(() => "UTC"),
    ]);

    if (!dbFallback) {
        console.error("-------------------> [EditLoader] Offer not found in DB for numericId:", numericId);
        throw new Response("Offer Not Found", { status: 404 });
    }

    const shopTimezone = shopTimezoneRes || "UTC";
    if (shop && shopTimezone) setShopTimezoneCache(shop, shopTimezone);

    let widgetSettings = null;
    let shopCurrency = "";
    try {
        const metaRes = await admin.graphql(
            `#graphql
            query GetPairedWidgetSettings {
                shop {
                    currencyCode
                    metafield(namespace: "stack_up", key: "paired_widget_settings") {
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
                if (
                    !widgetSettings?.content?.heading ||
                    widgetSettings?.content?.heading === "Frequently Bought Together"
                ) {
                    if (!widgetSettings.content) widgetSettings.content = {};
                    widgetSettings.content.heading = "{widgettitle}";
                }
            } catch { // eslint-disable-line no-empty
            }
        }
    } catch (e) {
        console.warn("Could not query widget settings:", e);
    }

    let parsedMain = [];
    let parsedSub = [];
    try { parsedMain = JSON.parse(dbFallback.mainProducts || "[]"); } catch { /* eslint-disable-line no-empty */ }
    try { parsedSub = JSON.parse(dbFallback.subProducts || "[]"); } catch { /* eslint-disable-line no-empty */ }

    const discountNode = {
        id: dbFallback.discountId || `gid://shopify/PairedOffer/${numericId}`,
        discount: {
            title: dbFallback.title,
            status: dbFallback.status || "ACTIVE",
            startsAt: dbFallback.startsAt ? dbFallback.startsAt.toISOString() : null,
            endsAt: dbFallback.endsAt ? dbFallback.endsAt.toISOString() : null,
            combinesWith: {
                orderDiscounts: dbFallback.combinesWithOrder,
                productDiscounts: dbFallback.combinesWithProduct,
                shippingDiscounts: dbFallback.combinesWithShipping,
            },
        },
        metafield: {
            id: null,
            value: JSON.stringify({
                discountType: "PAIRED_PRODUCTS",
                percentage: dbFallback.percentage,
                title: dbFallback.title,
                widgetTitle: dbFallback.widgetTitle || "",
                mainProductIds: parsedMain.map((p) => p.id),
                subProductIds: parsedSub.map((p) => p.id),
                mainProducts: parsedMain,
                subProducts: parsedSub,
            }),
        },
    };

    const disc = discountNode.discount;
    let config = {};
    try {
        config = JSON.parse(discountNode.metafield?.value || "{}");
    } catch {
        config = {};
    }

    const mainProductIds = config.mainProductIds || [];
    const subProductIds = config.subProductIds || [];
    const allProductIds = [...new Set([...mainProductIds, ...subProductIds])];

    // Parallelize: Product details fetch + order syncing
    const [prodResponse] = await Promise.all([
        allProductIds.length > 0
            ? admin.graphql(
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
            ).then((res) => res.json()).catch(() => ({ data: { nodes: [] } }))
            : Promise.resolve({ data: { nodes: [] } }),
        session?.shop
            ? syncRecentOrdersFromShopify(admin, session.shop).catch(() => 0)
            : Promise.resolve(0),
    ]);

    let productsMap = {};
    const nodes = prodResponse?.data?.nodes || [];
    nodes.forEach((n) => {
        if (n && n.id) {
            const rawPrice = n.variants?.nodes?.[0]?.price;
            const price = rawPrice ? String(rawPrice) : "";
            productsMap[n.id] = {
                title: n.title,
                handle: n.handle || "",
                image: n.featuredImage?.url || "",
                price,
                variants: n.variants?.nodes?.map((v) => ({ id: v.id })) || [],
            };
        }
    });

    const mainProductQtyMap = {};
    if (Array.isArray(config.mainProducts)) {
        config.mainProducts.forEach((item) => {
            if (item?.id) mainProductQtyMap[item.id] = Number(item.quantity) || 1;
        });
    }

    const subProductQtyMap = {};
    if (Array.isArray(config.subProducts)) {
        config.subProducts.forEach((item) => {
            if (item?.id) subProductQtyMap[item.id] = Number(item.quantity) || 1;
        });
    }

    const mainProductVariantMap = {};
    if (Array.isArray(config.mainProducts)) {
        config.mainProducts.forEach((item) => {
            if (item?.id && Array.isArray(item.variants) && item.variants.length > 0) {
                mainProductVariantMap[item.id] = new Set(item.variants.map((v) => String(typeof v === "object" ? v.id : v)));
            }
        });
    }

    const subProductVariantMap = {};
    if (Array.isArray(config.subProducts)) {
        config.subProducts.forEach((item) => {
            if (item?.id && Array.isArray(item.variants) && item.variants.length > 0) {
                subProductVariantMap[item.id] = new Set(item.variants.map((v) => String(typeof v === "object" ? v.id : v)));
            }
        });
    }

    const initialMainProducts = mainProductIds.map((id) => {
        const prod = productsMap[id];
        const savedVariantIds = mainProductVariantMap[id];
        const filteredVariants = savedVariantIds && prod?.variants
            ? prod.variants.filter((v) => savedVariantIds.has(String(v.id)))
            : (prod?.variants || []);
        return {
            id,
            title: prod?.title || `Product (${id.split("/").pop()})`,
            handle: prod?.handle || "",
            image: prod?.image || "",
            price: prod?.price || "",
            quantity: mainProductQtyMap[id] || 1,
            variants: filteredVariants,
        };
    });

    const initialSubProducts = subProductIds.map((id) => {
        const prod = productsMap[id];
        const savedVariantIds = subProductVariantMap[id];
        const filteredVariants = savedVariantIds && prod?.variants
            ? prod.variants.filter((v) => savedVariantIds.has(String(v.id)))
            : (prod?.variants || []);
        return {
            id,
            title: prod?.title || `Product (${id.split("/").pop()})`,
            handle: prod?.handle || "",
            image: prod?.image || "",
            price: prod?.price || "",
            quantity: subProductQtyMap[id] || 1,
            variants: filteredVariants,
        };
    });

    // Query DB analytics for this offer
    let dbOffer = null;
    try {
        dbOffer = await prisma.offer.findFirst({
            where: {
                AND: [
                    {
                        OR: [
                            { shop },
                            { shop: cleanShop },
                            { shop: `${cleanShop}.myshopify.com` },
                        ],
                    },
                    { numericId },
                ],
            },
            include: {
                orders: {
                    take: 5,
                    orderBy: { createdAt: "desc" },
                },
            },
        });
    } catch (e) {
        console.warn("Could not query DB for offer analytics:", e);
    }

    const tEnd = performance.now();

    // Check if theme app block for Paired Products / Frequently Bought Together is added
    const themeBlockStatus = await checkThemeBlockStatus(admin, "paired", shop);

    // Load products already used as Main in OTHER active offers (exclude current offer)
    const usedMainMap = await getActiveMainProductsMap({
        shop,
        offerType: "PAIRED",
        excludeDiscountId: discountNode.id,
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

    return {
        numericId,
        discountNodeId: discountNode.id,
        shopifyStatus: disc.status || "ACTIVE",
        title: disc.title || "",
        widgetTitle: config.widgetTitle || dbOffer?.widgetTitle || "",
        percentage: String(config.percentage || "20"),
        combinesWith: disc.combinesWith || {
            orderDiscounts: false,
            productDiscounts: false,
            shippingDiscounts: false,
        },
        startsAt: disc.startsAt ? formatDateInShopTimezone(disc.startsAt, shopTimezone) : "",
        startsAtDate: disc.startsAt ? formatDateInShopTimezone(disc.startsAt, shopTimezone) : "",
        startsAtTime: disc.startsAt ? formatTimeInShopTimezone(disc.startsAt, shopTimezone) : "00:00:00",
        endsAt: disc.endsAt ? formatDateInShopTimezone(disc.endsAt, shopTimezone) : "",
        endsAtDate: disc.endsAt ? formatDateInShopTimezone(disc.endsAt, shopTimezone) : "",
        endsAtTime: disc.endsAt ? formatTimeInShopTimezone(disc.endsAt, shopTimezone) : "23:59:59",
        timezoneAbbr: getTimezoneAbbr(shopTimezone),
        hasEndDate: Boolean(disc.endsAt),
        shopTimezone,
        initialMainProducts,
        initialSubProducts,
        usedMainProducts,
        analytics: {
            usageCount: dbOffer?.usageCount || 0,
            totalRevenue: dbOffer?.totalRevenue || 0,
            totalDiscountAmount: dbOffer?.totalDiscountAmount || 0,
            recentOrders: dbOffer?.orders || [],
        },
        themeBlockStatus,
        shop,
        shopCurrency,
        widgetSettings,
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
                    { discountId: `gid://shopify/PairedOffer/${numericId}` },
                    { discountId: `gid://shopify/DiscountAutomaticNode/${numericId}` },
                    { id: numericId },
                ],
            },
        ],
    };

    // Handle Deactivate
    if (intent === "deactivate") {
        try {
            const existing = await prisma.offer.findFirst({ where: offerWhere });
            if (existing) {
                const mains = getMainProductsFromOffer(existing);
                if (mains.length > 0) {
                    await removePairedMetafieldFromProducts(admin, mains.map((p) => p.id));
                }
            }
            await prisma.offer.updateMany({
                where: offerWhere,
                data: { status: "EXPIRED" },
            });
            const syncResult = await syncAllActiveOffersToShopMetafield(admin);
            if (syncResult && syncResult.success === false) {
                return { error: syncResult.error || "Failed to sync Paired Products deactivation to Shopify." };
            }

            // Best-effort cleanup for any legacy discount node in Shopify
            const targetId = formData.get("discountNodeId") || `gid://shopify/DiscountAutomaticNode/${numericId}`;
            if (targetId) {
                admin.graphql(
                    `#graphql
                    mutation DeactivateAutomaticDiscount($id: ID!) {
                      discountAutomaticDeactivate(id: $id) {
                        automaticDiscountNode { id }
                      }
                    }`,
                    { variables: { id: targetId } }
                ).catch(() => { });
            }

            return { success: "deactivated" };
        } catch (err) {
            console.error("-------------------> [EditAction] Error deactivating offer:", err);
            return { error: err instanceof Error ? err.message : "Failed to deactivate offer." };
        }
    }

    // Handle Activate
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
            const syncResult = await syncAllActiveOffersToShopMetafield(admin);
            if (syncResult && syncResult.success === false) {
                if (existing) {
                    await prisma.offer.updateMany({ where: offerWhere, data: { status: existing.status, startsAt: existing.startsAt } }).catch(() => { });
                }
                return { error: syncResult.error || "Failed to sync Paired Products activation to Shopify." };
            }

            // Best-effort cleanup for any legacy discount node in Shopify
            const targetId = formData.get("discountNodeId") || `gid://shopify/DiscountAutomaticNode/${numericId}`;
            if (targetId) {
                admin.graphql(
                    `#graphql
                    mutation ActivateAutomaticDiscount($id: ID!) {
                      discountAutomaticActivate(id: $id) {
                        automaticDiscountNode { id }
                      }
                    }`,
                    { variables: { id: targetId } }
                ).catch(() => { });
            }

            return { success: "activated" };
        } catch (err) {
            console.error("-------------------> [EditAction] Error activating offer:", err);
            return { error: err instanceof Error ? err.message : "Failed to activate offer." };
        }
    }

    // Handle Delete
    if (intent === "delete") {
        try {
            const existing = await prisma.offer.findFirst({ where: offerWhere });
            if (existing) {
                const mains = getMainProductsFromOffer(existing);
                if (mains.length > 0) {
                    await removePairedMetafieldFromProducts(admin, mains.map((p) => p.id));
                }
            }
            await prisma.offer.deleteMany({
                where: offerWhere,
            });
            const syncResult = await syncAllActiveOffersToShopMetafield(admin);
            if (syncResult && syncResult.success === false) {
                return { error: syncResult.error || "Offer deleted, but failed to sync Paired Products rules to Shopify. Please run Sync Discounts in Settings." };
            }

            // Best-effort cleanup for any legacy discount node in Shopify
            const deleteId = formData.get("discountNodeId") || `gid://shopify/DiscountAutomaticNode/${numericId}`;
            if (deleteId) {
                admin.graphql(
                    `#graphql
                    mutation DeleteAutomaticDiscount($id: ID!) {
                      discountAutomaticDelete(id: $id) {
                        deletedAutomaticDiscountId
                      }
                    }`,
                    { variables: { id: deleteId } }
                ).catch(() => { });
            }

            return redirect("/app/offers?deleted=true");
        } catch (err) {
            console.error("-------------------> [EditAction] Error deleting offer:", err);
            return { error: err instanceof Error ? err.message : "Failed to delete offer." };
        }
    }

    // Handle Update
    const title = (formData.get("title") || "").trim();
    const widgetTitle = (formData.get("widgetTitle") || "").trim();
    const percentageStr = formData.get("percentage") || "";
    const percentage = parseFloat(percentageStr);
    const mainProductIdsRaw = formData.get("mainProductIds") || "[]";
    const subProductIdsRaw = formData.get("subProductIds") || "[]";
    const mainProductsRaw = formData.get("mainProducts") || "[]";
    const subProductsRaw = formData.get("subProducts") || "[]";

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

    let mainProductIds = [];
    let subProductIds = [];
    let mainProducts = [];
    let subProducts = [];
    try {
        mainProductIds = JSON.parse(mainProductIdsRaw);
        subProductIds = JSON.parse(subProductIdsRaw);
        mainProducts = JSON.parse(mainProductsRaw);
        subProducts = JSON.parse(subProductsRaw);
    } catch {
        mainProductIds = [];
        subProductIds = [];
        mainProducts = [];
        subProducts = [];
    }

    if (mainProductIds.length === 0) {
        return { error: "Please select at least one Main Product." };
    }

    if (subProductIds.length === 0) {
        return { error: "Please select at least one Sub / Add-on Product." };
    }

    // Conflict Guard: Ensure main products are not already used in other active offers (allow draft saves for EXPIRED/DEACTIVATED offers)
    const currentOffer = await prisma.offer.findFirst({ where: offerWhere, select: { status: true } });
    if (currentOffer?.status !== "EXPIRED" && currentOffer?.status !== "DEACTIVATED") {
        const conflictCheck = await checkMainProductConflicts({
            products: mainProducts,
            shop: session?.shop,
            offerType: "PAIRED",
            excludeDiscountId: `gid://shopify/DiscountAutomaticNode/${numericId}`,
            excludeNumericId: numericId,
        });
        if (conflictCheck.hasConflict) {
            const names = conflictCheck.conflictingProducts
                .map((cp) => `"${cp.title || cp.numericId}" (in offer: "${cp.offerTitle}")`)
                .join(", ");
            return {
                error: `${names} already has an active bundle offer. To use it in this offer, please deactivate or remove it from the existing offer first.`,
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

    const sanitizedMainProducts = mainProducts.map((p) => ({
        id: p.id,
        quantity: Math.max(1, parseInt(p.quantity, 10) || 1),
        variants: Array.isArray(p.variants)
            ? p.variants.map((v) => ({ id: typeof v === "object" ? v.id : v }))
            : [],
    }));

    const sanitizedSubProducts = subProducts.map((p) => ({
        id: p.id,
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
            const oldMains = getMainProductsFromOffer(existing);
            const newGids = new Set(sanitizedMainProducts.map((p) => toProductGid(p.id)));
            const removedProducts = oldMains.filter((p) => !newGids.has(toProductGid(p.id)));
            if (removedProducts.length > 0) {
                await removePairedMetafieldFromProducts(admin, removedProducts.map((p) => p.id));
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
                mainProducts: JSON.stringify(sanitizedMainProducts),
                subProducts: JSON.stringify(sanitizedSubProducts),
            },
        });

        // Sync updated bundle data to Shop Metafield for instant storefront rendering
        const syncResult = await syncAllActiveOffersToShopMetafield(admin);
        if (syncResult && syncResult.success === false) {
            return { error: syncResult.error || "Failed to sync updated Paired Products rules to Shopify. Please try again." };
        }

        return { success: "saved" };
    } catch (err) {
        console.error("-------------------> [Save Edit Failed] Exception:", err);
        return {
            error:
                err instanceof Error
                    ? err.message
                    : "An unexpected error occurred while updating the offer.",
        };
    }
};

export default function PairedProductsEdit() {
    const loaderData = useLoaderData();
    return <PairedProductsForm mode="edit" {...loaderData} />;
}
