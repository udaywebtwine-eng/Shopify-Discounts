import { authenticate, unauthenticated } from "../shopify.server";
import { reverseCancelledOrderAnalytics } from "../utils/orders.server";
import { reverseBillingRevenue } from "../utils/billing.server";

/**
 * Cancels unpaid (PENDING_COD) orders in Billing and Analytics.
 * Once an order is PAID, it stays locked in and is not reversed.
 */
export const action = async ({ request }) => {
  let payload, shop;
  try {
    const auth = await authenticate.webhook(request);
    payload = auth.payload;
    shop = auth.shop;
  } catch (authErr) {
    console.error("[Webhook: orders/cancelled] Authenticate failed:", authErr);
    return new Response(null, { status: 200 });
  }

  if (!shop || !payload?.id) {
    return new Response(null, { status: 200 });
  }

  const orderIdStr = String(payload.id);

  try {
    let admin = null;
    try {
      const ctx = await unauthenticated.admin(shop);
      admin = ctx?.admin || null;
    } catch (adminErr) {
      console.warn("[Webhook: orders/cancelled] Could not load admin client:", adminErr?.message || adminErr);
    }

    const { applied } = await reverseBillingRevenue(admin, shop, {
      orderId: orderIdStr,
    });

    if (applied) {
      await reverseCancelledOrderAnalytics(shop, orderIdStr);
    }
  } catch (err) {
    console.error("[Webhook: orders/cancelled] Error:", err);
    return new Response("Internal error", { status: 500 });
  }

  return new Response(null, { status: 200 });
};

