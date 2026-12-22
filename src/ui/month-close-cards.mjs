/**
 * ChainCraft — Month-End Closing Reveal Visual Sections & Causal Attribution Cards
 * Pure ESM builders for Winner Ribbon, Tab 1 Standings/Ripple, Forecast Race, YTD Sparkline & Decision Impact Breakdown.
 */

import { MONTH_NAMES } from '../engine/ibp-cycle.mjs';
import {
  escapeHtml, formatCompactEur, formatCompactUnits, formatEur,
  formatPct, formatSignedEur, formatSignedPct, formatUnits,
} from './format.mjs';
import { buildMpRoundStandingsHtml } from './mp-hud.mjs';
import { buildRoleplayMonthRevealHtml } from './roleplay-reveal.mjs';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function buildMpStandingsSection(r) {
  if (!Array.isArray(r?.mpRoundStandings) || r.mpRoundStandings.length === 0) return '';
  const botEntry = r.bot
    ? { ...r.bot, cumEbtEur: r.bot.cumEbtEur ?? r.cumBotEbtSeries?.at(-1) ?? r.bot.ebtEur }
    : null;
  return buildMpRoundStandingsHtml(r.mpRoundStandings, r.mpSelfId || '', botEntry);
}

export function buildModePrimarySection(r) {
  const mpHtml = buildMpStandingsSection(r);
  const rpHtml = r?.roleplayReport ? buildRoleplayMonthRevealHtml(r.roleplayReport, r.rpSelfSeatIds || []) : '';
  return `${mpHtml}${rpHtml}`;
}

export function buildWinnerRibbon(r) {
  const pEbtVal = Number(r.player?.ebtEur) || 0;
  const bEbtVal = Number(r.bot?.ebtEur) || 0;
  const delta = Math.round(r.ebtDeltaVsBotEur ?? (pEbtVal - bEbtVal));
  const pEbt = formatCompactEur(pEbtVal, 2);
  const bEbt = formatCompactEur(bEbtVal, 2);
  if (Math.abs(delta) < 500) {
    return `<div class="mc-winner-ribbon is-tie"><span>Dead heat with OR Bot this month</span><span class="mc-winner-meta">${pEbt} vs ${bEbt} OR</span></div>`;
  }
  if (delta > 0) {
    return `<div class="mc-winner-ribbon"><span>You beat OR Bot by +${formatEur(delta, 0)}</span><span class="mc-winner-meta">${pEbt} vs ${bEbt} OR</span></div>`;
  }
  return `<div class="mc-winner-ribbon is-loss"><span>OR Bot edged ahead by ${formatEur(Math.abs(delta), 0)}</span><span class="mc-winner-meta">${pEbt} vs ${bEbt} OR</span></div>`;
}

export function buildRaceSection(r) {
  const actual = Math.max(1, Number(r.player?.actualTotal) || 0);
  const stat = Number(r.player?.statTotal) || 0;
  const sales = Number(r.salesTotal) || 0;
  const cons = Number(r.player?.consensusTotal) || 0;
  const maxU = Math.max(1, actual, stat, sales, cons);
  const errOf = (u) => ((u - actual) / actual) * 100;
  const errCls = (absErr) => (absErr <= 3 ? 'is-pos' : absErr <= 8 ? 'is-warn' : 'is-neg');
  const candidates = [
    { key: 'stat', label: 'Stat Baseline', units: stat, err: errOf(stat), barCls: 'is-stat', delay: 200 },
    { key: 'sales', label: 'Sales Input', units: sales, err: errOf(sales), barCls: 'is-sales', delay: 255 },
    { key: 'cons', label: 'Your Consensus', units: cons, err: errOf(cons), barCls: 'is-cons', delay: 310 },
  ];
  const winner = candidates.reduce((best, cur) => (Math.abs(cur.err) < Math.abs(best.err) ? cur : best));
  const [absStat, absSales, absCons] = candidates.map((c) => Math.abs(c.err));

  let callout = '';
  let calloutCls = '';
  if (Math.abs(absSales - absCons) < 0.05 && Math.abs(absStat - absCons) < 0.05) {
    callout = 'Dead heat — Stat, Sales & Consensus matched!';
  } else if (winner.key === 'cons') {
    const beatSales = absSales - absCons, beatStat = absStat - absCons;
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
    `<div class="mc-race-row is-actual"><div class="mc-race-meta"><span class="mc-race-label">Actual Demand</span><span class="mc-race-nums"><span>${formatCompactUnits(actual)} u</span><span class="mc-race-err">Actual</span></span></div><div class="mc-race-track"><div class="mc-race-fill is-actual" style="--mc-bar:${clamp((actual / maxU) * 100, 3, 100).toFixed(1)}%;--mc-delay:365ms"></div></div></div>`,
  ].join('');

  return `<section class="mc-section-card" style="--mc-delay:190ms" aria-label="Demand forecast comparison"><div class="mc-section-head"><h3 class="mc-section-title">Who Was Right?</h3><span class="mc-callout ${calloutCls}">${escapeHtml(callout)}</span></div><div class="mc-race-list">${rows}</div></section>`;
}

function polylineLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return Math.max(10, Math.ceil(len + 4));
}

function niceSparkTicks(minVal, maxVal) {
  const loRaw = Math.min(0, minVal), hiRaw = Math.max(0, maxVal);
  const rawStep = Math.max(25_000, hiRaw - loRaw) / 2;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const yMin = Math.floor(loRaw / step) * step;
  const yMax = Math.max(yMin + step * 2, Math.ceil(hiRaw / step) * step);
  return { yMin, yMax, ticks: [yMin, (yMin + yMax) / 2, yMax] };
}

export function buildSparklineSection(r) {
  const pRaw = Array.isArray(r.cumPlayerEbtSeries) && r.cumPlayerEbtSeries.length ? r.cumPlayerEbtSeries : [Number(r.player?.ebtEur) || 0];
  const bRaw = Array.isArray(r.cumBotEbtSeries) && r.cumBotEbtSeries.length ? r.cumBotEbtSeries : [Number(r.bot?.ebtEur) || 0];
  const pSeries = [0, ...pRaw], bSeries = [0, ...bRaw];
  const n = Math.max(pSeries.length, bSeries.length);
  const allVals = [...pSeries, ...bSeries, 0];
  const { yMin, yMax, ticks: gridVals } = niceSparkTicks(Math.min(...allVals), Math.max(...allVals));

  const W = 320, H = 98;
  const pad = { top: 10, right: 12, bottom: 18, left: 54 };
  const plotW = W - pad.left - pad.right, plotH = H - pad.top - pad.bottom;
  const sx = (i) => pad.left + (n <= 1 ? plotW : (i / (n - 1)) * plotW);
  const sy = (v) => pad.top + plotH - ((v - yMin) / Math.max(1, yMax - yMin)) * plotH;

  const pPts = pSeries.map((v, i) => [sx(i), sy(v)]);
  const bPts = bSeries.map((v, i) => [sx(i), sy(v)]);
  const toPath = (pts) => pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const gridSvg = gridVals.map((v) => {
    const y = sy(v).toFixed(1);
    return `<line class="mc-spark-grid" x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}"/><text class="mc-spark-label" x="${pad.left - 6}" y="${(Number(y) + 4).toFixed(1)}" text-anchor="end">${formatCompactEur(v, 0)}</text>`;
  }).join('');
  const zeroSvg = yMin < 0 && yMax > 0
    ? `<line class="mc-spark-zero" x1="${pad.left}" y1="${sy(0).toFixed(1)}" x2="${W - pad.right}" y2="${sy(0).toFixed(1)}"/>`
    : '';

  const curIdx = Math.max(0, Math.min(11, r.monthIdx ?? (pRaw.length - 1)));
  const mNames = r?.fashionTelemetry?.monthNames || MONTH_NAMES;
  const xEndLbl = mNames[curIdx] || r.monthLabel || 'Month';
  const xMidSvg = pRaw.length >= 4
    ? `<text class="mc-spark-label" x="${sx(Math.floor((n - 1) / 2)).toFixed(1)}" y="${H - 4}" text-anchor="middle">${mNames[Math.floor((pRaw.length - 1) / 2)] || ''}</text>`
    : '';
  const pLast = pPts[pPts.length - 1], bLast = bPts[bPts.length - 1];
  const pFinal = pRaw[pRaw.length - 1] ?? 0, bFinal = bRaw[bRaw.length - 1] ?? 0;

  return `<section class="mc-spark-card" style="--mc-delay:225ms" aria-label="YTD cumulative EBT race">
    <div class="mc-section-head"><h3 class="mc-section-title">YTD EBT Race</h3><span class="mc-race-err">€0 → ${escapeHtml(xEndLbl)}</span></div>
    <svg class="mc-spark-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative EBT: You ${formatCompactEur(pFinal, 2)} versus OR Bot ${formatCompactEur(bFinal, 2)}">
      ${gridSvg}${zeroSvg}
      <path class="mc-spark-line is-bot" d="${toPath(bPts)}" style="--mc-dash:${polylineLength(bPts)}"/>
      <path class="mc-spark-line is-player" d="${toPath(pPts)}" style="--mc-dash:${polylineLength(pPts)}"/>
      <circle class="mc-spark-dot" cx="${bLast[0].toFixed(1)}" cy="${bLast[1].toFixed(1)}" r="4" fill="var(--cobalt)"/>
      <circle class="mc-spark-dot" cx="${pLast[0].toFixed(1)}" cy="${pLast[1].toFixed(1)}" r="4.5" fill="var(--primary)"/>
      <text class="mc-spark-label" x="${pad.left}" y="${H - 4}" text-anchor="start">Start</text>
      ${xMidSvg}
      <text class="mc-spark-label" x="${W - pad.right}" y="${H - 4}" text-anchor="end">${escapeHtml(xEndLbl)}</text>
    </svg>
    <div class="mc-spark-legend">
      <span class="mc-legend-item"><span class="mc-legend-dot is-player"></span>You: ${formatCompactEur(pFinal, 2)}</span>
      <span class="mc-legend-item"><span class="mc-legend-dot is-bot"></span>OR Bot: ${formatCompactEur(bFinal, 2)}</span>
    </div>
  </section>`;
}

function buildLegacyAttribution(r) {
  const p = r.player || {}, positives = [], negatives = [];
  const fva = Math.round(Number(r.monthNetFvaEur) || 0);
  const polAdv = Math.round(Number(r.policyAdvantageEur ?? p.policyAdvantageEur) || 0);
  const slaPen = Math.round(Number(r.slaChargebackEur ?? p.slaChargebackEur) || 0);
  const churn = Math.round(Number(p.churnTaxEur) || 0);
  const tailCut = Math.round(Number(r.tailCutPct ?? p.tailCutPct) || 0);
  const actSkus = Number(r.activeSkuCount ?? p.activeSkuCount) || 0;

  if (fva >= 2_500) {
    positives.push({
      lever: 'Sales Consensus', ebtImpactEur: fva, metricChip: `Auto-Debias ${r.autoDebias ? 'On' : 'Off'}`,
      title: `${r.modelName || 'Statistical Model'} · ${Math.round(r.salesWeightPct ?? 0)}% Sales blend added FVA`,
      detail: 'Consensus demand signal improved forecast fit against realized customer orders.',
    });
  } else if (fva <= -2_500) {
    negatives.push({
      lever: 'Sales Consensus', ebtImpactEur: fva, metricChip: `${Math.round(r.salesWeightPct ?? 0)}% Sales`,
      title: 'Forecast consensus drifted from realized demand',
      detail: 'Rebalance commercial weight and Auto-Debias governance in Stage 3.',
    });
  }
  if (polAdv >= 2_500) {
    positives.push({
      lever: 'Customer & SLAs', ebtImpactEur: polAdv, metricChip: 'CTS Shield',
      title: 'Priority allocation protected high-margin tiers & OTIF floors',
      detail: 'Shielded strategic customer margin relative to pro-rata fair-share rationing.',
    });
  }
  if (slaPen >= 2_500) {
    negatives.push({
      lever: 'Customer & SLAs', ebtImpactEur: -slaPen, metricChip: 'SLA Penalty',
      title: 'Key-Account OTIF SLA chargebacks reduced realized EBT',
      detail: 'Use Stage 5 Pocket-Margin LP during tight supply months to protect 95% OTIF floors.',
    });
  }
  if (churn >= 10_000) {
    negatives.push({
      lever: 'Frozen Window', ebtImpactEur: -churn, metricChip: 'Late-Churn',
      title: 'Order swing inside frozen window incurred Late-Churn Tax',
      detail: 'Smooth month-to-month consensus swings and pull peak volume forward early.',
    });
  }
  if (positives.length === 0) {
    const execGain = Math.max(0, Math.round(Number(r.ebtDeltaVsPlanEur) || 0));
    const skuChip = tailCut > 0 && actSkus > 0 ? `${formatUnits(actSkus)} SKUs (-${tailCut}%)` : `Hub ${formatPct(p.peakHubUtilPct ?? 0, 0)}`;
    positives.push({
      lever: r.shockTitle ? 'Shock Response' : 'Network Execution', ebtImpactEur: execGain,
      pillText: execGain > 0 ? '' : `${formatPct(p.serviceLevelPct ?? 0, 1)} fill`, metricChip: skuChip,
      title: r.shockTitle ? `${r.shockTitle}${r.shockOptionLabel ? ` → ${r.shockOptionLabel}` : ''}` : `${r.opsResponseLabel || 'Baseline network flow'} delivered ${formatPct(p.serviceLevelPct ?? 0, 1)} fill`,
      detail: (r.stockoutUnits ?? 0) > 0 ? `Executed monthly supply plan with ${formatUnits(r.stockoutUnits)} u unserved.` : 'Served realized customer demand across regional hubs with 0 stockouts.',
    });
  }
  return {
    positives, negatives,
    totalPositiveEur: positives.reduce((s, x) => s + (Number(x.ebtImpactEur) || 0), 0),
    totalNegativeEur: negatives.reduce((s, x) => s + (Number(x.ebtImpactEur) || 0), 0),
    isCleanExecution: negatives.length === 0,
    headlineTakeaway: r.decisionPostMortem?.note || (negatives.length === 0
      ? 'Clean monthly execution across forecast consensus, capacity flow, and customer fulfillment.'
      : `${positives[0].lever} supported month EBT, partially offset by ${negatives[0].lever}.`),
  };
}

function cleanSecondaryChip(item) {
  let chip = String(item.metricChip || '').trim();
  if (!chip || (item.isMissedOpportunity && /^missed\b/i.test(chip))) return '';
  if (item.stageHint) {
    const suffix = `· ${item.stageHint}`;
    if (chip.endsWith(suffix)) chip = chip.slice(0, -suffix.length).trim();
    else if (chip === item.stageHint) chip = '';
  }
  return chip;
}

function renderPosCard(item, idx) {
  const val = Number(item.ebtImpactEur) || 0;
  const pill = val > 0 ? `+${formatCompactEur(val, 1)}` : (item.pillText || 'On Plan');
  const chip = cleanSecondaryChip(item);
  return `<article class="mc-attrib-item is-pos" style="--mc-delay:${270 + idx * 45}ms"><div class="mc-attrib-top"><div class="mc-attrib-tags"><span class="mc-lever-tag">${escapeHtml(item.lever || 'Driver')}</span>${chip ? `<span class="mc-metric-chip">${escapeHtml(chip)}</span>` : ''}</div><span class="mc-impact-pill is-pos">${escapeHtml(pill)}</span></div><p class="mc-attrib-title">${escapeHtml(item.title || '')}</p>${item.detail ? `<p class="mc-attrib-detail">${escapeHtml(item.detail)}</p>` : ''}</article>`;
}

function renderNegCard(item, idx) {
  const isMissed = Boolean(item.isMissedOpportunity);
  const absVal = Math.abs(Number(item.ebtImpactEur) || 0);
  const pill = isMissed ? `Missed +${formatCompactEur(absVal, 1)}` : (absVal >= 500 ? formatSignedEur(-absVal) : `-${formatCompactEur(absVal, 1)}`);
  const chip = cleanSecondaryChip(item);
  const toneCls = isMissed ? 'is-missed' : 'is-neg';
  return `<article class="mc-attrib-item ${toneCls}" style="--mc-delay:${285 + idx * 45}ms"><div class="mc-attrib-top"><div class="mc-attrib-tags"><span class="mc-lever-tag">${escapeHtml(item.lever || 'Drag')}</span>${item.stageHint ? `<span class="mc-stage-pill">${escapeHtml(item.stageHint)}</span>` : ''}${chip ? `<span class="mc-metric-chip">${escapeHtml(chip)}</span>` : ''}</div><span class="mc-impact-pill ${toneCls}">${escapeHtml(pill)}</span></div><p class="mc-attrib-title">${escapeHtml(item.title || '')}</p>${item.detail ? `<p class="mc-attrib-detail">${escapeHtml(item.detail)}</p>` : ''}</article>`;
}

function resolveAttribution(r) {
  const raw = r.attribution;
  return (raw && Array.isArray(raw.positives) && raw.positives.length > 0) ? raw : buildLegacyAttribution(r);
}

function buildSleeperCalloutHtml(r) {
  const mb = r?.missedBreakout;
  if (!mb?.occurred) return '';
  const title = escapeHtml(mb.title || 'Seasonal Breakout SKU');
  if (mb.captured) {
    const val = formatCompactEur(mb.bonusMarginEur ?? 0, 1);
    return `<div class="mc-takeaway-bar" style="margin-top:8px;border-color:var(--primary-border);background:var(--primary-soft)" role="status"><p class="mc-takeaway-copy" style="color:var(--ink)"><strong>Captured Sleeper:</strong> &ldquo;${title}&rdquo; (+${escapeHtml(val)} upside kept)</p><span class="badge badge-good">Cut &lt; ${Math.round(mb.cutThresholdPct ?? 0)}%</span></div>`;
  }
  const val = formatCompactEur(mb.missedMarginEur ?? 0, 1);
  const lockNote = mb.lockedOutByPriorCut ? ' · Locked out by prior cut' : '';
  return `<div class="mc-takeaway-bar" style="margin-top:8px;border-color:var(--crimson-border);background:var(--crimson-soft)" role="status"><p class="mc-takeaway-copy" style="color:var(--ink)"><strong>Missed Sleeper:</strong> &ldquo;${title}&rdquo; (-${escapeHtml(val)} option forfeited${escapeHtml(lockNote)})</p><span class="badge badge-risk">Cut &ge; ${Math.round(mb.cutThresholdPct ?? 0)}%</span></div>`;
}

export function buildTakeawayBarHtml(r, attrOverride = null) {
  const attr = attrOverride || resolveAttribution(r);
  const p = r.player || {};
  const decId = r.decisionPostMortem?.id || p.decId || `DEC-${String((r.monthIdx ?? 0) + 1).padStart(2, '0')}`;
  const decPill = `${decId} · Plan ${formatCompactEur(r.planEbtEur, 2)} → Actual ${formatCompactEur(p.ebtEur, 2)} (${formatSignedEur(r.ebtDeltaVsPlanEur)})`;
  const takeaway = attr.headlineTakeaway || r.decisionPostMortem?.note || 'Closed-loop monthly actuals reconciled against plan.';
  return `<div class="mc-takeaway-bar" style="--mc-delay:390ms"><p class="mc-takeaway-copy"><strong>Key Takeaway:</strong> ${escapeHtml(takeaway)}</p><span class="mc-dec-pill">${escapeHtml(decPill)}</span></div>${buildSleeperCalloutHtml(r)}`;
}

export function buildAttributionSection(r) {
  const attr = resolveAttribution(r);
  const positives = (attr.positives || []).slice(0, 3);
  const negatives = (attr.negatives || []).slice(0, 3);
  const isClean = Boolean(attr.isCleanExecution || negatives.length === 0);
  const allMissed = !isClean && negatives.every((item) => item.isMissedOpportunity);
  const totalPos = Number(attr.totalPositiveEur) || positives.reduce((s, x) => s + (Number(x.ebtImpactEur) || 0), 0);
  const totalNeg = Number(attr.totalNegativeEur) || negatives.reduce((s, x) => s + (Number(x.ebtImpactEur) || 0), 0);

  const posSumBadge = totalPos > 0 ? `<span class="mc-impact-pill is-pos">+${formatCompactEur(totalPos, 1)}</span>` : '';
  const negSumBadge = isClean ? '<span class="mc-impact-pill is-pos">€0 drag</span>' : totalNeg < 0 ? `<span class="mc-impact-pill ${allMissed ? 'is-missed' : 'is-neg'}">${formatSignedEur(totalNeg)}</span>` : '';
  const negCardsHtml = isClean
    ? `<article class="mc-attrib-item is-clean" style="--mc-delay:285ms"><div class="mc-attrib-top"><span class="mc-lever-tag">Clean Execution</span><span class="mc-impact-pill is-pos">Near-Optimal</span></div><p class="mc-attrib-title">No major decision drags — your forecast, capacity, and customer SLA calls captured near-optimal month EBT.</p></article>`
    : negatives.map(renderNegCard).join('');

  return `<section class="mc-attrib-wrap" aria-label="Decision Impact Breakdown">
    <div class="mc-attrib-grid">
      <div class="mc-attrib-col is-pos" style="--mc-delay:250ms">
        <div class="mc-attrib-head"><h3 class="mc-attrib-heading is-pos"><span aria-hidden="true">▲</span> What Helped (+)</h3>${posSumBadge}</div>
        <div class="mc-attrib-list">${positives.map(renderPosCard).join('')}</div>
      </div>
      <div class="mc-attrib-col is-neg${isClean ? ' is-clean' : allMissed ? ' is-all-missed' : ''}" style="--mc-delay:265ms">
        <div class="mc-attrib-head"><h3 class="mc-attrib-heading ${isClean ? 'is-pos' : allMissed ? 'is-missed' : 'is-neg'}"><span aria-hidden="true">▼</span> What Hurt (-)</h3>${negSumBadge}</div>
        <div class="mc-attrib-list">${negCardsHtml}</div>
      </div>
    </div>
    ${buildTakeawayBarHtml(r, attr)}
  </section>`;
}
