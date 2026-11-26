import { describe, it, expect } from "vitest";
import { cartLinesDiscountsGenerateRun } from "../src/cart_lines_discounts_generate_run.js";

describe("BOGO Discount Function - Multi-Currency Precision Tests", () => {
  const buildInput = ({
    rate = "1.0",
    lines = [],
    bogoOffer = null,
    shopOffers = null,
  }) => ({
    presentmentCurrencyRate: rate,
    discount: { discountClasses: ["PRODUCT"] },
    shop: {
      appStatus: { value: "true" },
      offersMetafield: shopOffers ? { value: JSON.stringify(shopOffers) } : null,
    },
    cart: {
      lines: lines.map((l, idx) => ({
        id: l.id || `gid://shopify/CartLine/${idx + 1}`,
        quantity: l.quantity || 1,
        cost: {
          subtotalAmount: { amount: l.costAmount || "50.00" },
        },
        merchandise: {
          __typename: "ProductVariant",
          id: l.variantId || `gid://shopify/ProductVariant/${l.productId || 100 + idx}`,
          product: {
            id: `gid://shopify/Product/${l.productId || 100 + idx}`,
            bogoOffer: l.bogoOffer !== undefined
              ? (l.bogoOffer ? { value: JSON.stringify(l.bogoOffer) } : null)
              : (bogoOffer ? { value: JSON.stringify(bogoOffer) } : null),
          },
        },
      })),
    },
  });

  describe("Fixed Amount BOGO Discount Conversions", () => {
    it("converts $5.00 fixed discount to INR (rate: 83.50) -> ₹417.50", () => {
      const offer = {
        id: "bogo-fixed-1",
        t: "Buy 1 Get 1 ($5 OFF)",
        dealType: "BOGO",
        buyQty: 1,
        getQty: 1,
        dType: "F",
        dVal: 5.0,
      };

      const input = buildInput({
        rate: "83.50",
        bogoOffer: offer,
        lines: [
          {
            productId: "201",
            quantity: 2,
            costAmount: "1000.00",
          },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidates = result.operations[0].productDiscountsAdd.candidates;
      expect(candidates.length).toBe(1);
      expect(candidates[0].value.fixedAmount).toBeDefined();
      expect(candidates[0].value.fixedAmount.amount).toBe("417.50");
      expect(candidates[0].value.fixedAmount.appliesToEachItem).toBe(true);
    });

    it("converts $5.00 fixed discount to EUR (rate: 0.92) -> €4.60", () => {
      const offer = {
        id: "bogo-fixed-eur",
        t: "Buy 1 Get 1 ($5 OFF)",
        dealType: "BOGO",
        buyQty: 1,
        getQty: 1,
        dType: "F",
        dVal: 5.0,
      };

      const input = buildInput({
        rate: "0.92",
        bogoOffer: offer,
        lines: [
          {
            productId: "202",
            quantity: 2,
            costAmount: "50.00",
          },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidates = result.operations[0].productDiscountsAdd.candidates;
      expect(candidates.length).toBe(1);
      expect(candidates[0].value.fixedAmount.amount).toBe("4.60");
      expect(candidates[0].value.fixedAmount.appliesToEachItem).toBe(true);
    });

    it("applies exact USD $5.00 when rate is 1.0", () => {
      const offer = {
        id: "bogo-fixed-usd",
        dealType: "BOGO",
        buyQty: 1,
        getQty: 1,
        dType: "F",
        dVal: 5.0,
      };

      const input = buildInput({
        rate: "1.00",
        bogoOffer: offer,
        lines: [
          {
            productId: "203",
            quantity: 2,
            costAmount: "40.00",
          },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidates = result.operations[0].productDiscountsAdd.candidates;
      expect(candidates[0].value.fixedAmount.amount).toBe("5.00");
    });
  });

  describe("Percentage BOGO Discounts (Currency-Neutral)", () => {
    it("maintains percentage discount (e.g. 50% OFF) accurately regardless of currency rate", () => {
      const offer = {
        id: "bogo-pct-1",
        dealType: "BOGO",
        buyQty: 1,
        getQty: 1,
        dType: "P",
        dVal: 50,
      };

      const input = buildInput({
        rate: "83.50",
        bogoOffer: offer,
        lines: [
          {
            productId: "401",
            quantity: 2,
            costAmount: "2000.00",
          },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidates = result.operations[0].productDiscountsAdd.candidates;
      expect(candidates[0].value.percentage).toBeDefined();
      expect(candidates[0].value.percentage.value).toBe(50);
    });

    it("applies full BOGO 100% Free item accurately across currencies", () => {
      const offer = {
        id: "bogo-free-1",
        dealType: "BOGO",
        buyQty: 1,
        getQty: 1,
        dType: "P",
        dVal: 100,
      };

      const input = buildInput({
        rate: "155.0", // JPY-like rate
        bogoOffer: offer,
        lines: [
          {
            productId: "402",
            quantity: 2,
            costAmount: "10000.00",
          },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidates = result.operations[0].productDiscountsAdd.candidates;
      expect(candidates[0].value.percentage.value).toBe(100);
    });

    it("applies BOGO 100% Free to a different reward product (getY) when configured", () => {
      const offer = {
        id: "bogo-diff-y-1",
        dealType: "BOGO",
        buyQty: 1,
        getQty: 1,
        dType: "P",
        dVal: 100,
        getY: { id: "gid://shopify/Product/404" },
      };

      const input = buildInput({
        rate: "1.0",
        bogoOffer: offer,
        lines: [
          {
            productId: "403",
            quantity: 1,
            costAmount: "100.00",
          },
          {
            productId: "404",
            quantity: 1,
            costAmount: "40.00",
            bogoOffer: null,
          },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidates = result.operations[0].productDiscountsAdd.candidates;
      expect(candidates.length).toBe(1);
      expect(candidates[0].targets).toEqual([{ cartLine: { id: "gid://shopify/CartLine/2", quantity: 1 } }]);
      expect(candidates[0].value.percentage.value).toBe(100);
    });

    it("does not discount when only 1 item is in cart for same-product BOGO", () => {
      const offer = {
        id: "bogo-free-single",
        dealType: "BOGO",
        buyQty: 1,
        getQty: 1,
        dType: "P",
        dVal: 100,
      };

      const input = buildInput({
        rate: "1.0",
        bogoOffer: offer,
        lines: [
          {
            productId: "405",
            quantity: 1,
            costAmount: "50.00",
          },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(0);
    });

    it("safely requires 2 items if getY points to the same product (preventing free item on 1 qty)", () => {
      const offer = {
        id: "bogo-same-y-exploit",
        dealType: "BOGO",
        buyQty: 1,
        getQty: 1,
        dType: "P",
        dVal: 100,
        getY: { id: "gid://shopify/Product/406" }, // Same as line product!
      };

      // 1 item in cart: must NOT be free
      const inputSingle = buildInput({
        rate: "1.0",
        bogoOffer: offer,
        lines: [
          {
            productId: "406",
            quantity: 1,
            costAmount: "60.00",
          },
        ],
      });

      const resultSingle = cartLinesDiscountsGenerateRun(inputSingle);
      expect(resultSingle.operations.length).toBe(0);

      // 2 items in cart: 1 free
      const inputDouble = buildInput({
        rate: "1.0",
        bogoOffer: offer,
        lines: [
          {
            productId: "406",
            quantity: 2,
            costAmount: "120.00",
          },
        ],
      });

      const resultDouble = cartLinesDiscountsGenerateRun(inputDouble);
      expect(resultDouble.operations.length).toBe(1);
      const candidates = resultDouble.operations[0].productDiscountsAdd.candidates;
      expect(candidates[0].value.percentage.value).toBe(100);
      expect(candidates[0].targets[0].cartLine.quantity).toBe(1);
    });

    it("gives zero discount if Buy product is present but different reward product is not in cart", () => {
      const offer = {
        id: "bogo-diff-missing-y",
        dealType: "BOGO",
        buyQty: 1,
        getQty: 1,
        dType: "P",
        dVal: 100,
        getY: { id: "gid://shopify/Product/999" },
      };

      const input = buildInput({
        rate: "1.0",
        bogoOffer: offer,
        lines: [
          {
            productId: "407",
            quantity: 1,
            costAmount: "100.00",
          },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(0);
    });

    it("discounts cheapest reward variant first when multiple reward variants are in cart", () => {
      const offer = {
        id: "bogo-diff-variants",
        dealType: "BOGO",
        buyQty: 1,
        getQty: 1,
        dType: "P",
        dVal: 100,
        getY: { id: "gid://shopify/Product/409" },
      };

      const input = buildInput({
        rate: "1.0",
        bogoOffer: offer,
        lines: [
          {
            productId: "408", // Buy item (Jeans)
            quantity: 1,
            costAmount: "150.00",
          },
          {
            id: "gid://shopify/CartLine/expensive",
            productId: "409", // Reward Dress - Size XL ($104)
            quantity: 1,
            costAmount: "104.00",
            bogoOffer: null,
          },
          {
            id: "gid://shopify/CartLine/cheap",
            productId: "409", // Reward Dress - Size S ($89)
            quantity: 1,
            costAmount: "89.00",
            bogoOffer: null,
          },
        ],
      });

      const result = cartLinesDiscountsGenerateRun(input);
      expect(result.operations.length).toBe(1);
      const candidates = result.operations[0].productDiscountsAdd.candidates;
      expect(candidates[0].targets.length).toBe(1);
      // Equal or lesser value: cheapest variant must be discounted
      expect(candidates[0].targets[0].cartLine.id).toBe("gid://shopify/CartLine/cheap");
      expect(candidates[0].value.percentage.value).toBe(100);
    });
  });
});

