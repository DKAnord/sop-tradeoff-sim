/**
 * ChainCraft — Sandbox VN2 Simulation-First Replay & Inventory Science Panel
 * Zero-dependency inline SVG multi-curve comparison (L1 Static / L2 Error / L3 Dynamic),
 * Economic Optimal Service Targets (α* & Newsvendor CR*), Demand-Regime Order Jump,
 * and Censored-Demand "100% Accuracy" Stockout Death Spiral alert.
 */

import { DEMAND_REGIME_CATALOG, POLICY_MATURITY_CATALOG } from '../engine/model.mjs';
import { getResearchNote } from '../engine/decision-context.mjs';
import { escapeHtml, formatCompactEur, formatPct, formatUnits } from './format.mjs';

const CURVE_META = [
  {
    key: 'l1_static',
    label: 'L1 Static (z·σ·√L)',
    stroke: 'var(--amber)',
    dash: '7 5',
    shape: 'square',
    inkClass: 'is-amber',
  },
  {
    key: 'l2_error',
    label: 'L2 Error (k·RMSE, L+R)',
    stroke: 'var(--cobalt)',
    dash: '',
    shape: 'diamond',
    inkClass: 'is-cobalt',
  },
  {
    key: 'l3_dynamic',
    label: 'L3 Dynamic Cover',
    stroke: 'var(--primary)',
    dash: '',
    shape: 'circle',
    inkClass: 'is-primary',
  },
];

function fmtDeltaEurK(val) {
  const n = Math.round(Number(val) || 0);
  if (Math.abs(n) < 500) return '€0k';
  const sign = n < 0 ? '-' : '+';
  return `${sign}${formatCompactEur(Math.abs(n))}`;
}

function fmtShortEurTick(val) {
  const n = Math.round(Number(val) || 0);
  if (n >= 1_000_000) return `€${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `€${Math.round(n / 1_000)}k`;
  return `€${n}`;
}

function renderMarker(shape, cx, cy, r, fill, stroke, isBest) {
  const sr = isBest ? r + 2 : r;
  const sw = isBest ? 2.5 : 1.75;
  if (shape === 'square') {
    const d = sr * 1.65;
    return `<rect x="${(cx - d / 2).toFixed(1)}" y="${(cy - d / 2).toFixed(1)}" width="${d.toFixed(1)}" height="${d.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />`;
  }
  if (shape === 'diamond') {
    const s = sr * 1.28;
    const pts = `${cx.toFixed(1)},${(cy - s).toFixed(1)} ${(cx + s).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + s).toFixed(1)} ${(cx - s).toFixed(1)},${cy.toFixed(1)}`;
    return `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />`;
  }
  return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${sr.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />`;
}

function buildReplaySvg(replay, activeSafetyWeeks) {
  const W = 640;
  const H = 260;
  const pad = { top: 24, right: 24, bottom: 42, left: 60 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const weeks = replay.coverWeeks || [1, 2, 3, 4, 5, 6, 7];
  const minW = weeks[0] ?? 1;
  const maxW = weeks[weeks.length - 1] ?? 7;

  const allCosts = [];
  for (const m of CURVE_META) {
    for (const p of (replay.series?.[m.key] || [])) {
      if (Number.isFinite(p.totalInvCostEur)) allCosts.push(p.totalInvCostEur);
    }
  }
  const rawMin = allCosts.length ? Math.min(...allCosts) : 0;
  const rawMax = allCosts.length ? Math.max(...allCosts) : 100_000;
  const span = Math.max(10_000, rawMax - rawMin);
  const yMin = Math.max(0, rawMin - span * 0.28);
  const yMax = rawMax + span * 0.14;

  const xOf = (wk) => pad.left + ((wk - minW) / Math.max(1, maxW - minW)) * plotW;
  const yOf = (cost) => pad.top + (1 - (cost - yMin) / Math.max(1, yMax - yMin)) * plotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const val = yMin + (yMax - yMin) * t;
    const y = yOf(val);
    return `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1" />`
      + `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="12" fill="var(--ink-muted)" class="tabular">${escapeHtml(fmtShortEurTick(val))}</text>`;
  }).join('');

  const xTicks = weeks.map((wk) => {
    const x = xOf(wk);
    return `<line x1="${x.toFixed(1)}" y1="${pad.top + plotH}" x2="${x.toFixed(1)}" y2="${pad.top + plotH + 5}" stroke="var(--chart-axis)" stroke-width="1" />`
      + `<text x="${x.toFixed(1)}" y="${pad.top + plotH + 20}" text-anchor="middle" font-size="12" fill="var(--ink-muted)" class="tabular">${wk}w</text>`;
  }).join('');

  const clampedWk = Math.min(maxW, Math.max(minW, Number(activeSafetyWeeks) || 3.5));
  const refX = xOf(clampedWk);
  const refAnchor = refX > W - pad.right - 68 ? 'end' : 'start';
  const refLabelX = refAnchor === 'end' ? refX - 5 : refX + 5;
  const refLine = `<line x1="${refX.toFixed(1)}" y1="${pad.top}" x2="${refX.toFixed(1)}" y2="${pad.top + plotH}" stroke="var(--ink-muted)" stroke-width="1.4" stroke-dasharray="4 4" />`
    + `<text x="${refLabelX.toFixed(1)}" y="${pad.top - 7}" text-anchor="${refAnchor}" font-size="12" font-weight="600" fill="var(--ink-secondary)">You: ${clampedWk}w</text>`;

  const paths = [];
  const dots = [];
  let bestCallout = '';

  for (const m of CURVE_META) {
    const pts = replay.series?.[m.key] || [];
    if (!pts.length) continue;
    const best = replay.bestByMaturity?.[m.key];
    const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${xOf(p.safetyWeeks).toFixed(1)},${yOf(p.totalInvCostEur).toFixed(1)}`).join(' ');
    const dashAttr = m.dash ? ` stroke-dasharray="${m.dash}"` : '';
    paths.push(`<path d="${d}" fill="none" stroke="${m.stroke}" stroke-width="${m.key === 'l3_dynamic' ? 2.75 : 2.15}"${dashAttr} stroke-linejoin="round" stroke-linecap="round" />`);

    for (const p of pts) {
      const cx = xOf(p.safetyWeeks);
      const cy = yOf(p.totalInvCostEur);
      const isBest = Boolean(best && p.safetyWeeks === best.safetyWeeks);
      if (isBest && m.key === 'l3_dynamic') {
        dots.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="9.5" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="1.5" />`);
        const callText = `Best ${formatCompactEur(p.totalInvCostEur)}`;
        const pillW = Math.max(82, callText.length * 7.2 + 16);
        const pillH = 20;
        const plotBottom = pad.top + plotH;
        const fitsBelow = cy + 14 + pillH <= plotBottom - 3;
        const pillY = fitsBelow ? cy + 14 : Math.max(pad.top + 4, cy - 14 - pillH);
        const pillX = Math.min(W - pad.right - pillW - 4, Math.max(pad.left + 4, cx - pillW / 2));
        bestCallout = `<g class="sb-best-callout" aria-hidden="true">`
          + `<rect x="${pillX.toFixed(1)}" y="${pillY.toFixed(1)}" width="${pillW.toFixed(1)}" height="${pillH}" rx="5" fill="var(--surface, #FFFFFF)" fill-opacity="0.95" stroke="var(--primary)" stroke-width="1.15" />`
          + `<text x="${(pillX + pillW / 2).toFixed(1)}" y="${(pillY + 14).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--primary-ink)" class="tabular">${escapeHtml(callText)}</text>`
          + `</g>`;
      }
      const tip = `${m.label} · ${p.safetyWeeks}w: ${formatCompactEur(p.totalInvCostEur)} inv cost (Hold ${formatCompactEur(p.holdingEur)}, Short ${formatCompactEur(p.shortageEur)}, Liq ${formatCompactEur(p.liquidationEur)}) · Fill ${formatPct(p.serviceLevelPct)}`;
      const fill = isBest ? m.stroke : 'var(--surface)';
      const stroke = isBest ? 'var(--surface)' : m.stroke;
      dots.push(`<g role="img" aria-label="${escapeHtml(tip)}"><title>${escapeHtml(tip)}</title>${renderMarker(m.shape, cx, cy, 4.2, fill, stroke, isBest)}</g>`);
    }
  }

  return `
    <svg class="sb-science-svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="sb-vn2-title sb-vn2-desc">
      <title id="sb-vn2-title">VN2 Inventory Cost Curves by Policy Maturity</title>
      <desc id="sb-vn2-desc">Total inventory cost in euros across safety cover weeks 1 to 7 comparing L1 Static, L2 Error, and L3 Dynamic Cover policies.</desc>
      <rect x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="var(--surface-subtle)" rx="4" />
      ${yTicks}
      <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="var(--chart-axis)" stroke-width="1.2" />
      ${xTicks}
      ${refLine}
      ${paths.join('')}
      ${dots.join('')}
      ${bestCallout}
      <text x="${pad.left + plotW / 2}" y="${H - 4}" text-anchor="middle" font-size="12" fill="var(--ink-secondary)">Safety Cover Target (Weeks)</text>
    </svg>`;
}

function renderLegendSwatch(m) {
  const dashAttr = m.dash ? ` stroke-dasharray="${m.dash}"` : '';
  const mark = m.shape === 'square'
    ? `<rect x="10.5" y="4.5" width="7" height="7" fill="${m.stroke}" />`
    : m.shape === 'diamond'
      ? `<polygon points="14,3 19,8 14,13 9,8" fill="${m.stroke}" />`
      : `<circle cx="14" cy="8" r="4" fill="${m.stroke}" />`;
  return `<svg width="28" height="16" viewBox="0 0 28 16" aria-hidden="true"><line x1="1" y1="8" x2="27" y2="8" stroke="${m.stroke}" stroke-width="2.2"${dashAttr} />${mark}</svg>`;
}

export function renderSandboxSciencePanel(hostEl, { levers = {}, kpis = {}, replay = null, orderJumpDemo = null } = {}) {
  if (!hostEl || !replay) return;

  const savings = Math.round(Number(replay.l3SavingsVsL1Eur) || 0);
  const badgeCls = savings > 0 ? 'badge-good' : savings < 0 ? 'badge-warn' : 'badge-neutral';
  const badgeText = savings > 0
    ? `L3 Dynamic saves ${formatCompactEur(savings)} vs L1 Static`
    : `L3 Δ ${fmtDeltaEurK(savings)} vs L1 Static`;

  const eco = replay.economicTarget || kpis.economicTarget || {};
  const regimeId = kpis.demandRegime || levers.demandRegime || 'lost_sales';
  const regimeMeta = DEMAND_REGIME_CATALOG[regimeId] || DEMAND_REGIME_CATALOG.lost_sales;
  const maturityId = kpis.policyMaturity || levers.policyMaturity || 'default';
  const matMeta = POLICY_MATURITY_CATALOG[maturityId] || POLICY_MATURITY_CATALOG.default;
  const jump = orderJumpDemo || { lostSalesNextOrder: 100, backorderNextOrder: 165, spikeUnits: 65 };
  const backlogEnd = Number(kpis.endBacklogUnits) || 0;
  const backlogTot = Number(kpis.totalBackorderedUnits) || 0;

  const spiralAlertHtml = kpis.censoredHistory && (Number(kpis.censoredMonths) || 0) > 0
    ? `
      <div class="sb-spiral-alert" role="status">
        <strong>Sales history understates demand</strong>
        <p>
          ${Number(kpis.censoredMonths)} censored month${Number(kpis.censoredMonths) === 1 ? '' : 's'} hid
          <strong class="tabular">${formatUnits(kpis.cumulativeLostSignalUnits)} u</strong> of true demand from ERP sales feeds.
          Apparent accuracy is <strong class="tabular">${formatPct(kpis.apparentAccuracyPct)}</strong> and the fill rate is
          <strong class="tabular">${formatPct(kpis.serviceLevelPct)}</strong>.
        </p>
      </div>`
    : '';

  const bestRowsHtml = CURVE_META.map((m) => {
    const b = replay.bestByMaturity?.[m.key];
    if (!b) return '';
    const shortTag = m.key === 'l1_static' ? 'L1' : m.key === 'l2_error' ? 'L2' : 'L3';
    return `<div class="sb-best-row"><span class="sb-best-tag ${m.inkClass}">${shortTag}</span><span class="tabular">${b.safetyWeeks}w · ${formatCompactEur(b.totalInvCostEur)} · ${formatPct(b.serviceLevelPct)}</span></div>`;
  }).join('');

  const note = getResearchNote('sim_first_inventory');
  const backlogLine = (backlogEnd > 0 || backlogTot > 0)
    ? ` · Carried: ${formatUnits(backlogTot)} u (End: ${formatUnits(backlogEnd)} u)`
    : '';

  hostEl.innerHTML = `
    <div class="card-head">
      <div>
        <h2 class="card-title">VN2 Simulation-First Inventory Replay &amp; Economic Target</h2>
        <p class="card-subtitle">Active policy: ${escapeHtml(matMeta.shortLabel)} · ${escapeHtml(regimeMeta.label)} · Total inventory cost (holding + shortage + liquidation) across 1–7 wk cover.</p>
      </div>
      <span class="badge ${badgeCls} tabular">${escapeHtml(badgeText)}</span>
    </div>

    ${spiralAlertHtml}

    <div class="sb-science-metrics">
      <div class="sb-science-metric">
        <span class="sb-metric-label">Economic Optimal Target</span>
        <strong class="sb-metric-value tabular">${formatPct(eco.recommendedTargetPct ?? 0)}</strong>
        <span class="sb-metric-sub">${escapeHtml(eco.formulaLabel || 'CR* = Cᵤ/(Cᵤ+Cₒ)')} · α* ${formatPct(eco.alphaBackorderPct ?? 0)} vs CR* ${formatPct(eco.newsvendorCriticalRatioPct ?? 0)}</span>
      </div>
      <div class="sb-science-metric">
        <span class="sb-metric-label">Demand Regime &amp; Ch. 6 Order Jump</span>
        <strong class="sb-metric-value">${escapeHtml(regimeMeta.shortLabel)} (${Math.round((regimeMeta.backlogCarryShare || 0) * 100)}% carry)</strong>
        <span class="sb-metric-sub">After +${jump.spikeUnits}u spike: Lost ${jump.lostSalesNextOrder}u vs Backorder ${jump.backorderNextOrder}u${escapeHtml(backlogLine)}</span>
      </div>
      <div class="sb-science-metric">
        <span class="sb-metric-label">Best Safety Cover by Policy</span>
        <div class="sb-best-list">${bestRowsHtml}</div>
      </div>
    </div>

    <div class="sb-science-chart">
      ${buildReplaySvg(replay, levers.safetyWeeks)}
    </div>

    <div class="sb-science-legend" aria-label="Chart legend">
      ${CURVE_META.map((m) => `<span class="sb-legend-item">${renderLegendSwatch(m)}<span>${escapeHtml(m.label)}</span></span>`).join('')}
      <span class="sb-legend-item sb-legend-ref">Active cover: ${Number(levers.safetyWeeks ?? 3.5)}w</span>
    </div>

    <details class="ibp-research-drawer" style="margin-top:10px">
      <summary>Research Backing: ${escapeHtml(note.shortTitle)} (${escapeHtml(note.citation)})</summary>
      <p>${escapeHtml(note.summary)} <strong>Practice:</strong> ${escapeHtml(note.implication)}</p>
    </details>
  `;
}
