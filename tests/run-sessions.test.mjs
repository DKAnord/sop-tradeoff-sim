import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_SCENARIOS, SCENARIOS } from '../src/engine/shocks.mjs';
import { createIbpGame, getDefaultMonthDecision, commitIbpMonth } from '../src/engine/ibp-cycle.mjs';
import { createSessionStore, formatRunMonthLabel, buildCompactMissionStripHtml } from '../src/ui/run-sessions.mjs';

function makeMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    dump: () => Object.fromEntries(map.entries()),
  };
}

test('saved IBP game state round-trips bit-identically through JSON storage', () => {
  const storage = makeMemoryStorage();
  const store = createSessionStore(SCENARIOS, { storage });
  let g = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  let r = commitIbpMonth(g, getDefaultMonthDecision(g));
  r = commitIbpMonth(r.game, getDefaultMonthDecision(r.game));
  const savedDecision = getDefaultMonthDecision(r.game);

  assert.equal(store.save({
    scenarioId: 'balanced_year',
    seed: 2026,
    game: r.game,
    decision: savedDecision,
    stage: 3,
    comparison: { opening: savedDecision },
    selectedNodeId: 'north_hub',
    lastMonthResult: r.monthResult,
  }), true);

  const reloaded = createSessionStore(SCENARIOS, { storage }).load('balanced_year');
  assert.ok(reloaded);
  assert.equal(reloaded.game.monthIndex, 2);
  assert.equal(reloaded.stage, 3);
  assert.deepEqual(reloaded.comparison.opening, savedDecision);
  assert.equal(reloaded.selectedNodeId, 'north_hub');

  const directNext = commitIbpMonth(r.game, savedDecision);
  const restoredNext = commitIbpMonth(reloaded.game, reloaded.decision);
  assert.deepEqual(restoredNext.monthResult.player, directNext.monthResult.player);
  assert.deepEqual(restoredNext.monthResult.bot, directNext.monthResult.bot);
});

test('switching scenarios preserves independent runs and clearing only wipes active slot', () => {
  const storage = makeMemoryStorage();
  const store = createSessionStore(SCENARIOS, { storage });

  const b1 = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  const b2 = commitIbpMonth(commitIbpMonth(b1, getDefaultMonthDecision(b1)).game, getDefaultMonthDecision(b1));
  store.save({ scenarioId: 'balanced_year', seed: 2026, game: b2.game, decision: getDefaultMonthDecision(b2.game), stage: 2 });

  const rs1 = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  const rs2 = commitIbpMonth(rs1, getDefaultMonthDecision(rs1));
  store.save({ scenarioId: 'red_sea_crisis', seed: 4041, game: rs2.game, decision: getDefaultMonthDecision(rs2.game), stage: 1 });

  assert.equal(store.getBadge('balanced_year', 'red_sea_crisis'), 'M3');
  assert.equal(store.getBadge('red_sea_crisis', 'red_sea_crisis'), '');
  assert.equal(store.getBadge('red_sea_crisis', 'balanced_year'), 'M2');
  assert.equal(formatRunMonthLabel(b2.game), 'Mar');
  assert.equal(formatRunMonthLabel(rs2.game), 'Feb');

  store.clear('balanced_year');
  assert.equal(store.load('balanced_year'), null);
  assert.equal(store.load('red_sea_crisis')?.game.monthIndex, 1);
  assert.equal(store.getBadge('red_sea_crisis', 'balanced_year'), 'M2');
});

test('completed run badge displays checkmark and corrupt JSON fails safely', () => {
  const badStorage = makeMemoryStorage({ chaincraft_ibp_sessions_v2: '{not valid json' });
  const emptyStore = createSessionStore(SCENARIOS, { storage: badStorage });
  assert.equal(emptyStore.hasAnySaved(), false);
  assert.equal(emptyStore.load('balanced_year'), null);

  let g = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  for (let i = 0; i < 12; i += 1) {
    g = commitIbpMonth(g, getDefaultMonthDecision(g)).game;
  }
  assert.equal(g.finished, true);
  emptyStore.save({ scenarioId: 'balanced_year', seed: 2026, game: g, decision: {}, stage: 5 });
  assert.equal(emptyStore.getBadge('balanced_year', 'red_sea_crisis'), '✓');
  assert.equal(formatRunMonthLabel(g), 'Done');
});

test('buildCompactMissionStripHtml renders Game Menu, Seed, Risk Radar, and handles mpLock', () => {
  const g = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  const soloHtml = buildCompactMissionStripHtml({ scenarioId: 'balanced_year', seed: 2026, game: g, lastMonthResult: null, sessionNotice: '' }, SCENARIOS);
  assert.ok(soloHtml.includes('class="mission-strip"'));
  assert.ok(soloHtml.includes('id="gm-open-menu"'));
  assert.ok(soloHtml.includes('Seed #2026'));
  assert.ok(soloHtml.includes('Balanced Year'));
  assert.ok(soloHtml.includes('risk-radar-pill'));

  const mpHtml = buildCompactMissionStripHtml(
    { scenarioId: 'balanced_year', seed: 2026, game: g, lastMonthResult: null, sessionNotice: '' },
    SCENARIOS,
    { mpLock: { roomCode: 'K7M4P2', seed: 2026 }, advPill: '<span class="adv-active-pill">-15% SKUs</span>' },
  );
  assert.ok(!mpHtml.includes('id="gm-open-menu"'));
  assert.ok(mpHtml.includes('ROOM K7M4P2'));
  assert.ok(mpHtml.includes('-15% SKUs'));
});

test('decision edit across 8 late-year scenarios writes only a small draft key and rehydrates bit-identically', () => {
  const map = new Map();
  let writtenChars = 0;
  let writtenKeys = [];
  const storage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { const s = String(v); writtenChars += s.length; writtenKeys.push(k); map.set(k, s); },
    removeItem: (k) => map.delete(k),
  };
  const store = createSessionStore(ALL_SCENARIOS, { storage });
  const games = new Map();
  for (const sc of ALL_SCENARIOS) {
    let g = createIbpGame({ scenarioId: sc.id });
    let lastMonthResult = null;
    for (let m = 0; m < 10; m += 1) {
      const r = commitIbpMonth(g, getDefaultMonthDecision(g));
      g = r.game;
      lastMonthResult = r.monthResult;
    }
    games.set(sc.id, g);
    store.save({
      scenarioId: sc.id, seed: g.seed, game: g,
      decision: getDefaultMonthDecision(g), depth: 'deep', stage: 3, comparison: {}, lastMonthResult,
    });
  }

  writtenChars = 0;
  writtenKeys = [];
  const target = ALL_SCENARIOS[ALL_SCENARIOS.length - 1];
  const targetGame = games.get(target.id);
  store.save({
    scenarioId: target.id, seed: targetGame.seed, game: targetGame,
    decision: { ...getDefaultMonthDecision(targetGame), salesWeightPct: 65, airChasePct: 5 },
    depth: 'deep', stage: 3, comparison: {}, lastMonthResult: targetGame.monthResults.at(-1),
  });
  assert.ok(writtenChars < 5_000, `Expected <5,000 chars written on decision edit, got ${writtenChars}`);
  assert.deepEqual(writtenKeys, [`chaincraft_ibp_draft_v2:${target.id}`]);

  const reloaded = createSessionStore(ALL_SCENARIOS, { storage });
  for (const sc of ALL_SCENARIOS) {
    const slot = reloaded.load(sc.id);
    assert.ok(slot, `Expected saved slot for ${sc.id}`);
    assert.deepEqual(slot.game, games.get(sc.id));
  }
});
