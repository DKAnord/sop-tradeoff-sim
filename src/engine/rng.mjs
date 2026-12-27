/**
 * Deterministic PRNG and numeric helpers (zero dependencies).
 */

/**
 * Mulberry32 seeded PRNG returning floats in [0, 1).
 * @param {number} [seed=2026]
 * @returns {() => number}
 */
export function createRng(seed = 2026) {
  let state = (Number.isFinite(seed) ? Math.trunc(seed) : 2026) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Clamp a number into [lo, hi]. Non-finite values default to lo.
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
export function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

// UI controls can supply numeric strings. Internal engine calculations use strict clamp above.
export function clampInput(value, min, max, fallback = min) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/**
 * Round a number to d decimal places, normalizing -0 to 0.
 * @param {number} v
 * @param {number} [d=0]
 * @returns {number}
 */
export function round(v, d = 0) {
  if (!Number.isFinite(v)) return 0;
  const factor = 10 ** d;
  const scaled = Math.sign(v) * Math.round((Math.abs(v) + Number.EPSILON) * factor) / factor;
  return Object.is(scaled, -0) ? 0 : scaled;
}
