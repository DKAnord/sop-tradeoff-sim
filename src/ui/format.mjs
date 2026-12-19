/**
 * ChainCraft — Number formatting & HTML escaping utilities
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function fmtEurM(val, decimals = 2) {
  const n = Number(val) || 0;
  const sign = n < 0 ? '-' : '';
  return `${sign}€${(Math.abs(n) / 1_000_000).toFixed(decimals)}M`;
}

export function fmtEurK(val) {
  const n = Number(val) || 0;
  const sign = n < 0 ? '-' : '';
  if (Math.abs(n) >= 1_000_000) return `${sign}€${(Math.abs(n) / 1_000_000).toFixed(2)}M`;
  return `${sign}€${Math.round(Math.abs(n) / 1000).toLocaleString('en-US')}k`;
}

export function fmtSignedEurK(val) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 500) return '€0';
  const sign = n > 0 ? '+' : '-';
  if (Math.abs(n) >= 1_000_000) return `${sign}€${(Math.abs(n) / 1_000_000).toFixed(2)}M`;
  return `${sign}€${Math.round(Math.abs(n) / 1000).toLocaleString('en-US')}k`;
}

export function fmtPct(val, decimals = 1) {
  return `${(Number(val) || 0).toFixed(decimals)}%`;
}

export function fmtSignedPct(val, decimals = 1) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 0.05) return `0.${'0'.repeat(decimals)}%`;
  return `${n > 0 ? '+' : ''}${n.toFixed(decimals)}%`;
}

export function fmtCo2(val) {
  return `${Math.round(Number(val) || 0).toLocaleString('en-US')} t`;
}

export function fmtSignedCo2(val) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 0.5) return '0 t';
  return `${n > 0 ? '+' : ''}${Math.round(n).toLocaleString('en-US')} t`;
}

export function fmtUnits(val) {
  return Math.round(Number(val) || 0).toLocaleString('en-US');
}
