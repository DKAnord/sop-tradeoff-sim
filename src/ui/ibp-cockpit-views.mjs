/**
 * ChainCraft — IBP Cockpit View Renderers (Executive Simple & Deep 6-Stage)
 */

import { buildDecisionContext } from '../engine/decision-context.mjs';
import { MARKDOWN_ACTIONS, MONTH_NAMES, previewMonthPlan } from '../engine/ibp-cycle.mjs';
import { ALL_SCENARIOS } from '../engine/shocks.mjs';
import { buildFashionExecBarHtml } from './fashion-panels.mjs';
import { escapeHtml } from './format.mjs';
import {
  buildExecOpsSectionHtml, buildHorizonContextStripHtml, buildSimpleCockpitGridHtml,
  buildStickyStageTickerHtml, patchExecContextIndicators, patchStickyStageTicker,
} from './ibp-horizon-ticker.mjs';
import { renderCustomerStage } from './ibp-stage-customers.mjs';
import { renderDemandStage } from './ibp-stage-demand.mjs';
import { buildOpsImpactChips, renderOpsStage } from './ibp-stage-ops.mjs';
import { renderPortfolioStage } from './ibp-stage-portfolio.mjs';
import { renderReconcileStage } from './ibp-stage-reconcile.mjs';
import { iconSvg } from './icons.mjs';
import {
  buildAdvActivePill, buildCompactMissionStripHtml, buildMonthTrackHtml,
  buildScoreboardRows, buildShockBannerHtml,
} from './run-sessions.mjs';
import { renderSupplyGraph } from './supply-graph.mjs';

export const STAGES = [
  { num: 1, title: 'Portfolio & SKU', sub: 'Tail cut & NPI' }, { num: 2, title: 'Statistical Fit', sub: '5 models & fan' },
  { num: 3, title: 'Sales Consensus', sub: 'Audit & debias' }, { num: 4, title: 'Constraints & Ops', sub: '5 caps & shadow €' },
  { num: 5, title: 'Customer & CTS', sub: 'Tiers & 95% SLA' }, { num: 6, title: 'PVM & MBR', sub: '€0 bridge & sign-off' },
];
const MD_DEFAULT_LABELS = { hold: 'Hold List Price', targeted: 'Tactical Promo -15%', clearance: 'End-of-Season -30%' };
const MD_OPTIONS = Object.values(MARKDOWN_ACTIONS);
export const LOCK_SEL = '.exec-controls-grid input, .exec-controls-grid button, #exec-shock-wrap button, .shock-banner button, #ibp-stage-host input, #ibp-stage-host select, #ibp-stage-host textarea, #ibp-stage-host button, #ibp-quick-commit';

const monthNameOf = (g) => g?.monthNames?.[g?.monthIndex] || MONTH_NAMES[g?.monthIndex] || 'Jan';

export function renderSimpleCockpitView(rootEl, ui, {
  mpHooks, isTurnLocked, lockTurnInputs, markDirty, snapshotActive,
  toggleResearchDrawer, bindMetaBar, setDepth, commitTurn,
}) {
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
      shockWrap.querySelectorAll('[data-shock-opt]').forEach((btn) => btn.addEventListener('click', () => {
        if (!isTurnLocked()) { ui.decision.shockOptionId = btn.dataset.shockOpt; markDirty(); updateExecDynamic(); }
      }));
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
      <div class="exec-go-deeper-wrap"><button type="button" class="btn expand-cta" id="exec-go-deeper"${depthLocked ? ' disabled hidden title="Room locked to Executive Simple Only"' : ''}>${iconSvg('layers', 15)} Go Deeper: 6-Stage IBP ${iconSvg('chevronDown', 15)}</button></div>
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

export function renderDeepCockpitView(rootEl, ui, {
  keepFocus = false, mpHooks, isTurnLocked, lockTurnInputs, markDirty,
  snapshotActive, resetAdopted, applyPatch, goStage, bindMetaBar, setDepth,
  commitTurn, rerenderDeep,
}) {
  const focusId = keepFocus && typeof document !== 'undefined' && rootEl.contains(document.activeElement)
    ? document.activeElement?.id
    : '';
  const g = ui.game, mName = monthNameOf(g), preview = previewMonthPlan(g, ui.decision), turnLocked = isTurnLocked();
  const dctx = preview.decisionContext || buildDecisionContext(g, preview, ui.decision);
  const mutateDeep = (fn) => { if (!isTurnLocked()) { fn(); markDirty(); rerenderDeep({ keepFocus: true }); } };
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
    onStage2ViewChange: (patch) => { Object.assign(ui, patch); rerenderDeep({ keepFocus: true }); },
    onStage6LensChange: (lens) => { ui.stage6KpiLens = lens; rerenderDeep({ keepFocus: true }); },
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
  if (focusId && typeof document !== 'undefined') document.getElementById(focusId)?.focus({ preventScroll: true });
}
