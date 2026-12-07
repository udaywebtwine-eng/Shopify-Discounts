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

        if (widget.dataset.showAtc === 'false') {
          const formQtyInput = document.querySelector('form[action*="/cart/add"] input[name="quantity"]');
          if (formQtyInput) {
            formQtyInput.value = qty;
            formQtyInput.dispatchEvent(new Event('change', { bubbles: true }));
          }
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
        getMainVariantIds: () =>
          (widget.dataset.mainVariantIds || widget.dataset.defaultVariantId || '')
            .split(',')
            .map(cleanVariantId)
            .filter(Boolean),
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
          const fallbackVarId = cleanVariantId(
            document.querySelector('form[action*="/cart/add"] [name="id"]')?.value ||
              widget.dataset.defaultVariantId ||
              ''
          );
          const resolvedVarId = cleanVariantId(variantId) || fallbackVarId;
          if (!resolvedVarId) return null;
          if (mVarIds.length > 0 && !mVarIds.includes(resolvedVarId)) return null;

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
