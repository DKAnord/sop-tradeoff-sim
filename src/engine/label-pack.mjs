/**
 * ChainCraft — Ephemeral Workshop Label Pack (Zero Dependencies)
 * Sanitizes, persists, and base64url-encodes `#pack=` UI display labels
 * without ever embedding private organization names in the repository.
 */

export const LABEL_PACK_STORAGE_KEY = 'chaincraft_workshop_pack_v1';
const MAX_LABEL_LEN = 48;
const MAX_HASH_PAYLOAD_LEN = 4096;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);

export const EXAMPLE_LABEL_PACK_TEMPLATE = Object.freeze({
  packName: 'Workshop Edition',
  orgName: 'My Fashion Group',
  subtitle: 'Multi-Brand IBP Workshop',
  hubs: Object.freeze({ auto: 'Automated Hub', manual: 'Manual Overflow Site' }),
  brands: Object.freeze({ core: 'Core Denim Brand', seasonal: 'Main Wholesale Brand', hero: 'Fast-Trend Brand' }),
  seats: Object.freeze({
    portfolio: 'Assortment Lead',
    sales: 'Wholesale VP',
    operations: 'Flow Planning Lead',
    logistics: 'Logistics Ops Lead',
    customer: 'IBP Finance Lead',
  }),
});

function cleanText(val) {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u001F\u007F]/g, '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_LEN);
}

function sanitizeGroup(rawGroup, allowedKeys) {
  if (!rawGroup || typeof rawGroup !== 'object' || Array.isArray(rawGroup)) return null;
  const out = {};
  let count = 0;
  for (const key of allowedKeys) {
    if (FORBIDDEN_KEYS.has(key) || !hasOwn(rawGroup, key)) continue;
    const cleaned = cleanText(rawGroup[key]);
    if (cleaned) { out[key] = cleaned; count += 1; }
  }
  return count > 0 ? Object.freeze(out) : null;
}

/** Strips control chars & HTML brackets, enforces <=48 chars, ignores unknown/proto keys. */
export function sanitizeLabelPack(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  let hasAny = false;
  for (const key of ['packName', 'orgName', 'subtitle']) {
    if (!hasOwn(raw, key)) continue;
    const cleaned = cleanText(raw[key]);
    if (cleaned) { out[key] = cleaned; hasAny = true; }
  }
  for (const [groupKey, keys] of [
    ['hubs', ['auto', 'manual']],
    ['brands', ['core', 'seasonal', 'hero']],
    ['seats', ['portfolio', 'sales', 'operations', 'logistics', 'customer']],
  ]) {
    const group = sanitizeGroup(raw[groupKey], keys);
    if (group) { out[groupKey] = group; hasAny = true; }
  }
  return hasAny ? Object.freeze(out) : null;
}

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let b64;
  if (typeof globalThis.btoa === 'function') {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    b64 = globalThis.btoa(bin);
  } else {
    b64 = Buffer.from(bytes).toString('base64');
  }
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url) {
  if (!/^[A-Za-z0-9\-_]+$/.test(b64url)) return null;
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  let bytes;
  if (typeof globalThis.atob === 'function') {
    const bin = globalThis.atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  } else {
    bytes = Buffer.from(b64, 'base64');
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/** Encodes a sanitized label pack into `#pack=<base64url>`. */
export function encodeLabelPackHash(pack) {
  const clean = sanitizeLabelPack(pack);
  if (!clean) return '';
  const encoded = toBase64Url(JSON.stringify(clean));
  return encoded.length <= MAX_HASH_PAYLOAD_LEN ? `#pack=${encoded}` : '';
}

/** Decodes `#pack=<base64url>` from a full href or raw hash fragment. */
export function decodeLabelPackHash(hrefOrHash) {
  if (typeof hrefOrHash !== 'string' || !hrefOrHash) return null;
  const hashIdx = hrefOrHash.indexOf('#');
  const fragment = hashIdx >= 0 ? hrefOrHash.slice(hashIdx + 1) : hrefOrHash;
  const match = fragment.match(/(?:^|&)pack=([^&]+)/);
  if (!match?.[1] || match[1].length > MAX_HASH_PAYLOAD_LEN) return null;
  try {
    const json = fromBase64Url(match[1]);
    return json ? sanitizeLabelPack(JSON.parse(json)) : null;
  } catch {
    return null;
  }
}

function getStorage(explicit) {
  if (explicit && typeof explicit.getItem === 'function') return explicit;
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

export function loadSavedLabelPack(storage = null) {
  const store = getStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(LABEL_PACK_STORAGE_KEY);
    return raw ? sanitizeLabelPack(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveLabelPack(pack, storage = null) {
  const clean = sanitizeLabelPack(pack);
  const store = getStorage(storage);
  if (!clean || !store) return null;
  try {
    store.setItem(LABEL_PACK_STORAGE_KEY, JSON.stringify(clean));
    return clean;
  } catch {
    return null;
  }
}

export function clearLabelPack(storage = null) {
  const store = getStorage(storage);
  if (!store) return;
  try { store.removeItem(LABEL_PACK_STORAGE_KEY); } catch { /* ignore */ }
}

export function resolvePackLabel(pack, path, fallback = '') {
  if (!pack || typeof pack !== 'object' || typeof path !== 'string' || !path) return fallback;
  let cur = pack;
  for (const part of path.split('.')) {
    if (FORBIDDEN_KEYS.has(part) || !cur || typeof cur !== 'object' || !hasOwn(cur, part)) return fallback;
    cur = cur[part];
  }
  return typeof cur === 'string' && cur.length > 0 ? cur : fallback;
}
