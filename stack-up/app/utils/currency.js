/**
 * Formats a numeric amount (or numeric string) using the shop's ISO currency code.
 * Falls back to plain 2-decimal formatting when currencyCode is not available.
 * @param {number|string} amount
 * @param {string} [currencyCode]
 * @returns {string}
 */
export function formatMoney(amount, currencyCode) {
  const num =
    typeof amount === "number"
      ? amount
      : parseFloat(String(amount ?? "0").replace(/[^0-9.-]/g, "")) || 0;
  if (!currencyCode) return num.toFixed(2);
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currencyCode,
    }).format(num);
  } catch {
    return `${currencyCode} ${num.toFixed(2)}`;
  }
}

