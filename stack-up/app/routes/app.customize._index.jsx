import { useState } from "react";
import {
  useLoaderData,
  useNavigate,
  useNavigation,
} from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { syncAppStatusMetafield } from "../utils/appStatus.server";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);

  const shopName = session.shop.replace(".myshopify.com", "");

  // eslint-disable-next-line no-undef
  const clientId = process.env.SHOPIFY_API_KEY || "";

  let isAppEmbedEnabled = false;
  let activeThemeId = null;

  try {
    const status = await syncAppStatusMetafield(admin);

    isAppEmbedEnabled = Boolean(status?.isAppEmbedEnabled);
    activeThemeId = status?.numericThemeId || null;
  } catch (error) {
    console.error("[Customization] App embed status error:", error);
  }

  let counts = {
    paired: 0,
    selected: 0,
    volume: 0,
    bogo: 0,
    cartGoal: 0,
    mixMatch: 0,
    productDiscount: 0,
    total: 0,
  };

  try {
    const types = [
      ["paired", "PAIRED"],
      ["selected", "SELECTED"],
      ["volume", "VOLUME"],
      ["bogo", "BOGO"],
      ["cartGoal", "CART_GOAL"],
      ["mixMatch", "MIX_MATCH"],
      ["productDiscount", "PRODUCT_DISCOUNT"],
    ];

    const results = await Promise.all(
      types.map(([, type]) =>
        db.offer.count({
          where: {
            shop: session.shop,
            type,
            status: "ACTIVE",
          },
        }),
      ),
    );

    counts = {
      ...Object.fromEntries(
        types.map(([key], index) => [key, results[index]]),
      ),
      total: results.reduce((total, count) => total + count, 0),
    };
  } catch (error) {
    console.error("[Customization] Offer count error:", error);
  }

  return {
    shopName,
    clientId,
    activeThemeId,
    isAppEmbedEnabled,
    counts,
  };
};

export default function Customization() {
  const {
    shopName,
    clientId,
    activeThemeId,
    isAppEmbedEnabled,
    counts,
  } = useLoaderData();

  const navigate = useNavigate();
  const navigation = useNavigation();

  const [activeFilter, setActiveFilter] = useState("all");

  const themeEditorUrl =
    activeThemeId && clientId
      ? `https://${shopName}.myshopify.com/admin/themes/${activeThemeId}/editor?context=apps&activateAppId=${clientId}/app-embed`
      : `https://${shopName}.myshopify.com/admin/themes/current/editor`;

  const items = [
    {
      id: "paired",
      icon: "discount",
      title: "Frequently Bought",
      description:
        "Personalize bundle headings, product cards, discount badges, and the Add Both to Cart button.",
      image: "/new-1.png",
      alt: "Frequently bought together widget preview",
      activeOffers: counts.paired,
      customizeUrl: "/app/customize/paired",
    },
    {
      id: "selected",
      icon: "product-add",
      title: "Product Add Ons",
      description:
        "Style add-on checkboxes, discount badges, borders, and subtotals.",
      image: "/new-2.png",
      alt: "Product add ons widget preview",
      activeOffers: counts.selected,
      customizeUrl: "/app/customize/selected",
    },
    {
      id: "volume",
      title: "Volume Discount",
      icon: "cart-discount",
      description:
        "Customize quantity tiers, selection borders, table colors, and Most Popular or Best Value badges.",
      image: "/new-3.png",
      alt: "Volume discount widget preview",
      activeOffers: counts.volume,
      customizeUrl: "/app/customize/volume",
    },
    {
      id: "bogo",
      title: "BOGO & Buy X Get Y",
      icon: "gift-card",
      description:
        "Customize offer cards, free-gift badges, messages, and buttons.",
      image: "/new-4.png",
      alt: "BOGO and Buy X Get Y widget preview",
      activeOffers: counts.bogo,
      customizeUrl: "/app/customize/bogo",
    },
    {
      id: "cart-goal",
      title: "Cart Goal",
      icon: "cart-sale",
      description:
        "Style your cart progress bar, milestone icons, and reward messages.",
      image: "/new-6.png",
      alt: "Cart goal progress bar preview",
      activeOffers: counts.cartGoal,
      customizeUrl: "/app/customize/cart-goal",
    },
    {
      id: "mix-match",
      title: "Mix & Match",
      icon: "metaobject-list",
      description:
        "Customize box slots, tier badges, progress bar, product cards, and buttons.",
      image: "/new-5.png",
      alt: "Mix and match bundle widget preview",
      activeOffers: counts.mixMatch,
      customizeUrl: "/app/customize/mix-match",
    },
    {
      id: "product-discount",
      icon: "order",
      title: "Product Discount",
      description:
        "Style sale banners, countdown timers, sale prices, and discount badges.",
      image: "/new-7.png",
      alt: "Product discount widget preview",
      activeOffers: counts.productDiscount,
      customizeUrl: "/app/customize/product-discount",
    },
  ];

  const filtered =
    activeFilter === "all"
      ? items
      : items.filter((item) => item.id === activeFilter);

  return (
    <s-page heading="Customization" >
      <s-button
        slot="secondary-actions"
        href={themeEditorUrl}
        target="_blank"
      >
        Open theme editor
      </s-button>

      <s-stack gap="base" >
        {!isAppEmbedEnabled && (
          <s-banner
            heading="Activate StackUp on your store"
            tone="warning"
          >
            {/* <s-stack gap="base"> */}
            <s-paragraph>
              Turn on StackUp in your Theme Editor and click Save so your offers can show on your store.
            </s-paragraph>

            <s-button slot="secondary-actions" href={themeEditorUrl} target="_blank">
              Open Theme Editor
            </s-button>
            {/* </s-stack> */}
          </s-banner>
        )}

        {/* Introduction */}
        <s-section>
          <s-query-container>
            <s-stack
              direction="inline"
              justifyContent="space-between"
              alignItems="center"
              gap="large"
            >
              <s-stack direction="inline" alignItems="center" gap="base">
                <s-box
                  padding="base"
                  background="subdued"
                  borderRadius="large"
                >
                  <s-icon type="paint-brush-flat" size="base" />
                </s-box>

                <s-stack>
                  <s-heading>
                    Match every offer to your store
                  </s-heading>

                  <s-paragraph color="subdued">
                    Adjust colors, text, badges, and buttons so every offer fits your theme.
                  </s-paragraph>
                </s-stack>
              </s-stack>

              <s-badge tone={counts.total > 0 ? "success" : "neutral"}>
                {counts.total} Active offers
              </s-badge>
            </s-stack>
          </s-query-container>
        </s-section>

        {/* Responsive sidebar and gallery */}
        <s-query-container>
          <s-grid
            gridTemplateColumns="@container (inline-size > 900px) 230px 1fr, 1fr"
            gap="large"
            alignItems="start"
          >
            <div style={{ position: "sticky", top: "0" }}>
              <s-section heading="Widget library">
                <s-stack gap="small">
                  <s-button
                    icon="apps"
                    variant={
                      activeFilter === "all" ? "primary" : "tertiary"
                    }
                    onClick={() => setActiveFilter("all")}
                  >
                    All widgets ({items.length})
                  </s-button>

                  {items.map((item) => (
                    <s-button
                      key={item.id}
                      icon={item.icon}
                      variant={
                        activeFilter === item.id
                          ? "primary"
                          : "tertiary"
                      }
                      onClick={() => setActiveFilter(item.id)}
                    >
                      {item.title}
                    </s-button>
                  ))}

                  <s-divider />

                  <s-box>
                    <s-stack gap="small">
                      <s-text type="strong">
                        Keep your brand consistent
                      </s-text>

                      <s-paragraph color="subdued">
                        Match widget colors and buttons to your
                        storefront theme.
                      </s-paragraph>
                    </s-stack>
                  </s-box>
                </s-stack>
              </s-section>
            </div>


            <s-stack gap="base">
              <s-stack
                direction="inline"
                justifyContent="space-between"
                alignItems="center"
                gap="base"
                paddingBlockStart="large"
              >
                <s-heading>Your storefront widgets</s-heading>

                <s-badge>
                  {filtered.length} widgets
                </s-badge>
              </s-stack>

              <s-query-container>
                <s-grid
                  gridTemplateColumns="@container (inline-size > 600px) 1fr 1fr, 1fr"
                  gap="base"
                >
                  {filtered.map((item) => (
                    <s-box
                      key={item.id}
                      border="base"
                      borderRadius="large"
                      overflow="hidden"
                      background="base"
                    >
                      {/* Widget preview */}
                      <s-box
                        background="subdued"
                      // padding="base"
                      >
                        <s-image
                          src={item.image}
                          alt={item.alt}
                          aspectRatio="16/9"
                          objectFit="contain"
                        />
                      </s-box>

                      <s-divider />

                      {/* Widget details */}
                      <s-box padding="large">
                        <s-stack gap="base">
                          <s-stack
                            direction="inline"
                            justifyContent="space-between"
                            alignItems="center"
                            gap="small"
                          >
                            <s-heading>{item.title}</s-heading>

                            <s-badge
                              tone={
                                item.activeOffers > 0
                                  ? "success"
                                  : "neutral"
                              }
                            >
                              {item.activeOffers} active
                            </s-badge>
                          </s-stack>

                          <s-paragraph color="subdued">
                            {item.description}
                          </s-paragraph>

                          <s-divider />

                          <s-stack
                            direction="inline"
                            justifyContent="space-between"
                            alignItems="center"
                            gap="small"
                          >
                            <s-text color="subdued">
                              Design & appearance
                            </s-text>

                            <s-button
                              variant="secondary"
                              accessibilityLabel={`Customize ${item.title}`}
                              loading={
                                navigation.state !== "idle" &&
                                navigation.location?.pathname ===
                                item.customizeUrl
                              }
                              disabled={
                                navigation.state !== "idle"
                              }
                              onClick={() =>
                                navigate(item.customizeUrl)
                              }
                            >
                              Customize
                            </s-button>
                          </s-stack>
                        </s-stack>
                      </s-box>
                    </s-box>
                  ))}
                </s-grid>
              </s-query-container>
            </s-stack>

          </s-grid>
        </s-query-container>
      </s-stack>
    </s-page>
  );
}
