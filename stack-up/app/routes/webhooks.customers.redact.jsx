import { authenticate } from "../shopify.server";

/**
 * Customers Redact Webhook Handler (GDPR / Privacy Compliance)
 * Triggered when a customer requests erasure of their personal data from a store.
 * Since StackUp does not store any customer personal data (PII) or email addresses,
 * there are no customer records to delete. We log the request and return HTTP 200 OK.
 */
export const action = async ({ request }) => {
  const { shop, topic } = await authenticate.webhook(request);

  console.log(`[Compliance] Received ${topic} webhook for shop: ${shop}`);

  return new Response(null, { status: 200 });
};

