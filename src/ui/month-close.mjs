/**
 * ChainCraft — Month-End Actuals Reveal Modal, Historical Switcher & Re-Open Chip
 * Pure ESM + inline SVG sparkline + causal Decision Impact Breakdown + rAF KPI roll-up.
 */

import { MONTH_NAMES } from '../engine/ibp-cycle.mjs';
import { iconSvg } from './icons.mjs';
import {
  escapeHtml,
  formatCompactEur,
  formatCompactUnits,
  formatEur,
  formatPct,
  formatSignedEur,
  formatTons,
} from './format.mjs';
import {
  buildAttributionSection,
  buildRaceSection,
  buildSparklineSection,
  buildWinnerRibbon,
} from './month-close-cards.mjs';

export {
  buildAttributionSection,
  buildRaceSection,
  buildSparklineSection,
  buildWinnerRibbon,
};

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

function shortMonthOf(res, fallback) {
  const idx = res?.monthIdx;
  if (Number.isInteger(idx) && MONTH_NAMES[idx]) return MONTH_NAMES[idx];
  return String(res?.monthLabel || res?.player?.month || fallback).slice(0, 3);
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

function startCountUp(targets) {
  const valid = targets.filter((t) => t.el);
  const apply = (k) => {
    for (const item of valid) {
      const val = item.from + (item.to - item.from) * k;
      item.el.textContent = item.fmt(val);
    }
  };
  if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
    apply(1);
    return () => {};
  }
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
  return () => { if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId); };
}

/**
 * Mount the animated Month-End Actuals Reveal dialog inside `hostEl`.
 * Supports historical closed-month browsing (`allMonthResults` + `onSelectMonth`).
 */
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
  } = {},
) {
  if (!hostEl || !monthResult || !monthResult.player) return () => {};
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
    ? ` · <span class="mc-kpi-delta is-neg nowrap">SLA -${formatCompactEur(slaPen, 1)}</span>`
    : polAdv > 0
      ? ` · <span class="mc-kpi-delta is-pos nowrap">CTS +${formatCompactEur(polAdv, 1)}</span>`
      : topNeck
        ? ` · <span class="mc-kpi-delta is-warn">${escapeHtml(topNeck)}</span>`
        : '';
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

  const eyebrowTxt = `Month ${(r.monthIdx ?? 0) + 1} of 12 · ${isHistoricalView ? 'Closed Month Recap' : 'Actuals Revealed'}`;
  const ctaHtml = isHistoricalView
    ? 'Close Recap'
    : `${r.isFinalMonth ? 'Open Boardroom Review' : `Continue to ${escapeHtml(r.nextMonthLabel || 'Next Month')}`} ${iconSvg('arrowRight', 16)}`;
  const histHintHtml = isHistoricalView
    ? `<span class="mc-nav-hint">${canSwitch ? 'Use ← / → keys to browse closed months' : 'Historical closing snapshot'}</span>`
    : '';

  hostEl.innerHTML = `<div class="mc-backdrop" data-mc-backdrop="1">
    <div class="mc-sheet" role="dialog" aria-modal="true" aria-labelledby="mc-title" tabindex="-1">
      <header class="mc-header">
        <div class="mc-title-wrap">
          <span class="mc-eyebrow">${eyebrowTxt}</span>
          <h2 class="mc-title" id="mc-title">${escapeHtml(r.monthLabel || p.month || 'Month')} Closed</h2>
        </div>
        <div class="mc-stamp-wrap">${navHtml}<span class="mc-stamp ${stamp.stampCls}">${escapeHtml(stamp.label)}</span></div>
      </header>
      ${buildWinnerRibbon(r)}
      <div class="mc-kpi-grid">
        <div class="mc-kpi" style="--mc-delay:105ms"><span class="mc-kpi-label">Actual EBT</span><span class="mc-kpi-value" id="mc-val-ebt">${fmtKpiEur(p.ebtEur)}</span><span class="mc-kpi-sub">Plan ${formatCompactEur(r.planEbtEur, 2)} <span class="mc-kpi-delta ${ebtDeltaCls}">${formatSignedEur(ebtDelta)}</span></span></div>
        <div class="mc-kpi" style="--mc-delay:140ms"><span class="mc-kpi-label">Fill Rate &amp; Hub Peak</span><span class="mc-kpi-value" id="mc-val-fill">${formatPct(p.serviceLevelPct, 1)}</span><div class="mc-meter" aria-hidden="true"><div class="mc-meter-fill ${fillCls}" style="--mc-fill:${clamp(p.serviceLevelPct, 0, 100).toFixed(1)}%"></div></div><span class="mc-kpi-sub">${fillSub}</span></div>
        <div class="mc-kpi" style="--mc-delay:175ms"><span class="mc-kpi-label">Freight CO₂e &amp; Churn</span><span class="mc-kpi-value" id="mc-val-co2">${formatTons(p.co2Tonnes, 1)}</span><span class="mc-kpi-sub">Late-Churn <span class="mc-kpi-delta ${churnCls}">${formatCompactEur(p.churnTaxEur, 2)}</span></span></div>
        <div class="mc-kpi" style="--mc-delay:210ms"><span class="mc-kpi-label">Trust &amp; Stockouts</span><span class="mc-kpi-value" id="mc-val-trust">${Math.round(trustEnd)} / 100</span><span class="mc-kpi-sub">${trustSub}</span></div>
      </div>
      <div class="mc-body-grid">${buildRaceSection(r)}${buildSparklineSection(r)}</div>
      ${buildAttributionSection(r)}
      <footer class="mc-footer">
        <label class="mc-skip-row" for="mc-skip-toggle"${isHistoricalView ? ' hidden' : ''}><input id="mc-skip-toggle" type="checkbox" ${skipRecaps ? 'checked' : ''} /><span>Skip month recaps (Fast-play)</span></label>
        ${histHintHtml}
        <button type="button" class="mc-continue-btn" id="mc-continue-btn">${ctaHtml}</button>
      </footer>
    </div>
  </div>`;

  const backdrop = hostEl.querySelector('.mc-backdrop');
  const continueBtn = hostEl.querySelector('#mc-continue-btn');
  const skipToggle = hostEl.querySelector('#mc-skip-toggle');
  const prevBtn = hostEl.querySelector('#mc-prev-month');
  const nextBtn = hostEl.querySelector('#mc-next-month');

  const stopCount = startCountUp([
    { el: hostEl.querySelector('#mc-val-ebt'), from: 0, to: p.ebtEur, fmt: fmtKpiEur },
    { el: hostEl.querySelector('#mc-val-fill'), from: 0, to: p.serviceLevelPct, fmt: (v) => formatPct(v, 1) },
    { el: hostEl.querySelector('#mc-val-co2'), from: 0, to: p.co2Tonnes, fmt: (v) => formatTons(v, 1) },
    { el: hostEl.querySelector('#mc-val-trust'), from: trustBefore, to: trustEnd, fmt: (v) => `${Math.round(v)} / 100` },
  ]);

  let closed = false;
  const switchMonth = (targetRes, fallbackPos) => {
    if (closed || !targetRes || typeof onSelectMonth !== 'function') return;
    const targetIdx = Number.isInteger(targetRes.monthIdx) ? targetRes.monthIdx : fallbackPos;
    cleanup();
    onSelectMonth(targetIdx, targetRes);
  };
  const onKeyDown = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (canSwitch && e.key === 'ArrowLeft') {
      if (prevRes) { e.preventDefault(); e.stopPropagation(); switchMonth(prevRes, pos - 1); }
      return;
    }
    if (canSwitch && e.key === 'ArrowRight') {
      if (nextRes) { e.preventDefault(); e.stopPropagation(); switchMonth(nextRes, pos + 1); }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation(); closeAndContinue();
      return;
    }
    if (e.key === 'Enter') {
      if (e.target?.closest?.('#mc-prev-month, #mc-next-month, .mc-skip-row')) return;
      e.preventDefault(); e.stopPropagation(); closeAndContinue();
    }
  };
  const cleanup = () => {
    stopCount();
    if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeyDown, true);
    if (hostEl._mcCleanup === cleanup) delete hostEl._mcCleanup;
  };
  const closeAndContinue = () => {
    if (closed) return;
    closed = true;
    cleanup();
    onContinue?.();
  };

  hostEl._mcCleanup = cleanup;
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKeyDown, true);
  backdrop?.addEventListener('click', (e) => { if (e.target === backdrop) closeAndContinue(); });
  continueBtn?.addEventListener('click', closeAndContinue);
  skipToggle?.addEventListener('change', (e) => onToggleSkip?.(Boolean(e.target.checked)));
  prevBtn?.addEventListener('click', () => switchMonth(prevRes, pos - 1));
  nextBtn?.addEventListener('click', () => switchMonth(nextRes, pos + 1));
  continueBtn?.focus?.({ preventScroll: true });
  return cleanup;
}
