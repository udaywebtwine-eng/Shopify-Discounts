-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Offer" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "discountId" TEXT NOT NULL,
    "numericId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "widgetTitle" TEXT,
    "percentage" DOUBLE PRECISION DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "combinesWithOrder" BOOLEAN NOT NULL DEFAULT false,
    "combinesWithProduct" BOOLEAN NOT NULL DEFAULT false,
    "combinesWithShipping" BOOLEAN NOT NULL DEFAULT false,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "mainProducts" TEXT,
    "subProducts" TEXT,
    "targetProducts" TEXT,
    "offeredProducts" TEXT,
    "volumeProducts" TEXT,
    "volumeTiers" TEXT,
    "configuration" TEXT,
    "usageCount" INTEGER NOT NULL DEFAULT 0,
    "totalRevenue" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "totalDiscountAmount" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Offer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderUsage" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderName" TEXT,
    "totalPrice" DOUBLE PRECISION NOT NULL,
    "discountAmount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "purchasedProducts" TEXT,
    "offerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfferAnalyticsDaily" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "cartClicks" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OfferAnalyticsDaily_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Offer_discountId_key" ON "Offer"("discountId");

-- CreateIndex
CREATE INDEX "Offer_shop_type_status_idx" ON "Offer"("shop", "type", "status");

-- CreateIndex
CREATE INDEX "Offer_shop_createdAt_idx" ON "Offer"("shop", "createdAt");

-- CreateIndex
CREATE INDEX "Offer_shop_numericId_idx" ON "Offer"("shop", "numericId");

-- CreateIndex
CREATE INDEX "OrderUsage_shop_createdAt_idx" ON "OrderUsage"("shop", "createdAt");

-- CreateIndex
CREATE INDEX "OrderUsage_offerId_createdAt_idx" ON "OrderUsage"("offerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrderUsage_orderId_offerId_key" ON "OrderUsage"("orderId", "offerId");

-- CreateIndex
CREATE INDEX "OfferAnalyticsDaily_shop_date_idx" ON "OfferAnalyticsDaily"("shop", "date");

-- CreateIndex
CREATE INDEX "OfferAnalyticsDaily_offerId_date_idx" ON "OfferAnalyticsDaily"("offerId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "OfferAnalyticsDaily_shop_offerId_date_key" ON "OfferAnalyticsDaily"("shop", "offerId", "date");

-- AddForeignKey
ALTER TABLE "OrderUsage" ADD CONSTRAINT "OrderUsage_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferAnalyticsDaily" ADD CONSTRAINT "OfferAnalyticsDaily_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

