/**
 * ChainCraft — High-DPI 1200×675 LinkedIn PNG Score Card Generator
 * Pure Canvas2D renderer with zero external fonts or images.
 */

import { fmtEurM, fmtPct, formatSignedEur } from './format.mjs';

const PALETTES = {
  light: {
    bg: '#FAF8F4',
    card: '#FFFFFF',
    subtle: '#F6F3EC',
    border: '#DFDAD0',
    ink: '#14181F',
    muted: '#596373',
    primary: '#0F766E',
    primarySoft: '#E6F4F2',
    cobalt: '#2563EB',
    cobaltSoft: '#EBF2FE',
    amber: '#D97706',
    crimson: '#DC2626',
    track: '#ECE8DF',
  },
  dark: {
    bg: '#0E1217',
    card: '#171D26',
    subtle: '#1C2430',
    border: '#2A3342',
    ink: '#F2F4F8',
    muted: '#96A3B5',
    primary: '#2DD4BF',
    primarySoft: 'rgba(45, 212, 191, 0.16)',
    cobalt: '#60A5FA',
    cobaltSoft: 'rgba(96, 165, 250, 0.18)',
    amber: '#FBBF24',
    crimson: '#F87171',
    track: '#252F3E',
  },
};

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

function extractScoreMetrics(review) {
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
  const coachingQuote = review?.insights?.[0] || review?.coaching?.[0] || review?.summary || '';
  const pFva = Number(player.netFvaEur ?? vs.netFvaEur ?? 0);
  const bFva = Number(bot.netFvaEur ?? Math.max(0, pFva * 1.15));
  const pAlign = Number(player.orgAlignment ?? player.trustPct ?? player.trust ?? 82);
  const bAlign = Number(bot.orgAlignment ?? bot.trustPct ?? bot.trust ?? 86);

  return { player, bot, rank, archetypeName, archetypeTagline, coachingQuote, pFva, bFva, pAlign, bAlign };
}

/**
 * Draw crisp 1200×675 LinkedIn PNG score card onto `canvas`.
 * `options`: `{ theme: 'light' | 'dark' }` (also accepts bare theme string).
 */
export function renderScoreCardCanvas(canvas, review, options = {}) {
  const theme = typeof options === 'string' ? options : (options?.theme || 'light');
  const p = PALETTES[theme === 'dark' ? 'dark' : 'light'];
  canvas.width = 1200;
  canvas.height = 675;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const font = '"Inter", "Segoe UI", "Helvetica Neue", ui-sans-serif, system-ui, sans-serif';
  const m = extractScoreMetrics(review);

  // Outer canvas background & crisp card frame
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, 1200, 675);
  ctx.fillStyle = p.card;
  drawRoundRect(ctx, 40, 36, 1120, 603, 22);
  ctx.fill();
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Brand mark top-left
  ctx.fillStyle = p.primarySoft;
  drawRoundRect(ctx, 80, 68, 44, 44, 12);
  ctx.fill();
  ctx.strokeStyle = p.primary;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(91, 100);
  ctx.quadraticCurveTo(100, 82, 114, 81);
  ctx.strokeStyle = p.primary;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(102, 89, 3.8, 0, Math.PI * 2);
  ctx.fillStyle = p.cobalt;
  ctx.fill();

  ctx.fillStyle = p.ink;
  ctx.font = `700 23px ${font}`;
  ctx.fillText('ChainCraft', 138, 91);
  ctx.fillStyle = p.muted;
  ctx.font = `500 15px ${font}`;
  ctx.fillText('Enterprise IBP Control Tower · 12-Month Boardroom Review', 138, 112);

  // Scenario + seed pill top-right
  const scenarioText = fitText(ctx, `${review?.scenarioName || 'Scenario'}  ·  Seed ${review?.seed ?? 2026}`, 360);
  ctx.font = `600 14px ${font}`;
  const pillW = ctx.measureText(scenarioText).width + 30;
  ctx.fillStyle = p.cobaltSoft;
  drawRoundRect(ctx, 1120 - pillW, 72, pillW, 36, 18);
  ctx.fill();
  ctx.fillStyle = p.cobalt;
  ctx.fillText(scenarioText, 1120 - pillW + 15, 95);

  // Top divider
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(80, 134);
  ctx.lineTo(1120, 134);
  ctx.stroke();

  // Rank orb + Archetype headline + Balanced Score box
  ctx.fillStyle = p.primarySoft;
  ctx.beginPath();
  ctx.arc(132, 204, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = p.primary;
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.fillStyle = p.primary;
  ctx.font = `800 ${String(m.rank).length > 1 ? 40 : 48}px ${font}`;
  ctx.textAlign = 'center';
  ctx.fillText(String(m.rank), 132, 219);
  ctx.textAlign = 'left';

  ctx.fillStyle = p.ink;
  ctx.font = `800 38px ${font}`;
  ctx.fillText(fitText(ctx, m.archetypeName, 670), 204, 202);
  ctx.fillStyle = p.muted;
  ctx.font = `500 17px ${font}`;
  ctx.fillText(fitText(ctx, m.archetypeTagline, 670), 204, 232);

  const pScore = Number(m.player.balancedScore) || 0;
  const bScore = Number(m.bot.balancedScore) || 0;
  ctx.fillStyle = p.subtle;
  drawRoundRect(ctx, 912, 162, 208, 84, 14);
  ctx.fill();
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = p.muted;
  ctx.font = `600 12px ${font}`;
  ctx.fillText('BALANCED SCORE', 932, 186);
  ctx.fillStyle = p.ink;
  ctx.font = `800 32px ${font}`;
  ctx.fillText(pScore.toFixed(1), 932, 226);
  ctx.fillStyle = p.cobalt;
  ctx.font = `600 15px ${font}`;
  ctx.fillText(`vs ${bScore.toFixed(1)} OR`, 1012, 224);

  // 6 You vs OR Bot comparison rows in crisp 2×3 layout
  const maxFvaAbs = Math.max(150_000, Math.abs(m.pFva), Math.abs(m.bFva));
  const rows = [
    {
      label: 'Annual EBT',
      you: fmtEurM(m.player.ebtEur, 2),
      or: fmtEurM(m.bot.ebtEur, 2),
      hR: Math.max(0.06, Math.min(1, ((Number(m.player.ebtEur) || 0) + 1_000_000) / 6_500_000)),
      bR: Math.max(0.06, Math.min(1, ((Number(m.bot.ebtEur) || 0) + 1_000_000) / 6_500_000)),
    },
    {
      label: 'Peak Working Capital',
      you: fmtEurM(m.player.peakWorkingCapitalEur, 2),
      or: fmtEurM(m.bot.peakWorkingCapitalEur, 2),
      hR: Math.max(0.06, Math.min(1, (Number(m.player.peakWorkingCapitalEur) || 0) / 4_500_000)),
      bR: Math.max(0.06, Math.min(1, (Number(m.bot.peakWorkingCapitalEur) || 0) / 4_500_000)),
    },
    {
      label: 'Fill Rate (Service)',
      you: fmtPct(m.player.serviceLevelPct),
      or: fmtPct(m.bot.serviceLevelPct),
      hR: Math.max(0.06, Math.min(1, (Number(m.player.serviceLevelPct) || 0) / 100)),
      bR: Math.max(0.06, Math.min(1, (Number(m.bot.serviceLevelPct) || 0) / 100)),
    },
    {
      label: 'Freight CO₂e',
      you: `${Math.round(Number(m.player.co2Tonnes) || 0)} t`,
      or: `${Math.round(Number(m.bot.co2Tonnes) || 0)} t`,
      hR: Math.max(0.06, Math.min(1, (Number(m.player.co2Tonnes) || 0) / 2_400)),
      bR: Math.max(0.06, Math.min(1, (Number(m.bot.co2Tonnes) || 0) / 2_400)),
    },
    {
      label: 'Net FVA (Vintage)',
      you: formatSignedEur(m.pFva),
      or: formatSignedEur(m.bFva),
      hR: Math.max(0.06, Math.min(1, (m.pFva + maxFvaAbs) / (2 * maxFvaAbs))),
      bR: Math.max(0.06, Math.min(1, (m.bFva + maxFvaAbs) / (2 * maxFvaAbs))),
    },
    {
      label: 'Org Alignment / Trust',
      you: `${Math.round(m.pAlign)} / 100`,
      or: `${Math.round(m.bAlign)} / 100`,
      hR: Math.max(0.06, Math.min(1, m.pAlign / 100)),
      bR: Math.max(0.06, Math.min(1, m.bAlign / 100)),
    },
  ];

  rows.forEach((b, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 80 + col * 536;
    const y = 278 + row * 78;

    ctx.fillStyle = p.ink;
    ctx.font = `700 15px ${font}`;
    ctx.fillText(b.label, x, y);

    ctx.fillStyle = p.track;
    drawRoundRect(ctx, x, y + 10, 310, 14, 7);
    ctx.fill();
    ctx.fillStyle = p.primary;
    drawRoundRect(ctx, x, y + 10, Math.max(16, 310 * b.hR), 14, 7);
    ctx.fill();
    ctx.fillStyle = p.primary;
    ctx.font = `700 13.5px ${font}`;
    ctx.fillText(`You: ${b.you}`, x + 324, y + 22);

    ctx.fillStyle = p.track;
    drawRoundRect(ctx, x, y + 32, 310, 12, 6);
    ctx.fill();
    ctx.fillStyle = p.cobalt;
    drawRoundRect(ctx, x, y + 32, Math.max(16, 310 * b.bR), 12, 6);
    ctx.fill();
    ctx.fillStyle = p.muted;
    ctx.font = `600 13px ${font}`;
    ctx.fillText(`OR: ${b.or}`, x + 324, y + 43);
  });

  // Coaching quote band
  ctx.fillStyle = p.primarySoft;
  drawRoundRect(ctx, 80, 514, 1040, 66, 14);
  ctx.fill();
  ctx.fillStyle = p.ink;
  ctx.font = `600 15.5px ${font}`;
  const coachText = `Boardroom Note: ${m.coachingQuote}`;
  const singleLine = ctx.measureText(coachText).width <= 996;
  wrapText(ctx, coachText, 102, singleLine ? 553 : 542, 996, 22, 2);

  // Clean footer
  ctx.fillStyle = p.muted;
  ctx.font = `600 13.5px ${font}`;
  ctx.fillText('ChainCraft · Offline Enterprise IBP Control Tower', 80, 613);
  ctx.textAlign = 'right';
  ctx.fillStyle = p.primary;
  ctx.font = `700 13.5px ${font}`;
  ctx.fillText('Synthetic €24M EU Baseline · You vs. OR Bot', 1120, 613);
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
