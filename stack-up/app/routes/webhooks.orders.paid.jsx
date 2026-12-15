import { authenticate, unauthenticated } from "../shopify.server";
import db from "../db.server";
import { recordOrderForBilling, getShopConditions } from "../utils/billing.server";

/**
 * Fires when a pending/COD or manual payment order is marked as Paid.
 * Only counts the order if it was attributed to StackUp (in AttributedBillingOrder or OrderUsage)
 * and has not already been counted as PAID.
 */
export const action = async ({ request }) => {
  let payload, shop;
  try {
    const auth = await authenticate.webhook(request);
    payload = auth.payload;
    shop = auth.shop;
  } catch (authErr) {
    console.error("[Webhook: orders/paid] Authenticate failed:", authErr);
    return new Response(null, { status: 200 });
  }

  if (!shop || !payload?.id) {
    return new Response(null, { status: 200 });
  }

  const orderIdStr = String(payload.id);

  try {
    const [pendingBilling, orderUsage] = await Promise.all([
      db.attributedBillingOrder.findFirst({
        where: { AND: [{ OR: getShopConditions(shop) }, { orderId: orderIdStr }] },
      }),
      db.orderUsage.findFirst({
        where: { AND: [{ OR: getShopConditions(shop) }, { orderId: orderIdStr }] },
      }),
    ]);

    if (!pendingBilling && !orderUsage) {
      return new Response(null, { status: 200 });
    }

    const netSubtotal =
      pendingBilling?.netAmountShop !== undefined && pendingBilling?.netAmountShop !== null
        ? pendingBilling.netAmountShop
        : parseFloat(payload.current_subtotal_price_set?.shop_money?.amount) ||
          parseFloat(payload.subtotal_price_set?.shop_money?.amount) ||
          parseFloat(payload.current_subtotal_price) ||
          parseFloat(payload.subtotal_price) ||
          orderUsage?.totalPrice ||
          0;

    const shopCurrency =
      payload.subtotal_price_set?.shop_money?.currency_code ||
      payload.total_price_set?.shop_money?.currency_code ||
      payload.currency ||
      pendingBilling?.shopCurrency ||
      orderUsage?.currency ||
      "USD";

    let admin = null;
    try {
      const ctx = await unauthenticated.admin(shop);
      admin = ctx?.admin || null;
    } catch (adminErr) {
      console.warn("[Webhook: orders/paid] Could not load admin client:", adminErr?.message || adminErr);
    }

    await recordOrderForBilling(admin, shop, {
      orderId: orderIdStr,
      netShopAmount: netSubtotal,
      shopCurrency,
      isPaid: true,
    });
  } catch (err) {
    console.error("[Webhook: orders/paid] Error:", err);
    return new Response("Internal error", { status: 500 });
  }

  return new Response(null, { status: 200 });
};

