/**
 * ChainCraft — Detailed 6-Stage IBP Views, Controls & Plan Impact Panel
 */

import {
  escapeHtml, formatUnits, formatEur, formatPct,
  formatSignedExactEur, fullMonth, formatTons, formatSignedPct,
} from './format.mjs';
import { bindDecisionRange, choiceSet, bindChoice } from './controls.mjs';
import { CONDITIONS } from '../engine/plan-comparison.mjs';
import { iconSvg } from './icons.mjs';
import {
  renderCustomerCtsChart, renderSkuParetoChart, renderConstraintShadowChart, renderForecastFanChart,
  renderVintageFvaChart, renderPvmBridgeChart,
} from './charts.mjs';
import { PREPACK_CATALOG, SKU_REINTRO_MAX_PCT_PER_MO, TAIL_EXIT_CATALOG } from '../engine/portfolio-engine.mjs';
import { getDomainPack } from '../engine/domain-packs.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
import { renderSupplyGraph } from './supply-graph.mjs';
import { MARKDOWN_ACTIONS } from '../engine/game-eval.mjs';
import { summarizeVintageMetrics } from '../engine/vintage-fva.mjs';
import { profitBridge } from './profit-bridge.mjs';

// --- Stage Controls ---

function introduction(question, explanation) {
  return `<header class="stage-intro"><h2 tabindex="-1">${question}</h2><p>${explanation}</p></header>`;
}

function more(id, label, content, summary = '') {
  return `<details class="fold" id="${id}"><summary>${label}${summary ? `<small>${summary}</small>` : ''}</summary>
    <div class="stage-detail">${content}</div></details>`;
}

function choices(label, key, selected, options) {
  return choiceSet(label, selected, options, value => `data-setting="${key}" data-option="${value}"`);
}

function field(label, key, selected, options, hint = '') {
  return `<div class="stage-field"><h3>${escapeHtml(label)}</h3>${choices(label, key, selected, options)}${hint ? `<p>${hint}</p>` : ''}</div>`;
}

function check(id, key, value, label) {
  return `<label class="stage-check"><input id="${id}" type="checkbox" name="${key}" ${value ? 'checked' : ''}>${label}</label>`;
}

function range(id, key, label, value, { min = 0, max = 100, step = 1, unit = '%', hint = '' } = {}) {
  return `<div class="stage-slider">
    <div><label for="${id}">${escapeHtml(label)}</label><output id="${id}-val" for="${id}">${value}${unit}</output></div>
    <input id="${id}" name="${key}" type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-unit="${unit}">
    ${hint ? `<p>${hint}</p>` : ''}</div>`;
}

function table(headings, rows) {
  return `<table class="stage-table"><thead><tr>${headings.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([label, ...cells]) => `<tr><th scope="row">${label}</th>${cells.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function bars(rows) {
  const max = Math.max(...rows.map(([, value]) => value), 1);
  return `<dl class="stage-bars">${rows.map(([name, value]) => `<div>
    <dt>${name}</dt><dd><span style="width:${value / max * 100}%"></span>${formatUnits(value)}</dd>
  </div>`).join('')}</dl>`;
}

export function bindStageControls(host, ctx) {
  const { decision, onDecisionChange, onViewChange } = ctx;
  for (const button of host.querySelectorAll('[data-setting]')) {
    const { setting, option } = button.dataset;
    button.addEventListener('click', () => {
      if (setting === 'stage2Horizon' || setting === 'stage2KpiLens') onViewChange({ [setting]: option });
      else onDecisionChange({ [setting]: option || null });
    });
  }
  for (const input of host.querySelectorAll('input[type="checkbox"][name]')) {
    input.addEventListener('change', () => onDecisionChange({ [input.name]: input.checked }));
  }
  for (const input of host.querySelectorAll('input[type="range"][name]')) {
    const [key, subkey] = input.name.split('.');
    bindDecisionRange(input, host.querySelector(`#${input.id}-val`), ctx, value => {
      if (key === 'salesWeightPct') return { salesWeightPct: value, familyWeights: {} };
      if (subkey) return { [key]: { ...decision[key], [subkey]: value } };
      return { [key]: value };
    });
  }
}

// --- Plan Impact Panel ---

export function impactFigures({ before, after, reference, marketUnits, dispatchLimit }, stage) {
  const a = before.projectedMetrics, b = after.projectedMetrics;
  const delta = b.ebtEur - a.ebtEur;
  const measure = (name, key, format) => [name, format(a[key]), format(b[key])];
  const measures = [
    measure('Customer demand', 'demandUnits', formatUnits),
    measure('Units ordered', 'orderedUnits', formatUnits),
    measure('Orders filled', 'serviceLevelPct', formatPct),
    stage === 5 ? measure('Contract penalties', 'slaChargebackEur', formatEur)
      : stage === 4 && after.fashionFlow ? measure('Overflow costs', 'manualOverflowCostEur', formatEur)
        : measure('Stock at close', 'endOnHand', formatUnits),
    measure('Working capital', 'workingCapitalEur', formatEur),
  ];
  const basis = dispatchLimit
    ? `The carrier can ship at most ${formatUnits(dispatchLimit)} units against an opening estimate of ${formatUnits(marketUnits)}.`
    : marketUnits ? `Both plans face ${formatUnits(marketUnits)} units of demand before range, price and disruption effects.` : '';
  return {
    profitText: formatEur(b.ebtEur),
    bodyHtml: `<p class="profit-delta" data-direction="${Math.sign(delta)}">${delta
      ? `${formatSignedExactEur(delta)} vs the ${reference.toLowerCase()} plan`
      : `Same as the ${reference.toLowerCase()} plan`}</p>
    ${table(['This month', reference, 'Draft'], measures)}
    ${basis ? `<p class="test-note">${basis} This test won’t affect the actual market.</p>` : ''}`,
  };
}

export function impactPanel(comparison, stage, next, month, locked) {
  const { condition, reference, marketUnits } = comparison;
  const pinned = reference === 'Pinned';
  const figures = impactFigures(comparison, stage);
  return `<aside class="projection plan-impact" aria-label="Company impact">
    <label class="test-picker" for="test-market">Test market
      <select class="field-select" id="test-market">${CONDITIONS.map(({ id, name }) =>
        `<option value="${id}"${id === condition.id ? ' selected' : ''}>${name}</option>`).join('')}</select>
    </label>
    <h2 class="eyebrow">${marketUnits ? 'Test' : 'Projected'} profit before tax</h2>
    <output id="draft-profit" class="plan-amount" aria-live="polite">${figures.profitText}</output>
    <div id="impact-figures">${figures.bodyHtml}</div>
    <p class="pin-hint">Pin a draft to compare it with another plan. At close, you’ll see how both would have performed in the same market.</p>
    <div class="compare-actions">
      <button type="button" class="text-btn" id="pin-draft" title="Compare changes against this draft and replay it at month close">${pinned ? 'Replace pin' : 'Pin draft'}</button>
      <button type="button" class="text-btn" id="restore-draft">Restore ${reference.toLowerCase()} plan</button>
      ${pinned ? '<button type="button" class="text-btn" id="unpin-draft">Unpin</button>' : ''}
    </div>
    <div class="stage-actions">
      ${stage > 1 ? `<button type="button" class="btn" id="ibp-prev-stage" aria-label="Previous stage">${iconSvg('arrowRight', 18)}</button>` : ''}
      ${next ? `<button type="button" class="btn btn-primary" id="ibp-next-stage">Next · ${next.title} ${iconSvg('arrowRight', 18)}</button>`
        : marketUnits ? '<button type="button" class="btn btn-primary" data-condition="plan">Return to forecast</button>'
          : `<button type="button" class="btn btn-primary" id="s6-commit"${locked ? ' disabled' : ''}>${locked ? 'Waiting for others' : `Close ${escapeHtml(fullMonth(month))} ${iconSvg('arrowRight', 18)}`}</button>`}
    </div>
  </aside>`;
}

// --- Stage: Customers ---

const POLICIES = [
  ['fair_share', 'Equal share', 'Give every channel the same fill rate, even if it means paying contract penalties.'],
  ['pocket_margin_lp', 'Margin', 'Prioritise the units worth most after delivery costs, returns and penalties.'],
  ['sla_shield', 'Wholesale', 'Serve key accounts and boutiques first, then online customers and discounters.'],
  ['d2c_cash_first', 'Online', 'Serve online customers first for faster payment. Split the rest across wholesale accounts.'],
  ['custom', 'Custom', 'Use the weights below to divide scarce stock. Larger numbers give a channel higher priority.'],
];

export function renderCustomerStage(host, { decision, comparison }) {
  const { customerAllocation: allocation, projectedMetrics: m } = comparison.after;
  const { tiers, totals } = allocation;
  const policy = POLICIES.find(([id]) => id === decision.customerPolicy);
  const gap = m.stockoutUnits;
  const message = gap
    ? `${formatUnits(gap)} units will go unfilled. Can a different allocation protect profit without shipping more?`
    : 'We can fill every order. A shortage would force a choice between contracts, margin and faster payment.';
  const test = comparison.condition.id === 'dispatch'
    ? '<button type="button" class="text-btn" data-condition="plan">End carrier test</button>'
    : '<button type="button" class="text-btn" data-condition="dispatch">Test a carrier shortage</button>';
  const weights = decision.customerPolicy === 'custom' ? `<div class="priority-grid">${tiers.map(t =>
    range(`s5-prio-${t.id}`, `customerPriorities.${t.id}`, t.shortName, decision.customerPriorities[t.id], { unit: '' })).join('')}</div>` : '';
  host.innerHTML = `${introduction('Who gets served first?', `${message} ${test}`)}
    ${choices('Allocation policy', 'customerPolicy', decision.customerPolicy, POLICIES)}
    <p class="selection-note">${policy[2]}</p>${weights}
    ${table(['Channel', 'Shipped', 'Fill', 'Target', 'Penalty'], tiers.map(t => [
      escapeHtml(t.shortName), formatUnits(t.allocatedUnits), formatPct(t.fillPct),
      t.slaTargetPct ? formatPct(t.slaTargetPct, 0) : '—',
      t.slaBreached ? `<strong class="shortage">${formatEur(t.slaPenaltyEur)}</strong>` : '—',
    ]))}
    <p class="selection-note">Contract penalties total <strong>${formatEur(m.slaChargebackEur)}</strong>. Customers pay in ${totals.weightedDsoDays.toFixed(1)} days on average.</p>
    ${more('customer-margin', 'What does each channel cost?',
      table(['Per unit', 'Gross margin', 'Cost to serve', 'Net margin'], tiers.map(t => [
        escapeHtml(t.shortName), formatEur(t.grossMarginPerUnit, 2), formatEur(t.ctsPerUnit, 2), formatEur(t.pocketMarginPerUnit, 2),
      ])) + '<p>Net margin here deducts picking, returns, delivery and payment delays. Contract penalties apply separately.</p><div id="s5-cts-chart"></div>',
      'Net margin & CTS chart')}`;
  renderCustomerCtsChart(host.querySelector('#s5-cts-chart'), allocation);
}

// --- Stage: Portfolio ---

const LAUNCHES = [
  ['full_launch', 'All stores', 'Give the new range the widest reach. Production needs more specialist materials.'],
  ['phased_focus', 'Selected stores', 'Focus on the strongest stores. Lower launch volume frees up production capacity.'],
  ['defer_hold', 'Delay launch', 'Protect replenishment of existing products at the cost of new sales and commercial trust.'],
];
const PACKING = [['flexible_eaches', 'Single items'], ['balanced_packs', 'Mixed'], ['strict_prepack', 'Full cartons']];

export function renderPortfolioStage(host, { game, comparison, decision }) {
  const { portfolio: p, projectedMetrics: m } = comparison.after;
  const fashion = game.domainId === 'fashion_house';
  const pace = TAIL_EXIT_CATALOG[decision.tailExitPace];
  const packing = PREPACK_CATALOG[decision.prepackRatio];
  const launch = LAUNCHES.find(([id]) => id === decision.npiGate);
  const target = Math.round(p.targetTailCutPct);
  const timeline = p.pendingExitCutPct > 0
    ? `${formatPct(p.pendingExitCutPct)} of the range still has to sell through.${p.futureExitWriteOffEur ? ` Allow ${formatEur(p.futureExitWriteOffEur)} for later write-offs.` : ''}`
    : 'A faster exit frees capacity sooner but recovers less of the original price.';
  const floor = Math.round(p.minAllowedTailCutPct);
  const changes = p.policySwitchFeeEur + p.reintroSetupFeeEur;
  const rangeCost = m.tailExitWriteOffEur + changes;
  host.innerHTML = `${introduction('How wide should the range be?',
    'Buying wants variety. Retiring slow sellers frees up factory time, but some customers will leave if they can’t find a substitute.')}
    ${range('s1-tail-cut', 'tailCutPct', 'Share of the range to retire', target, {
      min: floor, max: 35, hint: `${formatUnits(p.activeSkuCount)} of ${formatUnits(p.baseSkuCount)} products stay active this month. ${floor ? `Earlier commitments set a ${floor}% minimum cut.` : ''}`,
    })}
    ${field('New product launch', 'npiGate', decision.npiGate, LAUNCHES, launch[2])}
    ${fashion ? range('s1-clearance', 'skuClearancePct', 'Clear slow stock', decision.skuClearancePct, {
      max: 50, step: 5, hint: (() => {
        const flow = comparison.after.fashionFlow;
        const unitLoss = flow?.clearanceUnitLossEur ? ` · ${escapeHtml(flow.clearanceTierLabel || '')} (${formatEur(flow.clearanceUnitLossEur, 2)}/u loss, ${formatEur(flow.proactiveClearanceLossEur || 0)} total)` : '';
        return `${formatUnits(m.proactiveClearedUnits)} units cleared at a discount${unitLoss}. ${formatUnits(m.nonMoverEndUnits)} slow units remain in storage.`;
      })(),
    }) : ''}
    ${more('range-settings', 'Exit timing and packing',
      field('Sell down newly retired products over', 'tailExitPace', pace.id,
        Object.values(TAIL_EXIT_CATALOG).map(t => [t.id, `${t.months} month${t.months > 1 ? 's' : ''}`]),
        `${pace.discountOffListPct}% off list price. ${timeline}`)
      + field('Packing rule', 'prepackRatio', packing.id, PACKING,
        `${formatPct(packing.pickLaborMult * 100, 0)} of standard picking time. Single items attract small orders. Whole cartons reduce handling.`),
      `${pace.months} mo · ${escapeHtml(PACKING.find(([id]) => id === packing.id)[1])}`)}
    ${more('range-economics', 'Range costs and savings',
      table(['This month', 'Estimate'], [
        ['Setup and maintenance savings', formatEur(m.complexitySavedEur)],
        ['Stock write-off', formatEur(m.tailExitWriteOffEur)],
        ['Switching and relisting costs', formatEur(changes)],
        ['Demand retained after substitution', formatPct(p.netDemandRetentionMult * 100, 2)],
        ['Risk of missing a breakout product', formatPct(p.sleeperMissRiskPct)],
      ]) + `<p>Once all exits are complete, Buying can relist up to ${SKU_REINTRO_MAX_PCT_PER_MO}% of the original range per month.</p>
        <div id="s1-pareto-chart"></div>`,
      `${formatEur(m.complexitySavedEur)} saved · ${formatEur(rangeCost)} in exit and change costs`)}`;
  renderSkuParetoChart(host.querySelector('#s1-pareto-chart'), p);
}

// --- Stage: Operations ---

const RESPONSES = {
  overtime_3pl: 'Overtime and extra storage', air_nearshore: 'Local sourcing and air',
  rebalance_smooth: 'Build early and redistribute', ration_defer: 'Cap orders and defer promotions',
};
const REGIMES = { lost_sales: 'Cancel', hybrid: 'Carry half', backorder: 'Carry all' };
const BUFFERS = { default: 'Standard buffer', l1_static: 'Fixed buffer', l2_error: 'Error buffer', l3_dynamic: 'Seasonal buffer' };

export function renderOpsStage(host, { game, preview, comparison, decision: d, labelPack, selectedNodeId, onNodeSelect, onDecisionChange }) {
  const { constraints: c, inventoryScience, multiConstraints } = preview;
  const { fashionFlow: flow, projectedMetrics: m } = comparison.after;
  const pack = getDomainPack(game.domainId);
  const hubs = ['auto', 'manual'].map((key, i) => resolvePackLabel(labelPack, `hubs.${key}`, pack.hubs[i].name));
  const selected = c.pushbackOptions.find(o => o.id === d.opsResponseId);
  const capacityOptions = [[null, 'Standard schedule'], ...c.pushbackOptions.map(o => [o.id, RESPONSES[o.id]])];
  const cap = `<label class="supply-choice" for="s4-capacity">Production and capacity
      <select class="field-select" id="s4-capacity">${capacityOptions.map(([id, name]) =>
        `<option value="${id || ''}"${id === d.opsResponseId ? ' selected' : ''}>${name}</option>`).join('')}</select>
    </label>
    <p>${selected ? escapeHtml(selected.summary) : 'Keep normal shifts and capacity. Shortages can still occur if the network is overloaded.'}</p>`;
  const routing = flow ? range('s4-proactive-offload', 'proactiveOffloadPct', `Route wholesale orders to ${hubs[1]}`, d.proactiveOffloadPct, {
    max: 40, step: 5, hint: `${formatUnits(flow.proactiveOffloadUnits)} units routed in advance. ${formatUnits(flow.reactiveOverflowUnits)} still need extra handling. Total overflow cost is ${formatEur(m.manualOverflowCostEur)}.`,
  }) : '';
  const measures = [
    ['Factory load', formatPct(c.factoryUtilPct)],
    ...hubs.map((name, i) => [escapeHtml(name), formatPct(i ? c.centralHubUtilPct : c.northHubUtilPct)]),
    ['Cost of schedule changes', formatEur(m.lateChurnTaxEur)],
  ];
  if (flow) measures.push(['Automated picking load', formatPct(flow.autoWaveUtilPct)], ['Manual storage used', formatPct(flow.manualSpaceUtilPct)]);
  host.innerHTML = `${introduction('Can we deliver the plan?',
    `The plan orders ${formatUnits(m.orderedUnits)} units. Air freight arrives faster, but adds cost and emissions.${flow ? ' Moving orders early can prevent expensive rerouting.' : ''}`)}
    ${routing}
    ${range('s4-air', 'airChasePct', 'Air freight share', d.airChasePct, {
      max: 40, hint: `${formatUnits(c.totalAirUnits)} units by air including emergency shipments. All freight costs ${formatEur(m.freightEur)} and emits ${formatTons(m.co2Tonnes, 1)} CO₂e.`,
    })}
    <div class="stage-field">${cap}${table(['Change vs standard at forecast demand', 'Profit'], c.pushbackOptions.map(o => [RESPONSES[o.id], formatSignedExactEur(o.ebtDeltaEur)]))}</div>
    ${more('capacity-settings', 'Routing and production timing',
      (flow ? '<p class="plain-hint">Wholesale wave offload (above) routes orders early before picking; shifting between warehouses (below) rebalances inbound receipts.</p>' : '') +
      range('s4-hub-shift', 'hubShiftPct', 'Shift between warehouses', d.hubShiftPct, {
        min: -30, max: 40, hint: `Move right to shift work from ${escapeHtml(hubs[0])} to ${escapeHtml(hubs[1])}.`,
      }) + range('s4-pull-fwd', 'pullForwardPct', 'Bring production forward', d.pullForwardPct, {
        max: 30, hint: 'Spread peak production across earlier weeks. Changes inside the fixed schedule may cost extra.',
      }),
      `Hub shift ${d.hubShiftPct > 0 ? `+${d.hubShiftPct}` : d.hubShiftPct}% · Pull-forward ${d.pullForwardPct}%`)}
    ${more('supply-policy', 'Backorders and stock buffers',
      field('Unfilled orders', 'demandRegime', d.demandRegime,
        [['lost_sales', 'Cancel'], ['hybrid', 'Carry half'], ['backorder', 'Carry all']],
        `${formatUnits(inventoryScience.backlogCarryUnits)} backorders at opening. Carrying unfilled orders forward adds ${formatEur(m.backorderFeeEur)} in fees this month.`)
      + field('Stock buffer', 'policyMaturity', d.policyMaturity,
        [['default', 'Standard'], ['l1_static', 'Fixed'], ['l2_error', 'By error'], ['l3_dynamic', 'Seasonal']],
        'A fixed buffer follows average demand. An error buffer grows when forecasts are less reliable. A seasonal buffer anticipates the next peak.'),
      `${REGIMES[d.demandRegime] || 'Cancel'} · ${BUFFERS[d.policyMaturity] || 'Standard buffer'}`)}
    ${more('network-map', 'Warehouse and factory capacity',
      table(['Resource', 'Load or cost'], measures) +
      `<p>Loads above 100% need extra capacity. Opening stock may still cover orders when production falls short.</p>
       <div id="s4-shadow-chart"></div><div id="s4-supply-graph"></div>`, `${formatPct(c.peakHubUtilPct, 0)} peak · map & constraints`)}`;

  host.querySelector('#s4-capacity').addEventListener('change', e => onDecisionChange({ opsResponseId: e.target.value || null }));
  renderSupplyGraph(host.querySelector('#s4-supply-graph'), c.graph, {
    compact: true, selectedNodeId, onNodeSelect, domainId: game.domainId,
    labelPack, hubLabels: { north_hub: hubs[0], central_hub: hubs[1] }, resolvedFillPct: m.serviceLevelPct,
  });
  renderConstraintShadowChart(host.querySelector('#s4-shadow-chart'), multiConstraints);
}

// --- Stages: Forecast & Sales ---

const MODELS = {
  naive: 'Last year', ets: 'Seasonal trend', damped: 'Damped trend',
  ml_driver: 'Demand drivers', ensemble: 'Model blend',
};

export function renderForecastStage(host, { game, preview, decision, stage2Horizon, stage2KpiLens }) {
  const { arena, selectedModel: selected, inventoryScience: history } = preview;
  const longer = stage2Horizon === 'cum', byValue = stage2KpiLens === 'value';
  const period = longer ? `${arena.horizonMonths}-month totals` : 'one month ahead';
  const error = m => longer ? (byValue ? m.cumValueWapePct : m.cumWapePct) : (byValue ? m.valueWapePct : m.wapePct);
  const bias = m => longer ? (byValue ? m.cumValueBiasPct : m.cumBiasPct) : (byValue ? m.valueBiasPct : m.biasPct);
  const row = m => `<button type="button" class="stage-option forecast-row" data-setting="modelId" data-option="${m.id}"
      aria-pressed="${m.id === selected.id}">
      <strong><span class="sr-only">Model: </span>${MODELS[m.id]}</strong><span><span class="sr-only">Error: </span>${formatPct(error(m))}</span>
      <span><span class="sr-only">Bias: </span>${bias(m) == null ? '—' : formatSignedPct(bias(m))}</span><b><span class="sr-only">${escapeHtml(preview.monthLabel)} units: </span>${formatUnits(m.totalUnits)}</b></button>`;
  host.innerHTML = `${introduction('Which forecast should guide the buy?',
    'Compare how each model would have performed on earlier months. Lower error means a closer fit. Positive bias means the model tended to overestimate demand.')}
    <div class="forecast-row option-heading"><span>Model</span><span>Error</span><span>Bias</span><span>${escapeHtml(preview.monthLabel)} units</span></div>
    ${arena.models.map(row).join('')}
    <p class="selection-note">The model’s 80% range for ${escapeHtml(fullMonth(preview.monthLabel))} runs from <strong>${formatUnits(selected.p10Total)}</strong> to <strong>${formatUnits(selected.p90Total)}</strong> units.</p>
    ${arena.valueSignFlipNote ? `<p class="selection-note">${escapeHtml(arena.valueSignFlipNote)}</p>` : ''}
    ${more('forecast-method', 'How to compare the models',
      `<div class="eval-settings">
        ${choices('Forecast horizon', 'stage2Horizon', stage2Horizon, [['lag1', 'One month'], ['cum', `${arena.horizonMonths} months`]])}
        ${choices('Error weights', 'stage2KpiLens', stage2KpiLens, [['units', 'Units'], ['value', 'Margin']])}
      </div>
      <p>Error is total absolute forecast error divided by actual demand. Margin weighting gives more influence to high-margin products. Changing the comparison leaves the order unchanged.</p>
      ${table(['Model', '1-month MAPE'], arena.models.map(m => [
        `<strong>${MODELS[m.id]}</strong> · ${escapeHtml(m.description)}`, formatPct(m.mapePct),
      ]))}
      <p>Mean absolute percentage error (MAPE) gives small and large observations equal weight and can favour low forecasts.</p>`,
      `${byValue ? 'Margin' : 'Units'} · ${period}`)}
    ${more('forecast-band', 'Demand outlook', (game.weatherProfile ? `<p>${escapeHtml(game.weatherProfile.summary)}</p>` : '') + '<div id="s2-fan-chart"></div>' +
      `<p>In past tests ${formatPct(selected.backtestCoveragePct)} of outcomes fell inside this model’s 80% interval.</p>`,
      '80% interval & fan chart')}
    ${more('forecast-history', 'Data for next month',
      check('s2-feed', 'censoredHistory', decision.censoredHistory, 'Record only the sales we could fulfil') +
      `<p>Recording only sales hides unmet demand after stockouts. So far, ${formatUnits(history.cumulativeLostSignalUnits)} units have been left out of the history.</p>`,
      decision.censoredHistory ? 'Sales only' : 'All demand')}`;

  const bands = selected.bandByMonth.map(b => ({ ...b, label: game.monthNames[b.monthIdx] }));
  renderForecastFanChart(host.querySelector('#s2-fan-chart'), {
    bandByMonth: bands, actuals: bands.map(b => b.priorYrActual),
    selectedModelName: MODELS[selected.id], salesTotal: preview.salesInputs.totalSalesUnits,
  });
}

function forecastBars({ salesInputs: s, consensus: c }, adjust) {
  return bars([
    ['Model', s.totalStatUnits],
    [adjust ? 'Adjusted sales' : 'Sales', adjust ? c.totalDebiasedUnits : s.totalSalesUnits],
    ['Agreed plan', c.totalConsensusUnits],
  ]);
}

export function renderSalesStage(host, { preview, decision: d, labelPack, onDecisionChange, comparison }) {
  const { consensus: c, salesInputs: s } = preview;
  const overrides = Object.keys(d.familyWeights).length;
  const family = p => escapeHtml(resolvePackLabel(labelPack, `brands.${p.familyId}`, p.familyName));
  const evidence = s.proposals.map(p => {
    const audited = d.auditedIds.includes(p.stakeholderId);
    return `<section class="family-evidence">
      <h3>${family(p)}</h3><p>${escapeHtml(p.stakeholderName)} · ${escapeHtml(p.rationale)}</p>
      ${audited
        ? `<p><strong>Evidence quality is ${escapeHtml(p.evidenceQuality)}.</strong> Past bias was ${formatSignedPct(p.historicalBiasPct)}. Sales input ${p.historicalFvaPp < 0 ? 'reduced' : 'improved'} past accuracy by ${Math.abs(p.historicalFvaPp).toFixed(1)} percentage points.</p>`
        : `<button type="button" class="text-btn" data-audit-id="${escapeHtml(p.stakeholderId)}">Check evidence</button>`}
      ${range(`s3-fw-${p.familyId}`, `familyWeights.${p.familyId}`, 'Sales weight', d.familyWeights[p.familyId] ?? d.salesWeightPct, {
        step: 5, hint: `Model ${formatUnits(p.statUnits)} · Sales ${formatUnits(p.salesUnits)}${d.autoDebias ? ` · Adjusted ${formatUnits(p.debiasedUnits)}` : ''} · Plan ${formatUnits(c.consensusByFamily[p.familyId])}`,
      })}
    </section>`;
  }).join('');
  const price = MARKDOWN_ACTIONS[d.markdownAction];
  host.innerHTML = `${introduction('How much weight should Sales have?',
    comparison.marketUnits ? 'Both plans face the same market. Raising the forecast can increase orders without changing demand. <button class="text-btn" type="button" data-condition="plan">End test</button>'
      : 'A higher sales forecast can make a plan look more profitable. <button class="text-btn" type="button" data-condition="base">Test both plans against the same demand.</button>')}
    <div id="sales-comparison">${forecastBars(preview, d.autoDebias)}</div>
    ${c.touchlessFamilies?.length || c.exceptionFamilies?.length
      ? `<p class="selection-note">Touchless families: ${escapeHtml((c.touchlessFamilies || []).join(', ') || 'none')} · Exceptions: ${escapeHtml((c.exceptionFamilies || []).join(', ') || 'none')}.</p>`
      : ''}
    ${range('s3-global-weight', 'salesWeightPct', 'Sales weight', d.salesWeightPct, {
      step: 5, hint: overrides ? 'Changing this weight resets the product overrides.' : 'At 0% the model sets the plan. At 100% Sales sets it.',
    })}
    ${check('s3-autodebias', 'autoDebias', d.autoDebias, 'Adjust estimates for past sales bias')}
    ${more('sales-evidence', 'Check the evidence by product',
      `<p>Review the three estimates and adjust their weights independently. 1 free evidence check per cycle; €4,500 per additional check${c.auditFeeEur ? ` (current fee: ${formatEur(c.auditFeeEur)})` : ''}.</p>${evidence}`,
      overrides ? `${overrides} custom weights · audit` : 'Per-family weights & audit')}
    ${more('sales-price', 'Selling price', field('Discount', 'markdownAction', d.markdownAction,
      Object.values(MARKDOWN_ACTIONS).map(m => [m.id, m.label]),
      `The model assumes ${price.demandLift === 1 ? 'no demand lift at full price' : `${formatPct((price.demandLift - 1) * 100, 0)} more demand at this discount`}. Compare units sold with profit before tax.`), price.label)}
    ${more('sales-targets', 'Compare with the budget',
      check('s3-blind-consensus', 'blindConsensus', d.blindConsensus, 'Hide the budget during sales planning') +
      (d.blindConsensus ? '<p>Agree on a demand forecast before reviewing the financial target.</p>'
        : `<p>Finance budgeted for ${formatUnits(c.budgetUnits)} units. Sales proposed ${formatUnits(s.totalSalesUnits)}. The current plan calls for ${formatUnits(c.totalConsensusUnits)} before discounts and disruptions.</p>`),
      d.blindConsensus ? 'Blind consensus' : 'Budget shown')}`;
  bindChoice(host, 'data-audit-id', id => onDecisionChange({ auditedIds: [...d.auditedIds, id] }));
  return live => { host.querySelector('#sales-comparison').innerHTML = forecastBars(live, d.autoDebias); };
}

// --- Stage: Reconcile ---

function stressTable(comparison) {
  const { reference, test, condition } = comparison;
  const rows = CONDITIONS.map(scenario => {
    const { before, after } = test(scenario);
    const a = before.projectedMetrics.ebtEur, b = after.projectedMetrics.ebtEur;
    return [
      `<button type="button" class="text-btn" data-condition="${scenario.id}" aria-pressed="${scenario.id === condition.id}">${scenario.name}</button>`,
      formatEur(a), formatEur(b), formatSignedExactEur(b - a),
    ];
  });
  return `<p>First compare the forecasts. Then give both plans the same market. Customer requests can still differ if prices, products or disruption responses change.</p>
    ${table(['Profit before tax', reference, 'Draft', 'Change'], rows)}
    <p>Demand tests use the opening model estimate. The carrier test limits dispatches to 80% of that estimate. These are one-month exercises.</p>`;
}

function decisions({ preview, decision: d, stages }) {
  const { portfolio, selectedModel, consensus, projectedMetrics } = preview;
  const policy = POLICIES.find(([id]) => id === d.customerPolicy);
  const launch = LAUNCHES.find(([id]) => id === d.npiGate);
  const rows = [
    `${formatUnits(portfolio.activeSkuCount)} active products · ${launch[1]}`,
    `${formatUnits(selectedModel.totalUnits)} units · ${MODELS[selectedModel.id]}`,
    `${formatUnits(consensus.totalConsensusUnits)} agreed · ${MARKDOWN_ACTIONS[d.markdownAction].label}`,
    `${formatUnits(projectedMetrics.orderedUnits)} ordered · ${RESPONSES[d.opsResponseId] || 'Standard schedule'}`,
    `${policy[1]} · ${formatPct(projectedMetrics.serviceLevelPct)} forecast fill`,
  ];
  return `<div class="decision-list">${rows.map((text, i) =>
    `<button type="button" data-stage="${i + 1}"><strong>${stages[i].title}</strong><span>${escapeHtml(text)}</span><span>Edit</span></button>`).join('')}</div>`;
}

const PACKAGES = {
  margin_protect: 'Protect margin', balanced_consensus: 'Balance supply and sales', service_shield: 'Protect service',
};

export function renderReconcileStage(host, ctx) {
  const { game, preview, comparison, onDecisionChange } = ctx;
  const { debate, bridge } = preview;
  const { before, after, condition, marketUnits, reference } = comparison;
  const m = after.projectedMetrics;
  const diff = m.ebtEur - bridge.budgetEbtEur;
  const budget = diff ? `${formatEur(Math.abs(diff))} ${diff > 0 ? 'above' : 'below'} budget` : 'on budget';
  const review = marketUnits ? `Under “${condition.name}” the draft is ${budget}. Return to the forecast to close the month.`
    : `This plan is ${budget}. Check what each team agreed to before closing the month.`;
  const names = { CFO: 'Finance', CCO: 'Sales', CSCO: 'Supply', CSO: 'Sustainability' };
  const proposal = pkg => `<button type="button" class="package-row" data-adopt-pkg="${pkg.id}">
    <strong>${PACKAGES[pkg.id]}</strong><span>${formatEur(pkg.projectedEbtEur)} projected</span>
    <small>${pkg.decisionPatch.salesWeightPct}% sales weight · ${pkg.decisionPatch.tailCutPct}% range cut · ${pkg.decisionPatch.airChasePct}% air · ${RESPONSES[pkg.decisionPatch.opsResponseId]}</small>
  </button>`;
  const vintage = game.monthIndex > 0 ? summarizeVintageMetrics(game.human.vintage, game.domainId) : null;
  host.innerHTML = `${introduction('Should we sign off this plan?', review)}
    ${decisions(ctx)}
    ${more('review-tests', 'Would the decision hold up?', stressTable(comparison), 'Compare all scenarios')}
    ${more('review-profit', 'What changed profit?',
      profitBridge(before.projectedMetrics.profitLines, m.profitLines, `Draft vs ${reference.toLowerCase()}`)
      + table(['Draft', 'This month'], [
        ['Net revenue', formatEur(m.revenueEur)],
        ['Gross margin after product cost', formatEur(m.profitLines.sales)],
        ['Profit before tax', formatEur(m.ebtEur)],
        ['Δ Working capital', formatSignedExactEur(m.wcDeltaEur || 0)],
        ['Free cash flow', formatEur(m.freeCashFlowEur)],
        ['Ending cash', formatEur(m.cashEur || 0)],
      ]), formatSignedExactEur(m.ebtEur - before.projectedMetrics.ebtEur))}
    ${more('review-budget', 'Forecast vs budget', '<div id="s6-pvm-bridge"></div>' +
      table(['Team', 'Stance', 'View & concern at forecast demand'], debate.personas.map(p => [
        names[p.role],
        `<span class="badge ${p.stance === 'approve' ? 'badge-good' : p.stance === 'block' ? 'badge-risk' : 'badge-warn'}">${escapeHtml(p.stance)}</span>`,
        `<strong>${escapeHtml(p.headline)}</strong> · ${escapeHtml(p.concern || '')}`,
      ])),
      'PVM waterfall & team views')}
    ${more('review-alternatives', 'Try a different plan',
      '<p>Pin the draft first to keep a copy. Selecting an alternative replaces decisions across teams. The figures below use each proposal’s own forecast.</p>' +
        debate.packages.map(proposal).join(''),
      '3 preset packages')}
    ${vintage ? more('review-past', 'Forecast accuracy so far',
      table(['Error', 'Units', 'Margin'], [
        ['Absolute', formatPct(vintage.realizedUnitMaePct), formatPct(vintage.realizedValueMaePct)],
        ['Bias', formatPct(vintage.realizedUnitBiasPct), formatPct(vintage.realizedValueBiasPct)],
      ]) + '<div id="s6-vintage-chart"></div>',
      'Error, bias & FVA chart') : ''}`;

  renderPvmBridgeChart(host.querySelector('#s6-pvm-bridge'), bridge);
  if (vintage) renderVintageFvaChart(host.querySelector('#s6-vintage-chart'), vintage);
  bindChoice(host, 'data-adopt-pkg', id => onDecisionChange(debate.packages.find(pkg => pkg.id === id).decisionPatch));
}
