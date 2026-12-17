import { useState, useEffect, useMemo } from "react";
import { useLoaderData, useActionData, useSubmit, useNavigation } from "react-router";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { checkAllThemeBlocksStatus } from "../utils/themeBlockStatus.server";
import { syncAppStatusMetafield } from "../utils/appStatus.server";
import SelectedWidgetPreview from "./components/Preview/SelectedWidgetPreview";

// Default settings used as fallback if merchant hasn't saved customizations yet
const DEFAULT_SETTINGS = {
  content: {
    heading: "{widgettitle}",
    subheading: "Recommended companion items for this product",
    buttonText: "Add to Cart with Add Ons",
    badgeText: "Save {percentage}% OFF Add Ons",
  },
  styles: {
    cardSurface: "#ffffff",
    itemCardBg: "#ffffff",
    borderColor: "#e2e8f0",
    borderWidth: 1,
    borderRadius: 12,
    cardPadding: 18,
    cardShadow: "soft",
    headingColor: "#0f172a",
    headingSize: 16,
    headingWeight: "700",
    textColor: "#0f172a",
    subTextColor: "#64748b",
    priceColor: "#000000",
    comparePriceColor: "#94a3b8",
    imageRadius: 8,
    imageSize: "md",
    totalBoxBg: "#f8fafc",
    totalBoxBorderColor: "#e2e8f0",
    badgeBg: "#ecfdf5",
    badgeTextColor: "#065f46",
    buttonBg: "#0f172a",
    buttonTextColor: "#ffffff",
    buttonRadius: 12,
    buttonSize: "medium",
  },
  display: {
    layout: "list",
    showWidgetTitle: true,
    showSubheading: true,
    showImages: true,
    showComparePrice: true,
    showSaleBadge: true,
    showTotalBox: true,
    checkByDefault: true,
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
      totalBoxBg: "#f9fafb",
      totalBoxBorderColor: "#e5e7eb",
      badgeBg: "#ede9fe",
      badgeTextColor: "#6d28d9",
      buttonBg: "#111827",
      buttonTextColor: "#ffffff",
      buttonRadius: 10,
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
      cardPadding: 20,
      cardShadow: "soft",
      headingColor: "#3b0764",
      textColor: "#1e1b4b",
      subTextColor: "#6b7280",
      priceColor: "#4c1d95",
      comparePriceColor: "#9ca3af",
      totalBoxBg: "#f3e8ff",
      totalBoxBorderColor: "#d8b4fe",
      badgeBg: "#6d28d9",
      badgeTextColor: "#ffffff",
      buttonBg: "#6d28d9",
      buttonTextColor: "#ffffff",
      buttonRadius: 14,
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
      totalBoxBg: "#f5efe6",
      totalBoxBorderColor: "#e7dccb",
      badgeBg: "#fef3c7",
      badgeTextColor: "#92400e",
      buttonBg: "#78350f",
      buttonTextColor: "#ffffff",
      buttonRadius: 8,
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
      totalBoxBg: "#1f2937",
      totalBoxBorderColor: "#374151",
      badgeBg: "#FFFFFF",
      badgeTextColor: "#052e16",
      buttonBg: "#ffffff",
      buttonTextColor: "#111827",
      buttonRadius: 10,
    },
  },
];

function mergeSettings(saved) {
  return {
    content: { ...DEFAULT_SETTINGS.content, ...(saved?.content || {}) },
    styles: { ...DEFAULT_SETTINGS.styles, ...(saved?.styles || {}) },
    display: { ...DEFAULT_SETTINGS.display, ...(saved?.display || {}) },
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
    const response = await admin.graphql(
      `#graphql
      query GetSelectedWidgetSettingsAndTheme {
        shop {
          id
          currencyCode
          metafield(namespace: "stack_up", key: "selected_widget_settings") {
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
          savedSettings?.content?.heading === "Special Add Ons Just for You" ||
          savedSettings?.content?.heading === "Special Add-Ons Just for You"
        ) {
          savedSettings.content.heading = "{widgettitle}";
        }
      } catch (e) {
        console.warn("Failed to parse selected_widget_settings:", e);
      }
    }
    const themeNode = json.data?.themes?.nodes?.[0];
    activeThemeId = themeNode?.id?.split("/").pop() || null;
  } catch (err) {
    console.warn("Error fetching selected widget settings:", err);
  }

  const themeEditorUrl = activeThemeId
    ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps${clientId ? `&activateAppId=${encodeURIComponent(`${clientId}/selected-products`)}` : ""
    }`
    : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  const [themeBlocksStatus, appStatusResult] = await Promise.all([
    checkAllThemeBlocksStatus(admin, session.shop).catch(() => null),
    syncAppStatusMetafield(admin).catch(() => null),
  ]);
  const isBlockAdded = Boolean(themeBlocksStatus?.selected?.isBlockAdded);
  const blockDeepLinkUrl = themeBlocksStatus?.selected?.deepLinkUrl || "";
  const isAppEmbedEnabled = Boolean(appStatusResult?.isAppEmbedEnabled);
  const appEmbedUrl = activeThemeId && clientId
    ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps&activateAppId=${encodeURIComponent(`${clientId}/app-embed`)}`
    : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  return {
    settings: mergeSettings(savedSettings),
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
      mutation SaveSelectedWidgetSettings($metafields: [MetafieldsSetInput!]!) {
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
              key: "selected_widget_settings",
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
    console.error("Error saving selected widget settings:", err);
    return { error: "Failed to save widget settings. Please try again." };
  }
};

export default function SelectedProductsCustomize() {
  const { settings: initialSettings, themeEditorUrl, isBlockAdded = false, isAppEmbedEnabled = true, appEmbedUrl = "", shopCurrency = "" } = useLoaderData();
  const actionData = useActionData();
  const submit = useSubmit();
  const navigation = useNavigation();
  const shopify = useAppBridge();

  const isSaving =
    navigation.state === "submitting" ||
    (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post");

  const mergedInitial = useMemo(() => mergeSettings(initialSettings), [initialSettings]);

  // Form State
  const [content, setContent] = useState(mergedInitial.content);
  const [styles, setStyles] = useState(mergedInitial.styles);
  const [display, setDisplay] = useState(mergedInitial.display);

  // Accordion Expansion State
  const [expanded, setExpanded] = useState({
    content: true,
    styles: true,
    display: true,
  });

  // Track if changes have been made (Dirty check)
  const isDirty = useMemo(() => {
    return (
      JSON.stringify(content) !== JSON.stringify(mergedInitial.content) ||
      JSON.stringify(styles) !== JSON.stringify(mergedInitial.styles) ||
      JSON.stringify(display) !== JSON.stringify(mergedInitial.display)
    );
  }, [content, styles, display, mergedInitial]);

  // Handle SaveBar discard
  const handleDiscard = () => {
    setContent(mergedInitial.content);
    setStyles(mergedInitial.styles);
    setDisplay(mergedInitial.display);
    shopify.saveBar?.hide("customize-selected-widget-savebar");
  };

  const handleApplyPreset = (preset) => {
    setStyles((prev) => ({
      ...prev,
      ...preset.styles,
    }));
  };

  const handleResetDefaults = () => {
    setContent(DEFAULT_SETTINGS.content);
    setStyles(DEFAULT_SETTINGS.styles);
    setDisplay(DEFAULT_SETTINGS.display);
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
      shopify.saveBar?.hide("customize-selected-widget-savebar");
    } else if (actionData?.error) {
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  return (
    <s-page heading="Product Add Ons Customization">
      <s-link slot="breadcrumb-actions" href="/app/customize">
        Customization
      </s-link>

      {/* SaveBar from App Bridge */}
      <SaveBar id="customize-selected-widget-savebar" open={isDirty}>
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
                Add the &ldquo;StackUp Special Add Ons&rdquo; block in your Theme Editor so customers can see your add-on offers on product pages.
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

          {/* 0. QUICK STYLE PRESETS */}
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
            <s-clickable
              inlineSize="fill"
              accessibilityLabel="Toggle Content section"
              onClick={() => setExpanded((prev) => ({ ...prev, content: !prev.content }))}
            >
              <s-stack direction="inline" justifyContent="space-between" alignItems="center" gap="base">
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  <s-icon type="note" size="small" />
                  <s-heading size="small">Content</s-heading>
                </s-stack>
                <s-icon type={expanded.content ? "chevron-up" : "chevron-down"} size="small" />
              </s-stack>
            </s-clickable>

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
                    label="Subheading Text"
                    value={content.subheading}
                    maxLength={120}
                    onInput={(e) => setContent({ ...content, subheading: e.target.value.slice(0, 120) })}
                    placeholder="Recommended companion items for this product"
                  ></s-text-field>
                  <s-text-field
                    label="Button Text"
                    value={content.buttonText}
                    maxLength={35}
                    onInput={(e) => setContent({ ...content, buttonText: e.target.value.slice(0, 35) })}
                    placeholder="Add to Cart with Add Ons"
                  ></s-text-field>
                  <s-text-field
                    label="Badge Label"
                    value={content.badgeText}
                    maxLength={30}
                    onInput={(e) => setContent({ ...content, badgeText: e.target.value.slice(0, 30) })}
                    placeholder="Save {percentage}% OFF Add Ons"
                    details="Use {percentage} to insert the add-on discount percentage."
                  ></s-text-field>
                </s-grid>
              </>
            )}
          </s-section>

          {/* 2. STYLES ACCORDION */}
          <s-section>
            <s-clickable
              inlineSize="fill"
              accessibilityLabel="Toggle Styles section"
              onClick={() => setExpanded((prev) => ({ ...prev, styles: !prev.styles }))}
            >
              <s-stack direction="inline" justifyContent="space-between" alignItems="center" gap="base">
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  <s-icon type="color" size="small" />
                  <s-heading size="small">Styles &amp; Colors</s-heading>
                </s-stack>
                <s-icon type={expanded.styles ? "chevron-up" : "chevron-down"} size="small" />
              </s-stack>
            </s-clickable>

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
                      label="Add-on Card Background"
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

                  {/* Text & Typography */}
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
                      label="Subheading & Variant Color"
                      value={styles.subTextColor}
                      onInput={(e) => setStyles({ ...styles, subTextColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, subTextColor: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Discounted Price Color"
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

                  {/* Product Images */}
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
                </s-grid>
              </>
            )}
          </s-section>

          {/* 3. DISPLAY SETTINGS (VISIBILITY TOGGLES) */}
          <s-section>
            <s-clickable
              inlineSize="fill"
              accessibilityLabel="Toggle Display section"
              onClick={() => setExpanded((prev) => ({ ...prev, display: !prev.display }))}
            >
              <s-stack direction="inline" justifyContent="space-between" alignItems="center" gap="base">
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  <s-icon type="dns-settings" size="small" />
                  <s-heading size="small">Display Settings</s-heading>
                </s-stack>
                <s-icon type={expanded.display ? "chevron-up" : "chevron-down"} size="small" />
              </s-stack>
            </s-clickable>

            {expanded.display && (
              <>
                <s-box paddingBlock="small"><s-divider /></s-box>
                <s-grid gap="base">
                  <s-select
                    label="Widget Layout"
                    value={display.layout}
                    onChange={(e) => setDisplay({ ...display, layout: e.target.value })}
                  >
                    <s-option value="list">Vertical List (Stacked)</s-option>
                    <s-option value="grid">Product Grid (Cards)</s-option>
                  </s-select>

                  <s-divider />

                  <s-checkbox
                    label="Show widget title"
                    checked={Boolean(display.showWidgetTitle)}
                    onChange={(e) => setDisplay({ ...display, showWidgetTitle: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show subheading"
                    checked={Boolean(display.showSubheading)}
                    onChange={(e) => setDisplay({ ...display, showSubheading: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show product images"
                    checked={Boolean(display.showImages)}
                    onChange={(e) => setDisplay({ ...display, showImages: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show original (strikethrough) price"
                    checked={Boolean(display.showComparePrice)}
                    onChange={(e) => setDisplay({ ...display, showComparePrice: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show discount savings badge"
                    checked={Boolean(display.showSaleBadge)}
                    onChange={(e) => setDisplay({ ...display, showSaleBadge: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show total & savings summary box"
                    checked={Boolean(display.showTotalBox)}
                    onChange={(e) => setDisplay({ ...display, showTotalBox: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Check add-on items by default"
                    checked={Boolean(display.checkByDefault)}
                    onChange={(e) => setDisplay({ ...display, checkByDefault: e.target.checked })}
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
                  maxWidth: "260px",
                  margin: "0 auto",
                }}
              >
                store.myshopify.com/products/summer-collection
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
                  👗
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
              <SelectedWidgetPreview
                title="Special Add Ons Just for You"
                widgetTitle="Special Add Ons Just for You"
                percentage={15}
                shopCurrency={shopCurrency}
                targetProducts={[{ title: "Floral Summer Dress", price: 48 }]}
                offeredProducts={[
                  { id: "p1", title: "Matching Silk Scarf", price: 18 },
                  { id: "p2", title: "Handmade Beaded Bracelet", price: 14 },
                ]}
                widgetSettings={{
                  content,
                  styles,
                  display,
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </s-page>
  );
}

