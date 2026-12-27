import test from 'node:test';
import assert from 'node:assert/strict';
import { startLocalRelayServer } from '../relay/local-ws-relay.mjs';
import { createMultiplayerClient } from '../src/engine/mp-client.mjs';
import { createLocalRoomEngine } from '../src/engine/mp-client.mjs';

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

test('4-player Role-Play WebSocket & BroadcastChannel client: seats, wire-level fog, 3-human + 2-AI barrier, toggle_fog, force_reveal & rematch', async (t) => {
  const relay = await startLocalRelayServer();
  t.after(() => relay.close());
  const [host, ops, log, obs] = await Promise.all(['RPLY26', 'RPLY26', 'RPLY26', 'RPLY26'].map((c) => connectClient(relay.wsUrl, c)));
  t.after(async () => { await Promise.all([host.close(), ops.close(), log.close(), obs.close()]); });

  host.send({ type: 'create_room', playerId: 'rp_host_1', reconnectToken: 'tok_rp_host_1', hostSecret: 'rp_secret_key', name: 'Sofia', config: { matchType: 'roleplay', fogMode: 'workshop_arc', seed: 3131 } });
  const s0 = await host.nextMsg((m) => m.type === 'room_state');
  assert.equal(s0.room.seats.sales, 'rp_host_1');
  assert.equal(s0.room.fogActive, true);

  ops.send({ type: 'join_room', playerId: 'rp_ops_02', reconnectToken: 'tok_rp_ops_02', name: 'Marcus' });
  await host.nextMsg((m) => m.type === 'room_state' && m.room.players.length === 2);
  log.send({ type: 'join_room', playerId: 'rp_log_03', reconnectToken: 'tok_rp_log_03', name: 'Elena' });
  await host.nextMsg((m) => m.type === 'room_state' && m.room.players.length === 3);
  obs.send({ type: 'join_room', playerId: 'rp_obs_04', reconnectToken: 'tok_rp_obs_04', name: 'Observer' });
  const all4 = await host.nextMsg((m) => m.type === 'room_state' && m.room.players.length === 4);
  assert.deepEqual(all4.room.seats, { portfolio: null, sales: 'rp_host_1', operations: 'rp_ops_02', logistics: 'rp_log_03', customer: 'rp_obs_04' });

  obs.send({ type: 'claim_seat', seatId: 'customer', action: 'release' });
  await host.nextMsg((m) => m.type === 'room_state' && m.room.seats.customer === null);
  host.send({ type: 'claim_seat', seatId: 'portfolio', action: 'claim' });
  await host.nextMsg((m) => m.type === 'room_state' && m.room.seats.portfolio === 'rp_host_1');
  host.send({ type: 'claim_seat', seatId: 'portfolio', action: 'release' });
  await host.nextMsg((m) => m.type === 'room_state' && m.room.seats.portfolio === null);

  host.send({ type: 'start_game', hostSecret: 'rp_secret_key' });
  await Promise.all([host, ops, log, obs].map((c) => c.nextMsg((m) => m.type === 'game_started')));

  host.send({ type: 'draft_role', monthIndex: 0, seatId: 'sales', decision: { patch: { salesWeightPct: 82, autoDebias: false }, rationaleId: 'chase_upside', rationaleText: 'Push promo' } });
  assert.deepEqual((await ops.nextMsg((m) => m.type === 'room_state')).room.roleDrafts, {});

  host.send({ type: 'submit_role_turn', monthIndex: 0, seatDecisions: { sales: { patch: { salesWeightPct: 80, autoDebias: false }, rationaleId: 'chase_upside', rationaleText: 'Promo target' } } });
  // A repeated submit while waiting for the other teams keeps the first lock.
  host.send({ type: 'submit_role_turn', monthIndex: 0, seatDecisions: { sales: { patch: { salesWeightPct: 0 } } } });
  ops.send({ type: 'submit_role_turn', monthIndex: 0, seatDecisions: { operations: { patch: { opsResponseId: 'ration_defer', pullForwardPct: 0 }, rationaleId: 'guard_cogs' } } });
  const held = await obs.nextMsg((m) => m.type === 'room_state' && m.room.lockedSeats.length === 2);
  assert.deepEqual(held.room.lockedSeats, ['sales', 'operations']);
  assert.deepEqual(held.room.roleDrafts, {});
  assert.deepEqual(held.room.roleHistory, []);

  log.send({ type: 'submit_role_turn', monthIndex: 0, seatDecisions: { logistics: { patch: { airChasePct: 16, hubShiftPct: 6 }, rationaleId: 'bridge_transit' } } });
  const [revH, revObs] = await Promise.all([host.nextMsg((m) => m.type === 'role_month_revealed'), obs.nextMsg((m) => m.type === 'role_month_revealed')]);
  assert.deepEqual(revH.room.roleHistory, [{
    fogWasActive: true,
    patches: {
      sales: { salesWeightPct: 80, autoDebias: false },
      operations: { opsResponseId: 'ration_defer', pullForwardPct: 0 },
      logistics: { airChasePct: 16, hubShiftPct: 6 },
    },
  }]);
  assert.equal(revH.fogWasActive && revObs.room.currentMonth === 1 && revH.seatSubmissions.logistics.patch.airChasePct === 16, true);

  host.send({ type: 'team_metrics', monthIndex: 0, summary: { cumEbtEur: 164_000, balancedScore: 74, lastCollisionTitle: 'Cost-Saving Boomerang' } });
  assert.equal((await obs.nextMsg((m) => m.type === 'room_state' && m.room.teamSummary?.cumEbtEur === 164_000)).room.teamSummary.lastCollisionTitle, 'Cost-Saving Boomerang');
  host.send({ type: 'toggle_fog', hostSecret: 'rp_secret_key', fogOverride: 'clear' });
  await ops.nextMsg((m) => m.type === 'room_state' && m.room.fogActive === false);
  ops.send({ type: 'draft_role', monthIndex: 1, seatId: 'operations', decision: { patch: { pullForwardPct: 14 }, rationaleId: 'smooth_early' } });
  assert.equal((await host.nextMsg((m) => m.type === 'room_state' && m.room.roleDrafts?.operations?.patch?.pullForwardPct === 14)).room.roleDrafts.operations.rationaleId, 'smooth_early');

  host.send({ type: 'force_reveal', hostSecret: 'rp_secret_key', monthIndex: 1 });
  const forcedRp = await obs.nextMsg((m) => m.type === 'role_month_revealed' && m.monthIndex === 1);
  assert.equal(forcedRp.fogWasActive === false && forcedRp.seatSubmissions.operations.patch.pullForwardPct === 14, true);

  host.send({ type: 'rematch', hostSecret: 'rp_secret_key', seed: 9090 });
  const remRp = await ops.nextMsg((m) => m.type === 'rematch_started');
  assert.deepEqual(remRp.room.roleHistory, []);
  assert.equal(remRp.room.currentMonth === 0 && remRp.room.fogActive === true && remRp.room.seats.operations === 'rp_ops_02', true);

  // Verify createMultiplayerClient role-play methods over offline BroadcastChannel fallback
  const hubs = new Map(), rpReveals = [];
  class LocalBC {
    constructor(n) { this.n = n; if (!hubs.has(n)) hubs.set(n, new Set()); hubs.get(n).add(this); }
    postMessage(d) { const c = JSON.parse(JSON.stringify(d)); for (const p of hubs.get(this.n) || []) if (p !== this) queueMicrotask(() => p.onmessage?.({ data: c })); }
    close() { hubs.get(this.n)?.delete(this); }
  }
  const cH = createMultiplayerClient({ WebSocketImpl: null, BroadcastChannelImpl: LocalBC, storage: null, onRoleMonthRevealed: (r) => rpReveals.push(r) });
  const cG = createMultiplayerClient({ WebSocketImpl: null, BroadcastChannelImpl: LocalBC, storage: null, onRoleMonthRevealed: (r) => rpReveals.push(r) });
  await cH.hostRoom({ roomCode: 'BCRP26', name: 'Host', config: { matchType: 'roleplay', initialSeatId: 'portfolio' } });
  await cG.joinRoom({ roomCode: 'BCRP26', name: 'Guest' });
  cG.claimSeat('logistics', 'claim'); cH.startGame(); cH.sendRoleDraft(0, 'portfolio', { patch: { tailCutPct: 12 } });
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(cG.getState().room.roleDrafts, {});
  cH.toggleFog('clear'); cH.submitRoleTurn(0, { portfolio: { patch: { tailCutPct: 15 } } });
  cG.submitRoleTurn(0, { sales: { patch: { salesWeightPct: 40 } }, logistics: { patch: { hubShiftPct: 18 } } });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(rpReveals.length === 2 && rpReveals[0].seatSubmissions.logistics.patch.hubShiftPct === 18, true);
  cG.leaveRoom(); cH.leaveRoom();
});

test('Role-Play submit_month guard, superseded socket cleanup, non-bumping disconnect TTL, and monotonic teamSummary', async (t) => {
  const relay = await startLocalRelayServer();
  t.after(() => relay.close());

  const host = await connectClient(relay.wsUrl, 'HARD26');
  const guest1 = await connectClient(relay.wsUrl, 'HARD26');
  t.after(async () => { await host.close(); await guest1.close(); });

  host.send({
    type: 'create_room', playerId: 'rp_hard_h1', reconnectToken: 'tok_hard_h1',
    hostSecret: 'hard_secret_99', name: 'Host', config: { matchType: 'roleplay', seed: 2026 },
  });
  await host.nextMsg((m) => m.type === 'room_state');
  guest1.send({ type: 'join_room', playerId: 'rp_hard_g1', reconnectToken: 'tok_hard_g1', name: 'Guest' });
  await host.nextMsg((m) => m.type === 'room_state' && m.room.players.length === 2);

  host.send({ type: 'start_game', hostSecret: 'hard_secret_99' });
  await Promise.all([host.nextMsg((m) => m.type === 'game_started'), guest1.nextMsg((m) => m.type === 'game_started')]);

  // 1) submit_month is ignored in roleplay rooms (no advance, no readyForCurrentMonth, no month_revealed)
  host.send({ type: 'submit_month', monthIndex: 0, summary: { monthEbtEur: 120_000, cumEbtEur: 120_000 } });
  await new Promise((r) => setTimeout(r, 25));
  const roomObj = relay.rooms.get('HARD26');
  assert.equal(roomObj.currentMonth, 0);
  assert.equal(roomObj.players.find((p) => p.playerId === 'rp_hard_h1').readyForCurrentMonth, false);
  assert.equal(host.queue.some((m) => m.type === 'month_revealed'), false);

  // 2) Reconnecting active playerId closes superseded socket while keeping player connected
  const oldClosed = new Promise((res) => guest1.ws.addEventListener('close', () => res(true), { once: true }));
  const guest2 = await connectClient(relay.wsUrl, 'HARD26');
  t.after(() => guest2.close());
  guest2.send({ type: 'join_room', playerId: 'rp_hard_g1', reconnectToken: 'tok_hard_g1', name: 'GuestRe' });
  const reState = await guest2.nextMsg((m) => m.type === 'room_state');
  assert.equal(await oldClosed, true);
  assert.equal(reState.room.players.find((p) => p.playerId === 'rp_hard_g1').connected, true);

  // 3) Disconnecting a player does not bump room.expiresAtMs
  const expBefore = roomObj.expiresAtMs;
  await new Promise((r) => setTimeout(r, 25));
  await guest2.close();
  await host.nextMsg((m) => m.type === 'room_state' && m.room.players.find((p) => p.playerId === 'rp_hard_g1').connected === false);
  assert.equal(roomObj.expiresAtMs, expBefore);

  // 4) submit_role_turn does not regress teamSummary when room.teamSummary.monthIndex > mIdx
  host.send({ type: 'team_metrics', monthIndex: 2, summary: { cumEbtEur: 500_000, balancedScore: 81 } });
  await host.nextMsg((m) => m.type === 'room_state' && m.room.teamSummary?.monthIndex === 2);
  host.send({
    type: 'submit_role_turn', monthIndex: 0,
    seatDecisions: { sales: { patch: { salesWeightPct: 40 } } },
    summary: { cumEbtEur: 100_000, balancedScore: 60 },
  });
  const afterSubmit = await host.nextMsg((m) => m.type === 'role_month_revealed' && m.monthIndex === 0);
  assert.equal(afterSubmit.room.teamSummary.monthIndex, 2);
  assert.equal(afterSubmit.room.teamSummary.cumEbtEur, 500_000);

  // Mirror checks (1) and (4) on createLocalRoomEngine
  const dispatch = createLocalRoomEngine('LOCL26', 'loc_sec', { matchType: 'roleplay', seed: 2026 });
  dispatch('loc_h1', { type: 'create_room', playerId: 'loc_h1', hostSecret: 'loc_sec', name: 'Host' });
  dispatch('loc_h1', { type: 'start_game', hostSecret: 'loc_sec' });
  const smRes = dispatch('loc_h1', { type: 'submit_month', monthIndex: 0, summary: { monthEbtEur: 90_000 } });
  assert.equal(smRes.length, 0);
  dispatch('loc_h1', { type: 'team_metrics', monthIndex: 2, summary: { cumEbtEur: 500_000 } });
  const rtRes = dispatch('loc_h1', {
    type: 'submit_role_turn', monthIndex: 0,
    seatDecisions: { sales: { patch: { salesWeightPct: 45 } } },
    summary: { cumEbtEur: 90_000 },
  });
  const revEvt = rtRes.find((e) => e.payload?.type === 'role_month_revealed');
  assert.equal(revEvt.payload.room.teamSummary.monthIndex, 2);
  assert.equal(revEvt.payload.room.teamSummary.cumEbtEur, 500_000);
});

