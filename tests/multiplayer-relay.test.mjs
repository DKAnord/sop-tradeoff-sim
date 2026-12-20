import test from 'node:test';
import assert from 'node:assert/strict';
import { startLocalRelayServer } from '../relay/local-ws-relay.mjs';

function connectClient(wsUrl, roomCode) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsUrl}?room=${roomCode}`);
    const queue = [];
    const waiters = [];
    ws.addEventListener('message', (ev) => {
      const parsed = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
      const matchIdx = waiters.findIndex((w) => w.pred(parsed));
      if (matchIdx >= 0) {
        const [w] = waiters.splice(matchIdx, 1);
        clearTimeout(w.timer);
        w.resolve(parsed);
      } else {
        queue.push(parsed);
      }
    });
    const nextMsg = (pred = () => true, timeoutMs = 3000) => {
      const idx = queue.findIndex(pred);
      if (idx >= 0) return Promise.resolve(queue.splice(idx, 1)[0]);
      return new Promise((res, rej) => {
        const timer = setTimeout(() => rej(new Error('Timed out waiting for WS message')), timeoutMs);
        waiters.push({ pred, resolve: res, timer });
      });
    };
    const send = (obj) => ws.send(JSON.stringify(obj));
    const close = () => new Promise((res) => {
      if (ws.readyState === WebSocket.CLOSED) { res(); return; }
      ws.addEventListener('close', () => res(), { once: true });
      ws.close();
    });
    ws.addEventListener('open', () => resolve({ ws, queue, nextMsg, send, close }), { once: true });
    ws.addEventListener('error', (err) => reject(err), { once: true });
  });
}

test('HTTP /health, CORS preflight, and room code / upgrade validation', async (t) => {
  const relay = await startLocalRelayServer();
  t.after(() => relay.close());

  const healthRes = await fetch(`${relay.httpUrl}/health`);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(await healthRes.json(), { ok: true, service: 'chaincraft-live' });

  const optRes = await fetch(`${relay.httpUrl}/health`, { method: 'OPTIONS' });
  assert.equal(optRes.status, 204);

  const badRoom = await fetch(`${relay.httpUrl}/ws?room=BAD01I`);
  assert.equal(badRoom.status, 400);

  const noUpgrade = await fetch(`${relay.httpUrl}/ws?room=K7M4P2`);
  assert.equal(noUpgrade.status, 426);

  const missing = await fetch(`${relay.httpUrl}/unknown`);
  assert.equal(missing.status, 404);
});

test('Sync multiplayer lifecycle: anti-spoiler hold, simultaneous reveal, force_reveal, disconnect unblock, reconnect & rematch', async (t) => {
  const relay = await startLocalRelayServer();
  t.after(() => relay.close());

  const host = await connectClient(relay.wsUrl, 'SYNC26');
  const guest = await connectClient(relay.wsUrl, 'SYNC26');
  t.after(async () => { await host.close(); await guest.close(); });

  host.send({
    type: 'create_room', roomCode: 'SYNC26', playerId: 'player_host01',
    reconnectToken: 'tok_host_secret_123', hostSecret: 'host_master_key_999',
    name: '  Freja\u0007 (VP Supply) — ExtraLongSuffixTrimmed  ',
    config: { scenarioId: 'balanced_year', seed: 4242, paceMode: 'sync', depthRule: 'any', timerSec: 0 },
  });
  const created = await host.nextMsg((m) => m.type === 'room_state');
  assert.equal(created.room.roomCode, 'SYNC26');
  assert.equal(created.room.phase, 'lobby');
  assert.equal(created.room.players.length, 1);
  assert.equal(created.room.players[0].name.length <= 24 && !created.room.players[0].name.includes('\u0007'), true);
  assert.equal('hostTokenHash' in created.room || 'reconnectTokenHash' in created.room.players[0], false);

  guest.send({ type: 'join_room', roomCode: 'SYNC26', playerId: 'player_guest2', reconnectToken: 'tok_guest_secret_456', name: '' });
  const joinedHost = await host.nextMsg((m) => m.type === 'room_state' && m.room.players.length === 2);
  await guest.nextMsg((m) => m.type === 'room_state' && m.room.players.length === 2);
  assert.equal(joinedHost.room.players[1].name, 'Planner');

  // Guest cannot mutate config or hijack host playerId
  guest.send({ type: 'update_config', hostSecret: 'wrong_secret', config: { seed: 9999 } });
  const forbidden = await guest.nextMsg((m) => m.type === 'error');
  assert.equal(forbidden.code, 'forbidden');

  const hijacker = await connectClient(relay.wsUrl, 'SYNC26');
  hijacker.send({ type: 'join_room', playerId: 'player_host01', reconnectToken: 'wrong_reconnect_tok', name: 'Mallory' });
  const hijackErr = await hijacker.nextMsg((m) => m.type === 'error');
  assert.equal(hijackErr.code, 'unauthorized_reconnect');
  await hijacker.close();

  // Host updates config & starts game
  host.send({ type: 'update_config', hostSecret: 'host_master_key_999', config: { seed: 5150, depthRule: 'simple' } });
  const updated = await host.nextMsg((m) => m.type === 'room_state' && m.room.config.seed === 5150);
  await guest.nextMsg((m) => m.type === 'room_state' && m.room.config.seed === 5150);
  assert.equal(updated.room.config.depthRule, 'simple');

  host.send({ type: 'start_game', hostSecret: 'host_master_key_999' });
  const startedH = await host.nextMsg((m) => m.type === 'game_started');
  const startedG = await guest.nextMsg((m) => m.type === 'game_started');
  assert.equal(startedH.room.phase, 'playing');
  assert.equal(startedG.room.currentMonth, 0);

  // Month 0: Host locks in first -> Anti-Spoiler Hold must hide EBT & drivers until Guest submits!
  host.send({
    type: 'submit_month',
    monthIndex: 0,
    summary: {
      monthEbtEur: 140_000, cumEbtEur: 140_000, serviceLevelPct: 96.4, peakWcEur: 2_100_000,
      co2Tonnes: 48, trust: 82, balancedScore: 79.5, status: 'ok',
      topPositive: 'Secret ocean pre-build', topNegative: 'Holding cost',
    },
  });
  const holdOnGuest = await guest.nextMsg((m) => m.type === 'room_state' && m.room.phase === 'playing');
  const hostPublicDuringHold = holdOnGuest.room.players.find((p) => p.playerId === 'player_host01');
  assert.equal(hostPublicDuringHold.readyForCurrentMonth, true);
  assert.equal(hostPublicDuringHold.cumEbtEur, 0);
  assert.equal(hostPublicDuringHold.lastMonthEbtEur, 0);
  assert.equal(hostPublicDuringHold.topPositive, '');

  // Guest submits Month 0 -> triggers simultaneous month_revealed for both!
  guest.send({
    type: 'submit_month',
    monthIndex: 0,
    summary: {
      monthEbtEur: 175_000, cumEbtEur: 175_000, serviceLevelPct: 98.1, peakWcEur: 1_950_000,
      co2Tonnes: 41, trust: 86, balancedScore: 85.2, status: 'ok',
      topPositive: 'Consensus demand alignment', topNegative: 'None',
    },
  });
  const revH = await host.nextMsg((m) => m.type === 'month_revealed' && m.monthIndex === 0);
  const revG = await guest.nextMsg((m) => m.type === 'month_revealed' && m.monthIndex === 0);
  assert.equal(revH.room.currentMonth, 1);
  assert.equal(revG.roundStandings.length, 2);
  assert.equal(revG.roundStandings[0].playerId, 'player_guest2');
  assert.equal(revG.roundStandings[0].roundRank, 1);
  assert.equal(revG.roundStandings[1].playerId, 'player_host01');
  assert.equal(revG.roundStandings[1].roundRank, 2);
  assert.equal(revH.room.players[0].playerId, 'player_guest2'); // sorted by balancedScore desc during play

  // Month 1: Host submits, Guest is AFK -> Host uses force_reveal
  host.send({
    type: 'submit_month',
    monthIndex: 1,
    summary: { monthEbtEur: 160_000, cumEbtEur: 300_000, serviceLevelPct: 97, balancedScore: 88 },
  });
  await guest.nextMsg((m) => m.type === 'room_state' && m.room.currentMonth === 1);
  host.send({ type: 'force_reveal', hostSecret: 'host_master_key_999', monthIndex: 1 });
  const forced = await guest.nextMsg((m) => m.type === 'month_revealed' && m.monthIndex === 1);
  await host.nextMsg((m) => m.type === 'month_revealed' && m.monthIndex === 1);
  assert.equal(forced.room.currentMonth, 2);
  assert.equal(forced.roundStandings.find((e) => e.playerId === 'player_guest2').skipped, true);

  // Month 2: Host submits, then Guest disconnects -> auto-reveals Month 2 so room never deadlocks!
  host.send({
    type: 'submit_month',
    monthIndex: 2,
    summary: { monthEbtEur: 150_000, cumEbtEur: 450_000, serviceLevelPct: 96, balancedScore: 89 },
  });
  await guest.nextMsg((m) => m.type === 'room_state' && m.room.currentMonth === 2);
  await guest.close();
  const autoRev = await host.nextMsg((m) => m.type === 'month_revealed' && m.monthIndex === 2);
  assert.equal(autoRev.room.currentMonth, 3);

  // Guest reconnects cleanly with reconnectToken and preserves seat & cumulative EBT
  const guestRe = await connectClient(relay.wsUrl, 'SYNC26');
  t.after(() => guestRe.close());
  guestRe.send({ type: 'join_room', playerId: 'player_guest2', reconnectToken: 'tok_guest_secret_456', name: 'Mikkel' });
  const reState = await guestRe.nextMsg((m) => m.type === 'room_state');
  const mikkel = reState.room.players.find((p) => p.playerId === 'player_guest2');
  assert.equal(mikkel.connected, true);
  assert.equal(mikkel.cumEbtEur, 175_000);

  // Host triggers rematch on fresh seed
  host.send({ type: 'rematch', hostSecret: 'host_master_key_999', seed: 8080 });
  const rematched = await guestRe.nextMsg((m) => m.type === 'rematch_started');
  assert.equal(rematched.room.phase, 'playing');
  assert.equal(rematched.room.currentMonth, 0);
  assert.equal(rematched.room.config.seed, 8080);
  assert.equal(rematched.room.players.every((p) => p.cumEbtEur === 0 && p.monthIndex === 0), true);
});

test('Race mode progression, turn timer auto-reveal, ping/pong, payload size & sliding rate-limit', async (t) => {
  const relay = await startLocalRelayServer({ timerScaleMs: 2 });
  t.after(() => relay.close());

  // 1) Race mode + finish at Month 12 (monthIndex 11) + ping/pong + guards
  const c1 = await connectClient(relay.wsUrl, 'RACE26');
  t.after(() => c1.close());

  c1.send({ type: 'ping', ts: 123456 });
  const pong = await c1.nextMsg((m) => m.type === 'pong');
  assert.equal(pong.ts, 123456);

  c1.send({
    type: 'create_room',
    playerId: 'racer_alpha',
    reconnectToken: 'tok_racer_alpha',
    hostSecret: 'race_host_secret',
    name: 'Astrid',
    config: { scenarioId: 'red_sea_squeeze', seed: 2026, paceMode: 'race', depthRule: 'any', timerSec: 0 },
  });
  await c1.nextMsg((m) => m.type === 'room_state');
  c1.send({ type: 'start_game', hostSecret: 'race_host_secret' });
  await c1.nextMsg((m) => m.type === 'game_started');

  c1.send({
    type: 'submit_month',
    monthIndex: 11,
    summary: { monthEbtEur: 210_000, cumEbtEur: 2_450_000, balancedScore: 93.4, rank: 'S', archetype: 'Pareto Grandmaster', finished: true },
  });
  const raceReveal = await c1.nextMsg((m) => m.type === 'month_revealed' && m.monthIndex === 11);
  assert.equal(raceReveal.room.phase, 'finished');
  assert.equal(raceReveal.room.players[0].rank, 'S');

  // Oversized message (> 8192 bytes) rejected cleanly
  c1.ws.send(JSON.stringify({ type: 'ping', pad: 'x'.repeat(8500) }));
  const tooBig = await c1.nextMsg((m) => m.type === 'error' && m.code === 'message_too_large');
  assert.equal(tooBig.code, 'message_too_large');

  // Rate limit (> 30 msgs / 5s)
  for (let i = 0; i < 32; i++) c1.send({ type: 'ping', ts: i });
  const rateErr = await c1.nextMsg((m) => m.type === 'error' && m.code === 'rate_limited');
  assert.equal(rateErr.code, 'rate_limited');

  // 2) Turn deadline timer auto-reveals stalled sync round
  const tHost = await connectClient(relay.wsUrl, 'TMRW26');
  const tGuest = await connectClient(relay.wsUrl, 'TMRW26');
  t.after(async () => { await tHost.close(); await tGuest.close(); });

  tHost.send({
    type: 'create_room',
    playerId: 'timer_host1',
    reconnectToken: 'tok_timer_1',
    hostSecret: 'timer_secret_1',
    name: 'Host',
    config: { paceMode: 'sync', timerSec: 60 }, // 60 * 2ms = 120ms deadline
  });
  await tHost.nextMsg((m) => m.type === 'room_state');
  tGuest.send({ type: 'join_room', playerId: 'timer_guest', reconnectToken: 'tok_timer_2', name: 'SlowGuest' });
  await tHost.nextMsg((m) => m.type === 'room_state' && m.room.players.length === 2);

  tHost.send({ type: 'start_game', hostSecret: 'timer_secret_1' });
  await tHost.nextMsg((m) => m.type === 'game_started');
  tHost.send({ type: 'submit_month', monthIndex: 0, summary: { monthEbtEur: 99_000, cumEbtEur: 99_000, balancedScore: 77 } });

  const deadlineReveal = await tHost.nextMsg((m) => m.type === 'month_revealed' && m.monthIndex === 0, 2000);
  assert.equal(deadlineReveal.room.currentMonth, 1);
  assert.equal(deadlineReveal.roundStandings.find((e) => e.playerId === 'timer_guest').skipped, true);
});

test('Ephemeral TTL auto-cleanup self-destructs room state & host reclaim via join_room', async (t) => {
  const relay = await startLocalRelayServer({ ttlMs: 90 });
  t.after(() => relay.close());

  const h1 = await connectClient(relay.wsUrl, 'EPHE26');
  h1.send({ type: 'create_room', playerId: 'host_seat_1', reconnectToken: 'tok_ephem_1', hostSecret: 'ephem_host_sec', name: 'Host1' });
  await h1.nextMsg((m) => m.type === 'room_state');

  const h2 = await connectClient(relay.wsUrl, 'EPHE26');
  h2.send({ type: 'join_room', playerId: 'host_seat_2', reconnectToken: 'tok_ephem_2', hostSecret: 'ephem_host_sec', name: 'ReclaimedHost' });
  const reclaimed = await h2.nextMsg((m) => m.type === 'room_state' && m.room.hostPlayerId === 'host_seat_2');
  assert.equal(reclaimed.room.players.find((p) => p.playerId === 'host_seat_2').isHost, true);
  assert.equal(relay.rooms.has('EPHE26'), true);

  await new Promise((r) => setTimeout(r, 150));
  assert.equal(relay.rooms.has('EPHE26'), false);
  await h1.close();
  await h2.close();
});

