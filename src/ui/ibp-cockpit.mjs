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
  formatSignedPct, formatTons, formatUnits,
} from './format.mjs';
import { renderSupplyGraph } from './supply-graph.mjs';
import { renderDemandStage } from './ibp-stage-demand.mjs';
import { renderOpsStage, buildOpsImpactChips } from './ibp-stage-ops.mjs';
import { renderReconcileStage } from './ibp-stage-reconcile.mjs';
import { renderBoardroomReview } from './game-review.mjs';
import { buildLastMonthChip, readSkipRecapsPref, renderMonthCloseModal, saveSkipRecapsPref } from './month-close.mjs';

const STAGES = [
  { num: 1, title: 'Statistical Fit', sub: '5 models & fan' }, { num: 2, title: 'Sales Consensus', sub: 'Audit & debias' },
  { num: 3, title: 'Supply & Ops', sub: 'Graph & pushback' }, { num: 4, title: 'PVM & Debate', sub: '€0 bridge & C-suite' },
  { num: 5, title: 'MBR Sign-Off', sub: 'Vintage & DEC log' },
];
const MD_OPTIONS = Object.values(MARKDOWN_ACTIONS);

const parseValidSeed = (raw) => {
  const s = String(raw ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n >= 1 && n <= 99999 ? n : null;
};

const buildMonthTrack = (game) => {
  const pips = MONTH_NAMES.map((label, idx) => {
    const isShock = Boolean(game.scenario.shocksByMonth?.[idx]);
    const cls = idx < game.monthIndex ? 'is-done' : idx === game.monthIndex ? 'is-current' : '';
    const st = idx < game.monthIndex ? 'completed' : idx === game.monthIndex ? 'current' : 'upcoming';
    return `<div class="month-pip ${cls}${isShock ? ' is-shock' : ''}" title="${label}${isShock ? ' — Shock event' : ''}" aria-label="${label} (${st}${isShock ? ', shock event' : ''})">${label}</div>`;
  }).join('');
  return `<div class="month-track" aria-label="12 month progress">${pips}</div>`;
};

function buildShockBanner(shock, activeOptId) {
  if (!shock) return '';
  const opts = shock.options.map((o) => `<button type="button" class="shock-option ${o.id === activeOptId ? 'is-selected' : ''}" data-shock-opt="${escapeHtml(o.id)}" aria-pressed="${o.id === activeOptId}"><strong style="font-size:0.82rem">${escapeHtml(o.label)}</strong><span style="font-size:0.8rem;color:var(--ink-secondary)">${escapeHtml(o.detail)}</span></button>`).join('');
  return `<div class="shock-banner ${shock.severity === 'risk' ? 'is-risk' : ''}" role="region" aria-label="Active supply chain shock"><div class="lever-top" style="flex-wrap:wrap;gap:8px"><strong style="font-size:0.96rem;display:inline-flex;align-items:center;gap:7px">${iconSvg('alert', 17)} ${escapeHtml(shock.title)}</strong><span class="badge ${shock.severity === 'risk' ? 'badge-risk' : 'badge-warn'}">${escapeHtml(shock.badge)}</span></div><p style="font-size:0.84rem;line-height:1.45">${escapeHtml(shock.summary)}</p><div class="shock-options">${opts}</div></div>`;
}

function buildMetaBar(ui) {
  const scBtns = SCENARIOS.map((sc) => {
    const act = ui.scenarioId === sc.id;
    return `<button type="button" class="pill-btn ${act ? 'is-active' : ''}" data-scenario="${escapeHtml(sc.id)}" aria-pressed="${act}" title="${escapeHtml(sc.subtitle)}">${escapeHtml(sc.name)}</button>`;
  }).join('');
  return `<div class="exec-meta-bar"><div class="scenario-picker-row" role="group" aria-label="Game scenarios">${scBtns}</div><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">${buildLastMonthChip(ui.lastMonthResult)}<label for="gm-seed-input" style="font-size:0.8rem;font-weight:620;color:var(--ink-muted)">Seed</label><input id="gm-seed-input" type="number" min="1" max="99999" step="1" inputmode="numeric" value="${ui.seed}" class="field-input field-input-seed tabular${ui.seedError ? ' is-invalid' : ''}" aria-describedby="gm-seed-error" aria-invalid="${Boolean(ui.seedError)}" /><button type="button" class="btn btn-sm" id="gm-shuffle" title="Shuffle deterministic seed">Shuffle</button><button type="button" class="btn btn-sm" id="gm-restart">${iconSvg('reset', 14)} Restart</button><span id="gm-seed-error" class="field-error" role="alert"${ui.seedError ? '' : ' hidden'}>${escapeHtml(ui.seedError || '')}</span></div></div>`;
}

function buildScoreboardRows(game, preview) {
  const { projectedMetrics: pm, botPreview: bp } = preview;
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
    return `<button type="button" class="ops-card ${isSel ? 'is-selected' : ''} ${isRed && !isSel ? 'is-alert' : ''}" data-exec-ops="${escapeHtml(opt.id)}" aria-pressed="${isSel}"><div class="lever-top"><strong style="font-size:0.8rem">${escapeHtml(opt.label)}</strong>${isSel ? '<span class="badge badge-good">On</span>' : ''}</div><div class="ops-impacts">${buildOpsImpactChips(opt)}</div></button>`;
  }).join('');
}

/**
 * Create and mount the 12-Month IBP Control Tower Cockpit into `rootEl`.
 */
export function createIbpCockpit(rootEl, { onDepthChange, onFinishedChange } = {}) {
  const initGame = createIbpGame({ scenarioId: SCENARIOS[0].id, seed: SCENARIOS[0].defaultSeed });
  const ui = {
    scenarioId: SCENARIOS[0].id, seed: SCENARIOS[0].defaultSeed, seedError: '',
    game: initGame, decision: getDefaultMonthDecision(initGame), adoptedPackageId: null,
    depth: 'simple', stage: 1, selectedNodeId: null,
    lastMonthResult: null, showMonthClose: false, skipRecaps: readSkipRecapsPref(),
    cardTheme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
  };

  const resetAdopted = () => { ui.adoptedPackageId = null; };
  const goStage = (num) => { ui.stage = Math.max(1, Math.min(5, num)); renderDeep(); window.scrollTo(0, 0); };
  const clearModal = () => { const h = rootEl.querySelector('#mc-modal-host'); h?._mcCleanup?.(); h?.remove(); };
  function syncModal() {
    clearModal();
    if (!ui.showMonthClose || !ui.lastMonthResult) return;
    const host = Object.assign(document.createElement('div'), { id: 'mc-modal-host' });
    rootEl.appendChild(host);
    renderMonthCloseModal(host, ui.lastMonthResult, {
      skipRecaps: ui.skipRecaps,
      onToggleSkip: (v) => { ui.skipRecaps = v; saveSkipRecapsPref(v); },
      onContinue: () => { ui.showMonthClose = false; host.remove(); window.scrollTo(0, 0); },
    });
  }

  function setDepth(next) {
    const mode = next === 'deep' ? 'deep' : 'simple';
    if (ui.depth === mode) return;
    ui.depth = mode;
    if (typeof onDepthChange === 'function') onDepthChange(mode);
    render();
    window.scrollTo(0, 0);
  }

  function startRun(scenarioId = ui.scenarioId, seed = ui.seed) {
    const sc = SCENARIOS.find((s) => s.id === scenarioId) || SCENARIOS[0];
    const cleanSeed = parseValidSeed(seed) ?? sc.defaultSeed;
    Object.assign(ui, {
      scenarioId: sc.id, seed: cleanSeed, seedError: '', game: createIbpGame({ scenarioId: sc.id, seed: cleanSeed }),
      adoptedPackageId: null, stage: 1, selectedNodeId: null, lastMonthResult: null, showMonthClose: false,
    });
    ui.decision = getDefaultMonthDecision(ui.game);
    render();
    window.scrollTo(0, 0);
  }

  function commitTurn() {
    const res = commitIbpMonth(ui.game, ui.decision);
    ui.game = res.game;
    ui.adoptedPackageId = null;
    ui.lastMonthResult = res.monthResult;
    ui.showMonthClose = Boolean(!ui.skipRecaps && res.monthResult);
    if (!ui.game.finished) { ui.decision = getDefaultMonthDecision(ui.game); ui.stage = 1; ui.selectedNodeId = null; }
    render();
    window.scrollTo(0, 0);
  }

  function bindMetaBar() {
    rootEl.querySelectorAll('[data-scenario]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sc = SCENARIOS.find((s) => s.id === btn.dataset.scenario);
        if (sc) startRun(sc.id, sc.defaultSeed);
      });
    });
    const seedInput = rootEl.querySelector('#gm-seed-input');
    const seedErr = rootEl.querySelector('#gm-seed-error');
    const setSeedErr = (msg) => {
      ui.seedError = msg;
      if (seedErr) { seedErr.textContent = msg; seedErr.hidden = !msg; }
      if (seedInput) {
        seedInput.setAttribute('aria-invalid', String(Boolean(msg)));
        seedInput.classList.toggle('is-invalid', Boolean(msg));
      }
    };
    seedInput?.addEventListener('input', (e) => {
      if (!e.target.validity?.badInput && parseValidSeed(e.target.value) !== null) setSeedErr('');
    });
    seedInput?.addEventListener('change', (e) => {
      const parsed = e.target.validity?.badInput ? null : parseValidSeed(e.target.value);
      if (parsed === null) {
        e.target.value = String(ui.seed);
        setSeedErr(`Enter integer 1–99,999 (kept ${ui.seed}).`);
        return;
      }
      startRun(ui.scenarioId, parsed);
    });
    rootEl.querySelector('#gm-shuffle')?.addEventListener('click', () => startRun(ui.scenarioId, Math.floor(1000 + Math.random() * 8999)));
    rootEl.querySelector('#gm-restart')?.addEventListener('click', () => startRun(ui.scenarioId, ui.seed));
    rootEl.querySelector('#mc-reopen-last')?.addEventListener('click', () => { ui.showMonthClose = true; syncModal(); });
  }

  function updateExecDynamic() {
    const p = previewMonthPlan(ui.game, ui.decision);
    const { consensus: cons, constraints: c, bridge, projectedMetrics: pm, shock } = p;
    const biasSev = cons.biasSeverity || (Math.abs(cons.maxAbsFamilyBiasPct ?? cons.biasWarningPct ?? 0) >= 10 ? 'red' : Math.abs(cons.maxAbsFamilyBiasPct ?? cons.biasWarningPct ?? 0) >= 6 ? 'amber' : 'ok');
    const activeOpt = shock?.options?.find((o) => o.id === ui.decision.shockOptionId) || shock?.options?.[0];
    const setText = (id, txt) => { const el = rootEl.querySelector(id); if (el) el.textContent = txt; };
    const instantAir = Math.round(c.instantAirUnits || 0);
    const totalAir = Math.round(c.totalAirUnits ?? ((c.airUnits || 0) + instantAir));
    const kgPerUnit = c.co2PerUnitKg ?? pm.co2PerUnitKg;
    const safNote = (c.airEmissionScale ?? 1) < 0.99 ? ` · SAF ${Math.round((c.airEmissionScale - 1) * 100)}% air CO₂e` : '';

    setText('#exec-sales-val', `${Math.round(ui.decision.salesWeightPct)}% Sales (${formatUnits(cons.totalConsensusUnits)} u)`);
    setText('#exec-trust-pill', `Trust ${Math.round(cons.nextTrust)}/100`);
    setText('#exec-air-val', `${Math.round(ui.decision.airChasePct)}% (${formatUnits(totalAir)} u)`);
    setText('#exec-air-note', `Instant arrival bridge · CO₂e ${formatTons(c.co2Tonnes, 1)} (${kgPerUnit.toFixed(2)} kg/u)${instantAir > 0 ? ` · incl. ${formatUnits(instantAir)} shock air u` : ''}${safNote}.`);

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
    const mdBtns = MD_OPTIONS.map((md) => {
      const act = ui.decision.markdownAction === md.id;
      return `<button type="button" class="seg-btn ${act ? 'is-active' : ''}" data-exec-md="${escapeHtml(md.id)}" aria-pressed="${act}">${escapeHtml(md.label)}</button>`;
    }).join('');
    rootEl.innerHTML = `
      <div class="section-header">
        <div class="section-title-group">
          <h1 class="page-title">${escapeHtml(g.scenario.name)} — ${mName} (Month ${g.monthIndex + 1} / 12)</h1>
          <p class="page-lead">Make 4 executive calls and race the Shadow OR Bot, or open the 5-Stage IBP Workbench anytime.</p>
        </div>
        <button type="button" class="expand-cta" id="exec-go-deeper">${iconSvg('layers', 15)} Go Deeper: 5-Stage IBP ${iconSvg('chevronDown', 15)}</button>
      </div>
      ${buildMetaBar(ui)}
      ${buildMonthTrack(g)}
      <div id="exec-shock-wrap"></div>
      <div class="exec-cockpit-grid">
        <div class="exec-controls-grid">
          <div class="card">
            <div class="card-head" style="margin-bottom:8px"><h2 class="card-title">${iconSvg('users', 16)} 1. Stat ↔ Sales Consensus</h2><span class="badge badge-neutral" id="exec-trust-pill">Trust —</span></div>
            <div class="lever-item">
              <div class="lever-top"><label class="lever-label" for="exec-sales-weight">Weight on Sales Proposal</label><span class="lever-val tabular" id="exec-sales-val">—</span></div>
              <input id="exec-sales-weight" type="range" min="0" max="100" step="5" value="${Math.round(ui.decision.salesWeightPct)}" />
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:4px;flex-wrap:wrap">
                <span class="badge badge-good" id="exec-bias-pill">Bias 0.0%</span>
                <label class="checkbox-hit" for="exec-autodebias"><input id="exec-autodebias" type="checkbox" ${ui.decision.autoDebias ? 'checked' : ''} /><span>Auto-Debias</span></label>
              </div>
            </div>
          </div>
          <div class="card">
            <div class="card-head" style="margin-bottom:8px"><h2 class="card-title">${iconSvg('plane', 16)} 2. Air-Chase Expedite</h2><span class="badge badge-neutral">€5.50/u · 9.1 kg</span></div>
            <div class="lever-item">
              <div class="lever-top"><label class="lever-label" for="exec-air-chase">Expedite Share</label><span class="lever-val tabular" id="exec-air-val">—</span></div>
              <input id="exec-air-chase" type="range" min="0" max="40" step="1" value="${Math.round(ui.decision.airChasePct)}" />
              <p class="lever-help" id="exec-air-note">—</p>
            </div>
          </div>
          <div class="card" style="grid-column:1 / -1">
            <div class="card-head" style="margin-bottom:8px"><h2 class="card-title">${iconSvg('shield', 16)} 3. Ops Pushback 1-Click Response</h2><span class="badge badge-good" id="exec-ops-badge">Balanced</span></div>
            <div class="ops-cards-grid" id="exec-ops-grid"></div>
          </div>
          <div class="card" style="grid-column:1 / -1">
            <div class="card-head" style="margin-bottom:8px"><h2 class="card-title">${iconSvg('dollar', 16)} 4. Pricing &amp; Markdown Stance</h2><span class="badge badge-neutral">Commercial lever</span></div>
            <div class="seg-group" role="group" aria-label="Pricing and markdown stance">${mdBtns}</div>
          </div>
        </div>
        <aside class="exec-rail">
          <div class="card">
            <div class="card-head" style="margin-bottom:8px"><h2 class="card-title">${iconSvg('network', 16)} Mini Supply Network</h2><span class="badge badge-neutral" id="exec-budget-badge">—</span></div>
            <div id="exec-mini-graph"></div>
          </div>
          <div class="card">
            <div class="card-head" style="margin-bottom:8px"><h2 class="card-title">${iconSvg('trophy', 16)} Live Scoreboard</h2><span class="badge badge-cobalt">You vs. OR Bot</span></div>
            <div class="scoreboard-row" style="background:transparent;border:none;padding:2px 10px;font-weight:700;color:var(--ink-muted)"><span>Metric</span><span>You</span><span>OR Bot</span></div>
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
      rootEl.querySelectorAll('[data-exec-md]').forEach((b) => {
        const isAct = b === btn;
        b.classList.toggle('is-active', isAct);
        b.setAttribute('aria-pressed', String(isAct));
      });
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
    rootEl.querySelectorAll('[data-shock-opt]').forEach((btn) => btn.addEventListener('click', () => { ui.decision.shockOptionId = btn.dataset.shockOpt; resetAdopted(); renderDeep(); }));
    rootEl.querySelectorAll('[data-stage]').forEach((btn) => btn.addEventListener('click', () => goStage(Number(btn.dataset.stage))));

    const host = rootEl.querySelector('#ibp-stage-host');
    const ctx = {
      game: g, preview, decision: ui.decision, stage: ui.stage, selectedNodeId: ui.selectedNodeId,
      adoptedPackageId: ui.adoptedPackageId,
      onPrevStage: () => goStage(ui.stage - 1),
      onNextStage: () => goStage(ui.stage + 1),
      onSelectModel: (modelId) => { ui.decision.modelId = modelId; resetAdopted(); renderDeep(); },
      onSalesWeightChange: (val) => { ui.decision.salesWeightPct = val; ui.decision.familyWeights = {}; resetAdopted(); renderDeep(); },
      onFamilyWeightChange: (fid, val) => { ui.decision.familyWeights = { ...ui.decision.familyWeights, [fid]: val }; resetAdopted(); renderDeep(); },
      onResetFamilyWeights: () => { ui.decision.familyWeights = {}; resetAdopted(); renderDeep(); },
      onToggleAutoDebias: (on) => { ui.decision.autoDebias = on; resetAdopted(); renderDeep(); },
      onAuditProposal: (id) => { if (!ui.decision.auditedIds.includes(id)) ui.decision.auditedIds = [...ui.decision.auditedIds, id]; renderDeep(); },
      onNodeSelect: (id) => { ui.selectedNodeId = id; },
      onDecisionChange: (patch) => { ui.decision = { ...ui.decision, ...patch }; resetAdopted(); renderDeep(); },
      onAdoptPackage: (pkg) => { ui.decision = { ...ui.decision, familyWeights: {}, ...pkg.decisionPatch }; ui.adoptedPackageId = pkg.id; renderDeep(); },
      onCommitMonth: commitTurn,
    };
    if (ui.stage <= 2) renderDemandStage(host, ctx);
    else if (ui.stage === 3) renderOpsStage(host, ctx);
    else renderReconcileStage(host, ctx);
  }

  function render() {
    clearModal();
    if (typeof onFinishedChange === 'function') onFinishedChange(Boolean(ui.game.finished));
    if (ui.game.finished) {
      renderBoardroomReview(rootEl, ui.game, {
        cardTheme: ui.cardTheme,
        onThemeChange: (next) => { ui.cardTheme = next; render(); },
        onReplay: () => startRun(ui.scenarioId, ui.seed),
        onSwitchScenario: () => startRun(SCENARIOS[(SCENARIOS.findIndex((s) => s.id === ui.scenarioId) + 1) % SCENARIOS.length].id),
      });
    } else if (ui.depth === 'deep') renderDeep();
    else renderSimple();
    syncModal();
  }

  render();
  return {
    setDepth,
    getDepth: () => ui.depth,
    syncTheme: (theme) => { ui.cardTheme = theme === 'dark' ? 'dark' : 'light'; if (ui.game.finished) render(); },
  };
}
