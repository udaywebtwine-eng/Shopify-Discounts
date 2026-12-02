import { getStackUpTracker } from './lib/tracker.js';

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

  function withUpdatedFetchQuantity(input, init, targetQty, targetVariantId) {
    if (!init || !init.body) return { input, init, mutated: false };
    const body = init.body;
    try {
      if (typeof FormData !== 'undefined' && body instanceof FormData) {
        if (body.has('items[0][quantity]')) {
          body.set('items[0][quantity]', String(targetQty));
        } else {
          body.set('quantity', String(targetQty));
        }
        if (targetVariantId) {
          if (body.has('items[0][id]')) {
            body.set('items[0][id]', String(targetVariantId));
          } else {
            body.set('id', String(targetVariantId));
          }
        }
        return { input, init, mutated: true };
      }
      if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
        if (body.has('items[0][quantity]')) {
          body.set('items[0][quantity]', String(targetQty));
        } else {
          body.set('quantity', String(targetQty));
        }
        if (targetVariantId) {
          if (body.has('items[0][id]')) {
            body.set('items[0][id]', String(targetVariantId));
          } else {
            body.set('id', String(targetVariantId));
          }
        }
        return { input, init, mutated: true };
      }
      if (typeof body === 'string') {
        try {
          const parsed = JSON.parse(body);
          if (Array.isArray(parsed.items) && parsed.items.length > 0) {
            parsed.items[0].quantity = targetQty;
            if (targetVariantId) parsed.items[0].id = targetVariantId;
          } else {
            parsed.quantity = targetQty;
            if (targetVariantId) parsed.id = targetVariantId;
          }
          const newInit = Object.assign({}, init, { body: JSON.stringify(parsed) });
          return { input, init: newInit, mutated: true };
        } catch {
          let updatedBody = /(?:^|&)quantity=/.test(body)
            ? body.replace(/(^|&)quantity=[^&]*/, `$1quantity=${encodeURIComponent(targetQty)}`)
            : `${body}&quantity=${encodeURIComponent(targetQty)}`;
          if (targetVariantId) {
            updatedBody = /(?:^|&)id=/.test(updatedBody)
              ? updatedBody.replace(/(^|&)id=[^&]*/, `$1id=${encodeURIComponent(targetVariantId)}`)
              : `${updatedBody}&id=${encodeURIComponent(targetVariantId)}`;
          }
          const newInit = Object.assign({}, init, { body: updatedBody });
          return { input, init: newInit, mutated: true };
        }
      }
    } catch { }
    return { input, init, mutated: false };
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
    // If it's explicitly a Product GID (not ProductVariant), DO NOT treat as variant ID
    if (str.includes('/Product/') && !str.includes('ProductVariant')) {
      return '';
    }
    const varMatch = str.match(/ProductVariant\/(\d+)/i);
    if (varMatch) return varMatch[1];
    return str.replace(/\D/g, '');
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

          const itemsToAdd = [];
          if (mainVariantId && mainVariantId !== 'preview') {
            itemsToAdd.push({ id: mainVariantId, quantity: mainQty });
          }

          if (pairedTrackTarget) {
            getStackUpTracker().trackCartClick(pairedTrackTarget);
          }

          // Add all currently checked sub items
          if (Array.isArray(addBtn._checkedItems)) {
            for (const item of addBtn._checkedItems) {
              if (item.id && item.id !== 'sample') {
                itemsToAdd.push({ id: item.id, quantity: item.quantity });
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
            const rootUrl = window.Shopify?.routes?.root || '/';

            // 1. Clear previous cart items and conflicting discounts
            await fetch(`${rootUrl}cart/clear.js`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
              },
            });

            // 2. Add exclusively the selected bundle items
            const addResponse = await fetch(`${rootUrl}cart/add.js`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
              },
              body: JSON.stringify({
                items: itemsToAdd,
              }),
            });

            const responseData = await addResponse.json().catch(() => ({}));

            if (!addResponse.ok) {
              console.error('[StackUp] Cart add error response:', responseData);
              throw new Error(responseData.description || responseData.message || 'This product is out of stock, not available.');
            }

            // 3. Directly redirect to Shopify checkout
            window.location.href = `${rootUrl}checkout`;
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
    });
  }

  function initStackUpCartInterceptors() {
    if (!originalFetch) return;

    // 1. Fetch Interceptor: Handles AJAX /cart/add and updates Cart Drawer (sections)
    if (!window._stackupPairedFetchIntercepted && typeof window.fetch === 'function') {
      window._stackupPairedFetchIntercepted = true;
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

        // Native Theme Add to Cart Interception for Paired Products (Frequently Bought)
        if (isCartAdd && !isStackUpInternalFetch) {
          const nativeWidget = document.querySelector('.stackup-paired-widget[data-show-atc="false"]');
          const checkedItems = nativeWidget && Array.isArray(nativeWidget._checkedItems)
            ? nativeWidget._checkedItems.filter((item) => item.id && item.id !== 'sample')
            : [];

          const incomingVariantId = extractVariantIdFromFetch(rawUrl, arguments[1]);
          const isTargetMainProduct = nativeWidget ? isMainProductVariant(nativeWidget, incomingVariantId) : false;
          const widgetMainSelect = nativeWidget ? nativeWidget.querySelector('.stackup-main-variant-select') : null;
          const useWidgetVariant = Boolean(widgetMainSelect && nativeWidget._userPickedWidgetVariant);
          const effectiveVariantToCheck = useWidgetVariant ? widgetMainSelect.value : incomingVariantId;
          const isBundleEligible = nativeWidget ? isEligibleBundleVariant(nativeWidget, effectiveVariantToCheck) : false;

          if (nativeWidget && checkedItems.length > 0 && isTargetMainProduct && isBundleEligible) {
            try {
              const baseMainQty = parseInt(nativeWidget.dataset.mainQuantity, 10) || 1;
              const incomingQty = extractQuantityFromFetch(rawUrl, arguments[1]);
              const targetMainQty = baseMainQty * incomingQty;
              const targetMainVariantId = useWidgetVariant ? cleanVariantId(widgetMainSelect.value) : null;

              let fetchInput = rawUrl;
              let fetchInit = arguments[1];
              let mainQtyMutated = false;

              if (targetMainQty !== incomingQty || (targetMainVariantId && targetMainVariantId !== incomingVariantId)) {
                const mutatedReq = withUpdatedFetchQuantity(rawUrl, arguments[1], targetMainQty, targetMainVariantId);
                fetchInput = mutatedReq.input;
                fetchInit = mutatedReq.init;
                mainQtyMutated = mutatedReq.mutated;
              }

              // 1. Submit original request for main product (with bundle main quantity if needed)
              const origResponse = mainQtyMutated
                ? await baseFetch.call(this, fetchInput, fetchInit)
                : await baseFetch.apply(this, arguments);
              if (!origResponse.ok) {
                return origResponse;
              }

              // 2. Add checked paired bundle products (and any unmutated main qty delta as fallback)
              const rootUrl = window.Shopify?.routes?.root || '/';
              const { sections, sectionsUrl } = extractSectionsFromFetch(rawUrl, arguments[1]);
              const itemsToAdd = [];
              if (!mainQtyMutated && targetMainQty > incomingQty && incomingVariantId) {
                itemsToAdd.push({
                  id: cleanVariantId(incomingVariantId),
                  quantity: targetMainQty - incomingQty,
                });
              }
              checkedItems.forEach((item) => {
                const baseQty = parseInt(item.baseQuantity || item.quantity, 10) || 1;
                itemsToAdd.push({
                  id: cleanVariantId(item.id),
                  quantity: baseQty * incomingQty,
                });
              });

              const addPayload = { items: itemsToAdd };
              if (sections) {
                addPayload.sections = sections;
                if (sectionsUrl) addPayload.sections_url = sectionsUrl;
              }

              const nativeTrackTarget = getPairedTrackTarget(nativeWidget);
              if (nativeTrackTarget) {
                getStackUpTracker().trackCartClick(nativeTrackTarget);
              }

              isStackUpInternalFetch = true;
              window._stackupInternalFetch = true;
              const subResponse = await originalFetch(`${rootUrl}cart/add.js`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Accept': 'application/json',
                },
                body: JSON.stringify(addPayload),
              });
              isStackUpInternalFetch = false;
              window._stackupInternalFetch = false;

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
              isStackUpInternalFetch = false;
              return baseFetch.apply(this, arguments);
            }
          }
        }

        // Standard execution for all other requests
        return baseFetch.apply(this, arguments);
      };
    }

    // 2. XMLHttpRequest Interceptor
    if (!window._stackupPairedXHRIntercepted && window.XMLHttpRequest) {
      window._stackupPairedXHRIntercepted = true;
      const originalOpen = XMLHttpRequest.prototype.open;
      const originalSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url) {
        this._stackupUrl = url;
        return originalOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function () {
        if (this._stackupUrl && typeof this._stackupUrl === 'string' && this._stackupUrl.includes('/cart/add')) {
          this.addEventListener('load', async () => {
            if (this.status >= 200 && this.status < 300 && !isStackUpInternalFetch) {
              const nativeWidget = document.querySelector('.stackup-paired-widget[data-show-atc="false"]');
              const checkedItems = nativeWidget && Array.isArray(nativeWidget._checkedItems)
                ? nativeWidget._checkedItems.filter((item) => item.id && item.id !== 'sample')
                : [];
              if (nativeWidget && checkedItems.length > 0) {
                const rootUrl = window.Shopify?.routes?.root || '/';
                const formQtyInput = document.querySelector('form[action*="/cart/add"] [name="quantity"]');
                const xhrMainQty = formQtyInput ? parseInt(formQtyInput.value, 10) || 1 : 1;
                const baseMainQty = parseInt(nativeWidget.dataset.mainQuantity, 10) || 1;
                const targetMainQty = baseMainQty * xhrMainQty;
                const mainInput = document.querySelector('form[action*="/cart/add"] [name="id"]');
                const mainVarId = mainInput ? mainInput.value : nativeWidget.dataset.mainVariantId;
                const widgetMainSelect = nativeWidget.querySelector('.stackup-main-variant-select');
                const activeVarId = nativeWidget._userPickedWidgetVariant && widgetMainSelect ? widgetMainSelect.value : mainVarId;

                if (isMainProductVariant(nativeWidget, activeVarId) && isEligibleBundleVariant(nativeWidget, activeVarId)) {
                  const itemsToAdd = [];
                  if (targetMainQty > xhrMainQty && activeVarId && activeVarId !== 'preview') {
                    itemsToAdd.push({
                      id: cleanVariantId(activeVarId),
                      quantity: targetMainQty - xhrMainQty,
                    });
                  }
                  checkedItems.forEach((item) => {
                    const baseQty = parseInt(item.baseQuantity || item.quantity, 10) || 1;
                    itemsToAdd.push({
                      id: cleanVariantId(item.id),
                      quantity: baseQty * xhrMainQty,
                    });
                  });
                  try {
                    const nativeTrackTarget = getPairedTrackTarget(nativeWidget);
                    if (nativeTrackTarget) {
                      getStackUpTracker().trackCartClick(nativeTrackTarget);
                    }
                    isStackUpInternalFetch = true;
                    await originalFetch(`${rootUrl}cart/add.js`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                      body: JSON.stringify({ items: itemsToAdd }),
                    });
                    isStackUpInternalFetch = false;
                    const cartRes = await originalFetch(`${rootUrl}cart.js`);
                    const cartData = await cartRes.json();
                    if (cartData) {
                      document.dispatchEvent(new CustomEvent('cart:updated', { detail: { cart: cartData } }));
                      document.dispatchEvent(new CustomEvent('cart:refresh', { detail: { cart: cartData } }));
                    }
                  } catch {
                    isStackUpInternalFetch = false;
                  }
                }
              }
            }
          });
        }
        return originalSend.apply(this, arguments);
      };
    }

    // 3. Non-AJAX Form Submission Interceptor for Paired Products (Native Mode)
    if (!window._stackupFormSubmitAttached) {
      window._stackupFormSubmitAttached = true;
      document.addEventListener('submit', function (e) {
        const form = e.target;
        if (!form || !form.action || !form.action.includes('/cart/add')) return;

        const nativeWidget = document.querySelector('.stackup-paired-widget[data-show-atc="false"]');
        if (!nativeWidget) return;

        const checkedItems = Array.isArray(nativeWidget._checkedItems)
          ? nativeWidget._checkedItems.filter((item) => item.id && item.id !== 'sample')
          : [];
        if (checkedItems.length === 0) return;

        const widgetMainSelect = nativeWidget.querySelector('.stackup-main-variant-select');
        const mainInput = form.querySelector('[name="id"]');
        const themeVariantId = mainInput ? mainInput.value : nativeWidget.dataset.mainVariantId;
        const useWidgetVariant = Boolean(widgetMainSelect && nativeWidget._userPickedWidgetVariant);
        const mainVariantId = useWidgetVariant ? widgetMainSelect.value : themeVariantId;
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
          const baseMainQty = parseInt(nativeWidget.dataset.mainQuantity, 10) || 1;
          const mainQty = baseMainQty * userMultiplier;

          const itemsToAdd = [];
          if (mainVariantId && mainVariantId !== 'preview') {
            itemsToAdd.push({ id: cleanVariantId(mainVariantId), quantity: mainQty });
          }
          for (const item of checkedItems) {
            const baseQty = parseInt(item.baseQuantity || item.quantity, 10) || 1;
            itemsToAdd.push({ id: cleanVariantId(item.id), quantity: baseQty * userMultiplier });
          }

          if (itemsToAdd.length === 0) return;

          try {
            const nativeTrackTarget = getPairedTrackTarget(nativeWidget);
            if (nativeTrackTarget) {
              getStackUpTracker().trackCartClick(nativeTrackTarget);
            }
            isStackUpInternalFetch = true;
            await originalFetch(`${rootUrl}cart/add.js`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
              },
              body: JSON.stringify({ items: itemsToAdd }),
            });
            isStackUpInternalFetch = false;

            const returnTo = form.querySelector('[name="return_to"]')?.value;
            const safeReturnTo = returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : `${rootUrl}cart`;
            window.location.href = safeReturnTo;
          } catch (err) {
            isStackUpInternalFetch = false;
            form.submit();
          }
        }, 0);
      }, false);
    }

    // 4. Buy It Now (Shopify Payment Button) Interceptor for Paired Products (Native Mode)
    if (!window._stackupBuyNowAttached) {
      window._stackupBuyNowAttached = true;
      document.addEventListener('click', async function (e) {
        const buyNowBtn = e.target && e.target.closest && e.target.closest('.shopify-payment-button button, [data-testid="Checkout-button"]');
        if (!buyNowBtn) return;

        const nativeWidget = document.querySelector('.stackup-paired-widget[data-show-atc="false"]');
        if (!nativeWidget) return;

        const checkedItems = Array.isArray(nativeWidget._checkedItems)
          ? nativeWidget._checkedItems.filter((item) => item.id && item.id !== 'sample')
          : [];
        if (checkedItems.length === 0) return;

        const form = buyNowBtn.closest('form') || document.querySelector('form[action*="/cart/add"]');
        const widgetMainSelect = nativeWidget.querySelector('.stackup-main-variant-select');
        const mainInput = form ? form.querySelector('[name="id"]') : null;
        const themeVariantId = mainInput ? mainInput.value : nativeWidget.dataset.mainVariantId;
        const useWidgetVariant = Boolean(widgetMainSelect && nativeWidget._userPickedWidgetVariant);
        const mainVariantId = useWidgetVariant ? widgetMainSelect.value : themeVariantId;
        if (!isMainProductVariant(nativeWidget, mainVariantId)) return;
        if (!isEligibleBundleVariant(nativeWidget, mainVariantId)) return;

        // Bundle items are selected: intercept native Buy It Now to buy the complete bundle
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const mainQtyInput = form ? form.querySelector('[name="quantity"]') : null;
        const userMultiplier = mainQtyInput ? Math.max(1, parseInt(mainQtyInput.value, 10) || 1) : 1;
        const baseMainQty = parseInt(nativeWidget.dataset.mainQuantity, 10) || 1;
        const mainQty = baseMainQty * userMultiplier;

        const itemsToAdd = [];
        if (mainVariantId && mainVariantId !== 'preview') {
          itemsToAdd.push({ id: cleanVariantId(mainVariantId), quantity: mainQty });
        }
        for (const item of checkedItems) {
          const baseQty = parseInt(item.baseQuantity || item.quantity, 10) || 1;
          itemsToAdd.push({ id: cleanVariantId(item.id), quantity: baseQty * userMultiplier });
        }

        if (itemsToAdd.length === 0) return;

        buyNowBtn.disabled = true;
        buyNowBtn.style.opacity = '0.6';

        try {
          const nativeTrackTarget = getPairedTrackTarget(nativeWidget);
          if (nativeTrackTarget) {
            getStackUpTracker().trackCartClick(nativeTrackTarget);
          }
          const rootUrl = window.Shopify?.routes?.root || '/';
          isStackUpInternalFetch = true;
          const addRes = await originalFetch(`${rootUrl}cart/add.js`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json',
            },
            body: JSON.stringify({ items: itemsToAdd }),
          });
          isStackUpInternalFetch = false;

          if (!addRes.ok) throw new Error('Add to cart failed');

          window.location.href = `${rootUrl}checkout`;
        } catch (err) {
          isStackUpInternalFetch = false;
          buyNowBtn.disabled = false;
          buyNowBtn.style.opacity = '1';
          window.location.href = `${window.Shopify?.routes?.root || '/'}checkout`;
        }
      }, true); // Capture phase ensures we run before Shopify payment button listeners
    }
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


  function checkIsAppEnabled() {
    return !!(
      document.querySelector("[data-stackup-embed-active]") ||
      window.StackUpAppEmbedActive === true ||
      document.documentElement.classList.contains("stackup-active") ||
      (document.body && document.body.classList.contains("stackup-active"))
    );
  }

  function initPairedModule() {
    const isEmbedActive = checkIsAppEnabled();
    const widgets = document.querySelectorAll(".stackup-paired-widget");
    if (!isEmbedActive) {
      widgets.forEach((w) => {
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
