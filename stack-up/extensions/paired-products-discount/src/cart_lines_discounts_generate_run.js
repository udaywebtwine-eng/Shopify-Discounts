import {
  OrderDiscountSelectionStrategy,
} from '../generated/api';

/**
 * @typedef {import("../generated/api").CartInput} RunInput
 * @typedef {import("../generated/api").CartLinesDiscountsGenerateRunResult} CartLinesDiscountsGenerateRunResult
 */

/**
 * Extracts numeric ID from a Shopify GID or string ID.
 * @param {string} id
 * @returns {string}
 */
function getNumericId(id) {
  if (!id) return '';
  return String(id).split('/').pop().trim();
}

/**
 * Parses JSON configuration stored in a metafield.
 * @param {string|null} metafieldValue
 * @returns {object|null}
 */
function parseJson(metafieldValue) {
  if (!metafieldValue) return null;
  try {
    return JSON.parse(metafieldValue);
  } catch {
    return null;
  }
}

/**
 * Parses a product's suggested_products metafield value into an array of product GIDs.
 * @param {string|null} metafieldValue
 * @returns {Array<string>}
 */
function parseSuggestedProductIds(metafieldValue) {
  if (!metafieldValue) return [];
  try {
    const parsed = JSON.parse(metafieldValue);
    if (Array.isArray(parsed)) {
      return parsed.map((id) => String(id).trim());
    }
  } catch {
    return String(metafieldValue)
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Extracts active paired product offers from:
 * 1. Product-level sharded metafield (`product.pairedBundle.value`)
 * 2. Legacy master shop metafield (`shop.offersMetafield.value`) as fallback.
 * @param {RunInput} input
 * @returns {Array<object>}
 */
function getOffersList(input) {
  // If this discount node is an old legacy node (not isMaster), ignore it completely
  const nodeConfig = parseJson(input.discount?.metafield?.value);
  if (nodeConfig && !nodeConfig.isMaster) {
    return [];
  }

  const seen = new Set();
  const list = [];

  // 1. Sharded product-level metafield: product.pairedBundle.value
  for (const line of input.cart?.lines || []) {
    if (line.merchandise?.__typename === 'ProductVariant') {
      const product = line.merchandise.product;
      const bundleMeta = product?.pairedBundle?.value;
      if (bundleMeta) {
        const bundle = parseJson(bundleMeta);
        if (bundle && typeof bundle === 'object') {
          const idKey = String(bundle.id || bundle.numericId || bundle.t || bundle.title || product.id);
          const mainQty = Number(bundle.mq || bundle.mainQuantity) || 1;
          const mainProdEntry = { id: product.id, quantity: mainQty };
          if (Array.isArray(bundle.mvids) && bundle.mvids.length > 0) {
            mainProdEntry.vids = bundle.mvids;
          }

          if (!seen.has(idKey)) {
            seen.add(idKey);
            list.push({
              ...bundle,
              mainProducts: [mainProdEntry],
              subProducts: bundle.subs || bundle.subProducts || [],
              percentage: Number(bundle.d ?? bundle.percentage) || 0,
              title: bundle.t || bundle.title || '',
            });
          } else {
            // Offer already registered for another main product: merge this main product into it!
            const existingOffer = list.find((o) => String(o.id || o.numericId || o.t || o.title) === idKey);
            if (existingOffer && Array.isArray(existingOffer.mainProducts)) {
              const alreadyHas = existingOffer.mainProducts.some((p) => getNumericId(p.id) === getNumericId(product.id));
              if (!alreadyHas) {
                existingOffer.mainProducts.push(mainProdEntry);
              }
            }
          }
        }
      }
    }
  }

  if (list.length > 0) return list;

  // 2. Fallback: Retrieve active offers from the master shop metafield
  const shopMetaValue = input.shop?.offersMetafield?.value;
  if (shopMetaValue) {
    const map = parseJson(shopMetaValue);
    if (map && typeof map === 'object') {
      for (const key of Object.keys(map)) {
        const offer = map[key];
        if (!offer || typeof offer !== 'object') continue;
        const idKey = offer.numericId || offer.offerId || offer.title || key;
        if (!seen.has(idKey)) {
          seen.add(idKey);
          list.push({
            ...offer,
            percentage: Number(offer.d ?? offer.percentage) || 0,
            title: offer.t || offer.title || '',
            subProducts: offer.subs || offer.subProducts || [],
          });
        }
      }
      if (list.length > 0) return list;
    }
  }

  return [];
}

/**
 * @param {RunInput} input
 * @returns {CartLinesDiscountsGenerateRunResult}
 */
export function cartLinesDiscountsGenerateRun(input) {
  // 1. Check if StackUp is enabled in the shop metafield
  if (input.shop?.appStatus?.value === 'false') {
    return { operations: [] };
  }

  // 1b. Validate discount class (ORDER or PRODUCT)
  const discountClasses = input.discount?.discountClasses;
  if (Array.isArray(discountClasses) && !discountClasses.includes("ORDER") && !discountClasses.includes("PRODUCT")) {
    return { operations: [] };
  }

  if (!input.cart.lines.length) {
    return { operations: [] };
  }

  // 2. Retrieve active paired offers
  const offers = getOffersList(input);
  if (offers.length === 0) {
    return { operations: [] };
  }

  // Group strictly storefront-tagged paired bundle lines (`_stackup_bundle: paired_*`)
  const pairedBundleGroups = new Map();

  for (const line of input.cart.lines) {
    if (line.merchandise?.__typename !== 'ProductVariant') continue;
    const bundleTag = line.attribute?.value ? String(line.attribute.value).trim() : '';
    if (!bundleTag.startsWith('paired_')) continue;

    const product = line.merchandise.product;
    if (!product?.id) continue;

    const fullId = String(product.id).trim();
    const numId = getNumericId(fullId);
    const varId = line.merchandise.id ? String(line.merchandise.id).trim() : '';

    if (!pairedBundleGroups.has(bundleTag)) {
      pairedBundleGroups.set(bundleTag, []);
    }
    pairedBundleGroups.get(bundleTag).push({
      lineId: line.id,
      productId: fullId,
      numericId: numId,
      variantId: varId,
      variantNumericId: getNumericId(varId),
      quantity: Number(line.quantity) || 1,
      suggestedMetafieldIds: parseSuggestedProductIds(product.suggestedProducts?.value),
    });
  }

  if (pairedBundleGroups.size === 0) {
    return { operations: [] };
  }

  const candidates = [];

  for (const offer of offers) {
    const rawPercentage = Number(offer.percentage);
    if (isNaN(rawPercentage) || rawPercentage <= 0) continue;
    const percentage = Math.min(100, Math.max(0, rawPercentage));

    const offerIdCandidates = new Set(
      [offer.id, offer.numericId, offer.offerId]
        .filter(Boolean)
        .map((v) => getNumericId(v))
    );

    // Build main products set & requirements
    const mainProductIds = new Set();
    const mainVariantIds = new Set();
    let hasSpecificMainVariants = false;

    const rawMains = Array.isArray(offer.mainProducts)
      ? offer.mainProducts
      : Array.isArray(offer.mainProductIds)
      ? offer.mainProductIds.map((id) => ({ id }))
      : [];

    rawMains.forEach((item) => {
      if (item?.id) {
        const fullId = String(item.id).trim();
        const numId = getNumericId(fullId);
        mainProductIds.add(fullId);
        mainProductIds.add(numId);

        const specificMainVids = item.vids || (Array.isArray(item.variants) && item.variants.length > 0 && typeof item.variants[0] === 'string' ? item.variants : null);
        if (Array.isArray(specificMainVids) && specificMainVids.length > 0) {
          hasSpecificMainVariants = true;
          specificMainVids.forEach((v) => {
            const vId = String(typeof v === 'object' ? v.id : v).trim();
            mainVariantIds.add(vId);
            mainVariantIds.add(getNumericId(vId));
          });
        }
      }
    });

    // Build sub products set & requirements
    const subProductIds = new Set();
    const subVariantIds = new Set();
    let hasSpecificSubVariants = false;

    const rawSubs = Array.isArray(offer.subProducts)
      ? offer.subProducts
      : Array.isArray(offer.subProductIds)
      ? offer.subProductIds.map((id) => ({ id }))
      : [];

    rawSubs.forEach((item) => {
      if (item?.id) {
        const fullId = String(item.id).trim();
        const numId = getNumericId(fullId);
        subProductIds.add(fullId);
        subProductIds.add(numId);

        const specificVids = item.vids || (Array.isArray(item.variants) && item.variants.length > 0 && typeof item.variants[0] === 'string' ? item.variants : null);
        if (Array.isArray(specificVids) && specificVids.length > 0) {
          hasSpecificSubVariants = true;
          specificVids.forEach((v) => {
            const vId = String(typeof v === 'object' ? v.id : v).trim();
            subVariantIds.add(vId);
            subVariantIds.add(getNumericId(vId));
          });
        }
      }
    });

    const qualifiedLineIdsForOffer = new Set();

    for (const [bundleTag, groupLines] of pairedBundleGroups.entries()) {
      const tagOfferSeg = bundleTag.slice('paired_'.length).split('_')[0] || '';
      if (
        offerIdCandidates.size > 0 &&
        tagOfferSeg &&
        tagOfferSeg !== 'sample-offer' &&
        tagOfferSeg !== 'sample' &&
        tagOfferSeg !== 'paired' &&
        !offerIdCandidates.has(tagOfferSeg) &&
        !mainProductIds.has(tagOfferSeg)
      ) {
        continue;
      }

      const groupProductIds = new Set();
      for (const entry of groupLines) {
        groupProductIds.add(entry.productId);
        groupProductIds.add(entry.numericId);
      }

      const hasMainProduct = rawMains.some((item) => {
        const fullId = String(item.id).trim();
        const numId = getNumericId(fullId);
        const requiredQty = Number(item.quantity) || 1;
        const specificVids = item.vids || (Array.isArray(item.variants) && item.variants.length > 0 && typeof item.variants[0] === 'string' ? item.variants : null);
        const vidsSet = Array.isArray(specificVids) && specificVids.length > 0
          ? new Set(specificVids.flatMap((v) => [String(typeof v === 'object' ? v.id : v).trim(), getNumericId(typeof v === 'object' ? v.id : v)]))
          : null;

        let matchingQty = 0;
        for (const entry of groupLines) {
          if (entry.productId === fullId || entry.numericId === numId) {
            if (!vidsSet || vidsSet.has(entry.variantId) || vidsSet.has(entry.variantNumericId)) {
              matchingQty += entry.quantity;
            }
          }
        }
        return matchingQty >= requiredQty;
      });

      let hasSubProduct = rawSubs.some((item) => {
        const fullId = String(item.id).trim();
        const numId = getNumericId(fullId);
        const requiredQty = Number(item.quantity || item.q) || 1;
        const specificVids = item.vids || (Array.isArray(item.variants) && item.variants.length > 0 && typeof item.variants[0] === 'string' ? item.variants : null);
        const vidsSet = Array.isArray(specificVids) && specificVids.length > 0
          ? new Set(specificVids.flatMap((v) => [String(typeof v === 'object' ? v.id : v).trim(), getNumericId(typeof v === 'object' ? v.id : v)]))
          : null;

        let matchingQty = 0;
        for (const entry of groupLines) {
          if (entry.productId === fullId || entry.numericId === numId) {
            if (!vidsSet || vidsSet.has(entry.variantId) || vidsSet.has(entry.variantNumericId)) {
              matchingQty += entry.quantity;
            }
          }
        }
        return matchingQty >= requiredQty;
      });

      if (!hasSubProduct && subProductIds.size === 0) {
        for (const item of groupLines) {
          if (mainProductIds.has(item.productId) || mainProductIds.has(item.numericId)) {
            if (item.suggestedMetafieldIds.some((id) => groupProductIds.has(id) || groupProductIds.has(getNumericId(id)))) {
              hasSubProduct = true;
              break;
            }
          }
        }
      }

      if (!hasMainProduct || !hasSubProduct) continue;

      for (const entry of groupLines) {
        const matchesMainVariant = !hasSpecificMainVariants ||
          (entry.variantId && (mainVariantIds.has(entry.variantId) || mainVariantIds.has(entry.variantNumericId)));
        const isMain = (mainProductIds.has(entry.productId) || mainProductIds.has(entry.numericId)) && matchesMainVariant;

        const matchesSubVariant = !hasSpecificSubVariants ||
          (entry.variantId && (subVariantIds.has(entry.variantId) || subVariantIds.has(entry.variantNumericId)));
        let isSub = (subProductIds.has(entry.productId) || subProductIds.has(entry.numericId)) && matchesSubVariant;

        if (!isSub && subProductIds.size === 0) {
          for (const mEntry of groupLines) {
            if (
              (mainProductIds.has(mEntry.productId) || mainProductIds.has(mEntry.numericId)) &&
              (mEntry.suggestedMetafieldIds.includes(entry.productId) || mEntry.suggestedMetafieldIds.includes(entry.numericId))
            ) {
              isSub = true;
              break;
            }
          }
        }

        if (isMain || isSub) {
          qualifiedLineIdsForOffer.add(entry.lineId);
        }
      }
    }

    if (qualifiedLineIdsForOffer.size === 0) continue;

    // Exclude ALL cart lines not part of a verified qualifying paired bundle for this offer
    const excludedCartLineIds = input.cart.lines
      .filter((line) => !qualifiedLineIdsForOffer.has(line.id))
      .map((line) => line.id);

    candidates.push({
      message: offer.title || offer.t || `${percentage}% OFF PAIRED OFFER`,
      targets: [
        {
          orderSubtotal: {
            excludedCartLineIds,
          },
        },
      ],
      value: {
        percentage: {
          value: percentage,
        },
      },
    });
  }

  if (candidates.length === 0) {
    return { operations: [] };
  }

  return {
    operations: [
      {
        orderDiscountsAdd: {
          candidates,
          selectionStrategy: OrderDiscountSelectionStrategy.First,
        },
      },
    ],
  };
}
