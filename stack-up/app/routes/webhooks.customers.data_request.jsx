import { authenticate } from "../shopify.server";

/**
 * Customers Data Request Webhook Handler (GDPR / Privacy Compliance)
 * Triggered when a customer requests their personal data from the merchant.
 * Since StackUp does not store any customer personal data (PII) or email addresses,
 * we acknowledge the request with HTTP 200 OK.
 */
export const action = async ({ request }) => {
  const { shop } = await authenticate.webhook(request);
  console.log(`[Webhook] Received CUSTOMERS.DATA_REQUEST for ${shop}`);

  return new Response(null, { status: 200 });
};

