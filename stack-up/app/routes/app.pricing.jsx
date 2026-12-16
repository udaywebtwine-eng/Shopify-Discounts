import { useEffect } from "react";
import { useLoaderData, useFetcher, useSearchParams } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  getOrInitShopBilling,
  syncActiveSubscription,
  createUsageSubscription,
  cancelUsageSubscription,
  buildBillingDisplay,
} from "../utils/billing.server";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;

  const isBillingReturn = new URL(request.url).searchParams.get("billing") === "active";
  let billing = await getOrInitShopBilling(shop);
  if (
    billing &&
    (isBillingReturn || billing.status === "ACTIVE" || billing.status === "PENDING_APPROVAL")
  ) {
    billing = (await syncActiveSubscription(admin, shop)) || billing;
  }
  const display = await buildBillingDisplay(admin, billing);

  const recentOrders = await prisma.attributedBillingOrder.findMany({
    where: { shop },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      orderId: true,
      shopCurrency: true,
      netAmountShop: true,
      netAmountUsd: true,
      status: true,
      createdAt: true,
    },
  });

  const codAgg = await prisma.attributedBillingOrder.aggregate({
    where: { shop, status: "PENDING_COD" },
    _sum: { netAmountUsd: true, netAmountShop: true },
  });
  const pendingCodUsd = Number(codAgg?._sum?.netAmountUsd || 0);
  const pendingCodShop = Number(codAgg?._sum?.netAmountShop || 0);
  let pendingCodFormatted = `$${pendingCodShop.toFixed(2)}`;
  try {
    pendingCodFormatted = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: display?.shopCurrency || "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(pendingCodShop);
  } catch {
    pendingCodFormatted = `${display?.shopCurrency || "USD"} ${pendingCodShop.toFixed(2)}`;
  }

  return {
    billing,
    display,
    shop,
    recentOrders,
    pendingCodUsd,
    pendingCodShop,
    pendingCodFormatted,
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");

  if (intent === "subscribe") {
    try {
      const url = new URL(request.url);
      const host = url.searchParams.get("host") || "";
      const shopHandle = session.shop.replace(".myshopify.com", "");
      // eslint-disable-next-line no-undef
      const appClientId = process.env.SHOPIFY_API_KEY;
      // eslint-disable-next-line no-undef
      const appUrl = process.env.SHOPIFY_APP_URL || `${url.protocol}//${url.host}`;
      const returnUrl = appClientId
        ? `https://admin.shopify.com/store/${shopHandle}/apps/${appClientId}/app/pricing?billing=active`
        : `${appUrl}/app/billing/callback?shop=${encodeURIComponent(session.shop)}${host ? `&host=${encodeURIComponent(host)}` : ""}`;

      const { confirmationUrl } = await createUsageSubscription(admin, session.shop, returnUrl);
      return { confirmationUrl };
    } catch (err) {
      return { error: err?.message || "Could not start Shopify billing approval." };
    }
  }

  if (intent === "cancel") {
    try {
      await cancelUsageSubscription(admin, session.shop);
      return { cancelled: true };
    } catch (err) {
      return { error: err?.message || "Could not cancel subscription." };
    }
  }

  return null;
};

function formatDate(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("en-US", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

export default function PricingPage() {
  const {
    billing,
    display,
    recentOrders = [],
    pendingCodUsd = 0,
    pendingCodFormatted = "",
  } = useLoaderData();
  const fetcher = useFetcher();
  const [searchParams] = useSearchParams();

  const isSubmitting = fetcher.state !== "idle";
  const actionData = fetcher.data;

  useEffect(() => {
    if (actionData?.confirmationUrl) {
      window.open(actionData.confirmationUrl, "_top");
    }
  }, [actionData]);

  const isActiveSub = billing?.status === "ACTIVE";
  const isPaused = Boolean(billing?.billingPaused);
  const currentTierKey = billing?.currentTier || "FREE";
  const billingSuccess = searchParams.get("billing") === "active";
  const tiers = display?.tiers || [];
  const shopCurrency = display?.shopCurrency || "USD";

  const handleApprove = () => {
    const fd = new FormData();
    fd.append("intent", "subscribe");
    fetcher.submit(fd, { method: "post" });
  };

  const handleConfirmCancel = () => {
    const fd = new FormData();
    fd.append("intent", "cancel");
    fetcher.submit(fd, { method: "post" });
  };

  return (
    <s-page heading="Pricing & Plan Usage">
      <s-stack gap="small">
        {billingSuccess && isActiveSub && (
          <s-banner tone="success" heading="Automatic usage billing is active">
            Your StackUp bundles and discounts are live. Future tier upgrades ({display?.starterFeeFormatted} / {display?.growthFeeFormatted} / {display?.maxCapFormatted} max cap) apply automatically based on your 30-day attributed revenue.
          </s-banner>
        )}

        {actionData?.error && (
          <s-banner tone="critical" heading="Billing action failed">
            {actionData.error}
          </s-banner>
        )}

        {isPaused && (
          <s-banner tone="critical" heading="Plan upgrade required — bundles paused">

            <s-text>
              {billing?.status === "CANCELLED"
                ? "Your usage subscription was cancelled, so storefront widgets and checkout discounts are paused. Reactivate your plan to resume without losing any offers."
                : `Your attributed bundle sales (${display?.cycleRevenueFormatted}) exceeded the ${display?.freeLimitFormatted} free limit. Approve automatic usage billing (${display?.starterFeeFormatted} / ${display?.growthFeeFormatted} / ${display?.maxCapFormatted} max cap) once to re-enable all bundles immediately.`}
            </s-text>

            <s-button slot="secondary-actions" onClick={handleApprove} loading={isSubmitting ? true : undefined}>
              Approve Automatic Billing ({display?.shopCurrency !== "USD" ? "0 due today" : "$0 due today"})
            </s-button>


          </s-banner>
        )}

        {/* Current Cycle Summary (KPI Strip matching /analytics) */}
        <s-section padding="base">
          <s-grid
            gridTemplateColumns="@container (inline-size <= 680px) 1fr, 1fr auto 1fr auto 1fr auto 1fr"
            gap="small"
            alignItems="center"
          >
            <s-box paddingBlock="small-400" paddingInline="small-100">
              <s-stack direction="inline" gap="base" alignItems="center">
                <s-box padding="small" background="subdued" borderRadius="base">
                  <s-icon type="star" />
                </s-box>
                <s-stack gap="small-500">
                  <s-heading>Current tier</s-heading>
                  <s-badge tone={isPaused ? "critical" : isActiveSub ? "success" : "info"}>
                    {currentTierKey} · {isPaused ? "PAUSED" : isActiveSub ? "ACTIVE" : "FREE"}
                  </s-badge>
                </s-stack>
              </s-stack>
            </s-box>

            <s-divider direction="block" />

            <s-box paddingBlock="small-400" paddingInline="small-100">
              <s-stack direction="inline" gap="base" alignItems="center">
                <s-box padding="small" background="subdued" borderRadius="base">
                  <s-icon type="calendar" />
                </s-box>
                <s-stack gap="small-500">
                  <s-heading>Billing cycle</s-heading>
                  <s-badge tone="neutral">
                    {formatDate(billing?.currentPeriodStart)}
                  </s-badge>
                  <s-badge tone="neutral">
                    {formatDate(billing?.currentPeriodEnd)}
                  </s-badge>
                </s-stack>
              </s-stack>
            </s-box>

            <s-divider direction="block" />

            <s-box paddingBlock="small-400" paddingInline="small-100">
              <s-stack direction="inline" gap="base" alignItems="center">
                <s-box padding="small" background="subdued" borderRadius="base">
                  <s-icon type="chart-vertical" />
                </s-box>
                <s-stack gap="small-500">
                  <s-heading>Paid sales ({shopCurrency})</s-heading>
                  <s-stack direction="inline" gap="small-200" alignItems="center">
                    <s-badge tone="success">
                      {display?.cycleRevenueFormatted}{!isActiveSub ? ` / ${display?.freeLimitFormatted}` : ""}
                    </s-badge>
                    <s-button
                      icon="chevron-down"
                      variant="tertiary"
                      accessibilityLabel="View Paid and COD breakdown"
                      commandFor="pricing-sales-breakdown-popover"
                    />
                    <s-popover id="pricing-sales-breakdown-popover">
                      <s-box padding="small">
                        <s-stack gap="small-200">
                          <s-stack direction="inline" justifyContent="space-between" gap="base" alignItems="center">
                            <s-text tone="subdued">Paid (Billing):</s-text>
                            <s-badge tone="success">{display?.cycleRevenueFormatted}</s-badge>
                          </s-stack>
                          <s-stack direction="inline" justifyContent="space-between" gap="base" alignItems="center">
                            <s-text tone="subdued">Pending COD:</s-text>
                            <s-badge tone="warning">{pendingCodFormatted}</s-badge>
                          </s-stack>
                        </s-stack>
                      </s-box>
                    </s-popover>
                  </s-stack>
                </s-stack>
              </s-stack>
            </s-box>

            <s-divider direction="block" />

            <s-box paddingBlock="small-400" paddingInline="small-100">
              <s-stack direction="inline" gap="small" alignItems="center">
                <s-box padding="small" background="subdued" borderRadius="base">
                  <s-icon type="cash-dollar" />
                </s-box>
                <s-stack gap="small-500">
                  <s-heading>Fee this cycle</s-heading>
                  <s-badge tone="warning">
                    {display?.cycleChargedFormatted} / {display?.maxCapFormatted}
                  </s-badge>
                </s-stack>
              </s-stack>
            </s-box>
          </s-grid>
        </s-section>

        {/* 4 Revenue-Based Pricing Tiers */}

        <s-box paddingBlockStart="small">
          <s-heading>Revenue-Based Pricing Tiers</s-heading>
        </s-box>

        <s-grid
          gridTemplateColumns="@container (inline-size <= 820px) 1fr 1fr, 1fr 1fr 1fr 1fr"
          gap="base"
        >
          {tiers.map((t) => {
            const isCurrent = currentTierKey === t.key;
            const limitBullet =
              t.key === "FREE"
                ? `Up to ${t.maxShopFormatted} bundle sales`
                : t.key === "STARTER"
                  ? `${t.minShopFormatted} – ${t.maxShopFormatted} bundle sales`
                  : t.key === "GROWTH"
                    ? `${t.minShopFormatted} – ${t.maxShopFormatted} bundle sales`
                    : `Over ${t.minShopFormatted} (max cap)`;

            return (
              <s-section
                key={t.key}
              >
                <s-stack gap="base" justifyContent="space-between" blockSize="100%">
                  <s-stack gap="small">
                    <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                      <s-heading size="medium">{t.name}</s-heading>
                      {isCurrent ? (
                        <s-badge tone={isPaused ? "critical" : "success"} icon={isPaused ? "alert-circle" : "status-active"}>
                          {isPaused ? "Paused" : "Current"}
                        </s-badge>
                      ) : t.key === "GROWTH" ? (
                        <s-badge tone="info">Popular</s-badge>
                      ) : (
                        <s-badge tone="neutral">Auto-tier</s-badge>
                      )}
                    </s-stack>

                    <s-stack gap="small-200">
                      <s-heading size="large">
                        {t.feeUsd === 0 ? "Free" : `${t.feeFormatted} /mo`}
                      </s-heading>
                      {/* <s-text tone="subdued">{shortSubtitle}</s-text> */}
                    </s-stack>

                    <s-divider />

                    <s-stack gap="small-200">
                      {[
                        limitBullet,
                        "All features included",
                        "Unlimited bundles & offers",
                        t.key === "FREE" ? "Email support" : "Priority chat support",
                      ].map((bullet) => (
                        <s-grid
                          key={bullet}
                          gridTemplateColumns="auto 1fr"
                          gap="small"
                          alignItems="start"
                        >
                          <s-box paddingBlockStart="small-500">
                            <s-icon type="check-circle" tone="success" size="small" />
                          </s-box>
                          <s-text>{bullet}</s-text>
                        </s-grid>
                      ))}
                    </s-stack>
                  </s-stack>

                  {isCurrent && isActiveSub && (
                    <s-box paddingBlockStart="small">
                      <s-button
                        variant="secondary"
                        tone="critical"
                        inlineSize="fill"
                        commandFor="cancel-plan-modal"
                        command="--show"
                        disabled={isSubmitting ? true : undefined}
                      >
                        Cancel Plan
                      </s-button>
                    </s-box>
                  )}

                  {isCurrent && !isActiveSub && (
                    <s-box paddingBlockStart="small">
                      <s-button
                        variant="primary"
                        inlineSize="fill"
                        onClick={handleApprove}
                        loading={isSubmitting ? true : undefined}
                      >
                        {isPaused ? "Approve & Resume" : "Pre-Approve Auto Billing"}
                      </s-button>
                    </s-box>
                  )}
                </s-stack>
              </s-section>
            );
          })}
        </s-grid>

        <s-box paddingBlockStart="small">
          <s-heading>How Automatic Revenue-Based Billing Works</s-heading>
        </s-box>

        <s-section >
          <s-grid gridTemplateColumns="@container (inline-size <= 820px) 1fr, 1fr 1fr 1fr" gap="small">

            <s-stack gap="small" >
              <s-box>
                <s-stack gap="small" direction="inline" alignItems="center">
                  <s-box background="subdued" padding="small" borderRadius="base">
                    {/* <s-icon type="gauge-filled" /> */}
                    <s-icon type="sandbox" />

                  </s-box>
                  <s-heading>Only StackUp bundle sales count</s-heading>
                </s-stack>
              </s-box>
              <s-text>
                We only count net paid orders (excluding taxes & shipping) generated by StackUp bundles or discounts - never your total store sales.
              </s-text>
            </s-stack>



            <s-stack gap="small" >
              <s-box>
                <s-stack gap="small" direction="inline" alignItems="center">
                  <s-box background="subdued" padding="small" borderRadius="base">
                    <s-icon type="credit-card-secure" />
                  </s-box>
                  <s-heading>Never double-charged</s-heading>
                </s-stack>
              </s-box>
              <s-text>
                Moving up a tier only bills the difference (for example, Starter {display?.starterFeeFormatted} → Growth {display?.growthFeeFormatted} total, not both added together), capped at {display?.maxCapFormatted}/cycle.
              </s-text>
            </s-stack>



            <s-stack gap="small">
              <s-box>
                <s-stack gap="small" direction="inline" alignItems="center">
                  <s-box background="subdued" padding="small" borderRadius="base">
                    <s-icon type="clock-revert" />
                  </s-box>
                  <s-heading>Resets every 30 days</s-heading>
                </s-stack>
              </s-box>
              <s-text>
                Every new Shopify billing cycle starts fresh at Free (0 revenue). Unpaid COD orders cancelled before payment are never counted; once an order is paid, it stays locked in.
              </s-text>
            </s-stack>

          </s-grid>
        </s-section>

        {/* Temporary Testing Table: Attributed Billing Orders */}
        <s-section heading="Order Revenue Log (Testing Only)" padding="none">
          <s-table>
            <s-table-header-row>
              <s-table-header>Order ID</s-table-header>
              <s-table-header>Status</s-table-header>
              <s-table-header>Net (Shop)</s-table-header>
              <s-table-header>Net (USD)</s-table-header>
              <s-table-header>Date</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {recentOrders.length === 0 ? (
                <s-table-row>
                  <s-table-cell>No orders yet</s-table-cell>
                  <s-table-cell>—</s-table-cell>
                  <s-table-cell>—</s-table-cell>
                  <s-table-cell>—</s-table-cell>
                  <s-table-cell>—</s-table-cell>
                </s-table-row>
              ) : (
                recentOrders.map((ord) => (
                  <s-table-row key={ord.id}>
                    <s-table-cell>
                      <s-text weight="bold">{ord.orderId}</s-text>
                    </s-table-cell>
                    <s-table-cell>
                      <s-badge
                        tone={
                          ord.status === "PAID"
                            ? "success"
                            : ord.status === "PENDING_COD"
                              ? "warning"
                              : "critical"
                        }
                      >
                        {ord.status}
                      </s-badge>
                    </s-table-cell>
                    <s-table-cell>{ord.shopCurrency} {Number(ord.netAmountShop || 0).toFixed(2)}</s-table-cell>
                    <s-table-cell>${Number(ord.netAmountUsd || 0).toFixed(2)}</s-table-cell>
                    <s-table-cell>{formatDate(ord.createdAt)}</s-table-cell>
                  </s-table-row>
                ))
              )}
            </s-table-body>
          </s-table>
        </s-section>

        <s-box padding="base">
          <s-stack direction="inline" gap="base" wrap>
            <s-badge tone="success">
              Paid Cycle Revenue: ${Number(billing?.cycleRevenueUsd || 0).toFixed(2)} USD ({display?.cycleRevenueFormatted})
            </s-badge>
            <s-badge tone="warning">
              Pending COD: ${Number(pendingCodUsd || 0).toFixed(2)} USD
            </s-badge>
            <s-badge tone="info">
              Charged This Cycle: ${Number(billing?.cycleChargedUsd || 0).toFixed(2)} USD ({display?.cycleChargedFormatted})
            </s-badge>
          </s-stack>
        </s-box>

      </s-stack>

      <s-modal id="cancel-plan-modal" heading="Cancel StackUp Plan?">
        <s-paragraph>
          Cancelling stops future billing cycles and immediately pauses all StackUp storefront widgets and checkout discounts (your saved offers and customizations are kept). Any usage fee already recorded this cycle ({display?.cycleChargedFormatted}) remains on your current Shopify invoice.
        </s-paragraph>
        <s-button
          slot="primary-action"
          variant="primary"
          tone="critical"
          onClick={handleConfirmCancel}
          loading={isSubmitting ? true : undefined}
        >
          Confirm Cancel Plan
        </s-button>
        <s-button
          slot="secondary-actions"
          variant="secondary"
          commandFor="cancel-plan-modal"
          command="--hide"
          disabled={isSubmitting ? true : undefined}
        >
          Keep Plan
        </s-button>
      </s-modal>
    </s-page>
  );
}
