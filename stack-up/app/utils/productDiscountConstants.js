export const DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS = {
  announcementBar: {
    enabled: true,
    bgColor: "#111827",
    textColor: "#ffffff",
    accentColor: "#f59e0b",
    accentTextColor: "#111827",
    fontSize: 13,
    paddingY: 10,
    showCountdown: true,
    showCloseButton: true,
  },
  productBadge: {
    enabled: true,
    badgeText: "Sale {discount}",
    badgeBg: "#dc2626",
    badgeTextColor: "#ffffff",
    salePriceColor: "#dc2626",
    showStrikethrough: true,
  },
};

function normNumericId(id) {
  if (!id) return "";
  const str = String(id).trim();
  return str.includes("/") ? str.split("/").pop() : str;
}

export function getProductDiscountConflictBanner({
  status = "ACTIVE",
  applyTo = "ALL",
  selectedProducts = [],
  selectedCollections = [],
  excludedProducts = [],
  conflictData = null,
}) {
  if (status === "DEACTIVATED" || !conflictData) return null;

  const {
    usedProducts = [],
    usedCollections = [],
    allProductsOffer = null,
    anyProductDiscountOffer = null,
  } = conflictData;

  if (allProductsOffer) {
    return {
      heading: "All Products offer already active",
      message: `An active "All Products" offer ("${allProductsOffer.offerTitle}") already covers all products. Please deactivate or edit it first.`,
      url: allProductsOffer.editUrl || null,
    };
  }

  if (applyTo === "ALL" && anyProductDiscountOffer) {
    return {
      heading: "Active offer conflict",
      message: `Offer "${anyProductDiscountOffer.offerTitle}" is already active. Please deactivate it before creating an "All Products" offer.`,
      url: anyProductDiscountOffer.editUrl || null,
    };
  }

  const excludedSet = new Set(
    (Array.isArray(excludedProducts) ? excludedProducts : [])
      .map((x) => normNumericId(x?.id || x))
      .filter(Boolean)
  );

  if (applyTo === "PRODUCTS" && Array.isArray(selectedProducts) && selectedProducts.length > 0) {
    const usedMap = new Map(usedProducts.map((p) => [String(p.numericId), p]));
    const conflicts = [];
    let firstUrl = null;
    for (const p of selectedProducts) {
      const pid = normNumericId(p?.id || p);
      if (pid && !excludedSet.has(pid) && usedMap.has(pid)) {
        const match = usedMap.get(pid);
        conflicts.push(`"${p?.title || `Product #${pid}`}" (in "${match.offerTitle}")`);
        if (!firstUrl && match.editUrl) firstUrl = match.editUrl;
      }
    }
    if (conflicts.length > 0) {
      return {
        heading: "Product already has an active offer",
        message: `${conflicts.join(", ")} already has an active offer. A product can only have one active offer at a time.`,
        url: firstUrl,
      };
    }
  }

  if (applyTo === "COLLECTIONS" && Array.isArray(selectedCollections) && selectedCollections.length > 0) {
    const usedColMap = new Map(usedCollections.map((c) => [String(c.numericId), c]));
    const conflicts = [];
    let firstUrl = null;
    for (const c of selectedCollections) {
      const cid = normNumericId(c?.id || c);
      if (cid && usedColMap.has(cid)) {
        const match = usedColMap.get(cid);
        conflicts.push(`"${c?.title || match.title || `Collection #${cid}`}" (in "${match.offerTitle}")`);
        if (!firstUrl && match.editUrl) firstUrl = match.editUrl;
      }
    }
    if (conflicts.length > 0) {
      return {
        heading: "Collection already has an active offer",
        message: `Collection ${conflicts.join(", ")} already has an active offer. Please choose another collection or deactivate the existing offer.`,
        url: firstUrl,
      };
    }
  }

  return null;
}

