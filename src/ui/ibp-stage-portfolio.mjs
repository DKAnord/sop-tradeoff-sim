/**
 * ChainCraft — Deep IBP Workbench Stage 1 (Portfolio, Assortment & NPI Governance)
 * 80/20 SKU Rationalization, NPI / Hero Capsule Gate, Master-Carton Pre-Pack, and Pareto Curve.
 */

import {
  BASE_SKU_COUNT,
  NPI_CATALOG,
  NPI_GATES,
  PREPACK_CATALOG,
  PREPACK_MODES,
  TAIL_EXIT_CATALOG,
  TAIL_EXIT_PACES,
} from '../engine/portfolio-engine.mjs';
import { FASHION_BASE_SKU_COUNT, getDomainPack } from '../engine/domain-packs.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
import { buildFashionClearanceCardHtml } from './fashion-panels.mjs';
import { iconSvg } from './icons.mjs';
import {
  escapeHtml,
  formatCompactEur,
  formatPct,
  formatSignedPct,
  formatSignedPp,
  formatUnits,
} from './format.mjs';
import { renderSkuParetoChart } from './portfolio-charts.mjs';
import { buildStageContextBannerHtml, resolveDecisionContext } from './ibp-horizon-ticker.mjs';

const SWEET_META = {
  optimal_zone: { cls: 'is-optimal', badgeCls: 'badge-good', label: 'Optimal Zone' },
  under_pruned: { cls: 'is-under', badgeCls: 'badge-neutral', label: 'Under-Pruned' },
  over_pruned: { cls: 'is-over', badgeCls: 'badge-risk', label: 'Over-Pruned Assortment Risk' },
};

const PREPACK_SHORT = {
  flexible_eaches: 'Flexible Eaches',
  balanced_packs: 'Balanced Packs',
  strict_prepack: 'Strict Pre-Pack',
};

function formatAspDelta(val) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 0.005) return '€0.00/u';
  return `${n > 0 ? '+' : '-'}€${Math.abs(n).toFixed(2)}/u`;
}

/**
 * Render Stage 1: Portfolio, SKU Rationalization, NPI Gate & Pre-Pack Standardization.
 */
export function renderPortfolioStage(host, ctx) {
  const { preview, decision, onDecisionChange } = ctx;
  const isFashion = ctx.game?.domainId === 'fashion_house';
  const pack = getDomainPack(ctx.game?.domainId);
  const lp = ctx.labelPack || null;
  const orgName = resolvePackLabel(lp, 'orgName', '');
  const manualHubLbl = resolvePackLabel(lp, 'hubs.manual', pack.hubs[1]?.name || (isFashion ? 'Manual Overflow Site' : 'Central Hub DC'));
  const heroLbl = resolvePackLabel(lp, 'brands.hero', pack.families.find((f) => f.id === 'hero')?.name || 'Hero');
  const dctx = ctx.dctx || resolveDecisionContext(ctx.game, preview, decision);
  const pf = preview.portfolio || {};
  const baseSkus = pf.baseSkuCount || (isFashion ? FASHION_BASE_SKU_COUNT : (BASE_SKU_COUNT || 1200));
  const minCut = Math.round(pf.minAllowedTailCutPct ?? 0);
  const priorCut = Math.round(pf.priorCommittedCutPct ?? 0);
  const reintroFee = Math.round(pf.reintroSetupFeeEur ?? 0);
  const exitWriteOffNow = Math.round(preview.projectedMetrics?.tailExitWriteOffEur ?? pf.tailExitWriteOffEur ?? 0);
  const exitWriteOffFuture = Math.round(pf.futureExitWriteOffEur ?? 0);
  const pendingExitPct = Number(pf.pendingExitCutPct ?? 0);
  const switchFee = Math.round(pf.policySwitchFeeEur ?? 0);
  const activePaceId = decision.tailExitPace || pf.tailExitPace || 'phased_2m';
  const missRisk = Number(pf.sleeperMissRiskPct ?? 0);
  const missRiskCls = missRisk <= 15 ? 'badge-good' : missRisk <= 30 ? 'badge-warn' : 'badge-risk';
  const targetCut = Math.max(minCut, Math.round(Number(decision.tailCutPct ?? pf.targetTailCutPct ?? pf.tailCutPct ?? 0)));
  const tailCut = Math.round(Number(pf.tailCutPct ?? targetCut));
  const activeNpiId = decision.npiGate || pf.npiGate || 'full_launch';
  const activePrepackId = decision.prepackRatio || pf.prepackRatio || 'balanced_packs';
  const activePrepack = PREPACK_CATALOG?.[activePrepackId] || pf.prepackMeta || {
    label: 'Balanced Case & Eaches',
    summary: 'Standard wholesale master cartons with flexible D2C single-piece picking.',
    pickLaborMult: 1.0,
    handlingDeltaPerUnitEur: 0,
    demandConversionMult: 1.0,
  };

  const optLow = isFashion ? 18 : 12;
  const optHigh = isFashion ? 30 : 20;
  const optLbl = isFashion ? '18–30%' : '12–20%';
  const sweetKey = pf.sweetSpotStatus || (tailCut < optLow ? 'under_pruned' : tailCut <= optHigh ? 'optimal_zone' : 'over_pruned');
  const baseSweet = SWEET_META[sweetKey] || SWEET_META.under_pruned;
  const sweet = sweetKey === 'optimal_zone' ? { ...baseSweet, label: `Optimal Zone ${optLbl}` } : baseSweet;
  const activeSkus = pf.activeSkuCount ?? Math.round(baseSkus * (1 - tailCut / 100));
  const prunedSkus = pf.prunedSkuCount ?? Math.max(0, baseSkus - activeSkus);
  const factoryReliefPct = ((pf.factoryCapReliefMult ?? 1) - 1) * 100;
  const palletReliefPct = ((pf.palletCapReliefMult ?? 1) - 1) * 100;
  const grossPrunedPct = pf.grossPrunedSharePct ?? 0;
  const subPct = pf.substitutedSharePct ?? 0;
  const netRetainedPct = (pf.netDemandRetentionMult ?? 1) * 100;
  const wapeBonusPp = pf.wapeDeltaPp ?? 0;

  host.innerHTML = `
    <div class="game-stack">
      ${buildStageContextBannerHtml(1, dctx)}
      <div class="portfolio-kpi-row">
        <div class="kpi-card">
          <div class="kpi-label">Active Assortment <span>${formatUnits(prunedSkus)} pruned</span></div>
          <div class="kpi-value">${formatUnits(activeSkus)} / ${formatUnits(baseSkus)} SKUs</div>
          <div class="kpi-foot"><span class="sweet-pill ${sweet.cls}">${escapeHtml(sweet.label)}</span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Factory &amp; Pallet Relief <span>Cap gain</span></div>
          <div class="kpi-value">${formatSignedPct(factoryReliefPct, 1)} / ${formatSignedPct(palletReliefPct, 1)}</div>
          <div class="kpi-foot"><span>Line setup cap</span><span>·</span><span>DC pallet slots</span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Complexity OpEx Saved <span>Monthly</span></div>
          <div class="kpi-value">${formatCompactEur(pf.complexityCostSavedEur ?? 0)}/mo</div>
          <div class="kpi-foot"><span>Sampling, maintenance &amp; changeover overhead</span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Forecast WAPE Bonus <span>Stage 2 fit</span></div>
          <div class="kpi-value">${formatSignedPp(wapeBonusPp, 2)}</div>
          <div class="kpi-foot"><span>Net retention ${formatPct(netRetainedPct, 1)}</span><span>·</span><span>Trust ${pf.trustDelta >= 0 ? '+' : ''}${(pf.trustDelta ?? 0).toFixed(1)}</span></div>
        </div>
      </div>

      <div class="ibp-stage-grid">
        <div class="card">
          <div class="card-head">
            <div>
              <h2 class="card-title">${iconSvg('layers', 17)} Stage 1 · Portfolio, SKU Rationalization &amp; NPI Gate</h2>
              <p class="card-subtitle">Prune low-velocity long-tail SKUs, govern ${escapeHtml(heroLbl)} capsule launches, and standardize master-carton pre-packs before demand forecasting.</p>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
              ${orgName ? `<span class="badge badge-cobalt">${escapeHtml(orgName)}</span>` : ''}
              <span class="sweet-pill ${sweet.cls}">${escapeHtml(sweet.label)}</span>
            </div>
          </div>

          <div class="card-subtle" style="margin-bottom:14px">
            <div class="lever-item">
              <div class="lever-top">
                <label class="lever-label" for="s1-tail-cut">Long-Tail SKU Rationalization (0–35%) <button type="button" class="term-help-btn" data-term="tail_cut" aria-label="Explain SKU rationalization">?</button></label>
                <span class="lever-val tabular" id="s1-tail-cut-val">${targetCut !== tailCut ? `${tailCut}% active → ${targetCut}% target` : `${tailCut}% cut`} · ${formatUnits(activeSkus)} SKUs</span>
              </div>
              <input id="s1-tail-cut" type="range" min="${minCut}" max="35" step="1" value="${targetCut}" />
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;font-size:0.8rem">
                <span class="badge badge-neutral">Gross Pruned: -${formatPct(grossPrunedPct, 1)}</span>
                <span class="badge badge-cobalt">Halo Substituted: +${formatPct(subPct, 1)}</span>
                <span class="badge ${netRetainedPct >= 97 ? 'badge-good' : netRetainedPct >= 93 ? 'badge-warn' : 'badge-risk'}">Net Retained: ${formatPct(netRetainedPct, 1)}</span>
                ${pendingExitPct > 0 ? `<span class="badge badge-cobalt">Phasing Out: ${pendingExitPct.toFixed(1)}% left</span>` : ''}
                ${exitWriteOffNow > 0 ? `<span class="badge badge-risk">Exit Write-Off: -${formatCompactEur(exitWriteOffNow)}${exitWriteOffFuture > 0 ? ` (+${formatCompactEur(exitWriteOffFuture)} queued)` : ''}</span>` : ''}
                ${switchFee > 0 ? `<span class="badge badge-warn">Policy Switch Fee: -${formatCompactEur(switchFee)}</span>` : ''}
                ${priorCut > 0 ? `<span class="badge badge-warn">Locked Floor: ${minCut}% (max +4% SKUs/mo re-onboard)</span>` : ''}
                ${reintroFee > 0 ? `<span class="badge badge-risk">Re-Onboarding Fee: ${formatCompactEur(reintroFee)}</span>` : ''}
                <span class="badge ${missRiskCls}">Sleeper Miss Risk: ${missRisk.toFixed(1)}%</span>
              </div>
              <div class="tail-pace-wrap">
                <div class="lever-top">
                  <strong style="font-size:0.82rem">Tail-Cut Exit Pace (markdown horizon) <button type="button" class="term-help-btn" data-term="tail_exit_pace" aria-label="Explain tail-cut exit pace">?</button></strong>
                  <span class="mp-label-sub">Savings ramp in as SKUs exit</span>
                </div>
                <div class="tail-pace-grid" role="group" aria-label="Tail-cut exit markdown pace">
                  ${TAIL_EXIT_PACES.map((pid) => {
                    const meta = TAIL_EXIT_CATALOG[pid];
                    const act = pid === activePaceId;
                    return `<button type="button" class="tail-pace-btn${act ? ' is-active' : ''}" data-tail-exit-pace="${escapeHtml(pid)}" aria-pressed="${act}"><strong>${escapeHtml(meta.shortLabel)}</strong><span>${meta.months === 1 ? 'Fast fire sale · steep write-off' : meta.months === 2 ? 'Balanced 2-mo outlet exit' : 'Lowest markdown · 3-mo sell-down'}</span></button>`;
                  }).join('')}
                </div>
              </div>
              <p class="lever-help" style="margin-top:6px">Instant delisting triggers a -90% fire sale; phasing over 2–3 months cuts exit losses sharply. Delisted SKUs take months to re-onboard (max +4%/mo).</p>
            </div>
          </div>

          <div style="margin-bottom:14px">
            <div class="lever-top" style="margin-bottom:8px">
              <strong style="font-size:0.86rem">NPI / Hero Capsule Gate</strong>
              <span class="card-subtitle">Controls Tier-2 fabric draw &amp; changeover load</span>
            </div>
            <div class="npi-grid">
              ${(NPI_GATES || ['full_launch', 'phased_focus', 'defer_hold']).map((gid) => {
                const npi = NPI_CATALOG?.[gid];
                if (!npi) return '';
                const isSel = gid === activeNpiId;
                return `
                  <button type="button" class="npi-card ${isSel ? 'is-selected' : ''}" data-npi-gate="${escapeHtml(npi.id)}" aria-pressed="${isSel}">
                    <div class="lever-top">
                      <strong style="font-size:0.84rem">${escapeHtml(npi.label)}</strong>
                      ${isSel ? '<span class="badge badge-good">Active</span>' : ''}
                    </div>
                    <p style="font-size:0.8rem;color:var(--ink-secondary);line-height:1.38">${escapeHtml(npi.summary)}</p>
                    <div class="ops-impacts">
                      <span class="ops-impact-chip">Hero ${Math.round(npi.heroDemandMult * 100)}%</span>
                      <span class="ops-impact-chip">Tier-2 Mat ${Math.round(npi.tier2MaterialMult * 100)}%</span>
                      <span class="ops-impact-chip">ASP ${formatAspDelta(npi.aspMixDeltaEur)}</span>
                    </div>
                  </button>`;
              }).join('')}
            </div>
          </div>

          <div>
            <div class="lever-top" style="margin-bottom:8px">
              <strong style="font-size:0.86rem">Master-Carton Pre-Pack Standardization</strong>
              <span class="badge badge-neutral">Pick-Pack Labor ${(activePrepack.pickLaborMult ?? 1).toFixed(2)}×</span>
            </div>
            <div class="seg-group" role="group" aria-label="Master-carton pre-pack standardization">
              ${(PREPACK_MODES || ['flexible_eaches', 'balanced_packs', 'strict_prepack']).map((pid) => {
                const pp = PREPACK_CATALOG?.[pid];
                const isAct = pid === activePrepackId;
                const mult = (pp?.pickLaborMult ?? 1).toFixed(2);
                const lbl = PREPACK_SHORT[pid] || pp?.shortLabel || pp?.label || pid;
                return `<button type="button" class="seg-btn ${isAct ? 'is-active' : ''}" data-prepack="${escapeHtml(pid)}" aria-pressed="${isAct}">${escapeHtml(lbl)} (${mult}×)</button>`;
              }).join('')}
            </div>
            <p class="lever-help" style="margin-top:6px">${escapeHtml(activePrepack.summary)} Handling delta: <strong>${formatAspDelta(activePrepack.handlingDeltaPerUnitEur)}</strong> · Conversion <strong>${formatPct((activePrepack.demandConversionMult ?? 1) * 100, 1)}</strong>.</p>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <h2 class="card-title">${iconSvg('chart', 17)} ${isFashion ? '90/10' : '80/20'} Assortment Pareto &amp; Complexity Curve</h2>
              <p class="card-subtitle">Revenue retained vs. operational setup &amp; carrying complexity saved across 0–35% SKU rationalization${isFashion ? ' (100k style-colorway tail).' : '.'}</p>
            </div>
          </div>
          <div id="s1-pareto-chart"></div>
          ${isFashion ? buildFashionClearanceCardHtml(preview, decision, ctx.labelPack) : ''}
          <div class="card-subtle" style="margin-top:12px;display:flex;flex-direction:column;gap:6px;font-size:0.8rem;color:var(--ink-secondary);line-height:1.44">
            <strong style="color:var(--ink)">Executive Assortment Trade-Off</strong>
            <div>• <strong>${optLbl} Optimal Zone:</strong> Eliminates bottom-decile dead stock, unlocks factory line hours &amp; ${isFashion ? `${escapeHtml(manualHubLbl)} racking` : 'DC pallet slots'}, and lowers Stage 2 forecast WAPE while keeping &gt;97% net revenue via halo substitution.</div>
            <div>• <strong>Over-Pruning (&gt;${optHigh}%):</strong> Cuts into core depth; substitution decays toward 32% and retail buyers penalize Commercial Trust for hollowed assortment range.</div>
            <div>• <strong>Pre-Pack Synergy:</strong> Switching to Strict Pre-Pack cuts DC wave pick-pack labor to 0.78× during peak D2C &amp; wholesale crunches.</div>
          </div>
        </div>
      </div>
    </div>
  `;

  renderSkuParetoChart(host.querySelector('#s1-pareto-chart'), pf, { isFashion });

  const tailSlider = host.querySelector('#s1-tail-cut');
  const tailLabel = host.querySelector('#s1-tail-cut-val');
  tailSlider.addEventListener('input', (e) => {
    const v = Math.max(minCut, Math.round(Number(e.target.value)));
    if (Number(e.target.value) < minCut) e.target.value = String(v);
    const estSkus = Math.round(baseSkus * (1 - v / 100));
    tailLabel.textContent = `${v}% cut · ${formatUnits(estSkus)} SKUs`;
    ctx.onDraftDecision?.({ tailCutPct: v });
  });
  tailSlider.addEventListener('change', (e) => {
    const v = Math.max(minCut, Math.round(Number(e.target.value)));
    if (Number(e.target.value) < minCut) e.target.value = String(v);
    onDecisionChange({ tailCutPct: v });
  });

  host.querySelectorAll('[data-tail-exit-pace]').forEach((btn) => {
    btn.addEventListener('click', () => onDecisionChange({ tailExitPace: btn.dataset.tailExitPace }));
  });
  host.querySelectorAll('[data-npi-gate]').forEach((btn) => {
    btn.addEventListener('click', () => onDecisionChange({ npiGate: btn.dataset.npiGate }));
  });
  host.querySelectorAll('[data-prepack]').forEach((btn) => {
    btn.addEventListener('click', () => onDecisionChange({ prepackRatio: btn.dataset.prepack }));
  });
  host.querySelectorAll('[data-fashion-clearance]').forEach((btn) => {
    btn.addEventListener('click', () => onDecisionChange({ skuClearancePct: Number(btn.dataset.fashionClearance) }));
  });
}
