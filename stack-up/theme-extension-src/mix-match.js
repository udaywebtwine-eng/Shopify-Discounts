import { getStackUpTracker } from './lib/tracker.js';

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
      const showAtc = widget.dataset.showAtc !== 'false';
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
              const img = document.createElement('img');
              img.src = item.image || '';
              img.alt = item.title || '';
              const rmBtn = document.createElement('button');
              rmBtn.type = 'button';
              rmBtn.className = 'stackup-mm-slot-remove';
              rmBtn.dataset.removeSlot = item.boxId;
              rmBtn.title = 'Remove item';
              rmBtn.textContent = '×';
              slot.appendChild(img);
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

      widget.addEventListener('click', (e) => {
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
          const rootUrl = window.Shopify && window.Shopify.routes && window.Shopify.routes.root ? window.Shopify.routes.root : '/';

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

          if (trackOfferId) {
            getStackUpTracker().trackCartClick(trackOfferId);
          }

          setInternalFetch(true);
          try {
            originalFetch(`${rootUrl}cart/add.js`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
              },
              body: JSON.stringify({ items: itemsToAdd }),
            })
              .then((res) => {
                if (!res.ok) {
                  return res.json().then((errData) => {
                    throw new Error(errData.description || errData.message || 'Error adding box to cart.');
                  });
                }
                return res.json();
              })
              .then(() => {
                resetBox();
                if (btnSpinner) btnSpinner.style.display = 'none';
                if (btnText) btnText.style.display = 'inline';
                document.dispatchEvent(new CustomEvent('cart:updated', { bubbles: true }));
                document.dispatchEvent(new CustomEvent('cart:refresh', { bubbles: true }));
                if (typeof Shopify !== 'undefined' && Shopify.onCartUpdate) {
                  Shopify.onCartUpdate(null);
                }
                window.location.href = `${rootUrl}checkout`;
              })
              .catch((err) => {
                console.error('[StackUp:MixMatch] Add to cart error:', err);
                if (alertEl) {
                  if (alertMsg) alertMsg.textContent = err.message || 'Could not add box to cart. Please try again.';
                  alertEl.style.display = 'block';
                }
                if (btnSpinner) btnSpinner.style.display = 'none';
                if (btnText) btnText.style.display = 'inline';
                subBtn.disabled = false;
              })
              .finally(() => {
                setInternalFetch(false);
              });
          } catch (err) {
            console.error('[StackUp:MixMatch] Fetch error:', err);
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

      // Native theme button interception (when show_atc=false)
      if (!showAtc && originalFetch) {
        setupNativeThemeInterception();
      }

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
    const rootUrl = window.Shopify?.routes?.root || '/';

    function dispatchCartUpdate(cartData) {
      document.dispatchEvent(new CustomEvent('cart:updated', { detail: { cart: cartData }, bubbles: true }));
      document.dispatchEvent(new CustomEvent('cart:refresh', { detail: { cart: cartData }, bubbles: true }));
      document.documentElement.dispatchEvent(new CustomEvent('theme:cart:update', { detail: { cart: cartData }, bubbles: true }));
      if (window.Shopify && typeof window.Shopify.onCartUpdate === 'function') {
        window.Shopify.onCartUpdate(cartData);
      }
    }

    // 1. Intercept window.fetch for /cart/add
    if (!window._stackupMixMatchFetchIntercepted) {
      window._stackupMixMatchFetchIntercepted = true;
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
          const activeWidget = document.querySelector('.stackup-mix-match-widget[data-show-atc="false"]');
          if (activeWidget) {
            const st = activeWidget._mixMatchState;
            const mVarIds = st?.mainVariantIds || [];
            const themeVarId = extractVariantIdFromFetch(input, init);
            const isMainProductVariant = !themeVarId || mVarIds.length === 0 || mVarIds.includes(themeVarId);
            const itemsToAdd = buildMixMatchBoxItems(activeWidget);

            if (isMainProductVariant && itemsToAdd.length > 0) {
              const { sections, sectionsUrl } = extractSectionsFromFetch(input, init);
              const payload = { items: itemsToAdd };
              if (sections) {
                payload.sections = sections;
                if (sectionsUrl) payload.sections_url = sectionsUrl;
              }
              const nativeMmOfferId = getMixMatchTrackOfferId(activeWidget);
              if (nativeMmOfferId) {
                getStackUpTracker().trackCartClick(nativeMmOfferId);
              }

              setInternalFetch(true);
              try {
                const res = await originalFetch(`${rootUrl}cart/add.js`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                  body: JSON.stringify(payload),
                });
                if (!res.ok) return res;
                st?.resetBox?.();
                try {
                  const cartRes = await originalFetch(`${rootUrl}cart.js`);
                  if (cartRes.ok) dispatchCartUpdate(await cartRes.json());
                } catch { }
                try {
                  const resJson = await res.clone().json();
                  if (resJson && Array.isArray(resJson.items) && resJson.items.length > 0 && !resJson.id) {
                    const normalized = Object.assign({}, resJson.items[0], resJson);
                    const safeHeaders = new Headers();
                    safeHeaders.set('Content-Type', 'application/json');
                    return new Response(JSON.stringify(normalized), {
                      status: res.status,
                      statusText: res.statusText,
                      headers: safeHeaders,
                    });
                  }
                } catch { }
                return res;
              } finally {
                setInternalFetch(false);
              }
            }
          }
        }
        return baseFetch.apply(this, arguments);
      };
    }

    // 1b. Intercept XMLHttpRequest for /cart/add (jQuery / legacy themes)
    if (!window._stackupMixMatchXHRIntercepted && window.XMLHttpRequest) {
      window._stackupMixMatchXHRIntercepted = true;
      const originalOpen = XMLHttpRequest.prototype.open;
      const originalSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url) {
        this._stackupMixMatchUrl = url;
        return originalOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function (body) {
        const url = this._stackupMixMatchUrl;
        if (url && typeof url === 'string' && url.includes('/cart/add') && !isStackUpInternalFetch && !window._stackupInternalFetch) {
          const activeWidget = document.querySelector('.stackup-mix-match-widget[data-show-atc="false"]');
          if (activeWidget) {
            const st = activeWidget._mixMatchState;
            const mVarIds = st?.mainVariantIds || [];
            const formVarId = extractVariantIdFromFetch(url, { body });
            const isMainProductVariant = !formVarId || mVarIds.length === 0 || mVarIds.includes(formVarId);
            const itemsToAdd = buildMixMatchBoxItems(activeWidget);
            if (isMainProductVariant && itemsToAdd.length > 0) {
              this.addEventListener('load', async () => {
                if (this.status >= 200 && this.status < 300) {
                  const nativeMmOfferId = getMixMatchTrackOfferId(activeWidget);
              if (nativeMmOfferId) {
                getStackUpTracker().trackCartClick(nativeMmOfferId);
              }

              setInternalFetch(true);
                  try {
                    await originalFetch(`${rootUrl}cart/add.js`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                      body: JSON.stringify({ items: itemsToAdd }),
                    });
                    st?.resetBox?.();
                    const cartRes = await originalFetch(`${rootUrl}cart.js`);
                    if (cartRes.ok) dispatchCartUpdate(await cartRes.json());
                  } catch { } finally {
                    setInternalFetch(false);
                  }
                }
              });
            }
          }
        }
        return originalSend.apply(this, arguments);
      };
    }

    // 2. Non-AJAX Form Submission Interceptor
    if (!window._stackupMixMatchFormSubmitAttached) {
      window._stackupMixMatchFormSubmitAttached = true;
      document.addEventListener('submit', function (e) {
        if (e.defaultPrevented) return;
        const form = e.target;
        if (!form || !form.action || !form.action.includes('/cart/add')) return;
        const activeWidget = document.querySelector('.stackup-mix-match-widget[data-show-atc="false"]');
        if (!activeWidget) return;
        const st = activeWidget._mixMatchState;
        const mVarIds = st?.mainVariantIds || [];
        const formVarId = cleanVariantId(form.querySelector('[name="id"]')?.value || '');
        if (formVarId && mVarIds.length > 0 && !mVarIds.includes(formVarId)) return;

        const itemsToAdd = buildMixMatchBoxItems(activeWidget);
        if (itemsToAdd.length === 0) return;

        e.preventDefault();
        (async () => {
          const nativeMmOfferId = getMixMatchTrackOfferId(activeWidget);
          if (nativeMmOfferId) {
            getStackUpTracker().trackCartClick(nativeMmOfferId);
          }

          setInternalFetch(true);
          try {
            await originalFetch(`${rootUrl}cart/add.js`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ items: itemsToAdd }),
            });
            st?.resetBox?.();
            const returnTo = form.querySelector('[name="return_to"]')?.value;
            const safeReturnTo = returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : `${rootUrl}cart`;
            window.location.href = safeReturnTo;
          } catch {
            form.submit();
          } finally {
            setInternalFetch(false);
          }
        })();
      }, false);
    }

    // 3. Buy It Now Capture-Phase Interceptor
    if (!window._stackupMixMatchBuyNowAttached) {
      window._stackupMixMatchBuyNowAttached = true;
      document.addEventListener('click', async function (e) {
        const buyNowBtn = e.target && e.target.closest && e.target.closest('.shopify-payment-button button, [data-testid="Checkout-button"]');
        if (!buyNowBtn) return;
        const activeWidget = document.querySelector('.stackup-mix-match-widget[data-show-atc="false"]');
        if (!activeWidget) return;
        const st = activeWidget._mixMatchState;
        const mVarIds = st?.mainVariantIds || [];
        const form = buyNowBtn.closest('form') || document.querySelector('form[action*="/cart/add"]');
        const formVarId = cleanVariantId(form?.querySelector('[name="id"]')?.value || '');
        if (formVarId && mVarIds.length > 0 && !mVarIds.includes(formVarId)) return;

        const itemsToAdd = buildMixMatchBoxItems(activeWidget);
        if (itemsToAdd.length === 0) return;

        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        buyNowBtn.disabled = true;
        buyNowBtn.style.opacity = '0.6';

        const nativeMmOfferId = getMixMatchTrackOfferId(activeWidget);
        if (nativeMmOfferId) {
          getStackUpTracker().trackCartClick(nativeMmOfferId);
        }

        setInternalFetch(true);
        try {
          const addRes = await originalFetch(`${rootUrl}cart/add.js`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ items: itemsToAdd }),
          });
          if (!addRes.ok) throw new Error('Add to cart failed');
          st?.resetBox?.();
          window.location.href = `${rootUrl}checkout`;
        } catch {
          buyNowBtn.disabled = false;
          buyNowBtn.style.opacity = '1';
        } finally {
          setInternalFetch(false);
        }
      }, true);
    }
  }

  // =========================================================================
  // Module Initialization
  // =========================================================================

  function initMixMatchModule() {
    if (checkIsAppEnabled()) {
      initStackUpMixMatchWidgets();
    }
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
