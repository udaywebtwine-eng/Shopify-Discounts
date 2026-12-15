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
        <s-link href="/app/offers">All Discounts</s-link>
        <s-link href="/app/customize">Customization</s-link>
        <s-link href="/app/pricing">Pricing</s-link>
        <s-link href="/app/settings">Settings</s-link>
      </s-app-nav>

      {showUpgradePopup && (
        <>
          <s-page padding="base">
            <s-banner tone="critical" heading="Plan upgrade required — StackUp widgets & discounts paused">

              <s-text>
                {billing?.status === "CANCELLED"
                  ? "Your StackUp plan is cancelled. Reactivate automatic usage billing to turn your bundles back on."
                  : `Your attributed bundle revenue (${billingDisplay?.cycleRevenueFormatted || `$${Number(billing?.cycleRevenueUsd || 0).toFixed(2)}`}) crossed the ${billingDisplay?.freeLimitFormatted || "$100"} free limit. Approve automatic usage billing (${billingDisplay?.starterFeeFormatted || "$9.99"} / ${billingDisplay?.growthFeeFormatted || "$19.99"} / ${billingDisplay?.maxCapFormatted || "$29.99"} max cap) once to re-enable everything.`}
              </s-text>

              <s-button slot="secondary-actions" onClick={handleApproveNow} loading={fetcher.state !== "idle" ? true : undefined}>
                Approve Automatic Billing
              </s-button>
              <s-button slot="secondary-actions" href="/app/pricing">
                View Pricing Details
              </s-button>


            </s-banner>
          </s-page>

          <s-modal heading="Upgrade Required to Continue Using StackUp" open>
            <s-stack gap="base">
              <s-text>
                {billing?.status === "CANCELLED"
                  ? "Your StackUp subscription is currently inactive, so storefront widgets and checkout discounts are paused. Reactivate automatic usage billing to resume."
                  : `Congratulations! StackUp has generated ${billingDisplay?.cycleRevenueFormatted || `$${Number(billing?.cycleRevenueUsd || 0).toFixed(2)}`} in bundle revenue this cycle (exceeding the ${billingDisplay?.freeLimitFormatted || "$100"} free limit). Approve automatic usage billing once (${billingDisplay?.starterFeeFormatted || "$9.99"} up to Starter, ${billingDisplay?.growthFeeFormatted || "$19.99"} up to Growth, ${billingDisplay?.maxCapFormatted || "$29.99"} max cap) to immediately re-enable all bundles and discounts.`}
              </s-text>
              <s-stack direction="inline" gap="small" justifyContent="end">
                <s-button variant="secondary" href="/app/pricing">
                  View Tiers
                </s-button>
                <s-button variant="primary" onClick={handleApproveNow} loading={fetcher.state !== "idle" ? true : undefined}>
                  Approve Automatic Billing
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
