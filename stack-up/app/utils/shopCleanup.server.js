import db from "../db.server.js";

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

const STACKUP_SHOP_METAFIELD_KEYS = [
  "paired_offers",
  "selected_offers",
  "volume_offers",
  "bogo_offers",
  "cart_goal_offers",
  "mix_match_offers",
  "product_discount_offers",
  "widget_settings",
  "selected_widget_settings",
  "volume_widget_settings",
  "bogo_widget_settings",
  "cart_goal_widget_settings",
  "mix_match_widget_settings",
  "product_discount_widget_settings",
  "stack_up_app_enabled",
];

const STACKUP_PRODUCT_METAFIELD_KEYS = [
  "paired_bundle",
  "selected_offers",
  "volume_tiers",
  "bogo_offer",
  "mix_match_offer",
  "product_discount",
];

function getShopVariants(shop) {
  const raw = String(shop || "").trim();
  if (!raw) return [];
  const bare = raw.replace(/\.myshopify\.com$/i, "");
  return Array.from(new Set([raw, bare, `${bare}.myshopify.com`].filter(Boolean)));
}

/**
 * On `app/uninstalled`, deletes operational store data (`OrderUsage`,
 * `OfferAnalyticsDaily`, `Offer`, `Session`) and clears active subscription
 * references on `ShopBilling` while retaining the 30-day cycle ledger until
 * `shop/redact` (48h) so quick reinstalls cannot bypass revenue thresholds.
 */
export async function deleteAppDataOnUninstall(shop, options = {}) {
  const shopNames = getShopVariants(shop);
  if (shopNames.length === 0) {
    return { deleted: false };
  }

  const rawTriggeredAt = options?.webhookTriggeredAt;
  const parsedTriggeredAt = rawTriggeredAt ? new Date(rawTriggeredAt) : null;
  const webhookTime =
    parsedTriggeredAt && !Number.isNaN(parsedTriggeredAt.getTime()) ? parsedTriggeredAt : null;

  const where = { shop: { in: shopNames } };
  return db.$transaction(async (tx) => {
    const billing = await tx.shopBilling.findFirst({
      where,
      select: { installed: true, lastInstalledAt: true },
    });

    if (
      billing &&
      billing.installed &&
      billing.lastInstalledAt &&
      webhookTime &&
      billing.lastInstalledAt > webhookTime
    ) {
      return {
        deleted: false,
        skipped: true,
        reason: "Shop reinstalled after uninstall webhook was triggered",
      };
    }

    const [orderUsages, analytics, offers, sessions, billingUpdate] = await Promise.all([
      tx.orderUsage.deleteMany({ where }),
      tx.offerAnalyticsDaily.deleteMany({ where }),
      tx.offer.deleteMany({ where }),
      tx.session.deleteMany({ where }),
      tx.shopBilling.updateMany({
        where,
        data: {
          installed: false,
          subscriptionId: null,
          usageLineItemId: null,
          status: "UNINSTALLED",
          lastUninstalledAt: webhookTime || new Date(),
        },
      }),
    ]);

    return {
      deleted: true,
      counts: {
        orderUsages: orderUsages.count,
        analytics: analytics.count,
        offers: offers.count,
        sessions: sessions.count,
        billingMarkedUninstalled: billingUpdate.count,
      },
    };
  });
}

/**
 * Deletes every database record belonging to a shop across all tables
 * (`shop/redact` compliance webhook). Aborts if the shop reinstalled
 * more recently than the last uninstall to prevent wiping active stores.
 */
export async function deleteAllShopData(shop) {
  const shopNames = getShopVariants(shop);
  if (shopNames.length === 0) {
    return { deleted: false };
  }

  const where = { shop: { in: shopNames } };

  return db.$transaction(async (tx) => {
    const billing = await tx.shopBilling.findFirst({
      where,
      select: { installed: true, lastInstalledAt: true, lastUninstalledAt: true },
    });

    if (
      billing &&
      billing.installed &&
      billing.lastInstalledAt &&
      billing.lastUninstalledAt &&
      billing.lastInstalledAt > billing.lastUninstalledAt
    ) {
      return { deleted: false, skipped: true, reason: "Shop reinstalled after uninstall" };
    }

    const [usageCharges, billingOrders, shopBillings, orderUsages, analytics, offers, sessions] =
      await Promise.all([
        tx.billingUsageCharge.deleteMany({ where }),
        tx.attributedBillingOrder.deleteMany({ where }),
        tx.shopBilling.deleteMany({ where }),
        tx.orderUsage.deleteMany({ where }),
        tx.offerAnalyticsDaily.deleteMany({ where }),
        tx.offer.deleteMany({ where }),
        tx.session.deleteMany({ where }),
      ]);

    return {
      deleted: true,
      counts: {
        usageCharges: usageCharges.count,
        billingOrders: billingOrders.count,
        shopBillings: shopBillings.count,
        orderUsages: orderUsages.count,
        analytics: analytics.count,
        offers: offers.count,
        sessions: sessions.count,
      },
    };
  });
}

/**
 * On fresh install/reinstall (when DB has 0 offers for the shop), clears any
 * leftover `stack_up.*` shop & product metafields from a previous install.
 */
export async function clearStaleShopMetafieldsOnFreshInstall(admin, shop) {
  const shopNames = getShopVariants(shop);
  if (!admin || shopNames.length === 0) return;

  const existingOffers = await db.offer.count({ where: { shop: { in: shopNames } } });
  if (existingOffers > 0) return;

  const shopRes = await admin.graphql(
    `#graphql
    query GetShopIdForCleanup {
      shop {
        id
      }
    }`
  );
  const shopJson = await parseGraphqlResponse(shopRes, "Failed to load shop ID for cleanup");
  const shopId = shopJson?.data?.shop?.id;
  if (!shopId) return;

  const shopMetafields = STACKUP_SHOP_METAFIELD_KEYS.map((key) => ({
    ownerId: shopId,
    namespace: "stack_up",
    key,
  }));

  const shopDelRes = await admin.graphql(
    `#graphql
    mutation ClearStaleStackUpShopMetafields($metafields: [MetafieldIdentifierInput!]!) {
      metafieldsDelete(metafields: $metafields) {
        deletedMetafields {
          key
        }
        userErrors {
          field
          message
        }
      }
    }`,
    { variables: { metafields: shopMetafields } }
  );
  const shopDelJson = await parseGraphqlResponse(shopDelRes, "Failed to clear stale shop metafields");
  const shopErrors = shopDelJson?.data?.metafieldsDelete?.userErrors || [];
  if (shopErrors.length > 0) {
    console.warn("[StackUp] Shop metafieldsDelete userErrors:", JSON.stringify(shopErrors));
  }

  // Also clear any leftover product-level stack_up.* shards from a prior install
  const toDelete = [];
  let hasNextPage = true;
  let cursor = null;

  while (hasNextPage) {
    const prodRes = await admin.graphql(
      `#graphql
      query ScanStaleProductShards($cursor: String) {
        products(first: 100, after: $cursor) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            id
            paired_bundle: metafield(namespace: "stack_up", key: "paired_bundle") { id }
            selected_offers: metafield(namespace: "stack_up", key: "selected_offers") { id }
            volume_tiers: metafield(namespace: "stack_up", key: "volume_tiers") { id }
            bogo_offer: metafield(namespace: "stack_up", key: "bogo_offer") { id }
            mix_match_offer: metafield(namespace: "stack_up", key: "mix_match_offer") { id }
            product_discount: metafield(namespace: "stack_up", key: "product_discount") { id }
          }
        }
      }`,
      { variables: { cursor } }
    );
    const prodJson = await parseGraphqlResponse(prodRes, "Failed to scan stale product metafields");
    const conn = prodJson?.data?.products;
    for (const node of conn?.nodes || []) {
      for (const key of STACKUP_PRODUCT_METAFIELD_KEYS) {
        if (node[key]?.id) {
          toDelete.push({ ownerId: node.id, namespace: "stack_up", key });
        }
      }
    }
    hasNextPage = Boolean(conn?.pageInfo?.hasNextPage);
    cursor = conn?.pageInfo?.endCursor || null;
  }

  for (let i = 0; i < toDelete.length; i += 25) {
    const batch = toDelete.slice(i, i + 25);
    const delRes = await admin.graphql(
      `#graphql
      mutation ClearStaleProductShards($metafields: [MetafieldIdentifierInput!]!) {
        metafieldsDelete(metafields: $metafields) {
          userErrors {
            field
            message
          }
        }
      }`,
      { variables: { metafields: batch } }
    );
    const delJson = await parseGraphqlResponse(delRes, "Failed to delete stale product metafields");
    const delErrors = delJson?.data?.metafieldsDelete?.userErrors || [];
    if (delErrors.length > 0) {
      console.warn("[StackUp] Product shard delete userErrors:", JSON.stringify(delErrors));
    }
  }
}
