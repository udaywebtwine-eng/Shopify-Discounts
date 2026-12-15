import { authenticate } from "../shopify.server";

/**
 * Customers Redact Webhook Handler (GDPR / Privacy Compliance)
 * Triggered when a customer requests erasure of their personal data from a store.
 * Since StackUp does not store any customer personal data (PII) or email addresses,
 * there are no customer records to delete, so we return HTTP 200 OK.
 */
export const action = async ({ request }) => {
  const { shop } = await authenticate.webhook(request);
  console.log(`[Webhook] Received CUSTOMERS.REDACT for ${shop}`);

  return new Response(null, { status: 200 });
};

