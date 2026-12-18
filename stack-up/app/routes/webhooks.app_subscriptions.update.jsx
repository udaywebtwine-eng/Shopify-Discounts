import { authenticate, unauthenticated } from "../shopify.server";
import db from "../db.server";
import { getShopConditions, getOrInitShopBilling, syncActiveSubscription } from "../utils/billing.server";
import { forceAppStatusMetafield } from "../utils/appStatus.server";

/**
 * Syncs ShopBilling when Shopify updates a subscription status
 * (ACTIVE, CANCELLED, FROZEN, EXPIRED, DECLINED).
 */
export const action = async ({ request }) => {
  let payload, shop;
  try {
    const auth = await authenticate.webhook(request);
    payload = auth.payload;
    shop = auth.shop;
  } catch (authErr) {
    console.error("[Webhook: app_subscriptions/update] Authenticate failed:", authErr);
    return new Response(null, { status: 200 });
  }

  if (!shop || !payload?.app_subscription) {
    return new Response(null, { status: 200 });
  }

  const sub = payload.app_subscription;
  const subGid = sub.admin_graphql_api_id || null;
  const newStatus = String(sub.status || "").toUpperCase();

  try {
    const billing = await getOrInitShopBilling(shop);
    if (!billing) return new Response(null, { status: 200 });

    let admin = null;
    try {
      const ctx = await unauthenticated.admin(shop);
      admin = ctx?.admin || null;
    } catch (adminErr) {
      console.warn("[Webhook: app_subscriptions/update] Could not load admin client:", adminErr?.message || adminErr);
    }

    if (newStatus === "ACTIVE") {
      if (admin) {
        await syncActiveSubscription(admin, shop);
      } else {
        await db.shopBilling.updateMany({
          where: { OR: getShopConditions(shop) },
          data: { status: "ACTIVE", billingPaused: false, ...(subGid ? { subscriptionId: subGid } : {}) },
        });
      }
    } else if (["CANCELLED", "FROZEN", "EXPIRED", "DECLINED"].includes(newStatus)) {
      await db.shopBilling.updateMany({
        where: { OR: getShopConditions(shop) },
        data: {
          status: newStatus,
          billingPaused: true,
          ...(newStatus !== "FROZEN" ? { subscriptionId: null, usageLineItemId: null } : {}),
        },
      });
      if (admin) {
        await forceAppStatusMetafield(admin, false);
      }
    }
  } catch (err) {
    console.error("[Webhook: app_subscriptions/update] Error:", err);
    return new Response("Internal error", { status: 500 });
  }

  return new Response(null, { status: 200 });
};

