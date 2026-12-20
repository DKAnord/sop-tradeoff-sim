#!/usr/bin/env node
/**
 * ChainCraft Live — Zero-Dependency Pure Node 22 RFC-6455 Multiplayer Relay
 * Mirrors the Cloudflare Worker + SQLite Durable Object wire protocol 1:1.
 */
import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
const PLAYER_ID_RE = /^[a-zA-Z0-9_-]{6,40}$/;
const SCENARIO_ID_RE = /^[a-zA-Z0-9_-]{1,40}$/;
const VALID_TIMERS = new Set([0, 60, 90, 120]);
const MAX_PLAYERS = 32, MAX_MSG_BYTES = 8192, MAX_FRAME_BYTES = 65536;
const RATE_LIMIT_COUNT = 30, RATE_LIMIT_WINDOW_MS = 5000;
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
const sha256Hex = (val) => crypto.createHash('sha256').update(String(val)).digest('hex');
const cleanText = (raw, maxLen, fb = '') => String(raw ?? '').replace(/[\u0000-\u001F\u007F-\u009F]/g, '').trim().slice(0, maxLen) || fb;
const clampNum = (val, fb = 0, min = -1e12, max = 1e12) => (Number.isFinite(Number(val)) ? Math.min(max, Math.max(min, Number(val))) : fb);

function normalizeConfig(raw = {}, prev = {}) {
  const s = String(raw?.scenarioId ?? '').trim(), t = Number(raw?.timerSec);
  return {
    scenarioId: SCENARIO_ID_RE.test(s) ? s : (prev.scenarioId || 'balanced_year'),
    seed: Math.trunc(clampNum(raw?.seed, prev.seed ?? 2026, 1, 2147483647)),
    paceMode: raw?.paceMode === 'race' ? 'race' : raw?.paceMode === 'sync' ? 'sync' : (prev.paceMode || 'sync'),
    depthRule: raw?.depthRule === 'simple' ? 'simple' : raw?.depthRule === 'any' ? 'any' : (prev.depthRule || 'any'),
    timerSec: VALID_TIMERS.has(t) ? t : (prev.timerSec ?? 0),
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

const resetPlayerMetrics = (p, monthIndex = 0) => Object.assign(p, {
  monthIndex, readyForCurrentMonth: false, finished: false, cumEbtEur: 0, lastMonthEbtEur: 0,
  serviceLevelPct: 0, peakWcEur: 0, co2Tonnes: 0, trust: 0, balancedScore: 0,
  rank: '', archetype: '', topPositive: '', topNegative: '', submissions: {},
});

function toRoomSnapshot(room) {
  const ordered = [...room.players].sort((a, b) => (room.phase === 'lobby' ? a.joinOrder - b.joinOrder : (b.balancedScore - a.balancedScore) || (b.cumEbtEur - a.cumEbtEur) || (a.joinOrder - b.joinOrder)));
  return {
    roomCode: room.roomCode, phase: room.phase, currentMonth: room.currentMonth, turnDeadlineMs: room.turnDeadlineMs,
    hostPlayerId: room.hostPlayerId, config: { ...room.config }, lastReveal: room.lastReveal,
    players: ordered.map((p) => ({
      playerId: p.playerId, name: p.name, colorIdx: p.colorIdx, isHost: p.playerId === room.hostPlayerId, connected: p.connected,
      monthIndex: p.monthIndex, readyForCurrentMonth: p.readyForCurrentMonth, finished: p.finished,
      cumEbtEur: p.cumEbtEur, lastMonthEbtEur: p.lastMonthEbtEur, serviceLevelPct: p.serviceLevelPct, peakWcEur: p.peakWcEur,
      co2Tonnes: p.co2Tonnes, trust: p.trust, balancedScore: p.balancedScore,
      rank: p.rank, archetype: p.archetype, topPositive: p.topPositive, topNegative: p.topNegative,
    })),
  };
}

function writeWsFrame(socket, opcode, payload) {
  if (socket.destroyed || !socket.writable) return;
  const len = payload.length;
  let head;
  if (len < 126) head = Buffer.from([0x80 | opcode, len]);
  else if (len < 65536) { head = Buffer.allocUnsafe(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.allocUnsafe(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  socket.write(Buffer.concat([head, payload]));
}

const sendJson = (conn, payload) => { if (conn.open) writeWsFrame(conn.socket, 0x1, Buffer.from(JSON.stringify(payload), 'utf8')); };

function closeWs(conn, code = 1000, reason = '') {
  if (!conn.open) return;
  conn.open = false;
  const rBuf = Buffer.from(String(reason).slice(0, 80), 'utf8'), buf = Buffer.allocUnsafe(2 + rBuf.length);
  buf.writeUInt16BE(code, 0); rBuf.copy(buf, 2);
  writeWsFrame(conn.socket, 0x8, buf); conn.socket.end();
}

export async function startLocalRelayServer({ port = 0, host = '127.0.0.1', ttlMs = 4 * 3600_000, timerScaleMs = 1000 } = {}) {
  const rooms = new Map(), connsByRoom = new Map(), allSockets = new Set();
  const getConns = (code) => { if (!connsByRoom.has(code)) connsByRoom.set(code, new Set()); return connsByRoom.get(code); };
  const broadcast = (code, msg) => { for (const c of getConns(code)) sendJson(c, msg); };
  const computeDeadline = (cfg) => (cfg.paceMode === 'sync' && cfg.timerSec > 0 ? Date.now() + cfg.timerSec * timerScaleMs : null);

  function syncConnectedFlags(room) {
    const active = new Set();
    for (const c of getConns(room.roomCode)) if (c.open && c.playerId) active.add(c.playerId);
    for (const p of room.players) p.connected = active.has(p.playerId);
  }

  function scheduleRoomAlarm(room) {
    if (room.alarmTimer) clearTimeout(room.alarmTimer);
    room.expiresAtMs = Date.now() + ttlMs;
    const targetMs = room.turnDeadlineMs ? Math.min(room.turnDeadlineMs, room.expiresAtMs) : room.expiresAtMs;
    room.alarmTimer = setTimeout(() => {
      const now = Date.now();
      if (now >= room.expiresAtMs) {
        for (const c of getConns(room.roomCode)) closeWs(c, 1000, 'Room expired');
        connsByRoom.delete(room.roomCode); rooms.delete(room.roomCode);
      } else if (room.phase === 'playing' && room.config.paceMode === 'sync' && room.turnDeadlineMs && now >= room.turnDeadlineMs - 10) {
        revealSyncMonth(room, room.currentMonth);
      } else scheduleRoomAlarm(room);
    }, Math.max(5, targetMs - Date.now()));
    room.alarmTimer.unref?.();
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

  function applySubmission(p, monthIndex, sub) {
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
    p.finished = Boolean((sub && sub.finished) || p.monthIndex >= 12);
  }

  function revealSyncMonth(room, revealMonth) {
    if (room.phase !== 'playing' || room.config.paceMode !== 'sync' || revealMonth !== room.currentMonth || revealMonth > 11) return;
    for (const p of room.players) applySubmission(p, revealMonth, p.submissions[revealMonth] || null);
    const roundStandings = buildStandings(room, revealMonth, true);
    room.currentMonth = revealMonth + 1;
    room.phase = room.currentMonth >= 12 ? 'finished' : 'playing';
    room.turnDeadlineMs = room.phase === 'finished' ? null : computeDeadline(room.config);
    room.lastReveal = { monthIndex: revealMonth, roundStandings };
    scheduleRoomAlarm(room);
    broadcast(room.roomCode, { type: 'month_revealed', monthIndex: revealMonth, roundStandings, room: toRoomSnapshot(room) });
  }

  function checkSyncReady(room) {
    const connected = room.phase === 'playing' && room.config.paceMode === 'sync' ? room.players.filter((p) => p.connected) : [];
    if (connected.length >= 1 && connected.every((p) => p.readyForCurrentMonth)) { revealSyncMonth(room, room.currentMonth); return true; }
    return false;
  }

  function upsertPlayer(conn, room, msg) {
    const playerId = String(msg.playerId ?? '').trim(), reconnectToken = String(msg.reconnectToken ?? '');
    if (!PLAYER_ID_RE.test(playerId) || reconnectToken.length < 6 || reconnectToken.length > 128) {
      sendJson(conn, { type: 'error', code: 'invalid_identity', message: 'Valid playerId and reconnectToken required.' }); return null;
    }
    const tokenHash = sha256Hex(reconnectToken);
    let player = room.players.find((p) => p.playerId === playerId);
    if (player) {
      if (player.reconnectTokenHash !== tokenHash) { sendJson(conn, { type: 'error', code: 'unauthorized_reconnect', message: 'Invalid reconnect token.' }); return null; }
      if (msg.name !== undefined) player.name = cleanText(msg.name, 24, player.name);
    } else {
      if (room.players.length >= MAX_PLAYERS) { sendJson(conn, { type: 'error', code: 'room_full', message: 'Room is full.' }); return null; }
      const joinOrder = room.nextJoinOrder++;
      player = { playerId, reconnectTokenHash: tokenHash, name: cleanText(msg.name, 24, 'Planner'), colorIdx: joinOrder % 8, joinOrder, connected: true };
      resetPlayerMetrics(player, room.phase === 'playing' && room.config.paceMode === 'sync' ? room.currentMonth : 0);
      room.players.push(player);
    }
    if (typeof msg.hostSecret === 'string' && msg.hostSecret && sha256Hex(msg.hostSecret) === room.hostTokenHash) room.hostPlayerId = playerId;
    conn.playerId = playerId; syncConnectedFlags(room); return player;
  }

  function handleMessage(conn, rawBuf) {
    if (rawBuf.length > MAX_MSG_BYTES) { sendJson(conn, { type: 'error', code: 'message_too_large', message: 'Message exceeds 8192 bytes.' }); return; }
    const now = Date.now();
    conn.msgTimestamps = conn.msgTimestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
    if (conn.msgTimestamps.length >= RATE_LIMIT_COUNT) { sendJson(conn, { type: 'error', code: 'rate_limited', message: 'Rate limit exceeded.' }); return; }
    conn.msgTimestamps.push(now);
    let msg;
    try { msg = JSON.parse(rawBuf.toString('utf8')); } catch { sendJson(conn, { type: 'error', code: 'invalid_json', message: 'Malformed JSON.' }); return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ping') { sendJson(conn, { type: 'pong', ts: Number.isFinite(Number(msg.ts)) ? Number(msg.ts) : now }); return; }
    if (msg.roomCode !== undefined && String(msg.roomCode).trim().toUpperCase() !== conn.roomCode) { sendJson(conn, { type: 'error', code: 'room_mismatch', message: 'Room code mismatch.' }); return; }

    let room = rooms.get(conn.roomCode);
    if (msg.type === 'create_room') {
      const hostSecret = String(msg.hostSecret ?? '');
      if (hostSecret.length < 6 || hostSecret.length > 128) { sendJson(conn, { type: 'error', code: 'invalid_host_secret', message: 'Valid hostSecret required.' }); return; }
      if (!room) {
        room = { roomCode: conn.roomCode, phase: 'lobby', currentMonth: 0, turnDeadlineMs: null, hostTokenHash: sha256Hex(hostSecret), hostPlayerId: '', config: normalizeConfig(msg.config), lastReveal: null, players: [], nextJoinOrder: 0, alarmTimer: null, expiresAtMs: 0 };
        rooms.set(conn.roomCode, room);
      } else if (sha256Hex(hostSecret) !== room.hostTokenHash) { sendJson(conn, { type: 'error', code: 'room_exists', message: 'Room already exists with another host.' }); return; }
      else if (room.phase === 'lobby' && msg.config) room.config = normalizeConfig(msg.config, room.config);
      if (upsertPlayer(conn, room, msg)) { scheduleRoomAlarm(room); broadcast(conn.roomCode, { type: 'room_state', room: toRoomSnapshot(room) }); }
      return;
    }
    if (!room) { sendJson(conn, { type: 'error', code: 'room_not_found', message: 'Room not found.' }); return; }
    if (msg.type === 'join_room') {
      if (upsertPlayer(conn, room, msg)) { scheduleRoomAlarm(room); broadcast(conn.roomCode, { type: 'room_state', room: toRoomSnapshot(room) }); }
      return;
    }
    if (['update_config', 'start_game', 'force_reveal', 'rematch'].includes(msg.type)) {
      if (typeof msg.hostSecret !== 'string' || sha256Hex(msg.hostSecret) !== room.hostTokenHash) { sendJson(conn, { type: 'error', code: 'forbidden', message: 'Host authorization failed.' }); return; }
      if (msg.type === 'update_config') {
        if (room.phase !== 'lobby') { sendJson(conn, { type: 'error', code: 'invalid_phase', message: 'Config locked.' }); return; }
        room.config = normalizeConfig(msg.config, room.config);
        scheduleRoomAlarm(room); broadcast(conn.roomCode, { type: 'room_state', room: toRoomSnapshot(room) });
      } else if (msg.type === 'start_game' || msg.type === 'rematch') {
        room.config = normalizeConfig(msg.type === 'start_game' ? (msg.config || {}) : msg, room.config);
        room.phase = 'playing'; room.currentMonth = 0; room.lastReveal = null;
        for (const p of room.players) resetPlayerMetrics(p, 0);
        room.turnDeadlineMs = computeDeadline(room.config);
        scheduleRoomAlarm(room); broadcast(conn.roomCode, { type: msg.type === 'start_game' ? 'game_started' : 'rematch_started', room: toRoomSnapshot(room) });
      } else if (room.phase === 'playing' && room.config.paceMode === 'sync' && (msg.monthIndex === undefined || Number(msg.monthIndex) === room.currentMonth)) {
        revealSyncMonth(room, room.currentMonth);
      }
      return;
    }
    if (msg.type === 'submit_month') {
      const player = conn.playerId ? room.players.find((p) => p.playerId === conn.playerId) : null, mIdx = Math.trunc(Number(msg.monthIndex));
      if (!player || room.phase !== 'playing' || !Number.isInteger(mIdx) || mIdx < 0 || mIdx > 11) return;
      const summary = normalizeSummary(msg.summary);
      if (room.config.paceMode === 'sync') {
        if (mIdx !== room.currentMonth || player.readyForCurrentMonth) return;
        player.submissions[mIdx] = summary; player.readyForCurrentMonth = true; scheduleRoomAlarm(room);
        if (!checkSyncReady(room)) broadcast(conn.roomCode, { type: 'room_state', room: toRoomSnapshot(room) });
      } else {
        player.submissions[mIdx] = summary; applySubmission(player, mIdx, summary);
        room.currentMonth = Math.max(room.currentMonth, ...room.players.map((p) => p.monthIndex));
        const connected = room.players.filter((p) => p.connected);
        if (connected.length >= 1 && connected.every((p) => p.finished)) { room.phase = 'finished'; room.turnDeadlineMs = null; }
        const roundStandings = buildStandings(room, mIdx, false), snap = toRoomSnapshot(room);
        scheduleRoomAlarm(room); broadcast(conn.roomCode, { type: 'room_state', room: snap });
        sendJson(conn, { type: 'month_revealed', monthIndex: mIdx, roundStandings, room: snap });
      }
    }
  }

  function onDisconnect(conn) {
    conn.open = false; getConns(conn.roomCode).delete(conn);
    const room = rooms.get(conn.roomCode);
    if (!room || !conn.playerId) return;
    syncConnectedFlags(room);
    if (checkSyncReady(room)) return;
    if (room.phase === 'playing' && room.config.paceMode === 'race') {
      const connected = room.players.filter((p) => p.connected);
      if (connected.length >= 1 && connected.every((p) => p.finished)) room.phase = 'finished';
    }
    scheduleRoomAlarm(room); broadcast(room.roomCode, { type: 'room_state', room: toRoomSnapshot(room) });
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'OPTIONS') { res.writeHead(204, CORS_HEADERS); res.end(); return; }
    if (req.method === 'GET' && url.pathname === '/health') { res.writeHead(200, { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: true, service: 'chaincraft-live' })); return; }
    const status = url.pathname === '/ws' ? (ROOM_CODE_RE.test((url.searchParams.get('room') || '').trim().toUpperCase()) ? 426 : 400) : 404;
    res.writeHead(status, { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: status === 400 ? 'Invalid room code' : status === 426 ? 'Expected WebSocket upgrade' : 'Not found' }));
  });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const roomCode = (url.searchParams.get('room') || '').trim().toUpperCase(), wsKey = req.headers['sec-websocket-key'];
    if (url.pathname !== '/ws' || !ROOM_CODE_RE.test(roomCode) || typeof wsKey !== 'string') {
      socket.write('HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{"ok":false,"error":"Invalid WebSocket upgrade"}'); socket.destroy(); return;
    }
    socket.setNoDelay(true);
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(wsKey + WS_GUID).digest('base64')}\r\n\r\n`);
    allSockets.add(socket);
    const conn = { socket, roomCode, playerId: null, open: true, msgTimestamps: [] };
    getConns(roomCode).add(conn);
    let buf = head?.length ? Buffer.from(head) : Buffer.alloc(0), frags = [], fragLen = 0;
    const drain = () => {
      while (buf.length >= 2 && conn.open) {
        const b0 = buf[0], b1 = buf[1], fin = (b0 & 0x80) !== 0, opcode = b0 & 0x0f;
        if ((b0 & 0x70) !== 0 || (b1 & 0x80) === 0) { closeWs(conn, 1002, 'Protocol error'); socket.destroy(); return; }
        let len = b1 & 0x7f, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) {
          if (buf.length < 10) return;
          const big = buf.readBigUInt64BE(2);
          if (big > BigInt(MAX_FRAME_BYTES)) { closeWs(conn, 1009, 'Frame too large'); socket.destroy(); return; }
          len = Number(big); off = 10;
        }
        if (len > MAX_FRAME_BYTES) { closeWs(conn, 1009, 'Frame too large'); socket.destroy(); return; }
        if (buf.length < off + 4 + len) return;
        const mask = buf.subarray(off, off + 4), payload = Buffer.from(buf.subarray(off + 4, off + 4 + len));
        for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
        buf = buf.subarray(off + 4 + len);
        if (opcode === 0x8) {
          const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
          closeWs(conn, code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code) ? code : 1000); onDisconnect(conn); return;
        } else if (opcode === 0x9) { if (payload.length <= 125) writeWsFrame(socket, 0xA, payload); }
        else if (opcode <= 0x2) {
          fragLen += payload.length;
          if (fragLen > MAX_FRAME_BYTES) { closeWs(conn, 1009, 'Message too large'); socket.destroy(); return; }
          frags.push(payload);
          if (fin) { const full = Buffer.concat(frags); frags = []; fragLen = 0; handleMessage(conn, full); }
        }
      }
    };
    socket.on('data', (chunk) => { buf = buf.length ? Buffer.concat([buf, chunk]) : chunk; drain(); });
    socket.on('close', () => { allSockets.delete(socket); if (conn.open) onDisconnect(conn); });
    socket.on('error', () => { allSockets.delete(socket); if (conn.open) onDisconnect(conn); });
    if (buf.length) drain();
  });

  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  const addr = server.address(), actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const connectHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  return {
    server, port: actualPort, host, rooms, httpUrl: `http://${connectHost}:${actualPort}`, wsUrl: `ws://${connectHost}:${actualPort}/ws`,
    close: () => new Promise((resolve) => {
      for (const r of rooms.values()) if (r.alarmTimer) clearTimeout(r.alarmTimer);
      rooms.clear(); for (const s of allSockets) s.destroy(); allSockets.clear(); server.close(() => resolve());
    }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const relay = await startLocalRelayServer({ port: Number(process.env.PORT || 8787), host: process.env.HOST || '0.0.0.0' });
  console.log(`ChainCraft Live local relay listening on ${relay.httpUrl} (${relay.wsUrl}?room=DEMO26)`);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => relay.close().then(() => process.exit(0)));
}
