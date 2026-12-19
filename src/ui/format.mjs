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
  const d = Math.max(0, Math.min(4, Number(decimals) || 0));
  const n = Number(val) || 0;
  const factor = Math.pow(10, d);
  const rounded = Math.round(n * factor) / factor;
  const sign = rounded < 0 ? '-' : '';
  return `${sign}€${Math.abs(rounded).toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })}`;
}

export function formatCompactEur(val, decimals = 2) {
  const n = Number(val) || 0;
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return fmtEurM(n, decimals);
  if (abs >= 1_000) {
    const k = Math.round(n / 1_000);
    return k === 0 ? '€0k' : `${k < 0 ? '-' : ''}€${Math.abs(k).toLocaleString('en-US')}k`;
  }
  const r = Math.round(n);
  return r === 0 ? '€0' : `${r < 0 ? '-' : ''}€${Math.abs(r)}`;
}

export function formatSignedEur(val) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 500) return '€0';
  const sign = n > 0 ? '+' : '-';
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(2)}M`;
  return `${sign}€${Math.round(abs / 1_000).toLocaleString('en-US')}k`;
}

export function formatSignedExactEur(val) {
  const n = Math.round(Number(val) || 0);
  if (n === 0) return '€0';
  return `${n > 0 ? '+' : '-'}${formatEur(Math.abs(n), 0)}`;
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
  const d = Math.max(0, Math.min(3, Number(decimals) || 0));
  const n = Number(val) || 0;
  if (Math.abs(n) < 0.5 * Math.pow(10, -d)) return d > 0 ? `0.${'0'.repeat(d)}%` : '0%';
  return `${n > 0 ? '+' : ''}${n.toFixed(d)}%`;
}

export function formatSignedPp(val, decimals = 1) {
  const d = Math.max(0, Math.min(3, Number(decimals) || 0));
  const n = Number(val) || 0;
  if (Math.abs(n) < 0.5 * Math.pow(10, -d)) return d > 0 ? `0.${'0'.repeat(d)} pp` : '0 pp';
  return `${n > 0 ? '+' : ''}${n.toFixed(d)} pp`;
}

export function formatTons(val, decimals = 0) {
  const d = Math.max(0, Math.min(3, Number(decimals) || 0));
  const n = Number(val) || 0;
  const fixed = Math.abs(n) < 0.5 * Math.pow(10, -d) ? 0 : n;
  return `${fixed.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })} t`;
}

export function formatSignedTons(val, decimals = 0) {
  const d = Math.max(0, Math.min(3, Number(decimals) || 0));
  const n = Number(val) || 0;
  if (Math.abs(n) < 0.5 * Math.pow(10, -d)) return d > 0 ? `0.${'0'.repeat(d)} t` : '0 t';
  const sign = n > 0 ? '+' : '-';
  return `${sign}${Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })} t`;
}

export function fmtEurM(val, decimals = 2) {
  const d = Math.max(0, Math.min(4, Number(decimals) || 0));
  const m = (Number(val) || 0) / 1_000_000;
  const rounded = Number(m.toFixed(d));
  if (rounded === 0) return `€${(0).toFixed(d)}M`;
  return `${rounded < 0 ? '-' : ''}€${Math.abs(rounded).toFixed(d)}M`;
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
