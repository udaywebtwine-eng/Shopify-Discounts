/* eslint-disable react/prop-types */
import { useState } from "react";

/**
 * Helper to clean and parse price from various Shopify string/number formats
 */
function parsePrice(raw) {
  if (typeof raw === "number") return isNaN(raw) ? 0 : raw;
  if (!raw) return 0;
  const cleaned = String(raw).replace(/[^0-9.]/g, "");
  const val = parseFloat(cleaned);
  return isNaN(val) ? 0 : val;
}

function formatMoney(amount, shopCurrency) {
  const num = typeof amount === "number" ? amount : parseFloat(amount) || 0;
  if (shopCurrency) {
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: shopCurrency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(num);
    } catch {
      // Fall back to the existing display when an unsupported code is returned.
    }
  }
  return num.toFixed(2);
}

/**
 * Live Selected / Special Add Ons Widget Preview Component
 */
export default function SelectedWidgetPreview({
  title = "",
  widgetTitle = "",
  percentage = 10,
  targetProducts = [],
  offeredProducts = [],
  shopDomain = "",
  shopCurrency = "",
  widgetSettings = null,
  asSection = false,
}) {
  const [selectedTargetIndex, setSelectedTargetIndex] = useState(0);

  // Settings with defaults matching selected_widget_settings
  const styles = {
    cardSurface: widgetSettings?.styles?.cardSurface || "#ffffff",
    itemCardBg: widgetSettings?.styles?.itemCardBg || "#ffffff",
    borderColor: widgetSettings?.styles?.borderColor || "#e2e8f0",
    borderWidth: widgetSettings?.styles?.borderWidth ?? 1,
    borderRadius: widgetSettings?.styles?.borderRadius ?? 12,
    cardPadding: widgetSettings?.styles?.cardPadding ?? 18,
    cardShadow: widgetSettings?.styles?.cardShadow || "soft",
    headingColor: widgetSettings?.styles?.headingColor || "#0f172a",
    headingSize: widgetSettings?.styles?.headingSize ?? 16,
    headingWeight: widgetSettings?.styles?.headingWeight || "700",
    textColor: widgetSettings?.styles?.textColor || "#0f172a",
    subTextColor: widgetSettings?.styles?.subTextColor || "#64748b",
    priceColor: widgetSettings?.styles?.priceColor || "#059669",
    comparePriceColor: widgetSettings?.styles?.comparePriceColor || "#94a3b8",
    imageRadius: widgetSettings?.styles?.imageRadius ?? 8,
    imageSize: widgetSettings?.styles?.imageSize || "md",
    totalBoxBg: widgetSettings?.styles?.totalBoxBg || "#f8fafc",
    totalBoxBorderColor: widgetSettings?.styles?.totalBoxBorderColor || widgetSettings?.styles?.borderColor || "#e2e8f0",
    badgeBg: widgetSettings?.styles?.badgeBg || "#ecfdf5",
    badgeTextColor: widgetSettings?.styles?.badgeTextColor || "#065f46",
    buttonBg: widgetSettings?.styles?.buttonBg || "#0f172a",
    buttonTextColor: widgetSettings?.styles?.buttonTextColor || "#ffffff",
    buttonRadius: widgetSettings?.styles?.buttonRadius ?? (widgetSettings?.styles?.borderRadius ?? 12),
    buttonSize: widgetSettings?.styles?.buttonSize || "medium",
  };

  const cardShadowCss =
    styles.cardShadow === "none"
      ? "none"
      : styles.cardShadow === "elevated"
        ? "0 12px 28px -4px rgba(0, 0, 0, 0.14), 0 4px 10px -2px rgba(0, 0, 0, 0.06)"
        : "0 4px 20px -2px rgba(0, 0, 0, 0.05), 0 2px 6px -1px rgba(0, 0, 0, 0.02)";

  const previewImagePx =
    styles.imageSize === "sm" ? (asSection ? 30 : 40) : styles.imageSize === "lg" ? (asSection ? 42 : 56) : (asSection ? 34 : 48);

  const btnHeight =
    styles.buttonSize === "compact" ? (asSection ? "28px" : "36px") : styles.buttonSize === "large" ? (asSection ? "36px" : "48px") : (asSection ? "32px" : "42px");
  const btnFontSize =
    styles.buttonSize === "compact" ? (asSection ? "10.5px" : "13px") : styles.buttonSize === "large" ? (asSection ? "12px" : "15.5px") : (asSection ? "11px" : "14px");

  const globalHeading = widgetSettings?.content?.heading || "{widgettitle}";
  const offerHeading = widgetTitle?.trim() || "Special Add Ons Just for You";
  const baseHeading = globalHeading.includes("{widgettitle}")
    ? globalHeading.replace(/{widgettitle}/gi, offerHeading)
    : globalHeading;

  const resolvedHeading = baseHeading
    .replace(/{widgetname}/gi, title || "Special Offer")
    .replace(/{offername}/gi, title || "Special Offer")
    .replace(/{percentage}/gi, String(percentage || "0"));

  const content = {
    heading: resolvedHeading,
    subheading: widgetSettings?.content?.subheading || "Recommended companion items for this product",
    buttonText: widgetSettings?.content?.buttonText || "Add to Cart with Add Ons",
    badgeText: widgetSettings?.content?.badgeText || "Save {percentage}% OFF Add Ons",
  };

  const display = {
    layout: widgetSettings?.display?.layout || "list",
    showWidgetTitle: widgetSettings?.display?.showWidgetTitle !== false,
    showSubheading: widgetSettings?.display?.showSubheading !== false,
    showImages: widgetSettings?.display?.showImages !== false,
    showComparePrice: widgetSettings?.display?.showComparePrice !== false,
    showSaleBadge: widgetSettings?.display?.showSaleBadge !== false,
    showTotalBox: widgetSettings?.display?.showTotalBox !== false,
    checkByDefault: widgetSettings?.display?.checkByDefault !== false,
  };
  const isGridLayout = display.layout === "grid";

  const currentTarget = targetProducts[selectedTargetIndex] || targetProducts[0] || {
    title: "Everyday Cotton Tee",
    price: "30.00",
    image: "",
  };

  const mainPrice = parsePrice(currentTarget.price) || 30.0;
  const discPct = parseFloat(percentage) || 10;

  // Track checked states for preview
  const [checkedAddons, setCheckedAddons] = useState({});

  const sampleAddons = [
    { id: "sample-1", title: "Organic Canvas Tote", price: "20.00", image: "" },
    { id: "sample-2", title: "Sport Wristband 2-Pack", price: "15.00", image: "" },
  ];

  const effectiveAddons = offeredProducts.length > 0 ? offeredProducts : sampleAddons;

  const isChecked = (id) => {
    if (checkedAddons[id] !== undefined) return checkedAddons[id];
    return display.checkByDefault;
  };

  const toggleCheck = (id) => {
    setCheckedAddons((prev) => ({
      ...prev,
      [id]: !isChecked(id),
    }));
  };

  // Calculate totals
  let addonsOriginal = 0;
  let addonsDiscounted = 0;
  let checkedCount = 0;

  effectiveAddons.forEach((item, idx) => {
    if (isChecked(item.id || idx)) {
      checkedCount++;
      const p = parsePrice(item.price) || 20.0;
      const qty = item.quantity || 1;
      const orig = p * qty;
      const disc = orig * (1 - discPct / 100);
      addonsOriginal += orig;
      addonsDiscounted += disc;
    }
  });

  const finalTotal = mainPrice + addonsDiscounted;
  const totalSavings = addonsOriginal - addonsDiscounted;

  const badgeLabel = (content.badgeText || "Save {percentage}% OFF Add Ons").replace(
    "{percentage}",
    String(discPct)
  );

  const currentTargetHandle = currentTarget?.handle;
  const cleanShop = shopDomain ? shopDomain.replace(/^https?:\/\//, "") : "";
  const viewOnStoreUrl = cleanShop && currentTargetHandle
    ? `https://${cleanShop}/products/${currentTargetHandle}`
    : cleanShop
      ? `https://${cleanShop}`
      : null;

  const cardContent = (
    <div
      style={{
        background: styles.cardSurface,
        border: `${styles.borderWidth}px solid ${styles.borderColor}`,
        borderRadius: `${styles.borderRadius}px`,
        padding: asSection ? "10px" : `${styles.cardPadding}px`,
        boxShadow: cardShadowCss,
        display: "flex",
        flexDirection: "column",
        gap: asSection ? "6px" : "10px",
        boxSizing: "border-box",
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
      }}
    >
      {/* Widget Heading & Badge */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          paddingBottom: "1px",
        }}
      >
        {display.showWidgetTitle && (
          <div
            style={{
              flex: "1 1 70%",
              minWidth: 0,
              maxWidth: display.showSaleBadge && discPct > 0 ? "70%" : "100%",
              fontSize: asSection ? "12px" : `${styles.headingSize}px`,
              fontWeight: Number(styles.headingWeight) || 700,
              color: styles.headingColor,
              lineHeight: 1.3,
              overflowWrap: "anywhere",
              wordBreak: "break-word",
            }}
          >
            <span>{resolvedHeading}</span>
          </div>
        )}

        {display.showSaleBadge && discPct > 0 && (
          <span
            style={{
              flex: "0 0 auto",
              maxWidth: "30%",
              background: styles.badgeBg,
              color: styles.badgeTextColor,
              fontSize: "9px",
              fontWeight: 700,
              padding: "2px 6px",
              borderRadius: "12px",
              border: "1px solid rgba(16, 185, 129, 0.25)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
              gap: "3px",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            <span>{badgeLabel}</span>
          </span>
        )}
      </div>

      {/* Subheading */}
      {display.showSubheading && content.subheading && (
        <div
          style={{
            fontSize: asSection ? "10px" : "13px",
            color: styles.subTextColor,
            lineHeight: 1.35,
            marginBottom: "2px",
            minWidth: 0,
            overflowWrap: "anywhere",
            wordBreak: "break-word",
          }}
        >
          {content.subheading}
        </div>
      )}

      {/* Add-ons list */}
      <div
        style={
          isGridLayout
            ? {
                display: "grid",
                gridTemplateColumns: asSection ? "repeat(2, minmax(0, 1fr))" : "repeat(auto-fit, minmax(140px, 1fr))",
                gap: asSection ? "8px" : "10px",
              }
            : { display: "flex", flexDirection: "column", gap: "6px" }
        }
      >
        {effectiveAddons.map((item, idx) => {
          const checked = isChecked(item.id || idx);
          const origPrice = parsePrice(item.price) || 20.0;
          const discPrice = origPrice * (1 - discPct / 100);

          return (
            <div
              key={item.id || idx}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") toggleCheck(item.id || idx);
              }}
              onClick={() => toggleCheck(item.id || idx)}
              style={{
                position: "relative",
                display: "flex",
                flexDirection: isGridLayout ? "column" : "row",
                alignItems: isGridLayout ? "stretch" : "center",
                gap: isGridLayout ? "8px" : asSection ? "7px" : "10px",
                padding: isGridLayout ? (asSection ? "8px" : "10px") : asSection ? "6px 8px" : "10px 12px",
                background: styles.itemCardBg,
                border: `1px solid ${styles.borderColor}`,
                borderRadius: `${Math.max(5, styles.borderRadius - 4)}px`,
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
            >
              {/* Checkbox */}
              <div
                style={{
                  position: isGridLayout ? "absolute" : "static",
                  top: isGridLayout ? (asSection ? "12px" : "16px") : undefined,
                  right: isGridLayout ? (asSection ? "12px" : "16px") : undefined,
                  zIndex: isGridLayout ? 2 : undefined,
                  width: asSection ? "15px" : "18px",
                  height: asSection ? "15px" : "18px",
                  borderRadius: "4px",
                  background: checked ? styles.buttonBg : styles.itemCardBg,
                  border: checked ? `1px solid ${styles.buttonBg}` : `1px solid ${styles.borderColor}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: styles.buttonTextColor,
                  flexShrink: 0,
                  boxShadow: isGridLayout ? "0 1px 4px rgba(0, 0, 0, 0.14)" : undefined,
                }}
              >
                {checked && (
                  <svg width="8" height="6" viewBox="0 0 11 9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="1.5 4.5 4 7 9.5 1.5" />
                  </svg>
                )}
              </div>

              {/* Thumb */}
              {display.showImages && (
                <div
                  style={{
                    width: isGridLayout ? "100%" : `${previewImagePx}px`,
                    height: isGridLayout ? (asSection ? "78px" : "115px") : `${previewImagePx}px`,
                    borderRadius: `${styles.imageRadius}px`,
                    border: `1px solid ${styles.borderColor}`,
                    background: "#f8fafc",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                    flexShrink: 0,
                  }}
                >
                  {item.image ? (
                    <img
                      src={item.image}
                      alt={item.title}
                      style={{ width: "100%", height: "100%", objectFit: isGridLayout ? "cover" : "contain" }}
                    />
                  ) : (
                    <span style={{ fontSize: isGridLayout ? "28px" : previewImagePx >= 48 ? "18px" : "14px" }}>🎁</span>
                  )}
                </div>
              )}

              {/* Title & Qty Pill */}
              <div style={{ flex: 1, minWidth: 0, paddingRight: isGridLayout && !display.showImages ? "24px" : undefined }}>
                <div
                  style={{
                    fontSize: asSection ? "11px" : "13.5px",
                    fontWeight: 600,
                    color: styles.textColor,
                    lineHeight: 1.25,
                    wordBreak: "break-word",
                  }}
                  title={item.title}
                >
                  {item.title}
                </div>
                {item.quantity && item.quantity > 1 && (
                  <div style={{ marginTop: "2px" }}>
                    <span
                      style={{
                        fontSize: "9px",
                        fontWeight: 600,
                        background: "#f1f5f9",
                        color: "#475569",
                        padding: "1px 5px",
                        borderRadius: "8px",
                        border: "1px solid #e2e8f0",
                      }}
                    >
                      Qty: {item.quantity}
                    </span>
                  </div>
                )}
              </div>

              {/* Price */}
              <div
                style={
                  isGridLayout
                    ? {
                        display: "flex",
                        alignItems: "baseline",
                        justifyContent: "space-between",
                        gap: "6px",
                        marginTop: "auto",
                      }
                    : { textAlign: "right", flexShrink: 0 }
                }
              >
                <div style={{ fontSize: asSection ? "11px" : "14px", fontWeight: 700, color: discPct > 0 ? styles.priceColor : styles.textColor }}>
                  {formatMoney(discPrice, shopCurrency)}
                </div>
                {display.showComparePrice && discPct > 0 && (
                  <div style={{ fontSize: asSection ? "9px" : "11.5px", color: styles.comparePriceColor, textDecoration: "line-through", marginTop: isGridLayout ? 0 : "1px" }}>
                    {formatMoney(origPrice, shopCurrency)}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Total Box */}
      {display.showTotalBox && (
        <div
          style={{
            padding: asSection ? "8px 10px" : "12px 14px",
            background: styles.totalBoxBg,
            border: `1px solid ${styles.totalBoxBorderColor}`,
            borderRadius: `${Math.max(6, styles.borderRadius - 4)}px`,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            marginTop: "2px",
          }}
        >
          <div>
            <div
              style={{
                fontSize: asSection ? "9px" : "10.5px",
                fontWeight: 600,
                color: styles.subTextColor,
                textTransform: "uppercase",
                letterSpacing: "0.04em",
              }}
            >
              TOTAL WITH {checkedCount} ADD-ON{checkedCount !== 1 ? "S" : ""}
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: "5px", marginTop: "1px" }}>
              <span style={{ fontSize: asSection ? "14px" : "18px", fontWeight: 800, color: styles.textColor }}>
                {formatMoney(finalTotal, shopCurrency)}
              </span>
              {display.showComparePrice && totalSavings > 0 && (
                <span
                  style={{
                    fontSize: asSection ? "10px" : "13px",
                    color: styles.comparePriceColor,
                    textDecoration: "line-through",
                  }}
                >
                  {formatMoney(mainPrice + addonsOriginal, shopCurrency)}
                </span>
              )}
            </div>
          </div>

          {totalSavings > 0 && (
            <span
              style={{
                background: styles.badgeBg,
                color: styles.badgeTextColor,
                fontSize: "9px",
                fontWeight: 700,
                padding: "3px 6px",
                borderRadius: "12px",
                border: "1px solid rgba(16, 185, 129, 0.25)",
                display: "inline-flex",
                alignItems: "center",
                gap: "3px",
                whiteSpace: "nowrap",
              }}
            >
              <span>Save {formatMoney(totalSavings, shopCurrency)}</span>
            </span>
          )}
        </div>
      )}

      {/* Add to Cart Button */}
      <button
        type="button"
        style={{
          width: "100%",
          height: btnHeight,
          padding: "0 14px",
          background: styles.buttonBg,
          color: styles.buttonTextColor,
          borderRadius: `${styles.buttonRadius}px`,
          border: "none",
          fontWeight: 700,
          fontSize: btnFontSize,
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "6px",
          boxShadow: "0 1px 4px rgba(0, 0, 0, 0.08)",
          marginTop: "2px",
        }}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
          <line x1="3" y1="6" x2="21" y2="6" />
          <path d="M16 10a4 4 0 0 1-8 0" />
        </svg>
        <span>{content.buttonText || "Add to Cart with Add Ons"}</span>
      </button>
    </div>
  );

  if (!asSection) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {/* Target Product Switcher (if multiple target products) */}
        {targetProducts.length > 1 && (
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", fontSize: "12px" }}>
            <span style={{ fontWeight: 600, color: "#64748b" }}>Preview on Product:</span>
            {targetProducts.slice(0, 4).map((tp, idx) => (
              <button
                key={tp.id || idx}
                type="button"
                onClick={() => setSelectedTargetIndex(idx)}
                style={{
                  border: selectedTargetIndex === idx ? "1px solid #0f172a" : "1px solid #cbd5e1",
                  background: selectedTargetIndex === idx ? "#0f172a" : "#ffffff",
                  color: selectedTargetIndex === idx ? "#ffffff" : "#334155",
                  borderRadius: "6px",
                  padding: "3px 8px",
                  fontSize: "11px",
                  fontWeight: 600,
                  cursor: "pointer",
                  maxWidth: "140px",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {tp.title || `Product ${idx + 1}`}
              </button>
            ))}
            {targetProducts.length > 4 && (
              <span style={{ color: "#94a3b8", fontSize: "11px" }}>+{targetProducts.length - 4} more</span>
            )}
          </div>
        )}
        {cardContent}
      </div>
    );
  }

  return (
    <s-section slot="aside" heading="How widget looks">
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {/* Top Reference Bar: Page selector & View on Store link */}
        <s-stack
          direction="inline"
          alignItems={targetProducts.length > 1 ? "end" : "center"}
          justifyContent="space-between"
        >
          {targetProducts.length > 1 ? (
            <s-box inlineSize="48%">
              <s-select
                label="Page:"
                value={String(selectedTargetIndex)}
                onChange={(e) => setSelectedTargetIndex(Number(e.target.value))}
                accessibilityLabel="Select product page preview"
              >
                {targetProducts.map((p, idx) => (
                  <s-option key={p.id || idx} value={String(idx)}>
                    {p.title}
                  </s-option>
                ))}
              </s-select>
            </s-box>
          ) : (
            <span style={{ fontSize: "11px", color: "#64748b", fontWeight: 500 }}>
              {targetProducts.length === 0 ? "Showing sample preview" : "Live widget preview"}
            </span>
          )}

          {viewOnStoreUrl ? (
            <s-button
              href={viewOnStoreUrl}
              target="_blank"
              icon="view"
            >
              View on Store
            </s-button>
          ) : (
            <s-button
              disabled
              icon="view"
            >
              View on Store
            </s-button>
          )}
        </s-stack>

        {/* Preview Card */}
        {cardContent}

        {/* Widget Settings link */}
        <div style={{ textAlign: "center", display: "flex", justifyContent: "center" }}>
          <s-link href="/app/customize/selected">
            <s-stack direction="inline" alignItems="center" gap="small-400">
              <s-icon type="edit" size="small" />
              Widget Settings
            </s-stack>
          </s-link>
        </div>
      </div>
    </s-section>
  );
}

