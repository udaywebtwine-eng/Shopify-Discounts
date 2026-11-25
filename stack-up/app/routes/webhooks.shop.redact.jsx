import { authenticate } from "../shopify.server";
import db from "../db.server";

/**
 * Shop Redact Webhook Handler (GDPR / Privacy Compliance)
 * Triggered 48 hours after a merchant uninstalls the app.
 * Shopify instructs apps to erase any remaining store data.
 */
export const action = async ({ request }) => {
  const { shop, topic } = await authenticate.webhook(request);

  console.log(`[Compliance] Received ${topic} webhook for shop: ${shop}`);

  if (shop) {
    try {
      await db.session.deleteMany({ where: { shop } });
    } catch (err) {
      console.warn(`[Compliance] Error cleaning up sessions for ${shop}:`, err);
    }
  }

  return new Response(null, { status: 200 });
};

