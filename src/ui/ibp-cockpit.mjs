/**
 * ChainCraft — 12-Month IBP Control Tower Cockpit
 * Progressive Disclosure: 1-Screen Executive (Simple) on top, Deep 6-Stage IBP Workbench underneath.
 */

import { SCENARIOS, rollFreshRunSeed } from '../engine/shocks.mjs';
import {
  MARKDOWN_ACTIONS, MONTH_NAMES, createIbpGame, getDefaultMonthDecision, previewMonthPlan, commitIbpMonth,
} from '../engine/ibp-cycle.mjs';
import { iconSvg } from './icons.mjs';
import { escapeHtml, formatPct, formatSignedEur, formatSignedPct, formatTons, formatUnits } from './format.mjs';
import { renderSupplyGraph } from './supply-graph.mjs';
import { renderPortfolioStage } from './ibp-stage-portfolio.mjs';
import { renderDemandStage } from './ibp-stage-demand.mjs';
import { renderOpsStage, buildOpsImpactChips } from './ibp-stage-ops.mjs';
import { renderCustomerStage } from './ibp-stage-customers.mjs';
import { renderReconcileStage } from './ibp-stage-reconcile.mjs';
import { renderBoardroomReview, syncReviewMpPodium } from './game-review.mjs';
import { readSkipRecapsPref, renderMonthCloseModal, saveSkipRecapsPref } from './month-close.mjs';
import {
  cloneJson, createSessionStore, formatRunMonthLabel, buildMetaBarHtml, syncMonthCloseModal,
  parseValidSeed, buildMonthTrackHtml, buildShockBannerHtml, bindMetaBarEvents, buildAdvActivePill, buildScoreboardRows,
} from './run-sessions.mjs';

const STAGES = [
  { num: 1, title: 'Portfolio & SKU', sub: 'Tail cut & NPI' }, { num: 2, title: 'Statistical Fit', sub: '5 models & fan' },
  { num: 3, title: 'Sales Consensus', sub: 'Audit & debias' }, { num: 4, title: 'Constraints & Ops', sub: '5 caps & shadow €' },
  { num: 5, title: 'Customer & CTS', sub: 'Tiers & 95% SLA' }, { num: 6, title: 'PVM & MBR', sub: '€0 bridge & sign-off' },
];
const MD_OPTIONS = Object.values(MARKDOWN_ACTIONS);
const LOCK_SEL = '.exec-controls-grid input, .exec-controls-grid button, #exec-shock-wrap button, .shock-banner button, #ibp-stage-host input, #ibp-stage-host select, #ibp-stage-host textarea, #ibp-stage-host button:not(#s6-prev)';

function buildOpsButtons(constraints, selectedId) {
  const isRed = constraints.pushbackSeverity === 'red';
  return constraints.pushbackOptions.map((opt) => {
    const isSel = opt.id === selectedId;
    return `<button type="button" class="ops-card ${isSel ? 'is-selected' : ''} ${isRed && !isSel ? 'is-alert' : ''}" data-exec-ops="${escapeHtml(opt.id)}" aria-pressed="${isSel}"><div class="lever-top"><strong style="font-size:0.8rem">${escapeHtml(opt.label)}</strong>${isSel ? '<span class="badge badge-good">On</span>' : ''}</div><div class="ops-impacts">${buildOpsImpactChips(opt)}</div></button>`;
  }).join('');
}

export function createIbpCockpit(rootEl, { onDepthChange, onFinishedChange } = {}) {
  const sessions = createSessionStore(SCENARIOS);
  const savedActiveId = sessions.getActiveScenarioId();
  const savedSlot = savedActiveId ? sessions.load(savedActiveId) : null;
  const fallbackSc = SCENARIOS.find((s) => s.id === savedActiveId) || SCENARIOS[0];
  const initSeed = savedSlot?.seed ?? rollFreshRunSeed(fallbackSc.defaultSeed);
  const initGame = savedSlot?.game || createIbpGame({ scenarioId: fallbackSc.id, seed: initSeed });
  const ui = {
    scenarioId: savedSlot?.scenarioId || fallbackSc.id, seed: initSeed, seedError: '',
    game: initGame, decision: { ...getDefaultMonthDecision(initGame), ...(savedSlot?.decision || {}) },
    adoptedPackageId: savedSlot?.adoptedPackageId || null, depth: savedSlot?.depth === 'deep' ? 'deep' : 'simple',
    stage: savedSlot?.stage || 1, dirty: Boolean(savedSlot),
    selectedNodeId: savedSlot?.selectedNodeId || null, lastMonthResult: savedSlot?.lastMonthResult || null,
    showMonthClose: false, inspectMonthIdx: null, isHistoricalModal: false,
    skipRecaps: readSkipRecapsPref(), confirmAction: null, sessionNotice: '',
    cardTheme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
  };
  let confirmTimer = 0, mpHooks = null, soloBackup = null;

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
  const syncModal = () => syncMonthCloseModal(rootEl, ui, { renderMonthCloseModal, saveSkipRecapsPref });
  const openInspectModal = (idx = null) => { ui.inspectMonthIdx = idx; ui.isHistoricalModal = true; ui.showMonthClose = true; syncModal(); };
  const lockTurnInputs = () => rootEl.querySelectorAll(LOCK_SEL).forEach((el) => { el.disabled = true; });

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
    const sc = SCENARIOS.find((s) => s.id === scenarioId) || SCENARIOS[0];
    const cleanSeed = parseValidSeed(seed) ?? sc.defaultSeed;
    if (clearSaved) sessions.clear(sc.id);
    Object.assign(ui, {
      scenarioId: sc.id, seed: cleanSeed, seedError: '', game: createIbpGame({ scenarioId: sc.id, seed: cleanSeed }),
      adoptedPackageId: null, stage: 1, dirty: false, selectedNodeId: null, lastMonthResult: null,
      showMonthClose: false, inspectMonthIdx: null, isHistoricalModal: false, sessionNotice: notice,
    });
    ui.decision = getDefaultMonthDecision(ui.game);
    snapshotActive(); render(); window.scrollTo(0, 0);
  }

  function switchScenario(targetId) {
    if (isMpActive() || targetId === ui.scenarioId) return;
    clearConfirm();
    const prevSc = SCENARIOS.find((s) => s.id === ui.scenarioId);
    const targetSc = SCENARIOS.find((s) => s.id === targetId);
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
    const { tailCutPct, npiGate, prepackRatio, customerPolicy, customerPriorities } = ui.decision;
    const carryProps = { tailCutPct, npiGate, prepackRatio, customerPolicy, customerPriorities };
    if (mpHooks?.onCommitTurn?.(ui.game, ui.decision, carryProps)) return;
    applyCommittedResult(commitIbpMonth(ui.game, ui.decision), carryProps);
  }

  const bindMetaBar = () => bindMetaBarEvents(rootEl, ui, {
    hasMidRunProgress, armConfirm, switchScenario, startRun,
    onReopenLast: () => openInspectModal(ui.lastMonthResult?.monthIdx ?? null),
    onInspectMonth: (idx) => openInspectModal(idx),
  });

  function updateExecDynamic() {
    const p = previewMonthPlan(ui.game, ui.decision);
    const { consensus: cons, constraints: c, bridge, projectedMetrics: pm, shock } = p;
    const biasSev = cons.biasSeverity || (Math.abs(cons.maxAbsFamilyBiasPct ?? cons.biasWarningPct ?? 0) >= 10 ? 'red' : Math.abs(cons.maxAbsFamilyBiasPct ?? cons.biasWarningPct ?? 0) >= 6 ? 'amber' : 'ok');
    const activeOpt = shock?.options?.find((o) => o.id === ui.decision.shockOptionId) || shock?.options?.[0];
    const setText = (id, txt) => { const el = rootEl.querySelector(id); if (el) el.textContent = txt; };
    const instantAir = Math.round(c.instantAirUnits || 0);
    const totalAir = Math.round(c.totalAirUnits ?? ((c.airUnits || 0) + instantAir));
    const kgPerUnit = c.co2PerUnitKg ?? pm.co2PerUnitKg;
    const airScale = c.airEmissionScale ?? 1;
    const isSaf = airScale < 0.99;
    const safNote = isSaf ? ` · SAF ${Math.round((airScale - 1) * 100)}% air CO₂e` : '';

    setText('#exec-sales-val', `${Math.round(ui.decision.salesWeightPct)}% Sales (${formatUnits(cons.totalConsensusUnits)} u)`);
    setText('#exec-trust-pill', `Trust ${Math.round(cons.projectedTrust ?? cons.nextTrust)}/100`);
    setText('#exec-air-val', `${Math.round(ui.decision.airChasePct)}% (${formatUnits(totalAir)} u)`);
    setText('#exec-air-note', `Instant arrival bridge · CO₂e ${formatTons(c.co2Tonnes, 1)} (${kgPerUnit.toFixed(2)} kg/u)${instantAir > 0 ? ` · incl. ${formatUnits(instantAir)} shock air u` : ''}${safNote}.`);
    const airBadge = rootEl.querySelector('#exec-air-badge');
    if (airBadge) { airBadge.className = `badge ${isSaf ? 'badge-good' : 'badge-neutral'}`; airBadge.textContent = `€5.50/u · ${(9.12 * airScale).toFixed(1)} kg${isSaf ? ' · SAF' : ''}`; }
    const biasPill = rootEl.querySelector('#exec-bias-pill');
    if (biasPill) {
      const showMax = cons.hasBiasOffsetMasking || (biasSev !== 'ok' && cons.maxAbsFamilyBiasPct != null);
      biasPill.className = `badge ${biasSev === 'red' ? 'badge-risk' : biasSev === 'amber' ? 'badge-warn' : 'badge-good'}`;
      biasPill.textContent = `Bias ${formatSignedPct(cons.biasWarningPct, 1)}${showMax ? ` (max ${formatPct(Math.abs(cons.maxAbsFamilyBiasPct), 1)})` : ''}`;
      biasPill.title = cons.hasBiasOffsetMasking ? `Opposing family biases offset at aggregate level (max family ${formatPct(Math.abs(cons.maxAbsFamilyBiasPct), 1)})` : '';
    }
    const sevBadge = rootEl.querySelector('#exec-ops-badge');
    if (sevBadge) {
      const bCount = c.bottleneckCount ?? 0;
      sevBadge.className = `badge ${bCount > 0 || c.pushbackSeverity === 'red' ? 'badge-risk' : c.pushbackSeverity === 'amber' ? 'badge-warn' : 'badge-good'}`;
      sevBadge.innerHTML = bCount > 0 || c.pushbackSeverity === 'red' ? `<span class="status-dot is-pulse" aria-hidden="true"></span>${bCount > 0 ? `${bCount} Bottleneck${bCount === 1 ? '' : 's'}` : 'Pushback Active'}` : c.pushbackSeverity === 'amber' ? 'Tight Capacity' : 'Balanced';
    }
    const opsWrap = rootEl.querySelector('#exec-ops-grid');
    if (opsWrap) {
      opsWrap.innerHTML = buildOpsButtons(c, ui.decision.opsResponseId);
      opsWrap.querySelectorAll('[data-exec-ops]').forEach((btn) => btn.addEventListener('click', () => { if (!isTurnLocked()) { ui.decision.opsResponseId = btn.dataset.execOps; markDirty(); updateExecDynamic(); } }));
    }
    const shockWrap = rootEl.querySelector('#exec-shock-wrap');
    if (shockWrap) {
      shockWrap.innerHTML = buildShockBannerHtml(shock, activeOpt?.id);
      shockWrap.querySelectorAll('[data-shock-opt]').forEach((btn) => btn.addEventListener('click', () => { if (!isTurnLocked()) { ui.decision.shockOptionId = btn.dataset.shockOpt; markDirty(); updateExecDynamic(); } }));
    }
    const graphEl = rootEl.querySelector('#exec-mini-graph');
    if (graphEl) renderSupplyGraph(graphEl, c.graph, { compact: true, selectedNodeId: ui.selectedNodeId, onNodeSelect: (id) => { ui.selectedNodeId = id; snapshotActive(); } });
    const scoreEl = rootEl.querySelector('#exec-scoreboard');
    if (scoreEl) scoreEl.innerHTML = buildScoreboardRows(ui.game, p);
    const gapEl = rootEl.querySelector('#exec-budget-badge');
    if (gapEl) { gapEl.className = `badge ${bridge.gapToBudgetEur >= -10_000 ? 'badge-good' : 'badge-warn'}`; gapEl.textContent = `Budget ${formatSignedEur(bridge.gapToBudgetEur)}`; }
  }

  function renderSimple() {
    const g = ui.game, mName = MONTH_NAMES[g.monthIndex], advPill = buildAdvActivePill(ui.decision);
    const turnLocked = isTurnLocked(), depthLocked = Boolean(mpHooks?.isDepthLockedSimple?.());
    const mdBtns = MD_OPTIONS.map((md) => {
      const act = ui.decision.markdownAction === md.id;
      return `<button type="button" class="seg-btn ${act ? 'is-active' : ''}" data-exec-md="${escapeHtml(md.id)}" aria-pressed="${act}">${escapeHtml(md.label)}</button>`;
    }).join('');
    rootEl.innerHTML = `
      <div id="mp-arena-host" hidden></div>
      <div class="section-header">
        <div class="section-title-group"><h1 class="page-title">${escapeHtml(g.scenario.name)} — ${mName} (Month ${g.monthIndex + 1} / 12)</h1><p class="page-lead">Make 4 executive calls and race the Shadow OR Bot, or open the 6-Stage IBP Workbench anytime.</p></div>
        <div style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap">${advPill}<button type="button" class="btn expand-cta" id="exec-go-deeper"${depthLocked ? ' disabled hidden title="Room locked to Executive Simple Only"' : ''}>${iconSvg('layers', 15)} Go Deeper: 6-Stage IBP ${iconSvg('chevronDown', 15)}</button></div>
      </div>
      ${buildMetaBarHtml(ui, SCENARIOS, sessions, { confirmAction: ui.confirmAction, mpLock: mpHooks?.getMetaLock?.() || null })}
      ${buildMonthTrackHtml(g)}
      <div id="exec-shock-wrap"></div>
      <div class="exec-cockpit-grid">
        <div class="exec-controls-grid">
          <div class="card">
            <div class="card-head" style="margin-bottom:8px"><h2 class="card-title">${iconSvg('users', 16)} 1. Stat ↔ Sales Consensus</h2><span class="badge badge-neutral" id="exec-trust-pill">Trust —</span></div>
            <div class="lever-item">
              <div class="lever-top"><label class="lever-label" for="exec-sales-weight">Weight on Sales Proposal</label><span class="lever-val tabular" id="exec-sales-val">—</span></div>
              <input id="exec-sales-weight" type="range" min="0" max="100" step="5" value="${Math.round(ui.decision.salesWeightPct)}" />
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:4px;flex-wrap:wrap"><span class="badge badge-good" id="exec-bias-pill">Bias 0.0%</span><label class="checkbox-hit" for="exec-autodebias"><input id="exec-autodebias" type="checkbox" ${ui.decision.autoDebias ? 'checked' : ''} /><span>Auto-Debias</span></label></div>
            </div>
          </div>
          <div class="card">
            <div class="card-head" style="margin-bottom:8px"><h2 class="card-title">${iconSvg('plane', 16)} 2. Air-Chase Expedite</h2><span class="badge badge-neutral" id="exec-air-badge">€5.50/u · 9.1 kg</span></div>
            <div class="lever-item">
              <div class="lever-top"><label class="lever-label" for="exec-air-chase">Expedite Share</label><span class="lever-val tabular" id="exec-air-val">—</span></div>
              <input id="exec-air-chase" type="range" min="0" max="40" step="1" value="${Math.round(ui.decision.airChasePct)}" />
              <p class="lever-help" id="exec-air-note">—</p>
            </div>
          </div>
          <div class="card" style="grid-column:1 / -1"><div class="card-head" style="margin-bottom:8px"><h2 class="card-title">${iconSvg('shield', 16)} 3. Ops Pushback 1-Click Response</h2><span class="badge badge-good" id="exec-ops-badge">Balanced</span></div><div class="ops-cards-grid" id="exec-ops-grid"></div></div>
          <div class="card" style="grid-column:1 / -1"><div class="card-head" style="margin-bottom:8px"><h2 class="card-title">${iconSvg('dollar', 16)} 4. Pricing &amp; Markdown Stance</h2><span class="badge badge-neutral">Commercial lever</span></div><div class="seg-group" role="group" aria-label="Pricing and markdown stance">${mdBtns}</div></div>
        </div>
        <aside class="exec-rail">
          <div class="card"><div class="card-head" style="margin-bottom:8px"><h2 class="card-title">${iconSvg('network', 16)} Mini Supply Network</h2><span class="badge badge-neutral" id="exec-budget-badge">—</span></div><div id="exec-mini-graph"></div></div>
          <div class="card">
            <div class="card-head" style="margin-bottom:8px"><h2 class="card-title">${iconSvg('trophy', 16)} Live Scoreboard</h2><span class="badge badge-cobalt">You vs. OR Bot</span></div>
            <div class="scoreboard-row" style="background:transparent;border:none;padding:2px 10px;font-weight:700;color:var(--ink-muted)"><span>Metric</span><span>You</span><span>OR Bot</span></div>
            <div class="scoreboard-list" id="exec-scoreboard"></div>
            <button type="button" class="btn btn-primary btn-lg" id="exec-commit" style="width:100%;margin-top:12px"${turnLocked ? ' disabled' : ''}>${turnLocked ? '✓ Locked In — Waiting for Peers...' : `Commit ${mName} ${iconSvg('arrowRight', 17)}`}</button>
          </div>
        </aside>
      </div>`;

    bindMetaBar();
    updateExecDynamic();
    mpHooks?.renderArenaBar?.(rootEl, g);
    rootEl.querySelector('#exec-go-deeper').addEventListener('click', () => setDepth('deep'));
    rootEl.querySelector('#exec-sales-weight').addEventListener('input', (e) => { ui.decision.salesWeightPct = Number(e.target.value); markDirty(); updateExecDynamic(); });
    rootEl.querySelector('#exec-autodebias').addEventListener('change', (e) => { ui.decision.autoDebias = Boolean(e.target.checked); markDirty(); updateExecDynamic(); });
    rootEl.querySelector('#exec-air-chase').addEventListener('input', (e) => { ui.decision.airChasePct = Number(e.target.value); markDirty(); updateExecDynamic(); });
    rootEl.querySelectorAll('[data-exec-md]').forEach((btn) => btn.addEventListener('click', () => {
      if (isTurnLocked()) return;
      ui.decision.markdownAction = btn.dataset.execMd;
      rootEl.querySelectorAll('[data-exec-md]').forEach((b) => { b.classList.toggle('is-active', b === btn); b.setAttribute('aria-pressed', String(b === btn)); });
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
    const g = ui.game, mName = MONTH_NAMES[g.monthIndex], preview = previewMonthPlan(g, ui.decision), turnLocked = isTurnLocked();
    const mutateDeep = (fn) => { if (!isTurnLocked()) { fn(); markDirty(); renderDeep({ keepFocus: true }); } };
    rootEl.innerHTML = `
      <div id="mp-arena-host" hidden></div>
      <div class="section-header">
        <div class="section-title-group"><h1 class="page-title">${escapeHtml(g.scenario.name)} — ${mName} Deep 6-Stage IBP Cycle</h1><p class="page-lead">Walk all 6 integrated stages: SKU portfolio &amp; NPI, statistical arena, consensus audit, 5-constraint shadow tower, customer Cost-to-Serve, and zero-plug PVM / MBR sign-off.</p></div>
        <button type="button" class="btn" id="deep-back-simple">${iconSvg('chevronUp', 15)} Back to Executive View</button>
      </div>
      ${buildMetaBarHtml(ui, SCENARIOS, sessions, { confirmAction: ui.confirmAction, mpLock: mpHooks?.getMetaLock?.() || null })}
      ${buildMonthTrackHtml(g)}
      ${buildShockBannerHtml(preview.shock, ui.decision.shockOptionId)}
      <nav class="ibp-stepper" aria-label="6-stage IBP cycle">${
        STAGES.map((st) => {
          const isAct = ui.stage === st.num, isDone = st.num < ui.stage;
          return `<button type="button" class="ibp-step-btn ${isAct ? 'is-active' : ''} ${isDone ? 'is-done' : ''}" data-stage="${st.num}" aria-current="${isAct ? 'step' : 'false'}"><span class="ibp-step-num">${isDone ? iconSvg('check', 13) : st.num}</span><span class="ibp-step-text"><span class="ibp-step-title">${escapeHtml(st.title)}</span><span class="ibp-step-sub">${escapeHtml(st.sub)}</span></span></button>`;
        }).join('')
      }</nav>
      <div id="ibp-stage-host"></div>`;

    bindMetaBar();
    mpHooks?.renderArenaBar?.(rootEl, g);
    rootEl.querySelector('#deep-back-simple').addEventListener('click', () => setDepth('simple'));
    rootEl.querySelectorAll('[data-shock-opt]').forEach((btn) => btn.addEventListener('click', () => mutateDeep(() => { ui.decision.shockOptionId = btn.dataset.shockOpt; resetAdopted(); })));
    rootEl.querySelectorAll('[data-stage]').forEach((btn) => btn.addEventListener('click', () => goStage(Number(btn.dataset.stage))));

    const host = rootEl.querySelector('#ibp-stage-host');
    const ctx = {
      game: g, preview, decision: ui.decision, stage: ui.stage, selectedNodeId: ui.selectedNodeId,
      adoptedPackageId: ui.adoptedPackageId, turnLocked,
      onPrevStage: () => goStage(ui.stage - 1), onNextStage: () => goStage(ui.stage + 1),
      onSelectModel: (modelId) => mutateDeep(() => { ui.decision.modelId = modelId; resetAdopted(); }),
      onSalesWeightChange: (val) => mutateDeep(() => { ui.decision.salesWeightPct = val; ui.decision.familyWeights = {}; resetAdopted(); }),
      onFamilyWeightChange: (fid, val) => mutateDeep(() => { ui.decision.familyWeights = { ...ui.decision.familyWeights, [fid]: val }; resetAdopted(); }),
      onResetFamilyWeights: () => mutateDeep(() => { ui.decision.familyWeights = {}; resetAdopted(); }),
      onToggleAutoDebias: (on) => mutateDeep(() => { ui.decision.autoDebias = on; resetAdopted(); }),
      onAuditProposal: (id) => mutateDeep(() => { if (!ui.decision.auditedIds.includes(id)) ui.decision.auditedIds = [...ui.decision.auditedIds, id]; }),
      onNodeSelect: (id) => { ui.selectedNodeId = id; snapshotActive(); },
      onDraftDecision: (patch) => { if (!isTurnLocked()) { applyPatch(patch); markDirty(); } },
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
    if (typeof onFinishedChange === 'function') onFinishedChange(Boolean(ui.game.finished));
    if (ui.game.finished) {
      renderBoardroomReview(rootEl, ui.game, {
        cardTheme: ui.cardTheme, onThemeChange: (next) => { ui.cardTheme = next; render(); },
        onNewRun: () => startRun(ui.scenarioId, rollFreshRunSeed(ui.seed)),
        onReplay: () => startRun(ui.scenarioId, ui.seed),
        onSwitchScenario: () => switchScenario(SCENARIOS[(SCENARIOS.findIndex((s) => s.id === ui.scenarioId) + 1) % SCENARIOS.length].id),
        onInspectMonth: (idx) => openInspectModal(idx),
        ...(mpHooks?.getReviewProps?.() || {}),
      });
    } else if (mpHooks?.renderRoleplay?.(rootEl, ui, openInspectModal)) { /* Role-Play Workbench */ }
    else if (ui.depth === 'deep') renderDeep();
    else renderSimple();
    syncModal();
  }

  function enterMpMatch({ scenarioId, seed, targetMonth = 0, forceSimple = false, initialGame = null } = {}) {
    clearConfirm();
    const sc = SCENARIOS.find((s) => s.id === scenarioId) || SCENARIOS[0], cleanSeed = parseValidSeed(seed) ?? sc.defaultSeed;
    let g = initialGame || createIbpGame({ scenarioId: sc.id, seed: cleanSeed });
    while (!initialGame && g.monthIndex < Math.min(12, Math.max(0, Number(targetMonth) || 0)) && !g.finished) g = commitIbpMonth(g, getDefaultMonthDecision(g)).game;
    Object.assign(ui, {
      scenarioId: sc.id, seed: cleanSeed, seedError: '', game: g, depth: forceSimple ? 'simple' : ui.depth,
      adoptedPackageId: null, stage: 1, dirty: false, selectedNodeId: null, lastMonthResult: g.monthResults?.at(-1) || null,
      showMonthClose: false, inspectMonthIdx: null, isHistoricalModal: false, sessionNotice: '', decision: g.finished ? {} : getDefaultMonthDecision(g),
    });
    render(); window.scrollTo(0, 0);
  }

  render();
  return {
    setDepth, getDepth: () => ui.depth, attachMultiplayer: (hooks) => { mpHooks = hooks; }, getHandles: () => ({ rootEl, ui }),
    syncTheme: (theme) => { ui.cardTheme = theme === 'dark' ? 'dark' : 'light'; if (ui.game.finished) render(); },
    getRunInfo: () => ({ scenarioId: ui.scenarioId, seed: ui.seed, monthIndex: ui.game.monthIndex, finished: Boolean(ui.game.finished), game: ui.game, decision: ui.decision }),
    backupSoloSession: () => {
      if (soloBackup) return;
      snapshotActive();
      const { scenarioId, seed, game, decision, depth, stage, dirty, adoptedPackageId, selectedNodeId, lastMonthResult } = ui;
      soloBackup = cloneJson({ scenarioId, seed, game, decision, depth, stage, dirty, adoptedPackageId, selectedNodeId, lastMonthResult });
    },
    enterMpMatch, applyMpCommittedTurn: applyCommittedResult, commitCurrentTurn: commitTurn, rerender: render,
    exitMpMatch: () => {
      clearConfirm();
      if (soloBackup) { Object.assign(ui, cloneJson(soloBackup), { showMonthClose: false, inspectMonthIdx: null, isHistoricalModal: false, sessionNotice: '' }); soloBackup = null; }
      render(); window.scrollTo(0, 0);
    },
    patchArenaBar: () => mpHooks?.renderArenaBar?.(rootEl, ui.game),
    patchReviewPodium: () => { if (ui.game.finished) syncReviewMpPodium(rootEl, { ...(mpHooks?.getReviewProps?.() || {}), botSummary: ui.game.review?.bot || null, rpSummary: ui.game.roleplayLog?.length ? ui.game.roleplaySummary : null }); },
  };
}
