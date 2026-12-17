import { useState, useEffect, useMemo } from "react";
import { useLoaderData, useActionData, useSubmit, useNavigation } from "react-router";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { checkAllThemeBlocksStatus } from "../utils/themeBlockStatus.server";
import { syncAppStatusMetafield } from "../utils/appStatus.server";

const DEFAULT_SETTINGS = {
  content: {
    heading: "{widgettitle}",
    subheading: "Select your favorite items to fill your box",
    buttonText: "Add Box to Cart ({current}/{max})",
    completedMessage: "Box complete! Bundle discount applied at checkout.",
  },
  styles: {
    cardSurface: "#ffffff",
    itemCardBg: "#ffffff",
    borderColor: "#e5e7eb",
    borderWidth: 1,
    borderRadius: 14,
    cardPadding: 18,
    cardShadow: "soft",
    headingColor: "#0f172a",
    headingSize: 17,
    headingWeight: "700",
    primaryText: "#0f172a",
    mutedText: "#64748b",
    priceColor: "#0f172a",
    imageSize: 48,
    imageRadius: 8,
    badgeBg: "#ede9fe",
    badgeTextColor: "#6366f1",
    slotBg: "#f9fafb",
    slotBorderColor: "#d1d5db",
    progressColor: "#10b981",
    progressTrackColor: "#e5e7eb",
    savingsBg: "#ecfdf5",
    savingsTextColor: "#065f46",
    buttonBg: "#111827",
    buttonTextColor: "#ffffff",
    buttonRadius: 10,
    buttonSize: "medium",
  },
  display: {
    showOuterBox: true,
    layout: "grid",
    showWidgetTitle: true,
    showSubheading: true,
    showTierPills: true,
    showProgressBar: true,
    showSlotNumbers: true,
    showItemThumbnails: true,
    showSavingsPill: true,
    showButtonIcon: true,
    showDivider: false,
  },
};

const STYLE_PRESETS = [
  {
    id: "clean-minimal",
    name: "Clean Minimal",
    swatches: ["#ffffff", "#0f172a", "#10b981"],
    styles: {
      cardSurface: "#ffffff",
      itemCardBg: "#ffffff",
      borderColor: "#e2e8f0",
      borderWidth: 1,
      borderRadius: 14,
      cardPadding: 18,
      cardShadow: "soft",
      headingColor: "#0f172a",
      primaryText: "#0f172a",
      mutedText: "#64748b",
      priceColor: "#0f172a",
      badgeBg: "#f1f5f9",
      badgeTextColor: "#334155",
      slotBg: "#f8fafc",
      slotBorderColor: "#cbd5e1",
      progressColor: "#10b981",
      progressTrackColor: "#e2e8f0",
      savingsBg: "#ecfdf5",
      savingsTextColor: "#047857",
      buttonBg: "#0f172a",
      buttonTextColor: "#ffffff",
      buttonRadius: 10,
    },
  },
  {
    id: "shopify-emerald",
    name: "Shopify Emerald",
    swatches: ["#ffffff", "#059669", "#064e3b"],
    styles: {
      cardSurface: "#ffffff",
      itemCardBg: "#f8fafc",
      borderColor: "#d1fae5",
      borderWidth: 1,
      borderRadius: 14,
      cardPadding: 18,
      cardShadow: "soft",
      headingColor: "#064e3b",
      primaryText: "#0f172a",
      mutedText: "#475569",
      priceColor: "#065f46",
      badgeBg: "#ecfdf5",
      badgeTextColor: "#065f46",
      slotBg: "#f8fafc",
      slotBorderColor: "#a7f3d0",
      progressColor: "#059669",
      progressTrackColor: "#e2e8f0",
      savingsBg: "#ecfdf5",
      savingsTextColor: "#065f46",
      buttonBg: "#059669",
      buttonTextColor: "#ffffff",
      buttonRadius: 10,
    },
  },
  {
    id: "modern-indigo",
    name: "Modern Indigo",
    swatches: ["#ffffff", "#4f46e5", "#1e1b4b"],
    styles: {
      cardSurface: "#ffffff",
      itemCardBg: "#ffffff",
      borderColor: "#e0e7ff",
      borderWidth: 1,
      borderRadius: 14,
      cardPadding: 18,
      cardShadow: "soft",
      headingColor: "#1e1b4b",
      primaryText: "#1e293b",
      mutedText: "#64748b",
      priceColor: "#312e81",
      badgeBg: "#eef2ff",
      badgeTextColor: "#4338ca",
      slotBg: "#f8fafc",
      slotBorderColor: "#c7d2fe",
      progressColor: "#4f46e5",
      progressTrackColor: "#e0e7ff",
      savingsBg: "#eef2ff",
      savingsTextColor: "#4338ca",
      buttonBg: "#4f46e5",
      buttonTextColor: "#ffffff",
      buttonRadius: 10,
    },
  },
  {
    id: "warm-ivory",
    name: "Warm Ivory",
    swatches: ["#fefcf8", "#b45309", "#292524"],
    styles: {
      cardSurface: "#fefcf8",
      itemCardBg: "#ffffff",
      borderColor: "#e7e0d3",
      borderWidth: 1,
      borderRadius: 14,
      cardPadding: 18,
      cardShadow: "soft",
      headingColor: "#292524",
      primaryText: "#292524",
      mutedText: "#78716c",
      priceColor: "#292524",
      badgeBg: "#fef3c7",
      badgeTextColor: "#92400e",
      slotBg: "#faf7f2",
      slotBorderColor: "#d6cfc2",
      progressColor: "#b45309",
      progressTrackColor: "#e7e0d3",
      savingsBg: "#fef3c7",
      savingsTextColor: "#92400e",
      buttonBg: "#b45309",
      buttonTextColor: "#ffffff",
      buttonRadius: 10,
    },
  },
  {
    id: "dark-obsidian",
    name: "Dark Obsidian",
    swatches: ["#0f172a", "#1e293b", "#10b981"],
    styles: {
      cardSurface: "#0f172a",
      itemCardBg: "#1e293b",
      borderColor: "#334155",
      borderWidth: 1,
      borderRadius: 14,
      cardPadding: 18,
      cardShadow: "elevated",
      headingColor: "#f8fafc",
      primaryText: "#f8fafc",
      mutedText: "#94a3b8",
      priceColor: "#ffffff",
      badgeBg: "#064e3b",
      badgeTextColor: "#6ee7b7",
      slotBg: "#1e293b",
      slotBorderColor: "#475569",
      progressColor: "#10b981",
      progressTrackColor: "#334155",
      savingsBg: "#064e3b",
      savingsTextColor: "#6ee7b7",
      buttonBg: "#10b981",
      buttonTextColor: "#052e16",
      buttonRadius: 10,
    },
  },
  {
    id: "midnight-carbon",
    name: "Midnight Carbon",
    swatches: ["#111827", "#1f2937", "#38bdf8"],
    styles: {
      cardSurface: "#111827",
      itemCardBg: "#1f2937",
      borderColor: "#374151",
      borderWidth: 1,
      borderRadius: 14,
      cardPadding: 18,
      cardShadow: "elevated",
      headingColor: "#f9fafb",
      primaryText: "#f9fafb",
      mutedText: "#9ca3af",
      priceColor: "#ffffff",
      badgeBg: "#1e293b",
      badgeTextColor: "#7dd3fc",
      slotBg: "#1f2937",
      slotBorderColor: "#4b5563",
      progressColor: "#38bdf8",
      progressTrackColor: "#374151",
      savingsBg: "#0c4a6e",
      savingsTextColor: "#7dd3fc",
      buttonBg: "#f9fafb",
      buttonTextColor: "#111827",
      buttonRadius: 10,
    },
  },
];

function mergeMixMatchSettings(raw) {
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
  let shopCurrency = "USD";

  try {
    const response = await admin.graphql(
      `#graphql
      query GetMixMatchWidgetSettingsAndTheme {
        shop {
          id
          currencyCode
          metafield(namespace: "stack_up", key: "mix_match_widget_settings") {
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
    shopCurrency = json.data?.shop?.currencyCode || "USD";
    const rawMetafield = json.data?.shop?.metafield?.value;
    if (rawMetafield) {
      try {
        savedSettings = JSON.parse(rawMetafield);
      } catch (e) {
        console.warn("Failed to parse mix_match_widget_settings:", e);
      }
    }
    const themeNode = json.data?.themes?.nodes?.[0];
    activeThemeId = themeNode?.id?.split("/").pop() || null;
  } catch (err) {
    console.warn("Error fetching mix-match widget settings:", err);
  }

  const themeEditorUrl = activeThemeId
    ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps${
        clientId ? `&activateAppId=${encodeURIComponent(`${clientId}/mix-match`)}` : ""
      }`
    : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  const [themeBlocksStatus, appStatusResult] = await Promise.all([
    checkAllThemeBlocksStatus(admin, session.shop).catch(() => null),
    syncAppStatusMetafield(admin).catch(() => null),
  ]);
  const isBlockAdded = Boolean(themeBlocksStatus?.mixMatch?.isBlockAdded);
  const blockDeepLinkUrl = themeBlocksStatus?.mixMatch?.deepLinkUrl || "";
  const isAppEmbedEnabled = Boolean(appStatusResult?.isAppEmbedEnabled);
  const appEmbedUrl =
    activeThemeId && clientId
      ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps&activateAppId=${encodeURIComponent(`${clientId}/app-embed`)}`
      : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  return {
    settings: mergeMixMatchSettings(savedSettings),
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
      mutation SaveMixMatchWidgetSettings($metafields: [MetafieldsSetInput!]!) {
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
              key: "mix_match_widget_settings",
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
    console.error("Error saving mix-match widget settings:", err);
    return { error: "Failed to save widget settings. Please try again." };
  }
};

function formatPreviewMoney(amount, currencyCode) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currencyCode || "USD",
    }).format(amount);
  } catch {
    return `$${Number(amount || 0).toFixed(2)}`;
  }
}

const SAMPLE_CATALOG = [
  {
    id: "mm-1",
    title: "Alpine Forest Snowboard",
    price: 459.0,
    image: "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-collection-1_large.png",
  },
  {
    id: "mm-2",
    title: "Amber Glow Jar Candle",
    price: 26.0,
    image: "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-collection-2_large.png",
  },
  {
    id: "mm-3",
    title: "Classic Indigo Denim",
    price: 94.0,
    image: "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-collection-3_large.png",
  },
  {
    id: "mm-4",
    title: "Canvas Utility Tote",
    price: 42.0,
    image: "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-collection-4_large.png",
  },
];

const SAMPLE_TIERS = [
  { items: 3, discountValue: 10, label: "Pick 3, save 10%" },
  { items: 4, discountValue: 15, label: "Pick 4, save 15%" },
  { items: 6, discountValue: 20, label: "Pick 6, save 20%" },
];

export default function MixMatchWidgetCustomize() {
  const {
    settings: initialSettings,
    themeEditorUrl,
    isBlockAdded = false,
    isAppEmbedEnabled = true,
    appEmbedUrl = "",
    shopCurrency = "USD",
  } = useLoaderData();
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

  // Interactive preview box state (starts with 3 items so savings pill & tier highlight are visible)
  const [boxItems, setBoxItems] = useState([
    SAMPLE_CATALOG[1],
    SAMPLE_CATALOG[2],
    SAMPLE_CATALOG[3],
  ]);
  const maxItems = 6;

  // Accordion Section Expansion State
  const [expanded, setExpanded] = useState({
    presets: true,
    content: true,
    styles: false,
    typography: false,
    images: false,
    slotsAndProgress: false,
    buttons: false,
    display: false,
  });

  // Track if changes have been made (Dirty check)
  const isDirty = useMemo(() => {
    return (
      JSON.stringify(content) !== JSON.stringify(initialSettings.content) ||
      JSON.stringify(styles) !== JSON.stringify(initialSettings.styles) ||
      JSON.stringify(display) !== JSON.stringify(initialSettings.display)
    );
  }, [content, styles, display, initialSettings]);

  const handleDiscard = () => {
    setContent(initialSettings.content);
    setStyles(initialSettings.styles);
    setDisplay(initialSettings.display);
    shopify.saveBar?.hide("customize-mix-match-widget-savebar");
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

  const handleSave = () => {
    const fullPayload = { content, styles, display };
    const formData = new FormData();
    formData.append("settings", JSON.stringify(fullPayload));
    submit(formData, { method: "post" });
  };

  useEffect(() => {
    if (actionData?.success) {
      shopify.toast.show("Widget customizations saved!");
      shopify.saveBar?.hide("customize-mix-match-widget-savebar");
    } else if (actionData?.error) {
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  // Derived preview styles
  const previewShadow =
    styles.cardShadow === "none"
      ? "none"
      : styles.cardShadow === "elevated"
        ? "0 12px 28px -4px rgba(0,0,0,0.14), 0 4px 10px -2px rgba(0,0,0,0.06)"
        : "0 4px 20px -2px rgba(0,0,0,0.06), 0 2px 6px -1px rgba(0,0,0,0.03)";
  const previewButtonPadding =
    styles.buttonSize === "compact" ? "10px 16px" : styles.buttonSize === "large" ? "16px 24px" : "13px 20px";
  const previewButtonFontSize =
    styles.buttonSize === "compact" ? "13px" : styles.buttonSize === "large" ? "16px" : "14px";
  const isGridLayout = display.layout !== "list";

  // Preview calculations
  const currentCount = boxItems.length;
  const activeTier = [...SAMPLE_TIERS].reverse().find((t) => currentCount >= t.items) || null;
  const subtotal = boxItems.reduce((sum, item) => sum + item.price, 0);
  const discountPct = activeTier ? activeTier.discountValue : 0;
  const savingsAmount = (subtotal * discountPct) / 100;
  const finalTotal = subtotal - savingsAmount;
  const progressPct = Math.min(100, Math.round((currentCount / maxItems) * 100));

  const addPreviewItem = (item) => {
    if (boxItems.length >= maxItems) return;
    setBoxItems((prev) => [...prev, item]);
  };

  const removeSlotItem = (slotIdx) => {
    setBoxItems((prev) => prev.filter((_, i) => i !== slotIdx));
  };

  return (
    <s-page heading="Mix & Match Customization">
      <s-link slot="breadcrumb-actions" href="/app/customize">
        Customization
      </s-link>

      <s-button
        slot="secondary-actions"
        variant="secondary"
        onClick={handleResetDefaults}
        disabled={isSaving ? true : undefined}
      >
        Reset to Defaults
      </s-button>

      <SaveBar id="customize-mix-match-widget-savebar" open={isDirty}>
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

          {!isBlockAdded && (
            <s-banner tone="info" heading="Add this offer block to your theme">
              <s-paragraph>
                Add the &ldquo;StackUp Mix &amp; Match Box&rdquo; block in your Theme Editor so customers can see your Build a Box widget on product pages.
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
            <s-grid
              gridTemplateColumns="1fr auto"
              gap="base"
              alignItems="center"
              onClick={() => setExpanded((prev) => ({ ...prev, presets: !prev.presets }))}
              style={{ cursor: "pointer", userSelect: "none" }}
            >
              <s-stack direction="inline" gap="small-200" alignItems="center">
                <s-icon type="theme" size="small" />
                <s-heading size="small">Quick Style Presets</s-heading>
              </s-stack>
              <s-button
                accessibilityLabel="Toggle Presets section"
                variant="tertiary"
                tone="neutral"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((prev) => ({ ...prev, presets: !prev.presets }));
                }}
                icon={expanded.presets ? "chevron-up" : "chevron-down"}
              />
            </s-grid>

            {expanded.presets && (
              <>
                <s-box paddingBlock="small"><s-divider /></s-box>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "8px" }}>
                  {STYLE_PRESETS.map((preset) => {
                    const isActivePreset =
                      styles.cardSurface?.toLowerCase() === preset.styles.cardSurface.toLowerCase() &&
                      styles.buttonBg?.toLowerCase() === preset.styles.buttonBg.toLowerCase();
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
                          padding: "10px 12px",
                          borderRadius: "8px",
                          border: isActivePreset ? "2px solid #008060" : "1px solid #d1d5db",
                          background: isActivePreset ? "#f0fdf4" : "#ffffff",
                          cursor: "pointer",
                          textAlign: "left",
                          fontSize: "13px",
                          fontWeight: isActivePreset ? 600 : 500,
                          color: "#111827",
                        }}
                      >
                        <span>{preset.name}</span>
                        <span style={{ display: "flex", gap: "3px" }}>
                          {preset.swatches.map((hex, idx) => (
                            <span
                              key={idx}
                              style={{
                                width: "12px",
                                height: "12px",
                                borderRadius: "50%",
                                background: hex,
                                border: "1px solid rgba(0,0,0,0.15)",
                              }}
                            />
                          ))}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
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
                <s-heading size="small">Content &amp; Labels</s-heading>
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
                  />

                  <s-text-field
                    label="Subheading / Instruction Copy"
                    value={content.subheading}
                    maxLength={120}
                    onInput={(e) => setContent({ ...content, subheading: e.target.value.slice(0, 120) })}
                    placeholder="Select your favorite items to fill your box"
                  />

                  <s-text-field
                    label="Button Text"
                    value={content.buttonText}
                    maxLength={35}
                    onInput={(e) => setContent({ ...content, buttonText: e.target.value.slice(0, 35) })}
                    placeholder="Add Box to Cart ({current}/{max})"
                    details="Use {current} for selected items and {max} for box capacity."
                  />

                  <s-text-field
                    label="Completed Box Message"
                    value={content.completedMessage}
                    maxLength={120}
                    onInput={(e) => setContent({ ...content, completedMessage: e.target.value.slice(0, 120) })}
                    placeholder="Box complete! Bundle discount applied at checkout."
                  />
                </s-grid>
              </>
            )}
          </s-section>

          {/* 2. CONTAINER & CARDS */}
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
                <s-heading size="small">Container &amp; Cards</s-heading>
              </s-stack>
              <s-button
                accessibilityLabel="Toggle Container section"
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
                      label="Outer Card Background"
                      value={styles.cardSurface}
                      onInput={(e) => setStyles({ ...styles, cardSurface: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, cardSurface: e.target.value })}
                    />

                    <s-color-field
                      label="Item Card Background"
                      value={styles.itemCardBg}
                      onInput={(e) => setStyles({ ...styles, itemCardBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, itemCardBg: e.target.value })}
                    />
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Border Color"
                      value={styles.borderColor}
                      onInput={(e) => setStyles({ ...styles, borderColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, borderColor: e.target.value })}
                    />

                    <s-select
                      label="Card Shadow"
                      value={styles.cardShadow || "soft"}
                      onChange={(e) => setStyles({ ...styles, cardShadow: e.target.value })}
                    >
                      <s-option value="none">None (Flat)</s-option>
                      <s-option value="soft">Soft Shadow</s-option>
                      <s-option value="elevated">Elevated Shadow</s-option>
                    </s-select>
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                    <s-number-field
                      label="Corner Radius (px)"
                      value={String(styles.borderRadius ?? 14)}
                      min={0}
                      max={32}
                      onInput={(e) => setStyles({ ...styles, borderRadius: Number(e.target.value) })}
                    />

                    <s-number-field
                      label="Border Width (px)"
                      value={String(styles.borderWidth ?? 1)}
                      min={0}
                      max={6}
                      onInput={(e) => setStyles({ ...styles, borderWidth: Number(e.target.value) })}
                    />

                    <s-number-field
                      label="Card Padding (px)"
                      value={String(styles.cardPadding ?? 18)}
                      min={8}
                      max={36}
                      onInput={(e) => setStyles({ ...styles, cardPadding: Number(e.target.value) })}
                    />
                  </s-grid>
                </s-grid>
              </>
            )}
          </s-section>

          {/* 3. TYPOGRAPHY & TEXT COLORS */}
          <s-section>
            <s-grid
              gridTemplateColumns="1fr auto"
              gap="base"
              alignItems="center"
              onClick={() => setExpanded((prev) => ({ ...prev, typography: !prev.typography }))}
              style={{ cursor: "pointer", userSelect: "none" }}
            >
              <s-stack direction="inline" gap="small-200" alignItems="center">
                <s-icon type="text" size="small" />
                <s-heading size="small">Typography &amp; Text Colors</s-heading>
              </s-stack>
              <s-button
                accessibilityLabel="Toggle Typography section"
                variant="tertiary"
                tone="neutral"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((prev) => ({ ...prev, typography: !prev.typography }));
                }}
                icon={expanded.typography ? "chevron-up" : "chevron-down"}
              />
            </s-grid>

            {expanded.typography && (
              <>
                <s-box paddingBlock="small"><s-divider /></s-box>
                <s-grid gap="base">
                  <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                    <s-color-field
                      label="Heading Color"
                      value={styles.headingColor}
                      onInput={(e) => setStyles({ ...styles, headingColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, headingColor: e.target.value })}
                    />

                    <s-number-field
                      label="Heading Size (px)"
                      value={String(styles.headingSize ?? 17)}
                      min={12}
                      max={28}
                      onInput={(e) => setStyles({ ...styles, headingSize: Number(e.target.value) })}
                    />

                    <s-select
                      label="Heading Weight"
                      value={String(styles.headingWeight || "700")}
                      onChange={(e) => setStyles({ ...styles, headingWeight: e.target.value })}
                    >
                      <s-option value="500">Medium (500)</s-option>
                      <s-option value="600">Semibold (600)</s-option>
                      <s-option value="700">Bold (700)</s-option>
                      <s-option value="800">Extra Bold (800)</s-option>
                    </s-select>
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Primary Text Color"
                      value={styles.primaryText}
                      onInput={(e) => setStyles({ ...styles, primaryText: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, primaryText: e.target.value })}
                    />

                    <s-color-field
                      label="Subheading &amp; Muted Text"
                      value={styles.mutedText}
                      onInput={(e) => setStyles({ ...styles, mutedText: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, mutedText: e.target.value })}
                    />
                  </s-grid>

                  <s-color-field
                    label="Price Color"
                    value={styles.priceColor}
                    onInput={(e) => setStyles({ ...styles, priceColor: e.target.value })}
                    onChange={(e) => setStyles({ ...styles, priceColor: e.target.value })}
                  />
                </s-grid>
              </>
            )}
          </s-section>

          {/* 4. PRODUCT IMAGES */}
          <s-section>
            <s-grid
              gridTemplateColumns="1fr auto"
              gap="base"
              alignItems="center"
              onClick={() => setExpanded((prev) => ({ ...prev, images: !prev.images }))}
              style={{ cursor: "pointer", userSelect: "none" }}
            >
              <s-stack direction="inline" gap="small-200" alignItems="center">
                <s-icon type="image" size="small" />
                <s-heading size="small">Product Images</s-heading>
              </s-stack>
              <s-button
                accessibilityLabel="Toggle Images section"
                variant="tertiary"
                tone="neutral"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((prev) => ({ ...prev, images: !prev.images }));
                }}
                icon={expanded.images ? "chevron-up" : "chevron-down"}
              />
            </s-grid>

            {expanded.images && (
              <>
                <s-box paddingBlock="small"><s-divider /></s-box>
                <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                  <s-number-field
                    label="Thumbnail Size (px)"
                    value={String(styles.imageSize ?? 48)}
                    min={36}
                    max={80}
                    onInput={(e) => setStyles({ ...styles, imageSize: Number(e.target.value) })}
                  />

                  <s-number-field
                    label="Image Radius (px)"
                    value={String(styles.imageRadius ?? 8)}
                    min={0}
                    max={24}
                    onInput={(e) => setStyles({ ...styles, imageRadius: Number(e.target.value) })}
                  />
                </s-grid>
              </>
            )}
          </s-section>

          {/* 5. SLOTS, BADGES & PROGRESS BAR */}
          <s-section>
            <s-grid
              gridTemplateColumns="1fr auto"
              gap="base"
              alignItems="center"
              onClick={() => setExpanded((prev) => ({ ...prev, slotsAndProgress: !prev.slotsAndProgress }))}
              style={{ cursor: "pointer", userSelect: "none" }}
            >
              <s-stack direction="inline" gap="small-200" alignItems="center">
                <s-icon type="discount" size="small" />
                <s-heading size="small">Slots, Tiers &amp; Progress Bar</s-heading>
              </s-stack>
              <s-button
                accessibilityLabel="Toggle Slots and Progress section"
                variant="tertiary"
                tone="neutral"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((prev) => ({ ...prev, slotsAndProgress: !prev.slotsAndProgress }));
                }}
                icon={expanded.slotsAndProgress ? "chevron-up" : "chevron-down"}
              />
            </s-grid>

            {expanded.slotsAndProgress && (
              <>
                <s-box paddingBlock="small"><s-divider /></s-box>
                <s-grid gap="base">
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Tier Pill Background"
                      value={styles.badgeBg}
                      onInput={(e) => setStyles({ ...styles, badgeBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, badgeBg: e.target.value })}
                    />

                    <s-color-field
                      label="Tier Pill Text Color"
                      value={styles.badgeTextColor}
                      onInput={(e) => setStyles({ ...styles, badgeTextColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, badgeTextColor: e.target.value })}
                    />
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Slot Background"
                      value={styles.slotBg}
                      onInput={(e) => setStyles({ ...styles, slotBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, slotBg: e.target.value })}
                    />

                    <s-color-field
                      label="Slot Border Color"
                      value={styles.slotBorderColor}
                      onInput={(e) => setStyles({ ...styles, slotBorderColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, slotBorderColor: e.target.value })}
                    />
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Progress Bar Fill"
                      value={styles.progressColor}
                      onInput={(e) => setStyles({ ...styles, progressColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, progressColor: e.target.value })}
                    />

                    <s-color-field
                      label="Progress Track Background"
                      value={styles.progressTrackColor}
                      onInput={(e) => setStyles({ ...styles, progressTrackColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, progressTrackColor: e.target.value })}
                    />
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Savings Banner Background"
                      value={styles.savingsBg}
                      onInput={(e) => setStyles({ ...styles, savingsBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, savingsBg: e.target.value })}
                    />

                    <s-color-field
                      label="Savings Banner Text"
                      value={styles.savingsTextColor}
                      onInput={(e) => setStyles({ ...styles, savingsTextColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, savingsTextColor: e.target.value })}
                    />
                  </s-grid>
                </s-grid>
              </>
            )}
          </s-section>

          {/* 6. BUTTON STYLING */}
          <s-section>
            <s-grid
              gridTemplateColumns="1fr auto"
              gap="base"
              alignItems="center"
              onClick={() => setExpanded((prev) => ({ ...prev, buttons: !prev.buttons }))}
              style={{ cursor: "pointer", userSelect: "none" }}
            >
              <s-stack direction="inline" gap="small-200" alignItems="center">
                <s-icon type="button" size="small" />
                <s-heading size="small">Button Styling</s-heading>
              </s-stack>
              <s-button
                accessibilityLabel="Toggle Buttons section"
                variant="tertiary"
                tone="neutral"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((prev) => ({ ...prev, buttons: !prev.buttons }));
                }}
                icon={expanded.buttons ? "chevron-up" : "chevron-down"}
              />
            </s-grid>

            {expanded.buttons && (
              <>
                <s-box paddingBlock="small"><s-divider /></s-box>
                <s-grid gap="base">
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Button Background"
                      value={styles.buttonBg}
                      onInput={(e) => setStyles({ ...styles, buttonBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, buttonBg: e.target.value })}
                    />

                    <s-color-field
                      label="Button Text Color"
                      value={styles.buttonTextColor}
                      onInput={(e) => setStyles({ ...styles, buttonTextColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, buttonTextColor: e.target.value })}
                    />
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-number-field
                      label="Button Radius (px)"
                      value={String(styles.buttonRadius ?? 10)}
                      min={0}
                      max={30}
                      onInput={(e) => setStyles({ ...styles, buttonRadius: Number(e.target.value) })}
                    />

                    <s-select
                      label="Button Size"
                      value={styles.buttonSize || "medium"}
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

          {/* 7. DISPLAY SETTINGS */}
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
                      label="Catalog Layout"
                      value={display.layout || "grid"}
                      onChange={(e) => setDisplay({ ...display, layout: e.target.value })}
                    >
                      <s-option value="grid">2-Column Catalog Grid</s-option>
                      <s-option value="list">Vertical List (Stacked)</s-option>
                    </s-select>
                  </s-grid>

                  <s-checkbox
                    label="Show widget title / heading"
                    checked={Boolean(display.showWidgetTitle !== false)}
                    onChange={(e) => setDisplay({ ...display, showWidgetTitle: e.target.checked })}
                  />

                  <s-checkbox
                    label="Show subheading / instructional copy"
                    checked={Boolean(display.showSubheading !== false)}
                    onChange={(e) => setDisplay({ ...display, showSubheading: e.target.checked })}
                  />

                  <s-checkbox
                    label="Show divider line next to heading"
                    checked={Boolean(display.showDivider)}
                    onChange={(e) => setDisplay({ ...display, showDivider: e.target.checked })}
                  />

                  <s-checkbox
                    label="Show tier discount pills bar"
                    checked={Boolean(display.showTierPills !== false)}
                    onChange={(e) => setDisplay({ ...display, showTierPills: e.target.checked })}
                  />

                  <s-checkbox
                    label="Show bundle milestone progress bar"
                    checked={Boolean(display.showProgressBar !== false)}
                    onChange={(e) => setDisplay({ ...display, showProgressBar: e.target.checked })}
                  />

                  <s-checkbox
                    label="Show slot number indicators (1, 2, 3...)"
                    checked={Boolean(display.showSlotNumbers !== false)}
                    onChange={(e) => setDisplay({ ...display, showSlotNumbers: e.target.checked })}
                  />

                  <s-checkbox
                    label="Show product thumbnails in catalog &amp; slots"
                    checked={Boolean(display.showItemThumbnails !== false)}
                    onChange={(e) => setDisplay({ ...display, showItemThumbnails: e.target.checked })}
                  />

                  <s-checkbox
                    label="Show dynamic bundle savings summary pill"
                    checked={Boolean(display.showSavingsPill !== false)}
                    onChange={(e) => setDisplay({ ...display, showSavingsPill: e.target.checked })}
                  />

                  <s-checkbox
                    label="Show bag icon on Add to Cart button"
                    checked={Boolean(display.showButtonIcon !== false)}
                    onChange={(e) => setDisplay({ ...display, showButtonIcon: e.target.checked })}
                  />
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
                  maxWidth: "240px",
                  margin: "0 auto",
                }}
              >
                store.myshopify.com/products/custom-box
              </div>
            </div>

            {/* Mock Product Page Container */}
            <div style={{ padding: "20px", background: "#fafafa" }}>
              {/* Dummy Product Header Placeholder */}
              <div style={{ display: "flex", gap: "16px", marginBottom: "20px" }}>
                <div
                  style={{
                    width: "72px",
                    height: "72px",
                    background: "#e5e7eb",
                    borderRadius: "8px",
                    flexShrink: 0,
                  }}
                />
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "6px", justifyContent: "center" }}>
                  <div style={{ height: "14px", width: "70%", background: "#e5e7eb", borderRadius: "4px" }} />
                  <div style={{ height: "10px", width: "40%", background: "#f3f4f6", borderRadius: "4px" }} />
                  <div style={{ height: "12px", width: "25%", background: "#e5e7eb", borderRadius: "4px", marginTop: "4px" }} />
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
                {/* Heading & Subheading */}
                {(display.showWidgetTitle || display.showSubheading || display.showDivider) && (
                  <div style={{ marginBottom: "14px" }}>
                    {(display.showWidgetTitle || display.showDivider) && (
                      <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: display.showSubheading ? "4px" : "0" }}>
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
                            {(content.heading || "{widgettitle}").replace(/{widgettitle}/gi, "Build Your Custom Box")}
                          </div>
                        )}
                        {display.showDivider && (
                          <div style={{ flex: 1, height: "1px", background: styles.borderColor }} />
                        )}
                      </div>
                    )}
                    {display.showSubheading && (
                      <div style={{ fontSize: "13px", color: styles.mutedText, minWidth: 0, overflowWrap: "anywhere", wordBreak: "break-word" }}>
                        {content.subheading || "Select your favorite items to fill your box"}
                      </div>
                    )}
                  </div>
                )}

                {/* Tier Discount Pills */}
                {display.showTierPills && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "12px" }}>
                    {SAMPLE_TIERS.map((tier) => {
                      const unlocked = currentCount >= tier.items;
                      return (
                        <span
                          key={tier.items}
                          style={{
                            fontSize: "11px",
                            fontWeight: 700,
                            padding: "4px 10px",
                            borderRadius: "999px",
                            background: unlocked ? styles.progressColor : styles.badgeBg,
                            color: unlocked ? "#ffffff" : styles.badgeTextColor,
                            transition: "all 0.15s ease",
                          }}
                        >
                          {tier.label}
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Milestone Progress Bar */}
                {display.showProgressBar && (
                  <div style={{ marginBottom: "14px" }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: "11.5px",
                        fontWeight: 600,
                        color: display.showOuterBox ? styles.mutedText : "#64748b",
                        marginBottom: "6px",
                      }}
                    >
                      <span>
                        {currentCount >= 3
                          ? content.completedMessage || "Box complete!"
                          : `Add ${3 - currentCount} more item(s) to unlock ${SAMPLE_TIERS[0].discountValue}% OFF`}
                      </span>
                      <span>
                        {currentCount}/{maxItems}
                      </span>
                    </div>
                    <div
                      style={{
                        width: "100%",
                        height: "8px",
                        borderRadius: "999px",
                        background: styles.progressTrackColor,
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          width: `${progressPct}%`,
                          height: "100%",
                          borderRadius: "999px",
                          background: styles.progressColor,
                          transition: "width 0.2s ease",
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Box Slots */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
                    gap: "8px",
                    marginBottom: "14px",
                  }}
                >
                  {Array.from({ length: maxItems }).map((_, idx) => {
                    const filledItem = boxItems[idx];
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={!filledItem}
                        onClick={() => filledItem && removeSlotItem(idx)}
                        title={filledItem ? "Click to remove" : "Empty slot"}
                        style={{
                          position: "relative",
                          width: "100%",
                          aspectRatio: "1 / 1",
                          borderRadius: `${Math.max(6, (styles.borderRadius || 14) - 4)}px`,
                          background: styles.slotBg,
                          border: filledItem
                            ? `1.5px solid ${styles.progressColor}`
                            : `1.5px dashed ${styles.slotBorderColor}`,
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: "4px",
                          cursor: filledItem ? "pointer" : "default",
                          overflow: "hidden",
                        }}
                      >
                        {display.showSlotNumbers && (
                          <span
                            style={{
                              position: "absolute",
                              top: "3px",
                              left: "5px",
                              fontSize: "9px",
                              fontWeight: 700,
                              color: styles.mutedText,
                            }}
                          >
                            {idx + 1}
                          </span>
                        )}
                        {filledItem ? (
                          display.showItemThumbnails ? (
                            <img
                              src={filledItem.image}
                              alt={filledItem.title}
                              style={{
                                width: "100%",
                                height: "100%",
                                objectFit: "cover",
                                borderRadius: `${Math.max(4, (styles.imageRadius || 8) - 2)}px`,
                              }}
                            />
                          ) : (
                            <span
                              style={{
                                fontSize: "10px",
                                fontWeight: 600,
                                color: styles.primaryText,
                                textAlign: "center",
                                lineHeight: 1.2,
                              }}
                            >
                              {filledItem.title.split(" ")[0]}
                            </span>
                          )
                        ) : (
                          <span style={{ fontSize: "9px", color: styles.mutedText, textAlign: "center", lineHeight: 1.15 }}>
                            {idx < 3 ? "Req" : ""}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Product Catalog Grid / List */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: isGridLayout ? "repeat(2, minmax(0, 1fr))" : "1fr",
                    gap: "10px",
                    marginBottom: "14px",
                  }}
                >
                  {SAMPLE_CATALOG.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        padding: "10px",
                        borderRadius: `${Math.max(6, (styles.borderRadius || 14) - 4)}px`,
                        background: styles.itemCardBg,
                        border: `1px solid ${styles.borderColor}`,
                      }}
                    >
                      {display.showItemThumbnails && (
                        <img
                          src={item.image}
                          alt={item.title}
                          style={{
                            width: `${styles.imageSize}px`,
                            height: `${styles.imageSize}px`,
                            borderRadius: `${styles.imageRadius}px`,
                            objectFit: "cover",
                            flexShrink: 0,
                            border: `1px solid ${styles.borderColor}`,
                          }}
                        />
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: "12.5px",
                            fontWeight: 600,
                            color: styles.primaryText,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {item.title}
                        </div>
                        <div style={{ fontSize: "12px", fontWeight: 700, color: styles.priceColor, marginTop: "2px" }}>
                          {formatPreviewMoney(item.price, shopCurrency)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => addPreviewItem(item)}
                        disabled={currentCount >= maxItems}
                        style={{
                          padding: "5px 10px",
                          borderRadius: `${Math.max(4, (styles.buttonRadius || 10) - 4)}px`,
                          border: "none",
                          background: styles.buttonBg,
                          color: styles.buttonTextColor,
                          fontSize: "11px",
                          fontWeight: 700,
                          cursor: currentCount >= maxItems ? "not-allowed" : "pointer",
                          opacity: currentCount >= maxItems ? 0.5 : 1,
                          flexShrink: 0,
                        }}
                      >
                        + Add
                      </button>
                    </div>
                  ))}
                </div>

                {/* Savings Summary Pill */}
                {display.showSavingsPill && savingsAmount > 0 && (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      background: styles.savingsBg,
                      color: styles.savingsTextColor,
                      fontSize: "12.5px",
                      fontWeight: 700,
                      marginBottom: "12px",
                    }}
                  >
                    <span>
                      Total: {formatPreviewMoney(finalTotal, shopCurrency)}
                    </span>
                    <span>
                      Save {formatPreviewMoney(savingsAmount, shopCurrency)} ({discountPct}% OFF)
                    </span>
                  </div>
                )}

                {/* Add Box to Cart Button */}
                <button
                  type="button"
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "8px",
                    background: styles.buttonBg,
                    color: styles.buttonTextColor,
                    border: "none",
                    borderRadius: `${styles.buttonRadius}px`,
                    padding: previewButtonPadding,
                    fontSize: previewButtonFontSize,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {display.showButtonIcon !== false && (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                      <line x1="3" y1="6" x2="21" y2="6" />
                      <path d="M16 10a4 4 0 0 1-8 0" />
                    </svg>
                  )}
                  <span>
                    {(content.buttonText || "Add Box to Cart ({current}/{max})")
                      .replace(/{current}/gi, String(currentCount))
                      .replace(/{max}/gi, String(maxItems))}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </s-page>
  );
}
