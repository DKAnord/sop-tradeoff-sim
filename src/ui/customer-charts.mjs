/**
 * ChainCraft — Stage 5 Customer Tier Cost-to-Serve (CTS), Pocket Margin & OTIF Fill Chart
 * Pure crisp inline SVG (`1120×236` 4-column horizontal layout, Light & Obsidian Dark).
 */

import {
  escapeHtml,
  formatCompactUnits,
  formatEur,
  formatPct,
  formatUnits,
} from './format.mjs';

function bindTooltip(container) {
  const wrap = container.querySelector('.chart-wrap');
  const tip = container.querySelector('.chart-tooltip');
  if (!wrap || !tip) return;
  const show = (el) => {
    tip.innerHTML = el.getAttribute('data-tip') || '';
    tip.hidden = false;
    const wRect = wrap.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const tipW = Math.min(244, tip.offsetWidth || 200);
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
      <span class="legend-item"><span class="legend-swatch" style="background:var(--cobalt-soft);border:1.5px solid var(--cobalt)"></span>Gross Margin/u</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--amber)"></span>Pick-Pack CTS</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--crimson)"></span>Returns &amp; SLA Penalty</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--ink-muted)"></span>Last-Mile &amp; DSO</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--primary)"></span>Net Pocket Margin/u</span>
    </div>`;
  bindTooltip(container);
}
