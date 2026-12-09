import { getStackUpTracker } from './lib/tracker.js';
import {
  formatMoney,
  cleanVariantId,
  checkIsAppEnabled,
} from './lib/helpers.js';
import { getStackUpCoordinator } from './lib/cartCoordinator.js';

/**
 * StackUp Bundles - Storefront Interactivity
 * Supports Single & Multi-Product Bundles with Dynamic Pricing, Variant Changes, Stock Alerts, and Direct Checkout.
 */

function getPairedTrackTarget(widget) {
  const productId = widget?.dataset?.mainProductId;
  if (!productId || productId === 'preview') return null;
  return { productId, offerType: 'PAIRED' };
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

  function initStackUpPairedWidgets() {
    const widgets = document.querySelectorAll('.stackup-paired-widget');
    if (!widgets || widgets.length === 0) return;
    widgets.forEach((widget) => {
      widget.style.removeProperty('display');
      if (widget.dataset.initialized) return;
      widget.dataset.initialized = 'true';

      const pairedTrackTarget = getPairedTrackTarget(widget);
      if (pairedTrackTarget) {
        getStackUpTracker().observeOfferView(widget, pairedTrackTarget);
      }

      const mainItem = widget.querySelector('.stackup-main-item');
      const subItems = widget.querySelectorAll('.stackup-sub-item');
      const finalPriceElem = widget.querySelector('.stackup-final-price');
      const originalPriceElem = widget.querySelector('.stackup-original-price');
      const savingsPill = widget.querySelector('.stackup-savings-pill');
      const savingsTextElem = widget.querySelector('.stackup-savings-text');
      const addBtn = widget.querySelector('.stackup-add-button');
      const btnText = widget.querySelector('.stackup-btn-text');
      const btnIcon = widget.querySelector('.stackup-btn-icon');
      const btnSpinner = widget.querySelector('.stackup-btn-spinner');
      const stockAlert = widget.querySelector('.stackup-stock-alert');
      const alertText = widget.querySelector('.stackup-alert-text');
      const mainBadge = widget.querySelector('.main-stock-badge');

      const discountPercentage = parseFloat(widget.dataset.discountPercentage) || 0;
      const customBtnText = widget.dataset.customBtnText?.trim() || '';

      function updatePrices() {
        const themeQtyInput = document.querySelector('form[action*="/cart/add"] [name="quantity"]');
        const userSelectedQty = themeQtyInput ? parseInt(themeQtyInput.value, 10) || 1 : 1;
        const mainMultiplier = Math.max(1, userSelectedQty);

        const baseMainQty = parseInt(widget.dataset.baseQuantity || widget.dataset.mainQuantity) || 1;
        const mainQty = baseMainQty * mainMultiplier;
        const mainUnitPrice = parseFloat(mainItem?.dataset?.price) || 0;
        const mainLinePriceCents = mainUnitPrice * mainQty;

        // Update Main Product Price Display
        const mainPriceElem = widget.querySelector('.stackup-main-price');
        const mainUnitElem = widget.querySelector('.stackup-main-unit-price');
        if (mainPriceElem) {
          mainPriceElem.textContent = formatMoney(mainLinePriceCents);
        }
        if (mainUnitElem && mainQty > 1) {
          mainUnitElem.textContent = '(' + formatMoney(mainUnitPrice) + ' each)';
        }

        // ============================================
        // Process All Sub Products in the Bundle
        // ============================================
        let totalSubPriceCents = 0;
        let checkedSubCount = 0;
        const checkedItemsForCart = [];
        const outOfStockCheckedTitles = [];

        subItems.forEach((subItem) => {
          const checkbox = subItem.querySelector('.stackup-item-check[data-role="sub"]');
          const select = subItem.querySelector('.stackup-variant-select');
          const priceElem = subItem.querySelector('.stackup-sub-price');
          const unitElem = subItem.querySelector('.stackup-sub-unit-price');
          const stockBadge = subItem.querySelector('.sub-stock-badge');
          const baseSubQty = parseInt(subItem.dataset.quantity) || 1;
          const subQty = baseSubQty * mainMultiplier;
          const subTitle = subItem.dataset.title || 'Paired product';

          const isChecked = checkbox ? checkbox.checked : true;

          // Read variant details
          let subUnitPrice = 0;
          let subVariantId = null;
          let isSubAvailable = true;

          if (select) {
            if (select.tagName === 'SELECT') {
              const selectedOpt = select.options[select.selectedIndex];
              subUnitPrice = parseFloat(selectedOpt?.dataset?.price) || 0;
              subVariantId = select.value;
              if (selectedOpt && selectedOpt.dataset.available === 'false') {
                isSubAvailable = false;
              }
            } else {
              subUnitPrice = parseFloat(select.dataset?.price) || 0;
              subVariantId = select.value;
              if (select.dataset?.available === 'false') {
                isSubAvailable = false;
              }
            }
          }

          const subLinePriceCents = subUnitPrice * subQty;

          if (priceElem) {
            priceElem.textContent = formatMoney(subLinePriceCents);
          }
          if (unitElem && subQty > 1) {
            unitElem.textContent = '(' + formatMoney(subUnitPrice) + ' each)';
          }

          // Stock Badge Indicator & Checkbox state for Sub Item
          if (!isSubAvailable) {
            subItem.classList.add('is-out-of-stock');
            if (stockBadge) {
              stockBadge.textContent = 'Unavailable';
              stockBadge.style.display = 'inline-flex';
            }
            if (checkbox) {
              checkbox.checked = false;
              checkbox.disabled = true;
            }
          } else {
            subItem.classList.remove('is-out-of-stock');
            if (stockBadge) stockBadge.style.display = 'none';
            if (checkbox) {
              checkbox.disabled = false;
            }
          }

          // Accumulate if checked
          if (isChecked) {
            checkedSubCount++;
            totalSubPriceCents += subLinePriceCents;
            checkedItemsForCart.push({
              id: subVariantId,
              quantity: subQty,
              baseQuantity: baseSubQty,
              title: subTitle,
            });

            if (!isSubAvailable) {
              outOfStockCheckedTitles.push(subTitle);
            }
          }
        });

        // Store selected items on both widget and add button
        widget._checkedItems = checkedItemsForCart;
        if (addBtn) {
          addBtn._checkedItems = checkedItemsForCart;
        }

        // ============================================
        // Calculate Totals & Bundle Discount
        // ============================================
        const totalCheckedCount = 1 + checkedSubCount;
        let originalTotal = mainLinePriceCents;
        let finalTotal = mainLinePriceCents;

        if (checkedSubCount > 0) {
          // Bundle discount applies across main item + all checked sub items
          originalTotal = mainLinePriceCents + totalSubPriceCents;
          const discountMultiplier = (100 - discountPercentage) / 100;
          finalTotal = Math.round(originalTotal * discountMultiplier);

          if (originalPriceElem) {
            originalPriceElem.textContent = formatMoney(originalTotal);
            originalPriceElem.style.display = discountPercentage > 0 ? 'inline' : 'none';
          }

          if (savingsPill && savingsTextElem && discountPercentage > 0) {
            const savingsCents = originalTotal - finalTotal;
            savingsTextElem.textContent = 'Save ' + formatMoney(savingsCents) + ' (' + discountPercentage + '% OFF)';
            savingsPill.style.display = 'inline-flex';
          }
        } else {
          // Only main product is selected -> No bundle discount
          originalTotal = mainLinePriceCents;
          finalTotal = mainLinePriceCents;

          if (originalPriceElem) {
            originalPriceElem.style.display = 'none';
          }
          if (savingsPill) {
            savingsPill.style.display = 'none';
          }
        }

        if (finalPriceElem) {
          finalPriceElem.textContent = formatMoney(finalTotal);
        }

        // Single plus divider between main product and subproducts
        const plusWrap = widget.querySelector('.stackup-plus-wrap');
        if (plusWrap) {
          if (checkedSubCount === 0) {
            plusWrap.style.opacity = '0.4';
          } else {
            plusWrap.style.opacity = '1';
          }
        }

        // ============================================
        // Check Out of Stock / Availability Conditions
        // ============================================
        let isMainAvailable = true;
        if (mainItem && mainItem.dataset.available === 'false') {
          isMainAvailable = false;
        }
        const themeAddBtn = document.querySelector('form[action*="/cart/add"] button[type="submit"][name="add"], form[action*="/cart/add"] [name="add"]');
        if (themeAddBtn && themeAddBtn.disabled && /sold\s*out|out\s*of\s*stock|unavailable/i.test(themeAddBtn.textContent || '')) {
          isMainAvailable = false;
        }

        // Update main item visual indicator
        if (mainItem) {
          if (!isMainAvailable) {
            mainItem.classList.add('is-out-of-stock');
            if (mainBadge) mainBadge.style.display = 'inline-flex';
          } else {
            mainItem.classList.remove('is-out-of-stock');
            if (mainBadge) mainBadge.style.display = 'none';
          }
        }

        const isMainBlocked = !isMainAvailable;
        const isSubBlocked = outOfStockCheckedTitles.length > 0;

        if (isMainBlocked || isSubBlocked) {
          if (addBtn) {
            addBtn.disabled = true;
            addBtn.classList.add('is-out-of-stock-btn');
          }
          if (btnText) {
            btnText.textContent = 'Out of Stock';
          }

          let msg = 'This product is out of stock, not available.';
          const mainTitle = mainItem?.dataset?.title || 'Main product';

          if (isMainBlocked && isSubBlocked) {
            msg = 'Main product and selected bundle items are currently out of stock.';
          } else if (isMainBlocked) {
            msg = `${mainTitle} is out of stock, not available.`;
          } else if (isSubBlocked) {
            if (outOfStockCheckedTitles.length === 1) {
              msg = `${outOfStockCheckedTitles[0]} is out of stock, not available. Uncheck it to buy the remaining items.`;
            } else {
              msg = `${outOfStockCheckedTitles.join(', ')} are out of stock. Uncheck them to buy the remaining items.`;
            }
          }

          if (stockAlert && alertText) {
            alertText.textContent = msg;
            stockAlert.style.display = 'flex';
          }
        } else {
          // All checked items are in stock
          if (addBtn) {
            addBtn.disabled = false;
            addBtn.classList.remove('is-out-of-stock-btn');
          }
          if (stockAlert) {
            stockAlert.style.display = 'none';
          }

          // Dynamic Button Text
          let dynamicText = '';
          if (totalCheckedCount >= 3) {
            dynamicText = `Add All ${totalCheckedCount} to Cart`;
          } else if (totalCheckedCount === 2) {
            dynamicText = 'Add Both to Cart';
          } else {
            dynamicText = 'Add to Cart';
          }

          if (customBtnText && !customBtnText.startsWith('Add All') && !customBtnText.startsWith('Add Both')) {
            dynamicText = customBtnText;
          }

          if (btnText) {
            btnText.textContent = dynamicText;
          }
          if (addBtn) {
            addBtn.dataset.originalText = dynamicText;
          }
        }
      }

      // ============================================
      // Attach Listeners to All Sub Items
      // ============================================
      subItems.forEach((subItem) => {
        const checkbox = subItem.querySelector('.stackup-item-check[data-role="sub"]');
        const select = subItem.querySelector('.stackup-variant-select');

        if (checkbox) {
          checkbox.addEventListener('change', updatePrices);
        }
        if (select) {
          select.addEventListener('change', updatePrices);
        }
      });

      const mainVariantSelect = widget.querySelector('.stackup-main-variant-select');

      function applyMainVariantOption(variantId) {
        const cleanId = cleanVariantId(variantId);
        if (!cleanId) return false;
        if (mainVariantSelect) {
          const matchingOpt = Array.from(mainVariantSelect.options).find(
            (opt) => cleanVariantId(opt.value) === cleanId
          );
          if (matchingOpt) {
            mainVariantSelect.value = matchingOpt.value;
            if (mainItem) {
              mainItem.dataset.price = matchingOpt.dataset.price || mainItem.dataset.price;
              mainItem.dataset.available = matchingOpt.dataset.available || 'true';
              mainItem.dataset.variantId = matchingOpt.value;
            }
            widget.dataset.mainVariantId = matchingOpt.value;
            if (addBtn) {
              addBtn.dataset.mainVariant = matchingOpt.value;
            }
            return true;
          }
        }
        return false;
      }

      function handleThemeVariantChange(newVariantId) {
        const cleanId = cleanVariantId(newVariantId);
        if (!cleanId) return;
        widget._userPickedWidgetVariant = false;
        if (isEligibleBundleVariant(widget, cleanId)) {
          widget._themeVariantIneligible = false;
          applyMainVariantOption(cleanId);
        } else {
          widget._themeVariantIneligible = true;
        }
        updatePrices();
        if (widget._themeVariantIneligible && widget.dataset.showAtc === 'false' && (widget._checkedItems || []).length > 0) {
          if (stockAlert && alertText) {
            alertText.textContent = 'Selected theme variant is not included in this bundle offer. Pick an eligible variant above or uncheck the add-on.';
            stockAlert.style.display = 'flex';
          }
        }
      }

      if (mainVariantSelect) {
        mainVariantSelect.addEventListener('change', () => {
          widget._userPickedWidgetVariant = true;
          widget._themeVariantIneligible = false;
          applyMainVariantOption(mainVariantSelect.value);
          // Sync all theme product form variant inputs if present
          document.querySelectorAll('form[action*="/cart/add"] [name="id"]').forEach((input) => {
            if (input.value !== mainVariantSelect.value) {
              input.value = mainVariantSelect.value;
            }
          });
          updatePrices();
        });
      }

      // Listen to variant and quantity changes on any main product form
      document.addEventListener('change', (e) => {
        const form = e.target && e.target.closest && e.target.closest('form[action*="/cart/add"]');
        if (!form) return;
        const idInput = form.querySelector('[name="id"]');
        if (idInput && idInput.value && isMainProductVariant(widget, idInput.value)) {
          handleThemeVariantChange(idInput.value);
        } else {
          setTimeout(updatePrices, 50);
        }
      });
      document.addEventListener('input', (e) => {
        const form = e.target && e.target.closest && e.target.closest('form[action*="/cart/add"]');
        if (form) setTimeout(updatePrices, 50);
      });
      // Listen to theme quantity plus/minus buttons
      document.addEventListener('click', (e) => {
        if (e.target && e.target.closest && e.target.closest('.quantity__button, [name="plus"], [name="minus"], quantity-input button, [data-quantity-selector]')) {
          setTimeout(updatePrices, 80);
        }
      });
      document.addEventListener('variant:change', (e) => {
        if (e?.detail?.variant?.id) {
          handleThemeVariantChange(e.detail.variant.id);
        } else {
          setTimeout(updatePrices, 80);
        }
      });
      if (window.PUB_SUB_EVENTS && typeof window.subscribe === 'function') {
        try {
          window.subscribe(window.PUB_SUB_EVENTS.variantChange, (event) => {
            const variant = event?.data?.variant;
            if (variant && mainItem) {
              if (isEligibleBundleVariant(widget, variant.id)) {
                mainItem.dataset.available = variant.available ? 'true' : 'false';
                mainItem.dataset.price = variant.price;
                mainItem.dataset.variantId = variant.id;
                const variantElem = widget.querySelector('.stackup-item-variant');
                if (variantElem && variant.title && variant.title !== 'Default Title') {
                  variantElem.textContent = variant.title;
                }
              }
              handleThemeVariantChange(variant.id);
            } else {
              updatePrices();
            }
          });
        } catch (e) {
          // Ignore pubsub subscription error
        }
      }

      // Initial calculation
      updatePrices();

      // ============================================
      // 1-Click Direct Clean Checkout Action
      // ============================================
      if (addBtn) {
        addBtn.addEventListener('click', async function (e) {
          e.preventDefault();
          if (addBtn.disabled) return;

          // Attempt to read currently selected main variant from widget selector first, then active product form
          const widgetMainSelect = widget.querySelector('.stackup-main-variant-select');
          const mainFormInput = document.querySelector('form[action*="/cart/add"] input[name="id"]');
          const mainVariantId = widgetMainSelect?.value || widget.dataset.mainVariantId || mainFormInput?.value || addBtn.dataset.mainVariant;
          const mainQty = parseInt(widget.dataset.mainQuantity) || 1;

          // Guard against Theme Editor preview with sample data
          const isSamplePreview = mainVariantId === 'preview' || (addBtn._checkedItems || []).some((item) => item.id === 'sample');
          if (isSamplePreview) {
            if (stockAlert && alertText) {
              alertText.textContent = 'Theme Editor Preview: Sample bundle items cannot be added to cart. Please test on an active bundle product.';
              stockAlert.style.display = 'flex';
            }
            return;
          }

          const offerId = widget.dataset.offerId || widget.dataset.mainProductId || 'paired';
          const bundleInstanceId = coordinator?.generateBundleInstanceId?.() || `${Date.now()}`;
          const bundleTag = `paired_${offerId}_${bundleInstanceId}`;

          const itemsToAdd = [];
          if (mainVariantId && mainVariantId !== 'preview') {
            itemsToAdd.push({
              id: mainVariantId,
              quantity: mainQty,
              properties: { _stackup_bundle: bundleTag },
            });
          }

          // Add all currently checked sub items
          if (Array.isArray(addBtn._checkedItems)) {
            for (const item of addBtn._checkedItems) {
              if (item.id && item.id !== 'sample') {
                itemsToAdd.push({
                  id: item.id,
                  quantity: item.quantity,
                  properties: { _stackup_bundle: bundleTag },
                });
              }
            }
          }

          if (itemsToAdd.length === 0) return;

          // UI Loading state - show ONLY the spinner
          addBtn.disabled = true;
          if (btnIcon) btnIcon.style.display = 'none';
          if (btnText) btnText.style.display = 'none';
          if (btnSpinner) btnSpinner.style.display = 'inline-flex';
          if (stockAlert) stockAlert.style.display = 'none';

          try {
            await coordinator.handleCustomWidgetAddToCart({
              items: itemsToAdd,
              trackFn: pairedTrackTarget
                ? () => getStackUpTracker().trackCartClick(pairedTrackTarget)
                : null,
              redirectToCheckout: true,
            });
            return;
          } catch (err) {
            console.error('[StackUp] Add to cart error:', err);
            const errorMsg = err.message || 'This product is out of stock, not available.';
            if (stockAlert && alertText) {
              alertText.textContent = errorMsg;
              stockAlert.style.display = 'flex';
            }
            if (addBtn) {
              addBtn.disabled = true;
              addBtn.classList.add('is-out-of-stock-btn');
            }
            if (btnText) {
              btnText.textContent = 'Unavailable';
            }
            setTimeout(() => {
              updatePrices();
            }, 4000);
          } finally {
            if (btnSpinner) btnSpinner.style.display = 'none';
            if (btnIcon) btnIcon.style.display = 'inline-flex';
            if (btnText) btnText.style.display = '';
            if (!stockAlert || stockAlert.style.display === 'none') {
              addBtn.disabled = false;
              addBtn.classList.remove('is-out-of-stock-btn');
            }
          }
        });
      }

      // Fallback live currency sync for any sub-product whose Liquid lookup wasn't converted
      const rootUrlForSync = window.Shopify?.routes?.root || '/';
      subItems.forEach((subItem) => {
        const subHandle = subItem.dataset.handle;
        if (subItem.dataset.currencyConverted === 'true' || !subHandle || subItem.dataset.currencySynced === 'true') return;
        subItem.dataset.currencySynced = 'true';
        fetch(`${rootUrlForSync}products/${encodeURIComponent(subHandle)}.js`)
          .then((r) => (r.ok ? r.json() : null))
          .then((prodData) => {
            if (!prodData || !Array.isArray(prodData.variants)) return;
            const select = subItem.querySelector('.stackup-variant-select');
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
            subItem.dataset.currencyConverted = 'true';
            updatePrices();
          })
          .catch(() => { });
      });

      // Register widget with central StackUp coordinator for smart button ownership + native hook
      coordinator?.registerWidget?.({
        element: widget,
        type: 'paired',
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

          const widgetSelect = widget.querySelector('.stackup-main-variant-select');
          const useWidgetVariant = Boolean(widgetSelect && widget._userPickedWidgetVariant);
          const effectiveVar = useWidgetVariant ? widgetSelect.value : variantId;

          if (!isMainProductVariant(widget, variantId)) return null;
          if (!isEligibleBundleVariant(widget, effectiveVar)) return null;

          const cleanMain = cleanVariantId(effectiveVar || widget.dataset.mainVariantId);
          if (!cleanMain || cleanMain === 'preview') return null;

          const baseMainQty = parseInt(widget.dataset.mainQuantity, 10) || 1;
          const targetMainQty = baseMainQty * (quantity || 1);
          const offerId = widget.dataset.offerId || widget.dataset.mainProductId || 'paired';
          const bundleTag = `paired_${offerId}_${coordinator.generateBundleInstanceId()}`;

          const items = [
            {
              id: parseInt(cleanMain, 10) || cleanMain,
              quantity: targetMainQty,
              properties: { _stackup_bundle: bundleTag },
            },
          ];
          checkedItems.forEach((item) => {
            const subBaseQty = parseInt(item.baseQuantity || item.quantity, 10) || 1;
            const cid = cleanVariantId(item.id);
            if (cid) {
              items.push({
                id: parseInt(cid, 10) || cid,
                quantity: subBaseQty * (quantity || 1),
                properties: { _stackup_bundle: bundleTag },
              });
            }
          });

          return {
            bundleTag,
            items,
            onTrack: () => {
              const target = getPairedTrackTarget(widget);
              if (target) getStackUpTracker().trackCartClick(target);
            },
          };
        },
      });
    });
  }

  function initStackUpCartInterceptors() {
    coordinator?.scheduleReconcile?.();
  }

  window.addEventListener('pageshow', () => {
    document.querySelectorAll('.stackup-paired-widget .stackup-add-button').forEach((btn) => {
      btn.disabled = false;
      const spinner = btn.querySelector('.stackup-btn-spinner');
      const icon = btn.querySelector('.stackup-btn-icon');
      const text = btn.querySelector('.stackup-btn-text');
      if (spinner) spinner.style.display = 'none';
      if (icon) icon.style.display = 'inline-flex';
      if (text) text.style.display = '';
    });
    document.querySelectorAll('.shopify-payment-button button').forEach((btn) => {
      btn.disabled = false;
      btn.style.opacity = '';
    });
  });


  function initPairedModule() {
    const isEmbedActive = checkIsAppEnabled();
    const widgets = document.querySelectorAll(".stackup-paired-widget");
    if (!isEmbedActive) {
      widgets.forEach((w) => {
        if (w.dataset.isEditor === "true") return;
        w.classList.remove("stackup-visible");
        w.style.setProperty("display", "none", "important");
      });
      return;
    }
    widgets.forEach((w) => {
      w.classList.add("stackup-visible");
      w.style.removeProperty("display");
    });
    try { initStackUpCartInterceptors(); } catch (e) { console.warn("[StackUp] Cart interceptors init warning:", e); }
    try { initStackUpPairedWidgets(); } catch (e) { console.warn("[StackUp] Paired widgets init warning:", e); }
    coordinator?.scheduleReconcile?.();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initPairedModule);
  } else {
    initPairedModule();
  }
  window.addEventListener("load", initPairedModule);
  document.addEventListener("shopify:section:load", initPairedModule);
  document.addEventListener("shopify:section:select", initPairedModule);
  document.addEventListener("shopify:block:select", initPairedModule);
  document.addEventListener("shopify:block:deselect", initPairedModule);
})();
