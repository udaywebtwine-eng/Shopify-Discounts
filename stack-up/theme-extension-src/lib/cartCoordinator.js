import {
  cleanVariantId,
  checkIsAppEnabled,
  extractVariantIdFromFetch,
  extractSectionsFromFetch,
} from './helpers.js';

/**
 * StackUp Unified Storefront Coordinator & Sequential Cart Hook
 *
 * Stored as a single global singleton on `window.__stackupCoordinator` so all
 * independently bundled theme assets (stack-up.js, paired.js, selected.js,
 * volume.js, bogo.js, mix-match.js, cart-goal.js, product-discount.js) share:
 *
 * 1. Deterministic Top-to-Bottom Button Ownership:
 *    - 1st active widget on a product page owns Shopify's native ATC button (`data-show-atc="false"`).
 *    - 2nd+ active widgets on the same product page display our Custom App Button (`data-show-atc="true"`).
 *    - Automatically hides `.shopify-payment-button` on native-bundled product forms so express wallet iframes
 *      (Shop Pay, Apple Pay, Google Pay) cannot bypass `_stackup_bundle` proof.
 *
 * 2. One Global Sequential `/cart/add` & `/cart/update` Interceptor:
 *    - Replaces 7 separate fetch/XHR overrides with 1 coordinated wrapper.
 *    - Serializes cart mutations in a queue with 429 retry to prevent race conditions.
 *    - Attaches `_stackup_bundle` on bundle adds and `_stackup_embed_active: "true"` sequentially.
 */

const SINGLETON_KEY = '__stackupCoordinator';

function createStackUpCoordinator() {
  const originalFetch =
    typeof window !== 'undefined' && typeof window.fetch === 'function'
      ? window.fetch.bind(window)
      : null;

  const widgets = new Map(); // HTMLElement -> registration
  const cartListeners = new Set(); // Function[]
  let nativeOwner = null;
  let internalFetchDepth = 0;
  let embedAttributeSynced = false;
  let reconcileTimer = null;
  let interceptorsInstalled = false;
  let cartQueue = Promise.resolve();

  function setInternalFetch(active) {
    if (active) {
      internalFetchDepth += 1;
    } else {
      internalFetchDepth = Math.max(0, internalFetchDepth - 1);
    }
    window._stackupInternalFetch = internalFetchDepth > 0;
  }

  function isInternalFetch() {
    return internalFetchDepth > 0 || Boolean(window._stackupInternalFetch);
  }

  function getRootUrl() {
    return (typeof window !== 'undefined' && window.Shopify?.routes?.root) || '/';
  }

  function enqueueCartTask(fn) {
    const run = cartQueue.then(() => fn());
    cartQueue = run.catch(() => {});
    return run;
  }

  async function fetchWithRetry(url, init, retries = 2, delayMs = 300) {
    if (!originalFetch) {
      throw new Error('Fetch API unavailable');
    }
    const res = await originalFetch(url, init);
    if (res.status === 429 && retries > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return fetchWithRetry(url, init, retries - 1, delayMs * 2);
    }
    return res;
  }

  function isCartAddUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return (
      url.includes('/cart/add.js') ||
      url.includes('/cart/add.json') ||
      url.endsWith('/cart/add') ||
      url.includes('/cart/add?')
    );
  }

  function isCartClearUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return (
      url.includes('/cart/clear.js') ||
      url.includes('/cart/clear.json') ||
      url.endsWith('/cart/clear') ||
      url.includes('/cart/clear?')
    );
  }

  function isCartMutateUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return (
      url.includes('/cart/add') ||
      url.includes('/cart/change') ||
      url.includes('/cart/update') ||
      url.includes('/cart/clear')
    );
  }

  function generateBundleInstanceId() {
    return `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  }

  function notifyCartChanged(delayMs = 150) {
    cartListeners.forEach((cb) => {
      try {
        cb(delayMs);
      } catch {
        // Ignore listener errors
      }
    });
  }

  function dispatchStandardCartEvents(cartData) {
    try {
      document.dispatchEvent(new CustomEvent('cart:updated', { detail: { cart: cartData }, bubbles: true }));
      document.dispatchEvent(new CustomEvent('cart:refresh', { detail: { cart: cartData }, bubbles: true }));
      document.documentElement.dispatchEvent(
        new CustomEvent('theme:cart:update', { detail: { cart: cartData }, bubbles: true })
      );
      if (window.Shopify && typeof window.Shopify.onCartUpdate === 'function') {
        window.Shopify.onCartUpdate(cartData);
      }
    } catch {
      // Ignore event dispatch errors
    }
  }

  async function ensureEmbedActiveAttribute(options = {}) {
    const force = Boolean(options.force);
    if (!checkIsAppEnabled() || !originalFetch) return false;
    if (!force && embedAttributeSynced) return true;

    return enqueueCartTask(async () => {
      if (!force && embedAttributeSynced) return true;
      const rootUrl = getRootUrl();
      setInternalFetch(true);
      try {
        const res = await fetchWithRetry(`${rootUrl}cart/update.js`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            attributes: {
              _stackup_embed_active: 'true',
            },
          }),
        });
        if (res.ok) {
          embedAttributeSynced = true;
          return true;
        }
      } catch {
        // Non-blocking fallback
      } finally {
        setInternalFetch(false);
      }
      return false;
    });
  }

  function syncEmbedAttributeFromCart(cartData) {
    if (!cartData || !checkIsAppEnabled()) return;
    if (cartData.attributes && String(cartData.attributes._stackup_embed_active) === 'true') {
      embedAttributeSynced = true;
      return;
    }
    if ((Number(cartData.item_count) || 0) > 0 || (Array.isArray(cartData.items) && cartData.items.length > 0)) {
      ensureEmbedActiveAttribute({ force: true });
    }
  }

  function findProductForms() {
    return Array.from(document.querySelectorAll('form[action*="/cart/add"]')).filter((form) => {
      if (form.closest('cart-drawer, #CartDrawer, .cart-drawer, cart-items, .cart__items')) {
        return false;
      }
      const btn = form.querySelector(
        'button[type="submit"], input[type="submit"], button[name="add"], .product-form__submit'
      );
      return Boolean(btn);
    });
  }

  function findMatchingProductForm(variantId, allowedMainVarIds) {
    const forms = findProductForms();
    if (forms.length === 0) return null;

    const cleanIncoming = cleanVariantId(variantId);
    if (cleanIncoming) {
      const exactForm = forms.find((f) => cleanVariantId(f.querySelector('[name="id"]')?.value) === cleanIncoming);
      if (exactForm) return exactForm;
    }
    if (Array.isArray(allowedMainVarIds) && allowedMainVarIds.length > 0) {
      const varForm = forms.find((f) => {
        const fid = cleanVariantId(f.querySelector('[name="id"]')?.value);
        return fid && allowedMainVarIds.includes(fid);
      });
      if (varForm) return varForm;
    }
    return forms[0];
  }

  function syncPaymentButtonVisibility(hasLiveNativeOwner, activeNativeEntry) {
    const forms = findProductForms();
    forms.forEach((f) => f.classList.remove('stackup-hide-payment-button'));

    if (!hasLiveNativeOwner || !activeNativeEntry) return;
    const isEditor = activeNativeEntry.element?.dataset?.isEditor === 'true';
    const isActiveOffer = activeNativeEntry.element?.dataset?.isActiveOffer !== 'false';
    if (isEditor || !isActiveOffer) return;

    const allowedVars = activeNativeEntry.getMainVariantIds?.() || [];
    forms.forEach((form) => {
      const formVar = cleanVariantId(form.querySelector('[name="id"]')?.value);
      if (!allowedVars.length || !formVar || allowedVars.includes(formVar)) {
        form.classList.add('stackup-hide-payment-button');
      }
    });
  }

  function reconcileButtonOwnership() {
    if (!checkIsAppEnabled()) {
      nativeOwner = null;
      syncPaymentButtonVisibility(false, null);
      return;
    }

    const activeEntries = [];
    for (const [el, entry] of widgets.entries()) {
      if (!el || !el.isConnected) {
        widgets.delete(el);
        continue;
      }
      if (typeof entry.isActiveOnPage === 'function' && !entry.isActiveOnPage()) {
        continue;
      }
      activeEntries.push(entry);
    }

    // Sort active widgets in strict top-to-bottom DOM order
    activeEntries.sort((a, b) => {
      if (a.element === b.element) return 0;
      const pos = a.element.compareDocumentPosition(b.element);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });

    const forms = findProductForms();
    const hasNativeForm = forms.length > 0;

    nativeOwner = null;
    activeEntries.forEach((entry, idx) => {
      const ownsNative = idx === 0 && hasNativeForm;
      const desiredShowAtc = ownsNative ? 'false' : 'true';
      if (entry.element.dataset.showAtc !== desiredShowAtc) {
        entry.element.dataset.showAtc = desiredShowAtc;
      }
      if (ownsNative) {
        nativeOwner = entry;
      }
      if (typeof entry.onOwnershipChange === 'function') {
        entry.onOwnershipChange(!ownsNative);
      }
    });

    syncPaymentButtonVisibility(Boolean(nativeOwner), nativeOwner);
  }

  function scheduleReconcile() {
    if (reconcileTimer) clearTimeout(reconcileTimer);
    reconcileTimer = setTimeout(() => {
      reconcileTimer = null;
      reconcileButtonOwnership();
    }, 0);
  }

  function registerWidget(entry) {
    if (!entry || !entry.element) return;
    widgets.set(entry.element, entry);
    reconcileButtonOwnership();
    scheduleReconcile();
  }

  function unregisterWidget(element) {
    if (!element) return;
    widgets.delete(element);
    scheduleReconcile();
  }

  function onCartChanged(callback) {
    if (typeof callback === 'function') {
      cartListeners.add(callback);
    }
  }

  function extractQuantityFromFetch(input, init) {
    let qty = 0;
    try {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (typeof url === 'string' && url.includes('quantity=')) {
        const parsedUrl = new URL(url, window.location.origin);
        const q = parsedUrl.searchParams.get('quantity');
        if (q) qty = parseInt(q, 10) || 0;
      }
      const body = init?.body || (input && typeof input !== 'string' ? input.body : null);
      if (body && qty <= 0) {
        if (typeof FormData !== 'undefined' && body instanceof FormData) {
          const q = body.get('quantity') || body.get('items[0][quantity]');
          if (q) qty = parseInt(q, 10) || 0;
        } else if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
          const q = body.get('quantity') || body.get('items[0][quantity]');
          if (q) qty = parseInt(q, 10) || 0;
        } else if (typeof body === 'string') {
          try {
            const parsed = JSON.parse(body);
            const q = parsed.quantity ?? parsed.items?.[0]?.quantity;
            if (q) qty = parseInt(q, 10) || 0;
          } catch {
            const match = body.match(/(?:^|&)quantity=(\d+)/);
            if (match) qty = parseInt(match[1], 10) || 0;
          }
        }
      }
    } catch {
      // Ignore parse errors
    }

    if (qty <= 0) {
      const formQtyInput = document.querySelector('form[action*="/cart/add"] [name="quantity"]');
      if (formQtyInput && formQtyInput.value) {
        const parsed = parseInt(formQtyInput.value, 10);
        if (parsed > 0) qty = parsed;
      }
    }
    return Math.max(1, qty || 1);
  }

  function extractExistingPropertiesFromBody(body) {
    const props = {};
    if (!body) return props;
    try {
      if (typeof FormData !== 'undefined' && body instanceof FormData) {
        for (const [k, v] of body.entries()) {
          const match = k.match(/^(?:items\[0\]\[properties\]|properties)\[([^\]]+)\]$/);
          if (match && match[1] !== '_stackup_bundle' && typeof v === 'string') {
            props[match[1]] = v;
          }
        }
      } else if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
        for (const [k, v] of body.entries()) {
          const match = k.match(/^(?:items\[0\]\[properties\]|properties)\[([^\]]+)\]$/);
          if (match && match[1] !== '_stackup_bundle') {
            props[match[1]] = v;
          }
        }
      } else if (typeof body === 'string') {
        try {
          const parsed = JSON.parse(body);
          const rawProps = parsed.properties || parsed.items?.[0]?.properties;
          if (rawProps && typeof rawProps === 'object') {
            Object.entries(rawProps).forEach(([k, v]) => {
              if (k !== '_stackup_bundle') props[k] = v;
            });
          }
        } catch {
          const params = new URLSearchParams(body);
          for (const [k, v] of params.entries()) {
            const match = k.match(/^(?:items\[0\]\[properties\]|properties)\[([^\]]+)\]$/);
            if (match && match[1] !== '_stackup_bundle') {
              props[match[1]] = v;
            }
          }
        }
      }
    } catch {
      // Ignore property extraction errors
    }
    return props;
  }

  function buildNormalizedSingleJsonResponse(rawRes, parsedJson) {
    try {
      let finalObj = parsedJson;
      if (parsedJson && Array.isArray(parsedJson.items) && parsedJson.items.length > 0 && !parsedJson.id) {
        finalObj = Object.assign({}, parsedJson.items[0], parsedJson);
      }
      const safeHeaders = new Headers();
      safeHeaders.set('Content-Type', 'application/json');
      return new Response(JSON.stringify(finalObj), {
        status: rawRes.status,
        statusText: rawRes.statusText,
        headers: safeHeaders,
      });
    } catch {
      return rawRes;
    }
  }

  function mutateCartAddBodyForSingleItem(body, { variantId, quantity, bundleTag }) {
    if (!body) return null;
    try {
      if (typeof FormData !== 'undefined' && body instanceof FormData) {
        const cloned = new FormData();
        for (const [k, v] of body.entries()) {
          if (k === 'properties[_stackup_bundle]' || k === 'items[0][properties][_stackup_bundle]') continue;
          cloned.append(k, v);
        }
        const usesItems = cloned.has('items[0][id]') || cloned.has('items[0][quantity]');
        if (variantId) cloned.set(usesItems ? 'items[0][id]' : 'id', String(variantId));
        if (quantity) cloned.set(usesItems ? 'items[0][quantity]' : 'quantity', String(quantity));
        if (bundleTag) {
          cloned.set(usesItems ? 'items[0][properties][_stackup_bundle]' : 'properties[_stackup_bundle]', bundleTag);
        }
        return cloned;
      }
      if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
        const cloned = new URLSearchParams(body);
        const usesItems = cloned.has('items[0][id]') || cloned.has('items[0][quantity]');
        if (variantId) cloned.set(usesItems ? 'items[0][id]' : 'id', String(variantId));
        if (quantity) cloned.set(usesItems ? 'items[0][quantity]' : 'quantity', String(quantity));
        if (bundleTag) {
          cloned.set(usesItems ? 'items[0][properties][_stackup_bundle]' : 'properties[_stackup_bundle]', bundleTag);
        }
        return cloned;
      }
      if (typeof body === 'string') {
        try {
          const parsed = JSON.parse(body);
          if (Array.isArray(parsed.items) && parsed.items.length > 0) {
            if (variantId) parsed.items[0].id = parseInt(String(variantId), 10) || variantId;
            if (quantity) parsed.items[0].quantity = quantity;
            if (bundleTag) {
              parsed.items[0].properties = Object.assign({}, parsed.items[0].properties, {
                _stackup_bundle: bundleTag,
              });
            }
          } else {
            if (variantId) parsed.id = parseInt(String(variantId), 10) || variantId;
            if (quantity) parsed.quantity = quantity;
            if (bundleTag) {
              parsed.properties = Object.assign({}, parsed.properties, {
                _stackup_bundle: bundleTag,
              });
            }
          }
          return JSON.stringify(parsed);
        } catch {
          const params = new URLSearchParams(body);
          const usesItems = params.has('items[0][id]') || params.has('items[0][quantity]');
          if (variantId) params.set(usesItems ? 'items[0][id]' : 'id', String(variantId));
          if (quantity) params.set(usesItems ? 'items[0][quantity]' : 'quantity', String(quantity));
          if (bundleTag) {
            params.set(usesItems ? 'items[0][properties][_stackup_bundle]' : 'properties[_stackup_bundle]', bundleTag);
          }
          return params.toString();
        }
      }
    } catch {
      // Ignore mutation errors
    }
    return null;
  }

  function syncFormHiddenBundleInput(form, bundleTag) {
    if (!form) return;
    const existing = form.querySelector('input[data-stackup-injected-prop="true"]');
    if (!bundleTag) {
      if (existing) existing.remove();
      return;
    }
    if (existing) {
      existing.value = bundleTag;
      return;
    }
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = 'properties[_stackup_bundle]';
    input.value = bundleTag;
    input.setAttribute('data-stackup-injected-prop', 'true');
    form.appendChild(input);
  }

  async function executeCartAddPayload(payload) {
    const rootUrl = getRootUrl();
    return enqueueCartTask(async () => {
      setInternalFetch(true);
      try {
        const res = await fetchWithRetry(`${rootUrl}cart/add.js`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
        });
        return res;
      } finally {
        setInternalFetch(false);
      }
    });
  }

  async function handleCustomWidgetAddToCart({ items, trackFn, onSuccess, redirectToCheckout = true }) {
    const rootUrl = getRootUrl();
    if (typeof trackFn === 'function') {
      try {
        trackFn();
      } catch {
        // Ignore tracker errors
      }
    }

    const res = await executeCartAddPayload({ items });
    const responseData = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        responseData.description || responseData.message || 'One or more items are out of stock.'
      );
    }

    await ensureEmbedActiveAttribute({ force: !embedAttributeSynced });

    try {
      setInternalFetch(true);
      const cartRes = await originalFetch(`${rootUrl}cart.js`);
      if (cartRes.ok) {
        const cartData = await cartRes.json();
        dispatchStandardCartEvents(cartData);
      }
    } catch {
      dispatchStandardCartEvents(null);
    } finally {
      setInternalFetch(false);
    }

    notifyCartChanged(50);

    if (typeof onSuccess === 'function') {
      onSuccess(responseData);
    }

    if (redirectToCheckout) {
      window.location.href = `${rootUrl}checkout`;
    }

    return responseData;
  }

  function installGlobalInterceptors() {
    if (interceptorsInstalled || !originalFetch) return;
    interceptorsInstalled = true;

    // 1. Capture-phase <form action*="/cart/add"> submit handler
    // Injects `_stackup_bundle` into `<form>` BEFORE theme AJAX scripts run `new FormData(form)`
    document.addEventListener(
      'submit',
      (e) => {
        const form = e.target;
        if (!form || !form.action || !form.action.includes('/cart/add')) return;
        if (!checkIsAppEnabled()) return;

        reconcileButtonOwnership();

        if (!nativeOwner) {
          syncFormHiddenBundleInput(form, null);
          return;
        }

        const rawVar = form.querySelector('[name="id"]')?.value || '';
        const cleanVar = cleanVariantId(rawVar);
        const qty = Math.max(1, parseInt(form.querySelector('[name="quantity"]')?.value || '1', 10) || 1);

        const action = nativeOwner.prepareNativeAdd?.({
          variantId: cleanVar,
          quantity: qty,
          source: 'form',
          form,
        });

        if (action && action.bundleTag && !action.replaceWithItemsOnly) {
          syncFormHiddenBundleInput(form, action.bundleTag);
        } else {
          syncFormHiddenBundleInput(form, null);
        }
      },
      true
    );

    // Bubble-phase fallback ONLY when theme did NOT preventDefault() (true non-AJAX full-page submit)
    document.addEventListener(
      'submit',
      (e) => {
        const form = e.target;
        if (!form || !form.action || !form.action.includes('/cart/add')) return;
        if (!checkIsAppEnabled()) return;

        setTimeout(async () => {
          if (e.defaultPrevented) return;
          e.preventDefault();

          const rawVar = form.querySelector('[name="id"]')?.value || '';
          const cleanVar = cleanVariantId(rawVar);
          const qty = Math.max(1, parseInt(form.querySelector('[name="quantity"]')?.value || '1', 10) || 1);
          const rootUrl = getRootUrl();

          const action = nativeOwner?.prepareNativeAdd?.({
            variantId: cleanVar,
            quantity: qty,
            source: 'form',
            form,
          });

          try {
            let itemsToAdd;
            if (action && Array.isArray(action.items) && action.items.length > 0) {
              action.onTrack?.();
              itemsToAdd = action.items;
            } else {
              const formData = new FormData(form);
              const existingProps = extractExistingPropertiesFromBody(formData);
              itemsToAdd = [
                {
                  id: parseInt(cleanVar, 10) || cleanVar,
                  quantity: qty,
                  ...(Object.keys(existingProps).length > 0 ? { properties: existingProps } : {}),
                },
              ];
            }

            const res = await executeCartAddPayload({ items: itemsToAdd });
            if (!res.ok) {
              form.submit();
              return;
            }
            await ensureEmbedActiveAttribute();
            action?.onSuccess?.();

            const returnTo = form.querySelector('[name="return_to"]')?.value;
            const safeReturnTo =
              returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//')
                ? returnTo
                : `${rootUrl}cart`;
            window.location.href = safeReturnTo;
          } catch {
            form.submit();
          }
        }, 0);
      },
      false
    );

    // 2. Single Global `window.fetch` Wrapper
    const baseFetch = window.fetch;
    window.fetch = async function () {
      const input = arguments[0];
      const init = arguments[1];
      const url = typeof input === 'string' ? input : input?.url || '';

      if (isInternalFetch()) {
        return baseFetch.apply(this, arguments);
      }

      if (isCartClearUrl(url)) {
        const res = await baseFetch.apply(this, arguments);
        if (res.ok) {
          embedAttributeSynced = false;
          notifyCartChanged(200);
        }
        return res;
      }

      if (!isCartAddUrl(url)) {
        const res = await baseFetch.apply(this, arguments);
        if (isCartMutateUrl(url)) {
          res
            .clone()
            .json()
            .then((data) => {
              if (url.includes('/cart/update') || url.includes('/cart/change')) {
                syncEmbedAttributeFromCart(data);
              }
              notifyCartChanged(200);
            })
            .catch(() => {
              notifyCartChanged(200);
            });
        }
        return res;
      }

      // Handle `/cart/add` cleanly
      if (!checkIsAppEnabled()) {
        return baseFetch.apply(this, arguments);
      }

      const incomingVariantId = extractVariantIdFromFetch(input, init);
      const incomingQty = extractQuantityFromFetch(input, init);
      const { sections, sectionsUrl } = extractSectionsFromFetch(input, init);

      const action = nativeOwner?.prepareNativeAdd?.({
        variantId: incomingVariantId,
        quantity: incomingQty,
        source: 'fetch',
      });

      if (action && Array.isArray(action.items) && action.items.length > 0) {
        try {
          action.onTrack?.();

          const rawBody = init?.body || (input && typeof input !== 'string' ? input.body : null);
          const existingProps = extractExistingPropertiesFromBody(rawBody);

          // If single-item mutation and NO extra lines, mutate the theme's own request directly
          // so themes reading custom form fields/sections behave 100% natively!
          if (action.items.length === 1 && !action.replaceWithItemsOnly) {
            const singleItem = action.items[0];
            const mutatedBody = mutateCartAddBodyForSingleItem(rawBody, {
              variantId: singleItem.id,
              quantity: singleItem.quantity,
              bundleTag: singleItem.properties?._stackup_bundle || action.bundleTag,
            });
            if (mutatedBody) {
              const reqInit = Object.assign({}, init || {}, { body: mutatedBody });
              const res = await enqueueCartTask(async () => {
                setInternalFetch(true);
                try {
                  return await fetchWithRetry(input, reqInit);
                } finally {
                  setInternalFetch(false);
                }
              });
              if (!res.ok) return res;

              await ensureEmbedActiveAttribute();
              action.onSuccess?.();
              try {
                const rootUrl = getRootUrl();
                setInternalFetch(true);
                const cartRes = await originalFetch(`${rootUrl}cart.js`);
                if (cartRes.ok) dispatchStandardCartEvents(await cartRes.json());
              } catch {
                // Non-blocking
              } finally {
                setInternalFetch(false);
              }
              notifyCartChanged(150);
              return res;
            }
          }

          // Multi-item bundle / box: preserve custom incoming form properties on first item + preserve sections
          const finalItems = action.items.map((item, idx) => {
            if (idx === 0 && Object.keys(existingProps).length > 0 && !action.replaceWithItemsOnly) {
              return Object.assign({}, item, {
                properties: Object.assign({}, existingProps, item.properties || {}),
              });
            }
            return item;
          });

          const addPayload = { items: finalItems };
          if (sections) {
            addPayload.sections = sections;
            if (sectionsUrl) addPayload.sections_url = sectionsUrl;
          }

          const addRes = await executeCartAddPayload(addPayload);
          if (!addRes.ok) return addRes;

          await ensureEmbedActiveAttribute();
          action.onSuccess?.();

          try {
            const rootUrl = getRootUrl();
            setInternalFetch(true);
            const cartRes = await originalFetch(`${rootUrl}cart.js`);
            if (cartRes.ok) dispatchStandardCartEvents(await cartRes.json());
          } catch {
            // Non-blocking
          } finally {
            setInternalFetch(false);
          }

          notifyCartChanged(150);

          const rawJson = await addRes.clone().json().catch(() => null);
          if (rawJson) {
            return buildNormalizedSingleJsonResponse(addRes, rawJson);
          }
          return addRes;
        } catch (err) {
          console.warn('[StackUp:Coordinator] Bundle fetch interception fallback:', err);
        }
      }

      // Standard non-bundle add-to-cart (Collection Quick Add, Product Discount, Cart Goal, unchecked add-ons)
      try {
        nativeOwner?.onPassthroughTrack?.({ variantId: incomingVariantId, quantity: incomingQty });
      } catch {
        // Ignore tracking errors
      }

      const passthroughRes = await baseFetch.apply(this, arguments);
      if (passthroughRes.ok) {
        await ensureEmbedActiveAttribute();
        notifyCartChanged(150);
      }
      return passthroughRes;
    };

    // 3. Single Global `XMLHttpRequest` Wrapper (jQuery / legacy themes)
    if (window.XMLHttpRequest) {
      const originalOpen = XMLHttpRequest.prototype.open;
      const originalSend = XMLHttpRequest.prototype.send;

      XMLHttpRequest.prototype.open = function (method, url) {
        this._stackupXhrUrl = url;
        return originalOpen.apply(this, arguments);
      };

      XMLHttpRequest.prototype.send = function (body) {
        const url = this._stackupXhrUrl;
        if (!url || typeof url !== 'string' || isInternalFetch()) {
          return originalSend.apply(this, arguments);
        }

        if (isCartClearUrl(url)) {
          this.addEventListener('load', () => {
            if (this.status >= 200 && this.status < 300) {
              embedAttributeSynced = false;
              notifyCartChanged(200);
            }
          });
          return originalSend.apply(this, arguments);
        }

        if (!isCartAddUrl(url)) {
          if (isCartMutateUrl(url)) {
            this.addEventListener('load', () => {
              if (this.status >= 200 && this.status < 300) {
                notifyCartChanged(200);
              }
            });
          }
          return originalSend.apply(this, arguments);
        }

        if (!checkIsAppEnabled()) {
          return originalSend.apply(this, arguments);
        }

        const fakeInit = { body };
        const incomingVariantId = extractVariantIdFromFetch(url, fakeInit);
        const incomingQty = extractQuantityFromFetch(url, fakeInit);
        const action = nativeOwner?.prepareNativeAdd?.({
          variantId: incomingVariantId,
          quantity: incomingQty,
          source: 'xhr',
        });

        let sendArgs = arguments;
        let extraItemsForOnLoad = [];

        if (action && Array.isArray(action.items) && action.items.length > 0) {
          action.onTrack?.();
          const firstItem = action.items[0];
          let isJsonBody = false;
          if (typeof body === 'string') {
            try {
              JSON.parse(body);
              isJsonBody = true;
            } catch {
              isJsonBody = false;
            }
          }
          if (action.replaceWithItemsOnly && isJsonBody) {
            sendArgs = [JSON.stringify({ items: action.items })];
          } else {
            const mutatedBody = mutateCartAddBodyForSingleItem(body, {
              variantId: firstItem.id,
              quantity: firstItem.quantity,
              bundleTag: firstItem.properties?._stackup_bundle || action.bundleTag,
            });
            if (mutatedBody) {
              sendArgs = [mutatedBody];
            }
            if (action.items.length > 1) {
              extraItemsForOnLoad = action.items.slice(1);
            }
          }
        }

        this.addEventListener('load', async () => {
          if (this.status >= 200 && this.status < 300) {
            try {
              if (extraItemsForOnLoad.length > 0) {
                await executeCartAddPayload({ items: extraItemsForOnLoad });
              }
              await ensureEmbedActiveAttribute();
              action?.onSuccess?.();
              const rootUrl = getRootUrl();
              setInternalFetch(true);
              try {
                const cartRes = await originalFetch(`${rootUrl}cart.js`);
                if (cartRes.ok) dispatchStandardCartEvents(await cartRes.json());
              } finally {
                setInternalFetch(false);
              }
              notifyCartChanged(150);
            } catch {
              // Ignore non-fatal post-add sync errors
            }
          }
        });

        return originalSend.apply(this, sendArgs);
      };
    }

    // Reconcile button ownership on Theme Editor / page lifecycle events
    document.addEventListener('shopify:section:load', scheduleReconcile);
    document.addEventListener('shopify:section:reorder', scheduleReconcile);
    document.addEventListener('shopify:section:select', scheduleReconcile);
    document.addEventListener('shopify:block:select', scheduleReconcile);
    document.addEventListener('shopify:block:deselect', scheduleReconcile);
    window.addEventListener('load', scheduleReconcile);
    document.addEventListener('variant:change', scheduleReconcile);

    if (typeof MutationObserver === 'function' && document.body) {
      const observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.addedNodes && m.addedNodes.length > 0) {
            for (const node of m.addedNodes) {
              if (
                node.nodeType === 1 &&
                (node.matches?.('form[action*="/cart/add"], .shopify-payment-button') ||
                  node.querySelector?.('form[action*="/cart/add"], .shopify-payment-button'))
              ) {
                scheduleReconcile();
                return;
              }
            }
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  installGlobalInterceptors();

  return {
    originalFetch,
    getRootUrl,
    setInternalFetch,
    isInternalFetch,
    generateBundleInstanceId,
    registerWidget,
    unregisterWidget,
    reconcileButtonOwnership,
    scheduleReconcile,
    findMatchingProductForm,
    onCartChanged,
    notifyCartChanged,
    dispatchStandardCartEvents,
    ensureEmbedActiveAttribute,
    syncEmbedAttributeFromCart,
    handleCustomWidgetAddToCart,
    markEmbedUnsynced: () => {
      embedAttributeSynced = false;
    },
  };
}

export function getStackUpCoordinator() {
  if (typeof window === 'undefined') return null;
  if (!window[SINGLETON_KEY]) {
    window[SINGLETON_KEY] = createStackUpCoordinator();
  }
  return window[SINGLETON_KEY];
}
