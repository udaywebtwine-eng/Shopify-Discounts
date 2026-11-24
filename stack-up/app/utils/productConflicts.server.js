import prisma from "../db.server.js";
import { computeOfferStatus } from "./timezone.js";

/**
 * Normalizes a product GID or numeric ID to a bare numeric ID string.
 * e.g. "gid://shopify/Product/12345" -> "12345", 12345 -> "12345"
 * @param {string|number} id
 * @returns {string}
 */
export function normalizeProductId(id) {
  if (!id) return "";
  const str = String(id).trim();
  return str.includes("/") ? str.split("/").pop() : str;
}

/**
 * Normalizes a collection GID or numeric ID to a bare numeric ID string.
 * e.g. "gid://shopify/Collection/12345" -> "12345", 12345 -> "12345"
 * @param {string|number} id
 * @returns {string}
 */
export function normalizeCollectionId(id) {
  if (!id) return "";
  const str = String(id).trim();
  return str.includes("/") ? str.split("/").pop() : str;
}

/**
 * Returns a map of all products that are currently used as Main/Target products
 * in ACTIVE or SCHEDULED offers for the given shop.
 *
 * Excludes any offer specified by `excludeDiscountId` or `excludeNumericId` (for Edit mode).
 *
 * @param {object} params
 * @param {string} params.shop - Shop domain (e.g. store.myshopify.com)
 * @param {string} [params.offerType] - "PAIRED", "SELECTED", or "ALL" (default: "ALL")
 * @param {string} [params.excludeDiscountId] - discountId to exclude (current offer in edit mode)
 * @param {string} [params.excludeNumericId] - numericId to exclude (current offer in edit mode)
 * @returns {Promise<Map<string, { offerId: string, numericId: string, offerTitle: string, offerType: "PAIRED" | "SELECTED" }>>}
 */
export async function getActiveMainProductsMap({
  shop,
  admin = null,
  offerType = "ALL",
  excludeDiscountId = null,
  excludeNumericId = null,
}) {
  const canonicalShop = (shop || "").trim();
  if (!canonicalShop) {
    return new Map();
  }
  const cleanShop = canonicalShop.replace(".myshopify.com", "");
  const shopCondition = {
    OR: [
      { shop: canonicalShop },
      { shop: cleanShop },
      { shop: `${cleanShop}.myshopify.com` },
    ],
  };

  const usedMap = new Map();

  // 1. Check PairedOffers if requested
  if (offerType === "PAIRED" || offerType === "ALL") {
    const pairedOffers = await prisma.offer.findMany({
      where: {
        ...shopCondition,
        type: "PAIRED",
        status: { not: "EXPIRED" },
      },
      select: {
        id: true,
        discountId: true,
        numericId: true,
        title: true,
        status: true,
        startsAt: true,
        endsAt: true,
        mainProducts: true,
      },
    }).catch(() => []);

    for (const offer of pairedOffers) {
      if (excludeDiscountId && offer.discountId === excludeDiscountId) continue;
      if (excludeNumericId && offer.numericId === excludeNumericId) continue;

      const realStatus = computeOfferStatus({
        startsAt: offer.startsAt,
        endsAt: offer.endsAt,
        status: offer.status,
      });

      if (realStatus === "ACTIVE" || realStatus === "SCHEDULED") {
        try {
          const mainProds = JSON.parse(offer.mainProducts || "[]");
          for (const p of mainProds) {
            const rawId = p?.id || p;
            const normId = normalizeProductId(rawId);
            if (normId) {
              usedMap.set(normId, {
                offerId: offer.discountId,
                numericId: offer.numericId,
                offerTitle: offer.title,
                offerType: "PAIRED",
              });
            }
          }
        } catch {
          // ignore json errors
        }
      }
    }
  }

  // 2. Check SelectedProductOffers if requested
  if (offerType === "SELECTED" || offerType === "ALL") {
    const selectedOffers = await prisma.offer.findMany({
      where: {
        ...shopCondition,
        type: "SELECTED",
        status: { not: "EXPIRED" },
      },
      select: {
        id: true,
        discountId: true,
        numericId: true,
        title: true,
        status: true,
        startsAt: true,
        endsAt: true,
        targetProducts: true,
      },
    }).catch(() => []);

    for (const offer of selectedOffers) {
      if (excludeDiscountId && offer.discountId === excludeDiscountId) continue;
      if (excludeNumericId && offer.numericId === excludeNumericId) continue;

      const realStatus = computeOfferStatus({
        startsAt: offer.startsAt,
        endsAt: offer.endsAt,
        status: offer.status,
      });

      if (realStatus === "ACTIVE" || realStatus === "SCHEDULED") {
        try {
          const targets = JSON.parse(offer.targetProducts || "[]");
          for (const p of targets) {
            const rawId = p?.id || p;
            const normId = normalizeProductId(rawId);
            if (normId) {
              usedMap.set(normId, {
                offerId: offer.discountId,
                numericId: offer.numericId,
                offerTitle: offer.title,
                offerType: "SELECTED",
              });
            }
          }
        } catch {
          // ignore json errors
        }
      }
    }
  }

  // 3. Check VolumeOffers if requested
  if (offerType === "VOLUME" || offerType === "ALL") {
    const volumeOffers = await prisma.offer.findMany({
      where: {
        ...shopCondition,
        type: "VOLUME",
        status: { not: "EXPIRED" },
      },
      select: {
        id: true,
        discountId: true,
        numericId: true,
        title: true,
        status: true,
        startsAt: true,
        endsAt: true,
        volumeProducts: true,
        configuration: true,
      },
    }).catch(() => []);

    for (const offer of volumeOffers) {
      if (excludeDiscountId && offer.discountId === excludeDiscountId) continue;
      if (excludeNumericId && offer.numericId === excludeNumericId) continue;

      const realStatus = computeOfferStatus({
        startsAt: offer.startsAt,
        endsAt: offer.endsAt,
        status: offer.status,
      });

      if (realStatus === "ACTIVE" || realStatus === "SCHEDULED") {
        try {
          let prods = [];
          if (offer.volumeProducts) {
            prods = JSON.parse(offer.volumeProducts);
          } else if (offer.configuration) {
            prods = JSON.parse(offer.configuration)?.volumeProducts || [];
          }
          for (const p of prods) {
            const rawId = p?.id || p;
            const normId = normalizeProductId(rawId);
            if (normId) {
              usedMap.set(normId, {
                offerId: offer.discountId,
                numericId: offer.numericId,
                offerTitle: offer.title,
                offerType: "VOLUME",
              });
            }
          }
        } catch {
          // ignore json errors
        }
      }
    }
  }

  // 4. Check BOGO / Buy X Get Y Offers if requested
  if (offerType === "BOGO" || offerType === "ALL") {
    const bogoOffers = await prisma.offer.findMany({
      where: {
        ...shopCondition,
        type: "BOGO",
        status: { not: "EXPIRED" },
      },
      select: {
        id: true,
        discountId: true,
        numericId: true,
        title: true,
        status: true,
        startsAt: true,
        endsAt: true,
        mainProducts: true,
        configuration: true,
      },
    }).catch(() => []);

    for (const offer of bogoOffers) {
      if (excludeDiscountId && offer.discountId === excludeDiscountId) continue;
      if (excludeNumericId && offer.numericId === excludeNumericId) continue;

      const realStatus = computeOfferStatus({
        startsAt: offer.startsAt,
        endsAt: offer.endsAt,
        status: offer.status,
      });

      if (realStatus === "ACTIVE" || realStatus === "SCHEDULED") {
        try {
          let prods = [];
          if (offer.mainProducts) {
            prods = JSON.parse(offer.mainProducts);
          } else if (offer.configuration) {
            prods = JSON.parse(offer.configuration)?.mainProducts || [];
          }
          for (const p of prods) {
            const rawId = p?.id || p;
            const normId = normalizeProductId(rawId);
            if (normId) {
              usedMap.set(normId, {
                offerId: offer.discountId,
                numericId: offer.numericId,
                offerTitle: offer.title,
                offerType: "BOGO",
              });
            }
          }
        } catch {
          // ignore json errors
        }
      }
    }
  }

  // 5. Check MIX_MATCH Offers if requested
  if (offerType === "MIX_MATCH" || offerType === "ALL") {
    const mixMatchOffers = await prisma.offer.findMany({
      where: {
        ...shopCondition,
        type: "MIX_MATCH",
        status: { not: "EXPIRED" },
      },
      select: {
        id: true,
        discountId: true,
        numericId: true,
        title: true,
        status: true,
        startsAt: true,
        endsAt: true,
        targetProducts: true,
        configuration: true,
      },
    }).catch(() => []);

    for (const offer of mixMatchOffers) {
      if (excludeDiscountId && offer.discountId === excludeDiscountId) continue;
      if (excludeNumericId && offer.numericId === excludeNumericId) continue;

      const realStatus = computeOfferStatus({
        startsAt: offer.startsAt,
        endsAt: offer.endsAt,
        status: offer.status,
      });

      if (realStatus === "ACTIVE" || realStatus === "SCHEDULED") {
        try {
          let targets = [];
          const cfg = offer.configuration
            ? (typeof offer.configuration === "string" ? JSON.parse(offer.configuration) : offer.configuration)
            : null;
          if (cfg?.displayMode === "ALL_ELIGIBLE") {
            targets = [
              ...(cfg.eligibleProducts || []),
              ...(cfg.collectionProductIds || []),
            ];

            // If collectionProductIds not cached yet, but collections exist, resolve them via admin
            if (
              (!cfg.collectionProductIds || cfg.collectionProductIds.length === 0) &&
              Array.isArray(cfg?.eligibleCollections) &&
              cfg.eligibleCollections.length > 0 &&
              admin
            ) {
              const resolvedColProductIds = [];
              for (const col of cfg.eligibleCollections) {
                const colId = typeof col === "object" && col !== null ? col.id : String(col);
                if (!colId) continue;
                const fullGid = String(colId).startsWith("gid://") ? colId : `gid://shopify/Collection/${colId}`;
                try {
                  const colRes = await admin.graphql(
                    `#graphql
                    query GetCollectionProductIdsForConflict($id: ID!) {
                      collection(id: $id) {
                        products(first: 250) {
                          nodes {
                            id
                          }
                        }
                      }
                    }`,
                    { variables: { id: fullGid } }
                  );
                  const colJson = await colRes.json();
                  const nodes = colJson.data?.collection?.products?.nodes || [];
                  nodes.forEach((n) => {
                    if (n?.id) {
                      const num = String(n.id).split("/").pop();
                      resolvedColProductIds.push(num);
                      targets.push(num);
                    }
                  });
                } catch (colErr) {
                  console.warn("[ProductConflicts] Error resolving collection products:", colErr);
                }
              }

              if (resolvedColProductIds.length > 0) {
                cfg.collectionProductIds = Array.from(new Set(resolvedColProductIds));
                prisma.offer.update({
                  where: { id: offer.id },
                  data: { configuration: JSON.stringify(cfg) },
                }).catch(() => {});
              }
            }
          } else if (cfg?.targetProducts) {
            targets = cfg.targetProducts;
          } else if (offer.targetProducts) {
            targets = JSON.parse(offer.targetProducts);
          }
          for (const p of targets) {
            const rawId = p?.id || p;
            const normId = normalizeProductId(rawId);
            if (normId) {
              usedMap.set(normId, {
                offerId: offer.discountId,
                numericId: offer.numericId,
                offerTitle: offer.title,
                offerType: "MIX_MATCH",
              });
            }
          }
        } catch {
          // ignore json errors
        }
      }
    }
  }

  return usedMap;
}

/**
 * Checks if any of the provided product IDs are already used as Main/Target products
 * in an active or scheduled offer.
 *
 * @param {object} params
 * @param {Array<string|object>} params.products - Products list [{ id, title }] or array of IDs
 * @param {string} params.shop
 * @param {string} [params.offerType="ALL"]
 * @param {string} [params.excludeDiscountId]
 * @param {string} [params.excludeNumericId]
 * @returns {Promise<{ hasConflict: boolean, conflictingProducts: Array<{ id: string, title?: string, offerTitle: string, offerType: string }> }>}
 */
export async function checkMainProductConflicts({
  products = [],
  shop,
  admin = null,
  offerType = "ALL",
  excludeDiscountId = null,
  excludeNumericId = null,
}) {
  const usedMap = await getActiveMainProductsMap({
    shop,
    admin,
    offerType,
    excludeDiscountId,
    excludeNumericId,
  });

  const conflictingProducts = [];

  for (const item of products) {
    const rawId = typeof item === "object" && item !== null ? item.id : item;
    const itemTitle = typeof item === "object" && item !== null ? item.title : "";
    const normId = normalizeProductId(rawId);

    if (normId && usedMap.has(normId)) {
      const match = usedMap.get(normId);
      conflictingProducts.push({
        id: rawId,
        numericId: normId,
        title: itemTitle,
        offerTitle: match.offerTitle,
        offerType: match.offerType,
        offerNumericId: match.numericId,
        editUrl:
          match.offerType === "PAIRED"
            ? `/app/offers/paired/edit/${match.numericId}`
            : match.offerType === "SELECTED"
            ? `/app/offers/selected/edit/${match.numericId}`
            : match.offerType === "VOLUME"
            ? `/app/offers/volume/edit/${match.numericId}`
            : match.offerType === "BOGO"
            ? `/app/offers/bogo/edit/${match.numericId}`
            : `/app/offers/mix-match/edit/${match.numericId}`,
      });
    }
  }

  return {
    hasConflict: conflictingProducts.length > 0,
    conflictingProducts,
  };
}

/**
 * Returns a map of all Collections currently targeted under "ALL_ELIGIBLE"
 * in ACTIVE or SCHEDULED Mix & Match offers for the given shop.
 *
 * @param {object} params
 * @param {string} params.shop
 * @param {string} [params.excludeDiscountId]
 * @param {string} [params.excludeNumericId]
 * @returns {Promise<Map<string, { collectionId: string, collectionTitle: string, offerId: string, numericId: string, offerTitle: string, offerType: "MIX_MATCH" }>>}
 */
export async function getActiveMixMatchCollectionsMap({
  shop,
  excludeDiscountId = null,
  excludeNumericId = null,
}) {
  const canonicalShop = (shop || "").trim();
  if (!canonicalShop) return new Map();
  const cleanShop = canonicalShop.replace(".myshopify.com", "");
  const shopCondition = {
    OR: [
      { shop: canonicalShop },
      { shop: cleanShop },
      { shop: `${cleanShop}.myshopify.com` },
    ],
  };

  const usedMap = new Map();

  const mixMatchOffers = await prisma.offer.findMany({
    where: {
      ...shopCondition,
      type: "MIX_MATCH",
      status: { not: "EXPIRED" },
    },
    select: {
      id: true,
      discountId: true,
      numericId: true,
      title: true,
      status: true,
      startsAt: true,
      endsAt: true,
      configuration: true,
    },
  }).catch(() => []);

  for (const offer of mixMatchOffers) {
    if (excludeDiscountId && offer.discountId === excludeDiscountId) continue;
    if (excludeNumericId && offer.numericId === excludeNumericId) continue;

    const realStatus = computeOfferStatus({
      startsAt: offer.startsAt,
      endsAt: offer.endsAt,
      status: offer.status,
    });

    if (realStatus === "ACTIVE" || realStatus === "SCHEDULED") {
      try {
        const cfg = offer.configuration
          ? (typeof offer.configuration === "string" ? JSON.parse(offer.configuration) : offer.configuration)
          : null;
        if (cfg?.displayMode === "ALL_ELIGIBLE" && Array.isArray(cfg?.eligibleCollections)) {
          for (const col of cfg.eligibleCollections) {
            const rawId = typeof col === "object" && col !== null ? col.id : col;
            const normId = normalizeCollectionId(rawId);
            const title = typeof col === "object" && col !== null ? (col.title || "Collection") : "Collection";
            if (normId) {
              usedMap.set(normId, {
                collectionId: normId,
                collectionTitle: title,
                offerId: offer.discountId,
                numericId: offer.numericId,
                offerTitle: offer.title,
                offerType: "MIX_MATCH",
              });
            }
          }
        }
      } catch {
        // ignore json parse errors
      }
    }
  }

  return usedMap;
}

/**
 * Checks if any of the provided collection IDs are already targeted under "ALL_ELIGIBLE"
 * in an active or scheduled Mix & Match offer.
 *
 * @param {object} params
 * @param {Array<string|object>} params.collections - Array of collection objects or IDs
 * @param {string} params.shop
 * @param {string} [params.excludeDiscountId]
 * @param {string} [params.excludeNumericId]
 * @returns {Promise<{ hasConflict: boolean, conflictingCollections: Array<{ id: string, numericId: string, title: string, offerTitle: string, offerNumericId: string, editUrl: string }> }>}
 */
export async function checkMixMatchCollectionConflicts({
  collections = [],
  shop,
  excludeDiscountId = null,
  excludeNumericId = null,
}) {
  const usedMap = await getActiveMixMatchCollectionsMap({
    shop,
    excludeDiscountId,
    excludeNumericId,
  });

  const conflictingCollections = [];

  for (const item of collections) {
    const rawId = typeof item === "object" && item !== null ? item.id : item;
    const itemTitle = typeof item === "object" && item !== null ? (item.title || "Collection") : "Collection";
    const normId = normalizeCollectionId(rawId);

    if (normId && usedMap.has(normId)) {
      const match = usedMap.get(normId);
      conflictingCollections.push({
        id: rawId,
        numericId: normId,
        title: itemTitle,
        offerTitle: match.offerTitle,
        offerType: match.offerType,
        offerNumericId: match.numericId,
        editUrl: `/app/offers/mix-match/edit/${match.numericId}`,
      });
    }
  }

  return {
    hasConflict: conflictingCollections.length > 0,
    conflictingCollections,
  };
}

/**
 * Checks if any anchor product belongs to any collection currently targeted under "ALL_ELIGIBLE" in active offers.
 *
 * @param {object} params
 * @param {object} params.admin - Authenticated Shopify GraphQL client
 * @param {Array<object|string>} params.targetProducts - Anchor products
 * @param {Map<string, object>} params.activeCollectionsMap - Map of normalized collection ID -> active offer info
 * @returns {Promise<{ hasConflict: boolean, conflicts: Array<{ productTitle: string, collectionTitle: string, offerTitle: string, offerNumericId: string, editUrl: string }> }>}
 */
export async function checkAnchorProductCollectionOverlaps({
  admin,
  targetProducts = [],
  activeCollectionsMap,
}) {
  if (!admin || !activeCollectionsMap || activeCollectionsMap.size === 0 || !Array.isArray(targetProducts) || targetProducts.length === 0) {
    return { hasConflict: false, conflicts: [] };
  }

  const conflicts = [];

  for (const p of targetProducts) {
    const rawId = typeof p === "object" && p !== null ? p.id : p;
    const title = typeof p === "object" && p !== null ? (p.title || "Product") : "Product";
    const gid = rawId && String(rawId).startsWith("gid://") ? rawId : `gid://shopify/Product/${rawId}`;

    try {
      const res = await admin.graphql(
        `#graphql
        query CheckProductCollections($id: ID!) {
          product(id: $id) {
            id
            title
            collections(first: 20) {
              nodes {
                id
                title
              }
            }
          }
        }`,
        { variables: { id: gid } }
      );
      const json = await res.json();
      const colNodes = json.data?.product?.collections?.nodes || [];
      for (const col of colNodes) {
        const normColId = normalizeCollectionId(col.id);
        if (normColId && activeCollectionsMap.has(normColId)) {
          const match = activeCollectionsMap.get(normColId);
          conflicts.push({
            productTitle: json.data?.product?.title || title,
            collectionTitle: col.title,
            offerTitle: match.offerTitle,
            offerNumericId: match.numericId,
            editUrl: `/app/offers/mix-match/edit/${match.numericId}`,
          });
          break; // 1 conflict per product is enough
        }
      }
    } catch (err) {
      console.warn("[ProductConflicts] Error checking product collections:", err);
    }
  }

  return {
    hasConflict: conflicts.length > 0,
    conflicts,
  };
}

/**
 * Checks if any collection in eligibleCollections contains any product that is currently an active anchor product.
 *
 * @param {object} params
 * @param {object} params.admin - Authenticated Shopify GraphQL client
 * @param {Array<object|string>} params.eligibleCollections - Collections selected in ALL_ELIGIBLE mode
 * @param {Map<string, object>} params.activeAnchorProductsMap - Map of normalized product ID -> active offer info
 * @returns {Promise<{ hasConflict: boolean, conflicts: Array<{ productTitle: string, collectionTitle: string, offerTitle: string, offerNumericId: string, editUrl: string }> }>}
 */
export async function checkCollectionAnchorProductOverlaps({
  admin,
  eligibleCollections = [],
  activeAnchorProductsMap,
}) {
  if (!admin || !activeAnchorProductsMap || activeAnchorProductsMap.size === 0 || !Array.isArray(eligibleCollections) || eligibleCollections.length === 0) {
    return { hasConflict: false, conflicts: [] };
  }

  const conflicts = [];

  for (const col of eligibleCollections) {
    const rawId = typeof col === "object" && col !== null ? col.id : col;
    const title = typeof col === "object" && col !== null ? (col.title || "Collection") : "Collection";
    const gid = rawId && String(rawId).startsWith("gid://") ? rawId : `gid://shopify/Collection/${rawId}`;

    try {
      const res = await admin.graphql(
        `#graphql
        query CheckCollectionAnchorProducts($id: ID!) {
          collection(id: $id) {
            id
            title
            products(first: 100) {
              nodes {
                id
                title
              }
            }
          }
        }`,
        { variables: { id: gid } }
      );
      const json = await res.json();
      const pNodes = json.data?.collection?.products?.nodes || [];
      for (const p of pNodes) {
        const normPId = normalizeProductId(p.id);
        if (normPId && activeAnchorProductsMap.has(normPId)) {
          const match = activeAnchorProductsMap.get(normPId);
          conflicts.push({
            productTitle: p.title,
            collectionTitle: json.data?.collection?.title || title,
            offerTitle: match.offerTitle,
            offerNumericId: match.numericId,
            editUrl: `/app/offers/mix-match/edit/${match.numericId}`,
          });
          break; // 1 conflict per collection is enough
        }
      }
    } catch (err) {
      console.warn("[ProductConflicts] Error checking collection products:", err);
    }
  }

  return {
    hasConflict: conflicts.length > 0,
    conflicts,
  };
}

