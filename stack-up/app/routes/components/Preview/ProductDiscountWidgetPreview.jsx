/* eslint-disable react/prop-types */
import { useState } from "react";
import { DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS } from "../../../utils/productDiscountConstants";
import { formatMoney } from "../../../utils/currency";

function parsePriceValue(rawPrice, fallback = 85) {
  if (typeof rawPrice === "number" && Number.isFinite(rawPrice)) return rawPrice;
  if (typeof rawPrice === "string") {
    const cleaned = rawPrice.replace(/[^0-9.]/g, "");
    const num = parseFloat(cleaned);
    if (Number.isFinite(num) && num > 0) return num;
  }
  return fallback;
}

/**
 * Live Product / Flash Sale Discount Widget Preview
 */
export default function ProductDiscountWidgetPreview({
  discountType = "PERCENTAGE",
  discountValue = "20",
  applyTo = "ALL",
  selectedProducts = [],
  selectedCollections = [],
  showAnnouncementBar = true,
  announcementText = "",
  hasEndDate = false,
  shopDomain = "",
  shopCurrency = "USD",
  widgetSettings = null,
  asSection = true,
}) {
  const [selectedProductIndex, setSelectedProductIndex] = useState(0);

  const abRaw = widgetSettings?.announcementBar || {};
  const pbRaw = widgetSettings?.productBadge || {};

  const announcementBar = {
    enabled: Boolean(abRaw.enabled ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.enabled),
    bgColor: abRaw.bgColor || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.bgColor,
    textColor: abRaw.textColor || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.textColor,
    accentColor: abRaw.accentColor || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.accentColor,
    accentTextColor: abRaw.accentTextColor || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.accentTextColor,
    fontSize: Number(abRaw.fontSize ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.fontSize),
    paddingY: Number(abRaw.paddingY ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.paddingY),
    showCountdown: Boolean(abRaw.showCountdown ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.showCountdown),
    showCloseButton: Boolean(abRaw.showCloseButton ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.announcementBar.showCloseButton),
  };

  const productBadge = {
    enabled: Boolean(pbRaw.enabled ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.productBadge.enabled),
    badgeText: pbRaw.badgeText || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.productBadge.badgeText,
    badgeBg: pbRaw.badgeBg || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.productBadge.badgeBg,
    badgeTextColor: pbRaw.badgeTextColor || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.productBadge.badgeTextColor,
    salePriceColor: pbRaw.salePriceColor || DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.productBadge.salePriceColor,
    showStrikethrough: Boolean(pbRaw.showStrikethrough ?? DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS.productBadge.showStrikethrough),
  };

  const isCollectionMode = applyTo === "COLLECTIONS" && selectedCollections.length > 0;
  const isProductMode = applyTo === "PRODUCTS" && selectedProducts.length > 0;
  const pageList = isProductMode ? selectedProducts : (isCollectionMode ? selectedCollections : []);

  const activeIndex = selectedProductIndex < pageList.length ? selectedProductIndex : 0;
  const activeProduct = isProductMode ? selectedProducts[activeIndex] : null;
  const activeCollection = isCollectionMode ? selectedCollections[activeIndex] : null;

  const cleanDomain = (shopDomain || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const viewOnStoreUrl = cleanDomain
    ? activeProduct?.handle
      ? `https://${cleanDomain}/products/${activeProduct.handle}`
      : activeCollection?.handle
        ? `https://${cleanDomain}/collections/${activeCollection.handle}`
        : `https://${cleanDomain}`
    : null;

  const numericDiscount = Math.max(0, parseFloat(discountValue) || 0);
  const discountShortLabel =
    discountType === "PERCENTAGE"
      ? `${numericDiscount}%`
      : formatMoney(numericDiscount, shopCurrency);

  const originalPrice = parsePriceValue(activeProduct?.price, 85);
  const salePrice =
    discountType === "PERCENTAGE"
      ? Math.max(0, originalPrice * (1 - Math.min(100, numericDiscount) / 100))
      : Math.max(0, originalPrice - numericDiscount);

  const displayTitle = activeProduct?.title || "Classic Tailored Blazer";
  const displayAnnouncement = (
    announcementText?.trim() || "🔥 Flash Sale: Save {discount} today!"
  ).replace(/\{discount\}/gi, discountShortLabel);

  const showBar = showAnnouncementBar && announcementBar.enabled;

  const cardContent = (
    <div
      style={{
        border: "1px solid #e5e7eb",
        borderRadius: "10px",
        overflow: "hidden",
        background: "#ffffff",
      }}
    >
      {/* Storefront Browser Bar */}
      <div
        style={{
          background: "#f3f4f6",
          padding: "8px 12px",
          borderBottom: "1px solid #e5e7eb",
          display: "flex",
          alignItems: "center",
          gap: "6px",
        }}
      >
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#ef4444" }} />
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#f59e0b" }} />
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#10b981" }} />
        <div
          style={{
            background: "#ffffff",
            borderRadius: "5px",
            padding: "2px 10px",
            fontSize: "10px",
            color: "#6b7280",
            flex: 1,
            textAlign: "center",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {activeProduct?.handle
            ? `/products/${activeProduct.handle}`
            : activeCollection?.handle
              ? `/collections/${activeCollection.handle}`
              : "/products/classic-blazer"}
        </div>
      </div>

      {/* Announcement Bar Preview */}
      {showBar && (
        <div
          style={{
            backgroundColor: announcementBar.bgColor,
            color: announcementBar.textColor,
            fontSize: `${Math.min(announcementBar.fontSize, 13)}px`,
            padding: `${Math.min(announcementBar.paddingY, 10)}px 28px`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "8px",
            position: "relative",
            fontWeight: 600,
            flexWrap: "wrap",
            textAlign: "center",
          }}
        >
          <span>{displayAnnouncement}</span>
          {(hasEndDate || announcementBar.showCountdown) && (
            <span
              style={{
                backgroundColor: announcementBar.accentColor,
                color: announcementBar.accentTextColor,
                padding: "2px 7px",
                borderRadius: "999px",
                fontSize: "0.85em",
                fontWeight: 700,
              }}
            >
              Ends in 04:19:52
            </span>
          )}
          {announcementBar.showCloseButton && (
            <span style={{ position: "absolute", right: "10px", opacity: 0.75, fontSize: "14px" }}>
              ×
            </span>
          )}
        </div>
      )}

      {/* Product Card Preview */}
      <div style={{ padding: "16px", display: "flex", gap: "12px", alignItems: "center" }}>
        {activeProduct?.image ? (
          <img
            src={activeProduct.image}
            alt={displayTitle}
            style={{
              width: "52px",
              height: "52px",
              borderRadius: "8px",
              objectFit: "cover",
              border: "1px solid #e5e7eb",
              flexShrink: 0,
            }}
          />
        ) : (
          <div
            style={{
              width: "52px",
              height: "52px",
              borderRadius: "8px",
              background: "#f3f4f6",
              border: "1px solid #e5e7eb",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "18px",
              flexShrink: 0,
            }}
          >
            🏷️
          </div>
        )}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            style={{
              fontSize: "14px",
              fontWeight: 700,
              color: "#111827",
              marginBottom: "6px",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {displayTitle}
          </div>
          {productBadge.enabled ? (
            <div style={{ display: "inline-flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              {productBadge.showStrikethrough && (
                <span style={{ textDecoration: "line-through", color: "#6b7280", fontSize: "13px" }}>
                  {formatMoney(originalPrice, shopCurrency)}
                </span>
              )}
              <span style={{ fontWeight: 700, fontSize: "15px", color: productBadge.salePriceColor }}>
                {formatMoney(salePrice, shopCurrency)}
              </span>
              <span
                style={{
                  backgroundColor: productBadge.badgeBg,
                  color: productBadge.badgeTextColor,
                  padding: "2px 8px",
                  borderRadius: "999px",
                  fontSize: "11px",
                  fontWeight: 700,
                }}
              >
                {(productBadge.badgeText || "Sale {discount}").replace(/\{discount\}/gi, discountShortLabel)}
              </span>
            </div>
          ) : (
            <div style={{ fontSize: "14px", fontWeight: 600, color: "#111827" }}>
              {formatMoney(originalPrice, shopCurrency)}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (!asSection) {
    return cardContent;
  }

  return (
    <s-section slot="aside" heading="How widget looks">
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <s-stack
          direction="inline"
          alignItems={pageList.length > 1 ? "end" : "center"}
          justifyContent="space-between"
        >
          {pageList.length > 1 ? (
            <s-box inlineSize="48%">
              <s-select
                label="Page:"
                value={String(activeIndex)}
                onChange={(e) => setSelectedProductIndex(Number(e.target.value))}
                accessibilityLabel="Select preview page"
              >
                {pageList.map((item, idx) => (
                  <s-option key={item.id || idx} value={String(idx)}>
                    {item.title}
                  </s-option>
                ))}
              </s-select>
            </s-box>
          ) : (
            <span style={{ fontSize: "11px", color: "#64748b", fontWeight: 500 }}>
              {activeProduct || activeCollection ? "✨ Live widget preview" : "✨ Showing sample preview"}
            </span>
          )}

          {viewOnStoreUrl ? (
            <s-button href={viewOnStoreUrl} target="_blank" icon="view">
              View on Store
            </s-button>
          ) : (
            <s-button disabled icon="view">
              View on Store
            </s-button>
          )}
        </s-stack>

        {cardContent}

        <div style={{ textAlign: "center", display: "flex", justifyContent: "center" }}>
          <s-link href="/app/customize/product-discount">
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

