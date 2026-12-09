import { getStackUpTracker } from './lib/tracker.js';
import {
  formatMoney,
  cleanVariantId,
  checkIsAppEnabled,
} from './lib/helpers.js';
import { getStackUpCoordinator } from './lib/cartCoordinator.js';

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

  const coordinator = getStackUpCoordinator();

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
      const mainProductId = widget.dataset.mainProductId;
      const mainVariantIds = (widget.dataset.mainVariantIds || '').split(',').filter(Boolean);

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

      // Fallback live currency sync for reward product if Liquid all_products lookup wasn't resolved
      const rewardHandle = widget.dataset.rewardHandle;
      if (widget.dataset.rewardCurrencyConverted !== 'true' && rewardHandle && widget.dataset.rewardCurrencySynced !== 'true') {
        widget.dataset.rewardCurrencySynced = 'true';
        const rootUrlForSync = window.Shopify?.routes?.root || '/';
        fetch(`${rootUrlForSync}products/${encodeURIComponent(rewardHandle)}.js`)
          .then((r) => (r.ok ? r.json() : null))
          .then((prodData) => {
            if (!prodData || !Array.isArray(prodData.variants)) return;
            if (getVariantSelect) {
              if (getVariantSelect.tagName === 'SELECT') {
                Array.from(getVariantSelect.options).forEach((opt) => {
                  const vMatch = prodData.variants.find((v) => String(v.id) === String(opt.value));
                  if (vMatch && typeof vMatch.price === 'number') {
                    opt.dataset.price = String(vMatch.price);
                  }
                });
              } else {
                const vMatch = prodData.variants.find((v) => String(v.id) === String(getVariantSelect.value)) || prodData.variants[0];
                if (vMatch && typeof vMatch.price === 'number') {
                  getVariantSelect.dataset.price = String(vMatch.price);
                }
              }
            }
            widget.dataset.rewardCurrencyConverted = 'true';
            updateTotals();
          })
          .catch(() => { });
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

      // Widget's own Add to Cart button (shown when 2nd+ widget on product or no native form)
      if (addBtn) {
        addBtn.addEventListener('click', async function (e) {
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

          const offerId = widget.dataset.offerId || mainProductId || 'bogo';
          const bundleInstanceId = coordinator?.generateBundleInstanceId?.() || `${Date.now()}`;
          const bundleTag = `bogo_${offerId}_${bundleInstanceId}`;
          const isSelfBogo = isSameItem || buyVariantId === getVariantId;

          const items = isSelfBogo
            ? [
                {
                  id: parseInt(buyVariantId, 10) || buyVariantId,
                  quantity: buyQty + getQty,
                  properties: { _stackup_bundle: bundleTag },
                },
              ]
            : [
                {
                  id: parseInt(buyVariantId, 10) || buyVariantId,
                  quantity: buyQty,
                  properties: { _stackup_bundle: bundleTag },
                },
                {
                  id: parseInt(getVariantId, 10) || getVariantId,
                  quantity: getQty,
                  properties: { _stackup_bundle: bundleTag },
                },
              ];

          try {
            await coordinator.handleCustomWidgetAddToCart({
              items,
              trackFn: bogoTrackTarget
                ? () => getStackUpTracker().trackCartClick(bogoTrackTarget)
                : null,
              redirectToCheckout: true,
            });
          } catch (err) {
            console.error('[StackUp:BOGO] Add to cart error:', err);
            alert(err.message || 'Could not add to cart. Please try again.');
            addBtn.disabled = false;
            addBtn.style.opacity = '1';
            addBtn.style.cursor = 'pointer';
            if (iconEl) iconEl.style.display = 'inline-flex';
            if (labelEl) labelEl.style.display = 'inline';
            if (spinnerEl) spinnerEl.style.display = 'none';
          }
        });
      }

      // Register with central StackUp coordinator
      coordinator?.registerWidget?.({
        element: widget,
        type: 'bogo',
        offerId: widget.dataset.offerId || '',
        isActiveOnPage: () => checkIsAppEnabled() || widget.dataset.isEditor === 'true',
        getMainVariantIds: () => mainVariantIds.map(cleanVariantId).filter(Boolean),
        prepareNativeAdd: ({ variantId, quantity }) => {
          const { mVarIds, eVarIds } = getWidgetContext(widget);
          const cleanIncoming = cleanVariantId(variantId || widget._bogoState?.buyVariantId);
          if (mVarIds.length > 0 && cleanIncoming && !mVarIds.some((vid) => cleanVariantId(vid) === cleanIncoming)) {
            return null;
          }
          if (eVarIds.length > 0 && cleanIncoming && !eVarIds.some((vid) => cleanVariantId(vid) === cleanIncoming)) {
            return null;
          }

          const resolved = resolveBogoItems(
            widget,
            cleanIncoming || widget._bogoState?.buyVariantId,
            Math.max(1, quantity || 1)
          );
          if (!resolved.buyVariantId) return null;

          const offerId = widget.dataset.offerId || mainProductId || 'bogo';
          const bundleTag = `bogo_${offerId}_${coordinator.generateBundleInstanceId()}`;
          const items = [];

          if (resolved.isSelfBogo) {
            items.push({
              id: parseInt(resolved.buyVariantId, 10) || resolved.buyVariantId,
              quantity: resolved.primaryTargetQty,
              properties: { _stackup_bundle: bundleTag },
            });
          } else {
            items.push({
              id: parseInt(resolved.buyVariantId, 10) || resolved.buyVariantId,
              quantity: resolved.targetBuyQty,
              properties: { _stackup_bundle: bundleTag },
            });
            if (resolved.getVariantId && resolved.targetGetQty > 0) {
              items.push({
                id: parseInt(resolved.getVariantId, 10) || resolved.getVariantId,
                quantity: resolved.targetGetQty,
                properties: { _stackup_bundle: bundleTag },
              });
            }
          }

          return {
            bundleTag,
            items,
            onTrack: () => {
              const target = getBogoTrackTarget(widget);
              if (target) getStackUpTracker().trackCartClick(target);
            },
          };
        },
      });
    });
  }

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

  // Handle bfcache reset on page show
  if (!window._stackupBogoPageshowAttached) {
    window._stackupBogoPageshowAttached = true;
    window.addEventListener('pageshow', () => {
      document.querySelectorAll('.stackup-bogo-container #stackup-bogo-add-btn').forEach((btn) => {
        btn.disabled = false;
        btn.style.opacity = '1';
        btn.style.cursor = 'pointer';
        const iconEl = btn.querySelector('.stackup-bogo-btn-icon');
        const labelEl = btn.querySelector('.stackup-bogo-btn-label');
        const spinnerEl = btn.querySelector('.stackup-bogo-btn-spinner');
        if (iconEl) iconEl.style.display = 'inline-flex';
        if (labelEl) labelEl.style.display = 'inline';
        if (spinnerEl) spinnerEl.style.display = 'none';
      });
    });
  }

  // =========================================================================
  // Auto-init on Document Ready
  // =========================================================================

  function initBogoModule() {
    const isEmbedActive = checkIsAppEnabled();
    const widgets = document.querySelectorAll('.stackup-bogo-container');
    if (!isEmbedActive) {
      widgets.forEach((w) => {
        if (w.dataset.isEditor === 'true') return;
        w.classList.remove('stackup-visible');
        w.style.setProperty('display', 'none', 'important');
      });
      return;
    }
    widgets.forEach((w) => {
      w.classList.add('stackup-visible');
      w.style.removeProperty('display');
    });
    initStackUpBogoWidgets();
    coordinator?.scheduleReconcile?.();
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
  document.addEventListener('shopify:block:deselect', initBogoModule);
})();
