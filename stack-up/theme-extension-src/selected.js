import { getStackUpTracker } from './lib/tracker.js';
import {
  formatMoney,
  cleanVariantId,
  checkIsAppEnabled,
} from './lib/helpers.js';
import { getStackUpCoordinator } from './lib/cartCoordinator.js';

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

  const coordinator = getStackUpCoordinator();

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
              unitDiscPrice = (unitOrigPrice > 0 && discountPercentage > 0)
                ? Math.round(unitOrigPrice * (1 - discountPercentage / 100))
                : (parseFloat(selectedOpt?.dataset?.discountedPrice) || parseFloat(item.dataset.discountedPrice) || unitOrigPrice);
              variantId = select.value || item.dataset.variantId;
              if (selectedOpt && selectedOpt.dataset.available === 'false') {
                isAvailable = false;
              }
            } else {
              unitOrigPrice = parseFloat(select.dataset?.price) || parseFloat(item.dataset.price) || 0;
              unitDiscPrice = (unitOrigPrice > 0 && discountPercentage > 0)
                ? Math.round(unitOrigPrice * (1 - discountPercentage / 100))
                : (parseFloat(select.dataset?.discountedPrice) || parseFloat(item.dataset.discountedPrice) || unitOrigPrice);
              variantId = select.value || item.dataset.variantId;
              if (select.dataset?.available === 'false') {
                isAvailable = false;
              }
            }
          } else {
            unitOrigPrice = parseFloat(item.dataset.price) || 0;
            unitDiscPrice = (unitOrigPrice > 0 && discountPercentage > 0)
              ? Math.round(unitOrigPrice * (1 - discountPercentage / 100))
              : (parseFloat(item.dataset.discountedPrice) || unitOrigPrice);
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

      // Fallback live currency sync for any add-on whose Liquid all_products lookup wasn't resolved
      const rootUrlForSync = window.Shopify?.routes?.root || '/';
      items.forEach((item) => {
        const itemHandle = item.dataset.handle;
        if (item.dataset.currencyConverted === 'true' || !itemHandle || item.dataset.currencySynced === 'true') return;
        item.dataset.currencySynced = 'true';
        fetch(`${rootUrlForSync}products/${encodeURIComponent(itemHandle)}.js`)
          .then((r) => (r.ok ? r.json() : null))
          .then((prodData) => {
            if (!prodData || !Array.isArray(prodData.variants)) return;
            const select = item.querySelector('.stackup-addon-variant-select');
            if (select) {
              if (select.tagName === 'SELECT') {
                Array.from(select.options).forEach((opt) => {
                  const vMatch = prodData.variants.find((v) => String(v.id) === String(opt.value));
                  if (vMatch && typeof vMatch.price === 'number') {
                    opt.dataset.price = String(vMatch.price);
                  }
                });
              } else {
                const vMatch = prodData.variants.find((v) => String(v.id) === String(select.value)) || prodData.variants[0];
                if (vMatch && typeof vMatch.price === 'number') {
                  select.dataset.price = String(vMatch.price);
                }
              }
            }
            const firstMatch = prodData.variants[0];
            if (firstMatch && typeof firstMatch.price === 'number') {
              item.dataset.price = String(firstMatch.price);
            }
            item.dataset.currencyConverted = 'true';
            updateAddonsSummary();
          })
          .catch(() => { });
      });

      // Register widget with unified StackUp coordinator for smart ownership & native interception
      coordinator?.registerWidget?.({
        element: widget,
        type: 'selected',
        offerId: widget.dataset.offerId || '',
        isActiveOnPage: () => checkIsAppEnabled() || widget.dataset.isEditor === 'true',
        getMainVariantIds: () =>
          (widget.dataset.mainVariantIds || widget.dataset.mainVariantId || '')
            .split(',')
            .map(cleanVariantId)
            .filter(Boolean),
        prepareNativeAdd: ({ variantId, quantity }) => {
          const checkedItems = Array.isArray(widget._checkedItems)
            ? widget._checkedItems.filter((item) => item.id && item.id !== 'sample')
            : [];
          if (checkedItems.length === 0) return null;

          const effectiveVar = variantId || widget.dataset.mainVariantId;
          if (!isMainProductVariant(widget, effectiveVar)) return null;
          if (!isEligibleBundleVariant(widget, effectiveVar)) return null;

          const cleanMain = cleanVariantId(effectiveVar);
          if (!cleanMain || cleanMain === 'preview') return null;

          const mult = Math.max(1, quantity || 1);
          const offerId = widget.dataset.offerId || widget.dataset.mainProductId || 'selected';
          const bundleTag = `selected_${offerId}_${coordinator.generateBundleInstanceId()}`;

          const items = [
            {
              id: parseInt(cleanMain, 10) || cleanMain,
              quantity: mult,
              properties: { _stackup_bundle: bundleTag },
            },
          ];
          for (const item of checkedItems) {
            const cid = cleanVariantId(item.id);
            if (cid) {
              items.push({
                id: parseInt(cid, 10) || cid,
                quantity: (item.quantity || 1) * mult,
                properties: { _stackup_bundle: bundleTag },
              });
            }
          }

          return {
            bundleTag,
            items,
            onTrack: () => {
              const offerTrackId = getSelectedTrackOfferId(widget);
              if (offerTrackId) getStackUpTracker().trackCartClick(offerTrackId);
            },
          };
        },
      });
    });
  }

  async function handleAddonsAddToCart(widget, triggerBtn) {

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

    const offerId = widget.dataset.offerId || widget.dataset.mainProductId || 'selected';
    const bundleInstanceId = coordinator?.generateBundleInstanceId?.() || `${Date.now()}`;
    const bundleTag = `selected_${offerId}_${bundleInstanceId}`;

    const itemsToAdd = [];
    if (mainVariantId && mainVariantId !== 'preview') {
      itemsToAdd.push({
        id: mainVariantId,
        quantity: mainQty,
        properties: { _stackup_bundle: bundleTag },
      });
    }

    for (const addon of checkedItems) {
      if (addon.id && !String(addon.id).includes('sample')) {
        itemsToAdd.push({
          id: addon.id,
          quantity: addon.quantity || 1,
          properties: { _stackup_bundle: bundleTag },
        });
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
      await coordinator.handleCustomWidgetAddToCart({
        items: itemsToAdd,
        trackFn: selectedOfferId
          ? () => getStackUpTracker().trackCartClick(selectedOfferId)
          : null,
        redirectToCheckout: true,
      });
    } catch (err) {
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
    coordinator?.scheduleReconcile?.();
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

  function initSelectedModule() {
    const isEmbedActive = checkIsAppEnabled();
    const widgets = document.querySelectorAll('.stackup-addons-widget');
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
    try { initStackUpCartInterceptors(); } catch (e) { console.warn('[StackUp:Selected] Cart interceptors init warning:', e); }
    try { initStackUpAddonsWidgets(); } catch (e) { console.warn('[StackUp:Selected] Addons widget init warning:', e); }
    coordinator?.scheduleReconcile?.();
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
