import { getStackUpTracker } from './lib/tracker.js';

  /**
 * StackUp Storefront Product / Flash Sale Discount Engine
 * Renders:
 *  1. Top Announcement Bar with live Countdown Timer & close button
 *  2. Product Page Sale Price (strikethrough + discounted price) & Sale Badge
 *
 * Security: All merchant-supplied strings are rendered strictly via textContent (no XSS).
 */
(function () {
  if (window.__stackupProductDiscountInit) return;
  window.__stackupProductDiscountInit = true;

  function safeParseJson(id) {
    try {
      const el = document.getElementById(id);
      if (!el || !el.textContent) return null;
      return JSON.parse(el.textContent);
    } catch {
      return null;
    }
  }

  function getCurrencyRate() {
    const rate = parseFloat(window.Shopify?.currency?.rate);
    return Number.isFinite(rate) && rate > 0 ? rate : 1;
  }

  function formatMoneyFromCents(presentmentCents) {
    const num = (Number(presentmentCents) || 0) / 100;
    try {
      const currency = window.Shopify?.currency?.active || 'USD';
      return new Intl.NumberFormat(document.documentElement.lang || 'en-US', {
        style: 'currency',
        currency,
      }).format(num);
    } catch {
      return '$' + num.toFixed(2);
    }
  }

  function normalizeOffer(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const dtRaw = String(raw.discountType || raw.dt || 'PERCENTAGE').toUpperCase();
    return {
      id: String(raw.id || raw.numericId || ''),
      numericId: String(raw.numericId || raw.id || ''),
      title: String(raw.title || raw.t || ''),
      status: raw.status ? String(raw.status) : 'ACTIVE',
      discountType: dtRaw === 'F' || dtRaw === 'FIXED' ? 'FIXED' : 'PERCENTAGE',
      discountValue: Number(raw.discountValue ?? raw.dv ?? raw.percentage ?? 0),
      maxCap: Number(raw.maxCap ?? raw.mc ?? 0) || 0,
      applyTo: String(raw.applyTo || raw.apTo || 'ALL').toUpperCase(),
      products: raw.products || [],
      collectionProductIds: raw.collectionProductIds || [],
      collectionHandles: raw.collectionHandles || [],
      excludedProductIds: raw.excludedProductIds || raw.ex || [],
      startsAt: raw.startsAt || raw.s || null,
      endsAt: raw.endsAt || raw.e || null,
      showAnnouncementBar: raw.showAnnouncementBar !== undefined ? raw.showAnnouncementBar !== false : raw.ab !== false,
      announcementText: String(raw.announcementText ?? raw.at ?? ''),
      announcementPages: String(raw.announcementPages || raw.ap || 'ALL').toUpperCase(),
      barOnly: Boolean(raw.barOnly),
    };
  }

  function isOfferCurrentlyActive(offer) {
    if (!offer || typeof offer !== 'object') return false;
    if (offer.status && String(offer.status).toUpperCase() !== 'ACTIVE') return false;
    const now = Date.now();
    if (offer.startsAt) {
      const startMs = Date.parse(offer.startsAt);
      if (Number.isFinite(startMs) && now < startMs) return false;
    }
    if (offer.endsAt) {
      const endMs = Date.parse(offer.endsAt);
      if (Number.isFinite(endMs) && now >= endMs) return false;
    }
    return true;
  }

  function normalizeNumId(id) {
    if (!id) return '';
    return String(id).split('/').pop().trim();
  }

  function doesProductMatchOffer(productId, offer) {
    const numId = normalizeNumId(productId);
    if (!numId || !offer) return false;

    const excluded = Array.isArray(offer.excludedProductIds)
      ? offer.excludedProductIds.map(normalizeNumId)
      : [];
    if (excluded.includes(numId)) return false;

    const applyTo = String(offer.applyTo || 'ALL').toUpperCase();
    if (applyTo === 'ALL') return true;
    if (applyTo === 'COLLECTIONS') {
      const colIds = Array.isArray(offer.collectionProductIds)
        ? offer.collectionProductIds.map(normalizeNumId)
        : [];
      return colIds.includes(numId);
    }
    if (applyTo === 'PRODUCTS') {
      const prodIds = Array.isArray(offer.products)
        ? offer.products.map(normalizeNumId)
        : [];
      return prodIds.includes(numId);
    }
    return false;
  }

  function doesOfferMatchCurrentPage(offer, pageCtx) {
    if (String(offer.announcementPages || 'ALL').toUpperCase() !== 'TARGET') {
      return true;
    }
    if (pageCtx?.productId && doesProductMatchOffer(pageCtx.productId, offer)) {
      return true;
    }
    if (pageCtx?.collectionHandle && Array.isArray(offer.collectionHandles)) {
      if (offer.collectionHandles.includes(pageCtx.collectionHandle)) {
        return true;
      }
    }
    return false;
  }

  function formatDiscountLabel(offer) {
    const val = Number(offer.discountValue ?? offer.percentage ?? 0);
    if (String(offer.discountType || 'PERCENTAGE').toUpperCase() === 'FIXED') {
      return formatMoneyFromCents(val * getCurrencyRate() * 100);
    }
    return `${Math.min(100, Math.max(0, val))}%`;
  }

  function injectScopedStyles() {
    if (document.getElementById('stackup-pd-styles')) return;
    const style = document.createElement('style');
    style.id = 'stackup-pd-styles';
    style.textContent = `
      .stackup-pd-bar {
        width: 100%;
        max-width: 100%;
        box-sizing: border-box;
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        position: relative;
        z-index: 9998;
        font-family: inherit;
        line-height: 1.4;
        margin: 0;
      }
      .stackup-pd-content {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        flex-wrap: wrap;
        min-width: 0;
        max-width: 100%;
        transition: opacity 0.22s ease;
      }
      .stackup-pd-content.is-fading {
        opacity: 0;
      }
      .stackup-pd-bar-text {
        font-weight: 600;
        text-align: center;
        overflow-wrap: anywhere;
      }
      .stackup-pd-nav {
        all: unset;
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        flex-shrink: 0;
        cursor: pointer;
        opacity: 0.75;
        font-size: 16px;
        line-height: 1;
        border-radius: 999px;
        user-select: none;
        color: inherit;
      }
      .stackup-pd-nav:hover,
      .stackup-pd-nav:focus-visible {
        opacity: 1;
        background: rgba(255, 255, 255, 0.14);
      }
      .stackup-pd-countdown {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 0.9em;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .stackup-pd-close {
        position: absolute;
        right: 12px;
        top: 50%;
        transform: translateY(-50%);
        background: transparent;
        border: none;
        color: inherit;
        font-size: 18px;
        line-height: 1;
        cursor: pointer;
        opacity: 0.75;
        padding: 4px 6px;
      }
      .stackup-pd-close:hover { opacity: 1; }
      .stackup-pd-price-wrap {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        margin: 6px 0;
      }
      .stackup-pd-compare-price {
        text-decoration: line-through;
        opacity: 0.65;
        font-size: 0.95em;
      }
      .stackup-pd-sale-price {
        font-weight: 700;
        font-size: 1.15em;
      }
      .stackup-pd-badge {
        display: inline-flex;
        align-items: center;
        padding: 3px 9px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.02em;
      }
    `;
    document.head.appendChild(style);
  }

  function formatCountdown(msRemaining) {
    if (msRemaining <= 0) return '00:00:00';
    const totalSec = Math.floor(msRemaining / 1000);
    const days = Math.floor(totalSec / 86400);
    const hrs = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return days > 0
      ? `${days}d ${pad(hrs)}:${pad(mins)}:${pad(secs)}`
      : `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }

  function isDismissed(offer) {
    const dismissKey = `stackup_pd_dismissed_${offer.numericId || offer.id}`;
    try {
      return sessionStorage.getItem(dismissKey) === '1';
    } catch {
      return false;
    }
  }

  function renderAnnouncementBar(offersInput, settings) {
    const barCfg = settings?.announcementBar || {};
    if (barCfg.enabled === false) return;

    const offers = (Array.isArray(offersInput) ? offersInput : [offersInput]).filter(
      (o) => o && o.showAnnouncementBar !== false && !isDismissed(o)
    );
    if (offers.length === 0) return;

    const bar = document.createElement('div');
    bar.className = 'stackup-pd-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Flash Sale Announcement');
    bar.style.backgroundColor = barCfg.bgColor || '#111827';
    bar.style.color = barCfg.textColor || '#ffffff';
    bar.style.fontSize = `${Number(barCfg.fontSize) || 13}px`;
    const padY = Number(barCfg.paddingY) || 10;
    const hasClose = barCfg.showCloseButton !== false;
    bar.style.padding = `${padY}px ${hasClose ? 44 : 16}px`;

    const content = document.createElement('div');
    content.className = 'stackup-pd-content';

    const textEl = document.createElement('span');
    textEl.className = 'stackup-pd-bar-text';
    content.appendChild(textEl);

    let timerEl = null;
    if (barCfg.showCountdown !== false) {
      timerEl = document.createElement('span');
      timerEl.className = 'stackup-pd-countdown';
      timerEl.style.backgroundColor = barCfg.accentColor || '#f59e0b';
      timerEl.style.color = barCfg.accentTextColor || '#111827';
      timerEl.style.display = 'none';
      content.appendChild(timerEl);
    }

    let currentIdx = 0;
    let timerInterval = null;
    let rotateInterval = null;
    let fadeTimeout = null;
    let isPaused = false;

    function applyOffer(offer) {
      if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
      }
      const discountLabel = formatDiscountLabel(offer);
      const rawMsg = offer.announcementText || 'Flash Sale: Save {discount} today!';
      textEl.textContent = rawMsg.replace(/\{discount\}/gi, discountLabel);

      if (timerEl) {
        const endMs = offer.endsAt ? Date.parse(offer.endsAt) : NaN;
        if (Number.isFinite(endMs) && endMs > Date.now()) {
          timerEl.style.display = 'inline-flex';
          timerEl.textContent = `Ends in ${formatCountdown(endMs - Date.now())}`;
          timerInterval = setInterval(() => {
            const remaining = endMs - Date.now();
            if (remaining <= 0) {
              clearInterval(timerInterval);
              timerInterval = null;
              timerEl.style.display = 'none';
              return;
            }
            timerEl.textContent = `Ends in ${formatCountdown(remaining)}`;
          }, 1000);
        } else {
          timerEl.style.display = 'none';
        }
      }

      const barOfferId = offer?.numericId || offer?.id;
      if (barOfferId && bar.isConnected) {
        getStackUpTracker().observeOfferView(bar, barOfferId);
      }
    }

    function showSlide(nextIdx, animate) {
      currentIdx = ((nextIdx % offers.length) + offers.length) % offers.length;
      if (!animate) {
        applyOffer(offers[currentIdx]);
        return;
      }
      if (fadeTimeout) clearTimeout(fadeTimeout);
      content.classList.add('is-fading');
      fadeTimeout = setTimeout(() => {
        applyOffer(offers[currentIdx]);
        content.classList.remove('is-fading');
      }, 180);
    }

    function resetRotateTimer() {
      if (rotateInterval) clearInterval(rotateInterval);
      if (offers.length <= 1) return;
      rotateInterval = setInterval(() => {
        if (!isPaused && !document.hidden) {
          showSlide(currentIdx + 1, true);
        }
      }, 4500);
    }

    if (offers.length > 1) {
      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'stackup-pd-nav';
      prevBtn.setAttribute('aria-label', 'Previous announcement');
      prevBtn.textContent = '‹';
      prevBtn.addEventListener('click', () => {
        showSlide(currentIdx - 1, true);
        resetRotateTimer();
      });
      bar.appendChild(prevBtn);
    }

    bar.appendChild(content);

    if (offers.length > 1) {
      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'stackup-pd-nav';
      nextBtn.setAttribute('aria-label', 'Next announcement');
      nextBtn.textContent = '›';
      nextBtn.addEventListener('click', () => {
        showSlide(currentIdx + 1, true);
        resetRotateTimer();
      });
      bar.appendChild(nextBtn);

      bar.addEventListener('mouseenter', () => { isPaused = true; });
      bar.addEventListener('mouseleave', () => { isPaused = false; });
      bar.addEventListener('focusin', () => { isPaused = true; });
      bar.addEventListener('focusout', () => { isPaused = false; });
    }

    if (hasClose) {
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'stackup-pd-close';
      closeBtn.setAttribute('aria-label', 'Close announcement');
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', () => {
        if (timerInterval) clearInterval(timerInterval);
        if (rotateInterval) clearInterval(rotateInterval);
        if (fadeTimeout) clearTimeout(fadeTimeout);
        bar.remove();
        for (const o of offers) {
          try {
            sessionStorage.setItem(`stackup_pd_dismissed_${o.numericId || o.id}`, '1');
          } catch {
            // Ignore sessionStorage errors
          }
        }
      });
      bar.appendChild(closeBtn);
    }

    if (document.body) {
      document.body.prepend(bar);
    }

    showSlide(0, false);
    resetRotateTimer();
  }

  function renderProductBadge(offer, pageCtx, settings) {
    const badgeCfg = settings?.productBadge || {};
    if (badgeCfg.enabled === false) return;
    if (!pageCtx?.productId || !doesProductMatchOffer(pageCtx.productId, offer)) return;

    const origCents = Number(pageCtx.productPriceCents) || 0;
    if (origCents <= 0) return;

    const rate = getCurrencyRate();
    let discountCents = 0;
    const val = Number(offer.discountValue ?? offer.percentage ?? 0);
    if (String(offer.discountType || 'PERCENTAGE').toUpperCase() === 'FIXED') {
      discountCents = val * rate * 100;
    } else {
      discountCents = origCents * (Math.min(100, Math.max(0, val)) / 100);
    }
    const maxCap = Number(offer.maxCap || 0);
    if (maxCap > 0) {
      discountCents = Math.min(discountCents, maxCap * rate * 100);
    }
    const saleCents = Math.max(0, origCents - discountCents);

    const priceTarget =
      document.querySelector('[data-product-price]') ||
      document.querySelector('.product__info-wrapper .price') ||
      document.querySelector('.product__price') ||
      document.querySelector('.price');

    if (!priceTarget || document.querySelector('.stackup-pd-price-wrap')) return;

    const wrap = document.createElement('div');
    wrap.className = 'stackup-pd-price-wrap';

    if (badgeCfg.showStrikethrough !== false) {
      const compareEl = document.createElement('span');
      compareEl.className = 'stackup-pd-compare-price';
      compareEl.textContent = formatMoneyFromCents(origCents);
      wrap.appendChild(compareEl);
    }

    const saleEl = document.createElement('span');
    saleEl.className = 'stackup-pd-sale-price';
    saleEl.style.color = badgeCfg.salePriceColor || '#dc2626';
    saleEl.textContent = formatMoneyFromCents(saleCents);
    wrap.appendChild(saleEl);

    const badgeEl = document.createElement('span');
    badgeEl.className = 'stackup-pd-badge';
    badgeEl.style.backgroundColor = badgeCfg.badgeBg || '#dc2626';
    badgeEl.style.color = badgeCfg.badgeTextColor || '#ffffff';
    const rawBadge = badgeCfg.badgeText || 'Sale {discount}';
    badgeEl.textContent = rawBadge.replace(/\{discount\}/gi, formatDiscountLabel(offer));
    wrap.appendChild(badgeEl);

    priceTarget.insertAdjacentElement('afterend', wrap);
    const pdOfferId = offer.numericId || offer.id;
    if (pdOfferId) {
      getStackUpTracker().observeOfferView(wrap, pdOfferId);
    }
  }

  function attachProductDiscountCartHook(offer) {
    const pdOfferId = offer?.numericId || offer?.id;
    if (!pdOfferId || window.__stackupPdCartHooked) return;
    window.__stackupPdCartHooked = true;

    const triggerClick = () => {
      getStackUpTracker().trackCartClick(pdOfferId);
    };

    document.addEventListener('submit', (e) => {
      const form = e.target;
      if (form && form.action && form.action.includes('/cart/add')) {
        triggerClick();
      }
    });

    if (typeof window.fetch === 'function') {
      const origFetch = window.fetch;
      window.fetch = function (input) {
        try {
          const url = typeof input === 'string' ? input : input?.url || '';
          if (
            url &&
            (url.includes('/cart/add.js') || url.includes('/cart/add.json') || url.endsWith('/cart/add') || url.includes('/cart/add?')) &&
            !window._stackupInternalFetch
          ) {
            triggerClick();
          }
        } catch {
          // Ignore tracking errors
        }
        return origFetch.apply(this, arguments);
      };
    }

    if (window.XMLHttpRequest) {
      const origOpen = XMLHttpRequest.prototype.open;
      const origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url) {
        this._stackupPdUrl = url;
        return origOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function () {
        try {
          const url = this._stackupPdUrl;
          if (url && typeof url === 'string' && url.includes('/cart/add') && !window._stackupInternalFetch) {
            triggerClick();
          }
        } catch {
          // Ignore tracking errors
        }
        return origSend.apply(this, arguments);
      };
    }
  }

  function init() {
    const rawShopOffers = safeParseJson('stackup-product-discount-config');
    const shopList = Array.isArray(rawShopOffers)
      ? rawShopOffers
      : Array.isArray(rawShopOffers?.offers)
        ? rawShopOffers.offers
        : [];

    const rawProdOffer = safeParseJson('stackup-pd-product-offer');
    const prodList = rawProdOffer
      ? (Array.isArray(rawProdOffer) ? rawProdOffer : [rawProdOffer]).map((item) => ({
          ...item,
          apTo: 'ALL',
        }))
      : [];

    const combined = [...prodList, ...shopList]
      .map(normalizeOffer)
      .filter(isOfferCurrentlyActive);

    if (combined.length === 0) return;

    const settings = safeParseJson('stackup-product-discount-widget-settings') || {};
    const pageCtx = safeParseJson('stackup-pd-page-context') || {};

    injectScopedStyles();

    const seenBarIds = new Set();
    const barOffers = [];
    for (const o of combined) {
      if (o.showAnnouncementBar === false || !doesOfferMatchCurrentPage(o, pageCtx)) continue;
      const key = String(o.numericId || o.id || o.announcementText);
      if (seenBarIds.has(key)) continue;
      seenBarIds.add(key);
      barOffers.push(o);
    }
    if (barOffers.length > 0) {
      renderAnnouncementBar(barOffers, settings);
    }

    if (pageCtx?.productId) {
      const matchingOffer = combined.find(
        (o) => !o.barOnly && doesProductMatchOffer(pageCtx.productId, o)
      );
      if (matchingOffer) {
        renderProductBadge(matchingOffer, pageCtx, settings);
        attachProductDiscountCartHook(matchingOffer);
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
