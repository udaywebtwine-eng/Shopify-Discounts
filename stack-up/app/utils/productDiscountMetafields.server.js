import prisma from "../db.server.js";
import { computeOfferStatus, formatDateInShopTimezone } from "./timezone.js";
import { DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS } from "./productDiscountConstants.js";

export { DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS };

/**
 * ============================================================================
 * STACKUP PRODUCT / FLASH SALE DISCOUNT - PRODUCT-SHARDED METAFELD ENGINE
 * ============================================================================
 *
 * 1. For `PRODUCTS` and `COLLECTIONS` offers:
 *    Shards a compact ~150-byte JSON object directly onto each qualifying product:
 *      `product.metafields.stack_up.product_discount`
 *    This scales to 10,000+ products without ever hitting Shopify's 10KB limit.
 *
 * 2. For `ALL` (storewide) offers & storewide Announcement Bars:
 *    Writes a compact JSON array to `shop.metafields.stack_up.product_discount_offers`
 *    (no `productHandles` or bloated ID arrays).
 */

const MAX_FUNCTION_METAFIELD_BYTES = 10240;

async function parseGraphqlResponse(res, context) {
  if (!res.ok) {
    throw new Error(`${context}: Shopify API returned HTTP ${res.status}.`);
  }
  const json = await res.json();
  if (Array.isArray(json.errors) && json.errors.length > 0) {
    throw new Error(`${context}: ${json.errors.map((e) => e.message).join(", ")}`);
  }
  return json;
}

export function getProductDiscountConfiguration(offer) {
  if (!offer) return {};
  try {
    if (typeof offer.configuration === "string") {
      return JSON.parse(offer.configuration);
    }
    if (typeof offer.configuration === "object" && offer.configuration !== null) {
      return offer.configuration;
    }
  } catch {
    // Ignore invalid JSON
  }
  return {};
}

async function resolveCollectionProductIds(admin, collections = []) {
  if (!Array.isArray(collections) || collections.length === 0) return [];

  const productIds = new Set();

  for (const col of collections) {
    const rawId = typeof col === "object" && col !== null ? col.id : col;
    if (!rawId) continue;
    const colGid = String(rawId).startsWith("gid://shopify/Collection/")
      ? String(rawId)
      : `gid://shopify/Collection/${rawId}`;

    let hasNextPage = true;
    let cursor = null;

    while (hasNextPage) {
      const res = await admin.graphql(
        `#graphql
        query GetCollectionProducts($id: ID!, $cursor: String) {
          collection(id: $id) {
            products(first: 250, after: $cursor) {
              pageInfo {
                hasNextPage
                endCursor
              }
              nodes {
                id
              }
            }
          }
        }`,
        { variables: { id: colGid, cursor } }
      );
      const json = await parseGraphqlResponse(res, `Failed to load products for collection ${colGid}`);
      const prodConn = json.data?.collection?.products;
      const nodes = prodConn?.nodes || [];
      for (const n of nodes) {
        if (n?.id) {
          productIds.add(String(n.id).split("/").pop());
        }
      }
      hasNextPage = Boolean(prodConn?.pageInfo?.hasNextPage);
      cursor = prodConn?.pageInfo?.endCursor || null;
    }
  }

  return Array.from(productIds);
}

function normalizeProductIds(items = []) {
  if (!Array.isArray(items)) return [];
  const ids = new Set();
  for (const item of items) {
    const rawId = typeof item === "object" && item !== null ? item.id : item;
    if (!rawId) continue;
    const numId = String(rawId).split("/").pop().trim();
    if (numId) ids.add(numId);
  }
  return Array.from(ids);
}

/**
 * Removes stale `stack_up.product_discount` metafields from products
 * that are no longer part of any active PRODUCTS/COLLECTIONS offer.
 */
async function cleanupStaleProductDiscountMetafields(admin, activeProductIdsSet) {
  try {
    const toDelete = [];
    let hasNextPage = true;
    let cursor = null;

    while (hasNextPage) {
      const res = await admin.graphql(
        `#graphql
        query FindProductsWithProductDiscountMeta($cursor: String) {
          products(first: 100, after: $cursor, query: "metafield:stack_up.product_discount:*") {
            pageInfo {
              hasNextPage
              endCursor
            }
            nodes {
              id
            }
          }
        }`,
        { variables: { cursor } }
      );
      const json = await parseGraphqlResponse(res, "Failed to scan stale Product Discount metafields");
      const conn = json.data?.products;
      const nodes = conn?.nodes || [];
      for (const n of nodes) {
        if (!n?.id) continue;
        const numId = String(n.id).split("/").pop();
        if (!activeProductIdsSet.has(numId)) {
          toDelete.push({
            ownerId: n.id,
            namespace: "stack_up",
            key: "product_discount",
          });
        }
      }
      hasNextPage = Boolean(conn?.pageInfo?.hasNextPage);
      cursor = conn?.pageInfo?.endCursor || null;
    }

    for (let i = 0; i < toDelete.length; i += 25) {
      const batch = toDelete.slice(i, i + 25);
      const delRes = await admin.graphql(
        `#graphql
        mutation DeleteStaleProductDiscountMetafields($metafields: [MetafieldIdentifierInput!]!) {
          metafieldsDelete(metafields: $metafields) {
            deletedMetafields { key }
            userErrors { field message }
          }
        }`,
        { variables: { metafields: batch } }
      );
      const delJson = await parseGraphqlResponse(delRes, "Failed to delete stale Product Discount metafields");
      const delErrors = delJson.data?.metafieldsDelete?.userErrors || [];
      if (delErrors.length > 0) {
        throw new Error(delErrors.map((e) => e.message).join(", "));
      }
    }
  } catch (err) {
    console.error("[ProductDiscountMetafields] Stale cleanup error:", err.message);
    throw err;
  }
}

export async function syncAllActiveProductDiscountOffersToShopMetafield(admin) {
  try {
    const shopRes = await admin.graphql(
      `#graphql
      query GetShopInfoForProductDiscountSync {
        shop {
          id
          myshopifyDomain
          ianaTimezone
          currencyCode
          widgetSettings: metafield(namespace: "stack_up", key: "product_discount_widget_settings") {
            value
          }
        }
      }`
    );

    const shopJson = await parseGraphqlResponse(shopRes, "Failed to load shop info for Product Discount sync");
    const shopId = shopJson.data?.shop?.id;
    const shopDomain = shopJson.data?.shop?.myshopifyDomain || "";
    const ianaTimezone = shopJson.data?.shop?.ianaTimezone || "UTC";
    const rawWidgetSettings = shopJson.data?.shop?.widgetSettings?.value;

    if (!shopId || !shopDomain) {
      throw new Error("Could not retrieve Shop ID or domain for Product Discount sync.");
    }

    const shopConditions = [
      { shop: shopDomain },
      { shop: shopDomain.replace(".myshopify.com", "") },
      { shop: `${shopDomain.replace(".myshopify.com", "")}.myshopify.com` },
    ];

    const allOffers = await prisma.offer.findMany({
      where: {
        OR: shopConditions,
        type: "PRODUCT_DISCOUNT",
      },
      orderBy: { createdAt: "desc" },
    });

    const shopOffersPayload = [];
    // Map<numericProductId, Array<compactOffer>>
    const productShards = new Map();

    for (const offer of allOffers) {
      const liveStatus = computeOfferStatus(offer, ianaTimezone);

      if (liveStatus !== offer.status) {
        try {
          await prisma.offer.update({
            where: { id: offer.id },
            data: { status: liveStatus },
          });
        } catch {
          // Non-fatal status sync
        }
      }

      if (liveStatus !== "ACTIVE") continue;

      const cfg = getProductDiscountConfiguration(offer);
      const applyTo = String(cfg.applyTo || "ALL").toUpperCase();
      const discountType = String(cfg.discountType || "PERCENTAGE").toUpperCase() === "FIXED" ? "FIXED" : "PERCENTAGE";
      const rawDiscountVal = Number(cfg.discountValue ?? offer.percentage ?? 0);
      const discountValue =
        discountType === "PERCENTAGE"
          ? Math.min(100, Math.max(0, Number.isFinite(rawDiscountVal) ? rawDiscountVal : 0))
          : Math.max(0, Number.isFinite(rawDiscountVal) ? rawDiscountVal : 0);

      if (discountValue <= 0) continue;

      const excludedProductIds = normalizeProductIds(cfg.excludedProductIds);
      const excludedSet = new Set(excludedProductIds);

      const startsAt = offer.startsAt ? new Date(offer.startsAt).toISOString() : null;
      const endsAt = offer.endsAt ? new Date(offer.endsAt).toISOString() : null;
      const startLocalDate = offer.startsAt ? formatDateInShopTimezone(offer.startsAt, ianaTimezone) : null;
      const endLocalDate = offer.endsAt ? formatDateInShopTimezone(offer.endsAt, ianaTimezone) : null;
      const showAnnouncementBar = cfg.showAnnouncementBar !== false;
      const announcementText = String(cfg.announcementText || "");
      const announcementPages = String(cfg.announcementPages || "ALL").toUpperCase() === "TARGET" ? "TARGET" : "ALL";

      if (applyTo === "ALL") {
        const entry = {
          id: offer.numericId,
          t: offer.title,
          dt: discountType === "FIXED" ? "F" : "P",
          dv: discountValue,
          apTo: "ALL",
          ab: showAnnouncementBar,
          ap: announcementPages,
        };
        if (excludedProductIds.length > 0) entry.ex = excludedProductIds;
        if (startsAt) entry.s = startsAt;
        if (endsAt) entry.e = endsAt;
        if (startLocalDate) entry.sd = startLocalDate;
        if (endLocalDate) entry.ed = endLocalDate;
        if (announcementText) entry.at = announcementText;
        shopOffersPayload.push(entry);
      } else {
        // Shard onto individual products (`PRODUCTS` or `COLLECTIONS`)
        let targetProductIds = [];
        if (applyTo === "COLLECTIONS" && Array.isArray(cfg.collections) && cfg.collections.length > 0) {
          targetProductIds = await resolveCollectionProductIds(admin, cfg.collections);
        } else if (applyTo === "PRODUCTS") {
          targetProductIds = normalizeProductIds(cfg.products);
        }

        const shardEntry = {
          id: offer.numericId,
          t: offer.title,
          dt: discountType === "FIXED" ? "F" : "P",
          dv: discountValue,
          ab: showAnnouncementBar,
          ap: announcementPages,
        };
        if (startsAt) shardEntry.s = startsAt;
        if (endsAt) shardEntry.e = endsAt;
        if (startLocalDate) shardEntry.sd = startLocalDate;
        if (endLocalDate) shardEntry.ed = endLocalDate;
        if (announcementText) shardEntry.at = announcementText;

        for (const pid of targetProductIds) {
          if (excludedSet.has(pid)) continue;
          if (!productShards.has(pid)) {
            productShards.set(pid, []);
          }
          productShards.get(pid).push(shardEntry);
        }

        // For Specific Products offers (<= 200 products), include compact pids in shopOffersPayload
        // so predictive search popups and dynamic cards match ONLY the selected products on any page.
        const numericPids = targetProductIds
          .filter((pid) => !excludedSet.has(pid))
          .map((pid) => String(pid).split("/").pop())
          .filter(Boolean);

        if (applyTo === "PRODUCTS" && numericPids.length > 0 && numericPids.length <= 200) {
          const shopTargetedEntry = {
            id: offer.numericId,
            t: offer.title,
            dt: discountType === "FIXED" ? "F" : "P",
            dv: discountValue,
            apTo: "PRODUCTS",
            pids: numericPids,
            ab: showAnnouncementBar,
            ap: announcementPages,
          };
          if (startsAt) shopTargetedEntry.s = startsAt;
          if (endsAt) shopTargetedEntry.e = endsAt;
          if (startLocalDate) shopTargetedEntry.sd = startLocalDate;
          if (endLocalDate) shopTargetedEntry.ed = endLocalDate;
          if (announcementText) shopTargetedEntry.at = announcementText;
          shopOffersPayload.push(shopTargetedEntry);
        } else if (showAnnouncementBar && announcementPages === "ALL") {
          const barEntry = {
            id: offer.numericId,
            barOnly: true,
            dt: discountType === "FIXED" ? "F" : "P",
            dv: discountValue,
            ab: true,
            ap: "ALL",
          };
          if (startsAt) barEntry.s = startsAt;
          if (endsAt) barEntry.e = endsAt;
          if (announcementText) barEntry.at = announcementText;
          shopOffersPayload.push(barEntry);
        }
      }
    }

    // 1. Write compact Shop metafields
    const shopOffersJson = JSON.stringify(shopOffersPayload);
    const shopOffersBytes = Buffer.byteLength(shopOffersJson, "utf8");
    if (shopOffersBytes > MAX_FUNCTION_METAFIELD_BYTES) {
      throw new Error(
        `Your active Product Discount rules are too large (${(shopOffersBytes / 1024).toFixed(1)} KB, max 10 KB). Please deactivate or shorten some storewide/product offers and try again.`
      );
    }

    const shopMetafieldsToSet = [
      {
        ownerId: shopId,
        namespace: "stack_up",
        key: "product_discount_offers",
        type: "json",
        value: shopOffersJson,
      },
    ];

    if (!rawWidgetSettings) {
      shopMetafieldsToSet.push({
        ownerId: shopId,
        namespace: "stack_up",
        key: "product_discount_widget_settings",
        type: "json",
        value: JSON.stringify(DEFAULT_PRODUCT_DISCOUNT_WIDGET_SETTINGS),
      });
    }

    const setShopRes = await admin.graphql(
      `#graphql
      mutation SetProductDiscountShopMetafields($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields { id key }
          userErrors { field message }
        }
      }`,
      { variables: { metafields: shopMetafieldsToSet } }
    );
    const setShopJson = await parseGraphqlResponse(setShopRes, "Failed to save Product Discount shop metafield");
    const shopErrors = setShopJson.data?.metafieldsSet?.userErrors || [];
    if (shopErrors.length > 0) {
      throw new Error(shopErrors.map((e) => e.message).join(", "));
    }

    // 2. Write Product-level sharded metafields in batches of 25
    const productMetafields = [];
    for (const [pid, entries] of productShards.entries()) {
      const value = entries.length === 1 ? entries[0] : entries.slice(0, 5);
      productMetafields.push({
        ownerId: `gid://shopify/Product/${pid}`,
        namespace: "stack_up",
        key: "product_discount",
        type: "json",
        value: JSON.stringify(value),
      });
    }

    for (let i = 0; i < productMetafields.length; i += 25) {
      const batch = productMetafields.slice(i, i + 25);
      const res = await admin.graphql(
        `#graphql
        mutation SetProductDiscountShards($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            metafields { id }
            userErrors { field message }
          }
        }`,
        { variables: { metafields: batch } }
      );
      const json = await parseGraphqlResponse(res, "Failed to save Product Discount product metafields");
      const errs = json.data?.metafieldsSet?.userErrors || [];
      if (errs.length > 0) {
        throw new Error(errs.map((e) => e.message).join(", "));
      }
    }

    // 3. Clean up stale product metafields for products no longer in any targeted offer
    await cleanupStaleProductDiscountMetafields(admin, new Set(productShards.keys()));

    return {
      success: true,
      activeOffersCount: shopOffersPayload.length + productMetafields.length,
    };
  } catch (err) {
    console.error("[ProductDiscountMetafields] Sync error:", err);
    return { success: false, activeOffersCount: 0, error: err.message };
  }
}
