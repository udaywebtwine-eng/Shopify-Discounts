import { getStackUpTracker } from './lib/tracker.js';
import { getStackUpCoordinator } from './lib/cartCoordinator.js';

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
      products: raw.products || raw.pids || [],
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
      .stackup-pd-card-wrap {
        margin: 4px 0 0;
        font-size: 0.92em;
        gap: 6px;
      }
      .stackup-pd-card-wrap .stackup-pd-sale-price {
        font-size: 1.05em;
      }
      .stackup-pd-card-wrap .stackup-pd-badge {
        font-size: 11px;
        padding: 2px 8px;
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

  function isExcludedContainer(el) {
    if (
      el.closest(
        'cart-drawer, cart-drawer-component, .cart-drawer, #cart-drawer, #CartDrawer, [id*="cart-drawer"], [id*="CartDrawer"], cart-items, cart-items-component, .cart-items, .cart__items, #main-cart-items, .cart-item, [data-cart-item], form[action="/cart"], form[action^="/cart?"], .stackup-cart-goal-wrapper, .stackup-cart-goal-card'
      )
    ) {
      return true;
    }
    if (
      el.closest(
        'predictive-search, predictive-search-component, .predictive-search, search-modal, [id*="search-modal"], [id*="predictive-search"], [role="dialog"], dialog'
      )
    ) {
      return Boolean(el.closest('[hidden], template'));
    }
    return Boolean(
      el.closest(
        'header, nav, footer, [hidden], template'
      )
    );
  }

  function isInsideProductCard(el) {
    return Boolean(
      el.closest(
        'product-card, .product-card, .card-wrapper, .card__content, predictive-search, .predictive-search, search-modal, [role="dialog"]'
      )
    );
  }

  function isElementVisible(el) {
    if (!el || isExcludedContainer(el)) return false;
    const style = window.getComputedStyle ? window.getComputedStyle(el) : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) {
      return false;
    }
    if (style && style.display === 'contents') {
      return Boolean(el.textContent && el.textContent.trim().length > 0);
    }
    return el.getClientRects().length > 0;
  }

  function findProductPriceTarget() {
    const scopeSelectors = [
      '[id^="MainProduct-"]',
      '.product-information',
      '.product-details',
      '.product__info-wrapper',
      '.product__info-container',
      '.product-single__meta',
      '.Product__Info',
      'main',
    ];
    const priceSelectors = [
      'product-price [ref="priceContainer"]',
      'product-price',
      '[data-product-price]',
      '[data-testid="product-price"]',
      '.product__info-wrapper .price',
      '.product__price',
      '.product-price',
      '.price-list',
      '.ProductMeta__PriceList',
      '.product-single__price',
      '.product-info__price',
      '.price__container',
      '.price',
    ];

    const roots = [];
    for (const scopeSel of scopeSelectors) {
      const scopeEl = document.querySelector(scopeSel);
      if (scopeEl && !isExcludedContainer(scopeEl)) {
        roots.push(scopeEl);
      }
    }
    roots.push(document);

    for (const root of roots) {
      for (const priceSel of priceSelectors) {
        const candidates = root.querySelectorAll(priceSel);
        for (const el of candidates) {
          if (isElementVisible(el) && !isInsideProductCard(el)) {
            return el;
          }
        }
      }
    }
    return null;
  }

  function buildBadgeElement(offer, origCents, badgeCfg, extraClass) {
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

    const wrap = document.createElement('div');
    wrap.className = extraClass ? `stackup-pd-price-wrap ${extraClass}` : 'stackup-pd-price-wrap';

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

    return wrap;
  }

  function computeDiscountCentsForOffer(offer, origCents) {
    const rate = getCurrencyRate();
    const val = Number(offer.discountValue ?? offer.percentage ?? 0);
    if (!Number.isFinite(val) || val <= 0 || origCents <= 0) return 0;
    let discountCents =
      String(offer.discountType || 'PERCENTAGE').toUpperCase() === 'FIXED'
        ? val * rate * 100
        : origCents * (Math.min(100, Math.max(0, val)) / 100);
    const maxCap = Number(offer.maxCap || 0);
    if (maxCap > 0) {
      discountCents = Math.min(discountCents, maxCap * rate * 100);
    }
    return Math.min(origCents, discountCents);
  }

  function findBestOfferForProduct(productId, extraMeta, globalOffers, origCents) {
    const allCandidates = [...(globalOffers || [])];
    let parsedMeta = extraMeta;
    if (typeof parsedMeta === 'string') {
      try {
        parsedMeta = JSON.parse(parsedMeta);
      } catch {
        parsedMeta = null;
      }
    }
    if (parsedMeta) {
      const metaList = Array.isArray(parsedMeta) ? parsedMeta : [parsedMeta];
      for (const m of metaList) {
        const norm = normalizeOffer({ ...m, applyTo: 'ALL' });
        if (isOfferCurrentlyActive(norm)) {
          allCandidates.push(norm);
        }
      }
    }

    let bestOffer = null;
    let bestDiscount = 0;
    for (const offer of allCandidates) {
      if (offer.barOnly) continue;
      if (!doesProductMatchOffer(productId, offer)) continue;
      const d = computeDiscountCentsForOffer(offer, origCents);
      if (d > bestDiscount) {
        bestDiscount = d;
        bestOffer = offer;
      }
    }
    return bestOffer;
  }

  function renderProductBadge(offer, pageCtx, settings) {
    const badgeCfg = settings?.productBadge || {};
    if (badgeCfg.enabled === false) return;
    if (!pageCtx?.productId || !doesProductMatchOffer(pageCtx.productId, offer)) return;

    const origCents = Number(pageCtx.productPriceCents) || 0;
    if (origCents <= 0) return;

    const priceTarget = findProductPriceTarget();
    if (!priceTarget) return;

    const existing = document.querySelector('.stackup-pd-price-wrap:not(.stackup-pd-card-wrap)');
    if (existing && isElementVisible(existing)) return;
    if (existing) existing.remove();
    if (priceTarget.nextElementSibling?.classList?.contains('stackup-pd-price-wrap')) {
      priceTarget.nextElementSibling.remove();
    }

    const wrap = buildBadgeElement(offer, origCents, badgeCfg, '');
    priceTarget.insertAdjacentElement('afterend', wrap);
    const pdOfferId = offer.numericId || offer.id;
    if (pdOfferId) {
      getStackUpTracker().observeOfferView(wrap, pdOfferId);
    }
  }

  function extractProductHandleFromHref(href) {
    if (!href || typeof href !== 'string') return '';
    const match = href.match(/\/products\/([^/?#]+)/i);
    return match ? decodeURIComponent(match[1]).toLowerCase() : '';
  }

  const productJsCache = new Map();
  const productJsInFlight = new Map();

  async function resolveProductCatalogEntry(handle, catalogMap) {
    if (!handle) return null;
    if (catalogMap && catalogMap[handle]) {
      return catalogMap[handle];
    }
    if (productJsCache.has(handle)) {
      return productJsCache.get(handle);
    }
    if (productJsInFlight.has(handle)) {
      return productJsInFlight.get(handle);
    }
    const promise = (async () => {
      try {
        const rootUrl = window.Shopify?.routes?.root || '/';
        const res = await fetch(`${rootUrl}products/${encodeURIComponent(handle)}.js`, {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          if (res.status === 404) {
            productJsCache.set(handle, null);
          }
          return null;
        }
        const data = await res.json();
        const entry = data && data.id ? { id: data.id, price: Number(data.price) || 0, meta: null } : null;
        productJsCache.set(handle, entry);
        return entry;
      } catch {
        return null;
      } finally {
        productJsInFlight.delete(handle);
      }
    })();
    productJsInFlight.set(handle, promise);
    return promise;
  }

  function findCardPriceElement(card) {
    const selectors = [
      'product-price [ref="priceContainer"]',
      'product-price',
      '[ref="priceContainer"]',
      '[data-product-price]',
      '.price-list',
      '.price',
      '.product-price',
      '.product-card__price',
      '.card__price',
      '.price-item--regular',
      '[class*="price"]',
      '.money',
    ];
    for (const sel of selectors) {
      const els = card.querySelectorAll(sel);
      for (const el of els) {
        if (isElementVisible(el) && el.textContent && el.textContent.trim().length > 0) {
          return (
            el.closest('product-price, [ref="priceContainer"], .price, .price-list, .product-price, .product-card__price') ||
            el
          );
        }
      }
    }
    return null;
  }

  function applyInlineCardDiscount(priceContainer, origPriceEl, offer, origCents, badgeCfg) {
    if (!priceContainer || priceContainer.querySelector('.stackup-pd-card-wrap')) return;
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

    if (origPriceEl && badgeCfg.showStrikethrough !== false) {
      origPriceEl.style.textDecoration = 'line-through';
      origPriceEl.style.opacity = '0.65';
      origPriceEl.style.marginInlineEnd = '8px';
    }

    const wrap = document.createElement('span');
    wrap.className = 'stackup-pd-price-wrap stackup-pd-card-wrap';
    wrap.style.display = 'inline-flex';
    wrap.style.alignItems = 'center';
    wrap.style.gap = '6px';
    wrap.style.flexWrap = 'wrap';
    wrap.style.margin = '0';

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

    if (origPriceEl && origPriceEl.parentElement === priceContainer) {
      origPriceEl.insertAdjacentElement('afterend', wrap);
    } else {
      priceContainer.appendChild(wrap);
    }
  }

  function findEnclosingCardHandle(el) {
    let curr = el.parentElement;
    for (let depth = 0; depth < 7 && curr && curr !== document.body && curr !== document.documentElement; depth++) {
      const tag = curr.tagName;
      if (tag === 'MAIN' || tag === 'BODY' || tag === 'SECTION') break;
      const links = curr.querySelectorAll('a[href*="/products/"]');
      const handles = new Set();
      for (const a of links) {
        const h = extractProductHandleFromHref(a.getAttribute('href') || '');
        if (h) handles.add(h);
        if (handles.size > 1) break;
      }
      if (handles.size === 1) {
        return { card: curr, handle: Array.from(handles)[0] };
      }
      if (handles.size > 1) break;
      curr = curr.parentElement;
    }
    return null;
  }

  function findProductCardContainer(link, handle) {
    let curr = link.parentElement;
    let bestContainer = link;
    for (let depth = 0; depth < 7 && curr && curr !== document.body && curr !== document.documentElement; depth++) {
      const tag = curr.tagName;
      if (tag === 'MAIN' || tag === 'BODY' || tag === 'SECTION') break;
      const links = curr.querySelectorAll('a[href*="/products/"]');
      const handles = new Set();
      for (const a of links) {
        const h = extractProductHandleFromHref(a.getAttribute('href') || '');
        if (h) handles.add(h);
        if (handles.size > 1) break;
      }
      if (handles.size > 1 || !handles.has(handle)) break;
      bestContainer = curr;
      curr = curr.parentElement;
    }
    return bestContainer === link ? null : bestContainer;
  }

  async function renderProductCardBadges(globalOffers, settings, catalogMap, catalogById) {
    const badgeCfg = settings?.productBadge || {};
    if (badgeCfg.enabled === false) return;

    const handledCards = new Set();

    async function resolveEntry(handle, productId) {
      if (productId && catalogById?.[String(productId)]) {
        return catalogById[String(productId)];
      }
      if (handle && catalogMap?.[handle]) {
        return catalogMap[handle];
      }
      if (handle && productJsCache.has(handle)) {
        return productJsCache.get(handle);
      }
      if (handle && globalOffers.some((o) => !o.barOnly)) {
        return resolveProductCatalogEntry(handle, catalogMap);
      }
      return null;
    }

    function isMainProductDetailElement(el) {
      if (!pageCtx?.productId) return false;
      if (el.closest('product-card, .product-card, .card-wrapper')) return false;
      return Boolean(
        el.closest(
          '[id^="MainProduct-"], .product__info-wrapper, .product__info-container, .product-information, .product-details, .product-single__meta, .Product__Info'
        )
      );
    }

    const pageCtx = safeParseJson('stackup-pd-page-context') || {};
    const productPriceTags = document.querySelectorAll('product-price');
    const links = document.querySelectorAll('a[href*="/products/"]');

    if (globalOffers.some((o) => !o.barOnly)) {
      const pendingHandles = new Set();
      for (const pp of productPriceTags) {
        if (isExcludedContainer(pp) || isMainProductDetailElement(pp)) continue;
        if (pp.querySelector('.stackup-pd-price-wrap') || pp.nextElementSibling?.classList?.contains('stackup-pd-price-wrap')) continue;
        const directProdId = pp.dataset?.productId ? String(pp.dataset.productId).trim() : '';
        if (directProdId && catalogById?.[directProdId]) continue;
        const found = findEnclosingCardHandle(pp);
        const h = found?.handle || '';
        if (h && !catalogMap?.[h] && !productJsCache.has(h)) pendingHandles.add(h);
      }
      for (const link of links) {
        if (isExcludedContainer(link) || isMainProductDetailElement(link)) continue;
        const h = extractProductHandleFromHref(link.getAttribute('href') || '');
        if (h && !catalogMap?.[h] && !productJsCache.has(h)) pendingHandles.add(h);
      }
      const toFetch = Array.from(pendingHandles);
      for (let i = 0; i < toFetch.length; i += 4) {
        await Promise.all(toFetch.slice(i, i + 4).map((h) => resolveProductCatalogEntry(h, catalogMap)));
        if (i + 4 < toFetch.length) {
          await new Promise((r) => setTimeout(r, 100));
        }
      }
    }

    // Pass 1: Direct `<product-price>` tags (Horizon / Atelier — often has data-product-id & div[ref="priceContainer"])
    for (const pp of productPriceTags) {
      if (isExcludedContainer(pp)) continue;
      if (isMainProductDetailElement(pp)) continue;
      if (pp.querySelector('.stackup-pd-price-wrap') || pp.nextElementSibling?.classList?.contains('stackup-pd-price-wrap')) continue;

      const directProdId = pp.dataset?.productId ? String(pp.dataset.productId).trim() : '';
      const found = findEnclosingCardHandle(pp);
      const card = found?.card || pp.closest('product-card, li, article') || pp.parentElement;
      if (card) handledCards.add(card);

      const entry = await resolveEntry(found?.handle || '', directProdId);
      if (!entry || !entry.id || Number(entry.price) <= 0) continue;

      const bestOffer = findBestOfferForProduct(entry.id, entry.meta, globalOffers, Number(entry.price));
      if (!bestOffer) continue;

      const priceContainer = pp.querySelector('[ref="priceContainer"]') || pp;
      if (priceContainer.querySelector('.stackup-pd-price-wrap')) continue;
      const origPriceEl = priceContainer.querySelector('.price, .price-item--regular, span:not(.visually-hidden)');
      applyInlineCardDiscount(priceContainer, origPriceEl, bestOffer, Number(entry.price), badgeCfg);
    }

    // Pass 2: Universal link-to-card fallback (Dawn, Impulse, Prestige, custom themes without `<product-price>`)
    for (const link of links) {
      if (isExcludedContainer(link)) continue;
      if (isMainProductDetailElement(link)) continue;

      const handle = extractProductHandleFromHref(link.getAttribute('href') || '');
      if (!handle) continue;

      const card = findProductCardContainer(link, handle);
      if (!card || handledCards.has(card)) continue;
      if (card.querySelector('.stackup-pd-price-wrap')) {
        handledCards.add(card);
        continue;
      }

      const entry = await resolveEntry(handle, '');
      if (!entry || !entry.id || Number(entry.price) <= 0) {
        handledCards.add(card);
        continue;
      }

      const priceEl = findCardPriceElement(card);
      if (!priceEl) continue;
      if (priceEl.nextElementSibling?.classList?.contains('stackup-pd-price-wrap')) {
        handledCards.add(card);
        continue;
      }

      const bestOffer = findBestOfferForProduct(entry.id, entry.meta, globalOffers, Number(entry.price));
      if (!bestOffer) continue;
      handledCards.add(card);

      const wrap = buildBadgeElement(bestOffer, Number(entry.price), badgeCfg, 'stackup-pd-card-wrap');
      priceEl.insertAdjacentElement('afterend', wrap);
    }
  }

  function attachProductDiscountCartHook(offer) {
    const pdOfferId = offer?.numericId || offer?.id;
    if (!pdOfferId || window.__stackupPdCartHooked) return;
    window.__stackupPdCartHooked = true;

    const triggerClick = () => {
      getStackUpTracker().trackCartClick(pdOfferId);
    };

    const coordinator = getStackUpCoordinator();
    coordinator?.onCartChanged?.(triggerClick);

    document.addEventListener('submit', (e) => {
      const form = e.target;
      if (form && form.action && form.action.includes('/cart/add')) {
        triggerClick();
      }
    });
  }

  function init() {
    const pageCtx = safeParseJson('stackup-pd-page-context') || {};
    const rawShopOffers = safeParseJson('stackup-product-discount-config');
    const shopList = Array.isArray(rawShopOffers)
      ? rawShopOffers
      : Array.isArray(rawShopOffers?.offers)
        ? rawShopOffers.offers
        : [];

    const rawProdOffer = safeParseJson('stackup-pd-product-offer');
    const prodList = rawProdOffer && pageCtx?.productId
      ? (Array.isArray(rawProdOffer) ? rawProdOffer : [rawProdOffer]).map((item) => ({
        ...item,
        apTo: 'PRODUCTS',
        products: [String(pageCtx.productId)],
      }))
      : [];

    const combined = [...prodList, ...shopList]
      .map(normalizeOffer)
      .filter(isOfferCurrentlyActive);

    const rawCatalog = safeParseJson('stackup-pd-catalog-map') || {};
    const catalogMap = {};
    const catalogById = {};
    let hasCatalogOffers = false;
    if (rawCatalog && typeof rawCatalog === 'object') {
      for (const [k, v] of Object.entries(rawCatalog)) {
        catalogMap[String(k).toLowerCase()] = v;
        if (v && v.id) catalogById[String(v.id)] = v;
        if (v && v.meta) hasCatalogOffers = true;
      }
    }

    if (combined.length === 0 && !hasCatalogOffers) return;

    const settings = safeParseJson('stackup-product-discount-widget-settings') || {};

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

        const reRenderBadge = () => renderProductBadge(matchingOffer, pageCtx, settings);
        document.addEventListener('variant:change', reRenderBadge);
        document.addEventListener('shopify:section:load', reRenderBadge);
        window.addEventListener('load', reRenderBadge);
      }
    }

    // Render discounted prices + sale pills on Collection / Search / Related product cards
    let isRunningCards = false;
    let rerunCardsPending = false;
    const runCards = async () => {
      if (isRunningCards) {
        rerunCardsPending = true;
        return;
      }
      isRunningCards = true;
      try {
        await renderProductCardBadges(combined, settings, catalogMap, catalogById);
      } finally {
        isRunningCards = false;
        if (rerunCardsPending) {
          rerunCardsPending = false;
          setTimeout(runCards, 50);
        }
      }
    };
    runCards();
    document.addEventListener('shopify:section:load', runCards);
    window.addEventListener('load', runCards);

    if (typeof MutationObserver !== 'undefined') {
      let cardTimer = null;
      const obsTarget = document.body || document.documentElement;
      if (obsTarget) {
        const obs = new MutationObserver((mutations) => {
          const hasRelevantChange = mutations.some((m) => {
            if (m.type === 'attributes') {
              return Boolean(
                m.target?.closest?.(
                  'predictive-search, predictive-search-component, .predictive-search, search-modal, [id*="search-modal"], [id*="predictive-search"], [role="dialog"], dialog'
                )
              );
            }
            const hasDomChange = m.addedNodes.length > 0 || m.removedNodes.length > 0;
            return hasDomChange && !m.target?.closest?.('.stackup-pd-price-wrap');
          });
          if (!hasRelevantChange) return;
          if (cardTimer) clearTimeout(cardTimer);
          cardTimer = setTimeout(runCards, 80);
        });
        obs.observe(obsTarget, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['hidden', 'open', 'aria-hidden'],
        });
      }
    }

    document.addEventListener('input', (e) => {
      if (e.target && e.target.matches('input[type="search"], input[name="q"]')) {
        setTimeout(runCards, 150);
        setTimeout(runCards, 450);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
