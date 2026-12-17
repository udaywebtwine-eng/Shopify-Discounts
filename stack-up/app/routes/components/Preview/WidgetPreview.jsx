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
  if (!shopCurrency) return num.toFixed(2);
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: shopCurrency,
    }).format(num);
  } catch {
    return num.toFixed(2);
  }
}

/**
 * Live Widget Preview Component
 * Uses the exact saved widget styling and structure (from customize settings / shop metafield).
 */
export default function WidgetPreview({
  title = "",
  widgetTitle = "",
  percentage = 10,
  mainProducts = [],
  subProducts = [],
  shopDomain = "",
  shopCurrency = "",
  widgetSettings = null,
}) {
  const [selectedMainIndex, setSelectedMainIndex] = useState(0);

  // Fallback defaults matching saved widget settings
  const styles = {
    cardSurface: widgetSettings?.styles?.cardSurface || "#ffffff",
    itemCardBg: widgetSettings?.styles?.itemCardBg || "#ffffff",
    borderColor: widgetSettings?.styles?.borderColor || "#e2e8f0",
    borderWidth: widgetSettings?.styles?.borderWidth ?? 1,
    borderRadius: widgetSettings?.styles?.borderRadius ?? 12,
    cardShadow: widgetSettings?.styles?.cardShadow || "soft",
    headingColor: widgetSettings?.styles?.headingColor || "#0f172a",
    headingWeight: widgetSettings?.styles?.headingWeight || "700",
    textColor: widgetSettings?.styles?.textColor || "#0f172a",
    subTextColor: widgetSettings?.styles?.subTextColor || "#64748b",
    priceColor: widgetSettings?.styles?.priceColor || "#0f172a",
    comparePriceColor: widgetSettings?.styles?.comparePriceColor || "#94a3b8",
    imageRadius: widgetSettings?.styles?.imageRadius ?? 5,
    plusIconBg: widgetSettings?.styles?.plusIconBg || "#f8fafc",
    plusIconColor: widgetSettings?.styles?.plusIconColor || "#475569",
    totalBoxBg: widgetSettings?.styles?.totalBoxBg || "#f8fafc",
    totalBoxBorderColor: widgetSettings?.styles?.totalBoxBorderColor || widgetSettings?.styles?.borderColor || "#f1f5f9",
    badgeBg: widgetSettings?.styles?.badgeBg || "#ede9fe",
    badgeTextColor: widgetSettings?.styles?.badgeTextColor || "#6d28d9",
    buttonBg: widgetSettings?.styles?.buttonBg || "#0f172a",
    buttonTextColor: widgetSettings?.styles?.buttonTextColor || "#ffffff",
    buttonRadius: widgetSettings?.styles?.buttonRadius ?? Math.max(6, (widgetSettings?.styles?.borderRadius ?? 12) - 4),
  };

  const rawHeading = widgetSettings?.content?.heading;
  const globalHeading = (!rawHeading || rawHeading === "Frequently Bought Together")
    ? "{widgettitle}"
    : rawHeading;
  const offerHeading = widgetTitle?.trim() || "Frequently Bought Together";
  const baseHeading = globalHeading.includes("{widgettitle}")
    ? globalHeading.replace(/{widgettitle}/gi, offerHeading)
    : globalHeading;

  const resolvedHeading = baseHeading
    .replace(/{widgetname}/gi, title || "Bundle")
    .replace(/{offername}/gi, title || "Bundle")
    .replace(/{percentage}/gi, String(percentage || "0"));

  const content = {
    heading: resolvedHeading,
    buttonText: widgetSettings?.content?.buttonText || "Add in cart",
    subProductLabel: widgetSettings?.content?.subProductLabel || "Pair with:",
  };

  const display = {
    showWidgetTitle: widgetSettings?.display?.showWidgetTitle !== false,
    showImages: widgetSettings?.display?.showImages !== false,
    showSubProductLabel: widgetSettings?.display?.showSubProductLabel !== false,
    showTotalBox: widgetSettings?.display?.showTotalBox !== false,
    showComparePrice: widgetSettings?.display?.showComparePrice !== false,
    showPlusIcon: widgetSettings?.display?.showPlusIcon !== false,
    showSaleBadge: widgetSettings?.display?.showSaleBadge !== false,
  };

  const discountVal = Math.min(100, Math.max(0, parseFloat(percentage) || 0));

  // Active Main Product
  const activeMain = mainProducts.length > 0
    ? mainProducts[Math.min(selectedMainIndex, mainProducts.length - 1)]
    : {
      id: "sample-main",
      title: "Black Blazer Jacket",
      price: 69,
      quantity: 2,
      image: "",
      isSample: true,
    };

  // Active Sub Products
  const activeSubs = subProducts.length > 0
    ? subProducts
    : [
      {
        id: "sample-sub-1",
        title: "Split-Front Denim Skirt",
        price: 113.24,
        quantity: 1,
        image: "",
        isSample: true,
      },
      {
        id: "sample-sub-2",
        title: "Wool Shirt Jacket",
        price: 169,
        quantity: 2,
        image: "",
        isSample: true,
      },
    ];

  const mainQty = Math.max(1, parseInt(activeMain?.quantity, 10) || 1);
  const mainUnitPrice = parsePrice(activeMain?.price || 69);
  const mainLinePrice = mainUnitPrice * mainQty;

  // Calculate Sub Products Prices
  let totalSubOriginal = 0;
  activeSubs.forEach((sub) => {
    const subQty = Math.max(1, parseInt(sub?.quantity, 10) || 1);
    const subUnitPrice = parsePrice(sub?.price || 50);
    totalSubOriginal += subUnitPrice * subQty;
  });

  const originalTotal = mainLinePrice + totalSubOriginal;
  const discountMultiplier = discountVal > 0 ? (100 - discountVal) / 100 : 1;
  const finalTotal = originalTotal * discountMultiplier;
  const savings = originalTotal - finalTotal;

  const totalItemsCount = mainQty + activeSubs.reduce((acc, sub) => acc + (parseInt(sub.quantity, 10) || 1), 0);

  // Storefront preview link
  const productHandle = activeMain?.handle;
  const cleanShop = shopDomain ? shopDomain.replace(/^https?:\/\//, "") : "";
  const viewOnStoreUrl = cleanShop && productHandle
    ? `https://${cleanShop}/products/${productHandle}`
    : cleanShop
      ? `https://${cleanShop}`
      : null;

  return (
    <s-section slot="aside" heading="How widget looks">
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {/* Top Reference Bar: Page selector & View on Store link */}
        <s-stack
          direction="inline"
          alignItems={mainProducts.length > 1 ? "end" : "center"}
          justifyContent="space-between"
        >
          {mainProducts.length > 1 ? (
            <s-box inlineSize="48%">
              <s-select
                label="Page:"
                value={String(selectedMainIndex)}
                onChange={(e) => setSelectedMainIndex(Number(e.target.value))}
                accessibilityLabel="Select product page preview"
              >
                {mainProducts.map((p, idx) => (
                  <s-option key={p.id || idx} value={String(idx)}>
                    {p.title}
                  </s-option>
                ))}
              </s-select>
            </s-box>
          ) : (
            <span style={{ fontSize: "11px", color: "#64748b", fontWeight: 500 }}>
              {activeMain.isSample ? "Showing sample preview" : "Live widget preview"}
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

        {/* Storefront Widget Card (Matches saved styling, compact reference) */}
        <div
          style={{
            background: styles.cardSurface,
            border: `${styles.borderWidth}px solid ${styles.borderColor}`,
            borderRadius: `${Math.max(8, styles.borderRadius - 2)}px`,
            padding: "10px",
            display: "flex",
            flexDirection: "column",
            gap: "6px",
            boxSizing: "border-box",
            boxShadow:
              styles.cardShadow === "none"
                ? "none"
                : styles.cardShadow === "elevated"
                  ? "0 8px 20px -4px rgba(0,0,0,0.16)"
                  : "0 2px 8px rgba(0,0,0,0.04)",
          }}
        >
          {/* Widget Heading */}
          {display.showWidgetTitle && (
            <div
              style={{
                fontSize: "12px",
                fontWeight: Number(styles.headingWeight) || 700,
                color: styles.headingColor,
                lineHeight: 1.3,
                minWidth: 0,
                overflowWrap: "anywhere",
                wordBreak: "break-word",
                paddingBottom: "1px",
              }}
            >
              <span>{content.heading}</span>
            </div>
          )}

          {/* Product Stack */}
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {/* 1. Main Product Card */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "7px",
                padding: "6px 8px",
                background: styles.itemCardBg,
                border: `1px solid ${styles.borderColor}`,
                borderRadius: `${Math.max(5, styles.borderRadius - 6)}px`,
              }}
            >
              {/* Checkbox */}
              <div
                style={{
                  width: "15px",
                  height: "15px",
                  borderRadius: "3px",
                  background: styles.buttonBg,
                  color: styles.buttonTextColor,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <svg width="8" height="6" viewBox="0 0 11 9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="1.5 4.5 4 7 9.5 1.5" />
                </svg>
              </div>

              {/* Thumb */}
              {display.showImages && (
                <div
                  style={{
                    width: "34px",
                    height: "34px",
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
                  {activeMain.image ? (
                    <img
                      src={activeMain.image}
                      alt={activeMain.title}
                      style={{ width: "100%", height: "100%", objectFit: "contain" }}
                    />
                  ) : (
                    <span style={{ fontSize: "14px" }}>👕</span>
                  )}
                </div>
              )}

              {/* Title & Qty Pill */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: "11px",
                    fontWeight: 600,
                    color: styles.textColor,
                    lineHeight: 1.25,
                    wordBreak: "break-word",
                  }}
                  title={activeMain.title}
                >
                  {activeMain.title}
                </div>
                {mainQty > 1 && (
                  <div style={{ marginTop: "2px" }}>
                    <span
                      style={{
                        fontSize: "9px",
                        fontWeight: 600,
                        background: styles.totalBoxBg,
                        color: styles.subTextColor,
                        padding: "1px 5px",
                        borderRadius: "8px",
                        border: `1px solid ${styles.borderColor}`,
                      }}
                    >
                      Qty: {mainQty}
                    </span>
                  </div>
                )}
              </div>

              {/* Price */}
              <div style={{ textAlign: "right", flexShrink: 0 }}>
                <div style={{ fontSize: "11px", fontWeight: 700, color: styles.priceColor }}>
                  {formatMoney(mainLinePrice, shopCurrency)}
                </div>
                {mainQty > 1 && (
                  <div style={{ fontSize: "9px", color: styles.subTextColor }}>
                    ({formatMoney(mainUnitPrice, shopCurrency)} each)
                  </div>
                )}
              </div>
            </div>

            {/* Single Plus Separator between Main and Sub Products */}
            {activeSubs.length > 0 && display.showPlusIcon && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  margin: "-2px 0",
                }}
              >
                <div style={{ flex: 1, height: "1px", background: "#f1f5f9" }} />
                <div
                  style={{
                    width: "16px",
                    height: "16px",
                    borderRadius: "50%",
                    background: styles.plusIconBg,
                    color: styles.plusIconColor,
                    border: `1px solid ${styles.borderColor}`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "10px",
                    fontWeight: "bold",
                    flexShrink: 0,
                  }}
                >
                  +
                </div>
                <div style={{ flex: 1, height: "1px", background: "#f1f5f9" }} />
              </div>
            )}

            {/* 2. Sub Products List (NO plus icons between subproducts!) */}
            {activeSubs.map((sub, idx) => {
              const subQty = Math.max(1, parseInt(sub?.quantity, 10) || 1);
              const subUnitPrice = parsePrice(sub?.price || 50);
              const subLinePrice = subUnitPrice * subQty;

              return (
                <div
                  key={sub.id || idx}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "7px",
                    padding: "6px 8px",
                    background: styles.itemCardBg,
                    border: `1px solid ${styles.borderColor}`,
                    borderRadius: `${Math.max(5, styles.borderRadius - 6)}px`,
                  }}
                >
                  {/* Checkbox */}
                  <div
                    style={{
                      width: "15px",
                      height: "15px",
                      borderRadius: "3px",
                      background: styles.buttonBg,
                      color: styles.buttonTextColor,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <svg width="8" height="6" viewBox="0 0 11 9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="1.5 4.5 4 7 9.5 1.5" />
                    </svg>
                  </div>

                  {/* Thumb */}
                  {display.showImages && (
                    <div
                      style={{
                        width: "34px",
                        height: "34px",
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
                      {sub.image ? (
                        <img
                          src={sub.image}
                          alt={sub.title}
                          style={{ width: "100%", height: "100%", objectFit: "contain" }}
                        />
                      ) : (
                        <span style={{ fontSize: "14px" }}>🎁</span>
                      )}
                    </div>
                  )}

                  {/* Title & Qty Pill (identical to storefront widget) */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {display.showSubProductLabel && content.subProductLabel && (
                      <div style={{ fontSize: "8.5px", fontWeight: 700, color: styles.subTextColor, textTransform: "uppercase", letterSpacing: "0.04em" }}>
                        {content.subProductLabel}
                      </div>
                    )}
                    <div
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        color: styles.textColor,
                        lineHeight: 1.25,
                        wordBreak: "break-word",
                      }}
                      title={sub.title}
                    >
                      {sub.title}
                    </div>
                    {subQty > 1 && (
                      <div style={{ marginTop: "2px" }}>
                        <span
                          style={{
                            fontSize: "9px",
                            fontWeight: 600,
                            background: styles.totalBoxBg,
                            color: styles.subTextColor,
                            padding: "1px 5px",
                            borderRadius: "8px",
                            border: `1px solid ${styles.borderColor}`,
                          }}
                        >
                          Qty: {subQty}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Price */}
                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    <div style={{ fontSize: "11px", fontWeight: 700, color: styles.priceColor }}>
                      {formatMoney(subLinePrice, shopCurrency)}
                    </div>
                    {subQty > 1 && (
                      <div style={{ fontSize: "9px", color: styles.subTextColor }}>
                        ({formatMoney(subUnitPrice, shopCurrency)} each)
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* BUNDLE SUBTOTAL Box */}
          {display.showTotalBox && (
            <div
              style={{
                padding: "7px 9px",
                background: styles.totalBoxBg,
                border: `1px solid ${styles.totalBoxBorderColor}`,
                borderRadius: `${Math.max(5, styles.borderRadius - 6)}px`,
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "6px",
                marginTop: "2px",
                boxSizing: "border-box",
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: "9px",
                    fontWeight: 600,
                    color: styles.subTextColor,
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                  }}
                >
                  BUNDLE SUBTOTAL
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "5px", marginTop: "1px" }}>
                  <span style={{ fontSize: "14px", fontWeight: 800, color: styles.priceColor }}>
                    {formatMoney(finalTotal, shopCurrency)}
                  </span>
                  {discountVal > 0 && display.showComparePrice && (
                    <span
                      style={{
                        fontSize: "10px",
                        color: styles.comparePriceColor,
                        textDecoration: "line-through",
                      }}
                    >
                      {formatMoney(originalTotal, shopCurrency)}
                    </span>
                  )}
                </div>
              </div>

              {discountVal > 0 && display.showSaleBadge && (
                <span
                  style={{
                    background: styles.badgeBg,
                    color: styles.badgeTextColor,
                    fontSize: "9px",
                    fontWeight: 700,
                    padding: "3px 7px",
                    borderRadius: "12px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "3px",
                    maxWidth: "100%",
                  }}
                >
                  <span>
                    Save {formatMoney(savings, shopCurrency)} ({discountVal}% OFF)
                  </span>
                </span>
              )}
            </div>
          )}

          {/* Add to Cart Button */}
          <button
            type="button"
            style={{
              width: "100%",
              height: "32px",
              padding: "0 12px",
              background: styles.buttonBg,
              color: styles.buttonTextColor,
              borderRadius: `${styles.buttonRadius}px`,
              border: "none",
              fontWeight: 700,
              fontSize: "11px",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "5px",
              boxShadow: "0 1px 4px rgba(0, 0, 0, 0.08)",
              marginTop: "2px",
            }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
            <span>
              {content.buttonText && content.buttonText !== "Add Both to Cart"
                ? content.buttonText
                : `Add ${totalItemsCount} items in cart`}
            </span>
          </button>
        </div>

        {/* Widget Settings link */}
        <div style={{ textAlign: "center", display: "flex", justifyContent: "center" }}>
          <s-link href="/app/customize/paired">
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
