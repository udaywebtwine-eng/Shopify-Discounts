import db from "../db.server";

/**
 * Extracts all products from an offer regardless of its type.
 */
export function getOfferProducts(offer) {
  try {
    if (offer.type === "PAIRED") {
      const p1 = JSON.parse(offer.mainProducts || "[]");
      const p2 = JSON.parse(offer.subProducts || "[]");
      return [...p1, ...p2];
    }
    if (offer.type === "BOGO") {
      const p1 = JSON.parse(offer.mainProducts || "[]");
      const p2 = JSON.parse(offer.subProducts || "[]");
      return [...p1, ...p2];
    }
    if (offer.type === "VOLUME") {
      if (offer.volumeProducts) {
        return JSON.parse(offer.volumeProducts);
      }
      if (offer.configuration) {
        return JSON.parse(offer.configuration)?.volumeProducts || [];
      }
      return [];
    }
    if (offer.type === "CART_GOAL") {
      let giftProds = [];
      try {
        const cfg = typeof offer.configuration === "string" ? JSON.parse(offer.configuration) : offer.configuration;
        const tiers = cfg?.tiers || [];
        tiers.forEach((t) => {
          if (t.freeGift && (t.freeGift.id || t.freeGift.productId)) {
            giftProds.push({
              id: t.freeGift.productId || t.freeGift.id,
              title: t.freeGift.title || "Free Gift",
              image: t.freeGift.image,
            });
          }
        });
      } catch {}
      return giftProds;
    }
    if (offer.type === "MIX_MATCH") {
      try {
        const cfg = typeof offer.configuration === "string" ? JSON.parse(offer.configuration) : offer.configuration;
        const eligible = cfg?.eligibleProducts || [];
        const targets = cfg?.targetProducts || [];
        return [...eligible, ...targets];
      } catch {}
      return [];
    }
    if (offer.type === "PRODUCT_DISCOUNT") {
      try {
        const cfg = typeof offer.configuration === "string" ? JSON.parse(offer.configuration) : offer.configuration;
        return Array.isArray(cfg?.products) ? cfg.products : [];
      } catch {}
      return [];
    }
    // SELECTED
    const p1 = JSON.parse(offer.targetProducts || "[]");
    const p2 = JSON.parse(offer.offeredProducts || offer.products || "[]");
    return [...p1, ...p2];
  } catch {
    return [];
  }
}

/**
 * Returns a Set of product IDs (both full GID and numeric string ID) configured for an offer.
 */
export function getOfferProductIds(offer) {
  const prods = getOfferProducts(offer);
  const idSet = new Set();
  prods.forEach((p) => {
    const rawId = typeof p === "object" ? p?.id : p;
    if (rawId) {
      const fullId = String(rawId).trim();
      const numId = fullId.split("/").pop();
      idSet.add(fullId);
      idSet.add(numId);
      idSet.add(`gid://shopify/Product/${numId}`);
    }
  });
  return idSet;
}

/**
 * Robustly upserts an OrderUsage record.
 * If the Prisma client in server RAM has not yet reloaded the new `purchasedProducts` column,
 * it catches the validation error, saves standard fields, and updates `purchasedProducts` via raw SQL.
 */
export async function safeSaveOrderUsage({
  shop,
  orderId,
  orderName,
  totalPrice,
  discountAmount,
  currency,
  purchasedProducts,
  offerId,
  createdAt,
}) {
  const purchasedProductsStr = typeof purchasedProducts === "string"
    ? purchasedProducts
    : JSON.stringify(purchasedProducts || []);

  const existingUsage = await db.orderUsage.findFirst({
    where: {
      orderId,
      offerId,
    },
  });

  if (existingUsage) {
    try {
      await db.orderUsage.update({
        where: { id: existingUsage.id },
        data: {
          totalPrice,
          discountAmount,
          currency,
          purchasedProducts: purchasedProductsStr,
        },
      });
    } catch (err) {
      if (err?.message?.includes("purchasedProducts")) {
        await db.orderUsage.update({
          where: { id: existingUsage.id },
          data: {
            totalPrice,
            discountAmount,
            currency,
          },
        });
        try {
          await db.$executeRawUnsafe(
            `UPDATE "OrderUsage" SET "purchasedProducts" = $1 WHERE id = $2`,
            purchasedProductsStr,
            existingUsage.id
          );
        } catch (rawErr) {
          console.warn("[safeSaveOrderUsage] Raw SQL update warning:", rawErr.message);
        }
      } else {
        throw err;
      }
    }
  } else {
    try {
      await db.orderUsage.create({
        data: {
          shop,
          orderId,
          orderName,
          totalPrice,
          discountAmount,
          currency,
          purchasedProducts: purchasedProductsStr,
          offerId,
          createdAt: createdAt ? new Date(createdAt) : new Date(),
        },
      });
    } catch (err) {
      if (err?.message?.includes("purchasedProducts")) {
        const created = await db.orderUsage.create({
          data: {
            shop,
            orderId,
            orderName,
            totalPrice,
            discountAmount,
            currency,
            offerId,
            createdAt: createdAt ? new Date(createdAt) : new Date(),
          },
        });
        try {
          await db.$executeRawUnsafe(
            `UPDATE "OrderUsage" SET "purchasedProducts" = $1 WHERE id = $2`,
            purchasedProductsStr,
            created.id
          );
        } catch (rawErr) {
          console.warn("[safeSaveOrderUsage] Raw SQL insert warning:", rawErr.message);
        }
      } else {
        throw err;
      }
    }
  }
}

/**
 * Cleans up any mismatched or false-backfilled orders from the database
 * and recalculates accurate usage count, total revenue, and discount amounts.
 */
export async function cleanupMismatchedOrders(shop) {
  try {
    const shopConditions = [
      { shop },
      { shop: shop.replace(".myshopify.com", "") },
      { shop: `${shop.replace(".myshopify.com", "")}.myshopify.com` },
    ];

    const allOffers = await db.offer.findMany({ where: { OR: shopConditions } });

    for (const offer of allOffers) {
      // Gate 1: Time Boundary check (allow 2 min margin for server clock skew)
      const offerCreatedAt = new Date(offer.createdAt).getTime() - 2 * 60 * 1000;
      const offerProductIds = getOfferProductIds(offer);

      const existingUsages = await db.orderUsage.findMany({
        where: { offerId: offer.id },
      });

      // If in-memory Prisma client did not select purchasedProducts, load via raw SQL
      let rawProductMap = new Map();
      if (existingUsages.some((u) => u.purchasedProducts === undefined) && existingUsages.length > 0) {
        try {
          const rawRows = await db.$queryRawUnsafe(
            `SELECT id, "purchasedProducts" FROM "OrderUsage" WHERE id = ANY($1::text[])`,
            existingUsages.map((u) => u.id)
          );
          rawRows.forEach((r) => rawProductMap.set(r.id, r.purchasedProducts));
        } catch {}
      }

      const invalidUsageIds = [];
      const validUsages = [];

      for (const usage of existingUsages) {
        const usageCreatedAt = new Date(usage.createdAt).getTime();

        // 1. If order was placed BEFORE offer was created, it's a false match!
        if (usageCreatedAt < offerCreatedAt) {
          invalidUsageIds.push(usage.id);
          continue;
        }

        // 2. If purchasedProducts is populated, verify at least one product belongs to this offer (for product-specific offers)
        const prodData = usage.purchasedProducts ?? rawProductMap.get(usage.id);
        if (prodData && offer.type !== "CART_GOAL" && offer.type !== "MIX_MATCH" && offer.type !== "PRODUCT_DISCOUNT" && offerProductIds.size > 0) {
          try {
            const items = JSON.parse(prodData || "[]");
            if (Array.isArray(items) && items.length > 0) {
              const hasOfferProd = items.some((it) => {
                const pid = String(it.productId || "").trim();
                const numId = pid.split("/").pop();
                return offerProductIds.has(pid) || offerProductIds.has(numId);
              });
              if (!hasOfferProd) {
                invalidUsageIds.push(usage.id);
                continue;
              }
            }
          } catch {}
        }

        validUsages.push(usage);
      }

      // Delete invalid records permanently from PostgreSQL
      if (invalidUsageIds.length > 0) {
        await db.orderUsage.deleteMany({
          where: { id: { in: invalidUsageIds } },
        });
      }

      // Recalculate accurate stats (Itemized revenue for product offers, cart total for Cart Goal)
      const newUsageCount = validUsages.length;
      const newRevenue = validUsages.reduce((sum, o) => {
        if (offer.type === "CART_GOAL") {
          return sum + (o.totalPrice || 0);
        }
        const prodData = o.purchasedProducts ?? rawProductMap.get(o.id);
        if (prodData) {
          try {
            const items = typeof prodData === "string" ? JSON.parse(prodData) : prodData;
            if (Array.isArray(items) && items.length > 0) {
              const itemSum = items.reduce((iSum, it) => {
                const price = parseFloat(it.price) || 0;
                const qty = Number(it.quantity) || 1;
                const discount = parseFloat(it.discountAmount) || 0;
                return iSum + Math.max(0, (price * qty) - discount);
              }, 0);
              return sum + itemSum;
            }
          } catch {}
        }
        return sum + (o.totalPrice || 0);
      }, 0);
      const newDiscount = validUsages.reduce((sum, o) => sum + (o.discountAmount || 0), 0);

      await db.offer.update({
        where: { id: offer.id },
        data: {
          usageCount: newUsageCount,
          totalRevenue: newRevenue,
          totalDiscountAmount: newDiscount,
        },
      });
    }
  } catch (err) {
    console.warn("[OrderAudit] Error during cleanupMismatchedOrders:", err);
  }
}

/**
 * Syncs and backfills recent orders from Shopify Admin GraphQL into the PostgreSQL database.
 * Uses 4-gate verification to guarantee exact attribution and persists purchased items.
 */
export async function syncRecentOrdersFromShopify(admin, shop) {
  try {
    const response = await admin.graphql(
      `#graphql
      query GetRecentOrders {
        orders(first: 100, sortKey: CREATED_AT, reverse: true) {
          nodes {
            id
            name
            createdAt
            cancelledAt
            displayFinancialStatus
            totalPriceSet {
              shopMoney {
                amount
                currencyCode
              }
            }
            currentSubtotalPriceSet {
              shopMoney {
                amount
                currencyCode
              }
            }
            totalRefundedSet {
              shopMoney {
                amount
              }
            }
            totalDiscountsSet {
              shopMoney {
                amount
              }
            }
            discountApplications(first: 10) {
              nodes {
                targetSelection
                targetType
                value {
                  ... on PricingPercentageValue {
                    percentage
                  }
                }
                ... on AutomaticDiscountApplication {
                  title
                }
                ... on DiscountCodeApplication {
                  code
                }
                ... on ScriptDiscountApplication {
                  title
                }
                ... on ManualDiscountApplication {
                  title
                }
              }
            }
            lineItems(first: 50) {
              nodes {
                id
                title
                quantity
                customAttributes {
                  key
                  value
                }
                originalUnitPriceSet {
                  shopMoney {
                    amount
                    currencyCode
                  }
                }
                discountedUnitPriceSet {
                  shopMoney {
                    amount
                    currencyCode
                  }
                }
                discountAllocations {
                  allocatedAmountSet {
                    shopMoney {
                      amount
                    }
                  }
                  discountApplication {
                    ... on AutomaticDiscountApplication {
                      title
                    }
                    ... on DiscountCodeApplication {
                      code
                    }
                    ... on ScriptDiscountApplication {
                      title
                    }
                    ... on ManualDiscountApplication {
                      title
                    }
                  }
                }
                product {
                  id
                  title
                }
              }
            }
          }
        }
      }`
    );

    const json = await response.json();
    const orders = json.data?.orders?.nodes || [];

    if (orders.length === 0) return 0;

    const shopConditions = [
      { shop },
      { shop: shop.replace(".myshopify.com", "") },
      { shop: `${shop.replace(".myshopify.com", "")}.myshopify.com` },
    ];

    const allOffers = await db.offer.findMany({ where: { OR: shopConditions } });
    if (allOffers.length === 0) return 0;

    let newlySyncedCount = 0;

    for (const order of orders) {
      const orderNumericId = order.id.split("/").pop();
      const orderIdStr = String(orderNumericId);
      const orderCreatedAt = new Date(order.createdAt).getTime();

      const finStatus = String(order.displayFinancialStatus || "").toUpperCase();
      if (order.cancelledAt || finStatus === "VOIDED" || finStatus === "REFUNDED") {
        await reverseCancelledOrderAnalytics(shop, orderIdStr);
        continue;
      }

      // Extract applied discount titles, codes, and percentages
      const appliedTitles = (order.discountApplications?.nodes || [])
        .map((app) => (app.title || app.code)?.toLowerCase().trim())
        .filter(Boolean);

      const appliedPercentages = (order.discountApplications?.nodes || [])
        .map((app) => (typeof app.value?.percentage === "number" ? app.value.percentage : null))
        .filter((p) => p !== null);

      if (appliedTitles.length === 0 && appliedPercentages.length === 0) continue;

      const orderLines = order.lineItems?.nodes || [];

      // Extract product IDs present in the order's line items
      const orderProductIds = new Set();
      orderLines.forEach((line) => {
        if (line.product?.id) {
          const fullId = String(line.product.id).trim();
          const numId = fullId.split("/").pop();
          orderProductIds.add(fullId);
          orderProductIds.add(numId);
          orderProductIds.add(`gid://shopify/Product/${numId}`);
        }
      });

      const hasMasterSelected = appliedTitles.some((t) => (t.includes("stackup") || t.includes("stack-up")) && t.includes("selected"));
      const hasMasterPaired = appliedTitles.some((t) => (t.includes("stackup") || t.includes("stack-up")) && t.includes("paired"));
      const hasMasterVolume = appliedTitles.some((t) => ((t.includes("stackup") || t.includes("stack-up")) && (t.includes("volume") || t.includes("quantity"))) || t.includes("volume discount") || t.includes("buy more") || t.includes("quantity break"));
      const hasMasterBogo = appliedTitles.some((t) => (t.includes("stackup") || t.includes("stack-up")) && (t.includes("bogo") || t.includes("buy x") || t.includes("buy 1")));
      const hasMasterCartGoal = appliedTitles.some((t) =>
        (t.includes("stackup") || t.includes("stack-up")) && (t.includes("cart goal") || t.includes("cart_goal")) ||
        t.includes("cart goal") ||
        t.includes("free gift") ||
        t.includes("free shipping")
      );
      const hasMasterMixMatch = appliedTitles.some((t) =>
        ((t.includes("stackup") || t.includes("stack-up")) && (t.includes("mix") || t.includes("box"))) ||
        t.includes("mix & match") ||
        t.includes("mix-match") ||
        t.includes("mix and match") ||
        t.includes("build a box") ||
        t.includes("custom box") ||
        t.includes("box") ||
        t.includes("bundle")
      );

      const matchedOffers = [];

      for (const off of allOffers) {
        // GATE 1: Time Boundary (Strict) - Order MUST be created after the offer was created
        const offerCreatedAt = new Date(off.createdAt).getTime() - 2 * 60 * 1000;
        if (orderCreatedAt < offerCreatedAt) {
          continue; // Order existed before offer existed!
        }

        // GATE 2: Product Membership (Strict) - Order MUST contain at least one product configured for this offer
        const offerProductIds = getOfferProductIds(off);
        let hasMatchingProduct = false;

        if (off.type === "CART_GOAL") {
          // Cart Goal is a cart-level storewide spend threshold offer. All products are eligible.
          hasMatchingProduct = true;
        } else if (off.type === "MIX_MATCH") {
          const hasBundleAttr = orderLines.some((line) =>
            (line.customAttributes || []).some((attr) => attr.key === "_stackup_bundle" && String(attr.value).includes("mix_match"))
          );
          if (hasBundleAttr || hasMasterMixMatch) {
            hasMatchingProduct = true;
          } else if (offerProductIds.size > 0) {
            for (const pid of offerProductIds) {
              if (orderProductIds.has(pid)) {
                hasMatchingProduct = true;
                break;
              }
            }
          } else {
            hasMatchingProduct = true;
          }
        } else {
          if (offerProductIds.size === 0) continue;

          for (const pid of offerProductIds) {
            if (orderProductIds.has(pid)) {
              hasMatchingProduct = true;
              break;
            }
          }
        }

        if (!hasMatchingProduct) {
          continue; // Order does not contain any of this offer's products!
        }

        // GATE 3: Title or Master Discount Function Match
        const title = (off.title || "").toLowerCase().trim();
        let widgetTitle = "";
        try {
          const cfg = typeof off.configuration === "string" ? JSON.parse(off.configuration) : off.configuration;
          widgetTitle = (cfg?.widgetTitle || "").toLowerCase().trim();
        } catch {}

        const titleMatches = Boolean(
          (title && appliedTitles.some((t) => t === title || t.includes(title))) ||
          (widgetTitle && appliedTitles.some((t) => t === widgetTitle || t.includes(widgetTitle)))
        );

        let isMatched = false;
        if (titleMatches) {
          isMatched = true;
        } else if (off.type === "PAIRED" && hasMasterPaired && appliedPercentages.includes(off.percentage)) {
          isMatched = true;
        } else if (off.type === "SELECTED" && hasMasterSelected && appliedPercentages.includes(off.percentage)) {
          isMatched = true;
        } else if (off.type === "VOLUME" && hasMasterVolume) {
          isMatched = true;
        } else if (off.type === "BOGO" && hasMasterBogo) {
          isMatched = true;
        } else if (off.type === "MIX_MATCH" && (hasMasterMixMatch || titleMatches)) {
          isMatched = true;
        } else if (off.type === "CART_GOAL" && (hasMasterCartGoal || titleMatches)) {
          isMatched = true;
        }

        if (!isMatched) {
          continue;
        }

        // GATE 4: Line Item Extraction & Product Attribution
        const purchasedItems = [];
        let lineAllocTotal = 0;

        if (off.type === "CART_GOAL") {
          orderLines.forEach((line) => {
            const linePid = line.product?.id ? String(line.product.id).trim() : "";
            const lineNumId = linePid.split("/").pop();
            const lineQty = Number(line.quantity) || 1;
            const unitPrice = parseFloat(
              line.originalUnitPriceSet?.shopMoney?.amount ||
              line.discountedUnitPriceSet?.shopMoney?.amount ||
              0
            );

            let lineDiscount = 0;
            (line.discountAllocations || []).forEach((alloc) => {
              lineDiscount += parseFloat(alloc.allocatedAmountSet?.shopMoney?.amount) || 0;
            });

            lineAllocTotal += lineDiscount;

            purchasedItems.push({
              productId: linePid.startsWith("gid://shopify/Product/") ? linePid : `gid://shopify/Product/${lineNumId}`,
              title: line.title || line.product?.title || "Product",
              quantity: lineQty,
              price: unitPrice,
              discountAmount: lineDiscount,
            });
          });
        } else if (off.type === "MIX_MATCH") {
          orderLines.forEach((line) => {
            const linePid = line.product?.id ? String(line.product.id).trim() : "";
            const lineNumId = linePid.split("/").pop();
            const lineQty = Number(line.quantity) || 1;
            const unitPrice = parseFloat(
              line.originalUnitPriceSet?.shopMoney?.amount ||
              line.discountedUnitPriceSet?.shopMoney?.amount ||
              0
            );

            const hasBundleAttr = (line.customAttributes || []).some(
              (attr) => attr.key === "_stackup_bundle" && String(attr.value).includes("mix_match")
            );

            let lineDiscount = 0;
            (line.discountAllocations || []).forEach((alloc) => {
              lineDiscount += parseFloat(alloc.allocatedAmountSet?.shopMoney?.amount) || 0;
            });

            if (hasBundleAttr || lineDiscount > 0 || offerProductIds.has(linePid) || offerProductIds.has(lineNumId) || offerProductIds.size === 0) {
              lineAllocTotal += lineDiscount;
              purchasedItems.push({
                productId: linePid.startsWith("gid://shopify/Product/") ? linePid : `gid://shopify/Product/${lineNumId}`,
                title: line.title || line.product?.title || "Product",
                quantity: lineQty,
                price: unitPrice,
                discountAmount: lineDiscount,
              });
            }
          });

          if (lineAllocTotal === 0 && purchasedItems.length > 0) {
            lineAllocTotal = parseFloat(order.totalDiscountsSet?.shopMoney?.amount || 0);
          }
        } else {
          orderLines.forEach((line) => {
            const linePid = line.product?.id ? String(line.product.id).trim() : "";
            const lineNumId = linePid.split("/").pop();

            let lineDiscount = 0;
            (line.discountAllocations || []).forEach((alloc) => {
              const appTitle = (alloc.discountApplication?.title || alloc.discountApplication?.code || "")?.toLowerCase().trim();
              if (
                (appTitle && (appTitle === title || appTitle.includes(title))) ||
                (widgetTitle && appTitle && (appTitle === widgetTitle || appTitle.includes(widgetTitle))) ||
                (hasMasterVolume && off.type === "VOLUME") ||
                (hasMasterSelected && off.type === "SELECTED") ||
                (hasMasterPaired && off.type === "PAIRED") ||
                (hasMasterBogo && off.type === "BOGO") ||
                (hasMasterMixMatch && off.type === "MIX_MATCH")
              ) {
                lineDiscount += parseFloat(alloc.allocatedAmountSet?.shopMoney?.amount) || 0;
              }
            });

            if (offerProductIds.has(linePid) || offerProductIds.has(lineNumId) || lineDiscount > 0) {
              const lineQty = Number(line.quantity) || 1;
              const unitPrice = parseFloat(
                line.originalUnitPriceSet?.shopMoney?.amount ||
                line.discountedUnitPriceSet?.shopMoney?.amount ||
                0
              );

              lineAllocTotal += lineDiscount;

              purchasedItems.push({
                productId: linePid.startsWith("gid://shopify/Product/") ? linePid : `gid://shopify/Product/${lineNumId}`,
                title: line.title || line.product?.title || "Product",
                quantity: lineQty,
                price: unitPrice,
                discountAmount: lineDiscount,
              });
            }
          });
        }

        matchedOffers.push({
          offer: off,
          purchasedItems,
          lineAllocTotal,
        });
      }

      if (matchedOffers.length === 0) continue;

      const rawTotal = parseFloat(order.totalPriceSet?.shopMoney?.amount) || 0;
      const totalRefunded = parseFloat(order.totalRefundedSet?.shopMoney?.amount) || 0;
      const currentSubtotal = order.currentSubtotalPriceSet?.shopMoney?.amount;
      const orderNetSubtotal =
        currentSubtotal !== undefined && currentSubtotal !== null
          ? parseFloat(currentSubtotal) || 0
          : Math.max(0, rawTotal - totalRefunded);
      const totalDiscounts = parseFloat(order.totalDiscountsSet?.shopMoney?.amount) || 0;
      const currency =
        order.currentSubtotalPriceSet?.shopMoney?.currencyCode ||
        order.totalPriceSet?.shopMoney?.currencyCode ||
        "USD";

      for (const matched of matchedOffers) {
        let offerDiscount = matched.lineAllocTotal;
        if (matched.offer.type === "CART_GOAL") {
          offerDiscount = totalDiscounts || matched.lineAllocTotal;
        } else if (offerDiscount === 0) {
          offerDiscount = matchedOffers.length === 1 ? totalDiscounts : (totalDiscounts / matchedOffers.length);
        }

        const offerNetTotal = computeAttributedNetForOffer(
          matched.offer.type,
          matched.purchasedItems,
          orderNetSubtotal
        );

        await safeSaveOrderUsage({
          shop,
          orderId: orderIdStr,
          orderName: order.name,
          totalPrice: offerNetTotal,
          discountAmount: offerDiscount,
          currency,
          purchasedProducts: matched.purchasedItems,
          offerId: matched.offer.id,
          createdAt: order.createdAt ? new Date(order.createdAt) : new Date(),
        });

        newlySyncedCount++;
      }
    }

    // Clean up any historical false matches and recalculate stats
    await cleanupMismatchedOrders(shop);

    return newlySyncedCount;
  } catch (err) {
    console.warn("Error running syncRecentOrdersFromShopify:", err);
    return 0;
  }
}

/**
 * Computes net attributed revenue (price * qty - discount) for a single matched offer.
 * Cart Goal uses the full cart subtotal; product-level offers sum only their matched items.
 */
export function computeAttributedNetForOffer(offerType, purchasedItems, orderNetSubtotal) {
  const maxCap = Math.max(0, Number(orderNetSubtotal) || 0);
  if (offerType === "CART_GOAL" || !Array.isArray(purchasedItems) || purchasedItems.length === 0) {
    return Math.round(maxCap * 100) / 100;
  }
  const itemsNet = purchasedItems.reduce((sum, it) => {
    const gross = (Number(it.price) || 0) * (Number(it.quantity) || 1);
    const disc = Number(it.discountAmount) || 0;
    return sum + Math.max(0, gross - disc);
  }, 0);
  return Math.round(Math.min(maxCap, itemsNet) * 100) / 100;
}

/**
 * Computes deduplicated net attributed revenue across all matched offers in one order
 * so Billing never double-counts items and ignores unrelated products in the cart.
 */
export function computeAttributedNetForOrder(matchedOffers, orderNetSubtotal) {
  const maxCap = Math.max(0, Number(orderNetSubtotal) || 0);
  if (!Array.isArray(matchedOffers) || matchedOffers.length === 0) return 0;

  if (matchedOffers.some((m) => m.offer?.type === "CART_GOAL")) {
    return Math.round(maxCap * 100) / 100;
  }

  const seenProducts = new Map();
  for (const m of matchedOffers) {
    for (const it of m.purchasedItems || []) {
      const pid = String(it.productId || it.title || "");
      const gross = (Number(it.price) || 0) * (Number(it.quantity) || 1);
      const disc = Number(it.discountAmount) || 0;
      const net = Math.max(0, gross - disc);
      const prev = seenProducts.get(pid);
      if (prev === undefined || net > prev) {
        seenProducts.set(pid, net);
      }
    }
  }

  if (seenProducts.size === 0) {
    return Math.round(maxCap * 100) / 100;
  }

  let total = 0;
  for (const val of seenProducts.values()) {
    total += val;
  }
  return Math.round(Math.min(maxCap, total) * 100) / 100;
}

/**
 * Removes OrderUsage rows for a cancelled order and recalculates Offer analytics totals.
 */
export async function reverseCancelledOrderAnalytics(shop, orderId) {
  if (!shop || !orderId) return 0;
  const shopConditions = [
    { shop },
    { shop: shop.replace(".myshopify.com", "") },
    { shop: `${shop.replace(".myshopify.com", "")}.myshopify.com` },
  ];

  const deleted = await db.orderUsage.deleteMany({
    where: {
      AND: [{ OR: shopConditions }, { orderId: String(orderId) }],
    },
  });

  if (deleted.count > 0) {
    await cleanupMismatchedOrders(shop);
  }
  return deleted.count;
}

/**
 * Reduces OrderUsage.totalPrice for a refunded order and recalculates Offer analytics totals.
 */
export async function recordRefundAnalytics(shop, orderId, refundAmountShop) {
  const refundAmt = Number(refundAmountShop) || 0;
  if (!shop || !orderId || refundAmt <= 0) return 0;

  const shopConditions = [
    { shop },
    { shop: shop.replace(".myshopify.com", "") },
    { shop: `${shop.replace(".myshopify.com", "")}.myshopify.com` },
  ];

  const rows = await db.orderUsage.findMany({
    where: {
      AND: [{ OR: shopConditions }, { orderId: String(orderId) }],
    },
  });

  if (rows.length === 0) return 0;

  for (const row of rows) {
    const nextTotal = Math.max(0, Math.round((row.totalPrice - refundAmt) * 100) / 100);
    await db.orderUsage.update({
      where: { id: row.id },
      data: { totalPrice: nextTotal },
    });
  }

  await cleanupMismatchedOrders(shop);
  return rows.length;
}
