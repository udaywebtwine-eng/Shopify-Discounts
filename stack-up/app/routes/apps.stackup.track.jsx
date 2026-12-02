import { authenticate } from "../shopify.server";
import db from "../db.server";
import { recordAnalyticsEvent } from "../utils/analyticsBuffer.server";

const OFFER_CACHE_TTL_MS = 2 * 60 * 1000;
const OFFER_CACHE_MIN_REFRESH_MS = 5 * 1000;
const MAX_CACHED_SHOPS = 500;
const MAX_EVENTS_PER_REQUEST = 20;
const MAX_BODY_BYTES = 8192;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 30;
const MAX_RATE_LIMIT_IPS = 5000;
const BOT_UA_REGEX = /\b(bot|crawler|spider|headless|python-requests|curl|wget|scrapy|slurp|bingpreview|lighthouse|puppeteer|playwright)\b/i;
const offerLookupCache = new Map();
const ipRateLimits = new Map();

function getClientIp(request) {
  const cfIp = request.headers.get("cf-connecting-ip");
  if (cfIp) return cfIp.trim();
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return "unknown";
}

function isRateLimited(ip) {
  if (!ip || ip === "unknown") return false;
  const now = Date.now();
  const existing = ipRateLimits.get(ip);

  if (!existing || now - existing.windowStart >= RATE_LIMIT_WINDOW_MS) {
    if (ipRateLimits.size >= MAX_RATE_LIMIT_IPS && !ipRateLimits.has(ip)) {
      const oldestIp = ipRateLimits.keys().next().value;
      if (oldestIp) ipRateLimits.delete(oldestIp);
    }
    ipRateLimits.set(ip, { windowStart: now, count: 1 });
    return false;
  }

  existing.count += 1;
  return existing.count > RATE_LIMIT_MAX_REQUESTS;
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function extractNumericProductIds(jsonStr, extractor) {
  if (!jsonStr) return [];
  try {
    const parsed = JSON.parse(jsonStr);
    const items = extractor ? extractor(parsed) : parsed;
    if (!Array.isArray(items)) return [];
    return items
      .map((item) => {
        const raw = item?.id ? String(item.id) : "";
        const match = raw.match(/(\d+)$/);
        return match ? match[1] : raw;
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function getOfferLookupForShop(shop, admin, forceRefresh = false) {
  const now = Date.now();
  const cached = offerLookupCache.get(shop);
  if (cached && !forceRefresh && now - cached.loadedAt < OFFER_CACHE_TTL_MS) {
    return cached;
  }
  if (cached && forceRefresh && now - cached.loadedAt < OFFER_CACHE_MIN_REFRESH_MS) {
    return cached;
  }

  let ianaTimezone = cached?.ianaTimezone || "UTC";
  if (admin && !cached?.ianaTimezone) {
    try {
      const tzRes = await admin.graphql(`#graphql
        query GetShopTimezone {
          shop {
            ianaTimezone
          }
        }
      `);
      const tzJson = await tzRes.json();
      if (tzJson?.data?.shop?.ianaTimezone) {
        ianaTimezone = tzJson.data.shop.ianaTimezone;
      }
    } catch {
      // Fallback to UTC if timezone lookup fails
    }
  }

  const shopName = shop.replace(".myshopify.com", "");
  const offers = await db.offer.findMany({
    where: {
      OR: [
        { shop },
        { shop: shopName },
        { shop: `${shopName}.myshopify.com` },
      ],
    },
    select: {
      id: true,
      numericId: true,
      type: true,
      status: true,
      mainProducts: true,
      targetProducts: true,
      volumeProducts: true,
      configuration: true,
    },
    orderBy: { createdAt: "desc" },
  });

  const byId = new Map();
  const byProductType = new Map();

  for (const offer of offers) {
    if (offer.id) {
      byId.set(String(offer.id), offer.id);
    }
    if (offer.numericId) {
      byId.set(String(offer.numericId), offer.id);
    }

    if (offer.status === "ACTIVE") {
      let prodIds = [];
      if (offer.type === "PAIRED") {
        prodIds = [
          ...extractNumericProductIds(offer.mainProducts),
          ...extractNumericProductIds(offer.configuration, (cfg) => cfg?.mainProducts),
        ];
      } else if (offer.type === "VOLUME") {
        prodIds = [
          ...extractNumericProductIds(offer.volumeProducts),
          ...extractNumericProductIds(offer.configuration, (cfg) => cfg?.volumeProducts),
        ];
      } else if (offer.type === "BOGO") {
        prodIds = [
          ...extractNumericProductIds(offer.mainProducts),
          ...extractNumericProductIds(offer.configuration, (cfg) => cfg?.mainProducts || cfg?.buyProducts),
        ];
      } else if (offer.type === "SELECTED") {
        prodIds = [
          ...extractNumericProductIds(offer.targetProducts),
          ...extractNumericProductIds(offer.configuration, (cfg) => cfg?.targetProducts),
        ];
      }
      for (const pid of prodIds) {
        const ptKey = `${offer.type}:${pid}`;
        if (!byProductType.has(ptKey)) {
          byProductType.set(ptKey, offer.id);
        }
      }
    }
  }

  const result = { byId, byProductType, ianaTimezone, loadedAt: now };
  if (offerLookupCache.size >= MAX_CACHED_SHOPS && !offerLookupCache.has(shop)) {
    const oldestKey = offerLookupCache.keys().next().value;
    if (oldestKey) offerLookupCache.delete(oldestKey);
  }
  offerLookupCache.set(shop, result);
  return result;
}

export const loader = async ({ request }) => {
  await authenticate.public.appProxy(request);
  return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
};

export const action = async ({ request }) => {
  const { session, admin } = await authenticate.public.appProxy(request);
  const shop = session?.shop;

  if (!shop) {
    return jsonResponse({ ok: false, error: "Unauthorized" }, 401);
  }

  if (request.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
  }

  const userAgent = request.headers.get("user-agent") || "";
  if (BOT_UA_REGEX.test(userAgent)) {
    return jsonResponse({ ok: true, accepted: 0, ignored: "bot" }, 200);
  }

  const clientIp = getClientIp(request);
  if (isRateLimited(clientIp)) {
    return jsonResponse({ ok: false, error: "Too many requests" }, 429);
  }

  let body;
  try {
    const rawText = await request.text();
    if (!rawText || rawText.length > MAX_BODY_BYTES) {
      return jsonResponse({ ok: false, error: "Invalid payload size" }, 400);
    }
    body = JSON.parse(rawText);
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON" }, 400);
  }

  const rawEvents = Array.isArray(body?.events)
    ? body.events
    : body?.type && (body?.offerId || (body?.productId && body?.offerType))
      ? [body]
      : [];

  if (rawEvents.length === 0 || rawEvents.length > MAX_EVENTS_PER_REQUEST) {
    return jsonResponse({ ok: false, error: "Invalid events batch" }, 400);
  }

  let lookup = await getOfferLookupForShop(shop, admin);
  let refreshedOnMiss = false;
  let accepted = 0;

  for (const evt of rawEvents) {
    if (!evt || typeof evt !== "object") continue;
    const type = evt.type;
    if (type !== "view" && type !== "cart_click") continue;

    const rawOfferId = typeof evt.offerId === "string" || typeof evt.offerId === "number"
      ? String(evt.offerId).trim()
      : "";

    const resolveId = (lk) => {
      let id = rawOfferId ? lk.byId.get(rawOfferId) : null;
      if (!id && evt.productId && evt.offerType) {
        const pidMatch = String(evt.productId).trim().match(/(\d+)$/);
        const pid = pidMatch ? pidMatch[1] : String(evt.productId).trim();
        const oType = String(evt.offerType).trim().toUpperCase();
        id = lk.byProductType.get(`${oType}:${pid}`) || null;
      }
      return id;
    };

    let canonicalOfferId = resolveId(lookup);
    if (!canonicalOfferId && !refreshedOnMiss) {
      refreshedOnMiss = true;
      lookup = await getOfferLookupForShop(shop, admin, true);
      canonicalOfferId = resolveId(lookup);
    }

    if (!canonicalOfferId) {
      console.log("[StackUp:Track] Ignored unresolved event:", { shop, evt });
      continue;
    }

    recordAnalyticsEvent({
      shop,
      offerId: canonicalOfferId,
      type,
      timeZone: lookup.ianaTimezone,
    });
    accepted += 1;
  }

  console.log("[StackUp:Track] Request processed:", { shop, received: rawEvents.length, accepted });
  return jsonResponse({ ok: true, accepted }, 200);
};

