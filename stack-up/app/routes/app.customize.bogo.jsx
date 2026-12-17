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
    buttonText: "Add {total} items to Cart",
    badgeText: "Add {get_qty} items for {discount}",
    buyTagText: "Buy {buy_qty}/{buy_qty}",
    getTagText: "Get {get_qty}/{get_qty}",
  },
  styles: {
    cardSurface: "#ffffff",
    itemCardBg: "#ffffff",
    borderColor: "#e5e7eb",
    borderWidth: 1,
    borderRadius: 12,
    cardPadding: 18,
    cardShadow: "soft",
    headingColor: "#0f172a",
    headingSize: 16,
    headingWeight: "700",
    textColor: "#0f172a",
    subTextColor: "#64748b",
    priceColor: "#0f172a",
    comparePriceColor: "#94a3b8",
    tagBg: "#f1f5f9",
    tagTextColor: "#334155",
    badgeBg: "#ede9fe",
    badgeTextColor: "#6366f1",
    plusBg: "#ede9fe",
    plusColor: "#6366f1",
    totalBoxBg: "#f9fafb",
    totalBoxBorderColor: "#e5e7eb",
    imageRadius: 8,
    imageSize: "md",
    buttonBg: "#1f2937",
    buttonTextColor: "#ffffff",
    buttonBorderRadius: 10,
    buttonSize: "medium",
  },
  display: {
    layout: "list",
    showOuterBox: true,
    showWidgetTitle: true,
    showDivider: true,
    showImages: true,
    showStepTags: true,
    showPlusIcon: true,
    showBadge: true,
    showComparePrice: true,
    showSavings: true,
  },
};

const STYLE_PRESETS = [
  {
    id: "minimal-light",
    name: "Minimal Light",
    swatches: ["#ffffff", "#f9fafb", "#111827"],
    styles: {
      cardSurface: "#ffffff",
      itemCardBg: "#ffffff",
      borderColor: "#e5e7eb",
      borderWidth: 1,
      borderRadius: 12,
      cardPadding: 18,
      cardShadow: "soft",
      headingColor: "#0f172a",
      textColor: "#0f172a",
      subTextColor: "#64748b",
      priceColor: "#0f172a",
      comparePriceColor: "#94a3b8",
      tagBg: "#f1f5f9",
      tagTextColor: "#334155",
      badgeBg: "#ede9fe",
      badgeTextColor: "#6d28d9",
      plusBg: "#ffffff",
      plusColor: "#64748b",
      totalBoxBg: "#f9fafb",
      totalBoxBorderColor: "#e5e7eb",
      buttonBg: "#111827",
      buttonTextColor: "#ffffff",
      buttonBorderRadius: 10,
    },
  },
  {
    id: "emerald-green",
    name: "Emerald Green",
    swatches: ["#ffffff", "#ecfdf5", "#059669"],
    styles: {
      cardSurface: "#f8fffc",
      itemCardBg: "#ffffff",
      borderColor: "#d1fae5",
      borderWidth: 1,
      borderRadius: 14,
      cardPadding: 18,
      cardShadow: "soft",
      headingColor: "#064e3b",
      textColor: "#064e3b",
      subTextColor: "#047857",
      priceColor: "#064e3b",
      comparePriceColor: "#6ee7b7",
      tagBg: "#d1fae5",
      tagTextColor: "#065f46",
      badgeBg: "#059669",
      badgeTextColor: "#ffffff",
      plusBg: "#d1fae5",
      plusColor: "#059669",
      totalBoxBg: "#ecfdf5",
      totalBoxBorderColor: "#a7f3d0",
      buttonBg: "#059669",
      buttonTextColor: "#ffffff",
      buttonBorderRadius: 10,
    },
  },
  {
    id: "modern-purple",
    name: "Modern Purple",
    swatches: ["#faf5ff", "#ede9fe", "#6d28d9"],
    styles: {
      cardSurface: "#faf5ff",
      itemCardBg: "#ffffff",
      borderColor: "#ddd6fe",
      borderWidth: 1,
      borderRadius: 16,
      cardPadding: 18,
      cardShadow: "soft",
      headingColor: "#3b0764",
      textColor: "#1e1b4b",
      subTextColor: "#6b7280",
      priceColor: "#4c1d95",
      comparePriceColor: "#9ca3af",
      tagBg: "#ede9fe",
      tagTextColor: "#5b21b6",
      badgeBg: "#6d28d9",
      badgeTextColor: "#ffffff",
      plusBg: "#ede9fe",
      plusColor: "#6d28d9",
      totalBoxBg: "#f3e8ff",
      totalBoxBorderColor: "#d8b4fe",
      buttonBg: "#6d28d9",
      buttonTextColor: "#ffffff",
      buttonBorderRadius: 12,
    },
  },
  {
    id: "warm-sand",
    name: "Warm Sand",
    swatches: ["#fdfbf7", "#f5efe6", "#78350f"],
    styles: {
      cardSurface: "#fdfbf7",
      itemCardBg: "#ffffff",
      borderColor: "#e7dccb",
      borderWidth: 1,
      borderRadius: 12,
      cardPadding: 18,
      cardShadow: "none",
      headingColor: "#451a03",
      textColor: "#292524",
      subTextColor: "#78716c",
      priceColor: "#451a03",
      comparePriceColor: "#a8a29e",
      tagBg: "#f5efe6",
      tagTextColor: "#78350f",
      badgeBg: "#fef3c7",
      badgeTextColor: "#92400e",
      plusBg: "#f5efe6",
      plusColor: "#78350f",
      totalBoxBg: "#f5efe6",
      totalBoxBorderColor: "#e7dccb",
      buttonBg: "#78350f",
      buttonTextColor: "#ffffff",
      buttonBorderRadius: 8,
    },
  },
  {
    id: "dark-mode",
    name: "Dark Mode",
    swatches: ["#111827", "#1f2937", "#f9fafb"],
    styles: {
      cardSurface: "#111827",
      itemCardBg: "#1f2937",
      borderColor: "#374151",
      borderWidth: 1,
      borderRadius: 14,
      cardPadding: 18,
      cardShadow: "elevated",
      headingColor: "#f9fafb",
      textColor: "#f3f4f6",
      subTextColor: "#9ca3af",
      priceColor: "#ffffff",
      comparePriceColor: "#6b7280",
      tagBg: "#374151",
      tagTextColor: "#e5e7eb",
      badgeBg: "#ffffff",
      badgeTextColor: "#111827",
      plusBg: "#374151",
      plusColor: "#f9fafb",
      totalBoxBg: "#1f2937",
      totalBoxBorderColor: "#374151",
      buttonBg: "#ffffff",
      buttonTextColor: "#111827",
      buttonBorderRadius: 10,
    },
  },
  {
    id: "dark-emerald",
    name: "Dark Emerald",
    swatches: ["#111827", "#132a23", "#10b981"],
    styles: {
      cardSurface: "#111827",
      itemCardBg: "#1f2937",
      borderColor: "#374151",
      borderWidth: 1,
      borderRadius: 14,
      cardPadding: 18,
      cardShadow: "elevated",
      headingColor: "#f9fafb",
      textColor: "#f3f4f6",
      subTextColor: "#9ca3af",
      priceColor: "#ffffff",
      comparePriceColor: "#6b7280",
      tagBg: "#064e3b",
      tagTextColor: "#6ee7b7",
      badgeBg: "#059669",
      badgeTextColor: "#ffffff",
      plusBg: "#064e3b",
      plusColor: "#34d399",
      totalBoxBg: "#132a23",
      totalBoxBorderColor: "#065f46",
      buttonBg: "#10b981",
      buttonTextColor: "#052e16",
      buttonBorderRadius: 10,
    },
  },
];

function mergeBogoSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    content: { ...DEFAULT_SETTINGS.content, ...(src.content || {}) },
    styles: { ...DEFAULT_SETTINGS.styles, ...(src.styles || {}) },
    display: { ...DEFAULT_SETTINGS.display, ...(src.display || {}) },
  };
}

function isLightHex(hex) {
  const clean = (hex || "").replace("#", "").slice(0, 6);
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b >= 150;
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
    const response = await admin.graphql(
      `#graphql
      query GetBogoWidgetSettingsAndTheme {
        shop {
          id
          currencyCode
          metafield(namespace: "stack_up", key: "bogo_widget_settings") {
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
          savedSettings?.content?.heading === "Buy 1 Get 1 with 100% off"
        ) {
          if (!savedSettings.content) savedSettings.content = {};
          savedSettings.content.heading = "{widgettitle}";
        }
      } catch (e) {
        console.warn("Failed to parse bogo_widget_settings:", e);
      }
    }
    const themeNode = json.data?.themes?.nodes?.[0];
    activeThemeId = themeNode?.id?.split("/").pop() || null;
  } catch (err) {
    console.warn("Error fetching bogo widget settings:", err);
  }

  const themeEditorUrl = activeThemeId
    ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps${clientId ? `&activateAppId=${encodeURIComponent(`${clientId}/bogo-widget`)}` : ""
    }`
    : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  const [themeBlocksStatus, appStatusResult] = await Promise.all([
    checkAllThemeBlocksStatus(admin, session.shop).catch(() => null),
    syncAppStatusMetafield(admin).catch(() => null),
  ]);
  const isBlockAdded = Boolean(themeBlocksStatus?.bogo?.isBlockAdded);
  const blockDeepLinkUrl = themeBlocksStatus?.bogo?.deepLinkUrl || "";
  const isAppEmbedEnabled = Boolean(appStatusResult?.isAppEmbedEnabled);
  const appEmbedUrl = activeThemeId && clientId
    ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps&activateAppId=${encodeURIComponent(`${clientId}/app-embed`)}`
    : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  return {
    settings: mergeBogoSettings(savedSettings),
    themeEditorUrl: blockDeepLinkUrl || themeEditorUrl,
    isBlockAdded,
    isAppEmbedEnabled,
    appEmbedUrl,
    shopName,
    shop: session.shop,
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
      mutation SaveBogoWidgetSettings($metafields: [MetafieldsSetInput!]!) {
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
              key: "bogo_widget_settings",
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
    console.error("Error saving bogo widget settings:", err);
    return { error: "Failed to save widget settings. Please try again." };
  }
};

export default function BogoCustomize() {
  const { settings: initialSettings, themeEditorUrl, isBlockAdded = false, isAppEmbedEnabled = true, appEmbedUrl = "", shopName, shopCurrency = "" } = useLoaderData();
  const actionData = useActionData();
  const submit = useSubmit();
  const navigation = useNavigation();
  const shopify = useAppBridge();

  const isSaving =
    navigation.state === "submitting" ||
    (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post");

  // Form State
  const [content, setContent] = useState(initialSettings.content);
  const [styles, setStyles] = useState(initialSettings.styles);
  const [display, setDisplay] = useState(initialSettings.display);

  // Accordion Section Expansion State
  const [expanded, setExpanded] = useState({
    content: true,
    styles: true,
    display: true,
  });

  // Track if changes have been made (Dirty check)
  const isDirty = useMemo(() => {
    return (
      JSON.stringify(content) !== JSON.stringify(initialSettings.content) ||
      JSON.stringify(styles) !== JSON.stringify(initialSettings.styles) ||
      JSON.stringify(display) !== JSON.stringify(initialSettings.display)
    );
  }, [content, styles, display, initialSettings]);

  // Handle SaveBar discard
  const handleDiscard = () => {
    setContent(initialSettings.content);
    setStyles(initialSettings.styles);
    setDisplay(initialSettings.display);
    shopify.saveBar?.hide("customize-bogo-widget-savebar");
  };

  const handleApplyPreset = (preset) => {
    setStyles((prev) => {
      const next = { ...prev, ...preset.styles };
      if (!display.showOuterBox && isLightHex(next.headingColor)) {
        next.headingColor = "#0f172a";
      }
      return next;
    });
  };

  const handleResetDefaults = () => {
    setContent({ ...DEFAULT_SETTINGS.content });
    setStyles({ ...DEFAULT_SETTINGS.styles });
    setDisplay({ ...DEFAULT_SETTINGS.display });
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
      shopify.saveBar?.hide("customize-bogo-widget-savebar");
    } else if (actionData?.error) {
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  const previewShadow =
    styles.cardShadow === "none"
      ? "none"
      : styles.cardShadow === "elevated"
        ? "0 12px 28px -4px rgba(0,0,0,0.14), 0 4px 10px -2px rgba(0,0,0,0.06)"
        : "0 4px 20px -2px rgba(0,0,0,0.06), 0 2px 6px -1px rgba(0,0,0,0.03)";
  const previewImagePx = styles.imageSize === "sm" ? 40 : styles.imageSize === "lg" ? 60 : 48;
  const previewButtonPadding =
    styles.buttonSize === "compact" ? "10px 16px" : styles.buttonSize === "large" ? "16px 24px" : "14px 20px";
  const previewButtonFontSize =
    styles.buttonSize === "compact" ? "13px" : styles.buttonSize === "large" ? "16px" : "15px";
  const isGridLayout = display.layout === "grid";

  return (
    <s-page heading="BOGO & Buy X Get Y Customization">
      <s-link slot="breadcrumb-actions" href="/app/customize">
        Customization
      </s-link>

      {/* SaveBar from App Bridge */}
      <SaveBar id="customize-bogo-widget-savebar" open={isDirty}>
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
            <s-banner tone="warning" heading="Activate StackUp on your store">
              <s-paragraph>
                Turn on StackUp in your Theme Editor and click Save so your offers can show on your store.
              </s-paragraph>
              <s-button
                slot="secondary-actions"
                href={appEmbedUrl || themeEditorUrl}
                target="_blank"
              >
                Enable in theme
              </s-button>
            </s-banner>
          )}

          {/* Top Banner / Theme Integration Alert (hidden when block is already added) */}
          {!isBlockAdded && (
            <s-banner tone="info" heading="Add this offer block to your theme">
              <s-paragraph>
                Add the &ldquo;StackUp BOGO Deals&rdquo; block in your Theme Editor so customers can see your BOGO offers on product pages.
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

          {/* QUICK STYLE PRESETS */}
          <s-section>
            <s-grid gridTemplateColumns="1fr auto" gap="base" alignItems="center">
              <s-stack direction="inline" gap="small-200" alignItems="center">
                <s-icon type="magic" size="small" />
                <s-heading size="small">Quick Style Presets</s-heading>
              </s-stack>
              <s-button
                variant="tertiary"
                tone="neutral"
                onClick={handleResetDefaults}
              >
                Reset to Default
              </s-button>
            </s-grid>
            <s-text tone="subdued" size="small">
              Pick a ready-made look in one click, then adjust any color or size below.
            </s-text>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                gap: "8px",
                marginTop: "10px",
              }}
            >
              {STYLE_PRESETS.map((preset) => {
                const isSelected =
                  styles.cardSurface === preset.styles.cardSurface &&
                  styles.buttonBg === preset.styles.buttonBg &&
                  styles.badgeBg === preset.styles.badgeBg;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyPreset(preset)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      padding: "9px 11px",
                      borderRadius: "8px",
                      border: isSelected ? "1.5px solid #4f46e5" : "1px solid #e2e8f0",
                      background: isSelected ? "#eef2ff" : "#ffffff",
                      cursor: "pointer",
                      textAlign: "left",
                      transition: "all 0.12s ease",
                    }}
                  >
                    <span style={{ fontSize: "12.5px", fontWeight: 600, color: "#0f172a" }}>
                      {preset.name}
                    </span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
                      {preset.swatches.map((hex, i) => (
                        <span
                          key={i}
                          style={{
                            width: "12px",
                            height: "12px",
                            borderRadius: "50%",
                            background: hex,
                            border: "1px solid rgba(15, 23, 42, 0.18)",
                          }}
                        />
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
          </s-section>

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
                    label="Storefront heading"
                    value={content.heading}
                    maxLength={80}
                    onInput={(e) => setContent({ ...content, heading: e.target.value.slice(0, 80) })}
                    placeholder="e.g. {widgettitle}"
                    details="Keep {widgettitle} to show each offer's own Storefront heading. Type your own text to show the same heading on all offers."
                  ></s-text-field>
                  <s-text-field
                    label="Button Text"
                    value={content.buttonText}
                    maxLength={35}
                    onInput={(e) => setContent({ ...content, buttonText: e.target.value.slice(0, 35) })}
                    placeholder="Add {total} items to Cart"
                    details="Use {total} to insert the total number of items."
                  ></s-text-field>
                  <s-text-field
                    label="Reward Badge Label"
                    value={content.badgeText}
                    maxLength={30}
                    onInput={(e) => setContent({ ...content, badgeText: e.target.value.slice(0, 30) })}
                    placeholder="Add {get_qty} items for {discount}"
                    details="Use {get_qty} for the reward quantity and {discount} for the discount value."
                  ></s-text-field>
                  <s-text-field
                    label="Buy Step Tag"
                    value={content.buyTagText}
                    maxLength={30}
                    onInput={(e) => setContent({ ...content, buyTagText: e.target.value.slice(0, 30) })}
                    placeholder="Buy {buy_qty}/{buy_qty}"
                    details="Use {buy_qty} to insert the buy quantity."
                  ></s-text-field>
                  <s-text-field
                    label="Get Step Tag"
                    value={content.getTagText}
                    maxLength={30}
                    onInput={(e) => setContent({ ...content, getTagText: e.target.value.slice(0, 30) })}
                    placeholder="Get {get_qty}/{get_qty}"
                    details="Use {get_qty} to insert the reward quantity."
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
                      label="Widget Background"
                      value={styles.cardSurface}
                      onInput={(e) => setStyles({ ...styles, cardSurface: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, cardSurface: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Product Card Background"
                      value={styles.itemCardBg}
                      onInput={(e) => setStyles({ ...styles, itemCardBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, itemCardBg: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Border Color"
                      value={styles.borderColor}
                      onInput={(e) => setStyles({ ...styles, borderColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, borderColor: e.target.value })}
                    ></s-color-field>

                    <s-select
                      label="Card Shadow"
                      value={styles.cardShadow}
                      onChange={(e) => setStyles({ ...styles, cardShadow: e.target.value })}
                    >
                      <s-option value="none">None (Flat)</s-option>
                      <s-option value="soft">Soft Shadow</s-option>
                      <s-option value="elevated">Elevated Shadow</s-option>
                    </s-select>
                  </s-grid>

                  {/* Border Radius, Width & Padding */}
                  <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                    <s-number-field
                      label="Corner Radius (px)"
                      value={String(styles.borderRadius)}
                      min={0}
                      max={32}
                      onInput={(e) => setStyles({ ...styles, borderRadius: Number(e.target.value) })}
                    ></s-number-field>

                    <s-number-field
                      label="Border Width (px)"
                      value={String(styles.borderWidth)}
                      min={0}
                      max={8}
                      onInput={(e) => setStyles({ ...styles, borderWidth: Number(e.target.value) })}
                    ></s-number-field>

                    <s-number-field
                      label="Inner Padding (px)"
                      value={String(styles.cardPadding)}
                      min={10}
                      max={28}
                      onInput={(e) => setStyles({ ...styles, cardPadding: Number(e.target.value) })}
                    ></s-number-field>
                  </s-grid>

                  <s-divider />

                  {/* Typography & Text Colors */}
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Heading Color"
                      value={styles.headingColor}
                      onInput={(e) => setStyles({ ...styles, headingColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, headingColor: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Product Title Color"
                      value={styles.textColor}
                      onInput={(e) => setStyles({ ...styles, textColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, textColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Subtitle & Variant Color"
                      value={styles.subTextColor}
                      onInput={(e) => setStyles({ ...styles, subTextColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, subTextColor: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Price Color"
                      value={styles.priceColor}
                      onInput={(e) => setStyles({ ...styles, priceColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, priceColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                    <s-color-field
                      label="Original Price Color"
                      value={styles.comparePriceColor}
                      onInput={(e) => setStyles({ ...styles, comparePriceColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, comparePriceColor: e.target.value })}
                    ></s-color-field>

                    <s-number-field
                      label="Heading Size (px)"
                      value={String(styles.headingSize)}
                      min={13}
                      max={24}
                      onInput={(e) => setStyles({ ...styles, headingSize: Number(e.target.value) })}
                    ></s-number-field>

                    <s-select
                      label="Heading Weight"
                      value={String(styles.headingWeight)}
                      onChange={(e) => setStyles({ ...styles, headingWeight: e.target.value })}
                    >
                      <s-option value="600">Semibold</s-option>
                      <s-option value="700">Bold</s-option>
                      <s-option value="800">Extra Bold</s-option>
                    </s-select>
                  </s-grid>

                  <s-divider />

                  {/* Images & Step Tags */}
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-select
                      label="Product Image Size"
                      value={styles.imageSize}
                      onChange={(e) => setStyles({ ...styles, imageSize: e.target.value })}
                    >
                      <s-option value="sm">Small (40px)</s-option>
                      <s-option value="md">Medium (48px)</s-option>
                      <s-option value="lg">Large (60px)</s-option>
                    </s-select>

                    <s-number-field
                      label="Image Corner Radius (px)"
                      value={String(styles.imageRadius)}
                      min={0}
                      max={24}
                      onInput={(e) => setStyles({ ...styles, imageRadius: Number(e.target.value) })}
                    ></s-number-field>
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Step Tag Background"
                      value={styles.tagBg}
                      onInput={(e) => setStyles({ ...styles, tagBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, tagBg: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Step Tag Text Color"
                      value={styles.tagTextColor}
                      onInput={(e) => setStyles({ ...styles, tagTextColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, tagTextColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  <s-divider />

                  {/* Reward Badge & Plus Icon */}
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Reward Badge Background"
                      value={styles.badgeBg}
                      onInput={(e) => setStyles({ ...styles, badgeBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, badgeBg: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Reward Badge Text Color"
                      value={styles.badgeTextColor}
                      onInput={(e) => setStyles({ ...styles, badgeTextColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, badgeTextColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Plus (+) Icon Background"
                      value={styles.plusBg || "#ede9fe"}
                      onInput={(e) => setStyles({ ...styles, plusBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, plusBg: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Plus (+) Icon Color"
                      value={styles.plusColor || "#6366f1"}
                      onInput={(e) => setStyles({ ...styles, plusColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, plusColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  <s-divider />

                  {/* Total Box Colors */}
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Total Box Background"
                      value={styles.totalBoxBg}
                      onInput={(e) => setStyles({ ...styles, totalBoxBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, totalBoxBg: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Total Box Border"
                      value={styles.totalBoxBorderColor}
                      onInput={(e) => setStyles({ ...styles, totalBoxBorderColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, totalBoxBorderColor: e.target.value })}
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

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-number-field
                      label="Button Corner Radius (px)"
                      value={String(styles.buttonBorderRadius)}
                      min={0}
                      max={30}
                      onInput={(e) => setStyles({ ...styles, buttonBorderRadius: Number(e.target.value) })}
                    ></s-number-field>

                    <s-select
                      label="Button Size"
                      value={styles.buttonSize}
                      onChange={(e) => setStyles({ ...styles, buttonSize: e.target.value })}
                    >
                      <s-option value="compact">Compact</s-option>
                      <s-option value="medium">Medium</s-option>
                      <s-option value="large">Large</s-option>
                    </s-select>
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
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-select
                      label="Container Style"
                      value={display.showOuterBox ? "boxed" : "plain"}
                      onChange={(e) => {
                        const boxed = e.target.value === "boxed";
                        setDisplay({ ...display, showOuterBox: boxed });
                        if (!boxed && isLightHex(styles.headingColor)) {
                          setStyles((prev) => ({ ...prev, headingColor: "#0f172a" }));
                        } else if (boxed && !isLightHex(styles.cardSurface) && !isLightHex(styles.headingColor)) {
                          setStyles((prev) => ({ ...prev, headingColor: "#f9fafb" }));
                        }
                      }}
                    >
                      <s-option value="boxed">With Box (Card Container)</s-option>
                      <s-option value="plain">Without Box (Transparent)</s-option>
                    </s-select>

                    <s-select
                      label="Widget Layout"
                      value={display.layout}
                      onChange={(e) => setDisplay({ ...display, layout: e.target.value })}
                    >
                      <s-option value="list">Vertical List (Stacked)</s-option>
                      <s-option value="grid">Compact Grid (Side-by-Side)</s-option>
                    </s-select>
                  </s-grid>

                  <s-divider />

                  <s-checkbox
                    label="Show widget title"
                    checked={Boolean(display.showWidgetTitle)}
                    onChange={(e) => setDisplay({ ...display, showWidgetTitle: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show divider line next to title"
                    checked={Boolean(display.showDivider)}
                    onChange={(e) => setDisplay({ ...display, showDivider: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show product images"
                    checked={Boolean(display.showImages)}
                    onChange={(e) => setDisplay({ ...display, showImages: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show Buy / Get step tags"
                    checked={Boolean(display.showStepTags)}
                    onChange={(e) => setDisplay({ ...display, showStepTags: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show plus (+) separator icon"
                    checked={Boolean(display.showPlusIcon)}
                    onChange={(e) => setDisplay({ ...display, showPlusIcon: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show reward discount badge"
                    checked={Boolean(display.showBadge)}
                    onChange={(e) => setDisplay({ ...display, showBadge: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show original (strikethrough) price"
                    checked={Boolean(display.showComparePrice)}
                    onChange={(e) => setDisplay({ ...display, showComparePrice: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show total & savings summary box"
                    checked={Boolean(display.showSavings)}
                    onChange={(e) => setDisplay({ ...display, showSavings: e.target.checked })}
                  ></s-checkbox>
                </s-grid>
              </>
            )}
          </s-section>
        </div>

        {/* ===================== RIGHT COLUMN: STICKY LIVE PREVIEW ===================== */}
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
                  maxWidth: "260px",
                  margin: "0 auto",
                }}
              >
                {shopName || "store"}.myshopify.com/products/summer-sandals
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
                  👠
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

              {/* LIVE WIDGET PREVIEW */}
              <div
                style={
                  display.showOuterBox
                    ? {
                        background: styles.cardSurface,
                        borderRadius: `${styles.borderRadius}px`,
                        border: `${styles.borderWidth}px solid ${styles.borderColor}`,
                        padding: `${styles.cardPadding}px`,
                        boxShadow: previewShadow,
                        transition: "all 0.15s ease",
                      }
                    : { transition: "all 0.15s ease" }
                }
              >
                {/* Widget Heading */}
                {(display.showWidgetTitle || display.showDivider) && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      marginBottom: "14px",
                    }}
                  >
                    {display.showWidgetTitle && (
                      <div
                        style={{
                          minWidth: 0,
                          fontSize: `${styles.headingSize}px`,
                          fontWeight: Number(styles.headingWeight) || 700,
                          color: styles.headingColor,
                          whiteSpace: "normal",
                          overflowWrap: "anywhere",
                          wordBreak: "break-word",
                        }}
                      >
                        {(content.heading || "{widgettitle}")
                          .replace(/{widgettitle}/gi, "Buy 1 Get 1 50% OFF")
                          .replace(/{widgetname}/gi, "Summer BOGO")}
                      </div>
                    )}
                    {display.showDivider && (
                      <div style={{ flex: 1, height: "1px", background: styles.borderColor }} />
                    )}
                  </div>
                )}

                {/* Buy X + Get Y Products */}
                <div
                  style={
                    isGridLayout
                      ? {
                          display: "grid",
                          gridTemplateColumns: display.showPlusIcon ? "1fr auto 1fr" : "1fr 1fr",
                          gap: "8px",
                          alignItems: "stretch",
                        }
                      : { display: "flex", flexDirection: "column", gap: "8px" }
                  }
                >
                  {/* Buy X Product Card */}
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      gap: "8px",
                      padding: "12px",
                      background: styles.itemCardBg,
                      border: `1px solid ${styles.borderColor}`,
                      borderRadius: `${Math.max(6, styles.borderRadius - 4)}px`,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "flex-start", gap: "12px" }}>
                      {display.showImages && (
                        <div
                          style={{
                            width: `${previewImagePx}px`,
                            height: `${previewImagePx}px`,
                            background: "#f8fafc",
                            border: `1px solid ${styles.borderColor}`,
                            borderRadius: `${styles.imageRadius}px`,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: previewImagePx >= 56 ? "26px" : "21px",
                            flexShrink: 0,
                          }}
                        >
                          👠
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        {display.showStepTags && (
                          <span
                            style={{
                              display: "inline-block",
                              fontSize: "10.5px",
                              fontWeight: 700,
                              background: styles.tagBg,
                              color: styles.tagTextColor,
                              padding: "2px 8px",
                              borderRadius: "10px",
                              marginBottom: "4px",
                            }}
                          >
                            {(content.buyTagText || "Buy {buy_qty}/{buy_qty}").replace(/{buy_qty}/gi, "1")}
                          </span>
                        )}
                        <div style={{ fontSize: "14px", fontWeight: 600, color: styles.textColor }}>Block-Heel Sandals</div>
                        <div style={{ fontSize: "11.5px", color: styles.subTextColor, marginTop: "2px" }}>
                          {formatMoney(60, shopCurrency)} per item
                        </div>
                        {isGridLayout && (
                          <div style={{ fontSize: "15px", fontWeight: 700, color: styles.priceColor, marginTop: "4px" }}>
                            {formatMoney(60, shopCurrency)}
                          </div>
                        )}
                      </div>
                      {!isGridLayout && (
                        <div style={{ textAlign: "right", flexShrink: 0 }}>
                          <div style={{ fontSize: "15px", fontWeight: 700, color: styles.priceColor }}>
                            {formatMoney(60, shopCurrency)}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Plus Icon Separator */}
                  {display.showPlusIcon && (
                    isGridLayout ? (
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <div
                          style={{
                            width: "24px",
                            height: "24px",
                            borderRadius: "50%",
                            background: styles.plusBg || "#ede9fe",
                            color: styles.plusColor || "#6366f1",
                            border: `1px solid ${styles.borderColor}`,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "14px",
                            fontWeight: "bold",
                            flexShrink: 0,
                          }}
                        >
                          +
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", margin: "-2px 0" }}>
                        <div style={{ flex: 1, height: "1px", background: styles.borderColor, opacity: 0.5 }} />
                        <div
                          style={{
                            width: "24px",
                            height: "24px",
                            borderRadius: "50%",
                            background: styles.plusBg || "#ede9fe",
                            color: styles.plusColor || "#6366f1",
                            border: `1px solid ${styles.borderColor}`,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "14px",
                            fontWeight: "bold",
                            flexShrink: 0,
                          }}
                        >
                          +
                        </div>
                        <div style={{ flex: 1, height: "1px", background: styles.borderColor, opacity: 0.5 }} />
                      </div>
                    )
                  )}

                  {/* Get Y Reward Product Card */}
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      gap: "8px",
                      padding: "12px",
                      background: styles.itemCardBg,
                      border: `1px solid ${styles.borderColor}`,
                      borderRadius: `${Math.max(6, styles.borderRadius - 4)}px`,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "flex-start", gap: "12px" }}>
                      {display.showImages && (
                        <div
                          style={{
                            width: `${previewImagePx}px`,
                            height: `${previewImagePx}px`,
                            background: "#f8fafc",
                            border: `1px solid ${styles.borderColor}`,
                            borderRadius: `${styles.imageRadius}px`,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: previewImagePx >= 56 ? "26px" : "21px",
                            flexShrink: 0,
                          }}
                        >
                          👜
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", marginBottom: "4px" }}>
                          {display.showStepTags && (
                            <span
                              style={{
                                fontSize: "10.5px",
                                fontWeight: 700,
                                background: styles.tagBg,
                                color: styles.tagTextColor,
                                padding: "2px 8px",
                                borderRadius: "10px",
                              }}
                            >
                              {(content.getTagText || "Get {get_qty}/{get_qty}").replace(/{get_qty}/gi, "1")}
                            </span>
                          )}
                          {display.showBadge && (
                            <span
                              style={{
                                background: styles.badgeBg,
                                color: styles.badgeTextColor,
                                fontSize: "10.5px",
                                fontWeight: 700,
                                padding: "2px 8px",
                                borderRadius: "12px",
                              }}
                            >
                              {(content.badgeText || "Add {get_qty} items for {discount}")
                                .replace(/{get_qty}/gi, "1")
                                .replace(/{discount}/gi, "50% OFF")}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: "14px", fontWeight: 600, color: styles.textColor }}>Mini Crossbody Bag</div>
                        <div style={{ fontSize: "11.5px", color: styles.subTextColor, marginTop: "2px" }}>
                          {formatMoney(20, shopCurrency)} per item
                        </div>
                        {isGridLayout && (
                          <div style={{ display: "flex", alignItems: "baseline", gap: "8px", marginTop: "4px" }}>
                            <span style={{ fontSize: "15px", fontWeight: 700, color: styles.priceColor }}>
                              {formatMoney(20, shopCurrency)}
                            </span>
                            {display.showComparePrice && (
                              <span style={{ fontSize: "11.5px", color: styles.comparePriceColor, textDecoration: "line-through" }}>
                                {formatMoney(40, shopCurrency)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      {!isGridLayout && (
                        <div style={{ textAlign: "right", flexShrink: 0 }}>
                          <div style={{ fontSize: "15px", fontWeight: 700, color: styles.priceColor }}>
                            {formatMoney(20, shopCurrency)}
                          </div>
                          {display.showComparePrice && (
                            <div style={{ fontSize: "11.5px", color: styles.comparePriceColor, textDecoration: "line-through" }}>
                              {formatMoney(40, shopCurrency)}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Total & Savings Summary Box */}
                {display.showSavings && (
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
                      <div style={{ fontSize: "11px", fontWeight: 600, color: styles.subTextColor, textTransform: "uppercase", letterSpacing: "0.04em" }}>
                        Bundle Total
                      </div>
                      <div style={{ display: "flex", alignItems: "baseline", gap: "8px", marginTop: "3px" }}>
                        <span style={{ fontSize: "18px", fontWeight: 800, color: styles.priceColor }}>{formatMoney(80, shopCurrency)}</span>
                        {display.showComparePrice && (
                          <span style={{ fontSize: "13px", color: styles.comparePriceColor, textDecoration: "line-through" }}>
                            {formatMoney(100, shopCurrency)}
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      style={{
                        background: styles.badgeBg,
                        color: styles.badgeTextColor,
                        fontSize: "11px",
                        fontWeight: 700,
                        padding: "5px 10px",
                        borderRadius: "20px",
                      }}
                    >
                      Save {formatMoney(20, shopCurrency)}
                    </span>
                  </div>
                )}

                {/* Add to Cart Button */}
                <button
                  type="button"
                  style={{
                    width: "100%",
                    marginTop: "14px",
                    padding: previewButtonPadding,
                    background: styles.buttonBg,
                    color: styles.buttonTextColor,
                    borderRadius: `${styles.buttonBorderRadius}px`,
                    border: "none",
                    fontWeight: 700,
                    fontSize: previewButtonFontSize,
                    cursor: "pointer",
                    boxShadow: "0 4px 12px rgba(0,0,0,0.12)",
                    transition: "all 0.15s ease",
                  }}
                >
                  {(content.buttonText || "Add {total} items to Cart").replace(/{total}/gi, "2")}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </s-page>
  );
}
