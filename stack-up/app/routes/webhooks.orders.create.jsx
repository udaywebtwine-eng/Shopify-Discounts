import { authenticate } from "../shopify.server";
import db from "../db.server";
import { getOfferProductIds, safeSaveOrderUsage, cleanupMismatchedOrders } from "../utils/orders.server";

export const action = async ({ request }) => {
  console.log("-------------------> 🔔 [Webhook: orders/create] Incoming POST request received!");
  let payload, topic, shop;
  try {
    const auth = await authenticate.webhook(request);
    payload = auth.payload;
    topic = auth.topic;
    shop = auth.shop;
  } catch (authErr) {
    console.error("-------------------> ❌ [Webhook: orders/create] Authenticate webhook failed:", authErr);
    return new Response();
  }

  console.log("-------------------> ====================================================");
  console.log(`-------------------> 🔔 [Webhook: ${topic}] Received order for shop: ${shop}`);
  console.log(`------------------->   Order ID: ${payload?.id}, Name: ${payload?.name}`);
  console.log(`------------------->   Total Price: ${payload?.total_price}, Total Discounts: ${payload?.total_discounts}`);

  if (!payload || !payload.id) {
    console.log("-------------------> [Webhook: orders/create] No valid payload received.");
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
    return new Response();
  }

  if (allOffers.length === 0) {
    console.log("-------------------> [Webhook: orders/create] No Offers found in DB for shop:", shop);
    return new Response();
  }

  const orderTime = payload.created_at ? new Date(payload.created_at).getTime() : Date.now();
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
      // For Mix & Match, check bundle line item property, applied discount, or matching products
      const hasBundleProp = orderLines.some((item) =>
        (item.properties || []).some(
          (p) => (p.name === "_stackup_bundle" || p.key === "_stackup_bundle") && String(p.value).includes("mix_match")
        )
      );
      if (hasBundleProp || hasMasterMixMatch) {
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
    const title = (off.title || "").toLowerCase().trim();
    let widgetTitle = "";
    try {
      const cfg = typeof off.configuration === "string" ? JSON.parse(off.configuration) : off.configuration;
      widgetTitle = (cfg?.widgetTitle || "").toLowerCase().trim();
    } catch {
      widgetTitle = "";
    }

    const titleMatches = Boolean(
      (title && (appliedTitles.some((t) => t === title || t.includes(title)) || appliedCodes.includes(title))) ||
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
    } else if (off.type === "PRODUCT_DISCOUNT" && (hasMasterProductDiscount || titleMatches)) {
      isMatched = true;
    }

    if (!isMatched) {
      continue;
    }

    // GATE 4: Line Item Extraction & Product Attribution
    const purchasedItems = [];
    let offerAllocatedDiscount = 0;

    if (off.type === "CART_GOAL") {
      orderLines.forEach((item) => {
        const pid = item.product_id ? String(item.product_id).trim() : "";
        const gid = pid.startsWith("gid://shopify/Product/") ? pid : `gid://shopify/Product/${pid}`;
        const itemQty = Number(item.quantity) || 1;
        const unitPrice = parseFloat(item.price) || 0;

        let lineDiscount = 0;
        if (Array.isArray(item.discount_allocations)) {
          for (const alloc of item.discount_allocations) {
            lineDiscount += parseFloat(alloc.amount) || 0;
          }
        }
        offerAllocatedDiscount += lineDiscount;

        purchasedItems.push({
          productId: gid,
          title: item.title || "Product",
          quantity: itemQty,
          price: unitPrice,
          discountAmount: lineDiscount,
        });
      });

      if (offerAllocatedDiscount === 0) {
        offerAllocatedDiscount = parseFloat(payload.total_discounts) || 0;
      }
    } else if (off.type === "MIX_MATCH") {
      orderLines.forEach((item) => {
        const pid = item.product_id ? String(item.product_id).trim() : "";
        const gid = pid.startsWith("gid://shopify/Product/") ? pid : `gid://shopify/Product/${pid}`;
        const itemQty = Number(item.quantity) || 1;
        const unitPrice = parseFloat(item.price) || 0;

        const hasBundleProp = (item.properties || []).some(
          (p) => (p.name === "_stackup_bundle" || p.key === "_stackup_bundle") && String(p.value).includes("mix_match")
        );

        let lineDiscount = 0;
        if (Array.isArray(item.discount_allocations)) {
          for (const alloc of item.discount_allocations) {
            lineDiscount += parseFloat(alloc.amount) || 0;
          }
        }

        if (hasBundleProp || lineDiscount > 0 || offerProductIds.has(pid) || offerProductIds.has(gid) || offerProductIds.size === 0) {
          offerAllocatedDiscount += lineDiscount;
          purchasedItems.push({
            productId: gid,
            title: item.title || "Product",
            quantity: itemQty,
            price: unitPrice,
            discountAmount: lineDiscount,
          });
        }
      });

      if (offerAllocatedDiscount === 0) {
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
        const gid = `gid://shopify/Product/${pid}`;

        let lineDiscount = 0;
        let strictMatchedDiscount = 0;
        if (Array.isArray(item.discount_allocations)) {
          for (const alloc of item.discount_allocations) {
            const amt = parseFloat(alloc.amount) || 0;
            if (matchedAppIndices.size === 0 || matchedAppIndices.has(alloc.discount_application_index)) {
              lineDiscount += amt;
            }
            if (matchedAppIndices.size > 0 && matchedAppIndices.has(alloc.discount_application_index)) {
              strictMatchedDiscount += amt;
            }
          }
        }

        if (offerProductIds.has(pid) || offerProductIds.has(gid) || strictMatchedDiscount > 0) {
          const itemQty = Number(item.quantity) || 1;
          const unitPrice = parseFloat(item.price) || 0;

          offerAllocatedDiscount += lineDiscount;

          purchasedItems.push({
            productId: gid,
            title: item.title || "Product",
            quantity: itemQty,
            price: unitPrice,
            discountAmount: lineDiscount,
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
    console.log("-------------------> [Webhook: orders/create] No matching Offer found for this order's discounts.");
    return new Response();
  }

  console.log(`-------------------> 🎯 [Webhook: orders/create] Matched ${matchedOffers.length} offers for ${payload.name}:`, matchedOffers.map((m) => m.offer.title).join(", "));

  const totalPrice = parseFloat(payload.total_price) || 0;
  const totalDiscounts = parseFloat(payload.total_discounts) || 0;
  const currency = payload.currency || "USD";

  try {
    for (const matched of matchedOffers) {
      let finalDiscount = matched.offerDiscount;
      if (finalDiscount === 0) {
        finalDiscount = matchedOffers.length === 1 ? totalDiscounts : (totalDiscounts / matchedOffers.length);
      }

      await safeSaveOrderUsage({
        shop,
        orderId: orderIdStr,
        orderName: payload.name || `#${payload.order_number || payload.id}`,
        totalPrice,
        discountAmount: finalDiscount,
        currency,
        purchasedProducts: matched.purchasedItems,
        offerId: matched.offer.id,
        createdAt: payload.created_at ? new Date(payload.created_at) : new Date(),
      });
    }

    // Audit to guarantee numbers match perfectly
    await cleanupMismatchedOrders(shop);

    console.log(`-------------------> 💾 [Webhook: orders/create] Successfully recorded order for ${matchedOffers.length} offers!`);
    console.log("-------------------> ====================================================");
  } catch (dbErr) {
    console.error("-------------------> [Webhook: orders/create] Failed to record order in DB:", dbErr);
  }

  return new Response();
};
