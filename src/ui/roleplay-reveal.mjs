/**
 * ChainCraft — Role-Play Month-End Cross-Silo Ripple Matrix & Year-End Organizational Debrief
 * Pure ESM HTML builders teaching how locally rational silo incentives collide vs. align under Control Tower visibility.
 */

import { SEAT_IDS, getRoleplaySeatsForDomain } from '../engine/roleplay-silos.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
import {
  escapeHtml, formatCompactEur, formatPct, formatSignedEur, formatSignedPp,
} from './format.mjs';
import { iconSvg } from './icons.mjs';

const CANONICAL_SEATS = ['portfolio', 'sales', 'operations', 'logistics', 'customer'];
const FALLBACK_SEATS = Object.freeze({
  portfolio: { num: 1, shortTitle: 'Assortment', title: 'Assortment & Merchandising Lead' },
  sales: { num: 2, shortTitle: 'Commercial', title: 'Commercial & Sales VP' },
  operations: { num: 3, shortTitle: 'Supply Ops', title: 'Manufacturing & Supply Ops VP' },
  logistics: { num: 4, shortTitle: 'Logistics', title: 'Logistics & Network Director' },
  customer: { num: 5, shortTitle: 'Customer & CTS', title: 'Customer & Key-Account VP' },
});

const OPS_SHORT = {
  overtime_3pl: 'Authorize Overtime & 3PL',
  air_nearshore: 'Nearshore & Air-Bridge Flex',
  rebalance_smooth: 'Pre-Build & Rebalance DCs',
  ration_defer: 'Shortage Triage (Defer & Cap)',
};
const NPI_SHORT = { full_launch: 'Full NPI Drop', phased_focus: 'Phased Top-Doors', defer_hold: 'Defer NPI' };
const PREPACK_SHORT = { flexible_eaches: 'Flex Eaches', balanced_packs: 'Balanced Packs', strict_prepack: 'Strict Pre-Pack' };
const CTS_SHORT = { fair_share: 'Pro-Rata Fair Share', pocket_margin_lp: 'Pocket-Margin LP', sla_shield: 'Wholesale SLA Shield', d2c_cash_first: 'D2C Cash First', custom: 'Custom Tier Priorities' };

function resolveSeatInfo(seatId, idxHint = 0, domainId = 'consumer_goods', labelPack = null) {
  const order = Array.isArray(SEAT_IDS) && SEAT_IDS.length === 5 ? SEAT_IDS : CANONICAL_SEATS;
  const pos = order.indexOf(seatId);
  const base = FALLBACK_SEATS[seatId] || { num: (pos >= 0 ? pos : idxHint) + 1, shortTitle: seatId, title: seatId };
  const seatMap = getRoleplaySeatsForDomain(domainId);
  const eng = Array.isArray(seatMap) ? seatMap.find((s) => s?.id === seatId) : seatMap?.[seatId];
  const baseShort = eng?.shortTitle || base.shortTitle;
  const baseTitle = eng?.title || base.title;
  return {
    id: seatId,
    num: pos >= 0 ? pos + 1 : base.num,
    shortTitle: resolvePackLabel(labelPack, `seats.${seatId}`, baseShort),
    title: resolvePackLabel(labelPack, `seats.${seatId}`, baseTitle),
  };
}

export function formatSeatPatchSummary(seatId, patch = {}, domainId = 'consumer_goods') {
  if (!patch || typeof patch !== 'object') return 'Standard baseline plan';
  const isFashion = domainId === 'fashion_house';
  if (seatId === 'portfolio') {
    const clr = isFashion || Number(patch.skuClearancePct) > 0 ? ` · ${Math.round(Number(patch.skuClearancePct) || 0)}% Clear` : '';
    return `${Math.round(Number(patch.tailCutPct) || 0)}% SKU cut · ${NPI_SHORT[patch.npiGate] || 'Full NPI'} · ${PREPACK_SHORT[patch.prepackRatio] || 'Balanced Packs'}${clr}`;
  }
  if (seatId === 'sales') {
    const mdl = String(patch.modelId || 'ensemble').replace('_', ' ').toUpperCase();
    const md = patch.markdownAction === 'clearance' ? 'End-of-Season -30%' : patch.markdownAction === 'targeted' ? 'Tactical Promo -15%' : 'Hold List Price';
    return `${mdl} · ${Math.round(Number(patch.salesWeightPct ?? 40))}% Sales · ${patch.autoDebias ? 'Debias On' : 'Debias Off'} · ${md}`;
  }
  if (seatId === 'operations') {
    return `${patch.opsResponseId ? (OPS_SHORT[patch.opsResponseId] || patch.opsResponseId) : 'Hold Baseline (€0 flex)'} · ${Math.round(Number(patch.pullForwardPct) || 0)}% Pull-Fwd`;
  }
  if (seatId === 'logistics') {
    const air = Math.round(Number(patch.airChasePct) || 0);
    const hub = Math.round(Number(patch.hubShiftPct) || 0);
    const off = isFashion || Number(patch.proactiveOffloadPct) > 0 ? ` · ${Math.round(Number(patch.proactiveOffloadPct) || 0)}% Offload` : '';
    return `${air === 0 ? '0% Ocean Base' : `${air}% Air Surge`} · ${hub > 0 ? '+' : ''}${hub}% Hub Shift${off}`;
  }
  return seatId === 'customer' ? (CTS_SHORT[patch.customerPolicy] || 'Pro-Rata Fair Share') : 'Functional plan locked';
}

function normalizeSeatArray(rawSeats) {
  if (Array.isArray(rawSeats)) return rawSeats;
  if (rawSeats && typeof rawSeats === 'object') {
    const order = Array.isArray(SEAT_IDS) && SEAT_IDS.length === 5 ? SEAT_IDS : CANONICAL_SEATS;
    return order.map((id) => (rawSeats[id] ? { seatId: id, ...rawSeats[id] } : null)).filter(Boolean);
  }
  return [];
}

function normalizePhaseStats(rawGroup, altStats = null) {
  const arr = Array.isArray(rawGroup) ? rawGroup : (Array.isArray(rawGroup?.months) ? rawGroup.months : null);
  const meta = (!Array.isArray(rawGroup) && rawGroup && typeof rawGroup === 'object') ? rawGroup : (altStats || {});
  const count = Number.isFinite(Number(meta.count ?? meta.monthCount)) ? Number(meta.count ?? meta.monthCount) : (arr ? arr.length : 0);
  const avgOf = (fn) => (arr && arr.length > 0 ? arr.reduce((s, x) => s + (Number(fn(x)) || 0), 0) / arr.length : 0);
  const sumOf = (fn) => (arr && arr.length > 0 ? arr.reduce((s, x) => s + (Number(fn(x)) || 0), 0) : 0);
  const totalSlaEur = Number(meta.totalSlaChargebacksEur ?? meta.slaChargebackEur ?? sumOf((x) => x.slaChargebackEur)) || 0;
  const totalChurnEur = Number(meta.totalChurnTaxEur ?? meta.churnTaxEur ?? sumOf((x) => x.churnTaxEur)) || 0;
  return {
    count,
    avgEbtEur: Number(meta.avgEbtEur ?? meta.avgMonthlyEbtEur ?? meta.avgCompanyEbtEur ?? avgOf((x) => x.companyEbtEur ?? x.ebtEur)) || 0,
    avgBotEbtEur: Number(meta.avgBotEbtEur ?? avgOf((x) => x.botEbtEur)) || 0,
    avgFillPct: Number(meta.avgServiceLevelPct ?? meta.avgFillPct ?? meta.serviceLevelPct ?? avgOf((x) => x.serviceLevelPct)) || 0,
    totalSlaEur,
    avgSlaEur: Number(meta.avgSlaChargebackEur ?? meta.avgSlaEur ?? (count > 0 ? totalSlaEur / count : 0)) || 0,
    totalChurnEur,
    avgChurnEur: Number(meta.avgChurnTaxEur ?? meta.avgChurnEur ?? (count > 0 ? totalChurnEur / count : 0)) || 0,
  };
}

export function buildRoleplayMonthRevealHtml(roleplayReport, selfSeatIds = [], { domainId = null, labelPack = null } = {}) {
  if (!roleplayReport || typeof roleplayReport !== 'object') return '';
  const effDomain = domainId || roleplayReport.domainId || 'consumer_goods';
  const effPack = labelPack || roleplayReport.labelPack || null;
  const isFashion = effDomain === 'fashion_house';
  const selfSet = new Set(Array.isArray(selfSeatIds) ? selfSeatIds : [selfSeatIds].filter(Boolean));
  const col = roleplayReport.collision || {};
  const sev = col.severity === 'risk' ? 'risk' : col.severity === 'warn' ? 'warn' : 'good';
  const bannerCls = sev === 'risk' ? ' is-risk' : sev === 'warn' ? ' is-warn' : '';
  const visTag = roleplayReport.fogActive
    ? `<span class="badge badge-warn">${isFashion ? '🔒 AW Decoupled Planning' : '🔒 Siloed Fog Month'}</span>`
    : `<span class="badge badge-good">${isFashion ? '🔓 Integrated IBP Control Tower' : '🔓 Control Tower Month'}</span>`;

  const seatRows = normalizeSeatArray(roleplayReport.seatReports || roleplayReport.resolvedSeats || roleplayReport.seats);
  const tableRowsHtml = seatRows.map((sr, idx) => {
    const sid = sr.seatId || sr.id || CANONICAL_SEATS[idx] || 'sales';
    const info = resolveSeatInfo(sid, idx, effDomain, effPack);
    const isMe = Boolean(sr.isSelf || selfSet.has(sid));
    const isAi = Boolean(sr.isAi ?? (!isMe && /^AI\b/i.test(String(sr.holderName || ''))));
    const holderName = sr.holderName || sr.playerName || (isMe ? 'You' : `AI ${info.shortTitle}`);
    const callText = sr.callSummary || sr.decisionSummary || sr.summary || formatSeatPatchSummary(sid, sr.patch, effDomain);
    const whyText = sr.rationaleText || sr.rationale || sr.rationaleLabel || '';
    const localScore = Math.round(Number(sr.localRoleScore ?? sr.localScore ?? sr.localRoleKpi?.score ?? 82));
    const localBadgeCls = localScore >= 75 ? 'badge-good' : localScore >= 60 ? 'badge-warn' : 'badge-risk';
    const rippleEur = Number(sr.enterpriseRippleEur ?? sr.ebtRippleEur ?? sr.rippleEur ?? 0);
    const verdict = sr.rippleVerdict || (rippleEur < -2_500 ? (localScore >= 75 ? 'silo_tension' : 'drag') : 'aligned');
    const verdictBadge = verdict === 'silo_tension'
      ? '<span class="badge badge-risk">Locally Rational · Hurt System</span>'
      : verdict === 'drag'
        ? '<span class="badge badge-warn">System Drag</span>'
        : '<span class="badge badge-good">Aligned</span>';
    const holderTag = isMe ? '<span class="mp-you-tag">(You)</span>' : isAi ? '<span class="badge badge-neutral">AI</span>' : '';

    return `<tr${isMe ? ' class="mp-row-self"' : ''}>
      <td><strong>${info.num}. ${escapeHtml(sr.shortTitle || info.shortTitle)}</strong><div class="card-subtitle">${escapeHtml(holderName)} ${holderTag}</div></td>
      <td class="rp-wrap-cell"><strong>${escapeHtml(callText)}</strong>${whyText ? `<span class="rp-why-quote">“${escapeHtml(whyText)}”</span>` : ''}</td>
      <td><span class="badge ${localBadgeCls}">${localScore} / 100</span></td>
      <td><div class="rp-ripple-cell"><strong>${formatSignedEur(rippleEur)}</strong>${verdictBadge}</div></td>
    </tr>`;
  }).join('');

  const colTitle = col.title || (sev === 'good' ? 'Synchronized IBP Alignment' : 'Cross-Silo Incentive Friction');
  const colSummary = col.summary || 'Functional calls interacted across upstream supply and downstream customer SLAs.';
  const colTakeaway = col.takeaway || 'Compare each seat’s green local KPI against its true enterprise EBT ripple below.';

  return `<section class="mc-section-card rp-reveal-section" aria-label="Cross-silo role-play ripple matrix">
    <div class="rp-collision-banner${bannerCls}">
      <div class="mc-section-head"><strong class="rp-collision-title">${iconSvg(sev === 'good' ? 'check' : 'alert', 16)} ${escapeHtml(colTitle)}</strong>${visTag}</div>
      <p class="rp-collision-copy">${escapeHtml(colSummary)}</p>
      <p class="rp-collision-takeaway"><strong>Organizational Takeaway:</strong> ${escapeHtml(colTakeaway)}</p>
    </div>
    <div class="table-scroll">
      <table class="data-table rp-ripple-table">
        <thead><tr><th>Seat &amp; Holder</th><th class="rp-left-cell">Call Made &amp; Stated "Why"</th><th>Local Role KPI</th><th>Enterprise EBT Ripple</th></tr></thead>
        <tbody>${tableRowsHtml}</tbody>
      </table>
    </div>
  </section>`;
}

export function buildRoleplayYearDebriefHtml(
  roleplaySummary,
  { isHost = false, isMultiplayer = false, selfSeatIds = [], domainId = null, labelPack = null } = {},
) {
  if (!roleplaySummary || typeof roleplaySummary !== 'object') return '';
  const effDomain = domainId || roleplaySummary.domainId || 'consumer_goods';
  const effPack = labelPack || roleplaySummary.labelPack || null;
  const isFashion = effDomain === 'fashion_house';
  const selfSet = new Set(Array.isArray(selfSeatIds) ? selfSeatIds : [selfSeatIds].filter(Boolean));
  const siloed = normalizePhaseStats(
    roleplaySummary.siloedMonths ?? roleplaySummary.siloed ?? roleplaySummary.act1,
    roleplaySummary.siloedSummary || roleplaySummary.siloedStats,
  );
  const integrated = normalizePhaseStats(
    roleplaySummary.integratedMonths ?? roleplaySummary.integrated ?? roleplaySummary.act2,
    roleplaySummary.integratedSummary || roleplaySummary.integratedStats,
  );

  let comparisonCardHtml = '';
  if (siloed.count > 0 && integrated.count > 0) {
    const ebtLift = integrated.avgEbtEur - siloed.avgEbtEur;
    const fillLift = integrated.avgFillPct - siloed.avgFillPct;
    const slaDelta = integrated.avgSlaEur - siloed.avgSlaEur;
    const churnDelta = integrated.avgChurnEur - siloed.avgChurnEur;
    const cmpHeading = isFashion
      ? 'Act I (AW Aug–Jan — Decoupled Planning) vs. Act II (SS Feb–Jul — Integrated IBP Control Tower)'
      : 'Act I: Siloed Fog vs. Act II: Integrated Control Tower';
    const act1Lbl = isFashion ? '🔒 Act I · AW Aug–Jan — Decoupled Planning' : '🔒 Act I · Siloed Information Fog';
    const act2Lbl = isFashion ? '🔓 Act II · SS Feb–Jul — Integrated IBP Control Tower' : '🔓 Act II · Integrated Control Tower';
    comparisonCardHtml = `<section class="card" aria-label="${escapeHtml(cmpHeading)}">
      <div class="card-head">
        <div>
          <h2 class="card-title">${iconSvg('scale', 18)} ${escapeHtml(cmpHeading)}</h2>
          <p class="card-subtitle">Same company, same functional seats — comparing departmental blind spots (${siloed.count} mo) against shared end-to-end visibility (${integrated.count} mo).</p>
        </div>
        <span class="badge ${ebtLift >= 0 ? 'badge-good' : 'badge-cobalt'}">Act II Avg EBT ${formatSignedEur(ebtLift)}/mo</span>
      </div>
      <div class="rp-act-compare-grid">
        <article class="rp-act-card is-fog">
          <div class="rp-card-top"><strong>${act1Lbl}</strong><span class="badge badge-warn">${siloed.count} ${siloed.count === 1 ? 'Month' : 'Months'}</span></div>
          <div class="rp-metrics-grid">
            <div class="rp-vis-metric"><span class="rp-vis-label">Avg Monthly EBT</span><span class="rp-vis-val">${formatCompactEur(siloed.avgEbtEur, 2)}</span></div>
            <div class="rp-vis-metric"><span class="rp-vis-label">Avg Fill Rate</span><span class="rp-vis-val">${formatPct(siloed.avgFillPct, 1)}</span></div>
            <div class="rp-vis-metric"><span class="rp-vis-label">Avg SLA Chargebacks</span><span class="rp-vis-val">${formatCompactEur(siloed.avgSlaEur, 1)}/mo</span></div>
            <div class="rp-vis-metric"><span class="rp-vis-label">Avg Late-Churn Tax</span><span class="rp-vis-val">${formatCompactEur(siloed.avgChurnEur, 1)}/mo</span></div>
          </div>
        </article>
        <article class="rp-act-card is-tower">
          <div class="rp-card-top"><strong>${act2Lbl}</strong><span class="badge badge-good">${integrated.count} ${integrated.count === 1 ? 'Month' : 'Months'}</span></div>
          <div class="rp-metrics-grid">
            <div class="rp-vis-metric is-good"><span class="rp-vis-label">Avg Monthly EBT</span><span class="rp-vis-val">${formatCompactEur(integrated.avgEbtEur, 2)} <span class="badge badge-good">${formatSignedEur(ebtLift)}</span></span></div>
            <div class="rp-vis-metric is-good"><span class="rp-vis-label">Avg Fill Rate</span><span class="rp-vis-val">${formatPct(integrated.avgFillPct, 1)} <span class="badge badge-good">${formatSignedPp(fillLift, 1)}</span></span></div>
            <div class="rp-vis-metric"><span class="rp-vis-label">Avg SLA Chargebacks</span><span class="rp-vis-val">${formatCompactEur(integrated.avgSlaEur, 1)}/mo (${formatSignedEur(slaDelta)})</span></div>
            <div class="rp-vis-metric"><span class="rp-vis-label">Avg Late-Churn Tax</span><span class="rp-vis-val">${formatCompactEur(integrated.avgChurnEur, 1)}/mo (${formatSignedEur(churnDelta)})</span></div>
          </div>
        </article>
      </div>
    </section>`;
  } else {
    const active = siloed.count > 0 ? siloed : integrated;
    const isAllFog = siloed.count > 0;
    const ebtVsBot = active.avgEbtEur - active.avgBotEbtEur;
    comparisonCardHtml = `<section class="card" aria-label="Full-Year Role-Play Organizational Summary">
      <div class="card-head">
        <div>
          <h2 class="card-title">${iconSvg('network', 18)} ${isAllFog ? '🔒 Full-Year Siloed Fog Table vs. Shadow Integrated OR Bot' : '🔓 Full-Year Control Tower Table vs. Shadow Integrated OR Bot'}</h2>
          <p class="card-subtitle">12-month functional role-play outcome across all 5 IBP seats benchmarked against the fully coordinated OR Optimizer.</p>
        </div>
        <span class="badge ${ebtVsBot >= 0 ? 'badge-good' : 'badge-warn'}">${formatSignedEur(ebtVsBot)}/mo vs OR Bot</span>
      </div>
      <div class="portfolio-kpi-row">
        <div class="kpi-card"><div class="kpi-label">Avg Monthly Team EBT</div><div class="kpi-value">${formatCompactEur(active.avgEbtEur, 2)}</div><div class="kpi-foot">OR Bot ${formatCompactEur(active.avgBotEbtEur, 2)}/mo</div></div>
        <div class="kpi-card"><div class="kpi-label">Avg Service Fill</div><div class="kpi-value">${formatPct(active.avgFillPct, 1)}</div><div class="kpi-foot">${active.count} closed months</div></div>
        <div class="kpi-card"><div class="kpi-label">12-Mo SLA Chargebacks</div><div class="kpi-value">${formatCompactEur(active.totalSlaEur, 2)}</div><div class="kpi-foot">Key-Account 95% OTIF floor</div></div>
        <div class="kpi-card"><div class="kpi-label">12-Mo Late-Churn Tax</div><div class="kpi-value">${formatCompactEur(active.totalChurnEur, 2)}</div><div class="kpi-foot">Frozen-window order swings</div></div>
      </div>
    </section>`;
  }

  const rawSeats = normalizeSeatArray(roleplaySummary.seatSummaries || roleplaySummary.perSeat || roleplaySummary.seats || []);
  const seatRowsHtml = rawSeats.map((s, idx) => {
    const sid = s.seatId || s.id || CANONICAL_SEATS[idx] || 'sales';
    const info = resolveSeatInfo(sid, idx, effDomain, effPack);
    const isMe = Boolean(s.isSelf || selfSet.has(sid));
    const avgLocal = Math.round(Number(s.avgLocalRoleScore ?? s.localRoleScore ?? 82));
    const cumRipple = Number(s.cumEnterpriseRippleEur ?? s.enterpriseRippleEur ?? 0);
    const collisions = Math.round(Number(s.siloTensionCount ?? s.collisionCount ?? 0));
    const lesson = s.empathyLesson || s.organizationalLesson || s.lesson || 'Functional mandate shaped cross-stage trade-offs.';
    const colBadge = collisions > 0
      ? `<span class="badge ${collisions >= 3 ? 'badge-risk' : 'badge-warn'}">${collisions} ${collisions === 1 ? 'collision' : 'collisions'}</span>`
      : '<span class="badge badge-good">0 collisions</span>';

    return `<tr${isMe ? ' class="mp-row-self"' : ''}>
      <td><strong>${info.num}. ${escapeHtml(resolvePackLabel(effPack, `seats.${sid}`, s.title || info.title))}</strong><div class="card-subtitle">${escapeHtml(s.holderName || info.shortTitle)}${isMe ? ' <span class="mp-you-tag">(You)</span>' : ''}</div></td>
      <td><span class="badge ${avgLocal >= 75 ? 'badge-good' : 'badge-neutral'}">${avgLocal} / 100</span></td>
      <td><strong style="color:${cumRipple < -5_000 ? 'var(--crimson-ink)' : 'var(--primary-ink)'}">${formatSignedEur(cumRipple)}</strong></td>
      <td>${colBadge}</td>
      <td class="rp-wrap-cell">${escapeHtml(lesson)}</td>
    </tr>`;
  }).join('');

  const hostHint = isMultiplayer && !isHost ? '<span class="badge badge-neutral">Swap seat or ask Host to launch rematch</span>' : '';
  return `<div class="rp-debrief-stack">
    ${comparisonCardHtml}
    <section class="card" aria-label="5-Seat Organizational Empathy and Alignment Scorecard">
      <div class="card-head">
        <div>
          <h2 class="card-title">${iconSvg('users', 18)} 5-Seat Organizational Empathy &amp; Alignment Scorecard</h2>
          <p class="card-subtitle">Notice how seats can earn high Local Role KPIs (80–95/100) while creating negative Enterprise EBT ripples under siloed fog — empathy comes from seeing the incentive structure.</p>
        </div>
        <div class="preset-row">${hostHint}<button type="button" class="btn btn-primary" id="rp-rematch-btn">${iconSvg('spark', 15)} Play Another Role / Rematch Team →</button></div>
      </div>
      <div class="table-scroll">
        <table class="data-table rp-empathy-table">
          <thead><tr><th>Functional Seat &amp; Holder</th><th>Avg Local Role Score</th><th>12-Mo Enterprise Ripple €</th><th>Silo Collisions</th><th class="rp-left-cell">Organizational Lesson</th></tr></thead>
          <tbody>${seatRowsHtml}</tbody>
        </table>
      </div>
    </section>
  </div>`;
}
