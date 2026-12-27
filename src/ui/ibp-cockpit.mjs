/**
 * ChainCraft — 12-Month IBP Control Tower Cockpit
 * Progressive Disclosure: 1-Screen Executive (Simple) on top, Deep 6-Stage IBP Cycle underneath.
 */

import { replayPinnedPlan } from '../engine/plan-comparison.mjs';
import { isFashionScenario } from '../engine/domain-packs.mjs';
import { commitIbpMonth, createIbpGame, getDefaultMonthDecision } from '../engine/ibp-cycle.mjs';
import {
  clearLabelPack, decodeLabelPackHash, loadSavedLabelPack, saveLabelPack,
} from '../engine/label-pack.mjs';
import { ALL_SCENARIOS, getScenariosForDomain, rollFreshRunSeed } from '../engine/shocks.mjs';
import { renderWorkshopPackModal } from './fashion-panels.mjs';
import { renderBoardroomReview, syncReviewMpPodium } from './game-review.mjs';
import { LOCK_SEL, renderDeepCockpitView, renderSimpleCockpitView } from './ibp-cockpit-views.mjs';
import { createBuyingCase } from './buying-case.mjs';
import { renderLaunchMenu } from './launch-menu.mjs';
import { readSkipRecapsPref, renderMonthCloseModal, saveSkipRecapsPref } from './month-close.mjs';
import {
  bindMetaBarEvents, cloneJson, createSessionStore, formatRunMonthLabel,
  parseValidSeed, stripPackFromHash, syncMonthCloseModal,
} from './run-sessions.mjs';

// These settings persist for both an individual year and a live competition.
// The monthly forecast, price and tactical responses reset at each meeting.
const CARRIED_SETTINGS = [
  'tailExitPace', 'npiGate', 'prepackRatio', 'customerPolicy', 'customerPriorities',
  'censoredHistory', 'blindConsensus', 'demandRegime', 'policyMaturity', 'proactiveOffloadPct', 'skuClearancePct',
];

export function createIbpCockpit(rootEl, {
  onDepthChange, onFinishedChange, onLaunchMenuChange, onPackChange,
  skipLaunchMenu = false, initialChallenge = null, onOpenSandbox, onOpenLobbyFromLaunch,
} = {}) {
  const hashPack = typeof window !== 'undefined' ? decodeLabelPackHash(window.location.href) : null;
  const initLabelPack = hashPack ? (saveLabelPack(hashPack) || hashPack) : loadSavedLabelPack();
  const sessions = createSessionStore(ALL_SCENARIOS);
  const chSc = initialChallenge ? ALL_SCENARIOS.find((s) => s.id === initialChallenge.scenarioId) : null;
  const chSeed = chSc ? parseValidSeed(initialChallenge.seed) : null;
  const hasInitChallenge = Boolean(chSc && chSeed !== null);
  const savedActiveId = sessions.getActiveScenarioId();
  const savedSlot = !hasInitChallenge && savedActiveId ? sessions.load(savedActiveId) : null;
  const fallbackSc = chSc || ALL_SCENARIOS.find((s) => s.id === savedActiveId) || ALL_SCENARIOS.find(s => s.id === 'fashion_balanced');
  const initSeed = hasInitChallenge ? chSeed : (savedSlot?.seed ?? fallbackSc.defaultSeed);
  const initGame = hasInitChallenge ? createIbpGame({ scenarioId: chSc.id, seed: chSeed }) : (savedSlot?.game || createIbpGame({ scenarioId: fallbackSc.id, seed: initSeed }));
  const initScenarioId = hasInitChallenge ? chSc.id : (savedSlot?.scenarioId || fallbackSc.id);
  const initDepth = hasInitChallenge ? (initialChallenge.depth === 'deep' ? 'deep' : 'simple') : (savedSlot?.depth === 'deep' ? 'deep' : 'simple');
  const ui = {
    scenarioId: initScenarioId, seed: initSeed,
    game: initGame, decision: { ...getDefaultMonthDecision(initGame), ...(savedSlot?.decision || {}) },
    comparison: savedSlot?.comparison || {}, conditionId: 'plan', depth: initDepth,
    stage: savedSlot?.stage || 1, stage2Horizon: 'lag1', stage2KpiLens: 'units',
    dirty: Boolean(savedSlot), showResearch: false,
    selectedNodeId: savedSlot?.selectedNodeId || null, lastMonthResult: savedSlot?.lastMonthResult || null,
    showMonthClose: false, inspectMonthIdx: null, isHistoricalModal: false,
    skipRecaps: readSkipRecapsPref(),
    sessionNotice: hasInitChallenge ? `Shared challenge loaded: ${chSc.name} · Seed #${chSeed}.` : '',
    showLaunchMenu: hasInitChallenge ? false : !skipLaunchMenu, launchMode: 'case', launchDepth: initDepth,
    launchHorizon: initGame.horizonMonths === 6 ? 6 : 12,
    launchDomainId: isFashionScenario(initScenarioId) ? 'fashion_house' : 'consumer_goods',
    launchScenarioId: initScenarioId, launchSeed: initSeed, launchSeedError: '',
    activeLabelPack: initLabelPack || null,
    cardTheme: typeof document !== 'undefined' && document.documentElement?.getAttribute?.('data-theme') === 'dark' ? 'dark' : 'light',
  };
  let mpHooks = null, soloBackup = null;
  onPackChange?.(ui.activeLabelPack);

  const scrollToTop = () => { if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') window.scrollTo(0, 0); };
  const ensurePackModalHost = () => {
    let h = document.getElementById('pack-modal-host');
    if (!h) {
      h = Object.assign(document.createElement('div'), { id: 'pack-modal-host' });
      document.body.appendChild(h);
    }
    return h;
  };
  function openPackModal() {
    renderWorkshopPackModal(ensurePackModalHost(), {
      activePack: ui.activeLabelPack,
      onApplyPack: (pack) => {
        ui.activeLabelPack = saveLabelPack(pack) || pack;
        onPackChange?.(ui.activeLabelPack);
        render();
      },
      onClearPack: () => {
        clearLabelPack();
        if (typeof window !== 'undefined' && /(?:^|[#&])pack=/.test(window.location.hash || '')) {
          const keptHash = stripPackFromHash(window.location.hash);
          window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${keptHash}`);
        }
        ui.activeLabelPack = null;
        onPackChange?.(null);
        render();
      },
    });
  }

  const isMpActive = () => Boolean(mpHooks?.isMatchActive?.());
  const isTurnLocked = () => Boolean(mpHooks?.isTurnLocked?.());
  const snapshotActive = () => {
    if (isMpActive()) return;
    if (ui.game.monthIndex > 0 || ui.game.finished || ui.depth === 'deep' || ui.stage > 1 || ui.dirty) {
      sessions.save({
        scenarioId: ui.scenarioId, seed: ui.seed, game: ui.game, decision: ui.decision, depth: ui.depth, stage: ui.stage,
        comparison: ui.comparison, selectedNodeId: ui.selectedNodeId, lastMonthResult: ui.lastMonthResult,
      });
    } else { sessions.clear(ui.scenarioId); sessions.setActiveScenarioId(ui.scenarioId); }
  };
  const markDirty = () => { ui.dirty = true; snapshotActive(); };
  const goStage = num => {
    ui.stage = Math.max(1, Math.min(6, num));
    snapshotActive();
    renderDeep();
    rootEl.querySelector('.stage-intro h2')?.focus?.({ preventScroll: true });
    scrollToTop();
  };
  const clearModal = () => { const h = rootEl.querySelector('#mc-modal-host'); h?._mcCleanup?.(); h?.remove(); };
  const syncModal = () => syncMonthCloseModal(rootEl, ui, { renderMonthCloseModal: (h, r, o) => renderMonthCloseModal(h, r, { ...o, labelPack: ui.activeLabelPack }), saveSkipRecapsPref });
  const openInspectModal = (idx = null) => { ui.inspectMonthIdx = idx; ui.isHistoricalModal = true; ui.showMonthClose = true; syncModal(); };
  const lockTurnInputs = () => rootEl.querySelectorAll(LOCK_SEL).forEach((el) => { el.disabled = true; });

  function toggleResearchDrawer(forceOpen) {
    ui.showResearch = typeof forceOpen === 'boolean' ? forceOpen : !ui.showResearch;
    const drawer = rootEl.querySelector('#exec-research-drawer'), btn = rootEl.querySelector('#exec-toggle-research');
    if (drawer) drawer.hidden = !ui.showResearch;
    if (btn) { btn.setAttribute('aria-expanded', String(ui.showResearch)); btn.textContent = `Research ${ui.showResearch ? '▴' : '▾'}`; }
    if (ui.showResearch && drawer) drawer.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }

  function setDepth(next) {
    const mode = next === 'deep' ? 'deep' : 'simple';
    if ((mode === 'deep' && mpHooks?.isDepthLockedSimple?.()) || ui.depth === mode) return;
    ui.depth = mode; ui.conditionId = 'plan'; snapshotActive();
    if (typeof onDepthChange === 'function') onDepthChange(mode);
    render(); scrollToTop();
  }

  function startRun(scenarioId = ui.scenarioId, seed = ui.seed, { clearSaved = true, notice = '', horizonMonths = ui.launchHorizon } = {}) {
    if (isMpActive()) return;
    const sc = ALL_SCENARIOS.find((s) => s.id === scenarioId) || ALL_SCENARIOS[0], cleanSeed = parseValidSeed(seed) ?? sc.defaultSeed;
    const cleanHorizon = Number(horizonMonths) === 6 ? 6 : 12;
    if (clearSaved) sessions.clear(sc.id);
    Object.assign(ui, {
      scenarioId: sc.id, seed: cleanSeed, game: createIbpGame({ scenarioId: sc.id, seed: cleanSeed, horizonMonths: cleanHorizon }),
      launchHorizon: cleanHorizon,
      launchDomainId: isFashionScenario(sc.id) ? 'fashion_house' : 'consumer_goods',
      comparison: {}, conditionId: 'plan', stage: 1, dirty: false, selectedNodeId: null, lastMonthResult: null,
      showMonthClose: false, inspectMonthIdx: null, isHistoricalModal: false, sessionNotice: notice, showLaunchMenu: false,
    });
    ui.decision = getDefaultMonthDecision(ui.game);
    snapshotActive(); render(); scrollToTop();
  }

  function openLaunchMenu() {
    showCase = false;
    if (isMpActive()) return;
    snapshotActive();
    Object.assign(ui, {
      showLaunchMenu: true, launchScenarioId: ui.scenarioId, launchSeed: ui.seed,
      launchDomainId: isFashionScenario(ui.scenarioId) ? 'fashion_house' : 'consumer_goods',
      launchDepth: ui.depth, launchSeedError: '',
    });
    render(); scrollToTop();
  }

  function resumeSavedRun(targetId, saved = sessions.load(targetId), sessionNotice = '') {
    if (!saved) { startRun(targetId, rollFreshRunSeed(ALL_SCENARIOS.find((s) => s.id === targetId)?.defaultSeed || 2026)); return; }
    Object.assign(ui, {
      scenarioId: saved.scenarioId, seed: saved.seed, game: saved.game,
      launchDomainId: isFashionScenario(saved.scenarioId) ? 'fashion_house' : 'consumer_goods',
      decision: { ...getDefaultMonthDecision(saved.game), ...(saved.decision || {}) },
      depth: saved.depth === 'deep' ? 'deep' : 'simple', stage: saved.stage || 1, dirty: true,
      comparison: saved.comparison || {}, conditionId: 'plan', selectedNodeId: saved.selectedNodeId || null,
      lastMonthResult: saved.lastMonthResult || null, showMonthClose: false, inspectMonthIdx: null,
      isHistoricalModal: false, sessionNotice, showLaunchMenu: false,
    });
    sessions.setActiveScenarioId(targetId); render(); scrollToTop();
  }

  const wantsCase = typeof window !== 'undefined'
    && /(?:[?&]case(?:=1|=true)?(?:&|$)|#(?:.*&)?case(?:=1|=true)?(?:&|$))/i.test(window.location.href || '');
  let showCase = wantsCase && !hasInitChallenge && !skipLaunchMenu;
  let renderCase;
  function renderLaunchpad() {
    if (showCase) {
      renderCase ??= createBuyingCase(rootEl, {
        onMenu: () => { showCase = false; renderLaunchpad(); scrollToTop(); },
        onLaunchSolo: ({ scenarioId, seed } = {}) => {
          showCase = false;
          startRun(scenarioId || 'fashion_balanced', seed, { clearSaved: true });
        },
        onLaunchWorkshop: ({ scenarioId, seed } = {}) => {
          showCase = false;
          ui.showLaunchMenu = false;
          onOpenLobbyFromLaunch?.({ matchType: 'roleplay', scenarioId: scenarioId || 'fashion_balanced', seed, horizonMonths: ui.launchHorizon });
        },
        getResume: () => {
          const activeId = sessions.getActiveScenarioId();
          const id = (activeId && sessions.hasProgress(activeId)) ? activeId : ALL_SCENARIOS.find((s) => sessions.hasProgress(s.id))?.id;
          return id ? () => resumeSavedRun(id) : null;
        },
      });
      renderCase();
      return;
    }
    const domainScenarios = getScenariosForDomain(ui.launchDomainId);
    if (!domainScenarios.some((s) => s.id === ui.launchScenarioId)) ui.launchScenarioId = domainScenarios[0].id;
    renderLaunchMenu(rootEl, {
      scenarios: domainScenarios, sessions, selectedDomainId: ui.launchDomainId, activePack: ui.activeLabelPack,
      selectedMode: ui.launchMode, selectedDepth: ui.launchDepth, selectedHorizon: ui.launchHorizon,
      selectedScenarioId: ui.launchScenarioId, selectedSeed: ui.launchSeed, seedError: ui.launchSeedError,
      onSelectDomain: (domId) => {
        const nextDom = domId === 'fashion_house' ? 'fashion_house' : 'consumer_goods';
        const nextSc = getScenariosForDomain(nextDom)[0];
        Object.assign(ui, { launchDomainId: nextDom, launchScenarioId: nextSc.id, launchSeed: rollFreshRunSeed(nextSc.defaultSeed), launchSeedError: '' });
        renderLaunchpad();
      },
      onOpenPackModal: openPackModal,
      onSelectMode: (m) => { ui.launchMode = m; renderLaunchpad(); },
      onSelectDepth: (d) => { ui.launchDepth = d === 'deep' ? 'deep' : 'simple'; renderLaunchpad(); },
      onSelectHorizon: (h) => { ui.launchHorizon = Number(h) === 6 ? 6 : 12; renderLaunchpad(); },
      onSelectScenario: (id) => { ui.launchScenarioId = id; ui.launchSeedError = ''; renderLaunchpad(); },
      onSeedChange: (raw, { commit }) => {
        ui.launchSeed = raw;
        if (parseValidSeed(raw) !== null) {
          ui.launchSeedError = '';
          const errEl = rootEl.querySelector('#launch-seed-error'), inp = rootEl.querySelector('#launch-seed-input');
          if (errEl) { errEl.textContent = ''; errEl.hidden = true; }
          if (inp) { inp.setAttribute('aria-invalid', 'false'); inp.classList.remove('is-invalid'); }
        } else if (commit) { ui.launchSeedError = 'Enter integer 1–99,999.'; renderLaunchpad(); }
      },
      onRollSeed: () => { ui.launchSeed = rollFreshRunSeed(parseValidSeed(ui.launchSeed) ?? 2026); ui.launchSeedError = ''; renderLaunchpad(); },
      onBenchmarkSeed: () => {
        const sc = ALL_SCENARIOS.find((s) => s.id === ui.launchScenarioId) || ALL_SCENARIOS[0];
        ui.launchSeed = sc.defaultSeed; ui.launchSeedError = ''; renderLaunchpad();
      },
      onResume: (id) => resumeSavedRun(id),
      onStart: () => {
        if (ui.launchMode === 'case') { showCase = true; renderLaunchpad(); scrollToTop(); return; }
        if (ui.launchMode === 'sandbox') { onOpenSandbox?.(); return; }
        const cleanSeed = parseValidSeed(ui.launchSeed);
        if (cleanSeed === null) { ui.launchSeedError = 'Enter integer 1–99,999.'; renderLaunchpad(); return; }
        if (ui.launchMode === 'roleplay' || ui.launchMode === 'arena') {
          onOpenLobbyFromLaunch?.({ matchType: ui.launchMode, scenarioId: ui.launchScenarioId, seed: cleanSeed, horizonMonths: ui.launchHorizon });
          return;
        }
        ui.depth = ui.launchDepth === 'deep' ? 'deep' : 'simple';
        startRun(ui.launchScenarioId, cleanSeed, { clearSaved: true, horizonMonths: ui.launchHorizon });
      },
    });
  }

  function switchScenario(targetId) {
    if (isMpActive() || targetId === ui.scenarioId) return;
    const prevSc = ALL_SCENARIOS.find((s) => s.id === ui.scenarioId), targetSc = ALL_SCENARIOS.find((s) => s.id === targetId);
    if (!targetSc) return;
    const prevHadProgress = ui.game.monthIndex > 0 || ui.game.finished;
    const prevLbl = prevSc ? `${prevSc.name} (${formatRunMonthLabel(ui.game)})` : '';
    snapshotActive();
    const saved = sessions.load(targetId);
    if (saved) {
      const prefix = prevHadProgress ? `Saved ${prevLbl} · ` : '';
      resumeSavedRun(targetId, saved, `${prefix}Resumed ${targetSc.name} (${formatRunMonthLabel(saved.game)}).`);
      return;
    }
    startRun(targetSc.id, rollFreshRunSeed(targetSc.defaultSeed), { clearSaved: false, notice: prevHadProgress ? `Saved ${prevLbl} — click it anytime to resume.` : '' });
  }

  function applyCommittedResult(res, submitted, { openModal = true } = {}) {
    ui.sessionNotice = '';
    if (ui.comparison.pinned && res.monthResult) {
      res.monthResult.pinned = replayPinnedPlan(ui.game, ui.comparison.pinned);
    }
    Object.assign(ui, {
      game: res.game, comparison: {}, conditionId: 'plan', dirty: false, lastMonthResult: res.monthResult,
      inspectMonthIdx: null, isHistoricalModal: false, showMonthClose: Boolean(openModal && !ui.skipRecaps && res.monthResult),
    });
    if (!ui.game.finished) {
      ui.decision = getDefaultMonthDecision(ui.game);
      for (const key of CARRIED_SETTINGS) {
        if (submitted?.[key] !== undefined) ui.decision[key] = submitted[key];
      }
      ui.comparison.opening = ui.decision;
      ui.stage = 1; ui.selectedNodeId = null;
    }
    snapshotActive(); render(); scrollToTop();
  }

  function commitTurn() {
    if (isTurnLocked()) return;
    if (mpHooks?.onCommitTurn?.(ui.game, ui.decision)) return;
    applyCommittedResult(commitIbpMonth(ui.game, ui.decision), ui.decision);
  }

  const bindMetaBar = () => bindMetaBarEvents(rootEl, ui, {
    onOpenMenu: openLaunchMenu,
    onLeaveRoom: () => mpHooks?.leaveRoom?.(),
    onReopenLast: () => openInspectModal(ui.lastMonthResult?.monthIdx ?? null),
    onInspectMonth: (idx) => openInspectModal(idx),
  });
  const renderSimple = () => renderSimpleCockpitView(rootEl, ui, {
    mpHooks, isTurnLocked, lockTurnInputs, markDirty, snapshotActive, toggleResearchDrawer, bindMetaBar, commitTurn, setDepth,
  });
  const renderDeep = ({ keepFocus = false } = {}) => renderDeepCockpitView(rootEl, ui, {
    keepFocus, mpHooks, isTurnLocked, lockTurnInputs, markDirty, snapshotActive,
    goStage, bindMetaBar, commitTurn, rerenderDeep: renderDeep,
  });

  function render() {
    clearModal();
    if (typeof onDepthChange === 'function') onDepthChange(ui.depth);
    if (ui.showLaunchMenu && !isMpActive()) {
      if (typeof onLaunchMenuChange === 'function') onLaunchMenuChange(true);
      if (typeof onFinishedChange === 'function') onFinishedChange(false);
      renderLaunchpad();
      return;
    }
    if (typeof onLaunchMenuChange === 'function') onLaunchMenuChange(false);
    if (typeof onFinishedChange === 'function') onFinishedChange(Boolean(ui.game.finished));
    if (ui.game.finished) {
      renderBoardroomReview(rootEl, ui.game, {
        depth: ui.depth,
        cardTheme: ui.cardTheme, onThemeChange: (next) => { ui.cardTheme = next; render(); },
        onOpenMenu: openLaunchMenu,
        onNewRun: () => startRun(ui.scenarioId, rollFreshRunSeed(ui.seed)),
        onReplay: () => startRun(ui.scenarioId, ui.seed),
        onSwitchScenario: () => {
          const domList = getScenariosForDomain(ui.game.domainId);
          const idx = domList.findIndex((s) => s.id === ui.scenarioId);
          switchScenario(domList[(idx + 1) % domList.length].id);
        },
        onInspectMonth: (idx) => openInspectModal(idx),
        labelPack: ui.activeLabelPack,
        ...(mpHooks?.getReviewProps?.() || {}),
      });
    } else if (mpHooks?.renderRoleplay?.(rootEl, ui, openInspectModal)) { /* Role-Play Table */ }
    else if (ui.depth === 'deep') renderDeep();
    else renderSimple();
    syncModal();
  }

  function enterMpMatch({ scenarioId, seed, horizonMonths = 12, targetMonth = 0, forceSimple = false, initialGame = null } = {}) {
    const sc = ALL_SCENARIOS.find((s) => s.id === scenarioId) || ALL_SCENARIOS[0], cleanSeed = parseValidSeed(seed) ?? sc.defaultSeed;
    const cleanHorizon = Number(horizonMonths) === 6 ? 6 : 12;
    let g = initialGame || createIbpGame({ scenarioId: sc.id, seed: cleanSeed, horizonMonths: cleanHorizon });
    const maxMonths = g.horizonMonths === 6 ? 6 : 12;
    while (!initialGame && g.monthIndex < Math.min(maxMonths, Math.max(0, Number(targetMonth) || 0)) && !g.finished) g = commitIbpMonth(g, getDefaultMonthDecision(g)).game;
    Object.assign(ui, {
      scenarioId: sc.id, seed: cleanSeed, game: g, depth: forceSimple ? 'simple' : ui.depth,
      launchDomainId: isFashionScenario(sc.id) ? 'fashion_house' : 'consumer_goods',
      comparison: {}, conditionId: 'plan', stage: 1, dirty: false, selectedNodeId: null, lastMonthResult: g.monthResults?.at(-1) || null,
      showMonthClose: false, inspectMonthIdx: null, isHistoricalModal: false, sessionNotice: '', showLaunchMenu: false,
      decision: g.finished ? {} : getDefaultMonthDecision(g),
    });
    render(); scrollToTop();
  }

  render();
  return {
    setDepth, openLaunchMenu, openPackModal, getLabelPack: () => ui.activeLabelPack,
    isModalOpen: () => Boolean(ui.showMonthClose),
    loadChallenge: (ch) => {
      if (!ch || isMpActive()) return false;
      const targetSc = ALL_SCENARIOS.find((s) => s.id === ch.scenarioId);
      const targetSeed = parseValidSeed(ch.seed);
      if (!targetSc || targetSeed === null) return false;
      const targetDepth = ch.depth === 'deep' ? 'deep' : 'simple';
      if (!ui.showLaunchMenu && ui.scenarioId === targetSc.id && ui.seed === targetSeed) {
        if (ui.depth === targetDepth) return false;
        setDepth(targetDepth);
        return true;
      }
      snapshotActive();
      ui.depth = targetDepth;
      startRun(targetSc.id, targetSeed, { clearSaved: false, notice: `Shared challenge loaded: ${targetSc.name} · Seed #${targetSeed}.` });
      return true;
    },
    getDepth: () => ui.depth, attachMultiplayer: (hooks) => { mpHooks = hooks; }, getHandles: () => ({ rootEl, ui }),
    syncTheme: (theme) => { ui.cardTheme = theme === 'dark' ? 'dark' : 'light'; if (ui.game.finished && !ui.showLaunchMenu) render(); },
    getRunInfo: () => ({ scenarioId: ui.scenarioId, launchScenarioId: ui.showLaunchMenu ? ui.launchScenarioId : ui.scenarioId, seed: ui.seed, monthIndex: ui.game.monthIndex, finished: Boolean(ui.game.finished), game: ui.game, decision: ui.decision }),
    backupSoloSession: () => {
      if (soloBackup) return;
      snapshotActive();
      const { scenarioId, seed, game, decision, depth, stage, dirty, comparison, conditionId, selectedNodeId, lastMonthResult, showLaunchMenu } = ui;
      soloBackup = cloneJson({ scenarioId, seed, game, decision, depth, stage, dirty, comparison, conditionId, selectedNodeId, lastMonthResult, showLaunchMenu });
    },
    enterMpMatch, applyMpCommittedTurn: applyCommittedResult, commitCurrentTurn: commitTurn, rerender: render,
    exitMpMatch: () => {
      if (soloBackup) { Object.assign(ui, soloBackup, { showMonthClose: false, inspectMonthIdx: null, isHistoricalModal: false, sessionNotice: '' }); soloBackup = null; }
      render(); scrollToTop();
    },
    patchArenaBar: () => mpHooks?.renderArenaBar?.(rootEl, ui.game),
    patchReviewPodium: () => { if (ui.game.finished) syncReviewMpPodium(rootEl, { ...(mpHooks?.getReviewProps?.() || {}), botSummary: ui.game.review?.bot || null, rpSummary: ui.game.roleplayLog?.length ? ui.game.roleplaySummary : null, labelPack: ui.activeLabelPack }); },
  };
}
