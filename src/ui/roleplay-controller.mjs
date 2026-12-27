/**
 * ChainCraft — 5-Seat Functional Role-Play Turn & Lifecycle Controller
 * Coordinates Solo Role-Play (+ 4 AI Silo Peers) and Live Multi-Device Role-Play Tables:
 * per-seat policy carry-forward, shared draft updates, lock-in, and simultaneous reveal.
 */

import { ALL_SCENARIOS, getScenariosForDomain, getShockForMonth, rollFreshRunSeed } from '../engine/shocks.mjs';
import { summarizeIbpActor } from '../engine/game-eval.mjs';
import { createIbpGame, getDefaultMonthDecision } from '../engine/ibp-cycle.mjs';
import {
  SEAT_IDS, buildSiloVisibleSignals, getSeatAllowedKeys, isFogActiveForMonth, resolveRoleplayMonth,
} from '../engine/roleplay-silos.mjs';
import { parseValidSeed } from './run-sessions.mjs';
import { patchRoleplayTelemetry, renderRoleplayWorkbench } from './roleplay-workbench.mjs';

const PERSISTENT_KEYS = new Set([
  'tailCutPct', 'tailExitPace', 'npiGate', 'prepackRatio', 'customerPolicy',
  'customerPriorities', 'autoDebias', 'salesWeightPct', 'airChasePct',
  'proactiveOffloadPct', 'skuClearancePct', 'blindConsensus',
]);
const LAST_RUN_KEY = 'chaincraft_rp_last_run_v1';
function loadLastFinishedRun() {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(LAST_RUN_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function saveLastFinishedRun(val) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (val) sessionStorage.setItem(LAST_RUN_KEY, JSON.stringify(val));
    else sessionStorage.removeItem(LAST_RUN_KEY);
  } catch { /* ignore private-browsing / Node storage errors */ }
}
// Keep continuous slider edits below the relay budget (30 messages per 5s).
const DRAFT_THROTTLE_MS = 250;
const emptySeatMap = () => ({ portfolio: {}, sales: {}, operations: {}, logistics: {}, customer: {} });

function attachSelfSeats(res, selfSeatIds, labelPack = null) {
  if (!res?.monthResult) return res;
  const domainId = res.game?.domainId || res.roleplayReport?.domainId || 'consumer_goods';
  const nextReport = res.roleplayReport
    ? { ...res.roleplayReport, domainId, ...(labelPack ? { labelPack } : {}) }
    : res.roleplayReport;
  const nextMonthResult = {
    ...res.monthResult,
    rpSelfSeatIds: Array.isArray(selfSeatIds) ? [...selfSeatIds] : [],
    ...(nextReport ? { roleplayReport: nextReport } : {}),
  };
  let nextGame = res.game;
  const lastIdx = (res.game?.monthResults?.length || 0) - 1;
  if (lastIdx >= 0 && res.game?.monthResults) {
    if (Object.isFrozen(res.game.monthResults)) {
      const nextResults = [...res.game.monthResults];
      nextResults[lastIdx] = nextMonthResult;
      nextGame = { ...res.game, monthResults: nextResults };
    } else {
      res.game.monthResults[lastIdx] = nextMonthResult;
    }
  }
  return {
    ...res,
    game: nextGame,
    monthResult: nextMonthResult,
    ...(nextReport ? { roleplayReport: nextReport } : {}),
  };
}

function buildTeamSummary(res) {
  const act = summarizeIbpActor(res.game.human, res.game.domainId || 'consumer_goods');
  return {
    monthEbtEur: res.monthResult?.player?.ebtEur ?? 0, cumEbtEur: res.game.human.cumEbtEur,
    serviceLevelPct: act.serviceLevelPct, co2Tonnes: act.co2Tonnes, trust: res.game.human.trust,
    balancedScore: act.balancedScore, lastCollisionTitle: res.roleplayReport?.collision?.title || '',
  };
}

export function createRoleplayController({
  cockpit, mpClient, getCountdownSec, openModal, closeModal, leaveRoom, setAppMode, syncRules, syncTopbar,
} = {}) {
  let soloRp = null, activeSeatId = 'sales', activeDomainId = 'consumer_goods', draftMonthIdx = -1;
  let seatDrafts = emptySeatMap(), carryBySeat = emptySeatMap();
  let soloTouchedSeats = new Set(), soloPlayedSeats = new Set(), optimisticLocked = new Set();
  const pendingDrafts = new Map(), sharedSeats = new Set();
  let autoSubmittedMonth = -1, draftTimer = 0, lastRenderSig = '', submissionError = '';
  let lastFinishedRun = loadLastFinishedRun();
  let mpFogOverrideUsed = false;
  const setLastFinishedRun = (val) => { lastFinishedRun = val; saveLastFinishedRun(val); };
  const oppositeFogMode = (mode) => (mode === 'integrated' ? 'siloed' : 'integrated');

  const clearDraftTimer = () => { if (draftTimer) { clearTimeout(draftTimer); draftTimer = 0; } pendingDrafts.clear(); };
  const isSoloActive = () => Boolean(soloRp);
  const isMultiplayerRoleplay = (inMpMatch = true) => {
    const room = mpClient.getState().room;
    return Boolean(inMpMatch && !soloRp && room && room.phase !== 'lobby' && room.config?.matchType === 'roleplay');
  };
  const isActive = (inMpMatch = true) => isSoloActive() || isMultiplayerRoleplay(inMpMatch);
  const roomSignature = room => JSON.stringify([room.currentMonth, room.fogActive, room.seats, room.lockedSeats]);
  const lockedSeatIds = room => new Set([...(room?.lockedSeats || []), ...optimisticLocked]);
  const submitDrafts = (month, seats) => mpClient.submitRoleTurn(month, Object.fromEntries(seats.map(id => [id, seatDrafts[id]])));
  const getMpSelfSeats = (room, selfId) => (room?.seats && selfId ? SEAT_IDS.filter((s) => room.seats[s] === selfId) : []);
  const visibleDrafts = (room, mySeats) => ({
    ...room?.roleDrafts,
    ...Object.fromEntries(mySeats.map(id => {
      const confirmed = room?.lockedSeats?.includes(id) ? room.roleDrafts?.[id] : null;
      return [id, confirmed ?? seatDrafts[id]];
    })),
  });
  const getSoloSelfSeats = () => (soloRp ? [...new Set([...soloTouchedSeats, soloRp.primarySeatId, activeSeatId])].filter((s) => SEAT_IDS.includes(s)) : []);

  function recordPersistentCarry(seatId, patch = {}) {
    const allowed = getSeatAllowedKeys(seatId, activeDomainId);
    if (!allowed.length || !patch || typeof patch !== 'object') return;
    const next = { ...(carryBySeat[seatId] || {}) };
    for (const k of allowed) {
      if (PERSISTENT_KEYS.has(k) && patch[k] !== undefined) {
        next[k] = k === 'customerPriorities' && patch[k] && typeof patch[k] === 'object' ? { ...patch[k] } : patch[k];
      }
    }
    carryBySeat[seatId] = next;
  }

  function initMonthDrafts(game) {
    if (!game || game.finished) return;
    activeDomainId = game.domainId || 'consumer_goods';
    const m = Math.max(0, Math.min(11, Number(game.monthIndex) || 0));
    const base = getDefaultMonthDecision(game), shockOpt0 = getShockForMonth(game.scenario, m)?.options?.[0]?.id ?? null;
    const nextDrafts = {};
    for (const sid of SEAT_IDS) {
      const allowed = getSeatAllowedKeys(sid, activeDomainId), carried = carryBySeat[sid] || {};
      const patch = Object.fromEntries(allowed.map((k) => [k, base[k]]));
      for (const k of allowed) {
        if (PERSISTENT_KEYS.has(k) && carried[k] !== undefined) patch[k] = k === 'customerPriorities' ? { ...carried[k] } : carried[k];
      }
      if (allowed.includes('opsResponseId')) patch.opsResponseId = null;
      if (allowed.includes('shockOptionId')) patch.shockOptionId = shockOpt0;
      nextDrafts[sid] = { seatId: sid, patch, rationaleId: '', rationaleText: '' };
    }
    sharedSeats.clear();
    submissionError = '';
    seatDrafts = nextDrafts; draftMonthIdx = m;
    soloTouchedSeats.clear(); optimisticLocked.clear();
  }

  const ensureDrafts = (game) => { if (game && !game.finished && draftMonthIdx !== game.monthIndex) initMonthDrafts(game); };

  function resetMatchState(initialSeat = 'sales') {
    clearDraftTimer();
    activeSeatId = SEAT_IDS.includes(initialSeat) ? initialSeat : 'sales';
    draftMonthIdx = -1; seatDrafts = emptySeatMap(); carryBySeat = emptySeatMap();
    soloTouchedSeats.clear(); soloPlayedSeats = new Set([activeSeatId]);
    optimisticLocked.clear(); autoSubmittedMonth = -1; lastRenderSig = ''; submissionError = '';
    mpFogOverrideUsed = false;
  }

  // Publish every held role on entry to a shared round, including unchanged
  // carry-over decisions. No need to touch a slider before others see the plan.
  function syncSharedSeats(room, mySeats, fogActive) {
    if (fogActive) {
      sharedSeats.clear();
      clearDraftTimer();
      return;
    }
    for (const id of sharedSeats) {
      if (!mySeats.includes(id)) {
        sharedSeats.delete(id);
        pendingDrafts.delete(id);
      }
    }
    if (room.currentMonth !== draftMonthIdx) return;
    for (const id of mySeats) {
      if (sharedSeats.has(id) || room.lockedSeats?.includes(id)) continue;
      sharedSeats.add(id);
      scheduleWireDraft(draftMonthIdx, id, seatDrafts[id]);
    }
  }

  function scheduleWireDraft(monthIndex, seatId, draftPayload) {
    pendingDrafts.set(seatId, { monthIndex, seatId, draftPayload });
    if (draftTimer) return;
    draftTimer = setTimeout(() => {
      draftTimer = 0;
      const { room } = mpClient.getState();
      if (room?.phase === 'playing' && !room.fogActive) {
        for (const item of pendingDrafts.values()) {
          if (Number(room.currentMonth) === item.monthIndex) mpClient.sendRoleDraft(item.monthIndex, item.seatId, item.draftPayload);
        }
      }
      pendingDrafts.clear();
    }, DRAFT_THROTTLE_MS);
  }

  function storeSeatDraft(payload, markSoloTouched = false) {
    const sid = SEAT_IDS.includes(payload?.seatId) ? payload.seatId : activeSeatId;
    const prev = seatDrafts[sid] || { seatId: sid, patch: {} };
    const patch = { ...(prev.patch || {}), ...(payload?.patch || {}) };
    const rationaleId = payload?.rationaleId ?? prev.rationaleId ?? '';
    const rationaleText = payload?.rationaleText ?? prev.rationaleText ?? '';
    seatDrafts[sid] = { seatId: sid, patch, rationaleId, rationaleText };
    recordPersistentCarry(sid, patch);
    if (markSoloTouched && soloRp) soloTouchedSeats.add(sid);
    return seatDrafts[sid];
  }

  function startSoloMatch({ scenarioId, seed, fogMode = 'siloed', initialSeatId = 'sales', horizonMonths = 12 } = {}) {
    const sc = ALL_SCENARIOS.find((s) => s.id === scenarioId) || ALL_SCENARIOS[0];
    const cleanSeed = parseValidSeed(seed) ?? sc.defaultSeed;
    const seatId = SEAT_IDS.includes(initialSeatId) ? initialSeatId : 'sales';
    const cleanHorizon = Number(horizonMonths) === 6 ? 6 : 12;
    cockpit.backupSoloSession();
    soloRp = {
      scenarioId: sc.id, seed: cleanSeed, fogOverride: null, fogOverrideUsed: false, primarySeatId: seatId,
      horizonMonths: cleanHorizon,
      fogMode: ['workshop_arc', 'siloed', 'integrated'].includes(fogMode) ? fogMode : 'siloed',
    };
    resetMatchState(seatId);
    closeModal?.(); syncRules?.(); setAppMode?.('game');
    cockpit.enterMpMatch({ scenarioId: sc.id, seed: cleanSeed, horizonMonths: cleanHorizon, targetMonth: 0, forceSimple: false });
    syncTopbar?.();
  }

  function exitSoloMatch({ restoreBackup = true } = {}) {
    if (!soloRp) return;
    soloRp = null; clearDraftTimer(); resetMatchState('sales'); syncRules?.();
    if (restoreBackup) cockpit.exitMpMatch();
    syncTopbar?.();
  }

  function swapSoloSeat(seatId) {
    if (!soloRp || !SEAT_IDS.includes(seatId)) return;
    soloTouchedSeats.clear(); soloRp.primarySeatId = seatId; activeSeatId = seatId; soloPlayedSeats.add(seatId);
    if (!cockpit.getRunInfo().finished) cockpit.rerender();
  }

  function enterMultiplayerRoom(room, selfId, { targetMonth = 0 } = {}) {
    soloRp = null;
    resetMatchState(getMpSelfSeats(room, selfId)[0] || 'sales');
    if (!(targetMonth > 0)) return null;
    const cfg = room?.config || {}, sc = ALL_SCENARIOS.find((s) => s.id === cfg.scenarioId) || ALL_SCENARIOS[0];
    const cleanHorizon = Number(cfg.horizonMonths) === 6 ? 6 : 12;
    let g = createIbpGame({ scenarioId: sc.id, seed: parseValidSeed(cfg.seed) ?? sc.defaultSeed, horizonMonths: cleanHorizon });
    activeDomainId = g.domainId;
    while (g.monthIndex < Math.min(cleanHorizon, Math.max(0, Number(targetMonth) || 0)) && !g.finished) {
      const turn = room.roleHistory[g.monthIndex];
      g = resolveRoleplayMonth(g, turn.patches, { fogActive: turn.fogWasActive }).game;
      for (const [id, patch] of Object.entries(turn.patches)) recordPersistentCarry(id, patch);
    }
    return g;
  }

  function handleLockSeat(payload, game) {
    ensureDrafts(game);
    const saved = storeSeatDraft(payload, Boolean(soloRp)), mIdx = game.monthIndex;
    if (soloRp) {
      const owned = getSoloSelfSeats();
      owned.forEach((s) => soloPlayedSeats.add(s));
      const rawRes = resolveRoleplayMonth(game, Object.fromEntries(owned.map((s) => [s, seatDrafts[s]])), {
        fogActive: isFogActiveForMonth(soloRp, mIdx),
        seatHolders: Object.fromEntries(owned.map((s) => [s, 'You'])),
      });
      const res = attachSelfSeats(rawRes, owned, cockpit.getLabelPack?.() || null);
      soloRp.primarySeatId = saved.seatId; activeSeatId = saved.seatId;
      if (!res.game.finished) initMonthDrafts(res.game);
      cockpit.applyMpCommittedTurn(res, {}, { openModal: true });
      return;
    }
    const st = mpClient.getState(), room = st.room;
    if (!room || room.phase !== 'playing') return;
    submissionError = '';
    pendingDrafts.delete(saved.seatId);
    optimisticLocked.add(saved.seatId);
    const mySeats = getMpSelfSeats(room, st.playerId);
    const lockedSet = lockedSeatIds(room);
    mpClient.submitRoleTurn(mIdx, { [saved.seatId]: saved });
    if (cockpit.getRunInfo().monthIndex !== mIdx) return;
    if (mySeats.length > 1) {
      const nextSeat = mySeats.find((id) => id !== saved.seatId && !lockedSet.has(id));
      if (nextSeat) activeSeatId = nextSeat;
    }
    cockpit.rerender();
  }

  function handleRoleMonthRevealed({ monthIndex, seatSubmissions, fogWasActive, room }) {
    const info = cockpit.getRunInfo();
    if (soloRp || info.finished || info.monthIndex !== monthIndex) return;
    clearDraftTimer(); optimisticLocked.clear(); autoSubmittedMonth = -1;
    const st = mpClient.getState(), byId = new Map((room?.players || []).map((p) => [p.playerId, p])), seatHolders = {};
    for (const sid of SEAT_IDS) {
      const pid = room?.seats?.[sid], pl = pid ? byId.get(pid) : null;
      if (pl) seatHolders[sid] = { name: pl.name || 'Planner', playerId: pid };
    }
    const rawRes = resolveRoleplayMonth(info.game, seatSubmissions || {}, { fogActive: Boolean(fogWasActive), seatHolders });
    for (const sr of rawRes.roleplayReport?.seatReports || []) if (!sr.isAi && sr.patch) recordPersistentCarry(sr.seatId, sr.patch);
    const mySeats = getMpSelfSeats(room, st.playerId);
    const res = attachSelfSeats(rawRes, mySeats, cockpit.getLabelPack?.() || null);
    if (mySeats.length > 0) activeSeatId = mySeats[0];
    if (!res.game.finished) initMonthDrafts(res.game);
    cockpit.applyMpCommittedTurn(res, {}, { openModal: true });
    if (st.isHost) mpClient.sendTeamMetrics(monthIndex, buildTeamSummary(res));
  }

  function autoLockExpiredTurn(curMonth) {
    const st = mpClient.getState(), room = st.room, info = cockpit.getRunInfo();
    if (!room || room.phase !== 'playing' || info.finished || info.monthIndex !== curMonth || autoSubmittedMonth === curMonth) return;
    ensureDrafts(info.game);
    const lockedSet = lockedSeatIds(room);
    const unlocked = getMpSelfSeats(room, st.playerId).filter((s) => !lockedSet.has(s));
    if (unlocked.length > 0) {
      autoSubmittedMonth = curMonth; clearDraftTimer();
      unlocked.forEach((s) => optimisticLocked.add(s));
      submitDrafts(curMonth, unlocked);
    } else if (st.isHost && !SEAT_IDS.some((s) => Boolean(room.seats?.[s]))) {
      autoSubmittedMonth = curMonth; mpClient.forceReveal(curMonth);
    }
  }

  function onRoomStateUpdated(rootEl) {
    const st = mpClient.getState(), room = st.room, info = cockpit.getRunInfo();
    if (!room || info.finished || room.phase !== 'playing') return;
    const mySeats = getMpSelfSeats(room, st.playerId);
    if (mySeats.length > 0 && !mySeats.includes(activeSeatId)) activeSeatId = mySeats[0];
    if (st.error) {
      // Only server-confirmed locks survive a rejected or disconnected send.
      if ([...optimisticLocked].some(id => !room.lockedSeats?.includes(id))) submissionError = st.error;
      optimisticLocked.clear();
      cockpit.rerender();
      return;
    }
    submissionError = '';
    const sig = roomSignature(room);
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    if (activeEl && rootEl?.contains(activeEl) && activeEl.matches?.('input[type="range"], #rp-rationale-note') && sig === lastRenderSig) {
      ensureDrafts(info.game);
      const fogActive = typeof room.fogActive === 'boolean' ? room.fogActive : isFogActiveForMonth(room.config, info.game.monthIndex);
      patchRoleplayTelemetry(rootEl, {
        game: info.game, activeSeatId, localPatch: mySeats.includes(activeSeatId) ? (seatDrafts[activeSeatId]?.patch || {}) : null,
        fogActive, peerDrafts: fogActive ? {} : visibleDrafts(room, mySeats),
        labelPack: cockpit.getLabelPack?.() || null,
      });
      return;
    }
    cockpit.rerender();
  }

  function renderWorkbench(rootEl, ui, openInspectModal, inMpMatch) {
    if (!isActive(inMpMatch) || ui.game.finished) return false;
    ensureDrafts(ui.game);
    const st = mpClient.getState(), isSolo = Boolean(soloRp), room = isSolo ? null : st.room;
    const mySeats = isSolo ? getSoloSelfSeats() : getMpSelfSeats(room, st.playerId);
    if (!isSolo && mySeats.length > 0 && !mySeats.includes(activeSeatId)) {
      const lockedNow = lockedSeatIds(room);
      activeSeatId = mySeats.find((s) => !lockedNow.has(s)) || mySeats[0];
    }
    const fogCfg = isSolo ? soloRp : (room?.config || {});
    const fogActive = !isSolo && typeof room?.fogActive === 'boolean' ? room.fogActive : isFogActiveForMonth(fogCfg, ui.game.monthIndex);
    const lockedSeats = isSolo ? [] : [...lockedSeatIds(room)];
    if (room?.phase === 'playing') syncSharedSeats(room, mySeats, fogActive);
    const peerDrafts = fogActive ? {} : visibleDrafts(room, mySeats);
    const owned = mySeats.includes(activeSeatId);
    const seatDraft = peerDrafts[activeSeatId] || (owned ? seatDrafts[activeSeatId] : {});
    const signals = buildSiloVisibleSignals(activeSeatId, ui.game, owned ? seatDraft.patch : null, { fogActive, peerDrafts });
    if (room) lastRenderSig = roomSignature(room);

    renderRoleplayWorkbench(rootEl, {
      game: ui.game, room, isSolo, error: room && (st.error || submissionError), selfId: st.playerId, isHost: isSolo || st.isHost,
      activeSeatId, selfSeatIds: mySeats, fogMode: fogCfg.fogMode, fogOverride: fogCfg.fogOverride, fogActive,
      lockedSeats, seatDraft, seatDrafts, peerDrafts, signals, labelPack: cockpit.getLabelPack?.() || null,
      countdownSec: isSolo ? null : getCountdownSec?.(room), lastMonthResult: ui.lastMonthResult, allowDirectSeatSwitch: isSolo,
      onSelectSeat: (nextSeat) => {
        if (!SEAT_IDS.includes(nextSeat)) return;
        if (isSolo && !soloTouchedSeats.has(soloRp.primarySeatId)) soloRp.primarySeatId = nextSeat;
        activeSeatId = nextSeat; cockpit.rerender();
      },
      onDraftChange: (payload) => {
        const saved = storeSeatDraft(payload, isSolo);
        if (!isSolo && !fogActive && mySeats.includes(saved.seatId) && !lockedSeats.includes(saved.seatId)) {
          scheduleWireDraft(ui.game.monthIndex, saved.seatId, saved);
        }
      },
      onLockSeat: (payload) => handleLockSeat(payload, ui.game),
      onToggleFog: (nextOverride) => {
        if (isSolo) { soloRp.fogOverride = nextOverride; soloRp.fogOverrideUsed = true; cockpit.rerender(); }
        else if (st.isHost) { mpFogOverrideUsed = true; mpClient.toggleFog(nextOverride); }
      },
      onOpenLobby: () => openModal?.({ tab: 'host', matchType: 'roleplay' }),
      onForceReveal: () => {
        if (isSolo || !st.isHost || !room) return;
        const curM = room.currentMonth, unlocked = mySeats.filter((s) => !lockedSeats.includes(s));
        if (unlocked.length > 0) submitDrafts(curM, unlocked);
        mpClient.forceReveal(curM);
      },
      onExitRoleplay: () => (isSolo ? exitSoloMatch({ restoreBackup: true }) : leaveRoom?.()),
      onInspectMonth: (idx) => openInspectModal?.(idx),
    });
    return true;
  }

  const getLobbyDraftConfig = () => (soloRp ? {
    matchType: 'roleplay', scenarioId: soloRp.scenarioId, seed: soloRp.seed, fogMode: soloRp.fogMode, horizonMonths: soloRp.horizonMonths || 12, initialSeatId: activeSeatId,
  } : null);

  function getReviewProps(inMpMatch) {
    const info = cockpit.getRunInfo();
    const g = info.game;
    const summarizeRun = (scenarioId, seed, fogMode, fogOverrideUsed = false, horizonMonths = 12) => ({
      scenarioId, seed, fogMode, fogOverrideUsed: Boolean(fogOverrideUsed), horizonMonths,
      companyEbtEur: g?.roleplaySummary?.companyEbtEur ?? g?.review?.player?.ebtEur ?? 0,
      serviceLevelPct: g?.review?.player?.serviceLevelPct ?? 0,
      peakWorkingCapitalEur: g?.review?.player?.peakWorkingCapitalEur ?? 0,
    });
    if (soloRp) {
      const domScenarios = getScenariosForDomain(soloRp.scenarioId);
      const nextSc = domScenarios[(domScenarios.findIndex((s) => s.id === soloRp.scenarioId) + 1) % domScenarios.length];
      const nextSeat = SEAT_IDS[(SEAT_IDS.indexOf(activeSeatId) + 1) % SEAT_IDS.length];
      const fogUsed = Boolean(soloRp.fogOverrideUsed);
      const currentRunSummary = summarizeRun(soloRp.scenarioId, soloRp.seed, soloRp.fogMode, fogUsed, soloRp.horizonMonths || 12);
      const nextFogMode = oppositeFogMode(soloRp.fogMode);
      const sameSeedComparison = (
        lastFinishedRun
        && lastFinishedRun.scenarioId === currentRunSummary.scenarioId
        && lastFinishedRun.seed === currentRunSummary.seed
        && (lastFinishedRun.horizonMonths || 12) === currentRunSummary.horizonMonths
        && lastFinishedRun.fogMode !== currentRunSummary.fogMode
      ) ? { previous: lastFinishedRun, current: currentRunSummary } : null;
      return {
        rpSelfSeatIds: [...soloPlayedSeats],
        rpFogOverrideUsed: fogUsed,
        rpSameSeedComparison: sameSeedComparison,
        rpReplayOppositeLabel: nextFogMode === 'integrated' ? 'Replay same seed (Shared plans)' : 'Replay same seed (Independent)',
        onRpReplayOpposite: () => {
          setLastFinishedRun(currentRunSummary);
          startSoloMatch({ ...soloRp, fogMode: nextFogMode, initialSeatId: activeSeatId });
        },
        onRpExit: () => exitSoloMatch({ restoreBackup: true }),
        onRpRematch: () => {
          setLastFinishedRun(currentRunSummary);
          startSoloMatch({ ...soloRp, seed: rollFreshRunSeed(soloRp.seed), initialSeatId: nextSeat });
        },
        onNewRun: () => {
          setLastFinishedRun(currentRunSummary);
          startSoloMatch({ ...soloRp, seed: rollFreshRunSeed(soloRp.seed), initialSeatId: activeSeatId });
        },
        onReplay: () => {
          setLastFinishedRun(currentRunSummary);
          startSoloMatch({ ...soloRp, initialSeatId: activeSeatId });
        },
        onSwitchScenario: () => {
          setLastFinishedRun(currentRunSummary);
          startSoloMatch({ ...soloRp, scenarioId: nextSc.id, seed: rollFreshRunSeed(nextSc.defaultSeed), initialSeatId: activeSeatId });
        },
      };
    }
    if (!isMultiplayerRoleplay(inMpMatch)) return null;
    const st = mpClient.getState(), cfg = st.room?.config || {};
    const curSeed = info.seed || cfg.seed || 2026;
    const curFog = cfg.fogMode || 'workshop_arc';
    const curHorizon = Number(cfg.horizonMonths) === 6 ? 6 : 12;
    const fogUsed = Boolean(mpFogOverrideUsed || cfg.fogOverride != null);
    const currentRunSummary = summarizeRun(cfg.scenarioId, curSeed, curFog, fogUsed, curHorizon);
    const nextFogMode = oppositeFogMode(curFog);
    const sameSeedComparison = (
      lastFinishedRun
      && lastFinishedRun.scenarioId === currentRunSummary.scenarioId
      && lastFinishedRun.seed === currentRunSummary.seed
      && (lastFinishedRun.horizonMonths || 12) === currentRunSummary.horizonMonths
      && lastFinishedRun.fogMode !== currentRunSummary.fogMode
    ) ? { previous: lastFinishedRun, current: currentRunSummary } : null;
    return {
      mpRoom: st.room, mpSelfId: st.playerId, mpIsHost: st.isHost, onMpOpenRoom: () => openModal?.(),
      rpSelfSeatIds: getMpSelfSeats(st.room, st.playerId),
      rpFogOverrideUsed: fogUsed,
      rpSameSeedComparison: sameSeedComparison,
      rpReplayOppositeLabel: nextFogMode === 'integrated' ? 'Replay same seed (Shared plans)' : 'Replay same seed (Independent)',
      onRpReplayOpposite: () => {
        if (!st.isHost) { openModal?.(); return; }
        setLastFinishedRun(currentRunSummary);
        mpClient.rematch({
          matchType: 'roleplay', fogMode: nextFogMode, fogOverride: null, scenarioId: cfg.scenarioId,
          seed: curSeed, horizonMonths: curHorizon, paceMode: 'sync', timerSec: cfg.timerSec,
        });
      },
      onRpExit: () => leaveRoom?.(),
      onRpRematch: () => {
        if (!st.isHost) { openModal?.(); return; }
        setLastFinishedRun(currentRunSummary);
        mpClient.rematch({
          matchType: 'roleplay', fogMode: cfg.fogMode, scenarioId: cfg.scenarioId,
          seed: rollFreshRunSeed(curSeed), horizonMonths: curHorizon, paceMode: 'sync', timerSec: cfg.timerSec,
        });
      },
    };
  }

  return {
    isSoloActive, isMultiplayerRoleplay, isActive, startSoloMatch, exitSoloMatch, swapSoloSeat,
    enterMultiplayerRoom, handleRoleMonthRevealed, autoLockExpiredTurn, onRoomStateUpdated,
    renderWorkbench, getLobbyDraftConfig, getReviewProps, reset: () => { soloRp = null; setLastFinishedRun(null); resetMatchState('sales'); },
  };
}
