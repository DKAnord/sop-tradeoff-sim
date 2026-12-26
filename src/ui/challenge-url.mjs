/**
 * ChainCraft — Shareable #challenge= URL Codec, Hash Pack Stripper & Async Clipboard Helper
 */

import { isFashionScenario } from '../engine/domain-packs.mjs';
import { ALL_SCENARIOS } from '../engine/shocks.mjs';

export const parseValidSeed = (raw) => {
  const s = String(raw ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n >= 1 && n <= 99999 ? n : null;
};

const MAX_CHALLENGE_LEN = 1024;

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
  if (typeof b64url !== 'string' || !b64url || b64url.length > MAX_CHALLENGE_LEN || !/^[A-Za-z0-9\-_]+$/.test(b64url)) {
    return null;
  }
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  try {
    let bytes;
    if (typeof globalThis.atob === 'function') {
      const bin = globalThis.atob(b64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    } else {
      bytes = Buffer.from(b64, 'base64');
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return null;
  }
}

function resolveChallengeScenario(rawId) {
  const clean = String(rawId ?? '').trim();
  if (!clean) return null;
  return ALL_SCENARIOS.find((s) => s.id === clean || s.shortId === clean) || null;
}

/** Encode a validated `{ scenarioId, seed, depth }` challenge into `#challenge=<base64url>`. */
export function encodeChallengeHash({ scenarioId, seed, depth = 'simple' } = {}) {
  const sc = resolveChallengeScenario(scenarioId);
  const cleanSeed = parseValidSeed(seed);
  if (!sc || cleanSeed === null) return '';
  const payload = {
    scenarioId: sc.id,
    seed: cleanSeed,
    ...(depth === 'deep' ? { depth: 'deep' } : {}),
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  return encoded.length <= MAX_CHALLENGE_LEN ? `#challenge=${encoded}` : '';
}

/** Decode `#challenge=<base64url>` (or `?scenario=&seed=` fallback) from a URL or hash string. */
export function decodeChallengeUrl(hrefOrHash) {
  const raw = String(hrefOrHash ?? '').trim();
  if (!raw) return null;
  const hashIdx = raw.indexOf('#');
  const fragment = hashIdx >= 0 ? raw.slice(hashIdx + 1) : (raw.startsWith('challenge=') || raw.includes('&challenge=') ? raw : '');
  const searchPart = (hashIdx >= 0 ? raw.slice(0, hashIdx) : raw);
  try {
    const params = searchPart.includes('://') || searchPart.startsWith('/')
      ? new URL(searchPart, 'http://localhost').searchParams
      : (searchPart.includes('?')
        ? new URLSearchParams(searchPart.slice(searchPart.indexOf('?') + 1))
        : (searchPart.includes('=') && !fragment ? new URLSearchParams(searchPart) : null));
    if (params?.get('room')) return null;

    const hashToken = fragment.match(/(?:^|&)challenge=([^&]+)/)?.[1] || '';
    if (hashToken) {
      const json = fromBase64Url(hashToken);
      if (!json) return null;
      const parsed = JSON.parse(json);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      const sc = resolveChallengeScenario(parsed.scenarioId ?? parsed.s);
      const cleanSeed = parseValidSeed(parsed.seed ?? parsed.d);
      if (!sc || cleanSeed === null) return null;
      const rawDepth = parsed.depth ?? parsed.k;
      return Object.freeze({
        scenarioId: sc.id,
        scenarioName: sc.name,
        domainId: isFashionScenario(sc.id) ? 'fashion_house' : 'consumer_goods',
        seed: cleanSeed,
        depth: rawDepth === 'deep' ? 'deep' : 'simple',
      });
    }

    if (params) {
      const sc = resolveChallengeScenario(params.get('scenario'));
      const cleanSeed = parseValidSeed(params.get('seed'));
      if (sc && cleanSeed !== null) {
        return Object.freeze({
          scenarioId: sc.id,
          scenarioName: sc.name,
          domainId: isFashionScenario(sc.id) ? 'fashion_house' : 'consumer_goods',
          seed: cleanSeed,
          depth: params.get('depth') === 'deep' ? 'deep' : 'simple',
        });
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** Build a full shareable `#challenge=<base64url>` URL, preserving any valid `#pack=` overlay. */
export function buildChallengeUrl(baseHref, { scenarioId, seed, depth = 'simple' } = {}) {
  const chHash = encodeChallengeHash({ scenarioId, seed, depth });
  if (!chHash) return '';
  const url = new URL(String(baseHref || 'http://localhost/'), 'http://localhost/');
  for (const key of ['room', 'relay', 'scenario', 'seed', 'depth']) url.searchParams.delete(key);
  const existingPack = (url.hash || '').replace(/^#/, '').match(/(?:^|&)pack=([A-Za-z0-9\-_]+)/)?.[1] || '';
  const chToken = chHash.slice('#challenge='.length);
  url.hash = existingPack ? `pack=${existingPack}&challenge=${chToken}` : `challenge=${chToken}`;
  return url.toString();
}

/** Remove only `pack=...` tokens from a URL `#hash`, preserving `challenge=` or other tokens. */
export function stripPackFromHash(rawHash = '') {
  const body = String(rawHash || '').replace(/^#/, '');
  if (!body) return '';
  const kept = body.split('&').filter((part) => part && !part.startsWith('pack='));
  return kept.length ? `#${kept.join('&')}` : '';
}

/**
 * Sync shareUrl into browser history and await navigator.clipboard.writeText(shareUrl).
 * Returns true strictly when clipboard.writeText resolves cleanly.
 */
export async function copyShareUrlToClipboard(shareUrl, {
  win = typeof window !== 'undefined' ? window : null,
  nav = globalThis.navigator,
} = {}) {
  if (!shareUrl) return false;
  try {
    if (win?.history?.replaceState) {
      const parsed = new URL(shareUrl);
      win.history.replaceState(null, '', `${parsed.pathname}${parsed.search}${parsed.hash}`);
    }
  } catch {
    /* ignore replaceState errors */
  }
  if (typeof nav?.clipboard?.writeText !== 'function') return false;
  try {
    await nav.clipboard.writeText(shareUrl);
    return true;
  } catch {
    return false;
  }
}
