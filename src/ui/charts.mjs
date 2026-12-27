/**
 * ChainCraft — Pure Inline SVG Charts & Tooltip Utilities
 * Pareto frontier, trajectories, forecast fan, Vintage FVA, Customer CTS,
 * SKU Pareto, constraint shadow prices, and PVM waterfall bridge.
 */

import {
  escapeHtml, fmtEurM, formatPct, formatUnits,
  formatCompactEur, formatCompactUnits, formatSignedEur, formatSignedPp,
  formatEur, formatSignedExactEur,
} from './format.mjs';

// --- Shared Chart Helpers ---

function linearScale(domainMin, domainMax, rangeMin, rangeMax) {
  const span = Math.max(1e-6, domainMax - domainMin);
  return (v) => rangeMin + ((v - domainMin) / span) * (rangeMax - rangeMin);
}

// Labels may include escaped chart data. Color and swatch style come from the chart definition.
function legendItem(label, color, shape = '', extraStyle = '') {
  const prop = shape === 'dashed' ? 'border-top-color' : 'background';
  const cls = shape ? ` is-${shape}` : '';
  return `<span class="legend-item"><span class="legend-swatch${cls}" style="${prop}:var(--${color})${extraStyle}"></span>${label}</span>`;
}

function bindTooltip(container, { maxWidth, fallbackWidth, gap = 8 }) {
  const wrap = container.querySelector('.chart-wrap');
  const tip = container.querySelector('.chart-tooltip');
  if (!wrap || !tip) return;
  const show = (el) => {
    tip.innerHTML = el.getAttribute('data-tip') || '';
    tip.hidden = false;
    const wRect = wrap.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const tipW = Math.min(maxWidth, tip.offsetWidth || fallbackWidth);
    const maxL = Math.max(6, wrap.scrollLeft + wRect.width - tipW - 6);
    const rawL = wrap.scrollLeft + (eRect.left - wRect.left) + eRect.width / 2 - tipW / 2;
    tip.style.left = `${Math.min(maxL, Math.max(wrap.scrollLeft + 6, rawL))}px`;
    const aboveTop = eRect.top - wRect.top - tip.offsetHeight - gap;
    const belowTop = eRect.bottom - wRect.top + gap;
    tip.style.top = `${aboveTop >= 6 ? aboveTop : belowTop}px`;
  };
  container.querySelectorAll('[data-tip]').forEach((el) => {
    el.addEventListener('pointerenter', () => show(el));
    el.addEventListener('focus', () => show(el));
    el.addEventListener('pointerleave', () => { tip.hidden = true; });
    el.addEventListener('blur', () => { tip.hidden = true; });
  });
}

// --- Core & Forecast Charts ---

const TOOLTIP = { maxWidth: 235, fallbackWidth: 190, gap: 10 };

function starPath(cx, cy, outerR, innerR) {
  const pts = [];
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (-Math.PI / 2) + (i * Math.PI) / 5;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}

function paddedExtent(values, padRatio = 0.08) {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  const span = Math.max(1, max - min);
  return [min - span * padRatio, max + span * padRatio];
}

function encodeParetoTip(title, p) {
  return escapeHtml(
    `<strong>${title}</strong><br/>` +
    `EBT: <b>${formatCompactEur(p.ebtEur)}</b> (${formatPct(p.ebtMarginPct)})<br/>` +
    `WC Peak: ${fmtEurM(p.peakWorkingCapitalEur, 2)} · Fill: ${formatPct(p.serviceLevelPct)}<br/>` +
    `CO₂e: ${Math.round(p.co2Tonnes)} t (${(p.co2PerUnitKg || 0).toFixed(2)} kg/u)<br/>` +
    `Air ${p.airChasePct}% · Safety ${p.safetyWeeks}w · Mkdn Wk ${p.markdownWeek}`
  );
}

/**
 * Interactive Pareto Frontier SVG (`metric`: 'carbon' or 'wc').
 */
export function renderParetoChart(container, result, metric = 'carbon') {
  const isCarbon = metric === 'carbon';
  const xKey = isCarbon ? 'co2Tonnes' : 'peakWorkingCapitalEur';
  const xLabel = isCarbon ? 'Annual Freight Emissions (tCO₂e) — lower is better' : 'Peak Working Capital (€M) — lower is better';
  const frontier = isCarbon ? result.paretoCarbon : result.paretoWc;
  const cloud = isCarbon ? result.cloudCarbon : result.cloudWc;
  const { humanPoint: humanPt, balanced: optPt, maxEbt: maxEbtPt, lowCarbon: lowCarbonPt } = result;

  const allX = [...cloud, ...frontier, humanPt, optPt, maxEbtPt, lowCarbonPt].map((p) => p[xKey]);
  const allY = [...cloud, ...frontier, humanPt, optPt, maxEbtPt, lowCarbonPt].map((p) => p.ebtEur);
  const [rawXMin, rawXMax] = paddedExtent(allX, 0.04);
  const unitStep = isCarbon ? 100 : 150_000;
  const xMin = Math.max(0, Math.floor(rawXMin / unitStep) * unitStep);
  const xMax = Math.max(xMin + unitStep * 2, Math.ceil(rawXMax / unitStep) * unitStep);
  const [yMin, yMax] = paddedExtent(allY, 0.12);

  const W = 620, H = 306;
  const pad = { top: 24, right: 20, bottom: 48, left: 66 };
  const plotW = W - pad.left - pad.right, plotH = H - pad.top - pad.bottom;
  const sx = linearScale(xMin, xMax, pad.left, pad.left + plotW);
  const sy = linearScale(yMin, yMax, pad.top + plotH, pad.top);

  let gridSvg = '';
  for (let i = 0; i <= 4; i += 1) {
    const val = yMin + ((yMax - yMin) * i) / 4;
    const y = sy(val);
    gridSvg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1"/>`;
    gridSvg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--ink-muted)" font-size="12" class="tabular">${fmtEurM(val, 1)}</text>`;
  }
  for (let i = 0; i <= 4; i += 1) {
    const val = xMin + ((xMax - xMin) * i) / 4;
    const x = sx(val);
    const label = isCarbon ? Math.round(val).toLocaleString('en-US') : fmtEurM(val, 1);
    gridSvg += `<line x1="${x.toFixed(1)}" y1="${pad.top}" x2="${x.toFixed(1)}" y2="${pad.top + plotH}" stroke="var(--chart-grid)" stroke-width="1" stroke-dasharray="3 4"/>`;
    gridSvg += `<text x="${x.toFixed(1)}" y="${pad.top + plotH + 19}" text-anchor="middle" fill="var(--ink-muted)" font-size="12" class="tabular">${label}</text>`;
  }

  const linePts = frontier.map((p) => `${sx(p[xKey]).toFixed(1)},${sy(p.ebtEur).toFixed(1)}`).join(' ');
  const cloudSvg = cloud.map((p) => `<circle cx="${sx(p[xKey]).toFixed(1)}" cy="${sy(p.ebtEur).toFixed(1)}" r="2.6" fill="var(--chart-dot-muted)" opacity="0.45" data-tip="${encodeParetoTip('Dominated Policy', p)}" class="pareto-dot"/>`).join('');
  const frontierDots = frontier.map((p, i) => `<circle cx="${sx(p[xKey]).toFixed(1)}" cy="${sy(p.ebtEur).toFixed(1)}" r="4.2" fill="var(--surface)" stroke="var(--cobalt)" stroke-width="2" data-tip="${encodeParetoTip('Pareto Efficient', p)}" aria-label="Pareto point ${i + 1}: EBT ${formatCompactEur(p.ebtEur)}" tabindex="0" class="pareto-dot"/>`).join('');
  const optX = sx(optPt[xKey]), optY = sy(optPt.ebtEur);
  const maxX = sx(maxEbtPt[xKey]), maxY = sy(maxEbtPt.ebtEur);
  const hx = sx(humanPt[xKey]), hy = sy(humanPt.ebtEur);
  const overlapsOpt = Math.hypot(maxX - optX, maxY - optY) < 7;
  const maxMarker = overlapsOpt
    ? `<rect x="${(maxX - 11).toFixed(1)}" y="${(maxY - 11).toFixed(1)}" width="22" height="22" rx="4" fill="var(--amber-soft)" fill-opacity="0.55" stroke="var(--amber)" stroke-width="2.2" data-tip="${encodeParetoTip('Max-EBT Policy (matches OR Optimum)', maxEbtPt)}" aria-label="Max-EBT policy ${formatCompactEur(maxEbtPt.ebtEur)}" tabindex="0" class="pareto-dot"/>`
    : `<rect x="${(maxX - 6).toFixed(1)}" y="${(maxY - 6).toFixed(1)}" width="12" height="12" rx="2.5" fill="var(--amber-soft)" stroke="var(--amber)" stroke-width="2.2" data-tip="${encodeParetoTip('Max-EBT Policy', maxEbtPt)}" aria-label="Max-EBT policy ${formatCompactEur(maxEbtPt.ebtEur)}" tabindex="0" class="pareto-dot"/>`;
  const tagW = 86, tagLeft = hx > pad.left + plotW * 0.68 ? hx - tagW - 12 : hx + 12;
  const tagY = Math.max(pad.top + 2, Math.min(pad.top + plotH - 22, hy - 11));
  const youCallout = `<rect x="${tagLeft.toFixed(1)}" y="${tagY.toFixed(1)}" width="${tagW}" height="22" rx="11" fill="var(--primary-soft)" stroke="var(--primary-border)"/>` +
    `<text x="${(tagLeft + tagW / 2).toFixed(1)}" y="${(tagY + 15).toFixed(1)}" text-anchor="middle" fill="var(--primary-ink)" font-size="12" font-weight="700">Your Policy</text>`;

  container.innerHTML = `
    <div class="chart-wrap svg-scroll-x">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Pareto frontier comparing EBT against ${isCarbon ? 'CO2e emissions' : 'working capital'}">
        ${gridSvg}
        <text x="${pad.left + plotW / 2}" y="${H - 8}" text-anchor="middle" fill="var(--ink-secondary)" font-size="12" font-weight="600">${escapeHtml(xLabel)}</text>
        <text x="16" y="${pad.top + plotH / 2}" text-anchor="middle" fill="var(--ink-secondary)" font-size="12" font-weight="600" transform="rotate(-90 16 ${pad.top + plotH / 2})">Annual EBT (€M)</text>
        ${cloudSvg}
        ${frontier.length > 1 ? `<polyline fill="none" stroke="var(--cobalt)" stroke-width="2.4" stroke-linejoin="round" points="${linePts}"/>` : ''}
        ${frontierDots}
        <circle cx="${sx(lowCarbonPt[xKey]).toFixed(1)}" cy="${sy(lowCarbonPt.ebtEur).toFixed(1)}" r="5.5" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="2" data-tip="${encodeParetoTip('Low-Carbon Policy', lowCarbonPt)}" aria-label="Low-Carbon policy ${formatCompactEur(lowCarbonPt.ebtEur)}" tabindex="0" class="pareto-dot"/>
        ${maxMarker}
        <path d="${starPath(optX, optY, 10.5, 4.8)}" fill="var(--cobalt)" stroke="var(--surface)" stroke-width="1.6" data-tip="${encodeParetoTip('OR Balanced Optimum', optPt)}" aria-label="OR Balanced Optimum ${formatCompactEur(optPt.ebtEur)}" tabindex="0" class="pareto-dot"/>
        ${youCallout}
        <circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="7.5" fill="var(--primary)" stroke="var(--surface)" stroke-width="2.4" data-tip="${encodeParetoTip('Your Current Policy', humanPt)}" aria-label="Your current policy ${formatCompactEur(humanPt.ebtEur)}" tabindex="0" class="pareto-dot"/>
      </svg>
      <div class="chart-tooltip" hidden></div>
    </div>
    <div class="chart-legend">
      ${legendItem('Your Policy', 'primary')}
      ${legendItem('OR Optimum &amp; Pareto Curve', 'cobalt')}
      ${legendItem(`Max-EBT${overlapsOpt ? ' (same as OR)' : ''}`, 'amber', '', ';border-radius:2px')}
      ${legendItem(`Dominated (${result.evaluatedCount} swept)`, 'chart-dot-muted')}
    </div>`;
  bindTooltip(container, TOOLTIP);
}

/**
 * 12-Month Inventory, Demand & Cash Flow Trajectory SVG.
 */
export function renderTrajectoryChart(container, monthly, titleLabel = 'Your Plan') {
  const W = 620, H = 256;
  const pad = { top: 18, right: 62, bottom: 34, left: 54 };
  const plotW = W - pad.left - pad.right, plotH = H - pad.top - pad.bottom;
  const maxUnits = Math.max(10_000, ...monthly.map((m) => Math.max(m.demand, m.endOnHand + m.sales * 0.1, m.endPipeline)));
  const [cashMin, cashMax] = paddedExtent(monthly.map((m) => m.cashEur), 0.18);
  const syUnits = linearScale(0, maxUnits * 1.12, pad.top + plotH, pad.top);
  const syCash = linearScale(cashMin, cashMax, pad.top + plotH, pad.top);
  const bandW = plotW / Math.max(1, monthly.length || 12), barW = Math.min(24, bandW * 0.54);

  let gridSvg = '';
  for (let i = 0; i <= 4; i += 1) {
    const valU = (maxUnits * 1.12 * i) / 4;
    const valC = cashMin + ((cashMax - cashMin) * i) / 4;
    const y = syUnits(valU);
    gridSvg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1"/>`;
    gridSvg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--ink-muted)" font-size="12" class="tabular">${Math.round(valU / 1000)}k</text>`;
    gridSvg += `<text x="${W - pad.right + 8}" y="${(y + 4).toFixed(1)}" text-anchor="start" fill="var(--cobalt-ink)" font-size="12" class="tabular">${fmtEurM(valC, 1)}</text>`;
  }

  let barsSvg = '';
  const invPts = [], pipePts = [], cashPts = [];
  monthly.forEach((m, idx) => {
    const cx = pad.left + bandW * (idx + 0.5);
    const top = syUnits(m.demand), h = Math.max(2, pad.top + plotH - top);
    const stockout = m.stockout > 500;
    const tip = escapeHtml(
      `<strong>${m.month}</strong><br/>Demand: ${formatUnits(m.demand)} · Sales: ${formatUnits(m.sales)}<br/>` +
      (m.stockout > 0 ? `<span style="color:var(--crimson-ink)">Stockout: ${formatUnits(m.stockout)}</span><br/>` : '') +
      `On-Hand: ${formatUnits(m.endOnHand)} · Pipe: ${formatUnits(m.endPipeline)}<br/>Cash: ${fmtEurM(m.cashEur, 2)} · CO₂: ${m.co2Tonnes} t` +
      (m.freeCashFlowEur !== undefined && Number.isFinite(m.freeCashFlowEur)
        ? `<br/>FCF: ${formatCompactEur(m.freeCashFlowEur, 2)} · ΔWC: ${formatSignedEur(m.wcDeltaEur ?? 0)}`
        : '')
    );
    barsSvg += `<rect x="${(cx - barW / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${stockout ? 'var(--crimson-soft)' : 'var(--bg-muted)'}" stroke="${stockout ? 'var(--crimson)' : 'var(--border-strong)'}" stroke-width="1" data-tip="${tip}" aria-label="${m.month}: Demand ${formatUnits(m.demand)}" tabindex="0" class="pareto-dot"/>`;
    barsSvg += `<text x="${cx.toFixed(1)}" y="${pad.top + plotH + 18}" text-anchor="middle" fill="var(--ink-muted)" font-size="12">${m.month}</text>`;
    invPts.push(`${cx.toFixed(1)},${syUnits(m.endOnHand).toFixed(1)}`);
    pipePts.push(`${cx.toFixed(1)},${syUnits(m.endPipeline).toFixed(1)}`);
    cashPts.push(`${cx.toFixed(1)},${syCash(m.cashEur).toFixed(1)}`);
  });

  container.innerHTML = `
    <div class="chart-wrap svg-scroll-x">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="12-month trajectory for ${escapeHtml(titleLabel)}">
        ${gridSvg}${barsSvg}
        <polyline fill="none" stroke="var(--amber)" stroke-width="2" stroke-dasharray="4 3" points="${pipePts.join(' ')}"/>
        <polyline fill="none" stroke="var(--primary)" stroke-width="2.4" stroke-linejoin="round" points="${invPts.join(' ')}"/>
        <polyline fill="none" stroke="var(--cobalt)" stroke-width="2.4" stroke-linejoin="round" points="${cashPts.join(' ')}"/>
      </svg>
      <div class="chart-tooltip" hidden></div>
    </div>
    <div class="chart-legend">
      ${legendItem('Demand (crimson = stockout)', 'border-strong')}
      ${legendItem('On-Hand Inventory', 'primary', 'line')}
      ${legendItem('Ocean Pipeline', 'amber', 'line')}
      ${legendItem('Cash Balance', 'cobalt', 'line')}
    </div>`;
  bindTooltip(container, TOOLTIP);
}

const SHORT_MONTH_MAP = {
  jan: 'Ja', feb: 'Fe', mar: 'Ma', apr: 'Ap', may: 'My', jun: 'Jn',
  jul: 'Jl', aug: 'Au', sep: 'Se', oct: 'Oc', nov: 'No', dec: 'De',
};
const SHORT_MONTH_LIST = ['Ja', 'Fe', 'Ma', 'Ap', 'My', 'Jn', 'Jl', 'Au', 'Se', 'Oc', 'No', 'De'];

function toShortMonthTick(label, idx, total) {
  const key = String(label || '').trim().slice(0, 3).toLowerCase();
  if (SHORT_MONTH_MAP[key]) return SHORT_MONTH_MAP[key];
  if (total === 12 && SHORT_MONTH_LIST[idx]) return SHORT_MONTH_LIST[idx];
  return String(label || `M${idx + 1}`).slice(0, 2);
}

/**
 * Forecast Arena P10–P50–P90 Confidence Fan Chart with Actuals & Sales Override marker.
 */
export function renderForecastFanChart(container, { bandByMonth = [], selectedModelName = 'Model', salesTotal = null, actuals = [] } = {}) {
  if (!Array.isArray(bandByMonth) || !bandByMonth.length) {
    container.innerHTML = '<div class="chart-empty">Forecast bands unavailable for this model.</div>';
    return;
  }
  const n = bandByMonth.length;
  const sumP50 = bandByMonth.reduce((a, b) => a + (Number(b.p50) || 0), 0);
  const avgP50 = sumP50 / Math.max(1, n);
  const actualByIdx = bandByMonth.map((b, i) => {
    if (Number.isFinite(b.priorYrActual)) return Number(b.priorYrActual);
    if (Number.isFinite(b.priorActual)) return Number(b.priorActual);
    if (Number.isFinite(b.actual)) return Number(b.actual);
    const a = actuals[i];
    return typeof a === 'number' ? a : Number.isFinite(a?.actual) ? Number(a.actual) : null;
  });
  const naiveVal = (b) => (Number.isFinite(b.seasonalNaive) ? Number(b.seasonalNaive) : Number.isFinite(b.naive) ? Number(b.naive) : null);

  const salesNum = Number(salesTotal);
  let salesMode = 'none', salesRatio = 1;
  if (Number.isFinite(salesNum) && salesNum > 0) {
    if (salesNum >= avgP50 * 0.25 && salesNum <= avgP50 * 3.0) salesMode = 'monthly';
    else if (salesNum >= sumP50 * 0.25 && salesNum <= sumP50 * 3.0) { salesMode = 'horizon'; salesRatio = salesNum / Math.max(1, sumP50); }
  }

  const allVals = bandByMonth.flatMap((b) => [b.p10, b.p50, b.p90, naiveVal(b)]).concat(actualByIdx.filter((v) => v != null));
  if (salesMode === 'monthly') allVals.push(salesNum);
  if (salesMode === 'horizon') allVals.push(...bandByMonth.map((b) => b.p50 * salesRatio));
  const [yMinRaw, yMaxRaw] = paddedExtent(allVals, 0.14);
  const yMin = Math.max(0, yMinRaw), yMax = Math.max(yMin + 5000, yMaxRaw);
  const hasActuals = actualByIdx.some((v) => v != null);
  const hasNaive = bandByMonth.some((b) => naiveVal(b) != null);

  const buildFanSvg = ({ cls, W, H, pad, labelFont, yFont, pillFont, pillW, shortTicks }) => {
    const plotW = W - pad.left - pad.right, plotH = H - pad.top - pad.bottom;
    const sx = (i) => pad.left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
    const sy = linearScale(yMin, yMax, pad.top + plotH, pad.top);

    let gridSvg = '';
    for (let i = 0; i <= 4; i += 1) {
      const val = yMin + ((yMax - yMin) * i) / 4, y = sy(val);
      gridSvg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1"/>` +
        `<text x="${pad.left - 6}" y="${(i === 0 ? y - 2 : y + 4.5).toFixed(1)}" text-anchor="end" fill="var(--ink-muted)" font-size="${yFont}" class="tabular">${formatCompactUnits(val)}</text>`;
    }

    const p90Pts = bandByMonth.map((b, i) => `${sx(i).toFixed(1)},${sy(b.p90).toFixed(1)}`);
    const p10Rev = [...bandByMonth].reverse().map((b, i) => `${sx(n - 1 - i).toFixed(1)},${sy(b.p10).toFixed(1)}`);
    const p75Pts = bandByMonth.map((b, i) => `${sx(i).toFixed(1)},${sy((b.p50 + b.p90) / 2).toFixed(1)}`);
    const p25Rev = [...bandByMonth].reverse().map((b, i) => `${sx(n - 1 - i).toFixed(1)},${sy((b.p50 + b.p10) / 2).toFixed(1)}`);
    const p50Pts = bandByMonth.map((b, i) => `${sx(i).toFixed(1)},${sy(b.p50).toFixed(1)}`).join(' ');
    const naivePts = bandByMonth.map((b, i) => (naiveVal(b) != null ? `${sx(i).toFixed(1)},${sy(naiveVal(b)).toFixed(1)}` : null)).filter(Boolean).join(' ');
    const actualPts = actualByIdx.map((v, i) => (v == null ? null : { x: sx(i), y: sy(v) })).filter(Boolean);
    const actualDots = actualPts.map((pt) => `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="2.3" fill="var(--ink)"/>`).join('');

    let salesSvg = '';
    if (salesMode === 'monthly') {
      const px = sx(0), py = sy(salesNum), pillX = Math.min(W - pad.right - pillW, px + 6), pillY = 2;
      const diam = `${px.toFixed(1)},${(py - 7).toFixed(1)} ${(px + 7).toFixed(1)},${py.toFixed(1)} ${px.toFixed(1)},${(py + 7).toFixed(1)} ${(px - 7).toFixed(1)},${py.toFixed(1)}`;
      salesSvg = `<line x1="${px.toFixed(1)}" y1="25" x2="${px.toFixed(1)}" y2="${pad.top + plotH}" stroke="var(--amber)" stroke-width="1.4" stroke-dasharray="3 3" opacity="0.7"/>` +
        `<polygon points="${diam}" fill="var(--amber)" stroke="var(--surface)" stroke-width="1.6" data-tip="${escapeHtml(`<strong>Current-Month Sales Input</strong><br/>Raw: ${formatUnits(salesNum)} u`)}" aria-label="Sales input ${formatUnits(salesNum)} units" tabindex="0" class="pareto-dot"/>` +
        `<rect x="${pillX.toFixed(1)}" y="${pillY}" width="${pillW}" height="23" rx="11.5" fill="var(--amber-soft)" stroke="var(--amber-border)"/>` +
        `<text x="${(pillX + pillW / 2).toFixed(1)}" y="${pillY + 16}" text-anchor="middle" fill="var(--amber-ink)" font-size="${pillFont}" font-weight="700" class="tabular">Sales: ${formatCompactUnits(salesNum)}</text>`;
    } else if (salesMode === 'horizon') {
      const pts = bandByMonth.map((b, i) => `${sx(i).toFixed(1)},${sy(b.p50 * salesRatio).toFixed(1)}`).join(' ');
      salesSvg = `<polyline fill="none" stroke="var(--amber)" stroke-width="2" stroke-dasharray="6 4" points="${pts}"/>` +
        `<circle cx="${sx(n - 1).toFixed(1)}" cy="${sy(bandByMonth[n - 1].p50 * salesRatio).toFixed(1)}" r="4.5" fill="var(--amber)" stroke="var(--surface)" stroke-width="1.5"/>`;
    }

    const xLabels = bandByMonth.map((b, i) => {
      const lbl = shortTicks ? toShortMonthTick(b.label, i, n) : (b.label || `M${i + 1}`);
      return `<text x="${sx(i).toFixed(1)}" y="${pad.top + plotH + (shortTicks ? 22 : 21)}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}" fill="var(--ink-muted)" font-size="${labelFont}">${escapeHtml(lbl)}</text>`;
    }).join('');
    const hoverDots = bandByMonth.map((b, i) => {
      const tip = escapeHtml(
        `<strong>${b.label || `M${i + 1}`} · ${selectedModelName}</strong><br/>` +
        `P90: ${formatUnits(b.p90)} · <b>P50: ${formatUnits(b.p50)}</b> · P10: ${formatUnits(b.p10)}<br/>` +
        (naiveVal(b) != null ? `Seasonal Naive: ${formatUnits(naiveVal(b))}<br/>` : '') +
        (actualByIdx[i] != null ? `Prior Yr Actual: ${formatUnits(actualByIdx[i])}` : '')
      );
      return `<circle cx="${sx(i).toFixed(1)}" cy="${sy(b.p50).toFixed(1)}" r="${shortTicks ? 4.4 : 4}" fill="var(--cobalt)" stroke="var(--surface)" stroke-width="1.6" data-tip="${tip}" aria-label="${escapeHtml(b.label || `M${i + 1}`)} P50 ${formatUnits(b.p50)}" tabindex="0" class="pareto-dot"/>`;
    }).join('');

    return `<svg class="chart-svg ${cls}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Forecast confidence fan chart for ${escapeHtml(selectedModelName)}">` +
      `${gridSvg}` +
      `<polygon points="${p90Pts.concat(p10Rev).join(' ')}" fill="var(--cobalt)" opacity="0.11"/>` +
      `<polygon points="${p75Pts.concat(p25Rev).join(' ')}" fill="var(--cobalt)" opacity="0.16"/>` +
      `${actualPts.length > 1 ? `<polyline fill="none" stroke="var(--ink)" stroke-width="2" points="${actualPts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')}"/>${actualDots}` : ''}` +
      `${naivePts ? `<polyline fill="none" stroke="var(--amber-ink)" stroke-width="1.9" stroke-dasharray="5 4" opacity="0.88" points="${naivePts}"/>` : ''}` +
      `<polyline fill="none" stroke="var(--cobalt)" stroke-width="2.6" stroke-linejoin="round" points="${p50Pts}"/>` +
      `${xLabels}${hoverDots}${salesSvg}</svg>`;
  };

  const desktopSvg = buildFanSvg({
    cls: 'fan-svg-desktop', W: 560, H: 264, pad: { top: 30, right: 18, bottom: 36, left: 54 },
    labelFont: '13.3', yFont: '13.3', pillFont: '13.3', pillW: 124, shortTicks: false,
  });
  const mobileSvg = buildFanSvg({
    cls: 'fan-svg-mobile', W: 410, H: 226, pad: { top: 30, right: 10, bottom: 32, left: 48 },
    labelFont: '15.0', yFont: '14.8', pillFont: '14.6', pillW: 136, shortTicks: true,
  });

  container.innerHTML = `
    <div class="chart-wrap fan-chart-wrap">
      ${desktopSvg}
      ${mobileSvg}
      <div class="chart-tooltip" hidden></div>
    </div>
    <div class="chart-legend">
      ${legendItem(`${escapeHtml(selectedModelName)} P50`, 'cobalt', 'line')}
      ${legendItem('P10–P90 Fan', 'cobalt', '', ';opacity:0.35')}
      ${hasActuals ? legendItem('Prior Yr Actuals', 'ink', 'line') : ''}
      ${hasNaive ? legendItem('Seasonal Naive', 'amber-ink', 'dashed') : ''}
      ${salesMode !== 'none' ? legendItem('Sales Input (This Mo)', 'amber', 'diamond') : ''}
    </div>`;
  bindTooltip(container, TOOLTIP);
}

/**
 * Vintage Sailing FVA Bridge (Gross FVA vs. Late-Churn Tax → Net FVA) + WAPE Bars.
 */
export function renderVintageFvaChart(container, vintageSummary) {
  const vs = vintageSummary;
  if (!vs || !Array.isArray(vs.monthlyVintages) || vs.monthlyVintages.length === 0) {
    container.innerHTML = '<div class="chart-empty">Commit Month 1 to unlock realized Vintage Sailing FVA vs. Late-Churn tracking.</div>';
    return;
  }

  const gross = Number(vs.grossFvaEur) || 0;
  const tax = -Math.abs(Number(vs.lateChurnTaxEur) || 0);
  const net = Number(vs.netFvaEur ?? gross + tax) || 0;
  const extVals = [0, gross, gross + tax, net];
  const [minV, maxV] = paddedExtent(extVals, 0.22);
  const W = 340, H = 196, pL = 58, pR = 14, pT = 26, pB = 42;
  const sy = linearScale(Math.min(0, minV), Math.max(1000, maxV), H - pB, pT);
  const zeroY = sy(0);

  const items = [
    { label: 'Gross FVA', low: Math.min(0, gross), high: Math.max(0, gross), val: gross, fill: gross >= 0 ? 'var(--primary)' : 'var(--crimson)' },
    { label: 'Churn Tax', low: Math.min(gross, gross + tax), high: Math.max(gross, gross + tax), val: tax, fill: 'var(--crimson)' },
    { label: 'Net FVA', low: Math.min(0, net), high: Math.max(0, net), val: net, fill: net >= 0 ? 'var(--cobalt)' : 'var(--crimson)' },
  ];
  const slot = (W - pL - pR) / 3, bw = 54;
  const bridgeSvg = items.map((it, i) => {
    const cx = pL + slot * (i + 0.5), yT = sy(it.high), h = Math.max(3, sy(it.low) - yT);
    const valY = (it.val < 0 && yT + h + 16 <= H - 22) ? yT + h + 15 : Math.max(15, yT - 6);
    const valInk = it.val < 0 ? 'var(--crimson-ink)' : it.fill === 'var(--primary)' ? 'var(--primary-ink)' : 'var(--ink)';
    return `<rect x="${(cx - bw / 2).toFixed(1)}" y="${yT.toFixed(1)}" width="${bw}" height="${h.toFixed(1)}" rx="4" fill="${it.fill}" opacity="0.92"/>` +
      `<text x="${cx.toFixed(1)}" y="${valY.toFixed(1)}" text-anchor="middle" fill="${valInk}" font-size="12" font-weight="700" class="tabular">${formatSignedEur(it.val)}</text>` +
      `<text x="${cx.toFixed(1)}" y="${H - 9}" text-anchor="middle" fill="var(--ink-muted)" font-size="12">${it.label}</text>`;
  }).join('');

  const wapeRows = [
    { label: 'Stat Baseline', val: Number(vs.statWapePct) || 0, fill: 'var(--ink-secondary)' },
    { label: 'Sales Input', val: Number(vs.salesWapePct) || 0, fill: 'var(--amber)' },
    { label: 'Consensus', val: Number(vs.consensusWapePct) || 0, fill: 'var(--cobalt)' },
  ];
  const maxWape = Math.max(20, ...wapeRows.map((r) => r.val)) * 1.18;
  const wapeSvg = wapeRows.map((r, i) => {
    const y = 28 + i * 47, barMax = 172, w = Math.max(4, (r.val / maxWape) * barMax);
    return `<text x="6" y="${y + 13.5}" fill="var(--ink-secondary)" font-size="12" font-weight="600">${r.label}</text>` +
      `<rect x="108" y="${y}" width="${barMax}" height="18" rx="6" fill="var(--ring-track)"/>` +
      `<rect x="108" y="${y}" width="${w.toFixed(1)}" height="18" rx="6" fill="${r.fill}"/>` +
      `<text x="${(108 + barMax + 8).toFixed(1)}" y="${y + 13.5}" fill="var(--ink)" font-size="12" font-weight="700" class="tabular">${formatPct(r.val, 1)}</text>`;
  }).join('');

  container.innerHTML = `
    <div class="fva-grid">
      <div class="fva-panel">
        <div class="fva-panel-title">Net FVA vs. Late-Churn Tax (€)</div>
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gross FVA minus Late-Churn Tax equals Net FVA">
          <line x1="${pL}" y1="${zeroY.toFixed(1)}" x2="${W - pR}" y2="${zeroY.toFixed(1)}" stroke="var(--chart-axis)" stroke-width="1.2"/>
          <text x="${pL - 6}" y="${(zeroY + 4).toFixed(1)}" text-anchor="end" fill="var(--ink-muted)" font-size="12" class="tabular">€0</text>
          ${bridgeSvg}
        </svg>
      </div>
      <div class="fva-panel">
        <div class="fva-panel-title">WAPE Error Comparison (lower is better)</div>
        <svg class="chart-svg" viewBox="0 0 340 176" role="img" aria-label="WAPE error comparison across Stat, Sales and Consensus forecasts">
          ${wapeSvg}
          <text x="6" y="166" fill="var(--ink-muted)" font-size="12" class="tabular">FVA vs Stat: ${formatSignedPp(vs.consensusFvaPp)} · Sales: ${formatSignedPp(vs.salesFvaPp)}</text>
        </svg>
      </div>
    </div>`;
}

// --- Customer CTS Chart ---

function extractTierMetrics(t, idx) {
  const shortName = t.shortName || t.name || t.id || `Tier ${idx + 1}`;
  const gross = Number(t.grossMarginPerUnit ?? t.grossMarginEur) || 0;
  const pick = Number(t.pickLaborPerUnit ?? t.pickPackPerUnit ?? t.pickPackEur) || 0;
  const returns = Number(t.returnsPerUnit ?? t.returnCostPerUnit ?? t.returnCostEur) || 0;
  const lastMile = Number(t.lastMilePerUnit ?? t.lastMileEur) || 0;
  const dso = Number(t.dsoCarryPerUnit ?? t.dsoCostPerUnit) || 0;
  const lastAndDso = lastMile + dso;
  const cts = Number(t.ctsPerUnit ?? (pick + returns + lastAndDso)) || 0;
  const pocket = Number(t.pocketMarginPerUnit ?? (gross - cts)) || 0;
  const demand = Math.max(0, Number(t.demandUnits) || 0);
  const alloc = Math.max(0, Number(t.allocatedUnits) || 0);
  const fillPct = Number.isFinite(t.fillPct) ? Number(t.fillPct) : (demand > 0 ? (alloc / demand) * 100 : 100);
  const slaTarget = Number(t.slaTargetPct) || 0;
  const slaPenEur = Math.max(0, Number(t.slaPenaltyEur ?? t.slaChargebackEur) || 0);
  const pocketPos = Math.max(0, pocket);
  const slaPenPerAlloc = slaPenEur > 0 ? Math.min(pocketPos, slaPenEur / Math.max(1, alloc)) : 0;
  const slaBreached = Boolean(t.slaBreached || (slaTarget > 0 && fillPct + 0.05 < slaTarget));
  const dsoDays = Number.isFinite(t.dsoDays) ? Number(t.dsoDays) : (String(t.id).includes('d2c') ? 3 : 60);
  return {
    shortName, fullName: t.name || shortName, gross, pick, returns, lastAndDso,
    cts, pocket, demand, alloc, fillPct, slaTarget, slaPenEur, slaPenPerAlloc, slaBreached, dsoDays,
  };
}

/**
 * Stage 5: 4-Tier Gross-to-Pocket Margin, Cost-to-Serve & OTIF Fill SVG (`1120×236`).
 */
export function renderCustomerCtsChart(container, customerAllocation) {
  if (!container) return;
  const rawTiers = Array.isArray(customerAllocation?.tiers) ? customerAllocation.tiers : [];
  if (!rawTiers.length) {
    container.innerHTML = '<div class="chart-empty">Customer Cost-to-Serve allocation unavailable.</div>';
    return;
  }

  const tiers = rawTiers.slice(0, 4).map(extractTierMetrics);
  const W = 1120, H = 236;
  const padLeft = 52, padRight = 16, plotTop = 38, plotBot = 144;
  const plotW = W - padLeft - padRight;
  const plotH = plotBot - plotTop;
  const colW = plotW / tiers.length;

  const maxGross = Math.max(28, ...tiers.map((m) => m.gross));
  const yMax = Math.max(35, Math.ceil((maxGross + 5) / 5) * 5);
  const tickStep = yMax >= 45 ? 15 : 10;
  const sy = (val) => plotBot - (Math.max(0, Math.min(yMax, val)) / yMax) * plotH;

  let gridSvg = '';
  for (let tick = 0; tick <= yMax; tick += tickStep) {
    const y = sy(tick);
    const isZero = tick === 0;
    gridSvg += `<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${W - padRight}" y2="${y.toFixed(1)}" stroke="${isZero ? 'var(--chart-axis)' : 'var(--chart-grid)'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
      `<text x="${padLeft - 8}" y="${(y + 4.5).toFixed(1)}" text-anchor="end" fill="var(--ink-muted)" font-size="13" class="tabular">€${tick}</text>`;
  }

  const tiersSvg = tiers.map((m, idx) => {
    const colX = padLeft + colW * idx;
    const cx = colX + colW / 2;
    const divider = idx > 0
      ? `<line x1="${colX.toFixed(1)}" y1="6" x2="${colX.toFixed(1)}" y2="230" stroke="var(--chart-grid)" stroke-width="1" stroke-dasharray="2 3"/>`
      : '';
    const breachBg = m.slaBreached
      ? `<rect x="${(colX + 4).toFixed(1)}" y="4" width="${(colW - 8).toFixed(1)}" height="228" rx="8" fill="var(--crimson)" fill-opacity="0.06"/>`
      : '';

    const gX = cx - 74, gW = 36, gY = sy(m.gross), gH = Math.max(2, plotBot - gY);
    const cX = cx - 17, cW = 34;
    const pX = cx + 38, pW = 38, pY = sy(Math.max(0, m.pocket)), pH = Math.max(2, plotBot - pY);

    const yPickTop = sy(m.gross);
    const yPickBot = sy(Math.max(0, m.gross - m.pick));
    const yRetBot = sy(Math.max(0, m.gross - m.pick - m.returns));
    const yDsoBot = sy(Math.max(0, m.pocket));

    const segRect = (y1, y2, fill, op = '1') => {
      const h = Math.max(0, y2 - y1);
      return h < 0.4 ? '' : `<rect x="${cX.toFixed(1)}" y="${y1.toFixed(1)}" width="${cW}" height="${h.toFixed(1)}" fill="${fill}" fill-opacity="${op}"/>`;
    };

    let slaBarOverlay = '';
    if (m.slaPenEur > 0 || m.slaBreached) {
      const penH = Math.min(pH, Math.max(4, (m.slaPenPerAlloc / yMax) * plotH));
      slaBarOverlay = `<rect x="${pX.toFixed(1)}" y="${pY.toFixed(1)}" width="${pW}" height="${penH.toFixed(1)}" rx="2" fill="var(--crimson)"/>` +
        `<text x="${(pX + pW / 2).toFixed(1)}" y="${(pY - 7).toFixed(1)}" text-anchor="middle" fill="var(--crimson-ink)" font-size="12.5" font-weight="750" class="tabular">-SLA</text>`;
    }

    const meterX = cx - 90, meterW = 180, meterY = 173;
    const fillW = m.alloc === 0 || m.fillPct <= 0 ? 0 : Math.max(2, Math.min(meterW, (Math.min(100, m.fillPct) / 100) * meterW));
    const meterFill = m.slaBreached ? 'var(--crimson)' : m.fillPct < 99.5 ? 'var(--amber)' : 'var(--primary)';
    const slaTick = m.slaTarget > 0
      ? `<line x1="${(meterX + (m.slaTarget / 100) * meterW).toFixed(1)}" y1="169" x2="${(meterX + (m.slaTarget / 100) * meterW).toFixed(1)}" y2="187" stroke="var(--ink)" stroke-width="2"/>`
      : '';

    const fillText = m.slaTarget > 0
      ? `Fill ${formatPct(m.fillPct, 0)} · ${m.slaTarget}% SLA`
      : `Fill ${formatPct(m.fillPct, 0)} · ${formatCompactUnits(m.alloc)} u`;

    let pillSvg = '';
    if (m.slaBreached) {
      pillSvg = `<rect x="${(cx - 62).toFixed(1)}" y="209" width="124" height="21" rx="10.5" fill="var(--crimson-soft)" stroke="var(--crimson)" stroke-width="1.3"/>` +
        `<text x="${cx.toFixed(1)}" y="224" text-anchor="middle" fill="var(--crimson-ink)" font-size="12.5" font-weight="750">SLA BREACH</text>`;
    } else if (m.slaTarget > 0) {
      pillSvg = `<rect x="${(cx - 60).toFixed(1)}" y="209" width="120" height="21" rx="10.5" fill="var(--primary-soft)" stroke="var(--primary-border)"/>` +
        `<text x="${cx.toFixed(1)}" y="224" text-anchor="middle" fill="var(--primary-ink)" font-size="12.5" font-weight="650" class="tabular">OTIF ${m.slaTarget}% OK</text>`;
    } else {
      pillSvg = `<rect x="${(cx - 58).toFixed(1)}" y="209" width="116" height="21" rx="10.5" fill="var(--bg-muted)" stroke="var(--border)"/>` +
        `<text x="${cx.toFixed(1)}" y="224" text-anchor="middle" fill="var(--ink-muted)" font-size="12.5" font-weight="600" class="tabular">${m.dsoDays}d Cash DSO</text>`;
    }

    const tip = escapeHtml(
      `<strong>${m.fullName}</strong><br/>` +
      `Gross Margin: <b>€${m.gross.toFixed(2)}/u</b><br/>` +
      `CTS: Pick -€${m.pick.toFixed(2)} · Ret -€${m.returns.toFixed(2)} · Mile/DSO -€${m.lastAndDso.toFixed(2)}<br/>` +
      `Pocket Margin: <b>€${m.pocket.toFixed(2)}/u</b><br/>` +
      `Allocated: ${formatUnits(m.alloc)} / ${formatUnits(m.demand)} u (${formatPct(m.fillPct, 1)})` +
      (m.slaTarget > 0 ? `<br/>OTIF Floor ${m.slaTarget}% · Chargeback: <b>${formatEur(m.slaPenEur)}</b>` : ''),
    );

    return `${divider}${breachBg}` +
      `<g data-tip="${tip}" tabindex="0" aria-label="${escapeHtml(m.shortName)}: Pocket €${m.pocket.toFixed(2)} per unit, fill ${formatPct(m.fillPct, 0)}${m.slaBreached ? ', SLA breach' : ''}" class="pareto-dot">` +
      `<rect x="${(colX + 2).toFixed(1)}" y="4" width="${(colW - 4).toFixed(1)}" height="228" fill="transparent"/>` +
      `<text x="${cx.toFixed(1)}" y="19" text-anchor="middle" fill="${m.slaBreached ? 'var(--crimson-ink)' : 'var(--primary-ink)'}" font-size="13.5" font-weight="750" class="tabular">Pocket €${m.pocket.toFixed(2)}/u</text>` +
      `<rect x="${gX.toFixed(1)}" y="${gY.toFixed(1)}" width="${gW}" height="${gH.toFixed(1)}" rx="3" fill="var(--cobalt-soft)" stroke="var(--cobalt)" stroke-width="1.5"/>` +
      `<text x="${(gX + gW / 2).toFixed(1)}" y="${(gY - 7).toFixed(1)}" text-anchor="middle" fill="var(--cobalt-ink)" font-size="12.5" font-weight="600" class="tabular">€${m.gross.toFixed(1)}</text>` +
      `<line x1="${(gX + gW).toFixed(1)}" y1="${gY.toFixed(1)}" x2="${cX.toFixed(1)}" y2="${gY.toFixed(1)}" stroke="var(--chart-axis)" stroke-width="1" stroke-dasharray="2 2"/>` +
      segRect(yPickTop, yPickBot, 'var(--amber)') +
      segRect(yPickBot, yRetBot, 'var(--crimson)', '0.82') +
      segRect(yRetBot, yDsoBot, 'var(--ink-muted)') +
      `<line x1="${(cX + cW).toFixed(1)}" y1="${pY.toFixed(1)}" x2="${pX.toFixed(1)}" y2="${pY.toFixed(1)}" stroke="var(--chart-axis)" stroke-width="1" stroke-dasharray="2 2"/>` +
      `<rect x="${pX.toFixed(1)}" y="${pY.toFixed(1)}" width="${pW}" height="${pH.toFixed(1)}" rx="3" fill="var(--primary)"/>` +
      slaBarOverlay +
      `<text x="${cx.toFixed(1)}" y="164" text-anchor="middle" fill="var(--ink)" font-size="13.5" font-weight="700">${escapeHtml(m.shortName)}</text>` +
      `<rect x="${meterX.toFixed(1)}" y="${meterY}" width="${meterW}" height="10" rx="5" fill="var(--ring-track)"/>` +
      (fillW > 0 ? `<rect x="${meterX.toFixed(1)}" y="${meterY}" width="${fillW.toFixed(1)}" height="10" rx="5" fill="${meterFill}"/>` : '') +
      slaTick +
      `<text x="${cx.toFixed(1)}" y="201" text-anchor="middle" fill="${m.slaBreached ? 'var(--crimson-ink)' : 'var(--ink-secondary)'}" font-size="12.5" font-weight="${m.slaBreached ? '700' : '600'}" class="tabular">${escapeHtml(fillText)}</text>` +
      pillSvg +
      '</g>';
  }).join('');

  container.innerHTML = `
    <div class="chart-wrap svg-scroll-x svg-scroll-x--wide">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Customer tier gross-to-pocket margin per unit, cost-to-serve deductions, and OTIF fill rate">
        ${gridSvg}
        ${tiersSvg}
      </svg>
      <div class="chart-tooltip" hidden></div>
    </div>
    <div class="chart-legend">
      ${legendItem('Gross Margin/u', 'cobalt-soft', '', ';border:1.5px solid var(--cobalt)')}
      ${legendItem('Pick-Pack CTS', 'amber')}
      ${legendItem('Returns &amp; SLA Penalty', 'crimson')}
      ${legendItem('Last-Mile &amp; DSO', 'ink-muted')}
      ${legendItem('Net Pocket Margin/u', 'primary')}
    </div>`;
  bindTooltip(container, { maxWidth: 244, fallbackWidth: 200 });
}

// --- Portfolio & Constraint Charts ---

const PORTFOLIO_TOOLTIP = { maxWidth: 240, fallbackWidth: 195 };

function interpolateParetoPoint(curve, cutPct) {
  if (cutPct <= curve[0].cutPct) return curve[0];
  const last = curve[curve.length - 1];
  if (cutPct >= last.cutPct) return last;
  for (let i = 0; i < curve.length - 1; i += 1) {
    const a = curve[i];
    const b = curve[i + 1];
    if (cutPct >= a.cutPct && cutPct <= b.cutPct) {
      const t = (cutPct - a.cutPct) / Math.max(1e-6, b.cutPct - a.cutPct);
      const lerp = (k) => (Number(a[k]) || 0) + t * ((Number(b[k]) || 0) - (Number(a[k]) || 0));
      return {
        cutPct,
        activeSkus: Math.round(lerp('activeSkus')),
        revRetainedPct: lerp('revRetainedPct'),
        complexitySavedPct: lerp('complexitySavedPct'),
      };
    }
  }
  return last;
}

/**
 * Stage 1: 80/20 SKU Assortment Pareto & Complexity Savings Curve SVG (`560×256`).
 */
export function renderSkuParetoChart(container, portfolio) {
  if (!container) return;
  const rawCurve = Array.isArray(portfolio?.paretoCurve) ? portfolio.paretoCurve : [];
  if (!rawCurve.length) {
    container.innerHTML = '<div class="chart-empty">Assortment Pareto curve unavailable.</div>';
    return;
  }
  const fullCurve = [...rawCurve].sort((a, b) => (Number(a.cutPct) || 0) - (Number(b.cutPct) || 0));
  const xMax = 35;
  const curve = fullCurve.filter((p) => (Number(p.cutPct) || 0) <= xMax);
  if (!curve.length || Number(curve[curve.length - 1].cutPct) < xMax) {
    curve.push(interpolateParetoPoint(fullCurve, xMax));
  }
  const tailCutPct = Math.max(0, Math.min(xMax, Number(portfolio?.tailCutPct) || 0));
  const yMax = Math.max(100, ...curve.map((p) => Math.max(Number(p.revRetainedPct) || 0, Number(p.complexitySavedPct) || 0)));

  const W = 560, H = 256;
  const pad = { top: 36, right: 18, bottom: 44, left: 50 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const sx = linearScale(0, xMax, pad.left, pad.left + plotW);
  const sy = linearScale(0, yMax, pad.top + plotH, pad.top + 4);

  const act = interpolateParetoPoint(fullCurve, tailCutPct);
  const activeSkus = Math.round(Number(portfolio?.activeSkuCount ?? act.activeSkus) || 0);
  let gridSvg = '';
  for (const tick of [0, 25, 50, 75, 100]) {
    const y = sy(tick);
    const ty = tick === 0 ? y - 2 : y + 4.5;
    gridSvg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1"/>` +
      `<text x="${pad.left - 8}" y="${ty.toFixed(1)}" text-anchor="end" fill="var(--ink-muted)" font-size="13.5" class="tabular">${tick}%</text>`;
  }
  for (let xTick = 0; xTick <= xMax; xTick += 5) {
    const x = sx(xTick);
    const anchor = xTick === 0 ? 'start' : xTick === xMax ? 'end' : 'middle';
    gridSvg += `<line x1="${x.toFixed(1)}" y1="${pad.top}" x2="${x.toFixed(1)}" y2="${pad.top + plotH}" stroke="var(--chart-grid)" stroke-width="1" stroke-dasharray="3 4"/>` +
      `<text x="${x.toFixed(1)}" y="${pad.top + plotH + 19}" text-anchor="${anchor}" fill="var(--ink-muted)" font-size="13.5" class="tabular">${xTick}%</text>`;
  }

  const revPts = curve.map((p) => `${sx(p.cutPct).toFixed(1)},${sy(p.revRetainedPct).toFixed(1)}`).join(' ');
  const compPts = curve.map((p) => `${sx(p.cutPct).toFixed(1)},${sy(p.complexitySavedPct).toFixed(1)}`).join(' ');
  const compArea = `${sx(curve[0].cutPct).toFixed(1)},${(pad.top + plotH).toFixed(1)} ${compPts} ${sx(curve[curve.length - 1].cutPct).toFixed(1)},${(pad.top + plotH).toFixed(1)}`;

  const dotsSvg = curve.map((p) => {
    const cx = sx(p.cutPct).toFixed(1);
    const tip = escapeHtml(
      `<strong>${p.cutPct}% retired (${formatUnits(p.activeSkus)} SKUs)</strong><br/>` +
      `Demand retained <b>${formatPct(p.revRetainedPct, 1)}</b><br/>` +
      `Share of potential savings <b>${formatPct(p.complexitySavedPct, 1)}</b>`,
    );
    return `<circle cx="${cx}" cy="${sy(p.revRetainedPct).toFixed(1)}" r="3.4" fill="var(--surface)" stroke="var(--cobalt)" stroke-width="1.8" data-tip="${tip}" aria-label="${p.cutPct}% cut: demand retained ${formatPct(p.revRetainedPct, 1)}, share of potential savings ${formatPct(p.complexitySavedPct, 1)}" tabindex="0" class="pareto-dot"/>` +
      `<circle cx="${cx}" cy="${sy(p.complexitySavedPct).toFixed(1)}" r="3.4" fill="var(--surface)" stroke="var(--primary)" stroke-width="1.8" data-tip="${tip}" class="pareto-dot"/>`;
  }).join('');

  const pinX = sx(tailCutPct);
  container.innerHTML = `
    <div class="chart-wrap svg-scroll-x">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Demand and savings after retiring ${tailCutPct}% of products. ${formatUnits(activeSkus)} active.">
        ${gridSvg}
        <polygon points="${compArea}" fill="var(--primary)" fill-opacity="0.06"/>
        <polyline fill="none" stroke="var(--primary)" stroke-width="2.5" stroke-linejoin="round" points="${compPts}"/>
        <polyline fill="none" stroke="var(--cobalt)" stroke-width="2.6" stroke-linejoin="round" points="${revPts}"/>
        ${dotsSvg}
        <line x1="${pinX.toFixed(1)}" y1="28" x2="${pinX.toFixed(1)}" y2="${pad.top + plotH}" stroke="var(--amber)" stroke-width="1.8" stroke-dasharray="4 3"/>
        <circle cx="${pinX.toFixed(1)}" cy="${sy(act.revRetainedPct).toFixed(1)}" r="5.5" fill="var(--cobalt)" stroke="var(--surface)" stroke-width="2"/>
        <circle cx="${pinX.toFixed(1)}" cy="${sy(act.complexitySavedPct).toFixed(1)}" r="5.5" fill="var(--primary)" stroke="var(--surface)" stroke-width="2"/>
        <text x="${pad.left + plotW / 2}" y="${H - 5}" text-anchor="middle" fill="var(--ink-secondary)" font-size="13.5" font-weight="600">Share of products retired</text>
      </svg>
      <div class="chart-tooltip" hidden></div>
    </div>
    <div class="chart-legend">
      ${legendItem('Demand retained', 'cobalt', 'line')}
      ${legendItem('Share of potential savings', 'primary', 'line')}
      ${legendItem('Current reduction', 'amber', 'dashed')}
    </div>`;
  bindTooltip(container, PORTFOLIO_TOOLTIP);
}

/**
 * Stage 4: 5-Constraint Utilization & LP Shadow-Price Horizontal Bar SVG (`560×236`).
 */
export function renderConstraintShadowChart(container, multiConstraints) {
  if (!container) return;
  const rows = Array.isArray(multiConstraints?.constraints) ? multiConstraints.constraints : [];
  if (!rows.length) {
    container.innerHTML = '<div class="chart-empty">Multi-constraint shadow prices unavailable.</div>';
    return;
  }

  const top5 = rows.slice(0, 5);
  const maxUtil = Math.max(0, ...top5.map((c) => Number(c.utilPct) || 0));
  const maxDom = Math.max(135, Math.ceil(maxUtil / 10) * 10);
  const fmtUtil = (u) => (u >= 99.5 && u < 100.5 ? formatPct(u, 1) : formatPct(u, 0));

  const W = 560, H = 236;
  const trackX = 128, trackW = 268;
  const sx = (pct) => trackX + (Math.max(0, Math.min(maxDom, pct)) / maxDom) * trackW;
  const capX = sx(100);

  const axisTicks = [
    [0, '0%', 'start', 'var(--ink-muted)', '500'],
    ...(maxDom <= 200 ? [[50, '50%', 'middle', 'var(--ink-muted)', '500']] : []),
    [100, '100% Cap', 'middle', 'var(--ink-secondary)', '700'],
    [maxDom, `${maxDom}%`, 'end', 'var(--ink-muted)', '500'],
  ];
  const axisSvg = axisTicks.map(([v, lbl, anchor, col, wt]) => (
    `<text x="${sx(v).toFixed(1)}" y="18" text-anchor="${anchor}" fill="${col}" font-size="12.5" font-weight="${wt}" class="tabular">${lbl}</text>`
  )).join('') + '<text x="508" y="18" text-anchor="middle" fill="var(--ink-muted)" font-size="12.5" font-weight="650">Shadow €/u</text>';

  const rowsSvg = top5.map((c, i) => {
    const barY = 34 + i * 37;
    const util = Number(c.utilPct) || 0;
    const sp = Number(c.shadowPriceEur) || 0;
    const fillW = Math.max(4, sx(util) - trackX);
    const barFill = c.status === 'red' ? 'var(--crimson)' : c.status === 'amber' ? 'var(--amber)' : 'var(--primary)';
    const utilInk = c.status === 'red' ? 'var(--crimson-ink)' : c.status === 'amber' ? 'var(--amber-ink)' : 'var(--ink)';
    const isBind = c.status === 'red' || c.isBinding;
    const bFill = sp > 0 ? (isBind ? 'var(--crimson-soft)' : 'var(--amber-soft)') : 'var(--bg-muted)';
    const bBorder = sp > 0 ? (isBind ? 'var(--crimson-border)' : 'var(--amber-border)') : 'var(--border)';
    const bInk = sp > 0 ? (isBind ? 'var(--crimson-ink)' : 'var(--amber-ink)') : 'var(--ink-muted)';
    const bText = sp > 0 ? `€${sp.toFixed(2)}/u` : 'Slack';
    const utilText = fmtUtil(util);
    const shortLbl = escapeHtml(c.shortLabel || c.label || c.id);
    const tip = escapeHtml(
      `<strong>${c.label || c.shortLabel}</strong><br/>` +
      `Load: <b>${formatUnits(c.load)} / ${formatUnits(c.cap)} ${c.unit || ''}</b> (${formatPct(util, 1)})<br/>` +
      `Shadow Price: <b>${sp > 0 ? `€${sp.toFixed(2)}/u` : '€0.00/u (Slack)'}</b><br/>` +
      `Relief: ${c.reliefHint || 'Within operating capacity'}`,
    );
    return `<g data-tip="${tip}" tabindex="0" aria-label="${shortLbl}: ${utilText} utilization, shadow price ${bText}" class="pareto-dot">` +
      `<rect x="2" y="${barY - 4}" width="${W - 4}" height="26" rx="6" fill="transparent"/>` +
      `<text x="6" y="${barY + 13.5}" fill="var(--ink)" font-size="12.5" font-weight="650">${shortLbl}</text>` +
      `<rect x="${trackX}" y="${barY}" width="${trackW}" height="18" rx="6" fill="var(--ring-track)"/>` +
      `<rect x="${trackX}" y="${barY}" width="${fillW.toFixed(1)}" height="18" rx="6" fill="${barFill}"/>` +
      `<text x="452" y="${barY + 13.5}" text-anchor="end" fill="${utilInk}" font-size="12.5" font-weight="700" class="tabular">${utilText}</text>` +
      `<rect x="460" y="${barY - 2}" width="96" height="22" rx="11" fill="${bFill}" stroke="${bBorder}"/>` +
      `<text x="508" y="${barY + 13.5}" text-anchor="middle" fill="${bInk}" font-size="12.5" font-weight="${sp > 0 ? '700' : '600'}" class="tabular">${bText}</text>` +
      '</g>';
  }).join('');

  const topB = multiConstraints?.topBottleneck;
  const footNote = topB && (Number(topB.shadowPriceEur) || 0) > 0
    ? `Primary choke point: ${topB.shortLabel || topB.label} (€${Number(topB.shadowPriceEur).toFixed(2)}/u marginal relief value)`
    : 'All 5 physical & financial constraints have positive slack (€0.00/u shadow price)';

  container.innerHTML = `
    <div class="chart-wrap svg-scroll-x">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="5-constraint utilization and shadow-price bar chart">
        ${axisSvg}
        ${rowsSvg}
        <line x1="${capX.toFixed(1)}" y1="24" x2="${capX.toFixed(1)}" y2="206" stroke="var(--ink)" stroke-opacity="0.65" stroke-width="1.6" stroke-dasharray="4 3"/>
        <text x="6" y="227" fill="var(--ink-muted)" font-size="12.5" class="tabular">${escapeHtml(footNote)}</text>
      </svg>
      <div class="chart-tooltip" hidden></div>
    </div>
    <div class="chart-legend">
      ${legendItem('Balanced (&lt;90%)', 'primary')}
      ${legendItem('Tight (90–99%)', 'amber')}
      ${legendItem('Binding (≥100%)', 'crimson')}
      ${legendItem('100% Cap Limit', 'ink', 'dashed')}
    </div>`;
  bindTooltip(container, PORTFOLIO_TOOLTIP);
}

// --- PVM Bridge Chart ---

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
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if (cur.length + w.length + 1 <= maxChars) cur = `${cur} ${w}`;
    else if (lines.length < 2) { lines.push(cur); cur = w; }
    else cur = `${cur} ${w}`;
  }
  if (cur) lines.push(cur);
  return lines.map((ln) => (ln.length > maxChars + 4 ? `${ln.slice(0, maxChars + 3).trim()}…` : ln));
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

  const pad = { top: 26, right: 20, bottom: 96, left: 72 };
  const W = Math.max(900, pad.left + pad.right + bars.length * 78);
  const H = 356;
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const sy = linearScale(yMin, yMax, pad.top + plotH, pad.top);

  let gridSvg = '';
  for (const val of yTicks) {
    const y = sy(val);
    gridSvg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1"/>`;
    gridSvg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--ink-muted)" font-size="12.2" class="tabular">${formatTickEur(val)}</text>`;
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
    const exactText = (b.kind === 'start' || b.kind === 'end') ? formatEur(Math.round(b.val), 0) : formatSignedExactEur(b.val);
    const valColor = isZeroDelta ? 'var(--ink-muted)' : b.kind === 'negative' ? 'var(--crimson-ink)' : b.kind === 'positive' ? 'var(--primary-ink)' : 'var(--ink)';
    const labelAbove = b.kind === 'negative' ? false : b.val >= 0;
    const labelY = labelAbove ? Math.max(15, yTop - 6) : Math.min(pad.top + plotH + 10, yBot + 15);

    const tip = escapeHtml(
      `<strong>${b.step.label}</strong><br/>` +
      `${b.kind === 'start' || b.kind === 'end' ? 'Exact Level' : 'Exact Delta'}: <b>${exactText}</b><br/>` +
      `Running EBT: ${formatEur(Math.round(b.endLevel), 0)}`
    );

    barsSvg += `<rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${fill}" opacity="0.92" data-tip="${tip}" aria-label="${escapeHtml(b.step.label)}: ${escapeHtml(exactText)}" tabindex="0" class="pareto-dot"/>`;
    barsSvg += `<text x="${cx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" fill="${valColor}" font-size="12.2" font-weight="700" class="tabular">${escapeHtml(valText)}</text>`;

    const lines = splitLabel(b.step.label, 11);
    lines.forEach((ln, li) => {
      barsSvg += `<text x="${cx.toFixed(1)}" y="${(pad.top + plotH + 29 + li * 16).toFixed(1)}" text-anchor="middle" fill="var(--ink-muted)" font-size="11.8">${escapeHtml(ln)}</text>`;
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
        <span class="badge ${gapCls}">Gap to Budget: ${formatSignedExactEur(gap)}</span>
        <span class="card-subtitle tabular">Bars rounded to €k · Hover or focus any bar for exact €</span>
      </div>
      <div class="chart-wrap svg-scroll-x svg-scroll-x--wide">
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Zero-plug PVM financial bridge waterfall chart">
          ${gridSvg}
          ${zeroLine}
          ${connectorsSvg}
          ${barsSvg}
        </svg>
        <div class="chart-tooltip" hidden></div>
      </div>
      <div class="chart-legend">
        ${legendItem('Budget Start', 'ink-secondary')}
        ${legendItem('Favorable Driver', 'primary')}
        ${legendItem('Adverse Driver', 'crimson')}
        ${legendItem('Plan EBT', 'cobalt')}
      </div>
    </div>`;

  bindTooltip(container, { maxWidth: 236, fallbackWidth: 185 });
}
