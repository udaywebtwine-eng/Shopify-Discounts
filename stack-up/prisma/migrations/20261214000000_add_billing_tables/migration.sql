-- CreateTable
CREATE TABLE IF NOT EXISTS "ShopBilling" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "subscriptionId" TEXT,
    "usageLineItemId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'FREE_ACTIVE',
    "cappedAmountUsd" DOUBLE PRECISION NOT NULL DEFAULT 29.99,
    "currentTier" TEXT NOT NULL DEFAULT 'FREE',
    "cycleRevenueUsd" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "cycleChargedUsd" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "currentPeriodStart" TIMESTAMP(3),
    "currentPeriodEnd" TIMESTAMP(3),
    "billingPaused" BOOLEAN NOT NULL DEFAULT false,
    "installed" BOOLEAN NOT NULL DEFAULT true,
    "test" BOOLEAN NOT NULL DEFAULT false,
    "lastInstalledAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "lastUninstalledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShopBilling_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AttributedBillingOrder" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "shopCurrency" TEXT NOT NULL DEFAULT 'USD',
    "netAmountShop" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "netAmountUsd" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "status" TEXT NOT NULL DEFAULT 'PENDING_COD',
    "cycleEnd" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttributedBillingOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BillingUsageCharge" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "cycleEnd" TIMESTAMP(3) NOT NULL,
    "tier" TEXT NOT NULL,
    "targetTotalUsd" DOUBLE PRECISION NOT NULL,
    "deltaAmountUsd" DOUBLE PRECISION NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "shopifyUsageRecordId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BillingUsageCharge_pkey" PRIMARY KEY ("id")
);

-- Clean up legacy refund table/column if previously pushed
ALTER TABLE "AttributedBillingOrder" DROP COLUMN IF EXISTS "refundedUsd";
DROP TABLE IF EXISTS "BillingRefundLog";

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ShopBilling_shop_key" ON "ShopBilling"("shop");
CREATE INDEX IF NOT EXISTS "AttributedBillingOrder_shop_status_idx" ON "AttributedBillingOrder"("shop", "status");
CREATE INDEX IF NOT EXISTS "AttributedBillingOrder_shop_cycleEnd_idx" ON "AttributedBillingOrder"("shop", "cycleEnd");
CREATE UNIQUE INDEX IF NOT EXISTS "AttributedBillingOrder_shop_orderId_key" ON "AttributedBillingOrder"("shop", "orderId");
CREATE UNIQUE INDEX IF NOT EXISTS "BillingUsageCharge_idempotencyKey_key" ON "BillingUsageCharge"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "BillingUsageCharge_shop_cycleEnd_idx" ON "BillingUsageCharge"("shop", "cycleEnd");

