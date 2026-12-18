import { useState, useEffect, useMemo } from "react";
import { useLoaderData, useSubmit, useActionData, useSearchParams, useNavigation, useNavigate } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getShopTimezone, formatDateInShopTimezone, computeOfferStatus } from "../utils/timezone";
import {
    syncAllActiveOffersToShopMetafield,
    removePairedMetafieldFromProducts,
    getMainProductsFromOffer,
} from "../utils/bundleMetafields.server";
import {
    syncAllActiveSelectedOffersToShopMetafield,
    removeSelectedMetafieldFromProducts,
    getSelectedTargetProductsFromOffer,
} from "../utils/selectedOffersMetafields.server";
import {
    syncAllActiveVolumeOffersToShopMetafield,
    removeVolumeMetafieldFromProducts,
    getVolumeProductsFromOffer,
} from "../utils/volumeMetafields.server";
import {
    syncAllActiveBogoOffersToShopMetafield,
    removeBogoMetafieldFromProducts,
    getBogoBuyProducts,
} from "../utils/bogoMetafields.server";
import { syncAllActiveCartGoalOffersToShopMetafield } from "../utils/cartGoalMetafields.server";
import { syncAllActiveProductDiscountOffersToShopMetafield } from "../utils/productDiscountMetafields.server";
import {
    syncAllActiveMixMatchOffersToShopMetafield,
    removeMixMatchMetafieldFromProducts,
    getMixMatchConfiguration,
} from "../utils/mixMatchMetafields.server";
import { syncRecentOrdersFromShopify } from "../utils/orders.server";
import { ensureMasterDiscounts, cleanupLegacyDiscounts } from "../utils/masterDiscount.server";
import { checkAllThemeBlocksStatus } from "../utils/themeBlockStatus.server";
import { syncAppStatusMetafield } from "../utils/appStatus.server";

const OFFERS_BG_SYNC_COOLDOWN_MS = 5 * 60 * 1000;
const offersBgSyncTimestamps = new Map();

async function runSequentialBackgroundSync(admin, shop) {
    const steps = [
        () => cleanupLegacyDiscounts(admin),
        () => syncAllActiveOffersToShopMetafield(admin),
        () => syncAllActiveSelectedOffersToShopMetafield(admin),
        () => syncAllActiveVolumeOffersToShopMetafield(admin),
        () => syncAllActiveBogoOffersToShopMetafield(admin),
        () => syncAllActiveCartGoalOffersToShopMetafield(admin),
        () => syncAllActiveMixMatchOffersToShopMetafield(admin),
        () => syncRecentOrdersFromShopify(admin, shop),
    ];
    for (const runStep of steps) {
        await runStep().catch(() => { });
    }
}

export const loader = async ({ request }) => {
    const { admin, session } = await authenticate.admin(request);
    const shopName = session.shop.replace(".myshopify.com", "");

    // eslint-disable-next-line no-undef
    const clientId = process.env.SHOPIFY_API_KEY || "";

    const [shopTimezone, dbOffers, masterDiscounts, themeBlocksStatus, appStatusResult] = await Promise.all([
        getShopTimezone(admin, session.shop).catch(() => "UTC"),
        prisma.offer.findMany({
            where: {
                OR: [
                    { shop: session.shop },
                    { shop: shopName },
                    { shop: `${shopName}.myshopify.com` },
                ],
            },
            orderBy: { createdAt: "desc" },
        }).catch((e) => {
            console.warn("Could not fetch DB offers:", e);
            return [];
        }),
        ensureMasterDiscounts(admin).catch(() => null),
        checkAllThemeBlocksStatus(admin, session.shop).catch(() => ({})),
        syncAppStatusMetafield(admin).catch(() => null),
    ]);

    const isAppEmbedEnabled = Boolean(appStatusResult?.isAppEmbedEnabled);
    const activeThemeId = appStatusResult?.numericThemeId || null;

    // Background syncs and cleanups: throttled (once per 5 mins per shop) and sequential to avoid Shopify GraphQL throttling
    const nowMs = Date.now();
    const lastBgSync = offersBgSyncTimestamps.get(session.shop) || 0;
    if (nowMs - lastBgSync > OFFERS_BG_SYNC_COOLDOWN_MS) {
        offersBgSyncTimestamps.set(session.shop, nowMs);
        runSequentialBackgroundSync(admin, session.shop).catch(() => { });
    }

    // Extract the live store-wide combinations directly from master discounts in Shopify
    const masterCombines =
        masterDiscounts?.bogoMaster?.combinesWith ||
        masterDiscounts?.volumeMaster?.combinesWith ||
        masterDiscounts?.selectedMaster?.combinesWith ||
        masterDiscounts?.pairedMaster?.combinesWith;

    const activeCombinations = {
        orderDiscounts: Boolean(masterCombines?.orderDiscounts === true),
        productDiscounts: Boolean(masterCombines?.productDiscounts === true),
        shippingDiscounts: Boolean(masterCombines?.shippingDiscounts === true),
    };

    const formattedOffers = dbOffers.map((dbo) => {
        let mainCount = 0;
        let subCount = 0;
        let pdSummary = "";
        let cartGoalDiscountLabel = "";
        try {
            if (dbo.type === "PAIRED") {
                mainCount = JSON.parse(dbo.mainProducts || "[]").length;
                subCount = JSON.parse(dbo.subProducts || "[]").length;
            } else if (dbo.type === "SELECTED") {
                mainCount = JSON.parse(dbo.targetProducts || "[]").length;
                subCount = JSON.parse(dbo.offeredProducts || "[]").length;
            } else if (dbo.type === "VOLUME") {
                let prods = [];
                let tiers = [];
                if (dbo.volumeProducts) {
                    prods = JSON.parse(dbo.volumeProducts);
                } else if (dbo.configuration) {
                    prods = JSON.parse(dbo.configuration)?.volumeProducts || [];
                }
                if (dbo.volumeTiers) {
                    tiers = JSON.parse(dbo.volumeTiers);
                } else if (dbo.configuration) {
                    tiers = JSON.parse(dbo.configuration)?.volumeTiers || [];
                }
                mainCount = prods.length;
                subCount = tiers.length;
            } else if (dbo.type === "BOGO") {
                mainCount = JSON.parse(dbo.mainProducts || "[]").length;
                subCount = JSON.parse(dbo.subProducts || "[]").length;
            } else if (dbo.type === "CART_GOAL") {
                let tiers = [];
                try {
                    const cfg = typeof dbo.configuration === "string" ? JSON.parse(dbo.configuration) : dbo.configuration;
                    tiers = cfg?.tiers || [];
                } catch { }
                mainCount = tiers.length;
                subCount = tiers.filter((t) => t.freeGift).length;

                const pctVals = tiers
                    .filter((t) => String(t.discountType).toUpperCase() !== "FIXED_AMOUNT" && parseFloat(t.discountValue) > 0)
                    .map((t) => parseFloat(t.discountValue));
                const fixedVals = tiers
                    .filter((t) => String(t.discountType).toUpperCase() === "FIXED_AMOUNT" && parseFloat(t.discountValue) > 0)
                    .map((t) => parseFloat(t.discountValue));

                if (pctVals.length > 0) {
                    const maxPct = Math.max(...pctVals);
                    cartGoalDiscountLabel = `${maxPct}% OFF`;
                } else if (fixedVals.length > 0) {
                    const maxFixed = Math.max(...fixedVals);
                    cartGoalDiscountLabel = `$${maxFixed} OFF`;
                } else if (subCount > 0) {
                    cartGoalDiscountLabel = "Free Gift";
                } else if (tiers.some((t) => Boolean(t.hasFreeShipping))) {
                    cartGoalDiscountLabel = "Free Shipping";
                }
            } else if (dbo.type === "MIX_MATCH") {
                let poolProds = [];
                let poolCols = [];
                let tiers = [];
                try {
                    const cfg = typeof dbo.configuration === "string" ? JSON.parse(dbo.configuration) : dbo.configuration;
                    poolProds = cfg?.eligibleProducts || [];
                    poolCols = cfg?.eligibleCollections || [];
                    tiers = cfg?.tiers || [];
                } catch { }
                mainCount = poolProds.length;
                subCount = tiers.length;
                const colCount = poolCols.length;
                if (mainCount > 0 && colCount > 0) {
                    pdSummary = `${mainCount} Product${mainCount === 1 ? "" : "s"}, ${colCount} Collection${colCount === 1 ? "" : "s"}`;
                } else if (colCount > 0) {
                    pdSummary = `${colCount} Collection${colCount === 1 ? "" : "s"}`;
                } else {
                    pdSummary = `${mainCount} Product${mainCount === 1 ? "" : "s"}`;
                }
            } else if (dbo.type === "PRODUCT_DISCOUNT") {
                try {
                    const cfg = typeof dbo.configuration === "string" ? JSON.parse(dbo.configuration) : dbo.configuration;
                    const applyTo = String(cfg?.applyTo || "ALL").toUpperCase();
                    const exclCount = Array.isArray(cfg?.excludedProductIds) ? cfg.excludedProductIds.length : 0;
                    const exclSuffix = exclCount > 0 ? ` (${exclCount} Excluded)` : "";
                    if (applyTo === "PRODUCTS") {
                        const prodCount = Array.isArray(cfg?.products) ? cfg.products.length : 0;
                        mainCount = prodCount;
                        pdSummary = `${prodCount} Product${prodCount === 1 ? "" : "s"}${exclSuffix}`;
                    } else if (applyTo === "COLLECTIONS") {
                        const colCount = Array.isArray(cfg?.collections) ? cfg.collections.length : 0;
                        mainCount = colCount;
                        pdSummary = `${colCount} Collection${colCount === 1 ? "" : "s"}${exclSuffix}`;
                    } else {
                        mainCount = 1;
                        pdSummary = `All Products${exclSuffix}`;
                    }
                    subCount = exclCount;
                } catch {
                    pdSummary = "All Products";
                }
            }
        } catch {
            mainCount = 0;
            subCount = 0;
        }

        const computedStatus = computeOfferStatus({
            startsAt: dbo.startsAt,
            endsAt: dbo.endsAt,
            status: dbo.status,
        });

        // Background sync if status changed
        if (computedStatus !== dbo.status && dbo.status !== "EXPIRED") {
            prisma.offer.update({
                where: { id: dbo.id },
                data: { status: computedStatus },
            }).catch(() => { });
        }

        const isPaired = dbo.type === "PAIRED";
        const isSelected = dbo.type === "SELECTED";
        const isVolume = dbo.type === "VOLUME";
        const isBogo = dbo.type === "BOGO";
        const isCartGoal = dbo.type === "CART_GOAL";
        const isMixMatch = dbo.type === "MIX_MATCH";
        const isProductDiscount = dbo.type === "PRODUCT_DISCOUNT";

        const typeLabel = isProductDiscount
            ? "Product Discount"
            : isMixMatch
                ? "Mix & Match"
                : isCartGoal
                    ? "Cart Goal"
                    : isBogo
                        ? "BOGO & Buy X Get Y"
                        : isVolume
                            ? "Volume Discount"
                            : isSelected
                                ? "Product Add Ons"
                                : "Frequently Bought";

        const typeBadgeTone = isProductDiscount
            ? "critical"
            : isMixMatch
                ? "magic"
                : isCartGoal
                    ? "success"
                    : isBogo
                        ? "magic"
                        : isVolume
                            ? "success"
                            : isSelected
                                ? "caution"
                                : "info";

        const productSummary = isProductDiscount
            ? (pdSummary || "All Products")
            : isMixMatch
                ? (pdSummary || `${mainCount} Product${mainCount === 1 ? "" : "s"}`)
                : isCartGoal
                    ? `${mainCount} Tier${mainCount === 1 ? "" : "s"}${subCount > 0 ? ` (${subCount} Gift)` : ""}`
                    : isBogo
                        ? (subCount > 0
                            ? `${mainCount} Buy + ${subCount} Reward`
                            : `${mainCount} Product${mainCount === 1 ? "" : "s"} (BOGO)`)
                        : isVolume
                            ? `${mainCount} Product${mainCount === 1 ? "" : "s"} (${subCount} Tiers)`
                            : isSelected
                                ? `${mainCount} Target + ${subCount} Add-on`
                                : `${mainCount} Main + ${subCount} Sub`;

        // Determine theme block status for this offer type (Product Discount runs via App Embed, no block required)
        const blockKey = isProductDiscount
            ? null
            : isMixMatch
                ? "mixMatch"
                : isCartGoal
                    ? "cartGoal"
                    : isBogo
                        ? "bogo"
                        : isVolume
                            ? "volume"
                            : isSelected
                                ? "selected"
                                : "paired";

        const blockInfo = blockKey ? (themeBlocksStatus?.[blockKey] || null) : null;
        const isBlockMissing = blockInfo ? !blockInfo.isBlockAdded : false;

        return {
            id: dbo.discountId,
            numericId: dbo.numericId,
            title: dbo.title,
            widgetTitle: dbo.widgetTitle || "",
            type: dbo.type,
            typeLabel,
            typeBadgeTone,
            discountPercentage: `${dbo.percentage || 0}%`,
            discountLabel: cartGoalDiscountLabel || `${dbo.percentage || 0}% OFF`,
            productSummary,
            mainProductCount: mainCount,
            subProductCount: subCount,
            status: computedStatus,
            combinesWith: {
                orderDiscounts: activeCombinations.orderDiscounts,
                productDiscounts: activeCombinations.productDiscounts,
                shippingDiscounts: activeCombinations.shippingDiscounts,
            },
            usageCount: dbo.usageCount || 0,
            startDate: dbo.startsAt ? formatDateInShopTimezone(dbo.startsAt, shopTimezone) : "Immediate",
            endDate: dbo.endsAt ? formatDateInShopTimezone(dbo.endsAt, shopTimezone) : null,
            isBlockMissing,
            blockInfo,
        };
    });

    return { shopName, offers: formattedOffers, isAppEmbedEnabled, activeThemeId, clientId };
};

export const action = async ({ request }) => {
    const { admin, session } = await authenticate.admin(request);
    const shop = session?.shop || "";
    const cleanShop = shop.replace(".myshopify.com", "");
    const formData = await request.formData();
    const intent = formData.get("intent");
    const id = formData.get("id");
    const numericId = formData.get("numericId");

    if (intent === "delete" && (id || numericId)) {

        try {
            const whereClause = {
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
                            id ? { discountId: id } : undefined,
                            numericId ? { numericId } : undefined,
                            id ? { id } : undefined,
                        ].filter(Boolean),
                    },
                ],
            };

            const offerToDelete = await prisma.offer.findFirst({ where: whereClause });
            if (offerToDelete && offerToDelete.type === "VOLUME") {
                const prods = getVolumeProductsFromOffer(offerToDelete);
                if (prods.length > 0) {
                    await removeVolumeMetafieldFromProducts(admin, prods.map((p) => p.id));
                }
            } else if (offerToDelete && offerToDelete.type === "SELECTED") {
                const targets = getSelectedTargetProductsFromOffer(offerToDelete);
                if (targets.length > 0) {
                    await removeSelectedMetafieldFromProducts(admin, targets.map((p) => p.id));
                }
            } else if (offerToDelete && offerToDelete.type === "PAIRED") {
                const mains = getMainProductsFromOffer(offerToDelete);
                if (mains.length > 0) {
                    await removePairedMetafieldFromProducts(admin, mains.map((p) => p.id));
                }
            } else if (offerToDelete && offerToDelete.type === "BOGO") {
                const prods = getBogoBuyProducts(offerToDelete);
                if (prods.length > 0) {
                    await removeBogoMetafieldFromProducts(admin, prods.map((p) => p.id));
                }
            } else if (offerToDelete && offerToDelete.type === "MIX_MATCH") {
                const cfg = getMixMatchConfiguration(offerToDelete);
                const pids = [];
                (cfg.eligibleProducts || []).forEach((p) => pids.push(p?.id || p));
                (cfg.targetProducts || []).forEach((p) => pids.push(p?.id || p));
                if (pids.length > 0) {
                    await removeMixMatchMetafieldFromProducts(admin, pids);
                }
            }

            await prisma.offer.deleteMany({ where: whereClause });

            // Resync affected metafield(s) sequentially to prevent Shopify GraphQL throttling
            const syncByType = {
                PAIRED: () => syncAllActiveOffersToShopMetafield(admin),
                SELECTED: () => syncAllActiveSelectedOffersToShopMetafield(admin),
                VOLUME: () => syncAllActiveVolumeOffersToShopMetafield(admin),
                BOGO: () => syncAllActiveBogoOffersToShopMetafield(admin),
                CART_GOAL: () => syncAllActiveCartGoalOffersToShopMetafield(admin),
                MIX_MATCH: () => syncAllActiveMixMatchOffersToShopMetafield(admin),
                PRODUCT_DISCOUNT: () => syncAllActiveProductDiscountOffersToShopMetafield(admin),
            };
            const targetSync = offerToDelete?.type && syncByType[offerToDelete.type];
            if (targetSync) {
                const syncResult = await targetSync();
                if (syncResult && syncResult.success === false) {
                    return { error: syncResult.error || "Offer deleted, but failed to sync rules to Shopify. Please run Sync Discounts in Settings." };
                }
            } else {
                for (const fn of Object.values(syncByType)) {
                    const syncResult = await fn();
                    if (syncResult && syncResult.success === false) {
                        return { error: syncResult.error || "Offer deleted, but failed to sync some rules to Shopify. Please run Sync Discounts in Settings." };
                    }
                }
            }

            return { success: true };
        } catch (err) {
            console.error("-------------------> [Unified Offers: Delete] Error deleting offer:", err);
            return { error: "Could not delete this offer. Please try again." };
        }
    }

    return null;
};

// eslint-disable-next-line react/prop-types
function MetricCard({ label, value, iconType, onClick, disabled }) {
    return (
        <s-clickable
            padding="small-300"
            borderRadius="base"
            disabled={disabled}
            onClick={onClick}
        >
            <s-stack direction="inline" gap="base" alignItems="center">
                <s-box background="subdued" borderRadius="base" padding="small" border="small">
                    <s-icon size="large" type={iconType}></s-icon>
                </s-box>
                <s-grid>
                    <s-heading tone="subdued" size="small">
                        {label}
                    </s-heading>
                    <s-text size="large" weight="bold">
                        {value}
                    </s-text>
                </s-grid>
            </s-stack>
        </s-clickable>
    );
}

export default function AllOffersIndex() {
    const { offers, shopName, isAppEmbedEnabled, activeThemeId, clientId } = useLoaderData();
    const themeEditorUrl = activeThemeId && clientId
        ? `https://${shopName}.myshopify.com/admin/themes/${activeThemeId}/editor?context=apps&activateAppId=${clientId}/app-embed`
        : `https://${shopName}.myshopify.com/admin/themes/current/editor`;
    const actionData = useActionData();
    const submit = useSubmit();
    const navigation = useNavigation();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const shopify = useAppBridge();

    const isSubmitting = navigation.state === "submitting";
    const deletingId = isSubmitting && navigation.formData?.get("intent") === "delete"
        ? String(navigation.formData?.get("numericId") || navigation.formData?.get("id"))
        : null;

    const [editingId, setEditingId] = useState(null);
    const isNavigatingEdit = Boolean(editingId) || (navigation.state === "loading" && navigation.location?.pathname?.includes("/edit/"));

    const [isNavigatingCreate, setIsNavigatingCreate] = useState(false);
    const isCreateLoading = isNavigatingCreate || (navigation.state === "loading" && navigation.location?.pathname?.includes("/offers/type"));
    const [offerToDelete, setOfferToDelete] = useState(null);
    const [themeWarningOffer, setThemeWarningOffer] = useState(null);

    const handleOpenThemeWarning = (offer) => {
        setThemeWarningOffer(offer);
        shopify.modal.show("theme-block-warning-modal");
    };

    const handleCreateOffer = () => {
        try {
            shopify.loading(true);
        } catch { }
        setIsNavigatingCreate(true);
        navigate("/app/offers/type");
    };

    const handleEditOffer = (offer) => {
        setEditingId(String(offer.numericId));
        try {
            shopify.loading(true);
        } catch { }
        if (offer.type === "PRODUCT_DISCOUNT") {
            navigate(`/app/offers/product-discount/edit/${offer.numericId}`);
        } else if (offer.type === "MIX_MATCH") {
            navigate(`/app/offers/mix-match/edit/${offer.numericId}`);
        } else if (offer.type === "SELECTED") {
            navigate(`/app/offers/selected/edit/${offer.numericId}`);
        } else if (offer.type === "VOLUME") {
            navigate(`/app/offers/volume/edit/${offer.numericId}`);
        } else if (offer.type === "BOGO") {
            navigate(`/app/offers/bogo/edit/${offer.numericId}`);
        } else if (offer.type === "CART_GOAL") {
            navigate(`/app/offers/cart-goal/edit/${offer.numericId}`);
        } else {
            navigate(`/app/offers/paired/edit/${offer.numericId}`);
        }
    };

    const handleOpenDeleteModal = (offer) => {
        setOfferToDelete(offer);
        shopify.modal.show("delete-offer-modal");
    };

    const handleDelete = (id, numericId) => {
        if (isSubmitting) return;
        try {
            shopify.loading(true);
        } catch { }
        const formData = new FormData();
        formData.append("intent", "delete");
        formData.append("id", id);
        formData.append("numericId", numericId);
        submit(formData, { method: "post" });
    };

    useEffect(() => {
        if (navigation.state === "idle") {
            setEditingId(null);
            setIsNavigatingCreate(false);
        }
    }, [navigation.state]);

    // Stop global loader when page renders
    useEffect(() => {
        try {
            shopify.loading(false);
        } catch { }
    }, [shopify]);

    // Handle toast messages
    useEffect(() => {
        if (searchParams.get("created") === "true") {
            shopify.toast.show("Discount offer created successfully!");
            setSearchParams((prev) => {
                const next = new URLSearchParams(prev);
                next.delete("created");
                return next;
            }, { replace: true });
        }
        if (searchParams.get("updated") === "true") {
            shopify.toast.show("Discount offer updated successfully!");
            setSearchParams((prev) => {
                const next = new URLSearchParams(prev);
                next.delete("updated");
                return next;
            }, { replace: true });
        }
        if (searchParams.get("deleted") === "true" || actionData?.success) {
            shopify.toast.show("Discount offer deleted successfully!");
            shopify.modal.hide("delete-offer-modal");
            setOfferToDelete(null);
            setSearchParams((prev) => {
                const next = new URLSearchParams(prev);
                next.delete("deleted");
                return next;
            }, { replace: true });
        }
    }, [searchParams, actionData, shopify, setSearchParams]);

    // Read initial filters from URL params
    const initialQuery = searchParams.get("q") || "";
    const initialType = searchParams.get("type") || "ALL";
    const initialStatus = searchParams.get("status") || "ALL";
    const initialSort = searchParams.get("sort") || "newest";
    const initialPage = Math.max(1, parseInt(searchParams.get("page") || "1", 10));

    const [searchQuery, setSearchQuery] = useState(initialQuery);
    const [typeFilter, setTypeFilter] = useState(initialType);
    const [statusFilter, setStatusFilter] = useState(initialStatus);
    const [sortBy, setSortBy] = useState(initialSort);
    const [currentPage, setCurrentPage] = useState(initialPage);

    useEffect(() => {
        const q = searchParams.get("q") || "";
        const t = searchParams.get("type") || "ALL";
        const s = searchParams.get("status") || "ALL";
        const sort = searchParams.get("sort") || "newest";
        const p = Math.max(1, parseInt(searchParams.get("page") || "1", 10));

        if (q !== searchQuery) setSearchQuery(q);
        if (t !== typeFilter) setTypeFilter(t);
        if (s !== statusFilter) setStatusFilter(s);
        if (sort !== sortBy) setSortBy(sort);
        if (p !== currentPage) setCurrentPage(p);
    }, [searchParams]);

    const updateUrlParams = (newQuery, newType, newStatus, newSort, newPage) => {
        const params = new URLSearchParams(searchParams);
        if (newQuery) params.set("q", newQuery);
        else params.delete("q");

        if (newType && newType !== "ALL") params.set("type", newType);
        else params.delete("type");

        if (newStatus && newStatus !== "ALL") params.set("status", newStatus);
        else params.delete("status");

        if (newSort && newSort !== "newest") params.set("sort", newSort);
        else params.delete("sort");

        if (newPage && newPage > 1) params.set("page", String(newPage));
        else params.delete("page");

        setSearchParams(params, { replace: true });
    };

    const handleSearchChange = (val) => {
        setSearchQuery(val);
        setCurrentPage(1);
        updateUrlParams(val, typeFilter, statusFilter, sortBy, 1);
    };

    const handleTypeChange = (val) => {
        setTypeFilter(val);
        setCurrentPage(1);
        updateUrlParams(searchQuery, val, statusFilter, sortBy, 1);
    };

    const handleStatusChange = (val) => {
        setStatusFilter(val);
        setCurrentPage(1);
        updateUrlParams(searchQuery, typeFilter, val, sortBy, 1);
    };

    const handleSortChange = (val) => {
        setSortBy(val);
        setCurrentPage(1);
        updateUrlParams(searchQuery, typeFilter, statusFilter, val, 1);
    };

    const handleClearAllFilters = () => {
        setSearchQuery("");
        setTypeFilter("ALL");
        setStatusFilter("ALL");
        setSortBy("newest");
        setCurrentPage(1);
        setSearchParams(new URLSearchParams(), { replace: true });
    };

    const isFilteredOrSorted = searchQuery !== "" || typeFilter !== "ALL" || statusFilter !== "ALL" || sortBy !== "newest";

    // Filtering & Sorting
    const sortedAndFilteredOffers = useMemo(() => {
        let result = offers.filter((offer) => {
            // Type filter
            if (typeFilter !== "ALL" && offer.type !== typeFilter) return false;

            // Status filter
            if (statusFilter !== "ALL" && offer.status !== statusFilter) return false;

            // Search query
            if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase().trim();
                const matchTitle = offer.title?.toLowerCase().includes(q);
                const matchId = String(offer.numericId).includes(q);
                const matchType = offer.typeLabel?.toLowerCase().includes(q);
                if (!matchTitle && !matchId && !matchType) return false;
            }

            return true;
        });

        result.sort((a, b) => {
            switch (sortBy) {
                case "oldest":
                    return (Number(a.numericId) || 0) - (Number(b.numericId) || 0);
                case "title_asc":
                    return (a.title || "").localeCompare(b.title || "");
                case "title_desc":
                    return (b.title || "").localeCompare(a.title || "");
                case "used_desc":
                    return (b.usageCount || 0) - (a.usageCount || 0);
                case "newest":
                default:
                    return (Number(b.numericId) || 0) - (Number(a.numericId) || 0);
            }
        });

        return result;
    }, [offers, searchQuery, typeFilter, statusFilter, sortBy]);

    // Pagination calculations (10 offers per page)
    const ITEMS_PER_PAGE = 10;
    const totalFilteredOffers = sortedAndFilteredOffers.length;
    const totalPages = Math.max(1, Math.ceil(totalFilteredOffers / ITEMS_PER_PAGE));
    const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

    const paginatedOffers = useMemo(() => {
        const start = (safeCurrentPage - 1) * ITEMS_PER_PAGE;
        return sortedAndFilteredOffers.slice(start, start + ITEMS_PER_PAGE);
    }, [sortedAndFilteredOffers, safeCurrentPage]);

    const activeCount = useMemo(() => offers.filter((o) => o.status === "ACTIVE").length, [offers]);
    const scheduledCount = useMemo(() => offers.filter((o) => o.status === "SCHEDULED").length, [offers]);
    const deactivatedCount = useMemo(() => offers.filter((o) => o.status === "EXPIRED").length, [offers]);

    const metricCards = useMemo(() => [
        {
            id: "total",
            label: "Total Offers",
            value: offers.length,
            iconType: "discount",
            filterValue: "ALL",
        },
        {
            id: "active",
            label: "Active in Checkout",
            value: activeCount,
            iconType: "check-circle",
            filterValue: "ACTIVE",
        },
        {
            id: "scheduled",
            label: "Scheduled",
            value: scheduledCount,
            iconType: "clock",
            filterValue: "SCHEDULED",
        },
        {
            id: "deactivated",
            label: "Deactivated",
            value: deactivatedCount,
            iconType: "disabled",
            filterValue: "EXPIRED",
        },
    ], [offers.length, activeCount, scheduledCount, deactivatedCount]);

    return (
        <s-page heading="Offers">

            {/* Create Offer Button -> Navigates to dedicated /app/offers/type page */}
            <s-button
                slot="primary-action"
                variant="primary"
                onClick={handleCreateOffer}
                loading={isCreateLoading ? true : undefined}
                disabled={(isCreateLoading || isSubmitting || isNavigatingEdit) ? true : undefined}
                icon="discount-add"
            >
                Create offer
            </s-button>
            <s-button
                slot="secondary-actions"
                commandFor="customize-menu"
                icon="paint-brush-flat"
            >
                Customize Widgets
            </s-button>

            <s-menu
                id="customize-menu"
                accessibilityLabel="Customize widgets"
            >
                <s-button href="/app/customize/bogo">
                    Buy One Get One Widget
                </s-button>
                <s-button href="/app/customize/volume">
                    Quantity Breaks Widget
                </s-button>

                <s-button href="/app/customize/paired">
                    Frequently Bought Widget
                </s-button>

                <s-button href="/app/customize/selected">
                    Product Add Ons Widget
                </s-button>

                <s-button href="/app/customize/cart-goal">
                    Cart Goal Widget
                </s-button>
                <s-button href="/app/customize/mix-match">
                    Build a Box Widget
                </s-button>
                <s-button href="/app/customize/product-discount">
                    Product Discount Widget
                </s-button>
            </s-menu>
            {!isAppEmbedEnabled && (
                <s-box paddingBlockEnd="base">
                    <s-banner heading="Activate StackUp on your store" tone="warning">
                        <s-paragraph>
                            Turn on StackUp in your Theme Editor and click Save so your offers can show on your store.
                        </s-paragraph>
                        <s-button
                            slot="secondary-actions"
                            href={themeEditorUrl}
                            target="_blank"
                        >
                            Open Theme Editor
                        </s-button>
                    </s-banner>
                </s-box>
            )}
            {/* KPI Metric Cards */}
            <s-section border="small" borderRadius="base" padding="small">
                <s-grid
                    gridTemplateColumns="@container (inline-size <= 600px) 1fr, 1fr auto 1fr auto 1fr auto 1fr"
                    gap="small"
                >
                    {metricCards.map((card, index) => [
                        index > 0 ? (
                            <s-divider key={`divider-${card.id}`} direction="block" />
                        ) : null,
                        <MetricCard
                            key={card.id}
                            label={card.label}
                            value={card.value}
                            iconType={card.iconType}
                            onClick={() => handleStatusChange(card.filterValue)}
                        />,
                    ])}
                </s-grid>
            </s-section>

            {/* Filter and Table Section (Matches original Polaris design) */}
            <s-box paddingBlockStart="small-300">
                <s-section padding="none">
                    <s-table>
                        {/* Filters Toolbar Slot */}
                        <s-grid
                            slot="filters"
                            gap="small-200"
                            gridTemplateColumns="@container (inline-size <= 760px) 1fr, 1fr 180px auto auto"
                            alignItems="center"
                            padding="small-400"
                        >
                            <s-search-field
                                label="Search offers"
                                labelAccessibilityVisibility="exclusive"
                                placeholder="Search by offer name or ID"
                                value={searchQuery}
                                onInput={(e) => handleSearchChange(e.target.value)}
                            ></s-search-field>

                            <s-select
                                label="Discount Type"
                                labelAccessibilityVisibility="exclusive"
                                value={typeFilter}
                                onChange={(e) => handleTypeChange(e.target.value)}
                            >
                                <s-option value="ALL">All Discount Types</s-option>
                                <s-option value="MIX_MATCH">Mix & Match</s-option>
                                <s-option value="PRODUCT_DISCOUNT">Product Discount</s-option>
                                <s-option value="PAIRED">Frequently Bought</s-option>
                                <s-option value="SELECTED">Product Add Ons</s-option>
                                <s-option value="VOLUME">Volume Discount</s-option>
                                <s-option value="BOGO">BOGO & Buy X Get Y</s-option>
                                <s-option value="CART_GOAL">Cart Goal</s-option>
                            </s-select>

                            <s-box>
                                <s-button
                                    icon="sort"
                                    variant="secondary"
                                    accessibilityLabel="Sort"
                                    interestFor="sort-tooltip"
                                    commandFor="sort-actions"
                                />
                                <s-tooltip id="sort-tooltip">Sort</s-tooltip>
                                <s-popover id="sort-actions">
                                    <s-box padding="small">
                                        <s-choice-list
                                            label="Sort by"
                                            name="sort-by"
                                            onChange={(e) => {
                                                const val = (e.target.values && e.target.values[0]) || e.target.value;
                                                if (val) handleSortChange(val);
                                            }}
                                        >
                                            <s-choice
                                                value="newest"
                                                selected={sortBy === "newest" ? true : undefined}
                                                onClick={() => handleSortChange("newest")}
                                            >
                                                Newest first
                                            </s-choice>
                                            <s-choice
                                                value="oldest"
                                                selected={sortBy === "oldest" ? true : undefined}
                                                onClick={() => handleSortChange("oldest")}
                                            >
                                                Oldest first
                                            </s-choice>
                                            <s-choice
                                                value="title_asc"
                                                selected={sortBy === "title_asc" ? true : undefined}
                                                onClick={() => handleSortChange("title_asc")}
                                            >
                                                Title (A–Z)
                                            </s-choice>
                                            <s-choice
                                                value="title_desc"
                                                selected={sortBy === "title_desc" ? true : undefined}
                                                onClick={() => handleSortChange("title_desc")}
                                            >
                                                Title (Z–A)
                                            </s-choice>
                                            <s-choice
                                                value="used_desc"
                                                selected={sortBy === "used_desc" ? true : undefined}
                                                onClick={() => handleSortChange("used_desc")}
                                            >
                                                Most used
                                            </s-choice>
                                        </s-choice-list>
                                    </s-box>
                                </s-popover>
                            </s-box>

                            <s-box>
                                <s-button
                                    variant={isFilteredOrSorted ? "primary" : "secondary"}
                                    disabled={!isFilteredOrSorted}
                                    onClick={isFilteredOrSorted ? handleClearAllFilters : undefined}
                                    icon="eraser"
                                    accessibilityLabel="Clear filters"
                                    interestFor="clear-tooltip"
                                />
                                <s-tooltip id="clear-tooltip">Clear filters</s-tooltip>
                            </s-box>
                        </s-grid>

                        {/* Table Headers */}
                        <s-table-header-row>
                            <s-table-header>
                                <s-box padding="small-300">Offer name</s-box>
                            </s-table-header>
                            <s-table-header>Type</s-table-header>
                            <s-table-header>Discount</s-table-header>
                            <s-table-header>Products</s-table-header>
                            <s-table-header>Status</s-table-header>
                            <s-table-header>Used</s-table-header>
                            <s-table-header>Schedule</s-table-header>
                            <s-table-header>Actions</s-table-header>
                        </s-table-header-row>

                        {/* Table Body */}
                        <s-table-body>
                            {paginatedOffers.length === 0 ? (
                                <s-empty-state
                                    heading={
                                        isFilteredOrSorted
                                            ? "No offers found"
                                            : "No offers yet"
                                    }
                                >
                                    <s-box slot="graphic" maxInlineSize="160px">
                                        <s-image
                                            aspectRatio="16/10"
                                            src={isFilteredOrSorted ? "/empty-no-results.svg" : "/empty-no-offers.svg"}
                                            alt={isFilteredOrSorted ? "No offers found" : "No offers yet"}
                                        />
                                    </s-box>
                                    <s-text slot="subheading">
                                        {isFilteredOrSorted
                                            ? "Try clearing your search or changing your filters."
                                            : "Create your first offer to start offering bundles, volume discounts, or cart rewards."}
                                    </s-text>
                                    {isFilteredOrSorted ? (
                                        <s-button
                                            slot="primary-action"
                                            variant="primary"
                                            onClick={handleClearAllFilters}
                                            icon="search-list"
                                        >
                                            Clear filters
                                        </s-button>
                                    ) : (
                                        <s-button
                                            slot="primary-action"
                                            variant="primary"
                                            onClick={handleCreateOffer}
                                            loading={isCreateLoading ? true : undefined}
                                            disabled={(isSubmitting || isNavigatingEdit || isCreateLoading) ? true : undefined}
                                            icon="discount-add"
                                        >
                                            Create offer
                                        </s-button>
                                    )}
                                </s-empty-state>
                            ) : (
                                paginatedOffers.map((offer) => {
                                    const editUrl = offer.type === "PRODUCT_DISCOUNT"
                                        ? `/app/offers/product-discount/edit/${offer.numericId}`
                                        : offer.type === "MIX_MATCH"
                                            ? `/app/offers/mix-match/edit/${offer.numericId}`
                                            : offer.type === "SELECTED"
                                                ? `/app/offers/selected/edit/${offer.numericId}`
                                                : offer.type === "VOLUME"
                                                    ? `/app/offers/volume/edit/${offer.numericId}`
                                                    : offer.type === "BOGO"
                                                        ? `/app/offers/bogo/edit/${offer.numericId}`
                                                        : offer.type === "CART_GOAL"
                                                            ? `/app/offers/cart-goal/edit/${offer.numericId}`
                                                            : `/app/offers/paired/edit/${offer.numericId}`;
                                    return (
                                        <s-table-row key={offer.id}>
                                            {/* Offer Name */}
                                            <s-table-cell>
                                                <s-link href={editUrl}>
                                                    <span
                                                        title={offer.title}
                                                        style={{
                                                            display: "inline-block",
                                                            maxWidth: "220px",
                                                            overflow: "hidden",
                                                            textOverflow: "ellipsis",
                                                            whiteSpace: "nowrap",
                                                            verticalAlign: "bottom",
                                                        }}
                                                    >
                                                        <s-text weight="bold">{offer.title}</s-text>
                                                    </span>
                                                </s-link>
                                            </s-table-cell>

                                            {/* Type */}
                                            <s-table-cell>
                                                {offer.type === "MIX_MATCH" || offer.type === "BOGO" || offer.type === "PRODUCT_DISCOUNT" || offer.type === "VOLUME" ? (
                                                    <span
                                                        style={{
                                                            display: "inline-flex",
                                                            alignItems: "center",
                                                            padding: "2px 8px",
                                                            borderRadius: "7px",
                                                            fontSize: "12px",
                                                            fontWeight: 500,
                                                            lineHeight: "16px",
                                                            whiteSpace: "nowrap",
                                                            backgroundColor:
                                                                offer.type === "MIX_MATCH"
                                                                    ? "#a7f3d0"
                                                                    : offer.type === "PRODUCT_DISCOUNT"
                                                                        ? "#e0e7ff"
                                                                        : offer.type === "VOLUME"
                                                                            ? "#fde5b8"
                                                                            : "#e4c7ff",
                                                            color:
                                                                offer.type === "MIX_MATCH"
                                                                    ? "#065f46"
                                                                    : offer.type === "PRODUCT_DISCOUNT"
                                                                        ? "#3730a3"
                                                                        : offer.type === "VOLUME"
                                                                            ? "#78350f"
                                                                            : "#3b0764",
                                                        }}
                                                    >
                                                        {offer.typeLabel}
                                                    </span>
                                                ) : (
                                                    <s-badge
                                                        tone={
                                                            offer.type === "CART_GOAL"
                                                                ? "warning"
                                                                : offer.type === "SELECTED"
                                                                    ? "caution"
                                                                    : "info"
                                                        }
                                                    >
                                                        {offer.typeLabel}
                                                    </s-badge>
                                                )}
                                            </s-table-cell>

                                            {/* Discount */}
                                            <s-table-cell>
                                                <s-badge tone="info">{offer.discountLabel || `${offer.discountPercentage} OFF`}</s-badge>
                                            </s-table-cell>

                                            {/* Products Summary */}
                                            <s-table-cell>
                                                <s-text>{offer.productSummary}</s-text>
                                            </s-table-cell>

                                            {/* Status */}
                                            <s-table-cell>
                                                <s-badge
                                                    tone={
                                                        offer.status === "ACTIVE"
                                                            ? "success"
                                                            : offer.status === "SCHEDULED"
                                                                ? "warning"
                                                                : "neutral"
                                                    }
                                                >
                                                    {offer.status}
                                                </s-badge>
                                            </s-table-cell>

                                            {/* Used count */}
                                            <s-table-cell>
                                                <s-text weight={offer.usageCount > 0 ? "bold" : "regular"}>
                                                    {offer.usageCount || 0}
                                                </s-text>
                                            </s-table-cell>

                                            {/* Schedule */}
                                            <s-table-cell>
                                                <div style={{ height: "40px", display: "flex", flexDirection: "column", justifyContent: "center" }}>
                                                    <s-stack gap="small-400">
                                                        <s-chip>{offer.startDate}</s-chip>
                                                        {offer.endDate && offer.endDate !== "No end date" && (
                                                            <s-chip>{offer.endDate}</s-chip>
                                                        )}
                                                    </s-stack>
                                                </div>
                                            </s-table-cell>

                                            {/* Actions: Theme Warning, Edit & Delete */}
                                            <s-table-cell>
                                                <s-tooltip id={`edit-tip-${offer.numericId}`}>Edit offer</s-tooltip>
                                                <s-tooltip id={`delete-tip-${offer.numericId}`}>Delete offer</s-tooltip>
                                                {offer.isBlockMissing && (
                                                    <s-tooltip id={`theme-tip-${offer.numericId}`}>Theme block missing</s-tooltip>
                                                )}

                                                <s-stack direction="inline" gap="small" alignItems="center">


                                                    {/* Edit Button (Pencil Icon) */}
                                                    <s-button
                                                        variant="primary"
                                                        icon={editingId === String(offer.numericId) ? undefined : "edit"}
                                                        interestFor={`edit-tip-${offer.numericId}`}
                                                        accessibilityLabel="Edit offer"
                                                        onClick={() => handleEditOffer(offer)}
                                                        loading={editingId === String(offer.numericId) ? true : undefined}
                                                        disabled={(isSubmitting || isNavigatingEdit || isCreateLoading) ? true : undefined}
                                                    />

                                                    {/* Delete Button (Trash Icon) */}
                                                    <s-button
                                                        variant="primary"
                                                        tone="critical"
                                                        icon="delete"
                                                        interestFor={`delete-tip-${offer.numericId}`}
                                                        accessibilityLabel="Delete offer"
                                                        onClick={() => handleOpenDeleteModal(offer)}
                                                        disabled={(isSubmitting || isNavigatingEdit || isCreateLoading) ? true : undefined}
                                                    />

                                                    {/* Missing Theme Block Warning Icon Button */}
                                                    {offer.isBlockMissing && (
                                                        <s-box >

                                                            <s-button
                                                                variant="tertiary"
                                                                tone="warning"
                                                                interestFor={`theme-tip-${offer.numericId}`}
                                                                accessibilityLabel="Theme block missing"
                                                                onClick={() => handleOpenThemeWarning(offer)}
                                                                icon="alert-triangle"
                                                            />

                                                        </s-box>
                                                    )}
                                                </s-stack>
                                            </s-table-cell>
                                        </s-table-row>
                                    );
                                })
                            )}
                        </s-table-body>
                    </s-table>

                    {/* Single Shared Delete Confirmation Modal (Shopify App Bridge Web Component Best Practice) */}
                    <s-modal id="delete-offer-modal" heading="Delete offer?">
                        <s-stack gap="base">
                            <s-text>
                                Are you sure you want to delete <b>&ldquo;{offerToDelete?.title}&rdquo;</b>?
                            </s-text>
                            <s-text tone="caution">This action cannot be undone.</s-text>
                        </s-stack>

                        <s-button
                            slot="primary-action"
                            variant="primary"
                            tone="critical"
                            onClick={() => offerToDelete && handleDelete(offerToDelete.id, offerToDelete.numericId)}
                            loading={deletingId && offerToDelete && deletingId === String(offerToDelete.numericId) ? true : undefined}
                            disabled={(isSubmitting || isCreateLoading) ? true : undefined}
                        >
                            Delete offer
                        </s-button>
                        <s-button
                            slot="secondary-actions"
                            variant="secondary"
                            commandFor="delete-offer-modal"
                            command="--hide"
                            disabled={(isSubmitting || isCreateLoading) ? true : undefined}
                        >
                            Cancel
                        </s-button>
                    </s-modal>

                    {/* Theme App Block Missing Warning Modal */}
                    <s-modal id="theme-block-warning-modal" heading="Add this offer block to your theme">
                        <s-stack gap="base">
                            <s-paragraph>
                                Add the <b>&ldquo;{themeWarningOffer?.blockInfo?.blockName || "Widget"}&rdquo;</b> block in your Theme Editor so customers can see <b>&ldquo;{themeWarningOffer?.title}&rdquo;</b> on your store.
                            </s-paragraph>
                        </s-stack>

                        {themeWarningOffer?.blockInfo?.deepLinkUrl && (
                            <s-button
                                slot="primary-action"
                                variant="primary"
                                href={themeWarningOffer.blockInfo.deepLinkUrl}
                                target="_blank"
                                icon="external"
                                commandFor="theme-block-warning-modal"
                                command="--hide"
                            >
                                Add in Theme Editor
                            </s-button>
                        )}
                        <s-button
                            slot="secondary-actions"
                            variant="secondary"
                            commandFor="theme-block-warning-modal"
                            command="--hide"
                        >
                            Close
                        </s-button>
                    </s-modal>

                    {/* Pagination Controls */}
                    {paginatedOffers.length > 0 && (
                        <>
                            <s-divider />
                            <s-box paddingInline="base" paddingBlockEnd="small">
                                <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                                    <s-text tone="subdued" size="small">
                                        Showing {(safeCurrentPage - 1) * ITEMS_PER_PAGE + 1} – {Math.min(safeCurrentPage * ITEMS_PER_PAGE, totalFilteredOffers)} of {totalFilteredOffers} offers
                                    </s-text>
                                    <s-stack direction="inline" gap="small" alignItems="center">
                                        <s-button
                                            variant="secondary"
                                            icon="chevron-left"
                                            disabled={safeCurrentPage <= 1 ? true : undefined}
                                            onClick={safeCurrentPage > 1 ? () => setCurrentPage(safeCurrentPage - 1) : undefined}
                                            accessibilityLabel="Previous page"
                                        />
                                        <s-text weight="medium" size="small">
                                            Page {safeCurrentPage} of {totalPages}
                                        </s-text>
                                        <s-button
                                            variant="secondary"
                                            icon="chevron-right"
                                            disabled={safeCurrentPage >= totalPages ? true : undefined}
                                            onClick={safeCurrentPage < totalPages ? () => setCurrentPage(safeCurrentPage + 1) : undefined}
                                            accessibilityLabel="Next page"
                                        />
                                    </s-stack>
                                </s-stack>
                            </s-box>
                        </>
                    )}
                </s-section>
            </s-box>
        </s-page>
    );
}
