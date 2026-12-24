/**
 * ChainCraft — Deep IBP Workbench Stages 2 & 3 (Demand Planning)
 * Stage 2: Statistical Model Fit Arena (5 real models + P10–P90 fan chart)
 * Stage 3: Sales Input vs. Stat Baseline Consensus, Evidence Audit & Auto-Debias
 */

import { getDomainPack } from '../engine/domain-packs.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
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
import { buildStageContextBannerHtml, getResearchNote, resolveDecisionContext } from './ibp-horizon-ticker.mjs';
import {
  buildStage2EvalBarHtml,
  buildStage2ProbStripHtml,
  buildStage3FourNumberStripHtml,
  resolveActiveRecommendedId,
  resolveModelTableMetrics,
} from './ibp-demand-panels.mjs';

const EVIDENCE_META = {
  strong: { cls: 'is-strong', badge: 'badge-good', label: 'Strong Evidence', desc: 'Backed by locked bookings, ad ROAS, or confirmed buyer orders.' },
  mixed: { cls: 'is-mixed', badge: 'badge-warn', label: 'Mixed Evidence', desc: 'Partial early signals; treat uplift cautiously without full confirmation.' },
  weak: { cls: 'is-weak', badge: 'badge-risk', label: 'Weak Evidence', desc: 'Speculative judgment or historical bias with limited sell-through proof.' },
};

function resolveFamilyLabel(famId, fallback, pack, labelPack) {
  const baseName = pack?.families?.find((f) => f.id === famId)?.name || fallback || famId;
  return resolvePackLabel(labelPack, `brands.${famId}`, baseName);
}

function resolveStakeholderLabel(stakeholderId, fallback, pack) {
  return pack?.stakeholders?.find((s) => s.id === stakeholderId)?.name || fallback || stakeholderId;
}

function humanizeFamilies(ids, proposals, pack, labelPack) {
  if (!ids || !ids.length) return 'none';
  const lookup = Object.fromEntries((proposals || []).map((p) => [p.familyId, p.familyName]));
  return ids.map((id) => resolveFamilyLabel(id, lookup[id] || id, pack, labelPack)).join(', ');
}

function renderStage2Arena(container, ctx) {
  const { preview, onSelectModel, onStage2ViewChange, onDecisionChange } = ctx;
  const pack = getDomainPack(ctx.game?.domainId);
  const lp = ctx.labelPack || null;
  const orgName = resolvePackLabel(lp, 'orgName', '');
  const coreLbl = resolveFamilyLabel('core', 'Core Essentials', pack, lp);
  const seasonalLbl = resolveFamilyLabel('seasonal', 'Seasonal Line', pack, lp);
  const heroLbl = resolveFamilyLabel('hero', 'Hero Launches', pack, lp);
  const dctx = ctx.dctx || resolveDecisionContext(ctx.game, preview, ctx.decision);
  const arena = preview.arena;
  const sel = preview.selectedModel;
  const horizonMode = ctx.stage2Horizon === 'cum' ? 'cum' : 'lag1';
  const kpiLens = ['units', 'value', 'mape'].includes(ctx.stage2KpiLens) ? ctx.stage2KpiLens : 'units';
  const censoredHistory = Boolean(ctx.decision?.censoredHistory);
  const wapeBonusPp = Number(arena.effectiveWapeDeltaPp ?? sel.effectiveWapeDeltaPp ?? preview.portfolio?.wapeDeltaPp ?? 0);
  const activeRecId = resolveActiveRecommendedId(arena, horizonMode, kpiLens);
  const recName = arena.models.find((m) => m.id === activeRecId)?.shortName || 'Ensemble';
  const headerMeta = resolveModelTableMetrics(arena.models[0] || sel, horizonMode, kpiLens, wapeBonusPp);
  const resNote = getResearchNote('value_weighted_kpis');

  container.innerHTML = `
    <div class="game-stack">
      ${buildStageContextBannerHtml(2, dctx)}
      <div class="ibp-stage-grid v10-s2-stage-grid">
      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('cpu', 17)} Stage 2 · Statistical Model Fit Arena</h2>
            <p class="card-subtitle">Expanding holdout backtest across 3 product families. Compare Lag-1 vs. cumulative risk-horizon accuracy and margin-weighted Score%.</p>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            ${orgName ? `<span class="badge badge-cobalt">${escapeHtml(orgName)}</span>` : ''}
            ${wapeBonusPp < -0.005 ? `<span class="badge badge-good">SKU Pruning Bonus: ${formatSignedPp(wapeBonusPp, 2)} WAPE</span>` : ''}
            <span class="badge badge-cobalt">Recommended: ${escapeHtml(recName)}</span>
          </div>
        </div>

        ${buildStage2EvalBarHtml({ arena, horizonMode, kpiLens, censoredHistory, invSci: preview.inventoryScience, domainId: ctx.game?.domainId || 'consumer_goods' })}

        <div class="table-scroll">
          <table class="data-table" id="s2-model-table">
            <thead>
              <tr>
                <th>Model</th>
                <th>${escapeHtml(headerMeta.primaryLabel)}</th>
                <th>${escapeHtml(headerMeta.maeLabel)}</th>
                <th>${escapeHtml(headerMeta.biasLabel)}</th>
                <th>${escapeHtml(headerMeta.extraLabel)}</th>
                <th>P50 Forecast</th>
                <th>P10–P90 Band</th>
              </tr>
            </thead>
            <tbody>
              ${arena.models.map((m) => {
                const isSel = m.id === sel.id;
                const isRec = m.id === activeRecId;
                const rowM = resolveModelTableMetrics(m, horizonMode, kpiLens, wapeBonusPp);
                return `
                  <tr class="is-selectable ${isSel ? 'is-selected' : ''}" data-model-row="${escapeHtml(m.id)}">
                    <td>
                      <button type="button" class="model-select-btn" data-model-id="${escapeHtml(m.id)}" aria-pressed="${isSel}" style="background:transparent;border:0;padding:0;text-align:left;cursor:pointer;color:inherit;font:inherit;width:100%;display:flex;flex-direction:column;gap:2px">
                        <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                          <strong>${escapeHtml(m.name)}</strong>
                          ${isRec ? '<span class="badge badge-cobalt">Best</span>' : ''}
                          ${isSel ? '<span class="badge badge-good">Active</span>' : ''}
                        </span>
                        <span style="font-size:0.8rem;color:var(--ink-muted);white-space:normal;max-width:290px;font-weight:400">${escapeHtml(m.description)}</span>
                      </button>
                    </td>
                    <td><strong>${escapeHtml(rowM.primaryVal)}</strong></td>
                    <td>${escapeHtml(rowM.maeVal)}</td>
                    <td>${escapeHtml(rowM.biasVal)}</td>
                    <td><span class="badge ${rowM.extraBadgeCls}"${rowM.flipNote ? ` title="${escapeHtml(rowM.flipNote)}"` : ''}>${escapeHtml(rowM.extraVal)}</span></td>
                    <td><strong>${formatUnits(m.totalUnits)}</strong></td>
                    <td>${formatCompactUnits(m.p10Total)} – ${formatCompactUnits(m.p90Total)}</td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>

        <details class="ibp-research-drawer" style="margin-top:10px">
          <summary>${iconSvg('info', 14)} Research Backing: ${escapeHtml(resNote.shortTitle)} (${escapeHtml(resNote.citation)})</summary>
          <p>${escapeHtml(resNote.summary)} <strong>Practice:</strong> ${escapeHtml(resNote.implication)}</p>
        </details>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('trending', 17)} P10–P50–P90 Confidence Fan</h2>
            <p class="card-subtitle">Active baseline: <strong>${escapeHtml(sel.name)}</strong> (${formatUnits(sel.totalUnits)} u this month) vs. raw Sales input (${formatUnits(preview.salesInputs.totalSalesUnits)} u).</p>
          </div>
          <span class="badge badge-neutral" title="${escapeHtml(`${coreLbl} / ${seasonalLbl} / ${heroLbl}`)}">Split: ${formatUnits(sel.forecastByFamily.core)} / ${formatUnits(sel.forecastByFamily.seasonal)} / ${formatUnits(sel.forecastByFamily.hero)}</span>
        </div>
        <div id="s2-fan-chart"></div>
        ${buildStage2ProbStripHtml(sel)}
      </div>
      </div>
    </div>
  `;

  const mNames = ctx.game?.monthNames || pack.monthNames;
  const mappedBands = (sel.bandByMonth || []).map((b, i) => ({
    ...b,
    label: mNames?.[Number.isInteger(b.monthIdx) ? b.monthIdx : i] || b.label,
  }));
  renderForecastFanChart(container.querySelector('#s2-fan-chart'), {
    bandByMonth: mappedBands,
    actuals: mappedBands.map((b) => b.priorYrActual),
    selectedModelName: sel.shortName || sel.name,
    salesTotal: preview.salesInputs.totalSalesUnits,
  });

  container.querySelectorAll('[data-model-row]').forEach((row) => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('button[data-model-id]')) return;
      onSelectModel(row.dataset.modelRow);
    });
  });
  container.querySelectorAll('button[data-model-id]').forEach((btn) => {
    btn.addEventListener('click', () => onSelectModel(btn.dataset.modelId));
  });
  container.querySelectorAll('[data-s2-horizon]').forEach((btn) => {
    btn.addEventListener('click', () => onStage2ViewChange?.({ stage2Horizon: btn.dataset.s2Horizon }));
  });
  container.querySelectorAll('[data-s2-lens]').forEach((btn) => {
    btn.addEventListener('click', () => onStage2ViewChange?.({ stage2KpiLens: btn.dataset.s2Lens }));
  });
  container.querySelectorAll('[data-s2-feed]').forEach((btn) => {
    btn.addEventListener('click', () => onDecisionChange?.({ censoredHistory: btn.dataset.s2Feed === 'censored' }));
  });
}

function renderStage3Consensus(container, ctx) {
  const {
    preview, decision, onSalesWeightChange, onFamilyWeightChange, onResetFamilyWeights,
    onToggleAutoDebias, onAuditProposal,
  } = ctx;
  const pack = getDomainPack(ctx.game?.domainId);
  const lp = ctx.labelPack || null;
  const orgName = resolvePackLabel(lp, 'orgName', '');
  const dctx = ctx.dctx || resolveDecisionContext(ctx.game, preview, decision);
  const cons = preview.consensus;
  const rawProposals = cons.prunedProposals || preview.salesInputs.proposals;
  const proposals = (rawProposals || []).map((p) => ({
    ...p,
    stakeholderName: resolveStakeholderLabel(p.stakeholderId, p.stakeholderName, pack),
    familyName: resolveFamilyLabel(p.familyId, p.familyName, pack, lp),
  }));
  const auditedSet = new Set(decision.auditedIds || []);
  const trustPct = Math.round(cons.projectedTrust ?? cons.nextTrust ?? 72);
  const trustDelta = Number(cons.projectedTrustDelta ?? cons.trustDelta ?? 0);
  const trustDeltaTxt = `${trustDelta >= 0 ? '+' : ''}${Math.abs(trustDelta - Math.round(trustDelta)) < 0.05 ? Math.round(trustDelta) : trustDelta.toFixed(1)}`;
  const biasSev = cons.biasSeverity || (Math.abs(cons.maxAbsFamilyBiasPct ?? cons.biasWarningPct ?? 0) >= 10 ? 'red' : Math.abs(cons.maxAbsFamilyBiasPct ?? cons.biasWarningPct ?? 0) >= 6 ? 'amber' : 'ok');
  const biasBadge = biasSev === 'red' ? 'badge-risk' : biasSev === 'amber' ? 'badge-warn' : 'badge-good';
  const showMaxBias = cons.hasBiasOffsetMasking || (biasSev !== 'ok' && cons.maxAbsFamilyBiasPct != null);
  const biasTip = cons.hasBiasOffsetMasking ? `Opposing family biases offset at aggregate level (max family ${formatPct(Math.abs(cons.maxAbsFamilyBiasPct), 1)})` : '';
  const overrides = decision.familyWeights || {};
  const overrideCount = Object.keys(overrides).length;

  container.innerHTML = `
    <div class="game-stack">
      ${buildStageContextBannerHtml(3, dctx)}
      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('users', 17)} Stage 3 · Sales Input vs. Stat Baseline Consensus</h2>
            <p class="card-subtitle">Audit commercial proposals to reveal evidence quality, enable Auto-Debias governance, or tune weights per product family.</p>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            ${orgName ? `<span class="badge badge-cobalt">${escapeHtml(orgName)}</span>` : ''}
            <span class="badge ${biasBadge}" id="s3-bias-pill"${biasTip ? ` title="${escapeHtml(biasTip)}"` : ''}>Bias: ${formatSignedPct(cons.biasWarningPct, 1)}${showMaxBias ? ` (max ${formatPct(Math.abs(cons.maxAbsFamilyBiasPct), 1)})` : ''}</span>
            <span class="badge badge-cobalt" id="s3-trust-pill">Trust: ${trustPct}/100 (${trustDeltaTxt})</span>
          </div>
        </div>

        ${buildStage3FourNumberStripHtml({
          fourNumbers: dctx?.situation?.fourNumbers,
          consensus: cons,
          blindConsensus: Boolean(decision.blindConsensus),
        })}

        <div class="ibp-split" style="margin-bottom:14px">
          <div class="card-subtle">
            <div class="lever-item">
              <div class="lever-top">
                <label class="lever-label" for="s3-global-weight">Default Stat ↔ Sales Weight</label>
                <span class="lever-val tabular" id="s3-global-val">${Math.round(decision.salesWeightPct)}% Sales</span>
              </div>
              <input id="s3-global-weight" type="range" min="0" max="100" step="5" value="${Math.round(decision.salesWeightPct)}" />
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:4px">
                <p class="lever-help" style="margin:0">0% = pure statistical baseline · 100% = full Sales weight. Dragging resets family overrides.</p>
                ${overrideCount > 0
                  ? `<button type="button" class="btn btn-sm" id="s3-reset-families">Reset families to global (${overrideCount})</button>`
                  : ''}
              </div>
            </div>
            <label class="toggle-row" for="s3-autodebias" style="margin-top:10px">
              <input id="s3-autodebias" type="checkbox" ${decision.autoDebias ? 'checked' : ''} />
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
            <div style="display:flex;flex-wrap:wrap;gap:6px;font-size:0.8rem">
              <span class="badge badge-good" style="white-space:normal;max-width:100%">Touchless: ${escapeHtml(humanizeFamilies(cons.touchlessFamilies, proposals, pack, lp))}</span>
              <span class="badge badge-warn" style="white-space:normal;max-width:100%">Exception: ${escapeHtml(humanizeFamilies(cons.exceptionFamilies, proposals, pack, lp))}</span>
              <span class="badge badge-neutral">Eff. Sales share: ${formatPct(cons.effectiveSalesSharePct, 0)}</span>
            </div>
            <p class="lever-help" id="s3-fva-risk-note">${escapeHtml(cons.fvaRiskNote || 'Review stakeholder evidence before locking commercial overrides.')}</p>
          </div>
        </div>

        <div class="proposal-grid">
          ${proposals.map((p) => {
            const isAudited = auditedSet.has(p.stakeholderId);
            const ev = EVIDENCE_META[p.evidenceQuality] || EVIDENCE_META.mixed;
            const hasOverride = Object.prototype.hasOwnProperty.call(overrides, p.familyId);
            const famWeight = hasOverride ? overrides[p.familyId] : decision.salesWeightPct;
            const statU = p.statUnits;
            const salesU = p.salesUnits;
            const debiasedUnits = cons.debiasedByFamily?.[p.familyId] ?? p.debiasedUnits ?? salesU;
            const consUnits = cons.consensusByFamily?.[p.familyId] ?? statU;
            const debiasDelta = Math.round(debiasedUnits - salesU);
            const deltaPct = statU > 0 ? ((salesU - statU) / statU) * 100 : (p.deltaPct ?? 0);
            const famLabel = p.familyName || resolveFamilyLabel(p.familyId, 'Product Family', pack, lp);
            return `
              <div class="proposal-card ${isAudited ? 'is-audited' : ''}">
                <div class="proposal-head">
                  <div>
                    <strong style="font-size:0.9rem">${escapeHtml(p.stakeholderName)}</strong>
                    <div class="card-subtitle">${escapeHtml(famLabel)}</div>
                  </div>
                  <span class="badge ${deltaPct > 8 ? 'badge-warn' : deltaPct < -4 ? 'badge-cobalt' : 'badge-neutral'}">${formatSignedPct(deltaPct, 1)}</span>
                </div>
                <div class="proposal-metrics">
                  <div>Stat: <strong>${formatUnits(statU)}</strong></div>
                  <div>Sales: <strong>${formatUnits(salesU)}</strong></div>
                  <div>Debiased: <strong>${formatUnits(debiasedUnits)}</strong>${debiasDelta !== 0 ? ` <span style="color:var(--ink-muted)">(${debiasDelta > 0 ? '+' : '-'}${formatUnits(Math.abs(debiasDelta))})</span>` : ''}</div>
                  <div>Consensus: <strong>${formatUnits(consUnits)}</strong></div>
                </div>
                <div class="card-subtitle" style="font-variant-numeric:tabular-nums">Hist Bias: <strong>${formatSignedPct(p.historicalBiasPct, 1)}</strong></div>
                <p style="font-size:0.8rem;color:var(--ink-secondary);line-height:1.42">"${escapeHtml(p.rationale)}"</p>
                ${isAudited
                  ? `<div class="evidence-box ${ev.cls}"><strong>${iconSvg('shield', 13)} ${ev.label}</strong> · Hist FVA ${formatSignedPp(p.historicalFvaPp)} — ${ev.desc}</div>`
                  : `<button type="button" class="btn btn-sm" data-audit-id="${escapeHtml(p.stakeholderId)}">${iconSvg('search', 14)} Audit Evidence</button>`}
                <div class="lever-item" style="margin-top:auto">
                  <div class="lever-top">
                    <label class="lever-label" style="font-size:0.8rem" for="s3-fw-${escapeHtml(p.familyId)}">Family Weight ${hasOverride ? '<span class="badge badge-cobalt">Override</span>' : ''}</label>
                    <span class="lever-val tabular" style="font-size:0.8rem" id="s3-fw-val-${escapeHtml(p.familyId)}">${Math.round(famWeight)}% Sales</span>
                  </div>
                  <input id="s3-fw-${escapeHtml(p.familyId)}" data-family-weight="${escapeHtml(p.familyId)}" type="range" min="0" max="100" step="5" value="${Math.round(famWeight)}" />
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>
    </div>
  `;

  container.querySelector('#s3-global-weight').addEventListener('change', (e) => {
    onSalesWeightChange(Number(e.target.value));
  });
  container.querySelector('#s3-global-weight').addEventListener('input', (e) => {
    container.querySelector('#s3-global-val').textContent = `${e.target.value}% Sales`;
    ctx.onDraftDecision?.({ salesWeightPct: Number(e.target.value), familyWeights: {} });
  });
  container.querySelector('#s3-reset-families')?.addEventListener('click', () => {
    if (typeof onResetFamilyWeights === 'function') onResetFamilyWeights();
  });
  container.querySelector('#s3-autodebias').addEventListener('change', (e) => {
    onToggleAutoDebias(Boolean(e.target.checked));
  });
  container.querySelector('#s3-blind-consensus')?.addEventListener('change', (e) => {
    ctx.onDecisionChange?.({ blindConsensus: Boolean(e.target.checked) });
  });
  container.querySelectorAll('[data-audit-id]').forEach((btn) => {
    btn.addEventListener('click', () => onAuditProposal(btn.dataset.auditId));
  });
  container.querySelectorAll('[data-family-weight]').forEach((input) => {
    const fid = input.dataset.familyWeight;
    input.addEventListener('input', (e) => {
      const lbl = container.querySelector(`#s3-fw-val-${fid}`);
      if (lbl) lbl.textContent = `${e.target.value}% Sales`;
      ctx.onDraftDecision?.({ familyWeights: { ...overrides, [fid]: Number(e.target.value) } });
    });
    input.addEventListener('change', (e) => {
      onFamilyWeightChange(fid, Number(e.target.value));
    });
  });
}

/**
 * Render Stage 2 (Statistical Model Fit Arena) or Stage 3 (Sales Consensus & Evidence Audit).
 */
export function renderDemandStage(host, ctx) {
  if (ctx.stage === 3) renderStage3Consensus(host, ctx);
  else renderStage2Arena(host, ctx);
}
