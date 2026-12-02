/* global globalThis */
import { Prisma } from "@prisma/client";
import db from "../db.server";

const FLUSH_INTERVAL_MS = 60_000;
const MAX_BUFFER_KEYS = 10_000;
const GLOBAL_KEY = "__stackupAnalyticsBufferState";

function getState() {
  if (!globalThis[GLOBAL_KEY]) {
    globalThis[GLOBAL_KEY] = {
      buffer: new Map(),
      flushing: false,
      timerStarted: false,
      shutdownHooked: false,
    };
  }
  return globalThis[GLOBAL_KEY];
}

export function toDateKeyInTimezone(dateInput = new Date(), timeZone = "UTC") {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function ensureScheduler() {
  const state = getState();

  if (!state.timerStarted) {
    state.timerStarted = true;
    const timer = setInterval(() => {
      flushAnalyticsBuffer().catch((err) => {
        console.error("[StackUp:Analytics] Scheduled flush failed:", err);
      });
    }, FLUSH_INTERVAL_MS);
    if (typeof timer.unref === "function") {
      timer.unref();
    }
  }

  if (!state.shutdownHooked && typeof process !== "undefined" && process.on) {
    state.shutdownHooked = true;
    const handleShutdown = () => {
      flushAnalyticsBuffer().catch((err) => {
        console.error("[StackUp:Analytics] Shutdown flush failed:", err);
      });
    };
    process.once("SIGTERM", handleShutdown);
    process.once("SIGINT", handleShutdown);
  }
}

/**
 * Record a single storefront analytics event in memory.
 * Flushed to PostgreSQL every 60 seconds in a single batch.
 */
export function recordAnalyticsEvent({ shop, offerId, type, date = new Date(), timeZone = "UTC" }) {
  if (!shop || !offerId) return;
  if (type !== "view" && type !== "cart_click") return;

  ensureScheduler();
  const state = getState();
  const dateKey = toDateKeyInTimezone(date, timeZone);
  const key = `${shop}\0${offerId}\0${dateKey}`;

  let entry = state.buffer.get(key);
  if (!entry) {
    entry = { shop, offerId, dateKey, views: 0, cartClicks: 0 };
    state.buffer.set(key, entry);
  }

  if (type === "view") {
    entry.views += 1;
  } else {
    entry.cartClicks += 1;
  }

  console.log("[StackUp:Analytics] Buffered:", {
    shop,
    offerId,
    type,
    dateKey,
    views: entry.views,
    cartClicks: entry.cartClicks,
  });

  if (state.buffer.size >= MAX_BUFFER_KEYS && !state.flushing) {
    flushAnalyticsBuffer().catch((err) => {
      console.error("[StackUp:Analytics] Overflow flush failed:", err);
    });
  }
}

/**
 * Flush all buffered in-memory counts to PostgreSQL in a single batched upsert.
 */
export async function flushAnalyticsBuffer() {
  const state = getState();
  if (state.flushing || state.buffer.size === 0) return 0;

  state.flushing = true;
  const snapshot = state.buffer;
  state.buffer = new Map();

  const entries = Array.from(snapshot.values()).filter(
    (item) => item.views > 0 || item.cartClicks > 0,
  );

  if (entries.length === 0) {
    state.flushing = false;
    return 0;
  }

  try {
    const valuesSql = entries.map(
      (item) =>
        Prisma.sql`(gen_random_uuid()::text, ${item.shop}, ${item.offerId}, ${item.dateKey}::date, ${item.views}, ${item.cartClicks}, NOW(), NOW())`,
    );

    await db.$executeRaw(
      Prisma.sql`
        INSERT INTO "OfferAnalyticsDaily" ("id", "shop", "offerId", "date", "views", "cartClicks", "createdAt", "updatedAt")
        VALUES ${Prisma.join(valuesSql)}
        ON CONFLICT ("shop", "offerId", "date")
        DO UPDATE SET
          "views" = "OfferAnalyticsDaily"."views" + EXCLUDED."views",
          "cartClicks" = "OfferAnalyticsDaily"."cartClicks" + EXCLUDED."cartClicks",
          "updatedAt" = NOW()
      `,
    );

    console.log("[StackUp:Analytics] Flushed batch to DB:", {
      rows: entries.length,
      entries: entries.map((e) => ({
        shop: e.shop,
        offerId: e.offerId,
        dateKey: e.dateKey,
        views: e.views,
        cartClicks: e.cartClicks,
      })),
    });

    return entries.length;
  } catch (err) {
    // Re-queue failed counts so data isn't lost on transient DB errors
    for (const [key, item] of snapshot.entries()) {
      const existing = state.buffer.get(key);
      if (existing) {
        existing.views += item.views;
        existing.cartClicks += item.cartClicks;
      } else {
        state.buffer.set(key, item);
      }
    }
    throw err;
  } finally {
    state.flushing = false;
  }
}

/**
 * Return un-flushed in-memory counts for a shop within [startDate, endDate]
 * so the Analytics dashboard shows real-time numbers immediately.
 */
export function getBufferedAnalyticsForShop(shopVariations, startDate, endDate, timeZone = "UTC") {
  const state = getState();
  const totalsByOfferId = new Map();
  if (!state.buffer.size || !Array.isArray(shopVariations) || shopVariations.length === 0) {
    return totalsByOfferId;
  }

  const shopSet = new Set(shopVariations.filter(Boolean));
  const startKey = startDate ? toDateKeyInTimezone(startDate, timeZone) : null;
  const endKey = endDate ? toDateKeyInTimezone(endDate, timeZone) : null;

  for (const item of state.buffer.values()) {
    if (!shopSet.has(item.shop)) continue;
    if (startKey && item.dateKey < startKey) continue;
    if (endKey && item.dateKey > endKey) continue;

    const current = totalsByOfferId.get(item.offerId) || { views: 0, cartClicks: 0 };
    current.views += item.views;
    current.cartClicks += item.cartClicks;
    totalsByOfferId.set(item.offerId, current);
  }

  return totalsByOfferId;
}
