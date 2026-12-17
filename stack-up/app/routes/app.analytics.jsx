/* eslint-disable react/prop-types */
import { useState, useEffect } from "react";
import { useLoaderData, useSearchParams, useNavigation } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { syncRecentOrdersFromShopify } from "../utils/orders.server";
import { getBufferedAnalyticsForShop, toDateKeyInTimezone } from "../utils/analyticsBuffer.server";
import { resolveAnalyticsRange, generateChartBuckets, formatDate } from "../utils/dateRange";
import DailyTrendChart from "./components/chart/daily-trend-chart";
import OffersComparisonChart from "./components/chart/offers-comparison-chart";
import OffersTable from "./components/table/offers-table";
import ProductsTable from "./components/table/products-table";
import DatePicker from "./components/DatePicker"

// In-memory currency and shop details cache per shop domain to avoid redundant GraphQL roundtrips
const shopDetailsCache = new Map();

async function getShopDetails(admin, shopDomain) {
    if (shopDomain && shopDetailsCache.has(shopDomain)) {
        return shopDetailsCache.get(shopDomain);
    }
    try {
        const shopRes = await admin.graphql(`#graphql
            query GetShopDetails {
                shop {
                    currencyCode
                    ianaTimezone
                }
            }
        `);
        const shopJson = await shopRes.json();
        const currencyCode = shopJson.data?.shop?.currencyCode || "USD";
        const ianaTimezone = shopJson.data?.shop?.ianaTimezone || "UTC";

        const currencySymbol =
            new Intl.NumberFormat("en-US", {
                style: "currency",
                currency: currencyCode,
                currencyDisplay: "narrowSymbol",
            })
                .formatToParts(0)
                .find((part) => part.type === "currency")?.value || currencyCode;

        const result = { currencyCode, currencySymbol, ianaTimezone };
        if (shopDomain) shopDetailsCache.set(shopDomain, result);
        return result;
    } catch (err) {
        console.warn("Could not query shop details:", err);
        return { currencyCode: "USD", currencySymbol: "$", ianaTimezone: "UTC" };
    }
}

// In-memory product details cache (5 minute TTL) to make range switching instant
const productDetailsCache = new Map();
const PRODUCT_CACHE_TTL_MS = 5 * 60 * 1000;

export const loader = async ({ request }) => {
    const { admin, session } = await authenticate.admin(request);
    const shop = session?.shop || "";
    const url = new URL(request.url);

    // 1. Parallelize shop details (timezone, currency) and background order sync
    const [shopDetails] = await Promise.all([
        getShopDetails(admin, shop),
        shop ? syncRecentOrdersFromShopify(admin, shop).catch((e) => {
            console.warn("Could not sync recent orders in analytics loader:", e);
            return 0;
        }) : Promise.resolve(0),
    ]);
    const { currencyCode, currencySymbol, ianaTimezone } = shopDetails;

    // 2. Resolve date boundaries using local date matching frontend
    const { startDate, endDate, daysCount, rangeKey, activePresetLabel } = resolveAnalyticsRange(
        url.searchParams
    );

    // 3. Parallelize database queries for Paired Offers, Selected Offers, and Order Usages
    const shopName = shop.replace(".myshopify.com", "");
    const shopConditions = [
        { shop },
        { shop: shopName },
        { shop: `${shopName}.myshopify.com` },
    ];

    let allOffers = [];
    let ordersInRange = [];
    let dailyAnalyticsRows = [];

    const dateFilter = {
        gte: startDate,
        lte: endDate,
    };

    const startDay = new Date(`${toDateKeyInTimezone(startDate, ianaTimezone)}T00:00:00.000Z`);
    const endDay = new Date(`${toDateKeyInTimezone(endDate, ianaTimezone)}T00:00:00.000Z`);

    try {
        [allOffers, ordersInRange, dailyAnalyticsRows] = await Promise.all([
            db.offer.findMany({
                where: { OR: shopConditions },
                include: {
                    orders: {
                        where: { createdAt: dateFilter },
                        orderBy: { createdAt: "desc" },
                    },
                },
                orderBy: { createdAt: "desc" },
            }),
            db.orderUsage.findMany({
                where: {
                    OR: shopConditions,
                    createdAt: dateFilter,
                },
                orderBy: { createdAt: "asc" },
            }),
            db.offerAnalyticsDaily.groupBy({
                by: ["offerId"],
                where: {
                    OR: shopConditions,
                    date: {
                        gte: startDay,
                        lte: endDay,
                    },
                },
                _sum: {
                    views: true,
                    cartClicks: true,
                },
            }).catch((analyticsErr) => {
                console.warn("Could not query OfferAnalyticsDaily:", analyticsErr);
                return [];
            }),
        ]);

        // Load raw purchasedProducts if in-memory Prisma client hasn't loaded the new column
        if (ordersInRange.length > 0) {
            try {
                const rawRows = await db.$queryRawUnsafe(
                    `SELECT id, "purchasedProducts" FROM "OrderUsage" WHERE id = ANY($1::text[])`,
                    ordersInRange.map((o) => o.id)
                );
                const rawMap = new Map(rawRows.map((r) => [r.id, r.purchasedProducts]));
                ordersInRange.forEach((o) => {
                    if (!o.purchasedProducts && rawMap.has(o.id)) {
                        o.purchasedProducts = rawMap.get(o.id);
                    }
                });
                allOffers.forEach((off) => {
                    (off.orders || []).forEach((o) => {
                        if (!o.purchasedProducts && rawMap.has(o.id)) {
                            o.purchasedProducts = rawMap.get(o.id);
                        }
                    });
                });
            } catch (rawErr) {
                console.warn("Could not query raw purchasedProducts in analytics:", rawErr);
            }
        }
    } catch (err) {
        console.warn("Could not query DB for analytics:", err);
    }

    // 4. Aggregate KPI Summary (deduplicating multi-offer orders, Paid vs Pending COD)
    const uniqueOrderMap = new Map();
    ordersInRange.forEach((o) => {
        if (!uniqueOrderMap.has(o.orderId)) {
            uniqueOrderMap.set(o.orderId, o);
        }
    });

    const billingStatusByOrderId = new Map();
    const billingOrdersInRange = [];
    try {
        const allBillingIds = Array.from(uniqueOrderMap.keys());
        const billingRows = await db.attributedBillingOrder.findMany({
            where: {
                AND: [
                    { OR: shopConditions },
                    {
                        OR: [
                            ...(allBillingIds.length > 0 ? [{ orderId: { in: allBillingIds } }] : []),
                            { createdAt: dateFilter },
                        ],
                    },
                ],
            },
            select: { orderId: true, status: true, netAmountShop: true, createdAt: true },
        });
        billingRows.forEach((row) => {
            billingStatusByOrderId.set(String(row.orderId), row.status);
            billingOrdersInRange.push(row);
        });
    } catch (billingErr) {
        console.warn("Could not query AttributedBillingOrder in analytics:", billingErr);
    }

    const paidOrdersList = [];
    const pendingOrdersList = [];
    let pendingCodRevenue = 0;
    let pendingCodCount = 0;

    uniqueOrderMap.forEach((o, orderId) => {
        const bStatus = billingStatusByOrderId.get(String(orderId));
        if (bStatus === "CANCELLED") return;
        if (bStatus === "PENDING_COD") {
            pendingCodRevenue += o.totalPrice || 0;
            pendingCodCount += 1;
            pendingOrdersList.push(o);
            return;
        }
        paidOrdersList.push(o);
    });

    // Include paid/pending billing orders in the date range even if their OrderUsage row was cleaned up
    // (e.g. when an older test offer was deleted), so Analytics Paid Revenue matches Billing 1:1.
    const inRangeStartMs = startDate.getTime();
    const inRangeEndMs = endDate.getTime();
    billingOrdersInRange.forEach((row) => {
        const oid = String(row.orderId);
        if (uniqueOrderMap.has(oid)) return;
        const rowTime = row.createdAt ? new Date(row.createdAt).getTime() : 0;
        if (rowTime < inRangeStartMs || rowTime > inRangeEndMs) return;

        if (row.status === "PAID") {
            paidOrdersList.push({
                orderId: oid,
                totalPrice: Number(row.netAmountShop) || 0,
                discountAmount: 0,
                createdAt: row.createdAt,
            });
        } else if (row.status === "PENDING_COD") {
            const amt = Number(row.netAmountShop) || 0;
            pendingCodRevenue += amt;
            pendingCodCount += 1;
            pendingOrdersList.push({
                orderId: oid,
                totalPrice: amt,
                discountAmount: 0,
                createdAt: row.createdAt,
            });
        }
    });

    const paidOrderIds = new Set(paidOrdersList.map((o) => String(o.orderId)));
    const totalOrders = paidOrdersList.length;
    const revenueGenerated = paidOrdersList.reduce((acc, o) => acc + (o.totalPrice || 0), 0);
    const totalDiscountAmount = ordersInRange
        .filter((o) => paidOrderIds.has(String(o.orderId)))
        .reduce((acc, o) => acc + (o.discountAmount || 0), 0);
    const aov = totalOrders > 0 ? revenueGenerated / totalOrders : 0;
    const roi =
        revenueGenerated > 0 && totalDiscountAmount > 0
            ? Math.round(((revenueGenerated - totalDiscountAmount) / totalDiscountAmount) * 100)
            : 0;

    // 5. Build Dynamic Time Series for Chart 1 (Hourly for 1-day, Daily for <=90d, Weekly for <=180d, Monthly for >180d)
    const { intervalType, intervalTitle, buckets: chartBuckets } = generateChartBuckets(startDate, endDate, daysCount);
    const bucketMap = {};
    chartBuckets.forEach((b, idx) => {
        bucketMap[b.key] = idx;
    });

    const findBucketIndex = (createdAt) => {
        const orderDate = new Date(createdAt);
        if (intervalType === "hour") {
            return bucketMap[String(orderDate.getHours()).padStart(2, "0")];
        }
        if (intervalType === "day") {
            return bucketMap[formatDate(orderDate)];
        }
        if (intervalType === "week") {
            const orderTime = orderDate.getTime();
            return chartBuckets.findIndex(
                (b) => orderTime >= b.startTime && orderTime <= b.endTime
            );
        }
        if (intervalType === "month") {
            return bucketMap[`${orderDate.getFullYear()}-${String(orderDate.getMonth() + 1).padStart(2, "0")}`];
        }
        return -1;
    };

    chartBuckets.forEach((b) => {
        b.pendingOrders = 0;
        b.pendingSales = 0;
        b.pendingAov = 0;
    });

    paidOrdersList.forEach((order) => {
        const matchIdx = findBucketIndex(order.createdAt);
        if (matchIdx !== undefined && matchIdx !== -1 && chartBuckets[matchIdx]) {
            chartBuckets[matchIdx].orders += 1;
            chartBuckets[matchIdx].sales += order.totalPrice || 0;
        }
    });

    pendingOrdersList.forEach((order) => {
        const matchIdx = findBucketIndex(order.createdAt);
        if (matchIdx !== undefined && matchIdx !== -1 && chartBuckets[matchIdx]) {
            chartBuckets[matchIdx].pendingOrders += 1;
            chartBuckets[matchIdx].pendingSales += order.totalPrice || 0;
        }
    });

    chartBuckets.forEach((b) => {
        b.aov = b.orders > 0 ? b.sales / b.orders : 0;
        b.pendingAov = b.pendingOrders > 0 ? b.pendingSales / b.pendingOrders : 0;
    });

    // Helper to safely extract products from any offer type
    const getOfferProductsList = (off) => {
        try {
            if (off.type === "MIX_MATCH") {
                const cfg = typeof off.configuration === "string" ? JSON.parse(off.configuration) : (off.configuration || {});
                const eligible = cfg.eligibleProducts || [];
                const targets = cfg.targetProducts || [];
                return { p1: eligible, p2: targets, all: [...eligible, ...targets] };
            }
            if (off.type === "PRODUCT_DISCOUNT") {
                const cfg = typeof off.configuration === "string" ? JSON.parse(off.configuration) : (off.configuration || {});
                const prods = Array.isArray(cfg.products) ? cfg.products : [];
                return { p1: prods, p2: [], all: prods };
            }
            if (off.type === "PAIRED" || off.type === "BOGO") {
                const p1 = JSON.parse(off.mainProducts || "[]");
                const p2 = JSON.parse(off.subProducts || "[]");
                return { p1, p2, all: [...p1, ...p2] };
            }
            if (off.type === "VOLUME") {
                let vProds = [];
                if (off.volumeProducts) {
                    vProds = JSON.parse(off.volumeProducts);
                } else if (off.configuration) {
                    vProds = JSON.parse(off.configuration)?.volumeProducts || [];
                }
                return { p1: vProds, p2: [], all: vProds };
            }
            // SELECTED
            const p1 = JSON.parse(off.targetProducts || "[]");
            const p2 = JSON.parse(off.offeredProducts || off.products || "[]");
            return { p1, p2, all: [...p1, ...p2] };
        } catch {
            return { p1: [], p2: [], all: [] };
        }
    };

    // 6. Build Offers Comparison for Chart 2 & Table 1
    const dailyAnalyticsMap = new Map(
        (dailyAnalyticsRows || []).map((row) => [
            row.offerId,
            {
                views: row._sum?.views || 0,
                cartClicks: row._sum?.cartClicks || 0,
            },
        ])
    );
    const bufferedAnalyticsMap = getBufferedAnalyticsForShop(
        shopConditions.map((c) => c.shop),
        startDate,
        endDate,
        ianaTimezone
    );

    const offersData = allOffers.map((off) => {
        // Include both Paid and Pending COD orders (exclude Cancelled) so COD-heavy stores see full offer performance
        const offOrders = (off.orders || []).filter((o) => {
            const st = billingStatusByOrderId.get(String(o.orderId));
            return st !== "CANCELLED";
        });
        const ordersCount = offOrders.length;
        let salesAmount = 0;
        if (off.type === "CART_GOAL") {
            // Cart Goal applies storewide to the entire cart spend threshold
            salesAmount = offOrders.reduce((sum, o) => sum + (o.totalPrice || 0), 0);
        } else {
            // Product-specific offers (BOGO, PAIRED, SELECTED, VOLUME): calculate strictly from participating items
            let hasItemized = false;
            salesAmount = offOrders.reduce((sum, o) => {
                const prodData = o.purchasedProducts;
                if (prodData) {
                    try {
                        const items = typeof prodData === "string" ? JSON.parse(prodData) : prodData;
                        if (Array.isArray(items) && items.length > 0) {
                            hasItemized = true;
                            const itemSum = items.reduce((iSum, it) => {
                                const price = parseFloat(it.price) || 0;
                                const qty = Number(it.quantity) || 1;
                                const discount = parseFloat(it.discountAmount) || 0;
                                return iSum + Math.max(0, (price * qty) - discount);
                            }, 0);
                            return sum + itemSum;
                        }
                    } catch { }
                }
                return sum + (o.totalPrice || 0);
            }, 0);

            if (!hasItemized && off.totalRevenue) {
                salesAmount = off.totalRevenue;
            }
        }

        let discountType = "Frequently Bought";
        if (off.type === "SELECTED") discountType = "Product Add Ons";
        else if (off.type === "VOLUME") discountType = "Volume Discount";
        else if (off.type === "BOGO") discountType = "BOGO & Buy X Get Y";
        else if (off.type === "CART_GOAL") discountType = "Cart Goal";
        else if (off.type === "MIX_MATCH") discountType = "Mix & Match";
        else if (off.type === "PRODUCT_DISCOUNT") discountType = "Product Discount";

        const prods = getOfferProductsList(off);
        const dbStats = dailyAnalyticsMap.get(off.id) || { views: 0, cartClicks: 0 };
        const bufStats = bufferedAnalyticsMap.get(off.id) || { views: 0, cartClicks: 0 };
        const offerViews = (dbStats.views || 0) + (bufStats.views || 0);
        const offerCartClicks = (dbStats.cartClicks || 0) + (bufStats.cartClicks || 0);

        return {
            id: off.id,
            numericId: off.numericId,
            title: off.title,
            discountType,
            percentage: off.percentage,
            status: off.status,
            totalOrders: ordersCount,
            totalSale: salesAmount,
            cartClicks: offerCartClicks,
            bundleViews: offerViews,
            mainProducts: JSON.stringify(prods.p1),
            subProducts: JSON.stringify(prods.p2),
        };
    });

    // 7. Collect unique product GIDs across active offers AND actually purchased items
    const allProdIdsSet = new Set();
    allOffers.forEach((off) => {
        const prods = getOfferProductsList(off);
        prods.all.forEach((p) => {
            if (p && p.id) {
                const gid = String(p.id).startsWith("gid://shopify/Product/")
                    ? String(p.id)
                    : `gid://shopify/Product/${p.id}`;
                allProdIdsSet.add(gid);
            }
        });
    });

    // Also collect product IDs from actual purchasedProducts in ordersInRange
    ordersInRange.forEach((o) => {
        if (o.purchasedProducts) {
            try {
                const items = JSON.parse(o.purchasedProducts);
                if (Array.isArray(items)) {
                    items.forEach((it) => {
                        if (it?.productId) {
                            const gid = String(it.productId).startsWith("gid://shopify/Product/")
                                ? String(it.productId)
                                : `gid://shopify/Product/${it.productId}`;
                            allProdIdsSet.add(gid);
                        }
                    });
                }
            } catch { }
        }
    });

    const allProductIds = Array.from(allProdIdsSet);
    const shopifyProductDetails = {};

    // 8. Fetch product details with in-memory caching to prevent repeating GraphQL queries
    const nowMs = Date.now();
    const uncachedIds = allProductIds.filter((id) => {
        const entry = productDetailsCache.get(id);
        return !entry || nowMs - entry.timestamp > PRODUCT_CACHE_TTL_MS;
    });

    if (uncachedIds.length > 0) {
        try {
            const prodRes = await admin.graphql(
                `#graphql
                query GetProductsForAnalytics($ids: [ID!]!) {
                    nodes(ids: $ids) {
                        ... on Product {
                            id
                            title
                            totalInventory
                            featuredImage {
                                url
                            }
                            variants(first: 20) {
                                nodes {
                                    price
                                    inventoryQuantity
                                }
                            }
                        }
                    }
                }`,
                { variables: { ids: uncachedIds } }
            );
            const prodJson = await prodRes.json();
            const nodes = prodJson.data?.nodes || [];
            nodes.forEach((n) => {
                if (n && n.id) {
                    let qty = n.totalInventory;
                    if (qty === null || qty === undefined) {
                        qty = n.variants?.nodes?.reduce((sum, v) => sum + (v.inventoryQuantity || 0), 0) ?? 0;
                    }
                    const rawPrice = n.variants?.nodes?.[0]?.price;
                    const price = rawPrice ? (String(rawPrice).startsWith("$") ? String(rawPrice) : `$${rawPrice}`) : "";

                    const itemData = {
                        title: n.title,
                        image: n.featuredImage?.url || "",
                        price,
                        availableQuantity: Number(qty),
                    };

                    productDetailsCache.set(n.id, { data: itemData, timestamp: nowMs });
                    const numericId = n.id.split("/").pop();
                    if (numericId) {
                        productDetailsCache.set(numericId, { data: itemData, timestamp: nowMs });
                    }
                }
            });
        } catch (err) {
            console.warn("Could not query Shopify product details for analytics:", err);
        }
    }

    // Populate lookup from cache
    allProductIds.forEach((id) => {
        const cached = productDetailsCache.get(id);
        if (cached?.data) {
            shopifyProductDetails[id] = cached.data;
            const numericId = id.split("/").pop();
            if (numericId) shopifyProductDetails[numericId] = cached.data;
        }
    });

    // 9. Aggregate Top Selling Products strictly from ordersInRange and purchasedProducts
    const productMap = {};
    const productOrdersMap = new Map(); // canonicalId -> Set of unique orderIds

    ordersInRange
        .filter((orderUsage) => billingStatusByOrderId.get(String(orderUsage.orderId)) !== "CANCELLED")
        .forEach((orderUsage) => {
            let items = [];
            if (orderUsage.purchasedProducts) {
                try {
                    items = JSON.parse(orderUsage.purchasedProducts);
                } catch {
                    items = [];
                }
            }

            if (Array.isArray(items) && items.length > 0) {
                // Deduplicate per order with a Set
                const seenProductIdsInOrder = new Set();
                const orderKey = orderUsage.orderId ? String(orderUsage.orderId) : String(orderUsage.id);

                items.forEach((item) => {
                    if (!item || !item.productId) return;
                    const pid = String(item.productId);
                    const numericId = pid.split("/").pop();
                    const canonicalId = pid.startsWith("gid://shopify/Product/")
                        ? pid
                        : `gid://shopify/Product/${pid}`;

                    const details = shopifyProductDetails[canonicalId] || shopifyProductDetails[pid] || shopifyProductDetails[numericId] || {};

                    if (!productMap[canonicalId]) {
                        productMap[canonicalId] = {
                            id: canonicalId,
                            name: details.title || item.title || "Product",
                            image: details.image || "",
                            price: details.price || (item.price ? `$${Number(item.price).toFixed(2)}` : ""),
                            bundleCount: 0,
                            totalOrders: 0,
                            availableQuantity: details.availableQuantity !== undefined ? details.availableQuantity : 0,
                        };
                        productOrdersMap.set(canonicalId, new Set());
                    }

                    // Deduplicate per order: increment totalOrders only once per unique order
                    if (!seenProductIdsInOrder.has(canonicalId)) {
                        seenProductIdsInOrder.add(canonicalId);
                        if (numericId) seenProductIdsInOrder.add(numericId);

                        const orderSet = productOrdersMap.get(canonicalId);
                        if (!orderSet.has(orderKey)) {
                            orderSet.add(orderKey);
                            productMap[canonicalId].totalOrders += 1;
                        }
                    }

                    // Sum total purchased units across all lines
                    productMap[canonicalId].bundleCount += (item.quantity || 1);
                });
            }
        });

    const productsList = Object.values(productMap).sort((a, b) => b.totalOrders - a.totalOrders);

    return {
        range: rangeKey,
        activePresetLabel,
        startDate: startDate.toISOString().split("T")[0],
        endDate: endDate.toISOString().split("T")[0],
        currencySymbol,
        currencyCode,
        ianaTimezone,
        kpi: {
            revenueGenerated,
            pendingCodRevenue,
            pendingCodCount,
            totalOrders,
            aov,
            roi,
            totalViews: offersData.reduce((sum, o) => sum + (o.bundleViews || 0), 0),
            totalCartClicks: offersData.reduce((sum, o) => sum + (o.cartClicks || 0), 0),
        },
        dailyBuckets: chartBuckets,
        intervalType,
        intervalTitle,
        offersData,
        productsList,
    };
};

export default function Analytics() {
    const { activePresetLabel, startDate, endDate, currencySymbol, kpi, dailyBuckets, intervalType, intervalTitle, offersData, productsList } = useLoaderData();
    const [searchParams, setSearchParams] = useSearchParams();
    const navigation = useNavigation();
    const shopify = useAppBridge();

    // Client-side mount flag for Recharts
    const [isMounted, setIsMounted] = useState(false);
    useEffect(() => {
        setIsMounted(true);
    }, []);

    // Show App Bridge loading spinner during date range transitions
    const isNavigating = navigation.state === "loading";
    useEffect(() => {
        try {
            shopify.loading(isNavigating);
        } catch {
            // ignore if outside embedded bridge
        }
    }, [isNavigating, shopify]);

    // Map preset labels to short range tokens for clean URLs
    const PRESET_TO_RANGE = {
        "Today": "today",
        "Yesterday": "yesterday",
        "Last 7 days": "7d",
        "Last 30 Days": "30d",
        "Last 90 Days": "90d",
        "This Month": "this_month",
        "Last Month": "last_month",
    };

    // Handle Range change from DatePicker (Apply callback)
    const handleDatePickerApply = ({ preset, startDate: sDate, endDate: eDate }) => {
        const params = new URLSearchParams();
        if (preset && preset !== "Custom") {
            const shortRange = PRESET_TO_RANGE[preset] || "30d";
            params.set("range", shortRange);
        } else if (sDate && eDate) {
            params.set("startDate", sDate);
            params.set("endDate", eDate);
        }
        setSearchParams(params);
    };

    const isCustomDateSelected =
        Boolean(searchParams.get("startDate")) ||
        (Boolean(searchParams.get("range")) && searchParams.get("range") !== "30d");

    // 4 KPI Summary Cards Configuration
    const combinedRevenue = kpi.revenueGenerated + (kpi.pendingCodRevenue || 0);
    const combinedOrders = kpi.totalOrders + (kpi.pendingCodCount || 0);
    const kpiCards = [
        {
            title: "Offer revenue",
            value: `${currencySymbol}${combinedRevenue.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
            })}`,
            subtext: "Total sales from your offers (Paid + Cash on Delivery)",
            icon: <s-icon type="money" />,
        },
        {
            title: "Total Orders",
            value: combinedOrders.toLocaleString(),
            subtext: "Total bundle orders (Paid + Pending COD)",
            icon: <s-icon type="order" />,
        },
        {
            title: "Average order value",
            value: `${currencySymbol}${kpi.aov.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
            })}`,
            subtext: "Per bundle checkout",
            icon: <s-icon type="chart-vertical" />,
        },
        {
            title: "Return on discount",
            value: `${kpi.roi}%`,
            subtext: "Extra revenue earned compared to the discount given",
            icon: <s-icon type="chart-line" />,
        },
    ];

    const totalViews = kpi.totalViews || 0;
    const totalCartClicks = kpi.totalCartClicks || 0;
    const ctr = totalViews > 0 ? Number(((totalCartClicks / totalViews) * 100).toFixed(1)) : 0;

    const engagementCards = [
        {
            title: "Offer views",
            value: totalViews.toLocaleString(),
            subtext: "How many times customers saw your offers",
            icon: <s-icon type="view" />,
            tone: "info",
        },
        {
            title: "Add to cart clicks",
            value: totalCartClicks.toLocaleString(),
            subtext: "Times customers clicked Add to cart on an offer",
            icon: <s-icon type="cart" />,
            tone: "success",
        },
        {
            title: "Click rate",
            value: `${ctr}%`,
            subtext: "Percentage of views that led to an Add to cart click",
            icon: <s-icon type="cursor" />,
            tone: "caution",
        },
    ];

    return (
        <s-page heading="Analytics">
            <s-box paddingBlockEnd="base">
                <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                    <s-heading tone="subdued">
                        Track revenue, orders, and bundle performance. Use the date range to compare metrics.
                    </s-heading>

                    {/* Date Range Selector */}
                    <DatePicker
                        initialPreset={activePresetLabel || "Last 30 Days"}
                        initialStartDate={startDate}
                        initialEndDate={endDate}
                        onApply={handleDatePickerApply}
                        onClear={
                            isCustomDateSelected
                                ? () => setSearchParams(new URLSearchParams())
                                : undefined
                        }
                    />
                </s-stack>
            </s-box>

            <s-stack gap="base">
                <s-section padding="none">
                    {/* KPI Tooltips outside the grid layout */}
                    {kpiCards.map((card, i) => (
                        <s-tooltip key={`tooltip-${i}`} id={`kpi-tooltip-${i}`}>
                            {card.subtext}
                        </s-tooltip>
                    ))}

                    <s-grid
                        gridTemplateColumns="@container (inline-size <= 600px) 1fr, 1fr auto 1fr auto 1fr auto 1fr"
                        gap="small"
                        paddingBlock="small"
                        paddingInline="small-200"
                        alignItems="center"
                    >
                        {kpiCards.flatMap((card, i) => [
                            i > 0 ? (
                                <s-divider
                                    key={`divider-${i}`}
                                    direction="block"
                                />
                            ) : null,

                            <s-box
                                key={`card-${i}`}
                                interestFor={`kpi-tooltip-${i}`}
                                paddingBlock="small-400"
                                paddingInline="small-100"
                                borderRadius="base"
                            >
                                <s-stack
                                    direction="inline"
                                    alignItems="center"
                                    gap="base"
                                >
                                    <s-box
                                        padding="small"
                                        background="subdued"
                                        borderRadius="base"
                                    >
                                        {card.icon}
                                    </s-box>

                                    <s-stack gap="small-500">
                                        <s-heading>{card.title}</s-heading>

                                        {i === 0 ? (
                                            <s-stack direction="inline" gap="small-200" alignItems="center">
                                                <s-badge tone="success">
                                                    {card.value}
                                                </s-badge>
                                                <s-button
                                                    icon="chevron-down"
                                                    variant="tertiary"
                                                    accessibilityLabel="View Paid and COD breakdown"
                                                    commandFor="revenue-breakdown-popover"
                                                />
                                                <s-popover id="revenue-breakdown-popover">
                                                    <s-box padding="small">
                                                        <s-stack gap="small-200">
                                                            <s-stack direction="inline" justifyContent="space-between" gap="base" alignItems="center">
                                                                <s-text tone="subdued">Paid orders:</s-text>
                                                                <s-badge tone="success">
                                                                    {currencySymbol}
                                                                    {kpi.revenueGenerated.toLocaleString(undefined, {
                                                                        minimumFractionDigits: 2,
                                                                        maximumFractionDigits: 2,
                                                                    })}
                                                                </s-badge>
                                                            </s-stack>
                                                            <s-stack direction="inline" justifyContent="space-between" gap="base" alignItems="center">
                                                                <s-text tone="subdued">Cash on Delivery (pending):</s-text>
                                                                <s-badge tone="warning">
                                                                    {currencySymbol}
                                                                    {(kpi.pendingCodRevenue || 0).toLocaleString(undefined, {
                                                                        minimumFractionDigits: 2,
                                                                        maximumFractionDigits: 2,
                                                                    })}
                                                                </s-badge>
                                                            </s-stack>
                                                        </s-stack>
                                                    </s-box>
                                                </s-popover>
                                            </s-stack>
                                        ) : i === 1 ? (
                                            <s-stack direction="inline" gap="small-200" alignItems="center">
                                                <s-badge tone="info">
                                                    {card.value}
                                                </s-badge>
                                                <s-button
                                                    icon="chevron-down"
                                                    variant="tertiary"
                                                    accessibilityLabel="View Paid and COD orders breakdown"
                                                    commandFor="orders-breakdown-popover"
                                                />
                                                <s-popover id="orders-breakdown-popover">
                                                    <s-box padding="small">
                                                        <s-stack gap="small-200">
                                                            <s-stack direction="inline" justifyContent="space-between" gap="base" alignItems="center">
                                                                <s-text tone="subdued">Paid orders:</s-text>
                                                                <s-badge tone="info">{kpi.totalOrders}</s-badge>
                                                            </s-stack>
                                                            <s-stack direction="inline" justifyContent="space-between" gap="base" alignItems="center">
                                                                <s-text tone="subdued">Cash on Delivery (pending):</s-text>
                                                                <s-badge tone="warning">{kpi.pendingCodCount || 0}</s-badge>
                                                            </s-stack>
                                                        </s-stack>
                                                    </s-box>
                                                </s-popover>
                                            </s-stack>
                                        ) : i === 2 ? (
                                            <s-badge tone="caution">
                                                {card.value}
                                            </s-badge>
                                        ) : (
                                            <s-badge tone="warning">
                                                {card.value}
                                            </s-badge>
                                        )}
                                    </s-stack>
                                </s-stack>
                            </s-box>,
                        ])}
                    </s-grid>
                </s-section>

                <s-grid
                    gridTemplateColumns="@container (inline-size <= 720px) 1fr, 1fr 1fr 1fr"
                    gap="base"
                >
                    {engagementCards.map((card, i) => (
                        <s-section key={`eng-card-${i}`} padding="base">
                            <s-stack gap="small">
                                <s-stack direction="inline" gap="small" alignItems="center">
                                    <s-box
                                        padding="small"
                                        background="subdued"
                                        borderRadius="base"
                                    >
                                        {card.icon}
                                    </s-box>
                                    <s-stack gap="small-400">
                                        <s-heading>{card.title}</s-heading>
                                        {/* <s-badge tone={card.tone}>{card.title}</s-badge> */}
                                        <s-heading size="large">{card.value}</s-heading>
                                    </s-stack>
                                </s-stack>
                                {/* <s-text tone="subdued" size="small">{card.subtext}</s-text> */}
                            </s-stack>
                        </s-section>
                    ))}
                </s-grid>

                {/* CHART 1: Dynamic Breakdown / Trend Area Chart */}
                <DailyTrendChart
                    dailyBuckets={dailyBuckets}
                    kpi={kpi}
                    currencySymbol={currencySymbol}
                    intervalType={intervalType}
                    intervalTitle={intervalTitle}
                    isMounted={isMounted}
                />

                {/* CHART 2: Orders by Offer Bar Chart */}
                <OffersComparisonChart
                    offersData={offersData}
                    currencySymbol={currencySymbol}
                    isMounted={isMounted}
                />

                {/* TABLE 1: Top Selling Offers */}
                <OffersTable offersData={offersData} currencySymbol={currencySymbol} />

                {/* TABLE 2: Top Selling Products */}
                <ProductsTable productsList={productsList} />
            </s-stack>
        </s-page>
    );
}
