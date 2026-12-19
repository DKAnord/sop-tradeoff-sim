/**
 * ChainCraft — Per-Scenario Saved Run Sessions & Mid-Run Reset Protection
 * Preserves independent scenario progress in memory + localStorage so switching
 * scenarios never silently resets an active 12-month IBP run.
 */

import { MONTH_NAMES } from '../engine/ibp-cycle.mjs';
import { iconSvg } from './icons.mjs';
import { escapeHtml } from './format.mjs';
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

function cloneJson(value) {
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
 * Format a compact month status label (e.g. "Mar" or "Done").
 */
export function formatRunMonthLabel(game) {
  if (!game) return 'Jan';
  if (game.finished) return 'Done';
  return MONTH_NAMES[Math.max(0, Math.min(11, game.monthIndex))] || 'Jan';
}

export const parseValidSeed = (raw) => {
  const s = String(raw ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n >= 1 && n <= 99999 ? n : null;
};

export function buildMonthTrackHtml(game) {
  const pips = MONTH_NAMES.map((label, idx) => {
    const isShock = Boolean(game.scenario.shocksByMonth?.[idx]);
    const cls = idx < game.monthIndex ? 'is-done' : idx === game.monthIndex ? 'is-current' : '';
    const st = idx < game.monthIndex ? 'completed' : idx === game.monthIndex ? 'current' : 'upcoming';
    return `<div class="month-pip ${cls}${isShock ? ' is-shock' : ''}" title="${label}${isShock ? ' — Shock event' : ''}" aria-label="${label} (${st}${isShock ? ', shock event' : ''})">${label}</div>`;
  }).join('');
  return `<div class="month-track" aria-label="12 month progress">${pips}</div>`;
}

export function buildShockBannerHtml(shock, activeOptId) {
  if (!shock) return '';
  const opts = shock.options.map((o) => `<button type="button" class="shock-option ${o.id === activeOptId ? 'is-selected' : ''}" data-shock-opt="${escapeHtml(o.id)}" aria-pressed="${o.id === activeOptId}"><strong style="font-size:0.82rem">${escapeHtml(o.label)}</strong><span style="font-size:0.8rem;color:var(--ink-secondary)">${escapeHtml(o.detail)}</span></button>`).join('');
  return `<div class="shock-banner ${shock.severity === 'risk' ? 'is-risk' : ''}" role="region" aria-label="Active supply chain shock"><div class="lever-top" style="flex-wrap:wrap;gap:8px"><strong style="font-size:0.96rem;display:inline-flex;align-items:center;gap:7px">${iconSvg('alert', 17)} ${escapeHtml(shock.title)}</strong><span class="badge ${shock.severity === 'risk' ? 'badge-risk' : 'badge-warn'}">${escapeHtml(shock.badge)}</span></div><p style="font-size:0.84rem;line-height:1.45">${escapeHtml(shock.summary)}</p><div class="shock-options">${opts}</div></div>`;
}

export function bindMetaBarEvents(rootEl, ui, {
  hasMidRunProgress, armConfirm, switchScenario, startRun, onReopenLast,
}) {
  rootEl.querySelectorAll('[data-scenario]').forEach((btn) => btn.addEventListener('click', () => switchScenario(btn.dataset.scenario)));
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
    if (hasMidRunProgress() && !window.confirm(`Start a new run with seed ${parsed}? Your saved progress in ${MONTH_NAMES[ui.game.monthIndex]} will reset.`)) {
      e.target.value = String(ui.seed);
      return;
    }
    startRun(ui.scenarioId, parsed);
  });
  rootEl.querySelector('#gm-shuffle')?.addEventListener('click', () => {
    if (hasMidRunProgress() && ui.confirmAction !== 'shuffle') { armConfirm('shuffle'); return; }
    startRun(ui.scenarioId, Math.floor(1000 + Math.random() * 8999));
  });
  rootEl.querySelector('#gm-restart')?.addEventListener('click', () => {
    if (hasMidRunProgress() && ui.confirmAction !== 'restart') { armConfirm('restart'); return; }
    startRun(ui.scenarioId, ui.seed);
  });
  rootEl.querySelector('#mc-reopen-last')?.addEventListener('click', onReopenLast);
  rootEl.querySelector('#gm-notice-dismiss')?.addEventListener('click', () => {
    ui.sessionNotice = '';
    rootEl.querySelector('#gm-session-notice')?.remove();
  });
}

/**
 * Build the scenario/seed meta bar HTML with saved-run badges, 2-step mid-run
 * reset confirmation, last-month re-open chip, and optional switch notice.
 */
export function buildMetaBarHtml(ui, scenarios, sessionStore, { confirmAction = null } = {}) {
  const scBtns = scenarios.map((sc) => {
    const act = ui.scenarioId === sc.id;
    const badge = sessionStore.getBadge(sc.id, ui.scenarioId);
    const badgeHtml = badge ? `<span class="pill-progress" aria-hidden="true">${escapeHtml(badge)}</span>` : '';
    const ariaExtra = act ? ' (active)' : badge === '✓' ? ' (completed run saved)' : badge ? ` (saved at Month ${badge.slice(1)})` : '';
    return `<button type="button" class="pill-btn ${act ? 'is-active' : ''}" data-scenario="${escapeHtml(sc.id)}" aria-pressed="${act}" aria-label="${escapeHtml(sc.name)}${ariaExtra}" title="${escapeHtml(sc.subtitle)}${ariaExtra}">${escapeHtml(sc.name)}${badgeHtml}</button>`;
  }).join('');

  const shuffleArmed = confirmAction === 'shuffle';
  const restartArmed = confirmAction === 'restart';
  const lastChip = buildLastMonthChip(ui.lastMonthResult);
  const noticeHtml = ui.sessionNotice
    ? `<div class="mc-session-notice" id="gm-session-notice" role="status" aria-live="polite"><span>${escapeHtml(ui.sessionNotice)}</span><button type="button" class="mc-notice-dismiss" id="gm-notice-dismiss" aria-label="Dismiss notice">×</button></div>`
    : '';

  return `<div class="exec-meta-bar"><div class="scenario-picker-row" role="group" aria-label="Game scenarios">${scBtns}</div><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">${lastChip}<label for="gm-seed-input" style="font-size:0.8rem;font-weight:620;color:var(--ink-muted)">Seed</label><input id="gm-seed-input" type="number" min="1" max="99999" step="1" inputmode="numeric" value="${ui.seed}" class="field-input field-input-seed tabular${ui.seedError ? ' is-invalid' : ''}" aria-describedby="gm-seed-error" aria-invalid="${Boolean(ui.seedError)}" /><button type="button" class="btn btn-sm${shuffleArmed ? ' btn-confirm' : ''}" id="gm-shuffle" title="${shuffleArmed ? 'Click again to discard active run and shuffle seed' : 'Shuffle deterministic seed'}">${shuffleArmed ? 'Confirm Shuffle?' : 'Shuffle'}</button><button type="button" class="btn btn-sm${restartArmed ? ' btn-confirm' : ''}" id="gm-restart" title="${restartArmed ? 'Click again to reset this scenario to Jan' : 'Restart this scenario'}">${iconSvg('reset', 14)} ${restartArmed ? 'Confirm Restart?' : 'Restart'}</button><span id="gm-seed-error" class="field-error" role="alert"${ui.seedError ? '' : ' hidden'}>${escapeHtml(ui.seedError || '')}</span></div></div>${noticeHtml}`;
}
