import { describe, it, expect } from "vitest";
import { cartLinesDiscountsGenerateRun } from "../src/cart_lines_discounts_generate_run.js";

describe("Mix & Match / Build a Box Discount Function Tests", () => {
  const buildInput = ({
    rate = "1.0",
    lines = [],
    appStatus = "true",
    isMaster = true,
    discountClasses = ["PRODUCT"],
    shopOffers = null,
  }) => ({
    presentmentCurrencyRate: rate,
    discount: {
      discountClasses,
      metafield: { value: JSON.stringify({ isMaster }) },
    },
    shop: {
      appStatus: { value: appStatus },
      offersMetafield: shopOffers ? { value: JSON.stringify(shopOffers) } : null,
    },
    cart: {
      lines: lines.map((l, idx) => ({
        id: l.id || `gid://shopify/CartLine/${idx + 1}`,
        quantity: l.quantity || 1,
        cost: {
          subtotalAmount: { amount: l.costAmount || "30.00" },
        },
        attribute: l.bundleAttr ? { value: l.bundleAttr } : null,
        merchandise: {
          __typename: "ProductVariant",
          id: l.variantId || `gid://shopify/ProductVariant/${l.productId || 100 + idx}`,
          product: {
            id: `gid://shopify/Product/${l.productId || 100 + idx}`,
            inCollections: l.inCollections || [],
            mixMatchOffer: l.mixMatchOffer ? { value: JSON.stringify(l.mixMatchOffer) } : null,
          },
        },
      })),
    },
  });

  const standardOffer = {
    id: "1001",
    bid: "mix_match_1001",
    t: "Build a Box",
    wt: "Custom Coffee Box",
    min: 3,
    max: 6,
    dup: false,
    pool: ["101", "102", "103", "104", "105"],
    tiers: [
      { items: 3, discountType: "PERCENTAGE", discountValue: 10, label: "Pick 3, save 10%" },
      { items: 4, discountType: "PERCENTAGE", discountValue: 15, label: "Pick 4, save 15%" },
      { items: 6, discountType: "PERCENTAGE", discountValue: 20, label: "Pick 6, save 20%" },
    ],
  };

  describe("Box Rules & Thresholds", () => {
    it("returns no discount when items in box are less than minimum required (2 < 3)", () => {
      const input = buildInput({
        lines: [
          { productId: "101", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
          { productId: "102", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations).toEqual([]);
    });

    it("applies Tier 1 (10% OFF) when exactly 3 items are in box", () => {
      const input = buildInput({
        lines: [
          { productId: "101", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
          { productId: "102", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
          { productId: "103", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidates = result.operations[0].productDiscountsAdd.candidates;
      expect(candidates.length).toBe(1);
      expect(candidates[0].value.percentage).toBeDefined();
      expect(candidates[0].value.percentage.value).toBe(10);
      expect(candidates[0].targets.length).toBe(3);
      expect(candidates[0].message).toBe("Build a Box");
    });

    it("applies Tier 2 (15% OFF) when 4 or 5 items are in box", () => {
      const input = buildInput({
        lines: [
          { productId: "101", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
          { productId: "102", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
          { productId: "103", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
          { productId: "104", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
          { productId: "105", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidate = result.operations[0].productDiscountsAdd.candidates[0];
      expect(candidate.value.percentage.value).toBe(15);
      expect(candidate.targets.length).toBe(5);
    });

    it("applies Tier 3 (20% OFF) when 6 items are in box", () => {
      const offerWith6Pool = {
        ...standardOffer,
        pool: ["101", "102", "103", "104", "105", "106"],
      };

      const input = buildInput({
        lines: [
          { productId: "101", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: offerWith6Pool },
          { productId: "102", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: offerWith6Pool },
          { productId: "103", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: offerWith6Pool },
          { productId: "104", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: offerWith6Pool },
          { productId: "105", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: offerWith6Pool },
          { productId: "106", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: offerWith6Pool },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidate = result.operations[0].productDiscountsAdd.candidates[0];
      expect(candidate.value.percentage.value).toBe(20);
      expect(candidate.targets.length).toBe(6);
    });
  });

  describe("Duplicate Product Rules (allowDuplicates: false vs true)", () => {
    it("disallows duplicates: 3 units of same product only count as 1 unit when dup=false", () => {
      const input = buildInput({
        lines: [
          { productId: "101", quantity: 3, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      // Because dup=false, product 101 only contributes 1 unit towards min: 3 requirement -> no discount
      expect(result.operations).toEqual([]);
    });

    it("allows duplicates: 3 units of same product qualify when dup=true", () => {
      const dupAllowedOffer = {
        ...standardOffer,
        dup: true,
      };

      const input = buildInput({
        lines: [
          { productId: "101", quantity: 3, bundleAttr: "mix_match_1001", mixMatchOffer: dupAllowedOffer },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidate = result.operations[0].productDiscountsAdd.candidates[0];
      expect(candidate.value.percentage.value).toBe(10);
      expect(candidate.targets.length).toBe(1);
    });

    it("respects maxQuantityPerProduct limit when dup=true", () => {
      const maxPerProdOffer = {
        ...standardOffer,
        dup: true,
        maxPerProd: 2, // At most 2 units per product can count
      };

      // 2 units of 101 + 1 unit of 102 = 3 units -> qualifies
      const input = buildInput({
        lines: [
          { productId: "101", quantity: 5, bundleAttr: "mix_match_1001", mixMatchOffer: maxPerProdOffer },
          { productId: "102", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: maxPerProdOffer },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      expect(result.operations[0].productDiscountsAdd.candidates[0].value.percentage.value).toBe(10);
    });

    it("caps discounted units to maxItems and sets cartLine quantity when cart quantity is increased", () => {
      const dupAllowedOffer = {
        ...standardOffer,
        dup: true,
        max: 5, // Box capacity max 5 items
      };

      // Customer fills box with 1 unit of 101, then in cart drawer increases quantity of 101 to 10
      const input = buildInput({
        lines: [
          { productId: "101", quantity: 10, bundleAttr: "mix_match_1001", mixMatchOffer: dupAllowedOffer },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const targets = result.operations[0].productDiscountsAdd.candidates[0].targets;
      expect(targets.length).toBe(1);
      // Strictly caps targeted quantity to maxItems (5), leaving the remaining 5 at full price!
      expect(targets[0].cartLine.quantity).toBe(5);
    });
  });

  describe("Fixed Amount Discounts & Multi-Currency Scaling", () => {
    const fixedOffer = {
      id: "2001",
      bid: "mix_match_2001",
      t: "Box Bundle",
      wt: "Snack Box",
      min: 3,
      max: 6,
      dup: true,
      pool: ["201", "202", "203"],
      tiers: [
        { items: 3, discountType: "FIXED_AMOUNT", discountValue: 15, label: "Pick 3, save $15" },
      ],
    };

    it("applies fixed $15.00 discount across box items at USD rate 1.0", () => {
      const input = buildInput({
        rate: "1.0",
        lines: [
          { productId: "201", quantity: 1, bundleAttr: "mix_match_2001", mixMatchOffer: fixedOffer },
          { productId: "202", quantity: 1, bundleAttr: "mix_match_2001", mixMatchOffer: fixedOffer },
          { productId: "203", quantity: 1, bundleAttr: "mix_match_2001", mixMatchOffer: fixedOffer },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidate = result.operations[0].productDiscountsAdd.candidates[0];
      expect(candidate.value.fixedAmount).toBeDefined();
      expect(candidate.value.fixedAmount.amount).toBe("15.00");
      expect(candidate.value.fixedAmount.appliesToEachItem).toBe(false);
    });

    it("converts fixed $15.00 discount to EUR (rate: 0.92) -> €13.80", () => {
      const input = buildInput({
        rate: "0.92",
        lines: [
          { productId: "201", quantity: 1, bundleAttr: "mix_match_2001", mixMatchOffer: fixedOffer },
          { productId: "202", quantity: 1, bundleAttr: "mix_match_2001", mixMatchOffer: fixedOffer },
          { productId: "203", quantity: 1, bundleAttr: "mix_match_2001", mixMatchOffer: fixedOffer },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidate = result.operations[0].productDiscountsAdd.candidates[0];
      expect(candidate.value.fixedAmount.amount).toBe("13.80");
    });

    it("converts fixed $15.00 discount to INR (rate: 83.50) -> ₹1252.50", () => {
      const input = buildInput({
        rate: "83.50",
        lines: [
          { productId: "201", quantity: 1, bundleAttr: "mix_match_2001", mixMatchOffer: fixedOffer },
          { productId: "202", quantity: 1, bundleAttr: "mix_match_2001", mixMatchOffer: fixedOffer },
          { productId: "203", quantity: 1, bundleAttr: "mix_match_2001", mixMatchOffer: fixedOffer },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidate = result.operations[0].productDiscountsAdd.candidates[0];
      expect(candidate.value.fixedAmount.amount).toBe("1252.50");
    });
  });

  describe("Safety Controls & Kill Switches", () => {
    it("returns no discount when appStatus is false (kill switch)", () => {
      const input = buildInput({
        appStatus: "false",
        lines: [
          { productId: "101", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
          { productId: "102", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
          { productId: "103", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations).toEqual([]);
    });

    it("returns no discount when not a master discount node", () => {
      const input = buildInput({
        isMaster: false,
        lines: [
          { productId: "101", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
          { productId: "102", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
          { productId: "103", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations).toEqual([]);
    });

    it("returns no discount when discount class is not PRODUCT", () => {
      const input = buildInput({
        discountClasses: ["ORDER"],
        lines: [
          { productId: "101", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
          { productId: "102", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
          { productId: "103", quantity: 1, bundleAttr: "mix_match_1001", mixMatchOffer: standardOffer },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations).toEqual([]);
    });

    it("combines multiple Add-to-Cart clicks from the same offer (3 + 3 = 6) to unlock the 50% tier", () => {
      const offer6Tier = {
        id: "1001",
        bid: "mix_match_1001",
        t: "Pick 2/4/6",
        min: 2,
        max: 6,
        dup: true,
        mode: "SPECIFIC_PRODUCTS",
        pool: ["101", "102", "103", "104", "105", "106"],
        tiers: [
          { items: 2, discountType: "PERCENTAGE", discountValue: 10 },
          { items: 4, discountType: "PERCENTAGE", discountValue: 20 },
          { items: 6, discountType: "PERCENTAGE", discountValue: 50 },
        ],
      };

      const input = buildInput({
        lines: [
          // First click: 3 items
          { productId: "101", quantity: 1, bundleAttr: "mix_match_1001_111_1", mixMatchOffer: offer6Tier },
          { productId: "102", quantity: 1, bundleAttr: "mix_match_1001_111_1", mixMatchOffer: offer6Tier },
          { productId: "103", quantity: 1, bundleAttr: "mix_match_1001_111_1", mixMatchOffer: offer6Tier },
          // Second click: 3 items
          { productId: "104", quantity: 1, bundleAttr: "mix_match_1001_222_2", mixMatchOffer: offer6Tier },
          { productId: "105", quantity: 1, bundleAttr: "mix_match_1001_222_2", mixMatchOffer: offer6Tier },
          { productId: "106", quantity: 1, bundleAttr: "mix_match_1001_222_2", mixMatchOffer: offer6Tier },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidates = result.operations[0].productDiscountsAdd.candidates;
      expect(candidates.length).toBe(1);
      expect(candidates[0].value.percentage.value).toBe(50);
      expect(candidates[0].targets.length).toBe(6);
    });

    it("applies discount via colIds and product.inCollections when pool is empty (Collections mode)", () => {
      const collectionOffer = {
        id: "2002",
        bid: "mix_match_2002",
        t: "Summer Box",
        min: 2,
        max: 4,
        dup: true,
        applyTo: "COLLECTIONS",
        pool: [],
        colIds: ["999111"],
        tiers: [
          { items: 2, discountType: "PERCENTAGE", discountValue: 25 },
        ],
      };

      const input = buildInput({
        shopOffers: { "2002": collectionOffer },
        lines: [
          {
            productId: "701",
            quantity: 1,
            bundleAttr: "mix_match_2002_111",
            inCollections: [{ collectionId: "gid://shopify/Collection/999111", isMember: true }],
          },
          {
            productId: "702",
            quantity: 1,
            bundleAttr: "mix_match_2002_111",
            inCollections: [{ collectionId: "gid://shopify/Collection/999111", isMember: true }],
          },
          {
            productId: "703",
            quantity: 1,
            bundleAttr: "mix_match_2002_111",
            inCollections: [{ collectionId: "gid://shopify/Collection/999111", isMember: false }],
          },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidates = result.operations[0].productDiscountsAdd.candidates;
      expect(candidates.length).toBe(1);
      expect(candidates[0].value.percentage.value).toBe(25);
      // Only 701 and 702 qualify; 703 has isMember: false
      expect(candidates[0].targets.length).toBe(2);
    });
  });
});

