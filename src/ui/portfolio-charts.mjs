/**
 * ChainCraft — Stage 1 Assortment Pareto & Stage 4 Multi-Constraint Shadow-Price Charts
 * Pure crisp inline SVG using design tokens (Light & Obsidian Dark).
 */

import {
  escapeHtml,
  formatPct,
  formatSignedExactEur,
  formatUnits,
} from './format.mjs';

function linearScale(domainMin, domainMax, rangeMin, rangeMax) {
  const span = Math.max(1e-6, domainMax - domainMin);
  return (v) => rangeMin + ((v - domainMin) / span) * (rangeMax - rangeMin);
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
    const tipW = Math.min(240, tip.offsetWidth || 195);
    const maxL = Math.max(6, wrap.scrollLeft + wRect.width - tipW - 6);
    const rawL = wrap.scrollLeft + (eRect.left - wRect.left) + eRect.width / 2 - tipW / 2;
    tip.style.left = `${Math.min(maxL, Math.max(wrap.scrollLeft + 6, rawL))}px`;
    tip.style.top = `${Math.max(6, eRect.top - wRect.top - tip.offsetHeight - 8)}px`;
  };
  container.querySelectorAll('[data-tip]').forEach((el) => {
    el.addEventListener('pointerenter', () => show(el));
    el.addEventListener('focus', () => show(el));
    el.addEventListener('pointerleave', () => { tip.hidden = true; });
    el.addEventListener('blur', () => { tip.hidden = true; });
  });
}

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
        netMonthlyValueEur: lerp('netMonthlyValueEur'),
      };
    }
  }
  return last;
}

/**
 * Stage 1: 80/20 SKU Assortment Pareto & Complexity Savings Curve SVG (`560×256`).
 */
export function renderSkuParetoChart(container, portfolio, opts = {}) {
  if (!container) return;
  const isFashion = Boolean(opts?.isFashion || opts?.domainId === 'fashion_house' || portfolio?.paretoLabel === '90/10' || portfolio?.domainId === 'fashion_house');
  const optLow = isFashion ? 18 : 12;
  const optHigh = isFashion ? 30 : 20;
  const optLbl = isFashion ? '18–30%' : '12–20%';
  const paretoTxt = isFashion ? '90/10' : '80/20';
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
  const netValEur = Math.round(Number(act.netMonthlyValueEur ?? portfolio?.complexityCostSavedEur) || 0);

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

  const optX1 = sx(optLow), optX2 = sx(optHigh);
  const optBandSvg = `<rect x="${optX1.toFixed(1)}" y="${pad.top}" width="${(optX2 - optX1).toFixed(1)}" height="${plotH}" fill="var(--primary)" fill-opacity="0.12"/>` +
    `<line x1="${optX1.toFixed(1)}" y1="${pad.top}" x2="${optX1.toFixed(1)}" y2="${pad.top + plotH}" stroke="var(--primary)" stroke-opacity="0.55" stroke-width="1.2" stroke-dasharray="3 3"/>` +
    `<line x1="${optX2.toFixed(1)}" y1="${pad.top}" x2="${optX2.toFixed(1)}" y2="${pad.top + plotH}" stroke="var(--primary)" stroke-opacity="0.55" stroke-width="1.2" stroke-dasharray="3 3"/>` +
    `<text x="${((optX1 + optX2) / 2).toFixed(1)}" y="${pad.top + plotH - 8}" text-anchor="middle" fill="var(--primary-ink)" font-size="13.5" font-weight="700">${optLbl} Optimal</text>`;

  const revPts = curve.map((p) => `${sx(p.cutPct).toFixed(1)},${sy(p.revRetainedPct).toFixed(1)}`).join(' ');
  const compPts = curve.map((p) => `${sx(p.cutPct).toFixed(1)},${sy(p.complexitySavedPct).toFixed(1)}`).join(' ');
  const compArea = `${sx(curve[0].cutPct).toFixed(1)},${(pad.top + plotH).toFixed(1)} ${compPts} ${sx(curve[curve.length - 1].cutPct).toFixed(1)},${(pad.top + plotH).toFixed(1)}`;

  const dotsSvg = curve.map((p) => {
    const cx = sx(p.cutPct).toFixed(1);
    const tip = escapeHtml(
      `<strong>${p.cutPct}% Tail Cut (${formatUnits(p.activeSkus)} SKUs)</strong><br/>` +
      `Revenue Retained: <b>${formatPct(p.revRetainedPct, 1)}</b><br/>` +
      `Complexity Saved: <b>${formatPct(p.complexitySavedPct, 1)}</b><br/>` +
      `Net Value: <b>${formatSignedExactEur(p.netMonthlyValueEur)}/mo</b>`,
    );
    return `<circle cx="${cx}" cy="${sy(p.revRetainedPct).toFixed(1)}" r="3.4" fill="var(--surface)" stroke="var(--cobalt)" stroke-width="1.8" data-tip="${tip}" aria-label="${p.cutPct}% cut: revenue retained ${formatPct(p.revRetainedPct, 1)}, net ${formatSignedExactEur(p.netMonthlyValueEur)}" tabindex="0" class="pareto-dot"/>` +
      `<circle cx="${cx}" cy="${sy(p.complexitySavedPct).toFixed(1)}" r="3.4" fill="var(--surface)" stroke="var(--primary)" stroke-width="1.8" data-tip="${tip}" class="pareto-dot"/>`;
  }).join('');

  const pinX = sx(tailCutPct);
  const pillW = 186, netW = 178;
  const pinLeftHalf = pinX <= 290;
  const netX = pinLeftHalf ? W - pad.right - netW : pad.left;
  const pillX = pinLeftHalf
    ? Math.max(pad.left, Math.min(netX - pillW - 10, pinX - pillW / 2))
    : Math.max(netX + netW + 10, Math.min(W - pad.right - pillW, pinX - pillW / 2));
  const isOpt = tailCutPct >= optLow && tailCutPct <= optHigh;
  const isOver = tailCutPct > optHigh;
  const pFill = isOpt ? 'var(--primary-soft)' : isOver ? 'var(--crimson-soft)' : 'var(--amber-soft)';
  const pBorder = isOpt ? 'var(--primary-border)' : isOver ? 'var(--crimson-border)' : 'var(--amber-border)';
  const pInk = isOpt ? 'var(--primary-ink)' : isOver ? 'var(--crimson-ink)' : 'var(--amber-ink)';
  const nFill = netValEur > 0 ? 'var(--primary-soft)' : netValEur < 0 ? 'var(--crimson-soft)' : 'var(--bg-muted)';
  const nBorder = netValEur > 0 ? 'var(--primary-border)' : netValEur < 0 ? 'var(--crimson-border)' : 'var(--border)';
  const nInk = netValEur > 0 ? 'var(--primary-ink)' : netValEur < 0 ? 'var(--crimson-ink)' : 'var(--ink-secondary)';

  container.innerHTML = `
    <div class="chart-wrap svg-scroll-x">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${paretoTxt} SKU assortment Pareto curve at ${Math.round(tailCutPct)}% tail cut with ${formatUnits(activeSkus)} active SKUs">
        ${gridSvg}${optBandSvg}
        <polygon points="${compArea}" fill="var(--primary)" fill-opacity="0.06"/>
        <polyline fill="none" stroke="var(--primary)" stroke-width="2.5" stroke-linejoin="round" points="${compPts}"/>
        <polyline fill="none" stroke="var(--cobalt)" stroke-width="2.6" stroke-linejoin="round" points="${revPts}"/>
        ${dotsSvg}
        <line x1="${pinX.toFixed(1)}" y1="28" x2="${pinX.toFixed(1)}" y2="${pad.top + plotH}" stroke="var(--amber)" stroke-width="1.8" stroke-dasharray="4 3"/>
        <circle cx="${pinX.toFixed(1)}" cy="${sy(act.revRetainedPct).toFixed(1)}" r="5.5" fill="var(--cobalt)" stroke="var(--surface)" stroke-width="2"/>
        <circle cx="${pinX.toFixed(1)}" cy="${sy(act.complexitySavedPct).toFixed(1)}" r="5.5" fill="var(--primary)" stroke="var(--surface)" stroke-width="2"/>
        <rect x="${pillX.toFixed(1)}" y="4" width="${pillW}" height="24" rx="12" fill="${pFill}" stroke="${pBorder}"/>
        <text x="${(pillX + pillW / 2).toFixed(1)}" y="20.5" text-anchor="middle" fill="${pInk}" font-size="13.5" font-weight="700" class="tabular">${Math.round(tailCutPct)}% cut · ${formatUnits(activeSkus)} SKUs</text>
        <rect x="${netX.toFixed(1)}" y="4" width="${netW}" height="24" rx="12" fill="${nFill}" stroke="${nBorder}"/>
        <text x="${(netX + netW / 2).toFixed(1)}" y="20.5" text-anchor="middle" fill="${nInk}" font-size="13.5" font-weight="700" class="tabular">Net: ${formatSignedExactEur(netValEur)}/mo</text>
        <text x="${pad.left + plotW / 2}" y="${H - 5}" text-anchor="middle" fill="var(--ink-secondary)" font-size="13.5" font-weight="600">Long-Tail SKU Pruned (%) — Retained Demand vs. Setup Savings</text>
      </svg>
      <div class="chart-tooltip" hidden></div>
    </div>
    <div class="chart-legend">
      <span class="legend-item"><span class="legend-swatch is-line" style="background:var(--cobalt)"></span>Revenue Retained %</span>
      <span class="legend-item"><span class="legend-swatch is-line" style="background:var(--primary)"></span>Complexity / Setup Saved %</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--primary-soft);border:1px solid var(--primary-border)"></span>Optimal Zone (${optLbl})</span>
      <span class="legend-item"><span class="legend-swatch is-dashed" style="border-top-color:var(--amber)"></span>Active Cut Pin</span>
    </div>`;
  bindTooltip(container);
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
      <span class="legend-item"><span class="legend-swatch" style="background:var(--primary)"></span>Balanced (&lt;90%)</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--amber)"></span>Tight (90–99%)</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--crimson)"></span>Binding (≥100%)</span>
      <span class="legend-item"><span class="legend-swatch is-dashed" style="border-top-color:var(--ink)"></span>100% Cap Limit</span>
    </div>`;
  bindTooltip(container);
}
