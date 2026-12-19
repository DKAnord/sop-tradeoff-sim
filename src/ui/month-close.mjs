/**
 * ChainCraft — Month-End Actuals Reveal Modal & Re-Open Chip
 * Pure ESM + inline SVG sparkline + reduced-motion-aware rAF KPI roll-up.
 */

import { MONTH_NAMES } from '../engine/ibp-cycle.mjs';
import { iconSvg } from './icons.mjs';
import {
  escapeHtml, formatCompactEur, formatCompactUnits, formatEur,
  formatPct, formatSignedEur, formatSignedPct, formatTons, formatUnits,
} from './format.mjs';

const SKIP_KEY = 'chaincraft-skip-recaps';
const COUNT_MS = 520;

const STAMP_MAP = {
  ON_TARGET: { label: 'ON TARGET', stampCls: '', chipCls: '' },
  DEMAND_SURPRISE: { label: 'DEMAND SURPRISE', stampCls: 'is-info', chipCls: 'is-warn' },
  COST_DRIFT: { label: 'COST DRIFT', stampCls: 'is-warn', chipCls: 'is-warn' },
  EXECUTION_SLIP: { label: 'EXECUTION SLIP', stampCls: 'is-risk', chipCls: 'is-risk' },
};

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

function prefersReducedMotion() {
  try {
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

export function readSkipRecapsPref() {
  try { return localStorage.getItem(SKIP_KEY) === '1'; } catch { return false; }
}

export function saveSkipRecapsPref(val) {
  try { localStorage.setItem(SKIP_KEY, val ? '1' : '0'); } catch { /* ignore */ }
}

function fmtKpiEur(val) {
  const n = Number(val) || 0;
  return Math.abs(n) >= 1_000_000 ? formatCompactEur(n, 2) : formatEur(Math.round(n), 0);
}

/**
 * Compact pill button shown in the cockpit meta bar during Months 2–12.
 */
export function buildLastMonthChip(lastResult) {
  if (!lastResult || !lastResult.player) return '';
  const meta = STAMP_MAP[lastResult.player.status] || STAMP_MAP.ON_TARGET;
  const label = escapeHtml(lastResult.monthLabel || lastResult.player.month || 'Last');
  const ebt = formatCompactEur(lastResult.player.ebtEur, 2);
  return `<button type="button" class="mc-last-chip ${meta.chipCls}" id="mc-reopen-last" aria-label="Re-open ${label} closing recap"><span class="mc-last-chip-dot" aria-hidden="true"></span><span>${label}: ${ebt}</span></button>`;
}

function buildWinnerRibbon(r) {
  const delta = Math.round(r.ebtDeltaVsBotEur ?? (r.player.ebtEur - r.bot.ebtEur));
  const pEbt = formatCompactEur(r.player.ebtEur, 2);
  const bEbt = formatCompactEur(r.bot.ebtEur, 2);
  if (Math.abs(delta) < 500) {
    return `<div class="mc-winner-ribbon is-tie"><span>Dead heat with OR Bot this month</span><span class="mc-winner-meta">${pEbt} vs ${bEbt} OR</span></div>`;
  }
  if (delta > 0) {
    return `<div class="mc-winner-ribbon"><span>You beat OR Bot by +${formatEur(delta, 0)}</span><span class="mc-winner-meta">${pEbt} vs ${bEbt} OR</span></div>`;
  }
  return `<div class="mc-winner-ribbon is-loss"><span>OR Bot edged ahead by ${formatEur(Math.abs(delta), 0)}</span><span class="mc-winner-meta">${pEbt} vs ${bEbt} OR</span></div>`;
}

function buildRaceSection(r) {
  const actual = Math.max(1, Number(r.player.actualTotal) || 0);
  const stat = Number(r.player.statTotal) || 0;
  const sales = Number(r.salesTotal) || 0;
  const cons = Number(r.player.consensusTotal) || 0;
  const maxU = Math.max(1, actual, stat, sales, cons);

  const errOf = (u) => ((u - actual) / actual) * 100;
  const errCls = (absErr) => (absErr <= 3 ? 'is-pos' : absErr <= 8 ? 'is-warn' : 'is-neg');
  const candidates = [
    { key: 'stat', label: 'Stat Baseline', units: stat, err: errOf(stat), barCls: 'is-stat', delay: 210 },
    { key: 'sales', label: 'Sales Input', units: sales, err: errOf(sales), barCls: 'is-sales', delay: 270 },
    { key: 'cons', label: 'Your Consensus', units: cons, err: errOf(cons), barCls: 'is-cons', delay: 330 },
  ];
  const winner = candidates.reduce((best, cur) => (Math.abs(cur.err) < Math.abs(best.err) ? cur : best));
  const absStat = Math.abs(candidates[0].err);
  const absSales = Math.abs(candidates[1].err);
  const absCons = Math.abs(candidates[2].err);

  let callout = '';
  let calloutCls = '';
  if (Math.abs(absSales - absCons) < 0.05 && Math.abs(absStat - absCons) < 0.05) {
    callout = 'Dead heat — Stat, Sales & Consensus matched!';
  } else if (winner.key === 'cons') {
    const beatSales = absSales - absCons;
    const beatStat = absStat - absCons;
    callout = beatSales >= beatStat && beatSales >= 0.05
      ? `Your Consensus beat raw Sales by ${beatSales.toFixed(1)} pp!`
      : `Your Consensus was closest — ${Math.max(0, beatStat).toFixed(1)} pp tighter than Stat!`;
  } else if (winner.key === 'stat') {
    calloutCls = 'is-alt';
    callout = `Stat Baseline was closest (${absStat.toFixed(1)}% err) — ${(absCons - absStat).toFixed(1)} pp tighter than Consensus.`;
  } else {
    calloutCls = 'is-alt';
    callout = actual > stat * 1.03
      ? `Sales nailed the surge (${absSales.toFixed(1)}% err) — beat Stat by ${(absStat - absSales).toFixed(1)} pp!`
      : `Sales Input was closest (${absSales.toFixed(1)}% err) — beat Stat by ${(absStat - absSales).toFixed(1)} pp.`;
  }

  const rows = [
    ...candidates.map((c) => {
      const pct = clamp((c.units / maxU) * 100, 3, 100).toFixed(1);
      const isWin = c.key === winner.key;
      return `<div class="mc-race-row${isWin ? ' is-winner' : ''}"><div class="mc-race-meta"><span class="mc-race-label">${c.label}${isWin ? ' ★' : ''}</span><span class="mc-race-nums"><span>${formatCompactUnits(c.units)} u</span><span class="mc-race-err ${errCls(Math.abs(c.err))}">${formatSignedPct(c.err, 1)}</span></span></div><div class="mc-race-track"><div class="mc-race-fill ${c.barCls}" style="--mc-bar:${pct}%;--mc-delay:${c.delay}ms"></div></div></div>`;
    }),
    `<div class="mc-race-row is-actual"><div class="mc-race-meta"><span class="mc-race-label">Actual Demand</span><span class="mc-race-nums"><span>${formatCompactUnits(actual)} u</span><span class="mc-race-err">Actual</span></span></div><div class="mc-race-track"><div class="mc-race-fill is-actual" style="--mc-bar:${clamp((actual / maxU) * 100, 3, 100).toFixed(1)}%;--mc-delay:390ms"></div></div></div>`,
  ].join('');

  return `<section class="mc-section-card" style="--mc-delay:200ms" aria-label="Demand forecast comparison"><div class="mc-section-head"><h3 class="mc-section-title">Who Was Right?</h3><span class="mc-callout ${calloutCls}">${escapeHtml(callout)}</span></div><div class="mc-race-list">${rows}</div></section>`;
}

function polylineLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return Math.max(10, Math.ceil(len + 4));
}

function niceSparkTicks(minVal, maxVal) {
  const loRaw = Math.min(0, minVal);
  const hiRaw = Math.max(0, maxVal);
  const span = Math.max(25_000, hiRaw - loRaw);
  const rawStep = span / 2;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const yMin = Math.floor(loRaw / step) * step;
  const yMax = Math.max(yMin + step * 2, Math.ceil(hiRaw / step) * step);
  return { yMin, yMax, ticks: [yMin, (yMin + yMax) / 2, yMax] };
}

function buildSparklineSection(r) {
  const pRaw = Array.isArray(r.cumPlayerEbtSeries) && r.cumPlayerEbtSeries.length ? r.cumPlayerEbtSeries : [r.player.ebtEur];
  const bRaw = Array.isArray(r.cumBotEbtSeries) && r.cumBotEbtSeries.length ? r.cumBotEbtSeries : [r.bot.ebtEur];
  const pSeries = [0, ...pRaw];
  const bSeries = [0, ...bRaw];
  const n = Math.max(pSeries.length, bSeries.length);

  const allVals = [...pSeries, ...bSeries, 0];
  const { yMin, yMax, ticks: gridVals } = niceSparkTicks(Math.min(...allVals), Math.max(...allVals));

  const W = 320, H = 148;
  const pad = { top: 14, right: 12, bottom: 24, left: 54 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const sx = (i) => pad.left + (n <= 1 ? plotW : (i / (n - 1)) * plotW);
  const sy = (v) => pad.top + plotH - ((v - yMin) / Math.max(1, yMax - yMin)) * plotH;

  const pPts = pSeries.map((v, i) => [sx(i), sy(v)]);
  const bPts = bSeries.map((v, i) => [sx(i), sy(v)]);
  const toPath = (pts) => pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const pLen = polylineLength(pPts);
  const bLen = polylineLength(bPts);

  const gridSvg = gridVals.map((v) => {
    const y = sy(v).toFixed(1);
    return `<line class="mc-spark-grid" x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}"/><text class="mc-spark-label" x="${pad.left - 6}" y="${(Number(y) + 4).toFixed(1)}" text-anchor="end">${formatCompactEur(v, 0)}</text>`;
  }).join('');
  const zeroSvg = yMin < 0 && yMax > 0
    ? `<line class="mc-spark-zero" x1="${pad.left}" y1="${sy(0).toFixed(1)}" x2="${W - pad.right}" y2="${sy(0).toFixed(1)}"/>`
    : '';

  const curIdx = Math.max(0, Math.min(11, r.monthIdx ?? (pRaw.length - 1)));
  const xStartLbl = 'Start';
  const xEndLbl = MONTH_NAMES[curIdx] || r.monthLabel;
  const xMidSvg = pRaw.length >= 4
    ? `<text class="mc-spark-label" x="${sx(Math.floor((n - 1) / 2)).toFixed(1)}" y="${H - 5}" text-anchor="middle">${MONTH_NAMES[Math.floor((pRaw.length - 1) / 2)] || ''}</text>`
    : '';

  const pLast = pPts[pPts.length - 1];
  const bLast = bPts[bPts.length - 1];
  const pFinal = pRaw[pRaw.length - 1] ?? 0;
  const bFinal = bRaw[bRaw.length - 1] ?? 0;

  return `<section class="mc-spark-card" style="--mc-delay:240ms" aria-label="YTD cumulative EBT race">
    <div class="mc-section-head"><h3 class="mc-section-title">YTD EBT Race</h3><span class="mc-race-err">€0 → ${escapeHtml(xEndLbl)}</span></div>
    <svg class="mc-spark-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative EBT: You ${formatCompactEur(pFinal, 2)} versus OR Bot ${formatCompactEur(bFinal, 2)}">
      ${gridSvg}${zeroSvg}
      <path class="mc-spark-line is-bot" d="${toPath(bPts)}" style="--mc-dash:${bLen}"/>
      <path class="mc-spark-line is-player" d="${toPath(pPts)}" style="--mc-dash:${pLen}"/>
      <circle class="mc-spark-dot" cx="${bLast[0].toFixed(1)}" cy="${bLast[1].toFixed(1)}" r="4" fill="var(--cobalt)"/>
      <circle class="mc-spark-dot" cx="${pLast[0].toFixed(1)}" cy="${pLast[1].toFixed(1)}" r="4.5" fill="var(--primary)"/>
      <text class="mc-spark-label" x="${pad.left}" y="${H - 5}" text-anchor="start">${xStartLbl}</text>
      ${xMidSvg}
      <text class="mc-spark-label" x="${W - pad.right}" y="${H - 5}" text-anchor="end">${escapeHtml(xEndLbl)}</text>
    </svg>
    <div class="mc-spark-legend">
      <span class="mc-legend-item"><span class="mc-legend-dot is-player"></span>You: ${formatCompactEur(pFinal, 2)}</span>
      <span class="mc-legend-item"><span class="mc-legend-dot is-bot"></span>OR Bot: ${formatCompactEur(bFinal, 2)}</span>
    </div>
  </section>`;
}

function buildBeats(r) {
  const p = r.player;
  const dec = r.decisionPostMortem || { id: p.decId || 'DEC', note: '' };
  const fvaTxt = `Net FVA ${formatSignedEur(r.monthNetFvaEur ?? 0)}`;
  const tailCut = Math.round(Number(r.tailCutPct ?? p.tailCutPct ?? 0));
  const actSkus = Number(r.activeSkuCount ?? p.activeSkuCount ?? 0);
  const skuNote = tailCut > 0 && actSkus > 0 ? ` · ${formatUnits(actSkus)} SKUs (-${tailCut}%)` : '';
  const beat1 = `${escapeHtml(r.modelName || 'Statistical Model')} · ${Math.round(r.salesWeightPct ?? 0)}% Sales · Auto-Debias ${r.autoDebias ? 'On' : 'Off'}${escapeHtml(skuNote)} · ${fvaTxt}.`;

  const topNeck = r.topBottleneck || p.topBottleneck || null;
  const isBinding = Number(r.bindingCount ?? p.bindingCount ?? 0) > 0;
  const slaPen = Math.round(Number(r.slaChargebackEur ?? p.slaChargebackEur ?? 0));
  const polAdv = Math.round(Number(r.policyAdvantageEur ?? p.policyAdvantageEur ?? 0));
  let beat2Tag = 'Ops & Flow';
  const beat2Parts = [];
  if (r.shockTitle) {
    beat2Tag = 'Shock Response';
    beat2Parts.push(`${r.shockTitle}${r.shockOptionLabel ? ` → ${r.shockOptionLabel}` : ''}`);
  }
  if (r.opsResponseLabel) beat2Parts.push(`Ops: ${r.opsResponseLabel}`);
  else if (!r.shockTitle) beat2Parts.push('Baseline network execution');
  beat2Parts.push(isBinding && topNeck ? `Bind: ${topNeck} (Hub ${formatPct(p.peakHubUtilPct, 0)})` : `Hub peak ${formatPct(p.peakHubUtilPct, 0)}`);
  beat2Parts.push(r.stockoutUnits > 0 ? `${formatUnits(r.stockoutUnits)} u stockout` : '0 stockouts');
  if (slaPen > 0) beat2Parts.push(`SLA -${formatCompactEur(slaPen, 1)}`);
  else if (polAdv > 0) beat2Parts.push(`CTS +${formatCompactEur(polAdv, 1)}`);
  const beat2 = escapeHtml(beat2Parts.join(' · ') + '.');

  const decLine = `${dec.id} · Plan ${formatCompactEur(r.planEbtEur, 2)} → Actual ${formatCompactEur(p.ebtEur, 2)} (${formatSignedEur(r.ebtDeltaVsPlanEur)})`;
  const beat3 = `${escapeHtml(decLine)}${dec.note ? ` — ${escapeHtml(dec.note)}` : ''}`;

  return `<div class="mc-beats">
    <div class="mc-beat" style="--mc-delay:310ms"><span class="mc-beat-tag">Forecast</span><span class="mc-beat-copy">${beat1}</span></div>
    <div class="mc-beat" style="--mc-delay:360ms"><span class="mc-beat-tag">${beat2Tag}</span><span class="mc-beat-copy">${beat2}</span></div>
    <div class="mc-beat" style="--mc-delay:410ms"><span class="mc-beat-tag">Decision Log</span><span class="mc-beat-copy">${beat3}</span></div>
  </div>`;
}

function startCountUp(container, targets) {
  const apply = (k) => {
    for (const item of targets) {
      const val = item.from + (item.to - item.from) * k;
      item.el.textContent = item.fmt(val);
    }
  };
  if (prefersReducedMotion()) { apply(1); return () => {}; }
  let rafId = 0;
  let start = 0;
  const tick = (now) => {
    if (!start) start = now;
    const t = clamp((now - start) / COUNT_MS, 0, 1);
    apply(easeOutCubic(t));
    if (t < 1) rafId = requestAnimationFrame(tick);
  };
  apply(0);
  rafId = requestAnimationFrame(tick);
  return () => { if (rafId) cancelAnimationFrame(rafId); };
}

/**
 * Mount the animated Month-End Actuals Reveal dialog inside `hostEl`.
 * Returns a cleanup callback that cancels animations and removes listeners.
 */
export function renderMonthCloseModal(hostEl, monthResult, { skipRecaps = false, onContinue, onToggleSkip } = {}) {
  if (!hostEl || !monthResult) return () => {};
  hostEl._mcCleanup?.();

  const r = monthResult;
  const p = r.player;
  const stamp = STAMP_MAP[p.status] || { label: String(p.status || 'CLOSED').replaceAll('_', ' '), stampCls: '', chipCls: '' };
  const ebtDelta = r.ebtDeltaVsPlanEur ?? 0;
  const ebtDeltaCls = ebtDelta >= 5_000 ? 'is-pos' : ebtDelta <= -20_000 ? 'is-neg' : ebtDelta < -500 ? 'is-warn' : '';
  const fillCls = p.serviceLevelPct < 90 ? 'is-risk' : p.serviceLevelPct < 95 ? 'is-warn' : '';
  const hubCls = p.peakHubUtilPct >= 100 ? 'is-neg' : p.peakHubUtilPct >= 90 ? 'is-warn' : 'is-pos';
  const churnCls = p.churnTaxEur > 25_000 ? 'is-neg' : p.churnTaxEur > 0 ? 'is-warn' : 'is-pos';
  const trustBefore = Number(r.trustBefore ?? p.trust ?? 0);
  const trustEnd = Number(p.trust ?? trustBefore);
  const trustDiff = Math.round(trustEnd - trustBefore);
  const trustDiffCls = trustDiff > 0 ? 'is-pos' : trustDiff < 0 ? 'is-neg' : '';
  const stockTxt = r.stockoutUnits > 0 ? `${formatCompactUnits(r.stockoutUnits)} out` : '0 stockouts';
  const trustSub = `<span class="mc-kpi-delta ${trustDiffCls}">${trustDiff > 0 ? `+${trustDiff}` : trustDiff} trust</span> · ${stockTxt}${r.liquidatedUnits > 0 ? ` · ${formatCompactUnits(r.liquidatedUnits)} liq` : ''}`;
  const topNeck = (Number(r.bindingCount ?? p.bindingCount ?? 0) > 0) ? (r.topBottleneck || p.topBottleneck || null) : null;
  const slaPen = Math.round(Number(r.slaChargebackEur ?? p.slaChargebackEur ?? 0));
  const polAdv = Math.round(Number(r.policyAdvantageEur ?? p.policyAdvantageEur ?? 0));
  const fillExtra = slaPen > 0
    ? ` · <span class="mc-kpi-delta is-neg" style="white-space:nowrap">SLA -${formatCompactEur(slaPen, 1)}</span>`
    : polAdv > 0
      ? ` · <span class="mc-kpi-delta is-pos" style="white-space:nowrap">CTS +${formatCompactEur(polAdv, 1)}</span>`
      : topNeck
        ? ` · <span class="mc-kpi-delta is-warn">${escapeHtml(topNeck)}</span>`
        : '';
  const fillSub = `${fillExtra ? 'Hub' : 'Hub peak'} <span class="mc-kpi-delta ${hubCls}">${formatPct(p.peakHubUtilPct, 0)}</span>${fillExtra}`;
  const ctaLabel = r.isFinalMonth ? 'Open Boardroom Review' : `Continue to ${escapeHtml(r.nextMonthLabel || 'Next Month')}`;

  hostEl.innerHTML = `<div class="mc-backdrop" data-mc-backdrop="1">
    <div class="mc-sheet" role="dialog" aria-modal="true" aria-labelledby="mc-title" tabindex="-1">
      <header class="mc-header">
        <div class="mc-title-wrap">
          <span class="mc-eyebrow">Month ${(r.monthIdx ?? 0) + 1} of 12 · Actuals Revealed</span>
          <h2 class="mc-title" id="mc-title">${escapeHtml(r.monthLabel)} Closed</h2>
        </div>
        <div class="mc-stamp-wrap"><span class="mc-stamp ${stamp.stampCls}">${escapeHtml(stamp.label)}</span></div>
      </header>
      ${buildWinnerRibbon(r)}
      <div class="mc-kpi-grid">
        <div class="mc-kpi" style="--mc-delay:110ms"><span class="mc-kpi-label">Actual EBT</span><span class="mc-kpi-value" id="mc-val-ebt">${fmtKpiEur(p.ebtEur)}</span><span class="mc-kpi-sub">Plan ${formatCompactEur(r.planEbtEur, 2)} <span class="mc-kpi-delta ${ebtDeltaCls}">${formatSignedEur(ebtDelta)}</span></span></div>
        <div class="mc-kpi" style="--mc-delay:150ms"><span class="mc-kpi-label">Fill Rate &amp; Hub Peak</span><span class="mc-kpi-value" id="mc-val-fill">${formatPct(p.serviceLevelPct, 1)}</span><div class="mc-meter" aria-hidden="true"><div class="mc-meter-fill ${fillCls}" style="--mc-fill:${clamp(p.serviceLevelPct, 0, 100).toFixed(1)}%"></div></div><span class="mc-kpi-sub">${fillSub}</span></div>
        <div class="mc-kpi" style="--mc-delay:190ms"><span class="mc-kpi-label">Freight CO₂e &amp; Churn</span><span class="mc-kpi-value" id="mc-val-co2">${formatTons(p.co2Tonnes, 1)}</span><span class="mc-kpi-sub">Late-Churn <span class="mc-kpi-delta ${churnCls}">${formatCompactEur(p.churnTaxEur, 2)}</span></span></div>
        <div class="mc-kpi" style="--mc-delay:230ms"><span class="mc-kpi-label">Trust &amp; Stockouts</span><span class="mc-kpi-value" id="mc-val-trust">${Math.round(trustEnd)} / 100</span><span class="mc-kpi-sub">${trustSub}</span></div>
      </div>
      <div class="mc-body-grid">${buildRaceSection(r)}${buildSparklineSection(r)}</div>
      ${buildBeats(r)}
      <footer class="mc-footer">
        <label class="mc-skip-row" for="mc-skip-toggle"><input id="mc-skip-toggle" type="checkbox" ${skipRecaps ? 'checked' : ''} /><span>Skip month recaps (Fast-play)</span></label>
        <button type="button" class="mc-continue-btn" id="mc-continue-btn">${ctaLabel} ${iconSvg('arrowRight', 16)}</button>
      </footer>
    </div>
  </div>`;

  const backdrop = hostEl.querySelector('.mc-backdrop');
  const continueBtn = hostEl.querySelector('#mc-continue-btn');
  const skipToggle = hostEl.querySelector('#mc-skip-toggle');

  const stopCount = startCountUp(hostEl, [
    { el: hostEl.querySelector('#mc-val-ebt'), from: 0, to: p.ebtEur, fmt: fmtKpiEur },
    { el: hostEl.querySelector('#mc-val-fill'), from: 0, to: p.serviceLevelPct, fmt: (v) => formatPct(v, 1) },
    { el: hostEl.querySelector('#mc-val-co2'), from: 0, to: p.co2Tonnes, fmt: (v) => formatTons(v, 1) },
    { el: hostEl.querySelector('#mc-val-trust'), from: trustBefore, to: trustEnd, fmt: (v) => `${Math.round(v)} / 100` },
  ]);

  let closed = false;
  const onKeyDown = (e) => {
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      closeAndContinue();
    }
  };
  const cleanup = () => {
    stopCount();
    window.removeEventListener('keydown', onKeyDown, true);
    if (hostEl._mcCleanup === cleanup) delete hostEl._mcCleanup;
  };
  const closeAndContinue = () => {
    if (closed) return;
    closed = true;
    cleanup();
    onContinue?.();
  };

  hostEl._mcCleanup = cleanup;
  window.addEventListener('keydown', onKeyDown, true);
  backdrop?.addEventListener('click', (e) => { if (e.target === backdrop) closeAndContinue(); });
  continueBtn?.addEventListener('click', closeAndContinue);
  skipToggle?.addEventListener('change', (e) => onToggleSkip?.(Boolean(e.target.checked)));
  continueBtn?.focus({ preventScroll: true });
  return cleanup;
}
