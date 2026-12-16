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
      title: "Product Add-ons",
      description:
        "Style add-on checkboxes, upgrade discounts, borders, and live subtotals to match your storefront.",
      image: "/new-2.png",
      alt: "Product add-ons widget preview",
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
        "Make promotional cards, free gift badges, reward messages, and action buttons feel like your brand.",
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
        "Design your cart progress bar with custom colors, milestone icons, and motivational messages.",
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
        "Personalize bundle slots, tier badges, progress indicators, product cards, and the Add Box to Cart button.",
      image: "/new-6.png",
      alt: "Mix and match bundle widget preview",
      activeOffers: counts.mixMatch,
      customizeUrl: "/app/customize/mix-match",
    },
    {
      id: "product-discount",
      icon: "order",
      title: "Product Discount",
      description:
        "Style sale announcements, countdown timers, promotional pricing, and product page discount badges.",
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
              Turn on the StackUp App Embed in your theme editor and click Save so your widgets and discounts go live.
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
                    Make every offer feel like your brand
                  </s-heading>

                  <s-paragraph color="subdued">
                    Personalize colors, text, badges, and buttons for a
                    seamless shopping experience.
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
