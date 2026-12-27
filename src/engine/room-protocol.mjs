/**
 * ChainCraft Live — Shared Pure-JS Room Protocol & State Machine (Arena + 5-Seat Role-Play)
 */

import { SEAT_IDS as VALID_SEATS, FOG_MODES, isRoomFogActive } from './seat-rules.mjs';

export { VALID_SEATS };
export const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
export const PLAYER_ID_RE = /^[a-zA-Z0-9_-]{6,40}$/;
const SCENARIO_ID_RE = /^[a-zA-Z0-9_-]{1,40}$/;
export const VALID_TIMERS = new Set([0, 60, 90, 120]);
const AUTO_SEAT_PRIORITY = Object.freeze(['sales', 'operations', 'logistics', 'customer', 'portfolio']);
export const MAX_PLAYERS = 32;

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const cleanText = (raw, maxLen, fb = '') => String(raw ?? '').replace(/[\u0000-\u001F\u007F-\u009F]/g, '').trim().slice(0, maxLen) || fb;
const clampNum = (val, fb = 0, min = -1e12, max = 1e12) => (Number.isFinite(Number(val)) ? Math.min(max, Math.max(min, Number(val))) : fb);
const emptySeats = () => Object.fromEntries(VALID_SEATS.map(id => [id, null]));

export function normalizeConfig(raw = {}, prev = {}, validateScenario = true) {
  const fallback = prev.scenarioId || 'balanced_year';
  const id = String(raw?.scenarioId ?? '').trim();
  const t = Number(raw?.timerSec);
  const matchType = raw?.matchType === 'roleplay' ? 'roleplay' : raw?.matchType === 'arena' ? 'arena' : (prev.matchType || 'arena');
  const fogMode = FOG_MODES.includes(raw?.fogMode) ? raw.fogMode : (prev.fogMode || 'workshop_arc');
  const fogOverride = raw?.fogOverride === 'fog' || raw?.fogOverride === 'clear' ? raw.fogOverride : raw?.fogOverride === null ? null : (prev.fogOverride ?? null);
  const horizonMonths = Number(raw?.horizonMonths) === 6 ? 6 : Number(raw?.horizonMonths) === 12 ? 12 : (prev.horizonMonths === 6 ? 6 : 12);
  const paceMode = matchType === 'roleplay' ? 'sync' : (raw?.paceMode === 'race' ? 'race' : raw?.paceMode === 'sync' ? 'sync' : (prev.paceMode || 'sync'));
  return {
    scenarioId: validateScenario ? (SCENARIO_ID_RE.test(id) ? id : fallback) : cleanText(id, 40, fallback),
    seed: Math.trunc(clampNum(raw?.seed, prev.seed ?? 2026, 1, 2147483647)),
    paceMode,
    depthRule: raw?.depthRule === 'simple' ? 'simple' : raw?.depthRule === 'any' ? 'any' : (prev.depthRule || 'any'),
    timerSec: VALID_TIMERS.has(t) ? t : (prev.timerSec ?? 0),
    matchType, fogMode, fogOverride, horizonMonths,
  };
}

function normalizeSummary(raw = {}) {
  return {
    monthEbtEur: clampNum(raw.monthEbtEur, 0), cumEbtEur: clampNum(raw.cumEbtEur, 0),
    serviceLevelPct: clampNum(raw.serviceLevelPct, 0, 0, 100), peakWcEur: clampNum(raw.peakWcEur, 0),
    co2Tonnes: clampNum(raw.co2Tonnes, 0, 0, 1e9), trust: clampNum(raw.trust, 0, 0, 100),
    balancedScore: clampNum(raw.balancedScore, 0, -1000, 1000), status: cleanText(raw.status, 32, 'ok'),
    topPositive: cleanText(raw.topPositive, 140), topNegative: cleanText(raw.topNegative, 140),
    rank: cleanText(raw.rank, 16), archetype: cleanText(raw.archetype, 48), finished: Boolean(raw.finished),
  };
}

function normalizeTeamSummary(raw = {}, monthIndex = 0) {
  return {
    monthIndex: Math.trunc(clampNum(monthIndex, 0, 0, 12)),
    monthEbtEur: clampNum(raw.monthEbtEur, 0), cumEbtEur: clampNum(raw.cumEbtEur, 0),
    serviceLevelPct: clampNum(raw.serviceLevelPct, 0, 0, 100), co2Tonnes: clampNum(raw.co2Tonnes, 0, 0, 1e9),
    trust: clampNum(raw.trust, 0, 0, 100), balancedScore: clampNum(raw.balancedScore, 0, -1000, 1000),
    lastCollisionTitle: cleanText(raw.lastCollisionTitle ?? raw.collisionTitle, 120),
  };
}

function sanitizeSeatDecision(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawPatch = src.patch && typeof src.patch === 'object' && !Array.isArray(src.patch) ? src.patch : {};
  const patch = {};
  let count = 0;
  for (const [k, v] of Object.entries(rawPatch)) {
    if (count >= 16) break;
    if (BLOCKED_KEYS.has(k) || !/^[a-zA-Z0-9_]{1,32}$/.test(k)) continue;
    if (v === null || typeof v === 'boolean') { patch[k] = v; count += 1; }
    else if (typeof v === 'number' && Number.isFinite(v)) { patch[k] = clampNum(v, 0, -1e9, 1e9); count += 1; }
    else if (typeof v === 'string') { patch[k] = cleanText(v, 48); count += 1; }
    else if (k === 'customerPriorities' && v && typeof v === 'object' && !Array.isArray(v)) {
      const cp = {};
      let n = 0;
      for (const [ck, cv] of Object.entries(v)) {
        if (n >= 10 || BLOCKED_KEYS.has(ck) || !/^[a-zA-Z0-9_-]{1,32}$/.test(ck)) continue;
        if (typeof cv === 'number' && Number.isFinite(cv)) { cp[ck] = clampNum(cv, 0, -1e6, 1e6); n += 1; }
        else if (typeof cv === 'string') { cp[ck] = cleanText(cv, 32); n += 1; }
      }
      patch[k] = cp; count += 1;
    }
  }
  return { patch, rationaleId: cleanText(src.rationaleId, 32), rationaleText: cleanText(src.rationaleText, 140) };
}

const resetPlayerMetrics = (p, monthIndex = 0) => Object.assign(p, {
  monthIndex, readyForCurrentMonth: false, finished: false, cumEbtEur: 0, lastMonthEbtEur: 0,
  serviceLevelPct: 0, peakWcEur: 0, co2Tonnes: 0, trust: 0, balancedScore: 0,
  rank: '', archetype: '', topPositive: '', topNegative: '', submissions: {},
});

export function addPlayer(room, playerId, name) {
  const joinOrder = room.nextJoinOrder++;
  const month = room.phase === 'playing' && room.config.paceMode === 'sync' ? room.currentMonth : 0;
  const player = resetPlayerMetrics({
    playerId, name: cleanText(name, 24, 'Planner'), colorIdx: joinOrder % 8, joinOrder, connected: true,
  }, month);
  room.players.push(player);
  return player;
}

export function turnDeadline({ paceMode, matchType, timerSec }, timerScaleMs = 1000) {
  return (paceMode === 'sync' || matchType === 'roleplay') && timerSec > 0 ? Date.now() + timerSec * timerScaleMs : null;
}

export function createRoomRecord(roomCode, hostTokenHash, rawConfig = {}, normalize = normalizeConfig) {
  return {
    roomCode, phase: 'lobby', currentMonth: 0, turnDeadlineMs: null,
    hostTokenHash, hostPlayerId: '', config: normalize(rawConfig),
    seats: emptySeats(), roleDrafts: {}, roleSubmissions: {}, roleHistory: [],
    lastReveal: null, lastRoleReveal: null, teamSummary: null,
    players: [], nextJoinOrder: 0, alarmTimer: null, expiresAtMs: 0,
  };
}

export function startRound(room, msg, computeDeadline, normalize = normalizeConfig) {
  const rematch = msg.type === 'rematch';
  const config = rematch ? { ...msg, ...msg.config } : (msg.config || {});
  room.config = normalize(config, room.config);
  if (rematch && config.fogOverride === undefined) room.config.fogOverride = null;
  ensureHostAutoSeat(room, config);
  Object.assign(room, {
    phase: 'playing', currentMonth: 0, lastReveal: null, lastRoleReveal: null,
    roleDrafts: {}, roleSubmissions: {}, roleHistory: [], teamSummary: null, turnDeadlineMs: computeDeadline(room.config),
  });
  for (const p of room.players) resetPlayerMetrics(p);
  return { type: rematch ? 'rematch_started' : 'game_started', room: toRoomSnapshot(room) };
}

export function updateLobby(room, config, normalize = normalizeConfig) {
  const previous = room.config.matchType;
  room.config = normalize(config, room.config);
  if (previous === 'roleplay' && room.config.matchType === 'arena') room.seats = emptySeats();
  ensureHostAutoSeat(room, config);
}

export function ensureHostAutoSeat(room, rawConfig = {}) {
  if (room.config.matchType !== 'roleplay' || !room.hostPlayerId || VALID_SEATS.some((s) => room.seats[s] === room.hostPlayerId)) return;
  const pref = VALID_SEATS.includes(rawConfig?.initialSeatId) ? rawConfig.initialSeatId : 'sales';
  const chosen = !room.seats[pref] ? pref : AUTO_SEAT_PRIORITY.find((s) => !room.seats[s]);
  if (chosen) room.seats[chosen] = room.hostPlayerId;
}

export function autoSeatJoiner(room, playerId) {
  if (room.config.matchType !== 'roleplay' || room.phase !== 'lobby' || VALID_SEATS.some((s) => room.seats[s] === playerId)) return;
  const free = AUTO_SEAT_PRIORITY.find((s) => !room.seats[s]);
  if (free) room.seats[free] = playerId;
}

export function syncRoleplayReadyFlags(room) {
  const monthSubs = (room.roleSubmissions && room.roleSubmissions[room.currentMonth]) || {};
  for (const p of room.players) {
    const owned = VALID_SEATS.filter((s) => room.seats[s] === p.playerId);
    p.readyForCurrentMonth = owned.length > 0 && owned.every((s) => Boolean(monthSubs[s]));
  }
}

const getActiveHumanSeats = (room) => VALID_SEATS.filter((s) => {
  const pid = room.seats[s];
  return Boolean(pid && room.players.some((p) => p.playerId === pid && p.connected));
});

export function allSeatsReady(room) {
  const active = getActiveHumanSeats(room);
  const subs = room.roleSubmissions[room.currentMonth];
  return active.length > 0 && active.every(id => subs?.[id]);
}

export function allPlayersReady(room) {
  const connected = room.players.filter(p => p.connected);
  return connected.length > 0 && connected.every(p => p.readyForCurrentMonth);
}

export function toRoomSnapshot(room) {
  const ordered = [...room.players].sort((a, b) => (room.phase === 'lobby' ? a.joinOrder - b.joinOrder : (b.balancedScore - a.balancedScore) || (b.cumEbtEur - a.cumEbtEur) || (a.joinOrder - b.joinOrder)));
  const fogActive = isRoomFogActive(room.config, room.currentMonth);
  const monthSubs = (room.roleSubmissions && room.roleSubmissions[room.currentMonth]) || {};
  const lockedSeats = VALID_SEATS.filter((s) => Boolean(monthSubs[s]));
  const publicRoleDrafts = fogActive ? {} : { ...(room.roleDrafts || {}) };
  return {
    roomCode: room.roomCode, phase: room.phase, currentMonth: room.currentMonth, turnDeadlineMs: room.turnDeadlineMs,
    hostPlayerId: room.hostPlayerId, config: { ...room.config }, fogActive,
    seats: { ...emptySeats(), ...(room.seats || {}) }, lockedSeats, roleDrafts: publicRoleDrafts,
    roleHistory: room.roleHistory.slice(),
    lastReveal: room.lastReveal, lastRoleReveal: room.lastRoleReveal || null, teamSummary: room.teamSummary || null,
    players: ordered.map((p) => ({
      playerId: p.playerId, name: p.name, colorIdx: p.colorIdx, isHost: p.playerId === room.hostPlayerId, connected: p.connected,
      monthIndex: p.monthIndex, readyForCurrentMonth: p.readyForCurrentMonth, finished: p.finished,
      cumEbtEur: p.cumEbtEur, lastMonthEbtEur: p.lastMonthEbtEur, serviceLevelPct: p.serviceLevelPct, peakWcEur: p.peakWcEur,
      co2Tonnes: p.co2Tonnes, trust: p.trust, balancedScore: p.balancedScore,
      rank: p.rank, archetype: p.archetype, topPositive: p.topPositive, topNegative: p.topNegative,
    })),
  };
}

function buildStandings(room, monthIndex, includeSkipped) {
  const entries = [];
  for (const p of room.players) {
    const sub = p.submissions[monthIndex] || null;
    if (!sub && !includeSkipped) continue;
    entries.push({
      playerId: p.playerId, name: p.name, colorIdx: p.colorIdx, isHost: p.playerId === room.hostPlayerId,
      monthIndex, skipped: !sub, monthEbtEur: sub ? sub.monthEbtEur : 0, lastMonthEbtEur: sub ? sub.monthEbtEur : 0,
      cumEbtEur: p.cumEbtEur, serviceLevelPct: p.serviceLevelPct, peakWcEur: p.peakWcEur,
      co2Tonnes: p.co2Tonnes, trust: p.trust, balancedScore: p.balancedScore,
      status: sub ? sub.status : 'skipped', topPositive: sub ? sub.topPositive : '', topNegative: sub ? sub.topNegative : '',
      rank: p.rank, archetype: p.archetype,
    });
  }
  entries.sort((a, b) => (a.skipped !== b.skipped ? (a.skipped ? 1 : -1) : (b.monthEbtEur - a.monthEbtEur) || (b.balancedScore - a.balancedScore)));
  return entries.map((e, i) => ({ ...e, roundRank: i + 1 }));
}

function applySubmission(p, monthIndex, sub, maxMonths = 12) {
  if (sub) {
    Object.assign(p, {
      lastMonthEbtEur: sub.monthEbtEur, cumEbtEur: sub.cumEbtEur, serviceLevelPct: sub.serviceLevelPct,
      peakWcEur: sub.peakWcEur, co2Tonnes: sub.co2Tonnes, trust: sub.trust, balancedScore: sub.balancedScore,
      topPositive: sub.topPositive, topNegative: sub.topNegative,
    });
    if (sub.rank) p.rank = sub.rank;
    if (sub.archetype) p.archetype = sub.archetype;
  }
  p.monthIndex = Math.max(p.monthIndex, monthIndex + 1);
  p.readyForCurrentMonth = false;
  p.finished = Boolean((sub && sub.finished) || p.monthIndex >= maxMonths);
}

export function recordTeamMetrics(room, player, msg) {
  const maxMonths = room.config?.horizonMonths === 6 ? 6 : 12;
  const month = Math.trunc(Number(msg.monthIndex));
  if (!player || (room.phase !== 'playing' && room.phase !== 'finished')
    || !Number.isInteger(month) || month < 0 || month > maxMonths || month < (room.teamSummary?.monthIndex ?? 0)) return false;
  room.teamSummary = normalizeTeamSummary(msg.summary || {}, month);
  return true;
}

export function recordArenaMonth(room, player, msg) {
  const maxMonths = room.config?.horizonMonths === 6 ? 6 : 12;
  const month = Math.trunc(Number(msg.monthIndex));
  if (!player || room.phase !== 'playing' || room.config.matchType === 'roleplay'
    || !Number.isInteger(month) || month < 0 || month >= maxMonths) return null;
  const sync = room.config.paceMode === 'sync';
  if (sync && (month !== room.currentMonth || player.readyForCurrentMonth)) return null;
  const summary = normalizeSummary(msg.summary || {});
  player.submissions[month] = summary;
  if (sync) {
    player.readyForCurrentMonth = true;
    return { sync };
  }
  applySubmission(player, month, summary, maxMonths);
  room.currentMonth = Math.max(room.currentMonth, ...room.players.map(p => p.monthIndex));
  const connected = room.players.filter(p => p.connected);
  if (connected.length && connected.every(p => p.finished)) {
    room.phase = 'finished';
    room.turnDeadlineMs = null;
  }
  const roundStandings = buildStandings(room, month, false);
  return { sync, reveal: { type: 'month_revealed', monthIndex: month, roundStandings, room: toRoomSnapshot(room) } };
}

export function revealSyncMonth(room, revealMonth, computeDeadline) {
  const maxMonths = room.config?.horizonMonths === 6 ? 6 : 12;
  if (room.phase !== 'playing' || room.config.paceMode !== 'sync' || revealMonth !== room.currentMonth || revealMonth >= maxMonths) return null;
  for (const p of room.players) applySubmission(p, revealMonth, p.submissions[revealMonth] || null, maxMonths);
  const roundStandings = buildStandings(room, revealMonth, true);
  room.currentMonth = revealMonth + 1;
  room.phase = room.currentMonth >= maxMonths ? 'finished' : 'playing';
  room.turnDeadlineMs = room.phase === 'finished' ? null : computeDeadline(room.config);
  room.lastReveal = { monthIndex: revealMonth, roundStandings };
  return { type: 'month_revealed', monthIndex: revealMonth, roundStandings, room: toRoomSnapshot(room) };
}

export function revealRoleplayMonth(room, revealMonth, computeDeadline, includeDrafts = false) {
  const maxMonths = room.config?.horizonMonths === 6 ? 6 : 12;
  if (room.phase !== 'playing' || room.config.matchType !== 'roleplay' || revealMonth !== room.currentMonth || revealMonth >= maxMonths) return null;
  const fogWasActive = isRoomFogActive(room.config, revealMonth);
  const locked = (room.roleSubmissions && room.roleSubmissions[revealMonth]) || {};
  const seatSubmissions = {};
  for (const s of VALID_SEATS) {
    const src = locked[s] || (includeDrafts ? room.roleDrafts?.[s] : null);
    if (src) seatSubmissions[s] = { ...src, patch: { ...(src.patch || {}) } };
  }
  room.roleSubmissions[revealMonth] = seatSubmissions;
  // Only previously revealed decisions are needed to reconstruct shared stock.
  // Never send private drafts, names or rationale text in the replay history.
  const patches = Object.fromEntries(Object.entries(seatSubmissions).map(([id, sub]) => [id, sub.patch]));
  room.roleHistory.push({ fogWasActive, patches });
  room.roleDrafts = {};
  room.currentMonth = revealMonth + 1;
  room.phase = room.currentMonth >= maxMonths ? 'finished' : 'playing';
  room.turnDeadlineMs = room.phase === 'finished' ? null : computeDeadline(room.config);
  for (const p of room.players) { p.monthIndex = room.currentMonth; p.readyForCurrentMonth = false; p.finished = room.phase === 'finished'; }
  room.lastRoleReveal = { monthIndex: revealMonth, seatSubmissions, fogWasActive };
  return { type: 'role_month_revealed', monthIndex: revealMonth, seatSubmissions, fogWasActive, room: toRoomSnapshot(room) };
}

export function applySeatClaim(room, senderId, msg, isHostAuth) {
  if (room.phase !== 'lobby' && room.phase !== 'playing') return { error: ['invalid_phase', 'Seats are locked.'] };
  const seatId = String(msg.seatId ?? '');
  if (!VALID_SEATS.includes(seatId)) return { error: ['invalid_seat', 'Invalid functional seat.'] };
  if (!isHostAuth && (!senderId || !room.players.some((p) => p.playerId === senderId))) return { error: ['forbidden', 'Join room before claiming a seat.'] };
  const action = msg.action === 'release' ? 'release' : 'claim';
  const curId = room.seats[seatId] || null;
  const curOwner = curId ? room.players.find((p) => p.playerId === curId) : null;
  const ownerFree = !curId || !curOwner || !curOwner.connected;
  if (action === 'claim') {
    const rawTarget = msg.targetPlayerId ? String(msg.targetPlayerId).trim() : '';
    if (rawTarget && rawTarget !== senderId) {
      if (!isHostAuth) return { error: ['forbidden', 'Only host can assign seats to other players.'] };
      if (!room.players.some((p) => p.playerId === rawTarget)) return { error: ['invalid_target', 'Target player not found.'] };
    }
    if (!isHostAuth && curId !== senderId && !ownerFree) return { error: ['seat_taken', 'Seat is held by an active player.'] };
    room.seats[seatId] = rawTarget || senderId || room.hostPlayerId;
  } else {
    if (curId && !isHostAuth && curId !== senderId && !(room.phase === 'lobby' && ownerFree)) return { error: ['forbidden', 'Cannot release another active player seat.'] };
    room.seats[seatId] = null;
    if (room.phase === 'playing' && !room.roleSubmissions?.[room.currentMonth]?.[seatId]) delete room.roleDrafts[seatId];
  }
  if (room.phase === 'playing' && room.config.matchType === 'roleplay') syncRoleplayReadyFlags(room);
  return { ok: true };
}

export function saveRoleDraft(room, player, msg) {
  const seatId = String(msg.seatId ?? '');
  const month = Math.trunc(Number(msg.monthIndex));
  if (!player || room.phase !== 'playing' || room.config.matchType !== 'roleplay'
    || !VALID_SEATS.includes(seatId) || room.seats[seatId] !== player.playerId
    || month !== room.currentMonth || room.roleSubmissions[month]?.[seatId]) return false;
  room.roleDrafts[seatId] = { ...sanitizeSeatDecision(msg.decision), playerId: player.playerId, playerName: player.name };
  return true;
}

export function applyRoleTurnSubmission(room, player, msg) {
  const maxMonths = room.config?.horizonMonths === 6 ? 6 : 12;
  const mIdx = Math.trunc(Number(msg.monthIndex));
  if (!player || room.phase !== 'playing' || room.config.matchType !== 'roleplay' || !Number.isInteger(mIdx) || mIdx !== room.currentMonth || mIdx < 0 || mIdx >= maxMonths) {
    return { accepted: false, shouldReveal: false };
  }
  if (!room.roleSubmissions[mIdx]) room.roleSubmissions[mIdx] = {};
  const monthSubs = room.roleSubmissions[mIdx];
  const rawMap = msg.seatDecisions && typeof msg.seatDecisions === 'object' && !Array.isArray(msg.seatDecisions) ? msg.seatDecisions : {};
  const rawKeys = Object.keys(rawMap);
  const targets = rawKeys.length > 0
    ? rawKeys.filter((s) => VALID_SEATS.includes(s) && room.seats[s] === player.playerId)
    : VALID_SEATS.filter((s) => room.seats[s] === player.playerId);
  for (const s of targets) {
    if (monthSubs[s]) continue; // Duplicate sends cannot rewrite a locked decision.
    const src = rawKeys.length > 0 ? rawMap[s] : (room.roleDrafts[s] || {});
    const entry = { ...sanitizeSeatDecision(src), playerId: player.playerId, playerName: player.name };
    monthSubs[s] = entry; room.roleDrafts[s] = entry;
  }
  if (msg.summary && typeof msg.summary === 'object' && (!room.teamSummary || mIdx >= room.teamSummary.monthIndex)) room.teamSummary = normalizeTeamSummary(msg.summary, mIdx);
  syncRoleplayReadyFlags(room);
  const active = getActiveHumanSeats(room);
  const shouldReveal = active.length > 0 ? active.every((s) => Boolean(monthSubs[s])) : player.playerId === room.hostPlayerId;
  return { accepted: targets.length > 0 || (active.length === 0 && player.playerId === room.hostPlayerId), shouldReveal };
}
