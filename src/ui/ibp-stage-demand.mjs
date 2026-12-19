/**
 * ChainCraft — Deep IBP Workbench Stages 1 & 2 (Demand Planning)
 * Stage 1: Statistical Model Fit Arena (5 real models + P10–P90 fan chart)
 * Stage 2: Sales Input vs. Stat Baseline Consensus, Evidence Audit & Auto-Debias
 */

import { iconSvg } from './icons.mjs';
import {
  escapeHtml,
  formatCompactUnits,
  formatPct,
  formatSignedPct,
  formatSignedPp,
  formatUnits,
} from './format.mjs';
import { renderForecastFanChart } from './charts.mjs';

const EVIDENCE_META = {
  strong: { cls: 'is-strong', badge: 'badge-good', label: 'Strong Evidence', desc: 'Backed by locked bookings, ad ROAS, or confirmed buyer orders.' },
  mixed: { cls: 'is-mixed', badge: 'badge-warn', label: 'Mixed Evidence', desc: 'Partial early signals; treat uplift cautiously without full confirmation.' },
  weak: { cls: 'is-weak', badge: 'badge-risk', label: 'Weak Evidence', desc: 'Speculative judgment or historical bias with limited sell-through proof.' },
};

function renderStage1Arena(container, ctx) {
  const { preview, decision, onSelectModel, onNextStage } = ctx;
  const arena = preview.arena;
  const sel = preview.selectedModel;

  container.innerHTML = `
    <div class="ibp-stage-grid">
      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('cpu', 17)} Stage 1 · Statistical Model Fit Arena</h2>
            <p class="card-subtitle">Expanding 1-step holdout backtest across 3 product families. Click any row to set your statistical baseline.</p>
          </div>
          <span class="badge badge-cobalt">Recommended: ${escapeHtml(arena.models.find((m) => m.id === arena.recommendedModelId)?.shortName || 'Ensemble')}</span>
        </div>

        <div class="table-scroll">
          <table class="data-table" id="s1-model-table">
            <thead>
              <tr>
                <th>Model</th>
                <th>WAPE</th>
                <th>Bias</th>
                <th>FVA vs Naive</th>
                <th>P50 Forecast</th>
                <th>P10–P90 Band</th>
              </tr>
            </thead>
            <tbody>
              ${arena.models.map((m) => {
                const isSel = m.id === sel.id;
                const isRec = m.id === arena.recommendedModelId;
                const fvaCls = m.fvaVsNaivePp > 0.05 ? 'badge-good' : m.fvaVsNaivePp < -0.05 ? 'badge-risk' : 'badge-neutral';
                return `
                  <tr class="is-selectable ${isSel ? 'is-selected' : ''}" data-model-id="${escapeHtml(m.id)}" tabindex="0" role="button" aria-pressed="${isSel}">
                    <td>
                      <div style="display:flex;align-items:center;gap:6px">
                        <strong>${escapeHtml(m.name)}</strong>
                        ${isRec ? '<span class="badge badge-cobalt">Best</span>' : ''}
                      </div>
                      <div style="font-size:0.72rem;color:var(--ink-muted);white-space:normal;max-width:290px">${escapeHtml(m.description)}</div>
                    </td>
                    <td><strong>${formatPct(m.wapePct, 2)}</strong></td>
                    <td>${formatSignedPct(m.biasPct, 1)}</td>
                    <td><span class="badge ${fvaCls}">${formatSignedPp(m.fvaVsNaivePp)}</span></td>
                    <td><strong>${formatUnits(m.totalUnits)}</strong></td>
                    <td>${formatCompactUnits(m.p10Total)} – ${formatCompactUnits(m.p90Total)}</td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('trending', 17)} P10–P50–P90 Confidence Fan</h2>
            <p class="card-subtitle">Active baseline: <strong>${escapeHtml(sel.name)}</strong> (${formatUnits(sel.totalUnits)} u this month) vs. raw Sales input (${formatUnits(preview.salesInputs.totalSalesUnits)} u).</p>
          </div>
          <span class="badge badge-neutral">Family split: ${formatCompactUnits(sel.forecastByFamily.core)} / ${formatCompactUnits(sel.forecastByFamily.seasonal)} / ${formatCompactUnits(sel.forecastByFamily.hero)}</span>
        </div>
        <div id="s1-fan-chart"></div>
      </div>

      <div class="card-subtle" style="grid-column:1 / -1;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px">
        <span style="font-size:0.84rem;color:var(--ink-secondary)">Baseline selected: <strong>${escapeHtml(sel.name)}</strong> · WAPE ${formatPct(sel.wapePct, 2)} · Model ID <code>${escapeHtml(decision.modelId)}</code></span>
        <button type="button" class="btn btn-primary" id="s1-next">Stage 2: Demand Consensus ${iconSvg('chevronRight', 16)}</button>
      </div>
    </div>
  `;

  renderForecastFanChart(container.querySelector('#s1-fan-chart'), {
    bandByMonth: sel.bandByMonth,
    selectedModelName: sel.shortName || sel.name,
    salesTotal: preview.salesInputs.totalSalesUnits,
  });

  container.querySelectorAll('[data-model-id]').forEach((row) => {
    const pick = () => onSelectModel(row.dataset.modelId);
    row.addEventListener('click', pick);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        pick();
      }
    });
  });

  container.querySelector('#s1-next').addEventListener('click', onNextStage);
}

function renderStage2Consensus(container, ctx) {
  const {
    preview, decision, onSalesWeightChange, onFamilyWeightChange,
    onToggleAutoDebias, onAuditProposal, onPrevStage, onNextStage,
  } = ctx;
  const cons = preview.consensus;
  const proposals = preview.salesInputs.proposals;
  const auditedSet = new Set(decision.auditedIds || []);
  const trustPct = Math.round(cons.nextTrust ?? 72);
  const biasAbs = Math.abs(cons.biasWarningPct || 0);
  const biasBadge = biasAbs >= 7 ? 'badge-risk' : biasAbs >= 3.5 ? 'badge-warn' : 'badge-good';

  container.innerHTML = `
    <div class="game-stack">
      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('users', 17)} Stage 2 · Sales Input vs. Stat Baseline Consensus</h2>
            <p class="card-subtitle">Audit commercial proposals to reveal evidence quality, enable Auto-Debias governance, or tune weights per product family.</p>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            <span class="badge ${biasBadge}" id="s2-bias-pill">Bias: ${formatSignedPct(cons.biasWarningPct, 1)}</span>
            <span class="badge badge-cobalt" id="s2-trust-pill">Trust: ${trustPct}/100 (${cons.trustDelta >= 0 ? '+' : ''}${Math.round(cons.trustDelta)})</span>
          </div>
        </div>

        <div class="ibp-split" style="margin-bottom:14px">
          <div class="card-subtle">
            <div class="lever-item">
              <div class="lever-top">
                <label class="lever-label" for="s2-global-weight">Default Stat ↔ Sales Weight</label>
                <span class="lever-val tabular" id="s2-global-val">${Math.round(decision.salesWeightPct)}% Sales</span>
              </div>
              <input id="s2-global-weight" type="range" min="0" max="100" step="5" value="${Math.round(decision.salesWeightPct)}" />
              <p class="lever-help">0% = pure statistical baseline · 100% = full Sales proposal weight (before family overrides).</p>
            </div>
            <label class="toggle-row" for="s2-autodebias" style="margin-top:10px">
              <input id="s2-autodebias" type="checkbox" ${decision.autoDebias ? 'checked' : ''} />
              <span class="toggle-copy">
                <strong>Auto-Debias Governance</strong>
                <span>Clips chronic stakeholder optimism/sandbagging while keeping strong evidence intact.</span>
              </span>
            </label>
          </div>

          <div class="card-subtle" style="display:flex;flex-direction:column;gap:10px">
            <div class="lever-top">
              <strong style="font-size:0.86rem">Consensus Plan Summary</strong>
              <span class="badge badge-neutral">${formatUnits(cons.totalConsensusUnits)} u total</span>
            </div>
            <div class="meter-row">
              <div class="meter-head"><span>Commercial Trust</span><span class="tabular">${trustPct} / 100</span></div>
              <div class="meter-track"><div class="meter-fill ${trustPct < 55 ? 'is-red' : trustPct < 70 ? 'is-amber' : ''}" style="width:${Math.max(4, Math.min(100, trustPct))}%"></div></div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;font-size:0.76rem">
              <span class="badge badge-good">Touchless: ${cons.touchlessFamilies.length ? escapeHtml(cons.touchlessFamilies.join(', ')) : 'none'}</span>
              <span class="badge badge-warn">Exception: ${cons.exceptionFamilies.length ? escapeHtml(cons.exceptionFamilies.join(', ')) : 'none'}</span>
              <span class="badge badge-neutral">Eff. Sales share: ${formatPct(cons.effectiveSalesSharePct, 0)}</span>
            </div>
            <p class="lever-help">${escapeHtml(cons.fvaRiskNote || '')}</p>
          </div>
        </div>

        <div class="proposal-grid">
          ${proposals.map((p) => {
            const isAudited = auditedSet.has(p.stakeholderId);
            const ev = EVIDENCE_META[p.evidenceQuality] || EVIDENCE_META.mixed;
            const famWeight = decision.familyWeights?.[p.familyId] ?? decision.salesWeightPct;
            const consUnits = cons.consensusByFamily?.[p.familyId] ?? p.statUnits;
            return `
              <div class="proposal-card ${isAudited ? 'is-audited' : ''}">
                <div class="proposal-head">
                  <div>
                    <strong style="font-size:0.9rem">${escapeHtml(p.stakeholderName)}</strong>
                    <div class="card-subtitle">${escapeHtml(p.familyName)}</div>
                  </div>
                  <span class="badge ${p.deltaPct > 8 ? 'badge-warn' : p.deltaPct < -4 ? 'badge-cobalt' : 'badge-neutral'}">${formatSignedPct(p.deltaPct, 1)}</span>
                </div>
                <div class="proposal-metrics">
                  <div>Stat: <strong>${formatUnits(p.statUnits)}</strong></div>
                  <div>Sales: <strong>${formatUnits(p.salesUnits)}</strong></div>
                  <div>Hist Bias: <strong>${formatSignedPct(p.historicalBiasPct, 1)}</strong></div>
                  <div>Consensus: <strong>${formatUnits(consUnits)}</strong></div>
                </div>
                <p style="font-size:0.79rem;color:var(--ink-secondary);line-height:1.42">"${escapeHtml(p.rationale)}"</p>
                ${isAudited
                  ? `<div class="evidence-box ${ev.cls}"><strong>${iconSvg('shield', 13)} ${ev.label}</strong> · Hist FVA ${formatSignedPp(p.historicalFvaPp)} — ${ev.desc}</div>`
                  : `<button type="button" class="btn btn-sm" data-audit-id="${escapeHtml(p.stakeholderId)}">${iconSvg('search', 14)} Audit Evidence</button>`}
                <div class="lever-item" style="margin-top:auto">
                  <div class="lever-top">
                    <label class="lever-label" style="font-size:0.78rem" for="s2-fw-${p.familyId}">Family Weight</label>
                    <span class="lever-val tabular" style="font-size:0.76rem" id="s2-fw-val-${p.familyId}">${Math.round(famWeight)}% Sales</span>
                  </div>
                  <input id="s2-fw-${p.familyId}" data-family-weight="${p.familyId}" type="range" min="0" max="100" step="5" value="${Math.round(famWeight)}" />
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>

      <div class="card-subtle" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px">
        <button type="button" class="btn" id="s2-prev">← Stage 1: Model Arena</button>
        <button type="button" class="btn btn-primary" id="s2-next">Stage 3: Supply Graph &amp; Ops ${iconSvg('chevronRight', 16)}</button>
      </div>
    </div>
  `;

  container.querySelector('#s2-global-weight').addEventListener('change', (e) => {
    onSalesWeightChange(Number(e.target.value));
  });
  container.querySelector('#s2-global-weight').addEventListener('input', (e) => {
    container.querySelector('#s2-global-val').textContent = `${e.target.value}% Sales`;
  });
  container.querySelector('#s2-autodebias').addEventListener('change', (e) => {
    onToggleAutoDebias(Boolean(e.target.checked));
  });
  container.querySelectorAll('[data-audit-id]').forEach((btn) => {
    btn.addEventListener('click', () => onAuditProposal(btn.dataset.auditId));
  });
  container.querySelectorAll('[data-family-weight]').forEach((input) => {
    const fid = input.dataset.familyWeight;
    input.addEventListener('input', (e) => {
      const lbl = container.querySelector(`#s2-fw-val-${fid}`);
      if (lbl) lbl.textContent = `${e.target.value}% Sales`;
    });
    input.addEventListener('change', (e) => {
      onFamilyWeightChange(fid, Number(e.target.value));
    });
  });

  container.querySelector('#s2-prev').addEventListener('click', onPrevStage);
  container.querySelector('#s2-next').addEventListener('click', onNextStage);
}

/**
 * Render Stage 1 (Statistical Model Arena) or Stage 2 (Consensus & Evidence Audit).
 */
export function renderDemandStage(container, ctx) {
  if (ctx.stage === 2) renderStage2Consensus(container, ctx);
  else renderStage1Arena(container, ctx);
}
