/**
 * ChainCraft — Shared Rolling Horizon Strip, Stage Decision-Context Banner & Sticky Plan Ticker
 * Bridges `decision-context.mjs` situation briefings and academic IBP primers into Executive & Deep modes.
 */

import { MONTH_NAMES } from '../engine/catalog.mjs';
import { getDomainLogisticsProfile } from '../engine/domain-packs.mjs';
import { IBP_RESEARCH_NOTES, getResearchNote, buildDecisionContext } from '../engine/decision-context.mjs';
import { iconSvg } from './icons.mjs';
import { escapeHtml, formatCompactEur, formatCompactUnits, formatPct, formatSignedEur, formatSignedPct, formatTons, formatUnits } from './format.mjs';

export { IBP_RESEARCH_NOTES, getResearchNote, buildDecisionContext };

export function resolveDecisionContext(game, preview = null, decision = null) {
  return preview?.decisionContext || buildDecisionContext(game, preview, decision);
}

export function toneBadgeClass(tone) {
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
export function buildResearchGridDrawerHtml(open = false) {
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
export function buildOpsBaselineBarHtml(dctx, selectedId, attrName = 'data-exec-ops') {
  const base = dctx?.baselineOpsPosture || { label: 'Hold Baseline Schedule — No Flex Spend', detail: 'Execute standard shift & DC plan (€0 flex cost).', isRecommended: false };
  const isBase = !selectedId;
  const recBadge = base.isRecommended ? '<span class="badge badge-cobalt">Recommended · €0 flex cost</span>' : '<span class="badge badge-neutral">€0 flex cost</span>';
  return `<button type="button" class="ops-baseline-bar ${isBase ? 'is-selected' : ''}" ${attrName}="" aria-pressed="${isBase}" title="${escapeHtml(base.detail || '')}"><span>${escapeHtml(base.label || 'Hold Baseline Schedule — No Flex Spend')}</span><span style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap">${recBadge}${isBase ? '<span class="badge badge-good">On</span>' : ''}</span></button>`;
}

export function buildExecOpsSectionHtml(constraints, dctx, selectedId, buildOpsImpactChips) {
  const capPeak = Math.max(constraints.peakHubUtilPct || 0, constraints.factoryUtilPct || 0);
  const isRed = capPeak >= 98;
  const cardsHtml = (constraints.pushbackOptions || []).map((opt) => {
    const isSel = opt.id === selectedId, heading = opt.practitionerLabel || opt.label;
    return `<button type="button" class="ops-card ${isSel ? 'is-selected' : ''} ${isRed && !isSel ? 'is-alert' : ''}" data-exec-ops="${escapeHtml(opt.id)}" aria-pressed="${isSel}" title="${escapeHtml(opt.summary || '')}"><div class="lever-top"><strong style="font-size:0.8rem">${escapeHtml(heading)}</strong>${isSel ? '<span class="badge badge-good">On</span>' : ''}</div><div class="ops-impacts">${buildOpsImpactChips(opt)}</div></button>`;
  }).join('');
  return `${buildOpsBaselineBarHtml(dctx, selectedId, 'data-exec-ops')}<div class="ops-cards-grid">${cardsHtml}</div>`;
}

export function buildSimpleCockpitGridHtml({ decision, mName, mdBtns, turnLocked, showResearch, domainId = 'consumer_goods' }) {
  const isFashion = domainId === 'fashion_house';
  const lp = getDomainLogisticsProfile(domainId);
  const airPlainHint = isFashion
    ? 'Hold 0% Air when sellable cover is &ge;9.5w with zero stockouts; air emits ~16&times; more CO₂e than ocean.'
    : 'Hold 0% Air when stock cover is &ge;4w with zero stockouts; air emits ~20&times; more CO₂e than ocean.';
  const mdPlainHint = isFashion
    ? 'Hold List Price inside ~8–14w cover; clear timely ahead of Jan / Jul gates so season step-out cover does not explode.'
    : 'Hold List Price unless excess stock threatens the 22k clearance-gate cap.';
  return `
    <div class="exec-cockpit-grid">
      <div class="exec-controls-grid">
        <div class="card">
          <div class="card-head"><h2 class="card-title">${iconSvg('users', 16)} 1. Demand Review: Stat ↔ Sales Consensus ${termBtn('demand_consensus', 'Demand Consensus')}</h2><span class="badge badge-neutral" id="exec-trust-pill">Trust —</span></div>
          <div class="lever-item">
            <div class="lever-top"><label class="lever-label" for="exec-sales-weight">Weight on Sales Proposal</label><span class="lever-val tabular" id="exec-sales-val">—</span></div>
            <input id="exec-sales-weight" type="range" min="0" max="100" step="5" value="${Math.round(decision.salesWeightPct)}" />
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap"><span class="badge badge-good" id="exec-bias-pill">Bias 0.0%</span><label class="checkbox-hit" for="exec-autodebias"><input id="exec-autodebias" type="checkbox" ${decision.autoDebias ? 'checked' : ''} /><span>Auto-Debias</span></label></div>
            <p class="plain-hint">Blend 35–45% Sales with Auto-Debias ON to keep real signals and trim chronic optimism.</p>
            <p class="lever-context-line" id="exec-demand-ctx"></p>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h2 class="card-title">${iconSvg('plane', 16)} 2. Mode Split: Ocean Base vs. Air-Bridge Surge ${termBtn('air_bridge', 'Air-Bridge Surge')}</h2><span class="badge badge-neutral" id="exec-air-badge">€${lp.airFreightEur.toFixed(2)}/u · ${lp.airKgCo2ePerUnit.toFixed(1)} kg</span></div>
          <div class="lever-item">
            <div class="lever-top"><label class="lever-label" for="exec-air-chase">Air-Bridge Surge Share</label><span class="lever-val tabular" id="exec-air-val">—</span></div>
            <input id="exec-air-chase" type="range" min="0" max="40" step="1" value="${Math.round(decision.airChasePct)}" />
            <p class="plain-hint">${airPlainHint}</p>
            <p class="lever-context-line" id="exec-air-note">—</p>
          </div>
        </div>
        <div class="card" style="grid-column:1 / -1"><div class="card-head"><h2 class="card-title">${iconSvg('shield', 16)} 3. Supply &amp; Capacity Stance ${termBtn('ops_stance', 'Supply & Capacity Stance')}</h2><span class="badge badge-good" id="exec-ops-badge">Balanced</span></div><p class="plain-hint" style="margin:-4px 0 8px">Keep Baseline (€0 flex) in calm months; pre-build before peaks or approve OT/3PL when utilization hits &ge;95%.</p><div id="exec-ops-wrap"></div></div>
        <div class="card" style="grid-column:1 / -1"><div class="card-head"><h2 class="card-title">${iconSvg('dollar', 16)} 4. Demand Shaping &amp; Price / Markdown ${termBtn('markdown_pricing', 'Price / Markdown')}</h2><span class="badge badge-neutral" id="exec-wos-badge">End Cover —</span></div><p class="plain-hint" style="margin:-4px 0 8px">${mdPlainHint}</p><div class="seg-group" role="group" aria-label="Demand shaping and markdown stance">${mdBtns}</div></div>
      </div>
      <aside class="exec-rail">
        <div class="card"><div class="card-head"><h2 class="card-title">${iconSvg('network', 16)} Mini Supply Network</h2><span class="badge badge-neutral" id="exec-budget-badge">—</span></div><div id="exec-mini-graph"></div></div>
        <div class="card">
          <div class="card-head"><h2 class="card-title">${iconSvg('trophy', 16)} Live Scoreboard</h2><span class="badge badge-cobalt">You vs. OR Bot</span></div>
          <div class="scoreboard-row" style="background:transparent;border:none;padding:2px 8px;font-weight:700;color:var(--ink-muted)"><span>Metric</span><span>You</span><span>OR Bot</span></div>
          <div class="scoreboard-list" id="exec-scoreboard"></div>
          <button type="button" class="btn btn-primary btn-lg" id="exec-commit" style="width:100%"${turnLocked ? ' disabled' : ''}>${turnLocked ? '✓ Locked In — Waiting for Peers...' : `Commit ${mName} ${iconSvg('arrowRight', 17)}`}</button>
        </div>
      </aside>
    </div>${buildResearchGridDrawerHtml(showResearch)}`;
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

  setText('#exec-sales-val', `${Math.round(decision.salesWeightPct)}% Sales (${formatUnits(cons.totalConsensusUnits)} u)`);
  setText('#exec-trust-pill', `Trust ${Math.round(cons.projectedTrust ?? cons.nextTrust)}/100`);
  setText('#exec-demand-ctx', dctx.cards?.demand?.liveContext || '', dctx.cards?.demand?.ruleOfThumb || '');
  setText('#exec-air-val', airPct === 0 && totalAir === 0 ? '0% Ocean Base' : `${airPct}% (${formatUnits(totalAir)} u)`);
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
    const toneCls = botGap >= -5_000 && co2 <= 82 ? 'badge-good' : (botGap <= -35_000 || co2 > 110) ? 'badge-risk' : 'badge-warn';
    gapEl.className = `badge ${toneCls}`;
    gapEl.textContent = `vs OR ${formatSignedEur(botGap)}`;
    gapEl.title = `Budget ${formatSignedEur(bridge.gapToBudgetEur)} · vs OR Bot ${formatSignedEur(botGap)}`;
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

function resolveStageCardAndNote(stageNum, dctx) {
  const cards = dctx?.cards || {}, sit = dctx?.situation || {};
  if (stageNum === 1) { const c = cards.portfolio || {}; return { badge: c.badge || 'Assortment Governance', tone: c.tone, liveContext: c.liveContext, ruleOfThumb: c.ruleOfThumb, note: getResearchNote(c.noteId || 'whale_curve_portfolio'), extraNote: null }; }
  if (stageNum === 2) { const c = cards.demand || {}; return { badge: `Statistical Fit · ${c.badge || 'Baseline'}`, tone: c.tone, liveContext: c.liveContext, ruleOfThumb: `Anchor on lowest holdout WAPE before applying commercial judgment. ${c.ruleOfThumb || ''}`.trim(), note: getResearchNote('fva_debiasing'), extraNote: null }; }
  if (stageNum === 3) { const c = cards.demand || {}; return { badge: c.badge || 'Consensus & FVA', tone: c.tone, liveContext: c.liveContext, ruleOfThumb: c.ruleOfThumb, note: getResearchNote(c.noteId || 'fva_debiasing'), extraNote: null }; }
  if (stageNum === 4) {
    const ops = cards.ops_stance || {}, air = cards.air_mode || {};
    const joinClean = (a, b) => [a, b].filter(Boolean).map((s) => String(s).replace(/\.\s*$/, '')).join(' · ');
    return {
      badge: [ops.badge, sit.coverBadge].filter(Boolean).join(' · ') || 'Supply & Mode Stance',
      tone: ops.tone === 'risk' || air.tone === 'risk' ? 'risk' : (ops.tone || air.tone),
      liveContext: joinClean(ops.liveContext, air.liveContext),
      ruleOfThumb: joinClean(ops.ruleOfThumb, air.ruleOfThumb),
      note: getResearchNote(ops.noteId || 'time_fences_bullwhip'), extraNote: getResearchNote(air.noteId || 'tailored_base_surge'),
    };
  }
  if (stageNum === 5) { const c = cards.customer_cts || {}; return { badge: c.badge || 'Customer CTS & OTIF', tone: c.tone, liveContext: c.liveContext, ruleOfThumb: c.ruleOfThumb, note: getResearchNote(c.noteId || 'cts_otif_allocation'), extraNote: null }; }
  const fin = sit.financeBrief || {};
  return {
    badge: `MBR Reconciliation · ${sit.coverBadge || 'Plan vs. Budget'}`, tone: fin.tone,
    liveContext: [fin.headline, fin.detail].filter(Boolean).join(' — '),
    ruleOfThumb: `Verify zero-plug PVM drivers, working capital headroom, and frozen-window churn before committing ${dctx?.monthLabel || 'the month'}.`,
    note: getResearchNote('decision_centric_ibp'), extraNote: null,
  };
}

export function buildStageContextBannerHtml(stageNum, dctx) {
  const { badge, tone, liveContext, ruleOfThumb, note, extraNote } = resolveStageCardAndNote(stageNum, dctx);
  const windowCallout = dctx?.situation?.horizon?.windowCallout || '';
  const extraHtml = extraNote ? ` <span style="display:block;margin-top:4px"><strong>${escapeHtml(extraNote.shortTitle)} (${escapeHtml(extraNote.citation)}):</strong> ${escapeHtml(extraNote.implication)}</span>` : '';
  return `
    <section class="ibp-stage-context ${toneSurfaceClass(tone)}" aria-label="Stage ${stageNum} situation, guardrail, and research backing">
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 10px">
        <div style="display:inline-flex;align-items:center;gap:7px;flex-wrap:wrap"><span class="badge ${toneBadgeClass(tone)}">${escapeHtml(badge)}</span><strong style="font-size:0.83rem;color:var(--ink)">Situation &amp; Guardrail</strong></div>
        ${windowCallout ? `<span style="font-size:0.8rem;font-weight:620;color:var(--cobalt-ink)">${iconSvg('trending', 13)} ${escapeHtml(windowCallout)}</span>` : ''}
      </div>
      ${liveContext ? `<p style="margin:0;color:var(--ink)">${escapeHtml(liveContext)}</p>` : ''}
      ${ruleOfThumb ? `<p style="margin:0;color:var(--ink-secondary)"><strong>Rule of Thumb:</strong> ${escapeHtml(ruleOfThumb)}</p>` : ''}
      <details class="ibp-research-drawer">
        <summary>Research Backing: ${escapeHtml(note.shortTitle)} (${escapeHtml(note.citation)})</summary>
        <p>${escapeHtml(note.summary)} <strong>Practice:</strong> ${escapeHtml(note.implication)}${extraHtml}</p>
      </details>
    </section>`;
}

function buildTickerItemsInnerHtml(preview, dctx) {
  const pm = preview.projectedMetrics || {}, bridge = preview.bridge || {}, topBtl = preview.multiConstraints?.topBottleneck || null;
  const btlTxt = topBtl ? `${topBtl.shortLabel || topBtl.label} ${Math.round(topBtl.utilPct)}% (€${Number(topBtl.shadowPriceEur || 0).toFixed(2)}/u)` : 'Balanced';
  const btlCls = topBtl ? (topBtl.status === 'red' || topBtl.isBinding ? 'badge-risk' : 'badge-warn') : 'badge-good';
  const gapTxt = formatSignedEur(bridge.gapToBudgetEur ?? 0), gapCls = (bridge.gapToBudgetEur ?? 0) >= -10_000 ? 'badge-good' : 'badge-warn';
  const endWos = fmtWos(dctx?.situation?.projectedEndWosWeeks), coverCls = toneBadgeClass(dctx?.situation?.coverStatus);
  const trust = Math.round(preview.consensus?.projectedTrust ?? preview.consensus?.nextTrust ?? 72);
  return `
    <span class="ibp-ticker-item tabular"><strong>Plan EBT</strong> ${escapeHtml(formatCompactEur(pm.ebtEur, 2))} <span class="badge ${gapCls}">Budget ${escapeHtml(gapTxt)}</span></span>
    <span class="ibp-ticker-item tabular"><strong>Fill</strong> ${escapeHtml(formatPct(pm.serviceLevelPct, 1))}</span>
    <span class="ibp-ticker-item tabular"><strong>Cover</strong> <span class="badge ${coverCls}">${escapeHtml(endWos)}w WOS</span></span>
    <span class="ibp-ticker-item tabular"><strong>Top Constraint</strong> <span class="badge ${btlCls}">${escapeHtml(btlTxt)}</span></span>
    <span class="ibp-ticker-item tabular"><strong>Trust</strong> ${trust}/100</span>`;
}

export function buildStickyStageTickerHtml(game, preview, dctx, stageNum, stages, turnLocked) {
  const mName = game?.monthNames?.[game.monthIndex] || MONTH_NAMES[game.monthIndex] || 'Month', nextStage = stages?.find((s) => s.num === stageNum + 1);
  const nextLbl = nextStage ? `Next: ${nextStage.title} →` : 'Next →';
  const commitLbl = turnLocked ? '✓ Locked In' : `Commit ${mName} →`;
  const commitCls = stageNum === 6 ? 'btn btn-primary' : 'btn btn-sm btn-cobalt';
  return `
    <footer class="ibp-sticky-bar" id="ibp-sticky-bar" aria-label="Live enterprise plan ticker and stage navigation">
      <div class="ibp-ticker-items" id="ibp-ticker-items">${buildTickerItemsInnerHtml(preview, dctx)}</div>
      <div class="ibp-sticky-actions">
        <button type="button" class="btn btn-sm" id="ibp-prev-stage" aria-label="Previous stage"${stageNum <= 1 ? ' hidden disabled' : ''}><span class="lbl-full">← Prev</span><span class="lbl-short" aria-hidden="true">←</span></button>
        ${stageNum < 6 ? `<button type="button" class="btn btn-sm btn-primary" id="ibp-next-stage"><span class="lbl-full">${escapeHtml(nextLbl)}</span><span class="lbl-short">Next: S${stageNum + 1} →</span></button>` : ''}
        <button type="button" class="${commitCls}" id="ibp-quick-commit"${turnLocked ? ' disabled' : ''}><span class="lbl-full">${escapeHtml(commitLbl)}</span><span class="lbl-short">${escapeHtml(turnLocked ? '✓ Locked' : 'Commit →')}</span></button>
      </div>
    </footer>`;
}

export function patchStickyStageTicker(rootEl, _game, preview, dctx) {
  const el = rootEl.querySelector('#ibp-ticker-items');
  if (el) el.innerHTML = buildTickerItemsInnerHtml(preview, dctx);
}
