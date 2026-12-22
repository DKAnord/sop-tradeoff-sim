/**
 * ChainCraft — Sandbox Explorable View
 * Interactive 6-lever + collapsible Advanced (Portfolio, Constraints & Customer Mix) S&OP workbench with live OR Pareto frontier.
 */

import {
  DEFAULT_LEVERS,
  DEMAND_REGIME_CATALOG,
  DEMAND_REGIME_IDS,
  LEVER_BOUNDS,
  MODEL,
  POLICY_MATURITY_CATALOG,
  POLICY_MATURITY_IDS,
  SANDBOX_CUSTOMER_POLICY_CATALOG,
  computeRegimeOrderJumpDemo,
  runVn2Replay,
} from '../engine/model.mjs';
import { solvePareto } from '../engine/optimizer.mjs';
import { SANDBOX_PRESETS } from '../engine/shocks.mjs';
import { getResearchNote } from '../engine/decision-context.mjs';
import { iconSvg } from './icons.mjs';
import {
  fmtEurM, fmtEurK, fmtSignedEurK, fmtPct, fmtSignedPct,
  fmtCo2, fmtSignedCo2, escapeHtml,
} from './format.mjs';
import { renderParetoChart, renderTrajectoryChart } from './charts.mjs';
import { renderSandboxSciencePanel } from './sandbox-science-panel.mjs';

const LEVER_META = [
  { key: 'airChasePct', label: 'Air-Bridge Surge Share', unit: '%', help: '0% = Ocean Base (€0.85/u, 0.44 kg CO₂e/u) vs air-bridge surge (€5.50/u, 9.1 kg).' },
  { key: 'safetyWeeks', label: 'Safety Stock Cover', unit: ' wk', help: 'Target buffer stock ahead of ocean arrival. Protects fill rate, ties up capital.' },
  { key: 'leadTimeDays', label: 'Ocean Lead Time', unit: ' d', help: 'Asia–Europe voyage duration. Longer transit locks up pipeline working capital.' },
  { key: 'markdownWeek', label: 'Q4 Markdown Trigger', unit: '', prefix: 'Wk ', help: 'Wk 4 clears surplus gently with some cannibalization; Wk 10 risks liquidation loss.' },
  { key: 'demandVolatility', label: 'Demand Volatility (MAPE)', unit: '%', help: 'Seeded forecast error amplitude driving stockout and overstock swings.' },
  { key: 'salesBiasPct', label: 'Sales Forecast Bias', unit: '%', signed: true, help: 'Systematic commercial optimism (+) or sandbagging (−) applied to order forecasts.' },
];

const ADV_POLICY_IDS = ['fair_share', 'pocket_margin_lp', 'sla_shield', 'd2c_cash_first'];

function deltaBadge(text, isGood, isNeutral = false) {
  const cls = isNeutral ? 'badge-neutral' : isGood ? 'badge-good' : 'badge-warn';
  return `<span class="badge ${cls}">${escapeHtml(text)}</span>`;
}

function fmtLeverVal(meta, val) {
  const prefix = meta.prefix || '';
  const sign = meta.signed && val > 0 ? '+' : '';
  return `${prefix}${sign}${val}${meta.unit}`;
}

export function createSandboxView(rootEl) {
  const state = {
    levers: { ...DEFAULT_LEVERS },
    options: { carbonPriceEur: MODEL.carbonPriceEur, oceanDistanceKm: undefined, seed: 2026 },
    activePresetId: null,
    paretoMetric: 'carbon',
    lastResult: null,
  };

  const policyOptsHtml = ADV_POLICY_IDS.map((id) => {
    const item = SANDBOX_CUSTOMER_POLICY_CATALOG[id] || { id, label: id };
    return `<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)}</option>`;
  }).join('');
  const regimeOptsHtml = DEMAND_REGIME_IDS.map((id) => {
    const item = DEMAND_REGIME_CATALOG[id] || { id, label: id };
    return `<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)}</option>`;
  }).join('');
  const maturityOptsHtml = POLICY_MATURITY_IDS.map((id) => {
    const item = POLICY_MATURITY_CATALOG[id] || { id, label: id };
    return `<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)}</option>`;
  }).join('');
  const tailBounds = LEVER_BOUNDS.tailCutPct || { min: 0, max: 35, step: 1 };
  const matBounds = LEVER_BOUNDS.materialCapPct || { min: 75, max: 115, step: 1 };
  const tbsNote = getResearchNote('tailored_base_surge');

  rootEl.innerHTML = `
    <div class="section-header">
      <div class="section-title-group">
        <h1 class="page-title">S&amp;OP Trade-Off Explorable</h1>
        <p class="page-lead">Sweep air freight, safety cover, lead times, Q4 markdown timing, commercial bias, and advanced portfolio / customer Cost-to-Serve rules against a live deterministic OR Pareto frontier.</p>
      </div>
      <div class="preset-row" id="sb-presets" role="group" aria-label="Scenario presets"></div>
    </div>

    <div class="kpi-strip" id="sb-kpis"></div>

    <div class="sandbox-grid">
      <aside class="card" aria-label="Policy levers">
        <div class="card-head">
          <h2 class="card-title">${iconSvg('sliders', 17)} Policy Levers</h2>
          <span class="badge badge-cobalt" id="sb-score-badge">Score —</span>
        </div>

        <div class="score-bar-track" aria-hidden="true" style="margin-bottom:14px">
          <div class="score-bar-fill" id="sb-score-fill" style="width:0%"></div>
        </div>

        <div class="lever-list" id="sb-levers"></div>

        <label class="toggle-row" for="sb-autodebias" style="margin-top:14px">
          <input id="sb-autodebias" type="checkbox" ${state.levers.autoDebias ? 'checked' : ''} />
          <span class="toggle-copy">
            <strong>Auto-Debias Forecasts</strong>
            <span>Applies statistical bias correction before replenishment orders lock in.</span>
          </span>
        </label>

        <details class="sandbox-adv-details" id="sb-adv-details">
          <summary><span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap"><span>Advanced: Portfolio, Constraints, Inventory Science &amp; Customer Mix</span><span class="adv-active-pill" id="sb-adv-pill" hidden>Active</span></span></summary>
          <div class="sandbox-adv-body">
            <div class="lever-item">
              <div class="lever-top"><label class="lever-label" for="lever-tailCutPct">Long-Tail SKU Cut</label><span class="lever-val tabular" id="val-tailCutPct">0% (1,200 SKUs)</span></div>
              <input id="lever-tailCutPct" name="tailCutPct" data-adv-lever="tailCutPct" type="range" min="${tailBounds.min}" max="${tailBounds.max}" step="${tailBounds.step}" value="${state.levers.tailCutPct}" />
              <p class="lever-help">80/20 Pareto tail pruning: cuts forecast noise &amp; setup hours (12–20% sweet spot).</p>
            </div>
            <div class="lever-item">
              <div class="lever-top"><label class="lever-label" for="lever-customerPolicy">Customer Allocation Rule</label><span class="lever-val tabular" id="val-customerPolicy">Fair Share</span></div>
              <select id="lever-customerPolicy" name="customerPolicy" data-adv-select="customerPolicy" class="field-select">${policyOptsHtml}</select>
              <p class="lever-help">Governs shortage rationing across 95% Key Account OTIF SLAs, D2C cash, and Off-Price.</p>
            </div>
            <div class="lever-item">
              <div class="lever-top"><label class="lever-label" for="lever-materialCapPct">Tier-2 Material Quota</label><span class="lever-val tabular" id="val-materialCapPct">100%</span></div>
              <input id="lever-materialCapPct" name="materialCapPct" data-adv-lever="materialCapPct" type="range" min="${matBounds.min}" max="${matBounds.max}" step="${matBounds.step}" value="${state.levers.materialCapPct}" />
              <p class="lever-help">Upstream specialty trim &amp; fabric cap (&lt;100% throttles surge; &gt;100% pays retainer).</p>
            </div>
            <div class="lever-item">
              <div class="lever-top"><label class="lever-label" for="lever-demandRegime">Demand Regime</label><span class="lever-val tabular" id="val-demandRegime">Lost Sales</span></div>
              <select id="lever-demandRegime" name="demandRegime" data-adv-select="demandRegime" class="field-select">${regimeOptsHtml}</select>
              <p class="lever-help">Sets whether stockouts vanish (B2C) or carry forward as backorders (B2B / Hybrid).</p>
            </div>
            <div class="lever-item">
              <div class="lever-top"><label class="lever-label" for="lever-policyMaturity">Inventory Policy Maturity</label><span class="lever-val tabular" id="val-policyMaturity">Standard</span></div>
              <select id="lever-policyMaturity" name="policyMaturity" data-adv-select="policyMaturity" class="field-select">${maturityOptsHtml}</select>
              <p class="lever-help">Compare static z·σ·√L (L1), risk-horizon RMSE (L2), and dynamic coverage (L3).</p>
            </div>
            <label class="toggle-row sb-adv-check-row" for="lever-censoredHistory">
              <input id="lever-censoredHistory" name="censoredHistory" data-adv-check="censoredHistory" type="checkbox" ${state.levers.censoredHistory ? 'checked' : ''} />
              <span class="toggle-copy">
                <strong>Censored ERP Sales Feed</strong>
                <span>Feeds clipped sales instead of true demand into forecasts, triggering the stockout-poisoning death spiral.</span>
              </span>
            </label>
          </div>
        </details>

        <div class="card-subtle" style="margin-top:10px">
          <div class="lever-top">
            <span class="lever-label" style="font-size:0.82rem">EU ETS Carbon Price</span>
            <span class="lever-val tabular" id="sb-carbon-val">€85 / t</span>
          </div>
          <p class="lever-help" id="sb-context-note">Ocean voyage: 18,500 km · Seed 2026 · 630 candidates swept.</p>
          <details class="ibp-research-drawer" style="margin-top:6px">
            <summary>Research Backing: ${escapeHtml(tbsNote.shortTitle)} (${escapeHtml(tbsNote.citation)})</summary>
            <p>${escapeHtml(tbsNote.summary)} <strong>Practice:</strong> ${escapeHtml(tbsNote.implication)}</p>
          </details>
        </div>

        <div class="control-actions">
          <button type="button" class="btn btn-cobalt" id="sb-snap">${iconSvg('target', 16)} Snap to OR Optimum</button>
          <button type="button" class="btn" id="sb-reset">${iconSvg('reset', 15)} Reset</button>
        </div>
      </aside>

      <div class="charts-column">
        <div class="card">
          <div class="card-head">
            <div>
              <h2 class="card-title">${iconSvg('chart', 17)} Pareto Frontier</h2>
              <p class="card-subtitle" id="sb-solver-meta">Deterministic sweep running locally in browser.</p>
            </div>
            <div class="preset-row" role="group" aria-label="Frontier X axis">
              <button type="button" class="pill-btn is-active" data-metric="carbon" aria-pressed="true">EBT vs. CO₂e</button>
              <button type="button" class="pill-btn" data-metric="wc" aria-pressed="false">EBT vs. Working Capital</button>
            </div>
          </div>
          <div id="sb-pareto-chart"></div>
          <div class="policy-row" id="sb-policies" style="margin-top:16px"></div>
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <h2 class="card-title">12-Month Inventory, Demand &amp; Cash Trajectory</h2>
              <p class="card-subtitle">Hover or focus any month bar to inspect sales, pipeline arrivals, stockouts, and cash balance.</p>
            </div>
            <span class="badge badge-neutral" id="sb-conservation-badge">Reconciled</span>
          </div>
          <div id="sb-trajectory-chart"></div>
        </div>

        <div class="card" id="sb-science-card"></div>
      </div>
    </div>
  `;

  const presetsEl = rootEl.querySelector('#sb-presets');
  const kpisEl = rootEl.querySelector('#sb-kpis');
  const leversEl = rootEl.querySelector('#sb-levers');
  const autoDebiasEl = rootEl.querySelector('#sb-autodebias');
  const advDetailsEl = rootEl.querySelector('#sb-adv-details');
  const advPillEl = rootEl.querySelector('#sb-adv-pill');
  const paretoEl = rootEl.querySelector('#sb-pareto-chart');
  const trajEl = rootEl.querySelector('#sb-trajectory-chart');
  const scienceEl = rootEl.querySelector('#sb-science-card');
  const policiesEl = rootEl.querySelector('#sb-policies');
  const scoreBadge = rootEl.querySelector('#sb-score-badge');
  const scoreFill = rootEl.querySelector('#sb-score-fill');
  const solverMeta = rootEl.querySelector('#sb-solver-meta');
  const carbonValEl = rootEl.querySelector('#sb-carbon-val');
  const contextNoteEl = rootEl.querySelector('#sb-context-note');
  const conservationBadge = rootEl.querySelector('#sb-conservation-badge');

  function renderPresets() {
    presetsEl.innerHTML = SANDBOX_PRESETS.map((p) => {
      const isAct = state.activePresetId === p.id;
      return `<button type="button" class="pill-btn ${isAct ? 'is-active' : ''}" data-preset="${p.id}" aria-pressed="${isAct}" title="${escapeHtml(p.description)}">${escapeHtml(p.label)}</button>`;
    }).join('');
  }

  function renderLevers() {
    leversEl.innerHTML = LEVER_META.map((meta) => {
      const b = LEVER_BOUNDS[meta.key];
      const val = state.levers[meta.key];
      return `
        <div class="lever-item">
          <div class="lever-top">
            <label class="lever-label" for="lever-${meta.key}">${escapeHtml(meta.label)}</label>
            <span class="lever-val tabular" id="val-${meta.key}">${escapeHtml(fmtLeverVal(meta, val))}</span>
          </div>
          <input id="lever-${meta.key}" data-lever="${meta.key}" type="range" min="${b.min}" max="${b.max}" step="${b.step}" value="${val}" />
          <p class="lever-help">${escapeHtml(meta.help)}</p>
        </div>`;
    }).join('');
  }

  function syncLeverValues() {
    for (const meta of LEVER_META) {
      const input = leversEl.querySelector(`#lever-${meta.key}`);
      const label = leversEl.querySelector(`#val-${meta.key}`);
      if (input) input.value = String(state.levers[meta.key]);
      if (label) label.textContent = fmtLeverVal(meta, state.levers[meta.key]);
    }
    autoDebiasEl.checked = Boolean(state.levers.autoDebias);

    const tailCut = Math.round(Number(state.levers.tailCutPct ?? 0));
    const activeSkus = Math.round(1200 * (1 - tailCut / 100));
    const polId = state.levers.customerPolicy || 'fair_share';
    const polMeta = SANDBOX_CUSTOMER_POLICY_CATALOG[polId] || SANDBOX_CUSTOMER_POLICY_CATALOG.fair_share;
    const matCap = Math.round(Number(state.levers.materialCapPct ?? 100));
    const regimeId = state.levers.demandRegime || 'lost_sales';
    const regimeMeta = DEMAND_REGIME_CATALOG[regimeId] || DEMAND_REGIME_CATALOG.lost_sales;
    const matId = state.levers.policyMaturity || 'default';
    const matMeta = POLICY_MATURITY_CATALOG[matId] || POLICY_MATURITY_CATALOG.default;
    const censored = Boolean(state.levers.censoredHistory);

    const tailInput = rootEl.querySelector('#lever-tailCutPct');
    const tailVal = rootEl.querySelector('#val-tailCutPct');
    const polSelect = rootEl.querySelector('#lever-customerPolicy');
    const polVal = rootEl.querySelector('#val-customerPolicy');
    const matInput = rootEl.querySelector('#lever-materialCapPct');
    const matVal = rootEl.querySelector('#val-materialCapPct');
    const regimeSelect = rootEl.querySelector('#lever-demandRegime');
    const regimeVal = rootEl.querySelector('#val-demandRegime');
    const maturitySelect = rootEl.querySelector('#lever-policyMaturity');
    const maturityVal = rootEl.querySelector('#val-policyMaturity');
    const censoredCheck = rootEl.querySelector('#lever-censoredHistory');
    if (tailInput) tailInput.value = String(tailCut);
    if (tailVal) tailVal.textContent = `${tailCut}% (${activeSkus.toLocaleString('en-US')} SKUs)`;
    if (polSelect) polSelect.value = polId;
    if (polVal) polVal.textContent = polMeta.shortLabel;
    if (matInput) matInput.value = String(matCap);
    if (matVal) matVal.textContent = `${matCap}%`;
    if (regimeSelect) regimeSelect.value = regimeId;
    if (regimeVal) regimeVal.textContent = regimeMeta.shortLabel;
    if (maturitySelect) maturitySelect.value = matId;
    if (maturityVal) maturityVal.textContent = matMeta.shortLabel;
    if (censoredCheck) censoredCheck.checked = censored;

    const advTags = [];
    if (tailCut > 0) advTags.push(`-${tailCut}% SKUs`);
    if (polId !== 'fair_share') advTags.push(polMeta.shortLabel);
    if (matCap !== 100) advTags.push(`Mat ${matCap}%`);
    if (regimeId !== 'lost_sales') advTags.push(regimeMeta.shortLabel);
    if (matId !== 'default') advTags.push(matMeta.shortLabel);
    if (censored) advTags.push('Censored ERP');
    advPillEl.hidden = advTags.length === 0;
    advPillEl.textContent = advTags.join(' · ');
  }

  function renderPolicyCard(title, pt, highlight = false, subtitle = '') {
    return `
      <div class="policy-card ${highlight ? 'is-highlight' : ''}">
        <div class="lever-top">
          <strong style="font-size:0.86rem">${escapeHtml(title)}</strong>
          <span class="badge ${highlight ? 'badge-cobalt' : 'badge-neutral'}">${pt.balancedScore.toFixed(1)}</span>
        </div>
        <div class="policy-meta">${fmtEurM(pt.ebtEur, 2)} EBT · ${fmtPct(pt.serviceLevelPct)} fill · ${Math.round(pt.co2Tonnes)} t CO₂e</div>
        <div class="policy-meta" style="color:var(--ink-muted)">Air ${pt.airChasePct}% · Safety ${pt.safetyWeeks}w · Mkdn Wk ${pt.markdownWeek}${subtitle ? ` · ${escapeHtml(subtitle)}` : ''}</div>
      </div>`;
  }

  function update() {
    const res = solvePareto(state.levers, state.options);
    state.lastResult = res;
    const h = res.human.kpis;
    const d = res.deltasVsBalanced;
    const effBias = h.effectiveSalesBiasPct ?? state.levers.salesBiasPct;
    const peakHub = h.peakHubUtilPct ?? 0;
    const tailCut = Math.round(Number(state.levers.tailCutPct ?? 0));
    const polId = state.levers.customerPolicy || 'fair_share';
    const polShort = (SANDBOX_CUSTOMER_POLICY_CATALOG[polId] || SANDBOX_CUSTOMER_POLICY_CATALOG.fair_share).shortLabel;
    const matCap = Math.round(Number(state.levers.materialCapPct ?? 100));
    const advNote = (tailCut > 0 || polId !== 'fair_share' || matCap !== 100)
      ? ` · SKUs ${Math.round(1200 * (1 - tailCut / 100)).toLocaleString('en-US')} · ${polShort} · Mat ${matCap}%`
      : '';

    scoreBadge.textContent = `Score ${h.balancedScore.toFixed(1)} / 100`;
    scoreFill.style.width = `${Math.max(4, Math.min(100, h.balancedScore))}%`;
    solverMeta.textContent = `Swept ${res.evaluatedCount} policies in ${res.elapsedMs.toFixed(1)} ms · Eff. Bias: ${effBias > 0 ? '+' : ''}${effBias.toFixed(1)}% · Peak Hub: ${peakHub.toFixed(0)}%${advNote}.`;
    carbonValEl.textContent = `€${Math.round(res.human.carbonPriceEur)} / tCO₂e`;
    contextNoteEl.textContent = `Ocean route: ${Math.round(res.human.oceanDistanceKm).toLocaleString('en-US')} km · Air: 9,500 km · Seed ${res.human.seed}`;
    conservationBadge.textContent = `Balance Δ ${res.human.conservation.residual < 1e-4 ? '0.00' : res.human.conservation.residual.toFixed(2)} units`;

    kpisEl.innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Annual EBT <span>${fmtPct(h.ebtMarginPct)} margin</span></div><div class="kpi-value">${fmtEurM(h.ebtEur, 2)}</div><div class="kpi-foot">${deltaBadge(`${fmtSignedEurK(d.ebtEur)} vs OR`, d.ebtEur >= -500, Math.abs(d.ebtEur) < 500)}<span>Opt: ${fmtEurM(res.balanced.ebtEur, 2)}</span></div></div>
      <div class="kpi-card"><div class="kpi-label">Peak Working Capital <span class="badge ${peakHub >= 100 ? 'badge-risk' : peakHub >= 90 ? 'badge-warn' : 'badge-good'}">Hub ${peakHub.toFixed(0)}%</span></div><div class="kpi-value">${fmtEurM(h.peakWorkingCapitalEur, 2)}</div><div class="kpi-foot">${deltaBadge(`${fmtSignedEurK(d.peakWorkingCapitalEur)} vs OR`, d.peakWorkingCapitalEur <= 500, Math.abs(d.peakWorkingCapitalEur) < 500)}<span>Opt: ${fmtEurM(res.balanced.peakWorkingCapitalEur, 2)}</span></div></div>
      <div class="kpi-card"><div class="kpi-label">Service Level <span>Bias ${effBias > 0 ? '+' : ''}${effBias.toFixed(1)}%</span></div><div class="kpi-value">${fmtPct(h.serviceLevelPct)}</div><div class="kpi-foot">${deltaBadge(`${fmtSignedPct(d.serviceLevelPct)} vs OR`, d.serviceLevelPct >= -0.05, Math.abs(d.serviceLevelPct) < 0.05)}<span>Stockouts: ${Math.round(h.totalStockoutUnits / 1000)}k u</span></div></div>
      <div class="kpi-card"><div class="kpi-label">Freight CO₂e <span>${h.co2PerUnitKg.toFixed(2)} kg/u</span></div><div class="kpi-value">${fmtCo2(h.co2Tonnes)}</div><div class="kpi-foot">${deltaBadge(`${fmtSignedCo2(d.co2Tonnes)} vs OR`, d.co2Tonnes <= 0.5, Math.abs(d.co2Tonnes) < 0.5)}<span>Tax: ${fmtEurK(h.carbonCostEur)}</span></div></div>`;

    const lcQualified = (res.lowCarbon.serviceLevelPct ?? 0) >= 92;
    const lcTitle = lcQualified
      ? 'Low-Carbon (≥92% fill)'
      : `Min-Carbon Fallback (${fmtPct(res.lowCarbon.serviceLevelPct)} fill)`;
    policiesEl.innerHTML = [
      renderPolicyCard('Balanced Optimal', res.balanced, true, 'Best score'),
      renderPolicyCard('Max-EBT Policy', res.maxEbt, false, 'Profit first'),
      renderPolicyCard(lcTitle, res.lowCarbon, false, lcQualified ? 'Ocean lean' : 'Cap-bound fallback'),
    ].join('');

    renderParetoChart(paretoEl, res, state.paretoMetric);
    renderTrajectoryChart(trajEl, res.human.monthly, 'Your Policy');
    renderSandboxSciencePanel(scienceEl, {
      levers: state.levers,
      kpis: h,
      replay: runVn2Replay(state.levers, state.options),
      orderJumpDemo: computeRegimeOrderJumpDemo({ demandRegime: state.levers.demandRegime }),
    });
  }

  renderPresets();
  renderLevers();
  syncLeverValues();
  update();

  leversEl.addEventListener('input', (e) => {
    const key = e.target.getAttribute('data-lever');
    if (!key) return;
    state.levers[key] = Number(e.target.value);
    state.activePresetId = null;
    syncLeverValues();
    renderPresets();
    update();
  });

  const onAdvChange = (e) => {
    const sliderKey = e.target.getAttribute('data-adv-lever');
    const selectKey = e.target.getAttribute('data-adv-select');
    const checkKey = e.target.getAttribute('data-adv-check');
    if (sliderKey) state.levers[sliderKey] = Number(e.target.value);
    else if (selectKey) state.levers[selectKey] = e.target.value;
    else if (checkKey) state.levers[checkKey] = Boolean(e.target.checked);
    else return;
    state.activePresetId = null;
    syncLeverValues();
    renderPresets();
    update();
  };
  advDetailsEl.addEventListener('input', onAdvChange);
  advDetailsEl.addEventListener('change', onAdvChange);

  autoDebiasEl.addEventListener('change', (e) => {
    state.levers.autoDebias = Boolean(e.target.checked);
    state.activePresetId = null;
    renderPresets();
    update();
  });

  presetsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-preset]');
    if (!btn) return;
    const preset = SANDBOX_PRESETS.find((p) => p.id === btn.dataset.preset);
    if (!preset) return;
    const {
      tailCutPct, customerPolicy, materialCapPct,
      demandRegime, policyMaturity, censoredHistory,
    } = state.levers;
    state.activePresetId = preset.id;
    state.levers = {
      ...DEFAULT_LEVERS,
      tailCutPct,
      customerPolicy,
      materialCapPct,
      demandRegime,
      policyMaturity,
      censoredHistory,
      ...preset.levers,
    };
    state.options = {
      carbonPriceEur: preset.options.carbonPriceEur ?? MODEL.carbonPriceEur,
      oceanDistanceKm: preset.options.oceanDistanceKm,
      seed: 2026,
    };
    syncLeverValues();
    renderPresets();
    update();
  });

  rootEl.querySelectorAll('[data-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.paretoMetric = btn.dataset.metric;
      rootEl.querySelectorAll('[data-metric]').forEach((b) => {
        const isAct = b === btn;
        b.classList.toggle('is-active', isAct);
        b.setAttribute('aria-pressed', String(isAct));
      });
      if (state.lastResult) renderParetoChart(paretoEl, state.lastResult, state.paretoMetric);
    });
  });

  rootEl.querySelector('#sb-snap').addEventListener('click', () => {
    if (!state.lastResult) return;
    const opt = state.lastResult.balanced;
    state.levers.airChasePct = opt.airChasePct;
    state.levers.safetyWeeks = opt.safetyWeeks;
    state.levers.markdownWeek = opt.markdownWeek;
    state.levers.autoDebias = true;
    state.activePresetId = null;
    syncLeverValues();
    renderPresets();
    update();
  });

  rootEl.querySelector('#sb-reset').addEventListener('click', () => {
    state.levers = { ...DEFAULT_LEVERS };
    state.options = { carbonPriceEur: MODEL.carbonPriceEur, oceanDistanceKm: undefined, seed: 2026 };
    state.activePresetId = null;
    syncLeverValues();
    renderPresets();
    update();
  });

  return { refresh: update };
}
