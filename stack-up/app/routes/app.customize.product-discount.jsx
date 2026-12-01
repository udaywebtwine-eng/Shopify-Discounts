import { useState, useEffect, useMemo } from "react";
import { useLoaderData, useActionData, useSubmit, useNavigation } from "react-router";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { syncAppStatusMetafield } from "../utils/appStatus.server";
import { DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS } from "../utils/productDiscountConstants";
import { syncAllActiveProductDiscountOffersToShopMetafield } from "../utils/productDiscountMetafields.server";
import { formatMoney } from "../utils/currency";

function normalizeSettings(raw) {
  const ab = raw?.announcementBar || {};
  const pb = raw?.productBadge || {};
  return {
    announcementBar: {
      enabled: Boolean(ab.enabled ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.enabled),
      bgColor: ab.bgColor || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.bgColor,
      textColor: ab.textColor || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.textColor,
      accentColor: ab.accentColor || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.accentColor,
      accentTextColor: ab.accentTextColor || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.accentTextColor,
      fontSize: Number(ab.fontSize ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.fontSize),
      paddingY: Number(ab.paddingY ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.paddingY),
      showCountdown: Boolean(ab.showCountdown ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.showCountdown),
      showCloseButton: Boolean(ab.showCloseButton ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.showCloseButton),
    },
    productBadge: {
      enabled: Boolean(pb.enabled ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.productBadge.enabled),
      badgeText: pb.badgeText || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.productBadge.badgeText,
      badgeBg: pb.badgeBg || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.productBadge.badgeBg,
      badgeTextColor: pb.badgeTextColor || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.productBadge.badgeTextColor,
      salePriceColor: pb.salePriceColor || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.productBadge.salePriceColor,
      showStrikethrough: Boolean(pb.showStrikethrough ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.productBadge.showStrikethrough),
    },
  };
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shopName = session.shop.replace(".myshopify.com", "");
  // eslint-disable-next-line no-undef
  const clientId = process.env.SHOPIFY_API_KEY;

  let savedSettings = null;
  let activeThemeId = null;
  let shopCurrency = "";

  try {
    const res = await admin.graphql(
      `#graphql
      query GetProductDiscountCustomize {
        shop {
          currencyCode
          metafield(namespace: "stack_up", key: "product_discount_widget_settings") {
            value
          }
        }
        themes(first: 1, roles: [MAIN]) {
          nodes {
            id
          }
        }
      }`
    );
    const json = await res.json();
    shopCurrency = json.data?.shop?.currencyCode || "";
    const rawVal = json.data?.shop?.metafield?.value;
    if (rawVal) {
      savedSettings = JSON.parse(rawVal);
    }
    const themeNode = json.data?.themes?.nodes?.[0];
    activeThemeId = themeNode?.id?.split("/").pop() || null;
  } catch (err) {
    console.warn("[ProductDiscountCustomize:Loader] Error:", err);
  }

  const appStatusResult = await syncAppStatusMetafield(admin).catch(() => null);
  const isAppEmbedEnabled = Boolean(appStatusResult?.isAppEmbedEnabled);
  const appEmbedUrl =
    activeThemeId && clientId
      ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps&activateAppId=${encodeURIComponent(`${clientId}/app-embed`)}`
      : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  return {
    settings: savedSettings || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS,
    isAppEmbedEnabled,
    appEmbedUrl,
    shopCurrency,
  };
};

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const rawPayload = formData.get("settings");

  if (!rawPayload) return { error: "No settings payload provided." };

  try {
    const shopRes = await admin.graphql(
      `#graphql
      query GetShopId {
        shop {
          id
        }
      }`
    );
    const shopJson = await shopRes.json();
    const shopId = shopJson.data?.shop?.id;
    if (!shopId) return { error: "Could not retrieve Shop ID." };

    const setRes = await admin.graphql(
      `#graphql
      mutation SaveProductDiscountWidgetSettings($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields { id }
          userErrors { field message }
        }
      }`,
      {
        variables: {
          metafields: [
            {
              ownerId: shopId,
              namespace: "stack_up",
              key: "product_discount_widget_settings",
              type: "json",
              value: String(rawPayload),
            },
          ],
        },
      }
    );
    const setJson = await setRes.json();
    const userErrors = setJson.data?.metafieldsSet?.userErrors || [];
    if (userErrors.length > 0) {
      return { error: userErrors.map((e) => e.message).join(", ") };
    }

    await syncAllActiveProductDiscountOffersToShopMetafield(admin).catch(() => { });
    return { success: true };
  } catch (err) {
    console.error("[ProductDiscountCustomize:Action] Error:", err);
    return { error: "Failed to save widget settings." };
  }
};

export default function ProductDiscountCustomize() {
  const { settings: initialSettings, isAppEmbedEnabled = true, appEmbedUrl = "", shopCurrency = "" } = useLoaderData();
  const actionData = useActionData();
  const submit = useSubmit();
  const navigation = useNavigation();
  const shopify = useAppBridge();

  const isSaving =
    navigation.state === "submitting" ||
    (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post");

  const baseline = useMemo(() => normalizeSettings(initialSettings), [initialSettings]);
  const [announcementBar, setAnnouncementBar] = useState(baseline.announcementBar);
  const [productBadge, setProductBadge] = useState(baseline.productBadge);

  const [expanded, setExpanded] = useState({
    content: true,
    styles: true,
    display: true,
  });

  useEffect(() => {
    setAnnouncementBar(baseline.announcementBar);
    setProductBadge(baseline.productBadge);
  }, [baseline]);

  const isDirty = useMemo(() => {
    return (
      JSON.stringify(announcementBar) !== JSON.stringify(baseline.announcementBar) ||
      JSON.stringify(productBadge) !== JSON.stringify(baseline.productBadge)
    );
  }, [announcementBar, productBadge, baseline]);

  const handleDiscard = () => {
    setAnnouncementBar(baseline.announcementBar);
    setProductBadge(baseline.productBadge);
    shopify.saveBar?.hide("customize-product-discount-savebar");
  };

  const handleSave = () => {
    const fd = new FormData();
    fd.append("settings", JSON.stringify({ announcementBar, productBadge }));
    submit(fd, { method: "post" });
  };

  useEffect(() => {
    if (actionData?.success) {
      shopify.toast.show("Product Discount widget customizations saved!");
      shopify.saveBar?.hide("customize-product-discount-savebar");
    } else if (actionData?.error) {
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  return (
    <s-page heading="Product / Flash Sale Customization">
      <s-link slot="breadcrumb-actions" href="/app/customize">
        Customization
      </s-link>

      <SaveBar id="customize-product-discount-savebar" open={isDirty}>
        <button
          variant="primary"
          onClick={handleSave}
          disabled={isSaving}
          loading={isSaving ? "" : undefined}
        >
          Save
        </button>
        <button onClick={handleDiscard} disabled={isSaving}>
          Discard
        </button>
      </SaveBar>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(340px, 1fr) minmax(380px, 1.25fr)",
          gap: "24px",
          alignItems: "start",
          width: "100%",
        }}
      >
        {/* LEFT COLUMN: POLARIS WEB COMPONENT ACCORDIONS */}
        <div style={{ display: "flex", flexDirection: "column", gap: "16px", minWidth: 0 }}>
          {!isAppEmbedEnabled && (
            <s-banner tone="caution" heading="Theme App Embed Required">
              <s-paragraph>
                Activate the StackUp App Embed in your theme so your announcement bar and sale badges appear on the storefront.
              </s-paragraph>
              <s-button slot="secondary-actions" href={appEmbedUrl} target="_blank">
                Activate App Embed
              </s-button>
            </s-banner>
          )}

          {/* 1. CONTENT ACCORDION */}
          <s-section>
            <s-grid
              gridTemplateColumns="1fr auto"
              gap="base"
              alignItems="center"
              onClick={() => setExpanded((prev) => ({ ...prev, content: !prev.content }))}
              style={{ cursor: "pointer", userSelect: "none" }}
            >
              <s-stack direction="inline" gap="small-200" alignItems="center">
                <s-icon type="note" size="small" />
                <s-heading size="small">Content</s-heading>
              </s-stack>
              <s-button
                accessibilityLabel="Toggle Content section"
                variant="tertiary"
                tone="neutral"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((prev) => ({ ...prev, content: !prev.content }));
                }}
                icon={expanded.content ? "chevron-up" : "chevron-down"}
              />
            </s-grid>

            {expanded.content && (
              <>
                <s-box paddingBlock="small"><s-divider /></s-box>
                <s-grid gap="base">
                  <s-text-field
                    label="Product Sale Badge Text (Use {discount} variable)"
                    value={productBadge.badgeText}
                    onInput={(e) => setProductBadge({ ...productBadge, badgeText: e.target.value })}
                    placeholder="Sale {discount}"
                    details="Use {discount} to dynamically display the percentage or fixed amount off (e.g. Sale 50%)."
                  ></s-text-field>
                </s-grid>
              </>
            )}
          </s-section>

          {/* 2. STYLES & COLORS ACCORDION */}
          <s-section>
            <s-grid
              gridTemplateColumns="1fr auto"
              gap="base"
              alignItems="center"
              onClick={() => setExpanded((prev) => ({ ...prev, styles: !prev.styles }))}
              style={{ cursor: "pointer", userSelect: "none" }}
            >
              <s-stack direction="inline" gap="small-200" alignItems="center">
                <s-icon type="color" size="small" />
                <s-heading size="small">Styles & Colors</s-heading>
              </s-stack>
              <s-button
                accessibilityLabel="Toggle Styles section"
                variant="tertiary"
                tone="neutral"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((prev) => ({ ...prev, styles: !prev.styles }));
                }}
                icon={expanded.styles ? "chevron-up" : "chevron-down"}
              />
            </s-grid>

            {expanded.styles && (
              <>
                <s-box paddingBlock="small"><s-divider /></s-box>
                <s-grid gap="base">
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Announcement Bar Background"
                      value={announcementBar.bgColor}
                      onInput={(e) => setAnnouncementBar({ ...announcementBar, bgColor: e.target.value })}
                      onChange={(e) => setAnnouncementBar({ ...announcementBar, bgColor: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Announcement Bar Text"
                      value={announcementBar.textColor}
                      onInput={(e) => setAnnouncementBar({ ...announcementBar, textColor: e.target.value })}
                      onChange={(e) => setAnnouncementBar({ ...announcementBar, textColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Countdown Pill Background"
                      value={announcementBar.accentColor}
                      onInput={(e) => setAnnouncementBar({ ...announcementBar, accentColor: e.target.value })}
                      onChange={(e) => setAnnouncementBar({ ...announcementBar, accentColor: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Countdown Pill Text"
                      value={announcementBar.accentTextColor}
                      onInput={(e) => setAnnouncementBar({ ...announcementBar, accentTextColor: e.target.value })}
                      onChange={(e) => setAnnouncementBar({ ...announcementBar, accentTextColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-number-field
                      label="Font Size (px)"
                      value={String(announcementBar.fontSize)}
                      min={11}
                      max={24}
                      onInput={(e) =>
                        setAnnouncementBar({ ...announcementBar, fontSize: Number(e.target.value) || 13 })
                      }
                    ></s-number-field>

                    <s-number-field
                      label="Vertical Padding (px)"
                      value={String(announcementBar.paddingY)}
                      min={4}
                      max={30}
                      onInput={(e) =>
                        setAnnouncementBar({ ...announcementBar, paddingY: Number(e.target.value) || 10 })
                      }
                    ></s-number-field>
                  </s-grid>

                  <s-divider />

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Sale Badge Background"
                      value={productBadge.badgeBg}
                      onInput={(e) => setProductBadge({ ...productBadge, badgeBg: e.target.value })}
                      onChange={(e) => setProductBadge({ ...productBadge, badgeBg: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Sale Badge Text Color"
                      value={productBadge.badgeTextColor}
                      onInput={(e) => setProductBadge({ ...productBadge, badgeTextColor: e.target.value })}
                      onChange={(e) => setProductBadge({ ...productBadge, badgeTextColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  <s-color-field
                    label="Sale Price Color"
                    value={productBadge.salePriceColor}
                    onInput={(e) => setProductBadge({ ...productBadge, salePriceColor: e.target.value })}
                    onChange={(e) => setProductBadge({ ...productBadge, salePriceColor: e.target.value })}
                  ></s-color-field>
                </s-grid>
              </>
            )}
          </s-section>

          {/* 3. DISPLAY SETTINGS ACCORDION */}
          <s-section>
            <s-grid
              gridTemplateColumns="1fr auto"
              gap="base"
              alignItems="center"
              onClick={() => setExpanded((prev) => ({ ...prev, display: !prev.display }))}
              style={{ cursor: "pointer", userSelect: "none" }}
            >
              <s-stack direction="inline" gap="small-200" alignItems="center">
                <s-icon type="dns-settings" size="small" />
                <s-heading size="small">Display Settings</s-heading>
              </s-stack>
              <s-button
                accessibilityLabel="Toggle Display section"
                variant="tertiary"
                tone="neutral"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((prev) => ({ ...prev, display: !prev.display }));
                }}
                icon={expanded.display ? "chevron-up" : "chevron-down"}
              />
            </s-grid>

            {expanded.display && (
              <>
                <s-box paddingBlock="small"><s-divider /></s-box>
                <s-grid gap="base">
                  <s-checkbox
                    label="Enable top announcement bar"
                    checked={Boolean(announcementBar.enabled)}
                    onChange={(e) => setAnnouncementBar({ ...announcementBar, enabled: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show live countdown timer in announcement bar"
                    checked={Boolean(announcementBar.showCountdown)}
                    onChange={(e) => setAnnouncementBar({ ...announcementBar, showCountdown: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show close (×) button on announcement bar"
                    checked={Boolean(announcementBar.showCloseButton)}
                    onChange={(e) => setAnnouncementBar({ ...announcementBar, showCloseButton: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Enable product page sale price & badge"
                    checked={Boolean(productBadge.enabled)}
                    onChange={(e) => setProductBadge({ ...productBadge, enabled: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show original strikethrough price"
                    checked={Boolean(productBadge.showStrikethrough)}
                    onChange={(e) => setProductBadge({ ...productBadge, showStrikethrough: e.target.checked })}
                  ></s-checkbox>
                </s-grid>
              </>
            )}
          </s-section>
        </div>

        {/* RIGHT COLUMN: STICKY LIVE PREVIEW */}
        <div style={{ position: "sticky", top: "20px", minWidth: 0 }}>
          <div
            style={{
              background: "#ffffff",
              borderRadius: "12px",
              boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.08), 0 8px 10px -6px rgba(0, 0, 0, 0.04)",
              border: "1px solid #e5e7eb",
              overflow: "hidden",
            }}
          >
            {/* Browser Header Bar */}
            <div
              style={{
                background: "#f3f4f6",
                padding: "10px 16px",
                display: "flex",
                alignItems: "center",
                gap: "8px",
                borderBottom: "1px solid #e5e7eb",
              }}
            >
              <div style={{ display: "flex", gap: "6px" }}>
                <span style={{ width: "10px", height: "10px", borderRadius: "50%", background: "#ef4444", display: "inline-block" }} />
                <span style={{ width: "10px", height: "10px", borderRadius: "50%", background: "#f59e0b", display: "inline-block" }} />
                <span style={{ width: "10px", height: "10px", borderRadius: "50%", background: "#10b981", display: "inline-block" }} />
              </div>
              <div
                style={{
                  background: "#ffffff",
                  borderRadius: "6px",
                  padding: "2px 12px",
                  fontSize: "11px",
                  color: "#6b7280",
                  flex: 1,
                  textAlign: "center",
                  maxWidth: "240px",
                  margin: "0 auto",
                }}
              >
                store.myshopify.com/products/classic-blazer
              </div>
            </div>

            {/* Announcement Bar Preview */}
            {announcementBar.enabled && (
              <div
                style={{
                  backgroundColor: announcementBar.bgColor,
                  color: announcementBar.textColor,
                  fontSize: `${announcementBar.fontSize}px`,
                  padding: `${announcementBar.paddingY}px 36px`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "10px",
                  position: "relative",
                  fontWeight: 600,
                  flexWrap: "wrap",
                }}
              >
                <span>🔥 Flash Sale: Save 50% today!</span>
                {announcementBar.showCountdown && (
                  <span
                    style={{
                      backgroundColor: announcementBar.accentColor,
                      color: announcementBar.accentTextColor,
                      padding: "2px 8px",
                      borderRadius: "999px",
                      fontSize: "0.9em",
                      fontWeight: 700,
                    }}
                  >
                    Ends in 04:19:52
                  </span>
                )}
                {announcementBar.showCloseButton && (
                  <span style={{ position: "absolute", right: "12px", opacity: 0.75, fontSize: "16px" }}>×</span>
                )}
              </div>
            )}

            {/* Product Card Preview */}
            <div style={{ padding: "24px" }}>
              <div style={{ fontSize: "18px", fontWeight: 700, color: "#111827", marginBottom: "8px" }}>
                Classic Tailored Blazer
              </div>
              {productBadge.enabled ? (
                <div style={{ display: "inline-flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                  {productBadge.showStrikethrough && (
                    <span style={{ textDecoration: "line-through", color: "#6b7280", fontSize: "15px" }}>
                      {formatMoney(85, shopCurrency)}
                    </span>
                  )}
                  <span style={{ fontWeight: 700, fontSize: "18px", color: productBadge.salePriceColor }}>
                    {formatMoney(42.5, shopCurrency)}
                  </span>
                  <span
                    style={{
                      backgroundColor: productBadge.badgeBg,
                      color: productBadge.badgeTextColor,
                      padding: "3px 9px",
                      borderRadius: "999px",
                      fontSize: "12px",
                      fontWeight: 700,
                    }}
                  >
                    {(productBadge.badgeText || "Sale {discount}").replace(/\{discount\}/gi, "50%")}
                  </span>
                </div>
              ) : (
                <div style={{ fontSize: "16px", fontWeight: 600, color: "#111827" }}>{formatMoney(85, shopCurrency)}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </s-page>
  );
}
