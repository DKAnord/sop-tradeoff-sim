/**
 * ChainCraft — Per-Scenario Saved Run Sessions, Risk Radar & Month History Helpers
 * Preserves independent scenario progress in memory + localStorage, powers fresh
 * probabilistic runs vs deterministic seed replays, and wires clickable closed-month recaps.
 */

import { isFashionScenario } from '../engine/domain-packs.mjs';
import { MONTH_NAMES } from '../engine/ibp-cycle.mjs';
import { ALL_SCENARIOS, getShockForMonth, rollFreshRunSeed } from '../engine/shocks.mjs';
import { summarizeVintageMetrics } from '../engine/vintage-fva.mjs';
import { iconSvg } from './icons.mjs';
import { escapeHtml, formatCompactEur, formatPct, formatTons } from './format.mjs';
import { buildLastMonthChip } from './month-close.mjs';

const STORAGE_KEY = 'chaincraft_ibp_sessions_v1';
const SCHEMA_VERSION = 1;

function getSafeStorage(storageOverride) {
  if (storageOverride !== undefined) return storageOverride;
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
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

function readPersistedState(storage, scenarioIds) {
  const empty = { activeScenarioId: null, slots: {} };
  if (!storage) return empty;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== SCHEMA_VERSION || typeof parsed.slots !== 'object') return empty;
    const slots = {};
    for (const [id, slot] of Object.entries(parsed.slots || {})) {
      if (id === slot?.scenarioId && isValidSlot(slot, scenarioIds)) slots[id] = slot;
    }
    const activeScenarioId = typeof parsed.activeScenarioId === 'string' && scenarioIds.has(parsed.activeScenarioId)
      ? parsed.activeScenarioId
      : null;
    return { activeScenarioId, slots };
  } catch {
    return empty;
  }
}

export function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Create an isolated per-scenario run session store backed by localStorage.
 */
export function createSessionStore(scenarios, { storage } = {}) {
  const scenarioIds = new Set((scenarios || []).map((s) => s.id));
  const store = getSafeStorage(storage);
  const initial = readPersistedState(store, scenarioIds);
  const slots = new Map(Object.entries(initial.slots));
  let activeScenarioId = initial.activeScenarioId;

  function persist() {
    if (!store) return;
    try {
      const payload = {
        version: SCHEMA_VERSION,
        activeScenarioId,
        slots: Object.fromEntries(slots.entries()),
      };
      store.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      /* ignore quota / privacy-mode storage errors */
    }
  }

  return {
    getActiveScenarioId() {
      return activeScenarioId;
    },
    setActiveScenarioId(scenarioId) {
      if (!scenarioIds.has(scenarioId)) return;
      activeScenarioId = scenarioId;
      persist();
    },
    save(slot) {
      if (!isValidSlot(slot, scenarioIds)) return false;
      const cloned = cloneJson({
        scenarioId: slot.scenarioId,
        seed: slot.seed,
        game: slot.game,
        decision: slot.decision,
        depth: slot.depth === 'deep' ? 'deep' : 'simple',
        stage: Math.max(1, Math.min(6, Number(slot.stage) || 1)),
        adoptedPackageId: slot.adoptedPackageId || null,
        selectedNodeId: slot.selectedNodeId || null,
        lastMonthResult: slot.lastMonthResult || null,
      });
      slots.set(slot.scenarioId, cloned);
      activeScenarioId = slot.scenarioId;
      persist();
      return true;
    },
    load(scenarioId) {
      const slot = slots.get(scenarioId);
      return slot ? cloneJson(slot) : null;
    },
    clear(scenarioId) {
      const had = slots.delete(scenarioId);
      if (had) persist();
      return had;
    },
    getBadge(scenarioId, currentActiveId) {
      if (scenarioId === currentActiveId) return '';
      const slot = slots.get(scenarioId);
      if (!slot?.game) return '';
      if (slot.game.finished) return '✓';
      if (slot.game.monthIndex > 0) return `M${slot.game.monthIndex + 1}`;
      return '';
    },
    hasProgress(scenarioId) {
      const slot = slots.get(scenarioId);
      return Boolean(slot?.game && (slot.game.monthIndex > 0 || slot.game.finished));
    },
    hasAnySaved() {
      return slots.size > 0;
    },
  };
}

/**
 * Format a compact month status label (e.g. "Mar" / "Aug" or "Done").
 */
export function formatRunMonthLabel(game) {
  if (!game) return 'Jan';
  if (game.finished) return 'Done';
  const names = game.monthNames || MONTH_NAMES;
  return names[Math.max(0, Math.min(11, game.monthIndex))] || 'Jan';
}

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

/**
 * Return ordered closed-month results (synthesizing legacy localStorage slots if needed).
 */
export function resolveClosedMonthResults(game, lastMonthResult = null) {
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

/**
 * Mount or tear down the Month-Close modal (supports both turn-end & historical inspection).
 */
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

export function buildRiskRadarPillHtml(game) {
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
    const txt = odds !== null ? `Shock Hit (${odds}% odds)` : 'Shock Hit';
    return `<span class="risk-radar-pill is-high term-tap" data-term="risk_radar" role="button" tabindex="0" title="${escapeHtml(title)}" aria-label="Risk Radar: ${escapeHtml(txt)}. ${escapeHtml(title)}"><span class="status-dot" aria-hidden="true"></span><span>${escapeHtml(txt)}</span></span>`;
  }
  const pct = Math.round(Number(risk.riskPct) || 0);
  const lvl = risk.riskLevel === 'high' ? 'is-high' : risk.riskLevel === 'elevated' ? 'is-elevated' : 'is-low';
  const txt = `Odds: ${pct}% Risk`;
  return `<span class="risk-radar-pill ${lvl} term-tap" data-term="risk_radar" role="button" tabindex="0" title="${escapeHtml(title)}" aria-label="Risk Radar: ${escapeHtml(txt)}. ${escapeHtml(title)}"><span class="status-dot" aria-hidden="true"></span><span>${escapeHtml(txt)}</span></span>`;
}

export function buildMonthTrackHtml(game) {
  const names = game?.monthNames || MONTH_NAMES;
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
      return `<div class="month-pip is-current${hasShockNow ? ' is-shock' : ''}${gateCls}" title="${label}${hasShockNow ? ' — Shock event' : ''}${gateNote}" aria-label="${label} (current${hasShockNow ? ', shock event' : ''}${gateNote})">${label}</div>`;
    }
    const rp = game.scenario.monthlyRiskProfile?.[idx];
    const hiCls = rp?.riskLevel === 'high' ? ' is-high-risk' : '';
    const title = rp ? `${label} — ${Math.round(rp.riskPct)}% disruption risk (${rp.primaryThreat})${gateNote}` : `${label}${gateNote}`;
    const aria = rp ? `${label} (upcoming, ${Math.round(rp.riskPct)}% disruption risk${gateNote})` : `${label} (upcoming${gateNote})`;
    if (isGate || rp?.riskLevel === 'high') {
      const termId = isGate ? 'clearance_gate' : 'high_risk_month';
      return `<button type="button" class="month-pip${hiCls}${gateCls}" data-term="${termId}" title="${escapeHtml(title)} — tap to explain" aria-label="${escapeHtml(aria)}">${label}</button>`;
    }
    return `<div class="month-pip${hiCls}${gateCls}" title="${escapeHtml(title)}" aria-label="${escapeHtml(aria)}">${label}</div>`;
  }).join('');
  const legendHtml = `<div class="month-track-legend" aria-label="Calendar border legend">
    <span class="legend-chip"><span class="legend-swatch is-now"></span>Current</span>
    <span class="legend-chip term-tap" data-term="clearance_gate" role="button" tabindex="0"><span class="legend-swatch is-gate"></span>${isFashion ? 'Jan/Jul 140k Clearance Gate' : 'Nov–Dec Peak Close Gate'}</span>
    <span class="legend-chip term-tap" data-term="high_risk_month" role="button" tabindex="0"><span class="legend-swatch is-risk"></span>High Disruption Risk</span>
  </div>`;
  return `<div class="month-track" aria-label="12 month progress">${pips}</div>${legendHtml}`;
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
  hasMidRunProgress, armConfirm, switchScenario, startRun, onReopenLast, onInspectMonth, onOpenMenu,
}) {
  rootEl.querySelectorAll('[data-scenario]').forEach((btn) => btn.addEventListener('click', () => switchScenario(btn.dataset.scenario)));
  rootEl.querySelectorAll('[data-open-month]').forEach((btn) => btn.addEventListener('click', () => onInspectMonth?.(Number(btn.dataset.openMonth))));
  rootEl.querySelector('#gm-open-menu')?.addEventListener('click', () => onOpenMenu?.());
  const seedInput = rootEl.querySelector('#gm-seed-input');
  const seedErr = rootEl.querySelector('#gm-seed-error');
  const setSeedErr = (msg) => {
    ui.seedError = msg;
    if (seedErr) { seedErr.textContent = msg; seedErr.hidden = !msg; }
    if (seedInput) { seedInput.setAttribute('aria-invalid', String(Boolean(msg))); seedInput.classList.toggle('is-invalid', Boolean(msg)); }
  };
  seedInput?.addEventListener('input', (e) => {
    if (!e.target.validity?.badInput && parseValidSeed(e.target.value) !== null) setSeedErr('');
  });
  seedInput?.addEventListener('change', (e) => {
    const parsed = e.target.validity?.badInput ? null : parseValidSeed(e.target.value);
    if (parsed === null) { e.target.value = String(ui.seed); setSeedErr(`Enter integer 1–99,999 (kept ${ui.seed}).`); return; }
    if (parsed === ui.seed) return;
    if (hasMidRunProgress() && !window.confirm(`Start a new run with seed ${parsed}? Your saved progress in ${formatRunMonthLabel(ui.game)} will reset.`)) {
      e.target.value = String(ui.seed);
      return;
    }
    startRun(ui.scenarioId, parsed);
  });
  rootEl.querySelector('#gm-shuffle')?.addEventListener('click', () => {
    if (hasMidRunProgress() && ui.confirmAction !== 'shuffle') { armConfirm('shuffle'); return; }
    startRun(ui.scenarioId, rollFreshRunSeed(ui.seed));
  });
  rootEl.querySelector('#gm-restart')?.addEventListener('click', () => {
    if (hasMidRunProgress() && ui.confirmAction !== 'restart') { armConfirm('restart'); return; }
    startRun(ui.scenarioId, ui.seed);
  });
  rootEl.querySelector('#gm-share-challenge')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    const baseHref = typeof window !== 'undefined' ? window.location.href : 'http://localhost/';
    const shareUrl = buildChallengeUrl(baseHref, { scenarioId: ui.scenarioId, seed: ui.seed, depth: ui.depth });
    if (!shareUrl) return;
    try {
      if (typeof window !== 'undefined' && window.history?.replaceState) {
        const parsed = new URL(shareUrl);
        window.history.replaceState(null, '', `${parsed.pathname}${parsed.search}${parsed.hash}`);
      }
      globalThis.navigator?.clipboard?.writeText?.(shareUrl)?.catch?.(() => {});
    } catch { /* ignore clipboard errors in restricted contexts */ }
    if (btn) {
      const prevTxt = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => { if (btn.isConnected) btn.textContent = prevTxt; }, 1600);
    }
  });
  rootEl.querySelector('#mc-reopen-last')?.addEventListener('click', onReopenLast);
  rootEl.querySelector('#gm-notice-dismiss')?.addEventListener('click', () => {
    ui.sessionNotice = '';
    rootEl.querySelector('#gm-session-notice')?.remove();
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

/**
 * Build the scenario/seed meta bar HTML with Risk Radar pill, saved-run badges,
 * 2-step mid-run confirmation, last-month re-open chip, and optional multiplayer lock.
 */
export function buildMetaBarHtml(ui, scenarios, sessionStore, { confirmAction = null, mpLock = null } = {}) {
  const lockTitle = mpLock ? `Locked to Live Room ${mpLock.roomCode} (Seed ${mpLock.seed})` : '';
  const scBtns = scenarios.map((sc) => {
    const act = ui.scenarioId === sc.id;
    const badge = mpLock ? '' : sessionStore.getBadge(sc.id, ui.scenarioId);
    const badgeHtml = badge ? `<span class="pill-progress" aria-hidden="true">${escapeHtml(badge)}</span>` : '';
    const ariaExtra = act ? ' (active)' : badge === '✓' ? ' (completed run saved)' : badge ? ` (saved at Month ${badge.slice(1)})` : '';
    const titleTxt = mpLock ? lockTitle : `${sc.subtitle}${ariaExtra}`;
    const disAttr = mpLock ? ' disabled style="opacity:0.6;cursor:not-allowed"' : '';
    return `<button type="button" class="pill-btn ${act ? 'is-active' : ''}" data-scenario="${escapeHtml(sc.id)}" aria-pressed="${act}" aria-label="${escapeHtml(sc.name)}${ariaExtra}" title="${escapeHtml(titleTxt)}"${disAttr}>${escapeHtml(sc.name)}${badgeHtml}</button>`;
  }).join('');

  const shuffleArmed = !mpLock && confirmAction === 'shuffle';
  const restartArmed = !mpLock && confirmAction === 'restart';
  const radarPill = buildRiskRadarPillHtml(ui.game);
  const lastChip = buildLastMonthChip(ui.lastMonthResult);
  const noticeHtml = ui.sessionNotice
    ? `<div class="mc-session-notice" id="gm-session-notice" role="status" aria-live="polite"><span>${escapeHtml(ui.sessionNotice)}</span><button type="button" class="mc-notice-dismiss" id="gm-notice-dismiss" aria-label="Dismiss notice">×</button></div>`
    : '';
  const seedLockAttr = mpLock ? ` disabled title="${escapeHtml(lockTitle)}" style="opacity:0.6;cursor:not-allowed"` : '';
  const shuffleTitle = mpLock ? lockTitle : (shuffleArmed ? 'Click again to discard active run and start a fresh probabilistic run' : 'Start a fresh probabilistic run with new disruption odds and demand');
  const restartTitle = mpLock ? lockTitle : (restartArmed ? 'Click again to reset and replay this exact seed from Jan' : 'Replay this exact deterministic seed from Jan');

  return `<div class="exec-meta-bar"><div class="scenario-picker-row" role="group" aria-label="Game scenarios">${scBtns}</div><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">${radarPill}${lastChip}<div class="meta-seed-cluster"><label for="gm-seed-input" style="font-size:0.8rem;font-weight:620;color:var(--ink-muted)">Seed</label><input id="gm-seed-input" type="number" min="1" max="99999" step="1" inputmode="numeric" value="${ui.seed}" class="field-input field-input-seed tabular${ui.seedError ? ' is-invalid' : ''}" aria-describedby="gm-seed-error" aria-invalid="${Boolean(ui.seedError)}"${seedLockAttr} /><button type="button" class="btn btn-sm${shuffleArmed ? ' btn-confirm' : ''}" id="gm-shuffle" title="${escapeHtml(shuffleTitle)}"${mpLock ? ' disabled' : ''}>${shuffleArmed ? 'Confirm New Run?' : 'New Run'}</button><button type="button" class="btn btn-sm${restartArmed ? ' btn-confirm' : ''}" id="gm-restart" title="${escapeHtml(restartTitle)}"${mpLock ? ' disabled' : ''}>${iconSvg('reset', 14)} ${restartArmed ? 'Confirm Replay?' : 'Replay Seed'}</button></div><span id="gm-seed-error" class="field-error" role="alert"${ui.seedError ? '' : ' hidden'}>${escapeHtml(ui.seedError || '')}</span></div></div>${noticeHtml}`;
}

export const bindMissionStrip = bindMetaBarEvents;

/**
 * Compact single-line in-game mission strip reclaiming vertical space on mobile.
 */
export function buildCompactMissionStripHtml(ui, scenarios, { mpLock = null, advPill = '' } = {}) {
  const sc = (scenarios || []).find((s) => s.id === ui?.scenarioId) || ui?.game?.scenario;
  const scName = sc?.name || 'Balanced Year';
  const radarPill = buildRiskRadarPillHtml(ui?.game);
  const lastChip = buildLastMonthChip(ui?.lastMonthResult);
  const noticeHtml = ui?.sessionNotice
    ? `<div class="mc-session-notice" id="gm-session-notice" role="status" aria-live="polite"><span>${escapeHtml(ui.sessionNotice)}</span><button type="button" class="mc-notice-dismiss" id="gm-notice-dismiss" aria-label="Dismiss notice">×</button></div>`
    : '';
  const hintsOn = typeof document !== 'undefined' && document.documentElement?.classList?.contains('has-plain-hints');
  const helpControls = `<button type="button" class="btn btn-sm${hintsOn ? ' is-active' : ''}" id="gm-toggle-hints" aria-pressed="${Boolean(hintsOn)}" title="Toggle inline plain-English hints"><span class="hints-lbl">${hintsOn ? 'Hints: On' : 'Hints: Off'}</span></button><button type="button" class="btn btn-sm" data-open-glossary="horizon" title="Open Plain-English Terms &amp; Timing Guide">? Terms</button>`;
  const rightAction = mpLock
    ? `<span class="badge badge-neutral mp-mono" title="Locked to Live Room ${escapeHtml(mpLock.roomCode)} (Seed ${escapeHtml(String(mpLock.seed ?? ui?.seed ?? ''))})">ROOM ${escapeHtml(mpLock.roomCode)}</span>`
    : `<button type="button" class="btn btn-sm" id="gm-share-challenge" title="Copy shareable #challenge= link for this scenario and seed">Share Seed</button>${helpControls}<button type="button" class="btn btn-sm" id="gm-open-menu" title="Open Game Menu to switch mode, scenario, or seed">${iconSvg('sliders', 14)} <span>Game Menu</span></button>`;
  return `<div class="mission-strip" role="region" aria-label="Active mission status">
    <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0">
      <span class="badge badge-cobalt">${escapeHtml(scName)}</span>
      <span class="badge badge-neutral tabular">Seed #${escapeHtml(String(ui?.seed ?? ''))}</span>
      ${radarPill}${lastChip}${advPill}
    </div>
    <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;flex-shrink:0">${rightAction}</div>
  </div>${noticeHtml}`;
}
