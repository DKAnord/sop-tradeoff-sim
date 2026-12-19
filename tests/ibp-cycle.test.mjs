import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createIbpGame,
  getDefaultMonthDecision,
  previewMonthPlan,
  commitIbpMonth,
  evaluateIbpGame,
} from '../src/engine/ibp-cycle.mjs';
import { SCENARIOS } from '../src/engine/shocks.mjs';

const VALID_RANKS = new Set(['S+', 'S', 'A', 'B', 'C', 'D']);
const VALID_ARCHETYPES = new Set([
  'IBP Maestro',
  'Bias Buster',
  'Operations Shield',
  'Cash-Flow Hawk',
  'Green Navigator',
  'Optimism Victim',
  'Air-Freight Gambler',
]);
const VALID_STATUSES = new Set(['ON_TARGET', 'EXECUTION_SLIP', 'DEMAND_SURPRISE', 'COST_DRIFT']);

test('all 4 scenarios play 12 full IBP months cleanly with zero-plug bridge & inventory conservation', () => {
  for (const sc of SCENARIOS) {
    for (const seed of [sc.defaultSeed, sc.defaultSeed + 23]) {
      let game = createIbpGame({ scenarioId: sc.shortId, seed });
      assert.equal(game.monthIndex, 0);
      assert.equal(game.finished, false);

      while (!game.finished) {
        const preview = previewMonthPlan(game, {
          salesWeightPct: 42,
          autoDebias: game.monthIndex % 2 === 0,
          opsResponseId: 'rebalance_smooth',
        });
        assert.ok(Math.abs(preview.bridge.residualEur) < 1e-6, `bridge plug in ${sc.id} m${game.monthIndex}: ${preview.bridge.residualEur}`);
        assert.equal(preview.arena.models.length, 5);
        assert.equal(preview.constraints.graph.nodes.length, 9);
        assert.equal(preview.debate.personas.length, 4);
        assert.equal(preview.debate.packages.length, 3);
        assert.ok(Number.isFinite(preview.botPreview.cumEbtEur));

        const res = commitIbpMonth(game, {
          modelId: preview.arena.recommendedModelId,
          salesWeightPct: 42,
          autoDebias: true,
          auditedIds: ['sales_vp', 'ecom_lead'],
          opsResponseId: 'rebalance_smooth',
          airChasePct: 5,
          hubShiftPct: 16,
          pullForwardPct: 12,
          markdownAction: game.monthIndex === 11 ? 'targeted' : 'hold',
          shockOptionId: preview.shock?.options[0]?.id,
        });
        assert.ok(res.monthResult);
        assert.ok(VALID_STATUSES.has(res.monthResult.decisionPostMortem.status));
        game = res.game;
      }

      const review = evaluateIbpGame(game);
      assert.ok(VALID_RANKS.has(review.rank), `invalid rank: ${review.rank}`);
      assert.ok(VALID_ARCHETYPES.has(review.archetype), `invalid archetype: ${review.archetype}`);
      assert.equal(review.decisionLog.length, 12);
      assert.equal(review.monthlyLog.length, 12);
      assert.equal(review.insights.length, 3);
      assert.ok(review.conservation.residual < 1e-3, `conservation drift in ${sc.id}: ${review.conservation.residual}`);

      for (const actor of [review.player, review.bot]) {
        for (const [k, v] of Object.entries(actor)) {
          assert.ok(Number.isFinite(v), `non-finite ${sc.id}.${k}: ${v}`);
        }
      }
    }
  }
});

test('previewMonthPlan is side-effect-free and executive minimal decisions work cleanly', () => {
  const game = createIbpGame({ scenarioId: 'balanced', seed: 2026 });
  const defaults = getDefaultMonthDecision(game);
  const p1 = previewMonthPlan(game, {});
  const p2 = previewMonthPlan(game, { salesWeightPct: 80, airChasePct: 24 });

  assert.equal(game.monthIndex, 0);
  assert.equal(game.human.monthlyLog.length, 0);
  assert.ok(defaults.modelId);
  assert.ok(p2.constraints.co2Tonnes > p1.constraints.co2Tonnes);
  assert.ok(Math.abs(p2.bridge.residualEur) < 1e-6);

  // Immutability check on commit
  const { game: g1 } = commitIbpMonth(game, defaults);
  assert.equal(game.monthIndex, 0);
  assert.equal(game.human.monthlyLog.length, 0);
  assert.equal(g1.monthIndex, 1);
  assert.equal(g1.human.monthlyLog.length, 1);
});

test('heavy air-chase triggers Air-Freight Gambler and penalizes carbon vs Shadow OR Bot', () => {
  let game = createIbpGame({ scenarioId: 'carbon_crunch', seed: 9015 });
  while (!game.finished) {
    const res = commitIbpMonth(game, {
      salesWeightPct: 85,
      autoDebias: false,
      airChasePct: 28,
      opsResponseId: 'air_nearshore',
    });
    game = res.game;
  }
  const review = evaluateIbpGame(game);
  assert.equal(review.archetype, 'Air-Freight Gambler');
  assert.ok(review.player.co2Tonnes > review.bot.co2Tonnes * 2.5);
  assert.ok(review.player.ebtEur < review.bot.ebtEur);
});
