import { getStackUpTracker } from './lib/tracker.js';

/**
 * StackUp Volume Discounts - Standalone Widget Module
 * Supports Buy More Save More / Quantity Breaks with Native Theme Button Interception
 * No widget is shared with stack-up.js or any other module
 */

function getVolumeTrackTarget(widget) {
  const productId = widget?.dataset?.mainProductId || widget?.dataset?.productId;
  if (!productId || productId === 'preview') return null;
  return { productId, offerType: 'VOLUME' };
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

  function extractQuantityFromFetch(input, init) {
    let qty = 1;
    try {
      const url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      if (typeof url === 'string' && url.includes('quantity=')) {
        const parsedUrl = new URL(url, window.location.origin);
        qty = parseInt(parsedUrl.searchParams.get('quantity') || '1', 10);
      }
      const body = init?.body || (input && typeof input !== 'string' ? input.body : null);
      if (body) {
        if (typeof FormData !== 'undefined' && body instanceof FormData) {
          qty = qty || parseInt(body.get('quantity') || '1', 10);
        } else if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
          qty = qty || parseInt(body.get('quantity') || '1', 10);
        } else if (typeof body === 'string') {
          try {
            const parsed = JSON.parse(body);
            qty = qty || parseInt(parsed.quantity || parsed.items?.[0]?.quantity || '1', 10);
          } catch {
            const match = body.match(/(?:^|&)quantity=(\d+)/);
            if (match) qty = parseInt(match[1], 10);
          }
        }
      }
    } catch { }
    return Math.max(1, qty);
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

  function withUpdatedFetchQuantity(input, init, targetQty, variantId) {
    try {
      const body = init?.body || (input && typeof input !== 'string' ? input.body : null);
      if (!body) return { input, init, mutated: false };

      let newBody = body;
      let mutated = false;
      if (typeof FormData !== 'undefined' && body instanceof FormData) {
        newBody = new FormData();
        for (const [k, v] of body.entries()) {
          newBody.append(k, v);
        }
        if (variantId) newBody.set('id', String(variantId));
        newBody.set('quantity', String(targetQty));
        mutated = true;
      } else if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
        newBody = new URLSearchParams(body);
        if (variantId) newBody.set('id', String(variantId));
        newBody.set('quantity', String(targetQty));
        mutated = true;
      } else if (typeof body === 'string') {
        try {
          const parsed = JSON.parse(body);
          if (Array.isArray(parsed.items) && parsed.items.length > 0) {
            if (variantId) parsed.items[0].id = parseInt(String(variantId), 10);
            parsed.items[0].quantity = targetQty;
          } else {
            if (variantId) parsed.id = parseInt(String(variantId), 10);
            parsed.quantity = targetQty;
          }
          newBody = JSON.stringify(parsed);
          mutated = true;
        } catch {
          let updated = body;
          if (variantId) {
            updated = updated.replace(/id=[^&]*/i, `id=${encodeURIComponent(String(variantId))}`);
          }
          if (/quantity=/i.test(updated)) {
            updated = updated.replace(/quantity=[^&]*/i, `quantity=${targetQty}`);
          } else {
            updated = `${updated}&quantity=${targetQty}`;
          }
          newBody = updated;
          mutated = true;
        }
      }
      return { input, init: { ...init, body: newBody }, mutated };
    } catch (e) {
      console.warn('[StackUp:Volume] withUpdatedFetchQuantity error:', e);
      return { input, init, mutated: false };
    }
  }

  // =========================================================================
  // Volume Widget Initialization
  // =========================================================================

  function initStackUpVolumeWidgets() {
    const widgets = document.querySelectorAll('.stackup-volume-widget');
    if (!widgets || widgets.length === 0) return;

    widgets.forEach((widget) => {
      if (widget.dataset.initialized) return;
      widget.dataset.initialized = 'true';

      const volumeTrackTarget = getVolumeTrackTarget(widget);
      if (volumeTrackTarget) {
        getStackUpTracker().observeOfferView(widget, volumeTrackTarget);
      }

      const cards = widget.querySelectorAll('.stackup-volume-tier-card');
      const atcBtn = widget.querySelector('.stackup-volume-atc-btn');
      const atcText = widget.querySelector('.stackup-atc-text');
      const btnIcon = widget.querySelector('.stackup-btn-icon');
      const btnSpinner = widget.querySelector('.stackup-btn-spinner');
      const stockAlert = widget.querySelector('.stackup-volume-stock-alert');
      const alertText = widget.querySelector('.stackup-volume-alert-text');
      const savingsBanner = widget.querySelector('.stackup-volume-savings-banner');
      const savingsAmount = widget.querySelector('.stackup-volume-savings-amount');
      const savingsPct = widget.querySelector('.stackup-volume-savings-pct');
      const btnTemplate = widget.getAttribute('data-btn-template') || 'Add {quantity} to Cart';
      const activeBorder = widget.getAttribute('data-active-border') || '#111827';
      const activeWidth = widget.getAttribute('data-active-border-width') || '2';
      const normalBorder = widget.getAttribute('data-normal-border') || '#e5e7eb';
      const showAtc = widget.dataset.showAtc !== 'false';
      const mainProductId = widget.dataset.mainProductId || widget.dataset.productId;
      const mainVariantIds = (widget.dataset.mainVariantIds || '').split(',').filter(Boolean);

      let activeCard =
        widget.querySelector(".stackup-volume-tier-card[data-is-default='true']") ||
        widget.querySelector('.stackup-volume-tier-card.active') ||
        cards[0];

      // Track widget state
      widget._volumeState = {
        selectedQty: 1,
        activeCard: activeCard,
        variantId: '',
      };

      function updateUI() {
        if (!activeCard) return;

        cards.forEach((c) => {
          const isSel = c === activeCard;
          c.style.setProperty(
            'border',
            isSel ? activeWidth + 'px solid ' + activeBorder : activeWidth + 'px solid ' + normalBorder,
            'important'
          );
          const radio = c.querySelector('.stackup-tier-radio');
          if (radio) {
            radio.style.setProperty('border', isSel ? '6px solid ' + activeBorder : '2px solid #9ca3af', 'important');
            radio.style.setProperty('display', 'flex', 'important');
            radio.style.setProperty('width', '20px', 'important');
            radio.style.setProperty('height', '20px', 'important');
            radio.style.setProperty('min-width', '20px', 'important');
            radio.style.setProperty('min-height', '20px', 'important');
            radio.style.setProperty('border-radius', '50%', 'important');
            radio.style.setProperty('background', '#ffffff', 'important');
            radio.style.setProperty('box-sizing', 'border-box', 'important');
            radio.style.setProperty('flex-shrink', '0', 'important');
          }
        });

        const qty = activeCard.getAttribute('data-qty') || '1';
        widget._volumeState.selectedQty = parseInt(qty, 10);
        const priceSpan = activeCard.querySelector('.stackup-tier-price');
        const formattedPrice = priceSpan ? priceSpan.textContent.trim() : '';

        if (atcText) {
          const baseTxt = btnTemplate.replace(/\{quantity\}/gi, qty);
          atcText.textContent = formattedPrice ? `${baseTxt} • ${formattedPrice}` : baseTxt;
        }

        if (savingsBanner) {
          const discountVal = parseFloat(activeCard.getAttribute('data-discount') || '0');
          const origPrice = parseFloat(activeCard.getAttribute('data-orig-price') || '0');
          const totalPrice = parseFloat(activeCard.getAttribute('data-total-price') || '0');
          const tierType = (activeCard.getAttribute('data-type') || 'P').toUpperCase();
          const isFixed = tierType === 'F' || tierType === 'FIXED' || tierType === 'FIXED_AMOUNT';
          const savedCents = Math.min(origPrice, Math.max(0, origPrice - totalPrice));

          if (savedCents > 0 && discountVal > 0) {
            const savedFmt = formatMoney(savedCents);
            const pct = isFixed
              ? (origPrice > 0 ? Math.min(100, Math.round((savedCents / origPrice) * 100)) : 0)
              : Math.min(100, Math.round(discountVal));
            if (savingsAmount) savingsAmount.textContent = savedFmt;
            if (savingsPct) savingsPct.textContent = pct > 0 ? `(${pct}% OFF)` : '';
            savingsBanner.style.setProperty('display', 'flex', 'important');
          } else {
            savingsBanner.style.setProperty('display', 'none', 'important');
          }
        }

        const formQtyInput = document.querySelector('form[action*="/cart/add"] input[name="quantity"]');
        if (formQtyInput) {
          formQtyInput.value = qty;
          formQtyInput.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }

      cards.forEach((card) => {
        card.addEventListener('click', () => {
          activeCard = card;
          widget._volumeState.activeCard = activeCard;
          updateUI();
        });
      });

      if (atcBtn) {
        atcBtn.addEventListener('click', async () => {
          const qty = parseInt(activeCard?.getAttribute('data-qty') || '1', 10);
          const variantIdInput =
            document.querySelector('form[action*="/cart/add"] [name="id"]') ||
            document.querySelector('select[name="id"], input[name="id"]');
          const variantId = variantIdInput ? variantIdInput.value : widget.getAttribute('data-default-variant-id');

          if (!variantId) return;

          widget._volumeState.variantId = variantId;

          atcBtn.disabled = true;
          atcBtn.style.opacity = '0.75';
          atcBtn.style.cursor = 'not-allowed';
          if (btnIcon) btnIcon.style.display = 'none';
          if (atcText) atcText.style.display = 'none';
          if (btnSpinner) btnSpinner.style.display = 'inline-flex';
          if (stockAlert) stockAlert.style.display = 'none';

          try {
            if (volumeTrackTarget) {
              getStackUpTracker().trackCartClick(volumeTrackTarget);
            }
            const rootUrl = window.Shopify?.routes?.root || '/';
            setInternalFetch(true);
            const res = await originalFetch(`${rootUrl}cart/add.js`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({
                items: [{ id: parseInt(variantId, 10), quantity: qty }],
              }),
            });

            setInternalFetch(false);

            const responseData = await res.json().catch(() => ({}));

            if (!res.ok) {
              throw new Error(
                responseData.description || responseData.message || 'This product is out of stock, not available.'
              );
            }

            document.dispatchEvent(new CustomEvent('cart:updated', { bubbles: true }));
            document.dispatchEvent(new CustomEvent('cart:refresh', { bubbles: true }));

            window.location.href = `${rootUrl}checkout`;
          } catch (e) {
            console.error('[StackUp Volume] Error adding to cart:', e);
            setInternalFetch(false);
            if (stockAlert && alertText) {
              alertText.textContent = e.message || 'Could not add items to cart. Please try again.';
              stockAlert.style.display = 'flex';
            }
            if (btnSpinner) btnSpinner.style.display = 'none';
            if (btnIcon) btnIcon.style.display = 'inline-flex';
            if (atcText) atcText.style.display = '';
            atcBtn.style.opacity = '1';
            atcBtn.style.cursor = 'pointer';
            atcBtn.disabled = false;
          }
        });
      }

      // Native theme button interception (when show_atc=false)
      if (!showAtc && originalFetch) {
        setupNativeThemeInterception();
      }

      updateUI();
    });
  }

  function setupNativeThemeInterception() {
    const rootUrl = window.Shopify?.routes?.root || '/';

    function getActiveVolumeContext(activeWidget) {
      const mVarIds = (activeWidget.dataset.mainVariantIds || '').split(',').map(cleanVariantId).filter(Boolean);
      const targetQty = Math.max(1, parseInt(activeWidget._volumeState?.selectedQty || '1', 10) || 1);
      const formVar = document.querySelector('form[action*="/cart/add"] [name="id"]')?.value || activeWidget.dataset.defaultVariantId || '';
      const fallbackVarId = cleanVariantId(formVar);
      return { mVarIds, targetQty, fallbackVarId };
    }

    function dispatchCartUpdate(cartData) {
      document.dispatchEvent(new CustomEvent('cart:updated', { detail: { cart: cartData }, bubbles: true }));
      document.dispatchEvent(new CustomEvent('cart:refresh', { detail: { cart: cartData }, bubbles: true }));
      document.documentElement.dispatchEvent(new CustomEvent('theme:cart:update', { detail: { cart: cartData }, bubbles: true }));
      if (window.Shopify && typeof window.Shopify.onCartUpdate === 'function') {
        window.Shopify.onCartUpdate(cartData);
      }
    }

    // 1. Intercept window.fetch for /cart/add
    if (!window._stackupVolumeFetchIntercepted) {
      window._stackupVolumeFetchIntercepted = true;
      const baseFetch = originalFetch;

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
          const activeWidget = document.querySelector('.stackup-volume-widget[data-show-atc="false"]');
          if (activeWidget) {
            const { mVarIds, targetQty, fallbackVarId } = getActiveVolumeContext(activeWidget);
            const themeMainVariantId = extractVariantIdFromFetch(input, init) || fallbackVarId;
            const themeQty = extractQuantityFromFetch(input, init);

            const isMainProductVariant = !themeMainVariantId || mVarIds.length === 0 || mVarIds.includes(cleanVariantId(themeMainVariantId));

            if (isMainProductVariant && targetQty !== themeQty) {
              try {
                const { sections, sectionsUrl } = extractSectionsFromFetch(input, init);
                const updated = withUpdatedFetchQuantity(input, init, targetQty, themeMainVariantId);

                const origResponse = updated.mutated
                  ? await baseFetch.call(window, updated.input, updated.init)
                  : await baseFetch.apply(window, arguments);

                if (!origResponse.ok) {
                  return origResponse;
                }

                const nativeVolumeTarget = getVolumeTrackTarget(activeWidget);
                if (nativeVolumeTarget) {
                  getStackUpTracker().trackCartClick(nativeVolumeTarget);
                }

                let subResponse = null;
                if (!updated.mutated && targetQty > themeQty && themeMainVariantId) {
                  const addPayload = {
                    items: [{ id: parseInt(themeMainVariantId, 10) || themeMainVariantId, quantity: targetQty - themeQty }],
                  };
                  if (sections) {
                    addPayload.sections = sections;
                    if (sectionsUrl) addPayload.sections_url = sectionsUrl;
                  }
                  setInternalFetch(true);
                  try {
                    subResponse = await originalFetch(`${rootUrl}cart/add.js`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                      body: JSON.stringify(addPayload),
                    });
                  } finally {
                    setInternalFetch(false);
                  }
                }

                try {
                  const cartRes = await originalFetch(`${rootUrl}cart.js`);
                  if (cartRes.ok) {
                    dispatchCartUpdate(await cartRes.json());
                  }
                } catch { }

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
                console.warn('[StackUp:Volume] Fetch interception error:', e);
              }
            }
          }
        }

        return baseFetch.apply(this, arguments);
      };
    }

    // 2. XMLHttpRequest Interceptor
    if (!window._stackupVolumeXHRIntercepted && window.XMLHttpRequest) {
      window._stackupVolumeXHRIntercepted = true;
      const originalOpen = XMLHttpRequest.prototype.open;
      const originalSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url) {
        this._stackupVolumeUrl = url;
        return originalOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function () {
        if (this._stackupVolumeUrl && typeof this._stackupVolumeUrl === 'string' && this._stackupVolumeUrl.includes('/cart/add')) {
          this.addEventListener('load', async () => {
            if (this.status >= 200 && this.status < 300 && !isStackUpInternalFetch && !window._stackupInternalFetch) {
              const activeWidget = document.querySelector('.stackup-volume-widget[data-show-atc="false"]');
              if (!activeWidget) return;
              const { mVarIds, targetQty, fallbackVarId } = getActiveVolumeContext(activeWidget);
              const form = document.querySelector('form[action*="/cart/add"]');
              const mainVarId = cleanVariantId(form?.querySelector('[name="id"]')?.value || fallbackVarId);
              const xhrQty = Math.max(1, parseInt(form?.querySelector('[name="quantity"]')?.value || '1', 10) || 1);

              if (mainVarId && (mVarIds.length === 0 || mVarIds.includes(mainVarId)) && targetQty > xhrQty) {
                const nativeVolumeTarget = getVolumeTrackTarget(activeWidget);
                if (nativeVolumeTarget) {
                  getStackUpTracker().trackCartClick(nativeVolumeTarget);
                }
                setInternalFetch(true);
                try {
                  await originalFetch(`${rootUrl}cart/add.js`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify({
                      items: [{ id: parseInt(mainVarId, 10) || mainVarId, quantity: targetQty - xhrQty }],
                    }),
                  });
                  const cartRes = await originalFetch(`${rootUrl}cart.js`);
                  if (cartRes.ok) dispatchCartUpdate(await cartRes.json());
                } catch { } finally {
                  setInternalFetch(false);
                }
              }
            }
          });
        }
        return originalSend.apply(this, arguments);
      };
    }

    // 3. Non-AJAX Form Submission Interceptor
    if (!window._stackupVolumeFormSubmitAttached) {
      window._stackupVolumeFormSubmitAttached = true;
      document.addEventListener('submit', function (e) {
        const form = e.target;
        if (!form || !form.action || !form.action.includes('/cart/add')) return;
        const activeWidget = document.querySelector('.stackup-volume-widget[data-show-atc="false"]');
        if (!activeWidget) return;
        const { mVarIds, targetQty, fallbackVarId } = getActiveVolumeContext(activeWidget);
        const formVarId = cleanVariantId(form.querySelector('[name="id"]')?.value || fallbackVarId);
        if (!formVarId || (mVarIds.length > 0 && !mVarIds.includes(formVarId))) return;

        setTimeout(async () => {
          if (e.defaultPrevented) return;
          e.preventDefault();
          const nativeVolumeTarget = getVolumeTrackTarget(activeWidget);
          if (nativeVolumeTarget) {
            getStackUpTracker().trackCartClick(nativeVolumeTarget);
          }
          setInternalFetch(true);
          try {
            await originalFetch(`${rootUrl}cart/add.js`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ items: [{ id: parseInt(formVarId, 10) || formVarId, quantity: targetQty }] }),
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
    if (!window._stackupVolumeBuyNowAttached) {
      window._stackupVolumeBuyNowAttached = true;
      document.addEventListener('click', async function (e) {
        const buyNowBtn = e.target && e.target.closest && e.target.closest('.shopify-payment-button button, [data-testid="Checkout-button"]');
        if (!buyNowBtn) return;

        const activeWidget = document.querySelector('.stackup-volume-widget[data-show-atc="false"]');
        if (!activeWidget) return;
        const { mVarIds, targetQty, fallbackVarId } = getActiveVolumeContext(activeWidget);
        const form = buyNowBtn.closest('form') || document.querySelector('form[action*="/cart/add"]');
        const formVarId = cleanVariantId(form?.querySelector('[name="id"]')?.value || fallbackVarId);
        if (!formVarId || (mVarIds.length > 0 && !mVarIds.includes(formVarId))) return;

        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        buyNowBtn.disabled = true;
        buyNowBtn.style.opacity = '0.6';

        const nativeVolumeTarget = getVolumeTrackTarget(activeWidget);
        if (nativeVolumeTarget) {
          getStackUpTracker().trackCartClick(nativeVolumeTarget);
        }

        setInternalFetch(true);
        try {
          const addRes = await originalFetch(`${rootUrl}cart/add.js`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ items: [{ id: parseInt(formVarId, 10) || formVarId, quantity: targetQty }] }),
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
    if (!window._stackupVolumePageshowAttached) {
      window._stackupVolumePageshowAttached = true;
      window.addEventListener('pageshow', () => {
        document.querySelectorAll('.stackup-volume-atc-btn').forEach((volumeBtn) => {
          volumeBtn.disabled = false;
          volumeBtn.style.opacity = '1';
          volumeBtn.style.cursor = 'pointer';
        });
        const themeBtn = document.querySelector('.shopify-payment-button button, [data-testid="Checkout-button"]');
        if (themeBtn) {
          themeBtn.disabled = false;
          themeBtn.style.opacity = '1';
          themeBtn.style.cursor = 'pointer';
        }
      });
    }
  }

  // =========================================================================
  // Auto-init on Document Ready
  // =========================================================================

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      if (checkIsAppEnabled()) {
        initStackUpVolumeWidgets();
      }
    });
  } else {
    if (checkIsAppEnabled()) {
      initStackUpVolumeWidgets();
    }
  }

  // Also re-init if dynamic content is loaded
  document.addEventListener('shopify:section:load', () => {
    if (checkIsAppEnabled()) {
      initStackUpVolumeWidgets();
    }
  });

})();
