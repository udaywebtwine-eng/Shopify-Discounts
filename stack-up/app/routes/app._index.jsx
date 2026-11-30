import { useState, useEffect } from "react";
import { useLoaderData, useFetcher, useNavigate } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { syncAppStatusMetafield } from "../utils/appStatus.server";
import { checkAllThemeBlocksStatus } from "../utils/themeBlockStatus.server";
import { syncAllActiveOffersToShopMetafield } from "../utils/bundleMetafields.server";
import { syncAllActiveSelectedOffersToShopMetafield } from "../utils/selectedOffersMetafields.server";
import { syncAllActiveVolumeOffersToShopMetafield } from "../utils/volumeMetafields.server";
import { syncAllActiveBogoOffersToShopMetafield } from "../utils/bogoMetafields.server";
import { syncAllActiveCartGoalOffersToShopMetafield } from "../utils/cartGoalMetafields.server";
import { syncAllActiveProductDiscountOffersToShopMetafield } from "../utils/productDiscountMetafields.server";
import {
  ensureMasterDiscounts,
  cleanupLegacyDiscounts,
} from "../utils/masterDiscount.server";

// Cache shop details (currency, timezone) per shop domain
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

export const loader = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);
  const shopName = session.shop.replace(".myshopify.com", "");

  // eslint-disable-next-line no-undef
  const clientId = process.env.SHOPIFY_API_KEY || "";
  const activateQuery = clientId
    ? `&activateAppId=${encodeURIComponent(`${clientId}/app-embed`)}`
    : "";

  let themeEditorUrl = `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps${activateQuery}`;

  const shopConditions = [
    { shop: session.shop },
    { shop: shopName },
    { shop: `${shopName}.myshopify.com` },
  ];

  // Last 30 days date boundary for metrics overview
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const [statusResult, masterDiscounts, counts, recentOffers, orderUsages, shopDetails, themeBlocksStatus] = await Promise.all([
    syncAppStatusMetafield(admin),
    ensureMasterDiscounts(admin).catch((e) => {
      console.warn("Could not ensure master discounts:", e);
      return { selectedMaster: null, pairedMaster: null };
    }),
    Promise.all([
      db.offer.count({ where: { shop: session.shop, type: "PAIRED", status: "ACTIVE" } }),
      db.offer.count({ where: { shop: session.shop, type: "SELECTED", status: "ACTIVE" } }),
      db.offer.count({ where: { shop: session.shop, type: "VOLUME", status: "ACTIVE" } }),
      db.offer.count({ where: { shop: session.shop, type: "BOGO", status: "ACTIVE" } }),
      db.offer.count({ where: { shop: session.shop, type: "CART_GOAL", status: "ACTIVE" } }),
      db.offer.count({ where: { shop: session.shop, type: "MIX_MATCH", status: "ACTIVE" } }),
      db.offer.count({ where: { shop: session.shop, type: "PRODUCT_DISCOUNT", status: "ACTIVE" } }),
    ]).then(([paired, selected, volume, bogo, cartGoal, mixMatch, productDiscount]) => ({
      paired,
      selected,
      volume,
      bogo,
      cartGoal,
      mixMatch,
      productDiscount,
      total: paired + selected + volume + bogo + cartGoal + mixMatch + productDiscount,
    })).catch((e) => {
      console.warn("Could not load counts:", e);
      return { paired: 0, selected: 0, volume: 0, bogo: 0, cartGoal: 0, total: 0 };
    }),
    db.offer.findMany({
      where: { OR: shopConditions },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: {
        id: true,
        numericId: true,
        title: true,
        type: true,
        status: true,
        usageCount: true,
        totalRevenue: true,
        totalDiscountAmount: true,
        createdAt: true,
      },
    }).catch(() => []),
    db.orderUsage.findMany({
      where: {
        OR: shopConditions,
        createdAt: { gte: thirtyDaysAgo },
      },
      select: {
        id: true,
        orderId: true,
        totalPrice: true,
        discountAmount: true,
      },
    }).catch(() => []),
    getShopDetails(admin, session.shop),
    checkAllThemeBlocksStatus(admin, session.shop).catch(() => ({})),
  ]);

  // Background syncs and cleanups (fire without cluttering destructuring)
  Promise.all([
    syncAllActiveOffersToShopMetafield(admin).catch((e) => console.warn("Failed to sync paired offers:", e)),
    syncAllActiveSelectedOffersToShopMetafield(admin).catch((e) => console.warn("Failed to sync selected offers:", e)),
    syncAllActiveVolumeOffersToShopMetafield(admin).catch((e) => console.warn("Failed to sync volume offers:", e)),
    syncAllActiveBogoOffersToShopMetafield(admin).catch((e) => console.warn("Failed to sync bogo offers:", e)),
    syncAllActiveCartGoalOffersToShopMetafield(admin).catch((e) => console.warn("Failed to sync cart goal offers:", e)),
    syncAllActiveProductDiscountOffersToShopMetafield(admin).catch((e) => console.warn("Failed to sync product discount offers:", e)),
    cleanupLegacyDiscounts(admin).catch((e) => console.warn("Failed to cleanup legacy discounts:", e)),
  ]).catch(() => { });

  // Aggregate metrics
  const uniqueOrders = new Map();
  orderUsages.forEach((u) => {
    if (!uniqueOrders.has(u.orderId)) {
      uniqueOrders.set(u.orderId, u);
    }
  });
  const totalOrders = uniqueOrders.size;
  const addedRevenue = Array.from(uniqueOrders.values()).reduce((sum, o) => sum + (o.totalPrice || 0), 0);
  const aov = totalOrders > 0 ? addedRevenue / totalOrders : 0;

  const isAppEmbedEnabled = Boolean(statusResult?.isAppEmbedEnabled);
  const numericThemeId = statusResult?.numericThemeId;

  let productThemeEditorUrl = `https://admin.shopify.com/store/${shopName}/themes/current/editor?template=product`;
  if (numericThemeId) {
    themeEditorUrl = `https://admin.shopify.com/store/${shopName}/themes/${numericThemeId}/editor?context=apps${activateQuery}`;
    productThemeEditorUrl = `https://admin.shopify.com/store/${shopName}/themes/${numericThemeId}/editor?template=product`;
  }

  // Check if at least one product-level discount block is already added to the theme
  const isAnyBlockAdded = Boolean(
    themeBlocksStatus?.volume?.isBlockAdded ||
    themeBlocksStatus?.selected?.isBlockAdded ||
    themeBlocksStatus?.paired?.isBlockAdded ||
    themeBlocksStatus?.bogo?.isBlockAdded
  );

  return {
    shopName,
    shop: session.shop,
    themeEditorUrl,
    productThemeEditorUrl,
    isAppEmbedEnabled,
    isAnyBlockAdded,
    masterDiscounts,
    counts,
    recentOffers,
    metrics: {
      addedRevenue,
      totalOrders,
      aov,
      currencySymbol: shopDetails.currencySymbol,
    },
  };
};

export default function Index() {
  const {
    shopName,
    themeEditorUrl: initialUrl,
    productThemeEditorUrl,
    isAppEmbedEnabled: initialEnabled,
    isAnyBlockAdded,
    counts,
    recentOffers,
    metrics,
  } = useLoaderData();

  const fetcher = useFetcher();
  const navigate = useNavigate();

  const isAppEmbedEnabled = fetcher.data?.isAppEmbedEnabled ?? initialEnabled;
  const themeEditorUrl = fetcher.data?.themeEditorUrl ?? initialUrl;

  const [visible, setVisible] = useState({
    setupGuide: true,
  });

  const [expanded, setExpanded] = useState({
    step1: !isAppEmbedEnabled,
    step2: isAppEmbedEnabled && counts.total === 0,
    step3: isAppEmbedEnabled && counts.total > 0 && !isAnyBlockAdded,
    step4: false,
  });

  const [dealsFilter, setDealsFilter] = useState("all");

  useEffect(() => {
    const checkStatus = () => {
      if (document.visibilityState === "visible") {
        fetcher.load("/app/status");
      }
    };

    window.addEventListener("focus", checkStatus);
    document.addEventListener("visibilitychange", checkStatus);

    let intervalId;
    if (!isAppEmbedEnabled) {
      intervalId = setInterval(checkStatus, 5000);
    }

    return () => {
      window.removeEventListener("focus", checkStatus);
      document.removeEventListener("visibilitychange", checkStatus);
      if (intervalId) clearInterval(intervalId);
    };
  }, [fetcher, isAppEmbedEnabled]);

  const handleOpenTheme = (e) => {
    e?.preventDefault?.();
    if (themeEditorUrl) {
      window.open(themeEditorUrl, "_blank", "noopener,noreferrer");
    }
  };

  const completedSteps =
    (isAppEmbedEnabled ? 1 : 0) +
    (counts.total > 0 ? 1 : 0) +
    (isAnyBlockAdded ? 1 : 0);

  const formatMoney = (amount) => {
    return `${metrics.currencySymbol}${Number(amount || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  const getOfferEditUrl = (offer) => {
    const typeRouteMap = {
      PAIRED: "paired",
      SELECTED: "selected",
      VOLUME: "volume",
      BOGO: "bogo",
      CART_GOAL: "cart-goal",
      MIX_MATCH: "mix-match",
      PRODUCT_DISCOUNT: "product-discount",
    };
    const route = typeRouteMap[offer.type] || "paired";
    return `/app/offers/${route}/edit/${offer.id}`;
  };

  const getOfferTypeBadge = (type) => {
    switch (type) {
      case "PAIRED":
        return { label: "Frequently Bought", tone: "info" };
      case "SELECTED":
        return { label: "Add-ons", tone: "caution" };
      case "VOLUME":
        return { label: "Volume Tier", tone: "success" };
      case "BOGO":
        return { label: "BOGO", tone: "magic" };
      case "CART_GOAL":
        return { label: "Cart Goal", tone: "success" };
      case "MIX_MATCH":
        return { label: "Mix & Match", tone: "warning" };
      case "PRODUCT_DISCOUNT":
        return { label: "Product Discount", tone: "info" };
      default:
        return { label: type, tone: "neutral" };
    }
  };

  const filteredOffers = (recentOffers || []).filter((offer) => {
    if (dealsFilter === "published") return offer.status === "ACTIVE";
    if (dealsFilter === "draft") return offer.status !== "ACTIVE";
    return true;
  });

  const RECOMMENDED_CARDS = [
    {
      id: "bundles",
      title: "Frequently Bought Together",
      subtitle: "Bundle & Save",
      description: "Pair high-converting complementary items directly on your product pages with one-click checkout.",
      image: "/img1.png",
      actionText: "Try bundle offers",
      actionUrl: "/app/offers/paired/create",
      customizeUrl: "/app/customize/paired",
    },
    {
      id: "cart-goal",
      title: "Cart Goal Progress Bar",
      subtitle: "Spend More, Save More",
      description: "Encourage bigger cart values with an interactive progress bar for free gifts, discounts & free shipping.",
      image: "/img5.png",
      actionText: "Create cart goal",
      actionUrl: "/app/offers/cart-goal/create",
      customizeUrl: "/app/customize/cart-goal",
    },
    {
      id: "volume",
      title: "Quantity Breaks & Tiered Pricing",
      subtitle: "Buy More, Save More",
      description: "Motivate wholesale or multi-unit buying with clear tiered pricing tables on product pages.",
      image: "/img3.png",
      actionText: "Create volume tiers",
      actionUrl: "/app/offers/volume/create",
      customizeUrl: "/app/customize/volume",
    },
  ];

  return (
    <s-page heading="StackUp Bundles & Discounts">
      {/* <s-button
        slot="primary-action"
        variant="primary"
        onClick={() => navigate("/app/offers/new")}
      >
        + Create discount
      </s-button>
      <s-button
        slot="secondary-actions"
        onClick={() => navigate("/app/customize")}
      >
        Customize widgets
      </s-button>
      <s-button
        slot="secondary-actions"
        onClick={() => navigate("/app/analytics")}
      >
        View Analytics
      </s-button> */}



      <s-stack gap="base">

        {/* ========================================================================= */}
        {/* 2. OVERVIEW METRICS STRIP                                                  */}
        {/* ========================================================================= */}

        <s-stack direction="inline" justifyContent="space-between" alignItems="end">
          <s-box>
            <s-heading>Overview</s-heading>
            <s-paragraph>Performance summary for the last 30 days</s-paragraph>
          </s-box>
          <s-box>
            <s-stack direction="inline" gap="base">
              <s-box>
                <s-button
                  variant="secondary"
                  tone="neutral"
                  icon="chart-vertical"
                  accessibilityLabel="View full analytics"
                  interestFor="btn-tip-analytics"
                  onClick={() => navigate("/app/analytics")}
                />
                <s-tooltip id="btn-tip-analytics">View full analytics</s-tooltip>
              </s-box>

              <s-box>
                <s-button
                  variant="secondary"
                  tone="neutral"
                  icon="layout-buy-button-horizontal"
                  accessibilityLabel="Customize widgets"
                  interestFor="btn-tip-customize"
                  onClick={() => navigate("/app/customize")}
                />
                <s-tooltip id="btn-tip-customize">Customize widgets</s-tooltip>
              </s-box>

              <s-box>
                <s-button
                  variant="secondary"
                  tone="neutral"
                  icon="apps"
                  accessibilityLabel="View all discount offers"
                  interestFor="btn-tip-offers"
                  onClick={() => navigate("/app/offers")}
                />
                <s-tooltip id="btn-tip-offers">Create discount offers</s-tooltip>
              </s-box>
            </s-stack>
          </s-box>
        </s-stack>
        <s-section
        // heading="Overview"
        // subheading="Performance summary for the last 30 days"
        >
          {/* Header Action Controls */}
          <s-stack slot="secondary-actions" direction="inline" gap="small-200" alignItems="center">
            {isAppEmbedEnabled ? (
              <s-badge tone="success">● Widget on</s-badge>
            ) : (
              <s-badge tone="critical">● Widget off</s-badge>
            )}

            {!isAppEmbedEnabled && (
              <s-button
                variant="primary"
                onClick={handleOpenTheme}
                href={themeEditorUrl}
                target="_blank"
                icon="external"
              >
                Turn on
              </s-button>
            )}

            <s-button
              variant="tertiary"
              tone="neutral"
              onClick={() => navigate("/app/analytics")}
            >
              Full Analytics →
            </s-button>
          </s-stack>

          {/* 4 Metric Columns with vertical dividers */}
          <s-grid
            gridTemplateColumns="@container (inline-size <= 600px) 1fr, 1fr auto 1fr auto 1fr auto 1fr"
            gap="small"
            alignItems="center"
          >
            <s-clickable
              href="/app/analytics"
              paddingBlock="small-400"
              paddingInline="small-100"
              borderRadius="base"
            >
              <s-grid gap="small-300">
                <s-text color="subdued">Added revenue</s-text>
                <s-heading size="medium">
                  <s-badge tone="success">
                    {formatMoney(metrics.addedRevenue)}
                  </s-badge>
                </s-heading>
              </s-grid>
            </s-clickable>

            <s-divider direction="block" />

            <s-clickable
              href="/app/analytics"
              paddingBlock="small-400"
              paddingInline="small-100"
              borderRadius="base"
            >
              <s-grid gap="small-300">
                <s-text color="subdued">Orders with discounts</s-text>
                <s-badge tone="info">
                  <s-heading size="medium">{metrics.totalOrders}</s-heading>
                </s-badge>
              </s-grid>
            </s-clickable>

            <s-divider direction="block" />

            <s-clickable
              href="/app/analytics"
              paddingBlock="small-400"
              paddingInline="small-100"
              borderRadius="base"
            >
              <s-grid gap="small-300">
                <s-text color="subdued">Average order value</s-text>
                <s-heading size="medium">
                  <s-badge tone="caution">
                    {metrics.totalOrders > 0 ? formatMoney(metrics.aov) : "—"}
                  </s-badge>
                </s-heading>
              </s-grid>
            </s-clickable>

            <s-divider direction="block" />

            <s-clickable
              href="/app/offers"
              paddingBlock="small-400"
              paddingInline="small-100"
              borderRadius="base"
            >
              <s-grid gap="small-300">
                <s-text color="subdued">Active campaigns</s-text>
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  <s-badge tone={counts.total > 0 ? "warning" : "neutral"}>
                    <s-stack direction="inline" gap="small-300">
                      <s-heading size="medium">{counts.total}</s-heading>
                      {counts.total > 0 ? "Live" : "Idle"}
                    </s-stack>
                  </s-badge>
                </s-stack>
              </s-grid>
            </s-clickable>
          </s-grid>
        </s-section>

        {/* ========================================================================= */}
        {/* . SETUP GUIDE (TOP)                                                      */}
        {/* ========================================================================= */}
        {visible.setupGuide && (
          <s-section>
            <s-grid gap="base">
              <s-grid gap="small-200">
                <s-grid
                  gridTemplateColumns="1fr auto auto"
                  gap="small-300"
                  alignItems="center"
                >
                  <s-heading>Setup guide</s-heading>

                  <s-button
                    accessibilityLabel="Toggle setup guide"
                    variant="tertiary"
                    tone="neutral"
                    onClick={() => setExpanded({ ...expanded, guide: !expanded.guide })}
                    icon={expanded.guide ? "chevron-up" : "chevron-down"}
                  />
                </s-grid>
                {/* <s-paragraph>
                  Use this personalized guide to get your store ready for sales.
                </s-paragraph> */}
                <s-paragraph color="subdued">
                  {completedSteps} out of 4 steps completed
                </s-paragraph>
                <s-progress
                  accessibilityLabel="Setup progress"
                  value={completedSteps}
                  tone={completedSteps >= 3 ? "success" : ""}
                  max="4"
                />
              </s-grid>

              <s-box
                borderRadius="base"
                border="base"
                background="base"
                display={expanded.guide !== false ? "auto" : "none"}
              >
                {/* Step 1: Turn on App Embed */}
                <s-box>
                  <s-grid gridTemplateColumns="1fr auto" gap="base" padding="small" alignItems="center">
                    <s-stack direction="inline" gap="small-200" alignItems="center">
                      <s-icon
                        type={isAppEmbedEnabled ? "check-circle-filled" : "circle-dashed"}
                        tone={isAppEmbedEnabled ? "success" : "neutral"}
                        color={isAppEmbedEnabled ? undefined : "subdued"}
                      />
                      <s-text weight="medium">Turn on the app embed in your theme</s-text>
                    </s-stack>
                    <s-button
                      accessibilityLabel="Toggle step 1 details"
                      variant="tertiary"
                      onClick={() => setExpanded({ ...expanded, step1: !expanded.step1 })}
                      icon={expanded.step1 ? "chevron-up" : "chevron-down"}
                    />
                  </s-grid>
                  <s-box
                    padding="small"
                    paddingBlockStart="none"
                    display={expanded.step1 ? "auto" : "none"}
                  >
                    <s-box padding="base" background="subdued" borderRadius="base">
                      <s-grid
                        gridTemplateColumns="1fr auto"
                        gap="base"
                        alignItems="center"
                      >
                        <s-grid gap="small-200">
                          <s-paragraph>
                            StackUp requires the Theme App Embed to render bundles, add-on checkboxes, volume tables, and cart progress bars on your storefront.
                          </s-paragraph>
                          <s-stack direction="inline" gap="small-200" alignItems="center">
                            {isAppEmbedEnabled ? (
                              <s-badge tone="success">Active in Theme</s-badge>
                            ) : (
                              <s-button
                                variant="primary"
                                onClick={handleOpenTheme}
                                href={themeEditorUrl}
                                target="_blank"
                              >
                                Turn on in Theme Editor
                              </s-button>
                            )}
                            <s-button
                              variant="tertiary"
                              tone="neutral"
                              onClick={() => fetcher.load("/app/status")}
                            >
                              Check status
                            </s-button>
                          </s-stack>
                        </s-grid>
                        <s-box maxBlockSize="80px" maxInlineSize="80px">
                          <s-image
                            src="https://cdn.shopify.com/s/assets/admin/checkout/settings-customizecart-705f57c725ac05be5a34ec20c05b94298cb8afd10aac7bd9c7ad02030f48cfa0.svg"
                            alt="Theme customization illustration"
                          />
                        </s-box>
                      </s-grid>
                    </s-box>
                  </s-box>
                </s-box>

                <s-divider />

                {/* Step 2: Activate First Discount Offer */}
                <s-box>
                  <s-grid gridTemplateColumns="1fr auto" gap="base" padding="small" alignItems="center">
                    <s-stack direction="inline" gap="small-200" alignItems="center">
                      <s-icon
                        type={counts.total > 0 ? "check-circle-filled" : "circle-dashed"}
                        tone={counts.total > 0 ? "success" : "neutral"}
                        color={counts.total > 0 ? undefined : "subdued"}
                      />
                      <s-text weight="medium">Activate your first discount offer</s-text>
                    </s-stack>
                    <s-button
                      accessibilityLabel="Toggle step 2 details"
                      variant="tertiary"
                      onClick={() => setExpanded({ ...expanded, step2: !expanded.step2 })}
                      icon={expanded.step2 ? "chevron-up" : "chevron-down"}
                    />
                  </s-grid>
                  <s-box
                    padding="small"
                    paddingBlockStart="none"
                    display={expanded.step2 ? "auto" : "none"}
                  >
                    <s-box padding="base" background="subdued" borderRadius="base">
                      <s-grid
                        gridTemplateColumns="1fr auto"
                        gap="base"
                        alignItems="center"
                      >
                        <s-grid gap="small-200">
                          <s-paragraph>
                            Choose from 5 high-converting discount models: Frequently Bought Together, Product Add-ons, Tiered Quantity Breaks, BOGO, or Cart Goals.
                          </s-paragraph>
                          <s-stack direction="inline" gap="small-200" alignItems="center">
                            {counts.total > 0 ? (
                              <s-badge tone="success">{counts.total} Active Offer{counts.total === 1 ? "" : "s"}</s-badge>
                            ) : (
                              <s-button
                                variant="primary"
                                onClick={() => navigate("/app/offers/new")}
                              >
                                Create an Offer
                              </s-button>
                            )}
                          </s-stack>
                        </s-grid>
                        <s-box maxBlockSize="80px" maxInlineSize="80px">
                          <s-image
                            src="https://cdn.shopify.com/s/assets/admin/checkout/settings-customizecart-705f57c725ac05be5a34ec20c05b94298cb8afd10aac7bd9c7ad02030f48cfa0.svg"
                            alt="Create offer illustration"
                          />
                        </s-box>
                      </s-grid>
                    </s-box>
                  </s-box>
                </s-box>

                <s-divider />

                {/* Step 3: Add Widget Blocks in Theme Editor */}
                <s-box>
                  <s-grid gridTemplateColumns="1fr auto" gap="base" padding="small" alignItems="center">
                    <s-stack direction="inline" gap="small-200" alignItems="center">
                      <s-icon
                        type={isAnyBlockAdded ? "check-circle-filled" : "circle-dashed"}
                        tone={isAnyBlockAdded ? "success" : "neutral"}
                        color={isAnyBlockAdded ? undefined : "subdued"}
                      />
                      <s-text weight="medium">Add discount blocks to your theme</s-text>
                    </s-stack>
                    <s-button
                      accessibilityLabel="Toggle step 3 details"
                      variant="tertiary"
                      onClick={() => setExpanded({ ...expanded, step3: !expanded.step3 })}
                      icon={expanded.step3 ? "chevron-up" : "chevron-down"}
                    />
                  </s-grid>
                  <s-box
                    padding="small"
                    paddingBlockStart="none"
                    display={expanded.step3 ? "auto" : "none"}
                  >
                    <s-box padding="base" background="subdued" borderRadius="base">
                      <s-grid
                        gridTemplateColumns="1fr auto"
                        gap="base"
                        alignItems="center"
                      >
                        <s-grid gap="small-200">
                          <s-paragraph>
                            Open your theme editor on the Product page, click <b>Add block</b>, and add the StackUp widget blocks (
                            <b>
                              "Quantity Breaks",
                            </b>
                            <b>
                              "Product Add-ons",
                            </b>
                            <b>
                              "Frequently Bought",
                            </b>
                            <b>
                              "BOGO"
                            </b>
                            ) where you want them to appear.
                          </s-paragraph>
                          <s-stack direction="inline" gap="small-200" alignItems="center">
                            {isAnyBlockAdded ? (
                              <s-badge tone="success">Blocks Added in Theme</s-badge>
                            ) : (
                              <s-button
                                variant="primary"
                                href={productThemeEditorUrl}
                                target="_blank"
                                icon="external"
                              >
                                Open Theme Editor
                              </s-button>
                            )}
                          </s-stack>
                        </s-grid>
                        <s-box maxBlockSize="80px" maxInlineSize="80px">
                          <s-image
                            src="https://cdn.shopify.com/s/assets/admin/checkout/settings-customizecart-705f57c725ac05be5a34ec20c05b94298cb8afd10aac7bd9c7ad02030f48cfa0.svg"
                            alt="Add block illustration"
                          />
                        </s-box>
                      </s-grid>
                    </s-box>
                  </s-box>
                </s-box>

                <s-divider />

                {/* Step 4: Customize Widget Styling (Optional) */}
                <s-box>
                  <s-grid gridTemplateColumns="1fr auto" gap="base" padding="small" alignItems="center">
                    <s-stack direction="inline" gap="small-200" alignItems="center">
                      <s-icon
                        type="circle-dashed"
                        tone="neutral"
                        color="subdued"
                      />
                      <s-text weight="medium">Customize widget styling to match your brand (Optional)</s-text>
                    </s-stack>
                    <s-button
                      accessibilityLabel="Toggle step 4 details"
                      variant="tertiary"
                      onClick={() => setExpanded({ ...expanded, step4: !expanded.step4 })}
                      icon={expanded.step4 ? "chevron-up" : "chevron-down"}
                    />
                  </s-grid>
                  <s-box
                    padding="small"
                    paddingBlockStart="none"
                    display={expanded.step4 ? "auto" : "none"}
                  >
                    <s-box padding="base" background="subdued" borderRadius="base">
                      <s-grid
                        gridTemplateColumns="1fr auto"
                        gap="base"
                        alignItems="center"
                      >
                        <s-grid gap="small-200">
                          <s-paragraph>
                            Tailor fonts, button colors, badges, and layout styles in the Customization panel so widgets blend seamlessly into your storefront theme.
                          </s-paragraph>
                          <s-stack direction="inline" gap="small-200">
                            <s-button
                              variant="primary"
                              onClick={() => navigate("/app/customize")}
                            >
                              Customize widgets
                            </s-button>
                          </s-stack>
                        </s-grid>
                        <s-box maxBlockSize="80px" maxInlineSize="80px">
                          <s-image
                            src="https://cdn.shopify.com/s/assets/admin/checkout/settings-customizecart-705f57c725ac05be5a34ec20c05b94298cb8afd10aac7bd9c7ad02030f48cfa0.svg"
                            alt="Widget customization illustration"
                          />
                        </s-box>
                      </s-grid>
                    </s-box>
                  </s-box>
                </s-box>
              </s-box>
            </s-grid>
          </s-section>
        )}

        {/* ========================================================================= */}
        {/* 4. RECOMMENDED FOR YOU (POPULAR ENGINES TILES)                            */}
        {/* ========================================================================= */}
        <s-section heading="Recommended for you">
          <s-button
            slot="secondary-actions"
            onClick={() => navigate("/app/offers/new")}
          >
            See all engines
          </s-button>

          <s-grid
            gridTemplateColumns="repeat(auto-fit, minmax(260px, 1fr))"
            gap="base"
          >
            {RECOMMENDED_CARDS.map((card) => (
              <s-box
                key={card.id}
                border="base"
                borderRadius="base"
                overflow="hidden"
                background="surface"
              >
                <s-clickable
                  href={card.actionUrl}
                  accessibilityLabel={`${card.title} offer`}
                >
                  <s-image
                    aspectRatio="16/9"
                    objectFit="contain"
                    alt={card.title}
                    src={card.image}
                  />
                </s-clickable>
                <s-divider />
                <s-stack gap="base" padding="base" justifyContent="space-between">
                  <s-stack gap="small-200">
                    <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                      <s-heading size="small">{card.title}</s-heading>
                      {/* <s-badge tone="info">{card.subtitle}</s-badge> */}
                    </s-stack>
                    <s-paragraph color="subdued">
                      {card.description}
                    </s-paragraph>
                  </s-stack>

                  {/* <s-stack direction="inline" gap="small-200" justifyContent="space-between" alignItems="center">
                    <s-button
                      variant="secondary"
                      onClick={() => navigate(card.customizeUrl)}
                    >
                      Customize
                    </s-button>
                    <s-button
                      variant="primary"
                      onClick={() => navigate(card.actionUrl)}
                    >
                      {card.actionText}
                    </s-button>
                  </s-stack> */}
                </s-stack>
              </s-box>
            ))}
          </s-grid>
        </s-section>


      </s-stack>
    </s-page>
  );
}
