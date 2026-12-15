import { authenticate } from "../shopify.server";
import { enqueueProductDelete } from "../utils/catalogSync.server";

export const action = async ({ request }) => {
  const { shop, payload } = await authenticate.webhook(request);
  console.log(`[Webhook] Received PRODUCTS.DELETE for ${typeof shop !== "undefined" ? shop : session?.shop || "unknown"}`);

  if (shop && payload?.id) {
    enqueueProductDelete(shop, payload.id);
  }

  return new Response(null, { status: 200 });
};

