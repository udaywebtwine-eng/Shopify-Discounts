import { authenticate } from "../shopify.server";
import { deleteAllShopData } from "../utils/shopCleanup.server";

/**
 * Shop Redact Webhook Handler (GDPR / Privacy Compliance)
 * Triggered 48 hours after a merchant uninstalls the app.
 * Shopify instructs apps to erase any remaining store data.
 */
export const action = async ({ request }) => {
  const { shop } = await authenticate.webhook(request);
  console.log(`[Webhook] Received SHOP.REDACT for ${typeof shop !== "undefined" ? shop : session?.shop || "unknown"}`);

  if (shop) {
    try {
      await deleteAllShopData(shop);
    } catch (err) {
      console.warn(`[Compliance] Error cleaning up store data for ${shop}:`, err);
      return new Response("Cleanup failed", { status: 500 });
    }
  }

  return new Response(null, { status: 200 });
};

