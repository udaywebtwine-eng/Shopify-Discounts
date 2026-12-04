import { useState, useEffect, useMemo } from "react";
import { useLoaderData, useActionData, useSubmit, useNavigation } from "react-router";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { checkAllThemeBlocksStatus } from "../utils/themeBlockStatus.server";
import { syncAppStatusMetafield } from "../utils/appStatus.server";
import { formatMoney } from "../utils/currency";

// Default settings used as fallback if merchant hasn't saved customizations yet
const DEFAULT_SETTINGS = {
  content: {
    heading: "{widgettitle}",
    buttonText: "Add Both to Cart",
    badgeText: "Save {percentage}% OFF",
    subProductLabel: "Pair with:",
  },
  styles: {
    cardSurface: "#ffffff",
    borderColor: "#e5e7eb",
    borderWidth: 1,
    borderRadius: 12,
    totalBoxBg: "#f9fafb",
    badgeBg: "#ede9fe",
    badgeTextColor: "#6d28d9",
    buttonBg: "#111827",
    buttonTextColor: "#ffffff",
  },
  display: {
    showWidgetTitle: true,
    showTotalBox: true,
    showPlusIcon: true,
    showSaleBadge: true,
    showAddToCart: true,
  },
};

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shopName = session.shop.replace(".myshopify.com", "");

  // eslint-disable-next-line no-undef
  const clientId = process.env.SHOPIFY_API_KEY;

  let savedSettings = null;
  let activeThemeId = null;
  let shopCurrency = "";

  try {
    const response = await admin.graphql(
      `#graphql
      query GetWidgetSettingsAndTheme {
        shop {
          id
          currencyCode
          metafield(namespace: "stack_up", key: "paired_widget_settings") {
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
    const json = await response.json();
    shopCurrency = json.data?.shop?.currencyCode || "";
    const rawMetafield = json.data?.shop?.metafield?.value;
    if (rawMetafield) {
      try {
        savedSettings = JSON.parse(rawMetafield);
        if (
          !savedSettings?.content?.heading ||
          savedSettings?.content?.heading === "Frequently Bought Together"
        ) {
          if (!savedSettings.content) savedSettings.content = {};
          savedSettings.content.heading = "{widgettitle}";
        }
      } catch (e) {
        console.warn("Failed to parse paired_widget_settings:", e);
      }
    }
    const themeNode = json.data?.themes?.nodes?.[0];
    activeThemeId = themeNode?.id?.split("/").pop() || null;
  } catch (err) {
    console.warn("Error fetching widget settings:", err);
  }

  const themeEditorUrl = activeThemeId
    ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps${clientId ? `&activateAppId=${encodeURIComponent(`${clientId}/app-embed`)}` : ""
    }`
    : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  const [themeBlocksStatus, appStatusResult] = await Promise.all([
    checkAllThemeBlocksStatus(admin, session.shop).catch(() => null),
    syncAppStatusMetafield(admin).catch(() => null),
  ]);
  const isBlockAdded = Boolean(themeBlocksStatus?.paired?.isBlockAdded);
  const blockDeepLinkUrl = themeBlocksStatus?.paired?.deepLinkUrl || "";
  const isAppEmbedEnabled = Boolean(appStatusResult?.isAppEmbedEnabled);
  const appEmbedUrl = activeThemeId && clientId
    ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps&activateAppId=${encodeURIComponent(`${clientId}/app-embed`)}`
    : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  return {
    settings: savedSettings || DEFAULT_SETTINGS,
    themeEditorUrl: blockDeepLinkUrl || themeEditorUrl,
    isBlockAdded,
    isAppEmbedEnabled,
    appEmbedUrl,
    shopName,
    shopCurrency,
  };
};

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const rawPayload = formData.get("settings");

  if (!rawPayload) {
    return { error: "No settings payload provided." };
  }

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

    if (!shopId) {
      return { error: "Could not retrieve Shop ID." };
    }

    const mutationRes = await admin.graphql(
      `#graphql
      mutation SaveWidgetSettings($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields {
            id
            value
          }
          userErrors {
            field
            message
          }
        }
      }`,
      {
        variables: {
          metafields: [
            {
              ownerId: shopId,
              namespace: "stack_up",
              key: "paired_widget_settings",
              type: "json",
              value: String(rawPayload),
            },
          ],
        },
      }
    );

    const mutationJson = await mutationRes.json();
    const userErrors = mutationJson.data?.metafieldsSet?.userErrors || [];
    if (userErrors.length > 0) {
      return { error: userErrors.map((e) => e.message).join(", ") };
    }

    return { success: true };
  } catch (err) {
    console.error("Error saving widget settings:", err);
    return { error: "Failed to save widget settings. Please try again." };
  }
};

export default function PairedProductsCustomize() {
  const { settings: initialSettings, themeEditorUrl, isBlockAdded = false, isAppEmbedEnabled = true, appEmbedUrl = "", shopCurrency = "" } = useLoaderData();
  const actionData = useActionData();
  const submit = useSubmit();
  const navigation = useNavigation();
  const shopify = useAppBridge();

  const isSaving =
    navigation.state === "submitting" ||
    (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post");

  // Form State
  const [content, setContent] = useState(initialSettings.content || DEFAULT_SETTINGS.content);
  const [styles, setStyles] = useState(initialSettings.styles || DEFAULT_SETTINGS.styles);
  const [display, setDisplay] = useState(initialSettings.display || DEFAULT_SETTINGS.display);

  // Accordion Section Expansion State
  const [expanded, setExpanded] = useState({
    content: true,
    styles: true,
    display: true,
  });

  // Track if changes have been made (Dirty check)
  const isDirty = useMemo(() => {
    return (
      JSON.stringify(content) !== JSON.stringify(initialSettings.content || DEFAULT_SETTINGS.content) ||
      JSON.stringify(styles) !== JSON.stringify(initialSettings.styles || DEFAULT_SETTINGS.styles) ||
      JSON.stringify(display) !== JSON.stringify(initialSettings.display || DEFAULT_SETTINGS.display)
    );
  }, [content, styles, display, initialSettings]);

  // Handle SaveBar discard
  const handleDiscard = () => {
    setContent(initialSettings.content || DEFAULT_SETTINGS.content);
    setStyles(initialSettings.styles || DEFAULT_SETTINGS.styles);
    setDisplay(initialSettings.display || DEFAULT_SETTINGS.display);
    shopify.saveBar?.hide("customize-paired-widget-savebar");
  };

  // Handle SaveBar save
  const handleSave = () => {
    const fullPayload = {
      content,
      styles,
      display,
    };
    const formData = new FormData();
    formData.append("settings", JSON.stringify(fullPayload));
    submit(formData, { method: "post" });
  };

  // Toast feedback on save success/error
  useEffect(() => {
    if (actionData?.success) {
      shopify.toast.show("Widget customizations saved!");
      shopify.saveBar?.hide("customize-paired-widget-savebar");
    } else if (actionData?.error) {
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  return (
    <s-page heading="Frequently Bought Customization">
      <s-link slot="breadcrumb-actions" href="/app/customize">
        Customization
      </s-link>

      {/* SaveBar from App Bridge */}
      <SaveBar id="customize-paired-widget-savebar" open={isDirty}>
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
        {/* ===================== LEFT COLUMN: CONTROLS ACCORDION ===================== */}
        <div style={{ display: "flex", flexDirection: "column", gap: "16px", minWidth: 0 }}>
          {/* App Embed Alert (hidden when embed is enabled) */}
          {!isAppEmbedEnabled && (
            <s-banner tone="caution" heading="Theme App Embed Required">
              <s-paragraph>
                Activate the StackUp App Embed in your theme so your widgets and discounts work on the storefront.
              </s-paragraph>
              <s-button
                slot="secondary-actions"
                href={appEmbedUrl || themeEditorUrl}
                target="_blank"
              >
                Activate App Embed
              </s-button>
            </s-banner>
          )}

          {/* Top Banner / Theme Integration Alert (hidden when block is already added) */}
          {!isBlockAdded && (
            <s-banner tone="warning" heading="Widget block not added to theme">
              <s-paragraph>
                The &ldquo;StackUp Paired Bundle&rdquo; block has not been added to your theme yet. Add it in the Theme Editor so customers can see your paired bundles on product pages.
              </s-paragraph>
              <s-button
                slot="secondary-actions"
                href={themeEditorUrl}
                target="_blank"
              >
                Open Theme Editor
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
                    label="Widget Title / Heading (Use {widgettitle} variable)"
                    value={content.heading}
                    onInput={(e) => setContent({ ...content, heading: e.target.value })}
                    placeholder="e.g. {widgettitle}"
                    details="Use {widgettitle} to dynamically display each offer's individual title set in the offer editor."
                  ></s-text-field>
                  <s-text-field
                    label="Button Text"
                    value={content.buttonText}
                    onInput={(e) => setContent({ ...content, buttonText: e.target.value })}
                    placeholder="Add Both to Cart"
                  ></s-text-field>
                  <s-text-field
                    label="Badge Label (Use {percentage} variable)"
                    value={content.badgeText}
                    onInput={(e) => setContent({ ...content, badgeText: e.target.value })}
                    placeholder="Save {percentage}% OFF"
                  ></s-text-field>
                  <s-text-field
                    label="Sub-Product Prefix"
                    value={content.subProductLabel}
                    onInput={(e) => setContent({ ...content, subProductLabel: e.target.value })}
                    placeholder="Pair with:"
                  ></s-text-field>
                </s-grid>
              </>
            )}
          </s-section>

          {/* 2. STYLES ACCORDION */}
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
                  {/* Surface & Border Colors */}
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Card Background"
                      value={styles.cardSurface}
                      onInput={(e) => setStyles({ ...styles, cardSurface: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, cardSurface: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Border Color"
                      value={styles.borderColor}
                      onInput={(e) => setStyles({ ...styles, borderColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, borderColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  {/* Border Radius & Width */}
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-number-field
                      label="Corner Radius (px)"
                      value={String(styles.borderRadius)}
                      min={0}
                      max={50}
                      onInput={(e) => setStyles({ ...styles, borderRadius: Number(e.target.value) })}
                    ></s-number-field>

                    <s-number-field
                      label="Border Width (px)"
                      value={String(styles.borderWidth)}
                      min={0}
                      max={10}
                      onInput={(e) => setStyles({ ...styles, borderWidth: Number(e.target.value) })}
                    ></s-number-field>
                  </s-grid>

                  {/* Total Box Background */}
                  <s-color-field
                    label="Total Box Background"
                    value={styles.totalBoxBg}
                    onInput={(e) => setStyles({ ...styles, totalBoxBg: e.target.value })}
                    onChange={(e) => setStyles({ ...styles, totalBoxBg: e.target.value })}
                  ></s-color-field>

                  <s-divider />

                  {/* Badge Colors */}
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Badge Background"
                      value={styles.badgeBg}
                      onInput={(e) => setStyles({ ...styles, badgeBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, badgeBg: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Badge Text Color"
                      value={styles.badgeTextColor}
                      onInput={(e) => setStyles({ ...styles, badgeTextColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, badgeTextColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  <s-divider />

                  {/* Action Button Styling */}
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Button Background"
                      value={styles.buttonBg}
                      onInput={(e) => setStyles({ ...styles, buttonBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, buttonBg: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Button Text Color"
                      value={styles.buttonTextColor}
                      onInput={(e) => setStyles({ ...styles, buttonTextColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, buttonTextColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>
                </s-grid>
              </>
            )}
          </s-section>

          {/* 3. DISPLAY SETTINGS (VISIBILITY TOGGLES) */}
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
                    label="Show widget title"
                    checked={Boolean(display.showWidgetTitle)}
                    onChange={(e) => setDisplay({ ...display, showWidgetTitle: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show total & savings summary box"
                    checked={Boolean(display.showTotalBox)}
                    onChange={(e) => setDisplay({ ...display, showTotalBox: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show plus (+) separator icon"
                    checked={Boolean(display.showPlusIcon)}
                    onChange={(e) => setDisplay({ ...display, showPlusIcon: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show discount sale badge"
                    checked={Boolean(display.showSaleBadge)}
                    onChange={(e) => setDisplay({ ...display, showSaleBadge: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show Add to Cart button inside widget"
                    checked={Boolean(display.showAddToCart !== false)}
                    onChange={(e) => setDisplay({ ...display, showAddToCart: e.target.checked })}
                  ></s-checkbox>
                </s-grid>
              </>
            )}
          </s-section>
        </div>

        {/* ===================== RIGHT COLUMN: LIVE STOREFRONT PREVIEW ===================== */}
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
                store.myshopify.com/products/everyday-tee
              </div>
            </div>

            {/* Mock Product Page Container */}
            <div style={{ padding: "20px", background: "#fafafa" }}>
              {/* Dummy Product Header Placeholder */}
              <div style={{ display: "flex", gap: "16px", marginBottom: "20px" }}>
                <div
                  style={{
                    width: "90px",
                    height: "90px",
                    background: "#e5e7eb",
                    borderRadius: "8px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#9ca3af",
                    fontSize: "28px",
                  }}
                >
                  👕
                </div>
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "6px" }}>
                  <div style={{ height: "14px", width: "70%", background: "#e5e7eb", borderRadius: "4px" }} />
                  <div style={{ height: "10px", width: "40%", background: "#f3f4f6", borderRadius: "4px" }} />
                  <div style={{ height: "12px", width: "25%", background: "#e5e7eb", borderRadius: "4px", marginTop: "4px" }} />
                  <div
                    style={{
                      height: "28px",
                      width: "120px",
                      background: "#e5e7eb",
                      borderRadius: "6px",
                      marginTop: "4px",
                    }}
                  />
                </div>
              </div>

              {/* ================= LIVE WIDGET PREVIEW CARD ================= */}
              <div
                style={{
                  background: styles.cardSurface,
                  borderRadius: `${styles.borderRadius}px`,
                  border: `${styles.borderWidth}px solid ${styles.borderColor}`,
                  padding: "18px",
                  boxShadow: "0 4px 20px -2px rgba(0,0,0,0.05), 0 2px 6px -1px rgba(0,0,0,0.02)",
                  transition: "all 0.15s ease",
                }}
              >
                {/* Widget Heading */}
                {display.showWidgetTitle && (
                  <div
                    style={{
                      fontSize: "15px",
                      fontWeight: 700,
                      color: "#0f172a",
                      marginBottom: "14px",
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                    }}
                  >
                    <span>✨</span>
                    <span>
                      {(content.heading || "{widgettitle}")
                        .replace(/{widgettitle}/gi, "Frequently Bought Together")
                        .replace(/{widgetname}/gi, "Summer Combo")
                        .replace(/{percentage}/gi, "20")}
                    </span>
                  </div>
                )}

                {/* Products Stack */}
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {/* Item 1: Main Product */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                      padding: "10px 12px",
                      background: "#ffffff",
                      border: `1px solid ${styles.borderColor}`,
                      borderRadius: `${Math.max(6, styles.borderRadius - 4)}px`,
                      boxShadow: "0 1px 2px rgba(0,0,0,0.02)",
                    }}
                  >
                    <div
                      style={{
                        width: "20px",
                        height: "20px",
                        borderRadius: "5px",
                        background: styles.buttonBg,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: styles.buttonTextColor,
                        flexShrink: 0,
                      }}
                    >
                      <svg width="11" height="9" viewBox="0 0 11 9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="1.5 4.5 4 7 9.5 1.5" />
                      </svg>
                    </div>
                    <div
                      style={{
                        width: "48px",
                        height: "48px",
                        background: "#f8fafc",
                        border: "1px solid #f1f5f9",
                        borderRadius: "8px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "22px",
                        flexShrink: 0,
                      }}
                    >
                      👕
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: "14px", fontWeight: 600, color: "#0f172a" }}>Everyday Cotton Tee</div>
                      <div style={{ fontSize: "12px", color: "#64748b", marginTop: "2px" }}>Size: M • White</div>
                      <div style={{ marginTop: "4px" }}>
                        <span style={{ fontSize: "11px", fontWeight: 600, background: "#f1f5f9", color: "#334155", padding: "2px 8px", borderRadius: "12px", border: "1px solid #e2e8f0" }}>
                          Qty: 2
                        </span>
                      </div>
                    </div>
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      <div style={{ fontSize: "15px", fontWeight: 700, color: "#0f172a" }}>{formatMoney(48, shopCurrency)}</div>
                      <div style={{ fontSize: "11px", color: "#64748b", fontWeight: 500, marginTop: "2px" }}>({formatMoney(24, shopCurrency)} each)</div>
                    </div>
                  </div>

                  {/* Plus Icon Separator */}
                  {display.showPlusIcon && (
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", margin: "-2px 0" }}>
                      <div style={{ flex: 1, height: "1px", background: "#f1f5f9" }} />
                      <div
                        style={{
                          width: "24px",
                          height: "24px",
                          borderRadius: "50%",
                          background: styles.plusIconBg,
                          color: styles.plusIconColor,
                          border: `1px solid ${styles.borderColor}`,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: "14px",
                          fontWeight: "bold",
                          boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
                          flexShrink: 0,
                        }}
                      >
                        +
                      </div>
                      <div style={{ flex: 1, height: "1px", background: "#f1f5f9" }} />
                    </div>
                  )}

                  {/* Item 2: Sub / Add-on Product */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                      padding: "10px 12px",
                      background: "#ffffff",
                      border: `1px solid ${styles.borderColor}`,
                      borderRadius: `${Math.max(6, styles.borderRadius - 4)}px`,
                      boxShadow: "0 1px 2px rgba(0,0,0,0.02)",
                    }}
                  >
                    <div
                      style={{
                        width: "20px",
                        height: "20px",
                        borderRadius: "5px",
                        background: styles.buttonBg,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: styles.buttonTextColor,
                        flexShrink: 0,
                      }}
                    >
                      <svg width="11" height="9" viewBox="0 0 11 9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="1.5 4.5 4 7 9.5 1.5" />
                      </svg>
                    </div>
                    <div
                      style={{
                        width: "48px",
                        height: "48px",
                        background: "#f8fafc",
                        border: "1px solid #f1f5f9",
                        borderRadius: "8px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "22px",
                        flexShrink: 0,
                      }}
                    >
                      🧢
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: "14px", fontWeight: 600, color: "#0f172a" }}>Summer Classic Cap</div>
                      <div style={{ fontSize: "12px", color: "#64748b", marginTop: "2px" }}>Color: Navy Blue</div>
                    </div>
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      <div style={{ fontSize: "15px", fontWeight: 700, color: "#0f172a" }}>{formatMoney(24, shopCurrency)}</div>
                    </div>
                  </div>
                </div>

                {/* Total & Savings Box */}
                {display.showTotalBox && (
                  <div
                    style={{
                      marginTop: "14px",
                      padding: "12px 14px",
                      background: styles.totalBoxBg,
                      borderRadius: `${Math.max(6, styles.borderRadius - 4)}px`,
                      border: `1px solid ${styles.totalBoxBorderColor}`,
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "10px",
                    }}
                  >
                    <div>
                      <div style={{ fontSize: "11px", fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.04em" }}>Bundle Subtotal</div>
                      <div style={{ display: "flex", alignItems: "baseline", gap: "8px", marginTop: "3px" }}>
                        <span style={{ fontSize: "18px", fontWeight: 800, color: "#0f172a" }}>{formatMoney(57.6, shopCurrency)}</span>
                        <span style={{ fontSize: "13px", color: "#94a3b8", textDecoration: "line-through" }}>{formatMoney(72, shopCurrency)}</span>
                      </div>
                    </div>
                    {display.showSaleBadge && (
                      <div style={{ textAlign: "right" }}>
                        <span
                          style={{
                            background: styles.badgeBg || "#ede9fe",
                            color: styles.badgeTextColor || "#6d28d9",
                            fontSize: "11px",
                            fontWeight: 700,
                            padding: "5px 10px",
                            borderRadius: "20px",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            boxShadow: "0 1px 2px rgba(0, 0, 0, 0.05)",
                          }}
                        >
                          <span>⚡</span>
                          <span>{content.badgeText ? content.badgeText.replace("{percentage}", "20") : "Save 20% OFF"}</span>
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Primary Add to Cart Action */}
                {display.showAddToCart !== false && (
                  <button
                    type="button"
                    style={{
                      width: "100%",
                      marginTop: "14px",
                      padding: "14px 20px",
                      background: styles.buttonBg,
                      color: styles.buttonTextColor,
                      borderRadius: `${styles.borderRadius}px`,
                      border: "none",
                      fontWeight: 700,
                      fontSize: "15px",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "8px",
                      boxShadow: "0 4px 12px rgba(0,0,0,0.12)",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                      <line x1="3" y1="6" x2="21" y2="6" />
                      <path d="M16 10a4 4 0 0 1-8 0" />
                    </svg>
                    <span>{content.buttonText || "Add Both to Cart"}</span>
                  </button>
                )}
              </div>

              {/* Helper Footer Note */}
              <div
                style={{
                  fontSize: "10px",
                  color: "#9ca3af",
                  textAlign: "center",
                  marginTop: "14px",
                  fontStyle: "italic",
                }}
              >
                Above preview demonstrates styling in real time. Product images and prices match each offer automatically.
              </div>
            </div>
          </div>
        </div>
      </div>
    </s-page>
  );
}
