import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS } from '../src/engine/shocks.mjs';
import { createGame, stepTurn, getActiveShock } from '../src/engine/game.mjs';

const VALID_GRADES = new Set(['S', 'A', 'B', 'C', 'D']);
const VALID_ARCHETYPES = new Set([
  'Pareto Grandmaster',
  'Cash-Flow Hawk',
  'Green Navigator',
  'Service Hero',
  'Air-Freight Gambler',
  'Bullwhip Survivor',
]);

test('all 4 scenarios play cleanly across 12 turns with valid review output', () => {
  for (const sc of SCENARIOS) {
    for (const seed of [sc.defaultSeed, sc.defaultSeed + 17]) {
      let state = createGame(sc.id, seed);
      assert.equal(state.monthIndex, 0);
      assert.equal(state.finished, false);

      let shockCount = 0;
      while (!state.finished) {
        const shock = getActiveShock(state);
        if (shock) {
          shockCount += 1;
          assert.ok(shock.options.length >= 2);
        }
        state = stepTurn(state, {
          oceanOrderPct: 100,
          airChasePct: shock ? 10 : 5,
          markdownMode: state.monthIndex === 11 ? 'targeted' : 'hold',
          shockOptionId: shock?.options[0]?.id,
        });
      }

      assert.ok(shockCount >= 2, `expected shocks in ${sc.id}`);
      assert.equal(state.human.log.length, 12);
      assert.equal(state.bot.log.length, 12);
      assert.ok(state.review);
      assert.ok(VALID_GRADES.has(state.review.grade));
      assert.ok(VALID_ARCHETYPES.has(state.review.archetype.name));
      assert.equal(state.review.coaching.length, 2);

      for (const summary of [state.review.human, state.review.bot]) {
        for (const val of Object.values(summary)) {
          assert.ok(Number.isFinite(val), `non-finite review value in ${sc.id}: ${val}`);
        }
      }
    }
  }
});

test('game state transitions are pure and ignore steps after finish', () => {
  const initial = createGame('balanced_year', 2026);
  const afterTurn1 = stepTurn(initial, { oceanOrderPct: 110, airChasePct: 0, markdownMode: 'hold' });
  assert.equal(initial.monthIndex, 0);
  assert.equal(initial.human.log.length, 0);
  assert.equal(afterTurn1.monthIndex, 1);
  assert.equal(afterTurn1.human.log.length, 1);

  let finished = afterTurn1;
  while (!finished.finished) {
    finished = stepTurn(finished, { oceanOrderPct: 90, airChasePct: 0, markdownMode: 'hold' });
  }
  const extra = stepTurn(finished, { oceanOrderPct: 150, airChasePct: 40, markdownMode: 'clearance' });
  assert.equal(extra, finished);
});

test('heavy air freight triggers Air-Freight Gambler archetype and higher CO2e', () => {
  let state = createGame('eu_carbon_crunch', 9015);
  while (!state.finished) {
    const shock = getActiveShock(state);
    state = stepTurn(state, {
      oceanOrderPct: 80,
      airChasePct: 30,
      markdownMode: 'hold',
      shockOptionId: shock?.options[0]?.id,
    });
  }
  assert.equal(state.review.archetype.name, 'Air-Freight Gambler');
  assert.ok(state.review.human.co2Tonnes > state.review.bot.co2Tonnes * 2.5);
});
