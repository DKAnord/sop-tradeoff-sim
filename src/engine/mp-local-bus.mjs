/**
 * ChainCraft — Local Multi-Tab BroadcastChannel Room Bus (Arena + 5-Seat Role-Play)
 * Mirrors the Cloudflare Durable Object & Node 22 WebSocket relay wire protocol 1:1.
 */

export const PLAYER_ID_RE = /^[a-zA-Z0-9_-]{6,40}$/;
export const VALID_TIMERS = new Set([0, 60, 90, 120]);
export const VALID_SEATS = Object.freeze(['portfolio', 'sales', 'operations', 'logistics', 'customer']);
export const AUTO_SEAT_PRIORITY = Object.freeze(['sales', 'operations', 'logistics', 'customer', 'portfolio']);
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const cleanText = (raw, maxLen = 24, fb = '') => String(raw ?? '').replace(/[\u0000-\u001F\u007F-\u009F]/g, '').trim().slice(0, maxLen) || fb;
export const clampNum = (val, fb = 0, min = -1e12, max = 1e12) => (Number.isFinite(Number(val)) ? Math.min(max, Math.max(min, Number(val))) : fb);
export const emptySeats = () => ({ portfolio: null, sales: null, operations: null, logistics: null, customer: null });

export function isRoomFogActive(config = {}, monthIdx = 0) {
  if (config.fogOverride === 'fog') return true;
  if (config.fogOverride === 'clear') return false;
  if (config.fogMode === 'siloed') return true;
  if (config.fogMode === 'integrated') return false;
  return monthIdx < 6;
}

export function normalizeConfig(raw = {}, prev = {}) {
  const matchType = raw?.matchType === 'roleplay' ? 'roleplay' : raw?.matchType === 'arena' ? 'arena' : (prev.matchType || 'arena');
  const fogMode = ['workshop_arc', 'siloed', 'integrated'].includes(raw?.fogMode) ? raw.fogMode : (prev.fogMode || 'workshop_arc');
  const fogOverride = raw?.fogOverride === 'fog' || raw?.fogOverride === 'clear' ? raw.fogOverride : raw?.fogOverride === null ? null : (prev.fogOverride ?? null);
  const paceMode = matchType === 'roleplay' ? 'sync' : (raw?.paceMode === 'race' ? 'race' : raw?.paceMode === 'sync' ? 'sync' : (prev.paceMode || 'sync'));
  return {
    scenarioId: cleanText(raw?.scenarioId, 40, prev.scenarioId || 'balanced_year'),
    seed: Math.trunc(clampNum(raw?.seed, prev.seed ?? 2026, 1, 2147483647)),
    paceMode,
    depthRule: raw?.depthRule === 'simple' ? 'simple' : raw?.depthRule === 'any' ? 'any' : (prev.depthRule || 'any'),
    timerSec: VALID_TIMERS.has(Number(raw?.timerSec)) ? Number(raw.timerSec) : (prev.timerSec ?? 0),
    matchType, fogMode, fogOverride,
  };
}

export function sanitizeSeatDecision(raw = {}) {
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
  return { patch, rationaleId: cleanText(src.rationaleId, 32), rationaleText: cleanText(src.rationaleText, 90) };
}

const cleanTeam = (sm = {}, mIdx = 0) => ({
  monthIndex: mIdx, monthEbtEur: clampNum(sm.monthEbtEur), cumEbtEur: clampNum(sm.cumEbtEur),
  serviceLevelPct: clampNum(sm.serviceLevelPct, 0, 0, 100), co2Tonnes: clampNum(sm.co2Tonnes, 0, 0, 1e9),
  trust: clampNum(sm.trust, 0, 0, 100), balancedScore: clampNum(sm.balancedScore, 0, -1000, 1000),
  lastCollisionTitle: cleanText(sm.lastCollisionTitle ?? sm.collisionTitle, 120),
});

export function createLocalRoomEngine(roomCode, hostSecret, initialConfig) {
  const room = {
    roomCode, hostSecret, hostPlayerId: '', phase: 'lobby', currentMonth: 0, turnDeadlineMs: null,
    config: normalizeConfig(initialConfig), seats: emptySeats(), roleDrafts: {}, roleSubmissions: {},
    lastReveal: null, lastRoleReveal: null, teamSummary: null, players: [], nextJoinOrder: 0,
  };
  const computeDeadline = () => ((room.config.paceMode === 'sync' || room.config.matchType === 'roleplay') && room.config.timerSec > 0 ? Date.now() + room.config.timerSec * 1000 : null);
  const resetPlayer = (p, mIdx = 0) => Object.assign(p, {
    monthIndex: mIdx, readyForCurrentMonth: false, finished: false, cumEbtEur: 0, lastMonthEbtEur: 0,
    serviceLevelPct: 0, peakWcEur: 0, co2Tonnes: 0, trust: 0, balancedScore: 0, rank: '', archetype: '', topPositive: '', topNegative: '', submissions: {},
  });
  const ensureHostSeat = (rawCfg = {}) => {
    if (room.config.matchType !== 'roleplay' || !room.hostPlayerId || VALID_SEATS.some((s) => room.seats[s] === room.hostPlayerId)) return;
    const pref = VALID_SEATS.includes(rawCfg?.initialSeatId) ? rawCfg.initialSeatId : 'sales';
    const chosen = !room.seats[pref] ? pref : AUTO_SEAT_PRIORITY.find((s) => !room.seats[s]);
    if (chosen) room.seats[chosen] = room.hostPlayerId;
  };
  const autoSeatJoiner = (pid) => {
    if (room.config.matchType !== 'roleplay' || room.phase !== 'lobby' || VALID_SEATS.some((s) => room.seats[s] === pid)) return;
    const free = AUTO_SEAT_PRIORITY.find((s) => !room.seats[s]);
    if (free) room.seats[free] = pid;
  };
  const syncRoleplayReady = () => {
    const subs = room.roleSubmissions[room.currentMonth] || {};
    for (const p of room.players) { const owned = VALID_SEATS.filter((s) => room.seats[s] === p.playerId); p.readyForCurrentMonth = owned.length > 0 && owned.every((s) => Boolean(subs[s])); }
  };
  const activeHumanSeats = () => VALID_SEATS.filter((s) => Boolean(room.seats[s] && room.players.some((p) => p.playerId === room.seats[s] && p.connected)));
  const snapshot = () => {
    const ordered = [...room.players].sort((a, b) => (room.phase === 'lobby' ? a.joinOrder - b.joinOrder : (b.balancedScore - a.balancedScore) || (b.cumEbtEur - a.cumEbtEur) || (a.joinOrder - b.joinOrder)));
    const fogActive = isRoomFogActive(room.config, room.currentMonth), subs = room.roleSubmissions[room.currentMonth] || {};
    return {
      roomCode: room.roomCode, phase: room.phase, currentMonth: room.currentMonth, turnDeadlineMs: room.turnDeadlineMs,
      hostPlayerId: room.hostPlayerId, config: { ...room.config }, fogActive,
      seats: { ...emptySeats(), ...room.seats }, lockedSeats: VALID_SEATS.filter((s) => Boolean(subs[s])),
      roleDrafts: fogActive ? {} : { ...room.roleDrafts },
      lastReveal: room.lastReveal, lastRoleReveal: room.lastRoleReveal, teamSummary: room.teamSummary,
      players: ordered.map(({ joinOrder, submissions, ...pub }) => ({ ...pub, isHost: pub.playerId === room.hostPlayerId })),
    };
  };
  const applySub = (p, mIdx, sub) => {
    if (sub) Object.assign(p, { lastMonthEbtEur: sub.monthEbtEur, cumEbtEur: sub.cumEbtEur, serviceLevelPct: sub.serviceLevelPct, peakWcEur: sub.peakWcEur, co2Tonnes: sub.co2Tonnes, trust: sub.trust, balancedScore: sub.balancedScore, topPositive: sub.topPositive, topNegative: sub.topNegative, rank: sub.rank || p.rank, archetype: sub.archetype || p.archetype });
    Object.assign(p, { monthIndex: Math.max(p.monthIndex, mIdx + 1), readyForCurrentMonth: false, finished: Boolean((sub && sub.finished) || Math.max(p.monthIndex, mIdx + 1) >= 12) });
  };
  const standings = (mIdx, includeSkipped) => room.players.filter((p) => includeSkipped || p.submissions[mIdx]).map((p) => {
    const s = p.submissions[mIdx] || null;
    return { playerId: p.playerId, name: p.name, colorIdx: p.colorIdx, isHost: p.playerId === room.hostPlayerId, monthIndex: mIdx, skipped: !s, monthEbtEur: s ? s.monthEbtEur : 0, lastMonthEbtEur: s ? s.monthEbtEur : 0, cumEbtEur: p.cumEbtEur, serviceLevelPct: p.serviceLevelPct, peakWcEur: p.peakWcEur, co2Tonnes: p.co2Tonnes, trust: p.trust, balancedScore: p.balancedScore, status: s ? s.status : 'skipped', topPositive: s ? s.topPositive : '', topNegative: s ? s.topNegative : '', rank: p.rank, archetype: p.archetype };
  }).sort((a, b) => (a.skipped !== b.skipped ? (a.skipped ? 1 : -1) : (b.monthEbtEur - a.monthEbtEur) || (b.balancedScore - a.balancedScore))).map((e, i) => ({ ...e, roundRank: i + 1 }));
  const revealSync = (mIdx) => {
    for (const p of room.players) applySub(p, mIdx, p.submissions[mIdx] || null);
    const roundStandings = standings(mIdx, true), nextMonth = mIdx + 1, phase = nextMonth >= 12 ? 'finished' : 'playing';
    Object.assign(room, { currentMonth: nextMonth, phase, turnDeadlineMs: phase === 'playing' ? computeDeadline() : null, lastReveal: { monthIndex: mIdx, roundStandings } });
    return [{ payload: { type: 'month_revealed', monthIndex: mIdx, roundStandings, room: snapshot() } }];
  };
  const revealRoleplay = (mIdx, includeDrafts = false) => {
    const fogWasActive = isRoomFogActive(room.config, mIdx), locked = room.roleSubmissions[mIdx] || {}, seatSubmissions = {};
    for (const s of VALID_SEATS) { const src = locked[s] || (includeDrafts ? room.roleDrafts[s] : null); if (src) seatSubmissions[s] = { ...src, patch: { ...(src.patch || {}) } }; }
    room.roleSubmissions[mIdx] = seatSubmissions; room.roleDrafts = {};
    const nextMonth = mIdx + 1, phase = nextMonth >= 12 ? 'finished' : 'playing';
    Object.assign(room, { currentMonth: nextMonth, phase, turnDeadlineMs: phase === 'playing' ? computeDeadline() : null, lastRoleReveal: { monthIndex: mIdx, seatSubmissions, fogWasActive } });
    for (const p of room.players) Object.assign(p, { monthIndex: nextMonth, readyForCurrentMonth: false, finished: phase === 'finished' });
    return [{ payload: { type: 'role_month_revealed', monthIndex: mIdx, seatSubmissions, fogWasActive, room: snapshot() } }];
  };

  return function dispatch(senderId, msg) {
    if (msg.type === 'create_room' || msg.type === 'join_room') {
      const pid = String(msg.playerId || senderId || '').trim();
      if (!PLAYER_ID_RE.test(pid)) return [];
      let p = room.players.find((x) => x.playerId === pid);
      const isNew = !p;
      if (!p) { const joinOrder = room.nextJoinOrder++; room.players.push(resetPlayer({ playerId: pid, name: cleanText(msg.name, 24, 'Planner'), colorIdx: joinOrder % 8, joinOrder, connected: true }, room.phase === 'playing' && room.config.paceMode === 'sync' ? room.currentMonth : 0)); }
      else { p.connected = true; if (msg.name) p.name = cleanText(msg.name, 24, p.name); }
      if (msg.hostSecret && msg.hostSecret === room.hostSecret) room.hostPlayerId = pid;
      if (msg.type === 'create_room') ensureHostSeat(msg.config || initialConfig);
      else if (isNew) autoSeatJoiner(pid);
      return [{ payload: { type: 'room_state', room: snapshot() } }];
    }
    if (msg.type === 'leave_room') {
      const p = room.players.find((x) => x.playerId === senderId);
      if (!p) return [];
      p.connected = false;
      if (room.phase === 'playing' && room.config.matchType === 'roleplay') {
        syncRoleplayReady();
        const active = activeHumanSeats(), subs = room.roleSubmissions[room.currentMonth] || {};
        if (active.length >= 1 && active.every((s) => Boolean(subs[s]))) return revealRoleplay(room.currentMonth, false);
      } else if (room.phase === 'playing' && room.config.paceMode === 'sync') {
        const conn = room.players.filter((x) => x.connected);
        if (conn.length >= 1 && conn.every((x) => x.readyForCurrentMonth)) return revealSync(room.currentMonth);
      }
      return [{ payload: { type: 'room_state', room: snapshot() } }];
    }
    const isHostAuth = Boolean(msg.hostSecret && msg.hostSecret === room.hostSecret);
    if (['update_config', 'start_game', 'force_reveal', 'rematch', 'toggle_fog'].includes(msg.type)) {
      if (!isHostAuth) return [{ target: senderId, payload: { type: 'error', code: 'forbidden', message: 'Host authorization failed.' } }];
      if (msg.type === 'toggle_fog') { room.config.fogOverride = msg.fogOverride === 'fog' ? 'fog' : msg.fogOverride === 'clear' ? 'clear' : null; return [{ payload: { type: 'room_state', room: snapshot() } }]; }
      if (msg.type === 'update_config') {
        if (room.phase !== 'lobby') return [{ target: senderId, payload: { type: 'error', code: 'invalid_phase', message: 'Config locked.' } }];
        const prevType = room.config.matchType;
        room.config = normalizeConfig(msg.config, room.config);
        if (room.config.matchType === 'arena' && prevType === 'roleplay') room.seats = emptySeats();
        ensureHostSeat(msg.config);
        return [{ payload: { type: 'room_state', room: snapshot() } }];
      }
      if (msg.type === 'start_game' || msg.type === 'rematch') {
        const rawCfg = msg.type === 'start_game' ? (msg.config || {}) : (msg.config ? { ...msg, ...msg.config } : msg);
        room.config = normalizeConfig(rawCfg, room.config);
        if (msg.type === 'rematch' && rawCfg.fogOverride === undefined) room.config.fogOverride = null;
        ensureHostSeat(rawCfg);
        Object.assign(room, { phase: 'playing', currentMonth: 0, lastReveal: null, lastRoleReveal: null, roleDrafts: {}, roleSubmissions: {}, teamSummary: null, turnDeadlineMs: computeDeadline() });
        for (const p of room.players) resetPlayer(p, 0);
        return [{ payload: { type: msg.type === 'start_game' ? 'game_started' : 'rematch_started', room: snapshot() } }];
      }
      if (room.phase === 'playing' && (msg.monthIndex === undefined || Number(msg.monthIndex) === room.currentMonth)) {
        if (room.config.matchType === 'roleplay') return revealRoleplay(room.currentMonth, true);
        if (room.config.paceMode === 'sync') return revealSync(room.currentMonth);
      }
      return [];
    }
    if (msg.type === 'claim_seat') {
      if (room.phase !== 'lobby' && room.phase !== 'playing') return [{ target: senderId, payload: { type: 'error', code: 'invalid_phase', message: 'Seats locked.' } }];
      const seatId = String(msg.seatId ?? '');
      if (!VALID_SEATS.includes(seatId)) return [{ target: senderId, payload: { type: 'error', code: 'invalid_seat', message: 'Invalid seat.' } }];
      const curId = room.seats[seatId] || null, curOwner = curId ? room.players.find((p) => p.playerId === curId) : null;
      const ownerFree = !curId || !curOwner || !curOwner.connected;
      if (msg.action === 'release') {
        if (curId && !isHostAuth && curId !== senderId && !(room.phase === 'lobby' && ownerFree)) return [{ target: senderId, payload: { type: 'error', code: 'forbidden', message: 'Cannot release active peer seat.' } }];
        room.seats[seatId] = null;
        if (room.phase === 'playing' && !room.roleSubmissions[room.currentMonth]?.[seatId]) delete room.roleDrafts[seatId];
      } else {
        const rawTarget = msg.targetPlayerId ? String(msg.targetPlayerId).trim() : '';
        if (rawTarget && rawTarget !== senderId && (!isHostAuth || !room.players.some((p) => p.playerId === rawTarget))) return [{ target: senderId, payload: { type: 'error', code: 'forbidden', message: 'Seat assignment denied.' } }];
        if (!isHostAuth && curId !== senderId && !ownerFree) return [{ target: senderId, payload: { type: 'error', code: 'seat_taken', message: 'Seat held by active player.' } }];
        room.seats[seatId] = rawTarget || senderId || room.hostPlayerId;
      }
      if (room.phase === 'playing' && room.config.matchType === 'roleplay') {
        syncRoleplayReady();
        const active = activeHumanSeats(), subs = room.roleSubmissions[room.currentMonth] || {};
        if (active.length >= 1 && active.every((s) => Boolean(subs[s]))) return revealRoleplay(room.currentMonth, false);
      }
      return [{ payload: { type: 'room_state', room: snapshot() } }];
    }
    const p = room.players.find((x) => x.playerId === senderId);
    if (msg.type === 'draft_role') {
      const seatId = String(msg.seatId ?? ''), mIdx = Math.trunc(Number(msg.monthIndex));
      if (!p || room.phase !== 'playing' || room.config.matchType !== 'roleplay' || !VALID_SEATS.includes(seatId) || room.seats[seatId] !== senderId || mIdx !== room.currentMonth || room.roleSubmissions[mIdx]?.[seatId]) return [];
      room.roleDrafts[seatId] = { ...sanitizeSeatDecision(msg.decision), playerId: p.playerId, playerName: p.name };
      return [{ payload: { type: 'room_state', room: snapshot() } }];
    }
    if (msg.type === 'submit_role_turn') {
      const mIdx = Math.trunc(Number(msg.monthIndex));
      if (!p || room.phase !== 'playing' || room.config.matchType !== 'roleplay' || !Number.isInteger(mIdx) || mIdx !== room.currentMonth || mIdx < 0 || mIdx > 11) return [];
      if (!room.roleSubmissions[mIdx]) room.roleSubmissions[mIdx] = {};
      const subs = room.roleSubmissions[mIdx], rawMap = msg.seatDecisions && typeof msg.seatDecisions === 'object' && !Array.isArray(msg.seatDecisions) ? msg.seatDecisions : {};
      const keys = Object.keys(rawMap), targets = keys.length > 0 ? keys.filter((s) => VALID_SEATS.includes(s) && room.seats[s] === senderId) : VALID_SEATS.filter((s) => room.seats[s] === senderId);
      for (const s of targets) { const entry = { ...sanitizeSeatDecision(keys.length > 0 ? rawMap[s] : (room.roleDrafts[s] || {})), playerId: p.playerId, playerName: p.name }; subs[s] = entry; room.roleDrafts[s] = entry; }
      if (msg.summary && typeof msg.summary === 'object' && (!room.teamSummary || mIdx >= room.teamSummary.monthIndex)) room.teamSummary = cleanTeam(msg.summary, mIdx);
      syncRoleplayReady();
      const active = activeHumanSeats();
      if (targets.length === 0 && !(active.length === 0 && senderId === room.hostPlayerId)) return [];
      return (active.length > 0 ? active.every((s) => Boolean(subs[s])) : senderId === room.hostPlayerId) ? revealRoleplay(mIdx, false) : [{ payload: { type: 'room_state', room: snapshot() } }];
    }
    if (msg.type === 'team_metrics' || msg.type === 'progress_ping') {
      const mIdx = Math.trunc(Number(msg.monthIndex));
      if (!p || (room.phase !== 'playing' && room.phase !== 'finished') || !Number.isInteger(mIdx) || mIdx < 0 || mIdx > 12 || (room.teamSummary && mIdx < room.teamSummary.monthIndex)) return [];
      room.teamSummary = cleanTeam(msg.summary || {}, mIdx);
      return [{ payload: { type: 'room_state', room: snapshot() } }];
    }
    if (msg.type === 'submit_month') {
      const mIdx = Math.trunc(Number(msg.monthIndex)), s = msg.summary || {};
      if (!p || room.phase !== 'playing' || room.config.matchType === 'roleplay' || !Number.isInteger(mIdx) || mIdx < 0 || mIdx > 11) return [];
      const sub = { monthEbtEur: clampNum(s.monthEbtEur), cumEbtEur: clampNum(s.cumEbtEur), serviceLevelPct: clampNum(s.serviceLevelPct, 0, 0, 100), peakWcEur: clampNum(s.peakWcEur), co2Tonnes: clampNum(s.co2Tonnes, 0, 0, 1e9), trust: clampNum(s.trust, 0, 0, 100), balancedScore: clampNum(s.balancedScore, 0, -1000, 1000), status: cleanText(s.status, 32, 'ok'), topPositive: cleanText(s.topPositive, 140), topNegative: cleanText(s.topNegative, 140), rank: cleanText(s.rank, 16), archetype: cleanText(s.archetype, 48), finished: Boolean(s.finished) };
      if (room.config.paceMode === 'sync') {
        if (mIdx !== room.currentMonth || p.readyForCurrentMonth) return [];
        p.submissions[mIdx] = sub; p.readyForCurrentMonth = true;
        const conn = room.players.filter((x) => x.connected);
        return conn.length >= 1 && conn.every((x) => x.readyForCurrentMonth) ? revealSync(room.currentMonth) : [{ payload: { type: 'room_state', room: snapshot() } }];
      }
      p.submissions[mIdx] = sub; applySub(p, mIdx, sub);
      room.currentMonth = Math.max(room.currentMonth, ...room.players.map((x) => x.monthIndex));
      const conn = room.players.filter((x) => x.connected);
      if (conn.length >= 1 && conn.every((x) => x.finished)) room.phase = 'finished';
      const snap = snapshot();
      return [{ payload: { type: 'room_state', room: snap } }, { target: senderId, payload: { type: 'month_revealed', monthIndex: mIdx, roundStandings: standings(mIdx, false), room: snap } }];
    }
    return [];
  };
}
