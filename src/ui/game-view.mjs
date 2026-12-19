/**
 * ChainCraft — Playable 12-Month Season Challenge HUD
 */

import { MONTHS, sumPipelineUnits } from '../engine/model.mjs';
import { SCENARIOS } from '../engine/shocks.mjs';
import { MARKDOWN_MODES, createGame, stepTurn, getActiveShock, summarizeActor } from '../engine/game.mjs';
import { iconSvg } from './icons.mjs';
import { fmtEurM, fmtPct, fmtCo2, fmtUnits, escapeHtml } from './format.mjs';
import { renderBoardroomReview } from './game-review.mjs';

export function createGameView(rootEl) {
  const ui = {
    started: false,
    scenarioId: SCENARIOS[0].id,
    seed: SCENARIOS[0].defaultSeed,
    game: null,
    oceanOrderPct: 100,
    airChasePct: 5,
    markdownMode: 'hold',
    shockOptionId: null,
    cardTheme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
  };

  function startRun(scenarioId = ui.scenarioId, seed = ui.seed) {
    ui.scenarioId = scenarioId;
    ui.seed = Number.isFinite(Number(seed)) ? Math.round(Number(seed)) : SCENARIOS[0].defaultSeed;
    ui.game = createGame(ui.scenarioId, ui.seed);
    ui.started = true;
    ui.oceanOrderPct = 100;
    ui.airChasePct = 5;
    ui.markdownMode = 'hold';
    const sh = getActiveShock(ui.game);
    ui.shockOptionId = sh ? sh.options[0].id : null;
    render();
  }

  function renderSetup() {
    rootEl.innerHTML = `
      <div class="section-header">
        <div class="section-title-group">
          <h1 class="page-title">12-Month Season Challenge</h1>
          <p class="page-lead">Steer monthly ocean orders, emergency air freight, and markdown pricing through live supply chain shocks while racing a Shadow OR Optimizer Bot on the exact same seeded demand.</p>
        </div>
      </div>

      <div class="game-setup-grid" id="gm-scenarios">
        ${SCENARIOS.map((sc) => `
          <button type="button" class="scenario-card ${ui.scenarioId === sc.id ? 'is-selected' : ''}" data-scenario="${sc.id}">
            <div class="lever-top">
              <strong style="font-size:0.96rem">${escapeHtml(sc.name)}</strong>
              <span class="badge ${sc.difficulty === 'Expert' ? 'badge-risk' : sc.difficulty === 'Hard' ? 'badge-warn' : 'badge-good'}">${escapeHtml(sc.difficulty)}</span>
            </div>
            <p style="font-size:0.82rem;color:var(--ink-secondary);line-height:1.45">${escapeHtml(sc.subtitle)}</p>
            <div style="font-size:0.75rem;color:var(--ink-muted);margin-top:4px" class="tabular">
              ${sc.baseLeadTimeDays}d lead · ${sc.baseVolatility}% MAPE · €${sc.baseCarbonPriceEur}/t CO₂e
            </div>
          </button>`).join('')}
      </div>

      <div class="card" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <label for="gm-seed" style="font-size:0.88rem;font-weight:600">Season Seed</label>
          <input id="gm-seed" type="number" min="1" max="99999" value="${ui.seed}" class="tabular" style="width:110px;min-height:44px;padding:0 12px;border-radius:var(--radius-sm);border:1px solid var(--border-strong);background:var(--surface)" />
          <button type="button" class="btn" id="gm-random-seed">Shuffle Seed</button>
        </div>
        <button type="button" class="btn btn-primary" id="gm-start">${iconSvg('play', 16)} Start 12-Month Season</button>
      </div>
    `;

    rootEl.querySelectorAll('[data-scenario]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sc = SCENARIOS.find((s) => s.id === btn.dataset.scenario);
        if (!sc) return;
        ui.scenarioId = sc.id;
        ui.seed = sc.defaultSeed;
        renderSetup();
      });
    });

    rootEl.querySelector('#gm-seed').addEventListener('change', (e) => {
      ui.seed = Math.max(1, Math.round(Number(e.target.value) || 2026));
    });
    rootEl.querySelector('#gm-random-seed').addEventListener('click', () => {
      ui.seed = Math.floor(1000 + Math.random() * 8999);
      rootEl.querySelector('#gm-seed').value = String(ui.seed);
    });
    rootEl.querySelector('#gm-start').addEventListener('click', () => startRun(ui.scenarioId, ui.seed));
  }

  function renderHud() {
    const g = ui.game;
    const m = g.monthIndex;
    const monthName = MONTHS[m];
    const shock = getActiveShock(g);
    const activeOpt = shock ? (shock.options.find((o) => o.id === ui.shockOptionId) || shock.options[0]) : null;
    const minOcean = activeOpt?.effects?.minOceanOrderPct || 60;
    if (ui.oceanOrderPct < minOcean) ui.oceanOrderPct = minOcean;

    const hSum = summarizeActor(g.human);
    const bSum = summarizeActor(g.bot);
    const forecastNow = g.forecast[m];
    const etaMonths = Math.max(1, Math.round(g.human.leadTimeDays / 30));
    const etaLabel = m + etaMonths < 12 ? MONTHS[m + etaMonths] : 'Next yr';
    const nextArrival = Math.round(g.human.pipeline[m] || 0);
    const totalPipe = Math.round(sumPipelineUnits(g.human.pipeline, m - 1));

    const monthPips = MONTHS.map((label, idx) => {
      const isShock = Boolean(g.scenario.shocksByMonth?.[idx]);
      const cls = idx < m ? 'is-done' : idx === m ? 'is-current' : '';
      return `<div class="month-pip ${cls} ${isShock ? 'is-shock' : ''}" title="${label}${isShock ? ' — Shock event' : ''}">${label}</div>`;
    }).join('');

    const pipeSlots = [0, 1, 2].map((offset) => {
      const target = m + offset;
      const qty = Math.round(g.human.pipeline[target] || 0);
      const label = target < 12 ? MONTHS[target] : `M+${offset}`;
      return `<div class="pipe-node"><div style="font-size:0.72rem;color:var(--ink-muted)">${label}</div><strong style="font-size:0.86rem">${Math.round(qty / 1000)}k</strong></div>`;
    }).join('');

    rootEl.innerHTML = `
      <div class="section-header">
        <div class="section-title-group">
          <h1 class="page-title">${escapeHtml(g.scenario.name)} — ${monthName} (Turn ${m + 1} of 12)</h1>
          <p class="page-lead">Seed ${g.seed} · Lead time ${Math.round(g.human.leadTimeDays)}d · Carbon €${Math.round(g.human.carbonPriceEur)}/tCO₂e · Forecast this month: ${fmtUnits(forecastNow)} units.</p>
        </div>
        <button type="button" class="btn" id="gm-quit">${iconSvg('reset', 15)} Change Scenario</button>
      </div>

      <div class="month-track" aria-label="12 month progress">${monthPips}</div>

      ${shock ? `
        <div class="shock-banner ${shock.severity === 'risk' ? 'is-risk' : ''}" role="region" aria-label="Active supply chain shock">
          <div class="lever-top" style="flex-wrap:wrap;gap:8px">
            <strong style="font-size:1rem;display:inline-flex;align-items:center;gap:7px">${iconSvg('alert', 18)} ${escapeHtml(shock.title)}</strong>
            <span class="badge ${shock.severity === 'risk' ? 'badge-risk' : 'badge-warn'}">${escapeHtml(shock.badge)}</span>
          </div>
          <p style="font-size:0.86rem;line-height:1.45">${escapeHtml(shock.summary)}</p>
          <div class="shock-options">
            ${shock.options.map((opt) => `
              <button type="button" class="shock-option ${opt.id === activeOpt.id ? 'is-selected' : ''}" data-shock-opt="${opt.id}">
                <strong style="font-size:0.84rem">${escapeHtml(opt.label)}</strong>
                <span style="font-size:0.76rem;color:var(--ink-secondary)">${escapeHtml(opt.detail)}</span>
              </button>`).join('')}
          </div>
        </div>` : ''}

      <div class="game-hud-grid">
        <div class="card game-stack">
          <div class="card-head" style="margin-bottom:0">
            <h2 class="card-title">${iconSvg('sliders', 17)} ${monthName} Decisions</h2>
            <span class="badge badge-neutral">Ocean ETA: ${etaLabel}</span>
          </div>

          <div class="lever-item">
            <div class="lever-top">
              <label class="lever-label" for="gm-ocean">Ocean Replenishment Order</label>
              <span class="lever-val tabular" id="gm-ocean-val">${ui.oceanOrderPct}% (${fmtUnits(forecastNow * ui.oceanOrderPct / 100)} u)</span>
            </div>
            <input id="gm-ocean" type="range" min="${minOcean}" max="150" step="10" value="${ui.oceanOrderPct}" />
            <p class="lever-help">Arrives in ${etaLabel} at €0.85/u ocean freight.${minOcean > 60 ? ` MOQ floor locked at ${minOcean}%.` : ''}</p>
          </div>

          <div class="lever-item">
            <div class="lever-top">
              <label class="lever-label" for="gm-air">Air-Chase Expedite Share</label>
              <span class="lever-val tabular" id="gm-air-val">${ui.airChasePct}% (${fmtUnits(forecastNow * ui.airChasePct / 100)} u)</span>
            </div>
            <input id="gm-air" type="range" min="0" max="40" step="5" value="${ui.airChasePct}" />
            <p class="lever-help">Arrives immediately in ${monthName} at €${g.human.airRateEur.toFixed(2)}/u (~20× ocean CO₂e).</p>
          </div>

          <div class="lever-item">
            <span class="lever-label">Commercial Price / Markdown Action</span>
            <div class="seg-group" role="group" aria-label="Markdown mode">
              ${Object.values(MARKDOWN_MODES).map((md) => `
                <button type="button" class="seg-btn ${ui.markdownMode === md.id ? 'is-active' : ''}" data-md="${md.id}">${escapeHtml(md.label)}</button>`).join('')}
            </div>
            <p class="lever-help">Discounts lift monthly demand and trim leftover Q4 stock before liquidation.</p>
          </div>

          <div class="card-subtle">
            <div class="lever-top" style="margin-bottom:8px">
              <strong style="font-size:0.82rem;display:inline-flex;align-items:center;gap:6px">${iconSvg('ship', 15)} Ocean Pipeline &amp; On-Hand Flow</strong>
              <span class="tabular" style="font-size:0.78rem;color:var(--ink-secondary)">On-hand ${fmtUnits(g.human.onHand)} · Pipe ${fmtUnits(totalPipe)}</span>
            </div>
            <div class="pipeline-strip">
              <div class="pipe-node" style="border-color:var(--primary);background:var(--primary-soft)"><div style="font-size:0.72rem;color:var(--primary-ink)">Stock</div><strong style="font-size:0.86rem">${Math.round(g.human.onHand / 1000)}k</strong></div>
              <div class="pipe-node"><div style="font-size:0.72rem;color:var(--ink-muted)">Arriving</div><strong style="font-size:0.86rem">${Math.round(nextArrival / 1000)}k</strong></div>
              ${pipeSlots}
            </div>
          </div>

          <button type="button" class="btn btn-primary" id="gm-commit" style="min-height:48px;font-size:0.95rem">
            Commit ${monthName} Plan ${iconSvg('arrowRight', 17)}
          </button>
        </div>

        <div class="game-stack">
          <div class="card">
            <div class="card-head">
              <h2 class="card-title">Live Scoreboard</h2>
              <span class="badge badge-cobalt">You vs. OR Bot</span>
            </div>
            <div class="table-scroll">
              <table class="data-table">
                <thead><tr><th>KPI</th><th>You</th><th>OR Bot</th></tr></thead>
                <tbody>
                  <tr><td>Cumulative EBT</td><td>${fmtEurM(hSum.ebtEur, 2)}</td><td>${fmtEurM(bSum.ebtEur, 2)}</td></tr>
                  <tr><td>Cash Balance</td><td>${fmtEurM(hSum.cashEur, 2)}</td><td>${fmtEurM(bSum.cashEur, 2)}</td></tr>
                  <tr><td>Peak Working Cap.</td><td>${fmtEurM(hSum.peakWorkingCapitalEur, 2)}</td><td>${fmtEurM(bSum.peakWorkingCapitalEur, 2)}</td></tr>
                  <tr><td>Fill Rate</td><td>${fmtPct(hSum.serviceLevelPct)}</td><td>${fmtPct(bSum.serviceLevelPct)}</td></tr>
                  <tr><td>Freight CO₂e</td><td>${fmtCo2(hSum.co2Tonnes)}</td><td>${fmtCo2(bSum.co2Tonnes)}</td></tr>
                  <tr><td><strong>Balanced Score</strong></td><td><strong>${hSum.balancedScore.toFixed(1)}</strong></td><td><strong>${bSum.balancedScore.toFixed(1)}</strong></td></tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="card">
            <div class="card-head">
              <h2 class="card-title">Monthly Ledger</h2>
              <span class="card-subtitle">${g.human.log.length} completed</span>
            </div>
            ${g.human.log.length === 0
              ? '<p class="card-subtitle">Commit January to log demand, sales, stockouts, and emissions.</p>'
              : `<div class="table-scroll"><table class="data-table">
                  <thead><tr><th>Mo</th><th>Dmd</th><th>Sold</th><th>EBT</th><th>CO₂</th></tr></thead>
                  <tbody>
                    ${[...g.human.log].reverse().map((r) => `
                      <tr>
                        <td>${r.month}${r.shockId ? ' *' : ''}</td>
                        <td>${Math.round(r.demand / 1000)}k</td>
                        <td>${Math.round(r.sales / 1000)}k</td>
                        <td>${fmtEurM(r.ebtEur, 2)}</td>
                        <td>${r.co2Tonnes.toFixed(0)}t</td>
                      </tr>`).join('')}
                  </tbody>
                </table></div>`}
          </div>
        </div>
      </div>
    `;

    rootEl.querySelector('#gm-quit').addEventListener('click', () => { ui.started = false; ui.game = null; render(); });
    rootEl.querySelector('#gm-ocean').addEventListener('input', (e) => {
      ui.oceanOrderPct = Number(e.target.value);
      rootEl.querySelector('#gm-ocean-val').textContent = `${ui.oceanOrderPct}% (${fmtUnits(forecastNow * ui.oceanOrderPct / 100)} u)`;
    });
    rootEl.querySelector('#gm-air').addEventListener('input', (e) => {
      ui.airChasePct = Number(e.target.value);
      rootEl.querySelector('#gm-air-val').textContent = `${ui.airChasePct}% (${fmtUnits(forecastNow * ui.airChasePct / 100)} u)`;
    });
    rootEl.querySelectorAll('[data-md]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.markdownMode = btn.dataset.md;
        rootEl.querySelectorAll('[data-md]').forEach((b) => b.classList.toggle('is-active', b === btn));
      });
    });
    rootEl.querySelectorAll('[data-shock-opt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.shockOptionId = btn.dataset.shockOpt;
        renderHud();
      });
    });
    rootEl.querySelector('#gm-commit').addEventListener('click', () => {
      ui.game = stepTurn(ui.game, {
        oceanOrderPct: ui.oceanOrderPct,
        airChasePct: ui.airChasePct,
        markdownMode: ui.markdownMode,
        shockOptionId: activeOpt?.id,
      });
      const nextShock = getActiveShock(ui.game);
      ui.shockOptionId = nextShock ? nextShock.options[0].id : null;
      render();
    });
  }

  function render() {
    if (!ui.started || !ui.game) {
      renderSetup();
      return;
    }
    if (ui.game.finished) {
      renderBoardroomReview(rootEl, ui.game, {
        cardTheme: ui.cardTheme,
        onThemeChange: (next) => { ui.cardTheme = next; render(); },
        onReplay: () => startRun(ui.scenarioId, ui.seed),
        onSwitchScenario: () => { ui.started = false; ui.game = null; render(); },
      });
      return;
    }
    renderHud();
  }

  render();

  return {
    syncTheme: (theme) => {
      if (ui.game?.finished) {
        ui.cardTheme = theme === 'dark' ? 'dark' : 'light';
        render();
      }
    },
  };
}
