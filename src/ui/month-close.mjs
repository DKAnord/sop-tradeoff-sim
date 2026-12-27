/**
 * ChainCraft — Month-End Actuals Reveal Modal & Recap Cards
 */

import { installDialogFocus } from './controls.mjs';
import { profitBridge } from './profit-bridge.mjs';
import { MONTH_NAMES } from '../engine/ibp-cycle.mjs';
import {
  escapeHtml, formatCompactEur, formatCompactUnits, formatEur,
  formatSignedExactEur, formatSignedPct, formatPct, formatTons,
  formatUnits, fullMonth,
} from './format.mjs';
import { buildMpRoundStandingsHtml } from './mp-hud.mjs';
import { buildRoleplayMonthRevealHtml } from './roleplay-reveal.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
import { iconSvg } from './icons.mjs';

// --- Month-Close Cards & Sections ---

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function buildMpStandingsSection(r) {
  if (!Array.isArray(r?.mpRoundStandings) || r.mpRoundStandings.length === 0) return '';
  const botEntry = r.bot
    ? { ...r.bot, cumEbtEur: r.bot.cumEbtEur ?? r.cumBotEbtSeries?.at(-1) ?? r.bot.ebtEur }
    : null;
  return buildMpRoundStandingsHtml(r.mpRoundStandings, r.mpSelfId || '', botEntry);
}

function buildModePrimarySection(r, labelPack = null) {
  const mpHtml = buildMpStandingsSection(r);
  const rpHtml = r?.roleplayReport ? buildRoleplayMonthRevealHtml(r.roleplayReport, r.rpSelfSeatIds || [], { labelPack: r?.labelPack || labelPack || null }) : '';
  return `${mpHtml}${rpHtml}`;
}

function buildWinnerRibbon(r) {
  const pEbtVal = Number(r.player?.ebtEur) || 0;
  const bEbtVal = Number(r.bot?.ebtEur) || 0;
  const delta = Math.round(r.ebtDeltaVsBotEur ?? (pEbtVal - bEbtVal));
  const pEbt = formatCompactEur(pEbtVal, 2);
  const bEbt = formatCompactEur(bEbtVal, 2);
  if (delta === 0) {
    return `<div class="mc-winner-ribbon is-tie"><span>Profit matched the computer plan</span><span class="mc-winner-meta">${pEbt} vs ${bEbt}</span></div>`;
  }
  if (delta > 0) {
    return `<div class="mc-winner-ribbon"><span>Profit exceeded the computer plan by ${formatEur(delta, 0)}</span><span class="mc-winner-meta">${pEbt} vs ${bEbt}</span></div>`;
  }
  return `<div class="mc-winner-ribbon is-loss"><span>Profit fell short of the computer plan by ${formatEur(Math.abs(delta), 0)}</span><span class="mc-winner-meta">${pEbt} vs ${bEbt}</span></div>`;
}

function buildRaceSection(r) {
  const actual = Math.max(1, Number(r.player?.actualTotal) || 0);
  const stat = Number(r.player?.statTotal) || 0;
  const sales = Number(r.salesTotal) || 0;
  const cons = Number(r.player?.consensusTotal) || 0;
  const maxU = Math.max(1, actual, stat, sales, cons);
  const errOf = (u) => ((u - actual) / actual) * 100;
  const errCls = (absErr) => (absErr <= 3 ? 'is-pos' : absErr <= 8 ? 'is-warn' : 'is-neg');
  const candidates = [
    { key: 'stat', label: 'Model', units: stat, err: errOf(stat), barCls: 'is-stat', delay: 200 },
    { key: 'sales', label: 'Sales Input', units: sales, err: errOf(sales), barCls: 'is-sales', delay: 255 },
    { key: 'cons', label: 'Plan', units: cons, err: errOf(cons), barCls: 'is-cons', delay: 310 },
  ];
  const best = Math.min(...candidates.map(c => Math.abs(c.err)));
  const closest = candidates.filter(c => Math.abs(c.err) === best);
  const callout = `Closest to demand · ${closest.map(c => c.label).join(' and ')} (${best.toFixed(1)}% error)`;

  const rows = [
    ...candidates.map((c) => {
      const pct = clamp((c.units / maxU) * 100, 3, 100).toFixed(1);
      const isWin = closest.includes(c);
      return `<div class="mc-race-row${isWin ? ' is-winner' : ''}"><div class="mc-race-meta"><span class="mc-race-label">${c.label}${isWin ? ' ★' : ''}</span><span class="mc-race-nums"><span>${formatCompactUnits(c.units)} u</span><span class="mc-race-err ${errCls(Math.abs(c.err))}">${formatSignedPct(c.err, 1)}</span></span></div><div class="mc-race-track"><div class="mc-race-fill ${c.barCls}" style="--mc-bar:${pct}%;--mc-delay:${c.delay}ms"></div></div></div>`;
    }),
    `<div class="mc-race-row is-actual"><div class="mc-race-meta"><span class="mc-race-label">Actual Demand</span><span class="mc-race-nums"><span>${formatCompactUnits(actual)} u</span><span class="mc-race-err">Actual</span></span></div><div class="mc-race-track"><div class="mc-race-fill is-actual" style="--mc-bar:${clamp((actual / maxU) * 100, 3, 100).toFixed(1)}%;--mc-delay:365ms"></div></div></div>`,
  ].join('');

  return `<section class="mc-section-card" style="--mc-delay:190ms" aria-label="Demand forecast comparison"><div class="mc-section-head"><h3 class="mc-section-title">Demand forecasts</h3><span class="mc-callout">${escapeHtml(callout)}</span></div><div class="mc-race-list">${rows}</div></section>`;
}

function polylineLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return Math.max(10, Math.ceil(len + 4));
}

function niceSparkTicks(minVal, maxVal) {
  const loRaw = Math.min(0, minVal), hiRaw = Math.max(0, maxVal);
  const rawStep = Math.max(25_000, hiRaw - loRaw) / 2;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const yMin = Math.floor(loRaw / step) * step;
  const yMax = Math.max(yMin + step * 2, Math.ceil(hiRaw / step) * step);
  return { yMin, yMax, ticks: [yMin, (yMin + yMax) / 2, yMax] };
}

function buildSparklineSection(r) {
  const pRaw = Array.isArray(r.cumPlayerEbtSeries) && r.cumPlayerEbtSeries.length ? r.cumPlayerEbtSeries : [Number(r.player?.ebtEur) || 0];
  const bRaw = Array.isArray(r.cumBotEbtSeries) && r.cumBotEbtSeries.length ? r.cumBotEbtSeries : [Number(r.bot?.ebtEur) || 0];
  const pSeries = [0, ...pRaw], bSeries = [0, ...bRaw];
  const n = Math.max(pSeries.length, bSeries.length);
  const allVals = [...pSeries, ...bSeries, 0];
  const { yMin, yMax, ticks: gridVals } = niceSparkTicks(Math.min(...allVals), Math.max(...allVals));

  const W = 320, H = 98;
  const pad = { top: 10, right: 12, bottom: 18, left: 54 };
  const plotW = W - pad.left - pad.right, plotH = H - pad.top - pad.bottom;
  const sx = (i) => pad.left + (n <= 1 ? plotW : (i / (n - 1)) * plotW);
  const sy = (v) => pad.top + plotH - ((v - yMin) / Math.max(1, yMax - yMin)) * plotH;

  const pPts = pSeries.map((v, i) => [sx(i), sy(v)]);
  const bPts = bSeries.map((v, i) => [sx(i), sy(v)]);
  const toPath = (pts) => pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const gridSvg = gridVals.map((v) => {
    const y = sy(v).toFixed(1);
    return `<line class="mc-spark-grid" x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}"/><text class="mc-spark-label" x="${pad.left - 6}" y="${(Number(y) + 4).toFixed(1)}" text-anchor="end">${formatCompactEur(v, 0)}</text>`;
  }).join('');
  const zeroSvg = yMin < 0 && yMax > 0
    ? `<line class="mc-spark-zero" x1="${pad.left}" y1="${sy(0).toFixed(1)}" x2="${W - pad.right}" y2="${sy(0).toFixed(1)}"/>`
    : '';

  const curIdx = Math.max(0, Math.min(11, r.monthIdx ?? (pRaw.length - 1)));
  const mNames = r?.fashionTelemetry?.monthNames || MONTH_NAMES;
  const xEndLbl = mNames[curIdx] || r.monthLabel || 'Month';
  const xMidSvg = pRaw.length >= 4
    ? `<text class="mc-spark-label" x="${sx(Math.floor((n - 1) / 2)).toFixed(1)}" y="${H - 4}" text-anchor="middle">${mNames[Math.floor((pRaw.length - 1) / 2)] || ''}</text>`
    : '';
  const pLast = pPts[pPts.length - 1], bLast = bPts[bPts.length - 1];
  const pFinal = pRaw[pRaw.length - 1] ?? 0, bFinal = bRaw[bRaw.length - 1] ?? 0;

  return `<section class="mc-spark-card" style="--mc-delay:225ms" aria-label="YTD cumulative EBT race">
    <div class="mc-section-head"><h3 class="mc-section-title">Year-to-date profit before tax</h3><span class="mc-race-err">€0 → ${escapeHtml(xEndLbl)}</span></div>
    <svg class="mc-spark-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative EBT: You ${formatCompactEur(pFinal, 2)} versus Computer ${formatCompactEur(bFinal, 2)}">
      ${gridSvg}${zeroSvg}
      <path class="mc-spark-line is-bot" d="${toPath(bPts)}" style="--mc-dash:${polylineLength(bPts)}"/>
      <path class="mc-spark-line is-player" d="${toPath(pPts)}" style="--mc-dash:${polylineLength(pPts)}"/>
      <circle class="mc-spark-dot" cx="${bLast[0].toFixed(1)}" cy="${bLast[1].toFixed(1)}" r="4" fill="var(--cobalt)"/>
      <circle class="mc-spark-dot" cx="${pLast[0].toFixed(1)}" cy="${pLast[1].toFixed(1)}" r="4.5" fill="var(--primary)"/>
      <text class="mc-spark-label" x="${pad.left}" y="${H - 4}" text-anchor="start">Start</text>
      ${xMidSvg}
      <text class="mc-spark-label" x="${W - pad.right}" y="${H - 4}" text-anchor="end">${escapeHtml(xEndLbl)}</text>
    </svg>
    <div class="mc-spark-legend">
      <span class="mc-legend-item"><span class="mc-legend-dot is-player"></span>You: ${formatCompactEur(pFinal, 2)}</span>
      <span class="mc-legend-item"><span class="mc-legend-dot is-bot"></span>Computer: ${formatCompactEur(bFinal, 2)}</span>
    </div>
  </section>`;
}

function buildSleeperCalloutHtml(r) {
  const mb = r?.missedBreakout;
  if (!mb?.occurred) return '';
  const title = escapeHtml(mb.title || 'Seasonal Breakout SKU');
  if (mb.captured) {
    const val = formatCompactEur(mb.bonusMarginEur ?? 0, 1);
    return `<div class="mc-takeaway-bar" style="margin-top:8px;border-color:var(--primary-border);background:var(--primary-soft)" role="status"><p class="mc-takeaway-copy" style="color:var(--ink)"><strong>Coaching note · Captured Sleeper Opportunity:</strong> &ldquo;${title}&rdquo; (~${escapeHtml(val)} est. upside kept, outside booked P&amp;L)</p><span class="badge badge-good">Cut &lt; ${Math.round(mb.cutThresholdPct ?? 0)}%</span></div>`;
  }
  const val = formatCompactEur(mb.missedMarginEur ?? 0, 1);
  const lockNote = mb.lockedOutByPriorCut ? ' · Locked out by prior cut' : '';
  return `<div class="mc-takeaway-bar" style="margin-top:8px;border-color:var(--crimson-border);background:var(--crimson-soft)" role="status"><p class="mc-takeaway-copy" style="color:var(--ink)"><strong>Coaching note · Missed Sleeper Opportunity:</strong> &ldquo;${title}&rdquo; (~${escapeHtml(val)} est. upside missed, outside booked P&amp;L${escapeHtml(lockNote)})</p><span class="badge badge-risk">Cut &ge; ${Math.round(mb.cutThresholdPct ?? 0)}%</span></div>`;
}

function buildTakeawayBarHtml(r) {
  const note = r.decisionPostMortem?.note;
  return (note ? `<p class="mc-takeaway-copy">${escapeHtml(note)}</p>` : '') + buildSleeperCalloutHtml(r);
}

function buildAttributionSection(r) {
  const rows = r.attribution?.comparisons || [];
  const alternatives = rows.map(item => `<tr><th scope="row">${escapeHtml(item.title)}</th>
    <td>${formatEur(item.alternativeEbtEur)}</td><td>${formatSignedExactEur(item.ebtImpactEur)}</td></tr>`).join('');
  return `${profitBridge(r.planProfit, r.actualProfit, 'Actual less plan')}
    ${buildTakeawayBarHtml(r)}
    ${rows.length ? `<details class="fold"><summary>What if we changed one decision?</summary>
      <p>Each row replays this month with one alternative. The last column shows our profit less that alternative.
      Effects can overlap, so adding them would double count some changes.</p>
      <table class="comparison-table"><thead><tr><th scope="col">Alternative</th><th scope="col">Profit</th><th scope="col">Our advantage</th></tr></thead>
      <tbody>${alternatives}</tbody></table></details>` : ''}`;
}

// --- Month-Close Modal ---

const SKIP_KEY = 'chaincraft-skip-recaps';

const STAMP_MAP = {
  ON_TARGET: { label: 'ON TARGET', stampCls: '', chipCls: '' },
  DEMAND_SURPRISE: { label: 'DEMAND SURPRISE', stampCls: 'is-info', chipCls: 'is-warn' },
  COST_DRIFT: { label: 'COST DRIFT', stampCls: 'is-warn', chipCls: 'is-warn' },
  EXECUTION_SLIP: { label: 'EXECUTION SLIP', stampCls: 'is-risk', chipCls: 'is-risk' },
};

export function readSkipRecapsPref() {
  try { return localStorage.getItem(SKIP_KEY) === '1'; } catch { return false; }
}

export function saveSkipRecapsPref(val) {
  try { localStorage.setItem(SKIP_KEY, val ? '1' : '0'); } catch { /* ignore */ }
}

function shortMonthOf(res, fallback) {
  const idx = res?.monthIdx;
  const fNames = res?.fashionTelemetry?.monthNames;
  if (Number.isInteger(idx) && fNames?.[idx]) return fNames[idx];
  if (res?.monthLabel || res?.player?.month) return String(res.monthLabel || res.player.month).slice(0, 3);
  if (Number.isInteger(idx) && MONTH_NAMES[idx]) return MONTH_NAMES[idx];
  return String(fallback).slice(0, 3);
}

export function buildLastMonthChip(lastResult) {
  if (!lastResult || !lastResult.player) return '';
  const meta = STAMP_MAP[lastResult.player.status] || STAMP_MAP.ON_TARGET;
  const label = escapeHtml(lastResult.monthLabel || lastResult.player.month || 'Last');
  const ebt = formatCompactEur(lastResult.player.ebtEur, 2);
  return `<button type="button" class="mc-last-chip ${meta.chipCls}" id="mc-reopen-last" aria-label="Re-open ${label} closing recap"><span class="mc-last-chip-dot" aria-hidden="true"></span><span>${label}: ${ebt}</span></button>`;
}

// Older snapshots can lack a projection. Never substitute zero for a missing plan.
function comparisonTable(r) {
  const { player: p, decisionPostMortem: log } = r;
  const row = (label, plan, actual, format, difference) => {
    const hasPlan = Number.isFinite(plan), hasActual = Number.isFinite(actual);
    return `<tr><th scope="row">${label}</th><td>${hasPlan ? format(plan) : '—'}</td>
      <td>${hasActual ? format(actual) : '—'}</td>
      <td>${hasPlan && hasActual ? difference(actual - plan) : '—'}</td></tr>`;
  };
  return `<table class="results-table" aria-label="Plan compared with simulated actuals">
    <thead><tr><th scope="col">Measure</th><th scope="col">Plan</th><th scope="col">Actual</th><th scope="col">Difference</th></tr></thead>
    <tbody>
      ${row('Profit before tax', r.planEbtEur, p.ebtEur, formatEur, formatSignedExactEur)}
      ${row('Demand (units)', p.consensusTotal, p.actualTotal, formatUnits,
        diff => (diff > 0 ? '+' : '') + formatUnits(diff))}
      ${row('Service level', log?.projectedFillPct, p.serviceLevelPct, v => formatPct(v, 1),
        diff => `${diff >= 0.05 ? '+' : ''}${Math.abs(diff) < 0.05 ? '0.0' : diff.toFixed(1)} pp`)}
    </tbody>
  </table>`;
}

function pinnedComparison({ pinned, player, planEbtEur, actualProfit }) {
  if (!pinned) return '';
  const difference = player.ebtEur - pinned.ebtEur;
  const result = difference ? `${formatEur(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} profit than` : 'The same profit as';
  return `<details class="fold pinned-result">
    <summary>${result} the pinned plan</summary>
    <p>Both plans faced the same market this month. Only the submitted plan carries forward.</p>
    <table class="results-table"><thead><tr><th scope="col">Measure</th><th scope="col">Pinned</th><th scope="col">Submitted</th></tr></thead>
      <tbody>
        <tr><th scope="row">Projected profit</th><td>${formatEur(pinned.planEbtEur)}</td><td>${formatEur(planEbtEur)}</td></tr>
        <tr><th scope="row">Actual profit</th><td>${formatEur(pinned.ebtEur)}</td><td>${formatEur(player.ebtEur)}</td></tr>
        <tr><th scope="row">Service level</th><td>${formatPct(pinned.serviceLevelPct)}</td><td>${formatPct(player.serviceLevelPct)}</td></tr>
        <tr><th scope="row">Working capital</th><td>${formatEur(pinned.workingCapitalEur)}</td><td>${formatEur(player.workingCapitalEur)}</td></tr>
      </tbody>
    </table>
    ${profitBridge(pinned.profitLines, actualProfit, 'Submitted less pinned')}
  </details>`;
}

export function renderMonthCloseModal(
  hostEl,
  monthResult,
  {
    skipRecaps = false,
    onContinue,
    onToggleSkip,
    isHistoricalView = false,
    allMonthResults = [],
    onSelectMonth = null,
    labelPack = null,
  } = {},
) {
  if (!hostEl || !monthResult || !monthResult.player) return () => {};
  hostEl._mcCleanup?.();

  const r = monthResult, p = r.player;
  const effPack = labelPack || r.labelPack || r.roleplayReport?.labelPack || null;
  const orgName = resolvePackLabel(effPack, 'orgName', '');
  const stamp = STAMP_MAP[p.status] || { label: String(p.status || 'CLOSED').replaceAll('_', ' '), stampCls: '', chipCls: '' };
  const hubCls = p.peakHubUtilPct >= 100 ? 'is-neg' : p.peakHubUtilPct >= 90 ? 'is-warn' : 'is-pos';
  const churnCls = p.churnTaxEur > 25_000 ? 'is-neg' : p.churnTaxEur > 0 ? 'is-warn' : 'is-pos';
  const trustBefore = Number(r.trustBefore ?? p.trust ?? 0), trustEnd = Number(p.trust ?? trustBefore);
  const trustDiff = Math.round(trustEnd - trustBefore), trustDiffCls = trustDiff > 0 ? 'is-pos' : trustDiff < 0 ? 'is-neg' : '';
  const trustSub = `<span class="mc-kpi-delta ${trustDiffCls}">${trustDiff > 0 ? `+${trustDiff}` : trustDiff} trust</span>${r.liquidatedUnits > 0 ? ` · ${formatCompactUnits(r.liquidatedUnits)} liq` : ''}`;
  const topNeck = (Number(r.bindingCount ?? p.bindingCount ?? 0) > 0) ? (r.topBottleneck || p.topBottleneck || null) : null;
  const slaPen = Math.round(Number(r.slaChargebackEur ?? p.slaChargebackEur ?? 0));
  const polAdv = Math.round(Number(r.policyAdvantageEur ?? p.policyAdvantageEur ?? 0));
  const fillExtra = slaPen > 0 ? ` · <span class="mc-kpi-delta is-neg nowrap">SLA -${formatCompactEur(slaPen, 1)}</span>`
    : polAdv > 0 ? ` · <span class="mc-kpi-delta is-pos nowrap">CTS +${formatCompactEur(polAdv, 1)}</span>`
      : topNeck ? ` · <span class="mc-kpi-delta is-warn">${escapeHtml(topNeck)}</span>` : '';
  const fillSub = `${fillExtra ? 'Hub' : 'Hub peak'} <span class="mc-kpi-delta ${hubCls}">${formatPct(p.peakHubUtilPct, 0)}</span>${fillExtra}`;

  const validMonths = Array.isArray(allMonthResults) ? allMonthResults.filter((m) => m && m.player) : [];
  const pos = validMonths.findIndex((m) => m === r || (m.monthIdx !== undefined && m.monthIdx === r.monthIdx));
  const canSwitch = validMonths.length > 1 && typeof onSelectMonth === 'function' && pos !== -1;
  const prevRes = canSwitch && pos > 0 ? validMonths[pos - 1] : null;
  const nextRes = canSwitch && pos < validMonths.length - 1 ? validMonths[pos + 1] : null;

  const navHtml = canSwitch
    ? `<nav class="mc-month-nav" aria-label="Closed month navigation">
        <button type="button" class="mc-nav-btn" id="mc-prev-month"${prevRes ? '' : ' disabled'} aria-label="${prevRes ? `View ${escapeHtml(prevRes.monthLabel || shortMonthOf(prevRes, 'Prev'))} closing recap` : 'No earlier closed month'}">← ${escapeHtml(prevRes ? shortMonthOf(prevRes, 'Prev') : 'Prev')}</button>
        <button type="button" class="mc-nav-btn" id="mc-next-month"${nextRes ? '' : ' disabled'} aria-label="${nextRes ? `View ${escapeHtml(nextRes.monthLabel || shortMonthOf(nextRes, 'Next'))} closing recap` : 'No later closed month'}">${escapeHtml(nextRes ? shortMonthOf(nextRes, 'Next') : 'Next')} →</button>
      </nav>`
    : '';

  const hasRoleplay = Boolean(r.roleplayReport);
  const hasArena = Array.isArray(r.mpRoundStandings) && r.mpRoundStandings.length > 0;
  const hasTabs = hasRoleplay || hasArena;
  let activeTab = isHistoricalView && hostEl._mcActiveTab === 'impact' ? 'impact' : 'primary';
  hostEl._mcActiveTab = activeTab;

  const tab1Label = hasRoleplay ? 'Team decisions' : 'Round standings';
  const impactPaneInner = `<section class="effect-summary"><h3>Profit variance</h3>
    ${buildAttributionSection(r)}</section>
    <details class="fold"><summary>Forecast and computer comparison</summary>
      ${buildWinnerRibbon(r)}<div class="mc-body-grid">${buildRaceSection(r)}${buildSparklineSection(r)}</div>
    </details>`;
  const bodyHtml = hasTabs
    ? `<div class="mc-view-tabs" role="tablist" aria-label="Closing breakdown views">
        <button type="button" class="mc-view-tab${activeTab === 'primary' ? ' is-active' : ''}" id="mc-tab-primary" role="tab" aria-selected="${activeTab === 'primary'}" aria-controls="mc-pane-primary" data-mc-tab="primary"><kbd class="mc-tab-kbd">1</kbd><span>${tab1Label}</span></button>
        <button type="button" class="mc-view-tab${activeTab === 'impact' ? ' is-active' : ''}" id="mc-tab-impact" role="tab" aria-selected="${activeTab === 'impact'}" aria-controls="mc-pane-impact" data-mc-tab="impact"><kbd class="mc-tab-kbd">2</kbd><span>Profit and forecasts</span></button>
      </div>
      <div class="mc-tab-pane" id="mc-pane-primary" role="tabpanel" aria-labelledby="mc-tab-primary"${activeTab !== 'primary' ? ' hidden' : ''}>${buildModePrimarySection(r, labelPack || null)}${buildTakeawayBarHtml(r)}</div>
      <div class="mc-tab-pane" id="mc-pane-impact" role="tabpanel" aria-labelledby="mc-tab-impact"${activeTab !== 'impact' ? ' hidden' : ''}>${impactPaneInner}</div>`
    : impactPaneInner;

  const totalMonths = r.horizonMonths === 6 ? 6 : 12;
  const eyebrowTxt = `${orgName ? `${escapeHtml(orgName)} · ` : ''}Month ${(r.monthIdx ?? 0) + 1} of ${totalMonths} · ${isHistoricalView ? 'Saved simulation' : 'Simulated results'}`;
  const ctaHtml = isHistoricalView
    ? 'Close Recap'
    : `${r.isFinalMonth ? 'Review the year' : `Continue to ${escapeHtml(fullMonth(r.nextMonthLabel || 'next month'))}`} ${iconSvg('arrowRight', 16)}`;
  const histHintHtml = isHistoricalView
    ? `<span class="mc-nav-hint">${canSwitch ? `Use ← / → for months${hasTabs ? ' · 1 / 2 for views' : ''}` : 'Historical closing snapshot'}</span>`
    : (hasTabs ? '<span class="mc-nav-hint">Keys 1 / 2 switch views</span>' : '');

  const preservedOpener = hostEl._mcOpener || (typeof document !== 'undefined' ? document.activeElement : null);
  hostEl._mcOpener = preservedOpener;
  const preferredFocusId = hostEl._mcFocusId || '';
  delete hostEl._mcFocusId;

  hostEl.innerHTML = `<div class="mc-backdrop" data-mc-backdrop="1">
    <div class="mc-sheet" role="dialog" aria-modal="true" aria-labelledby="mc-title" tabindex="-1">
      <header class="mc-header">
        <div class="mc-title-wrap"><span class="mc-eyebrow">${eyebrowTxt}</span><h2 class="mc-title" id="mc-title">${escapeHtml(fullMonth(r.monthLabel || p.month || 'Month'))} results</h2></div>
        <div class="mc-stamp-wrap">${navHtml}<span class="mc-stamp ${stamp.stampCls}">${escapeHtml(stamp.label)}</span><button type="button" class="btn btn-sm" id="mc-close-btn" aria-label="Close results">×</button></div>
      </header>
      ${comparisonTable(r)}
      ${pinnedComparison(r)}
      ${r.stockoutUnits ? `<p class="shipping-note"><strong>${formatUnits(r.stockoutUnits)} units unfilled.</strong>
        ${r.shippingCapacity < r.sellableUnits
          ? `The network could ship ${formatUnits(r.shippingCapacity)} of ${formatUnits(r.sellableUnits)} sellable units.`
          : `Only ${formatUnits(r.sellableUnits)} units were available for sale.`}</p>` : ''}
      <div class="actuals-notes">
        ${r.fashionTelemetry?.fashionFlow ? `<span>Automated hub load <b>${formatPct(r.fashionTelemetry.fashionFlow.autoWaveUtilPct, 1)}</b></span>
          <span>Overflow handling <b>${formatEur(r.manualOverflowCostEur)}</b></span>` : ''}
        <span>${fillSub}</span><span>Freight <b>${formatTons(p.co2Tonnes, 1)} CO₂e</b></span>
        <span>Late changes <b class="mc-kpi-delta ${churnCls}">${formatEur(p.churnTaxEur)}</b></span>
        <span>Trust <b>${Math.round(trustEnd)}/100</b> (${trustSub})</span>
      </div>
      ${bodyHtml}
      <footer class="mc-footer">
        <label class="mc-skip-row" for="mc-skip-toggle"${(isHistoricalView || Boolean(r?.roleplayReport)) ? ' hidden' : ''}><input id="mc-skip-toggle" type="checkbox" ${skipRecaps ? 'checked' : ''} /><span>Skip future recaps</span></label>
        ${histHintHtml}
        <button type="button" class="mc-continue-btn" id="mc-continue-btn">${ctaHtml}</button>
      </footer>
    </div>
  </div>`;

  const backdrop = hostEl.querySelector('.mc-backdrop');
  const sheetEl = hostEl.querySelector('.mc-sheet');
  const continueBtn = hostEl.querySelector('#mc-continue-btn');
  const skipToggle = hostEl.querySelector('#mc-skip-toggle');
  const prevBtn = hostEl.querySelector('#mc-prev-month');
  const nextBtn = hostEl.querySelector('#mc-next-month');

  const setTab = (tabId, focusTab = false) => {
    if (!hasTabs || (tabId !== 'primary' && tabId !== 'impact')) return;
    activeTab = tabId;
    hostEl._mcActiveTab = tabId;
    hostEl.querySelectorAll('[data-mc-tab]').forEach((btn) => {
      const sel = btn.dataset.mcTab === tabId;
      btn.classList.toggle('is-active', sel);
      btn.setAttribute('aria-selected', String(sel));
      btn.setAttribute('tabindex', sel ? '0' : '-1');
      if (focusTab && sel) btn.focus({ preventScroll: true });
    });
    const p1 = hostEl.querySelector('#mc-pane-primary'), p2 = hostEl.querySelector('#mc-pane-impact');
    if (p1) p1.hidden = tabId !== 'primary';
    if (p2) p2.hidden = tabId !== 'impact';
    if (sheetEl) sheetEl.scrollTop = 0;
  };
  hostEl.querySelectorAll('[data-mc-tab]').forEach((btn) => {
    btn.setAttribute('tabindex', btn.dataset.mcTab === activeTab ? '0' : '-1');
    btn.addEventListener('click', () => setTab(btn.dataset.mcTab));
  });

  let closed = false;
  let trapCleanup = () => {};
  const switchMonth = (targetRes, fallbackPos, focusId = '') => {
    if (closed || !targetRes || typeof onSelectMonth !== 'function') return;
    const targetIdx = Number.isInteger(targetRes.monthIdx) ? targetRes.monthIdx : fallbackPos;
    if (focusId) hostEl._mcFocusId = focusId;
    trapCleanup({ restoreFocus: false });
    if (hostEl._mcCleanup === cleanup) delete hostEl._mcCleanup;
    onSelectMonth(targetIdx, targetRes);
  };
  const closeAndContinue = () => {
    if (closed) return;
    closed = true;
    delete hostEl._mcActiveTab;
    delete hostEl._mcFocusId;
    delete hostEl._mcOpener;
    trapCleanup({ restoreFocus: true });
    if (hostEl._mcCleanup === cleanup) delete hostEl._mcCleanup;
    onContinue?.();
  };
  const keyFilter = (e) => {
    if (e.key === 'Tab' || e.key === 'Escape') return false;
    if (e.altKey || e.ctrlKey || e.metaKey) return true;
    if (e.key === '1' || e.key === '2') {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.();
      if (hasTabs) setTab(e.key === '1' ? 'primary' : 'impact');
      return true;
    }
    if (e.key === 'd' || e.key === 'D' || e.key === 't' || e.key === 'T' || e.key === 'g' || e.key === 'G') {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.();
      return true;
    }
    if (hasTabs && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target?.closest?.('.mc-view-tabs')) {
      e.preventDefault(); e.stopPropagation();
      setTab(activeTab === 'primary' ? 'impact' : 'primary', true);
      return true;
    }
    if (canSwitch && e.key === 'ArrowLeft' && e.target?.closest?.('.mc-month-nav')) {
      if (prevRes) { e.preventDefault(); e.stopPropagation(); switchMonth(prevRes, pos - 1, 'mc-prev-month'); }
      return true;
    }
    if (canSwitch && e.key === 'ArrowRight' && e.target?.closest?.('.mc-month-nav')) {
      if (nextRes) { e.preventDefault(); e.stopPropagation(); switchMonth(nextRes, pos + 1, 'mc-next-month'); }
      return true;
    }
    if (e.key === 'Enter') {
      if (e.target?.closest?.('button, summary, .mc-skip-row, .mc-view-tabs')) return true;
      e.preventDefault(); e.stopPropagation(); closeAndContinue();
      return true;
    }
    return false;
  };
  let initialEl = continueBtn;
  if (preferredFocusId === 'mc-prev-month') initialEl = (!prevBtn?.disabled && prevBtn) || (!nextBtn?.disabled && nextBtn) || continueBtn;
  else if (preferredFocusId === 'mc-next-month') initialEl = (!nextBtn?.disabled && nextBtn) || (!prevBtn?.disabled && prevBtn) || continueBtn;
  trapCleanup = installDialogFocus(hostEl, sheetEl, {
    onEscape: closeAndContinue,
    initialFocusEl: initialEl,
    restoreTarget: preservedOpener,
    keyFilter,
  });
  const cleanup = () => {
    trapCleanup({ restoreFocus: false });
    if (hostEl._mcCleanup === cleanup) delete hostEl._mcCleanup;
  };

  hostEl._mcCleanup = cleanup;
  backdrop?.addEventListener('click', (e) => { if (e.target === backdrop) closeAndContinue(); });
  hostEl.querySelector('#mc-close-btn')?.addEventListener('click', closeAndContinue);
  continueBtn?.addEventListener('click', closeAndContinue);
  skipToggle?.addEventListener('change', (e) => onToggleSkip?.(Boolean(e.target.checked)));
  prevBtn?.addEventListener('click', () => switchMonth(prevRes, pos - 1, 'mc-prev-month'));
  nextBtn?.addEventListener('click', () => switchMonth(nextRes, pos + 1, 'mc-next-month'));
  return cleanup;
}
