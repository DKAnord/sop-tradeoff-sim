/**
 * ChainCraft — Dual-Transport Real-Time Multiplayer Client & Local Tab Bus
 * Connects to the Cloudflare Worker + Durable Object WebSocket relay (or custom LAN relay)
 * with automatic exponential reconnect and zero-config BroadcastChannel multi-tab fallback.
 */

import {
  ROOM_CODE_RE, PLAYER_ID_RE, VALID_SEATS, cleanText,
  normalizeConfig as normalize, createRoomRecord, addPlayer,
  ensureHostAutoSeat, autoSeatJoiner, syncRoleplayReadyFlags, allPlayersReady,
  allSeatsReady, toRoomSnapshot, startRound, updateLobby,
  turnDeadline, recordArenaMonth, recordTeamMetrics, revealSyncMonth,
  revealRoleplayMonth, saveRoleDraft, applyRoleTurnSubmission,
} from './room-protocol.mjs';

// --- Local Multi-Tab Room Engine ---

// Local rooms historically accept arbitrary scenario labels. The LAN relay validates IDs.
const normalizeConfig = (raw, prev) => normalize(raw, prev, false);

export function createLocalRoomEngine(roomCode, hostSecret, initialConfig) {
  const room = createRoomRecord(roomCode, null, initialConfig, normalizeConfig);
  const state = () => [{ payload: { type: 'room_state', room: toRoomSnapshot(room) } }];
  const revealSync = () => [{ payload: revealSyncMonth(room, room.currentMonth, turnDeadline) }];
  const revealRoleplay = (drafts = false) => [{ payload: revealRoleplayMonth(room, room.currentMonth, turnDeadline, drafts) }];
  const checkSeats = () => {
    syncRoleplayReadyFlags(room);
    return allSeatsReady(room) ? revealRoleplay() : state();
  };
  const checkPlayers = () => allPlayersReady(room) ? revealSync() : state();

  return function dispatch(senderId, msg) {
    if (msg.type === 'create_room' || msg.type === 'join_room') {
      const pid = String(msg.playerId || senderId || '').trim();
      if (!PLAYER_ID_RE.test(pid)) return [];
      const p = room.players.find(x => x.playerId === pid);
      if (!p) addPlayer(room, pid, msg.name);
      else {
        p.connected = true;
        if (msg.name) p.name = cleanText(msg.name, 24, p.name);
      }
      if (msg.hostSecret && msg.hostSecret === hostSecret) room.hostPlayerId = pid;
      if (msg.type === 'create_room') ensureHostAutoSeat(room, msg.config || initialConfig);
      else if (!p) autoSeatJoiner(room, pid);
      return state();
    }
    if (msg.type === 'leave_room') {
      const p = room.players.find((x) => x.playerId === senderId);
      if (!p) return [];
      p.connected = false;
      if (room.phase === 'playing' && room.config.matchType === 'roleplay') {
        return checkSeats();
      } else if (room.phase === 'playing' && room.config.paceMode === 'sync') {
        return checkPlayers();
      }
      return state();
    }
    const isHostAuth = Boolean(msg.hostSecret && msg.hostSecret === hostSecret);
    if (['update_config', 'start_game', 'force_reveal', 'rematch', 'toggle_fog'].includes(msg.type)) {
      if (!isHostAuth) return [{ target: senderId, payload: { type: 'error', code: 'forbidden', message: 'Host authorization failed.' } }];
      if (msg.type === 'toggle_fog') { room.config.fogOverride = msg.fogOverride === 'fog' ? 'fog' : msg.fogOverride === 'clear' ? 'clear' : null; return state(); }
      if (msg.type === 'update_config') {
        if (room.phase !== 'lobby') return [{ target: senderId, payload: { type: 'error', code: 'invalid_phase', message: 'Config locked.' } }];
        updateLobby(room, msg.config, normalizeConfig);
        return state();
      }
      if (msg.type === 'start_game' || msg.type === 'rematch') {
        return [{ payload: startRound(room, msg, turnDeadline, normalizeConfig) }];
      }
      if (room.phase === 'playing' && (msg.monthIndex === undefined || Number(msg.monthIndex) === room.currentMonth)) {
        if (room.config.matchType === 'roleplay') return revealRoleplay(true);
        if (room.config.paceMode === 'sync') return revealSync();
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
        return checkSeats();
      }
      return state();
    }
    const p = room.players.find((x) => x.playerId === senderId);
    if (msg.type === 'draft_role') {
      return saveRoleDraft(room, p, msg) ? state() : [];
    }
    if (msg.type === 'submit_role_turn') {
      const { accepted, shouldReveal } = applyRoleTurnSubmission(room, p, msg);
      if (!accepted) return [];
      return shouldReveal ? revealRoleplay() : state();
    }
    if (msg.type === 'team_metrics' || msg.type === 'progress_ping') {
      return recordTeamMetrics(room, p, msg) ? state() : [];
    }
    if (msg.type === 'submit_month') {
      const result = recordArenaMonth(room, p, msg);
      if (!result) return [];
      if (result.sync) return checkPlayers();
      return [
        { payload: { type: 'room_state', room: result.reveal.room } },
        { target: senderId, payload: result.reveal },
      ];
    }
    return [];
  };
}

// --- WebSocket & BroadcastChannel Client ---

export const DEFAULT_RELAY_URL = 'wss://chaincraft-live.dkanord.workers.dev/ws';
export const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const STORAGE_KEY = 'chaincraft_mp_identity_v1';
const DEFAULT_BACKOFF_MS = [600, 1400, 3000];

function randomBytes(len) {
  const buf = new Uint8Array(len);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(buf);
  else for (let i = 0; i < len; i += 1) buf[i] = Math.floor(Math.random() * 256);
  return buf;
}
const randomHex = (byteLen) => Array.from(randomBytes(byteLen), (b) => b.toString(16).padStart(2, '0')).join('');

export const generateRoomCode = () => Array.from(randomBytes(6), (b) => ROOM_CODE_CHARS[b & 31]).join('');
export function normalizeRoomCode(raw) {
  const cleaned = String(raw ?? '').trim().toUpperCase().replace(/[\s-]+/g, '');
  return ROOM_CODE_RE.test(cleaned) ? cleaned : null;
}

const PACK_HASH_RE = /^[A-Za-z0-9_-]+$/;
const sanitizePackHash = (raw, strict = false) => {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  return strict ? (PACK_HASH_RE.test(s) ? s.slice(0, 2400) : null) : (s.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 2400) || null);
};
const withNullPack = (obj) => (Object.defineProperty(obj, 'packHash', { value: null, enumerable: false }), obj);

export function parseMultiplayerUrl(locationHrefOrSearch) {
  const raw = String(locationHrefOrSearch ?? '').trim();
  if (!raw) return withNullPack({ roomCode: null, relayUrl: null });
  try {
    const params = raw.includes('://') || raw.startsWith('/')
      ? new URL(raw, 'http://localhost').searchParams
      : new URLSearchParams((raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : raw).split('#')[0]);
    const rel = String(params.get('relay') ?? '').trim();
    const hashStr = raw.includes('#') ? raw.slice(raw.indexOf('#') + 1) : '';
    const packHash = sanitizePackHash(hashStr.match(/(?:^|&)pack=([^&]*)/)?.[1] ?? '', true);
    const base = { roomCode: normalizeRoomCode(params.get('room')), relayUrl: /^wss?:\/\/\S+$/i.test(rel) ? rel : null };
    return packHash ? { ...base, packHash } : withNullPack(base);
  } catch { return withNullPack({ roomCode: null, relayUrl: null }); }
}

export function buildInviteUrl(baseHref, roomCode, relayOverride = null, packHash = null) {
  const code = normalizeRoomCode(roomCode);
  if (!code) throw new RangeError('Valid 6-character room code required.');
  const url = new URL(String(baseHref || 'http://localhost/'), 'http://localhost/');
  url.search = ''; url.hash = '';
  url.searchParams.set('room', code);
  const rel = typeof relayOverride === 'string' ? relayOverride.trim() : '';
  if (rel && rel !== DEFAULT_RELAY_URL && /^wss?:\/\/\S+$/i.test(rel)) url.searchParams.set('relay', rel);
  const cleanPack = typeof packHash === 'string' ? sanitizePackHash(packHash) : null;
  if (cleanPack) url.hash = `pack=${cleanPack}`;
  return url.toString();
}

const buildWireConfig = (raw) => {
  const norm = normalizeConfig(raw);
  return VALID_SEATS.includes(raw?.initialSeatId) ? { ...norm, initialSeatId: raw.initialSeatId } : norm;
};

export function createMultiplayerClient(options = {}) {
  const baseRelayUrl = String(options.relayUrl || DEFAULT_RELAY_URL).trim();
  const WsCtor = options.WebSocketImpl !== undefined ? options.WebSocketImpl : (globalThis.WebSocket ?? null);
  const BcCtor = options.BroadcastChannelImpl !== undefined ? options.BroadcastChannelImpl : (globalThis.BroadcastChannel ?? null);
  const backoffMs = Array.isArray(options.reconnectDelaysMs) && options.reconnectDelaysMs.length > 0 ? options.reconnectDelaysMs : DEFAULT_BACKOFF_MS;
  const connectTimeoutMs = Number(options.connectTimeoutMs) > 0 ? Number(options.connectTimeoutMs) : 3500;
  const localJoinTimeoutMs = Number(options.localJoinTimeoutMs) > 0 ? Number(options.localJoinTimeoutMs) : 900;

  let safeStorage = null;
  if (options.storage !== undefined) safeStorage = options.storage;
  else { try { safeStorage = typeof localStorage !== 'undefined' ? localStorage : null; } catch { safeStorage = null; } }
  let parsed = null;
  try { parsed = safeStorage ? JSON.parse(safeStorage.getItem(STORAGE_KEY) || 'null') : null; } catch { parsed = null; }
  const identity = {
    playerId: PLAYER_ID_RE.test(parsed?.playerId || '') ? parsed.playerId : `p_${randomHex(6)}`,
    reconnectToken: typeof parsed?.reconnectToken === 'string' && parsed.reconnectToken.length >= 12 ? parsed.reconnectToken : randomHex(12),
    playerName: cleanText(parsed?.playerName, 24, ''),
    hostSecrets: parsed?.hostSecrets && typeof parsed.hostSecrets === 'object' ? { ...parsed.hostSecrets } : {},
  };
  const saveIdentity = () => { try { safeStorage?.setItem(STORAGE_KEY, JSON.stringify(identity)); } catch { /* noop */ } };
  saveIdentity();

  let state = { status: 'idle', transport: null, roomCode: null, isHost: false, playerId: identity.playerId, room: null, error: null };
  let sessionSeq = 0, ws = null, wsOpen = false, bc = null, localDispatch = null, activeRelay = baseRelayUrl;
  let reconnectTimer = null, auxTimer = null, pendingResolve = null, outbox = [];

  const getState = () => ({ ...state });
  const emitState = () => options.onStateChange?.(getState());
  const settlePending = () => { if (pendingResolve) { const fn = pendingResolve; pendingResolve = null; fn(getState()); } };
  const clearTimers = () => {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (auxTimer) { clearTimeout(auxTimer); auxTimer = null; }
  };
  const detachSocket = (sock) => {
    if (sock) { try { sock.onopen = null; sock.onmessage = null; sock.onerror = null; sock.onclose = null; sock.close(); } catch { /* noop */ } }
  };
  function closeTransports(notifyBusLeave = false) {
    sessionSeq += 1; clearTimers(); outbox = []; wsOpen = false; detachSocket(ws); ws = null;
    if (bc) {
      if (notifyBusLeave && !localDispatch) { try { bc.postMessage({ bus: 'cmd', senderId: identity.playerId, cmd: { type: 'leave_room' } }); } catch { /* noop */ } }
      try { bc.onmessage = null; bc.close(); } catch { /* noop */ }
      bc = null;
    }
    localDispatch = null;
  }
  function handleServerMessage(msg) {
    if (!msg || typeof msg !== 'object' || msg.type === 'pong') return;
    if (msg.type === 'error') {
      const errText = String(msg.message || msg.error || 'Multiplayer room error.');
      state = { ...state, error: errText, status: state.room ? state.status : 'error' };
      if (!state.room) closeTransports(false);
      emitState(); options.onError?.(errText, msg); settlePending();
      return;
    }
    if (msg.room && typeof msg.room === 'object') {
      const me = Array.isArray(msg.room.players) ? msg.room.players.find((p) => p.playerId === identity.playerId) : null;
      const isHost = Boolean(msg.room.hostPlayerId === identity.playerId || me?.isHost);
      state = { ...state, status: 'connected', room: msg.room, roomCode: msg.room.roomCode || state.roomCode, isHost, error: null };
      emitState();
      if (msg.type === 'game_started') options.onGameStarted?.(msg.room, msg);
      else if (msg.type === 'month_revealed') options.onMonthRevealed?.({ monthIndex: msg.monthIndex, roundStandings: msg.roundStandings || [], room: msg.room });
      else if (msg.type === 'role_month_revealed') {
        options.onRoleMonthRevealed?.({ monthIndex: msg.monthIndex, seatSubmissions: msg.seatSubmissions || {}, fogWasActive: Boolean(msg.fogWasActive), room: msg.room });
      } else if (msg.type === 'rematch_started') options.onRematchStarted?.(msg.room, msg);
      settlePending();
    }
  }
  function startBroadcastFallback(seq, mode, code, initialMsg) {
    if (seq !== sessionSeq || !BcCtor) return;
    clearTimers();
    state = { ...state, status: 'connecting', transport: 'local-tabs', error: null }; emitState();
    const channel = new BcCtor(`chaincraft-mp-${code}`);
    channel.unref?.(); bc = channel;
    const fanout = (events) => {
      for (const { target, payload } of events) {
        if (!target || target === identity.playerId) handleServerMessage(payload);
        try { channel.postMessage({ bus: 'event', target: target || null, event: payload }); } catch { /* noop */ }
      }
    };
    if (mode === 'host') {
      localDispatch = createLocalRoomEngine(code, initialMsg.hostSecret, initialMsg.config);
      channel.onmessage = (ev) => { if (seq === sessionSeq && localDispatch && ev?.data?.bus === 'cmd' && ev.data.cmd) fanout(localDispatch(ev.data.senderId, ev.data.cmd)); };
      fanout(localDispatch(identity.playerId, initialMsg));
    } else {
      channel.onmessage = (ev) => {
        const d = ev?.data;
        if (seq !== sessionSeq || d?.bus !== 'event' || !d.event || (d.target && d.target !== identity.playerId)) return;
        if (!state.room && d.event.type === 'room_state' && !d.event.room?.players?.some((p) => p.playerId === identity.playerId)) {
          channel.postMessage({ bus: 'cmd', senderId: identity.playerId, cmd: initialMsg }); return;
        }
        clearTimers(); handleServerMessage(d.event);
      };
      channel.postMessage({ bus: 'cmd', senderId: identity.playerId, cmd: initialMsg });
      auxTimer = setTimeout(() => {
        if (seq === sessionSeq && !state.room) handleServerMessage({ type: 'error', code: 'room_not_found', message: 'Room not found on live relay or open tabs.' });
      }, localJoinTimeoutMs);
      auxTimer.unref?.();
    }
  }
  function openWebSocketSession(seq, mode, code, initialMsg, attempt = 0, hadConnected = false) {
    if (seq !== sessionSeq) return;
    const canFallback = Boolean(!hadConnected && attempt === 0 && BcCtor && activeRelay === DEFAULT_RELAY_URL);
    const wsUrl = new URL(activeRelay); wsUrl.searchParams.set('room', code);
    let opened = false, socket;
    try { socket = new WsCtor(wsUrl.toString()); } catch {
      if (canFallback) startBroadcastFallback(seq, mode, code, initialMsg);
      else handleServerMessage({ type: 'error', message: 'Unable to open WebSocket connection.' });
      return;
    }
    ws = socket; wsOpen = false;
    auxTimer = setTimeout(() => { if (seq === sessionSeq && !opened) detachSocket(socket); }, connectTimeoutMs);
    auxTimer.unref?.();
    socket.onopen = () => {
      if (seq !== sessionSeq || ws !== socket) return;
      opened = true; wsOpen = true; clearTimers();
      const hs = hadConnected
        ? { type: 'join_room', roomCode: code, playerId: identity.playerId, reconnectToken: identity.reconnectToken, ...(identity.hostSecrets[code] ? { hostSecret: identity.hostSecrets[code] } : {}), name: identity.playerName || 'Planner' }
        : initialMsg;
      socket.send(JSON.stringify(hs));
      while (outbox.length > 0) socket.send(JSON.stringify(outbox.shift()));
    };
    socket.onmessage = (ev) => {
      if (seq !== sessionSeq || ws !== socket) return;
      try { handleServerMessage(JSON.parse(typeof ev?.data === 'string' ? ev.data : String(ev?.data ?? ''))); } catch { /* noop */ }
    };
    const onDisconnectOrFail = () => {
      if (seq !== sessionSeq || ws !== socket) return;
      ws = null; wsOpen = false; clearTimers(); detachSocket(socket);
      if (!opened && !hadConnected) {
        if (canFallback) startBroadcastFallback(seq, mode, code, initialMsg);
        else handleServerMessage({ type: 'error', message: 'Could not reach multiplayer relay server.' });
        return;
      }
      if (attempt >= backoffMs.length) {
        state = { ...state, status: 'error', error: 'Connection to live room lost.' };
        emitState(); options.onError?.(state.error); settlePending(); return;
      }
      state = { ...state, status: 'reconnecting' }; emitState();
      reconnectTimer = setTimeout(() => openWebSocketSession(seq, 'join', code, initialMsg, attempt + 1, true), backoffMs[attempt]);
      reconnectTimer.unref?.();
    };
    socket.onerror = () => { if (!opened) onDisconnectOrFail(); };
    socket.onclose = onDisconnectOrFail;
  }
  function sendCommand(payload) {
    if (state.transport === 'local-tabs' && bc) {
      if (localDispatch) {
        for (const { target, payload: evt } of localDispatch(identity.playerId, payload)) {
          if (!target || target === identity.playerId) handleServerMessage(evt);
          bc.postMessage({ bus: 'event', target: target || null, event: evt });
        }
      } else bc.postMessage({ bus: 'cmd', senderId: identity.playerId, cmd: payload });
      return true;
    }
    if (ws && (wsOpen || ws.readyState === 1)) { ws.send(JSON.stringify(payload)); return true; }
    if (state.status === 'connecting' || state.status === 'reconnecting') { outbox.push(payload); return true; }
    return false;
  }
  function connectRoom(mode, { roomCode, name, config, relayOverride } = {}) {
    closeTransports(true); settlePending();
    if (name !== undefined && cleanText(name, 24, '')) { identity.playerName = cleanText(name, 24, ''); saveIdentity(); }
    const code = mode === 'host' ? (normalizeRoomCode(roomCode) || generateRoomCode()) : normalizeRoomCode(roomCode);
    if (!code) {
      state = { ...state, status: 'error', transport: null, roomCode: null, room: null, error: 'Enter a valid 6-character room code.' };
      emitState(); options.onError?.(state.error); return Promise.resolve(getState());
    }
    if (mode === 'host' && !identity.hostSecrets[code]) {
      const keys = Object.keys(identity.hostSecrets);
      if (keys.length >= 24) delete identity.hostSecrets[keys[0]];
      identity.hostSecrets[code] = randomHex(12); saveIdentity();
    }
    const hostSecret = identity.hostSecrets[code] || undefined;
    activeRelay = String(relayOverride || baseRelayUrl || DEFAULT_RELAY_URL).trim();
    const transport = WsCtor ? (activeRelay === DEFAULT_RELAY_URL ? 'cloud' : 'custom') : (BcCtor ? 'local-tabs' : null);
    const seq = ++sessionSeq;
    state = { status: 'connecting', transport, roomCode: code, isHost: Boolean(mode === 'host' || hostSecret), playerId: identity.playerId, room: null, error: null };
    emitState();
    const effectiveName = identity.playerName || cleanText(name, 24, 'Planner');
    const initialMsg = mode === 'host'
      ? { type: 'create_room', roomCode: code, playerId: identity.playerId, reconnectToken: identity.reconnectToken, hostSecret, name: effectiveName, config: buildWireConfig(config) }
      : { type: 'join_room', roomCode: code, playerId: identity.playerId, reconnectToken: identity.reconnectToken, ...(hostSecret ? { hostSecret } : {}), name: effectiveName };
    const promise = new Promise((resolve) => { pendingResolve = resolve; });
    if (WsCtor) openWebSocketSession(seq, mode, code, initialMsg, 0, false);
    else if (BcCtor) startBroadcastFallback(seq, mode, code, initialMsg);
    else handleServerMessage({ type: 'error', message: 'No multiplayer transport available.' });
    return promise;
  }
  const withHostSecret = (obj) => ({ ...obj, hostSecret: identity.hostSecrets[state.roomCode] || '' });
  return {
    getIdentity: () => ({ playerId: identity.playerId, playerName: identity.playerName }),
    setPlayerName: (name) => { identity.playerName = cleanText(name, 24, ''); saveIdentity(); return identity.playerName; },
    getState,
    getInviteUrl: (baseHref) => (state.roomCode ? buildInviteUrl(baseHref, state.roomCode, activeRelay) : null),
    hostRoom: (opts = {}) => connectRoom('host', opts),
    joinRoom: (opts = {}) => connectRoom('join', opts),
    updateConfig: (config) => sendCommand(withHostSecret({ type: 'update_config', config })),
    startGame: (config) => sendCommand(withHostSecret({ type: 'start_game', ...(config ? { config } : {}) })),
    submitMonth: (monthIndex, summary) => sendCommand({ type: 'submit_month', monthIndex, summary }),
    forceReveal: (monthIndex) => sendCommand(withHostSecret({ type: 'force_reveal', ...(monthIndex !== undefined ? { monthIndex } : {}) })),
    rematch: (opts = {}) => sendCommand(withHostSecret({ type: 'rematch', ...opts })),
    claimSeat: (seatId, action = 'claim', targetPlayerId = null) => {
      const hs = identity.hostSecrets[state.roomCode];
      return sendCommand({
        type: 'claim_seat', seatId, action: action === 'release' ? 'release' : 'claim',
        ...(targetPlayerId ? { targetPlayerId } : {}), ...(hs ? { hostSecret: hs } : {}),
      });
    },
    toggleFog: (fogOverride = null) => sendCommand(withHostSecret({
      type: 'toggle_fog', fogOverride: fogOverride === 'fog' || fogOverride === 'clear' ? fogOverride : null,
    })),
    sendRoleDraft: (monthIndex, seatId, decision) => sendCommand({ type: 'draft_role', monthIndex, seatId, decision: decision || {} }),
    submitRoleTurn: (monthIndex, seatDecisions = {}, teamSummary = null) => sendCommand({
      type: 'submit_role_turn', monthIndex, seatDecisions: seatDecisions || {}, ...(teamSummary ? { summary: teamSummary } : {}),
    }),
    sendTeamMetrics: (monthIndex, summary = {}) => sendCommand({ type: 'team_metrics', monthIndex, summary }),
    leaveRoom() {
      closeTransports(true);
      state = { status: 'idle', transport: null, roomCode: null, isHost: false, playerId: identity.playerId, room: null, error: null };
      emitState(); settlePending();
    },
  };
}
