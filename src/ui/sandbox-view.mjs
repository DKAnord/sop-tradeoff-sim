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
  SANDBOX_CUSTOMER_POLICIES,
  computeRegimeOrderJumpDemo,
  runVn2Replay,
} from '../engine/model.mjs';
import { solvePareto } from '../engine/optimizer.mjs';
import { SANDBOX_PRESETS } from '../engine/shocks.mjs';
import { BASE_SKU_COUNT } from '../engine/portfolio-engine.mjs';
import { getResearchNote } from '../engine/decision-context.mjs';
import { rememberFocus } from './controls.mjs';
import { iconSvg } from './icons.mjs';
import {
  fmtEurM, formatCompactEur, formatSignedEur, formatPct, formatSignedPct,
  formatTons, formatSignedTons, escapeHtml,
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

const ADVANCED_LEVERS = [
  { key: 'tailCutPct', label: 'Long-Tail SKU Cut', unit: '%',
    help: 'Removing slow sellers reduces setup work. It also removes some demand.' },
  { key: 'customerPolicy', label: 'Customer Allocation Rule',
    catalog: SANDBOX_CUSTOMER_POLICY_CATALOG, ids: SANDBOX_CUSTOMER_POLICIES.filter(id => id !== 'custom'),
    help: 'Governs shortage rationing across 95% Key Account OTIF SLAs, D2C cash, and Off-Price.' },
  { key: 'materialCapPct', label: 'Tier-2 Material Quota', unit: '%',
    help: 'Upstream specialty trim & fabric cap (<100% throttles surge; >100% pays retainer).' },
  { key: 'demandRegime', label: 'Demand Regime', catalog: DEMAND_REGIME_CATALOG, ids: DEMAND_REGIME_IDS,
    help: 'Sets whether stockouts vanish (B2C) or carry forward as backorders (B2B / Hybrid).' },
  { key: 'policyMaturity', label: 'Inventory Policy Maturity', catalog: POLICY_MATURITY_CATALOG, ids: POLICY_MATURITY_IDS,
    help: 'Compare static z·σ·√L (L1), risk-horizon RMSE (L2), and dynamic coverage (L3).' },
];
const ALL_LEVERS = [...LEVER_META, ...ADVANCED_LEVERS];
const DEFAULT_OPTIONS = { carbonPriceEur: Number(MODEL.carbonPriceEur), oceanDistanceKm: undefined, seed: 2026 };
const skuCount = cut => Math.round(BASE_SKU_COUNT * (1 - cut / 100)).toLocaleString('en-US');

function renderLever({ key, label, catalog = null, ids = null, help }, advanced) {
  const name = advanced ? ` name="${key}"` : '';
  const bounds = LEVER_BOUNDS[key];
  const control = catalog
    ? `<select id="lever-${key}"${name} data-adv-select="${key}" class="field-select">${ids.map(id =>
      `<option value="${escapeHtml(id)}">${escapeHtml(catalog[id].label)}</option>`).join('')}</select>`
    : `<input id="lever-${key}"${name} data-${advanced ? 'adv-' : ''}lever="${key}" type="range" min="${bounds.min}" max="${bounds.max}" step="${bounds.step}" value="${DEFAULT_LEVERS[key]}" />`;
  return `<div class="lever-item">
    <div class="lever-top"><label class="lever-label" for="lever-${key}">${escapeHtml(label)}</label><span class="lever-val tabular" id="val-${key}"></span></div>
    ${control}
    <p class="lever-help">${escapeHtml(help)}</p>
  </div>`;
}

function deltaBadge(text, isGood, isNeutral = false) {
  const cls = isNeutral ? 'badge-neutral' : isGood ? 'badge-good' : 'badge-warn';
  return `<span class="badge ${cls}">${escapeHtml(text)}</span>`;
}

function fmtLeverVal(meta, val) {
  if (meta.catalog) return (meta.catalog[val] || meta.catalog[DEFAULT_LEVERS[meta.key]]).shortLabel;
  if (meta.key === 'tailCutPct') return `${val}% (${skuCount(val)} SKUs)`;
  const prefix = meta.prefix || '';
  const sign = meta.signed && val > 0 ? '+' : '';
  return `${prefix}${sign}${val}${meta.unit}`;
}

export function createSandboxView(rootEl) {
  const state = {
    levers: { ...DEFAULT_LEVERS },
    options: { ...DEFAULT_OPTIONS },
    activePresetId: null,
    paretoMetric: 'carbon',
    lastResult: null,
  };

  const tbsNote = getResearchNote('tailored_base_surge');

  rootEl.innerHTML = `
    <div class="section-header">
      <div class="section-title-group">
        <div class="eyebrow">Consumer goods</div>
        <h1 class="page-title">Policy sandbox</h1>
        <p class="page-lead">Test how one policy changes service, cost and emissions. This model runs separately from your monthly plan.</p>
      </div>
      <div class="preset-row" id="sb-presets" role="group" aria-label="Scenario presets"></div>
    </div>

    <div class="kpi-strip" id="sb-kpis"></div>

    <div class="sandbox-grid">
      <aside class="card" aria-label="Policy levers">
        <div class="card-head">
          <h2 class="card-title">${iconSvg('sliders', 17)} Operating decisions</h2>
          <span class="badge badge-cobalt" id="sb-score-badge">Score —</span>
        </div>

        <div class="score-bar-track" aria-hidden="true" style="margin-bottom:14px">
          <div class="score-bar-fill" id="sb-score-fill" style="width:0%"></div>
        </div>

        <div class="lever-list" id="sb-levers">${LEVER_META.map(meta => renderLever(meta, false)).join('')}</div>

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
            ${ADVANCED_LEVERS.map(meta => renderLever(meta, true)).join('')}
            <label class="toggle-row sb-adv-check-row" for="lever-censoredHistory">
              <input id="lever-censoredHistory" name="censoredHistory" data-adv-check="censoredHistory" type="checkbox" ${state.levers.censoredHistory ? 'checked' : ''} />
              <span class="toggle-copy">
                <strong>Censored ERP Sales Feed</strong>
                <span>Train forecasts on sales. When stock runs out, sales hide the demand the business could have served.</span>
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
              <h2 class="card-title">Inventory, demand and cash over the year</h2>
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

  const controls = ALL_LEVERS.map(meta => ({
    meta,
    input: rootEl.querySelector(`#lever-${meta.key}`),
    label: rootEl.querySelector(`#val-${meta.key}`),
  }));

  function syncLeverValues() {
    const tags = [];
    for (const { meta, input, label } of controls) {
      const key = meta.key;
      const raw = state.levers[key] ?? DEFAULT_LEVERS[key];
      const value = key === 'tailCutPct' || key === 'materialCapPct' ? Math.round(raw) : raw;
      input.value = String(value);
      label.textContent = fmtLeverVal(meta, value);
      if (value === DEFAULT_LEVERS[key]) continue;
      if (meta.catalog) tags.push(label.textContent);
      if (key === 'tailCutPct' && value > 0) tags.push(`-${value}% SKUs`);
      if (key === 'materialCapPct') tags.push(`Mat ${value}%`);
    }
    autoDebiasEl.checked = Boolean(state.levers.autoDebias);
    rootEl.querySelector('#lever-censoredHistory').checked = Boolean(state.levers.censoredHistory);
    if (state.levers.censoredHistory) tags.push('Censored ERP');
    advPillEl.hidden = tags.length === 0;
    advPillEl.textContent = tags.join(' · ');
  }

  function renderPolicyCard(title, pt, highlight = false, subtitle = '') {
    return `
      <div class="policy-card ${highlight ? 'is-highlight' : ''}">
        <div class="lever-top">
          <strong style="font-size:0.86rem">${escapeHtml(title)}</strong>
          <span class="badge ${highlight ? 'badge-cobalt' : 'badge-neutral'}">${pt.balancedScore.toFixed(1)}</span>
        </div>
        <div class="policy-meta">${fmtEurM(pt.ebtEur, 2)} EBT · ${formatPct(pt.serviceLevelPct)} fill · ${Math.round(pt.co2Tonnes)} t CO₂e</div>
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
      ? ` · SKUs ${skuCount(tailCut)} · ${polShort} · Mat ${matCap}%`
      : '';

    scoreBadge.textContent = `Score ${h.balancedScore.toFixed(1)} / 100`;
    scoreFill.style.width = `${Math.max(4, Math.min(100, h.balancedScore))}%`;
    solverMeta.textContent = `Swept ${res.evaluatedCount} policies in ${res.elapsedMs.toFixed(1)} ms · Eff. Bias: ${effBias > 0 ? '+' : ''}${effBias.toFixed(1)}% · Peak Hub: ${peakHub.toFixed(0)}%${advNote}.`;
    carbonValEl.textContent = `€${Math.round(res.human.carbonPriceEur)} / tCO₂e`;
    contextNoteEl.textContent = `Ocean route: ${Math.round(res.human.oceanDistanceKm).toLocaleString('en-US')} km · Air: 9,500 km · Seed ${res.human.seed}`;
    conservationBadge.textContent = `Balance Δ ${res.human.conservation.residual < 1e-4 ? '0.00' : res.human.conservation.residual.toFixed(2)} units`;

    kpisEl.innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Annual EBT <span>${formatPct(h.ebtMarginPct)} margin</span></div><div class="kpi-value">${fmtEurM(h.ebtEur, 2)}</div><div class="kpi-foot">${deltaBadge(`${formatSignedEur(d.ebtEur)} vs OR`, d.ebtEur >= -500, Math.abs(d.ebtEur) < 500)}<span>Opt: ${fmtEurM(res.balanced.ebtEur, 2)}</span></div></div>
      <div class="kpi-card"><div class="kpi-label">Peak Working Capital <span class="badge ${peakHub >= 100 ? 'badge-risk' : peakHub >= 90 ? 'badge-warn' : 'badge-good'}">Hub ${peakHub.toFixed(0)}%</span></div><div class="kpi-value">${fmtEurM(h.peakWorkingCapitalEur, 2)}</div><div class="kpi-foot">${deltaBadge(`${formatSignedEur(d.peakWorkingCapitalEur)} vs OR`, d.peakWorkingCapitalEur <= 500, Math.abs(d.peakWorkingCapitalEur) < 500)}<span>Opt: ${fmtEurM(res.balanced.peakWorkingCapitalEur, 2)}</span></div></div>
      <div class="kpi-card"><div class="kpi-label">Service Level <span>Bias ${effBias > 0 ? '+' : ''}${effBias.toFixed(1)}%</span></div><div class="kpi-value">${formatPct(h.serviceLevelPct)}</div><div class="kpi-foot">${deltaBadge(`${formatSignedPct(d.serviceLevelPct)} vs OR`, d.serviceLevelPct >= -0.05, Math.abs(d.serviceLevelPct) < 0.05)}<span>Stockouts: ${Math.round(h.totalStockoutUnits / 1000)}k u</span></div></div>
      <div class="kpi-card"><div class="kpi-label">Freight CO₂e <span>${h.co2PerUnitKg.toFixed(2)} kg/u</span></div><div class="kpi-value">${formatTons(h.co2Tonnes)}</div><div class="kpi-foot">${deltaBadge(`${formatSignedTons(d.co2Tonnes)} vs OR`, d.co2Tonnes <= 0.5, Math.abs(d.co2Tonnes) < 0.5)}<span>Tax: ${formatCompactEur(h.carbonCostEur)}</span></div></div>`;

    const lcQualified = (res.lowCarbon.serviceLevelPct ?? 0) >= 92;
    const lcTitle = lcQualified
      ? 'Low-Carbon (≥92% fill)'
      : `Min-Carbon Fallback (${formatPct(res.lowCarbon.serviceLevelPct)} fill)`;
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

  function refreshControls(presetId = null) {
    const focus = rememberFocus(rootEl);
    state.activePresetId = presetId;
    syncLeverValues();
    renderPresets();
    update();
    if (focus && !focus.active.isConnected) focus.restore();
  }
  refreshControls();

  function onLeverChange({ target }) {
    const key = target.dataset.lever || target.name;
    if (!key) return;
    state.levers[key] = target.type === 'checkbox' ? target.checked
      : target.type === 'range' ? Number(target.value) : target.value;
    refreshControls();
  }
  leversEl.addEventListener('input', onLeverChange);
  advDetailsEl.addEventListener('input', onLeverChange);
  advDetailsEl.addEventListener('change', (e) => {
    if (e.target?.type === 'range') return;
    onLeverChange(e);
  });
  autoDebiasEl.addEventListener('change', () => {
    state.levers.autoDebias = autoDebiasEl.checked;
    refreshControls();
  });

  presetsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-preset]');
    if (!btn) return;
    const preset = SANDBOX_PRESETS.find((p) => p.id === btn.dataset.preset);
    if (!preset) return;
    // Presets leave advanced settings intact unless they explicitly supply one.
    for (const { key } of LEVER_META) state.levers[key] = DEFAULT_LEVERS[key];
    Object.assign(state.levers, { autoDebias: DEFAULT_LEVERS.autoDebias }, preset.levers);
    state.options = { ...DEFAULT_OPTIONS, ...preset.options };
    refreshControls(preset.id);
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
    refreshControls();
  });

  rootEl.querySelector('#sb-reset').addEventListener('click', () => {
    state.levers = { ...DEFAULT_LEVERS };
    state.options = { ...DEFAULT_OPTIONS };
    refreshControls();
  });

  return { refresh: update };
}
