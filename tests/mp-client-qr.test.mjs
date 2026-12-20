import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeQrMatrix, renderQrSvg, MAX_QR_UTF8_BYTES } from '../src/ui/qr-svg.mjs';
import {
  DEFAULT_RELAY_URL, ROOM_CODE_CHARS, generateRoomCode, normalizeRoomCode,
  parseMultiplayerUrl, buildInviteUrl, createMultiplayerClient,
} from '../src/engine/mp-client.mjs';

const tick = (ms = 6) => new Promise((r) => setTimeout(r, ms));
function makeMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

function createMockBroadcastBus() {
  const channels = new Map();
  return class MockBroadcastChannel {
    constructor(name) {
      this.name = name; this.onmessage = null; this.closed = false;
      if (!channels.has(name)) channels.set(name, new Set());
      channels.get(name).add(this);
    }
    postMessage(data) {
      if (this.closed) return;
      const clone = JSON.parse(JSON.stringify(data));
      for (const peer of channels.get(this.name) || []) {
        if (peer !== this && !peer.closed) queueMicrotask(() => peer.onmessage?.({ data: clone }));
      }
    }
    close() { this.closed = true; channels.get(this.name)?.delete(this); }
  };
}

function createMockWsHub() {
  const rooms = new Map(), sockets = new Set();
  const toSnap = (r) => ({
    roomCode: r.roomCode, phase: r.phase, currentMonth: r.currentMonth, turnDeadlineMs: null,
    hostPlayerId: r.hostPlayerId, config: { ...r.config }, lastReveal: r.lastReveal,
    players: r.players.map(({ token, subs, ...pub }) => ({ ...pub, isHost: pub.playerId === r.hostPlayerId })),
  });
  const broadcast = (code, msg) => {
    const raw = JSON.stringify(msg);
    for (const s of sockets) if (s.readyState === 1 && s.roomCode === code) queueMicrotask(() => s.onmessage?.({ data: raw }));
  };
  const reveal = (r, mIdx) => {
    for (const p of r.players) {
      const sub = p.subs[mIdx];
      if (sub) Object.assign(p, { lastMonthEbtEur: sub.monthEbtEur, cumEbtEur: sub.cumEbtEur, serviceLevelPct: sub.serviceLevelPct, balancedScore: sub.balancedScore, topPositive: sub.topPositive || '' });
      Object.assign(p, { monthIndex: Math.max(p.monthIndex, mIdx + 1), readyForCurrentMonth: false });
    }
    const roundStandings = r.players
      .map((p) => ({ playerId: p.playerId, name: p.name, skipped: !p.subs[mIdx], monthEbtEur: p.subs[mIdx]?.monthEbtEur ?? 0, cumEbtEur: p.cumEbtEur, balancedScore: p.balancedScore }))
      .sort((a, b) => (a.skipped !== b.skipped ? (a.skipped ? 1 : -1) : b.monthEbtEur - a.monthEbtEur))
      .map((e, i) => ({ ...e, roundRank: i + 1 }));
    Object.assign(r, { currentMonth: mIdx + 1, lastReveal: { monthIndex: mIdx, roundStandings } });
    broadcast(r.roomCode, { type: 'month_revealed', monthIndex: mIdx, roundStandings, room: toSnap(r) });
  };
  class MockWebSocket {
    constructor(url) {
      this.url = url; this.roomCode = new URL(url).searchParams.get('room'); this.readyState = 0;
      sockets.add(this);
      queueMicrotask(() => { if (this.readyState === 0) { this.readyState = 1; this.onopen?.({}); } });
    }
    send(raw) {
      const msg = JSON.parse(raw);
      let r = rooms.get(this.roomCode);
      if (msg.type === 'create_room' && !r) {
        r = { roomCode: this.roomCode, hostSecret: msg.hostSecret, hostPlayerId: msg.playerId, phase: 'lobby', currentMonth: 0, config: { scenarioId: 'balanced_year', seed: 2026, paceMode: 'sync', depthRule: 'any', timerSec: 0, ...msg.config }, lastReveal: null, players: [] };
        rooms.set(this.roomCode, r);
      }
      if (!r) return;
      if (msg.type === 'create_room' || msg.type === 'join_room') {
        let p = r.players.find((x) => x.playerId === msg.playerId);
        if (!p) {
          p = { playerId: msg.playerId, token: msg.reconnectToken, name: msg.name, colorIdx: r.players.length, connected: true, monthIndex: 0, readyForCurrentMonth: false, finished: false, cumEbtEur: 0, lastMonthEbtEur: 0, serviceLevelPct: 0, peakWcEur: 0, co2Tonnes: 0, trust: 0, balancedScore: 0, rank: '', archetype: '', topPositive: '', topNegative: '', subs: {} };
          r.players.push(p);
        } else { assert.equal(p.token, msg.reconnectToken); p.connected = true; }
        if (msg.hostSecret && msg.hostSecret === r.hostSecret) r.hostPlayerId = msg.playerId;
        this.playerId = msg.playerId;
        broadcast(this.roomCode, { type: 'room_state', room: toSnap(r) });
      } else if (msg.type === 'update_config' && msg.hostSecret === r.hostSecret) {
        r.config = { ...r.config, ...msg.config };
        broadcast(this.roomCode, { type: 'room_state', room: toSnap(r) });
      } else if ((msg.type === 'start_game' || msg.type === 'rematch') && msg.hostSecret === r.hostSecret) {
        if (msg.seed) r.config.seed = msg.seed;
        if (msg.config) r.config = { ...r.config, ...msg.config };
        Object.assign(r, { phase: 'playing', currentMonth: 0, lastReveal: null });
        for (const p of r.players) Object.assign(p, { monthIndex: 0, readyForCurrentMonth: false, finished: false, cumEbtEur: 0, lastMonthEbtEur: 0, balancedScore: 0, subs: {} });
        broadcast(this.roomCode, { type: msg.type === 'start_game' ? 'game_started' : 'rematch_started', room: toSnap(r) });
      } else if (msg.type === 'submit_month') {
        const p = r.players.find((x) => x.playerId === this.playerId);
        p.subs[msg.monthIndex] = msg.summary; p.readyForCurrentMonth = true;
        if (r.players.filter((x) => x.connected).every((x) => x.readyForCurrentMonth)) reveal(r, r.currentMonth);
        else broadcast(this.roomCode, { type: 'room_state', room: toSnap(r) });
      } else if (msg.type === 'force_reveal' && msg.hostSecret === r.hostSecret) reveal(r, r.currentMonth);
    }
    dropServerSide() {
      if (this.readyState === 3) return;
      this.readyState = 3; sockets.delete(this);
      const p = rooms.get(this.roomCode)?.players.find((x) => x.playerId === this.playerId);
      if (p) p.connected = false;
      this.onclose?.({ code: 1006 });
    }
    close() { this.readyState = 3; sockets.delete(this); }
  }
  return { MockWebSocket, sockets };
}

test('QR generator selects Versions 2..6 accurately and stamps valid ISO/IEC 18004 structure', () => {
  const cases = [
    { url: 'https://x.io/?room=K7M4P2', size: 25, version: 2 },
    { url: 'http://localhost:8080/index.html?room=K7M4P2', size: 29, version: 3 },
    { url: 'https://dkanord.github.io/sop-tradeoff-sim/?room=K7M4P2', size: 33, version: 4 },
    { url: 'https://dkanord.github.io/sop-tradeoff-sim/?room=K7M4P2&relay=wss%3A%2F%2Frelay.example.org%2Fws', size: 37, version: 5 },
    { url: 'https://dkanord.github.io/sop-tradeoff-sim/?room=K7M4P2&relay=wss%3A%2F%2Fcustom-edge-relay.example.org%2Fv1%2Flive%2Fws', size: 41, version: 6 },
  ];
  for (const c of cases) {
    const { size, version, modules } = encodeQrMatrix(c.url);
    assert.equal(size, c.size);
    assert.equal(version, c.version);
    for (const [top, left] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
      for (let dy = -1; dy <= 7; dy += 1) {
        for (let dx = -1; dx <= 7; dx += 1) {
          const r = top + dy, col = left + dx;
          if (r < 0 || r >= size || col < 0 || col >= size) continue;
          const inBox = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6;
          assert.equal(modules[r][col], inBox && (dy === 0 || dy === 6 || dx === 0 || dx === 6 || (dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4)));
        }
      }
    }
    for (let i = 8; i < size - 8; i += 1) {
      assert.equal(modules[6][i], i % 2 === 0);
      assert.equal(modules[i][6], i % 2 === 0);
    }
    assert.equal(modules[4 * version + 9][8], true);
    const row8Cols = [0, 1, 2, 3, 4, 5, 7, 8], col8Rows = [7, 5, 4, 3, 2, 1, 0];
    let fmtA = 0, fmtB = 0;
    for (let i = 0; i < 8; i += 1) fmtA = (fmtA << 1) | (modules[8][row8Cols[i]] ? 1 : 0);
    for (let i = 0; i < 7; i += 1) fmtA = (fmtA << 1) | (modules[col8Rows[i]][8] ? 1 : 0);
    for (let i = 6; i >= 0; i -= 1) fmtB = (fmtB << 1) | (modules[size - 7 + i][8] ? 1 : 0);
    for (let i = 0; i < 8; i += 1) fmtB = (fmtB << 1) | (modules[8][size - 8 + i] ? 1 : 0);
    assert.equal(fmtA, fmtB);
    let syn = fmtA ^ 0x5412;
    assert.equal(syn >> 13, 0b01);
    for (let i = 14; i >= 10; i -= 1) if ((syn >> i) & 1) syn ^= 0x537 << (i - 10);
    assert.equal(syn, 0);
  }
  const svg = renderQrSvg(cases[2].url, { size: 152, margin: 3, label: 'Join "Room" <K7M4P2>' });
  assert.match(svg, /^<svg viewBox="0 0 39 39" width="152" height="152" shape-rendering="crispEdges"/);
  assert.ok(svg.includes('aria-label="Join &quot;Room&quot; &lt;K7M4P2&gt;"'));
  assert.ok(svg.includes('<rect width="39" height="39" fill="#FFFFFF"/><path fill="#0F172A" d="M'));
  assert.throws(() => encodeQrMatrix(''), RangeError);
  assert.throws(() => encodeQrMatrix('X'.repeat(MAX_QR_UTF8_BYTES + 1)), RangeError);
});

test('room code and invite URL helpers sanitize unambiguous codes and parameters', () => {
  assert.equal(ROOM_CODE_CHARS.length, 32);
  for (let i = 0; i < 25; i += 1) assert.match(generateRoomCode(), /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(normalizeRoomCode(' k7m-4p2 '), 'K7M4P2');
  assert.equal(normalizeRoomCode('AB01OI'), null);
  assert.deepEqual(parseMultiplayerUrl('https://dkanord.github.io/sop-tradeoff-sim/?room=k7m4p2#play'), { roomCode: 'K7M4P2', relayUrl: null });
  assert.deepEqual(parseMultiplayerUrl('?room=W8R3T5&relay=ws%3A%2F%2Flocalhost%3A8787%2Fws'), { roomCode: 'W8R3T5', relayUrl: 'ws://localhost:8787/ws' });
  assert.deepEqual(parseMultiplayerUrl('?room=W8R3T5&relay=javascript:alert(1)'), { roomCode: 'W8R3T5', relayUrl: null });
  assert.equal(buildInviteUrl('https://dkanord.github.io/sop-tradeoff-sim/?stale=1#top', 'k7m4p2'), 'https://dkanord.github.io/sop-tradeoff-sim/?room=K7M4P2');
  assert.equal(buildInviteUrl('https://dkanord.github.io/sop-tradeoff-sim/', 'K7M4P2', DEFAULT_RELAY_URL), 'https://dkanord.github.io/sop-tradeoff-sim/?room=K7M4P2');
  assert.equal(buildInviteUrl('http://localhost:8080/', 'K7M4P2', 'ws://localhost:8787/ws'), 'http://localhost:8080/?room=K7M4P2&relay=ws%3A%2F%2Flocalhost%3A8787%2Fws');
});

test('multiplayer client over WebSocket handles sync anti-spoiler hold, forceReveal, rematch, and reconnect', async () => {
  const { MockWebSocket, sockets } = createMockWsHub();
  const hostStore = makeMemoryStorage(), guestStore = makeMemoryStorage();
  const hostReveals = [], guestReveals = [];
  let startedCount = 0, rematchCount = 0;
  const host = createMultiplayerClient({
    WebSocketImpl: MockWebSocket, BroadcastChannelImpl: null, storage: hostStore, reconnectDelaysMs: [15, 30],
    onGameStarted: () => { startedCount += 1; }, onRematchStarted: () => { rematchCount += 1; }, onMonthRevealed: (r) => hostReveals.push(r),
  });
  const guest = createMultiplayerClient({
    WebSocketImpl: MockWebSocket, BroadcastChannelImpl: null, storage: guestStore,
    onGameStarted: () => { startedCount += 1; }, onRematchStarted: () => { rematchCount += 1; }, onMonthRevealed: (r) => guestReveals.push(r),
  });
  host.setPlayerName('Alice');
  assert.equal(host.getIdentity().playerName, 'Alice');
  await host.hostRoom({ roomCode: 'K7M4P2', config: { scenarioId: 'red_sea_crisis', seed: 4041, paceMode: 'sync' } });
  await guest.joinRoom({ roomCode: 'K7M4P2', name: 'Bob' });
  await tick();
  host.updateConfig({ timerSec: 90 });
  await tick();
  assert.equal(guest.getState().room.config.timerSec, 90);
  host.startGame();
  await tick();
  assert.equal(startedCount, 2);

  host.submitMonth(0, { monthEbtEur: 420_000, cumEbtEur: 420_000, serviceLevelPct: 97.4, balancedScore: 88.5, topPositive: 'Clean fill' });
  await tick();
  assert.equal(hostReveals.length, 0);
  const aliceHeld = guest.getState().room.players.find((p) => p.name === 'Alice');
  assert.equal(aliceHeld.readyForCurrentMonth, true);
  assert.equal(aliceHeld.cumEbtEur, 0);

  guest.submitMonth(0, { monthEbtEur: 380_000, cumEbtEur: 380_000, serviceLevelPct: 95.1, balancedScore: 81.2 });
  await tick();
  assert.equal(hostReveals.length, 1);
  assert.equal(guestReveals.length, 1);
  assert.equal(hostReveals[0].roundStandings[0].name, 'Alice');

  host.submitMonth(1, { monthEbtEur: 500_000, cumEbtEur: 920_000, serviceLevelPct: 98, balancedScore: 91 });
  await tick();
  host.forceReveal(1);
  await tick();
  assert.equal(hostReveals[1].roundStandings.find((p) => p.name === 'Bob').skipped, true);
  assert.equal(host.getState().room.currentMonth, 2);

  host.rematch({ seed: 7777 });
  await tick();
  assert.equal(rematchCount, 2);
  assert.equal(guest.getState().room.config.seed, 7777);

  const hostSocket = [...sockets].find((s) => s.playerId === host.getIdentity().playerId);
  hostSocket.dropServerSide();
  assert.equal(host.getState().status, 'reconnecting');
  await tick(35);
  assert.equal(host.getState().status, 'connected');
  assert.equal(host.getState().isHost, true);
  host.leaveRoom(); guest.leaveRoom();
});

test('offline WebSocket failure automatically falls back to BroadcastChannel multi-tab bus (sync & race)', async () => {
  class OfflineWebSocket { constructor() { queueMicrotask(() => this.onerror?.(new Error('offline'))); } close() {} }
  const MockBC = createMockBroadcastBus();
  const reveals = [];
  const tab1 = createMultiplayerClient({ WebSocketImpl: OfflineWebSocket, BroadcastChannelImpl: MockBC, storage: makeMemoryStorage(), onMonthRevealed: (r) => reveals.push(['t1', r]) });
  const tab2 = createMultiplayerClient({ WebSocketImpl: OfflineWebSocket, BroadcastChannelImpl: MockBC, storage: makeMemoryStorage(), onMonthRevealed: (r) => reveals.push(['t2', r]) });

  await tab1.hostRoom({ roomCode: 'M9P4X2', name: 'HostTab', config: { paceMode: 'sync', seed: 3030 } });
  await tab2.joinRoom({ roomCode: 'M9P4X2', name: 'GuestTab' });
  await tick();
  assert.equal(tab1.getState().transport, 'local-tabs');
  assert.equal(tab2.getState().transport, 'local-tabs');
  tab1.startGame();
  await tick();
  tab1.submitMonth(0, { monthEbtEur: 310_000, cumEbtEur: 310_000, serviceLevelPct: 96, balancedScore: 84 });
  await tick();
  assert.equal(reveals.length, 0);
  tab2.submitMonth(0, { monthEbtEur: 360_000, cumEbtEur: 360_000, serviceLevelPct: 98, balancedScore: 89 });
  await tick();
  assert.equal(reveals.length, 2);
  assert.equal(reveals[0][1].roundStandings[0].name, 'GuestTab');

  // Switch to race mode via rematch and verify immediate per-player advancement
  tab1.rematch({ seed: 5150, paceMode: 'race' });
  await tick();
  tab2.submitMonth(0, { monthEbtEur: 290_000, cumEbtEur: 290_000, serviceLevelPct: 95, balancedScore: 82 });
  await tick();
  assert.equal(tab1.getState().room.players.find((p) => p.name === 'GuestTab').monthIndex, 1);
  tab2.leaveRoom(); tab1.leaveRoom();
});
