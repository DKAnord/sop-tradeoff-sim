/**
 * ChainCraft — Number, Currency & HTML Escaping Formatters
 * Preserves legacy `fmt*` helpers alongside full-word `format*` exports.
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatEur(val, decimals = 0) {
  const n = Number(val) || 0;
  const sign = n < 0 ? '-' : '';
  return `${sign}€${Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatCompactEur(val, decimals = 2) {
  const n = Number(val) || 0;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(decimals)}M`;
  if (abs >= 1_000) return `${sign}€${Math.round(abs / 1_000).toLocaleString('en-US')}k`;
  return `${sign}€${Math.round(abs)}`;
}

export function formatSignedEur(val) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 500) return '€0';
  const sign = n > 0 ? '+' : '-';
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(2)}M`;
  return `${sign}€${Math.round(abs / 1_000).toLocaleString('en-US')}k`;
}

export function formatResidualEur(val) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 0.005) return '€0.00';
  return formatEur(n, 2);
}

export function formatUnits(val) {
  return Math.round(Number(val) || 0).toLocaleString('en-US');
}

export function formatCompactUnits(val) {
  const n = Number(val) || 0;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${abs >= 10_000 ? Math.round(abs / 1_000) : (abs / 1_000).toFixed(1)}k`;
  return `${Math.round(n)}`;
}

export function formatPct(val, decimals = 1) {
  return `${(Number(val) || 0).toFixed(decimals)}%`;
}

export function formatSignedPct(val, decimals = 1) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 0.05) return `0.${'0'.repeat(decimals)}%`;
  return `${n > 0 ? '+' : ''}${n.toFixed(decimals)}%`;
}

export function formatSignedPp(val, decimals = 1) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 0.05) return `0.${'0'.repeat(decimals)} pp`;
  return `${n > 0 ? '+' : ''}${n.toFixed(decimals)} pp`;
}

export function formatTons(val) {
  return `${Math.round(Number(val) || 0).toLocaleString('en-US')} t`;
}

export function formatSignedTons(val) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 0.5) return '0 t';
  return `${n > 0 ? '+' : ''}${Math.round(n).toLocaleString('en-US')} t`;
}

export function fmtEurM(val, decimals = 2) {
  const n = Number(val) || 0;
  const sign = n < 0 ? '-' : '';
  return `${sign}€${(Math.abs(n) / 1_000_000).toFixed(decimals)}M`;
}

export function fmtEurK(val) {
  return formatCompactEur(val, 2);
}

export function fmtSignedEurK(val) {
  return formatSignedEur(val);
}

export const fmtPct = formatPct;
export const fmtSignedPct = formatSignedPct;
export const fmtCo2 = formatTons;
export const fmtSignedCo2 = formatSignedTons;
export const fmtUnits = formatUnits;
