/**
 * ChainCraft — Dual-Transport Real-Time Multiplayer Client
 * Connects to the Cloudflare Worker + Durable Object WebSocket relay (or custom LAN relay)
 * with automatic exponential reconnect and zero-config BroadcastChannel multi-tab fallback.
 */

export const DEFAULT_RELAY_URL = 'wss://chaincraft-live.dkanord.workers.dev/ws';
export const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const STORAGE_KEY = 'chaincraft_mp_identity_v1';
const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
const PLAYER_ID_RE = /^[a-zA-Z0-9_-]{6,40}$/;
const VALID_TIMERS = new Set([0, 60, 90, 120]);
const DEFAULT_BACKOFF_MS = [600, 1400, 3000];

function randomBytes(len) {
  const buf = new Uint8Array(len);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(buf);
  else for (let i = 0; i < len; i += 1) buf[i] = Math.floor(Math.random() * 256);
  return buf;
}
const randomHex = (byteLen) => Array.from(randomBytes(byteLen), (b) => b.toString(16).padStart(2, '0')).join('');
const cleanText = (raw, maxLen = 24, fb = '') => String(raw ?? '').replace(/[\u0000-\u001F\u007F-\u009F]/g, '').trim().slice(0, maxLen) || fb;
const clampNum = (val, fb = 0, min = -1e12, max = 1e12) => (Number.isFinite(Number(val)) ? Math.min(max, Math.max(min, Number(val))) : fb);

export const generateRoomCode = () => Array.from(randomBytes(6), (b) => ROOM_CODE_CHARS[b & 31]).join('');
export function normalizeRoomCode(raw) {
  const cleaned = String(raw ?? '').trim().toUpperCase().replace(/[\s-]+/g, '');
  return ROOM_CODE_RE.test(cleaned) ? cleaned : null;
}

export function parseMultiplayerUrl(locationHrefOrSearch) {
  const raw = String(locationHrefOrSearch ?? '').trim();
  if (!raw) return { roomCode: null, relayUrl: null };
  try {
    const params = raw.includes('://') || raw.startsWith('/') ? new URL(raw, 'http://localhost').searchParams : new URLSearchParams((raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : raw).split('#')[0]);
    const rel = String(params.get('relay') ?? '').trim();
    return { roomCode: normalizeRoomCode(params.get('room')), relayUrl: /^wss?:\/\/\S+$/i.test(rel) ? rel : null };
  } catch { return { roomCode: null, relayUrl: null }; }
}

export function buildInviteUrl(baseHref, roomCode, relayOverride = null) {
  const code = normalizeRoomCode(roomCode);
  if (!code) throw new RangeError('Valid 6-character room code required.');
  const url = new URL(String(baseHref || 'http://localhost/'), 'http://localhost/');
  url.search = ''; url.hash = '';
  url.searchParams.set('room', code);
  const rel = typeof relayOverride === 'string' ? relayOverride.trim() : '';
  if (rel && rel !== DEFAULT_RELAY_URL && /^wss?:\/\/\S+$/i.test(rel)) url.searchParams.set('relay', rel);
  return url.toString();
}

const normalizeConfig = (raw = {}, prev = {}) => ({
  scenarioId: cleanText(raw?.scenarioId, 40, prev.scenarioId || 'balanced_year'),
  seed: Math.trunc(clampNum(raw?.seed, prev.seed ?? 2026, 1, 2147483647)),
  paceMode: raw?.paceMode === 'race' ? 'race' : raw?.paceMode === 'sync' ? 'sync' : (prev.paceMode || 'sync'),
  depthRule: raw?.depthRule === 'simple' ? 'simple' : raw?.depthRule === 'any' ? 'any' : (prev.depthRule || 'any'),
  timerSec: VALID_TIMERS.has(Number(raw?.timerSec)) ? Number(raw.timerSec) : (prev.timerSec ?? 0),
});

function createLocalRoomEngine(roomCode, hostSecret, initialConfig) {
  const room = { roomCode, hostSecret, hostPlayerId: '', phase: 'lobby', currentMonth: 0, turnDeadlineMs: null, config: normalizeConfig(initialConfig), lastReveal: null, players: [], nextJoinOrder: 0 };
  const resetPlayer = (p, mIdx = 0) => Object.assign(p, {
    monthIndex: mIdx, readyForCurrentMonth: false, finished: false, cumEbtEur: 0, lastMonthEbtEur: 0,
    serviceLevelPct: 0, peakWcEur: 0, co2Tonnes: 0, trust: 0, balancedScore: 0, rank: '', archetype: '', topPositive: '', topNegative: '', submissions: {},
  });
  const snapshot = () => {
    const ordered = [...room.players].sort((a, b) => (room.phase === 'lobby' ? a.joinOrder - b.joinOrder : (b.balancedScore - a.balancedScore) || (b.cumEbtEur - a.cumEbtEur) || (a.joinOrder - b.joinOrder)));
    return {
      roomCode: room.roomCode, phase: room.phase, currentMonth: room.currentMonth, turnDeadlineMs: room.turnDeadlineMs,
      hostPlayerId: room.hostPlayerId, config: { ...room.config }, lastReveal: room.lastReveal,
      players: ordered.map(({ joinOrder, submissions, ...pub }) => ({ ...pub, isHost: pub.playerId === room.hostPlayerId })),
    };
  };
  const applySub = (p, mIdx, sub) => {
    if (sub) {
      Object.assign(p, {
        lastMonthEbtEur: sub.monthEbtEur, cumEbtEur: sub.cumEbtEur, serviceLevelPct: sub.serviceLevelPct, peakWcEur: sub.peakWcEur,
        co2Tonnes: sub.co2Tonnes, trust: sub.trust, balancedScore: sub.balancedScore, topPositive: sub.topPositive, topNegative: sub.topNegative,
        rank: sub.rank || p.rank, archetype: sub.archetype || p.archetype,
      });
    }
    Object.assign(p, { monthIndex: Math.max(p.monthIndex, mIdx + 1), readyForCurrentMonth: false, finished: Boolean((sub && sub.finished) || Math.max(p.monthIndex, mIdx + 1) >= 12) });
  };
  const standings = (mIdx, includeSkipped) => room.players
    .filter((p) => includeSkipped || p.submissions[mIdx])
    .map((p) => {
      const s = p.submissions[mIdx] || null;
      return {
        playerId: p.playerId, name: p.name, colorIdx: p.colorIdx, isHost: p.playerId === room.hostPlayerId, monthIndex: mIdx, skipped: !s,
        monthEbtEur: s ? s.monthEbtEur : 0, lastMonthEbtEur: s ? s.monthEbtEur : 0, cumEbtEur: p.cumEbtEur, serviceLevelPct: p.serviceLevelPct,
        peakWcEur: p.peakWcEur, co2Tonnes: p.co2Tonnes, trust: p.trust, balancedScore: p.balancedScore,
        status: s ? s.status : 'skipped', topPositive: s ? s.topPositive : '', topNegative: s ? s.topNegative : '', rank: p.rank, archetype: p.archetype,
      };
    })
    .sort((a, b) => (a.skipped !== b.skipped ? (a.skipped ? 1 : -1) : (b.monthEbtEur - a.monthEbtEur) || (b.balancedScore - a.balancedScore)))
    .map((e, i) => ({ ...e, roundRank: i + 1 }));
  const revealSync = (mIdx) => {
    for (const p of room.players) applySub(p, mIdx, p.submissions[mIdx] || null);
    const roundStandings = standings(mIdx, true);
    const nextMonth = mIdx + 1;
    const phase = nextMonth >= 12 ? 'finished' : 'playing';
    Object.assign(room, { currentMonth: nextMonth, phase, turnDeadlineMs: phase === 'playing' && room.config.timerSec > 0 ? Date.now() + room.config.timerSec * 1000 : null, lastReveal: { monthIndex: mIdx, roundStandings } });
    return [{ payload: { type: 'month_revealed', monthIndex: mIdx, roundStandings, room: snapshot() } }];
  };
  return function dispatch(senderId, msg) {
    if (msg.type === 'create_room' || msg.type === 'join_room') {
      const pid = String(msg.playerId || senderId || '').trim();
      if (!PLAYER_ID_RE.test(pid)) return [];
      let p = room.players.find((x) => x.playerId === pid);
      if (!p) {
        const joinOrder = room.nextJoinOrder++;
        room.players.push(resetPlayer({ playerId: pid, name: cleanText(msg.name, 24, 'Planner'), colorIdx: joinOrder % 8, joinOrder, connected: true }, room.phase === 'playing' && room.config.paceMode === 'sync' ? room.currentMonth : 0));
      } else { p.connected = true; if (msg.name) p.name = cleanText(msg.name, 24, p.name); }
      if (msg.hostSecret === room.hostSecret) room.hostPlayerId = pid;
      return [{ payload: { type: 'room_state', room: snapshot() } }];
    }
    if (msg.type === 'leave_room') {
      const p = room.players.find((x) => x.playerId === senderId);
      if (!p) return [];
      p.connected = false;
      const conn = room.players.filter((x) => x.connected);
      return room.phase === 'playing' && room.config.paceMode === 'sync' && conn.length >= 1 && conn.every((x) => x.readyForCurrentMonth) ? revealSync(room.currentMonth) : [{ payload: { type: 'room_state', room: snapshot() } }];
    }
    if (['update_config', 'start_game', 'force_reveal', 'rematch'].includes(msg.type)) {
      if (msg.hostSecret !== room.hostSecret) return [{ target: senderId, payload: { type: 'error', code: 'forbidden', message: 'Host authorization failed.' } }];
      if (msg.type === 'update_config' && room.phase === 'lobby') { room.config = normalizeConfig(msg.config, room.config); return [{ payload: { type: 'room_state', room: snapshot() } }]; }
      if (msg.type === 'start_game' || msg.type === 'rematch') {
        room.config = normalizeConfig(msg.type === 'start_game' ? (msg.config || {}) : msg, room.config);
        Object.assign(room, { phase: 'playing', currentMonth: 0, lastReveal: null, turnDeadlineMs: room.config.paceMode === 'sync' && room.config.timerSec > 0 ? Date.now() + room.config.timerSec * 1000 : null });
        for (const p of room.players) resetPlayer(p, 0);
        return [{ payload: { type: msg.type === 'start_game' ? 'game_started' : 'rematch_started', room: snapshot() } }];
      }
      return msg.type === 'force_reveal' && room.phase === 'playing' && room.config.paceMode === 'sync' && (msg.monthIndex === undefined || Number(msg.monthIndex) === room.currentMonth) ? revealSync(room.currentMonth) : [];
    }
    if (msg.type === 'submit_month') {
      const p = room.players.find((x) => x.playerId === senderId);
      const mIdx = Math.trunc(Number(msg.monthIndex));
      if (!p || room.phase !== 'playing' || !Number.isInteger(mIdx) || mIdx < 0 || mIdx > 11) return [];
      const s = msg.summary || {};
      const sub = {
        monthEbtEur: clampNum(s.monthEbtEur), cumEbtEur: clampNum(s.cumEbtEur), serviceLevelPct: clampNum(s.serviceLevelPct, 0, 0, 100),
        peakWcEur: clampNum(s.peakWcEur), co2Tonnes: clampNum(s.co2Tonnes, 0, 0, 1e9), trust: clampNum(s.trust, 0, 0, 100),
        balancedScore: clampNum(s.balancedScore, 0, -1000, 1000), status: cleanText(s.status, 32, 'ok'),
        topPositive: cleanText(s.topPositive, 140), topNegative: cleanText(s.topNegative, 140),
        rank: cleanText(s.rank, 16), archetype: cleanText(s.archetype, 48), finished: Boolean(s.finished),
      };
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
      else if (msg.type === 'rematch_started') options.onRematchStarted?.(msg.room, msg);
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
      ? { type: 'create_room', roomCode: code, playerId: identity.playerId, reconnectToken: identity.reconnectToken, hostSecret, name: effectiveName, config: normalizeConfig(config) }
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
    leaveRoom() {
      closeTransports(true);
      state = { status: 'idle', transport: null, roomCode: null, isHost: false, playerId: identity.playerId, room: null, error: null };
      emitState(); settlePending();
    },
  };
}
