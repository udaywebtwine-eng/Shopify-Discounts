import db from "../db.server";
import { syncAppStatusMetafield, forceAppStatusMetafield } from "./appStatus.server";

export const FREE_REVENUE_LIMIT_USD = 100;
export const MAX_CAPPED_AMOUNT_USD = 29.99;

export const BILLING_TIERS = [
  { key: "FREE", name: "Free", minUsd: 0, maxUsd: 100, feeUsd: 0 },
  { key: "STARTER", name: "Starter", minUsd: 100, maxUsd: 1000, feeUsd: 9.99 },
  { key: "GROWTH", name: "Growth", minUsd: 1000, maxUsd: 5000, feeUsd: 19.99 },
  { key: "PRO", name: "Pro", minUsd: 5000, maxUsd: Infinity, feeUsd: 29.99 },
];

const FALLBACK_USD_RATES = {
  USD: 1,
  INR: 86,
  EUR: 0.92,
  GBP: 0.79,
  CAD: 1.39,
  AUD: 1.53,
  JPY: 152,
  AED: 3.67,
  SGD: 1.34,
  NZD: 1.68,
  CHF: 0.88,
  SEK: 10.7,
  NOK: 11.0,
  DKK: 6.9,
  MXN: 20.1,
  BRL: 5.8,
  ZAR: 18.0,
  MYR: 4.45,
  PHP: 58.5,
  THB: 34.5,
  IDR: 15800,
  KRW: 1390,
  SAR: 3.75,
  QAR: 3.64,
};

let fxCache = { rates: null, fetchedAt: 0 };

function round2(val) {
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function isOrderInCurrentCycle(orderRow, billing) {
  if (!orderRow || !billing) return false;
  if (!billing.currentPeriodEnd || !orderRow.cycleEnd) return true;
  return Math.abs(new Date(orderRow.cycleEnd).getTime() - new Date(billing.currentPeriodEnd).getTime()) < 86400000;
}

async function decrementCycleRevenueAndMaybeUnpause(admin, billing, subtractUsd) {
  if (!billing || subtractUsd <= 0) return billing;
  const nextRevenueUsd = Math.max(0, round2((billing.cycleRevenueUsd || 0) - subtractUsd));
  const canUnpauseFree =
    billing.status === "FREE_ACTIVE" && nextRevenueUsd <= FREE_REVENUE_LIMIT_USD;

  const updated = await db.shopBilling.update({
    where: { id: billing.id },
    data: {
      cycleRevenueUsd: nextRevenueUsd,
      currentTier: getEffectiveTier(nextRevenueUsd, billing.cycleChargedUsd).key,
      ...(canUnpauseFree ? { billingPaused: false } : {}),
    },
  });

  if (canUnpauseFree && admin) {
    await syncAppStatusMetafield(admin);
  }
  return updated;
}

export function getTierForRevenue(revenueUsd) {
  const rev = Number(revenueUsd) || 0;
  if (rev <= 100) return BILLING_TIERS[0];
  if (rev <= 1000) return BILLING_TIERS[1];
  if (rev <= 5000) return BILLING_TIERS[2];
  return BILLING_TIERS[3];
}

export function getTierForCharged(chargedUsd) {
  const charged = Number(chargedUsd) || 0;
  if (charged >= 29.99) return BILLING_TIERS[3];
  if (charged >= 19.99) return BILLING_TIERS[2];
  if (charged >= 9.99) return BILLING_TIERS[1];
  return BILLING_TIERS[0];
}

export function getEffectiveTier(revenueUsd, chargedUsd) {
  const byRev = getTierForRevenue(revenueUsd);
  const byCharged = getTierForCharged(chargedUsd);
  return byCharged.feeUsd > byRev.feeUsd ? byCharged : byRev;
}

export function getShopConditions(shop) {
  const raw = String(shop || "").trim();
  const bare = raw.replace(/\.myshopify\.com$/i, "");
  return Array.from(new Set([raw, bare, `${bare}.myshopify.com`].filter(Boolean))).map((s) => ({ shop: s }));
}

export function normalizeShopDomain(shop) {
  const raw = String(shop || "").trim();
  if (!raw) return "";
  return raw.includes(".myshopify.com") ? raw : `${raw}.myshopify.com`;
}

export async function getUsdToCurrencyRate(currencyCode) {
  const code = String(currencyCode || "USD").trim().toUpperCase();
  if (code === "USD") return 1;

  const twelveHoursMs = 12 * 60 * 60 * 1000;
  if (!fxCache.rates || Date.now() - fxCache.fetchedAt > twelveHoursMs) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const res = await fetch("https://open.er-api.com/v6/latest/USD", { signal: controller.signal });
      clearTimeout(timeout);
      if (res.ok) {
        const json = await res.json();
        if (json?.rates && typeof json.rates === "object") {
          fxCache = { rates: json.rates, fetchedAt: Date.now() };
        }
      }
    } catch {
      // Fall back to static table or previous cache
    }
  }

  return fxCache.rates?.[code] || FALLBACK_USD_RATES[code] || 1;
}

export function formatCurrencyAmount(amount, currencyCode = "USD") {
  const val = Number(amount) || 0;
  const code = String(currencyCode || "USD").trim().toUpperCase();
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(val);
  } catch {
    return `${val.toFixed(2)} ${code}`;
  }
}

/**
 * Converts a shop-currency amount to USD for threshold comparison.
 * Cached for 12 hours with safe fallback rates so webhooks never fail.
 */
export async function convertShopMoneyToUsd(amount, currencyCode) {
  const numericAmount = Number(amount) || 0;
  const code = String(currencyCode || "USD").trim().toUpperCase();
  if (numericAmount <= 0 || code === "USD") {
    return round2(numericAmount);
  }

  const ratePerUsd = await getUsdToCurrencyRate(code);
  if (!ratePerUsd || ratePerUsd <= 0) {
    return round2(numericAmount);
  }

  return round2(numericAmount / ratePerUsd);
}

/**
 * Builds localized display strings in the store's currency (e.g. INR, EUR, USD)
 * while keeping underlying USD thresholds and Shopify Billing API amounts exact.
 */
export async function buildBillingDisplay(admin, billing) {
  const { currencyCode: shopCurrency } = await getShopCurrencyCode(admin);
  const rate = await getUsdToCurrencyRate(shopCurrency);
  const revUsd = Number(billing?.cycleRevenueUsd || 0);
  const chargedUsd = Number(billing?.cycleChargedUsd || 0);

  let cycleRevenueShop = round2(revUsd * rate);
  if (billing?.shop && revUsd > 0) {
    try {
      const paidOrders = await db.attributedBillingOrder.findMany({
        where: {
          shop: billing.shop,
          status: "PAID",
          shopCurrency,
        },
        select: { netAmountShop: true, cycleEnd: true },
      });
      const currentCycleOrders = paidOrders.filter((o) => isOrderInCurrentCycle(o, billing));
      if (currentCycleOrders.length > 0) {
        cycleRevenueShop = round2(
          currentCycleOrders.reduce((sum, o) => sum + (Number(o.netAmountShop) || 0), 0)
        );
      }
    } catch {
      // Fallback to FX-converted value
    }
  }

  const freeLimitShop = round2(FREE_REVENUE_LIMIT_USD * rate);
  const maxCapShop = round2(MAX_CAPPED_AMOUNT_USD * rate);
  const cycleChargedShop = round2(chargedUsd * rate);

  const tiers = BILLING_TIERS.map((t) => ({
    ...t,
    feeShop: round2(t.feeUsd * rate),
    feeFormatted: t.feeUsd === 0 ? "Free" : formatCurrencyAmount(t.feeUsd * rate, shopCurrency),
    minShopFormatted: formatCurrencyAmount(t.minUsd * rate, shopCurrency),
    maxShopFormatted: Number.isFinite(t.maxUsd)
      ? formatCurrencyAmount(t.maxUsd * rate, shopCurrency)
      : null,
  }));

  return {
    shopCurrency,
    rate,
    cycleRevenueFormatted: formatCurrencyAmount(cycleRevenueShop, shopCurrency),
    freeLimitFormatted: formatCurrencyAmount(freeLimitShop, shopCurrency),
    cycleChargedFormatted: formatCurrencyAmount(cycleChargedShop, shopCurrency),
    maxCapFormatted: formatCurrencyAmount(maxCapShop, shopCurrency),
    starterFeeFormatted: formatCurrencyAmount(9.99 * rate, shopCurrency),
    growthFeeFormatted: formatCurrencyAmount(19.99 * rate, shopCurrency),
    proFeeFormatted: formatCurrencyAmount(29.99 * rate, shopCurrency),
    tiers,
  };
}

/**
 * Finds or initializes a ShopBilling record for the store.
 * Preserves existing cycle ledger on quick reinstall (before 48h shop/redact).
 */
export async function getOrInitShopBilling(shop) {
  const normalizedShop = normalizeShopDomain(shop);
  if (!normalizedShop) return null;

  const existing = await db.shopBilling.findFirst({
    where: { OR: getShopConditions(normalizedShop) },
  });

  const now = new Date();
  if (existing) {
    if (!existing.installed || existing.status === "UNINSTALLED") {
      const needsApproval = (existing.cycleRevenueUsd || 0) > FREE_REVENUE_LIMIT_USD;
      return db.shopBilling.update({
        where: { id: existing.id },
        data: {
          installed: true,
          lastInstalledAt: now,
          status: needsApproval ? "PENDING_APPROVAL" : "FREE_ACTIVE",
          billingPaused: needsApproval,
          currentPeriodStart: existing.currentPeriodStart || now,
          currentPeriodEnd: existing.currentPeriodEnd || addDays(now, 30),
        },
      });
    }
    return existing;
  }

  try {
    return await db.shopBilling.create({
      data: {
        shop: normalizedShop,
        status: "FREE_ACTIVE",
        cappedAmountUsd: MAX_CAPPED_AMOUNT_USD,
        currentTier: "FREE",
        cycleRevenueUsd: 0,
        cycleChargedUsd: 0,
        currentPeriodStart: now,
        currentPeriodEnd: addDays(now, 30),
        billingPaused: false,
        installed: true,
        lastInstalledAt: now,
      },
    });
  } catch (err) {
    // Handle parallel route loaders (app.jsx + child route) racing on first insert
    if (err?.code === "P2002") {
      return db.shopBilling.findFirst({
        where: { OR: getShopConditions(normalizedShop) },
      });
    }
    throw err;
  }
}

export async function getShopCurrencyCode(admin) {
  try {
    const res = await admin.graphql(`#graphql
      query GetShopBillingCurrency {
        shop {
          currencyCode
          plan {
            partnerDevelopment
          }
        }
      }
    `);
    const json = await res.json();
    return {
      currencyCode: json?.data?.shop?.currencyCode || "USD",
      partnerDevelopment: Boolean(json?.data?.shop?.plan?.partnerDevelopment),
    };
  } catch {
    return {
      currencyCode: "USD",
      partnerDevelopment: process.env.NODE_ENV !== "production",
    };
  }
}

async function isPartnerDevStore(admin) {
  const { partnerDevelopment } = await getShopCurrencyCode(admin);
  return partnerDevelopment;
}

/**
 * Creates a single Usage-Based Subscription ($0 upfront, $29.99/30-day cap, 0 trial days)
 * and returns Shopify's confirmationUrl for top-level redirect.
 */
export async function createUsageSubscription(admin, shop, returnUrl) {
  const billing = await getOrInitShopBilling(shop);
  const isTestStore = await isPartnerDevStore(admin);

  const terms =
    "Free up to $100/month in StackUp-attributed revenue. " +
    "Starter ($100.01-$1,000): $9.99/mo total; " +
    "Growth ($1,000.01-$5,000): $19.99/mo total; " +
    "Pro ($5,000.01+): $29.99/mo max cap per 30-day cycle.";

  const res = await admin.graphql(
    `#graphql
    mutation CreateStackUpUsageSubscription(
      $name: String!
      $lineItems: [AppSubscriptionLineItemInput!]!
      $returnUrl: URL!
      $test: Boolean
    ) {
      appSubscriptionCreate(
        name: $name
        lineItems: $lineItems
        returnUrl: $returnUrl
        test: $test
      ) {
        appSubscription {
          id
          status
          test
        }
        confirmationUrl
        userErrors {
          field
          message
        }
      }
    }`,
    {
      variables: {
        name: "StackUp Revenue-Based Plan",
        returnUrl,
        test: isTestStore,
        lineItems: [
          {
            plan: {
              appUsagePricingDetails: {
                cappedAmount: {
                  amount: MAX_CAPPED_AMOUNT_USD,
                  currencyCode: "USD",
                },
                terms,
              },
            },
          },
        ],
      },
    }
  );

  const json = await res.json();
  const payload = json?.data?.appSubscriptionCreate;
  const userErrors = payload?.userErrors || [];
  if (userErrors.length > 0 || !payload?.confirmationUrl) {
    const msg = userErrors.map((e) => e.message).join("; ") || "Failed to create Shopify usage subscription";
    throw new Error(msg);
  }

  if (billing) {
    await db.shopBilling.update({
      where: { id: billing.id },
      data: {
        subscriptionId: payload.appSubscription?.id || billing.subscriptionId,
        status: "PENDING_APPROVAL",
        test: Boolean(payload.appSubscription?.test ?? isTestStore),
      },
    });
  }

  return {
    confirmationUrl: payload.confirmationUrl,
    subscriptionId: payload.appSubscription?.id || null,
  };
}

/**
 * Queries Shopify's activeSubscriptions, syncs ShopBilling status & cycle dates,
 * resets cycle revenue on period rollover, and ensures any due tier delta is charged.
 */
export async function syncActiveSubscription(admin, shop) {
  let billing = await getOrInitShopBilling(shop);
  if (!billing) return null;

  const res = await admin.graphql(`#graphql
    query GetActiveStackUpSubscriptions {
      currentAppInstallation {
        activeSubscriptions {
          id
          name
          status
          currentPeriodEnd
          createdAt
          test
          lineItems {
            id
            plan {
              pricingDetails {
                __typename
                ... on AppUsagePricing {
                  cappedAmount {
                    amount
                    currencyCode
                  }
                  balanceUsed {
                    amount
                    currencyCode
                  }
                }
              }
            }
          }
        }
      }
    }
  `);

  const json = await res.json();
  const activeSubs = json?.data?.currentAppInstallation?.activeSubscriptions || [];
  const activeUsageSub = activeSubs.find((sub) =>
    (sub?.lineItems || []).some((li) => li?.plan?.pricingDetails?.__typename === "AppUsagePricing")
  );

  if (!activeUsageSub) {
    const now = new Date();
    if (billing.currentPeriodEnd && now >= new Date(billing.currentPeriodEnd)) {
      billing = await db.shopBilling.update({
        where: { id: billing.id },
        data: {
          cycleRevenueUsd: 0,
          cycleChargedUsd: 0,
          currentTier: "FREE",
          currentPeriodStart: now,
          currentPeriodEnd: addDays(now, 30),
          billingPaused: billing.status === "CANCELLED" || billing.status === "FROZEN",
        },
      });
    }
    return billing;
  }

  const usageLine = activeUsageSub.lineItems.find(
    (li) => li?.plan?.pricingDetails?.__typename === "AppUsagePricing"
  );
  const pricing = usageLine?.plan?.pricingDetails || {};
  const now = new Date();
  let shopifyPeriodEnd = activeUsageSub.currentPeriodEnd
    ? new Date(activeUsageSub.currentPeriodEnd)
    : billing.currentPeriodEnd || addDays(now, 30);

  // On dev/test stores, Shopify may leave currentPeriodEnd in the past since no real invoice runs
  if (activeUsageSub.test && shopifyPeriodEnd <= now) {
    while (shopifyPeriodEnd <= now) {
      shopifyPeriodEnd = addDays(shopifyPeriodEnd, 30);
    }
  }
  const shopifyBalanceUsed = round2(parseFloat(pricing?.balanceUsed?.amount) || 0);

  const prevPeriodEnd = billing.currentPeriodEnd ? new Date(billing.currentPeriodEnd) : null;
  const isSameSub = billing.subscriptionId === activeUsageSub.id;
  // Only roll over to a new cycle if this exact subscription was ALREADY active before
  // (never reset revenue on initial activation from FREE_ACTIVE / PENDING_APPROVAL)
  const wasAlreadyActive = billing.status === "ACTIVE" && isSameSub;
  const rolledOverByDate =
    wasAlreadyActive &&
    prevPeriodEnd &&
    shopifyPeriodEnd.getTime() > prevPeriodEnd.getTime() + 60 * 60 * 1000;
  const rolledOverByBalance =
    wasAlreadyActive &&
    shopifyBalanceUsed === 0 &&
    (billing.cycleChargedUsd || 0) > 0 &&
    prevPeriodEnd &&
    new Date() >= prevPeriodEnd;

  const nextRevenueUsd = rolledOverByDate || rolledOverByBalance ? 0 : billing.cycleRevenueUsd;
  const nextChargedUsd =
    rolledOverByDate || rolledOverByBalance
      ? 0
      : isSameSub
        ? Math.max(billing.cycleChargedUsd || 0, shopifyBalanceUsed)
        : billing.cycleChargedUsd || 0;

  const updated = await db.shopBilling.update({
    where: { id: billing.id },
    data: {
      subscriptionId: activeUsageSub.id,
      usageLineItemId: usageLine?.id || null,
      status: "ACTIVE",
      billingPaused: false,
      test: Boolean(activeUsageSub.test),
      cappedAmountUsd: parseFloat(pricing?.cappedAmount?.amount) || MAX_CAPPED_AMOUNT_USD,
      currentPeriodEnd: shopifyPeriodEnd,
      currentPeriodStart: addDays(shopifyPeriodEnd, -30),
      cycleRevenueUsd: nextRevenueUsd,
      cycleChargedUsd: nextChargedUsd,
      currentTier: getEffectiveTier(nextRevenueUsd, nextChargedUsd).key,
    },
  });

  await syncAppStatusMetafield(admin);
  await ensureUsageChargesUpToDate(admin, updated.shop);

  return db.shopBilling.findUnique({ where: { id: updated.id } });
}

/**
 * Cancels the active Shopify subscription via appSubscriptionCancel,
 * marks ShopBilling CANCELLED, and pauses storefront functions/widgets
 * without deleting any offers or product/collection metafields.
 */
export async function cancelUsageSubscription(admin, shop) {
  const billing = await getOrInitShopBilling(shop);
  if (!billing) return null;

  if (billing.subscriptionId && billing.status === "ACTIVE") {
    const res = await admin.graphql(
      `#graphql
      mutation CancelStackUpSubscription($id: ID!) {
        appSubscriptionCancel(id: $id) {
          appSubscription {
            id
            status
          }
          userErrors {
            field
            message
          }
        }
      }`,
      { variables: { id: billing.subscriptionId } }
    );
    const json = await res.json();
    const errs = json?.data?.appSubscriptionCancel?.userErrors || [];
    if (errs.length > 0) {
      throw new Error(errs.map((e) => e.message).join("; "));
    }
  }

  const updated = await db.shopBilling.update({
    where: { id: billing.id },
    data: {
      status: "CANCELLED",
      billingPaused: true,
      subscriptionId: null,
      usageLineItemId: null,
    },
  });

  await forceAppStatusMetafield(admin, false);
  return updated;
}

/**
 * Submits an incremental usage charge via appUsageRecordCreate when
 * the store's active tier fee exceeds cycleChargedUsd.
 * Idempotent per (shop, subscriptionId, cycleEnd, tier).
 */
export async function ensureUsageChargesUpToDate(admin, shop) {
  const billing = await db.shopBilling.findFirst({
    where: { OR: getShopConditions(shop) },
  });
  if (!billing || billing.status !== "ACTIVE" || !billing.usageLineItemId) {
    return billing;
  }

  const tier = getEffectiveTier(billing.cycleRevenueUsd, billing.cycleChargedUsd);
  const delta = round2(tier.feeUsd - (billing.cycleChargedUsd || 0));

  if (delta <= 0) {
    if (billing.currentTier !== tier.key) {
      return db.shopBilling.update({
        where: { id: billing.id },
        data: { currentTier: tier.key },
      });
    }
    return billing;
  }

  const cycleEndIso = (billing.currentPeriodEnd || new Date()).toISOString().slice(0, 10);
  const idempotencyKey = `${billing.shop}:${billing.subscriptionId || "sub"}:${cycleEndIso}:${tier.key}`;

  const existingCharge = await db.billingUsageCharge.findUnique({
    where: { idempotencyKey },
  });
  if (existingCharge?.status === "SUCCEEDED") {
    return db.shopBilling.update({
      where: { id: billing.id },
      data: {
        cycleChargedUsd: Math.max(billing.cycleChargedUsd || 0, tier.feeUsd),
        currentTier: tier.key,
      },
    });
  }

  let chargeRow = existingCharge;
  if (!chargeRow) {
    try {
      chargeRow = await db.billingUsageCharge.create({
        data: {
          shop: billing.shop,
          cycleEnd: billing.currentPeriodEnd || addDays(new Date(), 30),
          tier: tier.key,
          targetTotalUsd: tier.feeUsd,
          deltaAmountUsd: delta,
          idempotencyKey,
          status: "PENDING",
        },
      });
    } catch (err) {
      if (err?.code === "P2002") {
        const concurrent = await db.billingUsageCharge.findUnique({ where: { idempotencyKey } });
        if (concurrent?.status === "SUCCEEDED") {
          return db.shopBilling.update({
            where: { id: billing.id },
            data: {
              cycleChargedUsd: Math.max(billing.cycleChargedUsd || 0, tier.feeUsd),
              currentTier: tier.key,
            },
          });
        }
        return billing;
      }
      throw err;
    }
  }

  try {
    const description = `StackUp ${tier.name} Tier (Attributed bundle revenue: $${round2(billing.cycleRevenueUsd)} -> $${tier.feeUsd}/mo total)`;
    const res = await admin.graphql(
      `#graphql
      mutation RecordStackUpUsageCharge(
        $subscriptionLineItemId: ID!
        $price: MoneyInput!
        $description: String!
        $idempotencyKey: String!
      ) {
        appUsageRecordCreate(
          subscriptionLineItemId: $subscriptionLineItemId
          price: $price
          description: $description
          idempotencyKey: $idempotencyKey
        ) {
          appUsageRecord {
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
          subscriptionLineItemId: billing.usageLineItemId,
          price: { amount: delta, currencyCode: "USD" },
          description,
          idempotencyKey,
        },
      }
    );

    const json = await res.json();
    const result = json?.data?.appUsageRecordCreate;
    const errs = result?.userErrors || [];
    if (errs.length > 0) {
      const errMsg = errs.map((e) => e.message).join("; ");
      const isCapErr = errMsg.toLowerCase().includes("cap") || errMsg.toLowerCase().includes("balance");
      await db.billingUsageCharge.update({
        where: { id: chargeRow.id },
        data: { status: isCapErr ? "FAILED_CAP_REACHED" : "FAILED", errorMessage: errMsg },
      });
      return billing;
    }

    await db.billingUsageCharge.update({
      where: { id: chargeRow.id },
      data: {
        status: "SUCCEEDED",
        shopifyUsageRecordId: result?.appUsageRecord?.id || null,
        errorMessage: null,
      },
    });

    return db.shopBilling.update({
      where: { id: billing.id },
      data: {
        cycleChargedUsd: tier.feeUsd,
        currentTier: tier.key,
      },
    });
  } catch (err) {
    await db.billingUsageCharge.update({
      where: { id: chargeRow.id },
      data: { status: "FAILED", errorMessage: err?.message || String(err) },
    });
    return billing;
  }
}

/**
 * Records an attributed order for billing.
 * - Unpaid COD orders are saved as PENDING_COD (do not affect cycleRevenueUsd).
 * - Paid Card or newly-Paid COD orders increment cycleRevenueUsd exactly once.
 * - If on FREE_ACTIVE and revenue crosses $100, pauses storefront widgets/discounts.
 * - If ACTIVE, submits incremental usage charge to Shopify.
 */
export async function recordOrderForBilling(admin, shop, { orderId, netShopAmount, shopCurrency, isPaid }) {
  let billing = await getOrInitShopBilling(shop);
  if (!billing) return null;

  const now = new Date();
  if (billing.currentPeriodEnd && now >= new Date(billing.currentPeriodEnd)) {
    if (billing.status === "ACTIVE" && admin) {
      billing = (await syncActiveSubscription(admin, billing.shop)) || billing;
    } else {
      billing = await db.shopBilling.update({
        where: { id: billing.id },
        data: {
          cycleRevenueUsd: 0,
          cycleChargedUsd: 0,
          currentTier: "FREE",
          currentPeriodStart: now,
          currentPeriodEnd: addDays(now, 30),
          billingPaused: billing.status === "CANCELLED" || billing.status === "FROZEN",
        },
      });
    }
  }

  const netUsd = await convertShopMoneyToUsd(netShopAmount, shopCurrency);
  const orderIdStr = String(orderId);

  if (!isPaid) {
    try {
      await db.attributedBillingOrder.create({
        data: {
          shop: billing.shop,
          orderId: orderIdStr,
          shopCurrency: String(shopCurrency || "USD"),
          netAmountShop: round2(netShopAmount),
          netAmountUsd: netUsd,
          status: "PENDING_COD",
          cycleEnd: billing.currentPeriodEnd,
        },
      });
    } catch (err) {
      if (err?.code !== "P2002") throw err;
    }
    return billing;
  }

  let updatedBilling = null;
  try {
    updatedBilling = await db.$transaction(async (tx) => {
      const existingOrder = await tx.attributedBillingOrder.findUnique({
        where: { shop_orderId: { shop: billing.shop, orderId: orderIdStr } },
      });

      if (!existingOrder) {
        await tx.attributedBillingOrder.create({
          data: {
            shop: billing.shop,
            orderId: orderIdStr,
            shopCurrency: String(shopCurrency || "USD"),
            netAmountShop: round2(netShopAmount),
            netAmountUsd: netUsd,
            status: "PAID",
            cycleEnd: billing.currentPeriodEnd,
          },
        });
      } else if (existingOrder.status === "PENDING_COD") {
        await tx.attributedBillingOrder.update({
          where: { id: existingOrder.id },
          data: {
            status: "PAID",
            netAmountShop: round2(netShopAmount),
            netAmountUsd: netUsd,
            cycleEnd: billing.currentPeriodEnd,
          },
        });
      } else {
        return null;
      }

      const incResult = await tx.shopBilling.update({
        where: { id: billing.id },
        data: { cycleRevenueUsd: { increment: netUsd } },
      });

      const roundedRev = round2(incResult.cycleRevenueUsd);
      const nextTier = getEffectiveTier(roundedRev, incResult.cycleChargedUsd);
      const shouldPauseNow = incResult.status !== "ACTIVE" && roundedRev > FREE_REVENUE_LIMIT_USD;

      return tx.shopBilling.update({
        where: { id: billing.id },
        data: {
          cycleRevenueUsd: roundedRev,
          currentTier: nextTier.key,
          billingPaused: incResult.billingPaused || shouldPauseNow,
        },
      });
    });
  } catch (err) {
    // Concurrent orders/create + orders/paid for the same orderId: safe no-op on loser
    if (err?.code === "P2002") {
      return db.shopBilling.findUnique({ where: { id: billing.id } });
    }
    throw err;
  }

  if (!updatedBilling) {
    return billing;
  }

  billing = updatedBilling;
  const shouldPause = billing.status !== "ACTIVE" && billing.billingPaused;

  if (shouldPause && admin) {
    await forceAppStatusMetafield(admin, false);
  } else if (billing.status === "ACTIVE" && admin) {
    billing = await ensureUsageChargesUpToDate(admin, billing.shop);
  }

  return billing;
}

/**
 * Reverses billing revenue for cancelled orders or refunds within the current cycle.
 * Idempotent via order status / BillingRefundLog.
 * Returns { billing, applied: boolean } so callers know whether to also reverse analytics.
 */
export async function reverseBillingRevenue(admin, shop, { orderId, refundId = null, refundShopAmount = 0, isFullCancel = false }) {
  const billing = await db.shopBilling.findFirst({
    where: { OR: getShopConditions(shop) },
  });
  if (!billing) return { billing: null, applied: true };

  const orderRow = await db.attributedBillingOrder.findUnique({
    where: { shop_orderId: { shop: billing.shop, orderId: String(orderId) } },
  });

  if (isFullCancel) {
    if (!orderRow) return { billing, applied: true };
    if (orderRow.status === "CANCELLED") return { billing, applied: false };

    const wasPaidInCurrentCycle =
      orderRow.status === "PAID" && isOrderInCurrentCycle(orderRow, billing);

    const remainingOrderUsd = Math.max(0, round2((orderRow.netAmountUsd || 0) - (orderRow.refundedUsd || 0)));

    await db.attributedBillingOrder.update({
      where: { id: orderRow.id },
      data: { status: "CANCELLED" },
    });

    if (!wasPaidInCurrentCycle || remainingOrderUsd <= 0) {
      return { billing, applied: true };
    }

    const updated = await decrementCycleRevenueAndMaybeUnpause(admin, billing, remainingOrderUsd);
    return { billing: updated, applied: true };
  }

  // Partial / post-delivery refund
  if (!refundId) return { billing, applied: false };
  try {
    await db.billingRefundLog.create({
      data: {
        shop: billing.shop,
        orderId: String(orderId),
        refundId: String(refundId),
        amountUsd: 0,
        amountShop: round2(refundShopAmount),
      },
    });
  } catch (err) {
    if (err?.code === "P2002") {
      return { billing, applied: false };
    }
    throw err;
  }

  if (!orderRow) {
    return { billing, applied: true };
  }

  const refundUsdRaw = await convertShopMoneyToUsd(refundShopAmount, orderRow.shopCurrency);
  const maxRefundableUsd = Math.max(0, round2((orderRow.netAmountUsd || 0) - (orderRow.refundedUsd || 0)));
  const effectiveRefundUsd = Math.min(refundUsdRaw, maxRefundableUsd);

  await db.billingRefundLog.update({
    where: { shop_refundId: { shop: billing.shop, refundId: String(refundId) } },
    data: { amountUsd: effectiveRefundUsd },
  });

  await db.attributedBillingOrder.update({
    where: { id: orderRow.id },
    data: { refundedUsd: round2((orderRow.refundedUsd || 0) + effectiveRefundUsd) },
  });

  const paidInCurrentCycle =
    orderRow.status === "PAID" && isOrderInCurrentCycle(orderRow, billing);

  if (!paidInCurrentCycle || effectiveRefundUsd <= 0) {
    return { billing, applied: true };
  }

  const updated = await decrementCycleRevenueAndMaybeUnpause(admin, billing, effectiveRefundUsd);
  return { billing: updated, applied: true };
}

