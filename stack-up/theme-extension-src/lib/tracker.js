const TRACK_ENDPOINT = "/apps/stackup/track";
const VIEWED_STORAGE_KEY = "stackup_viewed_offers_v1";
const CLICKED_STORAGE_KEY = "stackup_clicked_offers_v1";
const VIEW_BATCH_DELAY_MS = 400;
const MAX_BATCH_SIZE = 20;
const SINGLETON_KEY = "__stackupTracker";

function createTracker() {
  const memoryViewed = new Set();
  const memoryClicked = new Set();
  const observedElements = new WeakMap();
  const pendingViews = [];
  let flushTimer = null;

  function canTrackAnalytics() {
    try {
      if (typeof navigator !== "undefined" && navigator.webdriver === true) {
        return false;
      }
      const cp = window.Shopify && window.Shopify.customerPrivacy;
      if (cp && typeof cp.analyticsProcessingAllowed === "function") {
        return cp.analyticsProcessingAllowed() !== false;
      }
    } catch {
      // Ignore privacy API access errors
    }
    return true;
  }

  function loadSessionSet(storageKey, targetSet) {
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          if (id) targetSet.add(String(id));
        }
      }
    } catch {
      // sessionStorage unavailable
    }
  }

  function saveSessionSet(storageKey, sourceSet) {
    try {
      const arr = Array.from(sourceSet).slice(-200);
      window.sessionStorage.setItem(storageKey, JSON.stringify(arr));
    } catch {
      // Ignore storage quota / privacy errors
    }
  }

  loadSessionSet(VIEWED_STORAGE_KEY, memoryViewed);
  loadSessionSet(CLICKED_STORAGE_KEY, memoryClicked);

  function sendEvents(events) {
    if (!events || events.length === 0) return;
    if (!canTrackAnalytics()) {
      console.log("[StackUp:Track] Skipped send (customerPrivacy disallowed)", events);
      return;
    }

    const batch = events.slice(0, MAX_BATCH_SIZE);
    console.log("[StackUp:Track] Sending events ->", TRACK_ENDPOINT, batch);

    try {
      fetch(TRACK_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ events: batch }),
        keepalive: true,
        credentials: "same-origin",
      })
        .then((res) => {
          console.log("[StackUp:Track] Response status:", res.status, batch);
        })
        .catch((err) => {
          console.warn("[StackUp:Track] Fetch error:", err);
        });
    } catch {
      // Never break storefront UX
    }
  }

  function flushViews() {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (pendingViews.length === 0) return;

    while (pendingViews.length > 0) {
      const batch = pendingViews.splice(0, MAX_BATCH_SIZE);
      sendEvents(batch);
    }
  }

  function getPageScopeKey(targetScope) {
    if (targetScope === "session") return "";
    try {
      return window.location && window.location.pathname ? String(window.location.pathname) : "";
    } catch {
      return "";
    }
  }

  function normalizeTarget(target) {
    if (!target) return null;
    if (typeof target === "string" || typeof target === "number") {
      const id = String(target).trim();
      if (!id) return null;
      const scopeKey = getPageScopeKey();
      return { baseKey: id, dedupKey: scopeKey ? `${id}::${scopeKey}` : id, payload: { offerId: id } };
    }
    if (typeof target === "object") {
      const offerId = target.offerId ? String(target.offerId).trim() : "";
      const productId = target.productId ? String(target.productId).trim() : "";
      const offerType = target.offerType ? String(target.offerType).trim().toUpperCase() : "";
      const scopeKey = getPageScopeKey(target.scope);
      if (offerId) {
        return {
          baseKey: offerId,
          dedupKey: scopeKey ? `${offerId}::${scopeKey}` : offerId,
          payload: { offerId },
        };
      }
      if (productId && offerType) {
        const baseKey = `${offerType}:${productId}`;
        return {
          baseKey,
          dedupKey: scopeKey ? `${baseKey}::${scopeKey}` : baseKey,
          payload: { productId, offerType },
        };
      }
    }
    return null;
  }

  function queueView(target) {
    const normalized = normalizeTarget(target);
    if (!normalized || memoryViewed.has(normalized.dedupKey) || !canTrackAnalytics()) return;

    memoryViewed.add(normalized.dedupKey);
    saveSessionSet(VIEWED_STORAGE_KEY, memoryViewed);
    const viewEvent = { ...normalized.payload, type: "view" };
    console.log("[StackUp:Track] View triggered:", viewEvent);
    pendingViews.push(viewEvent);

    if (pendingViews.length >= MAX_BATCH_SIZE) {
      flushViews();
      return;
    }

    if (!flushTimer) {
      flushTimer = setTimeout(flushViews, VIEW_BATCH_DELAY_MS);
    }
  }

  function observeOfferView(element, target) {
    const normalized = normalizeTarget(target);
    if (!element || !normalized) return;
    if (memoryViewed.has(normalized.dedupKey)) {
      console.log("[StackUp:Track] View already counted in session:", normalized.dedupKey);
      return;
    }
    let observedKeys = observedElements.get(element);
    if (observedKeys && observedKeys.has(normalized.dedupKey)) {
      return;
    }
    if (!observedKeys) {
      observedKeys = new Set();
      observedElements.set(element, observedKeys);
    }
    observedKeys.add(normalized.dedupKey);
    console.log("[StackUp:Track] Observing widget for view:", normalized.payload);

    if (typeof IntersectionObserver !== "function") {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        queueView(target);
      }
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const rect = entry.boundingClientRect;
          if (rect.width === 0 && rect.height === 0) continue;
          observer.disconnect();
          queueView(target);
          break;
        }
      },
      { threshold: 0.1 },
    );

    observer.observe(element);
  }

  function trackCartClick(target) {
    const normalized = normalizeTarget(target);
    if (!normalized) return;
    if (!canTrackAnalytics()) {
      console.log("[StackUp:Track] Cart click skipped (customerPrivacy disallowed):", normalized.payload);
      return;
    }

    if (memoryClicked.has(normalized.dedupKey)) {
      console.log("[StackUp:Track] Cart click already counted in session:", normalized.payload);
      return;
    }
    memoryClicked.add(normalized.dedupKey);
    saveSessionSet(CLICKED_STORAGE_KEY, memoryClicked);

    const clickEvent = { ...normalized.payload, type: "cart_click" };
    console.log("[StackUp:Track] Cart click triggered:", clickEvent);
    sendEvents([clickEvent]);
  }

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flushViews);
  }

  return {
    observeOfferView,
    trackCartClick,
    flushViews,
  };
}

export function getStackUpTracker() {
  if (typeof window === "undefined") {
    return {
      observeOfferView: () => { },
      trackCartClick: () => { },
      flushViews: () => { },
    };
  }
  if (!window[SINGLETON_KEY]) {
    window[SINGLETON_KEY] = createTracker();
  }
  return window[SINGLETON_KEY];
}

