import { authenticate } from "../shopify.server";
import { enqueueProductDelete } from "../utils/catalogSync.server";

export const action = async ({ request }) => {
  const { shop, payload } = await authenticate.webhook(request);

  if (shop && payload?.id) {
    enqueueProductDelete(shop, payload.id);
  }

  return new Response(null, { status: 200 });
};

