/* eslint-disable react/prop-types */
import { useState, useMemo, useEffect } from "react";

function parsePrice(raw) {
  if (typeof raw === "number") return isNaN(raw) ? 0 : raw;
  if (!raw) return 0;
  const cleaned = String(raw).replace(/[^0-9.]/g, "");
  const val = parseFloat(cleaned);
  return isNaN(val) ? 0 : val;
}

function formatMoney(amount, currencyCode) {
  const num = parsePrice(amount);
  if (!currencyCode) return num.toFixed(2);
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: currencyCode }).format(num);
  } catch {
    return num.toFixed(2);
  }
}

export default function MixMatchWidgetPreview({
  title = "",
  widgetTitle = "",
  widgetSubtitle = "",
  minItems = 3,
  maxItems = 5,
  allowDuplicates = true,
  tiers = [],
  eligibleProducts = [],
  eligibleCollections = [],
  targetProducts = [],
  displayMode = "SPECIFIC_PRODUCTS",
  shopDomain = "",
  shopCurrency = "",
  asSection = false,
  widgetSettings = null,
}) {
  const safeMin = Math.max(1, parseInt(minItems, 10) || 3);
  const safeMax = Math.max(safeMin, parseInt(maxItems, 10) || safeMin);

  // Page selector state for "View on Store" & multi-product preview
  const [selectedTargetIndex, setSelectedTargetIndex] = useState(0);

  // Target list for Page selector:
  // - "ALL_ELIGIBLE": display all products selected in "Select Eligible Product(s)"
  // - "SPECIFIC_PRODUCTS": display the product(s) selected on "Specific product page"
  const activeTargetList = useMemo(() => {
    const eligiblePool = [
      ...(eligibleProducts || []).map((p) => ({ ...p, _targetType: "product" })),
      ...(eligibleCollections || []).map((c) => ({ ...c, _targetType: "collection" })),
    ];
    if (displayMode === "ALL_ELIGIBLE") {
      if (eligiblePool.length > 0) return eligiblePool;
      if (targetProducts && targetProducts.length > 0) {
        return targetProducts.map((p) => ({ ...p, _targetType: "product" }));
      }
      return [];
    }
    // Specific product page(s) (Anchor products)
    if (targetProducts && targetProducts.length > 0) {
      return targetProducts.map((p) => ({ ...p, _targetType: "product" }));
    }
    return eligiblePool;
  }, [displayMode, eligibleProducts, eligibleCollections, targetProducts]);

  // Reset index when switching displayMode
  useEffect(() => {
    setSelectedTargetIndex(0);
  }, [displayMode]);

  const activeTargetIndex = Math.min(
    Math.max(0, selectedTargetIndex),
    Math.max(0, activeTargetList.length - 1)
  );
  const currentPreviewProduct = activeTargetList[activeTargetIndex];

  const viewOnStoreUrl =
    shopDomain && currentPreviewProduct?.handle
      ? currentPreviewProduct._targetType === "collection"
        ? `https://${shopDomain}/collections/${currentPreviewProduct.handle}`
        : `https://${shopDomain}/products/${currentPreviewProduct.handle}`
      : null;

  // Track selected variant per product
  const [selectedVariants, setSelectedVariants] = useState({});

  // Products to display in eligible pool matching Storefront exactly
  const displayProducts = useMemo(() => {
    const list = [];
    if (eligibleProducts && eligibleProducts.length > 0) {
      eligibleProducts.forEach((p, idx) => {
        const prodPrice = parsePrice(p.price) || 20.0;
        const variants = (p.variants || []).map((v, vIdx) => ({
          id: String(v.id || `v-${idx}-${vIdx}`),
          title: v.title || `Option ${vIdx + 1}`,
          price: parsePrice(v.price) || prodPrice,
          image: v.image || p.image,
        }));
        list.push({
          id: String(p.id || `demo-prod-${idx}`),
          title: p.title || `Bundle Product ${idx + 1}`,
          price: prodPrice,
          image: p.image || "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-collection-1_large.png",
          variants,
        });
      });
    }
    if (eligibleCollections && eligibleCollections.length > 0) {
      eligibleCollections.forEach((c, idx) => {
        list.push(
          {
            id: `col-prod-${c.id || idx}-1`,
            title: `${c.title || "Collection"} - Sample Item 1`,
            price: 24.0,
            image: "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-collection-2_large.png",
            variants: [],
          },
          {
            id: `col-prod-${c.id || idx}-2`,
            title: `${c.title || "Collection"} - Sample Item 2`,
            price: 32.0,
            image: "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-collection-3_large.png",
            variants: [],
          }
        );
      });
    }
    if (list.length > 0) return list;

    // Default sample products matching storefront demo catalog
    return [
      {
        id: "demo-1",
        title: "Alpine Forest Snowboard",
        price: 459.0,
        image: "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-collection-1_large.png",
        variants: [],
      },
      {
        id: "demo-2",
        title: "Amber Glow Jar Candle",
        price: 26.0,
        image: "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-collection-2_large.png",
        variants: [],
      },
      {
        id: "demo-3",
        title: "Classic Straight-Leg Jeans - Indigo",
        price: 94.0,
        image: "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-collection-3_large.png",
        variants: [
          { id: "v-jeans-28", title: "28", price: 79.0 },
          { id: "v-jeans-30", title: "30", price: 94.0 },
          { id: "v-jeans-32", title: "32", price: 94.0 },
          { id: "v-jeans-34", title: "34", price: 94.0 },
        ],
      },
      {
        id: "demo-4",
        title: "Coastal Button-Up Shirt - Sage",
        price: 64.0,
        image: "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-collection-4_large.png",
        variants: [
          { id: "v-shirt-s", title: "S", price: 64.0 },
          { id: "v-shirt-m", title: "M", price: 64.0 },
          { id: "v-shirt-l", title: "L", price: 64.0 },
          { id: "v-shirt-xl", title: "XL", price: 69.0 },
        ],
      },
    ];
  }, [eligibleProducts, eligibleCollections]);

  // Initial box items: starts empty (0 items)
  const [selectedBoxItems, setSelectedBoxItems] = useState([]);

  const sortedTiers = useMemo(() => {
    const list = Array.isArray(tiers) && tiers.length > 0 ? tiers : [
      { items: 3, discountType: "PERCENTAGE", discountValue: 10, label: "Pick 3, save 10%" },
      { items: 4, discountType: "PERCENTAGE", discountValue: 15, label: "Pick 4, save 15%" },
      { items: 5, discountType: "PERCENTAGE", discountValue: 20, label: "Pick 5, save 20%" },
    ];
    return [...list]
      .map((t) => ({
        items: parseInt(t.items, 10) || 1,
        discountType: t.discountType || "PERCENTAGE",
        discountValue: parseFloat(t.discountValue) || 0,
        label: t.label || "",
      }))
      .sort((a, b) => a.items - b.items);
  }, [tiers]);

  const currentCount = selectedBoxItems.length;

  // Find active tier
  const activeTier = useMemo(() => {
    let matched = null;
    for (const t of sortedTiers) {
      if (currentCount >= t.items) {
        matched = t;
      }
    }
    return matched;
  }, [currentCount, sortedTiers]);

  // Find next tier
  const nextTier = useMemo(() => {
    for (const t of sortedTiers) {
      if (currentCount < t.items) {
        return t;
      }
    }
    return null;
  }, [currentCount, sortedTiers]);

  const handleVariantChange = (prodId, variantId) => {
    setSelectedVariants((prev) => ({ ...prev, [prodId]: variantId }));
  };

  const handleAddItem = (prod) => {
    if (selectedBoxItems.length >= safeMax) return;
    const isSelected = selectedBoxItems.some((item) => item.id === prod.id);
    if (!allowDuplicates && isSelected) return;

    const selectedVariantId = selectedVariants[prod.id] || (prod.variants?.[0]?.id ?? "");
    const selectedVariant = prod.variants?.find((v) => v.id === selectedVariantId);

    setSelectedBoxItems((prev) => [
      ...prev,
      {
        ...prod,
        variantId: selectedVariantId,
        variantTitle: selectedVariant?.title,
        price: selectedVariant?.price ?? prod.price,
        image: selectedVariant?.image || prod.image,
        boxSlotId: Date.now() + Math.random(),
      },
    ]);
  };

  const handleRemoveItem = (boxSlotId) => {
    setSelectedBoxItems((prev) => prev.filter((item) => item.boxSlotId !== boxSlotId));
  };

  // Pricing calculations
  const rawSubtotal = selectedBoxItems.reduce((acc, item) => acc + (item.price || 0), 0);
  let discountAmount = 0;
  if (activeTier) {
    if (activeTier.discountType === "PERCENTAGE") {
      discountAmount = (rawSubtotal * activeTier.discountValue) / 100;
    } else {
      discountAmount = Math.min(rawSubtotal, activeTier.discountValue);
    }
  }
  const finalTotal = Math.max(0, rawSubtotal - discountAmount);

  // Styles & Display Flags matching widget settings
  const st = widgetSettings?.styles || {};
  const dp = widgetSettings?.display || {};
  const cardSurface = st.cardSurface || "#ffffff";
  const itemCardBg = st.itemCardBg || "#ffffff";
  const borderColor = st.borderColor || "#e5e7eb";
  const borderWidth = st.borderWidth ?? 1;
  const borderRadius = st.borderRadius ?? 14;
  const cardPadding = st.cardPadding ?? 18;
  const cardShadow =
    st.cardShadow === "none"
      ? "none"
      : st.cardShadow === "elevated"
        ? "0 12px 28px -4px rgba(0,0,0,0.14), 0 4px 10px -2px rgba(0,0,0,0.06)"
        : "0 4px 20px -2px rgba(0,0,0,0.06), 0 2px 6px -1px rgba(0,0,0,0.03)";
  const headingColor = st.headingColor || "#0f172a";
  const headingSize = st.headingSize ?? 17;
  const headingWeight = Number(st.headingWeight) || 700;
  const primaryText = st.primaryText || st.primaryColor || "#0f172a";
  const mutedText = st.mutedText || "#64748b";
  const priceColor = st.priceColor || "#0f172a";
  const imageSize = st.imageSize ?? 48;
  const imageRadius = st.imageRadius ?? 8;
  const badgeBg = st.badgeBg || "#ede9fe";
  const badgeTextColor = st.badgeTextColor || "#6366f1";
  const slotBg = st.slotBg || "#f9fafb";
  const slotBorderColor = st.slotBorderColor || "#d1d5db";
  const progressColor = st.progressColor || "#10b981";
  const progressTrackColor = st.progressTrackColor || "#e5e7eb";
  const savingsBg = st.savingsBg || "#ecfdf5";
  const savingsTextColor = st.savingsTextColor || "#065f46";
  const buttonBg = st.buttonBg || "#111827";
  const buttonTextColor = st.buttonTextColor || "#ffffff";
  const buttonRadius = st.buttonRadius ?? 10;
  const buttonPadding =
    st.buttonSize === "compact" ? "10px 14px" : st.buttonSize === "large" ? "15px 22px" : "12px 18px";
  const buttonFontSize =
    st.buttonSize === "compact" ? "13px" : st.buttonSize === "large" ? "16px" : "14px";

  const showOuterBox = dp.showOuterBox !== false;
  const isListLayout = dp.layout === "list";
  const showTitle = dp.showWidgetTitle !== false;
  const showSubheading = dp.showSubheading !== false;
  const showDivider = dp.showDivider === true;
  const showTiers = dp.showTierPills !== false && sortedTiers.length > 0;
  const showProgressBar = dp.showProgressBar !== false;
  const showSlotNumbers = dp.showSlotNumbers !== false;
  const showItemThumbnails = dp.showItemThumbnails !== false;
  const showSavingsPill = dp.showSavingsPill !== false;
  const showButtonIcon = dp.showButtonIcon !== false;

  const progressPercent = Math.min(100, (currentCount / safeMax) * 100);

  let dynamicCtaText = `Add Box to Cart (${currentCount}/${safeMax})`;
  if (currentCount < safeMin) {
    dynamicCtaText = `Pick ${safeMin - currentCount} more item${safeMin - currentCount === 1 ? "" : "s"} to complete box`;
  } else if (widgetSettings?.content?.buttonText) {
    dynamicCtaText = widgetSettings.content.buttonText
      .replace(/\{current\}/gi, String(currentCount))
      .replace(/\{max\}/gi, String(safeMax));
  }

  const cardContent = (
    <div
      style={{
        background: showOuterBox ? cardSurface : "transparent",
        border: showOuterBox ? `${borderWidth}px solid ${borderColor}` : "none",
        borderRadius: showOuterBox ? `${borderRadius}px` : "0px",
        padding: showOuterBox ? `${cardPadding}px` : "0px",
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
        boxShadow: showOuterBox ? cardShadow : "none",
        color: primaryText,
        boxSizing: "border-box",
        width: "100%",
      }}
    >
      {/* Header */}
      {(showTitle || showSubheading || showDivider) && (
        <div style={{ marginBottom: "14px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              {(showTitle || showDivider) && (
                <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: showSubheading ? "4px" : "0" }}>
                  {showTitle && (
                    <h3 style={{ margin: 0, fontSize: `${asSection ? headingSize : Math.min(Number(headingSize) || 17, 14)}px`, fontWeight: headingWeight, color: headingColor, lineHeight: "1.3", minWidth: 0, overflowWrap: "anywhere", wordBreak: "break-word" }}>
                      {(() => {
                        const globalHeading = widgetSettings?.content?.heading || "{widgettitle}";
                        const offerHeading = widgetTitle?.trim() || title?.trim() || "Build Your Custom Box";
                        return globalHeading.includes("{widgettitle}")
                          ? globalHeading.replace(/\{widgettitle\}/gi, offerHeading)
                          : globalHeading;
                      })()}
                    </h3>
                  )}
                  {showDivider && (
                    <div style={{ flex: 1, height: "1px", background: borderColor }} />
                  )}
                </div>
              )}
              {showSubheading && (
                <p style={{ margin: 0, fontSize: asSection ? "13px" : "11.5px", color: mutedText, lineHeight: "1.4", minWidth: 0, overflowWrap: "anywhere", wordBreak: "break-word" }}>
                  {widgetSubtitle?.trim() || "Select your favorite items to fill your box and unlock bundle savings."}
                </p>
              )}
            </div>
            <span
              style={{
                display: "inline-block",
                background: badgeBg,
                color: badgeTextColor,
                fontSize: asSection ? "12px" : "11px",
                fontWeight: "600",
                padding: asSection ? "4px 10px" : "3px 8px",
                borderRadius: "12px",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              {currentCount}/{safeMax} Items
            </span>
          </div>

          {/* Tiers Pills */}
          {showTiers && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "14px" }}>
              {sortedTiers.map((t, idx) => {
                const isCurrent = activeTier?.items === t.items;
                return (
                  <div
                    key={idx}
                    style={{
                      fontSize: "11px",
                      fontWeight: "700",
                      padding: "4px 9px",
                      borderRadius: "999px",
                      border: `1px solid ${isCurrent ? badgeTextColor : borderColor}`,
                      background: isCurrent ? badgeBg : slotBg,
                      color: isCurrent ? badgeTextColor : mutedText,
                      transition: "all 0.2s ease",
                    }}
                  >
                    {t.label || (t.discountType === "PERCENTAGE" ? `Pick ${t.items}, save ${t.discountValue}%` : `Pick ${t.items}, save ${formatMoney(t.discountValue, shopCurrency)}`)}
                  </div>
                );
              })}
            </div>
          )}

          {/* Progress Bar */}
          {showProgressBar && (
            <div style={{ marginTop: "14px", marginBottom: "4px" }}>
              <div
                style={{
                  height: "8px",
                  background: progressTrackColor,
                  borderRadius: "9999px",
                  overflow: "hidden",
                  position: "relative",
                  width: "100%",
                }}
              >
                <div
                  style={{
                    width: `${progressPercent}%`,
                    height: "100%",
                    background: progressColor,
                    borderRadius: "9999px",
                    transition: "width 0.35s ease",
                  }}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: "6px", fontSize: "12px", color: mutedText }}>
                <span>
                  {nextTier ? (
                    <>
                      Add {nextTier.items - currentCount} more to unlock{" "}
                      <strong>{nextTier.discountType === "PERCENTAGE" ? `${nextTier.discountValue}% OFF` : `${formatMoney(nextTier.discountValue, shopCurrency)} OFF`}</strong>
                    </>
                  ) : activeTier ? (
                    <span style={{ color: progressColor, fontWeight: "600" }}>
                      {widgetSettings?.content?.completedMessage || "Box complete! Bundle discount applied at checkout."}
                    </span>
                  ) : (
                    `Add ${safeMin - currentCount} more to unlock 10% OFF`
                  )}
                </span>
                <span style={{ fontWeight: "600" }}>{currentCount} / {safeMax}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Box Slots Area */}
      <div style={{ marginBottom: "18px" }}>
        <div
          style={{
            fontSize: "11px",
            fontWeight: "700",
            textTransform: "uppercase",
            letterSpacing: "0.5px",
            color: mutedText,
            marginBottom: "8px",
          }}
        >
          YOUR CUSTOM BOX
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${Math.min(safeMax, 6)}, minmax(0, 1fr))`,
            gap: "8px",
          }}
        >
          {Array.from({ length: safeMax }).map((_, slotIdx) => {
            const item = selectedBoxItems[slotIdx];
            const isMinRequirement = slotIdx < safeMin;

            if (item) {
              return (
                <div
                  key={item.boxSlotId || slotIdx}
                  style={{
                    position: "relative",
                    aspectRatio: "1",
                    borderRadius: "8px",
                    border: `1.5px solid ${primaryText}`,
                    background: itemCardBg,
                    overflow: "hidden",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {showItemThumbnails && item.image ? (
                    <img
                      src={item.image}
                      alt={item.title}
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    />
                  ) : (
                    <span style={{ fontSize: "10px", fontWeight: 600, color: primaryText, textAlign: "center", padding: "2px" }}>
                      {(item.title || "").split(" ")[0] || "Item"}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(item.boxSlotId)}
                    title="Remove item"
                    style={{
                      position: "absolute",
                      top: "2px",
                      right: "2px",
                      width: "18px",
                      height: "18px",
                      borderRadius: "50%",
                      background: "rgba(0, 0, 0, 0.65)",
                      color: "#ffffff",
                      border: "none",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "12px",
                      lineHeight: 1,
                      padding: 0,
                    }}
                  >
                    ×
                  </button>
                </div>
              );
            }

            return (
              <div
                key={slotIdx}
                style={{
                  aspectRatio: "1",
                  borderRadius: "8px",
                  border: `1.5px dashed ${isMinRequirement ? slotBorderColor : borderColor}`,
                  background: slotBg,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  color: mutedText,
                  fontSize: "11px",
                  fontWeight: "500",
                }}
              >
                {showSlotNumbers && <span>{slotIdx + 1}</span>}
                {isMinRequirement && (
                  <span style={{ fontSize: "9px", color: "#d97706", marginTop: "2px", fontWeight: "600" }}>
                    Req
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Choose Items to Fill Your Box */}
      <div style={{ marginBottom: "18px" }}>
        <div
          style={{
            fontSize: "11px",
            fontWeight: "700",
            textTransform: "uppercase",
            letterSpacing: "0.5px",
            color: mutedText,
            marginBottom: "8px",
          }}
        >
          CHOOSE ITEMS TO FILL YOUR BOX
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: isListLayout ? "1fr" : "repeat(auto-fill, minmax(230px, 1fr))",
            gap: "10px",
            maxHeight: "360px",
            overflowY: "auto",
            paddingRight: "4px",
          }}
        >
          {displayProducts.map((prod) => {
            const isSelected = selectedBoxItems.some((item) => item.id === prod.id);
            const isFull = selectedBoxItems.length >= safeMax;
            const canAdd = !isFull && (allowDuplicates || !isSelected);
            const countInBox = selectedBoxItems.filter((item) => item.id === prod.id).length;

            const selectedVariantId = selectedVariants[prod.id] || (prod.variants?.[0]?.id ?? "");
            const selectedVariant = prod.variants?.find((v) => v.id === selectedVariantId);
            const currentPrice = selectedVariant?.price ?? prod.price;
            const currentImg = selectedVariant?.image || prod.image;

            return (
              <div
                key={prod.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  padding: "8px 10px",
                  borderRadius: `${Math.max(6, borderRadius - 4)}px`,
                  border: `1px solid ${isSelected ? badgeTextColor : borderColor}`,
                  background: itemCardBg,
                  transition: "border-color 0.2s ease, background 0.2s ease",
                  boxSizing: "border-box",
                  width: "100%",
                }}
              >
                {showItemThumbnails && (
                  <div
                    style={{
                      width: `${imageSize}px`,
                      height: `${imageSize}px`,
                      borderRadius: `${imageRadius}px`,
                      overflow: "hidden",
                      background: slotBg,
                      flexShrink: 0,
                    }}
                  >
                    <img
                      src={currentImg}
                      alt={prod.title}
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    />
                  </div>
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: "13px",
                      fontWeight: "600",
                      color: primaryText,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      lineHeight: "1.3",
                    }}
                    title={prod.title}
                  >
                    {prod.title}
                  </div>
                  <div style={{ fontSize: "12px", fontWeight: "700", color: priceColor, marginTop: "1px" }}>
                    {formatMoney(currentPrice, shopCurrency)}
                  </div>
                  {prod.variants && prod.variants.length > 1 && (
                    <select
                      value={selectedVariantId}
                      onChange={(e) => handleVariantChange(prod.id, e.target.value)}
                      style={{
                        display: "block",
                        width: "100%",
                        maxWidth: "100%",
                        boxSizing: "border-box",
                        marginTop: "4px",
                        fontSize: "11px",
                        fontWeight: "500",
                        lineHeight: "1.4",
                        color: primaryText,
                        backgroundColor: itemCardBg,
                        backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3E%3Cpath stroke='%239ca3af' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3E%3C/svg%3E")`,
                        backgroundPosition: "right 14px center",
                        backgroundRepeat: "no-repeat",
                        backgroundSize: "13px 13px",
                        border: `1px solid ${borderColor}`,
                        borderRadius: "44px",
                        padding: "5px 32px 5px 14px",
                        appearance: "none",
                        WebkitAppearance: "none",
                        MozAppearance: "none",
                        cursor: "pointer",
                        outline: "none",
                        transition: "border-color 0.15s ease, box-shadow 0.15s ease",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                      }}
                    >
                      {prod.variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.title} - {formatMoney(v.price ?? prod.price, shopCurrency)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleAddItem(prod)}
                  disabled={!canAdd}
                  style={{
                    padding: "6px 12px",
                    fontSize: "12px",
                    fontWeight: "600",
                    borderRadius: `${Math.max(4, buttonRadius - 4)}px`,
                    border: "none",
                    background: !canAdd
                      ? "#e5e7eb"
                      : countInBox > 0
                      ? badgeTextColor
                      : buttonBg,
                    color: !canAdd ? "#9ca3af" : countInBox > 0 ? "#ffffff" : buttonTextColor,
                    cursor: canAdd ? "pointer" : "not-allowed",
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                    transition: "background 0.2s ease, opacity 0.2s ease",
                  }}
                >
                  {countInBox > 0 && allowDuplicates
                    ? `+ Add (${countInBox})`
                    : isSelected && !allowDuplicates
                    ? "Added"
                    : "+ Add"}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Summary and CTA - EXACT STOREFRONT MATCH */}
      <div
        style={{
          borderTop: `1px solid ${borderColor}`,
          paddingTop: "14px",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <div style={{ fontSize: "15px", fontWeight: "700", color: priceColor }}>
            Total: {formatMoney(finalTotal, shopCurrency)}
          </div>
          {discountAmount > 0 && showSavingsPill && (
            <div style={{ fontSize: "12px", background: savingsBg, color: savingsTextColor, padding: "4px 10px", borderRadius: "6px", fontWeight: "700" }}>
              Bundle Discount: -{formatMoney(discountAmount, shopCurrency)}
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={currentCount < safeMin}
          style={{
            width: "100%",
            padding: buttonPadding,
            fontSize: buttonFontSize,
            fontWeight: "700",
            borderRadius: `${buttonRadius}px`,
            border: "none",
            background: currentCount >= safeMin ? buttonBg : "#9ca3af",
            color: buttonTextColor,
            cursor: currentCount >= safeMin ? "pointer" : "not-allowed",
            transition: "background 0.2s ease",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "8px",
          }}
        >
          {showButtonIcon && (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
          )}
          {dynamicCtaText}
        </button>
      </div>
    </div>
  );

  if (asSection) {
    return cardContent;
  }

  return (
    <s-section slot="aside" heading="How widget looks">
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {/* Top Reference Bar: Page selector & View on Store link (matching Volume, Selected, & BOGO previews) */}
        <s-stack
          direction="inline"
          alignItems={activeTargetList.length > 1 ? "end" : "center"}
          justifyContent="space-between"
        >
          {activeTargetList.length > 1 ? (
            <s-box inlineSize="48%">
              <s-select
                label="Page:"
                value={String(activeTargetIndex)}
                onChange={(e) => setSelectedTargetIndex(Number(e.target.value))}
                accessibilityLabel="Select product page preview"
              >
                {activeTargetList.map((p, idx) => (
                  <s-option key={p.id || idx} value={String(idx)}>
                    {p.title}
                  </s-option>
                ))}
              </s-select>
            </s-box>
          ) : (
            <span style={{ fontSize: "11px", color: "#64748b", fontWeight: 500 }}>
              {activeTargetList.length === 0 ? "Sample Preview" : "Live widget preview"}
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
