/**
 * ChainCraft — 12-Month IBP Control Tower Cockpit
 * Progressive Disclosure: Executive (Simple) on top, Deep 5-Stage IBP Workbench underneath.
 */

import { SCENARIOS } from '../engine/shocks.mjs';
import {
  MARKDOWN_ACTIONS, MONTH_NAMES, createIbpGame, getDefaultMonthDecision,
  previewMonthPlan, commitIbpMonth,
} from '../engine/ibp-cycle.mjs';
import { iconSvg } from './icons.mjs';
import {
  escapeHtml, formatCompactEur, formatPct, formatSignedEur,
  formatSignedPct, formatSignedPp, formatSignedTons, formatTons, formatUnits,
} from './format.mjs';
import { renderSupplyGraph } from './supply-graph.mjs';
import { renderDemandStage } from './ibp-stage-demand.mjs';
import { renderOpsStage } from './ibp-stage-ops.mjs';
import { renderReconcileStage } from './ibp-stage-reconcile.mjs';
import { renderBoardroomReview } from './game-review.mjs';

const STAGES = [
  { num: 1, title: 'Statistical Fit', sub: '5 models & fan' },
  { num: 2, title: 'Sales Consensus', sub: 'Audit & debias' },
  { num: 3, title: 'Supply & Ops', sub: 'Graph & pushback' },
  { num: 4, title: 'PVM & Debate', sub: '€0 bridge & C-suite' },
  { num: 5, title: 'MBR Sign-Off', sub: 'Vintage & DEC log' },
];

const MD_OPTIONS = Object.values(MARKDOWN_ACTIONS);

const buildMonthTrack = (game) => `<div class="month-track" aria-label="12 month progress">${
  MONTH_NAMES.map((label, idx) => {
    const isShock = Boolean(game.scenario.shocksByMonth?.[idx]);
    const cls = idx < game.monthIndex ? 'is-done' : idx === game.monthIndex ? 'is-current' : '';
    return `<div class="month-pip ${cls} ${isShock ? 'is-shock' : ''}" title="${label}${isShock ? ' — Shock event' : ''}">${label}</div>`;
  }).join('')
}</div>`;

function buildShockBanner(shock, activeOptId) {
  if (!shock) return '';
  return `<div class="shock-banner ${shock.severity === 'risk' ? 'is-risk' : ''}" role="region" aria-label="Active supply chain shock">
    <div class="lever-top" style="flex-wrap:wrap;gap:8px">
      <strong style="font-size:0.96rem;display:inline-flex;align-items:center;gap:7px">${iconSvg('alert', 17)} ${escapeHtml(shock.title)}</strong>
      <span class="badge ${shock.severity === 'risk' ? 'badge-risk' : 'badge-warn'}">${escapeHtml(shock.badge)}</span>
    </div>
    <p style="font-size:0.84rem;line-height:1.45">${escapeHtml(shock.summary)}</p>
    <div class="shock-options">${shock.options.map((opt) => `
      <button type="button" class="shock-option ${opt.id === activeOptId ? 'is-selected' : ''}" data-shock-opt="${escapeHtml(opt.id)}" aria-pressed="${opt.id === activeOptId}">
        <strong style="font-size:0.82rem">${escapeHtml(opt.label)}</strong>
        <span style="font-size:0.74rem;color:var(--ink-secondary)">${escapeHtml(opt.detail)}</span>
      </button>`).join('')}
    </div>
  </div>`;
}

function buildMetaBar(ui) {
  return `<div class="exec-meta-bar">
    <div class="scenario-picker-row" role="group" aria-label="Game scenarios">${
      SCENARIOS.map((sc) => `<button type="button" class="pill-btn ${ui.scenarioId === sc.id ? 'is-active' : ''}" data-scenario="${escapeHtml(sc.id)}" title="${escapeHtml(sc.subtitle)}">${escapeHtml(sc.name)}</button>`).join('')
    }</div>
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <label for="gm-seed-input" style="font-size:0.78rem;font-weight:620;color:var(--ink-muted)">Seed</label>
      <input id="gm-seed-input" type="number" min="1" max="99999" value="${ui.seed}" class="field-input field-input-seed tabular" />
      <button type="button" class="btn btn-sm" id="gm-shuffle" title="Shuffle deterministic seed">Shuffle</button>
      <button type="button" class="btn btn-sm" id="gm-restart">${iconSvg('reset', 14)} Restart</button>
    </div>
  </div>`;
}

function buildScoreboardRows(game, preview) {
  const pm = preview.projectedMetrics;
  const bp = preview.botPreview;
  const rows = [
    ['Proj. YTD EBT', formatCompactEur(game.human.cumEbtEur + pm.ebtEur, 2), formatCompactEur(bp.cumEbtEur, 2)],
    ['Month Fill Rate', formatPct(pm.serviceLevelPct, 1), formatPct(bp.serviceLevelPct, 1)],
    ['Peak Hub Util', formatPct(preview.constraints.peakHubUtilPct, 0), formatPct(bp.peakHubUtilPct, 0)],
    ['YTD Freight CO₂e', formatTons(game.human.cumCo2Kg / 1000 + pm.co2Tonnes, 0), formatTons(game.bot.cumCo2Kg / 1000 + bp.co2Tonnes, 0)],
    ['Comm. Trust', `${Math.round(preview.consensus.nextTrust)} / 100`, `${Math.round(game.bot.trust)} / 100`],
    ['Month Score', pm.balancedScore.toFixed(1), bp.balancedScore.toFixed(1)],
  ];
  return rows.map(([k, y, b]) => `<div class="scoreboard-row"><span>${k}</span><strong>${y}</strong><span style="color:var(--ink-muted)">${b}</span></div>`).join('');
}

function buildOpsButtons(constraints, selectedId) {
  const isRed = constraints.pushbackSeverity === 'red';
  return constraints.pushbackOptions.map((opt) => {
    const isSel = opt.id === selectedId;
    return `<button type="button" class="ops-card ${isSel ? 'is-selected' : ''} ${isRed && !isSel ? 'is-alert' : ''}" data-exec-ops="${escapeHtml(opt.id)}" aria-pressed="${isSel}">
      <div class="lever-top"><strong style="font-size:0.79rem">${escapeHtml(opt.label)}</strong>${isSel ? '<span class="badge badge-good">On</span>' : ''}</div>
      <div class="ops-impacts">
        <span>EBT ${formatSignedEur(opt.ebtDeltaEur)}</span>
        <span>· Hub ${formatPct(opt.hubPeakAfterPct, 0)}</span>
        <span>· Fill ${formatSignedPp(opt.fillRateDeltaPp)}</span>
        <span>· ${formatSignedTons(opt.co2DeltaTonnes)}</span>
      </div>
    </button>`;
  }).join('');
}

/**
 * Create and mount the 12-Month IBP Control Tower Cockpit into `rootEl`.
 */
export function createIbpCockpit(rootEl, { onDepthChange } = {}) {
  const initGame = createIbpGame({ scenarioId: SCENARIOS[0].id, seed: SCENARIOS[0].defaultSeed });
  const ui = {
    scenarioId: SCENARIOS[0].id,
    seed: SCENARIOS[0].defaultSeed,
    game: initGame,
    decision: getDefaultMonthDecision(initGame),
    depth: 'simple',
    stage: 1,
    selectedNodeId: null,
    cardTheme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
  };

  function setDepth(next) {
    const mode = next === 'deep' ? 'deep' : 'simple';
    if (ui.depth === mode) return;
    ui.depth = mode;
    if (typeof onDepthChange === 'function') onDepthChange(mode);
    render();
  }

  function startRun(scenarioId = ui.scenarioId, seed = ui.seed) {
    const sc = SCENARIOS.find((s) => s.id === scenarioId) || SCENARIOS[0];
    const cleanSeed = Number.isFinite(Number(seed)) && Number(seed) > 0 ? Math.round(Number(seed)) : sc.defaultSeed;
    ui.scenarioId = sc.id;
    ui.seed = cleanSeed;
    ui.game = createIbpGame({ scenarioId: sc.id, seed: cleanSeed });
    ui.decision = getDefaultMonthDecision(ui.game);
    ui.stage = 1;
    ui.selectedNodeId = null;
    render();
  }

  function commitTurn() {
    const res = commitIbpMonth(ui.game, ui.decision);
    ui.game = res.game;
    if (!ui.game.finished) {
      ui.decision = getDefaultMonthDecision(ui.game);
      ui.stage = 1;
      ui.selectedNodeId = null;
    }
    render();
  }

  function bindMetaBar() {
    rootEl.querySelectorAll('[data-scenario]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sc = SCENARIOS.find((s) => s.id === btn.dataset.scenario);
        if (sc) startRun(sc.id, sc.defaultSeed);
      });
    });
    rootEl.querySelector('#gm-seed-input')?.addEventListener('change', (e) => {
      startRun(ui.scenarioId, Math.max(1, Math.round(Number(e.target.value) || ui.seed)));
    });
    rootEl.querySelector('#gm-shuffle')?.addEventListener('click', () => startRun(ui.scenarioId, Math.floor(1000 + Math.random() * 8999)));
    rootEl.querySelector('#gm-restart')?.addEventListener('click', () => startRun(ui.scenarioId, ui.seed));
  }

  function updateExecDynamic() {
    const p = previewMonthPlan(ui.game, ui.decision);
    const { consensus: cons, constraints: c, bridge, projectedMetrics: pm, shock } = p;
    const biasAbs = Math.abs(cons.biasWarningPct || 0);
    const activeOpt = shock?.options?.find((o) => o.id === ui.decision.shockOptionId) || shock?.options?.[0];
    const setText = (id, txt) => { const el = rootEl.querySelector(id); if (el) el.textContent = txt; };

    setText('#exec-sales-val', `${Math.round(ui.decision.salesWeightPct)}% Sales (${formatUnits(cons.totalConsensusUnits)} u)`);
    setText('#exec-trust-pill', `Trust ${Math.round(cons.nextTrust)}/100`);
    setText('#exec-air-val', `${Math.round(ui.decision.airChasePct)}% (${formatUnits(c.airUnits)} u)`);
    setText('#exec-air-note', `Instant arrival bridge · Freight CO₂e ${formatTons(c.co2Tonnes, 1)} (${pm.co2PerUnitKg.toFixed(2)} kg/u).`);

    const biasPill = rootEl.querySelector('#exec-bias-pill');
    if (biasPill) {
      biasPill.className = `badge ${biasAbs >= 7 ? 'badge-risk' : biasAbs >= 3.5 ? 'badge-warn' : 'badge-good'}`;
      biasPill.textContent = `Bias ${formatSignedPct(cons.biasWarningPct, 1)}`;
    }
    const sevBadge = rootEl.querySelector('#exec-ops-badge');
    if (sevBadge) {
      sevBadge.className = `badge ${c.pushbackSeverity === 'red' ? 'badge-risk' : c.pushbackSeverity === 'amber' ? 'badge-warn' : 'badge-good'}`;
      sevBadge.innerHTML = c.pushbackSeverity === 'red' ? '<span class="status-dot is-pulse" aria-hidden="true"></span>Pushback Active' : c.pushbackSeverity === 'amber' ? 'Tight Capacity' : 'Balanced';
    }
    const opsWrap = rootEl.querySelector('#exec-ops-grid');
    if (opsWrap) {
      opsWrap.innerHTML = buildOpsButtons(c, ui.decision.opsResponseId);
      opsWrap.querySelectorAll('[data-exec-ops]').forEach((btn) => btn.addEventListener('click', () => {
        ui.decision.opsResponseId = btn.dataset.execOps;
        updateExecDynamic();
      }));
    }
    const shockWrap = rootEl.querySelector('#exec-shock-wrap');
    if (shockWrap) {
      shockWrap.innerHTML = buildShockBanner(shock, activeOpt?.id);
      shockWrap.querySelectorAll('[data-shock-opt]').forEach((btn) => btn.addEventListener('click', () => {
        ui.decision.shockOptionId = btn.dataset.shockOpt;
        updateExecDynamic();
      }));
    }
    const graphEl = rootEl.querySelector('#exec-mini-graph');
    if (graphEl) {
      renderSupplyGraph(graphEl, c.graph, { compact: true, selectedNodeId: ui.selectedNodeId, onNodeSelect: (id) => { ui.selectedNodeId = id; } });
    }
    const scoreEl = rootEl.querySelector('#exec-scoreboard');
    if (scoreEl) scoreEl.innerHTML = buildScoreboardRows(ui.game, p);
    const gapEl = rootEl.querySelector('#exec-budget-badge');
    if (gapEl) {
      gapEl.className = `badge ${bridge.gapToBudgetEur >= -10_000 ? 'badge-good' : 'badge-warn'}`;
      gapEl.textContent = `Budget ${formatSignedEur(bridge.gapToBudgetEur)}`;
    }
  }

  function renderSimple() {
    const g = ui.game;
    const mName = MONTH_NAMES[g.monthIndex];
    rootEl.innerHTML = `
      <div class="section-header">
        <div class="section-title-group">
          <h1 class="page-title">${escapeHtml(g.scenario.name)} — ${mName} (Month ${g.monthIndex + 1} / 12)</h1>
          <p class="page-lead">Make 4 executive calls below and race the Shadow OR Bot, or open the full 5-Stage IBP Workbench anytime.</p>
        </div>
        <button type="button" class="expand-cta" id="exec-go-deeper">${iconSvg('layers', 15)} Go Deeper: Open 5-Stage IBP Cycle ${iconSvg('chevronDown', 15)}</button>
      </div>
      ${buildMetaBar(ui)}
      ${buildMonthTrack(g)}
      <div id="exec-shock-wrap"></div>
      <div class="exec-cockpit-grid">
        <div class="exec-controls-grid">
          <div class="card">
            <div class="card-head" style="margin-bottom:8px">
              <h2 class="card-title">${iconSvg('users', 16)} 1. Stat ↔ Sales Consensus</h2>
              <span class="badge badge-neutral" id="exec-trust-pill">Trust —</span>
            </div>
            <div class="lever-item">
              <div class="lever-top">
                <label class="lever-label" for="exec-sales-weight">Weight on Sales Proposal</label>
                <span class="lever-val tabular" id="exec-sales-val">—</span>
              </div>
              <input id="exec-sales-weight" type="range" min="0" max="100" step="5" value="${Math.round(ui.decision.salesWeightPct)}" />
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:4px;flex-wrap:wrap">
                <span class="badge badge-good" id="exec-bias-pill">Bias 0.0%</span>
                <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.76rem;color:var(--ink-secondary);cursor:pointer">
                  <input id="exec-autodebias" type="checkbox" ${ui.decision.autoDebias ? 'checked' : ''} /> Auto-Debias
                </label>
              </div>
            </div>
          </div>
          <div class="card">
            <div class="card-head" style="margin-bottom:8px">
              <h2 class="card-title">${iconSvg('plane', 16)} 2. Air-Chase Expedite</h2>
              <span class="badge badge-neutral">€5.50/u · 9.1 kg</span>
            </div>
            <div class="lever-item">
              <div class="lever-top">
                <label class="lever-label" for="exec-air-chase">Expedite Share</label>
                <span class="lever-val tabular" id="exec-air-val">—</span>
              </div>
              <input id="exec-air-chase" type="range" min="0" max="40" step="1" value="${Math.round(ui.decision.airChasePct)}" />
              <p class="lever-help" id="exec-air-note">—</p>
            </div>
          </div>
          <div class="card" style="grid-column:1 / -1">
            <div class="card-head" style="margin-bottom:8px">
              <h2 class="card-title">${iconSvg('shield', 16)} 3. Ops Pushback 1-Click Response</h2>
              <span class="badge badge-good" id="exec-ops-badge">Balanced</span>
            </div>
            <div class="ops-cards-grid" id="exec-ops-grid"></div>
          </div>
          <div class="card" style="grid-column:1 / -1">
            <div class="card-head" style="margin-bottom:8px">
              <h2 class="card-title">${iconSvg('dollar', 16)} 4. Pricing &amp; Markdown Stance</h2>
              <span class="badge badge-neutral">Commercial lever</span>
            </div>
            <div class="seg-group" role="group" aria-label="Pricing and markdown stance">${
              MD_OPTIONS.map((md) => `<button type="button" class="seg-btn ${ui.decision.markdownAction === md.id ? 'is-active' : ''}" data-exec-md="${escapeHtml(md.id)}">${escapeHtml(md.label)}</button>`).join('')
            }</div>
          </div>
        </div>
        <aside class="exec-rail">
          <div class="card">
            <div class="card-head" style="margin-bottom:8px">
              <h2 class="card-title">${iconSvg('network', 16)} Mini Supply Network</h2>
              <span class="badge badge-neutral" id="exec-budget-badge">—</span>
            </div>
            <div id="exec-mini-graph"></div>
          </div>
          <div class="card">
            <div class="card-head" style="margin-bottom:8px">
              <h2 class="card-title">${iconSvg('trophy', 16)} Live Scoreboard</h2>
              <span class="badge badge-cobalt">You vs. OR Bot</span>
            </div>
            <div class="scoreboard-row" style="background:transparent;border:none;padding:2px 10px;font-weight:700;color:var(--ink-muted)">
              <span>Metric</span><span>You</span><span>OR Bot</span>
            </div>
            <div class="scoreboard-list" id="exec-scoreboard"></div>
            <button type="button" class="btn btn-primary btn-lg" id="exec-commit" style="width:100%;margin-top:12px">Commit ${mName} ${iconSvg('arrowRight', 17)}</button>
          </div>
        </aside>
      </div>`;

    bindMetaBar();
    updateExecDynamic();
    rootEl.querySelector('#exec-go-deeper').addEventListener('click', () => setDepth('deep'));
    rootEl.querySelector('#exec-sales-weight').addEventListener('input', (e) => { ui.decision.salesWeightPct = Number(e.target.value); updateExecDynamic(); });
    rootEl.querySelector('#exec-autodebias').addEventListener('change', (e) => { ui.decision.autoDebias = Boolean(e.target.checked); updateExecDynamic(); });
    rootEl.querySelector('#exec-air-chase').addEventListener('input', (e) => { ui.decision.airChasePct = Number(e.target.value); updateExecDynamic(); });
    rootEl.querySelectorAll('[data-exec-md]').forEach((btn) => btn.addEventListener('click', () => {
      ui.decision.markdownAction = btn.dataset.execMd;
      rootEl.querySelectorAll('[data-exec-md]').forEach((b) => b.classList.toggle('is-active', b === btn));
      updateExecDynamic();
    }));
    rootEl.querySelector('#exec-commit').addEventListener('click', commitTurn);
  }

  function renderDeep() {
    const g = ui.game;
    const mName = MONTH_NAMES[g.monthIndex];
    const preview = previewMonthPlan(g, ui.decision);
    rootEl.innerHTML = `
      <div class="section-header">
        <div class="section-title-group">
          <h1 class="page-title">${escapeHtml(g.scenario.name)} — ${mName} Deep IBP Cycle</h1>
          <p class="page-lead">Walk all 5 integrated stages: model fit arena, evidence-audited consensus, 4-tier supply network, zero-plug PVM bridge, and MBR sign-off.</p>
        </div>
        <button type="button" class="btn" id="deep-back-simple">${iconSvg('chevronUp', 15)} Back to Executive View</button>
      </div>
      ${buildMetaBar(ui)}
      ${buildMonthTrack(g)}
      ${buildShockBanner(preview.shock, ui.decision.shockOptionId)}
      <nav class="ibp-stepper" aria-label="5-stage IBP cycle">${
        STAGES.map((st) => {
          const isAct = ui.stage === st.num;
          const isDone = st.num < ui.stage;
          return `<button type="button" class="ibp-step-btn ${isAct ? 'is-active' : ''} ${isDone ? 'is-done' : ''}" data-stage="${st.num}" aria-current="${isAct ? 'step' : 'false'}">
            <span class="ibp-step-num">${isDone ? iconSvg('check', 13) : st.num}</span>
            <span class="ibp-step-text"><span class="ibp-step-title">${st.title}</span><span class="ibp-step-sub">${st.sub}</span></span>
          </button>`;
        }).join('')
      }</nav>
      <div id="ibp-stage-host"></div>`;

    bindMetaBar();
    rootEl.querySelector('#deep-back-simple').addEventListener('click', () => setDepth('simple'));
    rootEl.querySelectorAll('[data-shock-opt]').forEach((btn) => btn.addEventListener('click', () => { ui.decision.shockOptionId = btn.dataset.shockOpt; renderDeep(); }));
    rootEl.querySelectorAll('[data-stage]').forEach((btn) => btn.addEventListener('click', () => { ui.stage = Number(btn.dataset.stage); renderDeep(); }));

    const host = rootEl.querySelector('#ibp-stage-host');
    const ctx = {
      game: g, preview, decision: ui.decision, stage: ui.stage, selectedNodeId: ui.selectedNodeId,
      onPrevStage: () => { ui.stage = Math.max(1, ui.stage - 1); renderDeep(); },
      onNextStage: () => { ui.stage = Math.min(5, ui.stage + 1); renderDeep(); },
      onSelectModel: (modelId) => { ui.decision.modelId = modelId; renderDeep(); },
      onSalesWeightChange: (val) => { ui.decision.salesWeightPct = val; renderDeep(); },
      onFamilyWeightChange: (fid, val) => { ui.decision.familyWeights = { ...ui.decision.familyWeights, [fid]: val }; renderDeep(); },
      onToggleAutoDebias: (on) => { ui.decision.autoDebias = on; renderDeep(); },
      onAuditProposal: (id) => { if (!ui.decision.auditedIds.includes(id)) ui.decision.auditedIds = [...ui.decision.auditedIds, id]; renderDeep(); },
      onNodeSelect: (id) => { ui.selectedNodeId = id; },
      onDecisionChange: (patch) => { ui.decision = { ...ui.decision, ...patch }; renderDeep(); },
      onAdoptPackage: (pkg) => { ui.decision = { ...ui.decision, ...pkg.decisionPatch }; renderDeep(); },
      onCommitMonth: commitTurn,
    };
    if (ui.stage <= 2) renderDemandStage(host, ctx);
    else if (ui.stage === 3) renderOpsStage(host, ctx);
    else renderReconcileStage(host, ctx);
  }

  function render() {
    if (ui.game.finished) {
      renderBoardroomReview(rootEl, ui.game, {
        cardTheme: ui.cardTheme,
        onThemeChange: (next) => { ui.cardTheme = next; render(); },
        onReplay: () => startRun(ui.scenarioId, ui.seed),
        onSwitchScenario: () => startRun(SCENARIOS[(SCENARIOS.findIndex((s) => s.id === ui.scenarioId) + 1) % SCENARIOS.length].id),
      });
      return;
    }
    if (ui.depth === 'deep') renderDeep();
    else renderSimple();
  }

  render();
  return {
    setDepth,
    getDepth: () => ui.depth,
    syncTheme: (theme) => { ui.cardTheme = theme === 'dark' ? 'dark' : 'light'; if (ui.game.finished) render(); },
  };
}
