/**
 * Shared storefront helpers bundled into each widget asset via esbuild.
 */

export function formatMoney(cents) {
  if (typeof cents !== "number" || isNaN(cents)) cents = parseFloat(cents) || 0;
  const activeCurrency = window.Shopify?.currency?.active || "";
  if (window.Shopify && typeof window.Shopify.formatMoney === "function" && window.Shopify.money_format) {
    return window.Shopify.formatMoney(cents, window.Shopify.money_format);
  }
  try {
    if (activeCurrency) {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: activeCurrency,
        currencyDisplay: "narrowSymbol",
      }).format(cents / 100);
    }
  } catch {
    // Fallback below if Intl fails for an unknown currency code
  }
  if (window.Shopify && typeof window.Shopify.formatMoney === "function") {
    return window.Shopify.formatMoney(cents, "{{amount}}") + (activeCurrency ? ` ${activeCurrency}` : "");
  }
  return (cents / 100).toFixed(2) + (activeCurrency ? ` ${activeCurrency}` : "");
}

export function cleanVariantId(id) {
  if (!id) return "";
  const str = String(id).trim();
  if (str.startsWith("sample")) return str;
  if (str.includes("/Product/") && !str.includes("ProductVariant")) {
    return "";
  }
  const varMatch = str.match(/ProductVariant\/(\d+)/i);
  if (varMatch) return varMatch[1];
  return str.replace(/\D/g, "");
}

export function checkIsAppEnabled() {
  return !!(
    document.querySelector("[data-stackup-embed-active]") ||
    window.StackUpAppEmbedActive === true ||
    document.documentElement.classList.contains("stackup-active") ||
    (document.body && document.body.classList.contains("stackup-active"))
  );
}

export function extractVariantIdFromFetch(input, init) {
  let id = "";
  try {
    const url = typeof input === "string" ? input : input && input.url ? input.url : "";
    if (typeof url === "string" && url.includes("id=")) {
      const parsedUrl = new URL(url, window.location.origin);
      id = parsedUrl.searchParams.get("id") || "";
    }
    const body = init?.body || (input && typeof input !== "string" ? input.body : null);
    if (body) {
      if (typeof FormData !== "undefined" && body instanceof FormData) {
        id = id || body.get("id") || body.get("items[0][id]") || "";
      } else if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
        id = id || body.get("id") || body.get("items[0][id]") || "";
      } else if (typeof body === "string") {
        try {
          const parsed = JSON.parse(body);
          id = id || parsed.id || parsed.items?.[0]?.id || "";
        } catch {
          const match = body.match(/(?:^|&)id=([^&]+)/);
          if (match) id = decodeURIComponent(match[1]);
        }
      }
    }
  } catch {
    // Ignore malformed fetch inputs
  }
  return cleanVariantId(id);
}

export function extractSectionsFromFetch(input, init) {
  let sections = "";
  let sectionsUrl = "";
  try {
    const url = typeof input === "string" ? input : input && input.url ? input.url : "";
    if (typeof url === "string" && url.includes("sections=")) {
      const parsedUrl = new URL(url, window.location.origin);
      sections = parsedUrl.searchParams.get("sections") || "";
      sectionsUrl = parsedUrl.searchParams.get("sections_url") || "";
    }
    const body = init?.body || (input && typeof input !== "string" ? input.body : null);
    if (body) {
      if (typeof FormData !== "undefined" && body instanceof FormData) {
        sections = sections || body.get("sections") || "";
        sectionsUrl = sectionsUrl || body.get("sections_url") || "";
      } else if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
        sections = sections || body.get("sections") || "";
        sectionsUrl = sectionsUrl || body.get("sections_url") || "";
      } else if (typeof body === "string") {
        try {
          const parsed = JSON.parse(body);
          sections = sections || parsed.sections || "";
          sectionsUrl = sectionsUrl || parsed.sections_url || "";
        } catch {
          const match = body.match(/(?:^|&)sections=([^&]+)/);
          if (match) sections = decodeURIComponent(match[1]);
          const matchUrl = body.match(/(?:^|&)sections_url=([^&]+)/);
          if (matchUrl) sectionsUrl = decodeURIComponent(matchUrl[1]);
        }
      }
    }
  } catch {
    // Ignore malformed fetch inputs
  }
  return { sections, sectionsUrl };
}

