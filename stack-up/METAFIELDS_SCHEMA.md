# StackUp Metafields Guide (Simple & Complete)

This guide explains **every Shopify Metafield** used by **StackUp** in plain, easy-to-understand language — so anyone looking at the app for the first time can understand where data lives and how it works.

> **Looking for GraphiQL test queries?** See [SHOPIFY_GRAPHQL_QUERIES.md](./SHOPIFY_GRAPHQL_QUERIES.md).

---

## 1. Why Does StackUp Use Metafields?

Shopify has two places where StackUp runs:
1. **Storefront (Liquid + JS):** Shows widgets (Volume tiers, Add-ons, BOGO, Mix & Match, Cart Goal, Sale badges) with **0 ms delay** — without waiting for your backend server.
2. **Checkout (Shopify Functions):** Calculates discounts inside Shopify Checkout.

Shopify Functions have a strict **10 KB (10,000-byte) limit** on how much metafield data they can read.
- If you put 100 offers inside one big Shop metafield, it breaks the 10 KB limit.
- **StackUp's solution (Product-Level Sharding):** Each product stores **only its own tiny rule (~200–300 bytes)** on `product.metafields.stack_up.*`. At checkout, Shopify only reads the metafields of items in the customer's cart — so a store can have **10,000+ active offers** without ever hitting the 10 KB limit!

*(Note: Legacy shop fallback metafields like `shop.metafields.stack_up.volume_offers` are intentionally kept empty `{}` to stay under 10 KB.)*

---

## 2. Complete Metafield Registry (Quick Map)

### A. Offer Rules (Product-Level & Shop-Level)

| Offer Type | Where It Is Saved | Namespace | Key | Type | Used By |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Volume Discounts** | Product | `stack_up` | `volume_tiers` | `json` | `volume-discount` Function & `volume-discount.liquid` |
| **Selected / Add-Ons** | Product | `stack_up` | `selected_offers` | `json` | `selected-products-discount` Function & `selected-products.liquid` |
| **Paired Bundles** | Product | `stack_up` | `paired_bundle` | `json` | `paired-products-discount` Function & `paired-products.liquid` |
| **BOGO / Buy X Get Y** | Product | `stack_up` | `bogo_offer` | `json` | `bogo-discount` Function & `bogo-widget.liquid` |
| **Mix & Match** | Product | `stack_up` | `mix_match_offer` | `json` | `mix-match-discount` Function & `mix-match-widget.liquid` |
| **Product / Flash Sale** | Product | `stack_up` | `product_discount` | `json` | `product-discount` Function & `product-discount.js` |
| **Product / Flash Sale (Storewide / Search)** | Shop | `stack_up` | `product_discount_offers` | `json` | Storewide offers, `pids` for search popup, & announcement bar |
| **Cart Goal** | Shop | `stack_up` | `cart_goal_offers` | `json` | `cart-goal-discount` Function & `cart-goal.js` |

### B. Widget Design Settings (Shop-Level)

| Setting Name | Owner | Namespace | Key | Type |
| :--- | :--- | :--- | :--- | :--- |
| **Volume Widget Design** | Shop | `stack_up` | `volume_widget_settings` | `json` |
| **Selected / Add-Ons Design** | Shop | `stack_up` | `selected_widget_settings` | `json` |
| **Paired Bundle Design** | Shop | `stack_up` | `paired_widget_settings` | `json` |
| **BOGO Widget Design** | Shop | `stack_up` | `bogo_widget_settings` | `json` |
| **Mix & Match Widget Design** | Shop | `stack_up` | `mix_match_widget_settings` | `json` |
| **Cart Goal Bar Design** | Shop | `stack_up` | `cart_goal_widget_settings` | `json` |
| **Product Discount / Badge Design** | Shop | `stack_up` | `product_discount_widget_settings` | `json` |

### C. Global App Control & Functions

| Purpose | Owner | Namespace | Key | Type | Values |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **App Enable / Billing Pause Switch** | Shop | `stack_up` | `stack_up_app_enabled` | `single_line_text_field` | `"true"` or `"false"` |
| **Master Discount Mode** | Discount | `$app:discount` | `function_configuration` | `json` | `{ "mode": "...", "title": "..." }` |

---

## 3. Detailed Schema for Each Offer Metafield

### 1) Volume Discounts (`product.metafields.stack_up.volume_tiers`)
Saved on each participating product. Controls "Buy More, Save More" quantity breaks.

| Key | Meaning | Example |
| :--- | :--- | :--- |
| `id` | Offer ID in database | `"1794807750096"` |
| `t` | Offer title (shown on checkout discount) | `"BUNDLE"` |
| `wt` | Heading shown above widget | `"Buy More, Save More"` |
| `p` | Max discount % (for display) | `20` |
| `vids` | *(Optional)* Eligible variant IDs if merchant picked specific variants. Omitted/empty = all variants allowed | `["49123456789"]` |
| `tiers` | Array of quantity tiers: `mq` (min qty), `d` (discount), `t` (`"P"` percent / `"F"` fixed / `"N"` none), `title`, `s` (pill label), `b` (badge), `df` (`true` if default) | `[{ "mq": 2, "d": 10, "t": "P", "title": "Buy 2", "s": "Save 10%" }]` |

```json
{
  "id": "1794807750096",
  "t": "BLACK FRIDAY SPECIAL OFFER",
  "wt": "Buy More, Save More",
  "p": 20,
  "vids": ["49123456789"],
  "tiers": [
    { "mq": 1, "d": 0, "t": "N", "title": "Buy 1", "s": "Standard", "df": true },
    { "mq": 2, "d": 10, "t": "P", "title": "Buy 2", "s": "Save 10%", "b": "Most popular" },
    { "mq": 3, "d": 20, "t": "P", "title": "Buy 3+", "s": "Save 20%" }
  ]
}
```

---

### 2) Selected Products / Add-Ons (`product.metafields.stack_up.selected_offers`)
Saved on the **Main / Target Product** (where the widget appears). Lists the add-on items that get discounted when bought with this product.

| Key | Meaning | Example |
| :--- | :--- | :--- |
| `id` | Offer ID | `"1794807750096"` |
| `t` | Offer title | `"Frequently Bought Together"` |
| `wt` | Widget heading | `"Special Add-Ons Just for You"` |
| `d` | Discount % on add-on items | `15` |
| `items` | Add-on products: `id`, `vid` (default variant), `vids` (optional allowed variants), `t` (title), `p` (cents), `dp` (discounted cents), `h` (handle), `img`, `q` (min qty), `df` (`true` if pre-checked) | `[...]` |

---

### 3) Paired Bundles (`product.metafields.stack_up.paired_bundle`)
Saved on each **Main Product**. Discount applies when the Main Product and Sub Product are bought together.

| Key | Meaning | Example |
| :--- | :--- | :--- |
| `id` | Offer ID | `"1794807750096"` |
| `t` | Offer title | `"Shirt + Jeans Combo"` |
| `wt` | Widget heading | `"Complete the Look"` |
| `d` | Discount % applied to the pair | `20` |
| `items` | Companion sub-products: `id`, `vid`, `vids`, `t`, `p`, `dp`, `h`, `img`, `df` | `[...]` |

---

### 4) BOGO & Buy X Get Y (`product.metafields.stack_up.bogo_offer`)
Saved on each **Buy Product**.

| Key | Meaning | Example |
| :--- | :--- | :--- |
| `id` | Offer ID | `"1794807750096"` |
| `t` | Offer title | `"Buy 1 Get 1 Free"` |
| `wt` | Widget heading | `"Special BOGO Deal"` |
| `dt` | Deal type: `"BOGO"` or `"BUY_X_GET_Y"` | `"BOGO"` |
| `si` | Same item (`true` = Buy X Get X, `false` = Buy X Get Y) | `true` |
| `bq` / `gq` | Buy quantity / Get quantity | `1` / `1` |
| `dty` / `dv` | Reward discount type (`"P"`, `"F"`, `"FREE"`) and value | `"P"` / `100` |
| `bvids` | *(Optional)* Allowed Buy variant IDs | `["49123456789"]` |
| `rw` | *(If `si` is `false`)* Reward product object (`id`, `vid`, `vids`, `t`, `h`, `p`, `img`) | `{...}` |

---

### 5) Mix & Match / Build a Box (`product.metafields.stack_up.mix_match_offer`)
Saved on anchor/eligible products so shoppers can pick N items from a pool and unlock tiered discounts.

| Key | Meaning | Example |
| :--- | :--- | :--- |
| `id` | Offer ID | `"1794807750096"` |
| `t` | Offer title | `"Build Your Box"` |
| `wt` / `ws` | Widget title / subtitle | `"Build Your Own Bundle"` |
| `min` / `max` | Min & Max items required in box | `3` / `6` |
| `dup` / `mqp` | Allow duplicate items (`true`/`false`) & max qty per item | `true` / `2` |
| `tiers` | Box discount tiers (`items`, `dt` `"P"`/`"F"`, `dv`, `label`) | `[{ "items": 3, "dt": "P", "dv": 10 }]` |
| `pool` / `cols` | Eligible product IDs and collection handles | `["1555..."]` / `["summer"]` |

---

### 6) Product / Flash Sale Discounts
Uses **two** metafields depending on whether the offer is storewide or product-specific:
1. **`product.metafields.stack_up.product_discount`** (Array on each targeted product):
   - Stores `{ id, t, dt ("P"/"F"), dv, s (start ISO), e (end ISO), ab (announcement bar), ap ("ALL"/"TARGET"), at (bar text) }`.
2. **`shop.metafields.stack_up.product_discount_offers`** (Array on Shop):
   - Stores **ALL-store** offers (`apTo: "ALL"`), **Specific Products** offers (`apTo: "PRODUCTS"`, `pids: [...]` up to 200 products so the predictive search popup also shows badges on matching products), or lightweight `barOnly: true` announcement bar entries.

---

### 7) Cart Goal (`shop.metafields.stack_up.cart_goal_offers`)
Saved on **Shop** because Cart Goal applies to the entire cart total.
- Contains active Cart Goal tiers (spend thresholds like `₹2,000` → Free Shipping / % Discount / Fixed Discount / Free Gift product).

---

### 8) Global App Enable & Billing Pause (`shop.metafields.stack_up.stack_up_app_enabled`)
Saved on **Shop** (`"true"` or `"false"`).
- Becomes **`"false"`** if:
  1. The merchant disables the **StackUp Bundles** Theme App Embed in Theme Editor (and loads the app admin), OR
  2. **Billing is paused** (e.g., store crossed `$100` on Free tier without approving usage billing, or merchant clicked **Cancel Plan**).
- Every Shopify Function checks this field first — if `"false"`, all discounts immediately pause without deleting any offers.
