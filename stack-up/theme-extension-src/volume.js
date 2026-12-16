import { getStackUpTracker } from './lib/tracker.js';
import {
  formatMoney,
  cleanVariantId,
  checkIsAppEnabled,
} from './lib/helpers.js';
import { getStackUpCoordinator } from './lib/cartCoordinator.js';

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

  const coordinator = getStackUpCoordinator();

  function setInternalFetch(active) {
    coordinator?.setInternalFetch?.(active);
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
      const normalWidth = widget.getAttribute('data-normal-border-width') || '1';
      const activeBg = widget.getAttribute('data-active-bg') || '#f8fafc';
      const normalBg = widget.getAttribute('data-normal-bg') || '#ffffff';
      const radioColor = widget.getAttribute('data-radio-color') || activeBorder;
      const variantNotice = widget.querySelector('.stackup-volume-variant-notice');
      const eligibleVariantIds = (widget.dataset.eligibleVariantIds || '')
        .split(',')
        .map(cleanVariantId)
        .filter(Boolean);
      let variantPrices = {};
      try {
        variantPrices = JSON.parse(widget.dataset.variantPrices || '{}');
      } catch {
        variantPrices = {};
      }

      const mainVariantIds = (widget.dataset.mainVariantIds || '')
        .split(',')
        .map(cleanVariantId)
        .filter(Boolean);

      function findProductVariantInput() {
        const scope = widget.closest('product-info, .product, section, main') || document;
        const candidates = scope.querySelectorAll('form[action*="/cart/add"] [name="id"], select[name="id"], input[name="id"]');
        for (const el of candidates) {
          const val = cleanVariantId(el.value);
          if (val && (mainVariantIds.includes(val) || Object.prototype.hasOwnProperty.call(variantPrices, val))) {
            return el;
          }
        }
        return (
          scope.querySelector('form[action*="/cart/add"] [name="id"]') ||
          document.querySelector('form[action*="/cart/add"] [name="id"]') ||
          document.querySelector('select[name="id"], input[name="id"]')
        );
      }

      function getCurrentVariantId(preferUrl = false) {
        const urlVariant = cleanVariantId(new URLSearchParams(window.location.search).get('variant') || '');
        const input = findProductVariantInput();
        const inputVal = cleanVariantId((input && input.value) || '');
        const defaultVal = cleanVariantId(widget.getAttribute('data-default-variant-id') || '');
        return preferUrl ? (urlVariant || inputVal || defaultVal) : (inputVal || urlVariant || defaultVal);
      }

      function updateTierPricesForVariant(variantId) {
        const unitCents = Number(
          (variantId && variantPrices[variantId]) || widget.getAttribute('data-base-price') || 0
        );
        if (!unitCents || unitCents <= 0) return;

        cards.forEach((card) => {
          const qty = Math.max(1, parseInt(card.getAttribute('data-qty') || '1', 10) || 1);
          const discountVal = parseFloat(card.getAttribute('data-discount') || '0') || 0;
          const tierType = (card.getAttribute('data-type') || 'P').toUpperCase();
          const isFixed = tierType === 'F' || tierType === 'FIXED' || tierType === 'FIXED_AMOUNT';
          const origTotal = unitCents * qty;
          let totalCents = origTotal;

          if (discountVal > 0) {
            if (isFixed) {
              totalCents = Math.max(0, origTotal - Math.round(discountVal * 100));
            } else {
              totalCents = Math.round((origTotal * (100 - discountVal)) / 100);
            }
          }

          card.setAttribute('data-orig-price', String(origTotal));
          card.setAttribute('data-total-price', String(totalCents));
          card.setAttribute('data-unit-price', String(Math.round(totalCents / qty)));

          const priceEl = card.querySelector('.stackup-tier-price');
          if (priceEl) priceEl.textContent = formatMoney(totalCents);

          const origEl = card.querySelector('.stackup-tier-orig-price');
          if (origEl) origEl.textContent = formatMoney(origTotal);
        });
      }

      function isVariantEligible(variantId) {
        if (eligibleVariantIds.length === 0 || !variantId) return true;
        return eligibleVariantIds.includes(cleanVariantId(variantId));
      }

      function applyVariantEligibility(variantId) {
        const eligible = isVariantEligible(variantId);
        widget._volumeState.isVariantEligible = eligible;
        Array.from(widget.children).forEach((child) => {
          if (
            child.classList.contains('stackup-volume-variant-notice') ||
            child.classList.contains('stackup-volume-stock-alert')
          ) {
            return;
          }
          child.style.opacity = eligible ? '' : '0.45';
          child.style.pointerEvents = eligible ? '' : 'none';
        });
        if (atcBtn) {
          atcBtn.disabled = !eligible;
          atcBtn.style.cursor = eligible ? 'pointer' : 'not-allowed';
        }
        if (variantNotice) {
          variantNotice.style.display = eligible ? 'none' : 'block';
        }
        return eligible;
      }

      let activeCard =
        widget.querySelector(".stackup-volume-tier-card[data-is-default='true']") ||
        widget.querySelector('.stackup-volume-tier-card.active') ||
        cards[0];

      // Track widget state
      widget._volumeState = {
        selectedQty: 1,
        activeCard: activeCard,
        variantId: '',
        isVariantEligible: true,
        lastCheckedVariantId: '',
      };

      function updateUI(explicitVariantId) {
        if (!activeCard) return;
        const currentVariantId = explicitVariantId || getCurrentVariantId();
        widget._volumeState.lastCheckedVariantId = currentVariantId;
        updateTierPricesForVariant(currentVariantId);
        const isEligible = applyVariantEligibility(currentVariantId);

        const baseShadow = widget.style.getPropertyValue('--sv-shadow') || '0 4px 20px -2px rgba(0, 0, 0, 0.06), 0 2px 6px -1px rgba(0, 0, 0, 0.03)';
        const extraRing = Math.max(0, (parseFloat(activeWidth) || 2) - (parseFloat(normalWidth) || 1));

        cards.forEach((c) => {
          const isSel = c === activeCard;
          c.style.setProperty(
            'border',
            normalWidth + 'px solid ' + (isSel ? activeBorder : normalBorder),
            'important'
          );
          if (isSel && extraRing > 0) {
            c.style.setProperty(
              'box-shadow',
              `inset 0 0 0 ${extraRing}px ${activeBorder}${baseShadow && baseShadow !== 'none' ? ', ' + baseShadow : ''}`,
              'important'
            );
          } else {
            c.style.setProperty('box-shadow', baseShadow || 'none', 'important');
          }
          c.style.setProperty('background', isSel ? activeBg : normalBg, 'important');
          const radio = c.querySelector('.stackup-tier-radio');
          if (radio) {
            radio.style.setProperty('border', isSel ? '6px solid ' + radioColor : '2px solid ' + normalBorder, 'important');
            radio.style.setProperty('display', 'flex', 'important');
            radio.style.setProperty('width', '20px', 'important');
            radio.style.setProperty('height', '20px', 'important');
            radio.style.setProperty('min-width', '20px', 'important');
            radio.style.setProperty('min-height', '20px', 'important');
            radio.style.setProperty('border-radius', '50%', 'important');
            radio.style.setProperty('background', 'transparent', 'important');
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

        if (widget.dataset.showAtc === 'false' && isEligible) {
          const formQtyInput = document.querySelector('form[action*="/cart/add"] input[name="quantity"]');
          if (formQtyInput) {
            formQtyInput.value = qty;
            formQtyInput.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      }

      cards.forEach((card) => {
        card.addEventListener('click', () => {
          if (!widget._volumeState.isVariantEligible) return;
          activeCard = card;
          widget._volumeState.activeCard = activeCard;
          updateUI();
        });
      });

      if (atcBtn) {
        atcBtn.addEventListener('click', async () => {
          const qty = parseInt(activeCard?.getAttribute('data-qty') || '1', 10);
          const variantId = getCurrentVariantId();

          if (!variantId || !isVariantEligible(variantId)) return;

          widget._volumeState.variantId = variantId;

          atcBtn.disabled = true;
          atcBtn.style.opacity = '0.75';
          atcBtn.style.cursor = 'not-allowed';
          if (btnIcon) btnIcon.style.display = 'none';
          if (atcText) atcText.style.display = 'none';
          if (btnSpinner) btnSpinner.style.display = 'inline-flex';
          if (stockAlert) stockAlert.style.display = 'none';

          try {
            const offerId = widget.dataset.offerId || widget.dataset.productId || 'volume';
            const bundleInstanceId = coordinator?.generateBundleInstanceId?.() || `${Date.now()}`;
            const bundleTag = `volume_${offerId}_${bundleInstanceId}`;

            await coordinator.handleCustomWidgetAddToCart({
              items: [
                {
                  id: parseInt(variantId, 10) || cleanVariantId(variantId),
                  quantity: qty,
                  properties: { _stackup_bundle: bundleTag },
                },
              ],
              trackFn: volumeTrackTarget
                ? () => getStackUpTracker().trackCartClick(volumeTrackTarget)
                : null,
              redirectToCheckout: true,
            });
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

      // Register widget with unified StackUp coordinator
      coordinator?.registerWidget?.({
        element: widget,
        type: 'volume',
        offerId: widget.dataset.offerId || '',
        isActiveOnPage: () => checkIsAppEnabled() || widget.dataset.isEditor === 'true',
        getMainVariantIds: () => {
          if (eligibleVariantIds.length > 0) return eligibleVariantIds;
          return (widget.dataset.mainVariantIds || widget.dataset.defaultVariantId || '')
            .split(',')
            .map(cleanVariantId)
            .filter(Boolean);
        },
        onOwnershipChange: (usesCustomButton) => {
          if (!usesCustomButton) {
            updateUI();
          }
        },
        prepareNativeAdd: ({ variantId }) => {
          const mVarIds = (widget.dataset.mainVariantIds || '')
            .split(',')
            .map(cleanVariantId)
            .filter(Boolean);
          const fallbackVarId = getCurrentVariantId();
          const resolvedVarId = cleanVariantId(variantId) || fallbackVarId;
          if (!resolvedVarId) return null;
          if (mVarIds.length > 0 && !mVarIds.includes(resolvedVarId)) return null;
          if (!isVariantEligible(resolvedVarId)) return null;

          const targetQty = Math.max(1, parseInt(widget._volumeState?.selectedQty || '1', 10) || 1);
          const offerId = widget.dataset.offerId || widget.dataset.productId || 'volume';
          const bundleTag = `volume_${offerId}_${coordinator.generateBundleInstanceId()}`;

          return {
            bundleTag,
            items: [
              {
                id: parseInt(resolvedVarId, 10) || resolvedVarId,
                quantity: targetQty,
                properties: { _stackup_bundle: bundleTag },
              },
            ],
            onTrack: () => {
              const target = getVolumeTrackTarget(widget);
              if (target) getStackUpTracker().trackCartClick(target);
            },
          };
        },
      });

      let lastUrlVariant = cleanVariantId(new URLSearchParams(window.location.search).get('variant') || '');
      let lastInputVariant = cleanVariantId((findProductVariantInput() && findProductVariantInput().value) || '');

      const syncVariantState = (preferUrl = false) => {
        const urlVar = cleanVariantId(new URLSearchParams(window.location.search).get('variant') || '');
        const inputEl = findProductVariantInput();
        const inputVar = cleanVariantId((inputEl && inputEl.value) || '');

        let changedVar = '';
        if (urlVar && urlVar !== lastUrlVariant) {
          lastUrlVariant = urlVar;
          changedVar = urlVar;
        } else if (inputVar && inputVar !== lastInputVariant) {
          lastInputVariant = inputVar;
          changedVar = inputVar;
        } else if (preferUrl && urlVar && urlVar !== widget._volumeState.lastCheckedVariantId) {
          changedVar = urlVar;
        }

        if (changedVar && changedVar !== widget._volumeState.lastCheckedVariantId) {
          updateUI(changedVar);
        }
      };

      if (!window._stackupHistoryHooked) {
        window._stackupHistoryHooked = true;
        ['replaceState', 'pushState'].forEach((method) => {
          const orig = window.history[method];
          if (typeof orig === 'function') {
            window.history[method] = function (...args) {
              const res = orig.apply(this, args);
              window.dispatchEvent(new CustomEvent('stackup:urlchange'));
              return res;
            };
          }
        });
      }

      document.addEventListener('change', (e) => {
        if (
          e.target &&
          (e.target.closest('form[action*="/cart/add"]') ||
            e.target.closest('variant-selects, variant-radios') ||
            e.target.matches('[name="id"]'))
        ) {
          setTimeout(() => syncVariantState(false), 10);
        }
      });

      document.addEventListener('variant:change', () => syncVariantState(false));
      document.addEventListener('variantChange', () => syncVariantState(false));
      window.addEventListener('stackup:urlchange', () => syncVariantState(true));
      window.addEventListener('popstate', () => syncVariantState(true));

      // Lightweight fallback watcher for themes that mutate URL or input.value inside Shadow DOM or cached history refs
      setInterval(() => {
        if (!document.body.contains(widget)) return;
        syncVariantState(false);
      }, 200);

      updateUI();
    });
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
    });
  }

  // =========================================================================
  // Auto-init on Document Ready
  // =========================================================================

  function initVolumeModule() {
    const isEmbedActive = checkIsAppEnabled();
    const widgets = document.querySelectorAll('.stackup-volume-widget');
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
    initStackUpVolumeWidgets();
    coordinator?.scheduleReconcile?.();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initVolumeModule);
  } else {
    initVolumeModule();
  }

  window.addEventListener('load', initVolumeModule);
  document.addEventListener('shopify:section:load', initVolumeModule);
  document.addEventListener('shopify:section:select', initVolumeModule);
  document.addEventListener('shopify:block:select', initVolumeModule);
})();
