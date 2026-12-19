/**
 * ChainCraft — Deep IBP Workbench Stages 4 & 5 (Reconciliation & MBR Sign-Off)
 * Stage 4: Zero-Plug PVM Financial Bridge, 4 C-Suite Debate Personas & 3 Pre-S&OP Packages
 * Stage 5: MBR Sign-Off, Vintage Sailing FVA, DEC-XX Closed-Loop Log & Advance Month
 */

import { MONTH_NAMES } from '../engine/catalog.mjs';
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

function renderStage4Reconcile(container, ctx) {
  const { preview, adoptedPackageId, onAdoptPackage, onPrevStage, onNextStage } = ctx;
  const { debate, bridge } = preview;

  container.innerHTML = `
    <div class="game-stack">
      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('scale', 17)} Stage 4 · Zero-Plug PVM Financial Bridge</h2>
            <p class="card-subtitle">Gap-to-budget EBT reconciliation across price, volume, mix, freight, holding, carbon, and late-churn fees.</p>
          </div>
          <span class="badge badge-neutral">Plan EBT: ${formatCompactEur(bridge.planEbtEur, 2)} · Budget: ${formatCompactEur(bridge.budgetEbtEur, 2)}</span>
        </div>
        <div id="s4-pvm-bridge"></div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('users', 17)} Executive C-Suite Debate</h2>
            <p class="card-subtitle">Live cross-functional stance scoring against your active monthly plan.</p>
          </div>
        </div>
        <div class="persona-grid">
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
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('layers', 17)} Pareto-Ranked Pre-S&amp;OP Decision Packages</h2>
            <p class="card-subtitle">Adopt a coordinated policy bundle in one click to rebalance consensus, supply, and financials.</p>
          </div>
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
                <p style="font-size:0.78rem;color:var(--ink-secondary);line-height:1.4">${escapeHtml(pkg.tagline)}</p>
                <div class="package-metrics">
                  <div>EBT: <strong>${formatCompactEur(pkg.projectedEbtEur, 2)}</strong></div>
                  <div>Fill: <strong>${formatPct(pkg.projectedFillPct, 1)}</strong></div>
                  <div>Hub Peak: <strong>${formatPct(pkg.projectedHubPeakPct, 0)}</strong></div>
                  <div>CO₂e: <strong>${formatTons(pkg.projectedCo2Tonnes, 1)}</strong></div>
                </div>
                <div class="package-foot">
                  <button type="button" class="btn${btnCls}" style="width:100%" data-adopt-pkg="${escapeHtml(pkg.id)}" aria-pressed="${isAdopted}" aria-label="${isAdopted ? `${pkg.name} adopted` : `Adopt ${pkg.name} package`}, projected score ${pkg.projectedScore.toFixed(1)}">
                    ${iconSvg('check', 15)} ${isAdopted ? `Adopted · Score ${pkg.projectedScore.toFixed(1)}` : `Adopt Package (Score ${pkg.projectedScore.toFixed(1)})`}
                  </button>
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>

      <div class="card-subtle" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px">
        <button type="button" class="btn" id="s4-prev">← Stage 3: Supply &amp; Ops</button>
        <button type="button" class="btn btn-primary" id="s4-next">Stage 5: MBR Sign-Off ${iconSvg('chevronRight', 16)}</button>
      </div>
    </div>
  `;

  renderPvmBridgeChart(container.querySelector('#s4-pvm-bridge'), bridge);

  container.querySelectorAll('[data-adopt-pkg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pkg = debate.packages.find((p) => p.id === btn.dataset.adoptPkg);
      if (pkg) onAdoptPackage(pkg);
    });
  });
  container.querySelector('#s4-prev').addEventListener('click', onPrevStage);
  container.querySelector('#s4-next').addEventListener('click', onNextStage);
}

function renderStage5Signoff(container, ctx) {
  const { game, preview, onPrevStage, onCommitMonth } = ctx;
  const pm = preview.projectedMetrics;
  const c = preview.constraints;
  const cons = preview.consensus;
  const vintageSummary = summarizeVintageMetrics(game.human.vintage);
  const decLog = game.human.decisionLog || [];
  const nextLabel = game.monthIndex === 11
    ? 'Sign Off & Open Boardroom Review'
    : `Sign Off & Advance to ${MONTH_NAMES[game.monthIndex + 1]}`;

  container.innerHTML = `
    <div class="game-stack">
      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('check', 17)} Stage 5 · Management Business Review (MBR) Sign-Off</h2>
            <p class="card-subtitle">Final executive plan snapshot for <strong>${escapeHtml(preview.monthLabel)}</strong> before locking frozen commitments against actual demand.</p>
          </div>
          <span class="badge badge-cobalt">DEC-${String(game.monthIndex + 1).padStart(2, '0')} Pending</span>
        </div>

        <div class="review-kpis">
          <div class="kpi-card">
            <div class="kpi-label">Projected EBT <span>vs budget</span></div>
            <div class="kpi-value">${formatCompactEur(pm.ebtEur, 2)}</div>
            <div class="kpi-foot"><span class="badge ${preview.bridge.gapToBudgetEur >= 0 ? 'badge-good' : 'badge-warn'}">${formatSignedEur(preview.bridge.gapToBudgetEur)}</span><span>Residual ${formatResidualEur(preview.bridge.residualEur)}</span></div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Consensus Volume <span>${escapeHtml(preview.selectedModel.shortName)}</span></div>
            <div class="kpi-value">${formatUnits(cons.totalConsensusUnits)}</div>
            <div class="kpi-foot"><span>Trust ${Math.round(cons.nextTrust)}/100</span><span>Auto-debias ${preview.decisionSummary.autoDebias ? 'ON' : 'OFF'}</span></div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Fill Rate &amp; Hub Peak <span>Ops check</span></div>
            <div class="kpi-value">${formatPct(pm.serviceLevelPct, 1)}</div>
            <div class="kpi-foot"><span class="badge ${c.peakHubUtilPct >= 100 ? 'badge-risk' : c.peakHubUtilPct >= 90 ? 'badge-warn' : 'badge-good'}">Hub ${formatPct(c.peakHubUtilPct, 0)}</span><span>Churn ${formatEur(c.lateChurnTaxEur ?? c.frozenChurnTaxEur)}</span></div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Freight Emissions <span>GLEC</span></div>
            <div class="kpi-value">${formatTons(pm.co2Tonnes, 1)}</div>
            <div class="kpi-foot"><span>Air ${preview.decisionSummary.airChasePct}%</span><span>Score ${pm.balancedScore.toFixed(1)}</span></div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('trending', 17)} Vintage Sailing FVA vs. Late-Churn</h2>
            <p class="card-subtitle">Tracks realized consensus value-add net of Lag-1/Lag-2 frozen-window revision penalties.</p>
          </div>
          <span class="badge badge-neutral">Gross ${formatSignedEur(vintageSummary.grossFvaEur)} · Net ${formatSignedEur(vintageSummary.netFvaEur)}</span>
        </div>
        <div id="s5-vintage-chart"></div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2 class="card-title">${iconSvg('layers', 17)} Closed-Loop Decision Log (DEC-01..12)</h2>
          <span class="card-subtitle">${decLog.length} committed</span>
        </div>
        ${decLog.length === 0
          ? '<p class="card-subtitle">No prior decisions committed yet. Sign off January to begin closed-loop post-mortem tracking.</p>'
          : `<div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr><th>ID</th><th>Month</th><th>Model</th><th>Plan EBT</th><th>Realized EBT</th><th>Delta</th><th>Status</th><th style="text-align:left">Note</th></tr>
                </thead>
                <tbody>
                  ${[...decLog].reverse().map((d) => `
                    <tr>
                      <td><strong>${escapeHtml(d.id)}</strong></td>
                      <td>${escapeHtml(d.month)}</td>
                      <td>${escapeHtml(d.modelId)}</td>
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

      <div class="card-subtle" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px">
        <button type="button" class="btn" id="s5-prev">← Stage 4: PVM &amp; Debate</button>
        <button type="button" class="btn btn-primary btn-lg" id="s5-commit">${escapeHtml(nextLabel)} ${iconSvg('arrowRight', 17)}</button>
      </div>
    </div>
  `;

  renderVintageFvaChart(container.querySelector('#s5-vintage-chart'), vintageSummary);
  container.querySelector('#s5-prev').addEventListener('click', onPrevStage);
  container.querySelector('#s5-commit').addEventListener('click', onCommitMonth);
}

/**
 * Render Stage 4 (Zero-Plug PVM Bridge & Executive Debate) or Stage 5 (MBR Sign-Off).
 */
export function renderReconcileStage(container, ctx) {
  if (ctx.stage === 5) renderStage5Signoff(container, ctx);
  else renderStage4Reconcile(container, ctx);
}
