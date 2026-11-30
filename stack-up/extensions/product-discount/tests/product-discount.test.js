import { describe, it, expect } from 'vitest';
import { cartLinesDiscountsGenerateRun } from '../src/cart_lines_discounts_generate_run.js';

function buildInput({
  offers = [],
  lines = [],
  appEnabled = 'true',
  currencyRate = '1.0',
  localDate = '2026-11-30',
  discountClasses = ['PRODUCT'],
} = {}) {
  return {
    presentmentCurrencyRate: currencyRate,
    shop: {
      localTime: { date: localDate },
      appStatus: { value: appEnabled },
      productOffers: {
        value: typeof offers === 'string' ? offers : JSON.stringify(offers),
      },
    },
    cart: { lines },
    discount: { discountClasses },
  };
}

function makeLine(id, productId, quantity = 1, subtotal = '100.00', typename = 'ProductVariant') {
  if (typename !== 'ProductVariant') {
    return {
      id,
      quantity,
      cost: { subtotalAmount: { amount: subtotal } },
      merchandise: { __typename: typename },
    };
  }
  return {
    id,
    quantity,
    cost: { subtotalAmount: { amount: subtotal } },
    merchandise: {
      __typename: 'ProductVariant',
      id: `gid://shopify/ProductVariant/${id}`,
      product: { id: `gid://shopify/Product/${productId}` },
    },
  };
}

describe('product-discount cartLinesDiscountsGenerateRun', () => {
  it('returns empty operations when cart is empty', () => {
    const res = cartLinesDiscountsGenerateRun(buildInput({ offers: [{ id: '1', applyTo: 'ALL', discountType: 'PERCENTAGE', discountValue: 20 }] }));
    expect(res).toEqual({ operations: [] });
  });

  it('respects global kill switch stack_up_app_enabled = false', () => {
    const res = cartLinesDiscountsGenerateRun(
      buildInput({
        appEnabled: 'false',
        offers: [{ id: '1', applyTo: 'ALL', discountType: 'PERCENTAGE', discountValue: 20 }],
        lines: [makeLine('l1', '101')],
      }),
    );
    expect(res).toEqual({ operations: [] });
  });

  it('guards against null or invalid JSON metafields', () => {
    const res = cartLinesDiscountsGenerateRun(
      buildInput({
        offers: '{bad-json',
        lines: [makeLine('l1', '101')],
      }),
    );
    expect(res).toEqual({ operations: [] });
  });

  it('ignores non-ProductVariant lines and zero/negative quantities', () => {
    const res = cartLinesDiscountsGenerateRun(
      buildInput({
        offers: [{ id: '1', applyTo: 'ALL', discountType: 'PERCENTAGE', discountValue: 20 }],
        lines: [
          makeLine('l1', '101', 1, '50.00', 'CustomProduct'),
          makeLine('l2', '102', 0, '50.00'),
          makeLine('l3', '103', -2, '50.00'),
        ],
      }),
    );
    expect(res).toEqual({ operations: [] });
  });

  it('applies ALL storewide percentage discount while respecting excludedProductIds and clamping >100%', () => {
    const res = cartLinesDiscountsGenerateRun(
      buildInput({
        offers: [
          {
            id: '1',
            title: 'Storewide Flash Sale',
            applyTo: 'ALL',
            discountType: 'PERCENTAGE',
            discountValue: 150,
            excludedProductIds: ['gid://shopify/Product/202'],
          },
        ],
        lines: [makeLine('l1', '101', 1, '100.00'), makeLine('l2', '202', 1, '80.00')],
      }),
    );

    expect(res.operations).toHaveLength(1);
    const candidate = res.operations[0].productDiscountsAdd.candidates[0];
    expect(candidate.message).toBe('Storewide Flash Sale');
    expect(candidate.targets).toEqual([{ cartLine: { id: 'l1' } }]);
    expect(candidate.value).toEqual({ percentage: { value: 100 } });
  });

  it('supports COLLECTIONS targeting via collectionProductIds and excludes excludedProductIds', () => {
    const res = cartLinesDiscountsGenerateRun(
      buildInput({
        offers: [
          {
            id: '2',
            title: 'Summer Collection 25% OFF',
            applyTo: 'COLLECTIONS',
            collectionProductIds: ['301', 'gid://shopify/Product/302'],
            excludedProductIds: ['302'],
            discountType: 'PERCENTAGE',
            discountValue: 25,
          },
        ],
        lines: [
          makeLine('l1', '301', 1, '100.00'),
          makeLine('l2', '302', 1, '100.00'),
          makeLine('l3', '999', 1, '100.00'),
        ],
      }),
    );

    const candidate = res.operations[0].productDiscountsAdd.candidates[0];
    expect(candidate.targets).toEqual([{ cartLine: { id: 'l1' } }]);
    expect(candidate.value).toEqual({ percentage: { value: 25 } });
  });

  it('supports PRODUCTS targeting', () => {
    const res = cartLinesDiscountsGenerateRun(
      buildInput({
        offers: [
          {
            id: '3',
            title: 'VIP Product Deal',
            applyTo: 'PRODUCTS',
            products: [{ id: 'gid://shopify/Product/401' }],
            discountType: 'PERCENTAGE',
            discountValue: 15,
          },
        ],
        lines: [makeLine('l1', '401', 2, '200.00'), makeLine('l2', '402', 1, '50.00')],
      }),
    );

    const candidate = res.operations[0].productDiscountsAdd.candidates[0];
    expect(candidate.targets).toEqual([{ cartLine: { id: 'l1' } }]);
    expect(candidate.value).toEqual({ percentage: { value: 15 } });
  });

  it('supports FIXED discount with appliesToEachItem: true and presentmentCurrencyRate conversion', () => {
    const res = cartLinesDiscountsGenerateRun(
      buildInput({
        currencyRate: '83.5',
        offers: [
          {
            id: '4',
            title: '$10 OFF Each',
            applyTo: 'ALL',
            discountType: 'FIXED',
            discountValue: 10,
          },
        ],
        lines: [makeLine('l1', '501', 2, '5000.00')],
      }),
    );

    const candidate = res.operations[0].productDiscountsAdd.candidates[0];
    expect(candidate.value).toEqual({
      fixedAmount: {
        amount: '835.00',
        appliesToEachItem: true,
      },
    });
  });

  it('caps percentage and fixed discounts when maxCap is exceeded (converted by presentmentCurrencyRate)', () => {
    const res = cartLinesDiscountsGenerateRun(
      buildInput({
        currencyRate: '0.92',
        offers: [
          {
            id: '5',
            title: '50% OFF (Max $20)',
            applyTo: 'ALL',
            discountType: 'PERCENTAGE',
            discountValue: 50,
            maxCap: 20,
          },
        ],
        lines: [makeLine('l1', '601', 1, '200.00')],
      }),
    );

    const candidate = res.operations[0].productDiscountsAdd.candidates[0];
    expect(candidate.value).toEqual({
      fixedAmount: {
        amount: '18.40',
        appliesToEachItem: false,
      },
    });
  });

  it('filters out expired or future-scheduled offers using shop.localTime.date', () => {
    const res = cartLinesDiscountsGenerateRun(
      buildInput({
        localDate: '2026-11-30',
        offers: [
          {
            id: 'expired',
            applyTo: 'ALL',
            discountType: 'PERCENTAGE',
            discountValue: 20,
            endsAt: '2026-11-29T23:59:59Z',
          },
          {
            id: 'future',
            applyTo: 'ALL',
            discountType: 'PERCENTAGE',
            discountValue: 20,
            startsAt: '2026-12-01T00:00:00Z',
          },
          {
            id: 'inactive',
            status: 'SCHEDULED',
            applyTo: 'ALL',
            discountType: 'PERCENTAGE',
            discountValue: 20,
          },
        ],
        lines: [makeLine('l1', '701')],
      }),
    );
    expect(res).toEqual({ operations: [] });
  });

  it('applies compact product-level sharded metafield and ignores barOnly shop entries', () => {
    const line = makeLine('l1', '801', 1, '100.00');
    line.merchandise.product.productDiscount = {
      value: JSON.stringify([
        { t: 'FASHION15', dt: 'P', dv: 15, mc: null, s: null, e: null, ex: [], apTo: 'PRODUCTS' },
      ]),
    };

    const res = cartLinesDiscountsGenerateRun(
      buildInput({
        offers: [
          {
            t: 'FASHION15',
            dt: 'P',
            dv: 15,
            apTo: 'PRODUCTS',
            barOnly: true,
          },
        ],
        lines: [line, makeLine('l2', '802', 1, '50.00')],
      }),
    );

    expect(res.operations).toHaveLength(1);
    const candidates = res.operations[0].productDiscountsAdd.candidates;
    expect(candidates).toEqual([
      {
        message: 'FASHION15',
        targets: [{ cartLine: { id: 'l1' } }],
        value: { percentage: { value: 15 } },
      },
    ]);
  });
});

