/**
 * ChainCraft — High-DPI 1200×675 LinkedIn PNG Score Card Generator
 * Pure Canvas2D renderer with zero external fonts or images.
 */

import { getDomainPack } from '../engine/domain-packs.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
import { fmtEurM, formatPct, formatSignedEur, formatTons } from './format.mjs';

const PALETTES = {
  light: {
    bg: '#f3f1ec', card: '#fdfcf9', subtle: '#f3f1ec', border: '#dbd8d1', ink: '#201f1d', muted: '#67635d',
    primary: '#772937', primarySoft: '#f6ecec', cobalt: '#3d6270', cobaltSoft: '#ebf0f1',
    amber: '#924010', amberSoft: '#fbf1e2', crimson: '#ba4130', crimsonSoft: '#fbeee9', track: '#e7e3dc',
  },
  dark: {
    bg: '#191918', card: '#1e1e1d', subtle: '#292826', border: '#44423e', ink: '#f7f5ef', muted: '#bbb7b0',
    primary: '#f3afb8', primarySoft: '#40272b', cobalt: '#95bfcd', cobaltSoft: '#213238',
    amber: '#ffc084', amberSoft: '#382b1f', crimson: '#ffa590', crimsonSoft: '#3d2824', track: '#4e4b46',
  },
};

function gradeTone(rank, p) {
  const r = String(rank || 'B').toUpperCase();
  if (r === 'S+' || r === 'S' || r === 'A') return { bg: p.primarySoft, stroke: p.primary, ink: p.primary };
  if (r === 'B') return { bg: p.cobaltSoft, stroke: p.cobalt, ink: p.cobalt };
  if (r === 'C') return { bg: p.amberSoft, stroke: p.amber, ink: p.amber };
  return { bg: p.crimsonSoft, stroke: p.crimson, ink: p.crimson };
}

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function fitText(ctx, text, maxWidth) {
  const s = String(text || '');
  if (ctx.measureText(s).width <= maxWidth) return s;
  let out = s;
  while (out.length > 4 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out.trim()}…`;
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  let line = '';
  let row = 0;
  for (let i = 0; i < words.length; i += 1) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y + row * lineHeight);
      row += 1;
      line = words[i];
      if (row >= maxLines - 1) {
        ctx.fillText(fitText(ctx, words.slice(i).join(' '), maxWidth), x, y + row * lineHeight);
        return;
      }
    } else {
      line = test;
    }
  }
  if (row < maxLines && line) {
    ctx.fillText(fitText(ctx, line, maxWidth), x, y + row * lineHeight);
  }
}

function extractScoreMetrics(review, baseSkuCount = 1200) {
  const player = review?.player || review?.human || {};
  const bot = review?.bot || {};
  const vs = review?.vintageSummary || {};
  const rank = review?.rank || review?.grade || 'B';
  const archetypeName = typeof review?.archetype === 'string'
    ? review.archetype
    : (review?.archetype?.name || 'Balanced Operator');
  const archetypeTagline = review?.archetypeTagline
    || (typeof review?.archetype === 'object' ? review.archetype?.tagline : '')
    || review?.summary
    || '';
  const churnEur = Number(vs.lateChurnTaxEur ?? player.totalChurnTaxEur ?? player.cumChurnTaxEur ?? 0);
  const netFvaPp = Number(vs.consensusFvaPp ?? 0);
  const fallbackNote = churnEur >= 95_000 || netFvaPp < 0
    ? `Late-churn tax (${formatSignedEur(-Math.abs(churnEur))}) pressed Net FVA to ${netFvaPp >= 0 ? '+' : ''}${netFvaPp.toFixed(1)} pp.`
    : '';
  const coachingQuote = review?.insights?.[0] || review?.coaching?.[0] || fallbackNote || review?.summary || '';
  const pFva = Number(player.netFvaEur ?? vs.netFvaEur ?? 0);
  const bFva = Number(bot.netFvaEur ?? Math.max(0, pFva * 1.15));
  const pAlign = Number(player.orgAlignment ?? player.trustPct ?? player.trust ?? 82);
  const bAlign = Number(bot.orgAlignment ?? bot.trustPct ?? bot.trust ?? 86);
  const pSkus = Math.round(Number(player.avgActiveSkus ?? player.activeSkuCount ?? baseSkuCount));
  const pSla = Math.round(Number(player.totalSlaChargebacksEur ?? player.slaChargebacksEur ?? 0));
  const pCtsAdv = Math.round(Number(player.totalCustomerAdvantageEur ?? player.customerAdvantageEur ?? 0));

  return { player, bot, rank, archetypeName, archetypeTagline, coachingQuote, pFva, bFva, pAlign, bAlign, churnEur, pSkus, pSla, pCtsAdv };
}

function lowerBetterEff(val, other, floor) {
  if (val <= 0) return 0.92;
  const best = Math.max(floor, Math.min(val, other > 0 ? other : val));
  return Math.max(0.12, Math.min(0.92, (best / Math.max(floor, val)) * 0.86));
}

function drawZeroBar(ctx, x, y, w, h, val, minV, maxV, posColor, negColor, p) {
  const r = Math.min(h / 2, 6);
  const span = Math.max(1e-6, maxV - minV);
  const zeroX = x + ((0 - minV) / span) * w;
  const valX = x + ((Math.max(minV, Math.min(maxV, val)) - minV) / span) * w;
  ctx.fillStyle = p.track;
  drawRoundRect(ctx, x, y, w, h, r);
  ctx.fill();
  const bx = Math.min(zeroX, valX);
  const bw = Math.abs(valX - zeroX);
  if (bw >= 0.5) {
    const drawW = Math.max(4, bw);
    ctx.fillStyle = val < 0 ? negColor : posColor;
    const drawX = val < 0 ? Math.max(x, zeroX - drawW) : bx;
    drawRoundRect(ctx, drawX, y, Math.min(drawW, x + w - drawX), h, Math.min(r, drawW / 2));
    ctx.fill();
  }
  ctx.strokeStyle = p.muted;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(zeroX, y - 2);
  ctx.lineTo(zeroX, y + h + 2);
  ctx.stroke();
}

/**
 * Draw crisp 1200×675 LinkedIn PNG score card onto `canvas`.
 * `options`: `{ theme: 'light' | 'dark' }` (also accepts bare theme string).
 */
export function renderScoreCardCanvas(canvas, review, options = {}) {
  const theme = typeof options === 'string' ? options : (options?.theme || 'light');
  const domainId = (typeof options === 'object' && options?.domainId) || review?.domainId || 'consumer_goods';
  const labelPack = (typeof options === 'object' && options?.labelPack) || review?.labelPack || null;
  const pack = getDomainPack(domainId);
  const isFashion = pack.id === 'fashion_house';
  const baseSkuCount = pack.baseSkuCount || 1200;
  const orgName = resolvePackLabel(labelPack, 'orgName', '');
  const p = PALETTES[theme === 'dark' ? 'dark' : 'light'];
  canvas.width = 1200;
  canvas.height = 675;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const font = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", "Helvetica Neue", Arial, sans-serif';
  const m = extractScoreMetrics(review, baseSkuCount);
  const tone = gradeTone(m.rank, p);

  // Outer canvas background & crisp card frame
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, 1200, 675);
  ctx.fillStyle = p.card;
  drawRoundRect(ctx, 40, 34, 1120, 607, 8);
  ctx.fill();
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = p.primary;
  for (const x of [80, 92, 104]) {
    ctx.beginPath();
    ctx.moveTo(x, 101);
    ctx.lineTo(x + 12, 67);
    ctx.lineTo(x + 19, 67);
    ctx.lineTo(x + 7, 101);
    ctx.fill();
  }
  ctx.fillStyle = p.ink;
  ctx.font = 'bold 27px Georgia, serif';
  ctx.fillText('ChainCraft', 138, 87);
  ctx.fillStyle = p.muted;
  ctx.font = `500 15px ${font}`;
  ctx.fillText(fitText(ctx, `${orgName || 'Integrated planning'} · Annual review`, 550), 138, 108);

  // Scenario + seed pill top-right
  const scenarioText = fitText(ctx, `${review?.scenarioName || 'Scenario'}  ·  Seed ${review?.seed ?? 2026}`, 360);
  ctx.font = `600 14px ${font}`;
  const pillW = ctx.measureText(scenarioText).width + 30;
  ctx.fillStyle = p.cobaltSoft;
  drawRoundRect(ctx, 1120 - pillW, 68, pillW, 36, 18);
  ctx.fill();
  ctx.fillStyle = p.cobalt;
  ctx.fillText(scenarioText, 1120 - pillW + 15, 91);

  // Top divider
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(80, 128);
  ctx.lineTo(1120, 128);
  ctx.stroke();

  // Grade-colored Rank orb + Archetype headline + wrapped tagline + Balanced Score box
  ctx.fillStyle = tone.bg;
  ctx.beginPath();
  ctx.arc(132, 200, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = tone.stroke;
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.fillStyle = tone.ink;
  ctx.font = `800 ${String(m.rank).length > 1 ? 38 : 48}px ${font}`;
  ctx.textAlign = 'center';
  ctx.fillText(String(m.rank), 132, 215);
  ctx.textAlign = 'left';

  ctx.fillStyle = p.ink;
  ctx.font = `800 36px ${font}`;
  ctx.fillText(fitText(ctx, m.archetypeName, 668), 204, 194);
  ctx.fillStyle = p.muted;
  ctx.font = `500 16px ${font}`;
  wrapText(ctx, m.archetypeTagline, 204, 220, 668, 21, 2);

  const pScore = Number(m.player.balancedScore) || 0;
  const bScore = Number(m.bot.balancedScore) || 0;
  const scoreBoxX = 890;
  const scoreBoxW = 230;
  ctx.fillStyle = p.subtle;
  drawRoundRect(ctx, scoreBoxX, 156, scoreBoxW, 88, 14);
  ctx.fill();
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = p.muted;
  ctx.font = `600 12px ${font}`;
  ctx.fillText('BALANCED SCORE', scoreBoxX + 18, 180);
  const scoreStr = pScore.toFixed(1);
  const vsStr = `vs ${bScore.toFixed(1)}`;
  ctx.fillStyle = p.ink;
  ctx.font = `800 32px ${font}`;
  const scoreW = ctx.measureText(scoreStr).width;
  ctx.fillText(scoreStr, scoreBoxX + 18, 222);
  ctx.fillStyle = p.cobalt;
  ctx.font = `600 14px ${font}`;
  const vsMaxW = scoreBoxW - 36 - scoreW - 14;
  ctx.fillText(fitText(ctx, vsStr, Math.max(70, vsMaxW)), scoreBoxX + 18 + scoreW + 14, 220);

  // 6 You vs OR Bot comparison rows in crisp 2×3 layout
  const pEbt = Number(m.player.ebtEur) || 0;
  const bEbt = Number(m.bot.ebtEur) || 0;
  const ebtMin = Math.min(0, pEbt, bEbt) < 0 ? Math.min(-600_000, Math.min(pEbt, bEbt) * 1.12) : 0;
  const ebtMax = Math.max(1_000_000, Math.max(pEbt, bEbt) * 1.12);
  const maxFvaAbs = Math.max(150_000, Math.abs(m.pFva), Math.abs(m.bFva)) * 1.1;
  const pWc = Number(m.player.peakWorkingCapitalEur) || 0;
  const bWc = Number(m.bot.peakWorkingCapitalEur) || 0;
  const pCo2 = Number(m.player.co2Tonnes) || 0;
  const bCo2 = Number(m.bot.co2Tonnes) || 0;

  const rows = [
    { label: 'Annual EBT', you: fmtEurM(pEbt, 2), or: fmtEurM(bEbt, 2), youVal: pEbt, orVal: bEbt, zeroAnchored: true, min: ebtMin, max: ebtMax },
    { label: 'Peak Working Capital (↓ better)', you: fmtEurM(pWc, 2), or: fmtEurM(bWc, 2), hR: lowerBetterEff(pWc, bWc, 400_000), bR: lowerBetterEff(bWc, pWc, 400_000) },
    {
      label: 'Fill Rate (Service)', you: formatPct(m.player.serviceLevelPct), or: formatPct(m.bot.serviceLevelPct),
      hR: Math.max(0.05, Math.min(1, (Number(m.player.serviceLevelPct) || 0) / 100)),
      bR: Math.max(0.05, Math.min(1, (Number(m.bot.serviceLevelPct) || 0) / 100)),
    },
    { label: 'Freight CO₂e (↓ better)', you: formatTons(pCo2, 0), or: formatTons(bCo2, 0), hR: lowerBetterEff(pCo2, bCo2, 80), bR: lowerBetterEff(bCo2, pCo2, 80) },
    { label: 'Net FVA (Vintage)', you: formatSignedEur(m.pFva), or: formatSignedEur(m.bFva), youVal: m.pFva, orVal: m.bFva, zeroAnchored: true, min: -maxFvaAbs, max: maxFvaAbs },
    { label: 'Org Alignment / Trust', you: `${Math.round(m.pAlign)} / 100`, or: `${Math.round(m.bAlign)} / 100`, hR: Math.max(0.05, Math.min(1, m.pAlign / 100)), bR: Math.max(0.05, Math.min(1, m.bAlign / 100)) },
  ];

  rows.forEach((b, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 80 + col * 536;
    const y = 278 + row * 77;
    const barW = 304;

    ctx.fillStyle = p.ink;
    ctx.font = `700 15px ${font}`;
    ctx.fillText(b.label, x, y);

    if (b.zeroAnchored) {
      drawZeroBar(ctx, x, y + 10, barW, 14, b.youVal, b.min, b.max, p.primary, p.crimson, p);
      drawZeroBar(ctx, x, y + 32, barW, 12, b.orVal, b.min, b.max, p.cobalt, p.crimson, p);
    } else {
      ctx.fillStyle = p.track;
      drawRoundRect(ctx, x, y + 10, barW, 14, 7);
      ctx.fill();
      ctx.fillStyle = p.primary;
      drawRoundRect(ctx, x, y + 10, Math.max(14, barW * b.hR), 14, 7);
      ctx.fill();

      ctx.fillStyle = p.track;
      drawRoundRect(ctx, x, y + 32, barW, 12, 6);
      ctx.fill();
      ctx.fillStyle = p.cobalt;
      drawRoundRect(ctx, x, y + 32, Math.max(14, barW * b.bR), 12, 6);
      ctx.fill();
    }

    ctx.fillStyle = b.zeroAnchored && b.youVal < 0 ? p.crimson : p.primary;
    ctx.font = `700 13.5px ${font}`;
    ctx.fillText(`You: ${b.you}`, x + barW + 18, y + 22);

    ctx.fillStyle = b.zeroAnchored && b.orVal < 0 ? p.crimson : p.cobalt;
    ctx.font = `600 13px ${font}`;
    ctx.fillText(`Ref. ${b.or}`, x + barW + 18, y + 43);
  });

  // Coaching quote band
  ctx.fillStyle = p.primarySoft;
  drawRoundRect(ctx, 80, 512, 1040, 66, 6);
  ctx.fill();
  ctx.fillStyle = p.ink;
  ctx.font = `600 15.5px ${font}`;
  const coachText = m.coachingQuote;
  const singleLine = ctx.measureText(coachText).width <= 996;
  wrapText(ctx, coachText, 102, singleLine ? 551 : 539, 996, 22, 2);

  // Clean balanced footer with 6-Pillar SKUs & OTIF SLA metadata pill
  ctx.fillStyle = p.muted;
  ctx.font = `600 13.5px ${font}`;
  ctx.fillText('ChainCraft · Simulated data', 80, 611);

  const slaTxt = m.pSla > 0 ? formatSignedEur(-m.pSla) : '€0';
  const ctsTxt = Math.abs(m.pCtsAdv) >= 500 ? ` · CTS ${formatSignedEur(m.pCtsAdv)}` : '';
  ctx.font = `600 12.5px ${font}`;
  const metaTxt = fitText(ctx, `SKUs: ${m.pSkus.toLocaleString('en-US')}/${baseSkuCount.toLocaleString('en-US')}  ·  OTIF SLA: ${slaTxt}${ctsTxt}`, 390);
  const metaW = ctx.measureText(metaTxt).width + 26;
  ctx.fillStyle = p.subtle;
  drawRoundRect(ctx, 600 - metaW / 2, 592, metaW, 27, 13.5);
  ctx.fill();
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = p.ink;
  ctx.textAlign = 'center';
  ctx.fillText(metaTxt, 600, 610);

  ctx.textAlign = 'right';
  ctx.fillStyle = p.primary;
  ctx.font = `700 13.5px ${font}`;
  ctx.fillText(fitText(ctx, isFashion ? `${pack.fiscalLabel} · vs. computer plan` : '€24M EU Baseline · vs. computer plan', 290), 1120, 611);
  ctx.textAlign = 'left';
}

export function downloadScoreCardPng(canvas, filename = 'chaincraft-scorecard.png') {
  const raw = String(filename || 'season');
  const clean = raw.endsWith('.png')
    ? raw
    : `chaincraft-${raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'season'}-scorecard.png`;
  const a = document.createElement('a');
  a.download = clean;
  a.href = canvas.toDataURL('image/png');
  a.click();
}
