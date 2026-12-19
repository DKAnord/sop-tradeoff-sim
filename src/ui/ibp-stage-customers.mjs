/**
 * ChainCraft — Deep IBP Workbench Stage 5 (Customer Selection, Tier Allocation & Cost-to-Serve)
 * 4 Allocation Policies (LP / Fair-Share / SLA Shield / D2C Cash / Custom),
 * Gross-to-Pocket Margin & OTIF Fill SVG, and 4 Customer Tier Priority & CTS Cards.
 */

import {
  ALLOCATION_POLICY_CATALOG,
  CUSTOMER_TIERS,
  allocateCustomerSupply,
} from '../engine/customer-cts.mjs';
import { iconSvg } from './icons.mjs';
import {
  escapeHtml,
  formatCompactEur,
  formatPct,
  formatSignedEur,
  formatUnits,
} from './format.mjs';
import { renderCustomerCtsChart } from './customer-charts.mjs';

const PRESET_POLICY_IDS = ['fair_share', 'pocket_margin_lp', 'sla_shield', 'd2c_cash_first'];

const TIER_HEADINGS = {
  d2c_flagship: 'D2C Flagship E-Com',
  key_accounts: 'Strategic Key Accounts (95% OTIF SLA)',
  specialty_boutiques: 'Specialty & Boutiques (90% SLA)',
  offprice_dist: 'Off-Price & Distributors',
};

function defaultPrioritiesMap() {
  const out = { d2c_flagship: 78, key_accounts: 92, specialty_boutiques: 84, offprice_dist: 28 };
  for (const t of CUSTOMER_TIERS || []) {
    if (t?.id && Number.isFinite(t.defaultPriority)) out[t.id] = t.defaultPriority;
  }
  return out;
}

/**
 * Render Stage 5: Customer Selection, Tier Allocation & Cost-to-Serve (CTS).
 */
export function renderCustomerStage(host, ctx) {
  const { preview, decision, onDecisionChange, onPrevStage, onNextStage } = ctx;
  const ca = preview.customerAllocation || { shortageUnits: 0, overallFillPct: 100, tiers: [], totals: {} };
  const totals = ca.totals || {};
  const shortage = Math.round(ca.shortageUnits || 0);
  const overallFill = ca.overallFillPct ?? 100;
  const advEur = totals.policyAdvantageEur ?? ca.policyAdvantageEur ?? 0;
  const slaChargebackEur = Math.round(
    totals.slaChargebackEur ?? totals.slaPenaltyEur ?? totals.totalSlaPenaltyEur
      ?? (ca.tiers || []).reduce((sum, t) => sum + (t.slaPenaltyEur || 0), 0),
  );
  const netPocketEur = totals.netPocketContributionEur ?? totals.pocketContributionEur ?? 0;
  const activePolicy = decision.customerPolicy || ca.policy || 'fair_share';
  const activeMeta = ALLOCATION_POLICY_CATALOG?.[activePolicy] || { shortLabel: 'Active Policy' };
  const activePolicyLabel = activeMeta.shortLabel || activeMeta.label || 'Policy';
  const lpBench = activePolicy === 'fair_share' && shortage > 0
    ? allocateCustomerSupply({
      totalDemandUnits: totals.demandUnits ?? (ca.tiers || []).reduce((s, t) => s + (t.demandUnits || 0), 0),
      constrainedSupplyUnits: totals.allocatedUnits ?? (ca.tiers || []).reduce((s, t) => s + (t.allocatedUnits || 0), 0),
      policy: 'pocket_margin_lp',
      portfolioMeta: preview.portfolio,
    })
    : null;
  const lpUpsideEur = Math.round(lpBench?.totals?.policyAdvantageEur ?? 0);
  const advBadgeCls = activePolicy === 'fair_share'
    ? (lpUpsideEur > 0 ? 'badge-warn' : 'badge-neutral')
    : (advEur > 0 ? 'badge-good' : advEur < 0 ? 'badge-risk' : 'badge-cobalt');
  const advBadgeText = activePolicy === 'fair_share'
    ? (lpUpsideEur > 0 ? `Fair Share vs. Fair Share: €0 · LP Upside ${formatSignedEur(lpUpsideEur)}` : 'Fair Share vs. Fair Share: €0')
    : `${activePolicyLabel} vs. Fair Share: ${formatSignedEur(advEur)}`;
  const custTrustDelta = Number(totals.trustDelta ?? 0);
  const basePrios = defaultPrioritiesMap();
  const activePrios = { ...basePrios, ...(decision.customerPriorities || {}) };

  const shortageBadge = shortage > 0
    ? `<span class="badge ${overallFill < 88 ? 'badge-risk' : 'badge-warn'}">Shortage: ${formatUnits(shortage)} u (${formatPct(overallFill, 1)} fill)</span>`
    : '<span class="badge badge-good">100% Demand Covered</span>';

  host.innerHTML = `
    <div class="game-stack">
      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('store', 17)} Stage 5 · Customer Selection, Tier Allocation &amp; Cost-to-Serve (CTS)</h2>
            <p class="card-subtitle">Ration constrained inventory across B2C and wholesale tiers by true Pocket Margin (net of pick-pack, returns, last-mile &amp; DSO carry) and contractual OTIF SLA floors.</p>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            ${shortageBadge}
            <span class="badge ${advBadgeCls}" id="s5-policy-adv-badge">${escapeHtml(advBadgeText)}</span>
            <span class="badge ${slaChargebackEur > 0 ? 'badge-risk' : 'badge-good'}">SLA Chargebacks: <span style="white-space:nowrap">${slaChargebackEur > 0 ? `-€${formatUnits(slaChargebackEur)}` : '€0'}</span></span>
            ${custTrustDelta !== 0 ? `<span class="badge ${custTrustDelta > 0 ? 'badge-good' : 'badge-risk'}">KA Trust ${custTrustDelta > 0 ? '+' : ''}${custTrustDelta.toFixed(1)}</span>` : ''}
          </div>
        </div>

        <div class="cts-policy-grid">
          ${PRESET_POLICY_IDS.map((pid) => {
            const meta = ALLOCATION_POLICY_CATALOG?.[pid];
            if (!meta) return '';
            const isSel = activePolicy === pid;
            const isRec = pid === 'pocket_margin_lp';
            return `
              <button type="button" class="cts-policy-card ${isSel ? 'is-selected' : ''}" data-cust-policy="${escapeHtml(pid)}" aria-pressed="${isSel}">
                <div class="lever-top" style="flex-wrap:wrap;gap:5px">
                  <strong style="font-size:0.84rem">${escapeHtml(meta.label)}</strong>
                  <span style="display:inline-flex;gap:4px;flex-wrap:wrap">
                    ${isRec ? '<span class="badge badge-cobalt">Recommended</span>' : `<span class="badge badge-neutral">${escapeHtml(meta.badge || meta.shortLabel || '')}</span>`}
                    ${isSel ? '<span class="badge badge-good">Active</span>' : ''}
                  </span>
                </div>
                <p style="font-size:0.8rem;color:var(--ink-secondary);line-height:1.38">${escapeHtml(meta.summary)}</p>
              </button>`;
          }).join('')}
        </div>

        ${activePolicy === 'custom'
          ? `<div class="custom-priority-bar" style="margin-top:12px">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <span class="badge badge-cobalt">Custom Priorities</span>
                <span style="font-size:0.82rem;color:var(--ink-secondary)">Manual 0–100 tier priority sliders are governing shortage rationing.</span>
              </div>
              <button type="button" class="btn btn-sm" id="s5-reset-lp">${iconSvg('reset', 14)} Reset to LP</button>
            </div>`
          : ''}
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('chart', 17)} Gross-to-Pocket Margin &amp; OTIF Fill by Customer Tier</h2>
            <p class="card-subtitle">Visualizing per-unit Cost-to-Serve deductions (pick-pack labor, returns, last-mile &amp; WACC DSO carry) alongside contractual 95% / 90% SLA fill thresholds.</p>
          </div>
          <span class="badge badge-neutral">Net Pocket Contrib: ${formatCompactEur(netPocketEur, 2)}</span>
        </div>
        <div id="s5-cts-chart"></div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${iconSvg('sliders', 17)} Customer Tier Priority Weights &amp; CTS Unit Economics</h2>
            <p class="card-subtitle">Drag any tier's Priority Weight (0–100) to switch into Custom Priorities, or select an automated allocation rule above.</p>
          </div>
          <span class="badge badge-neutral">D2C Share: ${formatPct((ca.d2cShareAllocated ?? 0.34) * 100, 1)}</span>
        </div>

        <div class="customer-tier-grid">
          ${(ca.tiers || []).map((tier) => {
            const heading = TIER_HEADINGS[tier.id] || tier.name;
            const gross = Number(tier.grossMarginPerUnit ?? tier.grossMarginEur ?? 0);
            const cts = Number(tier.ctsPerUnit ?? 0);
            const pocket = Number(tier.pocketMarginPerUnit ?? (gross - cts));
            const pick = Number(tier.pickLaborPerUnit ?? tier.pickPackEur ?? 0);
            const ret = Number(tier.returnsPerUnit ?? tier.returnCostEur ?? 0);
            const mileDso = Number((tier.lastMilePerUnit ?? tier.lastMileEur ?? 0) + (tier.dsoCarryPerUnit ?? 0));
            const demandU = Math.round(tier.demandUnits || 0);
            const allocU = Math.round(tier.allocatedUnits || 0);
            const fillPct = tier.fillPct ?? (demandU > 0 ? (allocU / demandU) * 100 : 100);
            const slaTarget = Number(tier.slaTargetPct || 0);
            const slaBreached = Boolean(tier.slaBreached ?? (slaTarget > 0 && fillPct + 1e-6 < slaTarget));
            const slaPen = Math.round(tier.slaPenaltyEur || 0);
            const slaShort = Math.round(tier.slaShortUnits || 0);
            const prioVal = Math.round(Number(activePrios[tier.id] ?? tier.defaultPriority ?? 50));
            const meterCls = slaBreached ? 'is-red' : fillPct < 99.5 ? 'is-amber' : '';
            const meterWidthPct = allocU <= 0 || fillPct <= 0 ? 0 : Math.max(3, Math.min(100, fillPct));

            return `
              <div class="customer-tier-card ${slaBreached ? 'is-sla-breach' : ''}">
                <div class="lever-top">
                  <strong style="font-size:0.86rem">${escapeHtml(heading)}</strong>
                  <span class="badge badge-neutral">${tier.dsoDays ?? 30}d DSO</span>
                </div>

                <div class="cts-breakdown-row">
                  <span>Gross <span style="white-space:nowrap">€${gross.toFixed(2)}/u</span> → CTS <span style="white-space:nowrap">-€${cts.toFixed(2)}/u</span> → <strong style="white-space:nowrap">Pocket €${pocket.toFixed(2)}/u</strong></span>
                </div>
                <div class="card-subtitle" style="font-variant-numeric:tabular-nums">
                  Pick €${pick.toFixed(2)} · Ret €${ret.toFixed(2)} · Mile/DSO €${mileDso.toFixed(2)}
                </div>

                <div class="meter-row">
                  <div class="meter-head">
                    <span>Allocated / Demand</span>
                    <strong class="tabular">${formatUnits(allocU)} / ${formatUnits(demandU)} (${formatPct(fillPct, 1)})</strong>
                  </div>
                  <div class="meter-track"><div class="meter-fill ${meterCls}" style="width:${meterWidthPct}%"></div></div>
                </div>

                ${slaTarget > 0
                  ? (slaBreached
                    ? `<div class="evidence-box is-weak"><strong>${iconSvg('alert', 13)} SLA Breach (&lt;${slaTarget}% OTIF)</strong> — ${formatUnits(slaShort)} u short · <strong style="white-space:nowrap">-€${formatUnits(slaPen)}</strong> chargeback.</div>`
                    : `<div class="evidence-box is-strong"><strong>${iconSvg('check', 13)} ${slaTarget}% OTIF SLA Met</strong> — €0 chargeback penalty.</div>`)
                  : `<div class="card-subtitle">No contractual OTIF penalty floor (${tier.dsoDays <= 7 ? 'fast cash conversion' : 'opportunistic clearance tier'}).</div>`}

                <div class="lever-item" style="margin-top:auto">
                  <div class="lever-top">
                    <label class="lever-label" style="font-size:0.8rem" for="s5-prio-${escapeHtml(tier.id)}">Priority Weight (0–100)</label>
                    <span class="lever-val tabular" style="font-size:0.8rem" id="s5-prio-val-${escapeHtml(tier.id)}">${prioVal}</span>
                  </div>
                  <input id="s5-prio-${escapeHtml(tier.id)}" data-cust-prio="${escapeHtml(tier.id)}" type="range" min="0" max="100" step="1" value="${prioVal}" />
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>

      <div class="card-subtle" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px">
        <button type="button" class="btn" id="s5-prev">← Stage 4: Constraints &amp; Ops</button>
        <button type="button" class="btn btn-primary" id="s5-next">Stage 6: PVM, Debate &amp; MBR ${iconSvg('chevronRight', 16)}</button>
      </div>
    </div>
  `;

  renderCustomerCtsChart(host.querySelector('#s5-cts-chart'), ca);

  host.querySelectorAll('[data-cust-policy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onDecisionChange({ customerPolicy: btn.dataset.custPolicy });
    });
  });

  host.querySelector('#s5-reset-lp')?.addEventListener('click', () => {
    onDecisionChange({
      customerPolicy: 'pocket_margin_lp',
      customerPriorities: defaultPrioritiesMap(),
    });
  });

  host.querySelectorAll('[data-cust-prio]').forEach((input) => {
    const tid = input.dataset.custPrio;
    input.addEventListener('input', (e) => {
      const v = Math.round(Number(e.target.value));
      const lbl = host.querySelector(`#s5-prio-val-${tid}`);
      if (lbl) lbl.textContent = String(v);
      activePrios[tid] = v;
      ctx.onDraftDecision?.({
        customerPolicy: 'custom',
        customerPriorities: { ...activePrios },
      });
    });
    input.addEventListener('change', (e) => {
      const focusId = e.target.id;
      onDecisionChange({
        customerPolicy: 'custom',
        customerPriorities: {
          ...activePrios,
          [tid]: Math.round(Number(e.target.value)),
        },
      });
      document.getElementById(focusId)?.focus({ preventScroll: true });
    });
  });

  host.querySelector('#s5-prev').addEventListener('click', onPrevStage);
  host.querySelector('#s5-next').addEventListener('click', onNextStage);
}
