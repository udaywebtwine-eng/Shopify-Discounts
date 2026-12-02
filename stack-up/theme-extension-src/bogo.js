import { getStackUpTracker } from './lib/tracker.js';

/**
 * StackUp BOGO Deals - Standalone Widget Module
 * Supports Buy X Get Y deals with Native Theme Button Interception, Variant Sync, Quantity Scaling
 * No widget is shared with stack-up.js or any other module
 */

function getBogoTrackTarget(widget) {
  const productId = widget?.dataset?.mainProductId;
  if (!productId || productId === 'preview') return null;
  return { productId, offerType: 'BOGO' };
}

(function () {
  'use strict';

  // =========================================================================
  // Shared Helpers
  // =========================================================================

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

  function checkIsAppEnabled() {
    return !!(
      document.querySelector('[data-stackup-embed-active]') ||
      window.StackUpAppEmbedActive === true ||
      document.documentElement.classList.contains('stackup-active') ||
      (document.body && document.body.classList.contains('stackup-active'))
    );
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
    let qty = 0;
    try {
      const url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      if (typeof url === 'string' && url.includes('quantity=')) {
        const parsedUrl = new URL(url, window.location.origin);
        const q = parsedUrl.searchParams.get('quantity');
        if (q) qty = parseInt(q, 10) || 0;
      }
      const body = init?.body || (input && typeof input !== 'string' ? input.body : null);
      if (body && qty <= 0) {
        if (typeof FormData !== 'undefined' && body instanceof FormData) {
          const q = body.get('quantity') || body.get('items[0][quantity]');
          if (q) qty = parseInt(q, 10) || 0;
        } else if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
          const q = body.get('quantity') || body.get('items[0][quantity]');
          if (q) qty = parseInt(q, 10) || 0;
        } else if (typeof body === 'string') {
          try {
            const parsed = JSON.parse(body);
            const q = parsed.quantity || parsed.items?.[0]?.quantity;
            if (q) qty = parseInt(q, 10) || 0;
          } catch {
            const match = body.match(/(?:^|&)quantity=(\d+)/);
            if (match) qty = parseInt(match[1], 10) || 0;
          }
        }
      }
    } catch { }
    if (qty <= 0) {
      const formQtyInput = document.querySelector('form[action*="/cart/add"] [name="quantity"]');
      if (formQtyInput && formQtyInput.value) {
        const parsed = parseInt(formQtyInput.value, 10);
        if (parsed > 0) qty = parsed;
      }
    }
    return Math.max(1, qty || 1);
  }

  function withUpdatedFetchQuantity(input, init, targetBuyQty, targetMainVariantId) {
    if (!init || !init.body) return { input, init, mutated: false };
    const body = init.body;
    try {
      if (typeof FormData !== 'undefined' && body instanceof FormData) {
        if (body.has('items[0][quantity]')) {
          body.set('items[0][quantity]', String(targetBuyQty));
        } else {
          body.set('quantity', String(targetBuyQty));
        }
        if (targetMainVariantId) {
          if (body.has('items[0][id]')) {
            body.set('items[0][id]', String(targetMainVariantId));
          } else {
            body.set('id', String(targetMainVariantId));
          }
        }
        return { input, init, mutated: true };
      }
      if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
        if (body.has('items[0][quantity]')) {
          body.set('items[0][quantity]', String(targetBuyQty));
        } else {
          body.set('quantity', String(targetBuyQty));
        }
        if (targetMainVariantId) {
          if (body.has('items[0][id]')) {
            body.set('items[0][id]', String(targetMainVariantId));
          } else {
            body.set('id', String(targetMainVariantId));
          }
        }
        return { input, init, mutated: true };
      }
      if (typeof body === 'string') {
        try {
          const parsed = JSON.parse(body);
          if (Array.isArray(parsed.items) && parsed.items.length > 0) {
            parsed.items[0].quantity = targetBuyQty;
            if (targetMainVariantId) parsed.items[0].id = parseInt(String(targetMainVariantId), 10) || targetMainVariantId;
          } else {
            parsed.quantity = targetBuyQty;
            if (targetMainVariantId) parsed.id = parseInt(String(targetMainVariantId), 10) || targetMainVariantId;
          }
          return { input, init: Object.assign({}, init, { body: JSON.stringify(parsed) }), mutated: true };
        } catch {
          let updatedBody = /(?:^|&)quantity=/.test(body)
            ? body.replace(/(^|&)quantity=[^&]*/, `$1quantity=${encodeURIComponent(targetBuyQty)}`)
            : `${body}&quantity=${encodeURIComponent(targetBuyQty)}`;
          if (targetMainVariantId) {
            updatedBody = /(?:^|&)id=/.test(updatedBody)
              ? updatedBody.replace(/(^|&)id=[^&]*/, `$1id=${encodeURIComponent(targetMainVariantId)}`)
              : `${updatedBody}&id=${encodeURIComponent(targetMainVariantId)}`;
          }
          return { input, init: Object.assign({}, init, { body: updatedBody }), mutated: true };
        }
      }
    } catch (e) {
      console.warn('[StackUp:BOGO] withUpdatedFetchQuantity error:', e);
    }
    return { input, init, mutated: false };
  }

  // =========================================================================
  // BOGO Widget Initialization & Interception
  // =========================================================================

  function initStackUpBogoWidgets() {
    const widgets = document.querySelectorAll('.stackup-bogo-container');
    if (!widgets || widgets.length === 0) return;

    widgets.forEach((widget) => {
      if (widget.dataset.initialized) return;
      widget.dataset.initialized = 'true';

      const bogoTrackTarget = getBogoTrackTarget(widget);
      if (bogoTrackTarget) {
        getStackUpTracker().observeOfferView(widget, bogoTrackTarget);
      }

      const buyVariantSelect = widget.querySelector('#stackup-bogo-buy-variant');
      const getVariantSelect = widget.querySelector('#stackup-bogo-get-variant');
      const addBtn = widget.querySelector('#stackup-bogo-add-btn');

      const dealType = widget.dataset.dealType || 'BOGO';
      const isSameItem = widget.dataset.isSameItem
        ? widget.dataset.isSameItem !== 'false'
        : (dealType === 'BOGO' || dealType === 'BUY_X_GET_X');
      const buyQty = parseInt(widget.dataset.buyQty || '1', 10);
      const getQty = parseInt(widget.dataset.getQty || '1', 10);
      const discountType = widget.dataset.discountType || 'P';
      const discountVal = parseFloat(widget.dataset.discountVal || '100');
      const showAtc = widget.dataset.showAtc !== 'false';
      const mainProductId = widget.dataset.mainProductId;
      const mainVariantIds = (widget.dataset.mainVariantIds || '').split(',').filter(Boolean);
      const eligibleMainVids = (widget.dataset.eligibleMainVariants || '').split(',').filter(Boolean);

      // Track widget state
      widget._bogoState = {
        buyVariantId: '',
        buyQty: buyQty,
        getVariantId: '',
        getQty: getQty,
        userPickedWidgetVariant: false,
      };

      function updateTotals() {
        let buyPrice = 0;
        let buyVariantTitle = '';
        let buyVariantId = '';

        if (buyVariantSelect) {
          if (buyVariantSelect.tagName === 'SELECT') {
            const opt = buyVariantSelect.options[buyVariantSelect.selectedIndex];
            buyPrice = parseFloat(opt?.dataset?.price || '0');
            buyVariantTitle = opt?.textContent?.replace(/\(Out of stock\)/i, '').trim() || '';
            buyVariantId = buyVariantSelect.value;
          } else {
            buyPrice = parseFloat(buyVariantSelect.dataset?.price || '0');
            buyVariantTitle = buyVariantSelect.dataset?.title || '';
            buyVariantId = buyVariantSelect.value;
          }
        }

        // Store state
        widget._bogoState.buyVariantId = buyVariantId;

        // Same product reward mirrors Buy product variant
        if (isSameItem) {
          if (getVariantSelect && getVariantSelect.tagName === 'INPUT') {
            getVariantSelect.value = buyVariantId;
            getVariantSelect.dataset.price = buyPrice;
          }
          const getVariantTitleEl = widget.querySelector('.stackup-bogo-get-variant-title');
          if (getVariantTitleEl && buyVariantTitle) {
            getVariantTitleEl.textContent = buyVariantTitle;
          }
        }

        let getPrice = 0;
        if (isSameItem) {
          getPrice = buyPrice;
        } else if (getVariantSelect) {
          if (getVariantSelect.tagName === 'SELECT') {
            const opt = getVariantSelect.options[getVariantSelect.selectedIndex];
            getPrice = parseFloat(opt?.dataset?.price || '0');
          } else {
            getPrice = parseFloat(getVariantSelect.dataset?.price || '0');
          }
        }

        // Store state
        widget._bogoState.getVariantId = getVariantSelect ? getVariantSelect.value : buyVariantId;

        const buyTotal = buyPrice * buyQty;
        const getOriginalTotal = getPrice * getQty;

        const rawRate = window.Shopify && window.Shopify.currency && parseFloat(window.Shopify.currency.rate);
        const currencyRate = (!rawRate || isNaN(rawRate) || rawRate <= 0) ? 1.0 : rawRate;
        let rawDiscount = 0;
        if (discountType === 'F') {
          rawDiscount = discountVal * currencyRate * 100 * getQty;
        } else {
          rawDiscount = getOriginalTotal * (discountVal / 100);
        }

        const discountAmount = Math.min(getOriginalTotal, rawDiscount);

        const badgeEl = widget.querySelector('.stackup-bogo-badge-text');
        if (badgeEl) {
          const itemWord = getQty > 1 ? 'items' : 'item';
          if (discountType === 'F') {
            badgeEl.textContent = `Add ${getQty} ${itemWord} for ${formatMoney(discountVal * currencyRate * 100)} off`;
          } else {
            badgeEl.textContent = `Add ${getQty} ${itemWord} for ${discountVal}% off`;
          }
        }

        const discountedGetTotal = Math.max(0, getOriginalTotal - discountAmount);
        const originalGrandTotal = buyTotal + getOriginalTotal;
        const finalGrandTotal = buyTotal + discountedGetTotal;

        const buySubtotalEl = widget.querySelector('.stackup-bogo-buy-subtotal');
        const buyUnitEl = widget.querySelector('.stackup-bogo-buy-unit');
        if (buySubtotalEl) buySubtotalEl.textContent = formatMoney(buyTotal);
        if (buyUnitEl) buyUnitEl.textContent = formatMoney(buyPrice) + ' per item';

        const getSubtotalEl = widget.querySelector('.stackup-bogo-get-subtotal');
        const getOriginalEl = widget.querySelector('.stackup-bogo-get-original');
        const getUnitEl = widget.querySelector('.stackup-bogo-get-unit');

        if (getSubtotalEl) getSubtotalEl.textContent = formatMoney(discountedGetTotal);
        if (getOriginalEl) getOriginalEl.textContent = formatMoney(getOriginalTotal);
        if (getUnitEl)
          getUnitEl.textContent = formatMoney(getQty > 0 ? discountedGetTotal / getQty : 0) + ' per item';

        const discountValEl = widget.querySelector('.stackup-bogo-discount-val');
        if (discountValEl) discountValEl.textContent = '-' + formatMoney(discountAmount);

        const grandOrigEl = widget.querySelector('.stackup-bogo-grand-original');
        const grandFinalEl = widget.querySelector('.stackup-bogo-grand-final');
        if (grandOrigEl) grandOrigEl.textContent = formatMoney(originalGrandTotal);
        if (grandFinalEl) grandFinalEl.textContent = formatMoney(finalGrandTotal);

        // Availability check
        const buyOpt = buyVariantSelect?.tagName === 'SELECT' ? buyVariantSelect.options[buyVariantSelect.selectedIndex] : null;
        const buyAvailable = buyOpt ? buyOpt.dataset?.available !== 'false' : (buyVariantSelect?.dataset?.available !== 'false');
        const getOpt = getVariantSelect?.tagName === 'SELECT' ? getVariantSelect.options[getVariantSelect.selectedIndex] : null;
        const getAvailable = isSameItem
          ? buyAvailable
          : (getOpt ? getOpt.dataset?.available !== 'false' : (getVariantSelect?.dataset?.available !== 'false'));

        if (addBtn) {
          const labelEl = addBtn.querySelector('.stackup-bogo-btn-label');
          if (!buyAvailable || !getAvailable) {
            addBtn.disabled = true;
            addBtn.style.opacity = '0.6';
            addBtn.style.cursor = 'not-allowed';
            if (labelEl) labelEl.textContent = 'Unavailable (Out of stock)';
          } else {
            addBtn.disabled = false;
            addBtn.style.opacity = '1';
            addBtn.style.cursor = 'pointer';
            if (labelEl) labelEl.textContent = widget.dataset.btnText || 'Claim Deal & Add to Cart';
          }
        }
      }

      // Variant sync listeners (without synthetic event recursion)
      if (buyVariantSelect && buyVariantSelect.tagName === 'SELECT') {
        buyVariantSelect.addEventListener('change', () => {
          widget._bogoState.userPickedWidgetVariant = true;
          updateTotals();
          document.querySelectorAll('form[action*="/cart/add"] [name="id"]').forEach((input) => {
            if (input.value !== buyVariantSelect.value) {
              input.value = buyVariantSelect.value;
            }
          });
        });
      }
      if (getVariantSelect && getVariantSelect.tagName === 'SELECT') {
        getVariantSelect.addEventListener('change', updateTotals);
      }

      function handleThemeVariantChange(selectedThemeVariantId) {
        const cleanId = cleanVariantId(selectedThemeVariantId);
        if (!cleanId) return;
        widget._bogoState.userPickedWidgetVariant = false;
        if (buyVariantSelect && buyVariantSelect.tagName === 'SELECT') {
          const matchingOpt = Array.from(buyVariantSelect.options).find(
            (opt) => cleanVariantId(opt.value) === cleanId
          );
          if (matchingOpt) {
            buyVariantSelect.value = matchingOpt.value;
          }
        }
        updateTotals();
      }

      document.addEventListener('change', (e) => {
        const form = e.target && e.target.closest && e.target.closest('form[action*="/cart/add"]');
        if (!form) return;
        const idInput = form.querySelector('[name="id"]');
        if (idInput && idInput.value && (mainVariantIds.length === 0 || mainVariantIds.includes(cleanVariantId(idInput.value)))) {
          handleThemeVariantChange(idInput.value);
        }
      });
      document.addEventListener('variant:change', (e) => {
        if (e?.detail?.variant?.id) handleThemeVariantChange(e.detail.variant.id);
      });
      if (window.PUB_SUB_EVENTS && typeof window.subscribe === 'function') {
        try {
          window.subscribe(window.PUB_SUB_EVENTS.variantChange, (event) => {
            if (event?.data?.variant?.id) handleThemeVariantChange(event.data.variant.id);
          });
        } catch { }
      }

      updateTotals();

      // Widget's own Add to Cart button (when show_atc=true)
      if (addBtn) {
        addBtn.addEventListener('click', function (e) {
          e.preventDefault();

          const rawBuyId = buyVariantSelect ? buyVariantSelect.value : null;
          const rawGetId = getVariantSelect ? getVariantSelect.value : null;

          let buyVariantId = cleanVariantId(rawBuyId);
          let getVariantId = cleanVariantId(rawGetId);

          if (isSameItem) {
            getVariantId = buyVariantId;
          }

          if (!buyVariantId || !getVariantId) {
            alert('Please select the product variant.');
            return;
          }

          const iconEl = addBtn.querySelector('.stackup-bogo-btn-icon');
          const labelEl = addBtn.querySelector('.stackup-bogo-btn-label');
          const spinnerEl = addBtn.querySelector('.stackup-bogo-btn-spinner');

          addBtn.disabled = true;
          addBtn.style.opacity = '0.75';
          addBtn.style.cursor = 'not-allowed';
          if (iconEl) iconEl.style.display = 'none';
          if (labelEl) labelEl.style.display = 'none';
          if (spinnerEl) spinnerEl.style.display = 'inline-flex';

          let items = [];
          
          // Always push Buy items first
          items.push({
            id: parseInt(buyVariantId, 10),
            quantity: buyQty,
          });
          
          // Always push Get items second (even if same variant as Buy)
          // This ensures: Buy 2 Get 1 = 2 items + 1 item = 3 items in cart
          if (isSameItem) {
            // Same-item reward, add as separate line
            items.push({
              id: parseInt(buyVariantId, 10),
              quantity: getQty,
            });
          } else {
            // Different variants, add Get as separate line
            items.push({
              id: parseInt(getVariantId, 10),
              quantity: getQty,
            });
          }

          const rootUrl = window.Shopify?.routes?.root || '/';

          if (bogoTrackTarget) {
            getStackUpTracker().trackCartClick(bogoTrackTarget);
          }

          setInternalFetch(true);
          try {
            fetch(`${rootUrl}cart/add.js`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
              body: JSON.stringify({ items: items }),
            })
              .then((res) => {
                if (!res.ok) {
                  return res.json().then((errData) => {
                    throw new Error(errData.description || errData.message || 'Error adding to cart.');
                  });
                }
                return res.json();
              })
              .then((data) => {
                document.dispatchEvent(new CustomEvent('cart:updated', { bubbles: true }));
                document.dispatchEvent(new CustomEvent('cart:refresh', { bubbles: true }));
                window.location.href = `${rootUrl}checkout`;
              })
              .catch((err) => {
                console.error('[StackUp:BOGO] Add to cart error:', err);
                alert(err.message || 'Could not add to cart. Please try again.');
                addBtn.disabled = false;
                addBtn.style.opacity = '1';
                addBtn.style.cursor = 'pointer';
                if (iconEl) iconEl.style.display = 'inline-flex';
                if (labelEl) labelEl.style.display = 'inline';
                if (spinnerEl) spinnerEl.style.display = 'none';
              })
              .finally(() => {
                setInternalFetch(false);
              });
          } catch (e) {
            console.error('[StackUp:BOGO] Widget click error:', e);
            setInternalFetch(false);
          }
        });
      }

      // Native theme button interception (when show_atc=false)
      if (!showAtc && originalFetch) {
        setupNativeThemeInterception(widget, dealType, buyQty, getQty, mainVariantIds, eligibleMainVids, mainProductId);
      }
    });
  }

  function setupNativeThemeInterception() {
    const rootUrl = window.Shopify?.routes?.root || '/';

    function getWidgetContext(activeWidget) {
      const dType = activeWidget.dataset.dealType || 'BOGO';
      const isSameItem = activeWidget.dataset.isSameItem
        ? activeWidget.dataset.isSameItem !== 'false'
        : (dType === 'BOGO' || dType === 'BUY_X_GET_X');
      const bQty = parseInt(activeWidget.dataset.buyQty || '1', 10) || 1;
      const gQty = parseInt(activeWidget.dataset.getQty || '1', 10) || 1;
      const mVarIds = (activeWidget.dataset.mainVariantIds || '').split(',').filter(Boolean);
      const eVarIds = (activeWidget.dataset.eligibleMainVariants || '').split(',').filter(Boolean);
      const buySel = activeWidget.querySelector('#stackup-bogo-buy-variant');
      const getSel = activeWidget.querySelector('#stackup-bogo-get-variant');
      return { dType, isSameItem, bQty, gQty, mVarIds, eVarIds, buySel, getSel };
    }

    function resolveBogoItems(activeWidget, themeMainVariantId, themeQty) {
      const { isSameItem, bQty, gQty, buySel, getSel } = getWidgetContext(activeWidget);
      const targetBuyQty = bQty * themeQty;
      const targetGetQty = gQty * themeQty;

      let buyVariantId = cleanVariantId(themeMainVariantId);
      if (activeWidget._bogoState?.userPickedWidgetVariant && buySel) {
        const widgetBuyVal = buySel.tagName === 'SELECT'
          ? buySel.value
          : (buySel.dataset?.variantId || buySel.value);
        if (widgetBuyVal) buyVariantId = cleanVariantId(widgetBuyVal);
      }

      let getVariantId = buyVariantId;
      if (!isSameItem && getSel) {
        const rawGetVal = getSel.tagName === 'SELECT'
          ? getSel.value
          : (getSel.dataset?.variantId || getSel.value);
        if (rawGetVal) getVariantId = cleanVariantId(rawGetVal);
      }

      const isSelfBogo = isSameItem || buyVariantId === getVariantId;
      const primaryTargetQty = isSelfBogo ? (targetBuyQty + targetGetQty) : targetBuyQty;

      return {
        buyVariantId,
        getVariantId,
        isSelfBogo,
        targetBuyQty,
        targetGetQty,
        primaryTargetQty,
      };
    }

    // 1. Intercept window.fetch for /cart/add
    if (!window._stackupBogoFetchIntercepted) {
      window._stackupBogoFetchIntercepted = true;
      const baseFetch = window.fetch;

      window.fetch = async function () {
        const input = arguments[0];
        const init = arguments[1];
        const url = typeof input === 'string' ? input : (input?.url || '');
        const isCartAddUrl = typeof url === 'string' && (
          url.includes('/cart/add.js') ||
          url.includes('/cart/add.json') ||
          url.endsWith('/cart/add') ||
          url.includes('/cart/add?')
        );

        if (isCartAddUrl && !isStackUpInternalFetch && !window._stackupInternalFetch) {
          const activeWidget = document.querySelector('.stackup-bogo-container[data-show-atc="false"]');
          if (activeWidget) {
            const { mVarIds, eVarIds } = getWidgetContext(activeWidget);
            const themeMainVariantId = extractVariantIdFromFetch(input, init);
            const themeQty = extractQuantityFromFetch(input, init);

            const isMainProductVariant = !themeMainVariantId || mVarIds.length === 0 || mVarIds.some((vid) => cleanVariantId(vid) === themeMainVariantId);
            const isEligibleVariant = !themeMainVariantId || eVarIds.length === 0 || eVarIds.some((vid) => cleanVariantId(vid) === themeMainVariantId);

            if (isMainProductVariant && isEligibleVariant) {
              try {
                const resolved = resolveBogoItems(activeWidget, themeMainVariantId || activeWidget._bogoState?.buyVariantId, themeQty);
                const { sections, sectionsUrl } = extractSectionsFromFetch(input, init);

                let fetchInput = input;
                let fetchInit = init;
                let mainMutated = false;

                if (resolved.primaryTargetQty !== themeQty || (activeWidget._bogoState?.userPickedWidgetVariant && resolved.buyVariantId !== themeMainVariantId)) {
                  const updated = withUpdatedFetchQuantity(input, init, resolved.primaryTargetQty, resolved.buyVariantId);
                  fetchInput = updated.input;
                  fetchInit = updated.init;
                  mainMutated = updated.mutated;
                }

              // Step 1: Run primary request (with updated total quantity for Self-BOGO or Buy X qty for BUY_X_GET_Y)
              const origResponse = mainMutated
                ? await baseFetch.call(window, fetchInput, fetchInit)
                : await baseFetch.apply(window, arguments);

              if (!origResponse.ok) {
                return origResponse;
              }

              // Step 2: Add any remaining delta (if request body was immutable) + Get Y item (for BUY_X_GET_Y)
              const itemsToAdd = [];
              if (!mainMutated && resolved.primaryTargetQty > themeQty && resolved.buyVariantId) {
                itemsToAdd.push({
                  id: parseInt(resolved.buyVariantId, 10) || resolved.buyVariantId,
                  quantity: resolved.primaryTargetQty - themeQty,
                });
              }
              if (!resolved.isSelfBogo && resolved.getVariantId && resolved.targetGetQty > 0) {
                itemsToAdd.push({
                  id: parseInt(resolved.getVariantId, 10) || resolved.getVariantId,
                  quantity: resolved.targetGetQty,
                });
              }

              let subResponse = null;
              if (itemsToAdd.length > 0) {
                const nativeBogoTarget = getBogoTrackTarget(activeWidget);
                if (nativeBogoTarget) {
                  getStackUpTracker().trackCartClick(nativeBogoTarget);
                }
                const addPayload = { items: itemsToAdd };
                if (sections) {
                  addPayload.sections = sections;
                  if (sectionsUrl) addPayload.sections_url = sectionsUrl;
                }
                setInternalFetch(true);
                try {
                  subResponse = await originalFetch(`${rootUrl}cart/add.js`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify(addPayload),
                  });
                } finally {
                  setInternalFetch(false);
                }
              }

              // Step 3: Dispatch standard cart events
              try {
                const cartRes = await originalFetch(`${rootUrl}cart.js`);
                if (cartRes.ok) {
                  const cartData = await cartRes.json();
                  document.dispatchEvent(new CustomEvent('cart:updated', { detail: { cart: cartData } }));
                  document.dispatchEvent(new CustomEvent('cart:refresh', { detail: { cart: cartData } }));
                  document.documentElement.dispatchEvent(new CustomEvent('theme:cart:update', { detail: { cart: cartData } }));
                  if (window.Shopify && typeof window.Shopify.onCartUpdate === 'function') {
                    window.Shopify.onCartUpdate(cartData);
                  }
                }
              } catch { }

              // Step 4: Merge sections if follow-up items were added
              if (sections && subResponse && subResponse.ok) {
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
              } catch (e) {
                setInternalFetch(false);
                console.warn('[StackUp:BOGO] Fetch interception error:', e);
              }
            }
          }
        }

        return baseFetch.apply(this, arguments);
      };
    }

    // 2. XMLHttpRequest Interceptor
    if (!window._stackupBogoXHRIntercepted && window.XMLHttpRequest) {
      window._stackupBogoXHRIntercepted = true;
      const originalOpen = XMLHttpRequest.prototype.open;
      const originalSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url) {
        this._stackupBogoUrl = url;
        return originalOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function () {
        if (this._stackupBogoUrl && typeof this._stackupBogoUrl === 'string' && this._stackupBogoUrl.includes('/cart/add')) {
          this.addEventListener('load', async () => {
            if (this.status >= 200 && this.status < 300 && !isStackUpInternalFetch && !window._stackupInternalFetch) {
              const activeWidget = document.querySelector('.stackup-bogo-container[data-show-atc="false"]');
              if (!activeWidget) return;
              const { mVarIds, eVarIds } = getWidgetContext(activeWidget);
              const form = document.querySelector('form[action*="/cart/add"]');
              const mainVarId = form?.querySelector('[name="id"]')?.value || activeWidget._bogoState?.buyVariantId;
              const xhrQty = Math.max(1, parseInt(form?.querySelector('[name="quantity"]')?.value || '1', 10) || 1);
              const cleanVar = cleanVariantId(mainVarId);
              if (
                (mVarIds.length === 0 || mVarIds.some((v) => cleanVariantId(v) === cleanVar)) &&
                (eVarIds.length === 0 || eVarIds.some((v) => cleanVariantId(v) === cleanVar))
              ) {
                const resolved = resolveBogoItems(activeWidget, cleanVar, xhrQty);
                const itemsToAdd = [];
                if (resolved.primaryTargetQty > xhrQty && resolved.buyVariantId) {
                  itemsToAdd.push({
                    id: parseInt(resolved.buyVariantId, 10) || resolved.buyVariantId,
                    quantity: resolved.primaryTargetQty - xhrQty,
                  });
                }
                if (!resolved.isSelfBogo && resolved.getVariantId && resolved.targetGetQty > 0) {
                  itemsToAdd.push({
                    id: parseInt(resolved.getVariantId, 10) || resolved.getVariantId,
                    quantity: resolved.targetGetQty,
                  });
                }
                if (itemsToAdd.length > 0) {
                  const nativeBogoTarget = getBogoTrackTarget(activeWidget);
                  if (nativeBogoTarget) {
                    getStackUpTracker().trackCartClick(nativeBogoTarget);
                  }
                  setInternalFetch(true);
                  try {
                    await originalFetch(`${rootUrl}cart/add.js`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                      body: JSON.stringify({ items: itemsToAdd }),
                    });
                    const cartRes = await originalFetch(`${rootUrl}cart.js`);
                    if (cartRes.ok) {
                      const cartData = await cartRes.json();
                      document.dispatchEvent(new CustomEvent('cart:updated', { detail: { cart: cartData } }));
                      document.dispatchEvent(new CustomEvent('cart:refresh', { detail: { cart: cartData } }));
                    }
                  } catch { } finally {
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

    // 3. Non-AJAX Form Submission Interceptor
    if (!window._stackupBogoFormSubmitAttached) {
      window._stackupBogoFormSubmitAttached = true;
      document.addEventListener('submit', function (e) {
        const form = e.target;
        if (!form || !form.action || !form.action.includes('/cart/add')) return;
        const activeWidget = document.querySelector('.stackup-bogo-container[data-show-atc="false"]');
        if (!activeWidget) return;
        const { mVarIds, eVarIds } = getWidgetContext(activeWidget);
        const formVarId = cleanVariantId(form.querySelector('[name="id"]')?.value || activeWidget._bogoState?.buyVariantId);
        if (
          (mVarIds.length > 0 && !mVarIds.some((v) => cleanVariantId(v) === formVarId)) ||
          (eVarIds.length > 0 && !eVarIds.some((v) => cleanVariantId(v) === formVarId))
        ) {
          return;
        }
        setTimeout(async () => {
          if (e.defaultPrevented) return;
          e.preventDefault();
          const formQty = Math.max(1, parseInt(form.querySelector('[name="quantity"]')?.value || '1', 10) || 1);
          const resolved = resolveBogoItems(activeWidget, formVarId, formQty);
          const itemsToAdd = [];
          if (resolved.isSelfBogo) {
            itemsToAdd.push({ id: parseInt(resolved.buyVariantId, 10) || resolved.buyVariantId, quantity: resolved.primaryTargetQty });
          } else {
            itemsToAdd.push({ id: parseInt(resolved.buyVariantId, 10) || resolved.buyVariantId, quantity: resolved.targetBuyQty });
            itemsToAdd.push({ id: parseInt(resolved.getVariantId, 10) || resolved.getVariantId, quantity: resolved.targetGetQty });
          }
          const nativeBogoTarget = getBogoTrackTarget(activeWidget);
          if (nativeBogoTarget) {
            getStackUpTracker().trackCartClick(nativeBogoTarget);
          }
          setInternalFetch(true);
          try {
            await originalFetch(`${rootUrl}cart/add.js`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
              body: JSON.stringify({ items: itemsToAdd }),
            });
            const returnTo = form.querySelector('[name="return_to"]')?.value;
            const safeReturnTo = returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : `${rootUrl}cart`;
            window.location.href = safeReturnTo;
          } catch {
            form.submit();
          } finally {
            setInternalFetch(false);
          }
        }, 0);
      }, false);
    }

    // 4. Buy It Now (Shopify Payment Button) Capture-Phase Interceptor
    if (!window._stackupBogoBuyNowAttached) {
      window._stackupBogoBuyNowAttached = true;
      document.addEventListener('click', async function (e) {
        const buyNowBtn = e.target && e.target.closest && e.target.closest('.shopify-payment-button button, [data-testid="Checkout-button"]');
        if (!buyNowBtn) return;

        const activeWidget = document.querySelector('.stackup-bogo-container[data-show-atc="false"]');
        if (!activeWidget) return;
        const { mVarIds, eVarIds } = getWidgetContext(activeWidget);
        const form = buyNowBtn.closest('form') || document.querySelector('form[action*="/cart/add"]');
        const formVarId = cleanVariantId(form?.querySelector('[name="id"]')?.value || activeWidget._bogoState?.buyVariantId);
        if (
          (mVarIds.length > 0 && !mVarIds.some((v) => cleanVariantId(v) === formVarId)) ||
          (eVarIds.length > 0 && !eVarIds.some((v) => cleanVariantId(v) === formVarId))
        ) {
          return;
        }

        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const formQty = Math.max(1, parseInt(form?.querySelector('[name="quantity"]')?.value || '1', 10) || 1);
        const resolved = resolveBogoItems(activeWidget, formVarId, formQty);
        const itemsToAdd = [];
        if (resolved.isSelfBogo) {
          itemsToAdd.push({ id: parseInt(resolved.buyVariantId, 10) || resolved.buyVariantId, quantity: resolved.primaryTargetQty });
        } else {
          itemsToAdd.push({ id: parseInt(resolved.buyVariantId, 10) || resolved.buyVariantId, quantity: resolved.targetBuyQty });
          itemsToAdd.push({ id: parseInt(resolved.getVariantId, 10) || resolved.getVariantId, quantity: resolved.targetGetQty });
        }

        buyNowBtn.disabled = true;
        buyNowBtn.style.opacity = '0.6';

        const nativeBogoTarget = getBogoTrackTarget(activeWidget);
        if (nativeBogoTarget) {
          getStackUpTracker().trackCartClick(nativeBogoTarget);
        }

        setInternalFetch(true);
        try {
          const addRes = await originalFetch(`${rootUrl}cart/add.js`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ items: itemsToAdd }),
          });
          if (!addRes.ok) throw new Error('Add to cart failed');
          window.location.href = `${rootUrl}checkout`;
        } catch {
          buyNowBtn.disabled = false;
          buyNowBtn.style.opacity = '1';
        } finally {
          setInternalFetch(false);
        }
      }, true);
    }

    // Handle bfcache reset on page show
    window.addEventListener('pageshow', () => {
      const themeBtn = document.querySelector('.shopify-payment-button button, [data-testid="Checkout-button"]');
      if (themeBtn) {
        themeBtn.disabled = false;
        themeBtn.style.opacity = '1';
        themeBtn.style.cursor = 'pointer';
      }
    });
  }

  // =========================================================================
  // Auto-init on Document Ready
  // =========================================================================

  function initBogoModule() {
    if (checkIsAppEnabled()) {
      initStackUpBogoWidgets();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBogoModule);
  } else {
    initBogoModule();
  }
  window.addEventListener('load', initBogoModule);
  document.addEventListener('shopify:section:load', initBogoModule);
  document.addEventListener('shopify:section:select', initBogoModule);
  document.addEventListener('shopify:block:select', initBogoModule);
})();
