/**
 * ChainCraft — IBP Cockpit View Renderers (Executive Simple & Deep 6-Stage)
 */

import { bindChoice, rememberFocus } from './controls.mjs';
import { comparePlans } from '../engine/plan-comparison.mjs';
import {
  bindStageControls, impactFigures, impactPanel,
  renderCustomerStage, renderForecastStage, renderOpsStage,
  renderPortfolioStage, renderReconcileStage, renderSalesStage,
} from './ibp-stages.mjs';
import { buildDecisionContext } from '../engine/decision-context.mjs';
import { MARKDOWN_ACTIONS, MONTH_NAMES, previewMonthPlan } from '../engine/ibp-cycle.mjs';
import { ALL_SCENARIOS } from '../engine/shocks.mjs';
import { buildFashionExecBarHtml } from './fashion-panels.mjs';
import { escapeHtml, fullMonth } from './format.mjs';
import {
  buildExecOpsSectionHtml, buildHorizonContextStripHtml, buildSimpleCockpitGridHtml,
  patchExecContextIndicators,
} from './ibp-horizon-ticker.mjs';
import {
  buildAdvActivePill, buildCompactMissionStripHtml, buildMonthTrackHtml,
  buildScoreboardRows, buildShockBannerHtml,
} from './run-sessions.mjs';
import { renderSupplyGraph } from './supply-graph.mjs';

const STAGES = [
  { title: 'Range', render: renderPortfolioStage },
  { title: 'Forecast', render: renderForecastStage },
  { title: 'Sales', render: renderSalesStage },
  { title: 'Supply', render: renderOpsStage },
  { title: 'Customers', render: renderCustomerStage },
  { title: 'Review', render: renderReconcileStage },
].map((stage, i) => ({ ...stage, num: i + 1 }));

const MD_DEFAULT_LABELS = { hold: 'Hold List Price', targeted: 'Tactical Promo -15%', clearance: 'End-of-Season -30%' };
const MD_OPTIONS = Object.values(MARKDOWN_ACTIONS);
export const LOCK_SEL = '#exec-commit, .exec-controls-grid input, .exec-controls-grid button:not(#exec-open-deep):not(.term-help-btn), #exec-shock-wrap button, .shock-banner button, #ibp-stage-host input, #ibp-stage-host select, #ibp-stage-host button:not(.term-help-btn):not(.season-note):not([data-setting="stage2Horizon"]):not([data-setting="stage2KpiLens"]):not([data-condition]), .compare-actions button, #s6-commit';

const monthNameOf = (g) => g?.monthNames?.[g?.monthIndex] || MONTH_NAMES[g?.monthIndex] || 'Jan';

function planningHeader(ui, mpHooks) {
  const { game, decision } = ui;
  return `<div id="mp-arena-host" hidden></div>
    ${buildCompactMissionStripHtml(ui, ALL_SCENARIOS, {
      mpLock: mpHooks?.getMetaLock?.() || null, advPill: ui.depth === 'deep' ? '' : buildAdvActivePill(decision),
    })}
    <header class="plan-heading">
      <div>
        <div class="eyebrow">Month ${game.monthIndex + 1} of ${game.horizonMonths === 6 ? 6 : 12}</div>
        <h1 class="page-title">${escapeHtml(fullMonth(monthNameOf(game)))} plan</h1>
      </div>
      <div class="plan-calendar">${buildMonthTrackHtml(game)}</div>
    </header>`;
}

export function renderSimpleCockpitView(rootEl, ui, {
  mpHooks, isTurnLocked, lockTurnInputs, markDirty, snapshotActive,
  toggleResearchDrawer, bindMetaBar, commitTurn, setDepth,
}) {
  function setDecision(key, value, { persist = true } = {}) {
    if (isTurnLocked()) return;
    const focus = rememberFocus(rootEl);
    ui.decision = { ...ui.decision, [key]: value };
    if (persist) markDirty();
    updateExecDynamic();
    if (focus && !focus.active.isConnected) focus.restore();
  }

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
      bindChoice(fashionHost, 'data-fashion-exec-offload', value => setDecision('proactiveOffloadPct', Number(value) || 0));
      bindChoice(fashionHost, 'data-fashion-exec-clearance', value => setDecision('skuClearancePct', Number(value) || 0));
    }
    patchExecContextIndicators(rootEl, ui.decision, p, dctx);

    const opsWrap = rootEl.querySelector('#exec-ops-wrap');
    if (opsWrap) {
      opsWrap.innerHTML = buildExecOpsSectionHtml(c, dctx, ui.decision.opsResponseId);
      bindChoice(opsWrap, 'data-exec-ops', value => {
        setDecision('opsResponseId', ui.decision.opsResponseId === value ? null : value || null);
      });
    }
    const shockWrap = rootEl.querySelector('#exec-shock-wrap');
    if (shockWrap) {
      shockWrap.innerHTML = buildShockBannerHtml(shock, activeOpt?.id);
      bindChoice(shockWrap, 'data-shock-opt', value => setDecision('shockOptionId', value));
    }
    const graphEl = rootEl.querySelector('#exec-mini-graph');
    if (graphEl) {
      renderSupplyGraph(graphEl, c.graph, {
        compact: true, domainId: ui.game.domainId, labelPack: ui.activeLabelPack,
        resolvedFillPct: p.projectedMetrics?.serviceLevelPct, selectedNodeId: ui.selectedNodeId,
        onNodeSelect: (id) => { ui.selectedNodeId = id; snapshotActive(); },
      });
    }
    const scoreEl = rootEl.querySelector('#exec-scoreboard');
    if (scoreEl) scoreEl.innerHTML = buildScoreboardRows(ui.game, p);
    if (isTurnLocked()) lockTurnInputs();
  }

  const g = ui.game, turnLocked = isTurnLocked();
  const canGoDeep = !mpHooks?.isDepthLockedSimple?.();
  const mdBtns = MD_OPTIONS.map((md) => {
    const act = ui.decision.markdownAction === md.id;
    return `<button type="button" class="seg-btn ${act ? 'is-active' : ''}" data-exec-md="${escapeHtml(md.id)}" aria-pressed="${act}">${escapeHtml(MD_DEFAULT_LABELS[md.id] || md.label)}</button>`;
  }).join('');
  rootEl.innerHTML = `${planningHeader(ui, mpHooks)}
    <div id="exec-shock-wrap"></div>
    ${buildSimpleCockpitGridHtml({ decision: ui.decision, mName: fullMonth(monthNameOf(g)), mdBtns,
      turnLocked, showResearch: ui.showResearch, domainId: g.domainId, canGoDeep })}`;

  bindMetaBar();
  updateExecDynamic();
  mpHooks?.renderArenaBar?.(rootEl, g);
  rootEl.querySelector('#exec-close-research')?.addEventListener('click', () => toggleResearchDrawer(false));
  rootEl.querySelector('#exec-open-deep')?.addEventListener('click', () => setDepth?.('deep'));
  rootEl.querySelector('#exec-sales-weight').addEventListener('input', e => setDecision('salesWeightPct', Number(e.target.value), { persist: false }));
  rootEl.querySelector('#exec-sales-weight').addEventListener('change', e => {
    if (isTurnLocked()) return;
    const focus = rememberFocus(rootEl);
    ui.decision = { ...ui.decision, salesWeightPct: Number(e.target.value), familyWeights: {} };
    markDirty();
    updateExecDynamic();
    if (focus && !focus.active.isConnected) focus.restore();
  });
  rootEl.querySelector('#exec-autodebias').addEventListener('change', e => setDecision('autoDebias', e.target.checked));
  rootEl.querySelector('#exec-air-chase').addEventListener('input', e => setDecision('airChasePct', Number(e.target.value), { persist: false }));
  rootEl.querySelector('#exec-air-chase').addEventListener('change', e => setDecision('airChasePct', Number(e.target.value), { persist: true }));
  bindChoice(rootEl, 'data-exec-md', value => setDecision('markdownAction', value));
  rootEl.querySelector('#exec-commit').addEventListener('click', commitTurn);
  if (turnLocked) lockTurnInputs();
}

export function renderDeepCockpitView(rootEl, ui, {
  keepFocus = false, mpHooks, isTurnLocked, lockTurnInputs, markDirty,
  snapshotActive, goStage, bindMetaBar, commitTurn, rerenderDeep,
}) {
  const openPanels = keepFocus ? [...rootEl.querySelectorAll('details[open]')].map(el => el.id).filter(Boolean) : [];
  const focus = keepFocus ? rememberFocus(rootEl) : null;
  const { game, stage, decision } = ui;
  const preview = previewMonthPlan(game, decision);
  const comparison = comparePlans(game, preview, ui.comparison, ui.conditionId);
  const refresh = () => rerenderDeep({ keepFocus: true });
  function update(patch) {
    if (isTurnLocked()) return;
    Object.assign(ui, patch);
    markDirty();
    refresh();
  }
  function changeDecision(patch) {
    update({ decision: { ...decision, ...patch } });
  }
  const onViewChange = patch => { Object.assign(ui, patch); refresh(); };
  const setCondition = conditionId => onViewChange({ conditionId });
  const selected = preview.shock?.options.find(o => o.id === decision.shockOptionId);
  rootEl.innerHTML = `${planningHeader(ui, mpHooks)}
    <div class="detailed-plan">
      <nav class="ibp-stepper" aria-label="Planning stages">${STAGES.map(st =>
        `<button type="button" class="ibp-step-btn" data-stage="${st.num}" aria-current="${stage === st.num ? 'step' : 'false'}">
          <span>${st.num}</span> ${st.title}
        </button>`).join('')}</nav>
      ${preview.shock ? `<details id="plan-disruption" class="fold">
        <summary>${escapeHtml(preview.shock.title)} <small>${escapeHtml(selected?.label)} · Change response</small></summary>
        ${buildShockBannerHtml(preview.shock, decision.shockOptionId)}
      </details>` : ''}
      <button type="button" class="impact-link" id="impact-link">
        <span>${comparison.marketUnits ? comparison.condition.name : 'Projected profit'} <strong></strong></span>Compare ↓
      </button>
      <div class="stage-layout">
        <section id="ibp-stage-host" aria-label="${STAGES[stage - 1].title}"></section>
        ${impactPanel(comparison, stage, STAGES[stage], preview.monthLabel, isTurnLocked())}
      </div>
    </div>`;

  const host = rootEl.querySelector('#ibp-stage-host');
  const impactLink = rootEl.querySelector('#impact-link');
  const syncAmount = () => { impactLink.querySelector('strong').textContent = rootEl.querySelector('#draft-profit').textContent; };
  syncAmount();
  impactLink.addEventListener('click', () => {
    rootEl.querySelector('.plan-impact').scrollIntoView({ block: 'center' });
    rootEl.querySelector('#test-market').focus({ preventScroll: true });
  });
  const ctx = {
    game, preview, comparison, decision, stage, stages: STAGES, selectedNodeId: ui.selectedNodeId, labelPack: ui.activeLabelPack,
    stage2Horizon: ui.stage2Horizon, stage2KpiLens: ui.stage2KpiLens,
    onNodeSelect: id => { ui.selectedNodeId = id; snapshotActive(); },
    onViewChange, onDecisionChange: changeDecision,
    onDraftDecision(patch) {
      if (isTurnLocked()) return;
      // Preserve pointer capture and persistent aria-live output until release.
      const live = previewMonthPlan(game, { ...decision, ...patch });
      const cmp = comparePlans(game, live, ui.comparison, ui.conditionId);
      const fig = impactFigures(cmp, stage);
      const outEl = rootEl.querySelector('#draft-profit');
      if (outEl) outEl.textContent = fig.profitText;
      const figEl = rootEl.querySelector('#impact-figures');
      if (figEl) figEl.innerHTML = fig.bodyHtml;
      if (typeof updateStage === 'function') updateStage(live);
      syncAmount();
    },
  };
  const updateStage = STAGES[stage - 1].render(host, ctx);
  bindStageControls(host, ctx);
  bindMetaBar();
  mpHooks?.renderArenaBar?.(rootEl, game);
  bindChoice(rootEl, 'data-shock-opt', shockOptionId => changeDecision({ shockOptionId }));
  bindChoice(rootEl, 'data-stage', value => goStage(Number(value)));
  bindChoice(rootEl, 'data-condition', setCondition);
  rootEl.querySelector('#test-market').addEventListener('change', e => setCondition(e.target.value));
  const pin = (pinned, focusId = '') => {
    update({ comparison: { ...ui.comparison, pinned } });
    if (focusId) rootEl.querySelector(`#${focusId}`)?.focus?.({ preventScroll: true });
  };
  rootEl.querySelector('#pin-draft').addEventListener('click', () => pin(decision));
  rootEl.querySelector('#unpin-draft')?.addEventListener('click', () => pin(null, 'pin-draft'));
  rootEl.querySelector('#restore-draft').addEventListener('click', () => update({ decision: comparison.before.decision }));
  rootEl.querySelector('#ibp-prev-stage')?.addEventListener('click', () => goStage(stage - 1));
  rootEl.querySelector('#ibp-next-stage')?.addEventListener('click', () => goStage(stage + 1));
  rootEl.querySelector('#s6-commit')?.addEventListener('click', commitTurn);
  if (isTurnLocked()) lockTurnInputs();
  for (const id of openPanels) {
    const panel = rootEl.querySelector(`#${id}`);
    if (panel) panel.open = true;
  }
  focus?.restore();
}
