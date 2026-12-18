import {
  ProductDiscountSelectionStrategy,
} from '../generated/api';

/**
 * ============================================================================
 * STACKUP MIX & MATCH / BUILD A BOX DISCOUNT ENGINE
 * ============================================================================
 * 
 * Evaluates custom bundles (boxes) of 3 to 6+ products and applies tiered
 * bundle discounts at checkout.
 * 
 * @typedef {import("../generated/api").CartInput} RunInput
 * @typedef {import("../generated/api").CartLinesDiscountsGenerateRunResult} CartLinesDiscountsGenerateRunResult
 */

/**
 * Extracts bare numeric ID from a Shopify GID or string ID.
 * @param {string|null|undefined} id
 * @returns {string}
 */
function getNumericId(id) {
  if (!id) return '';
  return String(id).split('/').pop().trim();
}

/**
 * Safe JSON parse helper.
 * @param {string|null|undefined} val
 * @returns {object|null}
 */
function parseJson(val) {
  if (!val) return null;
  try {
    return JSON.parse(val);
  } catch {
    return null;
  }
}

/**
 * Main discount evaluation function for Mix & Match Build a Box.
 * 
 * @param {RunInput} input
 * @returns {CartLinesDiscountsGenerateRunResult}
 */
export function cartLinesDiscountsGenerateRun(input) {
  // 1. If cart has no lines, exit immediately
  if (!input.cart?.lines?.length) {
    return { operations: [] };
  }

  // 1b. Validate discount class (PRODUCT)
  const discountClasses = input.discount?.discountClasses;
  if (Array.isArray(discountClasses) && !discountClasses.includes("PRODUCT")) {
    return { operations: [] };
  }

  // 2. Check if app is enabled globally in merchant settings
  const appStatusMeta = input.shop?.appStatus?.value;
  if (appStatusMeta !== undefined && appStatusMeta !== null && String(appStatusMeta).toLowerCase() === 'false') {
    return { operations: [] };
  }

  // 3. Ignore legacy standalone discount nodes (only master discount evaluates)
  const nodeConfig = parseJson(input.discount?.metafield?.value);
  if (nodeConfig && !nodeConfig.isMaster) {
    return { operations: [] };
  }

  // 4. Parse shop-level offers fallback map (if present)
  const shopOffersMap = parseJson(input.shop?.offersMetafield?.value) || {};

  // 5. Group cart lines by Mix & Match box / bundle
  // A bundle can be explicitly tagged by storefront widget via `_stackup_bundle` attribute,
  // or implicitly recognized by qualifying product pool metafields.
  const bundleGroups = new Map();

  for (const line of input.cart.lines) {
    if (line.merchandise?.__typename !== 'ProductVariant') {
      continue;
    }

    const prod = line.merchandise.product;
    if (!prod?.id) continue;

    const prodGid = String(prod.id).trim();
    const prodNumId = getNumericId(prodGid);
    const lineQty = Number(line.quantity) || 1;

    // Check line custom attribute: _stackup_bundle
    const bundleAttr = line.attribute?.value ? String(line.attribute.value).trim() : '';

    // Check product-level sharded metafield
    const prodMeta = parseJson(prod.mixMatchOffer?.value);

    let bundleGroupKey = null;
    let offerRules = prodMeta;

    if (bundleAttr && bundleAttr.startsWith('mix_match_')) {
      // Only lines stamped by the StackUp Mix & Match storefront hook qualify
      const offerNumericId = bundleAttr.replace('mix_match_', '').split('_')[0];
      if (!offerRules && shopOffersMap[offerNumericId]) {
        offerRules = shopOffersMap[offerNumericId];
      }
      bundleGroupKey = `offer:${offerRules?.bid || offerNumericId}`;
    }

    if (!bundleGroupKey || !offerRules) {
      continue;
    }

    if (!bundleGroups.has(bundleGroupKey)) {
      bundleGroups.set(bundleGroupKey, {
        groupKey: bundleGroupKey,
        offerRules,
        lines: [],
      });
    }

    const memberColIds = Array.isArray(prod.inCollections)
      ? prod.inCollections
          .filter((c) => c && c.isMember && c.collectionId)
          .map((c) => getNumericId(c.collectionId))
          .filter(Boolean)
      : [];

    bundleGroups.get(bundleGroupKey).lines.push({
      line,
      prodNumId,
      memberColIds,
      lineQty,
    });
  }

  if (bundleGroups.size === 0) {
    return { operations: [] };
  }

  const rawRate = parseFloat(input.presentmentCurrencyRate);
  const currencyRate = (Number.isFinite(rawRate) && rawRate > 0) ? rawRate : 1.0;

  const candidates = [];

  // 6. Evaluate each bundle group
  for (const group of bundleGroups.values()) {
    const { offerRules, lines } = group;
    const minItems = Math.max(1, parseInt(offerRules.min || 3, 10));
    const maxItems = Math.max(minItems, parseInt(offerRules.max || minItems, 10));
    const allowDuplicates = Boolean(offerRules.dup);
    const maxQuantityPerProduct = offerRules.maxPerProd ? parseInt(offerRules.maxPerProd, 10) : null;
    const pool = Array.isArray(offerRules.pool) && offerRules.pool.length > 0
      ? new Set(offerRules.pool.map(String))
      : null;
    const colIds = Array.isArray(offerRules.colIds) && offerRules.colIds.length > 0
      ? new Set(offerRules.colIds.map(String))
      : null;

    // Filter lines that are in the eligible pool or matching collections (strictly fail-closed)
    const eligibleGroupLines = lines.filter((l) => {
      if (pool && pool.has(l.prodNumId)) {
        return true;
      }
      if (colIds && Array.isArray(l.memberColIds) && l.memberColIds.some((cid) => colIds.has(cid))) {
        return true;
      }
      return false;
    });

    if (eligibleGroupLines.length === 0) {
      continue;
    }

    // Tally qualifying items enforcing duplicates, maxPerProd limits, and maxItems cap
    let totalQualifyingItems = 0;
    const productCountMap = new Map();
    const qualifyingTargets = [];

    for (const item of eligibleGroupLines) {
      if (totalQualifyingItems >= maxItems) {
        break;
      }

      const currentCount = productCountMap.get(item.prodNumId) || 0;
      let effectiveQty = item.lineQty;

      if (!allowDuplicates) {
        // Only 1 item allowed per product
        effectiveQty = currentCount >= 1 ? 0 : 1;
      } else if (maxQuantityPerProduct) {
        const remainingAllowed = Math.max(0, maxQuantityPerProduct - currentCount);
        effectiveQty = Math.min(item.lineQty, remainingAllowed);
      }

      // Enforce maxItems capacity cap across the entire custom box
      const remainingBoxCapacity = Math.max(0, maxItems - totalQualifyingItems);
      effectiveQty = Math.min(effectiveQty, remainingBoxCapacity);

      if (effectiveQty > 0) {
        productCountMap.set(item.prodNumId, currentCount + effectiveQty);
        totalQualifyingItems += effectiveQty;
        qualifyingTargets.push({
          cartLine: {
            id: item.line.id,
            quantity: effectiveQty,
          },
        });
      }
    }

    // Check box threshold: must meet minItems
    if (totalQualifyingItems < minItems) {
      continue;
    }

    // Find highest applicable tier
    const rawTiers = Array.isArray(offerRules.tiers) ? offerRules.tiers : [];
    const qualifyingTier = rawTiers
      .filter((tier) => {
        const requiredItems = parseInt(tier.items ?? tier.minItems ?? tier.mq ?? 0, 10);
        return requiredItems > 0 && totalQualifyingItems >= requiredItems;
      })
      .sort((a, b) => {
        const aItems = parseInt(a.items ?? a.minItems ?? a.mq ?? 0, 10);
        const bItems = parseInt(b.items ?? b.minItems ?? b.mq ?? 0, 10);
        return bItems - aItems; // Highest requirement first
      })[0];

    if (!qualifyingTier) {
      continue;
    }

    const discountVal = parseFloat(qualifyingTier.discountValue ?? qualifyingTier.dVal ?? qualifyingTier.d ?? 0);
    if (discountVal <= 0) {
      continue;
    }

    const dType = String(qualifyingTier.discountType ?? qualifyingTier.dType ?? qualifyingTier.t ?? 'PERCENTAGE').toUpperCase();
    const isFixed = (dType === 'F' || dType === 'FIXED' || dType === 'FIXED_AMOUNT');
    const discountTitle = offerRules.t || offerRules.title || offerRules.wt || 'Mix & Match';
    const message = discountTitle;

    if (isFixed) {
      const convertedFixed = discountVal * currencyRate;
      candidates.push({
        message,
        targets: qualifyingTargets,
        value: {
          fixedAmount: {
            amount: String(convertedFixed.toFixed(2)),
            appliesToEachItem: false, // Applied once across the bundle box items
          },
        },
      });
    } else {
      const clampedPct = Math.min(100, Math.max(0, discountVal));
      candidates.push({
        message,
        targets: qualifyingTargets,
        value: {
          percentage: {
            value: clampedPct,
          },
        },
      });
    }
  }

  if (candidates.length === 0) {
    return { operations: [] };
  }

  // 7. Return product discount operations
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
