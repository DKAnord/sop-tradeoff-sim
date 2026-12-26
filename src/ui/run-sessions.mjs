/**
 * ChainCraft — Per-Scenario Saved Run Sessions & Month History Helpers
 * Preserves independent scenario progress in memory + localStorage, powers fresh
 * probabilistic runs vs deterministic seed replays, and wires clickable closed-month recaps.
 */

import { MONTH_NAMES } from '../engine/ibp-cycle.mjs';
import { summarizeVintageMetrics } from '../engine/vintage-fva.mjs';

export {
  buildChallengeUrl, copyShareUrlToClipboard, decodeChallengeUrl,
  encodeChallengeHash, parseValidSeed, stripPackFromHash,
} from './challenge-url.mjs';
export {
  bindMetaBarEvents, bindMissionStrip, buildAdvActivePill,
  buildCompactMissionStripHtml, buildMetaBarHtml, buildMonthTrackHtml,
  buildRiskRadarPillHtml, buildScoreboardRows, buildShockBannerHtml,
  formatRunMonthLabel,
} from './run-mission-strip.mjs';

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
