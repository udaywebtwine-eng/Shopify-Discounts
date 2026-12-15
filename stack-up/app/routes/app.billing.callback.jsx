import { redirect } from "react-router";
import { authenticate } from "../shopify.server";
import { syncActiveSubscription } from "../utils/billing.server";

/**
 * Handles the return redirect from Shopify's Billing Approval screen.
 * Queries activeSubscriptions directly via Admin GraphQL before activating access.
 */
export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const host = url.searchParams.get("host") || "";

  await syncActiveSubscription(admin, session.shop);

  const nextUrl = `/app/pricing?billing=active${host ? `&host=${encodeURIComponent(host)}` : ""}`;
  return redirect(nextUrl);
};

