import { authenticate } from "../shopify.server";
import { deleteAppDataOnUninstall } from "../utils/shopCleanup.server";

export const action = async ({ request }) => {
  const triggeredAtHeader = request.headers.get("X-Shopify-Triggered-At");
  const { shop, topic } = await authenticate.webhook(request);
  console.log(`[Uninstall] Webhook received: topic=${topic}, shop=${shop}`);

  // Remove operational store data (OrderUsage, OfferAnalyticsDaily, Offer, Session)
  // while preserving ShopBilling cycle state until shop/redact (48h)
  if (shop) {
    try {
      console.log(`[Uninstall] Starting data cleanup for ${shop}...`);
      const result = await deleteAppDataOnUninstall(shop, {
        webhookTriggeredAt: triggeredAtHeader,
      });
      console.log(`[Uninstall] Cleanup completed for ${shop}:`, result);
    } catch (err) {
      console.error(`[Uninstall] Failed to clean up data for ${shop}:`, err);
      return new Response("Cleanup failed", { status: 500 });
    }
  } else {
    console.warn("[Uninstall] Webhook received without shop domain");
  }

  return new Response(null, { status: 200 });
};
