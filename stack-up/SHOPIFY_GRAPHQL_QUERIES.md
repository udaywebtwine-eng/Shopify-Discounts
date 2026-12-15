# StackUp Shopify GraphQL Queries (Easy Testing Guide)

Use this file to inspect live **StackUp** metafields, active discounts, theme status, and **usage-based billing charges** directly in the **Shopify GraphiQL App**.

> **Metafield structure details:** See [METAFIELDS_SCHEMA.md](./METAFIELDS_SCHEMA.md).

---

## How to Run Any Query in 30 Seconds

1. Open your store's **Shopify GraphiQL App** (installed on your dev store).
2. Copy a **Query** below and paste it into the **top-left editor**.
3. If the query has **Variables** (like `$productId` or `$handle`), paste the JSON into the **bottom-left Variables box**.
4. Click the **Play (Run)** button.

> **Tip — How to find a Product GID:**
> Open any product in Shopify Admin and look at the URL:
> `admin.shopify.com/store/your-store/products/15559966621924` → Product GID is `"gid://shopify/Product/15559966621924"`.

---

## 1. Check All Product Metafields at Once (Best for Product Pages)

Paste this single query to see **every** StackUp offer attached to a product (`Volume`, `Selected/Add-ons`, `Paired`, `BOGO`, `Mix & Match`, and `Product Discount`).

```graphql
query InspectAllProductOfferMetafields($productId: ID!) {
  product(id: $productId) {
    id
    title
    handle
    volumeTiers: metafield(namespace: "stack_up", key: "volume_tiers") {
      type
      value
    }
    selectedOffers: metafield(namespace: "stack_up", key: "selected_offers") {
      type
      value
    }
    pairedBundle: metafield(namespace: "stack_up", key: "paired_bundle") {
      type
      value
    }
    bogoOffer: metafield(namespace: "stack_up", key: "bogo_offer") {
      type
      value
    }
    mixMatchOffer: metafield(namespace: "stack_up", key: "mix_match_offer") {
      type
      value
    }
    productDiscount: metafield(namespace: "stack_up", key: "product_discount") {
      type
      value
    }
  }
}
```
**Variables:**
```json
{
  "productId": "gid://shopify/Product/YOUR_PRODUCT_ID"
}
```

### Same Check Using Product Handle (No ID Needed)
```graphql
query InspectProductOffersByHandle($handle: String!) {
  productByHandle(handle: $handle) {
    id
    title
    volumeTiers: metafield(namespace: "stack_up", key: "volume_tiers") { value }
    selectedOffers: metafield(namespace: "stack_up", key: "selected_offers") { value }
    pairedBundle: metafield(namespace: "stack_up", key: "paired_bundle") { value }
    bogoOffer: metafield(namespace: "stack_up", key: "bogo_offer") { value }
    mixMatchOffer: metafield(namespace: "stack_up", key: "mix_match_offer") { value }
    productDiscount: metafield(namespace: "stack_up", key: "product_discount") { value }
  }
}
```
**Variables:**
```json
{
  "handle": "classic-straight-jeans"
}
```

---

## 2. Check App Status & Shop-Level Metafields

Checks whether the app is enabled (`stack_up_app_enabled`), plus Cart Goal offers, Product Discount shop config, and all Widget Design settings.

```graphql
query InspectShopStackUpMetafields {
  shop {
    name
    currencyCode
    appEnabled: metafield(namespace: "stack_up", key: "stack_up_app_enabled") {
      type
      value
    }
    cartGoalOffers: metafield(namespace: "stack_up", key: "cart_goal_offers") {
      value
    }
    productDiscountOffers: metafield(namespace: "stack_up", key: "product_discount_offers") {
      value
    }
    volumeSettings: metafield(namespace: "stack_up", key: "volume_widget_settings") {
      value
    }
    selectedSettings: metafield(namespace: "stack_up", key: "selected_widget_settings") {
      value
    }
    pairedSettings: metafield(namespace: "stack_up", key: "paired_widget_settings") {
      value
    }
    bogoSettings: metafield(namespace: "stack_up", key: "bogo_widget_settings") {
      value
    }
    mixMatchSettings: metafield(namespace: "stack_up", key: "mix_match_widget_settings") {
      value
    }
    cartGoalSettings: metafield(namespace: "stack_up", key: "cart_goal_widget_settings") {
      value
    }
    productDiscountSettings: metafield(namespace: "stack_up", key: "product_discount_widget_settings") {
      value
    }
  }
}
```

---

## 3. Check Billing Subscription & Usage Charges (Live from Shopify)

On a Development Store, Shopify **Settings → Billing** always shows `0.00` for test charges. Run this query to verify your live subscription status, `balanceUsed` (`$9.99` / `$19.99` / `$29.99`), `currentPeriodEnd`, and every individual usage charge submitted to Shopify.

```graphql
query InspectAppBillingAndUsageCharges {
  currentAppInstallation {
    activeSubscriptions {
      id
      name
      status
      test
      currentPeriodEnd
      lineItems {
        id
        plan {
          pricingDetails {
            ... on AppUsagePricing {
              balanceUsed {
                amount
                currencyCode
              }
              cappedAmount {
                amount
                currencyCode
              }
              terms
            }
          }
        }
        usageRecords(first: 20) {
          nodes {
            id
            description
            price {
              amount
              currencyCode
            }
            createdAt
          }
        }
      }
    }
  }
}
```

---

## 4. Check Active Automatic Discounts (Shopify Functions)

Verifies that StackUp's automatic app discounts are created and `ACTIVE` in Shopify.

```graphql
query InspectActiveAppDiscounts {
  discountNodes(first: 20, query: "status:active") {
    nodes {
      id
      discount {
        __typename
        ... on DiscountAutomaticApp {
          title
          status
          startsAt
          endsAt
          appDiscountType {
            functionId
            title
          }
        }
      }
    }
  }
}
```

---

## 5. Check Main Published Theme (For App Embed Debugging)

Lists your store's themes so you can see which theme is `MAIN` (live).

```graphql
query InspectThemes {
  themes(first: 10) {
    nodes {
      id
      name
      role
    }
  }
}
```

