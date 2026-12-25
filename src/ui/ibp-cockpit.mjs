/**
 * ChainCraft — 12-Month IBP Control Tower Cockpit
 * Progressive Disclosure: 1-Screen Executive (Simple) on top, Deep 6-Stage IBP Cycle underneath.
 */

import { ALL_SCENARIOS, getScenariosForDomain, rollFreshRunSeed } from '../engine/shocks.mjs';
import { isFashionScenario } from '../engine/domain-packs.mjs';
import {
  clearLabelPack, decodeLabelPackHash, loadSavedLabelPack, saveLabelPack,
} from '../engine/label-pack.mjs';
import {
  MARKDOWN_ACTIONS, MONTH_NAMES, createIbpGame, getDefaultMonthDecision, previewMonthPlan, commitIbpMonth,
} from '../engine/ibp-cycle.mjs';
import { IBP_RESEARCH_NOTES, getResearchNote, buildDecisionContext } from '../engine/decision-context.mjs';
import { iconSvg } from './icons.mjs';
import { escapeHtml } from './format.mjs';
import { renderSupplyGraph } from './supply-graph.mjs';
import { buildFashionExecBarHtml, renderWorkshopPackModal } from './fashion-panels.mjs';
import { renderPortfolioStage } from './ibp-stage-portfolio.mjs';
import { renderDemandStage } from './ibp-stage-demand.mjs';
import { renderOpsStage, buildOpsImpactChips } from './ibp-stage-ops.mjs';
import { renderCustomerStage } from './ibp-stage-customers.mjs';
import { renderReconcileStage } from './ibp-stage-reconcile.mjs';
import { renderBoardroomReview, syncReviewMpPodium } from './game-review.mjs';
import { renderLaunchMenu } from './launch-menu.mjs';
import { readSkipRecapsPref, renderMonthCloseModal, saveSkipRecapsPref } from './month-close.mjs';
import {
  buildHorizonContextStripHtml, buildExecOpsSectionHtml, buildSimpleCockpitGridHtml,
  patchExecContextIndicators, buildStickyStageTickerHtml, patchStickyStageTicker,
} from './ibp-horizon-ticker.mjs';
import {
  cloneJson, createSessionStore, formatRunMonthLabel, buildCompactMissionStripHtml, syncMonthCloseModal,
  parseValidSeed, buildMonthTrackHtml, buildShockBannerHtml, bindMetaBarEvents, buildAdvActivePill, buildScoreboardRows,
} from './run-sessions.mjs';

const STAGES = [
  { num: 1, title: 'Portfolio & SKU', sub: 'Tail cut & NPI' }, { num: 2, title: 'Statistical Fit', sub: '5 models & fan' },
  { num: 3, title: 'Sales Consensus', sub: 'Audit & debias' }, { num: 4, title: 'Constraints & Ops', sub: '5 caps & shadow €' },
  { num: 5, title: 'Customer & CTS', sub: 'Tiers & 95% SLA' }, { num: 6, title: 'PVM & MBR', sub: '€0 bridge & sign-off' },
];
const MD_DEFAULT_LABELS = { hold: 'Hold List Price', targeted: 'Tactical Promo -15%', clearance: 'End-of-Season -30%' };
const MD_OPTIONS = Object.values(MARKDOWN_ACTIONS);
const LOCK_SEL = '.exec-controls-grid input, .exec-controls-grid button, #exec-shock-wrap button, .shock-banner button, #ibp-stage-host input, #ibp-stage-host select, #ibp-stage-host textarea, #ibp-stage-host button, #ibp-quick-commit';

export function createIbpCockpit(rootEl, {
  onDepthChange, onFinishedChange, onLaunchMenuChange, onPackChange,
  skipLaunchMenu = false, initialChallenge = null, onOpenSandbox, onOpenLobbyFromLaunch,
} = {}) {
  void IBP_RESEARCH_NOTES; void getResearchNote;
  const hashPack = typeof window !== 'undefined' ? decodeLabelPackHash(window.location.href) : null;
  const initLabelPack = hashPack ? (saveLabelPack(hashPack) || hashPack) : loadSavedLabelPack();
  const sessions = createSessionStore(ALL_SCENARIOS);
  const chSc = initialChallenge ? ALL_SCENARIOS.find((s) => s.id === initialChallenge.scenarioId) : null;
  const chSeed = chSc ? parseValidSeed(initialChallenge.seed) : null;
  const hasInitChallenge = Boolean(chSc && chSeed !== null);
  const savedActiveId = sessions.getActiveScenarioId();
  const savedSlot = !hasInitChallenge && savedActiveId ? sessions.load(savedActiveId) : null;
  const fallbackSc = chSc || ALL_SCENARIOS.find((s) => s.id === savedActiveId) || ALL_SCENARIOS[0];
  const initSeed = hasInitChallenge ? chSeed : (savedSlot?.seed ?? rollFreshRunSeed(fallbackSc.defaultSeed));
  const initGame = hasInitChallenge ? createIbpGame({ scenarioId: chSc.id, seed: chSeed }) : (savedSlot?.game || createIbpGame({ scenarioId: fallbackSc.id, seed: initSeed }));
  const initScenarioId = hasInitChallenge ? chSc.id : (savedSlot?.scenarioId || fallbackSc.id);
  const initDepth = hasInitChallenge ? (initialChallenge.depth === 'deep' ? 'deep' : 'simple') : (savedSlot?.depth === 'deep' ? 'deep' : 'simple');
  const ui = {
    scenarioId: initScenarioId, seed: initSeed, seedError: '',
    game: initGame, decision: { ...getDefaultMonthDecision(initGame), ...(savedSlot?.decision || {}) },
    adoptedPackageId: savedSlot?.adoptedPackageId || null, depth: initDepth,
    stage: savedSlot?.stage || 1, stage2Horizon: 'lag1', stage2KpiLens: 'units', stage6KpiLens: 'units',
    dirty: Boolean(savedSlot), showResearch: false,
    selectedNodeId: savedSlot?.selectedNodeId || null, lastMonthResult: savedSlot?.lastMonthResult || null,
    showMonthClose: false, inspectMonthIdx: null, isHistoricalModal: false,
    skipRecaps: readSkipRecapsPref(), confirmAction: null,
    sessionNotice: hasInitChallenge ? `Shared challenge loaded: ${chSc.name} · Seed #${chSeed}.` : '',
    showLaunchMenu: hasInitChallenge ? false : !skipLaunchMenu, launchMode: 'solo', launchDepth: initDepth,
    launchDomainId: isFashionScenario(initScenarioId) ? 'fashion_house' : 'consumer_goods',
    launchScenarioId: initScenarioId, launchSeed: initSeed, launchSeedError: '',
    activeLabelPack: initLabelPack || null,
    cardTheme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
  };
  let confirmTimer = 0, mpHooks = null, soloBackup = null;
  onPackChange?.(ui.activeLabelPack);

  const monthNameOf = (g) => g?.monthNames?.[g?.monthIndex] || MONTH_NAMES[g?.monthIndex] || 'Jan';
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
        if (typeof window !== 'undefined' && /pack=/.test(window.location.hash || '')) {
          window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
        }
        ui.activeLabelPack = null;
        onPackChange?.(null);
        render();
      },
    });
  }

  const isMpActive = () => Boolean(mpHooks?.isMatchActive?.());
  const isTurnLocked = () => Boolean(mpHooks?.isTurnLocked?.());
  const hasMidRunProgress = () => Boolean(ui.game.monthIndex > 0 && !ui.game.finished);
  const clearConfirm = () => { if (confirmTimer) { window.clearTimeout(confirmTimer); confirmTimer = 0; } ui.confirmAction = null; };
  const snapshotActive = () => {
    if (isMpActive()) return;
    if (ui.game.monthIndex > 0 || ui.game.finished || ui.depth === 'deep' || ui.stage > 1 || ui.dirty) {
      sessions.save({
        scenarioId: ui.scenarioId, seed: ui.seed, game: ui.game, decision: ui.decision, depth: ui.depth, stage: ui.stage,
        adoptedPackageId: ui.adoptedPackageId, selectedNodeId: ui.selectedNodeId, lastMonthResult: ui.lastMonthResult,
      });
    } else { sessions.clear(ui.scenarioId); sessions.setActiveScenarioId(ui.scenarioId); }
  };
  const markDirty = () => { ui.dirty = true; snapshotActive(); };
  const armConfirm = (action) => {
    if (isMpActive()) return;
    clearConfirm(); ui.confirmAction = action; render();
    confirmTimer = window.setTimeout(() => { ui.confirmAction = null; confirmTimer = 0; render(); }, 4000);
  };
  const resetAdopted = () => { ui.adoptedPackageId = null; };
  const goStage = (num) => { clearConfirm(); ui.stage = Math.max(1, Math.min(6, num)); snapshotActive(); renderDeep(); window.scrollTo(0, 0); };
  const clearModal = () => { const h = rootEl.querySelector('#mc-modal-host'); h?._mcCleanup?.(); h?.remove(); };
  const syncModal = () => syncMonthCloseModal(rootEl, ui, { renderMonthCloseModal: (h, r, o) => renderMonthCloseModal(h, r, { ...o, labelPack: ui.activeLabelPack }), saveSkipRecapsPref });
  const openInspectModal = (idx = null) => { ui.inspectMonthIdx = idx; ui.isHistoricalModal = true; ui.showMonthClose = true; syncModal(); };
  const lockTurnInputs = () => rootEl.querySelectorAll(LOCK_SEL).forEach((el) => { el.disabled = true; });

  function toggleResearchDrawer(forceOpen) {
    ui.showResearch = typeof forceOpen === 'boolean' ? forceOpen : !ui.showResearch;
    const drawer = rootEl.querySelector('#exec-research-drawer'), btn = rootEl.querySelector('#exec-toggle-research');
    if (drawer) drawer.hidden = !ui.showResearch;
    if (btn) { btn.setAttribute('aria-expanded', String(ui.showResearch)); btn.textContent = `Research ${ui.showResearch ? '▴' : '▾'}`; }
    if (ui.showResearch && drawer) drawer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function setDepth(next) {
    const mode = next === 'deep' ? 'deep' : 'simple';
    if ((mode === 'deep' && mpHooks?.isDepthLockedSimple?.()) || ui.depth === mode) return;
    clearConfirm(); ui.depth = mode; snapshotActive();
    if (typeof onDepthChange === 'function') onDepthChange(mode);
    render(); window.scrollTo(0, 0);
  }

  function startRun(scenarioId = ui.scenarioId, seed = ui.seed, { clearSaved = true, notice = '' } = {}) {
    if (isMpActive()) return;
    clearConfirm();
    const sc = ALL_SCENARIOS.find((s) => s.id === scenarioId) || ALL_SCENARIOS[0], cleanSeed = parseValidSeed(seed) ?? sc.defaultSeed;
    if (clearSaved) sessions.clear(sc.id);
    Object.assign(ui, {
      scenarioId: sc.id, seed: cleanSeed, seedError: '', game: createIbpGame({ scenarioId: sc.id, seed: cleanSeed }),
      launchDomainId: isFashionScenario(sc.id) ? 'fashion_house' : 'consumer_goods',
      adoptedPackageId: null, stage: 1, dirty: false, selectedNodeId: null, lastMonthResult: null,
      showMonthClose: false, inspectMonthIdx: null, isHistoricalModal: false, sessionNotice: notice, showLaunchMenu: false,
    });
    ui.decision = getDefaultMonthDecision(ui.game);
    snapshotActive(); render(); window.scrollTo(0, 0);
  }

  function openLaunchMenu() {
    if (isMpActive()) return;
    clearConfirm(); snapshotActive();
    Object.assign(ui, {
      showLaunchMenu: true, launchScenarioId: ui.scenarioId, launchSeed: ui.seed,
      launchDomainId: isFashionScenario(ui.scenarioId) ? 'fashion_house' : 'consumer_goods',
      launchDepth: ui.depth, launchSeedError: '',
    });
    render(); window.scrollTo(0, 0);
  }

  function resumeSavedRun(targetId) {
    const saved = sessions.load(targetId);
    if (!saved) { startRun(targetId, rollFreshRunSeed(ALL_SCENARIOS.find((s) => s.id === targetId)?.defaultSeed || 2026)); return; }
    Object.assign(ui, {
      scenarioId: saved.scenarioId, seed: saved.seed, seedError: '', game: saved.game,
      launchDomainId: isFashionScenario(saved.scenarioId) ? 'fashion_house' : 'consumer_goods',
      decision: { ...getDefaultMonthDecision(saved.game), ...(saved.decision || {}) },
      depth: saved.depth === 'deep' ? 'deep' : 'simple', stage: saved.stage || 1, dirty: true,
      adoptedPackageId: saved.adoptedPackageId || null, selectedNodeId: saved.selectedNodeId || null,
      lastMonthResult: saved.lastMonthResult || null, showMonthClose: false, inspectMonthIdx: null,
      isHistoricalModal: false, sessionNotice: '', showLaunchMenu: false,
    });
    sessions.setActiveScenarioId(targetId); render(); window.scrollTo(0, 0);
  }

  function renderLaunchpad() {
    const domainScenarios = getScenariosForDomain(ui.launchDomainId);
    if (!domainScenarios.some((s) => s.id === ui.launchScenarioId)) {
      ui.launchScenarioId = domainScenarios[0].id;
    }
    renderLaunchMenu(rootEl, {
      scenarios: domainScenarios, sessions,
      selectedDomainId: ui.launchDomainId, activePack: ui.activeLabelPack,
      selectedMode: ui.launchMode, selectedDepth: ui.launchDepth,
      selectedScenarioId: ui.launchScenarioId, selectedSeed: ui.launchSeed, seedError: ui.launchSeedError,
      onSelectDomain: (domId) => {
        const nextDom = domId === 'fashion_house' ? 'fashion_house' : 'consumer_goods';
        const nextSc = getScenariosForDomain(nextDom)[0];
        ui.launchDomainId = nextDom;
        ui.launchScenarioId = nextSc.id;
        ui.launchSeed = rollFreshRunSeed(nextSc.defaultSeed);
        ui.launchSeedError = '';
        renderLaunchpad();
      },
      onOpenPackModal: openPackModal,
      onSelectMode: (m) => { ui.launchMode = m; renderLaunchpad(); },
      onSelectDepth: (d) => { ui.launchDepth = d === 'deep' ? 'deep' : 'simple'; renderLaunchpad(); },
      onSelectScenario: (id) => { ui.launchScenarioId = id; ui.launchSeedError = ''; renderLaunchpad(); },
      onSeedChange: (raw, { commit }) => {
        ui.launchSeed = raw;
        if (parseValidSeed(raw) !== null) {
          ui.launchSeedError = '';
          const errEl = rootEl.querySelector('#launch-seed-error'), inp = rootEl.querySelector('#launch-seed-input');
          if (errEl) { errEl.textContent = ''; errEl.hidden = true; }
          if (inp) { inp.setAttribute('aria-invalid', 'false'); inp.classList.remove('is-invalid'); }
        } else if (commit) {
          ui.launchSeedError = 'Enter integer 1–99,999.';
          renderLaunchpad();
        }
      },
      onRollSeed: () => { ui.launchSeed = rollFreshRunSeed(parseValidSeed(ui.launchSeed) ?? 2026); ui.launchSeedError = ''; renderLaunchpad(); },
      onBenchmarkSeed: () => {
        const sc = ALL_SCENARIOS.find((s) => s.id === ui.launchScenarioId) || ALL_SCENARIOS[0];
        ui.launchSeed = sc.defaultSeed; ui.launchSeedError = ''; renderLaunchpad();
      },
      onResume: (id) => resumeSavedRun(id),
      onStart: () => {
        if (ui.launchMode === 'sandbox') { onOpenSandbox?.(); return; }
        const cleanSeed = parseValidSeed(ui.launchSeed);
        if (cleanSeed === null) { ui.launchSeedError = 'Enter integer 1–99,999.'; renderLaunchpad(); return; }
        if (ui.launchMode === 'roleplay' || ui.launchMode === 'arena') {
          onOpenLobbyFromLaunch?.({ matchType: ui.launchMode, scenarioId: ui.launchScenarioId, seed: cleanSeed });
          return;
        }
        ui.depth = ui.launchDepth === 'deep' ? 'deep' : 'simple';
        startRun(ui.launchScenarioId, cleanSeed, { clearSaved: true });
      },
    });
  }

  function switchScenario(targetId) {
    if (isMpActive() || targetId === ui.scenarioId) return;
    clearConfirm();
    const prevSc = ALL_SCENARIOS.find((s) => s.id === ui.scenarioId), targetSc = ALL_SCENARIOS.find((s) => s.id === targetId);
    if (!targetSc) return;
    const prevHadProgress = ui.game.monthIndex > 0 || ui.game.finished;
    const prevLbl = prevSc ? `${prevSc.name} (${formatRunMonthLabel(ui.game)})` : '';
    snapshotActive();
    const saved = sessions.load(targetId);
    if (saved) {
      Object.assign(ui, {
        scenarioId: saved.scenarioId, seed: saved.seed, seedError: '', game: saved.game,
        decision: { ...getDefaultMonthDecision(saved.game), ...(saved.decision || {}) },
        depth: saved.depth === 'deep' ? 'deep' : 'simple', stage: saved.stage || 1, dirty: true,
        adoptedPackageId: saved.adoptedPackageId || null, selectedNodeId: saved.selectedNodeId || null,
        lastMonthResult: saved.lastMonthResult || null, showMonthClose: false, inspectMonthIdx: null, isHistoricalModal: false,
        sessionNotice: prevHadProgress ? `Saved ${prevLbl} · Resumed ${targetSc.name} (${formatRunMonthLabel(saved.game)}).` : `Resumed ${targetSc.name} (${formatRunMonthLabel(saved.game)}).`,
      });
      sessions.setActiveScenarioId(targetId); render(); window.scrollTo(0, 0);
      return;
    }
    startRun(targetSc.id, rollFreshRunSeed(targetSc.defaultSeed), { clearSaved: false, notice: prevHadProgress ? `Saved ${prevLbl} — click it anytime to resume.` : '' });
  }

  function applyCommittedResult(res, carryProps, { openModal = true } = {}) {
    clearConfirm(); ui.sessionNotice = '';
    Object.assign(ui, {
      game: res.game, adoptedPackageId: null, dirty: false, lastMonthResult: res.monthResult,
      inspectMonthIdx: null, isHistoricalModal: false, showMonthClose: Boolean(openModal && !ui.skipRecaps && res.monthResult),
    });
    if (!ui.game.finished) {
      ui.decision = { ...getDefaultMonthDecision(ui.game), ...(carryProps || {}) };
      ui.stage = 1; ui.selectedNodeId = null;
    }
    snapshotActive(); render(); window.scrollTo(0, 0);
  }

  function commitTurn() {
    if (isTurnLocked()) return;
    const {
      tailExitPace, npiGate, prepackRatio, customerPolicy, customerPriorities,
      censoredHistory, blindConsensus, demandRegime, policyMaturity,
      proactiveOffloadPct, skuClearancePct,
    } = ui.decision;
    const carryProps = {
      tailExitPace, npiGate, prepackRatio, customerPolicy, customerPriorities,
      censoredHistory, blindConsensus, demandRegime, policyMaturity,
      proactiveOffloadPct, skuClearancePct,
    };
    if (mpHooks?.onCommitTurn?.(ui.game, ui.decision, carryProps)) return;
    applyCommittedResult(commitIbpMonth(ui.game, ui.decision), carryProps);
  }

  const bindMetaBar = () => bindMetaBarEvents(rootEl, ui, {
    hasMidRunProgress, armConfirm, switchScenario, startRun, onOpenMenu: openLaunchMenu,
    onReopenLast: () => openInspectModal(ui.lastMonthResult?.monthIdx ?? null),
    onInspectMonth: (idx) => openInspectModal(idx),
  });

  function updateExecDynamic() {
    const p = previewMonthPlan(ui.game, ui.decision);
    const dctx = p.decisionContext || buildDecisionContext(ui.game, p, ui.decision);
    const { constraints: c, shock } = p;
    const activeOpt = shock?.options?.find((o) => o.id === ui.decision.shockOptionId) || shock?.options?.[0];

    const horHost = rootEl.querySelector('#exec-horizon-host');
    if (horHost) {
      horHost.innerHTML = buildHorizonContextStripHtml(dctx, { researchOpen: ui.showResearch });
      horHost.querySelector('#exec-toggle-research')?.addEventListener('click', () => toggleResearchDrawer());
    }
    const fashionHost = rootEl.querySelector('#fashion-exec-host');
    if (fashionHost) {
      fashionHost.innerHTML = buildFashionExecBarHtml(p, ui.decision, ui.activeLabelPack);
      fashionHost.querySelectorAll('[data-fashion-exec-offload]').forEach((btn) => btn.addEventListener('click', () => {
        if (isTurnLocked()) return;
        ui.decision.proactiveOffloadPct = Number(btn.dataset.fashionExecOffload) || 0;
        markDirty(); updateExecDynamic();
      }));
      fashionHost.querySelectorAll('[data-fashion-exec-clearance]').forEach((btn) => btn.addEventListener('click', () => {
        if (isTurnLocked()) return;
        ui.decision.skuClearancePct = Number(btn.dataset.fashionExecClearance) || 0;
        markDirty(); updateExecDynamic();
      }));
    }
    patchExecContextIndicators(rootEl, ui.decision, p, dctx);

    const opsWrap = rootEl.querySelector('#exec-ops-wrap');
    if (opsWrap) {
      opsWrap.innerHTML = buildExecOpsSectionHtml(c, dctx, ui.decision.opsResponseId, buildOpsImpactChips);
      opsWrap.querySelectorAll('[data-exec-ops]').forEach((btn) => btn.addEventListener('click', () => {
        if (isTurnLocked()) return;
        const picked = btn.dataset.execOps || null;
        ui.decision.opsResponseId = ui.decision.opsResponseId === picked ? null : picked;
        markDirty(); updateExecDynamic();
      }));
    }
    const shockWrap = rootEl.querySelector('#exec-shock-wrap');
    if (shockWrap) {
      shockWrap.innerHTML = buildShockBannerHtml(shock, activeOpt?.id);
      shockWrap.querySelectorAll('[data-shock-opt]').forEach((btn) => btn.addEventListener('click', () => { if (!isTurnLocked()) { ui.decision.shockOptionId = btn.dataset.shockOpt; markDirty(); updateExecDynamic(); } }));
    }
    const graphEl = rootEl.querySelector('#exec-mini-graph');
    if (graphEl) renderSupplyGraph(graphEl, c.graph, { compact: true, domainId: ui.game.domainId, labelPack: ui.activeLabelPack, resolvedFillPct: p.projectedMetrics?.serviceLevelPct, selectedNodeId: ui.selectedNodeId, onNodeSelect: (id) => { ui.selectedNodeId = id; snapshotActive(); } });
    const scoreEl = rootEl.querySelector('#exec-scoreboard');
    if (scoreEl) scoreEl.innerHTML = buildScoreboardRows(ui.game, p);
    if (isTurnLocked()) lockTurnInputs();
  }

  function renderSimple() {
    const g = ui.game, mName = monthNameOf(g), advPill = buildAdvActivePill(ui.decision);
    const turnLocked = isTurnLocked(), depthLocked = Boolean(mpHooks?.isDepthLockedSimple?.());
    const fashionHostHtml = g.domainId === 'fashion_house' ? '<div id="fashion-exec-host"></div>' : '';
    const mdBtns = MD_OPTIONS.map((md) => {
      const act = ui.decision.markdownAction === md.id;
      return `<button type="button" class="seg-btn ${act ? 'is-active' : ''}" data-exec-md="${escapeHtml(md.id)}" aria-pressed="${act}">${escapeHtml(MD_DEFAULT_LABELS[md.id] || md.label)}</button>`;
    }).join('');
    rootEl.innerHTML = `
      <div id="mp-arena-host" hidden></div>
      <div class="section-header">
        <div class="section-title-group"><h1 class="page-title">${escapeHtml(g.scenario.name)} — ${mName} (Month ${g.monthIndex + 1} / 12)</h1><p class="page-lead">Make 4 executive IBP calls against rolling horizon cover and race the Shadow OR Bot, or open all 6 stages anytime.</p></div>
        <div style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap"><button type="button" class="btn expand-cta" id="exec-go-deeper"${depthLocked ? ' disabled hidden title="Room locked to Executive Simple Only"' : ''}>${iconSvg('layers', 15)} Go Deeper: 6-Stage IBP ${iconSvg('chevronDown', 15)}</button></div>
      </div>
      ${buildCompactMissionStripHtml(ui, ALL_SCENARIOS, { mpLock: mpHooks?.getMetaLock?.() || null, advPill })}
      ${buildMonthTrackHtml(g)}
      <div id="exec-shock-wrap"></div>
      <div id="exec-horizon-host"></div>
      ${fashionHostHtml}
      ${buildSimpleCockpitGridHtml({ decision: ui.decision, mName, mdBtns, turnLocked, showResearch: ui.showResearch, domainId: g.domainId })}`;

    bindMetaBar();
    updateExecDynamic();
    mpHooks?.renderArenaBar?.(rootEl, g);
    rootEl.querySelector('#exec-close-research')?.addEventListener('click', () => toggleResearchDrawer(false));
    rootEl.querySelector('#exec-go-deeper').addEventListener('click', () => setDepth('deep'));
    rootEl.querySelector('#exec-sales-weight').addEventListener('input', (e) => { ui.decision.salesWeightPct = Number(e.target.value); markDirty(); updateExecDynamic(); });
    rootEl.querySelector('#exec-autodebias').addEventListener('change', (e) => { ui.decision.autoDebias = Boolean(e.target.checked); markDirty(); updateExecDynamic(); });
    rootEl.querySelector('#exec-air-chase').addEventListener('input', (e) => { ui.decision.airChasePct = Number(e.target.value); markDirty(); updateExecDynamic(); });
    rootEl.querySelectorAll('[data-exec-md]').forEach((btn) => btn.addEventListener('click', () => {
      if (isTurnLocked()) return;
      ui.decision.markdownAction = btn.dataset.execMd;
      markDirty(); updateExecDynamic();
    }));
    rootEl.querySelector('#exec-commit').addEventListener('click', commitTurn);
    if (turnLocked) lockTurnInputs();
  }

  function applyPatch(patch) {
    const nextPrios = patch?.customerPriorities ? { ...(ui.decision.customerPriorities || {}), ...patch.customerPriorities } : ui.decision.customerPriorities;
    ui.decision = { ...ui.decision, ...patch, ...(nextPrios ? { customerPriorities: nextPrios } : {}) };
  }

  function renderDeep({ keepFocus = false } = {}) {
    const focusId = keepFocus && rootEl.contains(document.activeElement) ? document.activeElement?.id : '';
    const g = ui.game, mName = monthNameOf(g), preview = previewMonthPlan(g, ui.decision), turnLocked = isTurnLocked();
    const dctx = preview.decisionContext || buildDecisionContext(g, preview, ui.decision);
    const mutateDeep = (fn) => { if (!isTurnLocked()) { fn(); markDirty(); renderDeep({ keepFocus: true }); } };
    rootEl.innerHTML = `
      <div id="mp-arena-host" hidden></div>
      <div class="section-header">
        <div class="section-title-group"><h1 class="page-title">${escapeHtml(g.scenario.name)} — ${mName} Deep 6-Stage IBP Cycle</h1><p class="page-lead">Walk all 6 integrated stages: SKU portfolio &amp; NPI, statistical arena, consensus audit, 5-constraint shadow tower, customer Cost-to-Serve, and zero-plug PVM / MBR sign-off.</p></div>
        <button type="button" class="btn" id="deep-back-simple">${iconSvg('chevronUp', 15)} Back to Executive View</button>
      </div>
      ${buildCompactMissionStripHtml(ui, ALL_SCENARIOS, { mpLock: mpHooks?.getMetaLock?.() || null, advPill: buildAdvActivePill(ui.decision) })}
      ${buildMonthTrackHtml(g)}
      ${buildShockBannerHtml(preview.shock, ui.decision.shockOptionId)}
      <nav class="ibp-stepper" aria-label="6-stage IBP cycle">${
        STAGES.map((st) => {
          const isAct = ui.stage === st.num, isDone = st.num < ui.stage;
          return `<button type="button" class="ibp-step-btn ${isAct ? 'is-active' : ''} ${isDone ? 'is-done' : ''}" data-stage="${st.num}" aria-current="${isAct ? 'step' : 'false'}"><span class="ibp-step-num">${isDone ? iconSvg('check', 13) : st.num}</span><span class="ibp-step-text"><span class="ibp-step-title">${escapeHtml(st.title)}</span><span class="ibp-step-sub">${escapeHtml(st.sub)}</span></span></button>`;
        }).join('')
      }</nav>
      <div id="ibp-stage-host"></div>
      ${buildStickyStageTickerHtml(g, preview, dctx, ui.stage, STAGES, turnLocked)}`;

    bindMetaBar();
    mpHooks?.renderArenaBar?.(rootEl, g);
    rootEl.querySelector('#deep-back-simple').addEventListener('click', () => setDepth('simple'));
    rootEl.querySelectorAll('[data-shock-opt]').forEach((btn) => btn.addEventListener('click', () => mutateDeep(() => { ui.decision.shockOptionId = btn.dataset.shockOpt; resetAdopted(); })));
    rootEl.querySelectorAll('[data-stage]').forEach((btn) => btn.addEventListener('click', () => goStage(Number(btn.dataset.stage))));
    rootEl.querySelector('#ibp-prev-stage')?.addEventListener('click', () => goStage(ui.stage - 1));
    rootEl.querySelector('#ibp-next-stage')?.addEventListener('click', () => goStage(ui.stage + 1));
    rootEl.querySelector('#ibp-quick-commit')?.addEventListener('click', commitTurn);

    const host = rootEl.querySelector('#ibp-stage-host');
    const ctx = {
      game: g, preview, dctx, decision: ui.decision, stage: ui.stage, selectedNodeId: ui.selectedNodeId,
      adoptedPackageId: ui.adoptedPackageId, turnLocked, labelPack: ui.activeLabelPack,
      stage2Horizon: ui.stage2Horizon, stage2KpiLens: ui.stage2KpiLens, stage6KpiLens: ui.stage6KpiLens,
      onStage2ViewChange: (patch) => { Object.assign(ui, patch); renderDeep({ keepFocus: true }); },
      onStage6LensChange: (lens) => { ui.stage6KpiLens = lens; renderDeep({ keepFocus: true }); },
      onPrevStage: () => goStage(ui.stage - 1), onNextStage: () => goStage(ui.stage + 1),
      onSelectModel: (modelId) => mutateDeep(() => { ui.decision.modelId = modelId; resetAdopted(); }),
      onSalesWeightChange: (val) => mutateDeep(() => { ui.decision.salesWeightPct = val; ui.decision.familyWeights = {}; resetAdopted(); }),
      onFamilyWeightChange: (fid, val) => mutateDeep(() => { ui.decision.familyWeights = { ...ui.decision.familyWeights, [fid]: val }; resetAdopted(); }),
      onResetFamilyWeights: () => mutateDeep(() => { ui.decision.familyWeights = {}; resetAdopted(); }),
      onToggleAutoDebias: (on) => mutateDeep(() => { ui.decision.autoDebias = on; resetAdopted(); }),
      onAuditProposal: (id) => mutateDeep(() => { if (!ui.decision.auditedIds.includes(id)) ui.decision.auditedIds = [...ui.decision.auditedIds, id]; }),
      onNodeSelect: (id) => { ui.selectedNodeId = id; snapshotActive(); },
      onDraftDecision: (patch) => {
        if (isTurnLocked()) return;
        applyPatch(patch); markDirty();
        const liveP = previewMonthPlan(g, ui.decision);
        patchStickyStageTicker(rootEl, g, liveP, liveP.decisionContext || buildDecisionContext(g, liveP, ui.decision));
      },
      onDecisionChange: (patch) => mutateDeep(() => { applyPatch(patch); resetAdopted(); }),
      onAdoptPackage: (pkg) => mutateDeep(() => { ui.decision = { ...ui.decision, familyWeights: {}, ...pkg.decisionPatch }; ui.adoptedPackageId = pkg.id; }),
      onCommitMonth: commitTurn,
    };
    if (ui.stage === 1) renderPortfolioStage(host, ctx);
    else if (ui.stage <= 3) renderDemandStage(host, ctx);
    else if (ui.stage === 4) renderOpsStage(host, ctx);
    else if (ui.stage === 5) renderCustomerStage(host, ctx);
    else renderReconcileStage(host, ctx);
    if (turnLocked) lockTurnInputs();
    if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
  }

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
        cardTheme: ui.cardTheme, onThemeChange: (next) => { ui.cardTheme = next; render(); },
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

  function enterMpMatch({ scenarioId, seed, targetMonth = 0, forceSimple = false, initialGame = null } = {}) {
    clearConfirm();
    const sc = ALL_SCENARIOS.find((s) => s.id === scenarioId) || ALL_SCENARIOS[0], cleanSeed = parseValidSeed(seed) ?? sc.defaultSeed;
    let g = initialGame || createIbpGame({ scenarioId: sc.id, seed: cleanSeed });
    while (!initialGame && g.monthIndex < Math.min(12, Math.max(0, Number(targetMonth) || 0)) && !g.finished) g = commitIbpMonth(g, getDefaultMonthDecision(g)).game;
    Object.assign(ui, {
      scenarioId: sc.id, seed: cleanSeed, seedError: '', game: g, depth: forceSimple ? 'simple' : ui.depth,
      launchDomainId: isFashionScenario(sc.id) ? 'fashion_house' : 'consumer_goods',
      adoptedPackageId: null, stage: 1, dirty: false, selectedNodeId: null, lastMonthResult: g.monthResults?.at(-1) || null,
      showMonthClose: false, inspectMonthIdx: null, isHistoricalModal: false, sessionNotice: '', showLaunchMenu: false,
      decision: g.finished ? {} : getDefaultMonthDecision(g),
    });
    render(); window.scrollTo(0, 0);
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
      if (!ui.showLaunchMenu && ui.scenarioId === targetSc.id && ui.seed === targetSeed) return false;
      snapshotActive();
      ui.depth = ch.depth === 'deep' ? 'deep' : 'simple';
      startRun(targetSc.id, targetSeed, { clearSaved: false, notice: `Shared challenge loaded: ${targetSc.name} · Seed #${targetSeed}.` });
      return true;
    },
    getDepth: () => ui.depth, attachMultiplayer: (hooks) => { mpHooks = hooks; }, getHandles: () => ({ rootEl, ui }),
    syncTheme: (theme) => { ui.cardTheme = theme === 'dark' ? 'dark' : 'light'; if (ui.game.finished) render(); },
    getRunInfo: () => ({ scenarioId: ui.scenarioId, launchScenarioId: ui.showLaunchMenu ? ui.launchScenarioId : ui.scenarioId, seed: ui.seed, monthIndex: ui.game.monthIndex, finished: Boolean(ui.game.finished), game: ui.game, decision: ui.decision }),
    backupSoloSession: () => {
      if (soloBackup) return;
      snapshotActive();
      const { scenarioId, seed, game, decision, depth, stage, dirty, adoptedPackageId, selectedNodeId, lastMonthResult, showLaunchMenu } = ui;
      soloBackup = cloneJson({ scenarioId, seed, game, decision, depth, stage, dirty, adoptedPackageId, selectedNodeId, lastMonthResult, showLaunchMenu });
    },
    enterMpMatch, applyMpCommittedTurn: applyCommittedResult, commitCurrentTurn: commitTurn, rerender: render,
    exitMpMatch: () => {
      clearConfirm();
      if (soloBackup) { Object.assign(ui, cloneJson(soloBackup), { showMonthClose: false, inspectMonthIdx: null, isHistoricalModal: false, sessionNotice: '' }); soloBackup = null; }
      render(); window.scrollTo(0, 0);
    },
    patchArenaBar: () => mpHooks?.renderArenaBar?.(rootEl, ui.game),
    patchReviewPodium: () => { if (ui.game.finished) syncReviewMpPodium(rootEl, { ...(mpHooks?.getReviewProps?.() || {}), botSummary: ui.game.review?.bot || null, rpSummary: ui.game.roleplayLog?.length ? ui.game.roleplaySummary : null, domainId: ui.game.domainId, labelPack: ui.activeLabelPack }); },
  };
}
