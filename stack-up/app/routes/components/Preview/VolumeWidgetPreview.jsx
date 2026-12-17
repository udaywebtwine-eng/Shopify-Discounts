import { useState, useEffect } from "react";
import { formatMoney } from "../../../utils/currency";

/**
 * Helper to clean and parse price
 */
function parsePrice(raw) {
  if (typeof raw === "number") return isNaN(raw) ? 0 : raw;
  if (!raw) return 0;
  const cleaned = String(raw).replace(/[^0-9.]/g, "");
  const val = parseFloat(cleaned);
  return isNaN(val) ? 0 : val;
}

/**
 * Normalizes any tier object to full options format
 */
function normalizeTier(t, idx = 0, hasExplicitDefault = false) {
  const quantity = Number(t.quantity ?? t.mq ?? (idx + 1));
  let discountType = t.discountType;
  if (!discountType) {
    if (t.t === "F") discountType = "fixed";
    else if (t.d === 0 || t.t === "N") discountType = "none";
    else discountType = "percent";
  }
  const value = discountType === "none" ? 0 : Number(t.value ?? t.d ?? 0);
  const title = t.title ?? (quantity === 1 ? "Buy 1" : (quantity === 3 ? "Buy 3+" : `Buy ${quantity}`));
  const label = t.label ?? t.s ?? (quantity === 1 ? "Standard" : (value > 0 ? `Save ${value}%` : ""));
  const badge = t.badge ?? t.b ?? (quantity === 2 ? "Most popular" : "");
  const hasDf = t.df === true || t.df === "true" || t.isDefault === true || t.isDefault === "true";
  const isDefault = hasDf || (!hasExplicitDefault && idx === 0);

  return {
    quantity,
    discountType,
    value,
    title,
    label,
    badge,
    isDefault,
  };
}

/**
 * Live Volume Discount / Quantity Breaks Widget Preview
 * Matches the native storefront design (Buy more, Save more)
 */
export default function VolumeWidgetPreview({
  title = "",
  widgetTitle = "",
  products = [],
  tiers = [],
  shopDomain = "",
  shopCurrency = "",
  asSection = false,
  widgetSettings = null,
}) {
  const [selectedProductIndex, setSelectedProductIndex] = useState(0);

  // Settings with defaults matching volume_widget_settings
  const styles = {
    outerBoxBg: widgetSettings?.styles?.outerBoxBg || "#ffffff",
    cardSurface: widgetSettings?.styles?.cardSurface || "#ffffff",
    activeCardBg: widgetSettings?.styles?.activeCardBg || "#f8fafc",
    borderColor: widgetSettings?.styles?.borderColor || "#e5e7eb",
    borderWidth: widgetSettings?.styles?.borderWidth ?? 1,
    borderRadius: widgetSettings?.styles?.borderRadius ?? 14,
    cardPadding: widgetSettings?.styles?.cardPadding ?? 14,
    cardShadow: widgetSettings?.styles?.cardShadow || "soft",
    activeBorderColor: widgetSettings?.styles?.activeBorderColor || "#111827",
    activeBorderWidth: widgetSettings?.styles?.activeBorderWidth ?? 2,
    headingColor: widgetSettings?.styles?.headingColor || "#0f172a",
    headingSize: widgetSettings?.styles?.headingSize ?? 16,
    headingWeight: widgetSettings?.styles?.headingWeight || "700",
    textColor: widgetSettings?.styles?.textColor || "#0f172a",
    subTextColor: widgetSettings?.styles?.subTextColor || "#64748b",
    priceColor: widgetSettings?.styles?.priceColor || "#0f172a",
    comparePriceColor: widgetSettings?.styles?.comparePriceColor || "#94a3b8",
    pillBg: widgetSettings?.styles?.pillBg || "#f1f5f9",
    pillTextColor: widgetSettings?.styles?.pillTextColor || "#334155",
    radioColor: widgetSettings?.styles?.radioColor || widgetSettings?.styles?.activeBorderColor || "#111827",
    badgeBg: widgetSettings?.styles?.badgeBg || "#c50707",
    badgeTextColor: widgetSettings?.styles?.badgeTextColor || "#ffffff",
    buttonBg: widgetSettings?.styles?.buttonBg || "#111827",
    buttonTextColor: widgetSettings?.styles?.buttonTextColor || "#ffffff",
    buttonRadius: widgetSettings?.styles?.buttonRadius ?? 12,
    buttonSize: widgetSettings?.styles?.buttonSize || "medium",
    savingsBg: widgetSettings?.styles?.savingsBg || "#ecfdf5",
    savingsTextColor: widgetSettings?.styles?.savingsTextColor || "#059669",
  };

  const display = {
    layout: widgetSettings?.display?.layout || "list",
    showOuterBox: widgetSettings?.display?.showOuterBox !== false,
    showWidgetTitle: widgetSettings?.display?.showWidgetTitle !== false,
    showDivider: widgetSettings?.display?.showDivider !== false,
    showRadio: widgetSettings?.display?.showRadio !== false,
    showBadge: widgetSettings?.display?.showBadge !== false,
    showTierPill: widgetSettings?.display?.showTierPill !== false,
    showComparePrice: widgetSettings?.display?.showComparePrice !== false,
    showUnitPrice: widgetSettings?.display?.showUnitPrice !== false,
    showSavings: widgetSettings?.display?.showSavings !== false,
    showAddButton: widgetSettings?.display?.showAddButton !== false,
  };

  const globalHeading = widgetSettings?.content?.heading || "{widgettitle}";
  const offerHeading = widgetTitle?.trim() || "Buy more, Save more";
  const resolvedHeading = globalHeading.includes("{widgettitle}")
    ? globalHeading.replace(/{widgettitle}/gi, offerHeading)
    : globalHeading;

  const customButtonText = widgetSettings?.content?.buttonText || "Add {quantity} to Cart";

  // Fallback tiers matching standard presets
  const rawTiers = tiers && tiers.length > 0 ? tiers : [
    { quantity: 1, discountType: "none", value: 0, title: "Buy 1", label: "Standard", badge: "", isDefault: true },
    { quantity: 2, discountType: "percent", value: 10, title: "Buy 2", label: "Save 10%", badge: "Most popular", isDefault: false },
    { quantity: 3, discountType: "percent", value: 20, title: "Buy 3+", label: "Save 20%", badge: "", isDefault: false },
  ];

  const hasExplicitDefault = rawTiers.some(
    (t) => t.isDefault === true || t.isDefault === "true" || t.df === true || t.df === "true"
  );
  const normalizedTiers = rawTiers.map((t, idx) => normalizeTier(t, idx, hasExplicitDefault));

  const defaultIndex = normalizedTiers.findIndex((t) => t.isDefault);
  const initialIndex = defaultIndex >= 0 ? defaultIndex : 0;
  const [selectedTierIndex, setSelectedTierIndex] = useState(initialIndex);

  useEffect(() => {
    if (defaultIndex >= 0) {
      setSelectedTierIndex(defaultIndex);
    }
  }, [defaultIndex]);

  // Active product to preview
  const activeProductIndex = Math.min(Math.max(0, selectedProductIndex), Math.max(0, products.length - 1));
  const primaryProduct = products[activeProductIndex] || {
    title: "Premium Essential Hoodie",
    price: "125.40",
    image: "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-lifestyle-1_large.png",
    handle: "",
  };

  const basePrice = parsePrice(primaryProduct.price) || 125.40;

  const viewOnStoreUrl = shopDomain && primaryProduct?.handle
    ? `https://${shopDomain}/products/${primaryProduct.handle}`
    : null;

  const activeIndex = Math.min(Math.max(0, selectedTierIndex), normalizedTiers.length - 1);
  const activeTier = normalizedTiers[activeIndex] || normalizedTiers[0];

  const activeQty = activeTier.quantity;
  const isFixed = activeTier.discountType === "fixed";
  const hasDiscount = activeTier.discountType !== "none" && activeTier.value > 0;

  const originalTotal = basePrice * activeQty;
  let discountedTotal = originalTotal;
  let discountedUnitPrice = basePrice;

  if (hasDiscount) {
    if (isFixed) {
      discountedTotal = Math.max(0, originalTotal - activeTier.value);
      discountedUnitPrice = activeQty > 0 ? discountedTotal / activeQty : 0;
    } else {
      discountedUnitPrice = basePrice * (1 - activeTier.value / 100);
      discountedTotal = originalTotal * (1 - activeTier.value / 100);
    }
  }

  const savedAmount = Math.max(0, originalTotal - discountedTotal);

  const cardContent = (
    <div
      style={{
        background: display.showOuterBox ? styles.outerBoxBg : "transparent",
        border: display.showOuterBox ? `${styles.borderWidth}px solid ${styles.borderColor}` : "none",
        borderRadius: display.showOuterBox ? `${styles.borderRadius}px` : "0px",
        padding: display.showOuterBox ? "18px" : "0px",
        boxShadow: display.showOuterBox ? "0 1px 3px rgba(0,0,0,0.04)" : "none",
      }}
    >
      {/* Widget Heading with Horizontal Divider Line */}
      {(display.showWidgetTitle || display.showDivider) && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            marginBottom: "16px",
          }}
        >
          {display.showWidgetTitle && (
            <h3
              style={{
                margin: 0,
                minWidth: 0,
                fontSize: `${styles.headingSize}px`,
                fontWeight: Number(styles.headingWeight) || 700,
                color: styles.headingColor,
                whiteSpace: "normal",
                overflowWrap: "anywhere",
                wordBreak: "break-word",
                letterSpacing: "-0.01em",
              }}
            >
              {resolvedHeading}
            </h3>
          )}
          {display.showDivider && (
            <div style={{ flex: 1, height: "1px", background: styles.borderColor }}></div>
          )}
        </div>
      )}

      {/* Target Product Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "10px",
          padding: "8px 10px",
          background: "#f9fafb",
          borderRadius: "8px",
          marginBottom: "14px",
          border: "1px solid #f3f4f6",
        }}
      >
        {primaryProduct.image ? (
          <img
            src={primaryProduct.image}
            alt={primaryProduct.title}
            style={{ width: "34px", height: "34px", objectFit: "cover", borderRadius: "6px" }}
          />
        ) : (
          <div
            style={{
              width: "34px",
              height: "34px",
              background: "#e5e7eb",
              borderRadius: "6px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "13px",
            }}
          >
            📦
          </div>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: "12px",
              fontWeight: 600,
              color: "#1f2937",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {primaryProduct.title}
          </div>
          <div style={{ fontSize: "11px", color: "#6b7280" }}>
            Base Price: <strong style={{ color: "#111827" }}>{formatMoney(basePrice, shopCurrency)}</strong>
          </div>
        </div>
      </div>

      {/* Tiers List */}
      <div
        style={
          display.layout === "grid"
            ? {
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
                gap: "10px",
                alignItems: "stretch",
              }
            : { display: "flex", flexDirection: "column", gap: "10px" }
        }
      >
        {normalizedTiers.map((tier, idx) => {
          const isSelected = idx === activeIndex;
          const qty = tier.quantity;
          const tierHasDiscount = tier.discountType !== "none" && tier.value > 0;
          const tierIsFixed = tier.discountType === "fixed";

          let tierTotal = basePrice * qty;
          if (tierHasDiscount) {
            if (tierIsFixed) {
              tierTotal = Math.max(0, basePrice * qty - tier.value);
            } else {
              tierTotal = basePrice * qty * (1 - tier.value / 100);
            }
          }
          const tierUnit = qty > 0 ? tierTotal / qty : tierTotal;

          const rawTitle = tier.title || `Buy ${qty}`;
          const resolvedTitle = rawTitle.includes("{quantity}")
            ? rawTitle.replace(/\{quantity\}/gi, String(qty))
            : rawTitle;

          return (
            <div
              key={idx}
              onClick={() => setSelectedTierIndex(idx)}
              style={{
                position: "relative",
                display: "flex",
                flexDirection: display.layout === "grid" ? "column" : "row",
                alignItems: display.layout === "grid" ? "flex-start" : "center",
                justifyContent: "space-between",
                gap: display.layout === "grid" ? "8px" : "12px",
                padding: `${styles.cardPadding}px`,
                minHeight: `${(styles.cardPadding ?? 14) * 2 + 48}px`,
                boxSizing: "border-box",
                borderRadius: `${styles.borderRadius}px`,
                border: `${styles.borderWidth}px solid ${isSelected ? styles.activeBorderColor : styles.borderColor}`,
                background: isSelected ? styles.activeCardBg : styles.cardSurface,
                boxShadow: (() => {
                  const baseShadow =
                    styles.cardShadow === "none"
                      ? "none"
                      : styles.cardShadow === "elevated"
                        ? "0 10px 24px -4px rgba(0,0,0,0.14)"
                        : "0 2px 8px rgba(0,0,0,0.04)";
                  const extraRing = Math.max(0, (styles.activeBorderWidth || 2) - (styles.borderWidth ?? 1));
                  if (isSelected && extraRing > 0) {
                    const ring = `inset 0 0 0 ${extraRing}px ${styles.activeBorderColor}`;
                    return baseShadow !== "none" ? `${ring}, ${baseShadow}` : ring;
                  }
                  return baseShadow;
                })(),
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
            >
              {/* Optional Ribbon for Badge (e.g. Most popular) */}
              {display.showBadge && tier.badge && (
                <div
                  style={{
                    position: "absolute",
                    top: "-10px",
                    right: "14px",
                    background: styles.badgeBg,
                    color: styles.badgeTextColor,
                    fontSize: "10px",
                    fontWeight: 700,
                    padding: "2px 9px",
                    borderRadius: "12px",
                    letterSpacing: "0.02em",
                    boxShadow: "0 2px 4px rgba(0,0,0,0.18)",
                    zIndex: 2,
                    whiteSpace: "nowrap",
                  }}
                >
                  {tier.badge}
                </div>
              )}

              {/* Left Side: Radio + Title + Pill Label */}
              <div style={{ display: "flex", alignItems: display.layout === "grid" ? "flex-start" : "center", gap: display.layout === "grid" ? "8px" : "10px", width: display.layout === "grid" ? "100%" : "auto" }}>
                {display.showRadio && (
                  <div
                    style={{
                      width: "18px",
                      height: "18px",
                      borderRadius: "50%",
                      border: isSelected
                        ? `6px solid ${styles.radioColor}`
                        : `2px solid ${styles.borderColor}`,
                      background: "transparent",
                      boxSizing: "border-box",
                      flexShrink: 0,
                      marginTop: display.layout === "grid" ? "2px" : "0px",
                      transition: "border 0.15s ease",
                    }}
                  />
                )}
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                    <span style={{ fontSize: "14px", fontWeight: 700, color: styles.textColor }}>
                      {resolvedTitle}
                    </span>
                    {display.showTierPill && tier.label && (
                      <span
                        style={{
                          background: styles.pillBg,
                          color: styles.pillTextColor,
                          padding: "2px 8px",
                          borderRadius: "9999px",
                          fontSize: "11px",
                          fontWeight: 600,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {tier.label}
                      </span>
                    )}
                  </div>
                  {display.showUnitPrice && (
                    <div style={{ fontSize: "11px", color: styles.subTextColor, marginTop: "2px" }}>
                      {formatMoney(tierUnit, shopCurrency)} each
                    </div>
                  )}
                </div>
              </div>

              {/* Right Side: Total Price + Original Struck Price */}
              <div
                style={{
                  textAlign: display.layout === "grid" ? "left" : "right",
                  width: display.layout === "grid" ? "100%" : "auto",
                  borderTop: display.layout === "grid" ? `1px solid ${styles.borderColor}` : "none",
                  paddingTop: display.layout === "grid" ? "8px" : "0px",
                  marginTop: display.layout === "grid" ? "auto" : "0px",
                }}
              >
                <div
                  style={{
                    fontSize: "15px",
                    fontWeight: 700,
                    color: styles.priceColor,
                    letterSpacing: "-0.01em",
                  }}
                >
                  {formatMoney(tierTotal, shopCurrency)}
                </div>
                {display.showComparePrice && tierHasDiscount && (
                  <div
                    style={{
                      fontSize: "12px",
                      color: styles.comparePriceColor,
                      textDecoration: "line-through",
                      marginTop: "1px",
                    }}
                  >
                    {formatMoney(basePrice * qty, shopCurrency)}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer / CTA Button */}
      <div style={{ marginTop: "14px" }}>
        {display.showAddButton && (
          <button
            type="button"
            style={{
              width: "100%",
              background: styles.buttonBg,
              color: styles.buttonTextColor,
              border: "none",
              borderRadius: `${styles.buttonRadius}px`,
              padding:
                styles.buttonSize === "compact"
                  ? "10px 14px"
                  : styles.buttonSize === "large"
                    ? "15px 20px"
                    : "13px 16px",
              fontSize:
                styles.buttonSize === "compact"
                  ? "13px"
                  : styles.buttonSize === "large"
                    ? "15px"
                    : "14px",
              fontWeight: 700,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              boxShadow: "0 2px 4px rgba(0,0,0,0.08)",
              transition: "opacity 0.15s ease",
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
            <span>
              {customButtonText.replace(/\{quantity\}/gi, String(activeQty))} • {formatMoney(discountedTotal, shopCurrency)}
            </span>
          </button>
        )}

          {display.showSavings && savedAmount > 0 && (
            <div
              style={{
                marginTop: "8px",
                padding: "6px 8px",
                background: styles.savingsBg,
                borderRadius: "6px",
                textAlign: "center",
                fontSize: "11px",
                fontWeight: 700,
                color: styles.savingsTextColor,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "4px",
              }}
            >
              <span>🎉 Total Savings:</span>
              <span>{formatMoney(savedAmount, shopCurrency)}</span>
              <span>
                ({isFixed && originalTotal > 0 ? Math.min(100, Math.round((savedAmount / originalTotal) * 100)) : activeTier.value}% OFF)
              </span>
            </div>
          )}
          </div>
    </div>
  );

  if (asSection) {
    return cardContent;
  }

  return (
    <s-section slot="aside" heading="How widget looks">
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {/* Top Reference Bar: Page selector & View on Store link */}
        <s-stack
          direction="inline"
          alignItems={products.length > 1 ? "end" : "center"}
          justifyContent="space-between"
        >
          {products.length > 1 ? (
            <s-box inlineSize="48%">
              <s-select
                label="Page:"
                value={String(activeProductIndex)}
                onChange={(e) => setSelectedProductIndex(Number(e.target.value))}
                accessibilityLabel="Select product page preview"
              >
                {products.map((p, idx) => (
                  <s-option key={p.id || idx} value={String(idx)}>
                    {p.title}
                  </s-option>
                ))}
              </s-select>
            </s-box>
          ) : (
            <span style={{ fontSize: "11px", color: "#64748b", fontWeight: 500 }}>
              {products.length === 0 ? "Sample Preview" : "Live widget preview"}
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

        {cardContent}
      </div>
    </s-section>
  );
}
