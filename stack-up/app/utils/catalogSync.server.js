import db from "../db.server.js";
import { unauthenticated } from "../shopify.server.js";
import { syncAllActiveOffersToShopMetafield } from "./bundleMetafields.server.js";
import { syncAllActiveSelectedOffersToShopMetafield } from "./selectedOffersMetafields.server.js";
import { syncAllActiveVolumeOffersToShopMetafield } from "./volumeMetafields.server.js";
import { syncAllActiveBogoOffersToShopMetafield } from "./bogoMetafields.server.js";
import { syncAllActiveCartGoalOffersToShopMetafield } from "./cartGoalMetafields.server.js";
import { syncAllActiveMixMatchOffersToShopMetafield } from "./mixMatchMetafields.server.js";
import { syncAllActiveProductDiscountOffersToShopMetafield } from "./productDiscountMetafields.server.js";

const DEBOUNCE_MS = 2500;

/**
 * Per-shop background state:
 * Map<shop, { timer, running, pendingAgain, updatedCollections: Set<string>, deletedCollections: Set<string>, updatedProducts: Map<string, object> }>
 */
const shopQueues = new Map();

function getNumericId(id) {
  if (!id) return "";
  return String(id).split("/").pop().trim();
}

function safeParseJson(val, fallback = null) {
  if (!val) return fallback;
  if (typeof val === "object") return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function getOrCreateQueue(shop) {
  if (!shopQueues.has(shop)) {
    shopQueues.set(shop, {
      timer: null,
      running: false,
      pendingAgain: false,
      updatedCollections: new Set(),
      deletedCollections: new Set(),
      updatedProducts: new Map(),
      deletedProducts: new Set(),
    });
  }
  return shopQueues.get(shop);
}

function scheduleFlush(shop) {
  const queue = getOrCreateQueue(shop);
  if (queue.timer) clearTimeout(queue.timer);
  queue.timer = setTimeout(() => {
    queue.timer = null;
    flushShopQueue(shop).catch((err) => {
      console.warn(`[CatalogSync] Flush error for ${shop}:`, err?.message || err);
    });
  }, DEBOUNCE_MS);
}

/**
 * Updates product title/handle/price/variants inside a stored product array.
 * - Existing variants get updated title & price.
 * - Newly created variants on Shopify are appended when the item did not restrict to a subset (`variants` was empty or matched all prior variants).
 * - Deleted variants are left untouched as requested.
 */
function updateProductListFromPayload(list, productNumId, payload) {
  if (!Array.isArray(list) || list.length === 0) return { list, changed: false };

  const liveVariants = Array.isArray(payload.variants) ? payload.variants : [];
  const liveVarByNumId = new Map();
  for (const v of liveVariants) {
    const vid = getNumericId(v?.admin_graphql_api_id || v?.id);
    if (vid) {
      liveVarByNumId.set(vid, {
        id: v.admin_graphql_api_id || `gid://shopify/ProductVariant/${vid}`,
        title: v.title || "",
        price: v.price !== undefined && v.price !== null ? String(v.price) : undefined,
      });
    }
  }

  let changed = false;
  let needsMetafieldSync = false;
  const nextList = list.map((item) => {
    if (!item || getNumericId(item.id) !== productNumId) return item;

    const updated = { ...item };
    let itemChanged = false;

    if (payload.title && updated.title !== payload.title) {
      updated.title = payload.title;
      itemChanged = true;
    }
    if (payload.handle && updated.handle !== payload.handle) {
      updated.handle = payload.handle;
      itemChanged = true;
    }

    const firstLivePrice = liveVariants[0]?.price;
    if (firstLivePrice !== undefined && firstLivePrice !== null && String(updated.price) !== String(firstLivePrice)) {
      updated.price = String(firstLivePrice);
      itemChanged = true;
    }

    if (Array.isArray(updated.variants) && updated.variants.length === 0) {
      // Empty variants array means "all variants": keep [] so metafield sync pulls all live variants from Shopify
      needsMetafieldSync = true;
    } else if (Array.isArray(updated.variants) && liveVarByNumId.size > 0) {
      const nextVariants = updated.variants.map((storedVar) => {
        const isString = typeof storedVar === "string";
        const sId = getNumericId(isString ? storedVar : storedVar?.id);
        const live = sId ? liveVarByNumId.get(sId) : null;
        if (!live) return storedVar;
        if (isString) {
          needsMetafieldSync = true;
          return storedVar;
        }

        if (storedVar.title !== live.title || String(storedVar.price ?? "") !== String(live.price ?? "")) {
          itemChanged = true;
          return {
            ...storedVar,
            title: live.title,
            ...(live.price !== undefined ? { price: live.price } : {}),
          };
        }
        return storedVar;
      });

      if (itemChanged) {
        updated.variants = nextVariants;
      }
    }

    if (itemChanged) changed = true;
    return updated;
  });

  return { list: nextList, changed, needsMetafieldSync };
}

async function processCollections(shop, updatedCols, deletedCols, affectedTypes) {
  if (updatedCols.size === 0 && deletedCols.size === 0) return;

  const offers = await db.offer.findMany({
    where: {
      shop,
      type: { in: ["PRODUCT_DISCOUNT", "CART_GOAL", "MIX_MATCH"] },
      status: { in: ["ACTIVE", "SCHEDULED"] },
    },
    select: { id: true, type: true, status: true, configuration: true },
  });

  for (const offer of offers) {
    const cfg = safeParseJson(offer.configuration, {});
    if (!cfg || cfg.applyTo !== "COLLECTIONS" || !Array.isArray(cfg.collections)) continue;

    const offerColIds = new Set(cfg.collections.map((c) => getNumericId(c?.id || c)).filter(Boolean));
    let touchedByDelete = false;
    let touchedByUpdate = false;

    for (const delId of deletedCols) {
      if (offerColIds.has(delId)) touchedByDelete = true;
    }
    for (const updId of updatedCols) {
      if (offerColIds.has(updId)) touchedByUpdate = true;
    }

    if (touchedByDelete) {
      const remainingCols = cfg.collections.filter((c) => !deletedCols.has(getNumericId(c?.id || c)));
      const nextCfg = { ...cfg, collections: remainingCols };
      const nextStatus =
        remainingCols.length === 0
          ? offer.type === "PRODUCT_DISCOUNT"
            ? "DEACTIVATED"
            : "EXPIRED"
          : offer.status;

      await db.offer.update({
        where: { id: offer.id },
        data: {
          configuration: JSON.stringify(nextCfg),
          status: nextStatus,
        },
      });
      affectedTypes.add(offer.type);
    } else if (touchedByUpdate) {
      affectedTypes.add(offer.type);
    }
  }
}

async function processProducts(shop, productPayloads, affectedTypes) {
  if (productPayloads.size === 0) return;

  const offers = await db.offer.findMany({
    where: {
      shop,
      type: { in: ["PAIRED", "SELECTED", "VOLUME", "BOGO"] },
      status: { in: ["ACTIVE", "SCHEDULED"] },
    },
    select: {
      id: true,
      type: true,
      mainProducts: true,
      subProducts: true,
      targetProducts: true,
      offeredProducts: true,
      volumeProducts: true,
      configuration: true,
    },
  });

  for (const offer of offers) {
    let offerChanged = false;
    let offerNeedsSync = false;
    const updateData = {};

    const checkAndUpdateField = (fieldName, rawVal) => {
      const parsed = safeParseJson(rawVal, null);
      if (!Array.isArray(parsed)) return;
      let curr = parsed;
      let fieldChanged = false;
      for (const [prodNumId, payload] of productPayloads.entries()) {
        const res = updateProductListFromPayload(curr, prodNumId, payload);
        if (res.changed) {
          curr = res.list;
          fieldChanged = true;
        }
        if (res.needsMetafieldSync) {
          offerNeedsSync = true;
        }
      }
      if (fieldChanged) {
        updateData[fieldName] = JSON.stringify(curr);
        offerChanged = true;
      }
    };

    checkAndUpdateField("mainProducts", offer.mainProducts);
    checkAndUpdateField("subProducts", offer.subProducts);
    checkAndUpdateField("targetProducts", offer.targetProducts);
    checkAndUpdateField("offeredProducts", offer.offeredProducts);
    checkAndUpdateField("volumeProducts", offer.volumeProducts);

    if (offer.type === "BOGO" && offer.configuration) {
      const cfg = safeParseJson(offer.configuration, null);
      if (cfg && cfg.getY) {
        const getYRes = updateProductListFromPayload([cfg.getY], getNumericId(cfg.getY.id), productPayloads.get(getNumericId(cfg.getY.id)) || {});
        if (getYRes.changed) {
          updateData.configuration = JSON.stringify({ ...cfg, getY: getYRes.list[0] });
          offerChanged = true;
        }
        if (getYRes.needsMetafieldSync) {
          offerNeedsSync = true;
        }
      }
    }

    if (offerChanged) {
      await db.offer.update({
        where: { id: offer.id },
        data: updateData,
      });
      affectedTypes.add(offer.type);
    } else if (offerNeedsSync) {
      affectedTypes.add(offer.type);
    }
  }
}

async function syncAffectedTypes(admin, shop, affectedTypes) {
  if (affectedTypes.size === 0) return;

  const runners = {
    PAIRED: () => syncAllActiveOffersToShopMetafield(admin, shop),
    SELECTED: () => syncAllActiveSelectedOffersToShopMetafield(admin),
    VOLUME: () => syncAllActiveVolumeOffersToShopMetafield(admin, shop),
    BOGO: () => syncAllActiveBogoOffersToShopMetafield(admin, shop),
    CART_GOAL: () => syncAllActiveCartGoalOffersToShopMetafield(admin),
    MIX_MATCH: () => syncAllActiveMixMatchOffersToShopMetafield(admin),
    PRODUCT_DISCOUNT: () => syncAllActiveProductDiscountOffersToShopMetafield(admin),
  };

  for (const type of affectedTypes) {
    const fn = runners[type];
    if (fn) {
      try {
        const result = await fn();
        if (result && result.success === false) {
          console.error(`[CatalogSync] Failed to re-sync ${type} metafields for ${shop}:`, result.error);
        }
      } catch (err) {
        console.warn(`[CatalogSync] Failed to re-sync ${type} metafields for ${shop}:`, err?.message || err);
      }
    }
  }
}

async function processDeletedProducts(shop, deletedProdIds, affectedTypes) {
  if (deletedProdIds.size === 0) return;

  const offers = await db.offer.findMany({
    where: {
      shop,
      status: { in: ["ACTIVE", "SCHEDULED"] },
    },
    select: {
      id: true,
      type: true,
      status: true,
      mainProducts: true,
      subProducts: true,
      targetProducts: true,
      offeredProducts: true,
      volumeProducts: true,
      configuration: true,
    },
  });

  const filterOutDeleted = (arr) =>
    Array.isArray(arr) ? arr.filter((item) => !deletedProdIds.has(getNumericId(item?.id ?? item))) : arr;

  for (const offer of offers) {
    let changed = false;
    let shouldDeactivate = false;
    const updateData = {};

    const cleanField = (fieldName, rawVal) => {
      const parsed = safeParseJson(rawVal, null);
      if (!Array.isArray(parsed)) return null;
      const filtered = filterOutDeleted(parsed);
      if (filtered.length !== parsed.length) {
        updateData[fieldName] = JSON.stringify(filtered);
        changed = true;
      }
      return filtered;
    };

    const nextMain = cleanField("mainProducts", offer.mainProducts);
    const nextSub = cleanField("subProducts", offer.subProducts);
    const nextTarget = cleanField("targetProducts", offer.targetProducts);
    const nextOffered = cleanField("offeredProducts", offer.offeredProducts);
    const nextVol = cleanField("volumeProducts", offer.volumeProducts);

    if (offer.type === "PAIRED" && ((nextMain && nextMain.length === 0) || (nextSub && nextSub.length === 0))) {
      shouldDeactivate = true;
    } else if (offer.type === "SELECTED" && ((nextTarget && nextTarget.length === 0) || (nextOffered && nextOffered.length === 0))) {
      shouldDeactivate = true;
    } else if (offer.type === "VOLUME" && nextVol && nextVol.length === 0) {
      shouldDeactivate = true;
    } else if (offer.type === "BOGO") {
      if (nextMain && nextMain.length === 0) shouldDeactivate = true;
      const cfg = safeParseJson(offer.configuration, null);
      if (cfg?.getY && deletedProdIds.has(getNumericId(cfg.getY.id))) {
        updateData.configuration = JSON.stringify({ ...cfg, getY: null });
        changed = true;
        if (String(cfg.dealType || "").toUpperCase() === "BUY_X_GET_Y") {
          shouldDeactivate = true;
        }
      }
    } else if (["PRODUCT_DISCOUNT", "CART_GOAL", "MIX_MATCH"].includes(offer.type) && offer.configuration) {
      const cfg = safeParseJson(offer.configuration, null);
      if (cfg && typeof cfg === "object") {
        let cfgChanged = false;
        const nextCfg = { ...cfg };
        if (Array.isArray(cfg.products)) {
          const filtered = filterOutDeleted(cfg.products);
          if (filtered.length !== cfg.products.length) {
            nextCfg.products = filtered;
            cfgChanged = true;
            if (cfg.applyTo === "PRODUCTS") {
              if (offer.type === "MIX_MATCH") {
                const minItems = Math.max(1, parseInt(cfg.minItems || 3, 10));
                if (filtered.length < minItems) shouldDeactivate = true;
              } else if (filtered.length === 0) {
                shouldDeactivate = true;
              }
            }
          }
        }
        if (Array.isArray(cfg.excludedProductIds)) {
          const filteredEx = filterOutDeleted(cfg.excludedProductIds);
          if (filteredEx.length !== cfg.excludedProductIds.length) {
            nextCfg.excludedProductIds = filteredEx;
            cfgChanged = true;
          }
        }
        if (cfgChanged) {
          updateData.configuration = JSON.stringify(nextCfg);
          changed = true;
        }
      }
    }

    if (shouldDeactivate) {
      updateData.status = offer.type === "PRODUCT_DISCOUNT" ? "DEACTIVATED" : "EXPIRED";
      changed = true;
    }

    if (changed) {
      await db.offer.update({ where: { id: offer.id }, data: updateData });
      affectedTypes.add(offer.type);
    }
  }
}

async function flushShopQueue(shop) {
  const queue = getOrCreateQueue(shop);
  if (queue.running) {
    queue.pendingAgain = true;
    return;
  }

  queue.running = true;
  try {
    do {
      queue.pendingAgain = false;
      const updatedCols = new Set(queue.updatedCollections);
      const deletedCols = new Set(queue.deletedCollections);
      const productPayloads = new Map(queue.updatedProducts);
      const deletedProds = new Set(queue.deletedProducts);
      queue.updatedCollections.clear();
      queue.deletedCollections.clear();
      queue.updatedProducts.clear();
      queue.deletedProducts.clear();

      if (updatedCols.size === 0 && deletedCols.size === 0 && productPayloads.size === 0 && deletedProds.size === 0) {
        break;
      }

      const affectedTypes = new Set();
      await processCollections(shop, updatedCols, deletedCols, affectedTypes);
      await processDeletedProducts(shop, deletedProds, affectedTypes);
      await processProducts(shop, productPayloads, affectedTypes);

      if (affectedTypes.size > 0) {
        const { admin } = await unauthenticated.admin(shop);
        if (admin) {
          await syncAffectedTypes(admin, shop, affectedTypes);
        }
      }
    } while (queue.pendingAgain);
  } finally {
    queue.running = false;
  }
}

/**
 * Queues a debounced collection update/delete sync for a shop.
 */
export function enqueueCollectionSync(shop, collectionId, isDeleted = false) {
  const colNumId = getNumericId(collectionId);
  if (!shop || !colNumId) return;

  const queue = getOrCreateQueue(shop);
  if (isDeleted) {
    queue.deletedCollections.add(colNumId);
    queue.updatedCollections.delete(colNumId);
  } else if (!queue.deletedCollections.has(colNumId)) {
    queue.updatedCollections.add(colNumId);
  }
  scheduleFlush(shop);
}

/**
 * Queues a debounced product variant/title/price sync for a shop (ignoring out-of-order older payloads).
 */
export function enqueueProductVariantSync(shop, productPayload) {
  const prodNumId = getNumericId(productPayload?.id);
  if (!shop || !prodNumId) return;

  const queue = getOrCreateQueue(shop);
  if (queue.deletedProducts.has(prodNumId)) return;

  const existing = queue.updatedProducts.get(prodNumId);
  const incomingTs = productPayload?.updated_at ? Date.parse(productPayload.updated_at) : NaN;
  const existingTs = existing?.updated_at ? Date.parse(existing.updated_at) : NaN;
  if (Number.isFinite(incomingTs) && Number.isFinite(existingTs) && incomingTs < existingTs) {
    return;
  }

  queue.updatedProducts.set(prodNumId, productPayload);
  scheduleFlush(shop);
}

/**
 * Queues a debounced product deletion cleanup for a shop.
 */
export function enqueueProductDelete(shop, productId) {
  const prodNumId = getNumericId(productId);
  if (!shop || !prodNumId) return;

  const queue = getOrCreateQueue(shop);
  queue.deletedProducts.add(prodNumId);
  queue.updatedProducts.delete(prodNumId);
  scheduleFlush(shop);
}

let shutdownHookRegistered = false;
function ensureShutdownFlushRegistered() {
  if (shutdownHookRegistered || typeof process === "undefined" || typeof process.on !== "function") return;
  shutdownHookRegistered = true;

  const flushAllPendingOnShutdown = async () => {
    const shops = Array.from(shopQueues.keys());
    await Promise.allSettled(
      shops.map((shop) => {
        const q = shopQueues.get(shop);
        if (q?.timer) {
          clearTimeout(q.timer);
          q.timer = null;
        }
        return flushShopQueue(shop);
      })
    );
  };

  process.once("SIGTERM", () => {
    flushAllPendingOnShutdown().catch(() => {});
  });
  process.once("SIGINT", () => {
    flushAllPendingOnShutdown().catch(() => {});
  });
}
ensureShutdownFlushRegistered();

