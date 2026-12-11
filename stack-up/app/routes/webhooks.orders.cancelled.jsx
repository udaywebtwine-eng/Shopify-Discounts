import { authenticate, unauthenticated } from "../shopify.server";
import { reverseCancelledOrderAnalytics } from "../utils/orders.server";
import { reverseBillingRevenue } from "../utils/billing.server";

/**
 * Reverses Analytics (OrderUsage + Offer totals) and subtracts current-cycle
 * billing revenue when an attributed order is cancelled.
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
    await reverseCancelledOrderAnalytics(shop, orderIdStr);

    let admin = null;
    try {
      const ctx = await unauthenticated.admin(shop);
      admin = ctx?.admin || null;
    } catch (adminErr) {
      console.warn("[Webhook: orders/cancelled] Could not load admin client:", adminErr?.message || adminErr);
    }

    await reverseBillingRevenue(admin, shop, {
      orderId: orderIdStr,
      isFullCancel: true,
    });
  } catch (err) {
    console.error("[Webhook: orders/cancelled] Error:", err);
  }

  return new Response(null, { status: 200 });
};

