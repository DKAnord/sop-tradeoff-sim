/**
 * ChainCraft — Challenge URLs, Mission Strip & Split-Key Session Storage
 */

import { fromBase64Url, toBase64Url } from '../base64url.mjs';
import { isFashionScenario } from '../engine/domain-packs.mjs';
import { ALL_SCENARIOS, getShockForMonth } from '../engine/shocks.mjs';
import { bindChoice } from './controls.mjs';
import { MONTH_NAMES, createIbpGame } from '../engine/ibp-cycle.mjs';
import { escapeHtml, formatCompactEur, formatPct, formatTons } from './format.mjs';
import { iconSvg } from './icons.mjs';
import { buildLastMonthChip } from './month-close.mjs';
import { forecastMonth } from '../engine/monthly-plan.mjs';
import { summarizeVintageMetrics } from '../engine/vintage-fva.mjs';

// --- Challenge URLs ---

export const parseValidSeed = (raw) => {
  const s = String(raw ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n >= 1 && n <= 99999 ? n : null;
};

const MAX_CHALLENGE_LEN = 1024;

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
      const json = fromBase64Url(hashToken, MAX_CHALLENGE_LEN);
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
  skipHistory = false,
} = {}) {
  if (!shareUrl) return false;
  if (!skipHistory) {
    try {
      if (win?.history?.replaceState) {
        const parsed = new URL(shareUrl);
        win.history.replaceState(null, '', `${parsed.pathname}${parsed.search}${parsed.hash}`);
      }
    } catch {
      /* ignore replaceState errors */
    }
  }
  if (typeof nav?.clipboard?.writeText !== 'function') return false;
  try {
    await nav.clipboard.writeText(shareUrl);
    return true;
  } catch {
    return false;
  }
}

// --- Mission Strip & Meta Bar ---

export function formatRunMonthLabel(game) {
  if (!game) return 'Jan';
  if (game.finished) return 'Done';
  const names = game.monthNames || MONTH_NAMES;
  return names[Math.max(0, Math.min(11, game.monthIndex))] || 'Jan';
}

function buildRiskRadarPillHtml(game) {
  if (!game?.scenario || game.finished) return '';
  const mIdx = Math.max(0, Math.min(11, Number(game.monthIndex) || 0));
  const sc = game.scenario;
  const risk = sc.monthlyRiskProfile?.[mIdx] || null;
  const shock = getShockForMonth(sc, mIdx);
  if (!risk && !shock) return '';
  const regimeLbl = sc.marketRegime?.label || (sc.isBenchmarkSeed ? 'Benchmark Baseline' : 'Dynamic Macro');
  const threat = risk?.primaryThreat || shock?.title || 'Baseline window';
  const title = `${threat} · Regime: ${regimeLbl}`;
  if (shock) {
    const odds = Number.isFinite(Number(shock.probabilityPct))
      ? Math.round(shock.probabilityPct) : (risk ? Math.round(risk.riskPct) : null);
    const txt = odds !== null ? `Disruption (${odds}% odds)` : 'Disruption';
    return `<span class="risk-radar-pill is-high term-tap" data-term="risk_radar" role="button" tabindex="0" title="${escapeHtml(title)}" aria-label="Risk Radar: ${escapeHtml(txt)}. ${escapeHtml(title)}"><span class="status-dot" aria-hidden="true"></span><span>${escapeHtml(txt)}</span></span>`;
  }
  const pct = Math.round(Number(risk.riskPct) || 0);
  const lvl = risk.riskLevel === 'high' ? 'is-high' : risk.riskLevel === 'elevated' ? 'is-elevated' : 'is-low';
  const txt = `${pct}% disruption risk`;
  return `<span class="risk-radar-pill ${lvl} term-tap" data-term="risk_radar" role="button" tabindex="0" title="${escapeHtml(title)}" aria-label="Risk Radar: ${escapeHtml(txt)}. ${escapeHtml(title)}"><span class="status-dot" aria-hidden="true"></span><span>${escapeHtml(txt)}</span></span>`;
}

export function buildMonthTrackHtml(game) {
  const horizon = game?.horizonMonths === 6 ? 6 : 12;
  const names = (game?.monthNames || MONTH_NAMES).slice(0, horizon);
  const isFashion = game?.domainId === 'fashion_house';
  const pips = names.map((label, idx) => {
    const isGate = isFashion ? (idx === 5 || idx === 11) : (idx === 10 || idx === 11);
    const gateCls = isGate ? ' is-clearance-gate' : '';
    const gateNote = isGate ? (isFashion ? ' · Clearance Gate' : ' · Peak Close') : '';
    if (idx < game.monthIndex) {
      const hadShock = Boolean(game.scenario.shocksByMonth?.[idx]);
      return `<button type="button" class="month-pip is-done${hadShock ? ' is-shock' : ''}${gateCls}" data-open-month="${idx}" title="Click to inspect ${label} closing breakdown${gateNote}" aria-label="Inspect ${label} closing recap${gateNote}">${label}</button>`;
    }
    if (idx === game.monthIndex) {
      const hasShockNow = Boolean(game.scenario.shocksByMonth?.[idx]);
      return `<div aria-current="date" class="month-pip is-current${hasShockNow ? ' is-shock' : ''}${gateCls}" title="${label}${hasShockNow ? ' — Shock event' : ''}${gateNote}">${label}<span class="sr-only"> (current${hasShockNow ? ', shock event' : ''}${gateNote})</span></div>`;
    }
    const rp = game.scenario.monthlyRiskProfile?.[idx];
    const hiCls = rp?.riskLevel === 'high' ? ' is-high-risk' : '';
    const title = rp ? `${label} — ${Math.round(rp.riskPct)}% disruption risk (${rp.primaryThreat})${gateNote}` : `${label}${gateNote}`;
    const aria = rp ? `${label} (upcoming, ${Math.round(rp.riskPct)}% disruption risk${gateNote})` : `${label} (upcoming${gateNote})`;
    if (isGate || rp?.riskLevel === 'high') {
      const termId = isGate ? 'clearance_gate' : 'high_risk_month';
      return `<button type="button" class="month-pip${hiCls}${gateCls}" data-term="${termId}" title="${escapeHtml(title)} — tap to explain" aria-label="${escapeHtml(aria)}">${label}</button>`;
    }
    return `<div class="month-pip${hiCls}${gateCls}" title="${escapeHtml(title)}">${label}<span class="sr-only">${escapeHtml(aria.slice(label.length))}</span></div>`;
  }).join('');
  const legendHtml = `<div class="month-track-legend" aria-label="Calendar border legend">
    <span class="legend-chip"><span class="legend-swatch is-now"></span>Current</span>
    <span class="legend-chip term-tap" data-term="clearance_gate" role="button" tabindex="0"><span class="legend-swatch is-gate"></span>${isFashion ? 'Jan/Jul 140k Clearance Gate' : 'Nov–Dec Peak Close Gate'}</span>
    <span class="legend-chip term-tap" data-term="high_risk_month" role="button" tabindex="0"><span class="legend-swatch is-risk"></span>High Disruption Risk</span>
  </div>`;
  return `<div class="month-track" aria-label="${horizon} month progress">${pips}</div>${legendHtml}`;
}

export function buildShockBannerHtml(shock, activeOptId) {
  if (!shock) return '';
  const opts = shock.options.map((o) => `<button type="button" class="shock-option ${o.id === activeOptId ? 'is-selected' : ''}" data-shock-opt="${escapeHtml(o.id)}" aria-pressed="${o.id === activeOptId}"><strong style="font-size:0.82rem">${escapeHtml(o.label)}</strong><span style="font-size:0.8rem;color:var(--ink-secondary)">${escapeHtml(o.detail)}</span></button>`).join('');
  const probBadge = typeof shock.probabilityPct === 'number' && Number.isFinite(shock.probabilityPct)
    ? `<span class="badge badge-neutral" title="Probabilistic disruption draw">${Math.round(shock.probabilityPct)}% risk roll</span>`
    : '';
  return `<div class="shock-banner ${shock.severity === 'risk' ? 'is-risk' : ''}" role="region" aria-label="Active supply chain shock"><div class="lever-top" style="flex-wrap:wrap;gap:8px"><strong style="font-size:0.96rem;display:inline-flex;align-items:center;gap:7px">${iconSvg('alert', 17)} ${escapeHtml(shock.title)}</strong><span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap"><span class="badge ${shock.severity === 'risk' ? 'badge-risk' : 'badge-warn'}">${escapeHtml(shock.badge)}</span>${probBadge}</span></div><p style="font-size:0.84rem;line-height:1.45">${escapeHtml(shock.summary)}</p><div class="shock-options">${opts}</div></div>`;
}

export function bindMetaBarEvents(rootEl, ui, {
  onReopenLast, onInspectMonth, onOpenMenu, onLeaveRoom,
}) {
  bindChoice(rootEl, 'data-open-month', value => onInspectMonth?.(Number(value)));
  rootEl.querySelector('#gm-open-menu')?.addEventListener('click', () => onOpenMenu?.());
  rootEl.querySelector('#gm-leave-room')?.addEventListener('click', () => onLeaveRoom?.());
  rootEl.querySelector('#gm-share-challenge')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const baseHref = typeof window !== 'undefined' ? window.location.href : 'http://localhost/';
    const shareUrl = buildChallengeUrl(baseHref, { scenarioId: ui.scenarioId, seed: ui.seed, depth: ui.depth });
    if (!shareUrl) return;
    const copied = await copyShareUrlToClipboard(shareUrl);
    const statusEl = rootEl.querySelector('#gm-copy-status');
    if (btn && copied) {
      const prevTxt = btn.textContent;
      btn.textContent = 'Copied!';
      if (statusEl) statusEl.textContent = 'Scenario link copied.';
      setTimeout(() => { if (btn.isConnected) btn.textContent = prevTxt; }, 1600);
    } else if (statusEl) {
      statusEl.innerHTML = `Copy failed — select link: <input type="text" class="copy-fallback-input" readonly value="${escapeHtml(shareUrl)}" aria-label="Scenario link" />`;
      const inp = statusEl.querySelector('input'); inp?.focus?.({ preventScroll: true }); inp?.select?.();
    }
  });
  rootEl.querySelector('#mc-reopen-last')?.addEventListener('click', onReopenLast);
  rootEl.querySelector('#gm-notice-dismiss')?.addEventListener('click', () => {
    ui.sessionNotice = '';
    rootEl.querySelector('#gm-session-notice')?.remove();
    rootEl.querySelector('#gm-open-menu')?.focus?.({ preventScroll: true });
  });
}

const CTS_PILL_LABELS = { pocket_margin_lp: 'CTS LP', sla_shield: 'SLA Shield', d2c_cash_first: 'D2C First', custom: 'CTS Custom' };

export function buildAdvActivePill(d = {}) {
  const tags = [];
  if ((Number(d.tailCutPct) || 0) > 0) tags.push(`-${Math.round(d.tailCutPct)}% SKUs`);
  if (d.npiGate && d.npiGate !== 'full_launch') tags.push(d.npiGate === 'phased_focus' ? 'NPI Phased' : 'NPI Deferred');
  if (d.prepackRatio && d.prepackRatio !== 'balanced_packs') tags.push(d.prepackRatio === 'strict_prepack' ? 'Pre-Pack' : 'Flex Eaches');
  if (d.customerPolicy && d.customerPolicy !== 'fair_share') tags.push(CTS_PILL_LABELS[d.customerPolicy] || 'CTS Rule');
  return tags.length ? `<span class="adv-active-pill" id="exec-adv-pill" title="Active 6-Stage IBP rules">${escapeHtml(tags.join(' · '))}</span>` : '';
}

export function buildScoreboardRows(game, preview) {
  const { projectedMetrics: pm, botPreview: bp } = preview;
  const rows = [
    ['Proj. YTD EBT', formatCompactEur(game.human.cumEbtEur + pm.ebtEur, 2), formatCompactEur(bp.cumEbtEur, 2)],
    ['Month Fill Rate', formatPct(pm.serviceLevelPct, 1), formatPct(bp.serviceLevelPct, 1)],
    ['Peak Hub Util', formatPct(preview.constraints.peakHubUtilPct, 0), formatPct(bp.peakHubUtilPct, 0)],
    ['YTD Freight CO₂e', formatTons(game.human.cumCo2Kg / 1000 + pm.co2Tonnes, 0), formatTons(game.bot.cumCo2Kg / 1000 + bp.co2Tonnes, 0)],
    ['Comm. Trust', `${Math.round(preview.consensus.projectedTrust ?? preview.consensus.nextTrust)} / 100`, `${Math.round(game.bot.trust)} / 100`],
    ['Month Score', pm.balancedScore.toFixed(1), bp.balancedScore.toFixed(1)],
  ];
  return rows.map(([k, y, b]) => `<div class="scoreboard-row"><span>${k}</span><strong>${y}</strong><span style="color:var(--ink-muted)">${b}</span></div>`).join('');
}

export function buildCompactMissionStripHtml(ui, scenarios, { mpLock = null, advPill = '' } = {}) {
  const sc = (scenarios || []).find((s) => s.id === ui?.scenarioId) || ui?.game?.scenario;
  const scName = sc?.name || 'Balanced Year';
  const radarPill = buildRiskRadarPillHtml(ui?.game);
  const lastChip = buildLastMonthChip(ui?.lastMonthResult);
  const noticeHtml = ui?.sessionNotice
    ? `<div class="mc-session-notice" id="gm-session-notice" role="status" aria-live="polite"><span>${escapeHtml(ui.sessionNotice)}</span><button type="button" class="mc-notice-dismiss" id="gm-notice-dismiss" aria-label="Dismiss notice">×</button></div>`
    : '';
  const hintsOn = typeof document !== 'undefined' && document.documentElement?.classList?.contains('has-plain-hints');
  const helpControls = `<button type="button" class="btn btn-sm${hintsOn ? ' is-active' : ''}" id="gm-toggle-hints" aria-pressed="${Boolean(hintsOn)}" title="Toggle inline plain-English hints"><span class="hints-lbl">${hintsOn ? 'Hints: On' : 'Hints: Off'}</span></button>`;
  const rightAction = mpLock
    ? `<span class="badge badge-neutral mp-mono" title="Locked to Live Room ${escapeHtml(mpLock.roomCode)} (Seed ${escapeHtml(String(mpLock.seed ?? ui?.seed ?? ''))})">ROOM ${escapeHtml(mpLock.roomCode)}</span><button type="button" class="btn btn-sm" id="gm-leave-room">Leave room</button>`
    : `<button type="button" class="btn btn-sm" id="gm-share-challenge" title="Copy shareable #challenge= link for this scenario and seed">Share Seed</button>${helpControls}<button type="button" class="btn btn-sm" id="gm-open-menu" title="Open Game Menu to switch mode, scenario, or seed">${iconSvg('sliders', 14)} <span>Setup</span></button>`;
  return `<div class="mission-strip" role="region" aria-label="Scenario and settings">
    <div class="mission-strip-status">
      <span>${ui.game?.domainId === 'fashion_house' ? 'Fashion house' : 'Consumer goods'}</span>
      <span>${escapeHtml(scName)}</span>
      <span>Seed #${escapeHtml(String(ui?.seed ?? ''))}</span>
      ${radarPill}${lastChip}${advPill}
    </div>
    <div class="mission-strip-actions">${rightAction}</div>
  </div><div id="gm-copy-status" class="plain-status" role="status" aria-live="polite"></div>${noticeHtml}`;
}

// --- Split-Key Run Sessions ---

// Keep previous runs intact. Their market and profit calculations differ.
const SCHEMA_VERSION = 2;
const STORAGE_KEY = `chaincraft_ibp_sessions_v${SCHEMA_VERSION}`;
const RUN_KEY_PREFIX = `chaincraft_ibp_run_v${SCHEMA_VERSION}:`;
const DRAFT_KEY_PREFIX = `chaincraft_ibp_draft_v${SCHEMA_VERSION}:`;

function getSafeStorage(storageOverride) {
  if (storageOverride !== undefined) return storageOverride;
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function safeGet(storage, key) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try { return storage.getItem(key); } catch { return null; }
}

function safeSet(storage, key, value) {
  if (!storage || typeof storage.setItem !== 'function') return;
  try { storage.setItem(key, value); } catch { /* ignore quota / privacy-mode errors */ }
}

function safeRemove(storage, key) {
  if (!storage) return;
  try {
    if (typeof storage.removeItem === 'function') storage.removeItem(key);
  } catch { /* ignore */ }
}

function isValidSlot(slot, scenarioIds) {
  if (!slot || typeof slot !== 'object') return false;
  if (!scenarioIds.has(slot.scenarioId)) return false;
  const g = slot.game;
  if (!g || typeof g !== 'object' || !g.scenario || !g.human || !g.bot) return false;
  if (typeof g.monthIndex !== 'number' || g.monthIndex < 0 || g.monthIndex > 12) return false;
  if (!slot.decision || typeof slot.decision !== 'object') return false;
  return Number.isSafeInteger(slot.seed) && slot.seed >= 1 && slot.seed <= 99999;
}

function compactGame(slot) {
  const g = slot.game;
  return {
    scenarioId: slot.scenarioId,
    seed: slot.seed,
    domainId: g.domainId || 'consumer_goods',
    horizonMonths: g.horizonMonths === 6 ? 6 : 12,
    monthIndex: g.monthIndex,
    finished: Boolean(g.finished),
    historyByFamily: g.historyByFamily,
    botHistoryByFamily: g.botHistoryByFamily,
    human: g.human,
    bot: g.bot,
    monthResults: Array.isArray(g.monthResults) ? g.monthResults : [],
    review: g.review ?? null,
  };
}

function rehydrateGame(compact) {
  if (!compact || typeof compact !== 'object' || !compact.scenarioId || !compact.human || !compact.bot) return null;
  const base = createIbpGame({ scenarioId: compact.scenarioId, seed: compact.seed, domainId: compact.domainId, horizonMonths: compact.horizonMonths === 6 ? 6 : 12 });
  return {
    ...base,
    monthIndex: compact.monthIndex,
    finished: Boolean(compact.finished),
    historyByFamily: compact.historyByFamily,
    botHistoryByFamily: compact.botHistoryByFamily,
    human: compact.human,
    bot: compact.bot,
    monthResults: Array.isArray(compact.monthResults) ? compact.monthResults : [],
    review: compact.review ?? null,
    currentArena: compact.finished ? null : forecastMonth(base, compact.monthIndex, compact.historyByFamily, compact.human.leadTimeDays),
  };
}

function buildDraft(slot) {
  const last = slot.lastMonthResult || null;
  const tail = slot.game?.monthResults?.at?.(-1) || null;
  const matchesTail = Boolean(
    last && tail && (
      last === tail
      || (last.monthIdx === tail.monthIdx && last.player?.ebtEur === tail.player?.ebtEur
        && !last.pinned && !tail.pinned && !last.roleplayReport && !tail.roleplayReport
        && !last.rpSelfSeatIds && !tail.rpSelfSeatIds)
    ),
  );
  return {
    scenarioId: slot.scenarioId,
    seed: slot.seed,
    decision: slot.decision,
    depth: slot.depth === 'deep' ? 'deep' : 'simple',
    stage: Math.max(1, Math.min(6, Number(slot.stage) || 1)),
    comparison: slot.comparison || {},
    selectedNodeId: slot.selectedNodeId || null,
    extraLastMonthResult: last && !matchesTail ? last : null,
  };
}

function readPersistedState(storage, scenarioIds) {
  const meta = new Map();
  const runJson = new Map();
  const draftJson = new Map();
  const empty = { activeScenarioId: null, meta, runJson, draftJson };
  if (!storage) return empty;
  try {
    const raw = safeGet(storage, STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== SCHEMA_VERSION || typeof parsed !== 'object') return empty;
    if (parsed.meta && typeof parsed.meta === 'object') {
      for (const [id, info] of Object.entries(parsed.meta)) {
        if (!scenarioIds.has(id) || !info || typeof info !== 'object') continue;
        if (typeof info.monthIndex !== 'number' || info.monthIndex < 0 || info.monthIndex > 12) continue;
        meta.set(id, { monthIndex: info.monthIndex, finished: Boolean(info.finished) });
      }
    } else if (parsed.slots && typeof parsed.slots === 'object') {
      // Transparently load legacy single-blob v2 saves without rewriting unrelated slots.
      for (const [id, slot] of Object.entries(parsed.slots)) {
        if (id !== slot?.scenarioId || !isValidSlot(slot, scenarioIds)) continue;
        meta.set(id, { monthIndex: slot.game.monthIndex, finished: Boolean(slot.game.finished) });
        runJson.set(id, JSON.stringify(compactGame(slot)));
        draftJson.set(id, JSON.stringify(buildDraft(slot)));
      }
    } else {
      return empty;
    }
    const activeScenarioId = typeof parsed.activeScenarioId === 'string' && scenarioIds.has(parsed.activeScenarioId)
      ? parsed.activeScenarioId
      : null;
    return { activeScenarioId, meta, runJson, draftJson };
  } catch {
    return empty;
  }
}

export function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

export function createSessionStore(scenarios, { storage } = {}) {
  const scenarioIds = new Set((scenarios || []).map((s) => s.id));
  const store = getSafeStorage(storage);
  const { meta, runJson, draftJson, activeScenarioId: initialActive } = readPersistedState(store, scenarioIds);
  const runKeys = new Map();
  let activeScenarioId = initialActive;

  function persistIndex() {
    safeSet(store, STORAGE_KEY, JSON.stringify({
      version: SCHEMA_VERSION,
      activeScenarioId,
      meta: Object.fromEntries(meta.entries()),
    }));
  }

  return {
    getActiveScenarioId() {
      return activeScenarioId;
    },
    setActiveScenarioId(scenarioId) {
      if (!scenarioIds.has(scenarioId) || activeScenarioId === scenarioId) return;
      activeScenarioId = scenarioId;
      persistIndex();
    },
    save(slot) {
      if (!isValidSlot(slot, scenarioIds)) return false;
      const id = slot.scenarioId;
      const g = slot.game;
      const nextSig = `${slot.seed}:${g.monthIndex}:${Boolean(g.finished)}:${g.monthResults?.length ?? 0}`;
      const prevRun = runKeys.get(id);
      if (!prevRun || prevRun.gameRef !== g || prevRun.sig !== nextSig || !runJson.has(id)) {
        const serializedRun = JSON.stringify(compactGame(slot));
        runJson.set(id, serializedRun);
        runKeys.set(id, { gameRef: g, sig: nextSig });
        safeSet(store, RUN_KEY_PREFIX + id, serializedRun);
      }
      const serializedDraft = JSON.stringify(buildDraft(slot));
      draftJson.set(id, serializedDraft);
      safeSet(store, DRAFT_KEY_PREFIX + id, serializedDraft);

      const prevMeta = meta.get(id);
      const nextFinished = Boolean(g.finished);
      const indexChanged = !prevMeta || prevMeta.monthIndex !== g.monthIndex || prevMeta.finished !== nextFinished || activeScenarioId !== id;
      meta.set(id, { monthIndex: g.monthIndex, finished: nextFinished });
      activeScenarioId = id;
      if (indexChanged) persistIndex();
      return true;
    },
    load(scenarioId) {
      if (!scenarioIds.has(scenarioId) || !meta.has(scenarioId)) return null;
      const runRaw = runJson.get(scenarioId) ?? safeGet(store, RUN_KEY_PREFIX + scenarioId);
      const draftRaw = draftJson.get(scenarioId) ?? safeGet(store, DRAFT_KEY_PREFIX + scenarioId);
      if (!runRaw || !draftRaw) return null;
      try {
        const game = rehydrateGame(JSON.parse(runRaw));
        const draft = JSON.parse(draftRaw);
        const slot = {
          scenarioId: draft.scenarioId,
          seed: draft.seed,
          game,
          decision: draft.decision,
          depth: draft.depth === 'deep' ? 'deep' : 'simple',
          stage: Math.max(1, Math.min(6, Number(draft.stage) || 1)),
          comparison: draft.comparison || {},
          selectedNodeId: draft.selectedNodeId || null,
          lastMonthResult: draft.extraLastMonthResult ?? game?.monthResults?.at(-1) ?? null,
        };
        if (slot.scenarioId !== scenarioId || !isValidSlot(slot, scenarioIds)) return null;
        return slot;
      } catch {
        return null;
      }
    },
    clear(scenarioId) {
      const hadMeta = meta.delete(scenarioId);
      const hadRun = runJson.delete(scenarioId);
      const hadDraft = draftJson.delete(scenarioId);
      runKeys.delete(scenarioId);
      const had = hadMeta || hadRun || hadDraft;
      if (had) {
        safeRemove(store, RUN_KEY_PREFIX + scenarioId);
        safeRemove(store, DRAFT_KEY_PREFIX + scenarioId);
        persistIndex();
      }
      return had;
    },
    getBadge(scenarioId, currentActiveId) {
      if (scenarioId === currentActiveId) return '';
      const info = meta.get(scenarioId);
      if (!info) return '';
      if (info.finished) return '✓';
      if (info.monthIndex > 0) return `M${info.monthIndex + 1}`;
      return 'Draft';
    },
    hasProgress(scenarioId) {
      return meta.has(scenarioId);
    },
    hasAnySaved() {
      return meta.size > 0;
    },
  };
}

function resolveClosedMonthResults(game, lastMonthResult = null) {
  const byIdx = new Map();
  if (Array.isArray(game?.monthResults)) {
    for (const mr of game.monthResults) {
      if (mr?.player && Number.isInteger(mr.monthIdx)) byIdx.set(mr.monthIdx, mr);
    }
  }
  if (lastMonthResult?.player && Number.isInteger(lastMonthResult.monthIdx) && !byIdx.has(lastMonthResult.monthIdx)) {
    byIdx.set(lastMonthResult.monthIdx, lastMonthResult);
  }
  const pLog = game?.human?.monthlyLog || [];
  const bLog = game?.bot?.monthlyLog || [];
  const dLog = game?.human?.decisionLog || [];
  let pCum = 0;
  let bCum = 0;
  const pSeries = [];
  const bSeries = [];
  const mNames = game?.monthNames || MONTH_NAMES;
  for (let m = 0; m < pLog.length; m += 1) {
    const pRow = pLog[m];
    const bRow = bLog[m] || pRow;
    pCum += pRow.ebtEur || 0;
    bCum += bRow.ebtEur || 0;
    pSeries.push(pCum);
    bSeries.push(bCum);
    if (!byIdx.has(m)) {
      const dec = dLog[m] || { id: pRow.decId || `DEC-${String(m + 1).padStart(2, '0')}`, status: pRow.status || 'ON_TARGET', note: '' };
      byIdx.set(m, {
        monthIdx: m, monthLabel: mNames[m], player: pRow, bot: bRow, decisionPostMortem: dec,
        vintageSummary: game?.human?.vintage ? summarizeVintageMetrics(game.human.vintage, game.domainId || 'consumer_goods') : null,
        salesTotal: pRow.consensusTotal, planEbtEur: dec.projectedEbtEur ?? pRow.ebtEur,
        ebtDeltaVsPlanEur: dec.deltaEbtEur ?? 0, ebtDeltaVsBotEur: pRow.ebtEur - bRow.ebtEur,
        stockoutUnits: 0, liquidatedUnits: 0, trustBefore: pRow.trust ?? 72,
        salesWeightPct: dec.salesWeightPct ?? 40, autoDebias: Boolean(pRow.autoDebias),
        cumPlayerEbtSeries: [...pSeries], cumBotEbtSeries: [...bSeries],
        nextMonthLabel: m >= 11 ? null : mNames[m + 1], isFinalMonth: m >= 11,
      });
    }
  }
  return [...byIdx.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
}

export function syncMonthCloseModal(rootEl, ui, { renderMonthCloseModal, saveSkipRecapsPref }) {
  const prevHost = rootEl.querySelector('#mc-modal-host');
  prevHost?._mcCleanup?.();
  prevHost?.remove();
  if (!ui.showMonthClose) return;
  const allMonthResults = resolveClosedMonthResults(ui.game, ui.lastMonthResult);
  const activeRes = (Number.isInteger(ui.inspectMonthIdx) && allMonthResults.find((r) => r.monthIdx === ui.inspectMonthIdx))
    || ui.lastMonthResult || allMonthResults.at(-1);
  if (!activeRes) return;
  const isHistoricalView = Boolean(
    ui.isHistoricalModal || (Number.isInteger(ui.inspectMonthIdx) && ui.inspectMonthIdx !== ui.lastMonthResult?.monthIdx),
  );
  const host = Object.assign(document.createElement('div'), { id: 'mc-modal-host' });
  rootEl.appendChild(host);
  renderMonthCloseModal(host, activeRes, {
    skipRecaps: ui.skipRecaps,
    isHistoricalView,
    allMonthResults,
    onSelectMonth: (idx) => { ui.inspectMonthIdx = idx; syncMonthCloseModal(rootEl, ui, { renderMonthCloseModal, saveSkipRecapsPref }); },
    onToggleSkip: (v) => { ui.skipRecaps = v; saveSkipRecapsPref(v); },
    onContinue: () => {
      const wasHist = ui.isHistoricalModal;
      ui.showMonthClose = false;
      ui.inspectMonthIdx = null;
      ui.isHistoricalModal = false;
      host._mcCleanup?.();
      host.remove();
      if (!wasHist) window.scrollTo(0, 0);
    },
  });
}
