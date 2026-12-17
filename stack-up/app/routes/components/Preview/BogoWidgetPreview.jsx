import { useState, useMemo } from "react";
import { formatMoney } from "../../../utils/currency";

function parsePrice(raw) {
  if (typeof raw === "number") return isNaN(raw) ? 0 : raw;
  if (!raw) return 0;
  const cleaned = String(raw).replace(/[^0-9.]/g, "");
  const val = parseFloat(cleaned);
  return isNaN(val) ? 0 : val;
}

export default function BogoWidgetPreview({
  dealType = "BOGO", // "BOGO" | "BUY_X_GET_X" | "BUY_X_GET_Y"
  buyQty = 1,
  getQty = 1,
  buyProducts = [],
  getProducts = [],
  discountType = "PERCENTAGE", // "PERCENTAGE" | "FIXED_AMOUNT"
  discountValue = 100,
  sameItem = true,
  widgetTitle = "",
  widgetSettings = null,
  shopDomain = "",
  shopCurrency = "",
  asSection = true,
}) {
  const [selectedProductIndex, setSelectedProductIndex] = useState(0);
  const [selectedBuyVariantId, setSelectedBuyVariantId] = useState("");
  const [selectedGetVariantId, setSelectedGetVariantId] = useState("");

  // Settings with fallbacks
  const styles = {
    cardSurface: widgetSettings?.styles?.cardSurface || "#ffffff",
    itemCardBg: widgetSettings?.styles?.itemCardBg || "#ffffff",
    borderColor: widgetSettings?.styles?.borderColor || "#e5e7eb",
    borderWidth: widgetSettings?.styles?.borderWidth ?? 1,
    borderRadius: widgetSettings?.styles?.borderRadius ?? 12,
    cardPadding: widgetSettings?.styles?.cardPadding ?? 16,
    cardShadow: widgetSettings?.styles?.cardShadow || "soft",
    headingColor: widgetSettings?.styles?.headingColor || "#0f172a",
    headingSize: widgetSettings?.styles?.headingSize ?? 15,
    headingWeight: widgetSettings?.styles?.headingWeight || "700",
    textColor: widgetSettings?.styles?.textColor || "#0f172a",
    subTextColor: widgetSettings?.styles?.subTextColor || "#64748b",
    priceColor: widgetSettings?.styles?.priceColor || "#0f172a",
    comparePriceColor: widgetSettings?.styles?.comparePriceColor || "#94a3b8",
    tagBg: widgetSettings?.styles?.tagBg || "#f1f5f9",
    tagTextColor: widgetSettings?.styles?.tagTextColor || "#334155",
    badgeBg: widgetSettings?.styles?.badgeBg || "#ede9fe",
    badgeTextColor: widgetSettings?.styles?.badgeTextColor || "#6366f1",
    plusBg: widgetSettings?.styles?.plusBg || widgetSettings?.styles?.badgeBg || "#ede9fe",
    plusColor: widgetSettings?.styles?.plusColor || widgetSettings?.styles?.badgeTextColor || "#6366f1",
    totalBoxBg: widgetSettings?.styles?.totalBoxBg || "#f9fafb",
    totalBoxBorderColor: widgetSettings?.styles?.totalBoxBorderColor || widgetSettings?.styles?.borderColor || "#e5e7eb",
    imageRadius: widgetSettings?.styles?.imageRadius ?? 6,
    imageSize: widgetSettings?.styles?.imageSize || "md",
    buttonBg: widgetSettings?.styles?.buttonBg || "#1f2937",
    buttonTextColor: widgetSettings?.styles?.buttonTextColor || "#ffffff",
    buttonBorderRadius: widgetSettings?.styles?.buttonBorderRadius ?? 8,
    buttonSize: widgetSettings?.styles?.buttonSize || "medium",
  };

  const display = {
    layout: widgetSettings?.display?.layout || "list",
    showOuterBox: widgetSettings?.display?.showOuterBox !== false,
    showWidgetTitle: widgetSettings?.display?.showWidgetTitle !== false,
    showDivider: widgetSettings?.display?.showDivider !== false,
    showImages: widgetSettings?.display?.showImages !== false,
    showStepTags: widgetSettings?.display?.showStepTags !== false,
    showPlusIcon: widgetSettings?.display?.showPlusIcon !== false,
    showBadge: widgetSettings?.display?.showBadge !== false,
    showComparePrice: widgetSettings?.display?.showComparePrice !== false,
    showSavings: widgetSettings?.display?.showSavings !== false,
  };
  const previewImagePx = styles.imageSize === "sm" ? 36 : styles.imageSize === "lg" ? 54 : 44;
  // Narrow offer-form aside (~320px) stacks vertically to prevent 2-column overflow, matching storefront < 540px.
  const isGridLayout = false;

  const parsedBuyQty = Math.max(1, Number(buyQty) || 1);
  const parsedGetQty = Math.max(1, Number(getQty) || 1);
  const parsedDiscountValue = dealType === "BOGO" ? 100 : Math.max(0, Number(discountValue) || 0);

  // Active Buy product
  const activeProductIndex = Math.min(
    Math.max(0, selectedProductIndex),
    Math.max(0, buyProducts.length - 1)
  );

  const activeBuyProduct = buyProducts[activeProductIndex] || {
    id: "preview-buy",
    title: "Afterglow Block-Heel Sandals - Black",
    price: "85.00",
    image: "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-lifestyle-1_large.png",
    handle: "",
    variants: [{ id: "v1", title: "1 v" }],
  };

  const isSameProductReward = dealType === "BUY_X_GET_X" || (dealType === "BOGO" && sameItem !== false);

  // Active Get product
  const activeGetProduct = useMemo(() => {
    if (isSameProductReward) {
      return activeBuyProduct;
    }
    return getProducts[0] || {
      id: "preview-get",
      title: "Beige Slip Dress",
      price: "69.00",
      image: "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-lifestyle-2_large.png",
      handle: "",
      variants: [{ id: "v2", title: "1 v" }],
    };
  }, [isSameProductReward, activeBuyProduct, getProducts]);

  const buyVariants = activeBuyProduct?.variants || [];
  const currentBuyVariant = buyVariants.find((v) => String(v.id) === String(selectedBuyVariantId)) || buyVariants[0];

  const getVariants = activeGetProduct?.variants || [];
  const currentGetVariant = isSameProductReward
    ? currentBuyVariant
    : (getVariants.find((v) => String(v.id) === String(selectedGetVariantId)) || getVariants[0]);

  const buyUnitPrice = parsePrice(currentBuyVariant?.price ?? activeBuyProduct.price) || 85.0;
  const getUnitPrice = isSameProductReward
    ? buyUnitPrice
    : (parsePrice(currentGetVariant?.price ?? activeGetProduct.price) || 69.0);

  const buyTotal = buyUnitPrice * parsedBuyQty;
  const getOriginalTotal = getUnitPrice * parsedGetQty;

  // Calculate discount amount on reward item(s)
  let rawDiscountAmount = 0;
  if (dealType === "BOGO") {
    rawDiscountAmount = getOriginalTotal;
  } else if (discountType === "FIXED_AMOUNT") {
    rawDiscountAmount = parsedDiscountValue * parsedGetQty;
  } else {
    rawDiscountAmount = getOriginalTotal * (parsedDiscountValue / 100);
  }

  const finalDiscountAmount = Math.min(getOriginalTotal, rawDiscountAmount);

  const discountedGetTotal = Math.max(0, getOriginalTotal - finalDiscountAmount);
  const discountedGetUnitPrice = parsedGetQty > 0 ? discountedGetTotal / parsedGetQty : 0;

  const originalGrandTotal = buyTotal + getOriginalTotal;
  const finalGrandTotal = buyTotal + discountedGetTotal;

  const isFixed = discountType === "FIXED_AMOUNT";
  const discountOffText = isFixed ? `$${parsedDiscountValue} off` : `${parsedDiscountValue}% off`;

  // Title header text
  const defaultHeaderTitle =
    widgetTitle ||
    (dealType === "BOGO"
      ? "Buy 1 Get 1 with 100% off"
      : dealType === "BUY_X_GET_X"
      ? `Buy ${parsedBuyQty} Get ${parsedGetQty} with ${discountOffText}`
      : isFixed
      ? `Buy ${parsedBuyQty} Get ${parsedGetQty} with ${discountOffText}`
      : `Buy ${parsedBuyQty} Get ${parsedGetQty} Special Deal`);

  const rawHeadingTemplate = widgetSettings?.content?.heading || "{widgettitle}";
  const resolvedHeading = (rawHeadingTemplate.includes("{widgettitle}")
    ? rawHeadingTemplate.replace(/{widgettitle}/gi, defaultHeaderTitle)
    : rawHeadingTemplate)
    .replace(/{buy_qty}/gi, String(parsedBuyQty))
    .replace(/{get_qty}/gi, String(parsedGetQty))
    .replace(/{discount}/gi, discountOffText);

  const defaultRewardBadge =
    dealType === "BOGO" || parsedDiscountValue === 100
      ? `Add ${parsedGetQty} item${parsedGetQty > 1 ? "s" : ""} for 100% off`
      : discountType === "PERCENTAGE"
      ? `Add ${parsedGetQty} item${parsedGetQty > 1 ? "s" : ""} for ${parsedDiscountValue}% off`
      : `Add ${parsedGetQty} item${parsedGetQty > 1 ? "s" : ""} for $${parsedDiscountValue} off`;

  const rawBadgeTemplate = widgetSettings?.content?.badgeText || defaultRewardBadge;
  const resolvedBadgeText = rawBadgeTemplate
    .replace(/{get_qty}/gi, String(parsedGetQty))
    .replace(
      /{discount}/gi,
      dealType === "BOGO" || parsedDiscountValue === 100
        ? "100% off"
        : discountType === "PERCENTAGE"
        ? `${parsedDiscountValue}% off`
        : `$${parsedDiscountValue} off`
    );

  const totalItemsCount = parsedBuyQty + parsedGetQty;
  const rawBtnTemplate = widgetSettings?.content?.buttonText || "Add {total} items to Cart";
  const resolvedButtonText = rawBtnTemplate
    .replace(/{total}/gi, String(totalItemsCount))
    .replace(/{quantity}/gi, String(totalItemsCount));

  const rawBuyTag = widgetSettings?.content?.buyTagText || "Buy {buy_qty}/{buy_qty}";
  const resolvedBuyTag = rawBuyTag.replace(/{buy_qty}/gi, String(parsedBuyQty));

  const rawGetTag = widgetSettings?.content?.getTagText || "Get {get_qty}/{get_qty}";
  const resolvedGetTag = rawGetTag.replace(/{get_qty}/gi, String(parsedGetQty));

  const currentBuyHandle = activeBuyProduct?.handle;
  const cleanShop = shopDomain ? shopDomain.replace(/^https?:\/\//, "") : "";
  const viewOnStoreUrl = cleanShop && currentBuyHandle
    ? `https://${cleanShop}/products/${currentBuyHandle}`
    : cleanShop
      ? `https://${cleanShop}`
      : null;

  const cardContent = (
    <div
      style={
        display.showOuterBox
          ? {
              background: styles.cardSurface,
              border: `${styles.borderWidth}px solid ${styles.borderColor}`,
              borderRadius: `${styles.borderRadius}px`,
              padding: `${styles.cardPadding}px`,
              fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
              boxShadow:
                styles.cardShadow === "none"
                  ? "none"
                  : styles.cardShadow === "elevated"
                    ? "0 10px 24px -4px rgba(0,0,0,0.14)"
                    : "0 1px 3px rgba(0,0,0,0.05)",
            }
          : {
              fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
            }
      }
    >
      {/* Header with Title and Horizontal Divider */}
      {display.showWidgetTitle && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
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
            {resolvedHeading}
          </span>
          {display.showDivider && <div style={{ flex: 1, height: "1px", background: styles.borderColor }} />}
        </div>
      )}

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
      {/* Card 1: Buy Item Card */}
      <div
        style={{
          border: `1px solid ${styles.borderColor}`,
          borderRadius: `${Math.max(6, styles.borderRadius - 4)}px`,
          padding: "12px",
          background: styles.itemCardBg,
          display: "flex",
          flexDirection: "column",
          gap: "8px",
        }}
      >
        {/* Top Meta Line: Buy X/X label */}
        {display.showStepTags && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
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
              {resolvedBuyTag}
            </span>
          </div>
        )}

        {/* Content Row: Thumbnail + Product Info + Price */}
        <div style={{ display: "flex", flexDirection: isGridLayout ? "column" : "row", alignItems: isGridLayout ? "flex-start" : "center", gap: "10px" }}>
          {display.showImages && (
            <img
              src={activeBuyProduct.image || "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-lifestyle-1_large.png"}
              alt={activeBuyProduct.title}
              style={{ width: `${previewImagePx}px`, height: `${previewImagePx}px`, objectFit: "cover", borderRadius: `${styles.imageRadius}px`, background: "#f3f4f6", flexShrink: 0 }}
            />
          )}
          <div style={{ flex: 1, minWidth: 0, width: isGridLayout ? "100%" : "auto" }}>
            <div
              style={{
                fontSize: "13px",
                fontWeight: 600,
                color: styles.textColor,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {activeBuyProduct.title}
            </div>
            <div style={{ fontSize: "11px", color: styles.subTextColor, marginTop: "2px", whiteSpace: "nowrap" }}>
              {formatMoney(buyUnitPrice, shopCurrency)} per item
            </div>
          </div>
          <div style={{ textAlign: isGridLayout ? "left" : "right", flexShrink: 0 }}>
            <div style={{ fontSize: "14px", fontWeight: 700, color: styles.priceColor }}>
              {formatMoney(buyTotal, shopCurrency)}
            </div>
          </div>
        </div>

        {/* Full-width Variant Selector Row if multiple variants exist */}
        {buyVariants.length > 1 && (
          <select
            value={currentBuyVariant?.id}
            onChange={(e) => setSelectedBuyVariantId(e.target.value)}
            style={{
              width: "100%",
              padding: "5px 8px",
              fontSize: "12px",
              color: styles.textColor,
              border: `1px solid ${styles.borderColor}`,
              borderRadius: "6px",
              backgroundColor: styles.itemCardBg,
              cursor: "pointer",
              outline: "none",
              boxSizing: "border-box",
            }}
          >
            {buyVariants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Centered Plus Icon */}
      {display.showPlusIcon && (
        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", margin: isGridLayout ? "0" : "-6px 0", position: "relative", zIndex: 2 }}>
          <div
            style={{
              width: "24px",
              height: "24px",
              borderRadius: "50%",
              background: styles.plusBg,
              color: styles.plusColor,
              border: `1px solid ${styles.borderColor}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "14px",
              fontWeight: 700,
              boxShadow: "0 1px 2px rgba(0,0,0,0.1)",
            }}
          >
            +
          </div>
        </div>
      )}

      {/* Card 2: Get Item Card */}
      <div
        style={{
          border: `1px solid ${styles.borderColor}`,
          borderRadius: `${Math.max(6, styles.borderRadius - 4)}px`,
          padding: "12px",
          background: styles.itemCardBg,
          display: "flex",
          flexDirection: "column",
          gap: "8px",
        }}
      >
        {/* Top Meta Line: Get Y/Y on Left, Badge on Right */}
        {(display.showStepTags || display.showBadge) && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", flexWrap: "wrap" }}>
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
                {resolvedGetTag}
              </span>
            )}
            {display.showBadge && (
              <span
                style={{
                  fontSize: "10px",
                  fontWeight: 700,
                  background: styles.badgeBg,
                  color: styles.badgeTextColor,
                  padding: "2px 8px",
                  borderRadius: "10px",
                  whiteSpace: "nowrap",
                }}
              >
                {resolvedBadgeText}
              </span>
            )}
          </div>
        )}

        {/* Content Row: Thumbnail + Product Info + Price */}
        <div style={{ display: "flex", flexDirection: isGridLayout ? "column" : "row", alignItems: isGridLayout ? "flex-start" : "center", gap: "10px" }}>
          {display.showImages && (
            <img
              src={activeGetProduct.image || "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-lifestyle-2_large.png"}
              alt={activeGetProduct.title}
              style={{ width: `${previewImagePx}px`, height: `${previewImagePx}px`, objectFit: "cover", borderRadius: `${styles.imageRadius}px`, background: "#f3f4f6", flexShrink: 0 }}
            />
          )}
          <div style={{ flex: 1, minWidth: 0, width: isGridLayout ? "100%" : "auto" }}>
            <div
              style={{
                fontSize: "13px",
                fontWeight: 600,
                color: styles.textColor,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {activeGetProduct.title}
            </div>
            <div style={{ fontSize: "11px", color: styles.subTextColor, marginTop: "2px", whiteSpace: "nowrap" }}>
              {formatMoney(discountedGetUnitPrice, shopCurrency)} per item
            </div>
          </div>
          <div style={{ textAlign: isGridLayout ? "left" : "right", flexShrink: 0 }}>
            <div style={{ fontSize: "14px", fontWeight: 700, color: styles.priceColor }}>
              {formatMoney(discountedGetTotal, shopCurrency)}
            </div>
            {display.showComparePrice && finalDiscountAmount > 0 && (
              <div style={{ fontSize: "11px", color: styles.comparePriceColor, textDecoration: "line-through" }}>
                {formatMoney(getOriginalTotal, shopCurrency)}
              </div>
            )}
          </div>
        </div>

        {/* If same-product BOGO/BUY_X_GET_X: show mirrored variant name if multiple variants */}
        {isSameProductReward ? (
          buyVariants.length > 1 && (
            <div style={{ fontSize: "11px", color: styles.subTextColor, padding: "2px 0" }}>
              Variant: <span style={{ fontWeight: 600, color: styles.textColor }}>{currentBuyVariant?.title}</span>
            </div>
          )
        ) : (
          /* For BUY_X_GET_Y (Different Products): show reward product variant selector */
          getVariants.length > 1 && (
            <select
              value={currentGetVariant?.id}
              onChange={(e) => setSelectedGetVariantId(e.target.value)}
              style={{
                width: "100%",
                padding: "5px 8px",
                fontSize: "12px",
                color: styles.textColor,
                border: `1px solid ${styles.borderColor}`,
                borderRadius: "6px",
                backgroundColor: styles.itemCardBg,
                cursor: "pointer",
                outline: "none",
                boxSizing: "border-box",
              }}
            >
              {getVariants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title}
                </option>
              ))}
            </select>
          )
        )}
      </div>
      </div>

      {/* Pricing Summary */}
      {display.showSavings && (
        <div
          style={{
            marginTop: "14px",
            padding: "10px 12px",
            background: styles.totalBoxBg,
            border: `1px solid ${styles.totalBoxBorderColor}`,
            borderRadius: `${Math.max(6, styles.borderRadius - 4)}px`,
          }}
        >
          {finalDiscountAmount > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "4px" }}>
              <span style={{ color: styles.subTextColor }}>Discount</span>
              <span style={{ fontWeight: 700, color: styles.badgeTextColor }}>
                -{formatMoney(finalDiscountAmount, shopCurrency)}
              </span>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ fontSize: "13px", fontWeight: 600, color: styles.textColor }}>Total</span>
            <div style={{ textAlign: "right" }}>
              {display.showComparePrice && finalDiscountAmount > 0 && (
                <span style={{ fontSize: "12px", color: styles.comparePriceColor, textDecoration: "line-through", marginRight: "6px" }}>
                  {formatMoney(originalGrandTotal, shopCurrency)}
                </span>
              )}
              <span style={{ fontSize: "15px", fontWeight: 800, color: styles.priceColor }}>
                {formatMoney(finalGrandTotal, shopCurrency)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Single Add to Cart Action Button */}
      <button
        type="button"
        style={{
          width: "100%",
          marginTop: "14px",
          padding:
            styles.buttonSize === "compact"
              ? "10px 14px"
              : styles.buttonSize === "large"
                ? "15px 20px"
                : "12px 16px",
          background: styles.buttonBg,
          color: styles.buttonTextColor,
          border: "none",
          borderRadius: `${styles.buttonBorderRadius}px`,
          fontSize:
            styles.buttonSize === "compact"
              ? "12.5px"
              : styles.buttonSize === "large"
                ? "15px"
                : "14px",
          fontWeight: 700,
          cursor: "pointer",
          transition: "background 0.15s ease",
        }}
      >
        {resolvedButtonText}
      </button>
    </div>
  );

  if (!asSection) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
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
          alignItems={buyProducts.length > 1 ? "end" : "center"}
          justifyContent="space-between"
        >
          {buyProducts.length > 1 ? (
            <s-box inlineSize="48%">
              <s-select
                label="Page:"
                value={String(activeProductIndex)}
                onChange={(e) => setSelectedProductIndex(Number(e.target.value))}
                accessibilityLabel="Select product page preview"
              >
                {buyProducts.map((p, idx) => (
                  <s-option key={p.id || idx} value={String(idx)}>
                    {p.title}
                  </s-option>
                ))}
              </s-select>
            </s-box>
          ) : (
            <span style={{ fontSize: "11px", color: "#64748b", fontWeight: 500 }}>
              {buyProducts.length === 0 ? "Showing sample preview" : "Live widget preview"}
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
          <s-link href="/app/customize/bogo">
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
