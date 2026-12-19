/**
 * ChainCraft — High-DPI 1200×675 LinkedIn PNG Score Card Generator
 * Pure Canvas2D renderer with zero external fonts or images.
 */

import { fmtEurM, fmtPct } from './format.mjs';

const PALETTES = {
  light: {
    bg: '#FAF8F4',
    card: '#FFFFFF',
    border: '#DFDAD0',
    ink: '#14181F',
    muted: '#5D6778',
    primary: '#0F766E',
    primarySoft: '#E6F4F2',
    cobalt: '#2563EB',
    cobaltSoft: '#EBF2FE',
    track: '#EFECE5',
    accentLine: '#0F766E',
  },
  dark: {
    bg: '#0E1217',
    card: '#171D26',
    border: '#2A3342',
    ink: '#F2F4F8',
    muted: '#93A0B2',
    primary: '#2DD4BF',
    primarySoft: 'rgba(45, 212, 191, 0.16)',
    cobalt: '#60A5FA',
    cobaltSoft: 'rgba(96, 165, 250, 0.18)',
    track: '#252E3C',
    accentLine: '#2DD4BF',
  },
};

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) {
  const words = String(text || '').split(' ');
  let line = '';
  let row = 0;
  for (let i = 0; i < words.length; i += 1) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y + row * lineHeight);
      row += 1;
      line = words[i];
      if (row >= maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (row < maxLines && line) {
    ctx.fillText(line, x, y + row * lineHeight);
  }
}

/**
 * Draw crisp 1200×675 LinkedIn share card on `canvas`.
 */
export function renderScoreCard(canvas, review, cardTheme = 'light') {
  const p = PALETTES[cardTheme === 'dark' ? 'dark' : 'light'];
  canvas.width = 1200;
  canvas.height = 675;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const font = '"Inter", "Segoe UI", "Helvetica Neue", ui-sans-serif, system-ui, sans-serif';

  // Background & crisp outer frame
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, 1200, 675);

  ctx.fillStyle = p.card;
  drawRoundRect(ctx, 44, 40, 1112, 595, 24);
  ctx.fill();
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Brand mark top-left
  ctx.fillStyle = p.primarySoft;
  drawRoundRect(ctx, 84, 78, 44, 44, 12);
  ctx.fill();
  ctx.strokeStyle = p.primary;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(95, 110);
  ctx.quadraticCurveTo(104, 92, 118, 91);
  ctx.strokeStyle = p.primary;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(106, 99, 3.8, 0, Math.PI * 2);
  ctx.fillStyle = p.cobalt;
  ctx.fill();

  ctx.fillStyle = p.ink;
  ctx.font = `700 24px ${font}`;
  ctx.fillText('ChainCraft', 142, 102);
  ctx.fillStyle = p.muted;
  ctx.font = `500 16px ${font}`;
  ctx.fillText('S&OP Trade-Off Lab · 12-Month Season Challenge', 142, 123);

  // Scenario pill top-right
  const scenarioText = `${review.scenarioName}  ·  Seed ${review.seed}`;
  ctx.font = `600 15px ${font}`;
  const pillW = ctx.measureText(scenarioText).width + 32;
  ctx.fillStyle = p.cobaltSoft;
  drawRoundRect(ctx, 1116 - pillW, 82, pillW, 38, 19);
  ctx.fill();
  ctx.fillStyle = p.cobalt;
  ctx.fillText(scenarioText, 1116 - pillW + 16, 106);

  // Divider
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(84, 148);
  ctx.lineTo(1116, 148);
  ctx.stroke();

  // Rank orb + Archetype headline
  ctx.fillStyle = p.primarySoft;
  ctx.beginPath();
  ctx.arc(138, 224, 54, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = p.primary;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = p.primary;
  ctx.font = `800 54px ${font}`;
  ctx.textAlign = 'center';
  ctx.fillText(review.grade, 138, 243);
  ctx.textAlign = 'left';

  ctx.fillStyle = p.muted;
  ctx.font = `600 15px ${font}`;
  ctx.fillText('EXECUTIVE ARCHETYPE', 218, 200);
  ctx.fillStyle = p.ink;
  ctx.font = `800 42px ${font}`;
  ctx.fillText(review.archetype.name, 218, 244);
  ctx.fillStyle = p.muted;
  ctx.font = `500 18px ${font}`;
  ctx.fillText(review.archetype.tagline.slice(0, 74), 218, 274);

  // Score summary pill on right
  ctx.fillStyle = p.track;
  drawRoundRect(ctx, 920, 184, 196, 86, 16);
  ctx.fill();
  ctx.fillStyle = p.muted;
  ctx.font = `600 13px ${font}`;
  ctx.fillText('BALANCED SCORE', 944, 210);
  ctx.fillStyle = p.ink;
  ctx.font = `800 34px ${font}`;
  ctx.fillText(`${review.human.balancedScore.toFixed(1)}`, 944, 248);
  ctx.fillStyle = p.cobalt;
  ctx.font = `600 16px ${font}`;
  ctx.fillText(`vs ${review.bot.balancedScore.toFixed(1)} OR`, 1020, 246);

  // 4-KPI comparison bars (Human vs Shadow OR Bot)
  const bars = [
    {
      label: 'Annual EBT',
      humanVal: fmtEurM(review.human.ebtEur, 2),
      botVal: fmtEurM(review.bot.ebtEur, 2),
      hRatio: Math.max(0.06, Math.min(1, (review.human.ebtEur + 1_000_000) / 6_000_000)),
      bRatio: Math.max(0.06, Math.min(1, (review.bot.ebtEur + 1_000_000) / 6_000_000)),
    },
    {
      label: 'Service Level (Fill Rate)',
      humanVal: fmtPct(review.human.serviceLevelPct),
      botVal: fmtPct(review.bot.serviceLevelPct),
      hRatio: Math.max(0.06, Math.min(1, review.human.serviceLevelPct / 100)),
      bRatio: Math.max(0.06, Math.min(1, review.bot.serviceLevelPct / 100)),
    },
    {
      label: 'Peak Working Capital',
      humanVal: fmtEurM(review.human.peakWorkingCapitalEur, 2),
      botVal: fmtEurM(review.bot.peakWorkingCapitalEur, 2),
      hRatio: Math.max(0.06, Math.min(1, review.human.peakWorkingCapitalEur / 4_500_000)),
      bRatio: Math.max(0.06, Math.min(1, review.bot.peakWorkingCapitalEur / 4_500_000)),
    },
    {
      label: 'Freight Emissions (CO₂e)',
      humanVal: `${Math.round(review.human.co2Tonnes)} t`,
      botVal: `${Math.round(review.bot.co2Tonnes)} t`,
      hRatio: Math.max(0.06, Math.min(1, review.human.co2Tonnes / 2_200)),
      bRatio: Math.max(0.06, Math.min(1, review.bot.co2Tonnes / 2_200)),
    },
  ];

  bars.forEach((b, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 84 + col * 536;
    const y = 316 + row * 94;

    ctx.fillStyle = p.ink;
    ctx.font = `700 17px ${font}`;
    ctx.fillText(b.label, x, y);

    // Human bar
    ctx.fillStyle = p.track;
    drawRoundRect(ctx, x, y + 14, 336, 16, 8);
    ctx.fill();
    ctx.fillStyle = p.primary;
    drawRoundRect(ctx, x, y + 14, Math.max(18, 336 * b.hRatio), 16, 8);
    ctx.fill();
    ctx.fillStyle = p.primary;
    ctx.font = `700 15px ${font}`;
    ctx.fillText(`You: ${b.humanVal}`, x + 350, y + 27);

    // OR Bot bar
    ctx.fillStyle = p.track;
    drawRoundRect(ctx, x, y + 40, 336, 14, 7);
    ctx.fill();
    ctx.fillStyle = p.cobalt;
    drawRoundRect(ctx, x, y + 40, Math.max(18, 336 * b.bRatio), 14, 7);
    ctx.fill();
    ctx.fillStyle = p.muted;
    ctx.font = `600 14px ${font}`;
    ctx.fillText(`OR: ${b.botVal}`, x + 350, y + 52);
  });

  // Coaching quote band
  ctx.fillStyle = p.primarySoft;
  drawRoundRect(ctx, 84, 514, 1032, 68, 14);
  ctx.fill();
  ctx.fillStyle = p.ink;
  ctx.font = `600 16px ${font}`;
  const coachText = `Coaching Takeaway: ${review.coaching[0] || ''}`;
  const coachFitsOne = ctx.measureText(coachText).width <= 988;
  wrapText(ctx, coachText, 106, coachFitsOne ? 554 : 543, 988, 22, 2);

  // Footer
  ctx.fillStyle = p.muted;
  ctx.font = `500 14px ${font}`;
  ctx.fillText('Synthetic €24M EU baseline · GLEC Ocean 0.015 vs Air 0.60 kg CO₂e/t·km · 100% deterministic offline simulation', 84, 614);
  ctx.textAlign = 'right';
  ctx.fillStyle = p.primary;
  ctx.font = `700 14px ${font}`;
  ctx.fillText('You vs. OR Optimizer', 1116, 614);
  ctx.textAlign = 'left';
}

export function downloadScoreCardPng(canvas, scenarioName = 'season') {
  const slug = String(scenarioName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'season';
  const a = document.createElement('a');
  a.download = `chaincraft-${slug}-scorecard.png`;
  a.href = canvas.toDataURL('image/png');
  a.click();
}
