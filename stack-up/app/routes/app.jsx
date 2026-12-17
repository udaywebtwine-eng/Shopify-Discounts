import { useEffect } from "react";
import { Outlet, useLoaderData, useRouteError, useLocation, useFetcher, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { getOrInitShopBilling, syncActiveSubscription, buildBillingDisplay } from "../utils/billing.server";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);

  let billing = null;
  let billingDisplay = null;
  try {
    billing = await getOrInitShopBilling(session.shop);
    if (billing?.status === "PENDING_APPROVAL") {
      billing = (await syncActiveSubscription(admin, session.shop)) || billing;
    }
    if (billing?.billingPaused) {
      billingDisplay = await buildBillingDisplay(admin, billing);
    }
  } catch (err) {
    console.warn("[App] Billing status check warning:", err?.message || err);
  }

  return {
    // eslint-disable-next-line no-undef
    apiKey: process.env.SHOPIFY_API_KEY || "",
    billing,
    billingDisplay,
  };
};

export default function App() {
  const { apiKey, billing, billingDisplay } = useLoaderData();
  const location = useLocation();
  const fetcher = useFetcher();
  const navigation = useNavigation();
  const shopify = useAppBridge();

  useEffect(() => {
    try {
      shopify.loading(navigation.state !== "idle");
    } catch {
      // ignore outside embedded bridge
    }
  }, [navigation.state, shopify]);

  const isOnPricingPage = location.pathname.startsWith("/app/pricing");
  const showUpgradePopup = Boolean(billing?.billingPaused) && !isOnPricingPage;

  useEffect(() => {
    if (fetcher.data?.confirmationUrl) {
      window.open(fetcher.data.confirmationUrl, "_top");
    }
  }, [fetcher.data]);

  const handleApproveNow = () => {
    const fd = new FormData();
    fd.append("intent", "subscribe");
    fetcher.submit(fd, { method: "post", action: "/app/pricing" });
  };

  return (
    <AppProvider embedded apiKey={apiKey}>
      <s-app-nav>
        <s-link href="/app" rel="home">Home</s-link>
        <s-link href="/app/analytics">Analytics</s-link>
        <s-link href="/app/offers">Offers</s-link>
        <s-link href="/app/customize">Customization</s-link>
        <s-link href="/app/pricing">Pricing</s-link>
        <s-link href="/app/settings">Settings</s-link>
      </s-app-nav>

      {showUpgradePopup && (
        <>
          <s-page padding="base">
            <s-banner tone="critical" heading="Free limit reached — offers paused">

              <s-text>
                {billing?.status === "CANCELLED"
                  ? "Your StackUp plan is cancelled. Approve billing to turn your offers back on."
                  : `Your offer sales (${billingDisplay?.cycleRevenueFormatted || `$${Number(billing?.cycleRevenueUsd || 0).toFixed(2)}`}) passed the ${billingDisplay?.freeLimitFormatted || "$100"} free limit. Approve billing (${billingDisplay?.starterFeeFormatted || "$9.99"} / ${billingDisplay?.growthFeeFormatted || "$19.99"} / ${billingDisplay?.maxCapFormatted || "$29.99"} max cap) once to turn your offers back on.`}
              </s-text>

              <s-button slot="secondary-actions" onClick={handleApproveNow} loading={fetcher.state !== "idle" ? true : undefined}>
                Approve billing
              </s-button>
              <s-button slot="secondary-actions" href="/app/pricing">
                View plans
              </s-button>


            </s-banner>
          </s-page>

          <s-modal heading="Approve billing to keep offers running" open>
            <s-stack gap="base">
              <s-text>
                {billing?.status === "CANCELLED"
                  ? "Your StackUp plan is currently paused, so storefront offers and checkout discounts are off. Approve billing to turn them back on."
                  : `Congrats! StackUp brought in ${billingDisplay?.cycleRevenueFormatted || `$${Number(billing?.cycleRevenueUsd || 0).toFixed(2)}`} in offer sales this cycle (past the ${billingDisplay?.freeLimitFormatted || "$100"} free limit). Approve billing once (${billingDisplay?.starterFeeFormatted || "$9.99"} for Starter, ${billingDisplay?.growthFeeFormatted || "$19.99"} for Growth, ${billingDisplay?.maxCapFormatted || "$29.99"} max cap) to turn all offers and discounts back on right away.`}
              </s-text>
              <s-stack direction="inline" gap="small" justifyContent="end">
                <s-button variant="secondary" href="/app/pricing">
                  View plans
                </s-button>
                <s-button variant="primary" onClick={handleApproveNow} loading={fetcher.state !== "idle" ? true : undefined}>
                  Approve billing
                </s-button>
              </s-stack>
            </s-stack>
          </s-modal>
        </>
      )}

      <Outlet />
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
