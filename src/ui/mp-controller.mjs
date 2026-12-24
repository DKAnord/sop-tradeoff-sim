/**
 * ChainCraft — Real-Time Multiplayer & Role-Play Match Coordinator
 * Bridges createMultiplayerClient, Lobby/QR Invite Modal, Topbar Trigger,
 * Live Arena HUD, 5-Seat Role-Play Controller, 250ms Turn Timer, and Solo Isolation.
 */

import { commitIbpMonth } from '../engine/ibp-cycle.mjs';
import { summarizeIbpActor } from '../engine/game-eval.mjs';
import { rollFreshRunSeed } from '../engine/shocks.mjs';
import { buildInviteUrl, createMultiplayerClient, parseMultiplayerUrl } from '../engine/mp-client.mjs';
import { encodeLabelPackHash, loadSavedLabelPack } from '../engine/label-pack.mjs';
import { closeMpLobbyModal, renderMpLobbyModal } from './mp-lobby-modal.mjs';
import { buildMpArenaBarHtml, syncTopbarMpButton } from './mp-hud.mjs';
import { buildMpStandingsSection } from './month-close-cards.mjs';
import { createRoleplayController } from './roleplay-controller.mjs';

function patchOpenMonthStandings(cockpit, monthIdx, roundStandings, selfId) {
  const { rootEl, ui } = cockpit.getHandles?.() || {};
  if (!ui) return;
  const apply = (mr) => { if (mr && mr.monthIdx === monthIdx) { mr.mpRoundStandings = roundStandings; mr.mpSelfId = selfId; } };
  (ui.game.monthResults || []).forEach(apply);
  apply(ui.lastMonthResult);
  const activeIdx = Number.isInteger(ui.inspectMonthIdx) ? ui.inspectMonthIdx : ui.lastMonthResult?.monthIdx;
  if (!ui.showMonthClose || activeIdx !== monthIdx) return;
  const modalEl = rootEl?.querySelector('#mc-modal-host');
  const targetMr = (ui.game.monthResults || []).find((m) => m.monthIdx === monthIdx) || ui.lastMonthResult;
  const html = targetMr ? buildMpStandingsSection(targetMr) : '';
  if (!modalEl || !html) return;
  const curCard = modalEl.querySelector('.mp-round-card');
  if (curCard) curCard.outerHTML = html;
  else modalEl.querySelector('.mc-winner-ribbon')?.insertAdjacentHTML('afterend', html);
}

const formatTimerText = (secRaw) => {
  const sec = Math.max(0, Math.ceil(Number(secRaw) || 0));
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
};

const formatDriverSummary = (drv) => (!drv ? '' : (typeof drv === 'object' ? `${drv.lever || 'Driver'}: ${drv.title || ''}`.trim().slice(0, 140) : String(drv).slice(0, 140)));

function enrichMonthResultBot(res) {
  if (!res?.monthResult?.bot || !res?.game?.bot) return;
  const botAct = summarizeIbpActor(res.game.bot, res.game.domainId || 'consumer_goods');
  res.monthResult.bot = { ...res.monthResult.bot, monthEbtEur: res.monthResult.bot.ebtEur, cumEbtEur: botAct.ebtEur, balancedScore: botAct.balancedScore };
}

function buildSubmitSummary(res) {
  const act = summarizeIbpActor(res.game.human, res.game.domainId || 'consumer_goods'), p = res.monthResult?.player || {};
  const attr = res.monthResult?.attribution || res.monthResult?.decisionPostMortem || {};
  return {
    monthEbtEur: p.ebtEur ?? 0, cumEbtEur: res.game.human.cumEbtEur, serviceLevelPct: act.serviceLevelPct,
    peakWcEur: act.peakWorkingCapitalEur, peakWorkingCapitalEur: act.peakWorkingCapitalEur,
    co2Tonnes: act.co2Tonnes, trust: res.game.human.trust, balancedScore: act.balancedScore,
    status: p.status || 'ON_TARGET', topPositive: formatDriverSummary(attr.topPositive), topNegative: formatDriverSummary(attr.topNegative),
    rank: res.game.review?.rank || '', archetype: res.game.review?.archetype || '', finished: Boolean(res.game.finished),
  };
}

function buildInitialRaceStandings(room, selfId, monthIdx, summary) {
  const rows = [];
  for (const p of room?.players || []) {
    if (p.playerId === selfId) {
      rows.push({
        playerId: p.playerId, name: p.name, colorIdx: p.colorIdx, isHost: p.isHost, monthIndex: monthIdx, skipped: false,
        monthEbtEur: summary.monthEbtEur, cumEbtEur: summary.cumEbtEur, serviceLevelPct: summary.serviceLevelPct, balancedScore: summary.balancedScore,
      });
    } else if ((Number(p.monthIndex) || 0) > monthIdx) {
      rows.push({
        playerId: p.playerId, name: p.name, colorIdx: p.colorIdx, isHost: p.isHost, monthIndex: monthIdx, skipped: false,
        monthEbtEur: p.lastMonthEbtEur ?? 0, cumEbtEur: p.cumEbtEur ?? 0, serviceLevelPct: p.serviceLevelPct ?? 0, balancedScore: p.balancedScore ?? 0,
      });
    }
  }
  return rows;
}

export function createMpController({ cockpit, openBtnEl, modalHostEl, setAppMode, onMpRuleChange, getActivePack } = {}) {
  const bootHref = typeof window !== 'undefined' ? window.location.href : '';
  const initialUrl = parseMultiplayerUrl(bootHref), relayOverride = initialUrl.relayUrl || null;

  let prefillCode = initialUrl.roomCode || '';
  let modalOpen = false, modalTab = prefillCode ? 'join' : 'host', modalMatchType = null;
  let modalScenarioId = null, modalSeed = null;
  let inMpMatch = false, standingsExpanded = false, pendingSyncTurn = null;
  let timerIntervalId = 0, autoCommittedMonth = -1, rpController = null, includePackInInvite = true;

  const getPackForInvite = () => {
    const activePack = (typeof getActivePack === 'function' ? getActivePack() : null)
      ?? cockpit?.getLabelPack?.()
      ?? loadSavedLabelPack();
    const raw = includePackInInvite && activePack ? encodeLabelPackHash(activePack) : '';
    const packHash = raw ? raw.replace(/^#?pack=/, '') : null;
    return { activePack, packHash };
  };

  function syncUrlRoom(roomCode) {
    if (typeof window === 'undefined' || !window.history?.replaceState) return;
    try {
      const { packHash } = getPackForInvite();
      const u = roomCode ? new URL(buildInviteUrl(window.location.href, roomCode, relayOverride, packHash)) : new URL(window.location.href);
      if (!roomCode) u.searchParams.delete('room');
      window.history.replaceState(null, '', `${u.pathname}${u.search}${u.hash}`);
    } catch { /* ignore history restrictions */ }
  }

  const getCountdownSec = (room) => (!room || room.phase !== 'playing' || !Number.isFinite(Number(room.turnDeadlineMs)) || !room.turnDeadlineMs
    ? null : Math.max(0, Math.ceil((Number(room.turnDeadlineMs) - Date.now()) / 1000)));

  const isDepthLockedSimple = () => {
    const room = mpClient.getState().room;
    return Boolean(inMpMatch && room && room.phase !== 'lobby' && room.config?.matchType !== 'roleplay' && room.config?.depthRule === 'simple');
  };

  const syncRules = () => onMpRuleChange?.({ depthLockedSimple: isDepthLockedSimple(), roleplayActive: Boolean(rpController?.isActive(inMpMatch)) });
  const syncTopbar = () => syncTopbarMpButton(openBtnEl, { ...mpClient.getState(), soloRoleplay: Boolean(rpController?.isSoloActive()) });

  function isTurnLocked() {
    if (!inMpMatch || rpController?.isActive(inMpMatch)) return false;
    const st = mpClient.getState(), room = st.room;
    if (!room || room.phase !== 'playing' || room.config?.paceMode === 'race') return false;
    const curM = cockpit.getRunInfo().monthIndex;
    if (pendingSyncTurn && pendingSyncTurn.monthIndex === curM) return true;
    const me = (room.players || []).find((p) => p.playerId === st.playerId);
    return Boolean(me?.readyForCurrentMonth && Number(room.currentMonth) === curM);
  }

  const stopTurnTimer = () => { if (timerIntervalId) { clearInterval(timerIntervalId); timerIntervalId = 0; } };

  function syncTurnTimer() {
    const room = mpClient.getState().room;
    if (!(inMpMatch && room?.phase === 'playing' && Number(room?.turnDeadlineMs) > 0)) { stopTurnTimer(); return; }
    if (timerIntervalId) return;
    timerIntervalId = setInterval(() => {
      const rm = mpClient.getState().room;
      if (!inMpMatch || rm?.phase !== 'playing' || !rm?.turnDeadlineMs) { stopTurnTimer(); return; }
      const sec = getCountdownSec(rm);
      if (sec === null) return;
      const pill = typeof document !== 'undefined' ? document.getElementById('mp-timer-pill') : null;
      if (pill) {
        const fmt = formatTimerText(sec);
        pill.className = `mp-timer-pill tabular${sec <= 10 ? ' is-risk' : sec <= 20 ? ' is-warn' : ''}`;
        pill.textContent = `⏱ ${fmt}`;
        pill.setAttribute('aria-label', `Turn countdown ${fmt}`);
      }
      if (sec <= 0) {
        const info = cockpit.getRunInfo(), curMonth = Number(rm.currentMonth) || 0;
        if (rm.config?.matchType === 'roleplay') rpController?.autoLockExpiredTurn(curMonth);
        else if (!info.finished && info.monthIndex === curMonth && !isTurnLocked() && autoCommittedMonth !== curMonth) {
          autoCommittedMonth = curMonth;
          cockpit.commitCurrentTurn();
        }
      }
    }, 250);
  }

  const getLiveBotSummary = (game) => (!game?.bot ? null : ((game.monthIndex || 0) <= 0 && !game.finished
    ? { name: 'Shadow OR Bot', cumEbtEur: 0, serviceLevelPct: 0, co2Tonnes: 0, trust: Math.round(game.bot.trust || 72), balancedScore: 0 }
    : summarizeIbpActor(game.bot, game.domainId || 'consumer_goods')));

  function renderModal() {
    if (!modalOpen || !modalHostEl) return;
    const st = mpClient.getState(), runInfo = cockpit.getRunInfo(), soloDraft = rpController?.getLobbyDraftConfig();
    const baseHref = typeof window !== 'undefined' ? window.location.href : 'http://localhost/';
    const { activePack, packHash } = getPackForInvite();
    const inviteUrl = st.room ? buildInviteUrl(baseHref, st.room.roomCode, relayOverride, packHash) : null;
    const effectiveDraft = (modalScenarioId || modalSeed !== null || modalMatchType)
      ? {
        ...(soloDraft || {}),
        ...(modalMatchType ? { matchType: modalMatchType } : {}),
        ...(modalScenarioId ? { scenarioId: modalScenarioId } : {}),
        ...(modalSeed !== null ? { seed: modalSeed } : {}),
      }
      : soloDraft;
    renderMpLobbyModal(modalHostEl, {
      room: st.room, status: st.status, transport: st.transport, playerId: st.playerId, isHost: st.isHost,
      playerName: mpClient.getIdentity().playerName, prefillCode, tab: modalTab,
      matchType: modalMatchType || soloDraft?.matchType || 'arena', draftConfig: effectiveDraft,
      soloRoleplay: Boolean(rpController?.isSoloActive()),
      scenarioId: modalScenarioId || runInfo.launchScenarioId || runInfo.scenarioId, seed: modalSeed ?? runInfo.seed, inviteUrl,
      activePack, includePackInInvite, onToggleIncludePack: (v) => { includePackInInvite = Boolean(v); renderModal(); },
      error: st.error, onClose: closeModal,
      onCreateRoom: async ({ name, config }) => {
        prefillCode = '';
        if (rpController?.isSoloActive()) rpController.exitSoloMatch({ restoreBackup: true });
        const res = await mpClient.hostRoom({ name, config, relayOverride });
        if (res.room) syncUrlRoom(res.room.roomCode);
      },
      onJoinRoom: async ({ roomCode, name }) => {
        if (rpController?.isSoloActive()) rpController.exitSoloMatch({ restoreBackup: true });
        const res = await mpClient.joinRoom({ roomCode, name, relayOverride });
        if (!res.room) return;
        prefillCode = ''; syncUrlRoom(res.room.roomCode);
        if (res.room.phase !== 'lobby') {
          const me = (res.room.players || []).find((p) => p.playerId === res.playerId);
          const isSync = res.room.config?.matchType === 'roleplay' || res.room.config?.paceMode === 'sync';
          const targetMonth = res.room.phase === 'finished' ? 12 : (isSync ? (Number(res.room.currentMonth) || 0) : (Number(me?.monthIndex) || 0));
          enterMatchFromRoom(res.room, { targetMonth });
        }
      },
      onStartSoloRoleplay: (opts) => rpController?.startSoloMatch(opts),
      onSwapSoloSeat: (seatId) => rpController?.swapSoloSeat(seatId),
      onClaimSeat: (seatId, action) => mpClient.claimSeat(seatId, action),
      onLeaveRoom: leaveRoom, onStartGame: () => mpClient.startGame(),
      onResume: () => { closeModal(); setAppMode?.('game'); },
      onForceReveal: () => { mpClient.forceReveal(st.room?.currentMonth); closeModal(); },
    });
  }

  function openModal({ tab, matchType, scenarioId, seed } = {}) {
    if (tab) modalTab = tab;
    modalMatchType = matchType || null;
    modalScenarioId = scenarioId || null;
    modalSeed = seed !== undefined && seed !== null ? seed : null;
    if ((modalScenarioId || modalSeed !== null || modalMatchType) && modalHostEl) delete modalHostEl._mpDraft;
    modalOpen = true;
    renderModal();
  }
  function closeModal() {
    modalOpen = false;
    modalMatchType = null;
    modalScenarioId = null;
    modalSeed = null;
    closeMpLobbyModal(modalHostEl);
  }

  function enterMatchFromRoom(room, { targetMonth = 0 } = {}) {
    if (!room) return;
    if (!inMpMatch && !rpController?.isSoloActive()) cockpit.backupSoloSession();
    inMpMatch = true; pendingSyncTurn = null; autoCommittedMonth = -1;
    const isRp = room.config?.matchType === 'roleplay';
    const initialGame = isRp ? rpController.enterMultiplayerRoom(room, mpClient.getState().playerId, { targetMonth }) : null;
    if (!isRp) rpController?.reset();
    closeModal(); syncRules(); setAppMode?.('game');
    cockpit.enterMpMatch({ scenarioId: room.config?.scenarioId, seed: room.config?.seed, targetMonth, forceSimple: !isRp && room.config?.depthRule === 'simple', initialGame });
    syncTopbar(); syncTurnTimer();
  }

  function leaveRoom() {
    const wasInMatch = inMpMatch;
    stopTurnTimer();
    inMpMatch = false; pendingSyncTurn = null; standingsExpanded = false; autoCommittedMonth = -1; prefillCode = '';
    rpController?.reset(); mpClient.leaveRoom(); syncUrlRoom(null); closeModal(); syncRules();
    if (wasInMatch) cockpit.exitMpMatch(); else cockpit.patchArenaBar();
    syncTopbar();
  }

  const mpClient = createMultiplayerClient({
    ...(relayOverride ? { relayUrl: relayOverride } : {}),
    onStateChange: (st) => {
      syncTopbar();
      if (st.room?.roomCode) syncUrlRoom(st.room.roomCode);
      if (modalOpen) renderModal();
      if (inMpMatch) {
        syncRules(); syncTurnTimer();
        if (cockpit.getRunInfo().finished) cockpit.patchReviewPodium();
        else if (rpController?.isMultiplayerRoleplay(inMpMatch)) rpController.onRoomStateUpdated(cockpit.getHandles?.().rootEl);
        else cockpit.patchArenaBar();
      }
    },
    onGameStarted: (room) => enterMatchFromRoom(room, { targetMonth: 0 }),
    onRematchStarted: (room) => enterMatchFromRoom(room, { targetMonth: 0 }),
    onRoleMonthRevealed: (evt) => { if (inMpMatch) { syncTurnTimer(); rpController?.handleRoleMonthRevealed(evt); } },
    onMonthRevealed: ({ monthIndex, roundStandings, room }) => {
      if (!inMpMatch || room?.config?.matchType === 'roleplay') return;
      const st = mpClient.getState();
      if (room?.config?.paceMode === 'race') { patchOpenMonthStandings(cockpit, monthIndex, roundStandings, st.playerId); return; }
      autoCommittedMonth = -1; syncTurnTimer();
      if (pendingSyncTurn && pendingSyncTurn.monthIndex === monthIndex) {
        const { res, carryProps } = pendingSyncTurn; pendingSyncTurn = null;
        if (res.monthResult) { res.monthResult.mpRoundStandings = roundStandings; res.monthResult.mpSelfId = st.playerId; }
        cockpit.applyMpCommittedTurn(res, carryProps, { openModal: true });
        return;
      }
      const info = cockpit.getRunInfo();
      if (!pendingSyncTurn && !info.finished && info.monthIndex === monthIndex) {
        const {
          tailExitPace, npiGate, prepackRatio, customerPolicy, customerPriorities,
          censoredHistory, blindConsensus, demandRegime, policyMaturity,
          proactiveOffloadPct, skuClearancePct,
        } = info.decision;
        const carryProps = {
          tailExitPace, npiGate, prepackRatio, customerPolicy, customerPriorities,
          censoredHistory, blindConsensus, demandRegime, policyMaturity,
          ...(info.game?.domainId === 'fashion_house' ? { proactiveOffloadPct, skuClearancePct } : {}),
        };
        const res = commitIbpMonth(info.game, info.decision); enrichMonthResultBot(res);
        if (res.monthResult) { res.monthResult.mpRoundStandings = roundStandings; res.monthResult.mpSelfId = st.playerId; }
        cockpit.applyMpCommittedTurn(res, carryProps, { openModal: true });
      }
    },
  });

  rpController = createRoleplayController({
    cockpit, mpClient, getCountdownSec, openModal, closeModal, leaveRoom, setAppMode, syncRules, syncTopbar,
  });

  cockpit.attachMultiplayer({
    isMatchActive: () => inMpMatch || rpController.isSoloActive(), isDepthLockedSimple, isTurnLocked,
    renderRoleplay: (rootEl, ui, openInspectModal) => rpController.renderWorkbench(rootEl, ui, openInspectModal, inMpMatch),
    getMetaLock: () => { const rm = mpClient.getState().room; return inMpMatch && rm ? { roomCode: rm.roomCode, seed: rm.config?.seed } : null; },
    renderArenaBar: (rootEl, game) => {
      const host = rootEl.querySelector('#mp-arena-host');
      if (!host) return;
      const st = mpClient.getState();
      const show = inMpMatch && !rpController.isActive(inMpMatch) && st.room && st.room.phase !== 'lobby';
      const html = show ? buildMpArenaBarHtml(st, { countdownSec: getCountdownSec(st.room), expanded: standingsExpanded, localLockedIn: isTurnLocked(), botSummary: getLiveBotSummary(game) }) : '';
      host.innerHTML = html; host.hidden = !html;
      if (!html) return;
      host.querySelector('#mp-toggle-standings')?.addEventListener('click', () => { standingsExpanded = !standingsExpanded; cockpit.patchArenaBar(); });
      host.querySelector('#mp-open-invite')?.addEventListener('click', () => openModal());
      host.querySelector('#mp-force-reveal')?.addEventListener('click', () => mpClient.forceReveal(st.room?.currentMonth));
    },
    getReviewProps: () => {
      const rpProps = rpController.getReviewProps(inMpMatch);
      if (rpProps) return rpProps;
      const st = mpClient.getState();
      if (!inMpMatch || !st.room) return null;
      return {
        mpRoom: st.room, mpSelfId: st.playerId, mpIsHost: st.isHost, onMpOpenRoom: () => openModal(),
        onMpRematch: () => {
          const cfg = st.room.config || {};
          mpClient.rematch({ scenarioId: cfg.scenarioId, seed: rollFreshRunSeed(cockpit.getRunInfo().seed || cfg.seed || 2026), paceMode: cfg.paceMode, depthRule: cfg.depthRule, timerSec: cfg.timerSec });
        },
      };
    },
    onCommitTurn: (game, decision, carryProps) => {
      const st = mpClient.getState(), room = st.room;
      if (!inMpMatch || !room || room.phase !== 'playing' || room.config?.matchType === 'roleplay') return false;
      const m = game.monthIndex, res = commitIbpMonth(game, decision); enrichMonthResultBot(res);
      const summary = buildSubmitSummary(res);
      if (room.config?.paceMode === 'race') {
        if (res.monthResult) { res.monthResult.mpRoundStandings = buildInitialRaceStandings(room, st.playerId, m, summary); res.monthResult.mpSelfId = st.playerId; }
        cockpit.applyMpCommittedTurn(res, carryProps, { openModal: true }); mpClient.submitMonth(m, summary); return true;
      }
      pendingSyncTurn = { monthIndex: m, res, carryProps }; mpClient.submitMonth(m, summary);
      if (pendingSyncTurn && pendingSyncTurn.monthIndex === m) cockpit.rerender();
      return true;
    },
  });

  syncTopbar();
  openBtnEl?.addEventListener('click', () => openModal({ scenarioId: cockpit.getRunInfo().launchScenarioId }));
  if (prefillCode) openModal({ tab: 'join' });

  return { openModal, closeModal, leaveRoom, rematch: (opts) => mpClient.rematch(opts), getState: () => mpClient.getState() };
}
