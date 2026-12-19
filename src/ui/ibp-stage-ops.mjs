/**
 * ChainCraft — Deep IBP Workbench Stage 3 (Supply Network Graph & Ops Pushback)
 * Interactive 4-tier Supply Graph, utilization meters, Late-Churn tax readout,
 * Hub Shift / Pull-Forward / Air-Chase levers, and 4 Operations Pushback cards.
 */

import { iconSvg } from './icons.mjs';
import {
  escapeHtml,
  formatEur,
  formatPct,
  formatSignedEur,
  formatSignedPp,
  formatSignedTons,
  formatUnits,
} from './format.mjs';
import { renderSupplyGraph } from './supply-graph.mjs';

function meterFillClass(pct) {
  if (pct >= 100) return 'is-red';
  if (pct >= 90) return 'is-amber';
  return '';
}

/**
 * Render clean flex-gap impact chips without orphan leading middots.
 */
export function buildOpsImpactChips(opt, { includeTrust = false } = {}) {
  const chips = [
    `EBT ${formatSignedEur(opt.ebtDeltaEur)}`,
    `Hub ${formatPct(opt.hubPeakAfterPct, 0)}`,
    `Fill ${formatSignedPp(opt.fillRateDeltaPp)}`,
    includeTrust ? `CO₂ ${formatSignedTons(opt.co2DeltaTonnes)}` : formatSignedTons(opt.co2DeltaTonnes),
  ];
  if (includeTrust) chips.push(`Trust ${opt.trustDelta >= 0 ? '+' : ''}${opt.trustDelta}`);
  return chips.map((txt) => `<span class="ops-impact-chip">${escapeHtml(txt)}</span>`).join('');
}

/**
 * Render Stage 3: Supply Graph & Operations Pushback.
 */
export function renderOpsStage(container, ctx) {
  const {
    preview, decision, selectedNodeId,
    onNodeSelect, onDecisionChange, onPrevStage, onNextStage,
  } = ctx;
  const c = preview.constraints;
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

  container.innerHTML = `
    <div class="game-stack">
      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('network', 17)} Stage 3 · Interactive 4-Tier Supply Network Graph</h2>
            <p class="card-subtitle">Click any supplier, freight lane, regional DC, or channel node to inspect utilization, inbound/outbound flows, and causal bottleneck impact.</p>
          </div>
          ${sevBadge}
        </div>
        <div id="s3-supply-graph"></div>
      </div>

      <div class="ibp-split">
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">${iconSvg('gauge', 17)} Capacity &amp; Frozen-Window Controls</h2>
            <span class="badge badge-neutral">Constrained: ${formatUnits(c.constrainedSupplyUnits)} u</span>
          </div>

          <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:14px">
            <div class="meter-row">
              <div class="meter-head"><span>Asia Tier-1 Mill</span><span class="tabular">${formatPct(c.factoryUtilPct, 0)}${c.overtimeUnits > 0 ? ` (+${formatUnits(c.overtimeUnits)} OT)` : ''}</span></div>
              <div class="meter-track"><div class="meter-fill ${meterFillClass(c.factoryUtilPct >= 105 ? 105 : c.factoryUtilPct >= 94 ? 92 : 70)}" style="width:${Math.min(100, Math.max(3, c.factoryUtilPct))}%"></div></div>
            </div>
            <div class="meter-row">
              <div class="meter-head"><span>North Hub DC</span><span class="tabular">${formatPct(c.northHubUtilPct, 0)}</span></div>
              <div class="meter-track"><div class="meter-fill ${meterFillClass(c.northHubUtilPct)}" style="width:${Math.min(100, Math.max(3, c.northHubUtilPct))}%"></div></div>
            </div>
            <div class="meter-row">
              <div class="meter-head"><span>Central Hub DC</span><span class="tabular">${formatPct(c.centralHubUtilPct, 0)}</span></div>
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
                <label class="lever-label" for="s3-hub-shift">Hub Rebalance Shift (North → Central)</label>
                <span class="lever-val tabular" id="s3-hub-shift-val">${dispHubShift > 0 ? '+' : ''}${dispHubShift}%${hubSyncedNote}</span>
              </div>
              <input id="s3-hub-shift" type="range" min="-30" max="40" step="2" value="${dispHubShift}" />
              <p class="lever-help">Shift seasonal inflow away from North Hub to relieve pallet bottlenecks.</p>
            </div>

            <div class="lever-item">
              <div class="lever-top">
                <label class="lever-label" for="s3-pull-fwd">Peak Pull-Forward</label>
                <span class="lever-val tabular" id="s3-pull-fwd-val">${dispPullFwd}%${pullSyncedNote}</span>
              </div>
              <input id="s3-pull-fwd" type="range" min="0" max="30" step="2" value="${dispPullFwd}" />
              <p class="lever-help">Advance production into earlier slots to flatten factory &amp; dock spikes.</p>
            </div>

            <div class="lever-item">
              <div class="lever-top">
                <label class="lever-label" for="s3-air">Air-Chase Expedite Share</label>
                <span class="lever-val tabular" id="s3-air-val">${Math.round(decision.airChasePct)}%</span>
              </div>
              <input id="s3-air" type="range" min="0" max="40" step="1" value="${Math.round(decision.airChasePct)}" />
              <p class="lever-help">Immediate supply protection at steep freight &amp; GLEC CO₂e cost (${c.co2Tonnes.toFixed(1)} t total${instantAirUnits > 0 ? `, incl. ${formatUnits(instantAirUnits)} shock air u` : ''}${safNote}).</p>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <h2 class="card-title">${iconSvg('shield', 17)} Operations Pushback Responses</h2>
              <p class="card-subtitle">Choose how Ops resolves capacity constraints before Pre-S&amp;OP sign-off.</p>
            </div>
            <span class="badge badge-neutral">Before mitigation: ${formatPct(preMitPeak, 0)}</span>
          </div>

          ${c.pushbackReasons?.length
            ? `<div class="card-subtle" style="margin-bottom:12px;font-size:0.78rem;color:var(--ink-secondary);line-height:1.45"><strong style="display:block;margin-bottom:3px;color:var(--ink)">Unmitigated risks (before mitigation)</strong>${c.pushbackReasons.map((r) => `• ${escapeHtml(r)}`).join('<br/>')}</div>`
            : ''}

          <div class="ops-cards-grid">
            ${c.pushbackOptions.map((opt) => {
              const isSel = opt.id === decision.opsResponseId;
              const isAlert = (redCount > 0 || c.pushbackSeverity === 'red') && !isSel;
              return `
                <button type="button" class="ops-card ${isSel ? 'is-selected' : ''} ${isAlert ? 'is-alert' : ''}" data-ops-opt="${escapeHtml(opt.id)}" aria-pressed="${isSel}">
                  <div class="lever-top">
                    <strong style="font-size:0.84rem">${escapeHtml(opt.label)}</strong>
                    ${isSel ? '<span class="badge badge-good">Active</span>' : ''}
                  </div>
                  <p style="font-size:0.75rem;color:var(--ink-secondary);line-height:1.38">${escapeHtml(opt.summary)}</p>
                  <div class="ops-impacts">${buildOpsImpactChips(opt, { includeTrust: true })}</div>
                </button>`;
            }).join('')}
          </div>
        </div>
      </div>

      <div class="card-subtle" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px">
        <button type="button" class="btn" id="s3-prev">← Stage 2: Demand Consensus</button>
        <button type="button" class="btn btn-primary" id="s3-next">Stage 4: Zero-Plug PVM &amp; Debate ${iconSvg('chevronRight', 16)}</button>
      </div>
    </div>
  `;

  renderSupplyGraph(container.querySelector('#s3-supply-graph'), c.graph, {
    compact: false,
    selectedNodeId,
    onNodeSelect,
  });

  const bindRange = (selId, valId, key, formatFn) => {
    const input = container.querySelector(selId);
    const lbl = container.querySelector(valId);
    input.addEventListener('input', (e) => { lbl.textContent = formatFn(Number(e.target.value)); });
    input.addEventListener('change', (e) => { onDecisionChange({ [key]: Number(e.target.value) }); });
  };

  bindRange('#s3-hub-shift', '#s3-hub-shift-val', 'hubShiftPct', (v) => `${v > 0 ? '+' : ''}${Math.round(v)}%`);
  bindRange('#s3-pull-fwd', '#s3-pull-fwd-val', 'pullForwardPct', (v) => `${Math.round(v)}%`);
  bindRange('#s3-air', '#s3-air-val', 'airChasePct', (v) => `${Math.round(v)}%`);

  container.querySelectorAll('[data-ops-opt]').forEach((btn) => {
    btn.addEventListener('click', () => onDecisionChange({ opsResponseId: btn.dataset.opsOpt }));
  });
  container.querySelector('#s3-prev').addEventListener('click', onPrevStage);
  container.querySelector('#s3-next').addEventListener('click', onNextStage);
}
