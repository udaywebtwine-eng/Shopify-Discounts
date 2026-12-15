import { authenticate } from "../shopify.server";
import { enqueueProductVariantSync } from "../utils/catalogSync.server";

export const action = async ({ request }) => {
  const { shop, payload } = await authenticate.webhook(request);
  console.log(`[Webhook] Received PRODUCTS.UPDATE for ${typeof shop !== "undefined" ? shop : session?.shop || "unknown"}`);

  if (shop && payload?.id) {
    enqueueProductVariantSync(shop, payload);
  }

  return new Response(null, { status: 200 });
};

