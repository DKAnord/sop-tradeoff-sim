/**
 * ChainCraft — Real-Time Multiplayer HUD, Live Arena Strip, Round Standings & Championship Podium
 * Pure ESM HTML builders for topbar trigger, cockpit live arena bar, month-close standings, and M12 podium.
 */

import { MONTH_NAMES } from '../engine/ibp-cycle.mjs';
import { FASHION_MONTH_NAMES, isFashionScenario } from '../engine/domain-packs.mjs';
import { iconSvg } from './icons.mjs';
import { escapeHtml, formatCountdown, formatCompactEur, formatPct, formatSignedEur, formatTons } from './format.mjs';

const monthNamesForRoom = (room) => (isFashionScenario(room?.config?.scenarioId) ? FASHION_MONTH_NAMES : MONTH_NAMES);

const PODIUM_TIERS = [
  { title: '#1 Champion', cls: 'is-gold' },
  { title: '#2 Runner-Up', cls: 'is-silver' },
  { title: '#3 Podium', cls: 'is-bronze' },
];

export function initialsOf(name) {
  const words = String(name || 'Planner').match(/[\p{L}\p{N}]+/gu) || [];
  return (words.length >= 2 ? words[0][0] + words[1][0] : (words[0] || 'PL').slice(0, 2)).toUpperCase();
}

function resolveHumanTrust(p) {
  const raw = Number(p?.trust ?? p?.orgAlignment);
  return (Number(p?.monthIndex) || 0) <= 0 && !p?.finished && !(raw > 0) ? 72 : Math.round(raw || 0);
}

function ordinalRank(n) {
  const m = n % 100;
  if (m >= 11 && m <= 13) return `${n}th`;
  return `${n}${n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'}`;
}

export function avatarColorClass(colorIdx, fallbackIdx = 0) {
  const n = Number.isFinite(Number(colorIdx)) ? Math.abs(Math.trunc(Number(colorIdx))) : fallbackIdx;
  return `is-c${n % 8}`;
}

function fallbackGrade(score, refBotScore = 78) {
  const diff = score - refBotScore;
  if (score >= 88 && diff >= 1.5) return 'S+';
  if ((score >= 82 && diff >= -4) || (score >= 75 && diff >= 2.5)) return 'S';
  return score >= 72 ? 'A' : score >= 60 ? 'B' : score >= 46 ? 'C' : 'D';
}

function rankHumanPlayers(players = []) {
  return [...players].sort((a, b) => ((Number(b.balancedScore) || 0) - (Number(a.balancedScore) || 0))
    || ((Number(b.cumEbtEur) || 0) - (Number(a.cumEbtEur) || 0)));
}

function findPlayerRank(players, selfId) {
  if (!selfId || !Array.isArray(players) || !players.length) return null;
  const idx = rankHumanPlayers(players).findIndex((p) => p.playerId === selfId);
  return idx >= 0 ? idx + 1 : null;
}

function formatWaitingNames(waitingPeers) {
  if (!waitingPeers.length) return 'round reveal';
  const names = waitingPeers.map((p) => escapeHtml(p.name || 'Planner'));
  if (names.length === 1) return names[0];
  return names.length === 2 ? `${names[0]} &amp; ${names[1]}` : `${names[0]}, ${names[1]} +${names.length - 2} more`;
}

function renderAvatar(row, large = false) {
  const lgCls = large ? ' mp-avatar-lg' : '';
  return row.isBot
    ? `<span class="mp-avatar${lgCls} is-bot" aria-hidden="true">${iconSvg('cpu', large ? 18 : 14)}</span>`
    : `<span class="mp-avatar${lgCls} ${row.colorCls}" aria-hidden="true">${escapeHtml(initialsOf(row.name))}</span>`;
}

function renderPlayerCell(row, extraHtml = '') {
  const tags = `${row.isSelf ? '<span class="mp-you-tag">(You)</span>' : ''}${row.isHost ? '<span class="mp-host-tag">Host ★</span>' : ''}${extraHtml}`;
  return `<div class="mp-cell-player">${renderAvatar(row)}<span class="mp-player-name">${escapeHtml(row.name)}</span>${tags}</div>`;
}

function formatPlayerProgress(p, room) {
  const maxMonths = room.config?.horizonMonths === 6 ? 6 : 12;
  const mDone = Math.max(0, Math.min(maxMonths, Number(p.monthIndex) || 0));
  if (p.finished || mDone >= maxMonths || room.phase === 'finished') return { text: `Finished (${maxMonths}/${maxMonths})`, cls: 'badge-good' };
  if (room.config?.paceMode !== 'race') {
    const cur = Math.min(maxMonths - 1, Math.max(0, Number(room.currentMonth) || 0));
    const mName = monthNamesForRoom(room)[cur] || 'Jan';
    return p.readyForCurrentMonth
      ? { text: `${mName} Locked ✓`, cls: 'badge-good' }
      : { text: `Planning ${mName}`, cls: 'badge-cobalt' };
  }
  return { text: `Month ${Math.min(maxMonths, mDone + 1)} / ${maxMonths}`, cls: 'badge-cobalt' };
}

function buildTopbarMpButtonHtml(mpState) {
  const room = mpState?.room || null;
  const status = mpState?.status || 'idle';
  const isConnected = Boolean(room || ((status === 'connected' || status === 'reconnecting') && mpState?.roomCode));

  if (isConnected) {
    const rawCode = String(room?.roomCode || mpState?.roomCode || 'LIVE');
    const roomCode = escapeHtml(rawCode);
    const players = Array.isArray(room?.players) ? room.players : [];
    const playerCount = Math.max(1, players.length);
    const isRoleplay = room?.config?.matchType === 'roleplay';
    const myRank = !isRoleplay && room && room.phase !== 'lobby' ? findPlayerRank(players, mpState?.playerId) : null;
    const dotCls = status === 'reconnecting' ? 'mp-live-dot is-warn' : 'mp-live-dot';
    const labelTxt = isRoleplay
      ? `${roomCode} · Role-Play`
      : `${roomCode} · ${playerCount}P${myRank ? ` · #${myRank}` : ''}`;
    return {
      html: `<span class="${dotCls}" aria-hidden="true"></span><span class="tabular">${labelTxt}</span>`,
      className: `icon-btn mp-open-btn is-live${status === 'reconnecting' ? ' is-reconnecting' : ''}`,
      isLive: true,
      ariaLabel: isRoleplay
        ? `Live role-play room ${rawCode}, ${playerCount} ${playerCount === 1 ? 'player' : 'players'}`
        : `Live room ${rawCode}, ${playerCount} ${playerCount === 1 ? 'player' : 'players'}${myRank ? `, rank #${myRank}` : ''}`,
    };
  }
  if (mpState?.soloRoleplay) {
    return {
      html: '<span class="mp-live-dot" aria-hidden="true"></span><span>Solo Role-Play</span>',
      className: 'icon-btn mp-open-btn is-live',
      isLive: true,
      ariaLabel: 'Solo Role-Play active — switch seat or host a live multiplayer room',
    };
  }
  if (status === 'connecting') {
    return {
      html: '<span class="mp-live-dot is-warn" aria-hidden="true"></span><span>Connecting…</span>',
      className: 'icon-btn mp-open-btn is-connecting',
      isLive: false,
      ariaLabel: 'Connecting to live multiplayer room',
    };
  }
  return {
    html: `${iconSvg('users', 16)} <span>Live room</span>`,
    className: 'icon-btn mp-open-btn',
    isLive: false,
    ariaLabel: 'Host or join a live multiplayer game',
  };
}

export function syncTopbarMpButton(btnEl, mpState) {
  const view = buildTopbarMpButtonHtml(mpState);
  if (!btnEl) return view;
  btnEl.className = view.className;
  btnEl.innerHTML = view.html;
  btnEl.setAttribute('aria-label', view.ariaLabel);
  return view;
}

function buildExpandedLeaderboardHtml(room, rankedHumans, selfId, botSummary) {
  const entries = rankedHumans.map((p, idx) => {
    const prog = formatPlayerProgress(p, room);
    return {
      name: p.name || 'Planner', colorCls: avatarColorClass(p.colorIdx, idx),
      isSelf: Boolean(selfId && p.playerId === selfId), isHost: Boolean(p.isHost || p.playerId === room.hostPlayerId),
      connected: p.connected !== false, isBot: false, statusText: prog.text, statusCls: prog.cls,
      cumEbtEur: Number(p.cumEbtEur) || 0, serviceLevelPct: Number(p.serviceLevelPct) || 0,
      co2Tonnes: Number(p.co2Tonnes) || 0, trust: resolveHumanTrust(p),
      balancedScore: Number(p.balancedScore) || 0,
    };
  });
  if (botSummary) {
    entries.push({
      name: botSummary.name || 'Shadow OR Bot', colorCls: 'is-bot', isSelf: false, isHost: false,
      connected: true, isBot: true, statusText: 'AI Benchmark', statusCls: 'badge-neutral',
      cumEbtEur: Number(botSummary.cumEbtEur ?? botSummary.ebtEur) || 0,
      serviceLevelPct: Number(botSummary.serviceLevelPct) || 0, co2Tonnes: Number(botSummary.co2Tonnes) || 0,
      trust: Math.round(Number(botSummary.trust ?? botSummary.orgAlignment) || 0),
      balancedScore: Number(botSummary.balancedScore) || 0,
    });
    entries.sort((a, b) => (b.balancedScore - a.balancedScore) || (b.cumEbtEur - a.cumEbtEur));
  }
  const rowsHtml = entries.map((row, idx) => {
    const rankNum = idx + 1;
    const rowCls = row.isSelf ? ' class="mp-row-self"' : row.isBot ? ' class="mp-row-bot"' : '';
    const offBadge = !row.connected ? '<span class="badge badge-warn">Offline</span>' : '';
    return `<tr${rowCls}><td><span class="mp-rank-chip ${rankNum <= 3 ? `is-${rankNum}` : ''}">${rankNum}</span></td><td>${renderPlayerCell(row, offBadge)}</td><td><span class="badge ${row.statusCls}">${escapeHtml(row.statusText)}</span></td><td><strong>${formatCompactEur(row.cumEbtEur, 2)}</strong></td><td>${formatPct(row.serviceLevelPct, 1)}</td><td>${formatTons(row.co2Tonnes, 0)}</td><td>${row.trust} / 100</td><td><strong>${row.balancedScore.toFixed(1)}</strong></td></tr>`;
  }).join('');

  return `<div class="mp-leaderboard-drawer" role="region" aria-label="Live multiplayer leaderboard"><div class="table-scroll"><table class="data-table mp-table"><thead><tr><th>#</th><th>Player</th><th>Month / Status</th><th>YTD EBT</th><th>Fill %</th><th>CO₂e</th><th>Trust</th><th>Score</th></tr></thead><tbody>${rowsHtml}</tbody></table></div></div>`;
}

export function buildMpArenaBarHtml(
  mpState,
  { countdownSec = null, expanded = false, localLockedIn = false, botSummary = null } = {},
) {
  const room = mpState?.room;
  if (!room || room.phase === 'lobby') return '';

  const selfId = mpState.playerId || '';
  const isHost = Boolean(mpState.isHost ?? (selfId && room.hostPlayerId === selfId));
  const isSync = room.config?.paceMode !== 'race';
  const players = Array.isArray(room.players) ? room.players : [];
  const ranked = rankHumanPlayers(players);
  const meIdx = ranked.findIndex((p) => p.playerId === selfId);
  const me = meIdx >= 0 ? ranked[meIdx] : (ranked[0] || { cumEbtEur: 0 });
  const myRank = meIdx >= 0 ? meIdx + 1 : 1;

  const curMonthIdx = Math.min(11, Math.max(0, Number(room.currentMonth) || 0));
  const monthLabel = monthNamesForRoom(room)[curMonthIdx] || 'Jan';
  const paceLabel = isSync ? (room.phase === 'finished' ? 'Sync · Finished' : `Sync · ${monthLabel}`) : 'Live Race';

  const connectedPool = players.filter((p) => p.connected !== false);
  const activePool = connectedPool.length > 0 ? connectedPool : players;
  const connectedCount = Math.max(1, activePool.length);
  const isPeerReady = (p) => Boolean(p.readyForCurrentMonth || p.finished || (localLockedIn && p.playerId === selfId));
  const readyCount = Math.min(connectedCount, activePool.filter(isPeerReady).length);

  let readyPipsHtml = '';
  if (isSync && room.phase === 'playing') {
    const dots = activePool.slice(0, 8).map((p) => `<span class="mp-ready-pip${isPeerReady(p) ? ' is-ready' : ''}"></span>`).join('');
    readyPipsHtml = `<span class="mp-ready-pill tabular"><span class="mp-pip-row" aria-hidden="true">${dots}</span><span>${readyCount}/${connectedCount} Locked In</span></span>`;
  }

  let timerHtml = '';
  if (countdownSec !== null && countdownSec !== undefined && Number.isFinite(Number(countdownSec)) && room.phase === 'playing') {
    const sec = Math.max(0, Math.ceil(Number(countdownSec)));
    const toneCls = sec <= 10 ? ' is-risk' : sec <= 20 ? ' is-warn' : '';
    timerHtml = `<span class="mp-timer-pill tabular${toneCls}" id="mp-timer-pill" aria-label="Turn countdown ${formatCountdown(sec)}">⏱ ${formatCountdown(sec)}</span>`;
  }

  const forceBtnHtml = isHost && isSync && room.phase === 'playing'
    ? '<button type="button" class="btn btn-sm btn-cobalt mp-arena-btn" id="mp-force-reveal">Reveal Month Now →</button>'
    : '';
  const waitRibbonHtml = localLockedIn && isSync && room.phase === 'playing'
    ? `<div class="mp-wait-ribbon" role="status" aria-live="polite">✓ Your <strong>${escapeHtml(monthLabel)}</strong> plan is locked in — waiting for ${formatWaitingNames(activePool.filter((p) => p.playerId !== selfId && !isPeerReady(p)))} (<span class="tabular">${readyCount}/${connectedCount}</span> ready). Actuals reveal simultaneously!</div>`
    : '';
  const drawerHtml = expanded
    ? buildExpandedLeaderboardHtml(room, ranked, selfId, botSummary || mpState.botSummary || null)
    : '';

  return `<section class="mp-arena-wrap" aria-label="Live multiplayer arena"><div class="mp-arena-bar"><div class="mp-arena-cluster"><span class="mp-live-pill"><span class="mp-live-dot" aria-hidden="true"></span><span class="mp-mono">LIVE ${escapeHtml(room.roomCode)}</span></span><span class="badge badge-cobalt">${escapeHtml(paceLabel)}</span>${readyPipsHtml}${timerHtml}</div><div class="mp-arena-cluster mp-arena-actions"><span class="mp-rank-pill tabular">#${myRank} of ${Math.max(1, players.length)} · ${formatCompactEur(me?.cumEbtEur || 0, 2)}</span><button type="button" class="btn btn-sm mp-arena-btn${expanded ? ' is-active' : ''}" id="mp-toggle-standings" aria-expanded="${Boolean(expanded)}">Standings (${players.length}) ${expanded ? '▴' : '▾'}</button><button type="button" class="btn btn-sm mp-arena-btn" id="mp-open-invite">Invite / QR</button>${forceBtnHtml}</div></div>${waitRibbonHtml}${drawerHtml}</section>`;
}

export function buildMpRoundStandingsHtml(roundStandings, selfId, botEntry = null) {
  if (!Array.isArray(roundStandings) || roundStandings.length < 1) return '';

  const merged = roundStandings.map((e, idx) => ({
    name: e.name || (e.isBot ? 'Shadow OR Bot' : 'Planner'),
    colorCls: e.isBot ? 'is-bot' : avatarColorClass(e.colorIdx, idx),
    isSelf: Boolean(selfId && (e.playerId === selfId || e.id === selfId)),
    isHost: false, isBot: Boolean(e.isBot), skipped: Boolean(e.skipped),
    monthEbtEur: Number(e.monthEbtEur ?? e.lastMonthEbtEur ?? e.ebtEur) || 0,
    cumEbtEur: Number(e.cumEbtEur ?? e.ytdEbtEur ?? e.monthEbtEur ?? e.ebtEur) || 0,
    serviceLevelPct: Number(e.serviceLevelPct ?? e.fillPct) || 0,
    balancedScore: Number(e.balancedScore ?? e.score) || 0,
  }));

  if (botEntry && !merged.some((r) => r.isBot)) {
    const bMonth = Number(botEntry.monthEbtEur ?? botEntry.ebtEur) || 0;
    merged.push({
      name: botEntry.name || 'Shadow OR Bot', colorCls: 'is-bot', isSelf: false, isHost: false, isBot: true, skipped: false,
      monthEbtEur: bMonth, cumEbtEur: Number(botEntry.cumEbtEur ?? botEntry.ytdEbtEur ?? bMonth) || 0,
      serviceLevelPct: Number(botEntry.serviceLevelPct ?? botEntry.fillPct) || 0,
      balancedScore: Number(botEntry.balancedScore ?? botEntry.score) || 0,
    });
  }

  merged.sort((a, b) => (a.skipped !== b.skipped ? (a.skipped ? 1 : -1) : 0)
    || (b.monthEbtEur - a.monthEbtEur) || (b.balancedScore - a.balancedScore) || (b.cumEbtEur - a.cumEbtEur));

  const mePos = merged.findIndex((r) => r.isSelf);
  const calloutHtml = mePos === 0
    ? `<span class="mc-callout">You won the round (1st of ${merged.length})!</span>`
    : mePos > 0
      ? `<span class="mc-callout is-alt">You placed ${ordinalRank(mePos + 1)} of ${merged.length} (${formatSignedEur(merged[mePos].monthEbtEur - merged[0].monthEbtEur)} vs 1st)</span>`
      : `<span class="mc-callout is-alt">${merged.length} contenders on shared seed</span>`;

  const rowsHtml = merged.map((r, idx) => {
    const pos = idx + 1;
    const rowCls = r.isSelf ? ' class="mp-row-self"' : r.isBot ? ' class="mp-row-bot"' : '';
    const extra = `${r.isBot ? '<span class="badge badge-neutral">AI</span>' : ''}${r.skipped ? '<span class="badge badge-warn">Skipped</span>' : ''}`;
    return `<tr${rowCls}><td><span class="mp-rank-chip ${pos <= 3 ? `is-${pos}` : ''}">${ordinalRank(pos)}</span></td><td>${renderPlayerCell(r, extra)}</td><td><strong>${r.skipped ? '—' : formatCompactEur(r.monthEbtEur, 2)}</strong></td><td>${formatCompactEur(r.cumEbtEur, 2)}</td><td>${r.skipped ? '—' : formatPct(r.serviceLevelPct, 1)}</td><td><strong>${r.skipped ? '—' : r.balancedScore.toFixed(1)}</strong></td></tr>`;
  }).join('');

  return `<section class="mc-section-card mp-round-card" aria-label="Live multiplayer round standings"><div class="mc-section-head"><h3 class="mc-section-title">${iconSvg('trophy', 15)} Live Round Standings</h3>${calloutHtml}</div><div class="table-scroll"><table class="data-table mp-table"><thead><tr><th>Place</th><th>Player</th><th>Month EBT</th><th>YTD EBT</th><th>Fill %</th><th>Balanced Score</th></tr></thead><tbody>${rowsHtml}</tbody></table></div></section>`;
}

export function buildMpChampionshipPodiumHtml(room, selfId, botSummary = null, { isHost = false } = {}) {
  if (!room || !Array.isArray(room.players) || !room.players.length) return '';

  const hostFlag = Boolean(isHost || (selfId && room.hostPlayerId === selfId));
  const botScore = Number(botSummary?.balancedScore) || 78;

  const maxMonths = room.config?.horizonMonths === 6 ? 6 : 12;
  const contenders = room.players.map((p, idx) => {
    const mDone = Math.max(0, Math.min(maxMonths, Number(p.monthIndex) || 0));
    const isDone = Boolean(p.finished || mDone >= maxMonths || room.phase === 'finished');
    const curM = Math.min(maxMonths, mDone + 1);
    const score = Number(p.balancedScore) || 0;
    return {
      name: p.name || 'Planner', colorCls: avatarColorClass(p.colorIdx, idx),
      isSelf: Boolean(selfId && p.playerId === selfId), isHost: Boolean(p.isHost || p.playerId === room.hostPlayerId),
      isBot: false, isDone, curM, grade: p.rank || fallbackGrade(score, botScore),
      archetype: p.archetype || (isDone ? 'Enterprise Planner' : `Racing Month ${curM}`),
      annualEbtEur: Number(p.cumEbtEur ?? p.ebtEur) || 0, serviceLevelPct: Number(p.serviceLevelPct) || 0,
      peakWcEur: Number(p.peakWcEur ?? p.peakWorkingCapitalEur) || 0, co2Tonnes: Number(p.co2Tonnes) || 0,
      trust: resolveHumanTrust(p), balancedScore: score,
    };
  });

  if (botSummary) {
    contenders.push({
      name: 'Shadow OR Bot', colorCls: 'is-bot', isSelf: false, isHost: false, isBot: true, isDone: true, curM: maxMonths,
      grade: 'OR', archetype: 'Shadow LP Optimizer',
      annualEbtEur: Number(botSummary.ebtEur ?? botSummary.cumEbtEur) || 0,
      serviceLevelPct: Number(botSummary.serviceLevelPct) || 0,
      peakWcEur: Number(botSummary.peakWorkingCapitalEur ?? botSummary.peakWcEur) || 0,
      co2Tonnes: Number(botSummary.co2Tonnes) || 0,
      trust: Math.round(Number(botSummary.orgAlignment ?? botSummary.trust) || 0), balancedScore: botScore,
    });
  }

  contenders.sort((a, b) => (b.balancedScore - a.balancedScore) || (b.annualEbtEur - a.annualEbtEur));

  const racingHumans = contenders.filter((c) => !c.isBot && !c.isDone);
  const liveNoteHtml = racingHumans.length > 0
    ? `<div class="mp-racing-banner" role="status">${iconSvg('gauge', 15)}<span>Live Finish Line: ${racingHumans.map((c) => `${escapeHtml(c.name)} (M${c.curM}/${maxMonths})`).join(', ')} still finishing in real time — standings update live.</span></div>`
    : '';

  const podiumCardsHtml = contenders.slice(0, 3).map((c, idx) => {
    const tier = PODIUM_TIERS[idx];
    return `<article class="mp-podium-card ${tier.cls}${c.isSelf ? ' is-self' : ''}"><div class="mp-podium-top"><span class="mp-podium-tier">${tier.title}</span><span class="badge ${c.isDone ? 'badge-good' : 'badge-warn'}">${c.isDone ? escapeHtml(c.grade) : `Live M${c.curM}`}</span></div><div class="mp-podium-ident">${renderAvatar(c, true)}<div class="mp-podium-copy"><strong class="mp-podium-name">${escapeHtml(c.name)}${c.isSelf ? ' <span class="mp-you-tag">(You)</span>' : ''}</strong><span class="mp-podium-arch">${escapeHtml(c.archetype)}</span></div></div><div class="mp-podium-score tabular">${c.balancedScore.toFixed(1)} <span>pts</span></div><div class="mp-podium-kpis tabular"><span>EBT <strong>${formatCompactEur(c.annualEbtEur, 2)}</strong></span><span>Fill <strong>${formatPct(c.serviceLevelPct, 1)}</strong></span><span>CO₂e <strong>${formatTons(c.co2Tonnes, 0)}</strong></span></div></article>`;
  }).join('');

  const tableRowsHtml = contenders.map((c, idx) => {
    const pos = idx + 1;
    const rowCls = c.isSelf ? ' class="mp-row-self"' : c.isBot ? ' class="mp-row-bot"' : '';
    const liveTag = !c.isDone ? `<span class="badge badge-warn">M${c.curM}/${maxMonths}</span>` : '';
    return `<tr${rowCls}><td><span class="mp-rank-chip ${pos <= 3 ? `is-${pos}` : ''}">${ordinalRank(pos)}</span></td><td>${renderPlayerCell(c, liveTag)}</td><td><span class="badge ${c.isBot ? 'badge-cobalt' : 'badge-neutral'}">${escapeHtml(c.grade)}</span> <span class="mp-arch-inline">${escapeHtml(c.archetype)}</span></td><td><strong>${formatCompactEur(c.annualEbtEur, 2)}</strong></td><td>${formatPct(c.serviceLevelPct, 1)}</td><td>${c.peakWcEur > 0 ? formatCompactEur(c.peakWcEur, 2) : '—'}</td><td>${formatTons(c.co2Tonnes, 0)}</td><td>${c.trust} / 100</td><td><strong>${c.balancedScore.toFixed(1)}</strong></td></tr>`;
  }).join('');

  const rematchBtnHtml = hostFlag
    ? `<button type="button" class="btn btn-primary" id="mp-rematch-btn">${iconSvg('spark', 15)} Rematch Group on Fresh Seed →</button>`
    : '<span class="badge badge-neutral">Host controls group rematch</span>';

  return `<section class="card mp-championship-card" aria-label="Live Multiplayer Championship Podium"><div class="card-head"><div><h2 class="card-title">${iconSvg('trophy', 18)} Live Championship Podium — Room <span class="mp-mono">${escapeHtml(room.roomCode)}</span></h2><p class="card-subtitle">Head-to-head ${maxMonths}-month boardroom standings across all planners and Shadow OR Optimizer Bot on Seed #${escapeHtml(String(room.config?.seed ?? ''))}.</p></div><div class="preset-row"><button type="button" class="btn" id="mp-review-room-btn">${iconSvg('users', 15)} Invite / Room</button>${rematchBtnHtml}</div></div>${liveNoteHtml}<div class="mp-podium-grid">${podiumCardsHtml}</div><div class="table-scroll"><table class="data-table mp-table"><thead><tr><th>Rank</th><th>Player</th><th>Grade / Archetype</th><th>Annual EBT</th><th>Fill %</th><th>Peak WC</th><th>CO₂e</th><th>Trust</th><th>Balanced Score</th></tr></thead><tbody>${tableRowsHtml}</tbody></table></div></section>`;
}
