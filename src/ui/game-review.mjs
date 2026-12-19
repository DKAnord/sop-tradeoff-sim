/**
 * ChainCraft — Boardroom End-of-Year Review & 1200×675 Score Card Studio
 */

import { iconSvg } from './icons.mjs';
import {
  escapeHtml,
  formatCompactEur,
  formatEur,
  formatPct,
  formatSignedEur,
  formatSignedPct,
  formatSignedPp,
  formatSignedTons,
  formatTons,
} from './format.mjs';
import { renderVintageFvaChart } from './charts.mjs';
import { renderScoreCardCanvas, downloadScoreCardPng } from './scorecard.mjs';

const STATUS_BADGE = {
  ON_TARGET: 'badge-good',
  DEMAND_SURPRISE: 'badge-warn',
  EXECUTION_SLIP: 'badge-risk',
  COST_DRIFT: 'badge-cobalt',
};

const FAM_STATUS = {
  value_add: { cls: 'badge-good', label: 'Value Add' },
  value_destroy: { cls: 'badge-risk', label: 'Value Destroy' },
  neutral: { cls: 'badge-neutral', label: 'Neutral' },
};

function gradeClass(rank) {
  if (rank === 'S+' || rank === 'S' || rank === 'A') return '';
  if (rank === 'B' || rank === 'C') return 'is-warn';
  return 'is-risk';
}

/**
 * Render complete Boardroom End-of-Year Review after Month 12 sign-off.
 */
export function renderBoardroomReview(container, gameState, { cardTheme, onThemeChange, onReplay, onSwitchScenario }) {
  const r = gameState.review;
  const p = r.player;
  const b = r.bot;
  const d = r.deltas;
  const vs = r.vintageSummary;
  const cons = r.conservation;

  container.innerHTML = `
    <div class="section-header">
      <div class="section-title-group">
        <h1 class="page-title">Boardroom End-of-Year Review</h1>
        <p class="page-lead">${escapeHtml(r.scenarioName)} · Seed ${r.seed} · Closed-loop 12-month IBP review benchmarked directly against the Shadow OR Optimizer Bot.</p>
      </div>
      <div class="preset-row">
        <button type="button" class="btn" id="rev-replay">${iconSvg('reset', 15)} Replay Scenario</button>
        <button type="button" class="btn btn-primary" id="rev-switch">${iconSvg('play', 15)} Next Scenario</button>
      </div>
    </div>

    <div class="review-grid">
      <div class="ibp-stage-grid">
        <div class="card" style="display:flex;align-items:center;gap:18px;flex-wrap:wrap">
          <div class="grade-orb ${gradeClass(r.rank)}" id="rev-grade" aria-label="Rank ${escapeHtml(r.rank)}">${escapeHtml(r.rank)}</div>
          <div style="flex:1 1 220px;min-width:0">
            <h2 class="page-title" style="font-size:1.32rem" id="rev-archetype">${escapeHtml(r.archetype)}</h2>
            <p class="page-lead" style="margin-top:4px">${escapeHtml(r.archetypeTagline)}</p>
          </div>
          <div style="text-align:right">
            <div style="font-size:0.72rem;color:var(--ink-muted);font-weight:700;letter-spacing:0.04em">BALANCED SCORE</div>
            <div class="kpi-value">${p.balancedScore.toFixed(1)} <span style="font-size:0.86rem;color:var(--ink-muted);font-weight:600">/ ${b.balancedScore.toFixed(1)} OR</span></div>
            <div class="card-subtitle">${escapeHtml(r.rankLabel)} · Balance Δ ${cons.residual < 1e-4 ? '0.00' : cons.residual.toFixed(2)} u</div>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h2 class="card-title">${iconSvg('trophy', 17)} You vs. Shadow OR Optimizer Bot</h2>
            <span class="badge ${d.balancedScore >= 0 ? 'badge-good' : 'badge-cobalt'}">${d.balancedScore >= 0 ? `+${d.balancedScore.toFixed(1)} pts ahead` : `${d.balancedScore.toFixed(1)} pts vs OR`}</span>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr><th>Metric</th><th>Your Plan</th><th>OR Bot</th><th>Delta</th></tr>
              </thead>
              <tbody>
                <tr><td>Annual EBT</td><td><strong>${formatCompactEur(p.ebtEur, 2)}</strong></td><td>${formatCompactEur(b.ebtEur, 2)}</td><td>${formatSignedEur(d.ebtEur)}</td></tr>
                <tr><td>EBT Margin</td><td>${formatPct(p.ebtMarginPct, 1)}</td><td>${formatPct(b.ebtMarginPct, 1)}</td><td>${formatSignedPct(d.ebtMarginPct, 1)}</td></tr>
                <tr><td>Peak Working Capital</td><td>${formatCompactEur(p.peakWorkingCapitalEur, 2)}</td><td>${formatCompactEur(b.peakWorkingCapitalEur, 2)}</td><td>${formatSignedEur(d.peakWorkingCapitalEur)}</td></tr>
                <tr><td>Service Level (Fill)</td><td>${formatPct(p.serviceLevelPct, 1)}</td><td>${formatPct(b.serviceLevelPct, 1)}</td><td>${formatSignedPct(d.serviceLevelPct, 1)}</td></tr>
                <tr><td>Freight CO₂e</td><td>${formatTons(p.co2Tonnes, 0)}</td><td>${formatTons(b.co2Tonnes, 0)}</td><td>${formatSignedTons(d.co2Tonnes)}</td></tr>
                <tr><td>Net Vintage FVA</td><td>${formatSignedEur(p.netFvaEur)} (${formatSignedPp(p.netFvaPp)})</td><td>${formatSignedEur(b.netFvaEur)} (${formatSignedPp(b.netFvaPp)})</td><td>${formatSignedEur(d.netFvaEur)}</td></tr>
                <tr><td>Org Alignment (Trust)</td><td>${Math.round(p.orgAlignment)} / 100</td><td>${Math.round(b.orgAlignment)} / 100</td><td>${d.orgAlignment >= 0 ? '+' : ''}${Math.round(d.orgAlignment)}</td></tr>
                <tr><td><strong>Balanced Score</strong></td><td><strong>${p.balancedScore.toFixed(1)}</strong></td><td><strong>${b.balancedScore.toFixed(1)}</strong></td><td><strong>${d.balancedScore >= 0 ? '+' : ''}${d.balancedScore.toFixed(1)}</strong></td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h2 class="card-title">${iconSvg('trending', 17)} Vintage Sailing FVA vs. Late-Churn &amp; Family Accountability</h2>
            <span class="badge badge-neutral">On-target decisions: ${formatPct(r.realizedPct, 0)}</span>
          </div>
          <div id="rev-vintage-chart"></div>
          <div class="table-scroll" style="margin-top:12px">
            <table class="data-table">
              <thead>
                <tr><th>Product Family</th><th>Stat WAPE</th><th>Sales WAPE</th><th>Consensus WAPE</th><th>Bias</th><th>FVA</th><th>Churn Tax</th><th>Status</th></tr>
              </thead>
              <tbody>
                ${vs.familyAccountability.map((f) => {
                  const fs = FAM_STATUS[f.status] || FAM_STATUS.neutral;
                  return `
                    <tr>
                      <td><strong>${escapeHtml(f.familyName)}</strong></td>
                      <td>${formatPct(f.statWapePct, 1)}</td>
                      <td>${formatPct(f.salesWapePct, 1)}</td>
                      <td>${formatPct(f.consensusWapePct, 1)}</td>
                      <td>${formatSignedPct(f.biasPct, 1)}</td>
                      <td>${formatSignedPp(f.fvaPp)}</td>
                      <td>${formatEur(f.churnTaxEur)}</td>
                      <td><span class="badge ${fs.cls}">${fs.label}</span></td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h2 class="card-title" style="margin-bottom:10px">${iconSvg('check', 17)} Top 3 Executive Coaching Insights</h2>
          <div style="display:flex;flex-direction:column;gap:9px">
            ${(r.insights || []).slice(0, 3).map((note, idx) => `
              <div class="insight-card"><strong>${idx + 1}.</strong> ${escapeHtml(note)}</div>`).join('')}
          </div>
        </div>
      </div>

      <aside class="card" style="display:flex;flex-direction:column;gap:12px">
        <div class="card-head" style="margin-bottom:0">
          <h2 class="card-title">LinkedIn Score Card Studio</h2>
          <div class="preset-row" role="group" aria-label="Score card theme">
            <button type="button" class="pill-btn ${cardTheme === 'light' ? 'is-active' : ''}" data-card-theme="light">Light</button>
            <button type="button" class="pill-btn ${cardTheme === 'dark' ? 'is-active' : ''}" data-card-theme="dark">Dark</button>
          </div>
        </div>
        <canvas id="scorecard-canvas" class="scorecard-canvas" width="1200" height="675" aria-label="1200 by 675 LinkedIn score card preview"></canvas>
        <p class="card-subtitle">Rendered locally at native 1200×675 PNG resolution — zero uploads, zero external fonts.</p>
        <button type="button" class="btn btn-primary" id="rev-download">${iconSvg('download', 16)} Download LinkedIn Card PNG</button>
      </aside>
    </div>

    <div class="card">
      <div class="card-head">
        <h2 class="card-title">${iconSvg('layers', 17)} Closed-Loop Decision Post-Mortem (DEC-01..12)</h2>
        <span class="badge badge-neutral">${r.decisionLog.length} logged cycles</span>
      </div>
      <div class="table-scroll">
        <table class="data-table" id="rev-dec-table">
          <thead>
            <tr><th>ID</th><th>Mo</th><th>Model</th><th>Sales Wt</th><th>Debias</th><th>Plan EBT</th><th>Actual EBT</th><th>Δ EBT</th><th>Fill</th><th>Status</th><th>Outcome Note</th></tr>
          </thead>
          <tbody>
            ${r.decisionLog.map((row) => `
              <tr>
                <td><strong>${escapeHtml(row.id)}</strong></td>
                <td>${escapeHtml(row.month)}</td>
                <td>${escapeHtml(row.modelId)}</td>
                <td>${Math.round(row.salesWeightPct)}%</td>
                <td>${row.autoDebias ? 'On' : 'Off'}</td>
                <td>${formatCompactEur(row.projectedEbtEur, 2)}</td>
                <td>${formatCompactEur(row.realizedEbtEur, 2)}</td>
                <td>${formatSignedEur(row.deltaEbtEur)}</td>
                <td>${formatPct(row.realizedFillPct, 1)}</td>
                <td><span class="badge ${STATUS_BADGE[row.status] || 'badge-neutral'}">${escapeHtml(row.status.replace('_', ' '))}</span></td>
                <td style="white-space:normal;min-width:200px;text-align:left;color:var(--ink-secondary)">${escapeHtml(row.note)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  renderVintageFvaChart(container.querySelector('#rev-vintage-chart'), vs);

  const canvas = container.querySelector('#scorecard-canvas');
  renderScoreCardCanvas(canvas, r, { theme: cardTheme });

  container.querySelector('#rev-download').addEventListener('click', () => {
    downloadScoreCardPng(canvas, r.scenarioName);
  });
  container.querySelector('#rev-replay').addEventListener('click', onReplay);
  container.querySelector('#rev-switch').addEventListener('click', onSwitchScenario);
  container.querySelectorAll('[data-card-theme]').forEach((btn) => {
    btn.addEventListener('click', () => onThemeChange(btn.dataset.cardTheme));
  });
}
