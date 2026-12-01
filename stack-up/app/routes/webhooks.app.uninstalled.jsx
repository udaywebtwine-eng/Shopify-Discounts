import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }) => {
  const { shop } = await authenticate.webhook(request);

  // Delete all sessions for this shop upon uninstall even if session object is null/revoked
  if (shop) {
    await db.session.deleteMany({ where: { shop } });
  }

  return new Response();
};
