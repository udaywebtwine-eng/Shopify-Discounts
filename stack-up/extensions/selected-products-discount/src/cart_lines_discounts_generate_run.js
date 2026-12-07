import {
  ProductDiscountSelectionStrategy,
} from '../generated/api';

/**
 * ============================================================================
 * STACKUP SELECTED PRODUCTS / SPECIAL ADD-ONS ENGINE (SHARDED ARCHITECTURE)
 * ============================================================================
 * 
 * Evaluates companion add-on discounts at checkout:
 * - When the Target / Main Product is in the cart,
 * - Any qualifying Recommended Add-On items in the cart receive the discount.
 * 
 * SCHEMA DICTIONARY (Reused across StackUp):
 * ----------------------------------------------------------------------------
 * id    -> Unique offer numeric ID
 * t     -> Offer Title (shown on checkout discount pill)
 * wt    -> Storefront Widget Title
 * d     -> Discount percentage value (e.g. 15 for 15% OFF)
 * items -> List of companion add-on items:
 *          - id: Product ID
 *          - vid: Default Variant ID
 *          - vids: Array of specific allowed variant IDs (optional)
 *          - t: Product title
 *          - p: Price in cents
 *          - dp: Discounted price in cents
 *          - q: Required quantity (default 1)
 *          - df: true if default checked
 * ----------------------------------------------------------------------------
 * 
 * @typedef {import("../generated/api").CartInput} RunInput
 * @typedef {import("../generated/api").CartLinesDiscountsGenerateRunResult} CartLinesDiscountsGenerateRunResult
 */

/**
 * Extracts numeric ID from a Shopify GID or string ID.
 * @param {string|null|undefined} id
 * @returns {string}
 */
function getNumericId(id) {
  if (!id) return '';
  return String(id).split('/').pop().trim();
}

/**
 * Parses JSON configuration stored in a metafield.
 * @param {string|null|undefined} metafieldValue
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
 * Extracts active selected product offers from shop metafield (Legacy fallback).
 * @param {RunInput} input
 * @returns {Array<object>}
 */
function getLegacyShopOffersList(input) {
  const shopMetaValue = input.shop?.offersMetafield?.value;
  if (!shopMetaValue) return [];

  const map = parseJson(shopMetaValue);
  if (!map || typeof map !== 'object') return [];

  const seen = new Set();
  const list = [];
  for (const key of Object.keys(map)) {
    const offer = map[key];
    if (!offer || typeof offer !== 'object') continue;
    const idKey = offer.id || offer.numericId || offer.offerId || key;
    if (!seen.has(idKey)) {
      seen.add(idKey);
      list.push(offer);
    }
  }
  return list;
}

/**
 * Main discount evaluation function for Special Add-Ons / Selected Products.
 * 
 * @param {RunInput} input
 * @returns {CartLinesDiscountsGenerateRunResult}
 */
export function cartLinesDiscountsGenerateRun(input) {
  // 1. Guard: Check if StackUp app is explicitly disabled in the theme embed
  if (input.shop?.appStatus?.value === 'false') {
    return { operations: [] };
  }

  // 1b. Ignore legacy standalone discount nodes (only master discount evaluates)
  const nodeConfig = parseJson(input.discount?.metafield?.value);
  if (nodeConfig && !nodeConfig.isMaster) {
    return { operations: [] };
  }

  // 1c. Validate discount class (PRODUCT)
  const discountClasses = input.discount?.discountClasses;
  if (Array.isArray(discountClasses) && !discountClasses.includes("PRODUCT")) {
    return { operations: [] };
  }

  // 2. Guard: Cart must have items
  if (!input.cart?.lines?.length) {
    return { operations: [] };
  }

  // 3. Pre-index cart lines by product ID and variant ID (track _stackup_bundle proof)
  const cartLinesByProduct = new Map(); // Map<prodNumId, Array<entry>>
  const allSelectedBundleTags = new Set();

  for (const line of input.cart.lines) {
    if (line.merchandise?.__typename === 'ProductVariant') {
      const prod = line.merchandise.product;
      const variantId = line.merchandise.id ? String(line.merchandise.id).trim() : '';
      if (!prod?.id) continue;

      const fullProdId = String(prod.id).trim();
      const numProdId = getNumericId(fullProdId);
      const numVarId = variantId ? getNumericId(variantId) : '';
      const qty = Number(line.quantity) || 1;
      const bundleAttr = line.attribute?.value ? String(line.attribute.value).trim() : '';

      if (bundleAttr.startsWith('selected_')) {
        allSelectedBundleTags.add(bundleAttr);
      }

      if (!cartLinesByProduct.has(numProdId)) {
        cartLinesByProduct.set(numProdId, []);
      }
      cartLinesByProduct.get(numProdId).push({
        line,
        qty,
        variantId,
        numVarId,
        product: prod,
        bundleAttr,
      });
    }
  }

  if (allSelectedBundleTags.size === 0) {
    return { operations: [] };
  }

  const doesSelectedTagMatchOffer = (bundleTag, offerIdVal, targetProdNumId) => {
    if (!bundleTag || !bundleTag.startsWith('selected_')) return false;
    const seg = bundleTag.slice('selected_'.length).split('_')[0] || '';
    if (!seg || seg === 'sample-offer' || seg === 'sample' || seg === 'selected') {
      return true;
    }
    const cleanOffer = offerIdVal ? getNumericId(offerIdVal) : '';
    if (cleanOffer && seg === cleanOffer) return true;
    if (targetProdNumId && seg === targetProdNumId) return true;
    return !cleanOffer;
  };

  const candidates = [];
  const processedOfferKeys = new Set();

  // 4. Priority A: Evaluate Product-level sharded metafields on Target Products in cart
  for (const line of input.cart.lines) {
    if (line.merchandise?.__typename === 'ProductVariant') {
      const targetBundleAttr = line.attribute?.value ? String(line.attribute.value).trim() : '';
      if (!targetBundleAttr.startsWith('selected_')) continue;

      const prod = line.merchandise.product;
      const prodNumId = getNumericId(prod?.id);
      const metaVal = prod?.selectedOffers?.value;
      if (!metaVal) continue;

      const offer = parseJson(metaVal);
      if (!offer || typeof offer !== 'object') continue;

      const offerId = String(offer.id || offer.numericId || offer.offerId || '');
      if (!doesSelectedTagMatchOffer(targetBundleAttr, offerId, prodNumId)) {
        continue;
      }

      const offerDedupKey = `${offerId || prodNumId}:${targetBundleAttr}`;
      if (processedOfferKeys.has(offerDedupKey)) {
        continue;
      }

      const discountPercentage = Number(offer.d ?? offer.percentage ?? 0);
      if (discountPercentage <= 0) continue;

      const items = offer.items || offer.offeredProducts || [];
      if (!Array.isArray(items) || items.length === 0) continue;

      const qualifyingLineIds = [];

      for (const item of items) {
        if (!item?.id) continue;

        const itemNumId = getNumericId(item.id || item.numericId);
        const reqQty = Math.max(1, parseInt(item.q ?? item.quantity ?? 1, 10) || 1);
        const specificVarIds = Array.isArray(item.vids) && item.vids.length > 0
          ? new Set(item.vids.map((v) => getNumericId(v)))
          : null;

        const addonLines = cartLinesByProduct.get(itemNumId) || [];
        // Require add-on lines to share the exact same `selected_` bundle tag from the StackUp widget
        const matchingLines = addonLines.filter((entry) => {
          if (entry.line.id === line.id) return false;
          if (entry.bundleAttr !== targetBundleAttr) return false;
          return !specificVarIds || specificVarIds.size === 0 || specificVarIds.has(entry.numVarId);
        });

        // Strictly verify that required quantity is satisfied by allowed variants
        const matchingInCart = matchingLines.reduce((sum, entry) => sum + entry.qty, 0);
        if (matchingInCart >= reqQty) {
          for (const entry of matchingLines) {
            qualifyingLineIds.push(entry.line.id);
          }
        }
      }

      if (qualifyingLineIds.length > 0) {
        processedOfferKeys.add(offerDedupKey);
        const clampedPct = Math.min(100, Math.max(0, discountPercentage));
        candidates.push({
          message: offer.t || offer.title || `${clampedPct}% OFF Add-on`,
          targets: qualifyingLineIds.map((id) => ({
            cartLine: { id },
          })),
          value: {
            percentage: {
              value: clampedPct,
            },
          },
        });
      }
    }
  }

  // 5. Priority B: Fallback to Shop-level legacy map (if no product candidates found)
  if (candidates.length === 0) {
    const legacyOffers = getLegacyShopOffersList(input);
    for (const offer of legacyOffers) {
      const percentage = Number(offer.percentage || offer.d || 0);
      if (percentage <= 0) continue;

      const offerId = String(offer.id || offer.numericId || offer.offerId || '');
      const targetProductIds = new Set();
      const rawTargets = Array.isArray(offer.targetProducts)
        ? offer.targetProducts
        : offer.targetProductId
        ? [{ id: offer.targetProductId }]
        : [];

      rawTargets.forEach((p) => {
        if (p?.id) {
          targetProductIds.add(getNumericId(p.id));
        }
      });

      const matchingBundleTags = new Set();
      if (targetProductIds.size === 0) {
        for (const tag of allSelectedBundleTags) {
          if (doesSelectedTagMatchOffer(tag, offerId, '')) {
            matchingBundleTags.add(tag);
          }
        }
      } else {
        for (const targetId of targetProductIds) {
          const entries = cartLinesByProduct.get(targetId) || [];
          for (const entry of entries) {
            if (entry.bundleAttr.startsWith('selected_') && doesSelectedTagMatchOffer(entry.bundleAttr, offerId, targetId)) {
              matchingBundleTags.add(entry.bundleAttr);
            }
          }
        }
      }

      if (matchingBundleTags.size === 0) continue;

      const rawOffered = Array.isArray(offer.offeredProducts)
        ? offer.offeredProducts
        : Array.isArray(offer.products)
        ? offer.products
        : Array.isArray(offer.items)
        ? offer.items
        : [];

      for (const targetTag of matchingBundleTags) {
        const qualifyingLineIds = [];

        for (const item of rawOffered) {
          if (!item?.id) continue;
          const itemNumId = getNumericId(item.id);
          const reqQty = Math.max(1, parseInt(item.quantity ?? item.q ?? 1, 10) || 1);
          const addonLines = (cartLinesByProduct.get(itemNumId) || []).filter(
            (entry) => entry.bundleAttr === targetTag
          );
          const totalInCart = addonLines.reduce((sum, entry) => sum + entry.qty, 0);

          if (totalInCart >= reqQty) {
            for (const entry of addonLines) {
              qualifyingLineIds.push(entry.line.id);
            }
          }
        }

        if (qualifyingLineIds.length > 0) {
          const clampedPercentage = Math.min(100, Math.max(0, percentage));
          candidates.push({
            message: offer.title || offer.t || `${clampedPercentage}% OFF`,
            targets: qualifyingLineIds.map((id) => ({
              cartLine: { id },
            })),
            value: {
              percentage: {
                value: clampedPercentage,
              },
            },
          });
        }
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
