/**
 * ChainCraft — Zero-Plug PVM & EBT Gap-to-Budget Waterfall Chart (SVG)
 * Verifies exact accounting reconciliation with Residual: €0.00 badge.
 */

import { iconSvg } from './icons.mjs';
import { escapeHtml, formatCompactEur, formatResidualEur, formatSignedEur } from './format.mjs';

function linearScale(dMin, dMax, rMin, rMax) {
  const span = Math.max(1e-6, dMax - dMin);
  return (v) => rMin + ((v - dMin) / span) * (rMax - rMin);
}

function niceTicks(minVal, maxVal, targetCount = 5) {
  const span = Math.max(10_000, maxVal - minVal);
  const rawStep = span / Math.max(2, targetCount - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = niceNorm * mag;
  const start = Math.floor(minVal / step) * step;
  const end = Math.ceil(maxVal / step) * step;
  const ticks = [];
  for (let v = start; v <= end + step * 0.001; v += step) ticks.push(Math.round(v));
  return { ticks, min: start, max: end };
}

function formatTickEur(val) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 1) return '€0';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(abs % 100_000 === 0 ? 1 : 2)}M`;
  return `${sign}€${Math.round(abs / 1_000).toLocaleString('en-US')}k`;
}

function splitLabel(text, maxChars = 12) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (words.length <= 1 || String(text).length <= maxChars) return [String(text || '')];
  let line1 = '';
  let line2 = '';
  for (const w of words) {
    if (!line1 || (line1.length + w.length + 1 <= maxChars && !line2)) {
      line1 = line1 ? `${line1} ${w}` : w;
    } else {
      line2 = line2 ? `${line2} ${w}` : w;
    }
  }
  return line2 ? [line1, line2] : [line1];
}

function bindTooltip(container) {
  const wrap = container.querySelector('.chart-wrap');
  const tip = container.querySelector('.chart-tooltip');
  if (!wrap || !tip) return;

  const show = (el) => {
    tip.innerHTML = el.getAttribute('data-tip') || '';
    tip.hidden = false;
    const wRect = wrap.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const tipW = Math.min(230, tip.offsetWidth || 180);
    const left = Math.min(Math.max(6, wRect.width - tipW - 6), Math.max(6, eRect.left - wRect.left + eRect.width / 2 - tipW / 2));
    const top = Math.max(6, eRect.top - wRect.top - tip.offsetHeight - 8);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };

  container.querySelectorAll('[data-tip]').forEach((el) => {
    el.addEventListener('pointerenter', () => show(el));
    el.addEventListener('focus', () => show(el));
    el.addEventListener('pointerleave', () => { tip.hidden = true; });
    el.addEventListener('blur', () => { tip.hidden = true; });
  });
}

/**
 * Renders interactive Zero-Plug PVM Waterfall SVG into `container`.
 */
export function renderPvmBridgeChart(container, bridge) {
  const steps = Array.isArray(bridge?.steps) ? bridge.steps : [];
  if (!steps.length) {
    container.innerHTML = '<div class="chart-empty">Financial bridge data unavailable for this cycle.</div>';
    return;
  }

  const residual = Number(bridge.residualEur) || 0;
  const isZeroPlug = Math.abs(residual) < 0.01;
  const gap = Number(bridge.gapToBudgetEur ?? (bridge.planEbtEur - bridge.budgetEbtEur)) || 0;
  const gapCls = gap >= -500 ? 'badge-good' : 'badge-risk';

  const bars = [];
  let prevRunning = 0;
  steps.forEach((s, idx) => {
    const kind = s.kind || (idx === 0 ? 'start' : idx === steps.length - 1 ? 'end' : (s.deltaEur >= 0 ? 'positive' : 'negative'));
    const run = Number(s.runningEur) || 0;
    const delta = Number(s.deltaEur) || 0;
    if (kind === 'start' || kind === 'end') {
      bars.push({ step: s, kind, low: Math.min(0, run), high: Math.max(0, run), val: run, endLevel: run });
      prevRunning = run;
    } else {
      const start = prevRunning;
      const end = run;
      bars.push({ step: s, kind, low: Math.min(start, end), high: Math.max(start, end), val: delta, endLevel: end });
      prevRunning = end;
    }
  });

  const extentVals = [0, ...bars.flatMap((b) => [b.low, b.high])];
  const rawMin = Math.min(...extentVals);
  const rawMax = Math.max(...extentVals);
  const rawSpan = Math.max(20_000, rawMax - rawMin);
  const padMin = rawMin < 0 ? rawMin - rawSpan * 0.14 : 0;
  const padMax = rawMax + rawSpan * 0.15;
  const { ticks: yTicks, min: yMin, max: yMax } = niceTicks(padMin, padMax, 5);

  const W = bars.length > 11 ? 900 : 860;
  const H = 318;
  const pad = { top: 24, right: 20, bottom: 64, left: 68 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const sy = linearScale(yMin, yMax, pad.top + plotH, pad.top);

  let gridSvg = '';
  for (const val of yTicks) {
    const y = sy(val);
    gridSvg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1"/>`;
    gridSvg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--ink-muted)" font-size="11" class="tabular">${formatTickEur(val)}</text>`;
  }

  const zeroY = sy(0);
  const zeroLine = yMin <= 0 && yMax >= 0
    ? `<line x1="${pad.left}" y1="${zeroY.toFixed(1)}" x2="${W - pad.right}" y2="${zeroY.toFixed(1)}" stroke="var(--chart-axis)" stroke-width="1.3"/>`
    : '';

  const slotW = plotW / bars.length;
  const barW = Math.min(48, slotW * 0.62);

  let barsSvg = '';
  let connectorsSvg = '';
  bars.forEach((b, idx) => {
    const cx = pad.left + slotW * (idx + 0.5);
    const x = cx - barW / 2;
    const yTop = sy(b.high);
    const yBot = sy(b.low);
    const h = Math.max(3, yBot - yTop);
    const isZeroDelta = b.kind !== 'start' && b.kind !== 'end' && Math.abs(b.val) < 500;
    const fill = b.kind === 'start'
      ? 'var(--ink-secondary)'
      : b.kind === 'end'
        ? 'var(--cobalt)'
        : isZeroDelta
          ? 'var(--chart-dot-muted)'
          : b.kind === 'positive'
            ? 'var(--primary)'
            : 'var(--crimson)';
    const valText = (b.kind === 'start' || b.kind === 'end') ? formatCompactEur(b.val, 2) : formatSignedEur(b.val);
    const valColor = isZeroDelta ? 'var(--ink-muted)' : b.kind === 'negative' ? 'var(--crimson-ink)' : b.kind === 'positive' ? 'var(--primary-ink)' : 'var(--ink)';
    const labelAbove = b.kind === 'negative' ? false : b.val >= 0;
    const labelY = labelAbove ? Math.max(13, yTop - 6) : Math.min(pad.top + plotH + 9, yBot + 13);

    const tip = escapeHtml(
      `<strong>${b.step.label}</strong><br/>` +
      `${b.kind === 'start' || b.kind === 'end' ? 'Level' : 'Bridge Delta'}: <b>${valText}</b><br/>` +
      `Running EBT: ${formatCompactEur(b.endLevel, 2)}`
    );

    barsSvg += `<rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${fill}" opacity="0.92" data-tip="${tip}" aria-label="${escapeHtml(b.step.label)}: ${escapeHtml(valText)}" tabindex="0" class="pareto-dot"/>`;
    barsSvg += `<text x="${cx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" fill="${valColor}" font-size="10.2" font-weight="700" class="tabular">${escapeHtml(valText)}</text>`;

    const lines = splitLabel(b.step.label, bars.length > 10 ? 8 : bars.length > 8 ? 10 : 12);
    lines.forEach((ln, li) => {
      barsSvg += `<text x="${cx.toFixed(1)}" y="${(pad.top + plotH + 22 + li * 13.5).toFixed(1)}" text-anchor="middle" fill="var(--ink-muted)" font-size="10">${escapeHtml(ln)}</text>`;
    });

    if (idx < bars.length - 1) {
      const nextX = pad.left + slotW * (idx + 1.5) - barW / 2;
      const connY = sy(b.endLevel);
      connectorsSvg += `<line x1="${(x + barW).toFixed(1)}" y1="${connY.toFixed(1)}" x2="${nextX.toFixed(1)}" y2="${connY.toFixed(1)}" stroke="var(--chart-axis)" stroke-width="1" stroke-dasharray="3 3"/>`;
    }
  });

  container.innerHTML = `
    <div class="pvm-shell">
      <div class="pvm-header">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="badge ${gapCls}">Gap to Budget: ${formatSignedEur(gap)}</span>
          <span class="card-subtitle tabular">Budget ${formatCompactEur(bridge.budgetEbtEur, 2)} → Plan ${formatCompactEur(bridge.planEbtEur, 2)}</span>
        </div>
        <span class="pvm-residual-badge ${isZeroPlug ? '' : 'is-error'}" id="pvm-residual-badge">
          ${iconSvg(isZeroPlug ? 'shield' : 'alert', 14)}
          Residual: ${formatResidualEur(residual)}
        </span>
      </div>
      <div class="chart-wrap">
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Zero-plug PVM financial bridge waterfall chart">
          ${gridSvg}
          ${zeroLine}
          ${connectorsSvg}
          ${barsSvg}
        </svg>
        <div class="chart-tooltip" hidden></div>
      </div>
      <div class="chart-legend">
        <span class="legend-item"><span class="legend-swatch" style="background:var(--ink-secondary)"></span>Budget Start</span>
        <span class="legend-item"><span class="legend-swatch" style="background:var(--primary)"></span>Favorable Driver</span>
        <span class="legend-item"><span class="legend-swatch" style="background:var(--crimson)"></span>Adverse Driver</span>
        <span class="legend-item"><span class="legend-swatch" style="background:var(--cobalt)"></span>Plan EBT</span>
      </div>
    </div>`;

  bindTooltip(container);
}
