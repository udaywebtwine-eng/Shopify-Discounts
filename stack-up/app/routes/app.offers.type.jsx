import { useState, useEffect } from "react";
import { useNavigate, useNavigation, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const cleanShop = shop.replace(".myshopify.com", "");

  const existingCartGoal = await prisma.offer.findFirst({
    where: {
      type: "CART_GOAL",
      status: { not: "DEACTIVATED" },
      OR: [
        { shop: session.shop },
        { shop: cleanShop },
        { shop: `${cleanShop}.myshopify.com` },
      ],
    },
    select: { id: true, numericId: true, title: true, status: true },
    orderBy: { createdAt: "desc" },
  });

  return { existingCartGoal };
};

const OFFER_TYPES = [
  {
    type: "PAIRED",
    title: "Frequently Bought",
    image: "/new-1.png",
    description:
      "Pair complementary products together on your product page. When customers add both to cart, they unlock an instant bundle discount.",
    path: "/app/offers/paired/create",
    buttonLabel: "Create Frequently Bought Offer",
  },
  {
    type: "SELECTED",
    title: "Product Add-ons",
    image: "/new-2.png",
    description:
      "Recommend high-converting add-on products with simple checkboxes on the product page. Customers get special discounts only on add-ons.",
    path: "/app/offers/selected/create",
    buttonLabel: "Create Product Add-ons Offer",
  },
  {
    type: "VOLUME",
    title: "Volume Discount",
    image: "/new-3.png",
    description:
      "Motivate shoppers to purchase higher quantities with tiered volume discounts. Automatic savings are calculated and applied at checkout.",
    path: "/app/offers/volume/create",
    buttonLabel: "Create Volume Discount Offer",
  },
  {
    type: "BOGO",
    title: "BOGO & Buy X Get Y",
    image: "/new-4.png",
    description:
      "Reward customers with free items or special deals when purchasing qualifying items. Fully supports Buy 1 Get 1 and tiered gifts.",
    path: "/app/offers/bogo/create",
    buttonLabel: "Create BOGO & Buy X Get Y Offer",
  },
  {
    type: "CART_GOAL",
    title: "Cart Goal",
    image: "/new-6.png",
    description:
      "Boost order value inside the cart drawer with an animated progress bar. Motivate shoppers to unlock tiered discounts and rewards.",
    path: "/app/offers/cart-goal/create",
    buttonLabel: "Create Cart Goal Offer",
  },
  {
    type: "MIX_MATCH",
    title: "Mix & Match",
    image: "/new-6.png",
    description:
      "Let shoppers fill a custom box with products they choose. The more items they add, the bigger discount they unlock.",
    path: "/app/offers/mix-match/create",
    buttonLabel: "Create Mix & Match Offer",
  },
  {
    type: "PRODUCT_DISCOUNT",
    title: "Product Discount",
    image: "/new-7.png",
    description:
      "Run storewide, collection, or product-specific percentage and fixed-amount sales with a live countdown announcement bar and sale badges.",
    path: "/app/offers/product-discount/create",
    buttonLabel: "Create Product Discount Offer",
  },
];

export default function NewOfferSelect() {
  const { existingCartGoal } = useLoaderData() || {};
  const hasCartGoal = Boolean(existingCartGoal);
  const navigate = useNavigate();
  const navigation = useNavigation();
  const shopify = useAppBridge();

  const [selectedType, setSelectedType] = useState(null);

  useEffect(() => {
    try {
      shopify.loading(false);
    } catch { }
  }, [shopify]);

  useEffect(() => {
    if (navigation.state === "idle") {
      setSelectedType(null);
    }
  }, [navigation.state]);

  const handleSelect = (type, path) => {
    if (selectedType) return;
    try {
      shopify.loading(true);
    } catch { }
    setSelectedType(type);
    navigate(path);
  };

  const isBusy = Boolean(selectedType) || navigation.state === "loading";

  return (
    <s-page heading="Select discount type">
      <s-link slot="breadcrumb-actions" href="/app/offers">
        All Discounts
      </s-link>

      {/* Title and Description */}
      <s-box paddingBlockEnd="base">
        <s-stack gap="small-400">
          <s-heading>Choose a Discount Campaign</s-heading>
          <s-paragraph color="subdued">
            Select the discount format you want to create. All StackUp offers apply automatically at checkout - no coupon codes required.
          </s-paragraph>
        </s-stack>
      </s-box>


      <s-box>
        <s-grid
          gridTemplateColumns="repeat(auto-fit, minmax(280px, 1fr))"
          gap="base"
        >
          {OFFER_TYPES.map((item) => {
            const isCartGoalItem = item.type === "CART_GOAL";
            const isCartGoalDisabled = isCartGoalItem && hasCartGoal;
            const isLoading = selectedType === item.type;

            return (
              <s-box
                key={item.type}
                border="base"
                borderRadius="base"
                overflow="hidden"
                background="surface"
              >
                {/* Clickable Image Banner matching /app Recommended for you */}
                <s-clickable
                  onClick={() => {
                    if (isCartGoalDisabled) {
                      shopify.modal.show("cart-goal-limit-modal");
                      return;
                    }
                    handleSelect(item.type, item.path);
                  }}
                  accessibilityLabel={`${item.title} offer`}
                >
                  <s-image
                    aspectRatio="16/9"
                    objectFit="contain"
                    alt={item.title}
                    src={item.image}
                  />
                </s-clickable>

                <s-divider />

                {/* Card Content & Action Button */}
                <s-stack gap="base" padding="base" justifyContent="space-between">
                  <s-stack gap="small-200">
                    <div style={{ height: "28px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <s-heading size="small">{item.title}</s-heading>
                      {isCartGoalItem && hasCartGoal && (
                        <s-button
                          variant="tertiary"
                          tone="warning"
                          size="small"
                          onClick={() => shopify.modal.show("cart-goal-limit-modal")}
                          accessibilityLabel="Active campaign limit reached"
                          icon="alert-circle"
                        />
                      )}
                    </div>
                    <div style={{ minHeight: "56px" }}>
                      <s-paragraph color="subdued">
                        {item.description}
                      </s-paragraph>
                    </div>
                  </s-stack>

                  {/* Action Button */}
                  <s-button
                    variant={isCartGoalDisabled ? "secondary" : "primary"}
                    inlineSize="fill"
                    onClick={() => {
                      if (isCartGoalDisabled) {
                        shopify.modal.show("cart-goal-limit-modal");
                        return;
                      }
                      handleSelect(item.type, item.path);
                    }}
                    loading={isLoading ? true : undefined}
                    disabled={isBusy ? true : undefined}
                    icon="discount-add"
                  >
                    {isCartGoalDisabled ? "Cart Goal Already Created" : item.buttonLabel}
                  </s-button>
                </s-stack>
              </s-box>
            );
          })}
        </s-grid>
      </s-box>


      {/* Cart Goal Active Limit Modal */}
      {hasCartGoal && (
        <s-modal id="cart-goal-limit-modal" heading="Active campaign limit reached">
          <s-stack gap="base">
            <s-paragraph>
              Only 1 Cart Goal campaign can run at a time to prevent duplicate progress bars on your storefront.
            </s-paragraph>
            {existingCartGoal?.title && (
              <s-paragraph tone="subdued">
                Currently active campaign: <b>&ldquo;{existingCartGoal.title}&rdquo;</b>
              </s-paragraph>
            )}
          </s-stack>
          <s-button
            slot="primary-action"
            variant="primary"
            href={`/app/offers/cart-goal/edit/${existingCartGoal?.id || existingCartGoal?.numericId}`}
          >
            Edit existing campaign
          </s-button>
          <s-button
            slot="secondary-actions"
            variant="secondary"
            commandFor="cart-goal-limit-modal"
            onClick={() => shopify.modal.hide("cart-goal-limit-modal")}
          >
            Close
          </s-button>
        </s-modal>
      )}
    </s-page>
  );
}
