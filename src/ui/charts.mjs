/**
 * ChainCraft — Pure Crisp SVG Charts
 * Pareto Frontier, 12-Month Trajectory, Forecast Confidence Fan & Vintage FVA
 */

import {
  escapeHtml,
  fmtEurM,
  fmtEurK,
  fmtPct,
  fmtUnits,
  formatCompactEur,
  formatCompactUnits,
  formatSignedEur,
  formatSignedPp,
} from './format.mjs';

function starPath(cx, cy, outerR, innerR) {
  const pts = [];
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (-Math.PI / 2) + (i * Math.PI) / 5;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}

function linearScale(domainMin, domainMax, rangeMin, rangeMax) {
  const span = Math.max(1e-6, domainMax - domainMin);
  return (v) => rangeMin + ((v - domainMin) / span) * (rangeMax - rangeMin);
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

function bindTooltip(container) {
  const wrap = container.querySelector('.chart-wrap');
  const tip = container.querySelector('.chart-tooltip');
  if (!wrap || !tip) return;
  const show = (el) => {
    tip.innerHTML = el.getAttribute('data-tip') || '';
    tip.hidden = false;
    const wRect = wrap.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const tipW = Math.min(235, tip.offsetWidth || 190), sL = wrap.scrollLeft;
    const left = Math.min(Math.max(6, sL + wRect.width - tipW - 6), Math.max(sL + 6, sL + eRect.left - wRect.left + eRect.width / 2 - tipW / 2));
    const top = Math.max(6, eRect.top - wRect.top - tip.offsetHeight - 10);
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

function encodeParetoTip(title, p) {
  return escapeHtml(
    `<strong>${title}</strong><br/>` +
    `EBT: <b>${fmtEurK(p.ebtEur)}</b> (${fmtPct(p.ebtMarginPct)})<br/>` +
    `WC Peak: ${fmtEurM(p.peakWorkingCapitalEur, 2)} · Fill: ${fmtPct(p.serviceLevelPct)}<br/>` +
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
  const frontierDots = frontier.map((p, i) => `<circle cx="${sx(p[xKey]).toFixed(1)}" cy="${sy(p.ebtEur).toFixed(1)}" r="4.2" fill="var(--surface)" stroke="var(--cobalt)" stroke-width="2" data-tip="${encodeParetoTip('Pareto Efficient', p)}" aria-label="Pareto point ${i + 1}: EBT ${fmtEurK(p.ebtEur)}" tabindex="0" class="pareto-dot"/>`).join('');
  const optX = sx(optPt[xKey]), optY = sy(optPt.ebtEur);
  const maxX = sx(maxEbtPt[xKey]), maxY = sy(maxEbtPt.ebtEur);
  const hx = sx(humanPt[xKey]), hy = sy(humanPt.ebtEur);
  const overlapsOpt = Math.hypot(maxX - optX, maxY - optY) < 7;
  const maxMarker = overlapsOpt
    ? `<rect x="${(maxX - 11).toFixed(1)}" y="${(maxY - 11).toFixed(1)}" width="22" height="22" rx="4" fill="var(--amber-soft)" fill-opacity="0.55" stroke="var(--amber)" stroke-width="2.2" data-tip="${encodeParetoTip('Max-EBT Policy (matches OR Optimum)', maxEbtPt)}" aria-label="Max-EBT policy ${fmtEurK(maxEbtPt.ebtEur)}" tabindex="0" class="pareto-dot"/>`
    : `<rect x="${(maxX - 6).toFixed(1)}" y="${(maxY - 6).toFixed(1)}" width="12" height="12" rx="2.5" fill="var(--amber-soft)" stroke="var(--amber)" stroke-width="2.2" data-tip="${encodeParetoTip('Max-EBT Policy', maxEbtPt)}" aria-label="Max-EBT policy ${fmtEurK(maxEbtPt.ebtEur)}" tabindex="0" class="pareto-dot"/>`;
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
        <circle cx="${sx(lowCarbonPt[xKey]).toFixed(1)}" cy="${sy(lowCarbonPt.ebtEur).toFixed(1)}" r="5.5" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="2" data-tip="${encodeParetoTip('Low-Carbon Policy', lowCarbonPt)}" aria-label="Low-Carbon policy ${fmtEurK(lowCarbonPt.ebtEur)}" tabindex="0" class="pareto-dot"/>
        ${maxMarker}
        <path d="${starPath(optX, optY, 10.5, 4.8)}" fill="var(--cobalt)" stroke="var(--surface)" stroke-width="1.6" data-tip="${encodeParetoTip('OR Balanced Optimum', optPt)}" aria-label="OR Balanced Optimum ${fmtEurK(optPt.ebtEur)}" tabindex="0" class="pareto-dot"/>
        ${youCallout}
        <circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="7.5" fill="var(--primary)" stroke="var(--surface)" stroke-width="2.4" data-tip="${encodeParetoTip('Your Current Policy', humanPt)}" aria-label="Your current policy ${fmtEurK(humanPt.ebtEur)}" tabindex="0" class="pareto-dot"/>
      </svg>
      <div class="chart-tooltip" hidden></div>
    </div>
    <div class="chart-legend">
      <span class="legend-item"><span class="legend-swatch" style="background:var(--primary)"></span>Your Policy</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--cobalt)"></span>OR Optimum &amp; Pareto Curve</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--amber);border-radius:2px"></span>Max-EBT${overlapsOpt ? ' (same as OR)' : ''}</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--chart-dot-muted)"></span>Dominated (${result.evaluatedCount} swept)</span>
    </div>`;
  bindTooltip(container);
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
  const bandW = plotW / 12, barW = Math.min(24, bandW * 0.54);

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
      `<strong>${m.month}</strong><br/>Demand: ${fmtUnits(m.demand)} · Sales: ${fmtUnits(m.sales)}<br/>` +
      (m.stockout > 0 ? `<span style="color:var(--crimson-ink)">Stockout: ${fmtUnits(m.stockout)}</span><br/>` : '') +
      `On-Hand: ${fmtUnits(m.endOnHand)} · Pipe: ${fmtUnits(m.endPipeline)}<br/>Cash: ${fmtEurM(m.cashEur, 2)} · CO₂: ${m.co2Tonnes} t` +
      (m.freeCashFlowEur !== undefined && Number.isFinite(m.freeCashFlowEur)
        ? `<br/>FCF: ${formatCompactEur(m.freeCashFlowEur, 2)} · ΔWC: ${formatSignedEur(m.wcDeltaEur ?? 0)}`
        : '')
    );
    barsSvg += `<rect x="${(cx - barW / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${stockout ? 'var(--crimson-soft)' : 'var(--bg-muted)'}" stroke="${stockout ? 'var(--crimson)' : 'var(--border-strong)'}" stroke-width="1" data-tip="${tip}" aria-label="${m.month}: Demand ${fmtUnits(m.demand)}" tabindex="0" class="pareto-dot"/>`;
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
      <span class="legend-item"><span class="legend-swatch" style="background:var(--border-strong)"></span>Demand (crimson = stockout)</span>
      <span class="legend-item"><span class="legend-swatch is-line" style="background:var(--primary)"></span>On-Hand Inventory</span>
      <span class="legend-item"><span class="legend-swatch is-line" style="background:var(--amber)"></span>Ocean Pipeline</span>
      <span class="legend-item"><span class="legend-swatch is-line" style="background:var(--cobalt)"></span>Cash Balance</span>
    </div>`;
  bindTooltip(container);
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
        `<polygon points="${diam}" fill="var(--amber)" stroke="var(--surface)" stroke-width="1.6" data-tip="${escapeHtml(`<strong>Current-Month Sales Input</strong><br/>Raw: ${fmtUnits(salesNum)} u`)}" aria-label="Sales input ${fmtUnits(salesNum)} units" tabindex="0" class="pareto-dot"/>` +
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
        `P90: ${fmtUnits(b.p90)} · <b>P50: ${fmtUnits(b.p50)}</b> · P10: ${fmtUnits(b.p10)}<br/>` +
        (naiveVal(b) != null ? `Seasonal Naive: ${fmtUnits(naiveVal(b))}<br/>` : '') +
        (actualByIdx[i] != null ? `Prior Yr Actual: ${fmtUnits(actualByIdx[i])}` : '')
      );
      return `<circle cx="${sx(i).toFixed(1)}" cy="${sy(b.p50).toFixed(1)}" r="${shortTicks ? 4.4 : 4}" fill="var(--cobalt)" stroke="var(--surface)" stroke-width="1.6" data-tip="${tip}" aria-label="${escapeHtml(b.label || `M${i + 1}`)} P50 ${fmtUnits(b.p50)}" tabindex="0" class="pareto-dot"/>`;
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
      <span class="legend-item"><span class="legend-swatch is-line" style="background:var(--cobalt)"></span>${escapeHtml(selectedModelName)} P50</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--cobalt);opacity:0.35"></span>P10–P90 Fan</span>
      ${hasActuals ? '<span class="legend-item"><span class="legend-swatch is-line" style="background:var(--ink)"></span>Prior Yr Actuals</span>' : ''}
      ${hasNaive ? '<span class="legend-item"><span class="legend-swatch is-dashed" style="border-top-color:var(--amber-ink)"></span>Seasonal Naive</span>' : ''}
      ${salesMode !== 'none' ? '<span class="legend-item"><span class="legend-swatch is-diamond" style="background:var(--amber)"></span>Sales Input (This Mo)</span>' : ''}
    </div>`;
  bindTooltip(container);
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
      `<text x="${(108 + barMax + 8).toFixed(1)}" y="${y + 13.5}" fill="var(--ink)" font-size="12" font-weight="700" class="tabular">${fmtPct(r.val, 1)}</text>`;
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
