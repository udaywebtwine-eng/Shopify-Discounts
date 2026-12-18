import { authenticate, unauthenticated } from "../shopify.server";
import db from "../db.server";
import {
  getOfferProductIds,
  safeSaveOrderUsage,
  computeAttributedNetForOffer,
  computeAttributedNetForOrder,
} from "../utils/orders.server";
import { recordOrderForBilling } from "../utils/billing.server";

export const action = async ({ request }) => {
  let payload, shop;
  try {
    const auth = await authenticate.webhook(request);
    console.log(`[Webhook] Received ORDERS_CREATE for ${auth.shop}`);
    payload = auth.payload;
    shop = auth.shop;
  } catch (authErr) {
    console.error("-------------------> ❌ [Webhook: orders/create] Authenticate webhook failed:", authErr);
    return new Response();
  }

  if (!payload || !payload.id) {
    return new Response();
  }

  const orderIdStr = String(payload.id);

  // Extract all applied discount titles, descriptions, codes & percentages
  const appliedTitles = (payload.discount_applications || [])
    .map((app) => (app.title || app.description || app.code)?.toLowerCase().trim())
    .filter(Boolean);

  const appliedCodes = (payload.discount_codes || [])
    .map((c) => c.code?.toLowerCase().trim())
    .filter(Boolean);

  const appliedPercentages = (payload.discount_applications || [])
    .map((app) => parseFloat(app.value))
    .filter((v) => !isNaN(v) && v > 0);

  const orderLines = payload.line_items || [];

  // Extract product IDs present in the order
  const orderProductIds = new Set();
  orderLines.forEach((item) => {
    if (item.product_id) {
      const pid = String(item.product_id).trim();
      orderProductIds.add(pid);
      orderProductIds.add(`gid://shopify/Product/${pid}`);
    }
  });

  // Find all offers for this shop
  let allOffers = [];
  try {
    const shopConditions = [
      { shop },
      { shop: shop.replace(".myshopify.com", "") },
      { shop: `${shop.replace(".myshopify.com", "")}.myshopify.com` },
    ];
    allOffers = await db.offer.findMany({
      where: { OR: shopConditions },
    });
  } catch (err) {
    console.error("-------------------> [Webhook: orders/create] DB query error:", err);
    return new Response("Internal error", { status: 500 });
  }

  if (allOffers.length === 0) {
    return new Response();
  }

  const orderTime = payload.created_at ? new Date(payload.created_at).getTime() : Date.now();
  const hasStackupOrderMarker =
    (Array.isArray(payload.note_attributes) &&
      payload.note_attributes.some((a) => String(a?.name || a?.key || "") === "_stackup_embed_active")) ||
    orderLines.some((item) =>
      Array.isArray(item.properties) &&
      item.properties.some((p) => String(p?.name || p?.key || "") === "_stackup_bundle")
    );
  const hasMixMatchBundleProp = orderLines.some((item) =>
    Array.isArray(item.properties) &&
    item.properties.some(
      (p) => String(p?.name || p?.key || "") === "_stackup_bundle" && String(p?.value || "").includes("mix_match")
    )
  );
  const hasMasterSelected = appliedTitles.some((t) => (t.includes("stackup") || t.includes("stack-up")) && t.includes("selected"));
  const hasMasterPaired = appliedTitles.some((t) => (t.includes("stackup") || t.includes("stack-up")) && t.includes("paired"));
  const hasMasterVolume = appliedTitles.some(
    (t) =>
      ((t.includes("stackup") || t.includes("stack-up")) && (t.includes("volume") || t.includes("quantity"))) ||
      (hasStackupOrderMarker && (t.includes("volume discount") || t.includes("buy more") || t.includes("quantity break")))
  );
  const hasMasterBogo = appliedTitles.some((t) => (t.includes("stackup") || t.includes("stack-up")) && (t.includes("bogo") || t.includes("buy x") || t.includes("buy 1")));
  const hasMasterCartGoal = appliedTitles.some((t) =>
    ((t.includes("stackup") || t.includes("stack-up")) && (t.includes("cart goal") || t.includes("cart_goal"))) ||
    (hasStackupOrderMarker && (t.includes("cart goal") || t.includes("free gift") || t.includes("free shipping")))
  );
  const hasMasterMixMatch =
    hasMixMatchBundleProp ||
    appliedTitles.some((t) => (t.includes("stackup") || t.includes("stack-up")) && t.includes("mix"));
  const hasMasterProductDiscount = appliedTitles.some((t) =>
    (t.includes("stackup") || t.includes("stack-up")) && t.includes("product discount")
  );

  const matchedOffers = [];

  for (const off of allOffers) {
    // GATE 1: Time Boundary (Strict) - Order MUST be created after the offer was created
    const offerTime = new Date(off.createdAt).getTime() - 2 * 60 * 1000;
    if (orderTime < offerTime) {
      continue;
    }

    // GATE 2: Product Membership (Strict) - Order MUST contain at least one product configured for this offer
    const offerProductIds = getOfferProductIds(off);
    let hasMatchingProduct = false;

    if (off.type === "CART_GOAL") {
      // Cart Goal is a cart-level storewide spend threshold offer. All products are eligible.
      hasMatchingProduct = true;
    } else if (off.type === "PRODUCT_DISCOUNT") {
      try {
        const cfg = typeof off.configuration === "string" ? JSON.parse(off.configuration) : (off.configuration || {});
        const applyTo = String(cfg.applyTo || "ALL").toUpperCase();
        if (applyTo === "ALL" || applyTo === "COLLECTIONS") {
          hasMatchingProduct = true;
        } else if (offerProductIds.size > 0) {
          for (const pid of offerProductIds) {
            if (orderProductIds.has(pid)) {
              hasMatchingProduct = true;
              break;
            }
          }
        }
      } catch {
        hasMatchingProduct = true;
      }
    } else if (off.type === "MIX_MATCH") {
      // For Mix & Match, check bundle line item property or matching products
      if (hasMixMatchBundleProp) {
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
      continue;
    }

    // GATE 3: Title or Master Discount Function Match
    const getOfferTitles = (offerObj) => {
      const t = (offerObj.title || "").toLowerCase().trim();
      let wt = "";
      try {
        const cfg = typeof offerObj.configuration === "string" ? JSON.parse(offerObj.configuration) : offerObj.configuration;
        wt = (cfg?.widgetTitle || "").toLowerCase().trim();
      } catch {
        wt = "";
      }
      return { t, wt };
    };

    const doesOfferTitleMatch = (offerObj) => {
      const { t, wt } = getOfferTitles(offerObj);
      return Boolean(
        (t && (appliedTitles.some((at) => at === t || at.includes(t)) || appliedCodes.includes(t))) ||
        (wt && appliedTitles.some((at) => at === wt || at.includes(wt)))
      );
    };

    const { t: title } = getOfferTitles(off);
    const titleMatches = doesOfferTitleMatch(off);
    const sameTypeMatchedByTitle = !titleMatches && allOffers.some((o2) => o2.id !== off.id && o2.type === off.type && doesOfferTitleMatch(o2));

    let isMatched = false;
    if (titleMatches) {
      isMatched = true;
    } else if (!sameTypeMatchedByTitle) {
      if (off.type === "PAIRED" && hasMasterPaired && appliedPercentages.includes(off.percentage)) {
        isMatched = true;
      } else if (off.type === "SELECTED" && hasMasterSelected && appliedPercentages.includes(off.percentage)) {
        isMatched = true;
      } else if (off.type === "VOLUME" && hasMasterVolume) {
        isMatched = true;
      } else if (off.type === "BOGO" && hasMasterBogo) {
        isMatched = true;
      } else if (off.type === "MIX_MATCH" && hasMasterMixMatch) {
        isMatched = true;
      } else if (off.type === "CART_GOAL" && hasMasterCartGoal) {
        isMatched = true;
      } else if (off.type === "PRODUCT_DISCOUNT" && hasMasterProductDiscount) {
        isMatched = true;
      }
    }

    if (!isMatched) {
      continue;
    }

    // GATE 4: Line Item Extraction & Product Attribution
    const purchasedItems = [];
    let offerAllocatedDiscount = 0;

    if (off.type === "CART_GOAL") {
      const cgMatchedIndices = new Set();
      if (Array.isArray(payload.discount_applications)) {
        payload.discount_applications.forEach((app, idx) => {
          const t = (app.title || app.description || app.code || "")?.toLowerCase().trim();
          if ((title && (t === title || t.includes(title))) || t.includes("cart goal") || t.includes("free gift")) {
            cgMatchedIndices.add(idx);
          }
        });
      }

      orderLines.forEach((item) => {
        const pid = item.product_id ? String(item.product_id).trim() : "";
        const gid = pid.startsWith("gid://shopify/Product/") ? pid : `gid://shopify/Product/${pid}`;
        const itemQty = Number(item.quantity) || 1;
        const unitPrice = parseFloat(item.price) || 0;

        let lineDiscount = 0;
        if (Array.isArray(item.discount_allocations)) {
          for (const alloc of item.discount_allocations) {
            if (cgMatchedIndices.size === 0 || cgMatchedIndices.has(alloc.discount_application_index)) {
              lineDiscount += parseFloat(alloc.amount) || 0;
            }
          }
        }
        offerAllocatedDiscount += lineDiscount;

        purchasedItems.push({
          lineItemId: item.id ? String(item.id) : "",
          variantId: item.variant_id ? String(item.variant_id) : "",
          productId: gid,
          title: item.title || "Product",
          quantity: itemQty,
          price: unitPrice,
          discountAmount: lineDiscount,
        });
      });

      if (offerAllocatedDiscount === 0 && cgMatchedIndices.size === 0) {
        offerAllocatedDiscount = parseFloat(payload.total_discounts) || 0;
      }
    } else {
      // Check line item discount allocations matching offer title or master discount type
      const matchedAppIndices = new Set();
      if (Array.isArray(payload.discount_applications)) {
        payload.discount_applications.forEach((app, idx) => {
          const t = (app.title || app.description || app.code || "")?.toLowerCase().trim();
          if (title && (t === title || t.includes(title))) {
            matchedAppIndices.add(idx);
          } else if (off.type === "PAIRED" && (t.includes("paired") || (t.includes("stackup") && appliedPercentages.includes(off.percentage)))) {
            matchedAppIndices.add(idx);
          } else if (off.type === "SELECTED" && (t.includes("selected") || (t.includes("stackup") && appliedPercentages.includes(off.percentage)))) {
            matchedAppIndices.add(idx);
          } else if (off.type === "VOLUME" && (t.includes("volume") || t.includes("quantity") || t.includes("buy more"))) {
            matchedAppIndices.add(idx);
          } else if (off.type === "BOGO" && (t.includes("bogo") || t.includes("buy x") || t.includes("buy 1") || (t.includes("buy") && t.includes("get")))) {
            matchedAppIndices.add(idx);
          } else if (off.type === "MIX_MATCH" && (t.includes("mix") || t.includes("box"))) {
            matchedAppIndices.add(idx);
          } else if (off.type === "PRODUCT_DISCOUNT" && t.includes("product discount")) {
            matchedAppIndices.add(idx);
          }
        });
      }

      orderLines.forEach((item) => {
        const pid = item.product_id ? String(item.product_id).trim() : "";
        const gid = pid.startsWith("gid://shopify/Product/") ? pid : `gid://shopify/Product/${pid}`;
        const hasBundleProp = off.type === "MIX_MATCH" && (item.properties || []).some(
          (p) => (p.name === "_stackup_bundle" || p.key === "_stackup_bundle") && String(p.value).includes("mix_match")
        );

        let lineDiscount = 0;
        let strictMatchedDiscount = 0;
        let otherOfferDiscount = 0;
        if (Array.isArray(item.discount_allocations)) {
          for (const alloc of item.discount_allocations) {
            const amt = parseFloat(alloc.amount) || 0;
            if (matchedAppIndices.size === 0 || matchedAppIndices.has(alloc.discount_application_index)) {
              lineDiscount += amt;
            }
            if (matchedAppIndices.size > 0) {
              if (matchedAppIndices.has(alloc.discount_application_index)) {
                strictMatchedDiscount += amt;
              } else {
                otherOfferDiscount += amt;
              }
            }
          }
        }

        const isOfferProduct = offerProductIds.has(pid) || offerProductIds.has(gid);
        const includeLine = matchedAppIndices.size > 0
          ? (strictMatchedDiscount > 0 || (otherOfferDiscount === 0 && (isOfferProduct || hasBundleProp)))
          : (hasBundleProp || isOfferProduct || (off.type === "MIX_MATCH" && (lineDiscount > 0 || offerProductIds.size === 0)));

        if (includeLine) {
          const itemQty = Number(item.quantity) || 1;
          const unitPrice = parseFloat(item.price) || 0;
          const attributedDiscount = matchedAppIndices.size > 0 ? strictMatchedDiscount : lineDiscount;

          offerAllocatedDiscount += attributedDiscount;

          purchasedItems.push({
            lineItemId: item.id ? String(item.id) : "",
            variantId: item.variant_id ? String(item.variant_id) : "",
            productId: gid,
            title: item.title || "Product",
            quantity: itemQty,
            price: unitPrice,
            discountAmount: attributedDiscount,
          });
        }
      });

      // If line item allocations weren't indexed by Shopify, distribute discount proportionally
      if (offerAllocatedDiscount === 0 && purchasedItems.length > 0) {
        const totalLineAmount = purchasedItems.reduce((sum, it) => sum + (it.price * it.quantity), 0);
        const effectiveDiscount = matchedOffers.length === 1 ? (parseFloat(payload.total_discounts) || 0) : 0;
        if (effectiveDiscount > 0 && totalLineAmount > 0) {
          purchasedItems.forEach((it) => {
            const lineTotal = it.price * it.quantity;
            it.discountAmount = (lineTotal / totalLineAmount) * effectiveDiscount;
          });
          offerAllocatedDiscount = effectiveDiscount;
        }
      }
    }

    matchedOffers.push({
      offer: off,
      purchasedItems,
      offerDiscount: offerAllocatedDiscount,
    });
  }

  if (matchedOffers.length === 0) {
    return new Response();
  }

  const totalPriceRaw = parseFloat(payload.total_price) || 0;
  const totalDiscounts = parseFloat(payload.total_discounts) || 0;
  const currency =
    payload.subtotal_price_set?.shop_money?.currency_code ||
    payload.total_price_set?.shop_money?.currency_code ||
    payload.currency ||
    "USD";
  const netSubtotal =
    parseFloat(payload.current_subtotal_price_set?.shop_money?.amount) ||
    parseFloat(payload.subtotal_price_set?.shop_money?.amount) ||
    parseFloat(payload.current_subtotal_price) ||
    parseFloat(payload.subtotal_price) ||
    Math.max(0, totalPriceRaw - (parseFloat(payload.total_tax) || 0));

  try {
    for (const matched of matchedOffers) {
      let finalDiscount = matched.offerDiscount;
      if (finalDiscount === 0) {
        finalDiscount = matchedOffers.length === 1 ? totalDiscounts : (totalDiscounts / matchedOffers.length);
      }

      const offerNetTotal = computeAttributedNetForOffer(
        matched.offer.type,
        matched.purchasedItems,
        netSubtotal
      );

      await safeSaveOrderUsage({
        shop,
        orderId: orderIdStr,
        orderName: payload.name || `#${payload.order_number || payload.id}`,
        totalPrice: offerNetTotal,
        discountAmount: finalDiscount,
        currency,
        purchasedProducts: matched.purchasedItems,
        offerId: matched.offer.id,
        createdAt: payload.created_at ? new Date(payload.created_at) : new Date(),
      });

      // Recalculate totals only for the matched offer using a single SQL aggregate
      const agg = await db.orderUsage.aggregate({
        where: { offerId: matched.offer.id },
        _count: { _all: true },
        _sum: {
          totalPrice: true,
          discountAmount: true,
        },
      });

      await db.offer.update({
        where: { id: matched.offer.id },
        data: {
          usageCount: agg._count?._all || 0,
          totalRevenue: agg._sum?.totalPrice || 0,
          totalDiscountAmount: agg._sum?.discountAmount || 0,
        },
      });
    }

    // Record billing revenue using matched StackUp items only (Paid immediately; COD as PENDING_COD)
    const billingNetAmount = computeAttributedNetForOrder(matchedOffers, netSubtotal);
    const finStatus = String(payload.financial_status || "").toLowerCase();
    const isPaid = finStatus === "paid";

    let admin = null;
    try {
      const ctx = await unauthenticated.admin(shop);
      admin = ctx?.admin || null;
    } catch (adminErr) {
      console.warn("[Webhook: orders/create] Could not load admin client for billing:", adminErr?.message || adminErr);
    }

    await recordOrderForBilling(admin, shop, {
      orderId: orderIdStr,
      netShopAmount: billingNetAmount,
      shopCurrency: currency,
      isPaid,
    });
  } catch (dbErr) {
    console.error("-------------------> [Webhook: orders/create] Failed to record order in DB:", dbErr);
    return new Response("Internal error", { status: 500 });
  }

  return new Response();
};
