/** Parse `$1,234.56` / `1234.56` / `USD 12.34` into integer minor units. */
export function parseMoneyToMinor(raw: string): number | null {
  const cleaned = raw
    .replace(/usd/gi, "")
    .replace(/[^\d.,-]/g, "")
    .trim();
  if (!cleaned) return null;
  const negative = cleaned.includes("-");
  const unsigned = cleaned.replace(/-/g, "");
  const lastComma = unsigned.lastIndexOf(",");
  const lastDot = unsigned.lastIndexOf(".");
  let normalized = unsigned;
  if (lastComma >= 0 && lastDot >= 0) {
    // US: 1,234.56 vs EU: 1.234,56
    if (lastComma > lastDot) {
      normalized = unsigned.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = unsigned.replace(/,/g, "");
    }
  } else if (lastComma >= 0 && unsigned.slice(lastComma + 1).length === 2) {
    normalized = unsigned.replace(/,/g, ".");
  } else {
    normalized = unsigned.replace(/,/g, "");
  }
  const value = Number.parseFloat(normalized);
  if (!Number.isFinite(value)) return null;
  const minor = Math.round(Math.abs(value) * 100);
  return negative ? -minor : minor;
}

export function formatMinorUsd(amountMinor: number): string {
  return (amountMinor / 100).toFixed(2);
}
