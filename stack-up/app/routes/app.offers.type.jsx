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
      "Bundle related products on your product page. Customers get a discount when they buy them together.",
    path: "/app/offers/paired/create",
    buttonLabel: "Create Frequently Bought Offer",
  },
  {
    type: "SELECTED",
    title: "Product Add Ons",
    image: "/new-2.png",
    description:
      "Let customers check boxes on your product page to add discounted extras to their order.",
    path: "/app/offers/selected/create",
    buttonLabel: "Create Product Add Ons Offer",
  },
  {
    type: "VOLUME",
    title: "Volume Discount",
    image: "/new-3.png",
    description:
      "Give bigger discounts when customers buy 2, 3, or more of the same item.",
    path: "/app/offers/volume/create",
    buttonLabel: "Create Volume Discount Offer",
  },
  {
    type: "BOGO",
    title: "BOGO & Buy X Get Y",
    image: "/new-4.png",
    description:
      "Reward customers with a free or discounted item when they buy qualifying products.",
    path: "/app/offers/bogo/create",
    buttonLabel: "Create BOGO & Buy X Get Y Offer",
  },
  {
    type: "CART_GOAL",
    title: "Cart Goal",
    image: "/new-6.png",
    description:
      "Add a progress bar in the cart to reward customers with discounts, free shipping, or a free gift as they spend more.",
    path: "/app/offers/cart-goal/create",
    buttonLabel: "Create Cart Goal Offer",
  },
  {
    type: "MIX_MATCH",
    title: "Mix & Match",
    image: "/new-5.png",
    description:
      "Let customers build their own bundle from selected products and unlock bigger savings as they add more.",
    path: "/app/offers/mix-match/create",
    buttonLabel: "Create Mix & Match Offer",
  },
  {
    type: "PRODUCT_DISCOUNT",
    title: "Product Discount",
    image: "/new-7.png",
    description:
      "Run percentage or fixed-amount sales on products, collections, or your whole store with sale badges and countdown timers.",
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
    <s-page heading="Create an offer">
      <s-link slot="breadcrumb-actions" href="/app/offers">
        All Discounts
      </s-link>

      {/* Title and Description */}
      <s-box paddingBlockEnd="base">
        <s-stack gap="small-400">
          <s-heading>Choose an offer type</s-heading>
          <s-paragraph color="subdued">
            Pick the type of offer you want to run. All discounts apply automatically at checkout—no coupon codes needed.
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
        <s-modal id="cart-goal-limit-modal" heading="You already have a Cart Goal offer">
          <s-stack gap="base">
            <s-paragraph>
              Only 1 Cart Goal offer can exist at a time so your store doesn&apos;t show duplicate progress bars.
            </s-paragraph>
            {existingCartGoal?.title && (
              <s-paragraph tone="subdued">
                Current offer: <b>&ldquo;{existingCartGoal.title}&rdquo;</b>
              </s-paragraph>
            )}
          </s-stack>
          <s-button
            slot="primary-action"
            variant="primary"
            href={`/app/offers/cart-goal/edit/${existingCartGoal?.id || existingCartGoal?.numericId}`}
          >
            Edit Cart Goal offer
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
