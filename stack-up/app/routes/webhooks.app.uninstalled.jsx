import { authenticate } from "../shopify.server";
import { deleteAllShopData } from "../utils/shopCleanup.server";

export const action = async ({ request }) => {
  const { shop } = await authenticate.webhook(request);

  // Remove all store data (OrderUsage, OfferAnalyticsDaily, Offer, Session) on uninstall
  if (shop) {
    try {
      await deleteAllShopData(shop);
    } catch (err) {
      console.error(`[Uninstall] Failed to clean up data for ${shop}:`, err);
      return new Response("Cleanup failed", { status: 500 });
    }
  }

  return new Response(null, { status: 200 });
};
