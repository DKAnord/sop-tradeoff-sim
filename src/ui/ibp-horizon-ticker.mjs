import { getDomainLogisticsProfile } from '../engine/domain-packs.mjs';
import { IBP_RESEARCH_NOTES } from '../engine/decision-context.mjs';
import { iconSvg } from './icons.mjs';
import { escapeHtml, formatEur, formatCompactUnits, formatPct, formatSignedEur, formatSignedPct, formatSignedPp, formatSignedTons, formatTons, formatUnits } from './format.mjs';

function toneBadgeClass(tone) {
  if (tone === 'good' || tone === 'ok' || tone === 'healthy') return 'badge-good';
  if (tone === 'warn' || tone === 'amber' || tone === 'lean' || tone === 'elevated') return 'badge-warn';
  if (tone === 'risk' || tone === 'red' || tone === 'heavy' || tone === 'high') return 'badge-risk';
  if (tone === 'cobalt' || tone === 'info') return 'badge-cobalt';
  return 'badge-neutral';
}

function toneSurfaceClass(tone) {
  if (tone === 'good' || tone === 'ok' || tone === 'healthy') return 'is-good';
  if (tone === 'warn' || tone === 'amber' || tone === 'lean' || tone === 'elevated') return 'is-warn';
  if (tone === 'risk' || tone === 'red' || tone === 'heavy' || tone === 'high') return 'is-risk';
  return '';
}

const fmtWos = (val) => (Number.isFinite(Number(val)) ? Number(val).toFixed(1) : '0.0');

const termBtn = (termId, label) => `<button type="button" class="term-help-btn" data-term="${termId}" aria-label="Explain ${escapeHtml(label)}" title="Plain-English explanation">?</button>`;

function renderHorizonTile(label, subTxt, valueTxt, titleTxt, toneCls = '', rightHtml = '', { termId = '', hint = '' } = {}) {
  const hintHtml = hint ? `<p class="plain-hint">${escapeHtml(hint)}</p>` : '';
  const qBtn = termId ? termBtn(termId, label.replace(/&amp;/g, '&')) : '';
  if (rightHtml) {
    return `
    <div class="horizon-tile has-action ${toneCls}" title="${escapeHtml(titleTxt)}">
      <span class="horizon-tile-label">${label}${qBtn}</span>
      ${rightHtml}
      <div class="horizon-tile-value">${escapeHtml(valueTxt)}</div>
      ${hintHtml}
    </div>`;
  }
  return `
    <div class="horizon-tile ${toneCls}" title="${escapeHtml(titleTxt)}">
      <div class="horizon-tile-head">
        <span class="horizon-tile-label">${label}${qBtn}</span>
        ${subTxt ? `<span class="horizon-tile-sub tabular">${escapeHtml(subTxt)}</span>` : ''}
      </div>
      <div class="horizon-tile-value">${escapeHtml(valueTxt)}</div>
      ${hintHtml}
    </div>`;
}

/**
 * Render 4-tile rolling Situation & Horizon strip above Executive Cockpit (and optional research toggle).
 */
export function buildHorizonContextStripHtml(dctx, { researchOpen = false, includeResearchBtn = true } = {}) {
  const sit = dctx?.situation || {};
  const hor = sit.horizon || {};
  const comm = sit.commercialBrief || {};
  const sup = sit.supplyBrief || {};
  const tf = sit.timeFence || {};
  const isFashion = dctx?.domainId === 'fashion_house';
  const gateTag = isFashion ? ((dctx?.monthIdx ?? 0) <= 5 ? 'AW Gate' : 'SS Gate') : 'Q4';
  const stockBackedSuffix = isFashion && Number.isFinite(Number(sit.soldFromStockEndWosWeeks))
    ? ` · From-Stock ${fmtWos(sit.soldFromStockEndWosWeeks)}w`
    : '';
  const availHint = `Avail ${fmtWos(sit.availableWosWeeks)}w${stockBackedSuffix}${(sit.decOverhangUnits || 0) > 0 ? ` · +${formatCompactUnits(sit.decOverhangUnits)}u ${gateTag}` : ''}`;
  const leadHint = hor.effLeadDays ? `${Math.round(hor.effLeadDays)}d ocean` : '';
  const supTitle = [sup.detail, tf.frozenLabel, tf.slushyLabel, tf.liquidLabel].filter(Boolean).join(' · ');
  const resBtn = includeResearchBtn
    ? `<button type="button" class="research-pill-btn" id="exec-toggle-research" aria-expanded="${Boolean(researchOpen)}" aria-controls="exec-research-drawer">Research ${researchOpen ? '▴' : '▾'}</button>`
    : '';
  const coverCls = sit.coverStatus === 'heavy' && (sit.decOverhangUnits || 0) > (isFashion ? 6_000 : 4_000) ? 'is-risk' : `is-${sit.coverStatus || 'healthy'}`;
  const wosHintTxt = isFashion
    ? 'Weeks of sales in stock. Aim for ~8–10w best-in-class (12–14w portfolio; clear before season step-out).'
    : 'Weeks of sales in stock. Aim for 2.2–4.8w ending cover.';

  return `<section class="exec-horizon-strip" aria-label="Rolling IBP situation and 2-month horizon">${
    renderHorizonTile('Stock Cover (WOS)', availHint, sit.coverBadge || `End Cover ${fmtWos(sit.projectedEndWosWeeks)}w`, sit.coverSummary || sit.coverBadge || '', coverCls, '', { termId: 'wos', hint: wosHintTxt })
    + renderHorizonTile('Rolling M+1..M+2', leadHint, hor.windowCallout || 'Steady seasonal demand window', hor.windowCallout || 'Rolling 2-month demand and transit outlook', toneSurfaceClass(hor.tone), '', { termId: 'rolling_horizon', hint: 'Next 2 months demand. Ocean freight needs 36+ days lead time.' })
    + renderHorizonTile('Commercial Pitch &amp; FVA', '', comm.headline || 'Sales & stat aligned', comm.detail || comm.headline || '', toneSurfaceClass(comm.tone), '', { termId: 'commercial_fva', hint: 'How much Sales wants above Stat math; FVA tracks override value.' })
    + renderHorizonTile('Supply &amp; Time-Fence', '', sup.headline || 'Network within buffer', supTitle || sup.headline || '', toneSurfaceClass(sup.tone), resBtn, { termId: 'supply_timefence', hint: 'M+0 locked, M+1 flex. Shadow €/u is marginal bottleneck cost.' })
  }</section>`;
}

/**
 * Render collapsible 6-card Academic & Practitioner IBP Research drawer (0px height when closed).
 */
function buildResearchGridDrawerHtml(open = false) {
  const cards = Object.values(IBP_RESEARCH_NOTES || {}).map((n) => `
    <article class="ibp-research-card">
      <strong>${escapeHtml(n.title || n.shortTitle)}</strong>
      <div style="font-weight:620;color:var(--cobalt-ink)">${escapeHtml(n.citation)}</div>
      <p style="margin:0">${escapeHtml(n.summary)}</p>
      <p style="margin:0;color:var(--ink)"><strong>Practice:</strong> ${escapeHtml(n.implication)}</p>
    </article>`).join('');
  return `
    <section class="card" id="exec-research-drawer" aria-label="IBP Research and Practitioner Primers"${open ? '' : ' hidden'}>
      <div class="card-head" style="margin-bottom:8px">
        <div><h2 class="card-title">${iconSvg('layers', 16)} IBP Research &amp; Practitioner Primers</h2><p class="card-subtitle">Empirical forecasting, Tailored Base-Surge, Cost-to-Serve, and time-fence governance principles behind ChainCraft.</p></div>
        <button type="button" class="btn btn-sm" id="exec-close-research">Close</button>
      </div>
      <div class="ibp-research-grid">${cards}</div>
    </section>`;
}

/**
 * Render the selectable "Hold Baseline Schedule — No Flex Spend" bar above the 2x2 tactical ops cards.
 */
function buildOpsBaselineBarHtml(dctx, selectedId, attrName = 'data-exec-ops') {
  const base = dctx?.baselineOpsPosture || { label: 'Hold Baseline Schedule — No Flex Spend', detail: 'Execute standard shift & DC plan (€0 flex cost).', isRecommended: false };
  const isBase = !selectedId;
  const recBadge = base.isRecommended ? '<span class="badge badge-cobalt">Recommended · €0 flex cost</span>' : '<span class="badge badge-neutral">€0 flex cost</span>';
  return `<button type="button" class="ops-baseline-bar ${isBase ? 'is-selected' : ''}" ${attrName}="" aria-pressed="${isBase}" title="${escapeHtml(base.detail || '')}"><span>${escapeHtml(base.label || 'Hold Baseline Schedule — No Flex Spend')}</span><span style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap">${recBadge}${isBase ? '<span class="badge badge-good">On</span>' : ''}</span></button>`;
}

export function buildExecOpsSectionHtml(constraints, dctx, selectedId) {
  const capPeak = Math.max(constraints.peakHubUtilPct || 0, constraints.factoryUtilPct || 0);
  const isRed = capPeak >= 98;
  const cardsHtml = (constraints.pushbackOptions || []).map((opt) => {
    const isSel = opt.id === selectedId, heading = opt.practitionerLabel || opt.label;
    return `<button type="button" class="ops-card ${isSel ? 'is-selected' : ''} ${isRed && !isSel ? 'is-alert' : ''}" data-exec-ops="${escapeHtml(opt.id)}" aria-pressed="${isSel}" title="${escapeHtml(opt.summary || '')}"><div class="lever-top"><strong style="font-size:0.8rem">${escapeHtml(heading)}</strong>${isSel ? '<span class="badge badge-good">On</span>' : ''}</div><div class="ops-impacts">${[
      `Profit ${formatSignedEur(opt.ebtDeltaEur)}`,
      `In transit ${opt.pipelineDeltaUnits > 0 ? '+' : ''}${formatCompactUnits(opt.pipelineDeltaUnits)} units`,
      `Hub ${formatPct(opt.hubPeakAfterPct, 0)}`,
      `Fill ${formatSignedPp(opt.fillRateDeltaPp)}`,
      formatSignedTons(opt.co2DeltaTonnes),
    ].map(txt => `<span class="ops-impact-chip">${escapeHtml(txt)}</span>`).join('')}</div></button>`;
  }).join('');
  return `${buildOpsBaselineBarHtml(dctx, selectedId, 'data-exec-ops')}<div class="ops-cards-grid">${cardsHtml}</div>`;
}

export function buildSimpleCockpitGridHtml({ decision, mName, mdBtns, turnLocked, showResearch, domainId = 'consumer_goods', canGoDeep = true }) {
  const fashion = domainId === 'fashion_house';
  return `<div class="exec-cockpit-grid">
    <section class="exec-controls-grid" aria-label="Decisions">
      <div class="forecast-input">
        <div class="lever-top"><div><label for="exec-sales-weight">Weight on the sales forecast</label> ${termBtn('demand_consensus', 'Demand consensus')}</div>
          <output id="exec-sales-val" for="exec-sales-weight"></output></div>
        <p id="exec-demand-ctx"></p>
        <input id="exec-sales-weight" type="range" min="0" max="100" step="5" value="${Math.round(decision.salesWeightPct)}" />
        <div class="lever-top forecast-ends"><span id="stat-forecast"></span><span id="sales-forecast"></span></div>
        <p class="plain-hint">Move right to give the sales team’s estimate more weight in the demand plan.</p>
      </div>
      ${fashion ? '<div id="fashion-exec-host"></div>' : ''}
      <details class="fold" id="more-decisions" open>
        <summary>${fashion ? 'Other decisions' : 'Supply and pricing'}<small id="decision-summary"></small></summary>
        <div class="plan-row">
          <label class="checkbox-hit" for="exec-autodebias"><input id="exec-autodebias" type="checkbox" ${decision.autoDebias ? 'checked' : ''} />Adjust for sales bias</label>
          <div><span id="exec-bias-pill"></span><span class="badge" id="exec-trust-pill"></span></div>
        </div>
        <div class="decision-block">
          <div class="lever-top"><div><label for="exec-air-chase">Air freight</label> ${termBtn('air_bridge', 'Air freight')}</div><span id="exec-air-val"></span></div>
          <input id="exec-air-chase" type="range" min="0" max="40" step="1" value="${Math.round(decision.airChasePct)}" />
          <span id="exec-air-badge"></span><p id="exec-air-note"></p>
        </div>
        <div class="decision-block">
          <div class="lever-top"><h2>Capacity ${termBtn('ops_stance', 'Capacity')}</h2><span id="exec-ops-badge"></span></div>
          <div id="exec-ops-wrap"></div>
        </div>
        <div class="decision-block">
          <div class="lever-top"><h2>Pricing ${termBtn('markdown_pricing', 'Pricing')}</h2><span id="exec-wos-badge"></span></div>
          <div class="seg-group" role="group" aria-label="Pricing">${mdBtns}</div>
        </div>
      </details>
      ${canGoDeep ? '<p class="exec-deep-cta">Need range, forecast models, or customer allocation? <button type="button" class="text-btn" id="exec-open-deep">Switch to Detailed 6-stage view →</button></p>' : ''}
    </section>
    <aside class="projection" aria-label="Projected result">
      <h2 class="eyebrow">Projected profit before tax</h2>
      <output id="plan-profit" class="plan-amount" aria-live="polite"></output>
      <p id="plan-budget"></p>
      <dl id="plan-measures"></dl>
      <p id="plan-warning"></p>
      <button type="button" class="btn btn-primary" id="exec-commit"${turnLocked ? ' disabled' : ''}>${turnLocked ? 'Locked · Waiting for others' : `Close ${escapeHtml(mName)} ${iconSvg('arrowRight', 18)}`}</button>
    </aside>
  </div>
  <details class="fold plan-analysis"${showResearch ? ' open' : ''}>
    <summary>Outlook and supply network</summary>
    <div id="exec-horizon-host"></div>
    ${buildResearchGridDrawerHtml(showResearch)}
    <div id="exec-mini-graph"></div>
  </details>
  <details class="fold plan-analysis">
    <summary>Compare with the computer plan <span id="exec-budget-badge"></span></summary>
    <div class="scoreboard-row"><span>Measure</span><span>Your plan</span><span>Computer</span></div>
    <div class="scoreboard-list" id="exec-scoreboard"></div>
  </details>`;
}

function patchProjection(root, preview, dctx, decision, setText) {
  const { projectedMetrics, constraints, bridge, consensus, salesInputs } = preview;
  const flow = preview.fashionTelemetry?.fashionFlow;
  const gap = bridge.gapToBudgetEur;
  const stat = salesInputs.totalStatUnits, sales = salesInputs.totalSalesUnits;
  const delta = salesInputs.aggregateDeltaPct;
  setText('#stat-forecast', `Statistical · ${formatUnits(stat)}`);
  setText('#sales-forecast', `Sales · ${formatUnits(sales)}`);
  const familyOverride = Object.keys(decision.familyWeights || {}).length > 0;
  setText('#exec-demand-ctx', (delta === 0 ? 'Sales and the statistical forecast agree.'
    : `Sales expects ${formatPct(Math.abs(delta), 1)} ${delta > 0 ? 'more' : 'less'} demand than the statistical forecast.`)
    + (familyOverride ? ' Detailed weights override this setting for some families.' : ''));
  setText('#plan-profit', formatEur(projectedMetrics.ebtEur));
  setText('#plan-budget', gap === 0 ? 'On budget' : `${formatEur(Math.abs(gap))} ${gap > 0 ? 'above' : 'below'} budget`);
  const data = [
    ['Demand', `${formatUnits(consensus.totalConsensusUnits)} units`],
    ...(flow ? [['Automated hub load', formatPct(flow.autoWaveUtilPct, 1)], ['Overflow handling', formatEur(flow.manualOverflowCostEur)]]
      : [['Peak hub load', formatPct(constraints.peakHubUtilPct, 1)]]),
    ['Stock cover', `${fmtWos(dctx.situation.projectedEndWosWeeks)} weeks`],
    ['Service level', formatPct(projectedMetrics.serviceLevelPct, 1)],
  ];
  root.querySelector('#plan-measures').innerHTML = data.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('');
  const warnings = [];
  if (flow?.reactiveOverflowUnits > 0) warnings.push(`${formatUnits(flow.reactiveOverflowUnits)} units exceed automated capacity and need extra handling.`);
  else if (constraints.peakHubUtilPct >= 100) warnings.push('The distribution network has reached its handling capacity.');
  if (flow?.manualSpaceUtilPct > 100) warnings.push('The manual hub is over its storage limit.');
  const top = preview.multiConstraints?.topBottleneck;
  if (top?.isBinding) warnings.push(`${top.shortLabel || top.label} is at ${formatPct(top.utilPct, 0)} of capacity.`);
  if (projectedMetrics.co2Tonnes > getDomainLogisticsProfile(dctx.domainId).carbonCorridorCapTonnes) warnings.push('Freight emissions exceed the monthly limit.');
  setText('#plan-warning', warnings.join(' '));
  const pricing = { hold: 'Full price', targeted: '15% off', clearance: '30% off' };
  const ops = constraints.pushbackOptions.find(o => o.id === decision.opsResponseId);
  setText('#decision-summary', [decision.autoDebias && 'Bias adjusted', `${decision.airChasePct}% air`,
    ops?.practitionerLabel || ops?.label || 'Standard capacity', pricing[decision.markdownAction]].filter(Boolean).join(' · '));
}

/**
 * Patch Executive Cockpit static KPI/context badges & markdown delta sub-tags in place.
 */
export function patchExecContextIndicators(rootEl, decision, preview, dctx) {
  const { consensus: cons, constraints: c, bridge, projectedMetrics: pm } = preview;
  const setText = (id, txt, title) => { const el = rootEl.querySelector(id); if (el) { el.textContent = txt; if (title !== undefined) el.title = title; } };
  const instantAir = Math.round(c.instantAirUnits || 0), totalAir = Math.round(c.totalAirUnits ?? ((c.airUnits || 0) + instantAir));
  const kgPerUnit = c.co2PerUnitKg ?? pm.co2PerUnitKg, airScale = c.airEmissionScale ?? 1, isSaf = airScale < 0.99;
  const safNote = isSaf ? ` · SAF ${Math.round((airScale - 1) * 100)}% air CO₂e` : '';
  const airPct = Math.round(decision.airChasePct);

  patchProjection(rootEl, preview, dctx, decision, setText);
  setText('#exec-sales-val', `${Math.round(decision.salesWeightPct)}%`);
  rootEl.querySelector('#exec-sales-weight').style.setProperty?.('--weight', `${decision.salesWeightPct}%`);
  setText('#exec-trust-pill', `Trust ${Math.round(cons.projectedTrust ?? cons.nextTrust)}/100`);
  setText('#exec-air-val', airPct === 0 && totalAir === 0 ? '0% · All ocean' : `${airPct}% (${formatUnits(totalAir)} u)`);
  setText('#exec-air-note', dctx.cards?.air_mode?.liveContext || `CO₂e ${formatTons(c.co2Tonnes, 1)} (${kgPerUnit.toFixed(2)} kg/u)${safNote}.`, `${dctx.cards?.air_mode?.ruleOfThumb || ''} · CO₂e ${formatTons(c.co2Tonnes, 1)} (${kgPerUnit.toFixed(2)} kg/u)${safNote}`.trim());

  const co2 = Number(pm.co2Tonnes ?? c.co2Tonnes ?? 0);
  const lp = getDomainLogisticsProfile(dctx?.domainId || 'consumer_goods');
  const greenCap = lp.carbonCorridorCapTonnes;
  const airBadge = rootEl.querySelector('#exec-air-badge');
  if (airBadge) {
    if (co2 > greenCap) {
      airBadge.className = 'badge badge-risk';
      airBadge.innerHTML = `<span class="status-dot is-pulse" aria-hidden="true"></span>CO₂e ${Math.round(co2)}t / ${greenCap}t`;
    } else if (airPct > 0 && dctx.cards?.air_mode?.tone === 'warn') {
      airBadge.className = 'badge badge-warn';
      airBadge.textContent = `Air Surge · ${Math.round(co2)}t`;
    } else if (isSaf) {
      airBadge.className = 'badge badge-good';
      airBadge.textContent = `€${lp.airFreightEur.toFixed(2)}/u · ${(lp.airKgCo2ePerUnit * airScale).toFixed(1)} kg · SAF`;
    } else {
      airBadge.className = 'badge badge-neutral';
      airBadge.textContent = `€${lp.airFreightEur.toFixed(2)}/u · ${(lp.airKgCo2ePerUnit * airScale).toFixed(1)} kg`;
    }
    airBadge.title = dctx.cards?.air_mode?.liveContext || `Freight CO₂e ${Math.round(co2)}t / ${greenCap}t cap`;
  }
  const biasSev = cons.biasSeverity || (Math.abs(cons.maxAbsFamilyBiasPct ?? cons.biasWarningPct ?? 0) >= 10 ? 'red' : Math.abs(cons.maxAbsFamilyBiasPct ?? cons.biasWarningPct ?? 0) >= 6 ? 'amber' : 'ok');
  const biasPill = rootEl.querySelector('#exec-bias-pill');
  if (biasPill) {
    const showMax = cons.hasBiasOffsetMasking || (biasSev !== 'ok' && cons.maxAbsFamilyBiasPct != null);
    biasPill.className = `badge ${biasSev === 'red' ? 'badge-risk' : biasSev === 'amber' ? 'badge-warn' : 'badge-good'}`;
    biasPill.textContent = `Bias ${formatSignedPct(cons.biasWarningPct, 1)}${showMax ? ` (max ${formatPct(Math.abs(cons.maxAbsFamilyBiasPct), 1)})` : ''}`;
    biasPill.title = cons.hasBiasOffsetMasking ? `Opposing family biases offset at aggregate level (max family ${formatPct(Math.abs(cons.maxAbsFamilyBiasPct), 1)})` : '';
  }
  const sevBadge = rootEl.querySelector('#exec-ops-badge');
  if (sevBadge) {
    const capPeak = Math.max(c.peakHubUtilPct || 0, c.factoryUtilPct || 0);
    if (capPeak >= 98) {
      sevBadge.className = 'badge badge-risk';
      sevBadge.innerHTML = `<span class="status-dot is-pulse" aria-hidden="true"></span>Capacity Alert (${Math.round(capPeak)}%)`;
    } else if (capPeak >= 88) {
      sevBadge.className = 'badge badge-warn';
      sevBadge.textContent = `Tight (${Math.round(capPeak)}% peak)`;
    } else {
      sevBadge.className = 'badge badge-good';
      sevBadge.textContent = `Balanced · ${Math.round(c.peakHubUtilPct || 0)}% DC`;
    }
    sevBadge.title = dctx.cards?.ops_stance?.liveContext || '';
  }
  const wosBadge = rootEl.querySelector('#exec-wos-badge');
  if (wosBadge) {
    wosBadge.className = `badge ${toneBadgeClass(dctx.situation?.coverStatus)}`;
    wosBadge.textContent = dctx.situation?.coverBadge || 'End Cover —';
    wosBadge.title = dctx.cards?.pricing_wos?.liveContext || dctx.situation?.coverSummary || '';
  }
  const gapEl = rootEl.querySelector('#exec-budget-badge');
  if (gapEl) {
    const botGap = Math.round(pm.ebtEur - (preview.botPreview?.ebtEur ?? pm.ebtEur));
    const toneCls = botGap >= -5_000 && co2 <= greenCap ? 'badge-good' : (botGap <= -35_000 || co2 > Math.round(greenCap * 1.35)) ? 'badge-risk' : 'badge-warn';
    gapEl.className = `badge ${toneCls}`;
    gapEl.textContent = `${botGap > 0 ? '+' : ''}${formatEur(botGap)}`;
    gapEl.title = `Budget ${formatSignedEur(bridge.gapToBudgetEur)} · vs computer ${formatSignedEur(botGap)}`;
  }

  const byId = new Map((dctx?.markdownEvaluations || []).map((e) => [e.id, e]));
  rootEl.querySelectorAll('[data-exec-md]').forEach((btn) => {
    const id = btn.dataset.execMd, isAct = id === decision.markdownAction, ev = byId.get(id);
    btn.classList.toggle('is-active', isAct);
    btn.setAttribute('aria-pressed', String(isAct));
    if (!ev) return;
    const delta = Number(ev.ebtDeltaVsHoldEur) || 0, deltaTxt = id === 'hold' ? '€0' : formatSignedEur(delta);
    const deltaCol = isAct ? 'inherit' : (delta > 500 ? 'var(--primary-ink)' : delta < -500 ? 'var(--crimson-ink)' : 'var(--ink-secondary)');
    const subTxt = `${deltaTxt}${ev.volLiftTxt && id !== 'hold' ? ` · ${ev.volLiftTxt}` : ''}${ev.isRecommended && !isAct ? ' · ★' : ''}`;
    btn.title = `${ev.label} · EBT vs Hold: ${deltaTxt} · End Cover ${fmtWos(ev.endWosWeeks)}w${ev.isRecommended ? ' (Recommended)' : ''}`;
    btn.innerHTML = `<span>${escapeHtml(ev.label)}</span><small class="seg-sub tabular" style="color:${deltaCol}">${escapeHtml(subTxt)}</small>`;
  });
}
