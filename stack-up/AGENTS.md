# StackUp — Shopify App Development Guide

This app is built with **React Router v7**, **Prisma + PostgreSQL**, **Shopify App Bridge**, **Polaris Web Components (`s-*`)**, **Shopify Functions**, and a **Theme App Extension**.

## Key Architecture & Files
- **Database:** PostgreSQL via Prisma (`prisma/schema.prisma`, migrations in `prisma/migrations/`).
- **Theme Extension JS:** Source files live in `theme-extension-src/*.js` and bundle into `extensions/stack-up-theme-extension/assets/` via `npm run build:theme-js` (always rebuild after editing `theme-extension-src/`).
- **Metafields Architecture:** Always consult [METAFIELDS_SCHEMA.md](./METAFIELDS_SCHEMA.md) before reading, writing, or updating discount metafields. Offer rules are sharded onto `product.metafields.stack_up.*` (plus `cart_goal_offers` / `product_discount_offers` on `shop`) to stay well below Shopify Functions' 10 KB input limit.
- **GraphiQL Testing:** Use [SHOPIFY_GRAPHQL_QUERIES.md](./SHOPIFY_GRAPHQL_QUERIES.md) for copy-paste queries to inspect metafields, active discounts, and live usage billing records.

## Billing & Order Rules (`app/utils/billing.server.js`)
- **Model:** Revenue-based Shopify Usage Billing (`$29.99 USD` cap / 30-day cycle): Free up to `$100`, Starter `$9.99` (`$100–$1,000`), Growth `$19.99` (`$1,000–$5,000`), Pro `$29.99` (`$5,000+`).
- **Paid-Only Attribution:** Only `financial_status === "paid"` orders count toward `cycleRevenueUsd` (`orders/create` and `orders/paid`). Unpaid / COD / manual / `partially_paid` orders are saved as `PENDING_COD` until `orders/paid` fires.
- **Cancellations:** Only `PENDING_COD` orders are marked `CANCELLED` on `orders/cancelled`; once an order is `PAID`, it stays locked in (no partial refund or exchange reversal).

## Verification Commands
- `npm run build` (bundles theme JS + React Router client/SSR)
- `npm run typecheck` (`react-router typegen && tsc --noEmit`)
- `npx eslint <files>`

Use the [Shopify AI Toolkit](https://shopify.dev/docs/apps/build/ai-toolkit) for all Shopify API and platform work. If missing, install it in the agent host per that page (or `npx skills add Shopify/shopify-ai-toolkit --list` for skill-compatible hosts) — do not add tooling to this repo.
