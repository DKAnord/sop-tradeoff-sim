/**
 * ChainCraft — Pure Crisp SVG Charts
 * 1) Pareto Frontier Plot (EBT vs CO₂e / EBT vs Working Capital) with hover tooltips
 * 2) 12-Month Inventory, Demand & Cash Flow Trajectory Chart
 */

import { fmtEurM, fmtEurK, fmtPct, fmtUnits, escapeHtml } from './format.mjs';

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
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  const span = Math.max(1, max - min);
  return [min - span * padRatio, max + span * padRatio];
}

/**
 * Renders interactive Pareto Frontier SVG into `container`.
 * `metric` is 'carbon' (EBT vs CO₂e) or 'wc' (EBT vs Peak Working Capital).
 */
export function renderParetoChart(container, result, metric = 'carbon') {
  const isCarbon = metric === 'carbon';
  const xKey = isCarbon ? 'co2Tonnes' : 'peakWorkingCapitalEur';
  const xLabel = isCarbon ? 'Annual Freight Emissions (tCO₂e) — lower is better' : 'Peak Working Capital (€M) — lower is better';
  const frontier = isCarbon ? result.paretoCarbon : result.paretoWc;
  const cloud = isCarbon ? result.cloudCarbon : result.cloudWc;
  const humanPt = result.humanPoint;
  const optPt = result.balanced;
  const maxEbtPt = result.maxEbt;
  const lowCarbonPt = result.lowCarbon;

  const allX = [...cloud, ...frontier, humanPt, optPt, maxEbtPt, lowCarbonPt].map((p) => p[xKey]);
  const allY = [...cloud, ...frontier, humanPt, optPt, maxEbtPt, lowCarbonPt].map((p) => p.ebtEur);
  const [rawXMin, rawXMax] = paddedExtent(allX, 0.08);
  const xStep = isCarbon ? 500 : 500_000;
  const xMin = isCarbon
    ? Math.max(0, Math.floor(rawXMin / 200) * 200)
    : Math.max(0, Math.floor(rawXMin / 250_000) * 250_000);
  const xMax = Math.max(xMin + xStep, Math.ceil(rawXMax / (isCarbon ? 200 : 250_000)) * (isCarbon ? 200 : 250_000));
  const [yMin, yMax] = paddedExtent(allY, 0.12);

  const W = 700;
  const H = 330;
  const pad = { top: 22, right: 24, bottom: 48, left: 66 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const sx = linearScale(xMin, xMax, pad.left, pad.left + plotW);
  const sy = linearScale(yMin, yMax, pad.top + plotH, pad.top);

  const xTicks = 5;
  const yTicks = 4;
  let gridSvg = '';
  for (let i = 0; i <= yTicks; i += 1) {
    const val = yMin + ((yMax - yMin) * i) / yTicks;
    const y = sy(val);
    gridSvg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1" />`;
    gridSvg += `<text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--ink-muted)" font-size="11" class="tabular">${fmtEurM(val, 1)}</text>`;
  }
  for (let i = 0; i <= xTicks; i += 1) {
    const val = xMin + ((xMax - xMin) * i) / xTicks;
    const x = sx(val);
    const label = isCarbon ? `${Math.round(val).toLocaleString('en-US')}` : fmtEurM(val, 1);
    gridSvg += `<line x1="${x.toFixed(1)}" y1="${pad.top}" x2="${x.toFixed(1)}" y2="${pad.top + plotH}" stroke="var(--chart-grid)" stroke-width="1" stroke-dasharray="3 4" />`;
    gridSvg += `<text x="${x.toFixed(1)}" y="${pad.top + plotH + 18}" text-anchor="middle" fill="var(--ink-muted)" font-size="11" class="tabular">${label}</text>`;
  }

  const linePts = frontier.map((p) => `${sx(p[xKey]).toFixed(1)},${sy(p.ebtEur).toFixed(1)}`).join(' ');
  const cloudSvg = cloud
    .map((p) => `<circle cx="${sx(p[xKey]).toFixed(1)}" cy="${sy(p.ebtEur).toFixed(1)}" r="2.7" fill="var(--chart-dot-muted)" opacity="0.48" data-tip="${encodeTip('Dominated Policy', p)}" tabindex="0" class="pareto-dot" />`)
    .join('');

  const frontierDots = frontier
    .map((p) => `<circle cx="${sx(p[xKey]).toFixed(1)}" cy="${sy(p.ebtEur).toFixed(1)}" r="4.2" fill="var(--surface)" stroke="var(--cobalt)" stroke-width="2" data-tip="${encodeTip('Pareto Efficient', p)}" tabindex="0" class="pareto-dot" />`)
    .join('');

  const humanX = sx(humanPt[xKey]).toFixed(1);
  const humanY = sy(humanPt.ebtEur).toFixed(1);
  const optX = sx(optPt[xKey]);
  const optY = sy(optPt.ebtEur);
  const lowX = sx(lowCarbonPt[xKey]).toFixed(1);
  const lowY = sy(lowCarbonPt.ebtEur).toFixed(1);
  const maxX = sx(maxEbtPt[xKey]).toFixed(1);
  const maxY = sy(maxEbtPt.ebtEur).toFixed(1);

  const maxSameAsOpt = Math.abs(Number(maxX) - optX) < 3 && Math.abs(Number(maxY) - optY) < 3;
  const maxMarker = maxSameAsOpt
    ? ''
    : `<rect x="${Number(maxX) - 5}" y="${Number(maxY) - 5}" width="10" height="10" rx="2" fill="var(--amber-soft)" stroke="var(--amber)" stroke-width="2" data-tip="${encodeTip('Max-EBT Policy', maxEbtPt)}" tabindex="0" class="pareto-dot" />`;

  container.innerHTML = `
    <div class="chart-wrap">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Pareto frontier comparing EBT against ${isCarbon ? 'CO2e emissions' : 'working capital'}">
        ${gridSvg}
        <text x="${pad.left + plotW / 2}" y="${H - 8}" text-anchor="middle" fill="var(--ink-secondary)" font-size="11.5" font-weight="600">${escapeHtml(xLabel)}</text>
        <text x="16" y="${pad.top + plotH / 2}" text-anchor="middle" fill="var(--ink-secondary)" font-size="11.5" font-weight="600" transform="rotate(-90 16 ${pad.top + plotH / 2})">Annual EBT (€M)</text>
        ${cloudSvg}
        <polyline fill="none" stroke="var(--cobalt)" stroke-width="2.4" stroke-linejoin="round" points="${linePts}" />
        ${frontierDots}
        <circle cx="${lowX}" cy="${lowY}" r="5" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="2" data-tip="${encodeTip('Low-Carbon Policy', lowCarbonPt)}" tabindex="0" class="pareto-dot" />
        ${maxMarker}
        <path d="${starPath(optX, optY, 10.5, 4.8)}" fill="var(--cobalt)" stroke="var(--surface)" stroke-width="1.6" data-tip="${encodeTip('OR Balanced Optimum', optPt)}" tabindex="0" class="pareto-dot" />
        <circle cx="${humanX}" cy="${humanY}" r="7.5" fill="var(--primary)" stroke="var(--surface)" stroke-width="2.4" data-tip="${encodeTip('Your Current Policy', humanPt)}" tabindex="0" class="pareto-dot" />
      </svg>
      <div class="chart-tooltip" hidden></div>
    </div>
    <div class="chart-legend">
      <span class="legend-item"><span class="legend-swatch" style="background:var(--primary)"></span>Your Policy</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--cobalt)"></span>OR Balanced Optimum &amp; Pareto Curve</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--amber)"></span>Max-EBT</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--chart-dot-muted)"></span>Dominated (${result.evaluatedCount} swept)</span>
    </div>`;

  bindTooltip(container);
}

/**
 * Renders 12-Month Inventory, Demand & Cash Flow Trajectory SVG.
 */
export function renderTrajectoryChart(container, monthly, titleLabel = 'Your Plan') {
  const W = 700;
  const H = 265;
  const pad = { top: 20, right: 64, bottom: 38, left: 58 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const maxUnits = Math.max(10_000, ...monthly.map((m) => Math.max(m.demand, m.endOnHand + m.sales * 0.1, m.endPipeline)));
  const cashVals = monthly.map((m) => m.cashEur);
  const [cashMin, cashMax] = paddedExtent(cashVals, 0.18);

  const syUnits = linearScale(0, maxUnits * 1.12, pad.top + plotH, pad.top);
  const syCash = linearScale(cashMin, cashMax, pad.top + plotH, pad.top);
  const bandW = plotW / 12;
  const barW = Math.min(26, bandW * 0.52);

  let gridSvg = '';
  for (let i = 0; i <= 4; i += 1) {
    const valU = (maxUnits * 1.12 * i) / 4;
    const valC = cashMin + ((cashMax - cashMin) * i) / 4;
    const y = syUnits(valU);
    gridSvg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1" />`;
    gridSvg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--ink-muted)" font-size="10.5" class="tabular">${Math.round(valU / 1000)}k</text>`;
    gridSvg += `<text x="${W - pad.right + 8}" y="${(y + 4).toFixed(1)}" text-anchor="start" fill="var(--cobalt-ink)" font-size="10.5" class="tabular">${fmtEurM(valC, 1)}</text>`;
  }

  let barsSvg = '';
  const invPts = [];
  const pipePts = [];
  const cashPts = [];
  monthly.forEach((m, idx) => {
    const cx = pad.left + bandW * (idx + 0.5);
    const barTop = syUnits(m.demand);
    const barH = Math.max(2, pad.top + plotH - barTop);
    const tip = encodeMonthTip(m);
    const hasStockout = m.stockout > 500;
    barsSvg += `<rect x="${(cx - barW / 2).toFixed(1)}" y="${barTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="${hasStockout ? 'var(--crimson-soft)' : 'var(--bg-muted)'}" stroke="${hasStockout ? 'var(--crimson)' : 'var(--border-strong)'}" stroke-width="1" data-tip="${tip}" tabindex="0" class="pareto-dot" />`;
    barsSvg += `<text x="${cx.toFixed(1)}" y="${pad.top + plotH + 18}" text-anchor="middle" fill="var(--ink-muted)" font-size="10.5">${m.month}</text>`;
    invPts.push(`${cx.toFixed(1)},${syUnits(m.endOnHand).toFixed(1)}`);
    pipePts.push(`${cx.toFixed(1)},${syUnits(m.endPipeline).toFixed(1)}`);
    cashPts.push(`${cx.toFixed(1)},${syCash(m.cashEur).toFixed(1)}`);
  });

  container.innerHTML = `
    <div class="chart-wrap">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="12-month trajectory for ${escapeHtml(titleLabel)}">
        ${gridSvg}
        ${barsSvg}
        <polyline fill="none" stroke="var(--amber)" stroke-width="2" stroke-dasharray="4 3" points="${pipePts.join(' ')}" />
        <polyline fill="none" stroke="var(--primary)" stroke-width="2.4" stroke-linejoin="round" points="${invPts.join(' ')}" />
        <polyline fill="none" stroke="var(--cobalt)" stroke-width="2.4" stroke-linejoin="round" points="${cashPts.join(' ')}" />
      </svg>
      <div class="chart-tooltip" hidden></div>
    </div>
    <div class="chart-legend">
      <span class="legend-item"><span class="legend-swatch" style="background:var(--border-strong)"></span>Demand (units, crimson if stockout)</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--primary)"></span>On-Hand Inventory</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--amber)"></span>Ocean Pipeline (dashed)</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--cobalt)"></span>Cash Balance (right axis)</span>
    </div>`;

  bindTooltip(container);
}

function encodeTip(title, p) {
  return escapeHtml(
    `<strong>${title}</strong><br/>` +
    `EBT: <b>${fmtEurK(p.ebtEur)}</b> (${fmtPct(p.ebtMarginPct)})<br/>` +
    `WC Peak: ${fmtEurM(p.peakWorkingCapitalEur, 2)} · Fill: ${fmtPct(p.serviceLevelPct)}<br/>` +
    `CO₂e: ${Math.round(p.co2Tonnes)} t (${p.co2PerUnitKg.toFixed(2)} kg/u)<br/>` +
    `Air ${p.airChasePct}% · Safety ${p.safetyWeeks}w · Mkdn Wk ${p.markdownWeek}`
  );
}

function encodeMonthTip(m) {
  return escapeHtml(
    `<strong>${m.month}</strong><br/>` +
    `Demand: ${fmtUnits(m.demand)} · Sales: ${fmtUnits(m.sales)}<br/>` +
    (m.stockout > 0 ? `<span style="color:var(--crimson-ink)">Stockout: ${fmtUnits(m.stockout)}</span><br/>` : '') +
    `On-Hand: ${fmtUnits(m.endOnHand)} · Pipe: ${fmtUnits(m.endPipeline)}<br/>` +
    `Cash: ${fmtEurM(m.cashEur, 2)} · CO₂: ${m.co2Tonnes} t`
  );
}

function bindTooltip(container) {
  const wrap = container.querySelector('.chart-wrap');
  const tip = container.querySelector('.chart-tooltip');
  if (!wrap || !tip) return;
  const targets = container.querySelectorAll('[data-tip]');

  const show = (el) => {
    const raw = el.getAttribute('data-tip') || '';
    tip.innerHTML = raw;
    tip.hidden = false;
    const wRect = wrap.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const left = Math.min(wRect.width - 230, Math.max(8, eRect.left - wRect.left + eRect.width / 2 - 90));
    const top = Math.max(8, eRect.top - wRect.top - tip.offsetHeight - 10);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };

  targets.forEach((el) => {
    el.addEventListener('pointerenter', () => show(el));
    el.addEventListener('focus', () => show(el));
    el.addEventListener('pointerleave', () => { tip.hidden = true; });
    el.addEventListener('blur', () => { tip.hidden = true; });
  });
}
