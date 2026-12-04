import { useState } from "react";
import { useLoaderData, useNavigate, useNavigation } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { syncAppStatusMetafield } from "../utils/appStatus.server";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shopName = session.shop.replace(".myshopify.com", "");

  // eslint-disable-next-line no-undef
  const clientId = process.env.SHOPIFY_API_KEY || "";

  // 1. Check accurate theme app embed status and active theme ID
  let isAppEmbedEnabled = false;
  let activeThemeId = null;

  try {
    const statusResult = await syncAppStatusMetafield(admin);
    isAppEmbedEnabled = Boolean(statusResult?.isAppEmbedEnabled);
    activeThemeId = statusResult?.numericThemeId || null;
  } catch (err) {
    console.error("[Customization] Error checking app embed status:", err);
  }

  // 2. Count active offers per type
  let counts = { paired: 0, selected: 0, volume: 0, bogo: 0, cartGoal: 0, mixMatch: 0, productDiscount: 0, total: 0 };
  try {
    const [pairedCount, selectedCount, volumeCount, bogoCount, cartGoalCount, mixMatchCount, productDiscountCount] = await Promise.all([
      db.offer.count({ where: { shop: session.shop, type: "PAIRED", status: "ACTIVE" } }),
      db.offer.count({ where: { shop: session.shop, type: "SELECTED", status: "ACTIVE" } }),
      db.offer.count({ where: { shop: session.shop, type: "VOLUME", status: "ACTIVE" } }),
      db.offer.count({ where: { shop: session.shop, type: "BOGO", status: "ACTIVE" } }),
      db.offer.count({ where: { shop: session.shop, type: "CART_GOAL", status: "ACTIVE" } }),
      db.offer.count({ where: { shop: session.shop, type: "MIX_MATCH", status: "ACTIVE" } }),
      db.offer.count({ where: { shop: session.shop, type: "PRODUCT_DISCOUNT", status: "ACTIVE" } }),
    ]);

    counts = {
      paired: pairedCount,
      selected: selectedCount,
      volume: volumeCount,
      bogo: bogoCount,
      cartGoal: cartGoalCount,
      mixMatch: mixMatchCount,
      productDiscount: productDiscountCount,
      total: pairedCount + selectedCount + volumeCount + bogoCount + cartGoalCount + mixMatchCount + productDiscountCount,
    };
  } catch (dbErr) {
    console.error("[Customization] DB count error:", dbErr);
  }

  return {
    shopName,
    activeThemeId,
    clientId,
    isAppEmbedEnabled,
    counts,
  };
};

export default function Customization() {
  const { shopName, activeThemeId, clientId, isAppEmbedEnabled, counts } = useLoaderData();
  const navigate = useNavigate();
  const navigation = useNavigation();

  const [navigatingId, setNavigatingId] = useState(null);

  const isNavigating = navigation.state === "loading";

  const themeEditorUrl = activeThemeId && clientId
    ? `https://${shopName}.myshopify.com/admin/themes/${activeThemeId}/editor?context=apps&activateAppId=${clientId}/app-embed`
    : `https://${shopName}.myshopify.com/admin/themes/current/editor`;

  const widgetItems = [
    {
      id: "paired",
      filterCategory: "paired",
      title: "Frequently Bought",
      badgeLabel: "Frequently Bought",
      badgeTone: "info",
      description: "Customize bundle widget layout, heading text, bundle discount badges, and 'Add Both to Cart' button styling.",
      image: "/img1.png",
      alt: "Frequently Bought Together Widget Preview",
      activeOffers: counts.paired,
      customizeUrl: "/app/customize/paired",
    },
    {
      id: "selected",
      filterCategory: "selected",
      title: "Product Add-ons",
      badgeLabel: "Product Add-ons",
      badgeTone: "caution",
      description: "Customize add-on product recommendation checkboxes, upgrade discount pills, and dynamic subtotal calculations.",
      image: "/img2.png",
      alt: "Product Add-ons Widget Preview",
      activeOffers: counts.selected,
      customizeUrl: "/app/customize/selected",
    },
    {
      id: "volume",
      filterCategory: "volume",
      title: "Volume Discount",
      badgeLabel: "Volume Discount",
      badgeTone: "success",
      description: "Customize tiered pricing tables, 'Most Popular' / 'Best Value' badges, quantity selectors, and instant cart discounts.",
      image: "/img3.png",
      alt: "Volume Discount Preview",
      activeOffers: counts.volume,
      customizeUrl: "/app/customize/volume",
    },
    {
      id: "bogo",
      filterCategory: "bogo",
      title: "BOGO & Buy X Get Y",
      badgeLabel: "BOGO & Buy X Get Y",
      badgeTone: "magic",
      description: "Customize Buy X Get Y promotional cards, free gift reward badges, equal or lesser value notice, and single CTA button.",
      image: "/img4.png",
      alt: "Automatic BOGO & Buy X Get Y Preview",
      activeOffers: counts.bogo,
      customizeUrl: "/app/customize/bogo",
    },
    {
      id: "cart-goal",
      filterCategory: "cart-goal",
      title: "Cart Goal",
      badgeLabel: "Cart Goal",
      badgeTone: "warning",
      description: "Customize animated progress bar colors, milestone marker icons, motivational copy templates, and cart drawer placement.",
      image: "/img5.png",
      alt: "Cart Goal Progress Bar Preview",
      activeOffers: counts.cartGoal,
      customizeUrl: "/app/customize/cart-goal",
    },
    {
      id: "mix-match",
      filterCategory: "mix-match",
      title: "Mix & Match",
      badgeLabel: "Mix & Match",
      badgeTone: "magic",
      description: "Customize box slots, tier badge, interactive progress bar colors, product card selectors, and 'Add Box to Cart' button styling.",
      image: "/img6.png",
      alt: "Mix & Match Bundle Preview",
      activeOffers: counts.mixMatch,
      customizeUrl: "/app/customize/mix-match",
    },
    {
      id: "product-discount",
      filterCategory: "product-discount",
      title: "Product Discount",
      badgeLabel: "Product Discount",
      badgeTone: "info",
      description: "Customize the storefront flash sale announcement bar, countdown timer, and product page sale badge & strikethrough pricing.",
      image: "/img3.png",
      alt: "Product Discount Preview",
      activeOffers: counts.productDiscount,
      customizeUrl: "/app/customize/product-discount",
    },
  ];

  const handleCustomizeClick = (item) => {
    setNavigatingId(item.id);
    navigate(item.customizeUrl);
  };

  return (
    <s-page heading="Customization">
      {/* App Embed Alert (only shown if embed is NOT enabled) */}
      {!isAppEmbedEnabled && (
        <s-box paddingBlockEnd="base">
          <s-banner heading="Theme App Embed Required" tone="caution">
            <s-paragraph>
              To ensure your customized widgets and live discount calculations render seamlessly on your product pages, activate the StackUp App Embed in your theme.
            </s-paragraph>
            <s-button
              slot="action"
              variant="primary"
              href={themeEditorUrl}
              target="_blank"
            >
              Activate in Theme Editor
            </s-button>
          </s-banner>
        </s-box>
      )}

      {/* Title and Description */}
      <s-box paddingBlockEnd="base">
        <s-stack gap="small-500">
          <s-heading>Customize Storefront Widgets</s-heading>
          <s-paragraph color="subdued">
            Personalize the colors, text, badges, and button behavior for each StackUp widget to match your store’s theme.
          </s-paragraph>
        </s-stack>
      </s-box>

      {/* Polaris Web Component Grid for Widget Customization Cards */}
      <s-grid gridTemplateColumns="repeat(auto-fit, minmax(250px, 1fr))" gap="base">
        {widgetItems.map((item) => {
          const isThisLoading = navigatingId === item.id || (isNavigating && navigatingId === item.id);
          const isAnyDisabled = Boolean(navigatingId) || isNavigating;

          return (
            <s-box
              key={item.id}
              background="surface"
              border="base"
              borderRadius="base"
              padding="base"
            >
              <s-stack gap="base" justifyContent="space-between">
                <s-stack gap="base">
                  {/* Visual Preview Banner */}
                  <s-box
                    borderRadius="base"
                    overflow="hidden"
                    border="base"
                    background="subdued"
                  >
                    <s-image
                      src={item.image}
                      alt={item.alt}
                      aspectRatio="16/9"
                      objectFit="contain"
                      inlineSize="fill"
                    />
                  </s-box>

                  {/* Badge, Title & Description */}
                  <s-stack gap="small">
                    <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                      <s-heading size="medium">{item.title}</s-heading>
                      {item.id === "mix-match" || item.id === "bogo" || item.id === "product-discount" || item.id === "volume" ? (
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            padding: "2px 8px",
                            borderRadius: "8px",
                            fontSize: "12px",
                            fontWeight: 500,
                            lineHeight: "16px",
                            whiteSpace: "nowrap",
                            backgroundColor:
                              item.id === "mix-match"
                                ? "#a7f3d0"
                                : item.id === "product-discount"
                                  ? "#e0e7ff"
                                  : item.id === "volume"
                                    ? "#fde5b8"
                                    : "#e4c7ff",
                            color:
                              item.id === "mix-match"
                                ? "#065f46"
                                : item.id === "product-discount"
                                  ? "#3730a3"
                                  : item.id === "volume"
                                    ? "#78350f"
                                    : "#3b0764",
                          }}
                        >
                          {item.badgeLabel}
                        </span>
                      ) : (
                        <s-badge tone={item.badgeTone}>{item.badgeLabel}</s-badge>
                      )}
                    </s-stack>
                    <s-text tone="subdued">{item.description}</s-text>
                  </s-stack>
                </s-stack>

                {/* Status and Action Buttons */}
                <s-stack gap="small">
                  <s-divider />
                  <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                    <s-badge tone={item.activeOffers > 0 ? "success" : "neutral"}
                      icon={item.activeOffers > 0 ? "status-active" : ""}
                    >
                      {item.activeOffers > 0
                        ? `${item.activeOffers} Active Offer${item.activeOffers === 1 ? "" : "s"}`
                        : "0 Active Offers"}
                    </s-badge>
                    <s-button
                      variant="primary"
                      loading={isThisLoading}
                      disabled={isAnyDisabled}
                      onClick={() => handleCustomizeClick(item)}
                      icon="image-magic"
                    >
                      Customize Widget
                    </s-button>
                  </s-stack>
                </s-stack>
              </s-stack>
            </s-box>
          );
        })}
      </s-grid>
    </s-page>
  );
}
