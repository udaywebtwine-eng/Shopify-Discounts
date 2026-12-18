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
 * Fetches ALL product IDs (with titles) across one or more Shopify collections using cursor pagination.
 * Prevents silent truncation at 100 or 250 products on large catalogs.
 */
export async function fetchAllCollectionProductIds(admin, collections = []) {
  if (!admin || !Array.isArray(collections) || collections.length === 0) {
    return [];
  }

  const results = [];
  const seenKey = new Set();

  for (const col of collections) {
    const rawId = typeof col === "object" && col !== null ? col.id : String(col);
    if (!rawId) continue;
    const fallbackTitle = typeof col === "object" && col !== null ? (col.title || "Collection") : "Collection";
    const fullGid = String(rawId).startsWith("gid://")
      ? rawId
      : `gid://shopify/Collection/${normalizeCollectionId(rawId)}`;

    let hasNextPage = true;
    let cursor = null;

    while (hasNextPage) {
      try {
        const res = await admin.graphql(
          `#graphql
          query FetchPaginatedCollectionProducts($id: ID!, $cursor: String) {
            collection(id: $id) {
              id
              title
              products(first: 250, after: $cursor) {
                pageInfo {
                  hasNextPage
                  endCursor
                }
                nodes {
                  id
                  title
                }
              }
            }
          }`,
          { variables: { id: fullGid, cursor } }
        );
        const json = await res.json();
        const colNode = json.data?.collection;
        const collectionTitle = colNode?.title || fallbackTitle;
        const prodConn = colNode?.products;
        const nodes = prodConn?.nodes || [];

        for (const p of nodes) {
          if (!p?.id) continue;
          const numId = normalizeProductId(p.id);
          const key = `${fullGid}:${numId}`;
          if (numId && !seenKey.has(key)) {
            seenKey.add(key);
            results.push({
              numericId: numId,
              title: p.title || "Product",
              collectionTitle,
            });
          }
        }

        hasNextPage = prodConn?.pageInfo?.hasNextPage === true;
        cursor = prodConn?.pageInfo?.endCursor || null;
        if (!cursor) break;
      } catch (err) {
        console.warn("[ProductConflicts] Error fetching paginated collection products:", err);
        break;
      }
    }
  }

  return results;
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
              const colItems = await fetchAllCollectionProductIds(admin, cfg.eligibleCollections);
              const resolvedColProductIds = Array.from(new Set(colItems.map((item) => item.numericId).filter(Boolean)));
              targets.push(...resolvedColProductIds);

              if (resolvedColProductIds.length > 0) {
                cfg.collectionProductIds = resolvedColProductIds;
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
  const seenCollections = new Set();

  const items = await fetchAllCollectionProductIds(admin, eligibleCollections);
  for (const item of items) {
    if (seenCollections.has(item.collectionTitle)) continue;
    if (activeAnchorProductsMap.has(item.numericId)) {
      const match = activeAnchorProductsMap.get(item.numericId);
      seenCollections.add(item.collectionTitle);
      conflicts.push({
        productTitle: item.title,
        collectionTitle: item.collectionTitle,
        offerTitle: match.offerTitle,
        offerNumericId: match.numericId,
        editUrl: `/app/offers/mix-match/edit/${match.numericId}`,
      });
    }
  }

  return {
    hasConflict: conflicts.length > 0,
    conflicts,
  };
}

function getOfferEditUrl(offerType, numericId) {
  switch (offerType) {
    case "PAIRED":
      return `/app/offers/paired/edit/${numericId}`;
    case "SELECTED":
      return `/app/offers/selected/edit/${numericId}`;
    case "VOLUME":
      return `/app/offers/volume/edit/${numericId}`;
    case "BOGO":
      return `/app/offers/bogo/edit/${numericId}`;
    case "MIX_MATCH":
      return `/app/offers/mix-match/edit/${numericId}`;
    case "PRODUCT_DISCOUNT":
      return `/app/offers/product-discount/edit/${numericId}`;
    default:
      return `/app/offers`;
  }
}

/**
 * Returns active/scheduled product & collection conflicts for Product Discount offers,
 * scoped to other active/scheduled PRODUCT_DISCOUNT offers.
 */
export async function getActiveProductDiscountConflicts({
  shop,
  excludeNumericId = null,
}) {
  const canonicalShop = (shop || "").trim();
  if (!canonicalShop) {
    return { usedProducts: [], usedCollections: [], allProductsOffer: null, anyProductDiscountOffer: null };
  }
  const cleanShop = canonicalShop.replace(".myshopify.com", "");
  const shopCondition = {
    OR: [
      { shop: canonicalShop },
      { shop: cleanShop },
      { shop: `${cleanShop}.myshopify.com` },
    ],
  };

  const usedProductsMap = new Map();
  const usedCollectionsMap = new Map();
  let allProductsOffer = null;
  let anyProductDiscountOffer = null;

  // Existing active/scheduled PRODUCT_DISCOUNT offers
  const pdOffers = await prisma.offer.findMany({
    where: {
      ...shopCondition,
      type: "PRODUCT_DISCOUNT",
      status: { not: "EXPIRED" },
    },
    select: {
      numericId: true,
      title: true,
      status: true,
      startsAt: true,
      endsAt: true,
      configuration: true,
    },
  }).catch(() => []);

  for (const offer of pdOffers) {
    if (excludeNumericId && String(offer.numericId) === String(excludeNumericId)) continue;
    const realStatus = computeOfferStatus({
      startsAt: offer.startsAt,
      endsAt: offer.endsAt,
      status: offer.status,
    });
    if (realStatus !== "ACTIVE" && realStatus !== "SCHEDULED") continue;

    const editUrl = getOfferEditUrl("PRODUCT_DISCOUNT", offer.numericId);
    if (!anyProductDiscountOffer) {
      anyProductDiscountOffer = { offerTitle: offer.title, editUrl };
    }

    let cfg = {};
    try {
      cfg = typeof offer.configuration === "string"
        ? JSON.parse(offer.configuration)
        : (offer.configuration || {});
    } catch {
      cfg = {};
    }

    const applyTo = String(cfg.applyTo || "ALL").toUpperCase();
    const excludedSet = new Set(
      (Array.isArray(cfg.excludedProductIds) ? cfg.excludedProductIds : [])
        .map((x) => normalizeProductId(x?.id || x))
        .filter(Boolean)
    );

    if (applyTo === "ALL" && !allProductsOffer) {
      allProductsOffer = { offerTitle: offer.title, editUrl };
    } else if (applyTo === "PRODUCTS" && Array.isArray(cfg.products)) {
      for (const p of cfg.products) {
        const pid = normalizeProductId(p?.id || p);
        if (pid && !excludedSet.has(pid)) {
          usedProductsMap.set(pid, {
            numericId: pid,
            offerTitle: offer.title,
            offerType: "PRODUCT_DISCOUNT",
            editUrl,
          });
        }
      }
    } else if (applyTo === "COLLECTIONS" && Array.isArray(cfg.collections)) {
      for (const c of cfg.collections) {
        const cid = normalizeCollectionId(c?.id || c);
        if (cid) {
          usedCollectionsMap.set(cid, {
            numericId: cid,
            title: c?.title || "",
            offerTitle: offer.title,
            offerType: "PRODUCT_DISCOUNT",
            editUrl,
          });
        }
      }
    }
  }

  return {
    usedProducts: Array.from(usedProductsMap.values()),
    usedCollections: Array.from(usedCollectionsMap.values()),
    allProductsOffer,
    anyProductDiscountOffer,
  };
}

/**
 * Server-side conflict validation for Product Discount create/edit actions.
 * Blocks duplicate or overlapping products, collections, and storewide ALL offers.
 */
export async function checkProductDiscountConflicts({
  shop,
  admin = null,
  applyTo = "ALL",
  products = [],
  collections = [],
  excludedProductIds = [],
  excludeNumericId = null,
}) {
  const {
    usedProducts,
    usedCollections,
    allProductsOffer,
    anyProductDiscountOffer,
  } = await getActiveProductDiscountConflicts({ shop, excludeNumericId });

  if (allProductsOffer) {
    return {
      hasConflict: true,
      error: `An active "All Products" offer ("${allProductsOffer.offerTitle}") already covers all products. Please deactivate or adjust it first.`,
    };
  }

  if (applyTo === "ALL" && anyProductDiscountOffer) {
    return {
      hasConflict: true,
      error: `Offer "${anyProductDiscountOffer.offerTitle}" is already active. Please deactivate it before creating an "All Products" offer.`,
    };
  }

  const usedProductMap = new Map(usedProducts.map((p) => [p.numericId, p]));
  const usedCollectionMap = new Map(usedCollections.map((c) => [c.numericId, c]));
  const excludedSet = new Set(
    (Array.isArray(excludedProductIds) ? excludedProductIds : [])
      .map((x) => normalizeProductId(x?.id || x))
      .filter(Boolean)
  );

  if (applyTo === "PRODUCTS") {
    for (const p of products) {
      const pid = normalizeProductId(p?.id || p);
      if (pid && !excludedSet.has(pid) && usedProductMap.has(pid)) {
        const conflict = usedProductMap.get(pid);
        const label = p?.title ? `"${p.title}"` : `Product #${pid}`;
        return {
          hasConflict: true,
          error: `${label} already has an active offer ("${conflict.offerTitle}"). A product can only have one active offer at a time.`,
        };
      }
    }
  }

  if (applyTo === "COLLECTIONS") {
    for (const c of collections) {
      const cid = normalizeCollectionId(c?.id || c);
      if (cid && usedCollectionMap.has(cid)) {
        const conflict = usedCollectionMap.get(cid);
        const label = c?.title ? `"${c.title}"` : `Collection #${cid}`;
        return {
          hasConflict: true,
          error: `Collection ${label} already has an active offer ("${conflict.offerTitle}"). Please choose another collection or deactivate the existing offer.`,
        };
      }

      if (admin && cid) {
        try {
          const gid = String(c?.id || cid).startsWith("gid://")
            ? String(c?.id || cid)
            : `gid://shopify/Collection/${cid}`;
          const res = await admin.graphql(
            `#graphql
            query CheckPdCollectionProducts($id: ID!) {
              collection(id: $id) {
                title
                products(first: 100) {
                  nodes { id title }
                }
              }
            }`,
            { variables: { id: gid } }
          );
          const json = await res.json();
          const colTitle = json.data?.collection?.title || c?.title || `Collection #${cid}`;
          const nodes = json.data?.collection?.products?.nodes || [];
          for (const node of nodes) {
            const pid = normalizeProductId(node?.id);
            if (pid && !excludedSet.has(pid) && usedProductMap.has(pid)) {
              const conflict = usedProductMap.get(pid);
              return {
                hasConflict: true,
                error: `Collection "${colTitle}" includes "${node.title}", which already has an active offer ("${conflict.offerTitle}").`,
              };
            }
          }
        } catch (err) {
          console.warn("[ProductConflicts] Collection check failed:", err.message);
        }
      }
    }
  }

  return { hasConflict: false, error: null };
}

function safeParseJsonField(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function formatConflictNames(conflictingProducts) {
  const names = conflictingProducts.map((c) => `"${c.title || `#${c.numericId}`}"`);
  if (names.length <= 2) return names.join(" and ");
  const remaining = names.length - 2;
  return `${names[0]}, ${names[1]}, and ${remaining} more ${remaining === 1 ? "product" : "products"}`;
}

/**
 * Validates whether an offer can be activated without conflicting with another
 * ACTIVE or SCHEDULED offer, and prepares the DB update payload (clearing any
 * expired `endsAt` so reactivated offers remain ACTIVE).
 *
 * @param {object} params
 * @param {string} params.shop
 * @param {object|null} [params.admin]
 * @param {object|null} params.offer
 * @returns {Promise<{ ok: boolean, error?: string, updateData?: { status: string, endsAt?: null } }>}
 */
export async function validateAndPrepareOfferActivation({ shop, admin = null, offer }) {
  if (!offer) {
    return { ok: false, error: "Offer not found." };
  }

  const cleanShop = String(shop || "").replace(".myshopify.com", "");
  const shopCondition = {
    OR: [
      { shop },
      { shop: cleanShop },
      { shop: `${cleanShop}.myshopify.com` },
    ],
  };

  const offerType = offer.type;
  const excludeNumericId = offer.numericId;
  const cfg = safeParseJsonField(offer.configuration, {});

  if (offerType === "PAIRED" || offerType === "BOGO") {
    const prods = safeParseJsonField(offer.mainProducts, []);
    const { hasConflict, conflictingProducts } = await checkMainProductConflicts({
      products: Array.isArray(prods) ? prods : [],
      shop,
      admin,
      offerType,
      excludeNumericId,
    });
    if (hasConflict) {
      const first = conflictingProducts[0];
      const names = formatConflictNames(conflictingProducts);
      return {
        ok: false,
        error: `Cannot activate: ${names} ${conflictingProducts.length === 1 ? "is" : "are"} already active in "${first.offerTitle}". Deactivate or edit that offer first.`,
        conflictItems: conflictingProducts.map((c) => `"${c.title || `#${c.numericId}`}" (in offer: "${c.offerTitle}")`),
        conflictUrl: first.editUrl || null,
      };
    }
  } else if (offerType === "SELECTED") {
    const prods = safeParseJsonField(offer.targetProducts, []);
    const { hasConflict, conflictingProducts } = await checkMainProductConflicts({
      products: Array.isArray(prods) ? prods : [],
      shop,
      admin,
      offerType: "SELECTED",
      excludeNumericId,
    });
    if (hasConflict) {
      const first = conflictingProducts[0];
      const names = formatConflictNames(conflictingProducts);
      return {
        ok: false,
        error: `Cannot activate: ${names} ${conflictingProducts.length === 1 ? "is" : "are"} already active in "${first.offerTitle}". Deactivate or edit that offer first.`,
        conflictItems: conflictingProducts.map((c) => `"${c.title || `#${c.numericId}`}" (in offer: "${c.offerTitle}")`),
        conflictUrl: first.editUrl || null,
      };
    }
  } else if (offerType === "VOLUME") {
    const prods = offer.volumeProducts
      ? safeParseJsonField(offer.volumeProducts, [])
      : (cfg?.volumeProducts || []);
    const { hasConflict, conflictingProducts } = await checkMainProductConflicts({
      products: Array.isArray(prods) ? prods : [],
      shop,
      admin,
      offerType: "VOLUME",
      excludeNumericId,
    });
    if (hasConflict) {
      const first = conflictingProducts[0];
      const names = formatConflictNames(conflictingProducts);
      return {
        ok: false,
        error: `Cannot activate: ${names} ${conflictingProducts.length === 1 ? "is" : "are"} already active in "${first.offerTitle}". Deactivate or edit that offer first.`,
        conflictItems: conflictingProducts.map((c) => `"${c.title || `#${c.numericId}`}" (in offer: "${c.offerTitle}")`),
        conflictUrl: first.editUrl || null,
      };
    }
  } else if (offerType === "MIX_MATCH") {
    const displayMode = cfg?.displayMode || "SPECIFIC_PRODUCTS";
    if (displayMode === "ALL_ELIGIBLE") {
      const eligProds = Array.isArray(cfg?.eligibleProducts) ? cfg.eligibleProducts : [];
      const eligCols = Array.isArray(cfg?.eligibleCollections) ? cfg.eligibleCollections : [];
      const prodCheck = await checkMainProductConflicts({
        products: eligProds,
        shop,
        admin,
        offerType: "MIX_MATCH",
        excludeNumericId,
      });
      if (prodCheck.hasConflict) {
        const first = prodCheck.conflictingProducts[0];
        return {
          ok: false,
          error: "These selected items already have an active Mix & Match offer:",
          conflictItems: prodCheck.conflictingProducts.map((c) => `"${c.title || `#${c.numericId}`}" (in offer: "${c.offerTitle}")`),
          conflictUrl: first.editUrl || null,
        };
      }
      const colCheck = await checkMixMatchCollectionConflicts({
        collections: eligCols,
        shop,
        excludeNumericId,
      });
      if (colCheck.hasConflict) {
        const first = colCheck.conflictingCollections[0];
        return {
          ok: false,
          error: "These selected collections already have an active Mix & Match offer:",
          conflictItems: colCheck.conflictingCollections.map((c) => `"${c.title}" (in offer: "${c.offerTitle}")`),
          conflictUrl: first.editUrl || null,
        };
      }
      if (eligCols.length > 0) {
        const activeMainMap = await getActiveMainProductsMap({
          shop,
          admin,
          offerType: "MIX_MATCH",
          excludeNumericId,
        });
        if (activeMainMap.size > 0) {
          const overlapCheck = await checkCollectionAnchorProductOverlaps({
            admin,
            eligibleCollections: eligCols,
            activeAnchorProductsMap: activeMainMap,
          });
          if (overlapCheck.hasConflict) {
            const first = overlapCheck.conflicts[0];
            return {
              ok: false,
              error: `Cannot activate: Collection "${first.collectionTitle}" contains "${first.productTitle}", which is already active in "${first.offerTitle}".`,
              conflictItems: overlapCheck.conflicts.map((o) => `"${o.productTitle}" in "${o.collectionTitle}" (offer: "${o.offerTitle}")`),
              conflictUrl: first.editUrl || null,
            };
          }
        }
      }
    } else {
      const tProds = offer.targetProducts
        ? safeParseJsonField(offer.targetProducts, [])
        : (cfg?.targetProducts || []);
      const prodCheck = await checkMainProductConflicts({
        products: Array.isArray(tProds) ? tProds : [],
        shop,
        admin,
        offerType: "MIX_MATCH",
        excludeNumericId,
      });
      if (prodCheck.hasConflict) {
        const first = prodCheck.conflictingProducts[0];
        return {
          ok: false,
          error: "These selected items already have an active Mix & Match offer:",
          conflictItems: prodCheck.conflictingProducts.map((c) => `"${c.title || `#${c.numericId}`}" (in offer: "${c.offerTitle}")`),
          conflictUrl: first.editUrl || null,
        };
      }
      const activeColsMap = await getActiveMixMatchCollectionsMap({
        shop,
        excludeNumericId,
      });
      if (activeColsMap.size > 0) {
        const colOverlap = await checkAnchorProductCollectionOverlaps({
          admin,
          targetProducts: Array.isArray(tProds) ? tProds : [],
          activeCollectionsMap: activeColsMap,
        });
        if (colOverlap.hasConflict) {
          const first = colOverlap.conflicts[0];
          return {
            ok: false,
            error: `Cannot activate: "${first.productTitle}" belongs to collection "${first.collectionTitle}", which is already active in "${first.offerTitle}".`,
            conflictUrl: first.editUrl || null,
          };
        }
      }
    }
  } else if (offerType === "CART_GOAL") {
    const cgOffers = await prisma.offer.findMany({
      where: {
        ...shopCondition,
        type: "CART_GOAL",
        id: { not: offer.id },
        status: { not: "EXPIRED" },
      },
      select: { id: true, title: true, status: true, startsAt: true, endsAt: true },
    }).catch(() => []);

    const activeOther = cgOffers.find((o) => {
      const s = computeOfferStatus({ startsAt: o.startsAt, endsAt: o.endsAt, status: o.status });
      return s === "ACTIVE" || s === "SCHEDULED";
    });
    if (activeOther) {
      return {
        ok: false,
        error: `Cannot activate: Only 1 Cart Goal can be active at a time. "${activeOther.title}" is already active.`,
      };
    }
  } else if (offerType === "PRODUCT_DISCOUNT") {
    const pdCheck = await checkProductDiscountConflicts({
      shop,
      admin,
      applyTo: cfg?.applyTo || "ALL",
      products: cfg?.products || [],
      collections: cfg?.collections || [],
      excludedProductIds: cfg?.excludedProductIds || [],
      excludeNumericId,
    });
    if (pdCheck.hasConflict) {
      return { ok: false, error: pdCheck.error };
    }
  }

  const updateData = { status: "ACTIVE" };
  if (offer.endsAt) {
    const endMs = offer.endsAt instanceof Date ? offer.endsAt.getTime() : new Date(offer.endsAt).getTime();
    if (!Number.isNaN(endMs) && endMs <= Date.now()) {
      updateData.endsAt = null;
    }
  }

  return { ok: true, updateData };
}

