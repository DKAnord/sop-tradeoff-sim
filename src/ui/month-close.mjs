/**
 * ChainCraft — Month-End Actuals Reveal Modal, Historical Switcher & Re-Open Chip
 * Pure ESM + Pinned Top KPIs + Zero-Slice Segmented View Switcher (Role-Play / Arena) + rAF KPI roll-up.
 */

import { MONTH_NAMES } from '../engine/ibp-cycle.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
import { iconSvg } from './icons.mjs';
import {
  escapeHtml, formatCompactEur, formatCompactUnits, formatEur, formatPct, formatSignedEur, formatTons,
} from './format.mjs';
import {
  buildAttributionSection, buildModePrimarySection, buildRaceSection,
  buildSparklineSection, buildTakeawayBarHtml, buildWinnerRibbon,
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
  try { return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches); } catch { return false; }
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

function startCountUp(targets) {
  const valid = targets.filter((t) => t.el);
  const apply = (k) => {
    for (const item of valid) item.el.textContent = item.fmt(item.from + (item.to - item.from) * k);
  };
  if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
    apply(1);
    return () => {};
  }
  let rafId = 0, start = 0;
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
  const ebtDelta = r.ebtDeltaVsPlanEur ?? 0;
  const ebtDeltaCls = ebtDelta >= 5_000 ? 'is-pos' : ebtDelta <= -20_000 ? 'is-neg' : ebtDelta < -500 ? 'is-warn' : '';
  const fillCls = p.serviceLevelPct < 90 ? 'is-risk' : p.serviceLevelPct < 95 ? 'is-warn' : '';
  const hubCls = p.peakHubUtilPct >= 100 ? 'is-neg' : p.peakHubUtilPct >= 90 ? 'is-warn' : 'is-pos';
  const churnCls = p.churnTaxEur > 25_000 ? 'is-neg' : p.churnTaxEur > 0 ? 'is-warn' : 'is-pos';
  const trustBefore = Number(r.trustBefore ?? p.trust ?? 0), trustEnd = Number(p.trust ?? trustBefore);
  const trustDiff = Math.round(trustEnd - trustBefore), trustDiffCls = trustDiff > 0 ? 'is-pos' : trustDiff < 0 ? 'is-neg' : '';
  const stockTxt = r.stockoutUnits > 0 ? `${formatCompactUnits(r.stockoutUnits)} out` : '0 stockouts';
  const trustSub = `<span class="mc-kpi-delta ${trustDiffCls}">${trustDiff > 0 ? `+${trustDiff}` : trustDiff} trust</span> · ${stockTxt}${r.liquidatedUnits > 0 ? ` · ${formatCompactUnits(r.liquidatedUnits)} liq` : ''}`;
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

  const tab1Label = hasRoleplay ? '5-Seat Cross-Silo Ripple' : 'Live Round Standings';
  const impactPaneInner = `<div class="mc-body-grid">${buildRaceSection(r)}${buildSparklineSection(r)}</div>${buildAttributionSection(r)}`;
  const bodyHtml = hasTabs
    ? `<div class="mc-view-tabs" role="tablist" aria-label="Closing breakdown views">
        <button type="button" class="mc-view-tab${activeTab === 'primary' ? ' is-active' : ''}" id="mc-tab-primary" role="tab" aria-selected="${activeTab === 'primary'}" aria-controls="mc-pane-primary" data-mc-tab="primary"><kbd class="mc-tab-kbd">1</kbd><span>${tab1Label}</span></button>
        <button type="button" class="mc-view-tab${activeTab === 'impact' ? ' is-active' : ''}" id="mc-tab-impact" role="tab" aria-selected="${activeTab === 'impact'}" aria-controls="mc-pane-impact" data-mc-tab="impact"><kbd class="mc-tab-kbd">2</kbd><span>Decision Impact (+/-) &amp; Forecast Race</span></button>
      </div>
      <div class="mc-tab-pane" id="mc-pane-primary" role="tabpanel" aria-labelledby="mc-tab-primary"${activeTab !== 'primary' ? ' hidden' : ''}>${buildModePrimarySection(r)}${buildTakeawayBarHtml(r)}</div>
      <div class="mc-tab-pane" id="mc-pane-impact" role="tabpanel" aria-labelledby="mc-tab-impact"${activeTab !== 'impact' ? ' hidden' : ''}>${impactPaneInner}</div>`
    : impactPaneInner;

  const eyebrowTxt = `${orgName ? `${escapeHtml(orgName)} · ` : ''}Month ${(r.monthIdx ?? 0) + 1} of 12 · ${isHistoricalView ? 'Closed Month Recap' : 'Actuals Revealed'}`;
  const ctaHtml = isHistoricalView
    ? 'Close Recap'
    : `${r.isFinalMonth ? 'Open Boardroom Review' : `Continue to ${escapeHtml(r.nextMonthLabel || 'Next Month')}`} ${iconSvg('arrowRight', 16)}`;
  const histHintHtml = isHistoricalView
    ? `<span class="mc-nav-hint">${canSwitch ? `Use ← / → for months${hasTabs ? ' · 1 / 2 for views' : ''}` : 'Historical closing snapshot'}</span>`
    : (hasTabs ? '<span class="mc-nav-hint">Keys 1 / 2 switch views</span>' : '');

  hostEl.innerHTML = `<div class="mc-backdrop" data-mc-backdrop="1">
    <div class="mc-sheet" role="dialog" aria-modal="true" aria-labelledby="mc-title" tabindex="-1">
      <header class="mc-header">
        <div class="mc-title-wrap"><span class="mc-eyebrow">${eyebrowTxt}</span><h2 class="mc-title" id="mc-title">${escapeHtml(r.monthLabel || p.month || 'Month')} Closed</h2></div>
        <div class="mc-stamp-wrap">${navHtml}<span class="mc-stamp ${stamp.stampCls}">${escapeHtml(stamp.label)}</span></div>
      </header>
      ${buildWinnerRibbon(r)}
      <div class="mc-kpi-grid">
        <div class="mc-kpi" style="--mc-delay:105ms"><span class="mc-kpi-label">Actual EBT</span><span class="mc-kpi-value" id="mc-val-ebt">${fmtKpiEur(p.ebtEur)}</span><span class="mc-kpi-sub">Plan ${formatCompactEur(r.planEbtEur, 2)} <span class="mc-kpi-delta ${ebtDeltaCls}">${formatSignedEur(ebtDelta)}</span></span></div>
        <div class="mc-kpi" style="--mc-delay:140ms"><span class="mc-kpi-label">Fill Rate &amp; Hub Peak</span><span class="mc-kpi-value" id="mc-val-fill">${formatPct(p.serviceLevelPct, 1)}</span><div class="mc-meter" aria-hidden="true"><div class="mc-meter-fill ${fillCls}" style="--mc-fill:${clamp(p.serviceLevelPct, 0, 100).toFixed(1)}%"></div></div><span class="mc-kpi-sub">${fillSub}</span></div>
        <div class="mc-kpi" style="--mc-delay:175ms"><span class="mc-kpi-label">Freight CO₂e &amp; Churn</span><span class="mc-kpi-value" id="mc-val-co2">${formatTons(p.co2Tonnes, 1)}</span><span class="mc-kpi-sub">Late-Churn <span class="mc-kpi-delta ${churnCls}">${formatCompactEur(p.churnTaxEur, 2)}</span></span></div>
        <div class="mc-kpi" style="--mc-delay:210ms"><span class="mc-kpi-label">Trust &amp; Stockouts</span><span class="mc-kpi-value" id="mc-val-trust">${Math.round(trustEnd)} / 100</span><span class="mc-kpi-sub">${trustSub}</span></div>
      </div>
      ${bodyHtml}
      <footer class="mc-footer">
        <label class="mc-skip-row" for="mc-skip-toggle"${isHistoricalView ? ' hidden' : ''}><input id="mc-skip-toggle" type="checkbox" ${skipRecaps ? 'checked' : ''} /><span>Skip month recaps (Fast-play)</span></label>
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
      if (focusTab && sel) btn.focus({ preventScroll: true });
    });
    const p1 = hostEl.querySelector('#mc-pane-primary'), p2 = hostEl.querySelector('#mc-pane-impact');
    if (p1) p1.hidden = tabId !== 'primary';
    if (p2) p2.hidden = tabId !== 'impact';
    if (sheetEl) sheetEl.scrollTop = 0;
  };
  hostEl.querySelectorAll('[data-mc-tab]').forEach((btn) => btn.addEventListener('click', () => setTab(btn.dataset.mcTab)));

  const stopCount = startCountUp([
    { el: hostEl.querySelector('#mc-val-ebt'), from: 0, to: p.ebtEur, fmt: fmtKpiEur },
    { el: hostEl.querySelector('#mc-val-fill'), from: 0, to: p.serviceLevelPct, fmt: (v) => formatPct(v, 1) },
    { el: hostEl.querySelector('#mc-val-co2'), from: 0, to: p.co2Tonnes, fmt: (v) => formatTons(v, 1) },
    { el: hostEl.querySelector('#mc-val-trust'), from: trustBefore, to: trustEnd, fmt: (v) => `${Math.round(v)} / 100` },
  ]);

  const getTrapTargets = () => {
    if (!sheetEl?.querySelectorAll) return [];
    const nodes = sheetEl.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
    return Array.from(nodes).filter((el) => !el.hidden && !el.closest?.('[hidden]'));
  };

  let closed = false;
  const switchMonth = (targetRes, fallbackPos) => {
    if (closed || !targetRes || typeof onSelectMonth !== 'function') return;
    const targetIdx = Number.isInteger(targetRes.monthIdx) ? targetRes.monthIdx : fallbackPos;
    cleanup();
    onSelectMonth(targetIdx, targetRes);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const focusables = getTrapTargets();
      if (!focusables.length) {
        e.preventDefault();
        sheetEl?.focus?.({ preventScroll: true });
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = hostEl.ownerDocument?.activeElement ?? (typeof document !== 'undefined' ? document.activeElement : null);
      const inside = active && (sheetEl.contains?.(active) || focusables.includes(active));
      if (e.shiftKey) {
        if (!inside || active === first || active === sheetEl) {
          e.preventDefault();
          last.focus?.({ preventScroll: true });
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus?.({ preventScroll: true });
      }
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === '1' || e.key === '2') {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.();
      if (hasTabs) setTab(e.key === '1' ? 'primary' : 'impact');
      return;
    }
    if (e.key === 'd' || e.key === 'D' || e.key === 't' || e.key === 'T' || e.key === 'g' || e.key === 'G') {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.();
      return;
    }
    if (hasTabs && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target?.closest?.('.mc-view-tabs')) {
      e.preventDefault(); e.stopPropagation();
      setTab(activeTab === 'primary' ? 'impact' : 'primary', true);
      return;
    }
    if (canSwitch && e.key === 'ArrowLeft') {
      if (prevRes) { e.preventDefault(); e.stopPropagation(); switchMonth(prevRes, pos - 1); }
      return;
    }
    if (canSwitch && e.key === 'ArrowRight') {
      if (nextRes) { e.preventDefault(); e.stopPropagation(); switchMonth(nextRes, pos + 1); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeAndContinue(); return; }
    if (e.key === 'Enter') {
      if (e.target?.closest?.('#mc-prev-month, #mc-next-month, .mc-skip-row, .mc-view-tabs')) return;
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
    delete hostEl._mcActiveTab;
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
