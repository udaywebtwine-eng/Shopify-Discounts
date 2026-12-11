import { authenticate } from "../shopify.server";
import { enqueueCollectionSync } from "../utils/catalogSync.server";

export const action = async ({ request }) => {
  const { shop, payload } = await authenticate.webhook(request);
  console.log(`[Webhook] Received COLLECTIONS.DELETE for ${typeof shop !== "undefined" ? shop : session?.shop || "unknown"}`);

  if (shop && payload?.id) {
    enqueueCollectionSync(shop, payload.id, true);
  }

  return new Response(null, { status: 200 });
};

