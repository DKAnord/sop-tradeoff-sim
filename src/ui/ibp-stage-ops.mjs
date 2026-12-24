/**
 * ChainCraft — Deep IBP Workbench Stage 4 (Supply Network, Multi-Constraints & Ops Pushback)
 * Interactive 4-tier Supply Graph, 5-Constraint Binding & Shadow-Price Tower,
 * Capacity & Frozen-Window levers, and 4 Operations Pushback cards.
 */

import { getDomainPack } from '../engine/domain-packs.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
import { iconSvg } from './icons.mjs';
import {
  escapeHtml,
  formatCompactUnits,
  formatEur,
  formatPct,
  formatSignedEur,
  formatSignedPp,
  formatSignedTons,
  formatUnits,
} from './format.mjs';
import { renderConstraintShadowChart } from './portfolio-charts.mjs';
import { renderSupplyGraph } from './supply-graph.mjs';
import { buildOpsBaselineBarHtml, buildStageContextBannerHtml, getResearchNote, resolveDecisionContext } from './ibp-horizon-ticker.mjs';
import { buildFashionOverflowCardHtml } from './fashion-panels.mjs';
import {
  DEMAND_REGIME_CATALOG,
  DEMAND_REGIME_IDS,
  POLICY_MATURITY_CATALOG,
  POLICY_MATURITY_IDS,
} from '../engine/inventory-science.mjs';

function meterFillClass(pct) {
  if (pct >= 100) return 'is-red';
  if (pct >= 90) return 'is-amber';
  return '';
}

/**
 * Render clean flex-gap impact chips without orphan leading middots, exposing pipeline starvation truth.
 */
export function buildOpsImpactChips(opt, { includeTrust = false } = {}) {
  const hasNet = Number.isFinite(opt.netEnterpriseDeltaEur);
  const showPipelineTruth = hasNet && (
    Boolean(opt.isPipelineStarving)
    || (opt.id === 'ration_defer' && opt.netEnterpriseDeltaEur < (opt.ebtDeltaEur ?? 0) - 5000)
  );
  if (showPipelineTruth) {
    const netCls = opt.netEnterpriseDeltaEur < 0 ? 'badge-risk' : 'badge-warn';
    const pipeVal = Number(opt.pipelineDeltaUnits) || 0;
    const pipeTxt = `${pipeVal > 0 ? '+' : ''}${formatCompactUnits(pipeVal)} u`;
    const trustTxt = `${opt.trustDelta >= 0 ? '+' : ''}${opt.trustDelta}`;
    return [
      `<span class="ops-impact-chip badge ${netCls}" style="padding:1px 7px">Net ${escapeHtml(formatSignedEur(opt.netEnterpriseDeltaEur))}</span>`,
      `<span class="ops-impact-chip" style="color:var(--amber-ink);font-weight:650">Pipe ${escapeHtml(pipeTxt)}</span>`,
      `<span class="ops-impact-chip">Hub ${escapeHtml(formatPct(opt.hubPeakAfterPct, 0))}</span>`,
      `<span class="ops-impact-chip" style="color:${opt.trustDelta < 0 ? 'var(--crimson-ink)' : 'inherit'};font-weight:${opt.trustDelta < 0 ? 650 : 400}">Trust ${escapeHtml(trustTxt)}</span>`,
    ].join('');
  }
  const chips = [
    `EBT ${formatSignedEur(opt.ebtDeltaEur)}`,
    `Hub ${formatPct(opt.hubPeakAfterPct, 0)}`,
    `Fill ${formatSignedPp(opt.fillRateDeltaPp)}`,
    includeTrust ? `CO₂ ${formatSignedTons(opt.co2DeltaTonnes)}` : formatSignedTons(opt.co2DeltaTonnes),
  ];
  if (includeTrust) chips.push(`Trust ${opt.trustDelta >= 0 ? '+' : ''}${opt.trustDelta}`);
  return chips.map((txt) => `<span class="ops-impact-chip">${escapeHtml(txt)}</span>`).join('');
}

function buildTowerBadge(topObj) {
  if (!topObj) return '<span class="badge badge-good">All 5 Constraints Slack</span>';
  if (topObj.status === 'red' || topObj.isBinding || topObj.utilPct >= 100) {
    return `<span class="badge badge-risk"><span class="status-dot is-pulse" aria-hidden="true"></span>Top Bottleneck: ${escapeHtml(topObj.shortLabel || topObj.label)} (${formatPct(topObj.utilPct, 1)})</span>`;
  }
  if (topObj.status === 'amber' || topObj.utilPct >= 90 || topObj.shadowPriceEur > 0) {
    return `<span class="badge badge-warn">Tightest: ${escapeHtml(topObj.shortLabel || topObj.label)} (${formatPct(topObj.utilPct, 1)})</span>`;
  }
  return '<span class="badge badge-good">All 5 Constraints Slack (€0.00/u)</span>';
}

/**
 * Render Stage 4: Supply Network, Multi-Constraints & Ops Pushback.
 */
export function renderOpsStage(host, ctx) {
  const {
    preview, decision, selectedNodeId,
    onNodeSelect, onDecisionChange,
  } = ctx;
  const isFashion = ctx.game?.domainId === 'fashion_house';
  const pack = getDomainPack(ctx.game?.domainId);
  const lp = ctx.labelPack || null;
  const orgName = resolvePackLabel(lp, 'orgName', '');
  const hub0 = resolvePackLabel(lp, 'hubs.auto', pack.hubs[0]?.name || (isFashion ? 'Automated Hub' : 'North Hub DC'));
  const hub1 = resolvePackLabel(lp, 'hubs.manual', pack.hubs[1]?.name || (isFashion ? 'Manual Overflow Site' : 'Central Hub DC'));
  const hub0Short = hub0.replace(/\s+DC$/i, '');
  const hub1Short = hub1.replace(/\s+DC$/i, '');
  const rewriteHubs = (txt) => (isFashion || lp?.hubs
    ? String(txt).replaceAll('North Hub DC', hub0).replaceAll('North Hub', hub0Short).replaceAll('Central Hub DC', hub1).replaceAll('Central Hub', hub1Short)
    : txt);
  const dctx = ctx.dctx || resolveDecisionContext(ctx.game, preview, decision);
  const c = preview.constraints;
  const mc = preview.multiConstraints || { constraints: [], bindingCount: 0, topBottleneck: null };
  const mcRows = mc.constraints || [];
  const topObj = (typeof mc.topBottleneck === 'object' && mc.topBottleneck)
    ? mc.topBottleneck
    : mcRows.find((r) => r.id === mc.topBottleneck || r.shortLabel === mc.topBottleneck)
      || [...mcRows].sort((a, b) => (b.utilPct || 0) - (a.utilPct || 0))[0]
      || null;

  const nodes = c.graph?.nodes || [];
  const redCount = c.bottleneckCount ?? nodes.filter((n) => n.status === 'red').length;
  const amberCount = c.tightCount ?? nodes.filter((n) => n.status === 'amber').length;
  const sevBadge = redCount > 0 || c.pushbackSeverity === 'red'
    ? `<span class="badge badge-risk"><span class="status-dot is-pulse" aria-hidden="true"></span>${redCount > 0 ? `${redCount} Bottleneck${redCount === 1 ? '' : 's'}` : 'Operations Pushback'}</span>`
    : amberCount > 0 || c.pushbackSeverity === 'amber'
      ? `<span class="badge badge-warn">${amberCount > 0 ? `${amberCount} Tight Node${amberCount === 1 ? '' : 's'}` : 'Capacity Tight'}</span>`
      : '<span class="badge badge-good">Network Balanced</span>';
  const instantAirUnits = Math.round(c.instantAirUnits || 0);
  const preMitPeak = c.basePeakHubUtilPct ?? c.rawPeakHubUtilPct;
  const effOps = c.selectedOpsEffects;
  const dispHubShift = effOps && Number.isFinite(effOps.effectiveHubShiftPct) ? Math.round(effOps.effectiveHubShiftPct) : Math.round(decision.hubShiftPct);
  const dispPullFwd = effOps && Number.isFinite(effOps.effectivePullForwardPct) ? Math.round(effOps.effectivePullForwardPct) : Math.round(decision.pullForwardPct);
  const hubSyncedNote = effOps && Math.abs(dispHubShift - Math.round(decision.hubShiftPct)) >= 1 ? ` (Ops active; slider ${decision.hubShiftPct > 0 ? '+' : ''}${Math.round(decision.hubShiftPct)}%)` : '';
  const pullSyncedNote = effOps && Math.abs(dispPullFwd - Math.round(decision.pullForwardPct)) >= 1 ? ` (Ops active; slider ${Math.round(decision.pullForwardPct)}%)` : '';
  const safNote = (c.airEmissionScale ?? 1) < 0.99 ? ` · SAF ${Math.round((c.airEmissionScale - 1) * 100)}% air CO₂e` : '';
  const lateChurnEur = c.lateChurnTaxEur ?? c.frozenChurnTaxEur;
  const millUtil = c.factoryEffUtilPct ?? c.factoryUtilPct;
  const extraShortfall = Math.round(mc.extraCapShortfallUnits || 0);
  const pickOtEur = Math.round(mc.pickOvertimeCostEur || 0);
  const invSci = preview.inventoryScience || {};
  const activeRegime = DEMAND_REGIME_IDS.includes(decision.demandRegime) ? decision.demandRegime : (invSci.demandRegime || 'lost_sales');
  const activeMaturity = POLICY_MATURITY_IDS.includes(decision.policyMaturity) ? decision.policyMaturity : (invSci.policyMaturity || 'default');
  const econ = invSci.economicTarget || null;
  const ojd = invSci.orderJumpDemo || null;
  const backlogCarry = Math.round(Number(invSci.backlogCarryUnits) || 0);
  const simNote = getResearchNote('sim_first_inventory');
  const regimePills = DEMAND_REGIME_IDS.map((rid) => {
    const meta = DEMAND_REGIME_CATALOG[rid];
    const isSel = rid === activeRegime;
    return `<button type="button" class="v10-seg-btn ${isSel ? 'is-active' : ''}" data-s4-regime="${escapeHtml(rid)}" aria-pressed="${isSel}" title="${escapeHtml(meta.description)}">${escapeHtml(meta.label)}</button>`;
  }).join('');
  const maturityPills = POLICY_MATURITY_IDS.map((mid) => {
    const meta = POLICY_MATURITY_CATALOG[mid];
    const isSel = mid === activeMaturity;
    return `<button type="button" class="v10-seg-btn ${isSel ? 'is-active' : ''}" data-s4-maturity="${escapeHtml(mid)}" aria-pressed="${isSel}" title="${escapeHtml(meta.description)}">${escapeHtml(meta.shortLabel === 'Standard' ? 'Standard' : meta.label)}</button>`;
  }).join('');
  const driverChips = (econ?.sixDrivers || []).map((drv) => (
    `<span class="v10-driver-chip" title="${escapeHtml(drv.detail || '')}"><strong>${escapeHtml(drv.label)}:</strong> ${escapeHtml(drv.valueLabel)}</span>`
  )).join('');

  host.innerHTML = `
    <div class="game-stack">
      ${buildStageContextBannerHtml(4, dctx)}
      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('network', 17)} Stage 4 · Supply Network, Multi-Constraints &amp; Ops Pushback</h2>
            <p class="card-subtitle">Click any supplier, freight lane, regional DC, or channel node to inspect utilization, inbound/outbound flows, and causal bottleneck impact.</p>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
            ${orgName ? `<span class="badge badge-cobalt">${escapeHtml(orgName)}</span>` : ''}
            ${sevBadge}
          </div>
        </div>
        <div id="s4-supply-graph"></div>
      </div>

      ${isFashion ? buildFashionOverflowCardHtml(preview, decision, ctx.labelPack) : ''}

      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('scale', 17)} 5-Constraint Binding &amp; Shadow-Price Tower</h2>
            <p class="card-subtitle">Simultaneous physical &amp; financial constraints with Theory-of-Constraints marginal shadow values (€/u choked at capacity).</p>
          </div>
          ${buildTowerBadge(topObj)}
        </div>

        <div class="constraint-tower-grid">
          <div id="s4-shadow-chart"></div>
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Constraint</th>
                  <th>Util %</th>
                  <th>Shadow Value €/u</th>
                  <th style="text-align:left">Cheapest Relief Lever</th>
                </tr>
              </thead>
              <tbody>
                ${mcRows.map((r) => {
                  const isTop = Boolean(topObj && r.id === topObj.id && (r.status === 'red' || r.status === 'amber' || r.isBinding || r.shadowPriceEur > 0));
                  const utilCls = r.status === 'red' ? 'badge-risk' : r.status === 'amber' ? 'badge-warn' : 'badge-good';
                  const hasShadow = (r.shadowPriceEur || 0) > 0;
                  const shadowCls = !hasShadow ? 'is-slack' : (r.isBinding || r.status === 'red') ? 'is-binding' : '';
                  const cubeLabel = r.id === 'dc_pallets' ? mc.cubeMetrics?.cubeLabel : '';
                  const showDriverSub = (r.id === 'dc_pallets' || r.id === 'dc_pick_labor') && r.driverNote;
                  return `
                    <tr>
                      <td>
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                          <strong>${escapeHtml(r.shortLabel || r.label)}</strong>
                          ${isTop ? `<span class="badge ${r.status === 'red' || r.isBinding ? 'badge-risk' : 'badge-warn'}">${r.status === 'red' || r.isBinding ? 'Top Bottleneck' : 'Tight'}</span>` : ''}
                          ${cubeLabel ? `<span class="badge badge-cobalt tabular" style="font-size:0.72rem">${escapeHtml(cubeLabel)}</span>` : ''}
                        </div>
                        <div style="font-size:0.8rem;color:var(--ink-muted)">${formatUnits(r.load)} / ${formatUnits(r.cap)} ${escapeHtml(r.unit || '')}</div>
                        ${showDriverSub ? `<div style="font-size:0.74rem;color:var(--ink-secondary);margin-top:2px;line-height:1.3">${escapeHtml(r.driverNote)}</div>` : ''}
                      </td>
                      <td><span class="badge ${utilCls}">${formatPct(r.utilPct, 1)}</span></td>
                      <td><span class="shadow-badge ${shadowCls}">${hasShadow ? `${formatEur(r.shadowPriceEur, 2)}/u` : '€0.00 (Slack)'}</span></td>
                      <td class="relief-hint">${escapeHtml(r.reliefHint || (!showDriverSub && r.driverNote) || 'Within buffer')}</td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
        ${(extraShortfall > 0 || pickOtEur > 0)
          ? `<div class="ops-churn-callout" style="margin-top:12px">${iconSvg('alert', 16)}<span><strong>Multi-Constraint Crunch:</strong> ${extraShortfall > 0 ? `${formatUnits(extraShortfall)} u upstream/wave capacity trim` : '0 u cap trim'}${pickOtEur > 0 ? ` · <strong>${formatEur(pickOtEur)}</strong> DC pick-pack wave overtime` : ''}.</span></div>`
          : ''}
      </div>

      <div class="ibp-split">
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">${iconSvg('gauge', 17)} Capacity &amp; Frozen-Window Controls</h2>
            <span class="badge badge-neutral">Constrained: ${formatUnits(c.constrainedSupplyUnits)} u</span>
          </div>

          <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:14px">
            <div class="meter-row">
              <div class="meter-head"><span>Asia Tier-1 Mill</span><span class="tabular">${formatPct(millUtil, 0)}${c.overtimeUnits > 0 ? ` (+${formatUnits(c.overtimeUnits)} OT)` : ''}</span></div>
              <div class="meter-track"><div class="meter-fill ${meterFillClass(millUtil)}" style="width:${Math.min(100, Math.max(3, millUtil))}%"></div></div>
            </div>
            <div class="meter-row">
              <div class="meter-head"><span>${escapeHtml(hub0)}</span><span class="tabular">${formatPct(c.northHubUtilPct, 0)}</span></div>
              <div class="meter-track"><div class="meter-fill ${meterFillClass(c.northHubUtilPct)}" style="width:${Math.min(100, Math.max(3, c.northHubUtilPct))}%"></div></div>
            </div>
            <div class="meter-row">
              <div class="meter-head"><span>${escapeHtml(hub1)}</span><span class="tabular">${formatPct(c.centralHubUtilPct, 0)}</span></div>
              <div class="meter-track"><div class="meter-fill ${meterFillClass(c.centralHubUtilPct)}" style="width:${Math.min(100, Math.max(3, c.centralHubUtilPct))}%"></div></div>
            </div>
          </div>

          <div class="ops-churn-callout" style="margin-bottom:14px">
            ${iconSvg('lock', 16)}
            <span><strong>Late-Churn Tax:</strong> ${formatUnits(c.frozenChurnUnits)} u changed inside frozen window · <strong>${formatEur(lateChurnEur)}</strong> canonical churn fee.</span>
          </div>

          <div class="lever-list">
            <div class="lever-item">
              <div class="lever-top">
                <label class="lever-label" for="s4-hub-shift">Hub Rebalance Shift (${escapeHtml(hub0Short)} → ${escapeHtml(hub1Short)})</label>
                <span class="lever-val tabular" id="s4-hub-shift-val">${dispHubShift > 0 ? '+' : ''}${dispHubShift}%${hubSyncedNote}</span>
              </div>
              <input id="s4-hub-shift" type="range" min="-30" max="40" step="2" value="${dispHubShift}" />
              <p class="lever-help">Shift seasonal inflow away from ${escapeHtml(hub0Short)} to relieve pallet bottlenecks.</p>
            </div>

            <div class="lever-item">
              <div class="lever-top">
                <label class="lever-label" for="s4-pull-fwd">Peak Pull-Forward</label>
                <span class="lever-val tabular" id="s4-pull-fwd-val">${dispPullFwd}%${pullSyncedNote}</span>
              </div>
              <input id="s4-pull-fwd" type="range" min="0" max="30" step="2" value="${dispPullFwd}" />
              <p class="lever-help">Advance production into earlier slots to flatten factory &amp; dock spikes.</p>
            </div>

            <div class="lever-item">
              <div class="lever-top">
                <label class="lever-label" for="s4-air">Air-Bridge Surge Share (0% = Ocean Base)</label>
                <span class="lever-val tabular" id="s4-air-val">${Math.round(decision.airChasePct)}%</span>
              </div>
              <input id="s4-air" type="range" min="0" max="40" step="1" value="${Math.round(decision.airChasePct)}" />
              <p class="lever-help">Immediate surge protection above Ocean Base at steep freight &amp; GLEC CO₂e cost (${c.co2Tonnes.toFixed(1)} t total${instantAirUnits > 0 ? `, incl. ${formatUnits(instantAirUnits)} shock air u` : ''}${safNote}).</p>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <h2 class="card-title">${iconSvg('shield', 17)} Operations Pushback Responses</h2>
              <p class="card-subtitle">Choose baseline schedule stability or a tactical capacity posture before customer tier allocation.</p>
            </div>
            <span class="badge badge-neutral">Before mitigation: ${formatPct(preMitPeak, 0)}</span>
          </div>

          ${c.pushbackReasons?.length
            ? `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin-bottom:9px"><span style="font-size:0.8rem;font-weight:650;color:var(--ink-secondary)">Unmitigated risks:</span>${c.pushbackReasons.map((r) => `<span class="badge badge-warn" style="white-space:normal">${escapeHtml(rewriteHubs(r))}</span>`).join('')}</div>`
            : ''}

          ${buildOpsBaselineBarHtml(dctx, decision.opsResponseId, 'data-ops-opt')}

          <div class="ops-cards-grid">
            ${c.pushbackOptions.map((opt) => {
              const isSel = opt.id === decision.opsResponseId;
              const isAlert = (redCount > 0 || c.pushbackSeverity === 'red') && !isSel;
              const heading = opt.practitionerLabel || opt.label;
              return `
                <button type="button" class="ops-card ${isSel ? 'is-selected' : ''} ${isAlert ? 'is-alert' : ''}" data-ops-opt="${escapeHtml(opt.id)}" aria-pressed="${isSel}">
                  <div class="lever-top">
                    <strong style="font-size:0.84rem">${escapeHtml(heading)}</strong>
                    ${isSel ? '<span class="badge badge-good">Active</span>' : ''}
                  </div>
                  <p style="font-size:0.8rem;color:var(--ink-secondary);line-height:1.38">${escapeHtml(opt.summary)}</p>
                  <div class="ops-impacts">${buildOpsImpactChips(opt, { includeTrust: true })}</div>
                </button>`;
            }).join('')}
          </div>
        </div>
      </div>

      <div class="card v10-regime-card" aria-label="Inventory policy maturity and demand regime">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('layers', 17)} Inventory Policy &amp; Demand Regime</h2>
            <p class="card-subtitle">Compare Lost Sales vs. B2B Backorder carry physics, policy maturity tiers (L1–L3), and economic service-level targets (Vandeput 2020).</p>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            ${backlogCarry > 0 ? `<span class="badge badge-warn">Active Backlog Carry: ${formatUnits(backlogCarry)} u</span>` : ''}
            ${econ ? `<span class="badge badge-cobalt v10-econ-badge">${escapeHtml(econ.formulaLabel)} = ${formatPct(econ.recommendedTargetPct, 1)}</span>` : ''}
          </div>
        </div>

        <div class="v10-regime-grid">
          <div class="v10-regime-block">
            <span class="v10-seg-label">Demand Regime (Unmet-Order Carry)</span>
            <div class="v10-seg-group v10-seg-wrap" role="group" aria-label="Demand regime">
              ${regimePills}
            </div>
            ${ojd
              ? `<p class="v10-regime-note"><strong>Order-Jump Physics:</strong> ${escapeHtml(ojd.explanation)} (Lost Sales <strong>+${formatUnits(ojd.lostSalesNextOrder - ojd.baseDemand)}</strong> carry vs Backorder <strong>+${formatUnits(ojd.orderJumpDelta)} u</strong> carry.)</p>`
              : ''}
          </div>

          <div class="v10-regime-block">
            <span class="v10-seg-label">Inventory Policy Maturity</span>
            <div class="v10-seg-group v10-seg-wrap" role="group" aria-label="Inventory policy maturity">
              ${maturityPills}
            </div>
            ${econ
              ? `<div class="v10-econ-summary">
                  <span class="badge badge-neutral">Backorder α* = <strong>${formatPct(econ.alphaBackorderPct, 1)}</strong></span>
                  <span class="badge badge-neutral">Newsvendor CR* = <strong>${formatPct(econ.newsvendorCriticalRatioPct, 1)}</strong></span>
                  <span class="badge badge-good">Target = <strong>${formatPct(econ.recommendedTargetPct, 1)}</strong></span>
                </div>`
              : ''}
          </div>
        </div>

        ${driverChips ? `<div class="v10-driver-row" aria-label="Six economic service-level drivers">${driverChips}</div>` : ''}

        <details class="ibp-research-drawer" style="margin-top:8px">
          <summary>${iconSvg('info', 14)} Research Backing: ${escapeHtml(simNote.shortTitle)} (${escapeHtml(simNote.citation)})</summary>
          <p>${escapeHtml(simNote.summary)} <strong>Practice:</strong> ${escapeHtml(simNote.implication)}</p>
        </details>
      </div>
    </div>
  `;

  renderSupplyGraph(host.querySelector('#s4-supply-graph'), c.graph, {
    compact: false,
    selectedNodeId,
    onNodeSelect,
    domainId: ctx.game?.domainId,
    labelPack: lp,
    hubLabels: { north_hub: hub0, central_hub: hub1 },
    resolvedFillPct: preview.projectedMetrics?.serviceLevelPct,
  });
  renderConstraintShadowChart(host.querySelector('#s4-shadow-chart'), mc);

  const bindRange = (selId, valId, key, formatFn) => {
    const input = host.querySelector(selId);
    const lbl = host.querySelector(valId);
    input.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      lbl.textContent = formatFn(v);
      ctx.onDraftDecision?.({ [key]: v });
    });
    input.addEventListener('change', (e) => { onDecisionChange({ [key]: Number(e.target.value) }); });
  };

  bindRange('#s4-hub-shift', '#s4-hub-shift-val', 'hubShiftPct', (v) => `${v > 0 ? '+' : ''}${Math.round(v)}%`);
  bindRange('#s4-pull-fwd', '#s4-pull-fwd-val', 'pullForwardPct', (v) => `${Math.round(v)}%`);
  bindRange('#s4-air', '#s4-air-val', 'airChasePct', (v) => `${Math.round(v)}%`);

  const offloadInput = host.querySelector('#s4-proactive-offload');
  if (offloadInput) {
    const offloadLbl = host.querySelector('#s4-proactive-offload-val');
    offloadInput.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      if (offloadLbl) offloadLbl.textContent = `${Math.round(v)}%`;
      ctx.onDraftDecision?.({ proactiveOffloadPct: v });
    });
    offloadInput.addEventListener('change', (e) => {
      onDecisionChange({ proactiveOffloadPct: Number(e.target.value) });
    });
  }

  host.querySelectorAll('[data-ops-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const picked = btn.dataset.opsOpt || null;
      onDecisionChange({ opsResponseId: decision.opsResponseId === picked ? null : picked });
    });
  });
  host.querySelectorAll('[data-s4-regime]').forEach((btn) => {
    btn.addEventListener('click', () => onDecisionChange({ demandRegime: btn.dataset.s4Regime }));
  });
  host.querySelectorAll('[data-s4-maturity]').forEach((btn) => {
    btn.addEventListener('click', () => onDecisionChange({ policyMaturity: btn.dataset.s4Maturity }));
  });
}
