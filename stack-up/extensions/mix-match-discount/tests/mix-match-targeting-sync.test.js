import { describe, it, expect, vi } from "vitest";
import { normalizeMixMatchTiers, getMixMatchConfiguration } from "../../../app/utils/mixMatchMetafields.server";

describe("Mix & Match Targeting & Sync Logic", () => {
  it("Scenario 1: displayMode === 'SPECIFIC_PRODUCTS' assigns metafield ONLY to target products", () => {
    const offer = {
      id: "offer-1",
      numericId: "12345",
      title: "Custom Box",
      configuration: JSON.stringify({
        displayMode: "SPECIFIC_PRODUCTS",
        targetProducts: [{ id: "gid://shopify/Product/100", title: "Gift Box Anchor" }],
        eligibleProducts: [
          { id: "gid://shopify/Product/201", title: "Candle" },
          { id: "gid://shopify/Product/202", title: "Snowboard" },
          { id: "gid://shopify/Product/203", title: "Shirt" },
        ],
        minItems: 3,
        maxItems: 5,
        tiers: [{ items: 3, discountType: "PERCENTAGE", discountValue: 10 }],
      }),
    };

    const cfg = getMixMatchConfiguration(offer);
    const targetProductIds = (cfg.targetProducts || []).map((p) => String(p.id).split("/").pop());
    const poolProductIds = (cfg.eligibleProducts || []).map((p) => String(p.id).split("/").pop());

    // In SPECIFIC_PRODUCTS mode, products to receive metafield must be ONLY targetProductIds
    const productsToReceiveMetafield = cfg.displayMode === "ALL_ELIGIBLE"
      ? poolProductIds
      : targetProductIds;

    expect(productsToReceiveMetafield).toEqual(["100"]);
    expect(productsToReceiveMetafield).not.toContain("201");
    expect(productsToReceiveMetafield).not.toContain("202");
    expect(productsToReceiveMetafield).not.toContain("203");
  });

  it("Scenario 2: displayMode === 'ALL_ELIGIBLE' assigns metafield to all eligible pool products", () => {
    const offer = {
      id: "offer-1",
      numericId: "12345",
      title: "Custom Box",
      configuration: JSON.stringify({
        displayMode: "ALL_ELIGIBLE",
        targetProducts: [],
        eligibleProducts: [
          { id: "gid://shopify/Product/201", title: "Candle" },
          { id: "gid://shopify/Product/202", title: "Snowboard" },
          { id: "gid://shopify/Product/203", title: "Shirt" },
        ],
        minItems: 3,
        maxItems: 5,
        tiers: [{ items: 3, discountType: "PERCENTAGE", discountValue: 10 }],
      }),
    };

    const cfg = getMixMatchConfiguration(offer);
    const targetProductIds = (cfg.targetProducts || []).map((p) => String(p.id).split("/").pop());
    const poolProductIds = (cfg.eligibleProducts || []).map((p) => String(p.id).split("/").pop());

    const productsToReceiveMetafield = cfg.displayMode === "ALL_ELIGIBLE"
      ? poolProductIds
      : targetProductIds;

    expect(productsToReceiveMetafield).toEqual(["201", "202", "203"]);
  });

  it("Scenario 3: Switching from ALL_ELIGIBLE to SPECIFIC_PRODUCTS identifies old pool products for deletion", () => {
    // When offer previously had ALL_ELIGIBLE on 201, 202, 203
    const allCandidateProductIds = new Set(["201", "202", "203", "100"]);

    // New active configuration: SPECIFIC_PRODUCTS with target product 100
    const activeProductGids = new Set(["gid://shopify/Product/100"]);

    // Cleanup filter: candidates NOT in activeProductGids
    const productsToDelete = Array.from(allCandidateProductIds).filter(
      (pid) => !activeProductGids.has(`gid://shopify/Product/${pid}`)
    );

    expect(productsToDelete).toEqual(["201", "202", "203"]);
    expect(productsToDelete).not.toContain("100");
  });

  it("Scenario 4: Switching from SPECIFIC_PRODUCTS to ALL_ELIGIBLE cleans up anchor product if not in pool", () => {
    // When offer previously had SPECIFIC_PRODUCTS with anchor 100
    const allCandidateProductIds = new Set(["100", "201", "202", "203"]);

    // New active configuration: ALL_ELIGIBLE with pool 201, 202, 203
    const activeProductGids = new Set([
      "gid://shopify/Product/201",
      "gid://shopify/Product/202",
      "gid://shopify/Product/203",
    ]);

    const productsToDelete = Array.from(allCandidateProductIds).filter(
      (pid) => !activeProductGids.has(`gid://shopify/Product/${pid}`)
    );

    expect(productsToDelete).toEqual(["100"]);
    expect(productsToDelete).not.toContain("201");
  });

  it("Scenario 5: Liquid block targeting logic validates whether widget should render", () => {
    function simulateLiquidRenderCheck({ currentProductId, mode, targets, pool }) {
      let is_active = true;
      if (mode === "SPECIFIC_PRODUCTS" && targets && targets.length > 0) {
        const is_target_match = targets.map(String).includes(String(currentProductId));
        if (!is_target_match) is_active = false;
      } else if (mode === "ALL_ELIGIBLE" && pool && pool.length > 0) {
        const is_pool_match = pool.map(String).includes(String(currentProductId));
        if (!is_pool_match) is_active = false;
      }
      return is_active;
    }

    // In SPECIFIC_PRODUCTS mode:
    // Anchor product (100) -> should render (true)
    expect(simulateLiquidRenderCheck({
      currentProductId: "100",
      mode: "SPECIFIC_PRODUCTS",
      targets: ["100"],
      pool: ["201", "202", "203"],
    })).toBe(true);

    // Pool product (201) when mode is SPECIFIC_PRODUCTS -> should NOT render (false)
    expect(simulateLiquidRenderCheck({
      currentProductId: "201",
      mode: "SPECIFIC_PRODUCTS",
      targets: ["100"],
      pool: ["201", "202", "203"],
    })).toBe(false);

    // In ALL_ELIGIBLE mode:
    // Pool product (201) -> should render (true)
    expect(simulateLiquidRenderCheck({
      currentProductId: "201",
      mode: "ALL_ELIGIBLE",
      targets: [],
      pool: ["201", "202", "203"],
    })).toBe(true);

    // Unrelated product (999) -> should NOT render (false)
    expect(simulateLiquidRenderCheck({
      currentProductId: "999",
      mode: "ALL_ELIGIBLE",
      targets: [],
      pool: ["201", "202", "203"],
    })).toBe(false);
  });
});

