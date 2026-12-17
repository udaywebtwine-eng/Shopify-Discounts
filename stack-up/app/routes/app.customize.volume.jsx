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
    buttonText: "Add {quantity} to Cart",
    badgeText: "Most popular",
    savingsText: "Save {amount} ({percentage}% OFF)",
  },
  styles: {
    outerBoxBg: "#ffffff",
    cardSurface: "#ffffff",
    activeCardBg: "#f8fafc",
    borderColor: "#e5e7eb",
    borderWidth: 1,
    borderRadius: 14,
    cardPadding: 14,
    cardShadow: "soft",
    activeBorderColor: "#111827",
    activeBorderWidth: 2,
    headingColor: "#0f172a",
    headingSize: 16,
    headingWeight: "700",
    textColor: "#0f172a",
    subTextColor: "#64748b",
    priceColor: "#0f172a",
    comparePriceColor: "#94a3b8",
    pillBg: "#f1f5f9",
    pillTextColor: "#334155",
    radioColor: "#111827",
    badgeBg: "#c50707",
    badgeTextColor: "#ffffff",
    buttonBg: "#111827",
    buttonTextColor: "#ffffff",
    buttonRadius: 12,
    buttonSize: "medium",
    savingsBg: "#ecfdf5",
    savingsTextColor: "#059669",
  },
  display: {
    layout: "list",
    showOuterBox: true,
    showWidgetTitle: true,
    showDivider: true,
    showRadio: true,
    showBadge: true,
    showTierPill: true,
    showComparePrice: true,
    showUnitPrice: true,
    showSavings: true,
    showAddButton: true,
  },
};

const STYLE_PRESETS = [
  {
    id: "minimal-light",
    name: "Minimal Light",
    swatches: ["#ffffff", "#f8fafc", "#111827"],
    styles: {
      outerBoxBg: "#ffffff",
      cardSurface: "#ffffff",
      activeCardBg: "#f8fafc",
      borderColor: "#e5e7eb",
      borderWidth: 1,
      borderRadius: 12,
      cardPadding: 14,
      cardShadow: "soft",
      activeBorderColor: "#111827",
      activeBorderWidth: 2,
      headingColor: "#0f172a",
      textColor: "#0f172a",
      subTextColor: "#64748b",
      priceColor: "#0f172a",
      comparePriceColor: "#94a3b8",
      pillBg: "#f1f5f9",
      pillTextColor: "#334155",
      radioColor: "#111827",
      badgeBg: "#111827",
      badgeTextColor: "#ffffff",
      buttonBg: "#111827",
      buttonTextColor: "#ffffff",
      buttonRadius: 10,
      savingsBg: "#ecfdf5",
      savingsTextColor: "#059669",
    },
  },
  {
    id: "modern-purple",
    name: "Modern Purple",
    swatches: ["#ffffff", "#f5f3ff", "#6d28d9"],
    styles: {
      outerBoxBg: "#faf5ff",
      cardSurface: "#ffffff",
      activeCardBg: "#f5f3ff",
      borderColor: "#ddd6fe",
      borderWidth: 1,
      borderRadius: 14,
      cardPadding: 14,
      cardShadow: "soft",
      activeBorderColor: "#6d28d9",
      activeBorderWidth: 2,
      headingColor: "#3b0764",
      textColor: "#1e1b4b",
      subTextColor: "#6b7280",
      priceColor: "#4c1d95",
      comparePriceColor: "#9ca3af",
      pillBg: "#ede9fe",
      pillTextColor: "#5b21b6",
      radioColor: "#6d28d9",
      badgeBg: "#6d28d9",
      badgeTextColor: "#ffffff",
      buttonBg: "#6d28d9",
      buttonTextColor: "#ffffff",
      buttonRadius: 12,
      savingsBg: "#ede9fe",
      savingsTextColor: "#5b21b6",
    },
  },
  {
    id: "warm-sand",
    name: "Warm Sand",
    swatches: ["#fdfbf7", "#f5efe6", "#78350f"],
    styles: {
      outerBoxBg: "#faf6f0",
      cardSurface: "#fdfbf7",
      activeCardBg: "#f5efe6",
      borderColor: "#e7dccb",
      borderWidth: 1,
      borderRadius: 12,
      cardPadding: 14,
      cardShadow: "none",
      activeBorderColor: "#78350f",
      activeBorderWidth: 2,
      headingColor: "#451a03",
      textColor: "#292524",
      subTextColor: "#78716c",
      priceColor: "#451a03",
      comparePriceColor: "#a8a29e",
      pillBg: "#fef3c7",
      pillTextColor: "#92400e",
      radioColor: "#78350f",
      badgeBg: "#92400e",
      badgeTextColor: "#ffffff",
      buttonBg: "#78350f",
      buttonTextColor: "#ffffff",
      buttonRadius: 8,
      savingsBg: "#fef3c7",
      savingsTextColor: "#92400e",
    },
  },
  {
    id: "dark-mode",
    name: "Dark Mode",
    swatches: ["#111827", "#1f2937", "#f9fafb"],
    styles: {
      outerBoxBg: "#0b0f19",
      cardSurface: "#111827",
      activeCardBg: "#1f2937",
      borderColor: "#374151",
      borderWidth: 1,
      borderRadius: 14,
      cardPadding: 14,
      cardShadow: "elevated",
      activeBorderColor: "#f9fafb",
      activeBorderWidth: 2,
      headingColor: "#f9fafb",
      textColor: "#f3f4f6",
      subTextColor: "#9ca3af",
      priceColor: "#ffffff",
      comparePriceColor: "#6b7280",
      pillBg: "#374151",
      pillTextColor: "#f3f4f6",
      radioColor: "#ffffff",
      badgeBg: "#22c55e",
      badgeTextColor: "#052e16",
      buttonBg: "#ffffff",
      buttonTextColor: "#111827",
      buttonRadius: 10,
      savingsBg: "#064e3b",
      savingsTextColor: "#6ee7b7",
    },
  },
];

function mergeVolumeSettings(raw) {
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
      query GetVolumeWidgetSettingsAndTheme {
        shop {
          id
          currencyCode
          metafield(namespace: "stack_up", key: "volume_widget_settings") {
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
        if (savedSettings?.content?.heading === "Buy more, Save more") {
          savedSettings.content.heading = "{widgettitle}";
        }
      } catch (e) {
        console.warn("Failed to parse volume_widget_settings:", e);
      }
    }
    const themeNode = json.data?.themes?.nodes?.[0];
    activeThemeId = themeNode?.id?.split("/").pop() || null;
  } catch (err) {
    console.warn("Error fetching volume widget settings:", err);
  }

  const themeEditorUrl = activeThemeId
    ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps${clientId ? `&activateAppId=${encodeURIComponent(`${clientId}/volume-discount`)}` : ""
    }`
    : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  const [themeBlocksStatus, appStatusResult] = await Promise.all([
    checkAllThemeBlocksStatus(admin, session.shop).catch(() => null),
    syncAppStatusMetafield(admin).catch(() => null),
  ]);
  const isBlockAdded = Boolean(themeBlocksStatus?.volume?.isBlockAdded);
  const blockDeepLinkUrl = themeBlocksStatus?.volume?.deepLinkUrl || "";
  const isAppEmbedEnabled = Boolean(appStatusResult?.isAppEmbedEnabled);
  const appEmbedUrl = activeThemeId && clientId
    ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps&activateAppId=${encodeURIComponent(`${clientId}/app-embed`)}`
    : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  return {
    settings: mergeVolumeSettings(savedSettings),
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
      mutation SaveVolumeWidgetSettings($metafields: [MetafieldsSetInput!]!) {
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
              key: "volume_widget_settings",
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
    console.error("Error saving volume widget settings:", err);
    return { error: "Failed to save widget settings. Please try again." };
  }
};

export default function VolumeDiscountCustomize() {
  const { settings: initialSettings, themeEditorUrl, isBlockAdded = false, isAppEmbedEnabled = true, appEmbedUrl = "", shopCurrency = "" } = useLoaderData();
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
  const [selectedPreviewTierIdx, setSelectedPreviewTierIdx] = useState(1);

  // Accordion Expansion State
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
    shopify.saveBar?.hide("customize-volume-widget-savebar");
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
      shopify.saveBar?.hide("customize-volume-widget-savebar");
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
  const previewButtonPadding =
    styles.buttonSize === "compact" ? "10px 16px" : styles.buttonSize === "large" ? "16px 24px" : "14px 20px";
  const previewButtonFontSize =
    styles.buttonSize === "compact" ? "13px" : styles.buttonSize === "large" ? "16px" : "15px";
  const isGridLayout = display.layout === "grid";

  const previewTiers = [
    { quantity: 1, discountPct: 0, title: "Buy 1", pill: "Standard", badge: "" },
    { quantity: 2, discountPct: 10, title: "Buy 2", pill: "Save 10%", badge: content.badgeText || "Most popular" },
    { quantity: 3, discountPct: 20, title: "Buy 3+", pill: "Save 20%", badge: "" },
  ];
  const unitPrice = 25;
  const activeTier = previewTiers[selectedPreviewTierIdx] || previewTiers[1];
  const activeOriginalTotal = unitPrice * activeTier.quantity;
  const activeSavings = (activeOriginalTotal * activeTier.discountPct) / 100;

  return (
    <s-page heading="Volume Discount Customization">
      <s-link slot="breadcrumb-actions" href="/app/customize">
        Customization
      </s-link>

      {/* SaveBar from App Bridge */}
      <SaveBar id="customize-volume-widget-savebar" open={isDirty}>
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
                Add the &ldquo;StackUp Volume Discounts&rdquo; block in your Theme Editor so customers can see your volume tiers on product pages.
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
                  styles.activeBorderColor === preset.styles.activeBorderColor;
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
                    label="Add to Cart Button Text"
                    value={content.buttonText}
                    maxLength={35}
                    onInput={(e) => setContent({ ...content, buttonText: e.target.value.slice(0, 35) })}
                    placeholder="Add {quantity} to Cart"
                    details="Use {quantity} to automatically show the selected tier quantity (for example: Add 2 to Cart)."
                  ></s-text-field>

                  <s-text-field
                    label="Default Highlight Ribbon Text"
                    value={content.badgeText}
                    maxLength={30}
                    onInput={(e) => setContent({ ...content, badgeText: e.target.value.slice(0, 30) })}
                    placeholder="Most popular"
                    details="Shown on the highlighted tier when no custom ribbon text is set on the offer."
                  ></s-text-field>

                  <s-text-field
                    label="Savings Banner Text"
                    value={content.savingsText}
                    maxLength={40}
                    onInput={(e) => setContent({ ...content, savingsText: e.target.value.slice(0, 40) })}
                    placeholder="Save {amount} ({percentage}% OFF)"
                    details="Use {amount} for saved money and {percentage} for discount percent."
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
                  <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                    <s-color-field
                      label="Container Box Background"
                      value={styles.outerBoxBg}
                      onInput={(e) => setStyles({ ...styles, outerBoxBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, outerBoxBg: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Tier Card Background"
                      value={styles.cardSurface}
                      onInput={(e) => setStyles({ ...styles, cardSurface: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, cardSurface: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Selected Tier Background"
                      value={styles.activeCardBg}
                      onInput={(e) => setStyles({ ...styles, activeCardBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, activeCardBg: e.target.value })}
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
                      label="Tier Card Shadow"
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
                      label="Card Padding (px)"
                      value={String(styles.cardPadding)}
                      min={10}
                      max={24}
                      onInput={(e) => setStyles({ ...styles, cardPadding: Number(e.target.value) })}
                    ></s-number-field>
                  </s-grid>

                  <s-divider />

                  {/* Active Card Border & Radio */}
                  <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                    <s-color-field
                      label="Selected Border Color"
                      value={styles.activeBorderColor}
                      onInput={(e) => setStyles({ ...styles, activeBorderColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, activeBorderColor: e.target.value })}
                    ></s-color-field>

                    <s-number-field
                      label="Selected Border (px)"
                      value={String(styles.activeBorderWidth || 2)}
                      min={1}
                      max={8}
                      onInput={(e) => setStyles({ ...styles, activeBorderWidth: Number(e.target.value) })}
                    ></s-number-field>

                    <s-color-field
                      label="Radio Accent Color"
                      value={styles.radioColor}
                      onInput={(e) => setStyles({ ...styles, radioColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, radioColor: e.target.value })}
                    ></s-color-field>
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
                      label="Tier Title Color"
                      value={styles.textColor}
                      onInput={(e) => setStyles({ ...styles, textColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, textColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Subtitle & Per-Item Color"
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

                  {/* Discount Pill & Highlight Ribbon */}
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Tier Tag Background"
                      value={styles.pillBg}
                      onInput={(e) => setStyles({ ...styles, pillBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, pillBg: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Tier Tag Text Color"
                      value={styles.pillTextColor}
                      onInput={(e) => setStyles({ ...styles, pillTextColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, pillTextColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Highlight Ribbon Background"
                      value={styles.badgeBg}
                      onInput={(e) => setStyles({ ...styles, badgeBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, badgeBg: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Highlight Ribbon Text"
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

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-number-field
                      label="Button Corner Radius (px)"
                      value={String(styles.buttonRadius)}
                      min={0}
                      max={30}
                      onInput={(e) => setStyles({ ...styles, buttonRadius: Number(e.target.value) })}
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

                  <s-divider />

                  {/* Total Savings Banner Colors */}
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Savings Banner Background"
                      value={styles.savingsBg}
                      onInput={(e) => setStyles({ ...styles, savingsBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, savingsBg: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Savings Banner Text"
                      value={styles.savingsTextColor}
                      onInput={(e) => setStyles({ ...styles, savingsTextColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, savingsTextColor: e.target.value })}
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
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-select
                      label="Container Style"
                      value={display.showOuterBox ? "boxed" : "plain"}
                      onChange={(e) => {
                        const boxed = e.target.value === "boxed";
                        setDisplay({ ...display, showOuterBox: boxed });
                        if (!boxed && isLightHex(styles.headingColor)) {
                          setStyles((prev) => ({ ...prev, headingColor: "#0f172a" }));
                        } else if (boxed && !isLightHex(styles.outerBoxBg) && !isLightHex(styles.headingColor)) {
                          setStyles((prev) => ({ ...prev, headingColor: "#f9fafb" }));
                        }
                      }}
                    >
                      <s-option value="boxed">With Box (Card Container)</s-option>
                      <s-option value="plain">Without Box (Transparent)</s-option>
                    </s-select>

                    <s-select
                      label="Tier Layout"
                      value={display.layout}
                      onChange={(e) => setDisplay({ ...display, layout: e.target.value })}
                    >
                      <s-option value="list">Vertical List (Stacked)</s-option>
                      <s-option value="grid">Compact Grid (Side-by-Side)</s-option>
                    </s-select>
                  </s-grid>

                  <s-divider />

                  <s-checkbox
                    label="Show widget heading"
                    checked={Boolean(display.showWidgetTitle)}
                    onChange={(e) => setDisplay({ ...display, showWidgetTitle: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show divider line next to heading"
                    checked={Boolean(display.showDivider)}
                    onChange={(e) => setDisplay({ ...display, showDivider: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show radio selector on each tier"
                    checked={Boolean(display.showRadio)}
                    onChange={(e) => setDisplay({ ...display, showRadio: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show highlight ribbon (e.g. Most popular)"
                    checked={Boolean(display.showBadge)}
                    onChange={(e) => setDisplay({ ...display, showBadge: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show discount tag on tier (e.g. Save 10%)"
                    checked={Boolean(display.showTierPill)}
                    onChange={(e) => setDisplay({ ...display, showTierPill: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show original (strikethrough) price"
                    checked={Boolean(display.showComparePrice)}
                    onChange={(e) => setDisplay({ ...display, showComparePrice: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show per-item price"
                    checked={Boolean(display.showUnitPrice)}
                    onChange={(e) => setDisplay({ ...display, showUnitPrice: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show Total Savings banner"
                    checked={Boolean(display.showSavings)}
                    onChange={(e) => setDisplay({ ...display, showSavings: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show Add to Cart button inside widget"
                    checked={Boolean(display.showAddButton)}
                    onChange={(e) => setDisplay({ ...display, showAddButton: e.target.checked })}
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
                store.myshopify.com/products/premium-hoodie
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

              {/* LIVE WIDGET PREVIEW */}
              <div
                style={
                  display.showOuterBox
                    ? {
                      background: styles.outerBoxBg,
                      border: `${styles.borderWidth}px solid ${styles.borderColor}`,
                      borderRadius: `${styles.borderRadius}px`,
                      padding: "18px",
                      boxShadow: previewShadow,
                      transition: "all 0.15s ease",
                    }
                    : undefined
                }
              >
                {/* Widget Heading */}
                {display.showWidgetTitle && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      marginBottom: "14px",
                    }}
                  >
                    <span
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
                        .replace(/{widgettitle}/gi, "Buy more, Save more")
                        .replace(/{widgetname}/gi, "Volume Deal")}
                    </span>
                    {display.showDivider && (
                      <div style={{ flex: 1, height: "1px", background: styles.borderColor }} />
                    )}
                  </div>
                )}

                {/* Tiers List / Grid */}
                <div
                  style={
                    isGridLayout
                      ? {
                        display: "grid",
                        gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                        gap: "10px",
                        alignItems: "stretch",
                      }
                      : { display: "flex", flexDirection: "column", gap: "10px" }
                  }
                >
                  {previewTiers.map((tier, idx) => {
                    const isActive = idx === selectedPreviewTierIdx;
                    const origTotal = unitPrice * tier.quantity;
                    const finalTotal = origTotal * (1 - tier.discountPct / 100);
                    const perUnit = finalTotal / tier.quantity;
                    return (
                      <div
                        key={tier.quantity}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedPreviewTierIdx(idx)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") setSelectedPreviewTierIdx(idx);
                        }}
                        style={{
                          position: "relative",
                          background: isActive ? styles.activeCardBg : styles.cardSurface,
                          border: `${styles.borderWidth}px solid ${isActive ? styles.activeBorderColor : styles.borderColor}`,
                          borderRadius: `${styles.borderRadius}px`,
                          padding: `${styles.cardPadding}px`,
                          minHeight: `${(styles.cardPadding ?? 14) * 2 + 48}px`,
                          boxSizing: "border-box",
                          boxShadow: (() => {
                            const extraRing = Math.max(0, (styles.activeBorderWidth || 2) - (styles.borderWidth ?? 1));
                            if (isActive && extraRing > 0) {
                              const ring = `inset 0 0 0 ${extraRing}px ${styles.activeBorderColor}`;
                              return previewShadow && previewShadow !== "none" ? `${ring}, ${previewShadow}` : ring;
                            }
                            return previewShadow;
                          })(),
                          cursor: "pointer",
                          display: "flex",
                          flexDirection: isGridLayout ? "column" : "row",
                          alignItems: isGridLayout ? "flex-start" : "center",
                          justifyContent: "space-between",
                          gap: isGridLayout ? "10px" : "12px",
                          transition: "all 0.15s ease",
                        }}
                      >
                        {/* Highlight Ribbon */}
                        {display.showBadge && tier.badge && (
                          <span
                            style={{
                              position: "absolute",
                              top: "-10px",
                              right: "12px",
                              background: styles.badgeBg,
                              color: styles.badgeTextColor,
                              fontSize: "10px",
                              fontWeight: 700,
                              padding: "3px 9px",
                              borderRadius: "12px",
                              boxShadow: "0 2px 6px rgba(0,0,0,0.12)",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {tier.badge}
                          </span>
                        )}

                        <div style={{ display: "flex", alignItems: isGridLayout ? "flex-start" : "center", gap: isGridLayout ? "8px" : "10px", minWidth: 0, width: isGridLayout ? "100%" : "auto" }}>
                          {display.showRadio && (
                            <span
                              style={{
                                width: "18px",
                                height: "18px",
                                borderRadius: "50%",
                                border: `2px solid ${isActive ? styles.radioColor : styles.borderColor}`,
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                                marginTop: isGridLayout ? "2px" : "0px",
                              }}
                            >
                              {isActive && (
                                <span
                                  style={{
                                    width: "9px",
                                    height: "9px",
                                    borderRadius: "50%",
                                    background: styles.radioColor,
                                  }}
                                />
                              )}
                            </span>
                          )}
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                              <span style={{ fontSize: "14px", fontWeight: 700, color: styles.textColor }}>
                                {tier.title}
                              </span>
                              {display.showTierPill && tier.pill && (
                                <span
                                  style={{
                                    fontSize: "10.5px",
                                    fontWeight: 600,
                                    background: styles.pillBg,
                                    color: styles.pillTextColor,
                                    padding: "2px 7px",
                                    borderRadius: "10px",
                                  }}
                                >
                                  {tier.pill}
                                </span>
                              )}
                            </div>
                            {display.showUnitPrice && (
                              <div style={{ fontSize: "11.5px", color: styles.subTextColor, marginTop: "2px" }}>
                                {formatMoney(perUnit, shopCurrency)} each
                              </div>
                            )}
                          </div>
                        </div>

                        <div
                          style={{
                            textAlign: isGridLayout ? "left" : "right",
                            flexShrink: 0,
                            width: isGridLayout ? "100%" : "auto",
                            borderTop: isGridLayout ? `1px solid ${styles.borderColor}` : "none",
                            paddingTop: isGridLayout ? "8px" : "0px",
                            marginTop: isGridLayout ? "auto" : "0px",
                          }}
                        >
                          <div style={{ fontSize: "15px", fontWeight: 800, color: styles.priceColor }}>
                            {formatMoney(finalTotal, shopCurrency)}
                          </div>
                          {display.showComparePrice && tier.discountPct > 0 && (
                            <div
                              style={{
                                fontSize: "11.5px",
                                color: styles.comparePriceColor,
                                textDecoration: "line-through",
                              }}
                            >
                              {formatMoney(origTotal, shopCurrency)}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Total Savings Banner */}
                {display.showSavings && activeTier.discountPct > 0 && (
                  <div
                    style={{
                      marginTop: "12px",
                      padding: "9px 12px",
                      borderRadius: `${Math.max(6, styles.borderRadius - 4)}px`,
                      background: styles.savingsBg,
                      color: styles.savingsTextColor,
                      fontSize: "12.5px",
                      fontWeight: 700,
                      textAlign: "center",
                    }}
                  >
                    {(content.savingsText || "Save {amount} ({percentage}% OFF)")
                      .replace("{amount}", formatMoney(activeSavings, shopCurrency))
                      .replace("{percentage}", String(activeTier.discountPct))}
                  </div>
                )}

                {/* Add to Cart Button */}
                {display.showAddButton && (
                  <button
                    type="button"
                    style={{
                      width: "100%",
                      marginTop: "12px",
                      padding: previewButtonPadding,
                      background: styles.buttonBg,
                      color: styles.buttonTextColor,
                      borderRadius: `${styles.buttonRadius}px`,
                      border: "none",
                      fontWeight: 700,
                      fontSize: previewButtonFontSize,
                      cursor: "pointer",
                      boxShadow: "0 4px 12px rgba(0,0,0,0.12)",
                      transition: "all 0.15s ease",
                    }}
                  >
                    {(content.buttonText || "Add {quantity} to Cart").replace("{quantity}", String(activeTier.quantity))}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </s-page>
  );
}

