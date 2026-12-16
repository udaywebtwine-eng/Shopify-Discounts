import { getStackUpTracker } from './lib/tracker.js';
import {
  formatMoney,
  cleanVariantId,
  checkIsAppEnabled,
} from './lib/helpers.js';
import { getStackUpCoordinator } from './lib/cartCoordinator.js';

/**
 * StackUp Mix & Match (Build Your Box) - Standalone Widget Module
 * Supports custom bundle builder with tiered bundle discounts, variant selection, and direct checkout
 * No widget is shared with stack-up.js or any other module
 */

function getMixMatchTrackOfferId(widget) {
  const offerId = widget?.dataset?.offerId || '';
  if (!offerId || offerId === 'demo_offer' || offerId === 'mix_match_offer') return null;
  return offerId;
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

  function isFixedDiscountType(tier) {
    const dType = String(tier?.discountType || tier?.dType || tier?.t || 'PERCENTAGE').toUpperCase();
    return dType === 'F' || dType === 'FIXED' || dType === 'FIXED_AMOUNT';
  }

  function getCurrencyRate() {
    const rawRate = window.Shopify && window.Shopify.currency && parseFloat(window.Shopify.currency.rate);
    return (!rawRate || isNaN(rawRate) || rawRate <= 0) ? 1.0 : rawRate;
  }

  // =========================================================================
  // Mix & Match Widget Initialization
  // =========================================================================

  function initStackUpMixMatchWidgets() {
    const widgets = document.querySelectorAll('.stackup-mix-match-widget');
    if (!widgets.length) return;

    widgets.forEach((widget, index) => {
      // Strict Guarantee: Only 1 Mix & Match widget UI per product page
      if (index > 0) {
        widget.style.display = 'none';
        widget.remove();
        return;
      }
      if (widget.dataset.initialized === 'true') return;
      widget.dataset.initialized = 'true';

      const scriptEl = widget.querySelector('.stackup-mix-match-json');
      let config = {};
      try {
        config = scriptEl ? JSON.parse(scriptEl.textContent) : {};
      } catch (e) {
        console.warn('[StackUp:MixMatch] JSON parse error:', e);
      }

      const offerId = config.offerId || widget.dataset.offerId || '';
      const trackOfferId = (offerId && offerId !== 'demo_offer' && offerId !== 'mix_match_offer') ? offerId : null;
      if (trackOfferId) {
        getStackUpTracker().observeOfferView(widget, trackOfferId);
      }
      const minItems = Math.max(1, parseInt(config.minItems || widget.dataset.minItems || 3, 10) || 3);
      const maxItems = Math.max(minItems, parseInt(config.maxItems || widget.dataset.maxItems || 6, 10) || 6);
      const allowDuplicates = config.allowDuplicates !== false && widget.dataset.allowDuplicates !== 'false';
      const maxPerProd = config.maxPerProd ? parseInt(config.maxPerProd, 10) : null;
      const tiers = Array.isArray(config.tiers) ? config.tiers : [];
      const buttonTextTemplate = config.buttonText || 'Add Box to Cart ({current}/{max})';
      const completedMessage = config.completedMessage || '🎉 Box complete! Bundle discount applied at checkout.';
      const showSlotNumbers = config.showSlotNumbers !== false;
      const showSavingsPill = config.showSavingsPill !== false;
      const mainVariantIds = (widget.dataset.mainVariantIds || '').split(',').map(cleanVariantId).filter(Boolean);

      let selectedBoxItems = [];
      function resetBox() {
        selectedBoxItems = [];
        if (widget._mixMatchState) {
          widget._mixMatchState.selectedBoxItems = selectedBoxItems;
        }
        render();
      }
      widget._mixMatchState = {
        offerId,
        title: config.title || 'Mix & Match Box',
        minItems,
        maxItems,
        mainVariantIds,
        selectedBoxItems,
        resetBox,
      };

      const slotsGrid = widget.querySelector('[data-slots-grid]');
      const poolGrid = widget.querySelector('[data-pool-grid]');
      const counterEl = widget.querySelector('.stackup-mm-count');
      const progressFill = widget.querySelector('.stackup-mm-progress-fill');
      const progressMsg = widget.querySelector('.stackup-mm-progress-msg');
      const progressStat = widget.querySelector('.stackup-mm-progress-stat');
      const finalPriceEl = widget.querySelector('.stackup-mm-final-price');
      const discountEl = widget.querySelector('.stackup-mm-discount-amount');
      const savingsWrap = widget.querySelector('.stackup-mm-savings-note');
      const submitBtn = widget.querySelector('[data-submit-box]');
      const btnText = submitBtn ? submitBtn.querySelector('.stackup-mm-btn-text') : null;
      const btnSpinner = submitBtn ? submitBtn.querySelector('.stackup-mm-btn-spinner') : null;
      const alertEl = widget.querySelector('.stackup-mm-alert');
      const alertMsg = widget.querySelector('.stackup-mm-alert-msg');
      const tierPills = widget.querySelectorAll('.stackup-mm-tier-pill');

      function getActiveTier(count) {
        let matched = null;
        for (const t of tiers) {
          const req = parseInt(t.items || t.mq || 0, 10);
          if (count >= req) {
            matched = t;
          }
        }
        return matched;
      }

      function getNextTier(count) {
        for (const t of tiers) {
          const req = parseInt(t.items || t.mq || 0, 10);
          if (count < req) {
            return t;
          }
        }
        return null;
      }

      function render() {
        const count = selectedBoxItems.length;

        if (counterEl) counterEl.textContent = count;
        if (progressStat) progressStat.textContent = `${count} / ${maxItems}`;

        const pct = Math.min(100, Math.max(0, (count / maxItems) * 100));
        const fillBar = widget.querySelector('.stackup-mm-progress-fill') || progressFill;
        if (fillBar) {
          fillBar.style.setProperty('width', `${pct}%`, 'important');
        }

        const activeTier = getActiveTier(count);
        const nextTier = getNextTier(count);

        if (progressMsg) {
          if (nextTier) {
            const needed = parseInt(nextTier.items || nextTier.mq, 10) - count;
            const dVal = parseFloat(nextTier.discountValue || nextTier.d || 0);
            const isFixed = isFixedDiscountType(nextTier);
            const discountLabel = isFixed ? formatMoney(dVal * getCurrencyRate() * 100) : `${dVal}%`;
            progressMsg.textContent = `Add ${needed} more to unlock ${discountLabel} OFF`;
          } else if (activeTier) {
            progressMsg.textContent = (count >= maxItems && completedMessage) ? completedMessage : '🎉 Maximum box savings unlocked!';
          } else {
            progressMsg.textContent = `Add ${minItems} items to complete your box`;
          }
        }

        tierPills.forEach((pill) => {
          const req = parseInt(pill.dataset.tierItems, 10);
          if (activeTier && parseInt(activeTier.items || activeTier.mq, 10) === req) {
            pill.classList.add('active');
          } else {
            pill.classList.remove('active');
          }
        });

        if (slotsGrid) {
          slotsGrid.innerHTML = '';
          for (let i = 0; i < maxItems; i++) {
            const item = selectedBoxItems[i];
            const slot = document.createElement('div');
            slot.className = `stackup-mm-slot ${item ? 'filled' : 'empty'} ${i < minItems ? 'required' : ''}`;
            slot.dataset.slotIndex = String(i);

            if (item) {
              const showThumbnails = widget.dataset.showThumbnails !== 'false';
              if (showThumbnails && item.image) {
                const img = document.createElement('img');
                img.src = item.image;
                img.alt = item.title || '';
                slot.appendChild(img);
              } else {
                const label = document.createElement('span');
                label.className = 'stackup-mm-slot-num';
                label.textContent = (item.title || '').split(' ')[0] || 'Item';
                slot.appendChild(label);
              }
              const rmBtn = document.createElement('button');
              rmBtn.type = 'button';
              rmBtn.className = 'stackup-mm-slot-remove';
              rmBtn.dataset.removeSlot = item.boxId;
              rmBtn.title = 'Remove item';
              rmBtn.textContent = '×';
              slot.appendChild(rmBtn);
            } else {
              if (showSlotNumbers) {
                const numDiv = document.createElement('div');
                numDiv.className = 'stackup-mm-slot-num';
                numDiv.textContent = String(i + 1);
                slot.appendChild(numDiv);
              }
              if (i < minItems) {
                const reqDiv = document.createElement('div');
                reqDiv.className = 'stackup-mm-slot-req';
                reqDiv.textContent = 'Req';
                slot.appendChild(reqDiv);
              }
            }
            slotsGrid.appendChild(slot);
          }
        }

        if (poolGrid) {
          poolGrid.querySelectorAll('.stackup-mm-prod-card').forEach((card) => {
            const pId = String(card.dataset.productId || '');
            const varSelect = card.querySelector('.stackup-mm-variant-select');
            const currentVariantId = String(varSelect ? varSelect.value : (card.dataset.variantId || ''));

            const productCountInBox = selectedBoxItems.filter((it) => String(it.productId) === pId).length;
            const addBtn = card.querySelector('[data-add-to-box]');

            const isFull = count >= maxItems;
            let canAdd = !isFull;

            let isOptDisabled = false;
            if (varSelect && varSelect.selectedOptions[0]) {
              const opt = varSelect.selectedOptions[0];
              if (opt.disabled || opt.dataset.available === 'false') {
                isOptDisabled = true;
                canAdd = false;
              }
            } else if (card.dataset.available === 'false') {
              isOptDisabled = true;
              canAdd = false;
            }

            if (canAdd) {
              if (!allowDuplicates && productCountInBox > 0) {
                canAdd = false;
              } else if (maxPerProd && productCountInBox >= maxPerProd) {
                canAdd = false;
              }
            }

            if (productCountInBox > 0) {
              card.classList.add('in-box');
            } else {
              card.classList.remove('in-box');
            }

            if (addBtn) {
              addBtn.disabled = !canAdd;
              if (isOptDisabled) {
                addBtn.textContent = 'Sold Out';
              } else if (isFull) {
                if (productCountInBox > 0) {
                  addBtn.textContent = `In Box (${productCountInBox})`;
                } else {
                  addBtn.textContent = 'Box Full';
                }
              } else if (!allowDuplicates && productCountInBox > 0) {
                addBtn.textContent = 'Added';
              } else if (maxPerProd && productCountInBox >= maxPerProd) {
                addBtn.textContent = `Max (${productCountInBox})`;
              } else if (productCountInBox > 0) {
                addBtn.textContent = `+ Add (${productCountInBox})`;
              } else {
                addBtn.textContent = '+ Add';
              }
            }
          });
        }

        const subtotalCents = selectedBoxItems.reduce((acc, it) => acc + (it.priceCents || 0), 0);
        let discountCents = 0;

        if (activeTier) {
          const dVal = parseFloat(activeTier.discountValue || activeTier.d || 0);
          const isFixed = isFixedDiscountType(activeTier);
          if (!isFixed) {
            const clampedPct = Math.min(100, Math.max(0, dVal));
            discountCents = Math.round((subtotalCents * clampedPct) / 100);
          } else {
            discountCents = Math.min(subtotalCents, Math.round(dVal * getCurrencyRate() * 100));
          }
        }
        if (widget._mixMatchState) {
          widget._mixMatchState.selectedBoxItems = selectedBoxItems;
        }

        const finalCents = Math.max(0, subtotalCents - discountCents);
        if (finalPriceEl) finalPriceEl.textContent = formatMoney(finalCents);
        if (discountEl) discountEl.textContent = formatMoney(discountCents);
        if (savingsWrap) savingsWrap.style.display = (showSavingsPill && discountCents > 0) ? 'block' : 'none';

        if (submitBtn) {
          submitBtn.disabled = count < minItems;
          if (btnText) {
            if (count < minItems) {
              btnText.textContent = `Pick ${minItems - count} more item${minItems - count === 1 ? '' : 's'} to complete box`;
            } else {
              btnText.textContent = buttonTextTemplate
                .replace(/\{current\}/gi, count)
                .replace(/\{max\}/gi, maxItems);
            }
          }
        }
      }

      widget.addEventListener('click', async (e) => {
        const addBtn = e.target.closest('[data-add-to-box]');
        if (addBtn) {
          e.preventDefault();
          const card = addBtn.closest('.stackup-mm-prod-card');
          if (!card) return;

          if (selectedBoxItems.length >= maxItems) return;

          const pId = String(card.dataset.productId || '');
          const varSelect = card.querySelector('.stackup-mm-variant-select');
          let variantId = String(varSelect ? varSelect.value : (card.dataset.variantId || ''));
          let priceCents = parseInt(card.dataset.price || 0, 10);
          let itemImage = card.dataset.image || '';
          let variantTitle = '';

          if (varSelect) {
            const opt = varSelect.selectedOptions[0];
            if (opt && opt.dataset.price) {
              priceCents = parseInt(opt.dataset.price, 10);
            }
            if (opt && opt.dataset.image) {
              itemImage = opt.dataset.image;
            }
            if (opt) {
              variantTitle = opt.textContent.trim();
              if (opt.disabled || opt.dataset.available === 'false') {
                return;
              }
            }
          } else if (card.dataset.available === 'false') {
            return;
          }

          const baseTitle = card.dataset.title || '';
          const productCountInBox = selectedBoxItems.filter((it) => String(it.productId) === pId).length;

          if (!allowDuplicates && productCountInBox > 0) return;
          if (maxPerProd && productCountInBox >= maxPerProd) return;

          let finalTitle = baseTitle;
          if (variantTitle && !variantTitle.includes('Default Title')) {
            const cleanVariant = variantTitle.split('-')[0].trim();
            finalTitle = `${baseTitle} (${cleanVariant})`;
          }

          selectedBoxItems.push({
            boxId: Date.now() + Math.random(),
            id: cleanVariantId(variantId),
            productId: pId,
            title: finalTitle,
            image: itemImage,
            priceCents,
          });

          render();
          return;
        }

        const removeBtn = e.target.closest('[data-remove-slot]');
        if (removeBtn) {
          e.preventDefault();
          const boxIdToRemove = parseFloat(removeBtn.dataset.removeSlot);
          selectedBoxItems = selectedBoxItems.filter((it) => it.boxId !== boxIdToRemove);
          if (widget._mixMatchState) {
            widget._mixMatchState.selectedBoxItems = selectedBoxItems;
          }
          render();
          return;
        }

        const subBtn = e.target.closest('[data-submit-box]');
        if (subBtn) {
          e.preventDefault();
          if (selectedBoxItems.length < minItems) return;

          if (btnSpinner) btnSpinner.style.display = 'inline-block';
          if (btnText) btnText.style.display = 'none';
          subBtn.disabled = true;
          if (alertEl) alertEl.style.display = 'none';

          const bundleInstanceId = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;

          const groupedByVariant = new Map();
          selectedBoxItems.forEach((it) => {
            const cleanId = parseInt(cleanVariantId(it.id), 10) || cleanVariantId(it.id);
            if (!cleanId) return;
            groupedByVariant.set(cleanId, (groupedByVariant.get(cleanId) || 0) + 1);
          });
          const itemsToAdd = Array.from(groupedByVariant.entries()).map(([id, quantity]) => ({
            id,
            quantity,
            properties: {
              _stackup_bundle: `mix_match_${offerId}_${bundleInstanceId}`,
            },
          }));

          try {
            await coordinator.handleCustomWidgetAddToCart({
              items: itemsToAdd,
              trackFn: trackOfferId
                ? () => getStackUpTracker().trackCartClick(trackOfferId)
                : null,
              onSuccess: () => {
                resetBox();
                if (btnSpinner) btnSpinner.style.display = 'none';
                if (btnText) btnText.style.display = 'inline';
              },
              redirectToCheckout: true,
            });
          } catch (err) {
            console.error('[StackUp:MixMatch] Add to cart error:', err);
            setInternalFetch(false);
            if (alertEl) {
              if (alertMsg) alertMsg.textContent = err.message || 'Could not add box to cart. Please try again.';
              alertEl.style.display = 'block';
            }
            if (btnSpinner) btnSpinner.style.display = 'none';
            if (btnText) btnText.style.display = 'inline';
            subBtn.disabled = false;
          }
        }
      });

      widget.addEventListener('change', (e) => {
        const select = e.target.closest('.stackup-mm-variant-select');
        if (select) {
          const card = select.closest('.stackup-mm-prod-card');
          if (card) {
            const opt = select.selectedOptions[0];
            if (opt && opt.dataset.price) {
              const priceEl = card.querySelector('.stackup-mm-prod-price');
              if (priceEl) priceEl.textContent = formatMoney(parseInt(opt.dataset.price, 10));
            }
            if (opt && opt.dataset.image) {
              const imgEl = card.querySelector('.stackup-mm-prod-img-wrap img');
              if (imgEl) imgEl.src = opt.dataset.image;
            }
            render();
          }
        }
      });

      // Register widget with unified StackUp coordinator
      coordinator?.registerWidget?.({
        element: widget,
        type: 'mix_match',
        offerId: offerId || '',
        isActiveOnPage: () => checkIsAppEnabled() || widget.dataset.isEditor === 'true',
        getMainVariantIds: () => mainVariantIds,
        prepareNativeAdd: ({ variantId }) => {
          const st = widget._mixMatchState;
          const mVarIds = st?.mainVariantIds || [];
          const cleanIncoming = cleanVariantId(variantId);
          if (cleanIncoming && mVarIds.length > 0 && !mVarIds.includes(cleanIncoming)) {
            return null;
          }
          const itemsToAdd = buildMixMatchBoxItems(widget);
          if (itemsToAdd.length === 0) return null;

          return {
            replaceWithItemsOnly: true,
            bundleTag: itemsToAdd[0]?.properties?._stackup_bundle || `mix_match_${st.offerId}`,
            items: itemsToAdd,
            onTrack: () => {
              const nativeMmOfferId = getMixMatchTrackOfferId(widget);
              if (nativeMmOfferId) getStackUpTracker().trackCartClick(nativeMmOfferId);
            },
            onSuccess: () => st?.resetBox?.(),
          };
        },
      });

      setupNativeThemeInterception();

      // bfcache recovery: restore button state when user navigates back from checkout
      if (!window._stackupMixMatchPageshowAttached) {
        window._stackupMixMatchPageshowAttached = true;
        window.addEventListener('pageshow', () => {
          document.querySelectorAll('.stackup-mix-match-widget').forEach((w) => {
            const btn = w.querySelector('[data-submit-box]');
            if (btn) {
              const st = w._mixMatchState;
              btn.disabled = st ? st.selectedBoxItems.length < st.minItems : false;
              const sp = btn.querySelector('.stackup-mm-btn-spinner');
              const tx = btn.querySelector('.stackup-mm-btn-text');
              if (sp) sp.style.display = 'none';
              if (tx) tx.style.display = 'inline';
            }
          });
          const themeBtn = document.querySelector('.shopify-payment-button button, [data-testid="Checkout-button"]');
          if (themeBtn) {
            themeBtn.disabled = false;
            themeBtn.style.opacity = '1';
            themeBtn.style.cursor = 'pointer';
          }
        });
      }

      render();
    });
  }

  function buildMixMatchBoxItems(activeWidget) {
    const st = activeWidget?._mixMatchState;
    if (!st || !Array.isArray(st.selectedBoxItems) || st.selectedBoxItems.length < st.minItems) {
      return [];
    }
    const bundleInstanceId = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const grouped = new Map();
    st.selectedBoxItems.forEach((it) => {
      const cleanId = parseInt(cleanVariantId(it.id), 10) || cleanVariantId(it.id);
      if (!cleanId) return;
      grouped.set(cleanId, (grouped.get(cleanId) || 0) + 1);
    });
    return Array.from(grouped.entries()).map(([id, quantity]) => ({
      id,
      quantity,
      properties: {
        _stackup_bundle: `mix_match_${st.offerId}_${bundleInstanceId}`,
      },
    }));
  }

  function setupNativeThemeInterception() {
    coordinator?.scheduleReconcile?.();
  }

  // =========================================================================
  // Module Initialization
  // =========================================================================

  function initMixMatchModule() {
    const isEmbedActive = checkIsAppEnabled();
    const widgets = document.querySelectorAll('.stackup-mix-match-widget');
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
    initStackUpMixMatchWidgets();
    coordinator?.scheduleReconcile?.();
  }

  if (typeof window !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initMixMatchModule);
    } else {
      initMixMatchModule();
    }
    window.addEventListener('load', initMixMatchModule);
    document.addEventListener('shopify:section:load', initMixMatchModule);
    document.addEventListener('shopify:section:select', initMixMatchModule);
    document.addEventListener('shopify:block:select', initMixMatchModule);
  }

})();
