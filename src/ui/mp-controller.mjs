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
import { formatCountdown } from './format.mjs';
import { closeMpLobbyModal, renderMpLobbyModal } from './mp-lobby-modal.mjs';
import { buildMpArenaBarHtml, syncTopbarMpButton } from './mp-hud.mjs';
import { buildMpStandingsSection } from './month-close.mjs';
import { createRoleplayController } from './roleplay-controller.mjs';

function attachStandings(result, mpRoundStandings, mpSelfId) {
  if (result) Object.assign(result, { mpRoundStandings, mpSelfId });
}

function patchOpenMonthStandings(cockpit, monthIdx, roundStandings, selfId) {
  const { rootEl, ui } = cockpit.getHandles?.() || {};
  if (!ui) return;
  const apply = mr => { if (mr?.monthIdx === monthIdx) attachStandings(mr, roundStandings, selfId); };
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

const formatDriverSummary = (drv) => (!drv ? '' : (typeof drv === 'object' ? `${drv.lever || 'Driver'}: ${drv.title || ''}`.trim().slice(0, 140) : String(drv).slice(0, 140)));

function prepareCompetitionTurn(game, decision) {
  const res = commitIbpMonth(game, decision);
  const botAct = summarizeIbpActor(res.game.bot, res.game.domainId || 'consumer_goods');
  const bot = res.monthResult.bot;
  const standings = { monthEbtEur: bot.ebtEur, cumEbtEur: botAct.ebtEur, balancedScore: botAct.balancedScore };
  res.monthResult.bot = { ...bot, ...standings };
  return { monthIndex: game.monthIndex, res, decision: { ...decision } };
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
  let modalScenarioId = null, modalSeed = null, modalHorizon = null;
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
        const fmt = formatCountdown(sec);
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
    const effectiveDraft = (modalScenarioId || modalSeed !== null || modalMatchType || modalHorizon !== null)
      ? {
        ...(soloDraft || {}),
        ...(modalMatchType ? { matchType: modalMatchType } : {}),
        ...(modalScenarioId ? { scenarioId: modalScenarioId } : {}),
        ...(modalSeed !== null ? { seed: modalSeed } : {}),
        ...(modalHorizon !== null ? { horizonMonths: modalHorizon } : {}),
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
          const maxMonths = res.room.config?.horizonMonths === 6 ? 6 : 12;
          const targetMonth = res.room.phase === 'finished' ? maxMonths : (isSync ? (Number(res.room.currentMonth) || 0) : (Number(me?.monthIndex) || 0));
          if (res.room.config?.matchType === 'roleplay' && targetMonth > (res.room.roleHistory?.length ?? 0)) {
            leaveRoom();
            window.alert('This relay cannot restore the team’s earlier decisions. Please join at the start of the next round.');
            return;
          }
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

  function openModal({ tab, matchType, scenarioId, seed, horizonMonths } = {}) {
    if (tab) modalTab = tab;
    modalMatchType = matchType || null;
    modalScenarioId = scenarioId || null;
    modalSeed = seed !== undefined && seed !== null ? seed : null;
    modalHorizon = horizonMonths !== undefined && horizonMonths !== null ? (Number(horizonMonths) === 6 ? 6 : 12) : null;
    if ((modalScenarioId || modalSeed !== null || modalMatchType || modalHorizon !== null) && modalHostEl) delete modalHostEl._mpDraft;
    modalOpen = true;
    renderModal();
  }
  function closeModal() {
    modalOpen = false;
    modalMatchType = null;
    modalScenarioId = null;
    modalSeed = null;
    modalHorizon = null;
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
    cockpit.enterMpMatch({ scenarioId: room.config?.scenarioId, seed: room.config?.seed, horizonMonths: room.config?.horizonMonths || 12, targetMonth, forceSimple: !isRp && room.config?.depthRule === 'simple', initialGame });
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
      // A timed reveal can arrive before the player submits. Use their current
      // draft in that case, with the same carry-over and results as a normal close.
      const info = cockpit.getRunInfo();
      if (info.finished || (pendingSyncTurn?.monthIndex ?? info.monthIndex) !== monthIndex) return;
      const { res, decision } = pendingSyncTurn ?? prepareCompetitionTurn(info.game, info.decision);
      pendingSyncTurn = null;
      attachStandings(res.monthResult, roundStandings, st.playerId);
      cockpit.applyMpCommittedTurn(res, decision);
    },
  });

  rpController = createRoleplayController({
    cockpit, mpClient, getCountdownSec, openModal, closeModal, leaveRoom, setAppMode, syncRules, syncTopbar,
  });

  cockpit.attachMultiplayer({
    isMatchActive: () => inMpMatch || rpController.isSoloActive(), isDepthLockedSimple, isTurnLocked, leaveRoom,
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
        mpRoom: st.room, mpSelfId: st.playerId, mpIsHost: st.isHost, onMpOpenRoom: () => openModal(), onMpLeaveRoom: () => leaveRoom(),
        onMpRematch: () => {
          const cfg = st.room.config || {};
          mpClient.rematch({ scenarioId: cfg.scenarioId, seed: rollFreshRunSeed(cockpit.getRunInfo().seed || cfg.seed || 2026), horizonMonths: cfg.horizonMonths || 12, paceMode: cfg.paceMode, depthRule: cfg.depthRule, timerSec: cfg.timerSec });
        },
      };
    },
    onCommitTurn: (game, decision) => {
      const st = mpClient.getState(), room = st.room;
      if (!inMpMatch || !room || room.phase !== 'playing' || room.config?.matchType === 'roleplay') return false;
      const turn = prepareCompetitionTurn(game, decision);
      const { monthIndex, res } = turn, summary = buildSubmitSummary(res);
      if (room.config?.paceMode === 'race') {
        attachStandings(res.monthResult, buildInitialRaceStandings(room, st.playerId, monthIndex, summary), st.playerId);
        cockpit.applyMpCommittedTurn(res, turn.decision);
      } else pendingSyncTurn = turn;
      mpClient.submitMonth(monthIndex, summary);
      if (pendingSyncTurn === turn) cockpit.rerender();
      return true;
    },
  });

  syncTopbar();
  openBtnEl?.addEventListener('click', () => openModal({ scenarioId: cockpit.getRunInfo().launchScenarioId }));
  if (prefillCode) openModal({ tab: 'join' });

  return { openModal, closeModal, leaveRoom, rematch: (opts) => mpClient.rematch(opts), getState: () => mpClient.getState() };
}
