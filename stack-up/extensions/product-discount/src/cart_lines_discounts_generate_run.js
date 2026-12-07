import {
  DiscountClass,
  ProductDiscountSelectionStrategy,
} from '../generated/api';

/**
 * ============================================================================
 * STACKUP PRODUCT / FLASH SALE DISCOUNT ENGINE
 * ============================================================================
 *
 * Evaluates product-level sharded metafields (`product.metafields.stack_up.product_discount`)
 * and shop-level storewide offers (`shop.metafields.stack_up.product_discount_offers`).
 *
 * Supports both compact keys (t, dt, dv, mc, s, e, ex) and full keys.
 *
 * @typedef {import("../generated/api").CartInput} RunInput
 * @typedef {import("../generated/api").CartLinesDiscountsGenerateRunResult} CartLinesDiscountsGenerateRunResult
 */

function getNumericId(id) {
  if (!id) return '';
  return String(id).split('/').pop().trim();
}

function parseJson(val) {
  if (!val) return null;
  try {
    return JSON.parse(val);
  } catch {
    return null;
  }
}

function toNumericIdSet(list) {
  const set = new Set();
  if (!Array.isArray(list)) return set;
  for (const item of list) {
    const rawId = typeof item === 'object' && item !== null ? item.id : item;
    const numId = getNumericId(rawId);
    if (numId) set.add(numId);
  }
  return set;
}

function normalizeOffer(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const dtRaw = String(raw.discountType || raw.dt || 'PERCENTAGE').toUpperCase();
  const discountType = dtRaw === 'F' || dtRaw === 'FIXED' ? 'FIXED' : 'PERCENTAGE';
  const discountValue = Number(raw.discountValue ?? raw.dv ?? raw.percentage ?? 0);
  const maxCap = Number(raw.maxCap ?? raw.mc ?? 0) || 0;
  return {
    id: String(raw.id || raw.numericId || ''),
    title: String(raw.title || raw.t || ''),
    status: raw.status ? String(raw.status) : 'ACTIVE',
    discountType,
    discountValue,
    maxCap,
    applyTo: String(raw.applyTo || raw.apTo || 'ALL').toUpperCase(),
    products: raw.products || [],
    collectionProductIds: raw.collectionProductIds || [],
    excludedProductIds: raw.excludedProductIds || raw.ex || [],
    startsAt: raw.startsAt || raw.s || null,
    endsAt: raw.endsAt || raw.e || null,
    startLocalDate: raw.sd || null,
    endLocalDate: raw.ed || null,
    isBarOnly: Boolean(raw.barOnly),
  };
}

function isOfferActiveOnDate(offer, localDate) {
  if (!offer || typeof offer !== 'object' || offer.isBarOnly) return false;
  if (offer.status && String(offer.status).toUpperCase() !== 'ACTIVE') {
    return false;
  }
  if (!localDate || typeof localDate !== 'string') return true;

  const currentDay = localDate.slice(0, 10);
  const startDay = offer.startLocalDate || (offer.startsAt ? String(offer.startsAt).slice(0, 10) : null);
  if (startDay && /^\d{4}-\d{2}-\d{2}$/.test(startDay) && currentDay < startDay) {
    return false;
  }
  const endDay = offer.endLocalDate || (offer.endsAt ? String(offer.endsAt).slice(0, 10) : null);
  if (endDay && /^\d{4}-\d{2}-\d{2}$/.test(endDay) && currentDay > endDay) {
    return false;
  }
  return true;
}

function doesProductMatchShopOffer(prodNumId, offer) {
  if (!prodNumId) return false;

  const excludedSet = toNumericIdSet(offer.excludedProductIds);
  if (excludedSet.has(prodNumId)) {
    return false;
  }

  if (offer.applyTo === 'ALL') {
    return true;
  }
  if (offer.applyTo === 'COLLECTIONS') {
    const colProdSet = toNumericIdSet(offer.collectionProductIds);
    return colProdSet.has(prodNumId);
  }
  if (offer.applyTo === 'PRODUCTS') {
    const prodSet = toNumericIdSet(offer.products);
    return prodSet.has(prodNumId);
  }
  return false;
}

/**
 * Main discount evaluation function for Product / Flash Sale Discounts.
 *
 * @param {RunInput} input
 * @returns {CartLinesDiscountsGenerateRunResult}
 */
export function cartLinesDiscountsGenerateRun(input) {
  const lines = input?.cart?.lines;
  if (!Array.isArray(lines) || lines.length === 0) {
    return { operations: [] };
  }

  const discountClasses = input.discount?.discountClasses;
  if (
    !Array.isArray(discountClasses) ||
    !discountClasses.includes(DiscountClass.Product)
  ) {
    return { operations: [] };
  }

  const appStatusMeta = input.shop?.appStatus?.value;
  if (
    appStatusMeta !== undefined &&
    appStatusMeta !== null &&
    String(appStatusMeta).toLowerCase() === 'false'
  ) {
    return { operations: [] };
  }

  // Require storefront App Embed proof attribute so Live theme with Embed OFF never gets Draft discounts
  if (input.cart?.attribute?.value !== 'true') {
    return { operations: [] };
  }

  const localDate = input.shop?.localTime?.date || null;

  // Parse shop-level offers (storewide ALL offers + legacy fallback)
  const rawShopOffers = parseJson(input.shop?.productOffers?.value);
  const shopOffersList = Array.isArray(rawShopOffers)
    ? rawShopOffers
    : Array.isArray(rawShopOffers?.offers)
      ? rawShopOffers.offers
      : [];
  const activeShopOffers = shopOffersList
    .map(normalizeOffer)
    .filter((o) => isOfferActiveOnDate(o, localDate));

  const rawRate = parseFloat(input.presentmentCurrencyRate);
  const currencyRate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1.0;

  // Group winning lines by offer key so each offer yields one clean candidate
  const winningOfferLines = new Map();

  for (const line of lines) {
    if (!line?.id || line.merchandise?.__typename !== 'ProductVariant') {
      continue;
    }

    const qty = Number(line.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      continue;
    }

    const prod = line.merchandise.product;
    const prodNumId = getNumericId(prod?.id);
    if (!prodNumId) {
      continue;
    }

    const lineSubtotal = Math.max(0, Number(line.cost?.subtotalAmount?.amount) || 0);

    // Collect candidate offers for this line:
    // 1. Product-level sharded metafield (PRODUCTS / COLLECTIONS)
    // 2. Shop-level offers (ALL or legacy)
    const candidateOffers = [];

    const rawProdMeta = parseJson(prod?.productDiscount?.value);
    if (rawProdMeta) {
      const prodList = Array.isArray(rawProdMeta) ? rawProdMeta : [rawProdMeta];
      for (const item of prodList) {
        const norm = normalizeOffer({ ...item, applyTo: 'ALL' });
        if (isOfferActiveOnDate(norm, localDate)) {
          const excl = toNumericIdSet(norm.excludedProductIds);
          if (!excl.has(prodNumId)) {
            candidateOffers.push(norm);
          }
        }
      }
    }

    for (const shopOffer of activeShopOffers) {
      if (doesProductMatchShopOffer(prodNumId, shopOffer)) {
        candidateOffers.push(shopOffer);
      }
    }

    let bestOffer = null;
    let bestDiscountEstimate = 0;

    for (const offer of candidateOffers) {
      const rawVal = offer.discountValue;
      if (!Number.isFinite(rawVal) || rawVal <= 0) {
        continue;
      }

      let estDiscount = 0;
      if (offer.discountType === 'FIXED') {
        const convertedUnitDiscount = rawVal * currencyRate;
        estDiscount = Math.min(lineSubtotal, convertedUnitDiscount * qty);
      } else {
        const clampedPct = Math.min(100, Math.max(0, rawVal));
        estDiscount = lineSubtotal * (clampedPct / 100);
      }

      if (estDiscount > bestDiscountEstimate) {
        bestDiscountEstimate = estDiscount;
        bestOffer = offer;
      }
    }

    if (bestOffer) {
      const offerKey = `${bestOffer.id}|${bestOffer.title}|${bestOffer.discountType}|${bestOffer.discountValue}|${bestOffer.maxCap}`;
      if (!winningOfferLines.has(offerKey)) {
        winningOfferLines.set(offerKey, {
          offer: bestOffer,
          lines: [],
        });
      }
      winningOfferLines.get(offerKey).lines.push({
        id: line.id,
        quantity: qty,
        subtotal: lineSubtotal,
      });
    }
  }

  if (winningOfferLines.size === 0) {
    return { operations: [] };
  }

  const candidates = [];

  for (const { offer, lines: matchedLines } of winningOfferLines.values()) {
    const rawVal = offer.discountValue;
    const convertedMaxCap =
      Number.isFinite(offer.maxCap) && offer.maxCap > 0 ? offer.maxCap * currencyRate : 0;

    const targets = matchedLines.map((l) => ({
      cartLine: { id: l.id },
    }));

    const totalSubtotal = matchedLines.reduce((sum, l) => sum + l.subtotal, 0);
    const totalQty = matchedLines.reduce((sum, l) => sum + l.quantity, 0);

    if (offer.discountType === 'FIXED') {
      const convertedUnitDiscount = rawVal * currencyRate;
      const estimatedTotal = Math.min(totalSubtotal, convertedUnitDiscount * totalQty);
      const message = offer.title || `${convertedUnitDiscount.toFixed(2)} OFF`;

      if (convertedMaxCap > 0 && estimatedTotal > convertedMaxCap) {
        candidates.push({
          message,
          targets,
          value: {
            fixedAmount: {
              amount: String(convertedMaxCap.toFixed(2)),
              appliesToEachItem: false,
            },
          },
        });
      } else {
        candidates.push({
          message,
          targets,
          value: {
            fixedAmount: {
              amount: String(convertedUnitDiscount.toFixed(2)),
              appliesToEachItem: true,
            },
          },
        });
      }
    } else {
      const clampedPct = Math.min(100, Math.max(0, rawVal));
      const estimatedTotal = totalSubtotal * (clampedPct / 100);
      const message = offer.title || `${clampedPct}% OFF`;

      if (convertedMaxCap > 0 && estimatedTotal > convertedMaxCap) {
        candidates.push({
          message,
          targets,
          value: {
            fixedAmount: {
              amount: String(convertedMaxCap.toFixed(2)),
              appliesToEachItem: false,
            },
          },
        });
      } else {
        candidates.push({
          message,
          targets,
          value: {
            percentage: {
              value: clampedPct,
            },
          },
        });
      }
    }
  }

  if (candidates.length === 0) {
    return { operations: [] };
  }

  return {
    operations: [
      {
        productDiscountsAdd: {
          candidates,
          selectionStrategy: ProductDiscountSelectionStrategy.All,
        },
      },
    ],
  };
}
