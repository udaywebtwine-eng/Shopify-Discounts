import { getStackUpTracker } from './lib/tracker.js';

/**
 * StackUp Selected Products / Add-Ons Widget
 * Standalone module for Special Add-Ons / Frequently Bought Together functionality
 * Supports Native Theme Button Interception, Variant Switching, Quantity Scaling, and Direct Checkout
 */

function getSelectedTrackOfferId(widget) {
  const offerId = widget?.dataset?.offerId;
  if (offerId && offerId !== 'sample-offer') return offerId;
  const productId = widget?.dataset?.mainProductId || widget?.dataset?.targetProductId;
  if (productId && productId !== 'preview') {
    return { productId, offerType: 'SELECTED' };
  }
  return null;
}

(function () {
  'use strict';

  // Shared Currency & String Helpers
  function formatMoney(cents) {
    if (typeof cents !== 'number' || isNaN(cents)) cents = parseFloat(cents) || 0;
    const activeCurrency = window.Shopify?.currency?.active || '';
    if (window.Shopify && typeof window.Shopify.formatMoney === 'function' && window.Shopify.money_format) {
      return window.Shopify.formatMoney(cents, window.Shopify.money_format);
    }
    try {
      if (activeCurrency) {
        return new Intl.NumberFormat(undefined, {
          style: 'currency',
          currency: activeCurrency,
          currencyDisplay: 'narrowSymbol',
        }).format(cents / 100);
      }
    } catch { }
    if (window.Shopify && typeof window.Shopify.formatMoney === 'function') {
      return window.Shopify.formatMoney(cents, '{{amount}}') + (activeCurrency ? ` ${activeCurrency}` : '');
    }
    return (cents / 100).toFixed(2) + (activeCurrency ? ` ${activeCurrency}` : '');
  }

  const originalFetch = typeof window !== 'undefined' && typeof window.fetch === 'function'
    ? window.fetch
    : null;
  let isStackUpInternalFetch = false;

  function setInternalFetch(active) {
    isStackUpInternalFetch = active;
    window._stackupInternalFetch = active;
  }

  function extractVariantIdFromFetch(input, init) {
    let id = '';
    try {
      const url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      if (typeof url === 'string' && url.includes('id=')) {
        const parsedUrl = new URL(url, window.location.origin);
        id = parsedUrl.searchParams.get('id') || '';
      }
      const body = init?.body || (input && typeof input !== 'string' ? input.body : null);
      if (body) {
        if (typeof FormData !== 'undefined' && body instanceof FormData) {
          id = id || body.get('id') || body.get('items[0][id]') || '';
        } else if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
          id = id || body.get('id') || body.get('items[0][id]') || '';
        } else if (typeof body === 'string') {
          try {
            const parsed = JSON.parse(body);
            id = id || parsed.id || parsed.items?.[0]?.id || '';
          } catch {
            const match = body.match(/(?:^|&)id=([^&]+)/);
            if (match) id = decodeURIComponent(match[1]);
          }
        }
      }
    } catch { }
    return cleanVariantId(id);
  }

  function extractSectionsFromFetch(input, init) {
    let sections = '';
    let sectionsUrl = '';
    try {
      const url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      if (typeof url === 'string' && url.includes('sections=')) {
        const parsedUrl = new URL(url, window.location.origin);
        sections = parsedUrl.searchParams.get('sections') || '';
        sectionsUrl = parsedUrl.searchParams.get('sections_url') || '';
      }
      const body = init?.body || (input && typeof input !== 'string' ? input.body : null);
      if (body) {
        if (typeof FormData !== 'undefined' && body instanceof FormData) {
          sections = sections || body.get('sections') || '';
          sectionsUrl = sectionsUrl || body.get('sections_url') || '';
        } else if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
          sections = sections || body.get('sections') || '';
          sectionsUrl = sectionsUrl || body.get('sections_url') || '';
        } else if (typeof body === 'string') {
          try {
            const parsed = JSON.parse(body);
            sections = sections || parsed.sections || '';
            sectionsUrl = sectionsUrl || parsed.sections_url || '';
          } catch {
            const match = body.match(/(?:^|&)sections=([^&]+)/);
            if (match) sections = decodeURIComponent(match[1]);
            const matchUrl = body.match(/(?:^|&)sections_url=([^&]+)/);
            if (matchUrl) sectionsUrl = decodeURIComponent(matchUrl[1]);
          }
        }
      }
    } catch { }
    return { sections, sectionsUrl };
  }

  function extractQuantityFromFetch(input, init) {
    let qty = 1;
    try {
      const url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      if (typeof url === 'string' && url.includes('quantity=')) {
        const parsedUrl = new URL(url, window.location.origin);
        const q = parsedUrl.searchParams.get('quantity');
        if (q) qty = parseInt(q, 10) || 1;
      }
      const body = init?.body || (input && typeof input !== 'string' ? input.body : null);
      if (body) {
        if (typeof FormData !== 'undefined' && body instanceof FormData) {
          const q = body.get('quantity') || body.get('items[0][quantity]');
          if (q) qty = parseInt(q, 10) || 1;
        } else if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
          const q = body.get('quantity') || body.get('items[0][quantity]');
          if (q) qty = parseInt(q, 10) || 1;
        } else if (typeof body === 'string') {
          try {
            const parsed = JSON.parse(body);
            const q = parsed.quantity || parsed.items?.[0]?.quantity;
            if (q) qty = parseInt(q, 10) || 1;
          } catch {
            const match = body.match(/(?:^|&)quantity=([^&]+)/);
            if (match) qty = parseInt(decodeURIComponent(match[1]), 10) || 1;
          }
        }
      }
    } catch { }

    if (qty <= 1) {
      const formQtyInput = document.querySelector('form[action*="/cart/add"] [name="quantity"]');
      if (formQtyInput && formQtyInput.value) {
        const parsed = parseInt(formQtyInput.value, 10);
        if (parsed > 0) qty = parsed;
      }
    }

    if (qty <= 0) qty = 1;
    return qty;
  }

  function isMainProductVariant(widget, variantId) {
    if (!variantId) return true;
    const targetId = cleanVariantId(variantId);
    if (!targetId) return true;
    const rawList = widget.dataset.mainVariantIds || widget.dataset.mainVariantId || '';
    if (!rawList) return true;
    const allowed = rawList.split(',').map(cleanVariantId).filter(Boolean);
    return allowed.length === 0 || allowed.includes(targetId);
  }

  function isEligibleBundleVariant(widget, variantId) {
    const rawEligible = (widget.dataset.eligibleMainVariants || '').trim();
    if (!rawEligible) return true;
    const cleanId = cleanVariantId(variantId);
    if (!cleanId) return true;
    const allowed = rawEligible.split(',').map(cleanVariantId).filter(Boolean);
    return allowed.length === 0 || allowed.includes(cleanId);
  }

  function cleanVariantId(id) {
    if (!id) return '';
    const str = String(id).trim();
    if (str.startsWith('sample')) return str;
    if (str.includes('/Product/') && !str.includes('ProductVariant')) {
      return '';
    }
    const varMatch = str.match(/ProductVariant\/(\d+)/i);
    if (varMatch) return varMatch[1];
    return str.replace(/\D/g, '');
  }

  function initStackUpAddonsWidgets() {
    const widgets = document.querySelectorAll('.stackup-addons-widget');
    if (!widgets || widgets.length === 0) return;

    widgets.forEach((widget) => {
      widget.style.removeProperty('display');
      if (widget.dataset.initialized === 'true') return;
      widget.dataset.initialized = 'true';

      const selectedOfferId = getSelectedTrackOfferId(widget);
      if (selectedOfferId) {
        getStackUpTracker().observeOfferView(widget, selectedOfferId);
      }

      const discountPercentage = parseFloat(widget.dataset.discountPercentage) || 0;
      const items = widget.querySelectorAll('.stackup-addon-item');
      const finalPriceElem = widget.querySelector('.stackup-addons-final-price');
      const originalPriceElem = widget.querySelector('.stackup-addons-original-price');
      const savingsPill = widget.querySelector('.stackup-addons-savings-pill');
      const savingsTextElem = widget.querySelector('.stackup-addons-savings-text');
      const addBtn = widget.querySelector('.stackup-addons-add-btn');
      const btnText = widget.querySelector('.stackup-addons-btn-text');
      const stockAlert = widget.querySelector('.stackup-addons-stock-alert');
      const alertText = widget.querySelector('.stackup-addons-alert-text');
      const customBtnText = widget.dataset.customBtnText?.trim() || '';

      function updateAddonsSummary() {
        let totalDiscountedCents = 0;
        let totalOriginalCents = 0;
        let checkedCount = 0;
        const checkedAddonsForCart = [];
        const outOfStockCheckedTitles = [];

        items.forEach((item) => {
          const checkbox = item.querySelector('.stackup-addon-checkbox');
          const select = item.querySelector('.stackup-addon-variant-select');
          const discountedPriceElem = item.querySelector('.stackup-addon-discounted-price');
          const originalPriceElem = item.querySelector('.stackup-addon-original-price');
          const unitPriceElem = item.querySelector('.stackup-unit-price');
          const stockBadge = item.querySelector('.addon-stock-badge');
          const qty = parseInt(item.dataset.quantity || '1', 10) || 1;
          const title = item.dataset.title || 'Add-on';

          const isChecked = checkbox ? checkbox.checked : true;

          let unitOrigPrice = 0;
          let unitDiscPrice = 0;
          let variantId = null;
          let isAvailable = true;

          if (select) {
            if (select.tagName === 'SELECT') {
              const selectedOpt = select.options[select.selectedIndex];
              unitOrigPrice = parseFloat(selectedOpt?.dataset?.price) || parseFloat(item.dataset.price) || 0;
              unitDiscPrice = parseFloat(selectedOpt?.dataset?.discountedPrice) || parseFloat(item.dataset.discountedPrice) || Math.round(unitOrigPrice * (1 - discountPercentage / 100));
              variantId = select.value || item.dataset.variantId;
              if (selectedOpt && selectedOpt.dataset.available === 'false') {
                isAvailable = false;
              }
            } else {
              unitOrigPrice = parseFloat(select.dataset?.price) || parseFloat(item.dataset.price) || 0;
              unitDiscPrice = parseFloat(select.dataset?.discountedPrice) || parseFloat(item.dataset.discountedPrice) || Math.round(unitOrigPrice * (1 - discountPercentage / 100));
              variantId = select.value || item.dataset.variantId;
              if (select.dataset?.available === 'false') {
                isAvailable = false;
              }
            }
          } else {
            unitOrigPrice = parseFloat(item.dataset.price) || 0;
            unitDiscPrice = parseFloat(item.dataset.discountedPrice) || Math.round(unitOrigPrice * (1 - discountPercentage / 100));
            variantId = item.dataset.variantId;
          }

          const lineOrigCents = unitOrigPrice * qty;
          const lineDiscCents = unitDiscPrice * qty;

          if (discountedPriceElem) {
            discountedPriceElem.textContent = formatMoney(lineDiscCents);
          }
          if (originalPriceElem) {
            originalPriceElem.textContent = formatMoney(lineOrigCents);
          }
          if (unitPriceElem && qty > 1) {
            unitPriceElem.textContent = '(' + formatMoney(unitDiscPrice) + ' each)';
          }

          if (!isAvailable) {
            item.classList.add('is-out-of-stock');
            if (stockBadge) {
              stockBadge.textContent = 'Unavailable';
              stockBadge.style.display = 'inline-flex';
            }
            if (checkbox) {
              checkbox.checked = false;
              checkbox.disabled = true;
            }
          } else {
            item.classList.remove('is-out-of-stock');
            if (stockBadge) stockBadge.style.display = 'none';
            if (checkbox) {
              checkbox.disabled = false;
            }
          }

          if (isChecked) {
            checkedCount++;
            totalOriginalCents += lineOrigCents;
            totalDiscountedCents += lineDiscCents;
            checkedAddonsForCart.push({
              id: variantId,
              quantity: qty,
              title: title,
            });

            if (!isAvailable) {
              outOfStockCheckedTitles.push(title);
            }
          }
        });

        // Store checked add-ons on widget
        widget._checkedItems = checkedAddonsForCart;
        if (addBtn) {
          addBtn._checkedItems = checkedAddonsForCart;
        }

        // Update price summary display
        if (finalPriceElem) {
          finalPriceElem.textContent = formatMoney(totalDiscountedCents);
        }
        if (originalPriceElem) {
          originalPriceElem.textContent = formatMoney(totalOriginalCents);
          originalPriceElem.style.display = totalOriginalCents > totalDiscountedCents ? 'inline' : 'none';
        }

        if (savingsPill && savingsTextElem) {
          if (checkedCount > 0 && totalOriginalCents > totalDiscountedCents) {
            const savings = totalOriginalCents - totalDiscountedCents;
            savingsTextElem.textContent = `Save ${formatMoney(savings)} (${discountPercentage}% OFF)`;
            savingsPill.style.display = 'inline-flex';
          } else {
            savingsPill.style.display = 'none';
          }
        }

        // Availability check
        if (outOfStockCheckedTitles.length > 0) {
          if (addBtn) {
            addBtn.disabled = true;
            addBtn.classList.add('is-out-of-stock-btn');
          }
          if (btnText) {
            btnText.textContent = 'Out of Stock';
          }
          if (stockAlert && alertText) {
            alertText.textContent = `${outOfStockCheckedTitles.join(', ')} is out of stock. Uncheck to proceed.`;
            stockAlert.style.display = 'flex';
          }
        } else {
          if (addBtn) {
            addBtn.disabled = false;
            addBtn.classList.remove('is-out-of-stock-btn');
          }
          if (stockAlert) {
            stockAlert.style.display = 'none';
          }

          // Dynamic Button text
          let dynamicText = 'Add to Cart with Add-Ons';
          if (checkedCount === 1) {
            dynamicText = 'Add Both to Cart';
          } else if (checkedCount > 1) {
            dynamicText = `Add with ${checkedCount} Add-Ons`;
          } else {
            dynamicText = 'Select an Add-On';
          }

          if (customBtnText && !customBtnText.startsWith('Add with') && !customBtnText.startsWith('Add Both')) {
            dynamicText = customBtnText;
          }

          if (btnText) {
            btnText.textContent = dynamicText;
          }
        }
      }

      // Listeners for checkboxes and variant selects
      items.forEach((item) => {
        const checkbox = item.querySelector('.stackup-addon-checkbox');
        const select = item.querySelector('.stackup-addon-variant-select');
        if (checkbox) checkbox.addEventListener('change', updateAddonsSummary);
        if (select) select.addEventListener('change', updateAddonsSummary);
      });

      // Sync main variant ID when theme variant selector changes
      document.addEventListener('change', (e) => {
        const form = e.target && e.target.closest && e.target.closest('form[action*="/cart/add"]');
        if (!form) return;
        const idInput = form.querySelector('[name="id"]');
        if (idInput && idInput.value && isMainProductVariant(widget, idInput.value)) {
          widget.dataset.mainVariantId = idInput.value;
        }
      });
      document.addEventListener('variant:change', (e) => {
        if (e?.detail?.variant?.id && isMainProductVariant(widget, e.detail.variant.id)) {
          widget.dataset.mainVariantId = e.detail.variant.id;
        }
      });
      if (window.PUB_SUB_EVENTS && typeof window.subscribe === 'function') {
        try {
          window.subscribe(window.PUB_SUB_EVENTS.variantChange, (event) => {
            const variant = event?.data?.variant;
            if (variant?.id && isMainProductVariant(widget, variant.id)) {
              widget.dataset.mainVariantId = variant.id;
            }
          });
        } catch { }
      }

      // Run calculation immediately on widget discovery
      updateAddonsSummary();

      // Click handler for widget's Add to Cart button
      if (addBtn) {
        addBtn.addEventListener('click', async function (e) {
          e.preventDefault();
          e.stopPropagation();
          if (addBtn.disabled) return;
          await handleAddonsAddToCart(widget, addBtn);
        });
      }
    });
  }

  async function handleAddonsAddToCart(widget, triggerBtn) {
    const rootUrl = window.Shopify?.routes?.root || '/';

    // 1. Gather checked add-on products directly from DOM
    const checkedItems = [];
    const itemRows = widget.querySelectorAll('.stackup-addon-item');
    itemRows.forEach((row) => {
      const checkbox = row.querySelector('.stackup-addon-checkbox');
      if (checkbox && checkbox.checked) {
        const select = row.querySelector('.stackup-addon-variant-select');
        let rawVariantId = select ? select.value : row.dataset.variantId;
        const qty = parseInt(row.dataset.quantity || '1', 10) || 1;
        const title = row.dataset.title || 'Add-on';
        const cleanedId = cleanVariantId(rawVariantId);

        if (cleanedId) {
          checkedItems.push({ id: cleanedId, quantity: qty, title });
        }
      }
    });

    // 2. Determine main product variant ID & quantity from matching product form
    const allForms = Array.from(document.querySelectorAll('form[action*="/cart/add"]'));
    const mainForm = allForms.find((f) => {
      const idEl = f.querySelector('[name="id"]');
      return idEl && idEl.value && isMainProductVariant(widget, idEl.value);
    }) || allForms[0] || null;
    const mainVariantInput = mainForm ? mainForm.querySelector('[name="id"]') : null;
    let mainVariantId = mainVariantInput?.value || widget.dataset.mainVariantId;
    mainVariantId = cleanVariantId(mainVariantId);

    const mainQtyInput = mainForm ? mainForm.querySelector('[name="quantity"]') : null;
    const mainQty = Math.max(1, parseInt(mainQtyInput?.value || '1', 10) || 1);

    // Guard against Theme Editor preview
    const isSamplePreview = mainVariantId === 'preview' || checkedItems.some((it) => String(it.id).includes('sample'));
    if (isSamplePreview) {
      const stockAlert = widget.querySelector('.stackup-addons-stock-alert');
      const alertText = widget.querySelector('.stackup-addons-alert-text');
      if (stockAlert && alertText) {
        alertText.textContent = 'Theme Editor Preview: Sample add-on products cannot be added to cart. Please test on an active live product.';
        stockAlert.style.display = 'flex';
      }
      return;
    }

    const itemsToAdd = [];
    if (mainVariantId && mainVariantId !== 'preview') {
      itemsToAdd.push({ id: mainVariantId, quantity: mainQty });
    }

    for (const addon of checkedItems) {
      if (addon.id && !String(addon.id).includes('sample')) {
        itemsToAdd.push({ id: addon.id, quantity: addon.quantity || 1 });
      }
    }

    if (itemsToAdd.length === 0) return;

    // UI Loading state
    const btnIcon = widget.querySelector('.stackup-addons-btn-icon');
    const btnText = widget.querySelector('.stackup-addons-btn-text');
    const btnSpinner = widget.querySelector('.stackup-addons-btn-spinner');
    const stockAlert = widget.querySelector('.stackup-addons-stock-alert');
    const alertText = widget.querySelector('.stackup-addons-alert-text');

    if (triggerBtn) triggerBtn.disabled = true;
    if (btnIcon) btnIcon.style.display = 'none';
    if (btnText) btnText.style.display = 'none';
    if (btnSpinner) btnSpinner.style.display = 'inline-flex';
    if (stockAlert) stockAlert.style.display = 'none';

    try {
      const selectedOfferId = getSelectedTrackOfferId(widget);
      if (selectedOfferId) {
        getStackUpTracker().trackCartClick(selectedOfferId);
      }
      setInternalFetch(true);
      const addResponse = await (originalFetch || fetch)(`${rootUrl}cart/add.js`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          items: itemsToAdd,
        }),
      });
      setInternalFetch(false);

      const responseData = await addResponse.json().catch(() => ({}));

      if (!addResponse.ok) {
        throw new Error(responseData.description || responseData.message || 'One or more items are out of stock.');
      }

      // Fetch fresh cart data to ensure UI updates
      try {
        const cartRes = await originalFetch(`${rootUrl}cart.js`);
        const cartData = await cartRes.json();
        if (cartData) {
          document.dispatchEvent(new CustomEvent('cart:updated', { detail: { cart: cartData } }));
          document.dispatchEvent(new CustomEvent('cart:refresh', { detail: { cart: cartData } }));
          document.documentElement.dispatchEvent(new CustomEvent('theme:cart:update', { detail: { cart: cartData } }));
          if (window.Shopify && typeof window.Shopify.onCartUpdate === 'function') {
            window.Shopify.onCartUpdate(cartData);
          }
        }
      } catch (e) {
        // Fallback: at least dispatch basic events
        document.dispatchEvent(new CustomEvent('cart:refresh', { bubbles: true }));
        document.dispatchEvent(new CustomEvent('theme:cart:changed', { bubbles: true }));
      }

      // Direct redirect to checkout so discount applies immediately
      window.location.href = `${rootUrl}checkout`;
    } catch (err) {
      setInternalFetch(false);
      console.error('[StackUp] Add-ons add to cart error:', err);
      if (stockAlert && alertText) {
        alertText.textContent = err.message || 'Could not add items to cart. Please try again.';
        stockAlert.style.display = 'flex';
      }
      if (triggerBtn) triggerBtn.disabled = false;
    } finally {
      if (btnSpinner) btnSpinner.style.display = 'none';
      if (btnIcon) btnIcon.style.display = 'inline-flex';
      if (btnText) btnText.style.display = '';
    }
  }

  function initStackUpCartInterceptors() {
    if (!originalFetch) return;

    // 1. Fetch Interceptor: Handles AJAX /cart/add and updates Cart Drawer (sections)
    if (!window._stackupSelectedFetchIntercepted && typeof window.fetch === 'function') {
      window._stackupSelectedFetchIntercepted = true;
      const baseFetch = window.fetch;
      window.fetch = async function () {
        const rawUrl = arguments[0];
        const url = typeof rawUrl === 'string' ? rawUrl : (rawUrl && rawUrl.url ? rawUrl.url : '');

        const isCartAdd = typeof url === 'string' && (
          url.includes('/cart/add.js') ||
          url.includes('/cart/add.json') ||
          url.endsWith('/cart/add') ||
          url.includes('/cart/add?')
        );

        // Native Theme Add to Cart Interception for Selected Products / Add-ons (Native Mode)
        if (isCartAdd && !isStackUpInternalFetch && !window._stackupInternalFetch) {
          const nativeWidget = document.querySelector('.stackup-addons-widget[data-show-atc="false"]');
          const checkedItems = nativeWidget && Array.isArray(nativeWidget._checkedItems)
            ? nativeWidget._checkedItems.filter((item) => item.id && item.id !== 'sample')
            : [];

          const incomingVariantId = extractVariantIdFromFetch(rawUrl, arguments[1]);
          const isTargetMainProduct = nativeWidget ? isMainProductVariant(nativeWidget, incomingVariantId) : false;
          const isBundleEligible = nativeWidget ? isEligibleBundleVariant(nativeWidget, incomingVariantId) : false;

          if (nativeWidget && checkedItems.length > 0 && isTargetMainProduct && isBundleEligible) {
            try {
              const incomingQty = extractQuantityFromFetch(rawUrl, arguments[1]);
              const { sections, sectionsUrl } = extractSectionsFromFetch(rawUrl, arguments[1]);

              // 1. Submit original request for main product
              const origResponse = await baseFetch.apply(this, arguments);
              if (!origResponse.ok) {
                return origResponse;
              }

              // 2. Add checked add-ons (scaled by main product quantity)
              const rootUrl = window.Shopify?.routes?.root || '/';
              const itemsToAdd = checkedItems.map((item) => ({
                id: cleanVariantId(item.id),
                quantity: (item.quantity || 1) * incomingQty,
              }));

              const addPayload = { items: itemsToAdd };
              if (sections) {
                addPayload.sections = sections;
                if (sectionsUrl) addPayload.sections_url = sectionsUrl;
              }

              const nativeOfferId = getSelectedTrackOfferId(nativeWidget);
              if (nativeOfferId) {
                getStackUpTracker().trackCartClick(nativeOfferId);
              }
              setInternalFetch(true);
              let subResponse;
              try {
                subResponse = await originalFetch(`${rootUrl}cart/add.js`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                  },
                  body: JSON.stringify(addPayload),
                });
              } finally {
                setInternalFetch(false);
              }

              // 3. Dispatch standard cart events so all theme cart drawers and bars update
              try {
                const cartRes = await originalFetch(`${rootUrl}cart.js`);
                const cartData = await cartRes.json();
                if (cartData) {
                  document.dispatchEvent(new CustomEvent('cart:updated', { detail: { cart: cartData } }));
                  document.dispatchEvent(new CustomEvent('cart:refresh', { detail: { cart: cartData } }));
                  document.documentElement.dispatchEvent(new CustomEvent('theme:cart:update', { detail: { cart: cartData } }));
                  if (window.Shopify && typeof window.Shopify.onCartUpdate === 'function') {
                    window.Shopify.onCartUpdate(cartData);
                  }
                }
              } catch { }

              // 4. Return merged response if sections were requested so native drawer opens with all items
              if (sections && subResponse.ok) {
                try {
                  const origJson = await origResponse.clone().json();
                  const subJson = await subResponse.json();
                  const mergedJson = Object.assign({}, origJson, {
                    sections: subJson.sections || origJson.sections,
                  });
                  const safeHeaders = new Headers();
                  safeHeaders.set('Content-Type', 'application/json');
                  return new Response(JSON.stringify(mergedJson), {
                    status: origResponse.status,
                    statusText: origResponse.statusText,
                    headers: safeHeaders,
                  });
                } catch {
                  return origResponse;
                }
              }

              return origResponse;
            } catch (err) {
              setInternalFetch(false);
              return baseFetch.apply(this, arguments);
            }
          }
        }

        // Standard execution for all other requests
        return baseFetch.apply(this, arguments);
      };
    }

    // 2. XMLHttpRequest Interceptor
    if (!window._stackupSelectedXHRIntercepted && window.XMLHttpRequest) {
      window._stackupSelectedXHRIntercepted = true;
      const originalOpen = XMLHttpRequest.prototype.open;
      const originalSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url) {
        this._stackupUrl = url;
        return originalOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function () {
        if (this._stackupUrl && typeof this._stackupUrl === 'string' && this._stackupUrl.includes('/cart/add')) {
          this.addEventListener('load', async () => {
            if (this.status >= 200 && this.status < 300 && !isStackUpInternalFetch && !window._stackupInternalFetch) {
              const nativeWidget = document.querySelector('.stackup-addons-widget[data-show-atc="false"]');
              const checkedItems = nativeWidget && Array.isArray(nativeWidget._checkedItems)
                ? nativeWidget._checkedItems.filter((item) => item.id && item.id !== 'sample')
                : [];
              if (nativeWidget && checkedItems.length > 0) {
                const rootUrl = window.Shopify?.routes?.root || '/';
                const formQtyInput = document.querySelector('form[action*="/cart/add"] [name="quantity"]');
                const xhrMainQty = formQtyInput ? Math.max(1, parseInt(formQtyInput.value, 10) || 1) : 1;
                const mainInput = document.querySelector('form[action*="/cart/add"] [name="id"]');
                const mainVarId = mainInput ? mainInput.value : nativeWidget.dataset.mainVariantId;

                if (isMainProductVariant(nativeWidget, mainVarId) && isEligibleBundleVariant(nativeWidget, mainVarId)) {
                  const itemsToAdd = checkedItems.map((item) => ({
                    id: cleanVariantId(item.id),
                    quantity: (item.quantity || 1) * xhrMainQty,
                  }));
                  try {
                    const nativeOfferId = getSelectedTrackOfferId(nativeWidget);
                    if (nativeOfferId) {
                      getStackUpTracker().trackCartClick(nativeOfferId);
                    }
                    setInternalFetch(true);
                    await originalFetch(`${rootUrl}cart/add.js`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                      body: JSON.stringify({ items: itemsToAdd }),
                    });
                    setInternalFetch(false);
                    const cartRes = await originalFetch(`${rootUrl}cart.js`);
                    const cartData = await cartRes.json();
                    if (cartData) {
                      document.dispatchEvent(new CustomEvent('cart:updated', { detail: { cart: cartData } }));
                      document.dispatchEvent(new CustomEvent('cart:refresh', { detail: { cart: cartData } }));
                    }
                  } catch {
                    setInternalFetch(false);
                  }
                }
              }
            }
          });
        }
        return originalSend.apply(this, arguments);
      };
    }

    // 3. Non-AJAX Form Submission Interceptor for Selected Products (Native Mode)
    if (!window._stackupSelectedFormSubmitAttached) {
      window._stackupSelectedFormSubmitAttached = true;
      document.addEventListener('submit', function (e) {
        const form = e.target;
        if (!form || !form.action || !form.action.includes('/cart/add')) return;

        const nativeWidget = document.querySelector('.stackup-addons-widget[data-show-atc="false"]');
        if (!nativeWidget) return;

        const checkedItems = Array.isArray(nativeWidget._checkedItems)
          ? nativeWidget._checkedItems.filter((item) => item.id && item.id !== 'sample')
          : [];
        if (checkedItems.length === 0) return;

        const mainInput = form.querySelector('[name="id"]');
        const mainVariantId = mainInput ? mainInput.value : nativeWidget.dataset.mainVariantId;
        if (!isMainProductVariant(nativeWidget, mainVariantId)) return;
        if (!isEligibleBundleVariant(nativeWidget, mainVariantId)) return;

        // Allow theme AJAX scripts to call e.preventDefault() first
        setTimeout(async () => {
          if (e.defaultPrevented) return; // Handled by fetch interceptor

          // Theme did NOT prevent default - standard full-page form submit
          e.preventDefault();

          const rootUrl = window.Shopify?.routes?.root || '/';
          const mainQtyInput = form.querySelector('[name="quantity"]');
          const userMultiplier = mainQtyInput ? Math.max(1, parseInt(mainQtyInput.value, 10) || 1) : 1;

          const itemsToAdd = [];
          if (mainVariantId && mainVariantId !== 'preview') {
            itemsToAdd.push({ id: cleanVariantId(mainVariantId), quantity: userMultiplier });
          }
          for (const item of checkedItems) {
            itemsToAdd.push({ id: cleanVariantId(item.id), quantity: (item.quantity || 1) * userMultiplier });
          }

          if (itemsToAdd.length === 0) return;

          try {
            const nativeOfferId = getSelectedTrackOfferId(nativeWidget);
            if (nativeOfferId) {
              getStackUpTracker().trackCartClick(nativeOfferId);
            }
            setInternalFetch(true);
            await originalFetch(`${rootUrl}cart/add.js`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
              },
              body: JSON.stringify({ items: itemsToAdd }),
            });
            setInternalFetch(false);

            const returnTo = form.querySelector('[name="return_to"]')?.value;
            const safeReturnTo = returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : `${rootUrl}cart`;
            window.location.href = safeReturnTo;
          } catch (err) {
            setInternalFetch(false);
            form.submit();
          }
        }, 0);
      }, false);
    }

    // 4. Buy It Now (Shopify Payment Button) Interceptor for Selected Products (Native Mode)
    if (!window._stackupSelectedBuyNowAttached) {
      window._stackupSelectedBuyNowAttached = true;
      document.addEventListener('click', async function (e) {
        const buyNowBtn = e.target && e.target.closest && e.target.closest('.shopify-payment-button button, [data-testid="Checkout-button"]');
        if (!buyNowBtn) return;

        const nativeWidget = document.querySelector('.stackup-addons-widget[data-show-atc="false"]');
        if (!nativeWidget) return;

        const checkedItems = Array.isArray(nativeWidget._checkedItems)
          ? nativeWidget._checkedItems.filter((item) => item.id && item.id !== 'sample')
          : [];
        if (checkedItems.length === 0) return;

        const form = buyNowBtn.closest('form') || document.querySelector('form[action*="/cart/add"]');
        const mainInput = form ? form.querySelector('[name="id"]') : null;
        const mainVariantId = mainInput ? mainInput.value : nativeWidget.dataset.mainVariantId;
        if (!isMainProductVariant(nativeWidget, mainVariantId)) return;
        if (!isEligibleBundleVariant(nativeWidget, mainVariantId)) return;

        // Bundle items are selected: intercept native Buy It Now to buy the complete bundle
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const mainQtyInput = form ? form.querySelector('[name="quantity"]') : null;
        const userMultiplier = mainQtyInput ? Math.max(1, parseInt(mainQtyInput.value, 10) || 1) : 1;

        const itemsToAdd = [];
        if (mainVariantId && mainVariantId !== 'preview') {
          itemsToAdd.push({ id: cleanVariantId(mainVariantId), quantity: userMultiplier });
        }
        for (const item of checkedItems) {
          itemsToAdd.push({ id: cleanVariantId(item.id), quantity: (item.quantity || 1) * userMultiplier });
        }

        if (itemsToAdd.length === 0) return;

        buyNowBtn.disabled = true;
        buyNowBtn.style.opacity = '0.6';

        try {
          const nativeOfferId = getSelectedTrackOfferId(nativeWidget);
          if (nativeOfferId) {
            getStackUpTracker().trackCartClick(nativeOfferId);
          }
          const rootUrl = window.Shopify?.routes?.root || '/';
          setInternalFetch(true);
          const addRes = await originalFetch(`${rootUrl}cart/add.js`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json',
            },
            body: JSON.stringify({ items: itemsToAdd }),
          });
          setInternalFetch(false);

          if (!addRes.ok) throw new Error('Add to cart failed');

          window.location.href = `${rootUrl}checkout`;
        } catch (err) {
          setInternalFetch(false);
          buyNowBtn.disabled = false;
          buyNowBtn.style.opacity = '1';
        }
      }, true); // Capture phase ensures we run before Shopify payment button listeners
    }
  }

  window.addEventListener('pageshow', () => {
    document.querySelectorAll('.stackup-addons-widget .stackup-addons-add-btn').forEach((btn) => {
      btn.disabled = false;
      const spinner = btn.querySelector('.stackup-addons-btn-spinner');
      const icon = btn.querySelector('.stackup-addons-btn-icon');
      const text = btn.querySelector('.stackup-addons-btn-text');
      if (spinner) spinner.style.display = 'none';
      if (icon) icon.style.display = 'inline-flex';
      if (text) text.style.display = '';
    });
    document.querySelectorAll('.shopify-payment-button button').forEach((btn) => {
      btn.disabled = false;
      btn.style.opacity = '';
    });
  });

  function checkIsAppEnabled() {
    return !!(
      document.querySelector('[data-stackup-embed-active]') ||
      window.StackUpAppEmbedActive === true ||
      document.documentElement.classList.contains('stackup-active') ||
      (document.body && document.body.classList.contains('stackup-active'))
    );
  }

  function initSelectedModule() {
    const isEmbedActive = checkIsAppEnabled();
    const widgets = document.querySelectorAll('.stackup-addons-widget');
    if (!isEmbedActive) {
      widgets.forEach((w) => {
        w.classList.remove('stackup-visible');
        w.style.setProperty('display', 'none', 'important');
      });
      return;
    }
    widgets.forEach((w) => {
      w.classList.add('stackup-visible');
      w.style.removeProperty('display');
    });
    try { initStackUpCartInterceptors(); } catch (e) { console.warn('[StackUp:Selected] Cart interceptors init warning:', e); }
    try { initStackUpAddonsWidgets(); } catch (e) { console.warn('[StackUp:Selected] Addons widget init warning:', e); }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSelectedModule);
  } else {
    initSelectedModule();
  }
  window.addEventListener('load', initSelectedModule);
  document.addEventListener('shopify:section:load', initSelectedModule);
  document.addEventListener('shopify:section:select', initSelectedModule);
  document.addEventListener('shopify:block:select', initSelectedModule);
  document.addEventListener('shopify:block:deselect', initSelectedModule);
})();
