/**
 * ChainCraft — Boardroom End-of-Year Review & Score Card Studio
 */

import { iconSvg } from './icons.mjs';
import {
  fmtEurM,
  fmtSignedEurK,
  fmtPct,
  fmtSignedPct,
  fmtCo2,
  fmtSignedCo2,
  escapeHtml,
} from './format.mjs';
import { renderScoreCard, downloadScoreCardPng } from './scorecard.mjs';

export function renderBoardroomReview(container, gameState, { cardTheme, onThemeChange, onReplay, onSwitchScenario }) {
  const r = gameState.review;
  const h = r.human;
  const b = r.bot;
  const d = r.deltas;

  container.innerHTML = `
    <div class="section-header">
      <div class="section-title-group">
        <h1 class="page-title">Boardroom End-of-Year Review</h1>
        <p class="page-lead">${escapeHtml(r.scenarioName)} · Seed ${r.seed} · Full 12-month performance benchmarked directly against the Shadow OR Optimizer Bot.</p>
      </div>
      <div class="preset-row">
        <button type="button" class="btn" id="rev-replay">${iconSvg('reset', 15)} Replay Scenario</button>
        <button type="button" class="btn btn-primary" id="rev-switch">${iconSvg('play', 15)} New Scenario</button>
      </div>
    </div>

    <div class="review-grid">
      <div class="game-stack">
        <div class="card" style="display:flex;align-items:center;gap:18px;flex-wrap:wrap">
          <div class="grade-orb" id="rev-grade" aria-label="Grade ${escapeHtml(r.grade)}">${escapeHtml(r.grade)}</div>
          <div style="flex:1 1 220px;min-width:0">
            <h2 class="page-title" style="font-size:1.35rem" id="rev-archetype">${escapeHtml(r.archetype.name)}</h2>
            <p class="page-lead" style="margin-top:4px">${escapeHtml(r.archetype.tagline)}</p>
          </div>
          <div style="text-align:right">
            <div style="font-size:0.76rem;color:var(--ink-muted);font-weight:600">BALANCED SCORE</div>
            <div class="kpi-value">${h.balancedScore.toFixed(1)} <span style="font-size:0.9rem;color:var(--ink-muted);font-weight:600">/ ${b.balancedScore.toFixed(1)} OR</span></div>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h2 class="card-title">${iconSvg('trophy', 17)} You vs. Shadow OR Optimizer</h2>
            <span class="badge ${d.balancedScore >= 0 ? 'badge-good' : 'badge-cobalt'}">${d.balancedScore >= 0 ? `+${d.balancedScore.toFixed(1)} pts ahead` : `${d.balancedScore.toFixed(1)} pts vs OR`}</span>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr><th>Metric</th><th>Your Plan</th><th>OR Bot</th><th>Delta</th></tr>
              </thead>
              <tbody>
                <tr><td>Annual EBT</td><td>${fmtEurM(h.ebtEur, 2)}</td><td>${fmtEurM(b.ebtEur, 2)}</td><td>${fmtSignedEurK(d.ebtEur)}</td></tr>
                <tr><td>EBT Margin</td><td>${fmtPct(h.ebtMarginPct)}</td><td>${fmtPct(b.ebtMarginPct)}</td><td>${fmtSignedPct(d.ebtMarginPct)}</td></tr>
                <tr><td>Peak Working Capital</td><td>${fmtEurM(h.peakWorkingCapitalEur, 2)}</td><td>${fmtEurM(b.peakWorkingCapitalEur, 2)}</td><td>${fmtSignedEurK(d.peakWorkingCapitalEur)}</td></tr>
                <tr><td>Service Level</td><td>${fmtPct(h.serviceLevelPct)}</td><td>${fmtPct(b.serviceLevelPct)}</td><td>${fmtSignedPct(d.serviceLevelPct)}</td></tr>
                <tr><td>Freight CO₂e</td><td>${fmtCo2(h.co2Tonnes)}</td><td>${fmtCo2(b.co2Tonnes)}</td><td>${fmtSignedCo2(d.co2Tonnes)}</td></tr>
                <tr><td>Balanced Score</td><td>${h.balancedScore.toFixed(1)}</td><td>${b.balancedScore.toFixed(1)}</td><td>${d.balancedScore >= 0 ? '+' : ''}${d.balancedScore.toFixed(1)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h2 class="card-title" style="margin-bottom:10px">${iconSvg('check', 17)} Top 2 Coaching Takeaways</h2>
          <div style="display:flex;flex-direction:column;gap:10px">
            ${r.coaching.map((note) => `<div class="card-subtle" style="font-size:0.88rem;line-height:1.5">${escapeHtml(note)}</div>`).join('')}
          </div>
        </div>
      </div>

      <aside class="card" style="display:flex;flex-direction:column;gap:12px">
        <div class="card-head" style="margin-bottom:0">
          <h2 class="card-title">Shareable Score Card</h2>
          <div class="preset-row" role="group" aria-label="Score card theme">
            <button type="button" class="pill-btn ${cardTheme === 'light' ? 'is-active' : ''}" data-card-theme="light">Light</button>
            <button type="button" class="pill-btn ${cardTheme === 'dark' ? 'is-active' : ''}" data-card-theme="dark">Dark</button>
          </div>
        </div>
        <canvas id="scorecard-canvas" class="scorecard-canvas" width="1200" height="675" aria-label="1200 by 675 LinkedIn score card preview"></canvas>
        <p class="card-subtitle">Generated locally at native 1200×675 resolution (PNG) with zero uploads.</p>
        <button type="button" class="btn btn-primary" id="rev-download">${iconSvg('download', 16)} Download LinkedIn Card PNG</button>
      </aside>
    </div>
  `;

  const canvas = container.querySelector('#scorecard-canvas');
  renderScoreCard(canvas, r, cardTheme);

  container.querySelector('#rev-download').addEventListener('click', () => {
    downloadScoreCardPng(canvas, r.scenarioName);
  });
  container.querySelector('#rev-replay').addEventListener('click', onReplay);
  container.querySelector('#rev-switch').addEventListener('click', onSwitchScenario);
  container.querySelectorAll('[data-card-theme]').forEach((btn) => {
    btn.addEventListener('click', () => onThemeChange(btn.dataset.cardTheme));
  });
}
