import { useState, useEffect } from "react";
import { useLoaderData, useFetcher } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import {
    ensureMasterDiscounts,
    updateAllMasterDiscountCombinations,
    cleanupLegacyDiscounts,
} from "../utils/masterDiscount.server";
import { syncAllActiveOffersToShopMetafield } from "../utils/bundleMetafields.server";
import { syncAllActiveSelectedOffersToShopMetafield } from "../utils/selectedOffersMetafields.server";
import { syncAllActiveVolumeOffersToShopMetafield } from "../utils/volumeMetafields.server";
import { syncAllActiveBogoOffersToShopMetafield } from "../utils/bogoMetafields.server";
import { syncAllActiveCartGoalOffersToShopMetafield } from "../utils/cartGoalMetafields.server";
import { syncAllActiveMixMatchOffersToShopMetafield } from "../utils/mixMatchMetafields.server";
import { syncAllActiveProductDiscountOffersToShopMetafield } from "../utils/productDiscountMetafields.server";

export const loader = async ({ request }) => {
    const { admin, session } = await authenticate.admin(request);
    const shopName = session.shop.replace(".myshopify.com", "");

    const masterDiscounts = await ensureMasterDiscounts(admin).catch((e) => {
        console.warn("Could not ensure master discounts:", e);
        return { selectedMaster: null, pairedMaster: null, volumeMaster: null, bogoMaster: null };
    });

    const activeCombinations =
        masterDiscounts?.bogoMaster?.combinesWith ||
        masterDiscounts?.volumeMaster?.combinesWith ||
        masterDiscounts?.selectedMaster?.combinesWith ||
        masterDiscounts?.pairedMaster?.combinesWith ||
        masterDiscounts?.cartGoalMaster?.combinesWith ||
        masterDiscounts?.mixMatchMaster?.combinesWith ||
        masterDiscounts?.productDiscountMaster?.combinesWith || {
            orderDiscounts: true,
            productDiscounts: false,
            shippingDiscounts: true,
        };

    const discountsAdminUrl = `https://admin.shopify.com/store/${shopName}/discounts`;

    return {
        shopName,
        shop: session.shop,
        masterDiscounts,
        activeCombinations,
        discountsAdminUrl,
    };
};

export const action = async ({ request }) => {
    const { admin, session } = await authenticate.admin(request);
    const formData = await request.formData();
    const actionType = formData.get("actionType");

    if (actionType === "update_combinations") {
        const orderDiscounts = formData.get("orderDiscounts") === "true";
        const productDiscounts = formData.get("productDiscounts") === "true";
        const shippingDiscounts = formData.get("shippingDiscounts") === "true";

        const combinations = { orderDiscounts, productDiscounts, shippingDiscounts };

        // Update ALL 4 master discounts in Shopify Admin (BOGO, Volume, Paired, Selected)
        const { errors } = await updateAllMasterDiscountCombinations(admin, combinations);

        // Also update in DB for consistency across offers
        const shop = session.shop;
        const shopConditions = [
            { shop },
            { shop: shop.replace(".myshopify.com", "") },
            { shop: `${shop.replace(".myshopify.com", "")}.myshopify.com` },
        ];
        await db.offer.updateMany({
            where: { OR: shopConditions },
            data: {
                combinesWithOrder: orderDiscounts,
                combinesWithProduct: productDiscounts,
                combinesWithShipping: shippingDiscounts,
            },
        }).catch(() => { });

        if (errors.length > 0) {
            return Response.json({
                success: false,
                message: `Could not update all discount settings (${errors.join("; ")}). Try saving again, or click "Sync discounts" below.`,
            });
        }

        return Response.json({
            success: true,
            message: "Discount combination settings saved.",
        });
    }

    if (actionType === "resync_discounts") {
        await cleanupLegacyDiscounts(admin).catch((e) => console.warn("Cleanup error:", e));
        const res = await ensureMasterDiscounts(admin);
        const results = await Promise.allSettled([
            syncAllActiveOffersToShopMetafield(admin),
            syncAllActiveSelectedOffersToShopMetafield(admin),
            syncAllActiveVolumeOffersToShopMetafield(admin),
            syncAllActiveBogoOffersToShopMetafield(admin),
            syncAllActiveCartGoalOffersToShopMetafield(admin),
            syncAllActiveMixMatchOffersToShopMetafield(admin, session.shop),
            syncAllActiveProductDiscountOffersToShopMetafield(admin, session.shop),
        ]);
        const failed = results.filter(
            (r) => r.status === "rejected" || (r.status === "fulfilled" && r.value && r.value.success === false)
        );
        if (failed.length > 0) {
            console.warn("[Settings:resync_discounts] Partial sync failures:", failed);
            return Response.json({
                success: false,
                message: "Some discounts could not finish syncing. Please try again in a moment.",
                masterDiscounts: res,
            });
        }
        return Response.json({ success: true, message: "All discounts synced.", masterDiscounts: res });
    }

    return Response.json({ success: false });
};

export default function Settings() {
    const { activeCombinations, discountsAdminUrl } = useLoaderData();
    const shopify = useAppBridge();
    const fetcher = useFetcher();

    const [orderDiscounts, setOrderDiscounts] = useState(activeCombinations.orderDiscounts !== false);
    const [productDiscounts, setProductDiscounts] = useState(Boolean(activeCombinations.productDiscounts));
    const [shippingDiscounts, setShippingDiscounts] = useState(activeCombinations.shippingDiscounts !== false);

    useEffect(() => {
        if (fetcher.data?.message) {
            try {
                shopify.toast.show(fetcher.data.message, {
                    isError: fetcher.data.success === false,
                });
            } catch {
                // ignore if outside bridge
            }
        }
    }, [fetcher.data, shopify]);

    const handleSaveCombinations = () => {
        fetcher.submit(
            {
                actionType: "update_combinations",
                orderDiscounts: String(orderDiscounts),
                productDiscounts: String(productDiscounts),
                shippingDiscounts: String(shippingDiscounts),
            },
            { method: "POST" }
        );
    };

    const handleResyncDiscounts = () => {
        fetcher.submit({ actionType: "resync_discounts" }, { method: "POST" });
    };

    const isSaving = fetcher.state !== "idle" && fetcher.formData?.get("actionType") === "update_combinations";
    const isResyncing = fetcher.state !== "idle" && fetcher.formData?.get("actionType") === "resync_discounts";

    return (
        <s-page heading="Settings">

            <s-stack gap="base">
                {/* Combinations Section (Polaris Web Components matching Image 2) */}
                <s-section heading="Combinations">
                    <s-stack gap="base">
                        <s-heading >
                            Choose which other Shopify discounts can combine with StackUp offers.
                        </s-heading>

                        <s-box background="base" border="small" borderRadius="base">
                            {/* Product discounts */}
                            <s-box padding="small">
                                <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                                    <s-stack direction="inline" gap="base" alignItems="center">
                                        <s-icon type="product-add" />
                                        <s-stack gap="extra-tight">
                                            <s-text weight="semibold">Product discounts</s-text>
                                            <s-text tone="subdued" size="small">
                                                Allow StackUp offers to combine with other product discounts.
                                            </s-text>
                                        </s-stack>
                                    </s-stack>
                                    <s-switch
                                        checked={productDiscounts}
                                        onChange={(e) => setProductDiscounts(Boolean(e.target.checked ?? e.currentTarget.checked))}
                                        accessibilityLabel="Combine with Product discounts"
                                    ></s-switch>
                                </s-stack>
                            </s-box>

                            <s-divider />

                            {/* Order discounts */}
                            <s-box padding="small">
                                <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                                    <s-stack direction="inline" gap="base" alignItems="center">
                                        <s-icon type="order" />
                                        <s-stack gap="extra-tight">
                                            <s-text weight="semibold">Order discounts</s-text>
                                            <s-text tone="subdued" size="small">
                                                Allow StackUp offers to combine with order-level discounts.
                                            </s-text>
                                        </s-stack>
                                    </s-stack>
                                    <s-switch
                                        checked={orderDiscounts}
                                        onChange={(e) => setOrderDiscounts(Boolean(e.target.checked ?? e.currentTarget.checked))}
                                        accessibilityLabel="Combine with Order discounts"
                                    ></s-switch>
                                </s-stack>
                            </s-box>

                            <s-divider />

                            {/* Shipping discounts */}
                            <s-box padding="small">
                                <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                                    <s-stack direction="inline" gap="base" alignItems="center">
                                        <s-icon type="delivery" />
                                        <s-stack gap="extra-tight">
                                            <s-text weight="semibold">Shipping discounts</s-text>
                                            <s-text tone="subdued" size="small">
                                                Allow StackUp offers to combine with shipping discounts.
                                            </s-text>
                                        </s-stack>
                                    </s-stack>
                                    <s-switch
                                        checked={shippingDiscounts}
                                        onChange={(e) => setShippingDiscounts(Boolean(e.target.checked ?? e.currentTarget.checked))}
                                        accessibilityLabel="Combine with Shipping discounts"
                                    ></s-switch>
                                </s-stack>
                            </s-box>
                        </s-box>

                        <s-stack direction="inline" justifyContent="flex-end">
                            <s-button
                                variant="primary"
                                inlineSize="fill"
                                onClick={handleSaveCombinations}
                                loading={isSaving ? true : undefined}
                            >
                                Save changes
                            </s-button>
                        </s-stack>
                    </s-stack>
                </s-section>


                {/* Privacy & Support */}
                <s-section heading="Privacy & Support">
                    <s-stack gap="base">
                        <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                            <s-heading >
                                Review how StackUp handles store data, or reach out to our team if you need help.
                            </s-heading>
                            <s-stack direction="inline" gap="small">
                                <s-button
                                    variant="secondary"
                                    href="mailto:contact@webtwine.com"
                                >
                                    Email support
                                </s-button>
                                <s-button
                                    variant="primary"
                                    href="/privacy-policy"
                                    target="_blank"
                                // icon="upload"
                                >

                                    Privacy policy
                                    ↗

                                </s-button>
                            </s-stack>

                        </s-stack>
                    </s-stack>
                </s-section>

                {/* Master Automatic Discounts Banner */}
                <s-banner tone="info" heading="Automatic checkout discounts">
                    <s-paragraph>
                        StackUp manages automatic discounts in your Shopify Discounts list so checkout savings apply smoothly. Please keep them active—if any are deleted, click Sync discounts to restore them.
                    </s-paragraph>
                    <s-button
                        slot="secondary-actions"
                        href={discountsAdminUrl}
                        target="_blank"
                    >
                        View in Shopify Admin
                    </s-button>
                    <s-button
                        slot="secondary-actions"
                        onClick={handleResyncDiscounts}
                        loading={isResyncing ? true : undefined}
                    >
                        Sync discounts
                    </s-button>
                </s-banner>
            </s-stack>
        </s-page>
    );
}
