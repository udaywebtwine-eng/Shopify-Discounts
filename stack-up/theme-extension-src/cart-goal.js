import { getStackUpTracker } from './lib/tracker.js';
import { cleanVariantId, checkIsAppEnabled } from './lib/helpers.js';
import { getStackUpCoordinator } from './lib/cartCoordinator.js';

/**
 * StackUp Cart Goal - Standalone Widget Module
 * Multi-Theme Drawer Auto-Detect + Real-Time Ajax Cart State Machine + Free Gift Auto-Add/Remove
 * No widget is shared with stack-up.js or any other module
 */

(function () {
  'use strict';

  if (window._stackupCartGoalLoaded) return;
  window._stackupCartGoalLoaded = true;

  // =========================================================================
  // Shared Helpers
  // =========================================================================

  const coordinator = getStackUpCoordinator();
  const originalFetch = coordinator?.originalFetch || (
    typeof window !== 'undefined' && typeof window.fetch === 'function'
      ? window.fetch
      : null
  );
  function setInternalFetch(active) {
    coordinator?.setInternalFetch?.(active);
  }
  let lastCartGoalSyncTime = 0;
  let lastRenderedCartGoalOffer = null;
  let lastDrawerWidgetEl = null;
  let lastCartPageCardHtml = '';
  const productLiveDataCache = {};
  const collectionLiveProductsCache = {};
  const runtimeEligibleProductIds = new Set();

  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // =========================================================================
  // STACKUP CART GOAL & TIERED CART-VALUE PROGRESS BAR ENGINE
  // =========================================================================

  let isCartGoalUpdating = false;
  let cartGoalSyncTimeout = null;

  function getCartGoalWidgetSettings() {
    const el = document.getElementById('stackup-cart-goal-widget-settings');
    if (el) {
      try {
        let text = (el.textContent || '').trim();
        if (text) {
          let parsed = JSON.parse(text);
          while (typeof parsed === 'string') parsed = JSON.parse(parsed);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch (e) {
        console.warn('[StackUp:CartGoal] Error parsing widget settings:', e);
      }
    }
    return null;
  }

  function getCartGoalOffers() {
    const configElems = document.querySelectorAll('#stackup-cart-goal-config, script[data-stackup-cart-goal]');
    for (const configElem of configElems) {
      try {
        const text = (configElem.textContent || '').trim();
        if (!text) continue;
        let data = JSON.parse(text);
        while (typeof data === 'string') {
          try {
            data = JSON.parse(data);
          } catch {
            break;
          }
        }
        if (Array.isArray(data) && data.length > 0) return data;
        if (data && typeof data === 'object' && Array.isArray(data.tiers)) return [data];
      } catch (err) {
        console.warn('[StackUp:CartGoal] Error parsing config:', err);
      }
    }

    if (window._stackupCartGoalOffers && Array.isArray(window._stackupCartGoalOffers)) {
      return window._stackupCartGoalOffers;
    }

    // Fallback in Shopify Theme Editor (design_mode) to ensure immediate visual rendering
    const isEditor = Boolean(
      (window.Shopify && window.Shopify.designMode) ||
      document.querySelector('[data-shopify-editor]') ||
      document.body?.classList?.contains('shopify-design-mode') ||
      window.location.search?.includes('design_mode')
    );
    if (isEditor) {
      return [
        {
          id: 'editor-preview-goal',
          title: 'Spend More, Save More',
          widgetTitle: '',
          status: 'ACTIVE',
          tiers: [
            { minAmount: 100, discountType: 'PERCENTAGE', discountValue: 10, label: '10% off', hasFreeShipping: false },
            { minAmount: 200, discountType: 'PERCENTAGE', discountValue: 15, label: '15% off', hasFreeShipping: true }
          ],
          widget: {
            heading: '{widgettitle}',
            initialMessage: 'Add {{remaining}} more to unlock {{next_tier}}!',
            progressMessage: '🎉 {{current_tier}} unlocked! Add {{remaining}} for {{next_tier}}!',
            completedMessage: '🎉 Congratulations! You unlocked {{reward}}!',
            barColor: '#000000',
            trackColor: '#e5e7eb',
            achievedColor: '#10b981',
            cardSurface: '#ffffff',
            borderColor: '#e5e7eb',
            borderRadius: 12,
            barHeight: 8,
            textColor: '#111827',
            milestoneTextColor: '#6b7280'
          }
        }
      ];
    }

    return null;
  }

  const CART_DRAWER_SELECTORS = [
    'cart-drawer .drawer__inner',
    'cart-drawer-component .cart-drawer__inner',
    '.cart-drawer__dialog .cart-drawer__inner',
    'cart-drawer .cart-drawer__content',
    'cart-drawer .cart-drawer__body',
    'cart-drawer [class*="inner"]',
    'cart-drawer',
    'cart-drawer-component',
    '#CartDrawer .drawer__inner',
    '#CartDrawer',
    '.cart-drawer__inner',
    '.cart-drawer__dialog',
    '.drawer__inner',
    '.cart-drawer__content',
    '.cart-drawer__body',
    '.mini-cart__content',
    '.slideout-cart__content',
    '[data-cart-drawer]',
    '.drawer--is-open',
    '.js-drawer.is-open',
  ];

  function isCartPage() {
    const p = (window.location.pathname || '').toLowerCase();
    return p === '/cart' || p.endsWith('/cart') || p.includes('/cart');
  }

  function applyCartGoalCardStyles(card, w, disp) {
    if (!card) return;
    if (disp && disp.showOuterBox === false) {
      card.classList.add('stackup-cart-goal-plain');
    } else {
      card.classList.remove('stackup-cart-goal-plain');
    }
    const align = disp?.textAlign || 'center';
    card.style.setProperty('--stackup-goal-text-align', align);
    card.style.setProperty(
      '--stackup-goal-headline-justify',
      align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center'
    );
    const hideLabels = disp?.showMilestoneLabels === false;
    const hideAmounts = disp?.showMilestoneAmounts === false;
    card.classList.toggle('stackup-goal-hide-labels', hideLabels);
    card.classList.toggle('stackup-goal-hide-amounts', hideAmounts);
    card.classList.toggle('stackup-goal-no-labels', hideLabels && hideAmounts);
    if (!w) return;
    if (w.cardSurface) card.style.setProperty('--stackup-goal-card-bg', w.cardSurface);
    if (w.borderColor) card.style.setProperty('--stackup-goal-border-color', w.borderColor);
    if (w.borderWidth !== undefined) card.style.setProperty('--stackup-goal-border-width', `${w.borderWidth}px`);
    if (w.borderRadius !== undefined) card.style.setProperty('--stackup-goal-card-radius', `${w.borderRadius}px`);
    if (w.cardPadding !== undefined) card.style.setProperty('--stackup-goal-padding', `${w.cardPadding}px`);
    if (w.cardShadow) {
      const shadowVal = w.cardShadow === 'none'
        ? 'none'
        : w.cardShadow === 'elevated'
          ? '0 12px 28px -4px rgba(0,0,0,0.14), 0 4px 10px -2px rgba(0,0,0,0.06)'
          : '0 4px 15px -3px rgba(0,0,0,0.05), 0 2px 6px -2px rgba(0,0,0,0.03)';
      card.style.setProperty('--stackup-goal-shadow', shadowVal);
    }
    if (w.barColor) card.style.setProperty('--stackup-goal-fill-color', w.barColor);
    if (w.trackColor) card.style.setProperty('--stackup-goal-track-color', w.trackColor);
    if (w.achievedColor) card.style.setProperty('--stackup-goal-completed-color', w.achievedColor);
    if (w.barHeight !== undefined) card.style.setProperty('--stackup-goal-track-height', `${w.barHeight}px`);
    if (w.dotSize !== undefined) card.style.setProperty('--stackup-goal-dot-size', `${w.dotSize}px`);
    if (w.headingColor) card.style.setProperty('--stackup-goal-heading-color', w.headingColor);
    if (w.headingSize !== undefined) card.style.setProperty('--stackup-goal-heading-size', `${w.headingSize}px`);
    if (w.headingWeight) card.style.setProperty('--stackup-goal-heading-weight', String(w.headingWeight));
    if (w.textColor) card.style.setProperty('--stackup-goal-text-color', w.textColor);
    if (w.messageSize !== undefined) card.style.setProperty('--stackup-goal-message-size', `${w.messageSize}px`);
    if (w.milestoneTextColor) card.style.setProperty('--stackup-goal-milestone-color', w.milestoneTextColor);
  }

  function createCartGoalMarkup(offer, elementId) {
    const wrapper = document.createElement('div');
    wrapper.className = 'stackup-cart-goal-wrapper';
    wrapper.id = elementId || 'stackup-cart-goal-bar';

    const card = document.createElement('div');
    card.className = 'stackup-cart-goal-card';

    const customSettings = getCartGoalWidgetSettings();
    const w = customSettings?.styles || offer?.widget || {};
    applyCartGoalCardStyles(card, w, customSettings?.display);

    const showWidgetTitle = customSettings?.display?.showWidgetTitle !== false;
    const rawHeadingTpl = customSettings?.content?.heading || '{widgettitle}';
    const resolvedHeading = rawHeadingTpl.replace(/\{widgettitle\}/gi, offer?.widgetTitle || 'Spend More, Save More');
    if (showWidgetTitle && resolvedHeading.trim()) {
      const headline = document.createElement('div');
      headline.className = 'stackup-cart-goal-headline';
      headline.textContent = resolvedHeading.trim();
      card.appendChild(headline);
    }

    const header = document.createElement('div');
    header.className = 'stackup-cart-goal-header';
    header.innerHTML = '<div class="stackup-cart-goal-title">Add items to unlock discount rewards!</div>';

    const trackContainer = document.createElement('div');
    trackContainer.className = 'stackup-cart-goal-track-container';
    trackContainer.innerHTML = '<div class="stackup-cart-goal-track"><div class="stackup-cart-goal-fill" style="width: 0%;"></div></div><div class="stackup-cart-goal-markers"></div>';

    card.appendChild(header);
    card.appendChild(trackContainer);
    wrapper.appendChild(card);
    return wrapper;
  }

  function ensureCartGoalInDrawer(offer) {
    if (isCartPage()) return null;

    const customSettings = getCartGoalWidgetSettings();
    if (customSettings?.display?.showInCartDrawer === false) {
      const existingDrawerWidget = document.getElementById('stackup-cart-goal-bar-drawer');
      if (existingDrawerWidget) existingDrawerWidget.style.display = 'none';
      return null;
    }

    let widget = document.getElementById('stackup-cart-goal-bar-drawer') || lastDrawerWidgetEl;

    const customSelector = (customSettings?.display?.customDrawerSelector || '').trim();
    const selectors = customSelector ? [customSelector, ...CART_DRAWER_SELECTORS] : CART_DRAWER_SELECTORS;
    let drawer = null;
    for (const sel of selectors) {
      try {
        const elem = document.querySelector(sel);
        if (elem) {
          drawer = elem;
          break;
        }
      } catch { }
    }

    if (!drawer) return null;

    const drawerInner = drawer.matches('.drawer__inner, .cart-drawer__inner, .cart-drawer__content, .cart-drawer__body')
      ? drawer
      : (drawer.querySelector('.drawer__inner, .cart-drawer__inner, .cart-drawer__content, .cart-drawer__body, .cart-drawer__dialog') || drawer);

    const drawerHeader = drawerInner.querySelector('.drawer__header, .cart-drawer__header, .drawer-header, header.drawer__header') ||
      document.querySelector('cart-drawer .drawer__header, #CartDrawer .drawer__header, .drawer__header');

    const drawerItems = drawerInner.querySelector('cart-drawer-items, cart-items-component, .cart-drawer__items, .cart__items, form[action^="/cart"], .drawer__contents') ||
      document.querySelector('cart-drawer cart-drawer-items, cart-drawer-component cart-items-component, #CartDrawer cart-drawer-items');

    if (!widget) {
      const existingInDrawer = drawer.querySelector('.stackup-cart-goal-wrapper');
      if (existingInDrawer) {
        widget = existingInDrawer;
      } else {
        widget = createCartGoalMarkup(offer, 'stackup-cart-goal-bar-drawer');
        widget.classList.add('stackup-cart-goal-in-drawer');
      }
    }
    if (checkIsAppEnabled()) {
      widget.classList.add('stackup-visible');
    }
    lastDrawerWidgetEl = widget;

    if (drawerHeader) {
      if (drawerHeader.nextElementSibling !== widget) {
        drawerHeader.after(widget);
      }
    } else if (drawerItems) {
      if (drawerItems.previousElementSibling !== widget) {
        drawerItems.before(widget);
      }
    } else if (drawerInner.firstChild !== widget) {
      drawerInner.insertBefore(widget, drawerInner.firstChild);
    }

    return widget;
  }

  function ensureAllCartGoalWidgetsInDOM(offer) {
    const oldPageWidget = document.getElementById('stackup-cart-goal-bar-page');
    if (oldPageWidget) {
      oldPageWidget.remove();
    }

    const customSettings = getCartGoalWidgetSettings();
    if (isCartPage() && customSettings?.display?.showOnCartPage === false) {
      document.querySelectorAll('.stackup-cart-goal-wrapper').forEach((w) => {
        w.style.display = 'none';
      });
      return [];
    }

    const widgets = [];

    document.querySelectorAll('.stackup-cart-goal-wrapper').forEach((w) => {
      if (w.id !== 'stackup-cart-goal-bar-page' && !widgets.includes(w)) {
        widgets.push(w);
      }
    });

    if (!isCartPage()) {
      const drawerWidget = ensureCartGoalInDrawer(offer);
      if (drawerWidget && !widgets.includes(drawerWidget)) {
        widgets.push(drawerWidget);
      }
    }

    return widgets;
  }

  async function updateCartGoalUI() {
    if (isCartGoalUpdating) return;

    const offers = getCartGoalOffers();
    if (!offers || offers.length === 0) return;

    const offer = offers[0];
    lastRenderedCartGoalOffer = offer;
    const tiers = Array.isArray(offer.tiers) ? offer.tiers : [];
    if (tiers.length === 0) return;

    const widgets = ensureAllCartGoalWidgetsInDOM(offer);
    if (!widgets || widgets.length === 0) return;

    try {
      const rootUrl = window.Shopify?.routes?.root || '/';
      let cart = null;
      setInternalFetch(true);
      try {
        const res = await fetch(`${rootUrl}cart.js`, { credentials: 'same-origin' });
        if (res.ok) {
          cart = await res.json();
          coordinator?.syncEmbedAttributeFromCart?.(cart);
        }
      } catch (fetchErr) {
        console.warn('[StackUp:CartGoal] cart.js fetch notice:', fetchErr);
      } finally {
        setInternalFetch(false);
      }

      const isSpecificProducts = offer.applyTo === 'PRODUCTS' && Array.isArray(offer.products) && offer.products.length > 0;
      const isSpecificCollections = offer.applyTo === 'COLLECTIONS' && (
        (Array.isArray(offer.collectionProductIds) && offer.collectionProductIds.length > 0) ||
        (Array.isArray(offer.collections) && offer.collections.length > 0)
      );
      const isFiltered = isSpecificProducts || isSpecificCollections;

      const eligibleProdIds = new Set();
      if (isSpecificProducts) {
        offer.products.forEach(p => {
          const pid = String(p.id || p).split('/').pop();
          if (pid) eligibleProdIds.add(pid);
        });
      }
      if (isSpecificCollections) {
        if (Array.isArray(offer.collectionProductIds)) {
          offer.collectionProductIds.forEach(pid => {
            const idStr = String(pid).split('/').pop();
            if (idStr) eligibleProdIds.add(idStr);
          });
        }
        if (Array.isArray(offer.collections)) {
          offer.collections.forEach(col => {
            const handle = String(col?.handle || '').trim();
            const cachedList = handle ? collectionLiveProductsCache[handle] : null;
            if (Array.isArray(cachedList)) {
              cachedList.forEach(prod => {
                const pid = String(prod?.id || '').split('/').pop();
                if (pid) eligibleProdIds.add(pid);
              });
            }
          });
        }
        runtimeEligibleProductIds.forEach(pid => eligibleProdIds.add(pid));
      }

      let liquidCollectionMap = {};
      try {
        const mapEl = document.getElementById('stackup-cart-collection-map');
        if (mapEl) liquidCollectionMap = JSON.parse(mapEl.textContent || '{}');
      } catch { }

      const targetColIds = new Set((offer.collections || []).map(c => String(c.id || c).split('/').pop()));
      const targetColHandles = new Set((offer.collections || []).map(c => String(c.handle || '').toLowerCase()).filter(Boolean));

      const sampleWidget = document.querySelector('.stackup-cart-goal-wrapper');
      const cartCurrencyCode = (
        cart?.currency ||
        sampleWidget?.dataset?.cartCurrencyCode ||
        window.Shopify?.currency?.active ||
        sampleWidget?.dataset?.shopCurrency ||
        ''
      ).toUpperCase();
      const rawRate = window.Shopify && window.Shopify.currency && parseFloat(window.Shopify.currency.rate);
      const currencyRate = (!rawRate || isNaN(rawRate) || rawRate <= 0) ? 1.0 : rawRate;

      function getSubunitDivisor(currencyCode) {
        if (!currencyCode) return 100;
        try {
          const digits = new Intl.NumberFormat(undefined, {
            style: 'currency',
            currency: currencyCode,
          }).resolvedOptions().maximumFractionDigits;
          return typeof digits === 'number' ? Math.pow(10, digits) : 100;
        } catch {
          return 100;
        }
      }
      const subunitDivisor = getSubunitDivisor(cartCurrencyCode);

      function formatCartGoalMoney(amount, currency) {
        const cur = (currency || cartCurrencyCode || sampleWidget?.dataset?.shopCurrency || '').toUpperCase();
        const numericAmount = Number(amount || 0);
        if (
          (!currency || cur === (window.Shopify?.currency?.active || '').toUpperCase()) &&
          window.Shopify &&
          typeof window.Shopify.formatMoney === 'function' &&
          window.Shopify.money_format
        ) {
          return window.Shopify.formatMoney(Math.round(numericAmount * subunitDivisor), window.Shopify.money_format);
        }
        try {
          if (cur) {
            return new Intl.NumberFormat('en-US', {
              style: 'currency',
              currency: cur,
              currencyDisplay: 'narrowSymbol',
            }).format(numericAmount);
          }
        } catch { }
        const sym = sampleWidget?.dataset?.cartCurrencySymbol;
        if (sym) {
          return `${sym}${numericAmount.toFixed(2)}`;
        }
        return `${numericAmount.toFixed(2)}${cur ? ` ${cur}` : ''}`;
      }

      let totalCartItemsCount = 0;
      let totalPaidSubtotalDollars = 0;
      let eligibleSubtotalDollars = 0;
      let freeGiftInCart = null;

      if (cart && Array.isArray(cart.items)) {
        for (const item of cart.items) {
          const isGift = item.properties && (item.properties._stackup_free_gift === 'true' || item.properties._stackup_free_gift === true);
          if (isGift) {
            freeGiftInCart = item;
          } else {
            const rawLineCents = item.original_line_price != null
              ? item.original_line_price
              : (item.line_price != null ? item.line_price : (item.final_line_price || 0));
            const linePrice = rawLineCents / subunitDivisor;
            totalPaidSubtotalDollars += linePrice;
            totalCartItemsCount += (item.quantity || 1);

            let itemEligible = true;
            const prodNum = String(item.product_id || '').split('/').pop();

            if (isSpecificProducts) {
              itemEligible = eligibleProdIds.has(prodNum);
            } else if (isSpecificCollections) {
              if (eligibleProdIds.has(prodNum)) {
                itemEligible = true;
              } else {
                const itemCols = liquidCollectionMap[prodNum] || [];
                itemEligible = itemCols.some(col => targetColIds.has(String(col).split('/').pop()) || targetColHandles.has(String(col).toLowerCase()));
              }
            }

            if (itemEligible) {
              eligibleSubtotalDollars += linePrice;
            }
          }
        }
      } else {
        const subtotalWidget = document.querySelector('.stackup-cart-goal-wrapper[data-cart-subtotal]');
        if (subtotalWidget && subtotalWidget.dataset.cartSubtotal) {
          totalPaidSubtotalDollars = (parseFloat(subtotalWidget.dataset.cartSubtotal) || 0) / subunitDivisor;
          eligibleSubtotalDollars = totalPaidSubtotalDollars;
          totalCartItemsCount = 1;
        } else {
          const isDesignMode = Boolean((window.Shopify && window.Shopify.designMode) || document.querySelector('[data-shopify-editor]'));
          if (isDesignMode) {
            totalPaidSubtotalDollars = 50 * currencyRate;
            eligibleSubtotalDollars = 50 * currencyRate;
            totalCartItemsCount = 1;
          }
        }
      }

      const progressSubtotal = isFiltered ? eligibleSubtotalDollars : totalPaidSubtotalDollars;

      const sortedTiers = [...tiers].sort((a, b) => (Number(a.minAmount) || 0) - (Number(b.minAmount) || 0));
      const maxTierAmount = Math.max(1, (Number(sortedTiers[sortedTiers.length - 1].minAmount) || 100) * currencyRate);

      const achievedTiers = sortedTiers.filter(t => progressSubtotal >= ((Number(t.minAmount) || 0) * currencyRate));
      const activeGiftTier = achievedTiers.slice().reverse().find(t => t.freeGift && (t.freeGift.variantId || t.freeGift.productId || t.freeGift.id));

      let currentTier = achievedTiers.length > 0 ? achievedTiers[achievedTiers.length - 1] : null;
      let nextTier = sortedTiers.find(t => progressSubtotal < ((Number(t.minAmount) || 0) * currencyRate)) || null;

      let progressPercent = 0;
      if (progressSubtotal >= maxTierAmount) {
        progressPercent = 100;
      } else {
        progressPercent = Math.min(100, Math.max(0, (progressSubtotal / maxTierAmount) * 100));
      }

      function formatCumulativeRewards(achieved) {
        if (!achieved || achieved.length === 0) return 'maximum savings';
        const parts = [];
        const discTier = achieved.slice().reverse().find(t => parseFloat(t.discountValue) > 0);
        if (discTier) {
          const val = parseFloat(discTier.discountValue);
          const isFixed = String(discTier.discountType).toUpperCase() === 'FIXED_AMOUNT';
          const displayVal = isFixed ? formatCartGoalMoney(val * currencyRate, cartCurrencyCode) : `${val}%`;
          parts.push(isFixed ? `${displayVal} off` : `${val}% off`);
        }
        if (achieved.some(t => Boolean(t.hasFreeShipping))) {
          parts.push('Free Shipping');
        }
        const giftTier = achieved.slice().reverse().find(t => t.freeGift && (t.freeGift.title || t.freeGift.variantId));
        if (giftTier) {
          parts.push(`Free ${escapeHtml(giftTier.freeGift.title || 'Gift')}`);
        }
        return parts.length > 0 ? parts.join(' + ') : 'maximum savings';
      }

      function formatTierNewReward(tier) {
        if (!tier) return 'next reward';
        const parts = [];
        const val = parseFloat(tier.discountValue) || 0;
        if (val > 0) {
          const isFixed = String(tier.discountType).toUpperCase() === 'FIXED_AMOUNT';
          const displayVal = isFixed ? formatCartGoalMoney(val * currencyRate, cartCurrencyCode) : `${val}%`;
          parts.push(isFixed ? `${displayVal} off` : `${val}% off`);
        }
        if (tier.hasFreeShipping) {
          parts.push('Free Shipping');
        }
        if (tier.freeGift && (tier.freeGift.title || tier.freeGift.variantId)) {
          parts.push(`Free ${escapeHtml(tier.freeGift.title || 'Gift')}`);
        }
        return parts.length > 0 ? parts.join(' + ') : escapeHtml(tier.label || 'next tier');
      }

      const customSettings = getCartGoalWidgetSettings();
      const contentConfig = customSettings?.content || {};
      const celebrationEmoji = (customSettings?.display?.showCelebrationEmojis !== false) ? '🎉 ' : '';

      function interpolateTemplate(tpl, vars) {
        let msg = tpl;
        if (customSettings?.display?.showCelebrationEmojis === false) {
          msg = msg.replace(/🎉\s*/g, '');
        }
        for (const [key, val] of Object.entries(vars)) {
          msg = msg.split(`{{${key}}}`).join(val);
        }
        return msg;
      }

      let motivationalHtml = '';
      if (progressPercent >= 100) {
        const unlockedRewardText = formatCumulativeRewards(achievedTiers.length > 0 ? achievedTiers : sortedTiers);
        if (contentConfig.completedMessage) {
          motivationalHtml = `<span class="stackup-goal-unlocked-text">${interpolateTemplate(contentConfig.completedMessage, {
            reward: `<strong>${unlockedRewardText}</strong>`
          })}</span>`;
        } else {
          motivationalHtml = `<span class="stackup-goal-unlocked-text">${celebrationEmoji}Congratulations!</span> <span class="stackup-goal-next-text">You unlocked <strong>${unlockedRewardText}</strong>!</span>`;
        }
      } else if (achievedTiers.length > 0 && nextTier) {
        const nextThreshold = (Number(nextTier.minAmount) || 0) * currencyRate;
        const remaining = Math.max(0, nextThreshold - progressSubtotal);
        const remainingStr = formatCartGoalMoney(remaining, cartCurrencyCode);
        const currentRewardText = formatCumulativeRewards(achievedTiers);
        const nextRewardText = formatTierNewReward(nextTier);
        if (contentConfig.progressMessage) {
          motivationalHtml = interpolateTemplate(contentConfig.progressMessage, {
            current_tier: `<strong>${currentRewardText}</strong>`,
            remaining: `<strong>${remainingStr}</strong>`,
            next_tier: `<strong>${nextRewardText}</strong>`
          });
        } else {
          motivationalHtml = `<span class="stackup-goal-unlocked-text">${celebrationEmoji}${currentRewardText} unlocked!</span> <span class="stackup-goal-next-text">Add <strong>${remainingStr}</strong> for <strong>${nextRewardText}</strong>!</span>`;
        }
      } else if (nextTier) {
        const nextThreshold = (Number(nextTier.minAmount) || 0) * currencyRate;
        const remaining = Math.max(0, nextThreshold - progressSubtotal);
        const remainingStr = formatCartGoalMoney(remaining, cartCurrencyCode);
        const nextRewardText = formatTierNewReward(nextTier);
        if (contentConfig.initialMessage) {
          motivationalHtml = `<span class="stackup-goal-next-text">${interpolateTemplate(contentConfig.initialMessage, {
            remaining: `<strong>${remainingStr}</strong>`,
            next_tier: `<strong>${nextRewardText}</strong>`
          })}</span>`;
        } else {
          motivationalHtml = `<span class="stackup-goal-next-text">Add <strong>${remainingStr}</strong>  more to unlock <strong>${nextRewardText}</strong>!</span>`;
        }
      }

      const wStyles = customSettings?.styles || offer?.widget || {};

      widgets.forEach((widget) => {
        if (totalCartItemsCount > 0) {
          widget.style.display = '';
        } else if (widget.classList.contains('stackup-cart-goal-in-drawer')) {
          widget.style.display = 'none';
        }
        const card = widget.querySelector('.stackup-cart-goal-card');
        applyCartGoalCardStyles(card, wStyles, customSettings?.display);

        let topGroup = card ? card.querySelector('.stackup-cart-goal-top') : null;
        if (card && !topGroup) {
          topGroup = document.createElement('div');
          topGroup.className = 'stackup-cart-goal-top';
          const trackEl = card.querySelector('.stackup-cart-goal-track-container');
          if (trackEl) {
            card.insertBefore(topGroup, trackEl);
          } else {
            card.appendChild(topGroup);
          }
          const existingHeader = card.querySelector(':scope > .stackup-cart-goal-header');
          if (existingHeader) topGroup.appendChild(existingHeader);
        }

        const showWidgetTitle = customSettings?.display?.showWidgetTitle !== false;
        const rawHeadingTpl = customSettings?.content?.heading || '{widgettitle}';
        const resolvedHeading = rawHeadingTpl.replace(/\{widgettitle\}/gi, offer?.widgetTitle || 'Spend More, Save More');

        let headlineRow = widget.querySelector('.stackup-cart-goal-headline-row');
        if (showWidgetTitle && resolvedHeading.trim()) {
          if (!headlineRow && topGroup) {
            headlineRow = document.createElement('div');
            headlineRow.className = 'stackup-cart-goal-headline-row';
            topGroup.insertBefore(headlineRow, topGroup.firstChild);
          }
          if (headlineRow) {
            headlineRow.style.display = 'flex';
            headlineRow.innerHTML = '';
            const hEl = document.createElement('div');
            hEl.className = 'stackup-cart-goal-headline';
            hEl.textContent = resolvedHeading;
            headlineRow.appendChild(hEl);
          }
        } else if (headlineRow) {
          headlineRow.style.display = 'none';
        }
        const legacyHeadline = widget.querySelector(':scope > .stackup-cart-goal-card > .stackup-cart-goal-headline');
        if (legacyHeadline) legacyHeadline.style.display = 'none';

        let scopeBadgeText = '';
        if (isSpecificCollections && Array.isArray(offer.collections) && offer.collections.length > 0) {
          const colTitles = offer.collections.map(c => escapeHtml(c.title || 'Collection')).join(', ');
          scopeBadgeText = `🏷️ Valid on: <strong>${colTitles}</strong> collection only`;
        } else if (isSpecificProducts && Array.isArray(offer.products) && offer.products.length > 0) {
          if (offer.products.length === 1) {
            const singleTitle = offer.products[0].title || '1 selected product';
            scopeBadgeText = `🏷️ Valid on: <strong>${escapeHtml(singleTitle)}</strong> only`;
          } else {
            scopeBadgeText = `🏷️ Valid on selected <strong>${offer.products.length} products</strong> only`;
          }
        }

        let badgeRow = card ? card.querySelector('.stackup-cart-goal-badge-row') : null;
        if (scopeBadgeText) {
          if (!badgeRow && topGroup) {
            badgeRow = document.createElement('div');
            badgeRow.className = 'stackup-cart-goal-badge-row';
            const badgeEl = document.createElement('div');
            badgeEl.className = 'stackup-cart-goal-scope-badge';
            badgeRow.appendChild(badgeEl);

            const header = topGroup.querySelector('.stackup-cart-goal-header');
            if (header) {
              topGroup.insertBefore(badgeRow, header);
            } else {
              topGroup.appendChild(badgeRow);
            }
          }
          const badgeEl = badgeRow ? badgeRow.querySelector('.stackup-cart-goal-scope-badge') : null;
          if (badgeEl) {
            badgeEl.innerHTML = scopeBadgeText;
          }
          if (badgeRow) badgeRow.style.display = 'flex';
        } else if (badgeRow) {
          badgeRow.style.display = 'none';
        }

        if (offer?.id) {
          getStackUpTracker().observeOfferView(widget, { offerId: offer.id, scope: 'session' });
        }

        const fillBar = widget.querySelector('.stackup-cart-goal-fill');
        if (fillBar) {
          fillBar.style.setProperty('width', `${progressPercent}%`, 'important');
          if (progressPercent >= 100) {
            fillBar.classList.add('is-completed');
          } else {
            fillBar.classList.remove('is-completed');
          }
        }

        const titleElem = widget.querySelector('.stackup-cart-goal-title');
        if (titleElem && motivationalHtml) {
          titleElem.innerHTML = motivationalHtml;
        }

        const markersContainer = widget.querySelector('.stackup-cart-goal-markers');
        const trackContainer = widget.querySelector('.stackup-cart-goal-track-container');
        let labelsGrid = widget.querySelector('.stackup-cart-goal-labels-grid');
        if (markersContainer && (!markersContainer.dataset.rendered || markersContainer.dataset.tierCount !== String(sortedTiers.length))) {
          markersContainer.dataset.rendered = 'true';
          markersContainer.dataset.tierCount = String(sortedTiers.length);
          markersContainer.innerHTML = '';

          if (!labelsGrid && trackContainer) {
            labelsGrid = document.createElement('div');
            labelsGrid.className = 'stackup-cart-goal-labels-grid';
            trackContainer.appendChild(labelsGrid);
          }
          if (labelsGrid) labelsGrid.innerHTML = '';

          const showIcons = customSettings?.display?.showMilestoneIcons !== false;

          sortedTiers.forEach((tier, idx) => {
            const isFirst = idx === 0;
            const isLast = idx === sortedTiers.length - 1;
            const tierThreshold = (Number(tier.minAmount) || 0) * currencyRate;
            const markerPos = Math.min(100, Math.max(0, (tierThreshold / maxTierAmount) * 100));
            const marker = document.createElement('div');
            marker.className = 'stackup-goal-marker';
            marker.style.left = markerPos + '%';
            marker.dataset.minAmount = String(tierThreshold);
            if (isFirst && markerPos <= 8) marker.dataset.isFirst = 'true';
            if (isLast && markerPos >= 92) marker.dataset.isLast = 'true';

            let icon = '🎯';
            if (tier.hasFreeShipping) icon = '🚚';
            if (tier.freeGift) icon = '🎁';
            if (tier.discountValue > 0) icon = '%';

            const markerTitle = tier.label || `${formatCartGoalMoney(tierThreshold, cartCurrencyCode)}`;
            const safeTitle = escapeHtml(markerTitle);
            const tierRewardLabel = escapeHtml(
              tier.label ||
              (tier.hasFreeShipping
                ? 'Free Shipping'
                : tier.freeGift
                  ? 'Free Gift'
                  : tier.discountValue > 0
                    ? `${tier.discountValue}% OFF`
                    : 'Reward')
            );
            const tierAmtLabel = escapeHtml(formatCartGoalMoney(tierThreshold, cartCurrencyCode));
            marker.innerHTML = `
              <div class="stackup-goal-marker-dot" title="${safeTitle}">${showIcons ? icon : ''}</div>
              <div class="stackup-goal-marker-label">
                <span class="stackup-goal-marker-name">${tierRewardLabel}</span>
                <span class="stackup-goal-marker-amt">${tierAmtLabel}</span>
              </div>
            `;
            markersContainer.appendChild(marker);

            if (labelsGrid) {
              const gridItem = document.createElement('div');
              gridItem.className = 'stackup-goal-grid-label';
              gridItem.dataset.minAmount = String(tierThreshold);
              gridItem.innerHTML = `<span class="stackup-goal-marker-name">${tierRewardLabel}</span><span class="stackup-goal-marker-amt">${tierAmtLabel}</span>`;
              labelsGrid.appendChild(gridItem);
            }
          });
        }

        if (markersContainer) {
          markersContainer.querySelectorAll('.stackup-goal-marker').forEach((m) => {
            const min = parseFloat(m.dataset.minAmount) || 0;
            if (progressSubtotal >= min) {
              m.classList.add('is-achieved');
            } else {
              m.classList.remove('is-achieved');
            }
          });
        }
        if (labelsGrid) {
          labelsGrid.querySelectorAll('.stackup-goal-grid-label').forEach((g) => {
            const min = parseFloat(g.dataset.minAmount) || 0;
            if (progressSubtotal >= min) {
              g.classList.add('is-achieved');
            } else {
              g.classList.remove('is-achieved');
            }
          });
        }

        let productsSection = card ? card.querySelector('.stackup-cart-goal-products-section') : null;
        const hasExplicitProducts = isSpecificProducts && Array.isArray(offer.products) && offer.products.length > 0;
        const hasCollectionsWithHandles =
          isSpecificCollections &&
          Array.isArray(offer.collections) &&
          offer.collections.some((c) => c && c.handle);

        if (hasExplicitProducts || hasCollectionsWithHandles) {
          if (!productsSection && card) {
            productsSection = document.createElement('div');
            productsSection.className = 'stackup-cart-goal-products-section';
            card.appendChild(productsSection);
          }
          if (productsSection) {
            const currentOfferId = `${offer.id || ''}:${hasCollectionsWithHandles ? 'col' : 'prod'}`;
            if (productsSection.dataset.renderedOfferId !== currentOfferId) {
              productsSection.dataset.renderedOfferId = currentOfferId;
              if (hasCollectionsWithHandles) {
                const hadAllCached = offer.collections.every((c) => {
                  const h = String(c?.handle || '').trim();
                  return !h || Object.prototype.hasOwnProperty.call(collectionLiveProductsCache, h);
                });
                hydrateCartGoalCollectionProducts(offer.collections).then((colProducts) => {
                  if (productsSection.dataset.renderedOfferId !== currentOfferId) return;
                  if (colProducts.length === 0) {
                    productsSection.style.display = 'none';
                    return;
                  }
                  productsSection.innerHTML = renderCartGoalProductsList(colProducts, cartCurrencyCode, currencyRate);
                  attachCartGoalProductEvents(productsSection, colProducts, offer.id || '');
                  productsSection.style.display = 'block';
                  if (!hadAllCached) {
                    queueCartGoalSync(10);
                  }
                });
              } else {
                const needsHydration = offer.products.some(
                  (p) => p && p.handle && (!p.title || !Array.isArray(p.variants) || p.variants.length === 0)
                );
                if (needsHydration) {
                  hydrateCartGoalProducts(offer.products).then((hydrated) => {
                    if (productsSection.dataset.renderedOfferId !== currentOfferId) return;
                    if (hydrated.length === 0) {
                      productsSection.style.display = 'none';
                      return;
                    }
                    productsSection.innerHTML = renderCartGoalProductsList(hydrated, cartCurrencyCode, currencyRate);
                    attachCartGoalProductEvents(productsSection, hydrated, offer.id || '');
                    productsSection.style.display = 'block';
                    if (hydrated.length === 1 && hydrated[0].title && badgeRow) {
                      const badgeEl = badgeRow.querySelector('.stackup-cart-goal-scope-badge');
                      if (badgeEl) {
                        badgeEl.innerHTML = `🏷️ Valid on: <strong>${escapeHtml(hydrated[0].title)}</strong> only`;
                      }
                    }
                  });
                } else {
                  productsSection.innerHTML = renderCartGoalProductsList(offer.products, cartCurrencyCode, currencyRate);
                  attachCartGoalProductEvents(productsSection, offer.products, offer.id || '');
                }
              }
            }
            productsSection.style.display = 'block';
          }
        } else if (productsSection) {
          productsSection.style.display = 'none';
        }
        if (isCartPage() && card && widget.id === 'stackup-cart-goal-bar') {
          lastCartPageCardHtml = card.outerHTML;
        }
      });

      async function hydrateCartGoalCollectionProducts(collections) {
        const rootUrl = window.Shopify?.routes?.root || '/';
        const seenIds = new Set();
        const combined = [];

        const perColLists = await Promise.all(
          (collections || []).map(async (col) => {
            const handle = String(col?.handle || '').trim();
            if (!handle) return [];
            if (Object.prototype.hasOwnProperty.call(collectionLiveProductsCache, handle)) {
              return collectionLiveProductsCache[handle];
            }
            try {
              const res = await fetch(`${rootUrl}collections/${encodeURIComponent(handle)}/products.json?limit=50`);
              if (!res.ok) {
                collectionLiveProductsCache[handle] = [];
                return [];
              }
              const data = await res.json();
              const mapped = (Array.isArray(data.products) ? data.products : []).map((p) => {
                const rawImg = p.images?.[0]?.src || '';
                const normalizedImg = typeof rawImg === 'string' && rawImg.startsWith('//') ? `https:${rawImg}` : rawImg;
                const variants = Array.isArray(p.variants)
                  ? p.variants.map((v) => ({
                    id: String(v.id),
                    title: v.title || 'Default Title',
                    price: parseFloat(v.price) || 0,
                    available: v.available !== false,
                  }))
                  : [];
                return {
                  id: p.id ? `gid://shopify/Product/${p.id}` : '',
                  title: p.title || 'Product',
                  handle: p.handle || '',
                  image: normalizedImg,
                  price: variants[0]?.price || 0,
                  variants,
                };
              });
              collectionLiveProductsCache[handle] = mapped;
              return mapped;
            } catch {
              return [];
            }
          })
        );

        perColLists.forEach((list) => {
          list.forEach((prod) => {
            if (!prod || !prod.id || seenIds.has(prod.id)) return;
            seenIds.add(prod.id);
            combined.push(prod);
          });
        });

        return combined;
      }

      async function hydrateCartGoalProducts(products) {
        const rootUrl = window.Shopify?.routes?.root || '/';
        const resolved = await Promise.all(
          products.map(async (p) => {
            if (!p) return null;
            if (p.title && Array.isArray(p.variants) && p.variants.length > 0) {
              return p;
            }
            const handle = String(p.handle || '').trim();
            if (!handle) {
              return p.title ? p : null;
            }
            if (Object.prototype.hasOwnProperty.call(productLiveDataCache, handle)) {
              return productLiveDataCache[handle];
            }
            try {
              const res = await fetch(`${rootUrl}products/${encodeURIComponent(handle)}.js`);
              if (!res.ok) {
                productLiveDataCache[handle] = null;
                return null;
              }
              const data = await res.json();
              const rawImg = data.featured_image || (Array.isArray(data.images) && data.images[0]) || '';
              const normalizedImg = typeof rawImg === 'string' && rawImg.startsWith('//') ? `https:${rawImg}` : rawImg;
              const hydrated = {
                id: p.id || (data.id ? `gid://shopify/Product/${data.id}` : ''),
                title: data.title || p.title || 'Product',
                handle: data.handle || handle,
                image: normalizedImg || p.image || '',
                price: (data.price || 0) / 100,
                variants: Array.isArray(data.variants)
                  ? data.variants.map((v) => ({
                    id: String(v.id),
                    title: v.title || 'Default Title',
                    price: (v.price || 0) / 100,
                    available: v.available !== false,
                  }))
                  : [],
              };
              productLiveDataCache[handle] = hydrated;
              return hydrated;
            } catch {
              return p.title ? p : null;
            }
          })
        );
        return resolved.filter(Boolean);
      }

      function renderCartGoalProductsList(products, currencyCode, currencyRate) {
        const isMulti = products.length > 3;
        let html = `
          <div class="stackup-cart-goal-products-header">
            <span class="stackup-cart-goal-products-title">Eligible Products to Unlock This Goal (${products.length})</span>
          </div>
          <div class="stackup-cart-goal-products-list ${isMulti ? 'has-scroll' : ''}">
        `;

        products.forEach((p, idx) => {
          const pId = escapeHtml(p.id || `prod-${idx}`);
          const rawTitle = p.title || 'Product';
          const title = escapeHtml(rawTitle);
          const handle = escapeHtml(p.handle || '');
          const image = escapeHtml(p.image || '');
          const variants = Array.isArray(p.variants) && p.variants.length > 0 ? p.variants : [];
          const hasMultipleVariants = variants.length > 1 && variants.some(v => v.title && v.title !== 'Default Title');
          const firstVariant = variants[0] || {};
          const isFirstAvail = firstVariant.available !== false && firstVariant.availableForSale !== false;
          const rawPrice = firstVariant.price || p.price || 0;
          const price = rawPrice * (currencyRate || 1);

          html += `
            <div class="stackup-cart-goal-product-item" data-product-id="${pId}">
              <div class="stackup-cart-goal-product-thumb">
                ${image ? `<img src="${image}" alt="${title}" loading="lazy">` : `<span class="stackup-thumb-fallback">🛍️</span>`}
              </div>
              <div class="stackup-cart-goal-product-info">
                <a href="${handle ? `/products/${handle}` : 'javascript:void(0)'}" class="stackup-cart-goal-product-name" title="${title}">${title}</a>
                <div class="stackup-cart-goal-product-subrow">
                  ${price > 0 ? `<span class="stackup-cart-goal-product-price">${formatCartGoalMoney(price, currencyCode)}</span>` : ''}
                  ${hasMultipleVariants ? `
                    <select class="stackup-cart-goal-variant-select" data-product-id="${pId}">
                      ${variants.map(v => {
            const isAvail = v.available !== false && v.availableForSale !== false;
            return `<option value="${escapeHtml(v.id)}" data-available="${isAvail}">${escapeHtml(v.title)}${!isAvail ? ' (Unavailable)' : ''}</option>`;
          }).join('')}
                    </select>
                  ` : ''}
                </div>
              </div>
              <div class="stackup-cart-goal-product-actions">
                <button type="button" class="stackup-cart-goal-btn-add" data-product-id="${pId}" data-variant-id="${escapeHtml(firstVariant.id || '')}" ${!isFirstAvail ? 'disabled style="opacity:0.6;cursor:not-allowed;"' : ''}>${isFirstAvail ? '+ Add' : 'Unavailable'}</button>
                ${handle ? `<a href="/products/${handle}" class="stackup-cart-goal-btn-view" target="_blank" rel="noopener noreferrer">View</a>` : ''}
              </div>
            </div>
          `;
        });

        html += `</div>`;
        return html;
      }

      const productVariantsCache = {};

      async function getProductVariantId(product, selectedId) {
        if (selectedId) {
          const clean = cleanVariantId(selectedId);
          if (clean && /^\d+$/.test(clean)) return clean;
        }
        if (Array.isArray(product.variants) && product.variants.length > 0) {
          const first = product.variants[0];
          const clean = cleanVariantId(first.id || first.variantId);
          if (clean && /^\d+$/.test(clean)) return clean;
        }
        if (product.variantId) {
          const clean = cleanVariantId(product.variantId);
          if (clean && /^\d+$/.test(clean)) return clean;
        }
        if (product.handle) {
          if (productVariantsCache[product.handle]) {
            return productVariantsCache[product.handle];
          }
          try {
            const rootUrl = window.Shopify?.routes?.root || '/';
            const res = await fetch(`${rootUrl}products/${product.handle}.js`);
            if (res.ok) {
              const data = await res.json();
              if (Array.isArray(data.variants) && data.variants.length > 0) {
                const firstVar = data.variants.find(v => v.available) || data.variants[0];
                const vId = String(firstVar.id);
                productVariantsCache[product.handle] = vId;
                product.variants = data.variants.map(v => ({
                  id: String(v.id),
                  title: v.title,
                  price: (v.price || 0) / 100,
                }));
                return vId;
              }
            }
          } catch (e) {
            console.warn('[StackUp:CartGoal] Product handle fetch notice:', e);
          }
        }
        return '';
      }

      function attachCartGoalProductEvents(container, products, offerId) {
        if (!container) return;
        const rootUrl = window.Shopify?.routes?.root || '/';

        container.querySelectorAll('.stackup-cart-goal-variant-select').forEach((sel) => {
          sel.addEventListener('change', (e) => {
            const pId = sel.dataset.productId;
            const addBtn = container.querySelector(`.stackup-cart-goal-btn-add[data-product-id="${pId}"]`);
            if (addBtn) {
              addBtn.dataset.variantId = e.target.value;
              const opt = sel.options[sel.selectedIndex];
              const isAvail = opt ? opt.dataset?.available !== 'false' : true;
              if (!isAvail) {
                addBtn.disabled = true;
                addBtn.textContent = 'Unavailable';
                addBtn.style.opacity = '0.6';
                addBtn.style.cursor = 'not-allowed';
              } else {
                addBtn.disabled = false;
                addBtn.textContent = '+ Add';
                addBtn.style.opacity = '1';
                addBtn.style.cursor = 'pointer';
              }
            }
          });
        });

        container.querySelectorAll('.stackup-cart-goal-btn-add').forEach((btn) => {
          btn.addEventListener('click', async (e) => {
            e.preventDefault();
            const pId = btn.dataset.productId;
            const p = products.find(prod => String(prod.id) === String(pId)) || {};
            const select = container.querySelector(`.stackup-cart-goal-variant-select[data-product-id="${pId}"]`);
            const selectedVal = select ? select.value : btn.dataset.variantId;

            btn.disabled = true;
            const origHtml = btn.innerHTML;
            btn.innerHTML = '<span class="stackup-cart-goal-spinner"></span>';

            try {
              const variantId = await getProductVariantId(p, selectedVal);
              if (!variantId) {
                if (p?.handle) window.location.href = `/products/${p.handle}`;
                return;
              }

              if (offerId) {
                getStackUpTracker().trackCartClick({ offerId, scope: 'session' });
              }

              setInternalFetch(true);
              const res = await fetch(`${rootUrl}cart/add.js`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ items: [{ id: Number(variantId), quantity: 1 }] }),
              });
              if (res.ok) {
                const addedData = await res.json();
                const cleanPid = String(pId || '').split('/').pop();
                if (cleanPid) runtimeEligibleProductIds.add(cleanPid);
                await refreshThemeCartUI(addedData);
                queueCartGoalSync(10);
              } else {
                const errJson = await res.json().catch(() => ({}));
                console.warn('[StackUp:CartGoal] Single add error:', errJson);
              }
            } catch (err) {
              console.error('Error adding cart goal item:', err);
            } finally {
              setInternalFetch(false);
              btn.innerHTML = origHtml;
              btn.disabled = false;
            }
          });
        });
      }

      async function refreshThemeCartUI(updatedCartData) {
        let updatedSuccessfully = false;

        try {
          const cartItemsElem = document.querySelector('cart-items');
          const cartDrawerElem = document.querySelector('cart-drawer, cart-drawer-component, #CartDrawer, .cart-drawer, [data-cart-drawer]');
          const drawerSectionEl = cartDrawerElem ? cartDrawerElem.closest('.shopify-section') : null;
          const dynamicDrawerSectionId = drawerSectionEl?.id ? drawerSectionEl.id.replace(/^shopify-section-/, '') : '';
          const bubbleEl = document.querySelector('#cart-icon-bubble, .cart-count-bubble, [data-cart-count], cart-icon');
          const bubbleSectionEl = bubbleEl ? bubbleEl.closest('.shopify-section') : null;
          const dynamicBubbleSectionId = bubbleSectionEl?.id ? bubbleSectionEl.id.replace(/^shopify-section-/, '') : '';

          const sectionsToFetch = new Set(['cart-icon-bubble', 'cart-live-region-text']);
          if (dynamicBubbleSectionId) sectionsToFetch.add(dynamicBubbleSectionId);

          const mainCartItems = document.getElementById('main-cart-items');
          const mainCartFooter = document.getElementById('main-cart-footer');

          if (isCartPage()) {
            if (mainCartItems) {
              sectionsToFetch.add(mainCartItems.dataset?.id || 'main-cart-items');
            } else {
              sectionsToFetch.add('main-cart-items');
            }
            if (mainCartFooter) {
              sectionsToFetch.add(mainCartFooter.dataset?.id || 'main-cart-footer');
            } else {
              sectionsToFetch.add('main-cart-footer');
            }
          }

          if (cartDrawerElem) {
            sectionsToFetch.add('cart-drawer');
            if (dynamicDrawerSectionId) {
              sectionsToFetch.add(dynamicDrawerSectionId);
            }
          }

          const sectionsQuery = Array.from(sectionsToFetch).join(',');
          setInternalFetch(true);
          let res;
          try {
            res = await fetch(`${rootUrl}cart?sections=${encodeURIComponent(sectionsQuery)}`);
          } finally {
            setInternalFetch(false);
          }
          if (res.ok) {
            const sectionsData = await res.json();
            const parser = new DOMParser();

            if (cartDrawerElem && typeof cartDrawerElem.renderContents === 'function') {
              try {
                cartDrawerElem.renderContents({
                  sections: sectionsData,
                  item_count: updatedCartData?.item_count || 1,
                });
                updatedSuccessfully = true;
              } catch (e) { }
            }

            if (!updatedSuccessfully && cartItemsElem && typeof cartItemsElem.renderContents === 'function') {
              try {
                cartItemsElem.renderContents({
                  sections: sectionsData,
                  item_count: updatedCartData?.item_count || 1,
                });
                updatedSuccessfully = true;
              } catch (e) { }
            }

            // Update cart icon bubble across Dawn, Horizon, and custom themes
            const bubbleHtml = sectionsData['cart-icon-bubble'] || (dynamicBubbleSectionId && sectionsData[dynamicBubbleSectionId]);
            if (typeof bubbleHtml === 'string') {
              const parsedBubbleDoc = parser.parseFromString(bubbleHtml, 'text/html');
              const newBubble = parsedBubbleDoc.getElementById('cart-icon-bubble') || parsedBubbleDoc.querySelector('.cart-count-bubble, cart-icon');
              const curBubble = document.getElementById('cart-icon-bubble') || document.querySelector('.cart-count-bubble, cart-icon');
              if (newBubble && curBubble) {
                curBubble.innerHTML = newBubble.innerHTML;
              }
            }

            if (!updatedSuccessfully && isCartPage() && (mainCartItems || document.querySelector('.cart-items, .cart__items'))) {
              for (const [secKey, secHtml] of Object.entries(sectionsData)) {
                if (typeof secHtml !== 'string') continue;
                const parsedDoc = parser.parseFromString(secHtml, 'text/html');

                if (secKey.includes('items') || secKey.includes('main-cart-items') || parsedDoc.querySelector('.js-contents, .cart-items, .cart__items')) {
                  const newContents = parsedDoc.querySelector('.js-contents') || parsedDoc.getElementById('main-cart-items') || parsedDoc.querySelector('.cart-items, .cart__items');
                  const currentContents = document.querySelector('#main-cart-items .js-contents') || document.getElementById('main-cart-items') || document.querySelector('.cart-items, .cart__items');
                  if (newContents && currentContents) {
                    currentContents.innerHTML = newContents.innerHTML;
                    updatedSuccessfully = true;
                  }
                }

                if (secKey.includes('footer') || secKey.includes('main-cart-footer') || parsedDoc.querySelector('#main-cart-footer, .cart__footer')) {
                  const newFooter = parsedDoc.querySelector('.js-contents') || parsedDoc.getElementById('main-cart-footer') || parsedDoc.querySelector('.cart__footer');
                  const currentFooter = document.querySelector('#main-cart-footer .js-contents') || document.getElementById('main-cart-footer') || document.querySelector('.cart__footer');
                  if (newFooter && currentFooter) {
                    currentFooter.innerHTML = newFooter.innerHTML;
                    updatedSuccessfully = true;
                  }
                }
              }
            }

            if (!updatedSuccessfully && !isCartPage() && cartDrawerElem) {
              const drawerHtml = (dynamicDrawerSectionId && sectionsData[dynamicDrawerSectionId]) || sectionsData['cart-drawer'];
              if (typeof drawerHtml === 'string') {
                const parsedDoc = parser.parseFromString(drawerHtml, 'text/html');
                const innerSelectors = [
                  'cart-items-component',
                  'cart-drawer-items',
                  '.drawer__inner',
                  '.cart-drawer__inner',
                  '.cart-drawer__content',
                  '.cart-drawer__items',
                  '#CartDrawer',
                ];
                for (const sel of innerSelectors) {
                  const newEl = parsedDoc.querySelector(sel);
                  const curEl = cartDrawerElem.matches?.(sel) ? cartDrawerElem : cartDrawerElem.querySelector(sel);
                  if (newEl && curEl) {
                    const stackupBar = curEl.querySelector('#stackup-cart-goal-bar-drawer');
                    curEl.innerHTML = newEl.innerHTML;
                    if (stackupBar && !curEl.querySelector('#stackup-cart-goal-bar-drawer')) {
                      ensureCartGoalInDrawer(lastRenderedCartGoalOffer || getCartGoalOffers()?.[0]);
                    }
                    updatedSuccessfully = true;
                    // Also refresh drawer footer/summary if separate from items
                    if (sel === 'cart-items-component' || sel === 'cart-drawer-items' || sel === '.cart-drawer__items') {
                      const newSummary = parsedDoc.querySelector('.cart-drawer__summary, .cart-drawer__footer, .drawer__footer');
                      const curSummary = cartDrawerElem.querySelector('.cart-drawer__summary, .cart-drawer__footer, .drawer__footer');
                      if (newSummary && curSummary) {
                        curSummary.innerHTML = newSummary.innerHTML;
                      }
                    }
                    break;
                  }
                }
                if (!updatedSuccessfully) {
                  const newDrawer = parsedDoc.querySelector('cart-drawer, cart-drawer-component, #CartDrawer, .cart-drawer');
                  if (newDrawer) {
                    cartDrawerElem.innerHTML = newDrawer.innerHTML;
                    updatedSuccessfully = true;
                  }
                }
              }
            }
          }
        } catch (domErr) {
          console.warn('[StackUp:CartGoal] Live section update notice:', domErr);
        }

        if (!updatedSuccessfully) {
          try {
            setInternalFetch(true);
            const pageRes = await fetch(window.location.href, { headers: { Accept: 'text/html' } });
            if (pageRes.ok) {
              const html = await pageRes.text();
              const doc = new DOMParser().parseFromString(html, 'text/html');
              const cartSelectors = isCartPage()
                ? ['cart-items-component', 'cart-items', '#main-cart-items', '.cart__items', '.cart-items', 'form[action*="/cart"]']
                : ['cart-drawer-component .cart-drawer__inner', 'cart-drawer .drawer__inner', '#CartDrawer .drawer__inner', 'cart-drawer-items', '.cart-drawer__items'];
              for (const sel of cartSelectors) {
                const curEl = document.querySelector(sel);
                const newEl = doc.querySelector(sel);
                if (curEl && newEl && !curEl.contains(document.getElementById('stackup-cart-goal-bar'))) {
                  curEl.innerHTML = newEl.innerHTML;
                  updatedSuccessfully = true;
                  break;
                }
              }
              const newBubble = doc.getElementById('cart-icon-bubble') || doc.querySelector('.cart-count-bubble, cart-icon');
              const curBubble = document.getElementById('cart-icon-bubble') || document.querySelector('.cart-count-bubble, cart-icon');
              if (newBubble && curBubble) curBubble.innerHTML = newBubble.innerHTML;
              const newColMap = doc.getElementById('stackup-cart-collection-map');
              const curColMap = document.getElementById('stackup-cart-collection-map');
              if (newColMap && curColMap) curColMap.textContent = newColMap.textContent;
            }
          } catch (e) { } finally {
            setInternalFetch(false);
          }
        }

        ['cart:refresh', 'cart:updated', 'cart:update'].forEach((evt) => {
          try {
            document.documentElement.dispatchEvent(new CustomEvent(evt, {
              bubbles: true,
              detail: { resource: updatedCartData, sourceId: 'stackup-cart-goal' },
            }));
          } catch (e) { }
        });

        if (isCartPage() && !updatedSuccessfully) {
          window.location.reload();
        }
      }

      // ======================================================================
      // SAFE FREE GIFT AUTO-ADD & AUTO-REMOVE STATE MACHINE (Cumulative)
      // ======================================================================
      const eligibleGift = activeGiftTier?.freeGift;
      const eligibleGiftVariantId = eligibleGift?.variantId ? cleanVariantId(eligibleGift.variantId) : null;

      const outdatedGiftsInCart = cart && Array.isArray(cart.items)
        ? cart.items.filter((item) => {
          const isGift = item.properties && (item.properties._stackup_free_gift === 'true' || item.properties._stackup_free_gift === true);
          if (!isGift) return false;
          if (!eligibleGiftVariantId) return true;
          const isCurrentMatch = (
            cleanVariantId(item.id) === eligibleGiftVariantId ||
            cleanVariantId(item.variant_id) === eligibleGiftVariantId
          );
          return !isCurrentMatch;
        })
        : [];

      if (outdatedGiftsInCart.length > 0 && !isCartGoalUpdating) {
        isCartGoalUpdating = true;
        setInternalFetch(true);
        try {
          for (const oldGift of outdatedGiftsInCart) {
            await fetch(`${rootUrl}cart/change.js`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                id: oldGift.key || oldGift.id,
                quantity: 0,
              }),
            });
          }
          const changeRes = await fetch(`${rootUrl}cart.js`);
          const updatedCart = changeRes.ok ? await changeRes.json() : null;
          await refreshThemeCartUI(updatedCart);
        } catch (giftRemoveErr) {
          console.warn('[StackUp:CartGoal] Could not auto-remove outdated free gift:', giftRemoveErr);
        } finally {
          setInternalFetch(false);
          setTimeout(() => { isCartGoalUpdating = false; }, 400);
        }
      } else if (eligibleGiftVariantId) {
        const matchingGiftInCart = cart && Array.isArray(cart.items)
          ? cart.items.find((item) => {
            const isVarMatch = eligibleGiftVariantId && (
              cleanVariantId(item.id) === eligibleGiftVariantId ||
              cleanVariantId(item.variant_id) === eligibleGiftVariantId
            );
            return isVarMatch;
          })
          : null;

        const isAlreadyInCart = Boolean(matchingGiftInCart);

        if (!isAlreadyInCart && !isCartGoalUpdating) {
          isCartGoalUpdating = true;
          setInternalFetch(true);
          try {
            const addRes = await fetch(`${rootUrl}cart/add.js`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                items: [
                  {
                    id: Number(eligibleGiftVariantId),
                    quantity: 1,
                    properties: {
                      _stackup_free_gift: 'true',
                      _stackup_gift_tier: currentTier?.label || activeGiftTier?.label || 'Cart Goal',
                    },
                  },
                ],
              }),
            });
            const addData = addRes.ok ? await addRes.json() : null;
            await refreshThemeCartUI(addData);
          } catch (giftAddErr) {
            console.warn('[StackUp:CartGoal] Could not auto-add free gift:', giftAddErr);
          } finally {
            setInternalFetch(false);
            setTimeout(() => { isCartGoalUpdating = false; }, 400);
          }
        }
      } else if (freeGiftInCart && !isCartGoalUpdating) {
        isCartGoalUpdating = true;
        setInternalFetch(true);
        try {
          const changeRes = await fetch(`${rootUrl}cart/change.js`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: freeGiftInCart.key || freeGiftInCart.id,
              quantity: 0,
            }),
          });
          const changeData = changeRes.ok ? await changeRes.json() : null;
          await refreshThemeCartUI(changeData);
        } catch (giftRemoveErr) {
          console.warn('[StackUp:CartGoal] Could not auto-remove unqualified free gift:', giftRemoveErr);
        } finally {
          setInternalFetch(false);
          setTimeout(() => { isCartGoalUpdating = false; }, 400);
        }
      }
    } catch (e) {
      console.warn('[StackUp:CartGoal] Error updating cart goal UI:', e);
    }
  }

  function queueCartGoalSync(delay = 150) {
    if (isCartGoalUpdating) return;
    const now = Date.now();
    const drawerMissing = !isCartPage() && !document.getElementById('stackup-cart-goal-bar-drawer');
    const waitMs = drawerMissing
      ? Math.max(20, Math.min(delay, 80))
      : Math.max(delay, now - lastCartGoalSyncTime < 250 ? 250 - (now - lastCartGoalSyncTime) : delay);
    if (cartGoalSyncTimeout) clearTimeout(cartGoalSyncTimeout);
    cartGoalSyncTimeout = setTimeout(() => {
      lastCartGoalSyncTime = Date.now();
      updateCartGoalUI();
    }, waitMs);
  }

  function initStackUpCartGoal() {
    const offers = getCartGoalOffers();
    if (offers && offers.length > 0) {
      queueCartGoalSync(10);
    } else {
      [100, 300, 700, 1500].forEach((delay) => {
        setTimeout(() => {
          const retryOffers = getCartGoalOffers();
          if (retryOffers && retryOffers.length > 0) {
            queueCartGoalSync(30);
          }
        }, delay);
      });
    }
  }

  function initStackUpCartInterceptors() {
    if (!originalFetch) return;

    // 1. Register with central StackUp sequential cart coordinator (no duplicate fetch/XHR patches)
    if (!window._stackupCartGoalCoordinatorBound) {
      window._stackupCartGoalCoordinatorBound = true;
      coordinator?.onCartChanged?.((delay) => {
        if (!isCartGoalUpdating && typeof queueCartGoalSync === 'function') {
          queueCartGoalSync(delay ?? 200);
        }
      });
    }

    // 2. Listen for custom theme cart events (bind once)
    if (!window._stackupCartGoalListenersBound) {
      window._stackupCartGoalListenersBound = true;

      ['cart:updated', 'cart:refresh', 'cart:change', 'cart:build'].forEach((eventName) => {
        window.addEventListener(eventName, () => {
          if (typeof queueCartGoalSync === 'function') queueCartGoalSync(150);
        });
        document.addEventListener(eventName, () => {
          if (typeof queueCartGoalSync === 'function') queueCartGoalSync(150);
        });
      });

      // 4. Listen to user clicking cart drawer trigger buttons or links
      document.addEventListener('click', (e) => {
        if (e.target && e.target.closest && e.target.closest('a[href*="/cart"], cart-drawer, cart-drawer-component, #CartDrawer, [aria-controls*="CartDrawer"], [data-cart-drawer-trigger], .header__icon--cart')) {
          if (typeof queueCartGoalSync === 'function') queueCartGoalSync(250);
        }
      }, true);
    }

    // 5. Watch for theme Section Rendering swaps / morphs that reset `#stackup-cart-goal-bar` or wipe `#stackup-cart-goal-bar-drawer`
    if (!window._stackupCartGoalDrawerObserverAttached && typeof MutationObserver !== 'undefined') {
      window._stackupCartGoalDrawerObserverAttached = true;
      let drawerSyncTimer = null;
      const drawerMatchSelector = 'cart-drawer, cart-drawer-component, #CartDrawer, .cart-drawer, .cart-drawer__dialog, .drawer__inner';
      const obsTarget = document.body || document.documentElement;
      if (obsTarget) {
        const obs = new MutationObserver((mutations) => {
          if (isCartPage()) {
            const cartWidget = document.getElementById('stackup-cart-goal-bar') || document.querySelector('.stackup-cart-goal-wrapper');
            if (!cartWidget || isCartGoalUpdating) return;
            const touchedOutsideOrReplaced = mutations.some((m) => {
              if (m.type !== 'childList') return false;
              const targetInsideWidget = m.target?.closest?.('.stackup-cart-goal-wrapper');
              if (!targetInsideWidget) return true;
              return m.removedNodes && m.removedNodes.length > 0;
            });
            if (!touchedOutsideOrReplaced) return;
            const markers = cartWidget.querySelector('.stackup-cart-goal-markers');
            const wasMorphedReset =
              !cartWidget.classList.contains('stackup-visible') ||
              !markers ||
              markers.dataset.rendered !== 'true' ||
              markers.children.length === 0;
            const activeOffers = getCartGoalOffers();
            const hasActiveTiers = Array.isArray(activeOffers?.[0]?.tiers) && activeOffers[0].tiers.length > 0;
            if (wasMorphedReset && hasActiveTiers && checkIsAppEnabled()) {
              if (!cartWidget.classList.contains('stackup-visible')) {
                cartWidget.classList.add('stackup-visible');
                cartWidget.style.removeProperty('display');
              }
              if (lastCartPageCardHtml) {
                const curCard = cartWidget.querySelector('.stackup-cart-goal-card');
                if (curCard) {
                  curCard.outerHTML = lastCartPageCardHtml;
                  const restoredProdSec = cartWidget.querySelector('.stackup-cart-goal-products-section');
                  if (restoredProdSec) restoredProdSec.dataset.renderedOfferId = '';
                }
              }
              if (drawerSyncTimer) clearTimeout(drawerSyncTimer);
              drawerSyncTimer = setTimeout(() => {
                if (typeof queueCartGoalSync === 'function') queueCartGoalSync(10);
              }, 10);
            }
            return;
          }
          const touchesDrawer = mutations.some((m) => {
            if (m.target?.closest?.('.stackup-cart-goal-wrapper')) return false;
            if (m.target?.closest?.(drawerMatchSelector)) return true;
            for (const n of m.addedNodes) {
              if (n.nodeType === 1 && (n.matches?.(drawerMatchSelector) || n.querySelector?.(drawerMatchSelector))) {
                return true;
              }
            }
            return false;
          });
          if (!touchesDrawer) return;
          // Synchronously re-attach cached drawer widget immediately so there is zero hide/flicker frame
          if (!document.getElementById('stackup-cart-goal-bar-drawer')) {
            const activeOffer = lastRenderedCartGoalOffer || getCartGoalOffers()?.[0];
            if (activeOffer) {
              ensureCartGoalInDrawer(activeOffer);
            }
          }
          if (isCartGoalUpdating) return;
          if (!document.getElementById('stackup-cart-goal-bar-drawer') || mutations.some((m) => m.addedNodes.length > 0)) {
            if (drawerSyncTimer) clearTimeout(drawerSyncTimer);
            drawerSyncTimer = setTimeout(() => {
              if (typeof queueCartGoalSync === 'function') queueCartGoalSync(40);
            }, 40);
          }
        });
        obs.observe(obsTarget, { childList: true, subtree: true });
      }
    }
  }

  function initCartGoalWidget() {
    const isEmbedActive = checkIsAppEnabled();
    const widgets = document.querySelectorAll('.stackup-cart-goal-wrapper');

    if (!isEmbedActive) {
      widgets.forEach((w) => {
        w.classList.remove('stackup-visible');
        w.style.setProperty('display', 'none', 'important');
      });
      return;
    }

    widgets.forEach((w) => {
      w.classList.add('stackup-visible');
      w.style.removeProperty('display');
    });

    try {
      initStackUpCartInterceptors();
    } catch (e) {
      console.warn('[StackUp:CartGoal] Cart interceptors init warning:', e);
    }
    try {
      initStackUpCartGoal();
    } catch (e) {
      console.warn('[StackUp:CartGoal] Cart Goal widget init warning:', e);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCartGoalWidget);
  } else {
    initCartGoalWidget();
  }
  window.addEventListener('load', initCartGoalWidget);
  window.addEventListener('pageshow', () => {
    isCartGoalUpdating = false;
    initCartGoalWidget();
  });

  document.addEventListener('shopify:section:load', initCartGoalWidget);
  document.addEventListener('shopify:section:select', initCartGoalWidget);
  document.addEventListener('shopify:block:select', initCartGoalWidget);
  document.addEventListener('shopify:block:deselect', initCartGoalWidget);
})();

