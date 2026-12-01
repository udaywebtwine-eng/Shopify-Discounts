import { useState, useEffect, useMemo } from "react";
import { useLoaderData, useActionData, useSubmit, useNavigation } from "react-router";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { checkAllThemeBlocksStatus } from "../utils/themeBlockStatus.server";
import { syncAppStatusMetafield } from "../utils/appStatus.server";
import { DEFAULT_MIX_MATCH_WIDGET_SETTINGS } from "../utils/mixMatchConstants";
import MixMatchWidgetPreview from "./components/Preview/MixMatchWidgetPreview";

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
    shopCurrency = json.data?.shop?.currencyCode || "";
    const rawMetafield = json.data?.shop?.metafield?.value;
    if (rawMetafield) {
      try {
        savedSettings = JSON.parse(rawMetafield);
        if (!savedSettings.content) savedSettings.content = {};
        if (!savedSettings.content.heading) savedSettings.content.heading = "{widgettitle}";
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
  const appEmbedUrl = activeThemeId && clientId
    ? `https://admin.shopify.com/store/${shopName}/themes/${activeThemeId}/editor?context=apps&activateAppId=${encodeURIComponent(`${clientId}/app-embed`)}`
    : `https://admin.shopify.com/store/${shopName}/themes/current/editor?context=apps`;

  return {
    settings: savedSettings || DEFAULT_MIX_MATCH_WIDGET_SETTINGS,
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

export default function MixMatchWidgetCustomize() {
  const { settings: initialSettings, themeEditorUrl, isBlockAdded = false, isAppEmbedEnabled = true, appEmbedUrl = "", shopCurrency = "" } = useLoaderData();
  const actionData = useActionData();
  const submit = useSubmit();
  const navigation = useNavigation();
  const shopify = useAppBridge();

  const isSaving =
    navigation.state === "submitting" ||
    (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post");

  // Form State
  const [content, setContent] = useState(initialSettings.content || DEFAULT_MIX_MATCH_WIDGET_SETTINGS.content);
  const [styles, setStyles] = useState(initialSettings.styles || DEFAULT_MIX_MATCH_WIDGET_SETTINGS.styles);
  const [display, setDisplay] = useState(initialSettings.display || DEFAULT_MIX_MATCH_WIDGET_SETTINGS.display);

  // Accordion Section Expansion State
  const [expanded, setExpanded] = useState({
    content: true,
    styles: true,
    display: true,
  });

  // Track if changes have been made (Dirty check)
  const isDirty = useMemo(() => {
    return (
      JSON.stringify(content) !== JSON.stringify(initialSettings.content || DEFAULT_MIX_MATCH_WIDGET_SETTINGS.content) ||
      JSON.stringify(styles) !== JSON.stringify(initialSettings.styles || DEFAULT_MIX_MATCH_WIDGET_SETTINGS.styles) ||
      JSON.stringify(display) !== JSON.stringify(initialSettings.display || DEFAULT_MIX_MATCH_WIDGET_SETTINGS.display)
    );
  }, [content, styles, display, initialSettings]);

  // Handle SaveBar discard
  const handleDiscard = () => {
    setContent(initialSettings.content || DEFAULT_MIX_MATCH_WIDGET_SETTINGS.content);
    setStyles(initialSettings.styles || DEFAULT_MIX_MATCH_WIDGET_SETTINGS.styles);
    setDisplay(initialSettings.display || DEFAULT_MIX_MATCH_WIDGET_SETTINGS.display);
    shopify.saveBar?.hide("customize-mix-match-widget-savebar");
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

  // Handle Reset to Defaults
  const handleResetDefaults = () => {
    setContent(DEFAULT_MIX_MATCH_WIDGET_SETTINGS.content);
    setStyles(DEFAULT_MIX_MATCH_WIDGET_SETTINGS.styles);
    setDisplay(DEFAULT_MIX_MATCH_WIDGET_SETTINGS.display);
  };

  // Toast feedback on save success/error
  useEffect(() => {
    if (actionData?.success) {
      shopify.toast.show("Widget customizations saved!");
      shopify.saveBar?.hide("customize-mix-match-widget-savebar");
    } else if (actionData?.error) {
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  const currentSettings = useMemo(() => ({
    content,
    styles,
    display,
  }), [content, styles, display]);

  return (
    <s-page heading="Build a Box (Mix & Match) Customization">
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

      {/* SaveBar from App Bridge */}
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
                The &ldquo;StackUp Mix &amp; Match Box&rdquo; block has not been added to your theme yet. Add it in the Theme Editor so customers can see your Build a Box widget on product pages.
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
                    label="Subheading / Instruction Copy"
                    value={content.subheading}
                    onInput={(e) => setContent({ ...content, subheading: e.target.value })}
                    placeholder="Select your favorite items to fill your box"
                  ></s-text-field>

                  <s-text-field
                    label="Button Text Template (Use {current} and {max} variables)"
                    value={content.buttonText}
                    onInput={(e) => setContent({ ...content, buttonText: e.target.value })}
                    placeholder="Add Box to Cart ({current}/{max})"
                    details="Dynamic item counts will replace {current} and {max}."
                  ></s-text-field>

                  <s-text-field
                    label="Completed Box Message"
                    value={content.completedMessage}
                    onInput={(e) => setContent({ ...content, completedMessage: e.target.value })}
                    placeholder="🎉 Box complete! Bundle discount applied at checkout."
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
                <s-heading size="small">Styles &amp; Colors</s-heading>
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
                  {/* Card Surface & Border */}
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

                  {/* Corner Radius & Width */}
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-number-field
                      label="Corner Radius (px)"
                      value={String(styles.borderRadius ?? 14)}
                      min={0}
                      max={50}
                      onInput={(e) => setStyles({ ...styles, borderRadius: Number(e.target.value) })}
                    ></s-number-field>

                    <s-number-field
                      label="Border Width (px)"
                      value={String(styles.borderWidth ?? 1)}
                      min={0}
                      max={10}
                      onInput={(e) => setStyles({ ...styles, borderWidth: Number(e.target.value) })}
                    ></s-number-field>
                  </s-grid>

                  <s-divider />

                  {/* Tiers Badge Colors */}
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

                  {/* Box Slot Colors */}
                  <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                    <s-color-field
                      label="Slot Background"
                      value={styles.slotBg}
                      onInput={(e) => setStyles({ ...styles, slotBg: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, slotBg: e.target.value })}
                    ></s-color-field>

                    <s-color-field
                      label="Slot Border Color"
                      value={styles.slotBorderColor}
                      onInput={(e) => setStyles({ ...styles, slotBorderColor: e.target.value })}
                      onChange={(e) => setStyles({ ...styles, slotBorderColor: e.target.value })}
                    ></s-color-field>
                  </s-grid>

                  {/* Progress Bar Fill Color */}
                  <s-color-field
                    label="Progress Bar Color"
                    value={styles.progressColor}
                    onInput={(e) => setStyles({ ...styles, progressColor: e.target.value })}
                    onChange={(e) => setStyles({ ...styles, progressColor: e.target.value })}
                  ></s-color-field>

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

          {/* 3. DISPLAY SETTINGS */}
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
                    label="Show widget title / heading"
                    checked={Boolean(display.showWidgetTitle !== false)}
                    onChange={(e) => setDisplay({ ...display, showWidgetTitle: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show subheading / instructional copy"
                    checked={Boolean(display.showSubheading !== false)}
                    onChange={(e) => setDisplay({ ...display, showSubheading: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show tier discount pills bar"
                    checked={Boolean(display.showTierPills !== false)}
                    onChange={(e) => setDisplay({ ...display, showTierPills: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show bundle milestone progress bar"
                    checked={Boolean(display.showProgressBar !== false)}
                    onChange={(e) => setDisplay({ ...display, showProgressBar: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show slot number indicators (1, 2, 3...)"
                    checked={Boolean(display.showSlotNumbers !== false)}
                    onChange={(e) => setDisplay({ ...display, showSlotNumbers: e.target.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show dynamic bundle savings summary pill"
                    checked={Boolean(display.showSavingsPill !== false)}
                    onChange={(e) => setDisplay({ ...display, showSavingsPill: e.currentTarget.checked })}
                  ></s-checkbox>

                  <s-checkbox
                    label="Show Add to Cart button inside widget"
                    checked={Boolean(display.showAddToCart !== false)}
                    onChange={(e) => setDisplay({ ...display, showAddToCart: e.currentTarget.checked })}
                    details="When disabled, the storefront theme's native Add to Cart button will add the bundle box."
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
                    width: "90px",
                    height: "90px",
                    background: "#e5e7eb",
                    borderRadius: "8px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#9ca3af",
                    fontSize: "32px",
                  }}
                >
                  📦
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

              {/* ================= LIVE WIDGET PREVIEW ================= */}
              <MixMatchWidgetPreview
                asSection={true}
                shopCurrency={shopCurrency}
                widgetTitle={content.heading?.replace("{widgettitle}", "Build Your Custom Box")}
                widgetSubtitle={content.subheading || "Select your favorite items to fill your box"}
                minItems={3}
                maxItems={6}
                allowDuplicates={true}
                tiers={[
                  { items: 3, discountType: "PERCENTAGE", discountValue: 10, label: "Pick 3, save 10%" },
                  { items: 4, discountType: "PERCENTAGE", discountValue: 15, label: "Pick 4, save 15%" },
                  { items: 6, discountType: "PERCENTAGE", discountValue: 20, label: "Pick 6, save 20%" },
                ]}
                widgetSettings={currentSettings}
              />
            </div>
          </div>
        </div>
      </div>
    </s-page>
  );
}
