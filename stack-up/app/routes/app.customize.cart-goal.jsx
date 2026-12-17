import { useState, useEffect, useMemo } from "react";
import { useLoaderData, useActionData, useSubmit, useNavigation } from "react-router";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { checkAllThemeBlocksStatus } from "../utils/themeBlockStatus.server";
import { syncAppStatusMetafield } from "../utils/appStatus.server";
import { syncAllActiveCartGoalOffersToShopMetafield } from "../utils/cartGoalMetafields.server";

const DEFAULT_SETTINGS = {
  content: {
    heading: "{widgettitle}",
    initialMessage: "Add {{remaining}} more to unlock {{next_tier}}!",
    progressMessage: "{{current_tier}} unlocked! Add {{remaining}} for {{next_tier}}!",
    completedMessage: "Congratulations! You unlocked maximum savings + Free Shipping!",
  },
  styles: {
    cardSurface: "#ffffff",
    borderColor: "#e2e8f0",
    borderWidth: 1,
    borderRadius: 12,
    cardPadding: 16,
    cardShadow: "soft",
    barColor: "#0f172a",
    trackColor: "#e2e8f0",
    achievedColor: "#10b981",
    barHeight: 8,
    dotSize: 22,
    headingColor: "#0f172a",
    headingSize: 15,
    headingWeight: "700",
    textColor: "#0f172a",
    messageSize: 13,
    milestoneTextColor: "#64748b",
  },
  display: {
    showOuterBox: true,
    textAlign: "center",
    showWidgetTitle: true,
    showInCartDrawer: true,
    showOnCartPage: true,
    showMilestoneIcons: true,
    showMilestoneLabels: true,
    showMilestoneAmounts: true,
    showCelebrationEmojis: true,
    customDrawerSelector: "",
  },
};

const STYLE_PRESETS = [
  {
    id: "clean-minimal",
    name: "Clean Minimal",
    swatches: ["#ffffff", "#0f172a", "#10b981"],
    styles: {
      cardSurface: "#ffffff",
      borderColor: "#e2e8f0",
      borderWidth: 1,
      borderRadius: 12,
      cardPadding: 16,
      cardShadow: "soft",
      barColor: "#0f172a",
      trackColor: "#e2e8f0",
      achievedColor: "#10b981",
      headingColor: "#0f172a",
      textColor: "#0f172a",
      milestoneTextColor: "#64748b",
    },
  },
  {
    id: "shopify-emerald",
    name: "Shopify Emerald",
    swatches: ["#ffffff", "#059669", "#064e3b"],
    styles: {
      cardSurface: "#ffffff",
      borderColor: "#d1fae5",
      borderWidth: 1,
      borderRadius: 12,
      cardPadding: 16,
      cardShadow: "soft",
      barColor: "#059669",
      trackColor: "#e2e8f0",
      achievedColor: "#059669",
      headingColor: "#064e3b",
      textColor: "#0f172a",
      milestoneTextColor: "#475569",
    },
  },
  {
    id: "modern-indigo",
    name: "Modern Indigo",
    swatches: ["#ffffff", "#4f46e5", "#1e1b4b"],
    styles: {
      cardSurface: "#ffffff",
      borderColor: "#e0e7ff",
      borderWidth: 1,
      borderRadius: 12,
      cardPadding: 16,
      cardShadow: "soft",
      barColor: "#4f46e5",
      trackColor: "#e0e7ff",
      achievedColor: "#10b981",
      headingColor: "#1e1b4b",
      textColor: "#1e293b",
      milestoneTextColor: "#64748b",
    },
  },
  {
    id: "warm-ivory",
    name: "Warm Ivory",
    swatches: ["#fefcf8", "#b45309", "#292524"],
    styles: {
      cardSurface: "#fefcf8",
      borderColor: "#e7e0d3",
      borderWidth: 1,
      borderRadius: 12,
      cardPadding: 16,
      cardShadow: "soft",
      barColor: "#b45309",
      trackColor: "#e7e0d3",
      achievedColor: "#059669",
      headingColor: "#292524",
      textColor: "#292524",
      milestoneTextColor: "#78716c",
    },
  },
  {
    id: "dark-obsidian",
    name: "Dark Obsidian",
    swatches: ["#0f172a", "#1e293b", "#10b981"],
    styles: {
      cardSurface: "#0f172a",
      borderColor: "#334155",
      borderWidth: 1,
      borderRadius: 12,
      cardPadding: 16,
      cardShadow: "elevated",
      barColor: "#10b981",
      trackColor: "#334155",
      achievedColor: "#10b981",
      headingColor: "#f8fafc",
      textColor: "#f8fafc",
      milestoneTextColor: "#94a3b8",
    },
  },
  {
    id: "midnight-carbon",
    name: "Midnight Carbon",
    swatches: ["#111827", "#1f2937", "#38bdf8"],
    styles: {
      cardSurface: "#111827",
      borderColor: "#374151",
      borderWidth: 1,
      borderRadius: 12,
      cardPadding: 16,
      cardShadow: "elevated",
      barColor: "#38bdf8",
      trackColor: "#374151",
      achievedColor: "#22c55e",
      headingColor: "#f9fafb",
      textColor: "#f9fafb",
      milestoneTextColor: "#9ca3af",
    },
  },
];

function isLightHex(hex) {
  const clean = (hex || "").replace("#", "").slice(0, 6);
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b >= 150;
}

function normalizeSettings(raw) {
  return {
    content: {
      ...DEFAULT_SETTINGS.content,
      ...(raw?.content || {}),
    },
    styles: {
      ...DEFAULT_SETTINGS.styles,
      ...(raw?.styles || {}),
      borderWidth: Number(raw?.styles?.borderWidth ?? DEFAULT_SETTINGS.styles.borderWidth),
      borderRadius: Number(raw?.styles?.borderRadius ?? DEFAULT_SETTINGS.styles.borderRadius),
      cardPadding: Number(raw?.styles?.cardPadding ?? DEFAULT_SETTINGS.styles.cardPadding),
      barHeight: Number(raw?.styles?.barHeight ?? DEFAULT_SETTINGS.styles.barHeight),
      dotSize: Number(raw?.styles?.dotSize ?? DEFAULT_SETTINGS.styles.dotSize),
      headingSize: Number(raw?.styles?.headingSize ?? DEFAULT_SETTINGS.styles.headingSize),
      messageSize: Number(raw?.styles?.messageSize ?? DEFAULT_SETTINGS.styles.messageSize),
    },
    display: {
      ...DEFAULT_SETTINGS.display,
      ...(raw?.display || {}),
      customDrawerSelector: raw?.display?.customDrawerSelector || "",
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
  let shopCurrency = "USD";

  try {
    const response = await admin.graphql(
      `#graphql
      query GetCartGoalWidgetSettingsAndTheme {
        shop {
          id
          currencyCode
          metafield(namespace: "stack_up", key: "cart_goal_widget_settings") {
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
        console.warn("Failed to parse cart_goal_widget_settings:", e);
      }
    }
    const themeNode = json.data?.themes?.nodes?.[0];
    activeThemeId = themeNode?.id?.split("/").pop() || null;
  } catch (err) {
    console.warn("Error fetching cart goal widget settings:", err);
  }

  const themeEditorUrl = activeThemeId
    ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps${clientId ? `&activateAppId=${encodeURIComponent(`${clientId}/cart-goal-bar`)}` : ""
    }`
    : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  const [themeBlocksStatus, appStatusResult] = await Promise.all([
    checkAllThemeBlocksStatus(admin, session.shop).catch(() => null),
    syncAppStatusMetafield(admin).catch(() => null),
  ]);
  const isBlockAdded = Boolean(themeBlocksStatus?.cartGoal?.isBlockAdded);
  const blockDeepLinkUrl = themeBlocksStatus?.cartGoal?.deepLinkUrl || "";
  const isAppEmbedEnabled = Boolean(appStatusResult?.isAppEmbedEnabled);
  const appEmbedUrl =
    activeThemeId && clientId
      ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps&activateAppId=${encodeURIComponent(`${clientId}/app-embed`)}`
      : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  return {
    settings: normalizeSettings(savedSettings),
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
      mutation SaveCartGoalWidgetSettings($metafields: [MetafieldsSetInput!]!) {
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
              key: "cart_goal_widget_settings",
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

    // Immediately re-sync active Cart Goal offers with newly saved custom styling
    try {
      await syncAllActiveCartGoalOffersToShopMetafield(admin);
    } catch (syncErr) {
      console.warn("[CartGoalCustomize] Non-fatal sync warning:", syncErr);
    }

    return { success: true };
  } catch (err) {
    console.error("Error saving cart goal widget settings:", err);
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

const SAMPLE_TIERS = [
  { minAmount: 50, label: "10% OFF", icon: "%" },
  { minAmount: 100, label: "Free Shipping", icon: "🚚" },
  { minAmount: 150, label: "Free Gift", icon: "🎁" },
];

export default function CartGoalCustomize() {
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

  const baseline = useMemo(() => normalizeSettings(initialSettings), [initialSettings]);

  const [content, setContent] = useState(baseline.content);
  const [styles, setStyles] = useState(baseline.styles);
  const [display, setDisplay] = useState(baseline.display);

  useEffect(() => {
    setContent(baseline.content);
    setStyles(baseline.styles);
    setDisplay(baseline.display);
  }, [baseline]);

  // Interactive preview controls
  const [simulatedSubtotal, setSimulatedSubtotal] = useState(65);

  const [expanded, setExpanded] = useState({
    presets: true,
    content: true,
    styles: false,
    progressBar: false,
    typography: false,
    display: false,
  });

  const isDirty = useMemo(() => {
    return (
      JSON.stringify(content) !== JSON.stringify(baseline.content) ||
      JSON.stringify(styles) !== JSON.stringify(baseline.styles) ||
      JSON.stringify(display) !== JSON.stringify(baseline.display)
    );
  }, [content, styles, display, baseline]);

  const handleDiscard = () => {
    setContent(baseline.content);
    setStyles(baseline.styles);
    setDisplay(baseline.display);
    shopify.saveBar?.hide("customize-cart-goal-widget-savebar");
  };

  const handleApplyPreset = (preset) => {
    setStyles((prev) => {
      const next = { ...prev, ...preset.styles };
      if (!display.showOuterBox) {
        if (isLightHex(next.headingColor)) next.headingColor = "#0f172a";
        if (isLightHex(next.textColor)) next.textColor = "#0f172a";
        if (isLightHex(next.milestoneTextColor)) next.milestoneTextColor = "#64748b";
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
      shopify.toast.show("Cart Goal widget customizations saved!");
      shopify.saveBar?.hide("customize-cart-goal-widget-savebar");
    } else if (actionData?.error) {
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  // Preview derived calculations
  const maxGoal = SAMPLE_TIERS[SAMPLE_TIERS.length - 1].minAmount;
  const progressPct = Math.min(100, Math.round((simulatedSubtotal / maxGoal) * 100));
  const unlockedTiers = SAMPLE_TIERS.filter((t) => simulatedSubtotal >= t.minAmount);
  const currentTier = unlockedTiers[unlockedTiers.length - 1] || null;
  const nextTier = SAMPLE_TIERS.find((t) => simulatedSubtotal < t.minAmount) || null;
  const remainingAmt = nextTier ? Math.max(0, nextTier.minAmount - simulatedSubtotal) : 0;

  let statusMessage = content.initialMessage;
  if (!nextTier) {
    statusMessage = content.completedMessage;
  } else if (currentTier) {
    statusMessage = content.progressMessage
      .replace(/\{\{current_tier\}\}/gi, currentTier.label)
      .replace(/\{\{next_tier\}\}/gi, nextTier.label)
      .replace(/\{\{remaining\}\}/gi, formatPreviewMoney(remainingAmt, shopCurrency));
  } else {
    statusMessage = content.initialMessage
      .replace(/\{\{next_tier\}\}/gi, nextTier.label)
      .replace(/\{\{remaining\}\}/gi, formatPreviewMoney(remainingAmt, shopCurrency));
  }
  if (!display.showCelebrationEmojis) {
    statusMessage = statusMessage.replace(/[\u{1F300}-\u{1FAFF}]/gu, "").trim();
  }

  const previewShadow =
    styles.cardShadow === "none"
      ? "none"
      : styles.cardShadow === "elevated"
        ? "0 12px 28px -4px rgba(0,0,0,0.14), 0 4px 10px -2px rgba(0,0,0,0.06)"
        : "0 4px 20px -2px rgba(0,0,0,0.06), 0 2px 6px -1px rgba(0,0,0,0.03)";

  return (
    <s-page heading="Cart Goal Customization">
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

      <SaveBar id="customize-cart-goal-widget-savebar" open={isDirty}>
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
                Add the &ldquo;Cart Goal Progress Bar&rdquo; block in your Theme Editor so customers can see your Cart Goal progress bar on the cart page.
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
                      styles.barColor?.toLowerCase() === preset.styles.barColor.toLowerCase();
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
                <s-heading size="small">Content &amp; Messages</s-heading>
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
                    label="Initial Message (0% progress)"
                    value={content.initialMessage}
                    maxLength={120}
                    onInput={(e) => setContent({ ...content, initialMessage: e.target.value.slice(0, 120) })}
                    placeholder="Add {{remaining}} more to unlock {{next_tier}}!"
                    details="Placeholders: {{remaining}} (amount left) and {{next_tier}} (reward name)."
                  />

                  <s-text-field
                    label="Progress Message (Tier unlocked)"
                    value={content.progressMessage}
                    maxLength={120}
                    onInput={(e) => setContent({ ...content, progressMessage: e.target.value.slice(0, 120) })}
                    placeholder="{{current_tier}} unlocked! Add {{remaining}} for {{next_tier}}!"
                    details="Placeholders: {{current_tier}}, {{remaining}}, and {{next_tier}}."
                  />

                  <s-text-field
                    label="Goal Completed Message"
                    value={content.completedMessage}
                    maxLength={120}
                    onInput={(e) => setContent({ ...content, completedMessage: e.target.value.slice(0, 120) })}
                    placeholder="Congratulations! You unlocked maximum savings + Free Shipping!"
                    details="Displayed when customers reach the highest milestone threshold."
                  />
                </s-grid>
              </>
            )}
          </s-section>

          {/* 2. CONTAINER & SURFACE */}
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
                <s-heading size="small">Container &amp; Surface</s-heading>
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
                      label="Card Background"
                      value={styles.cardSurface}
                      onInput={(e) => setStyles({ ...styles, cardSurface: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, cardSurface: e.target.value })}
                    />

                    <s-color-field
                      label="Border Color"
                      value={styles.borderColor}
                      onInput={(e) => setStyles({ ...styles, borderColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, borderColor: e.target.value })}
                    />
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-select
                      label="Card Shadow"
                      value={styles.cardShadow || "soft"}
                      onChange={(e) => setStyles({ ...styles, cardShadow: e.target.value })}
                    >
                      <s-option value="none">None (Flat)</s-option>
                      <s-option value="soft">Soft Shadow</s-option>
                      <s-option value="elevated">Elevated Shadow</s-option>
                    </s-select>

                    <s-number-field
                      label="Card Padding (px)"
                      value={String(styles.cardPadding ?? 16)}
                      min={8}
                      max={32}
                      onInput={(e) => setStyles({ ...styles, cardPadding: Number(e.target.value) || 8 })}
                    />
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-number-field
                      label="Corner Radius (px)"
                      value={String(styles.borderRadius ?? 12)}
                      min={0}
                      max={32}
                      onInput={(e) => setStyles({ ...styles, borderRadius: Number(e.target.value) || 0 })}
                    />

                    <s-number-field
                      label="Border Width (px)"
                      value={String(styles.borderWidth ?? 1)}
                      min={0}
                      max={6}
                      onInput={(e) => setStyles({ ...styles, borderWidth: Number(e.target.value) || 0 })}
                    />
                  </s-grid>
                </s-grid>
              </>
            )}
          </s-section>

          {/* 3. PROGRESS BAR & MILESTONES */}
          <s-section>
            <s-grid
              gridTemplateColumns="1fr auto"
              gap="base"
              alignItems="center"
              onClick={() => setExpanded((prev) => ({ ...prev, progressBar: !prev.progressBar }))}
              style={{ cursor: "pointer", userSelect: "none" }}
            >
              <s-stack direction="inline" gap="small-200" alignItems="center">
                <s-icon type="chart-vertical" size="small" />
                <s-heading size="small">Progress Bar &amp; Milestones</s-heading>
              </s-stack>
              <s-button
                accessibilityLabel="Toggle Progress Bar section"
                variant="tertiary"
                tone="neutral"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((prev) => ({ ...prev, progressBar: !prev.progressBar }));
                }}
                icon={expanded.progressBar ? "chevron-up" : "chevron-down"}
              />
            </s-grid>

            {expanded.progressBar && (
              <>
                <s-box paddingBlock="small"><s-divider /></s-box>
                <s-grid gap="base">
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Bar Fill Color"
                      value={styles.barColor}
                      onInput={(e) => setStyles({ ...styles, barColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, barColor: e.target.value })}
                    />

                    <s-color-field
                      label="Track Background"
                      value={styles.trackColor}
                      onInput={(e) => setStyles({ ...styles, trackColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, trackColor: e.target.value })}
                    />
                  </s-grid>

                  <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                    <s-color-field
                      label="Achieved Color"
                      value={styles.achievedColor}
                      onInput={(e) => setStyles({ ...styles, achievedColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, achievedColor: e.target.value })}
                    />

                    <s-number-field
                      label="Bar Height (px)"
                      value={String(styles.barHeight ?? 8)}
                      min={4}
                      max={20}
                      onInput={(e) => setStyles({ ...styles, barHeight: Number(e.target.value) || 8 })}
                    />

                    <s-number-field
                      label="Milestone Dot (px)"
                      value={String(styles.dotSize ?? 22)}
                      min={16}
                      max={32}
                      onInput={(e) => setStyles({ ...styles, dotSize: Number(e.target.value) || 22 })}
                    />
                  </s-grid>
                </s-grid>
              </>
            )}
          </s-section>

          {/* 4. TYPOGRAPHY & TEXT COLORS */}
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
                      value={String(styles.headingSize ?? 15)}
                      min={12}
                      max={24}
                      onInput={(e) => setStyles({ ...styles, headingSize: Number(e.target.value) || 15 })}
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

                  <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                    <s-color-field
                      label="Message Color"
                      value={styles.textColor}
                      onInput={(e) => setStyles({ ...styles, textColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, textColor: e.target.value })}
                    />

                    <s-number-field
                      label="Message Size (px)"
                      value={String(styles.messageSize ?? 13)}
                      min={11}
                      max={18}
                      onInput={(e) => setStyles({ ...styles, messageSize: Number(e.target.value) || 13 })}
                    />

                    <s-color-field
                      label="Milestone Label Color"
                      value={styles.milestoneTextColor}
                      onInput={(e) => setStyles({ ...styles, milestoneTextColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, milestoneTextColor: e.target.value })}
                    />
                  </s-grid>
                </s-grid>
              </>
            )}
          </s-section>

          {/* 5. DISPLAY & PLACEMENT SETTINGS */}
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
                <s-heading size="small">Display &amp; Placement</s-heading>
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
                        if (!boxed) {
                          setStyles((prev) => ({
                            ...prev,
                            headingColor: isLightHex(prev.headingColor) ? "#0f172a" : prev.headingColor,
                            textColor: isLightHex(prev.textColor) ? "#0f172a" : prev.textColor,
                            milestoneTextColor: isLightHex(prev.milestoneTextColor) ? "#64748b" : prev.milestoneTextColor,
                          }));
                        } else if (!isLightHex(styles.cardSurface)) {
                          setStyles((prev) => ({
                            ...prev,
                            headingColor: !isLightHex(prev.headingColor) ? "#f8fafc" : prev.headingColor,
                            textColor: !isLightHex(prev.textColor) ? "#f8fafc" : prev.textColor,
                            milestoneTextColor: !isLightHex(prev.milestoneTextColor) ? "#94a3b8" : prev.milestoneTextColor,
                          }));
                        }
                      }}
                    >
                      <s-option value="boxed">With Box (Card Container)</s-option>
                      <s-option value="plain">Without Box (Transparent)</s-option>
                    </s-select>

                    <s-select
                      label="Heading & Message Alignment"
                      value={display.textAlign || "center"}
                      onChange={(e) => setDisplay({ ...display, textAlign: e.target.value })}
                    >
                      <s-option value="left">Left</s-option>
                      <s-option value="center">Center</s-option>
                      <s-option value="right">Right</s-option>
                    </s-select>
                  </s-grid>

                  <s-checkbox
                    label="Show widget title"
                    checked={Boolean(display.showWidgetTitle)}
                    onChange={(e) => setDisplay({ ...display, showWidgetTitle: e.target.checked })}
                  />

                  <s-checkbox
                    label="Auto-inject in Slide-out Cart Drawer"
                    checked={Boolean(display.showInCartDrawer)}
                    onChange={(e) => setDisplay({ ...display, showInCartDrawer: e.target.checked })}
                  />

                  <s-checkbox
                    label="Auto-inject on Cart Page (/cart)"
                    checked={Boolean(display.showOnCartPage)}
                    onChange={(e) => setDisplay({ ...display, showOnCartPage: e.target.checked })}
                  />

                  <s-checkbox
                    label="Show Milestone Reward Icons along track"
                    checked={Boolean(display.showMilestoneIcons)}
                    onChange={(e) => setDisplay({ ...display, showMilestoneIcons: e.target.checked })}
                  />

                  <s-checkbox
                    label="Show milestone reward labels (e.g. 10% OFF, Free Shipping)"
                    checked={display.showMilestoneLabels !== false}
                    onChange={(e) => setDisplay({ ...display, showMilestoneLabels: e.target.checked })}
                  />

                  <s-checkbox
                    label="Show milestone threshold prices (e.g. $50.00, $100.00)"
                    checked={display.showMilestoneAmounts !== false}
                    onChange={(e) => setDisplay({ ...display, showMilestoneAmounts: e.target.checked })}
                  />

                  <s-checkbox
                    label="Show celebratory emojis in motivational text"
                    checked={Boolean(display.showCelebrationEmojis)}
                    onChange={(e) => setDisplay({ ...display, showCelebrationEmojis: e.target.checked })}
                  />

                  <s-divider />

                  <s-text-field
                    label="Custom Cart Drawer CSS Selector (Optional Override)"
                    value={display.customDrawerSelector}
                    onInput={(e) => setDisplay({ ...display, customDrawerSelector: e.target.value })}
                    placeholder="e.g. #CartDrawer, .drawer__inner"
                    details="Leave blank to use our built-in selector matrix supporting 99% of Shopify themes."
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
                store.myshopify.com/cart
              </div>
            </div>

            {/* Mock Cart Container */}
            <div style={{ padding: "20px", background: "#fafafa" }}>
              {/* Cart Progress Simulator Controls */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                  marginBottom: "16px",
                  padding: "8px 12px",
                  background: "#ffffff",
                  border: "1px solid #e5e7eb",
                  borderRadius: "8px",
                  flexWrap: "wrap",
                }}
              >
                <span style={{ fontSize: "12px", fontWeight: 600, color: "#475569" }}>
                  Simulate Cart Subtotal: {formatPreviewMoney(simulatedSubtotal, shopCurrency)}
                </span>
                <div style={{ display: "flex", gap: "4px" }}>
                  {[25, 65, 115, 165].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setSimulatedSubtotal(amt)}
                      style={{
                        padding: "3px 8px",
                        fontSize: "11px",
                        fontWeight: 600,
                        borderRadius: "6px",
                        border: simulatedSubtotal === amt ? "1px solid #0f172a" : "1px solid #d1d5db",
                        background: simulatedSubtotal === amt ? "#0f172a" : "#ffffff",
                        color: simulatedSubtotal === amt ? "#ffffff" : "#374151",
                        cursor: "pointer",
                      }}
                    >
                      {formatPreviewMoney(amt, shopCurrency)}
                    </button>
                  ))}
                </div>
              </div>

              {/* LIVE CART GOAL WIDGET */}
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
                {/* Heading */}
                {display.showWidgetTitle && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent:
                        display.textAlign === "left"
                          ? "flex-start"
                          : display.textAlign === "right"
                            ? "flex-end"
                            : "center",
                      marginBottom: "8px",
                    }}
                  >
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
                      {(content.heading || "{widgettitle}").replace(/{widgettitle}/gi, "Spend More, Save More")}
                    </div>
                  </div>
                )}

                {/* Motivational Status Text */}
                <div
                  style={{
                    fontSize: `${styles.messageSize}px`,
                    fontWeight: 600,
                    color: styles.textColor,
                    marginBottom: "14px",
                    lineHeight: 1.35,
                    minWidth: 0,
                    overflowWrap: "anywhere",
                    wordBreak: "break-word",
                    textAlign: display.textAlign || "center",
                  }}
                >
                  {statusMessage}
                </div>

                {/* Progress Track + On-Track Milestones */}
                <div style={{ paddingTop: "10px", paddingBottom: "4px" }}>
                  <div style={{ position: "relative", width: "100%", height: `${styles.barHeight}px` }}>
                    <div
                      style={{
                        width: "100%",
                        height: "100%",
                        background: styles.trackColor,
                        borderRadius: "999px",
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          width: `${progressPct}%`,
                          height: "100%",
                          background: !nextTier ? styles.achievedColor : styles.barColor,
                          borderRadius: "999px",
                          transition: "width 0.25s ease",
                        }}
                      />
                    </div>

                    {/* Milestone Dots sitting directly on the track */}
                    {SAMPLE_TIERS.map((tier) => {
                      const unlocked = simulatedSubtotal >= tier.minAmount;
                      const posPct = Math.min(100, Math.round((tier.minAmount / maxGoal) * 100));
                      return (
                        <div
                          key={tier.minAmount}
                          style={{
                            position: "absolute",
                            top: "50%",
                            left: `${posPct}%`,
                            transform: posPct >= 98 ? "translate(-100%, -50%)" : "translate(-50%, -50%)",
                            width: `${styles.dotSize}px`,
                            height: `${styles.dotSize}px`,
                            borderRadius: "50%",
                            background: unlocked ? styles.achievedColor : "#ffffff",
                            border: `2px solid ${unlocked ? styles.achievedColor : styles.trackColor}`,
                            boxShadow: "0 1px 4px rgba(0, 0, 0, 0.12)",
                            color: unlocked ? "#ffffff" : styles.milestoneTextColor,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "11px",
                            fontWeight: 700,
                            transition: "all 0.2s ease",
                            zIndex: 2,
                          }}
                        >
                          {display.showMilestoneIcons ? (unlocked ? "✓" : tier.icon) : unlocked ? "✓" : ""}
                        </div>
                      );
                    })}
                  </div>

                  {/* Milestone Labels positioned directly beneath each dot */}
                  {(display.showMilestoneLabels !== false || display.showMilestoneAmounts !== false) && (
                    <div
                      style={{
                        position: "relative",
                        width: "100%",
                        height: "34px",
                        marginTop: "14px",
                      }}
                    >
                      {SAMPLE_TIERS.map((tier) => {
                        const posPct = Math.min(100, Math.round((tier.minAmount / maxGoal) * 100));
                        const isLast = posPct >= 95;
                        return (
                          <div
                            key={tier.minAmount}
                            style={{
                              position: "absolute",
                              top: 0,
                              left: `${posPct}%`,
                              transform: isLast ? "translateX(-100%)" : "translateX(-50%)",
                              display: "flex",
                              flexDirection: "column",
                              alignItems: isLast ? "flex-end" : "center",
                              textAlign: isLast ? "right" : "center",
                              gap: "2px",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {display.showMilestoneLabels !== false && (
                              <div
                                style={{
                                  fontSize: "11px",
                                  fontWeight: 700,
                                  color: styles.textColor || "#0f172a",
                                  lineHeight: 1.2,
                                }}
                              >
                                {tier.label}
                              </div>
                            )}
                            {display.showMilestoneAmounts !== false && (
                              <div style={{ fontSize: "10px", color: styles.milestoneTextColor }}>
                                {formatPreviewMoney(tier.minAmount, shopCurrency)}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Mock Cart Items Below */}
              <div style={{ marginTop: "18px", display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ display: "flex", gap: "12px", alignItems: "center", padding: "10px", background: "#ffffff", borderRadius: "8px", border: "1px solid #e5e7eb" }}>
                  <div style={{ width: "44px", height: "44px", borderRadius: "6px", background: "#e5e7eb" }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ height: "10px", width: "60%", background: "#e5e7eb", borderRadius: "4px", marginBottom: "6px" }} />
                    <div style={{ height: "8px", width: "30%", background: "#f3f4f6", borderRadius: "4px" }} />
                  </div>
                  <div style={{ height: "10px", width: "44px", background: "#e5e7eb", borderRadius: "4px" }} />
                </div>
                <div style={{ height: "38px", width: "100%", background: "#111827", borderRadius: "8px", opacity: 0.15 }} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </s-page>
  );
}
