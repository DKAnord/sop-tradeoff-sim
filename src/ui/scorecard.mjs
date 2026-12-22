/**
 * ChainCraft — High-DPI 1200×675 LinkedIn PNG Score Card Generator
 * Pure Canvas2D renderer with zero external fonts or images.
 */

import { getDomainPack } from '../engine/domain-packs.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
import { fmtEurM, fmtPct, formatSignedEur, formatTons } from './format.mjs';

const PALETTES = {
  light: {
    bg: '#F6F8FB', card: '#FFFFFF', subtle: '#F2F5F9', border: '#DCE2EB', ink: '#14181F', muted: '#526071',
    primary: '#0F766E', primarySoft: '#E6F4F2', cobalt: '#2563EB', cobaltSoft: '#EBF2FE',
    amber: '#B45309', amberSoft: '#FEF3C7', crimson: '#DC2626', crimsonSoft: '#FEECEC', track: '#E5EAF1',
  },
  dark: {
    bg: '#0E1217', card: '#171D26', subtle: '#1C2430', border: '#2A3342', ink: '#F2F4F8', muted: '#96A3B5',
    primary: '#2DD4BF', primarySoft: 'rgba(45, 212, 191, 0.16)', cobalt: '#60A5FA', cobaltSoft: 'rgba(96, 165, 250, 0.18)',
    amber: '#FBBF24', amberSoft: 'rgba(251, 191, 36, 0.16)', crimson: '#F87171', crimsonSoft: 'rgba(248, 113, 113, 0.16)', track: '#252F3E',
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
    drawRoundRect(ctx, bx, y, Math.min(drawW, x + w - bx), h, Math.min(r, drawW / 2));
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
  drawRoundRect(ctx, 40, 34, 1120, 607, 22);
  ctx.fill();
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Brand mark top-left
  ctx.fillStyle = p.primarySoft;
  drawRoundRect(ctx, 80, 64, 44, 44, 12);
  ctx.fill();
  ctx.strokeStyle = p.primary;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(91, 96);
  ctx.quadraticCurveTo(100, 78, 114, 77);
  ctx.strokeStyle = p.primary;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(102, 85, 3.8, 0, Math.PI * 2);
  ctx.fillStyle = p.cobalt;
  ctx.fill();

  ctx.fillStyle = p.ink;
  ctx.font = `700 23px ${font}`;
  ctx.fillText('ChainCraft', 138, 87);
  ctx.fillStyle = p.muted;
  ctx.font = `500 15px ${font}`;
  ctx.fillText(orgName ? `${orgName} · Enterprise IBP Control Tower · 12-Month Review` : 'Enterprise IBP Control Tower · 12-Month Boardroom Review', 138, 108);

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
  const vsStr = `vs ${bScore.toFixed(1)} OR`;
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
      label: 'Fill Rate (Service)', you: fmtPct(m.player.serviceLevelPct), or: fmtPct(m.bot.serviceLevelPct),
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
    ctx.fillText(`OR: ${b.or}`, x + barW + 18, y + 43);
  });

  // Coaching quote band
  ctx.fillStyle = p.primarySoft;
  drawRoundRect(ctx, 80, 512, 1040, 66, 14);
  ctx.fill();
  ctx.fillStyle = p.ink;
  ctx.font = `600 15.5px ${font}`;
  const coachText = `Boardroom Note: ${m.coachingQuote}`;
  const singleLine = ctx.measureText(coachText).width <= 996;
  wrapText(ctx, coachText, 102, singleLine ? 551 : 539, 996, 22, 2);

  // Clean balanced footer with 6-Pillar SKUs & OTIF SLA metadata pill
  ctx.fillStyle = p.muted;
  ctx.font = `600 13.5px ${font}`;
  ctx.fillText('ChainCraft · Offline 6-Stage IBP', 80, 611);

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
  ctx.fillText(isFashion ? `${pack.fiscalLabel} · You vs. OR Bot` : '€24M EU Baseline · You vs. OR Bot', 1120, 611);
  ctx.textAlign = 'left';
}

export const renderScoreCard = (canvas, review, cardTheme = 'light') =>
  renderScoreCardCanvas(canvas, review, { theme: cardTheme });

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
