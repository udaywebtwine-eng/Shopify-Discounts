import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }) => {
  const { shop, session, topic } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  // Delete all sessions for this shop upon uninstall even if session object is null/revoked
  if (shop) {
    await db.session.deleteMany({ where: { shop } });
  }

  return new Response();
};
