#!/usr/bin/env node
/**
 * ChainCraft Live — Zero-Dependency Pure Node 22 RFC-6455 Multiplayer Relay
 * Mirrors the Cloudflare Worker + SQLite Durable Object wire protocol 1:1.
 */
import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  ROOM_CODE_RE, PLAYER_ID_RE, VALID_SEATS, MAX_PLAYERS, cleanText, emptySeats, normalizeConfig, normalizeSummary, normalizeTeamSummary, sanitizeSeatDecision, resetPlayerMetrics,
  createRoomRecord, ensureHostAutoSeat, autoSeatJoiner, syncRoleplayReadyFlags, getActiveHumanSeats, toRoomSnapshot, buildStandings, applySubmission, revealSyncMonth, revealRoleplayMonth, applySeatClaim, applyRoleTurnSubmission,
} from './room-protocol.mjs';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MSG_BYTES = 8192, MAX_FRAME_BYTES = 65536, RATE_LIMIT_COUNT = 30, RATE_LIMIT_WINDOW_MS = 5000;
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
const sha256Hex = (val) => crypto.createHash('sha256').update(String(val)).digest('hex');

function writeWsFrame(socket, opcode, payload) {
  if (socket.destroyed || !socket.writable) return;
  const len = payload.length;
  let head = len < 126 ? Buffer.from([0x80 | opcode, len]) : null;
  if (!head && len < 65536) { head = Buffer.allocUnsafe(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(len, 2); }
  else if (!head) { head = Buffer.allocUnsafe(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  socket.write(Buffer.concat([head, payload]));
}
const sendJson = (conn, payload) => { if (conn.open) writeWsFrame(conn.socket, 0x1, Buffer.from(JSON.stringify(payload), 'utf8')); };
const sendErr = (conn, code, message) => sendJson(conn, { type: 'error', code, message });
function closeWs(conn, code = 1000, reason = '') {
  if (!conn.open) return;
  conn.open = false;
  const rBuf = Buffer.from(String(reason).slice(0, 80), 'utf8'), buf = Buffer.allocUnsafe(2 + rBuf.length);
  buf.writeUInt16BE(code, 0); rBuf.copy(buf, 2); writeWsFrame(conn.socket, 0x8, buf); conn.socket.end();
}

export async function startLocalRelayServer({ port = 0, host = '127.0.0.1', ttlMs = 4 * 3600_000, timerScaleMs = 1000 } = {}) {
  const rooms = new Map(), connsByRoom = new Map(), allSockets = new Set();
  const getConns = (code) => { if (!connsByRoom.has(code)) connsByRoom.set(code, new Set()); return connsByRoom.get(code); };
  const broadcast = (code, msg) => { for (const c of getConns(code)) sendJson(c, msg); };
  const computeDeadline = (cfg) => ((cfg.paceMode === 'sync' || cfg.matchType === 'roleplay') && cfg.timerSec > 0 ? Date.now() + cfg.timerSec * timerScaleMs : null);
  const broadcastState = (room, bumpTtl = true) => { scheduleRoomAlarm(room, bumpTtl); broadcast(room.roomCode, { type: 'room_state', room: toRoomSnapshot(room) }); };
  const emitReveal = (room, evt) => { if (evt) { scheduleRoomAlarm(room); broadcast(room.roomCode, evt); } };

  function syncConnectedFlags(room) {
    const active = new Set();
    for (const c of getConns(room.roomCode)) if (c.open && c.playerId) active.add(c.playerId);
    for (const p of room.players) p.connected = active.has(p.playerId);
  }
  function scheduleRoomAlarm(room, bumpTtl = true) {
    if (room.alarmTimer) clearTimeout(room.alarmTimer);
    if (bumpTtl || !room.expiresAtMs) room.expiresAtMs = Date.now() + ttlMs;
    const targetMs = room.turnDeadlineMs ? Math.min(room.turnDeadlineMs, room.expiresAtMs) : room.expiresAtMs;
    room.alarmTimer = setTimeout(() => {
      const now = Date.now();
      if (now >= room.expiresAtMs - 2) {
        for (const c of getConns(room.roomCode)) closeWs(c, 1000, 'Room expired');
        connsByRoom.delete(room.roomCode); rooms.delete(room.roomCode);
      } else if (room.phase === 'playing' && room.turnDeadlineMs && now >= room.turnDeadlineMs - 10) {
        if (room.config.matchType === 'roleplay') emitReveal(room, revealRoleplayMonth(room, room.currentMonth, computeDeadline, true));
        else if (room.config.paceMode === 'sync') emitReveal(room, revealSyncMonth(room, room.currentMonth, computeDeadline));
        else scheduleRoomAlarm(room, false);
      } else scheduleRoomAlarm(room, false);
    }, Math.max(2, targetMs - Date.now()));
    room.alarmTimer.unref?.();
  }
  function checkSyncReady(room) {
    const connected = room.phase === 'playing' && room.config.paceMode === 'sync' && room.config.matchType !== 'roleplay' ? room.players.filter((p) => p.connected) : [];
    return connected.length >= 1 && connected.every((p) => p.readyForCurrentMonth) ? (emitReveal(room, revealSyncMonth(room, room.currentMonth, computeDeadline)), true) : false;
  }
  function checkRoleplayReady(room) {
    if (room.phase !== 'playing' || room.config.matchType !== 'roleplay') return false;
    const active = getActiveHumanSeats(room), subs = room.roleSubmissions[room.currentMonth] || {};
    return active.length >= 1 && active.every((s) => Boolean(subs[s])) ? (emitReveal(room, revealRoleplayMonth(room, room.currentMonth, computeDeadline, false)), true) : false;
  }
  function upsertPlayer(conn, room, msg) {
    const playerId = String(msg.playerId ?? '').trim(), reconnectToken = String(msg.reconnectToken ?? '');
    if (!PLAYER_ID_RE.test(playerId) || reconnectToken.length < 6 || reconnectToken.length > 128) { sendErr(conn, 'invalid_identity', 'Valid playerId and reconnectToken required.'); return null; }
    const tokenHash = sha256Hex(reconnectToken);
    let player = room.players.find((p) => p.playerId === playerId);
    if (player) {
      if (player.reconnectTokenHash !== tokenHash) { sendErr(conn, 'unauthorized_reconnect', 'Invalid reconnect token.'); return null; }
      if (msg.name !== undefined) player.name = cleanText(msg.name, 24, player.name);
    } else {
      if (room.players.length >= MAX_PLAYERS) { sendErr(conn, 'room_full', 'Room is full.'); return null; }
      const joinOrder = room.nextJoinOrder++;
      player = resetPlayerMetrics({ playerId, reconnectTokenHash: tokenHash, name: cleanText(msg.name, 24, 'Planner'), colorIdx: joinOrder % 8, joinOrder, connected: true }, room.phase === 'playing' && room.config.paceMode === 'sync' ? room.currentMonth : 0);
      room.players.push(player);
    }
    if (typeof msg.hostSecret === 'string' && msg.hostSecret && sha256Hex(msg.hostSecret) === room.hostTokenHash) room.hostPlayerId = playerId;
    conn.playerId = playerId;
    const roomConns = getConns(room.roomCode);
    for (const prev of roomConns) {
      if (prev !== conn && prev.open && prev.playerId === playerId) {
        roomConns.delete(prev);
        closeWs(prev, 1000, 'Superseded by reconnect');
      }
    }
    syncConnectedFlags(room);
    return player;
  }
  function handleMessage(conn, rawBuf) {
    if (rawBuf.length > MAX_MSG_BYTES) { sendErr(conn, 'message_too_large', 'Message exceeds 8192 bytes.'); return; }
    const now = Date.now();
    conn.msgTimestamps = conn.msgTimestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
    if (conn.msgTimestamps.length >= RATE_LIMIT_COUNT) { sendErr(conn, 'rate_limited', 'Rate limit exceeded.'); return; }
    conn.msgTimestamps.push(now);
    let msg;
    try { msg = JSON.parse(rawBuf.toString('utf8')); } catch { sendErr(conn, 'invalid_json', 'Malformed JSON.'); return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ping') { sendJson(conn, { type: 'pong', ts: Number.isFinite(Number(msg.ts)) ? Number(msg.ts) : now }); return; }
    if (msg.roomCode !== undefined && String(msg.roomCode).trim().toUpperCase() !== conn.roomCode) { sendErr(conn, 'room_mismatch', 'Room code mismatch.'); return; }
    let room = rooms.get(conn.roomCode);
    if (msg.type === 'create_room') {
      const hs = String(msg.hostSecret ?? '');
      if (hs.length < 6 || hs.length > 128) { sendErr(conn, 'invalid_host_secret', 'Valid hostSecret required.'); return; }
      if (!room) { room = createRoomRecord(conn.roomCode, sha256Hex(hs), msg.config); rooms.set(conn.roomCode, room); }
      else if (sha256Hex(hs) !== room.hostTokenHash) { sendErr(conn, 'room_exists', 'Room already exists with another host.'); return; }
      else if (room.phase === 'lobby' && msg.config) room.config = normalizeConfig(msg.config, room.config);
      if (upsertPlayer(conn, room, msg)) { ensureHostAutoSeat(room, msg.config); broadcastState(room); }
      return;
    }
    if (!room) { sendErr(conn, 'room_not_found', 'Room not found.'); return; }
    if (msg.type === 'join_room') {
      const isNew = !room.players.some((p) => p.playerId === String(msg.playerId ?? '').trim());
      if (upsertPlayer(conn, room, msg)) { if (isNew) autoSeatJoiner(room, conn.playerId); broadcastState(room); }
      return;
    }
    const isHostAuth = typeof msg.hostSecret === 'string' && msg.hostSecret.length > 0 && sha256Hex(msg.hostSecret) === room.hostTokenHash;
    if (['update_config', 'start_game', 'force_reveal', 'rematch', 'toggle_fog'].includes(msg.type)) {
      if (!isHostAuth) { sendErr(conn, 'forbidden', 'Host authorization failed.'); return; }
      if (msg.type === 'toggle_fog') {
        room.config.fogOverride = msg.fogOverride === 'fog' ? 'fog' : msg.fogOverride === 'clear' ? 'clear' : null;
        broadcastState(room);
      } else if (msg.type === 'update_config') {
        if (room.phase !== 'lobby') { sendErr(conn, 'invalid_phase', 'Config locked.'); return; }
        const prevType = room.config.matchType;
        room.config = normalizeConfig(msg.config, room.config);
        if (room.config.matchType === 'arena' && prevType === 'roleplay') room.seats = emptySeats();
        ensureHostAutoSeat(room, msg.config); broadcastState(room);
      } else if (msg.type === 'start_game' || msg.type === 'rematch') {
        const rawCfg = msg.type === 'start_game' ? (msg.config || {}) : (msg.config ? { ...msg, ...msg.config } : msg);
        room.config = normalizeConfig(rawCfg, room.config);
        if (msg.type === 'rematch' && rawCfg.fogOverride === undefined) room.config.fogOverride = null;
        ensureHostAutoSeat(room, rawCfg);
        Object.assign(room, { phase: 'playing', currentMonth: 0, lastReveal: null, lastRoleReveal: null, roleDrafts: {}, roleSubmissions: {}, teamSummary: null, turnDeadlineMs: computeDeadline(room.config) });
        for (const p of room.players) resetPlayerMetrics(p, 0);
        scheduleRoomAlarm(room); broadcast(conn.roomCode, { type: msg.type === 'start_game' ? 'game_started' : 'rematch_started', room: toRoomSnapshot(room) });
      } else if (room.phase === 'playing' && (msg.monthIndex === undefined || Number(msg.monthIndex) === room.currentMonth)) {
        if (room.config.matchType === 'roleplay') emitReveal(room, revealRoleplayMonth(room, room.currentMonth, computeDeadline, true));
        else if (room.config.paceMode === 'sync') emitReveal(room, revealSyncMonth(room, room.currentMonth, computeDeadline));
      }
      return;
    }
    if (msg.type === 'claim_seat') {
      const res = applySeatClaim(room, conn.playerId, msg, isHostAuth);
      if (res.error) sendErr(conn, res.error[0], res.error[1]);
      else if (!checkRoleplayReady(room)) broadcastState(room);
      return;
    }
    const player = conn.playerId ? room.players.find((p) => p.playerId === conn.playerId) : null;
    if (msg.type === 'draft_role') {
      const seatId = String(msg.seatId ?? ''), mIdx = Math.trunc(Number(msg.monthIndex));
      if (!player || room.phase !== 'playing' || room.config.matchType !== 'roleplay' || !VALID_SEATS.includes(seatId) || room.seats[seatId] !== conn.playerId || mIdx !== room.currentMonth || room.roleSubmissions[mIdx]?.[seatId]) return;
      room.roleDrafts[seatId] = { ...sanitizeSeatDecision(msg.decision), playerId: player.playerId, playerName: player.name };
      broadcastState(room); return;
    }
    if (msg.type === 'submit_role_turn') {
      const { accepted, shouldReveal } = applyRoleTurnSubmission(room, player, msg);
      if (accepted) { if (shouldReveal) emitReveal(room, revealRoleplayMonth(room, room.currentMonth, computeDeadline, false)); else broadcastState(room); }
      return;
    }
    if (msg.type === 'team_metrics' || msg.type === 'progress_ping') {
      const mIdx = Math.trunc(Number(msg.monthIndex));
      if (!player || (room.phase !== 'playing' && room.phase !== 'finished') || !Number.isInteger(mIdx) || mIdx < 0 || mIdx > 12 || (room.teamSummary && mIdx < room.teamSummary.monthIndex)) return;
      const next = normalizeTeamSummary(msg.summary || {}, mIdx), prev = room.teamSummary;
      room.teamSummary = next;
      if (!prev || prev.monthIndex !== next.monthIndex || prev.cumEbtEur !== next.cumEbtEur || prev.balancedScore !== next.balancedScore || prev.lastCollisionTitle !== next.lastCollisionTitle) broadcastState(room);
      return;
    }
    if (msg.type === 'submit_month') {
      const mIdx = Math.trunc(Number(msg.monthIndex));
      if (!player || room.phase !== 'playing' || room.config.matchType === 'roleplay' || !Number.isInteger(mIdx) || mIdx < 0 || mIdx > 11) return;
      const summary = normalizeSummary(msg.summary);
      if (room.config.paceMode === 'sync') {
        if (mIdx !== room.currentMonth || player.readyForCurrentMonth) return;
        player.submissions[mIdx] = summary; player.readyForCurrentMonth = true;
        if (!checkSyncReady(room)) broadcastState(room);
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
    if (room.config.matchType === 'roleplay') { syncRoleplayReadyFlags(room); if (checkRoleplayReady(room)) return; }
    else if (checkSyncReady(room)) return;
    if (room.phase === 'playing' && room.config.paceMode === 'race') {
      const connected = room.players.filter((p) => p.connected);
      if (connected.length >= 1 && connected.every((p) => p.finished)) room.phase = 'finished';
    }
    broadcastState(room, false);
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
        if (opcode === 0x8) { const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1000; closeWs(conn, code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code) ? code : 1000); onDisconnect(conn); return; }
        if (opcode === 0x9) { if (payload.length <= 125) writeWsFrame(socket, 0xA, payload); }
        else if (opcode <= 0x2) {
          if ((fragLen += payload.length) > MAX_FRAME_BYTES) { closeWs(conn, 1009, 'Message too large'); socket.destroy(); return; }
          frags.push(payload);
          if (fin) { const full = Buffer.concat(frags); frags = []; fragLen = 0; handleMessage(conn, full); }
        }
      }
    };
    socket.on('data', (chunk) => { buf = buf.length ? Buffer.concat([buf, chunk]) : chunk; drain(); });
    for (const ev of ['close', 'error']) socket.on(ev, () => { allSockets.delete(socket); if (conn.open) onDisconnect(conn); });
    if (buf.length) drain();
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  const addr = server.address(), actualPort = typeof addr === 'object' && addr ? addr.port : port, connectHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  return {
    server, port: actualPort, host, rooms, httpUrl: `http://${connectHost}:${actualPort}`, wsUrl: `ws://${connectHost}:${actualPort}/ws`,
    close: () => new Promise((resolve) => { for (const r of rooms.values()) if (r.alarmTimer) clearTimeout(r.alarmTimer); rooms.clear(); for (const s of allSockets) s.destroy(); allSockets.clear(); server.close(() => resolve()); }),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const relay = await startLocalRelayServer({ port: Number(process.env.PORT || 8787), host: process.env.HOST || '0.0.0.0' });
  console.log(`ChainCraft Live local relay listening on ${relay.httpUrl} (${relay.wsUrl}?room=DEMO26)`);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => relay.close().then(() => process.exit(0)));
}
