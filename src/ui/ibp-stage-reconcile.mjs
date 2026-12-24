/**
 * ChainCraft — Deep IBP Workbench Stage 6 (Zero-Plug PVM Bridge, C-Suite Debate & MBR Sign-Off)
 * Unified Executive Reconciliation: Zero-Plug PVM Waterfall, 4-Persona C-Suite Debate,
 * 3 Pareto-Ranked Pre-S&OP Packages, 2×2 MBR Sign-Off KPIs, Vintage FVA & Closed-Loop DEC Log.
 */

import { MONTH_NAMES } from '../engine/catalog.mjs';
import { MODEL_CATALOG } from '../engine/forecast-models.mjs';
import { summarizeVintageMetrics } from '../engine/vintage-fva.mjs';
import { iconSvg } from './icons.mjs';
import {
  escapeHtml,
  formatCompactEur,
  formatEur,
  formatPct,
  formatResidualEur,
  formatSignedEur,
  formatTons,
  formatUnits,
} from './format.mjs';
import { renderPvmBridgeChart } from './pvm-bridge-chart.mjs';
import { renderVintageFvaChart } from './charts.mjs';
import { buildStageContextBannerHtml, resolveDecisionContext } from './ibp-horizon-ticker.mjs';
import { buildFashionMarginIllusionHtml } from './fashion-panels.mjs';

const STANCE_BADGE = {
  approve: { cls: 'badge-good', cardCls: 'is-approve', label: 'Approve' },
  caution: { cls: 'badge-warn', cardCls: 'is-caution', label: 'Caution' },
  block: { cls: 'badge-risk', cardCls: 'is-block', label: 'Pushback' },
};

const STATUS_BADGE = {
  ON_TARGET: 'badge-good',
  DEMAND_SURPRISE: 'badge-warn',
  EXECUTION_SLIP: 'badge-risk',
  COST_DRIFT: 'badge-cobalt',
};

function humanizeModelId(modelId) {
  return MODEL_CATALOG?.[modelId]?.shortName || MODEL_CATALOG?.[modelId]?.name || 'Ensemble';
}

function resolveTopBottleneckInfo(mc) {
  const rows = mc?.constraints || [];
  const topObj = (typeof mc?.topBottleneck === 'object' && mc.topBottleneck)
    ? mc.topBottleneck
    : rows.find((r) => r.id === mc?.topBottleneck || r.shortLabel === mc?.topBottleneck)
      || [...rows].sort((a, b) => (b.utilPct || 0) - (a.utilPct || 0))[0]
      || null;
  if (!topObj) return { cls: 'badge-good', text: 'All 5 Slack' };
  if (topObj.status === 'red' || topObj.isBinding || topObj.utilPct >= 100) {
    return { cls: 'badge-risk', text: `${topObj.shortLabel || topObj.label} (${formatPct(topObj.utilPct, 0)})` };
  }
  if (topObj.status === 'amber' || topObj.utilPct >= 90) {
    return { cls: 'badge-warn', text: `${topObj.shortLabel || topObj.label} (${formatPct(topObj.utilPct, 0)})` };
  }
  return { cls: 'badge-good', text: 'All 5 Slack' };
}

/**
 * Render Stage 6: Zero-Plug PVM Bridge, C-Suite Debate & MBR Sign-Off.
 */
export function renderReconcileStage(host, ctx) {
  const {
    game, preview, adoptedPackageId,
    onAdoptPackage, onCommitMonth,
  } = ctx;
  const dctx = ctx.dctx || resolveDecisionContext(game, preview, ctx.decision);
  const { debate, bridge, projectedMetrics: pm, constraints: c } = preview;
  const pf = preview.portfolio || {};
  const mc = preview.multiConstraints || {};
  const ca = preview.customerAllocation || {};
  const caTotals = ca.totals || {};
  const isFashion = game.domainId === 'fashion_house';
  const mName = (game.monthNames || MONTH_NAMES)[game.monthIndex] || preview.monthLabel || 'Month';
  const decCode = `DEC-${String(game.monthIndex + 1).padStart(2, '0')}`;

  const activeSkus = pf.activeSkuCount ?? (isFashion ? 100_000 : 1200);
  const tailCut = Math.round(pf.tailCutPct ?? ctx.decision?.tailCutPct ?? 0);
  const topBtl = resolveTopBottleneckInfo(mc);
  const slaPenEur = Math.round(
    caTotals.slaChargebackEur ?? caTotals.slaPenaltyEur ?? caTotals.totalSlaPenaltyEur
      ?? (ca.tiers || []).reduce((sum, t) => sum + (t.slaPenaltyEur || 0), 0),
  );
  const policyAdvEur = caTotals.policyAdvantageEur ?? ca.policyAdvantageEur ?? 0;
  const netPocketPerUnit = (pm.unitsSold || c.constrainedSupplyUnits) > 0 && Number.isFinite(caTotals.netPocketContributionEur)
    ? caTotals.netPocketContributionEur / Math.max(1, caTotals.allocatedUnits || c.constrainedSupplyUnits || 1)
    : null;
  const lateChurnEur = c.lateChurnTaxEur ?? c.frozenChurnTaxEur ?? 0;
  const hasFcf = Number.isFinite(pm.freeCashFlowEur);
  const hasWcDelta = Number.isFinite(pm.wcDeltaEur);
  const wcDeltaVal = hasWcDelta ? pm.wcDeltaEur : 0;
  const fcfVal = hasFcf ? pm.freeCashFlowEur : null;
  const projTrust = preview.consensus.projectedTrust ?? preview.consensus.nextTrust ?? 72;
  const projTrustDelta = Number(preview.consensus.projectedTrustDelta ?? preview.consensus.trustDelta ?? 0);
  const projTrustDeltaTxt = `${projTrustDelta >= 0 ? '+' : ''}${Math.abs(projTrustDelta - Math.round(projTrustDelta)) < 0.05 ? Math.round(projTrustDelta) : projTrustDelta.toFixed(1)}`;

  const vintageSummary = summarizeVintageMetrics(game.human.vintage, game.domainId || 'consumer_goods');
  const decLog = game.human.decisionLog || [];
  const hasPriorMonths = game.monthIndex >= 1 || decLog.length > 0;
  const s6Lens = ctx.stage6KpiLens === 'value' ? 'value' : 'units';
  const s6Score = s6Lens === 'value' ? vintageSummary.realizedValueScorePct : vintageSummary.realizedUnitScorePct;
  const s6Mae = s6Lens === 'value' ? vintageSummary.realizedValueMaePct : vintageSummary.realizedUnitMaePct;
  const s6Bias = s6Lens === 'value' ? vintageSummary.realizedValueBiasPct : vintageSummary.realizedUnitBiasPct;
  const hasProb = vintageSummary.probabilisticMonths > 0 && vintageSummary.p10p90CoveragePct != null;
  const hasPinball = vintageSummary.probabilisticMonths > 0 && vintageSummary.pinballLossPct != null;
  const covCls = hasProb
    ? (Math.abs(vintageSummary.p10p90CoveragePct - 80) <= 10 ? 'badge-good' : Math.abs(vintageSummary.p10p90CoveragePct - 80) <= 20 ? 'badge-warn' : 'badge-risk')
    : 'badge-neutral';
  const s6BiasTxt = Number.isFinite(Number(s6Bias))
    ? `${Number(s6Bias) > 0 ? '+' : ''}${Number(s6Bias).toFixed(1)}%`
    : '—';
  const turnLocked = Boolean(ctx.turnLocked);
  const commitLabel = turnLocked ? '✓ Locked In — Waiting for Peers...' : `Sign Off & Commit ${mName}`;

  host.innerHTML = `
    <div class="game-stack">
      ${buildStageContextBannerHtml(6, dctx)}
      ${isFashion ? buildFashionMarginIllusionHtml(preview, ctx.labelPack) : ''}
      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('scale', 17)} Stage 6 · Zero-Plug PVM Bridge, C-Suite Debate &amp; MBR Sign-Off</h2>
            <p class="card-subtitle">Exact EBT waterfall reconciliation against <strong>${escapeHtml(mName)}</strong> budget across price, volume, mix, portfolio &amp; CTS/SLA, freight, holding, carbon, and late-churn fees.</p>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            <span class="badge badge-neutral">Plan: ${formatCompactEur(bridge.planEbtEur, 2)} · Budget: ${formatCompactEur(bridge.budgetEbtEur, 2)}</span>
            ${hasFcf ? `<span class="badge ${fcfVal >= 0 ? 'badge-cobalt' : 'badge-warn'} tabular">FCF: ${formatCompactEur(fcfVal, 2)} (ΔWC: ${formatSignedEur(wcDeltaVal)})</span>` : ''}
            <span class="badge ${Math.abs(bridge.residualEur) < 0.005 ? 'badge-good' : 'badge-risk'}">Residual: ${formatResidualEur(bridge.residualEur)}</span>
          </div>
        </div>
        <div id="s6-pvm-bridge"></div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('users', 17)} Executive C-Suite Debate &amp; Pre-S&amp;OP Decision Packages</h2>
            <p class="card-subtitle">Cross-functional alignment across CFO, CSCO, CCO, and CSO — or adopt a Pareto-ranked policy bundle in one click.</p>
          </div>
        </div>

        <div class="persona-grid" style="margin-bottom:14px">
          ${debate.personas.map((p) => {
            const st = STANCE_BADGE[p.stance] || STANCE_BADGE.caution;
            return `
              <div class="persona-card ${st.cardCls}">
                <div class="persona-head">
                  <span class="persona-role">${iconSvg(p.iconKey || 'users', 15)} ${escapeHtml(p.role)}</span>
                  <span class="badge ${st.cls}">${st.label}</span>
                </div>
                <div class="persona-headline">${escapeHtml(p.headline)}</div>
                <p class="persona-concern">${escapeHtml(p.concern)}</p>
                <div class="persona-score">Alignment ${Math.round(p.score)} / 100 · ${escapeHtml(p.title)}</div>
              </div>`;
          }).join('')}
        </div>

        <div class="package-grid">
          ${debate.packages.map((pkg) => {
            const isRec = pkg.id === debate.recommendedPackageId;
            const isAdopted = pkg.id === adoptedPackageId;
            const btnCls = isAdopted ? ' btn-cobalt is-adopted' : isRec ? ' btn-primary' : '';
            return `
              <div class="package-card ${isRec ? 'is-recommended' : ''} ${isAdopted ? 'is-adopted' : ''}">
                <div class="lever-top">
                  <strong style="font-size:0.92rem">${escapeHtml(pkg.name)}</strong>
                  <div style="display:flex;gap:5px;flex-wrap:wrap">
                    ${isAdopted ? '<span class="badge badge-good">Adopted</span>' : ''}
                    <span class="badge ${isRec ? 'badge-cobalt' : 'badge-neutral'}">${escapeHtml(pkg.badge)}</span>
                  </div>
                </div>
                <p style="font-size:0.8rem;color:var(--ink-secondary);line-height:1.4">${escapeHtml(pkg.tagline)}</p>
                <div class="package-metrics">
                  <div>EBT: <strong>${formatCompactEur(pkg.projectedEbtEur, 2)}</strong></div>
                  <div>Fill: <strong>${formatPct(pkg.projectedFillPct, 1)}</strong></div>
                  <div>Hub Peak: <strong>${formatPct(pkg.projectedHubPeakPct, 0)}</strong></div>
                  <div>CO₂e: <strong>${formatTons(pkg.projectedCo2Tonnes, 1)}</strong></div>
                </div>
                <div class="package-foot">
                  <button type="button" class="btn${btnCls}" style="width:100%" data-adopt-pkg="${escapeHtml(pkg.id)}" aria-pressed="${isAdopted}" aria-label="${isAdopted ? `${pkg.name} adopted` : `Adopt ${pkg.name} package`}, projected score ${pkg.projectedScore.toFixed(1)}"${turnLocked ? ' disabled' : ''}>
                    ${iconSvg('check', 15)} ${isAdopted ? `Adopted · Score ${pkg.projectedScore.toFixed(1)}` : `Adopt Package (Score ${pkg.projectedScore.toFixed(1)})`}
                  </button>
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('check', 17)} Management Business Review (MBR) Sign-Off Snapshot</h2>
            <p class="card-subtitle">Final executive commitment check for <strong>${escapeHtml(mName)}</strong> before locking frozen supply orders against market demand.</p>
          </div>
          <span class="badge badge-cobalt">${escapeHtml(decCode)} Pending</span>
        </div>

        <div class="review-kpis">
          <div class="kpi-card">
            <div class="kpi-label">Plan EBT <span>vs budget</span></div>
            <div class="kpi-value">${formatCompactEur(pm.ebtEur, 2)}</div>
            <div class="kpi-foot"><span class="badge ${bridge.gapToBudgetEur >= 0 ? 'badge-good' : 'badge-warn'}">${formatSignedEur(bridge.gapToBudgetEur)}</span><span>Score ${pm.balancedScore.toFixed(1)}</span></div>
            ${hasFcf ? `<div class="kpi-foot tabular" style="margin-top:2px;font-size:0.74rem;color:var(--ink-secondary)"><span>FCF <strong>${formatCompactEur(fcfVal, 2)}</strong></span><span>ΔWC ${formatSignedEur(wcDeltaVal)}</span></div>` : ''}
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Active SKUs &amp; Top Bottleneck <span>${tailCut}% cut</span></div>
            <div class="kpi-value">${formatUnits(activeSkus)} SKUs</div>
            <div class="kpi-foot"><span class="badge ${topBtl.cls}">${escapeHtml(topBtl.text)}</span><span>Hub ${formatPct(c.peakHubUtilPct, 0)}</span></div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Customer SLA &amp; Pocket Margin <span>OTIF</span></div>
            <div class="kpi-value">${formatPct(pm.serviceLevelPct, 1)} Fill</div>
            <div class="kpi-foot">
              <span class="badge ${slaPenEur > 0 ? 'badge-risk' : 'badge-good'}">SLA <span style="white-space:nowrap">${slaPenEur > 0 ? `-€${formatUnits(slaPenEur)}` : '€0'}</span></span>
              <span>${netPocketPerUnit !== null ? `Pocket €${netPocketPerUnit.toFixed(2)}/u` : `CTS Adv ${formatSignedEur(policyAdvEur)}`}</span>
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Canonical Late-Churn Tax <span>GLEC ${formatTons(pm.co2Tonnes, 1)}</span></div>
            <div class="kpi-value">${formatEur(lateChurnEur)}</div>
            <div class="kpi-foot"><span>${formatUnits(c.frozenChurnUnits)} u frozen revision</span><span>Trust ${Math.round(projTrust)}/100 (${projTrustDeltaTxt})</span></div>
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-top:12px;padding-top:10px;border-top:1px solid var(--border)">
          <span style="font-size:0.82rem;color:var(--ink-secondary)">Projected End Cover: <strong>${escapeHtml(dctx?.situation?.coverBadge || `${Number(dctx?.situation?.projectedEndWosWeeks ?? 0).toFixed(1)}w WOS`)}</strong> · Bridge Residual: <strong>${formatResidualEur(bridge.residualEur)}</strong></span>
          <button type="button" class="btn btn-primary btn-lg" id="s6-commit"${turnLocked ? ' disabled' : ''}>${escapeHtml(commitLabel)}${turnLocked ? '' : ` ${iconSvg('arrowRight', 17)}`}</button>
        </div>
      </div>

      ${hasPriorMonths
        ? `<div class="card">
            <div class="card-head">
              <div>
                <h2 class="card-title">${iconSvg('trending', 17)} Vintage Sailing FVA vs. Late-Churn</h2>
                <p class="card-subtitle">Realized consensus value-add net of Lag-1/Lag-2 frozen-window revision penalties across committed cycles.</p>
              </div>
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px">
                <div class="v10-seg-group" role="group" aria-label="Realized accuracy KPI lens">
                  <button type="button" class="v10-seg-btn ${s6Lens === 'units' ? 'is-active' : ''}" data-s6-lens="units" aria-pressed="${s6Lens === 'units'}">Units</button>
                  <button type="button" class="v10-seg-btn ${s6Lens === 'value' ? 'is-active' : ''}" data-s6-lens="value" aria-pressed="${s6Lens === 'value'}">Value €</button>
                </div>
                <span class="badge badge-neutral">Gross ${formatSignedEur(vintageSummary.grossFvaEur)} · Net ${formatSignedEur(vintageSummary.netFvaEur)}</span>
              </div>
            </div>
            <div class="v10-s6-quality-strip" aria-label="Realized forecast quality metrics">
              <div class="v10-s6-stat">
                <span>${s6Lens === 'value' ? 'Value € Score%' : 'Unit Score%'}</span>
                <strong class="tabular">${formatPct(s6Score, 1)}</strong>
                <small>MAE% + |Bias%|</small>
              </div>
              <div class="v10-s6-stat">
                <span>${s6Lens === 'value' ? 'Value € MAE%' : 'Unit MAE%'}</span>
                <strong class="tabular">${formatPct(s6Mae, 1)}</strong>
              </div>
              <div class="v10-s6-stat">
                <span>${s6Lens === 'value' ? 'Value € Bias%' : 'Unit Bias%'}</span>
                <strong class="tabular">${escapeHtml(s6BiasTxt)}</strong>
              </div>
              <div class="v10-s6-stat">
                <span>P10–P90 Coverage</span>
                <strong class="tabular"><span class="badge ${covCls}">${hasProb ? formatPct(vintageSummary.p10p90CoveragePct, 1) : 'Pending'}</span></strong>
                <small>${hasProb ? 'vs 80% target' : 'Needs probabilistic cycles'}</small>
              </div>
              <div class="v10-s6-stat">
                <span>Pinball Loss %</span>
                <strong class="tabular">${hasPinball ? formatPct(vintageSummary.pinballLossPct, 2) : 'Pending'}</strong>
                ${hasPinball ? `<small>${vintageSummary.probabilisticMonths} mo tracked</small>` : ''}
              </div>
              ${vintageSummary.valueSignFlipDetected ? `<span class="badge badge-warn v10-wrap-badge">${iconSvg('alert', 13)} Value Sign-Flip Detected</span>` : ''}
            </div>
            <div id="s6-vintage-chart"></div>
          </div>`
        : ''}

      <div class="card">
        <div class="card-head">
          <h2 class="card-title">${iconSvg('layers', 17)} Closed-Loop Decision Log (DEC-01..12)</h2>
          <span class="card-subtitle">${decLog.length} committed</span>
        </div>
        ${decLog.length === 0
          ? `<p class="card-subtitle">No prior months committed yet. Sign off ${escapeHtml(mName)} (${escapeHtml(decCode)}) to start closed-loop post-mortem &amp; Vintage FVA tracking.</p>`
          : `<div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr><th>ID</th><th>Month</th><th>Model</th><th>Plan EBT</th><th>Realized</th><th>Delta</th><th>Status</th><th style="text-align:left">Note</th></tr>
                </thead>
                <tbody>
                  ${[...decLog].reverse().map((d) => `
                    <tr>
                      <td><strong>${escapeHtml(d.id)}</strong></td>
                      <td>${escapeHtml(d.month)}</td>
                      <td>${escapeHtml(humanizeModelId(d.modelId))}</td>
                      <td>${formatCompactEur(d.projectedEbtEur, 2)}</td>
                      <td>${formatCompactEur(d.realizedEbtEur, 2)}</td>
                      <td>${formatSignedEur(d.deltaEbtEur)}</td>
                      <td><span class="badge ${STATUS_BADGE[d.status] || 'badge-neutral'}">${escapeHtml(d.status.replace('_', ' '))}</span></td>
                      <td style="white-space:normal;min-width:190px;text-align:left;color:var(--ink-secondary)">${escapeHtml(d.note)}</td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>`}
      </div>
    </div>
  `;

  renderPvmBridgeChart(host.querySelector('#s6-pvm-bridge'), bridge);
  if (hasPriorMonths) {
    renderVintageFvaChart(host.querySelector('#s6-vintage-chart'), vintageSummary);
  }

  host.querySelectorAll('[data-adopt-pkg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pkg = debate.packages.find((p) => p.id === btn.dataset.adoptPkg);
      if (pkg) onAdoptPackage(pkg);
    });
  });
  host.querySelectorAll('[data-s6-lens]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.onStage6LensChange?.(btn.dataset.s6Lens));
  });
  host.querySelector('#s6-commit').addEventListener('click', onCommitMonth);
}
