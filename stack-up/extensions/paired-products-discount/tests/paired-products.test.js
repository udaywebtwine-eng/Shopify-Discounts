import { describe, it, expect } from "vitest";
import { cartLinesDiscountsGenerateRun } from "../src/cart_lines_discounts_generate_run.js";

describe("Paired Products Discount Engine Tests", () => {
  it("applies paired product discount when discountClasses contains ORDER", () => {
    const input = {
      shop: {
        appStatus: { value: "true" },
        offersMetafield: null,
      },
      discount: {
        discountClasses: ["ORDER"],
        metafield: null,
      },
      cart: {
        lines: [
          {
            id: "gid://shopify/CartLine/1",
            quantity: 1,
            merchandise: {
              __typename: "ProductVariant",
              id: "gid://shopify/ProductVariant/v1",
              product: {
                id: "gid://shopify/Product/sunglasses",
                pairedBundle: {
                  value: JSON.stringify({
                    id: "1",
                    t: "BUY1GET50%OFF",
                    d: 60,
                    mq: 1,
                    subs: [
                      {
                        id: "planter",
                        q: 1,
                        vid: "v2",
                      },
                    ],
                  }),
                },
              },
            },
          },
          {
            id: "gid://shopify/CartLine/2",
            quantity: 1,
            merchandise: {
              __typename: "ProductVariant",
              id: "gid://shopify/ProductVariant/v2",
              product: {
                id: "gid://shopify/Product/planter",
                pairedBundle: null,
              },
            },
          },
        ],
      },
    };

    const result = cartLinesDiscountsGenerateRun(input);
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0].orderDiscountsAdd).toBeDefined();
    const candidate = result.operations[0].orderDiscountsAdd.candidates[0];
    expect(candidate.value.percentage.value).toBe(60);
    expect(candidate.message).toContain("BUY1GET50%OFF");
    expect(candidate.targets[0].orderSubtotal.excludedCartLineIds).toEqual([]);
  });

  it("excludes non-bundle products from the order discount subtotal", () => {
    const input = {
      shop: {
        appStatus: { value: "true" },
        offersMetafield: null,
      },
      discount: {
        discountClasses: ["ORDER"],
        metafield: null,
      },
      cart: {
        lines: [
          {
            id: "gid://shopify/CartLine/1",
            quantity: 1,
            merchandise: {
              __typename: "ProductVariant",
              id: "gid://shopify/ProductVariant/v1",
              product: {
                id: "gid://shopify/Product/sunglasses",
                pairedBundle: {
                  value: JSON.stringify({
                    id: "1",
                    t: "BUY1GET50%OFF",
                    d: 60,
                    mq: 1,
                    subs: [
                      {
                        id: "planter",
                        q: 1,
                        vid: "v2",
                      },
                    ],
                  }),
                },
              },
            },
          },
          {
            id: "gid://shopify/CartLine/2",
            quantity: 1,
            merchandise: {
              __typename: "ProductVariant",
              id: "gid://shopify/ProductVariant/v2",
              product: {
                id: "gid://shopify/Product/planter",
                pairedBundle: null,
              },
            },
          },
          {
            id: "gid://shopify/CartLine/3",
            quantity: 1,
            merchandise: {
              __typename: "ProductVariant",
              id: "gid://shopify/ProductVariant/v3",
              product: {
                id: "gid://shopify/Product/unrelated-mug",
                pairedBundle: null,
              },
            },
          },
        ],
      },
    };

    const result = cartLinesDiscountsGenerateRun(input);
    expect(result.operations).toHaveLength(1);
    const candidate = result.operations[0].orderDiscountsAdd.candidates[0];
    expect(candidate.value.percentage.value).toBe(60);
    // Line 3 (unrelated mug) must be excluded from the order subtotal discount!
    expect(candidate.targets[0].orderSubtotal.excludedCartLineIds).toEqual(["gid://shopify/CartLine/3"]);
  });
});

