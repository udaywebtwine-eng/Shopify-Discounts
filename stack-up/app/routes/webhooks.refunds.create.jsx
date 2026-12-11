import { authenticate, unauthenticated } from "../shopify.server";
import { recordRefundAnalytics } from "../utils/orders.server";
import { reverseBillingRevenue } from "../utils/billing.server";

/**
 * Handles post-delivery partial/full refunds (when orders/cancelled does not fire).
 * Subtracts refunded product subtotal (ex-tax, ex-shipping) from Analytics and cycleRevenueUsd.
 */
export const action = async ({ request }) => {
  let payload, shop;
  try {
    const auth = await authenticate.webhook(request);
    payload = auth.payload;
    shop = auth.shop;
  } catch (authErr) {
    console.error("[Webhook: refunds/create] Authenticate failed:", authErr);
    return new Response(null, { status: 200 });
  }

  if (!shop || !payload?.id || !payload?.order_id) {
    return new Response(null, { status: 200 });
  }

  const refundIdStr = String(payload.id);
  const orderIdStr = String(payload.order_id);

  let refundSubtotalShop = 0;
  if (Array.isArray(payload.refund_line_items)) {
    for (const rli of payload.refund_line_items) {
      refundSubtotalShop +=
        parseFloat(rli.subtotal_set?.shop_money?.amount) ||
        parseFloat(rli.subtotal) ||
        0;
    }
  }

  // Fallback to transaction amount if no refund_line_items (e.g. manual adjustment refund)
  if (refundSubtotalShop <= 0 && Array.isArray(payload.transactions)) {
    for (const tx of payload.transactions) {
      if (String(tx.kind || "").toLowerCase() === "refund" && String(tx.status || "").toLowerCase() === "success") {
        refundSubtotalShop += parseFloat(tx.amount) || 0;
      }
    }
  }

  if (refundSubtotalShop <= 0) {
    return new Response(null, { status: 200 });
  }

  try {
    let admin = null;
    try {
      const ctx = await unauthenticated.admin(shop);
      admin = ctx?.admin || null;
    } catch (adminErr) {
      console.warn("[Webhook: refunds/create] Could not load admin client:", adminErr?.message || adminErr);
    }

    const { applied } = await reverseBillingRevenue(admin, shop, {
      orderId: orderIdStr,
      refundId: refundIdStr,
      refundShopAmount: refundSubtotalShop,
      isFullCancel: false,
    });

    if (applied) {
      await recordRefundAnalytics(shop, orderIdStr, refundSubtotalShop);
    }
  } catch (err) {
    console.error("[Webhook: refunds/create] Error:", err);
  }

  return new Response(null, { status: 200 });
};

