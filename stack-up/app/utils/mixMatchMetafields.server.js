import prisma from "../db.server.js";
import { computeOfferStatus } from "./timezone.js";
import { DEFAULT_MIX_MATCH_WIDGET_SETTINGS } from "./mixMatchConstants.js";
import { updateMixMatchMasterFunctionConfig } from "./masterDiscount.server.js";

export { DEFAULT_MIX_MATCH_WIDGET_SETTINGS };

/**
 * ============================================================================
 * STACKUP MIX & MATCH / BUILD A BOX - PRODUCT-LEVEL METAFELD ENGINE
 * ============================================================================
 * 
 * Synchronizes active Mix & Match / Build a Box campaigns into product-level
 * sharded metafields:
 *   `product.metafields.stack_up.mix_match_offer`
 * 
 * And provides fallback shop-level metafield:
 *   `shop.metafields.stack_up.mix_match_offers`
 */

/**
 * Safely parses the configuration JSON of a Mix & Match offer.
 * @param {object} offer
 * @returns {object}
 */
export function getMixMatchConfiguration(offer) {
  if (!offer) return {};
  try {
    if (typeof offer.configuration === "string") {
      return JSON.parse(offer.configuration);
    }
    if (typeof offer.configuration === "object" && offer.configuration !== null) {
      return offer.configuration;
    }
  } catch (_e) {
    // ignore malformed JSON
  }
  return {};
}

/**
 * Formats a product ID into a canonical Shopify GID.
 * @param {string|number} id
 * @returns {string}
 */
export function toProductGid(id) {
  if (!id) return "";
  const str = String(id).trim();
  if (str.startsWith("gid://shopify/Product/")) return str;
  const num = str.split("/").pop();
  return `gid://shopify/Product/${num}`;
}

/**
 * Extracts numeric ID string.
 * @param {string|number} id
 * @returns {string}
 */
export function toNumericId(id) {
  if (!id) return "";
  const str = String(id).trim();
  return str.split("/").pop();
}

/**
 * Normalizes discount tiers into a validated, sorted array.
 * @param {Array} rawTiers
 * @returns {Array}
 */
export function normalizeMixMatchTiers(rawTiers = []) {
  if (!Array.isArray(rawTiers)) return [];
  return rawTiers
    .map((t) => {
      const items = Math.max(1, parseInt(t.items ?? t.minItems ?? t.quantity ?? 1, 10) || 1);
      const discountType = String(t.discountType ?? t.dType ?? "PERCENTAGE").toUpperCase() === "FIXED_AMOUNT" ? "FIXED_AMOUNT" : "PERCENTAGE";
      const discountValue = Math.max(0, parseFloat(t.discountValue ?? t.dVal ?? t.discount ?? 0) || 0);
      const label = String(t.label ?? (discountType === "PERCENTAGE" ? `Pick ${items}, save ${discountValue}%` : `Pick ${items}, save ${discountValue}`)).trim();

      return {
        items,
        discountType,
        discountValue,
        label,
        dType: discountType === "FIXED_AMOUNT" ? "F" : "P",
        dVal: discountValue,
      };
    })
    .filter((t) => t.items > 0 && t.discountValue > 0)
    .sort((a, b) => a.items - b.items);
}

/**
 * Deletes the `mix_match_offer` metafield from specified products.
 * @param {object} admin
 * @param {Array<string|number>} productIds
 */
export async function removeMixMatchMetafieldFromProducts(admin, productIds = []) {
  if (!admin || !Array.isArray(productIds) || productIds.length === 0) return;

  const validGids = productIds.map(toProductGid).filter(Boolean);
  if (validGids.length === 0) return;

  const BATCH_SIZE = 25;
  for (let i = 0; i < validGids.length; i += BATCH_SIZE) {
    const chunk = validGids.slice(i, i + BATCH_SIZE);
    const deleteInputs = chunk.map((ownerId) => ({
      ownerId,
      namespace: "stack_up",
      key: "mix_match_offer",
    }));

    try {
      const res = await admin.graphql(
        `#graphql
        mutation DeleteProductMixMatchMetafields($metafields: [MetafieldIdentifierInput!]!) {
          metafieldsDelete(metafields: $metafields) {
            deletedMetafields {
              ownerId
              namespace
              key
            }
            userErrors {
              field
              message
            }
          }
        }`,
        { variables: { metafields: deleteInputs } }
      );
      const json = await res.json();
      const userErrors = json.data?.metafieldsDelete?.userErrors || [];
      if (userErrors.length > 0) {
        console.error("[MixMatchMetafields] UserErrors deleting product mix_match_offer:", userErrors);
        throw new Error(userErrors.map((u) => u.message).join(", "));
      }
    } catch (err) {
      console.error("[MixMatchMetafields] Error deleting product mix_match_offer:", err);
      throw err;
    }
  }
}

/**
 * Synchronizes all active MIX_MATCH offers to individual Product Metafields:
 *   `product.metafields.stack_up.mix_match_offer`
 * 
 * @param {object} admin - Authenticated Shopify GraphQL client
 * @param {string} [shopDomain]
 */
export async function syncAllActiveMixMatchOffersToShopMetafield(admin, shopDomain = null) {
  if (!admin) return;

  try {
    const shopRes = await admin.graphql(
      `#graphql
      query GetShopDetailsForMixMatch {
        shop {
          id
          myshopifyDomain
          ianaTimezone
          currencyCode
        }
      }`
    );
    const shopJson = await shopRes.json();
    const shopData = shopJson.data?.shop;
    const shopId = shopData?.id;
    if (!shopId) return;

    const canonicalShop = (shopDomain || shopData?.myshopifyDomain || "").trim();
    if (!canonicalShop) return;

    const cleanShop = canonicalShop.replace(".myshopify.com", "");
    const shopFilter = {
      OR: [
        { shop: canonicalShop },
        { shop: cleanShop },
        { shop: `${cleanShop}.myshopify.com` },
      ],
    };

    // 1. Fetch all MIX_MATCH offers for this shop
    const allOffers = await prisma.offer.findMany({
      where: {
        AND: [
          shopFilter,
          { type: "MIX_MATCH" },
        ],
      },
      orderBy: { createdAt: "desc" },
    });

    const activeOffers = [];
    const allCandidateProductIds = new Set();
    const shopTimezone = shopData?.ianaTimezone || "UTC";

    // 2. Identify active offers and collect candidate products for cleanup
    for (const o of allOffers) {
      const realStatus = computeOfferStatus(o, shopTimezone);
      if (realStatus !== o.status && o.status !== "EXPIRED" && o.status !== "DEACTIVATED") {
        prisma.offer.update({ where: { id: o.id }, data: { status: realStatus } }).catch(() => {});
      }

      const cfg = getMixMatchConfiguration(o);
      (cfg.eligibleProducts || []).forEach((p) => {
        const id = toNumericId(p?.id || p);
        if (id) allCandidateProductIds.add(id);
      });
      (cfg.targetProducts || []).forEach((p) => {
        const id = toNumericId(p?.id || p);
        if (id) allCandidateProductIds.add(id);
      });

      if (realStatus === "ACTIVE") {
        activeOffers.push({ offer: o, cfg });
      }
    }

    // 2b. Also discover any store products currently holding product.metafields.stack_up.mix_match_offer
    // so any orphaned or mode-switched products get thoroughly cleaned up (with cursor pagination)
    try {
      let hasNextPage = true;
      let cursor = null;
      while (hasNextPage) {
        const qRes = await admin.graphql(
          `#graphql
          query FindMixMatchMetafields($cursor: String) {
            products(first: 250, after: $cursor) {
              pageInfo {
                hasNextPage
                endCursor
              }
              nodes {
                id
                metafield(namespace: "stack_up", key: "mix_match_offer") {
                  id
                }
              }
            }
          }`,
          { variables: { cursor } }
        );
        const qJson = await qRes.json();
        const prodData = qJson.data?.products;
        const nodes = prodData?.nodes || [];
        for (const node of nodes) {
          if (node?.metafield?.id) {
            const numId = toNumericId(node.id);
            if (numId) allCandidateProductIds.add(numId);
          }
        }
        hasNextPage = prodData?.pageInfo?.hasNextPage === true;
        cursor = prodData?.pageInfo?.endCursor || null;
        if (!cursor) break;
      }
    } catch (qErr) {
      console.warn("[MixMatchMetafields] Error querying products with mix_match_offer:", qErr);
    }

    const productMetafieldMap = new Map();
    const activeProductGids = new Set();
    const shopOffersMap = {};
    const allActiveCollectionGids = new Set();

    // 3. For each active offer, prepare compact sharded product metafield
    for (const { offer, cfg } of activeOffers) {
      const minItems = Math.max(1, parseInt(cfg.minItems || 3, 10));
      const maxItems = Math.max(minItems, parseInt(cfg.maxItems || minItems, 10));
      const allowDuplicates = true;
      const maxQuantityPerProduct = cfg.maxQuantityPerProduct ? parseInt(cfg.maxQuantityPerProduct, 10) : null;
      const displayMode = cfg.displayMode || "SPECIFIC_PRODUCTS";
      const normalizedTiers = normalizeMixMatchTiers(cfg.tiers || []);

      const hasCols = Array.isArray(cfg.eligibleCollections) && cfg.eligibleCollections.length > 0;
      const hasProds = Array.isArray(cfg.eligibleProducts) && cfg.eligibleProducts.length > 0;
      const applyTo =
        cfg.applyTo === "PRODUCTS" || cfg.applyTo === "COLLECTIONS"
          ? cfg.applyTo
          : (hasCols && !hasProds ? "COLLECTIONS" : hasCols ? "COLLECTIONS" : "PRODUCTS");

      // Anchor/target products where widget should be displayed
      const targetProductIds = (cfg.targetProducts || []).map((p) => toNumericId(typeof p === "object" ? p.id : p)).filter(Boolean);

      let collectionProductIds = [];
      let collectionHandles = [];
      const collectionNumericIds = [];
      const explicitProductIds = [];
      const explicitProductHandles = [];

      if (applyTo === "COLLECTIONS" && hasCols) {
        for (const col of cfg.eligibleCollections) {
          const colId = typeof col === "object" ? col.id : String(col);
          if (!colId) continue;
          const numColId = toNumericId(colId);
          const fullGid = colId.startsWith("gid://") ? colId : `gid://shopify/Collection/${numColId}`;
          if (numColId && !collectionNumericIds.includes(numColId)) {
            collectionNumericIds.push(numColId);
          }
          allActiveCollectionGids.add(fullGid);

          const cachedHandle = typeof col === "object" ? col.handle : null;
          if (cachedHandle && !collectionHandles.includes(cachedHandle)) {
            collectionHandles.push(cachedHandle);
          }

          // Only expand collection products when ALL_ELIGIBLE needs product-page metafields
          // or when cached handle is missing (need handle for Liquid collections[handle]).
          const needsProductList = displayMode === "ALL_ELIGIBLE";
          if (!needsProductList && cachedHandle) {
            continue;
          }

          let hasNextPage = true;
          let endCursor = null;

          while (hasNextPage) {
            try {
              const colRes = await admin.graphql(
                `#graphql
                query GetCollectionProducts($id: ID!, $cursor: String) {
                  collection(id: $id) {
                    id
                    handle
                    ${needsProductList ? `
                    products(first: 250, after: $cursor) {
                      pageInfo {
                        hasNextPage
                        endCursor
                      }
                      nodes {
                        id
                      }
                    }` : ""}
                  }
                }`,
                { variables: { id: fullGid, cursor: endCursor } }
              );
              const colJson = await colRes.json();
              const colNode = colJson.data?.collection;
              const h = colNode?.handle || cachedHandle;
              if (h && !collectionHandles.includes(h)) collectionHandles.push(h);

              if (needsProductList) {
                const nodes = colNode?.products?.nodes || [];
                nodes.forEach((n) => {
                  if (n?.id) {
                    const numId = toNumericId(n.id);
                    collectionProductIds.push(numId);
                    allCandidateProductIds.add(numId);
                  }
                });
                hasNextPage = Boolean(colNode?.products?.pageInfo?.hasNextPage);
                endCursor = colNode?.products?.pageInfo?.endCursor || null;
              } else {
                hasNextPage = false;
              }
            } catch (colErr) {
              console.warn("[MixMatchSync] Error fetching collection info:", colErr);
              hasNextPage = false;
            }
          }
        }
      } else if (applyTo === "PRODUCTS" && hasProds) {
        (cfg.eligibleProducts || []).forEach((p) => {
          if (!p) return;
          const numId = toNumericId(typeof p === "object" ? p.id : p);
          if (numId && !explicitProductIds.includes(numId)) explicitProductIds.push(numId);
          if (typeof p === "object" && p.handle && !explicitProductHandles.includes(p.handle)) {
            explicitProductHandles.push(p.handle);
          }
        });

        // If any explicit products are missing handles, fetch them via GraphQL
        const missingHandleIds = explicitProductIds.filter((id) => {
          const found = (cfg.eligibleProducts || []).find((p) => toNumericId(typeof p === "object" ? p.id : p) === id);
          return !found || typeof found !== "object" || !found.handle;
        });
        if (missingHandleIds.length > 0) {
          try {
            const gids = missingHandleIds.map((id) => `gid://shopify/Product/${id}`);
            const hRes = await admin.graphql(
              `#graphql
              query GetMissingHandles($ids: [ID!]!) {
                nodes(ids: $ids) {
                  ... on Product {
                    id
                    handle
                  }
                }
              }`,
              { variables: { ids: gids } }
            );
            const hJson = await hRes.json();
            const pNodes = hJson.data?.nodes || [];
            for (const node of pNodes) {
              if (node?.handle && !explicitProductHandles.includes(node.handle)) {
                explicitProductHandles.push(node.handle);
              }
            }
          } catch (hErr) {
            console.warn("[MixMatchMetafields] Error fetching missing handles:", hErr);
          }
        }
      }

      const combinedPool = applyTo === "PRODUCTS" ? explicitProductIds : [];

      // Compact payload (~400-700 bytes in Collections mode; no collection product IDs stored)
      const bundleId = `mix_match_${offer.numericId || offer.id}`;
      const payload = {
        id: String(offer.numericId || offer.id),
        bid: bundleId,
        t: String(offer.title || "Mix & Match Box"),
        wt: String(cfg.widgetTitle || offer.widgetTitle || "Build Your Custom Box"),
        wst: String(cfg.widgetSubtitle || ""),
        min: minItems,
        max: maxItems,
        dup: allowDuplicates,
        maxPerProd: maxQuantityPerProduct,
        mode: displayMode,
        applyTo,
        tiers: normalizedTiers,
        pool: combinedPool,
        colIds: collectionNumericIds,
        cols: Array.from(new Set(collectionHandles.filter(Boolean))),
        prods: Array.from(new Set(explicitProductHandles.filter(Boolean))),
        targets: targetProductIds,
      };

      const payloadJson = JSON.stringify(payload);
      if (Buffer.byteLength(payloadJson, "utf8") > 10000) {
        return {
          success: false,
          error: `Offer "${offer.title}" has too many individually selected products for Shopify to apply at checkout. Please choose "Specific collections" or select fewer products.`,
        };
      }

      // Determine all products that should receive this metafield:
      // - SPECIFIC_PRODUCTS mode: ONLY the anchor/target products!
      // - ALL_ELIGIBLE mode: all eligible products (explicit products or expanded collection products)
      const productsToReceiveMetafield = displayMode === "ALL_ELIGIBLE"
        ? (applyTo === "COLLECTIONS" ? collectionProductIds : explicitProductIds)
        : targetProductIds;

      for (const numId of productsToReceiveMetafield) {
        if (!numId) continue;
        const gid = `gid://shopify/Product/${numId}`;
        activeProductGids.add(gid);
        productMetafieldMap.set(gid, payloadJson);
      }

      const numOfferId = String(offer.numericId || offer.id);
      shopOffersMap[numOfferId] = {
        id: numOfferId,
        bid: bundleId,
        t: String(offer.title || "Mix & Match Box"),
        wt: String(cfg.widgetTitle || offer.widgetTitle || "Build Your Custom Box"),
        min: minItems,
        max: maxItems,
        dup: allowDuplicates,
        maxPerProd: maxQuantityPerProduct,
        mode: displayMode,
        applyTo,
        tiers: normalizedTiers,
        pool: combinedPool,
        colIds: collectionNumericIds,
      };
    }

    const productMetafieldsToSet = Array.from(productMetafieldMap.entries()).map(([ownerId, value]) => ({
      ownerId,
      namespace: "stack_up",
      key: "mix_match_offer",
      type: "json",
      value,
    }));

    // 4. Clean up inactive / non-target products from Shopify
    const productsToDelete = Array.from(allCandidateProductIds).filter(
      (pid) => !activeProductGids.has(`gid://shopify/Product/${pid}`)
    );
    if (productsToDelete.length > 0) {
      await removeMixMatchMetafieldFromProducts(admin, productsToDelete);
    }

    // 5. Batch save product metafields in chunks of 25
    const syncErrors = [];
    const BATCH_SIZE = 25;
    for (let i = 0; i < productMetafieldsToSet.length; i += BATCH_SIZE) {
      const chunk = productMetafieldsToSet.slice(i, i + BATCH_SIZE);
      const mutation = `#graphql
        mutation SetProductMixMatchOffers($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            metafields {
              id
              key
              namespace
            }
            userErrors {
              field
              message
            }
          }
        }
      `;
      const res = await admin.graphql(mutation, { variables: { metafields: chunk } });
      const json = await res.json();
      const userErrors = json.data?.metafieldsSet?.userErrors || [];
      if (userErrors.length > 0) {
        console.warn("[MixMatchMetafields] UserErrors saving product mix_match_offer:", userErrors);
        syncErrors.push(...userErrors.map((u) => u.message));
      }
    }

    // 6. Write compact shop-level dictionary of active offers
    const shopOffersJson = JSON.stringify(shopOffersMap);
    const shopOffersBytes = Buffer.byteLength(shopOffersJson, "utf8");
    if (shopOffersBytes > 10000) {
      return {
        success: false,
        error: `Your active Mix & Match offers together have too many individually selected products for Shopify to apply at checkout. Please switch large offers to "Specific collections" or reduce the number of selected products.`,
      };
    }

    const setShopRes = await admin.graphql(
      `#graphql
      mutation SetShopMixMatchMetafield($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields {
            id
          }
          userErrors {
            field
            message
          }
        }
      }`,
      {
        variables: {
          metafields: [
            {
              ownerId: shopId,
              namespace: "stack_up",
              key: "mix_match_offers",
              type: "json",
              value: shopOffersJson,
            },
          ],
        },
      }
    );
    const setShopJson = await setShopRes.json();
    const shopUserErrors = setShopJson.data?.metafieldsSet?.userErrors || [];
    if (shopUserErrors.length > 0) {
      console.warn("[MixMatchMetafields] UserErrors saving shop mix_match_offers:", shopUserErrors);
      syncErrors.push(...shopUserErrors.map((u) => u.message));
    }

    // 7. Sync active Collection IDs onto the Mix & Match Master Discount Node so `inCollections($collectionIds)` works natively
    const masterCfgRes = await updateMixMatchMasterFunctionConfig(admin, Array.from(allActiveCollectionGids));
    if (!masterCfgRes.success && masterCfgRes.error) {
      console.warn("[MixMatchMetafields] Failed updating master discount collectionIds:", masterCfgRes.error);
      return { success: false, error: masterCfgRes.error };
    }

    if (syncErrors.length > 0) {
      console.warn("[MixMatchMetafields] Sync errors:", syncErrors);
      return {
        success: false,
        error: "Could not finish syncing this offer to your store. Please try saving again, or go to Settings and click Sync discounts.",
      };
    }

    return { success: true };
  } catch (err) {
    console.error("[MixMatchMetafields] Error syncing mix-match offers:", err);
    return {
      success: false,
      error: "Could not sync this offer to your store right now. Please try saving again.",
    };
  }
}

export const syncActiveMixMatchOffers = syncAllActiveMixMatchOffersToShopMetafield;
