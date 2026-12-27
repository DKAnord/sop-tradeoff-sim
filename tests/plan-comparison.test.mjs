import assert from 'node:assert/strict';
import test from 'node:test';
import { commitIbpMonth, createIbpGame, getDefaultMonthDecision, previewMonthPlan } from '../src/engine/ibp-cycle.mjs';
import { CONDITIONS, comparePlans, replayPinnedPlan } from '../src/engine/plan-comparison.mjs';
import { ALL_SCENARIOS } from '../src/engine/shocks.mjs';
import { createSessionStore } from '../src/ui/run-sessions.mjs';

const august = () => createIbpGame({ scenarioId: 'fashion_balanced', seed: 2027 });
const profitGap = ({ before, after }) => after.projectedMetrics.ebtEur - before.projectedMetrics.ebtEur;

test('Sales optimism can raise projected profit without creating any customer orders', () => {
  const game = august(), pinned = getDefaultMonthDecision(game);
  const draft = { ...pinned, salesWeightPct: 75 };
  const proposal = previewMonthPlan(game, draft);
  const forecasts = comparePlans(game, proposal, { pinned });
  const shared = comparePlans(game, proposal, { pinned }, 'base');
  assert.ok(profitGap(forecasts) > 0);
  assert.ok(profitGap(shared) < 0);
  assert.equal(shared.before.projectedMetrics.demandUnits, shared.after.projectedMetrics.demandUnits);
  assert.equal(shared.after.projectedMetrics.orderedUnits, forecasts.after.projectedMetrics.orderedUnits);
  assert.ok(shared.after.projectedMetrics.workingCapitalEur > shared.before.projectedMetrics.workingCapitalEur);
});

test('A carrier limit changes customer mix and penalties without destroying stock or adding shipments', () => {
  const game = august(), opening = getDefaultMonthDecision(game);
  const policy = { ...opening, customerPolicy: 'sla_shield' };
  const comparison = comparePlans(game, previewMonthPlan(game, policy), { opening }, 'dispatch');
  const { before, after, dispatchLimit } = comparison;
  const normal = comparison.test(CONDITIONS.find(c => c.id === 'base'));
  assert.equal(dispatchLimit, Math.round(0.8 * comparison.marketUnits));
  for (const { projectedMetrics: m, customerAllocation: allocation } of [before, after]) {
    assert.equal(m.unitsSold, dispatchLimit);
    assert.equal(allocation.totals.allocatedUnits, m.unitsSold);
    assert.equal(m.stockoutUnits, m.demandUnits - m.unitsSold);
    assert.equal(m.slaChargebackEur, allocation.totals.slaChargebackEur);
    assert.equal(m.endOnHand, normal.after.projectedMetrics.endOnHand + m.stockoutUnits);
  }
  assert.ok(before.projectedMetrics.slaChargebackEur > 0);
  assert.equal(after.projectedMetrics.slaChargebackEur, 0);
  assert.ok(after.customerAllocation.tiers[3].fillPct < before.customerAllocation.tiers[3].fillPct);
  assert.ok(profitGap(comparison) > 0);
});

test('Stress tests use only the opening estimate and cannot advance or reveal the actual market', () => {
  for (const scenarioId of ['fashion_weather_delay', 'red_sea_crisis']) {
    let game = createIbpGame({ scenarioId });
    for (let month = 0; month < 12; month++) {
      const original = JSON.stringify(game);
      const draft = { ...getDefaultMonthDecision(game), modelId: 'naive', salesWeightPct: 100, demandRegime: 'hybrid' };
      const pinned = { ...draft, modelId: 'ets', salesWeightPct: 5 };
      const blind = { ...game, get actualByFamily() { throw new Error('market is still hidden'); } };
      const comparison = comparePlans(blind, previewMonthPlan(blind, draft), { pinned });
      assert.equal(comparison.before.projectedMetrics.ebtEur, previewMonthPlan(game, pinned).projectedMetrics.ebtEur);
      for (const condition of CONDITIONS.filter(c => c.multiplier)) {
        const { before, after } = comparison.test(condition);
        assert.equal(before.projectedMetrics.demandUnits, after.projectedMetrics.demandUnits);
        assert.equal(after.projectedMetrics.orderedUnits, comparison.after.projectedMetrics.orderedUnits);
        for (const { projectedMetrics: m } of [before, after]) {
          assert.equal(m.ebtEur, Object.values(m.profitLines).reduce((a, b) => a + b, 0));
        }
      }
      assert.equal(JSON.stringify(game), original);
      game = commitIbpMonth(game, draft).game;
    }
  }
});

test('A first-month pin survives a reload and replays exactly like a separate close', () => {
  const storage = new Map();
  const sessions = () => createSessionStore(ALL_SCENARIOS, { storage: {
    setItem: (key, value) => storage.set(key, value), getItem: key => storage.get(key),
  } });
  const game = august(), decision = getDefaultMonthDecision(game);
  const pinned = { ...decision, npiGate: 'phased_focus', tailCutPct: 18, airChasePct: 7, proactiveOffloadPct: 15 };
  const { id: scenarioId } = game.scenario;
  sessions().save({ game, scenarioId, decision, seed: game.seed, depth: 'deep', comparison: { pinned } });
  const restored = sessions();
  assert.ok(restored.hasProgress(scenarioId));
  const saved = restored.load(scenarioId);
  const result = replayPinnedPlan(saved.game, saved.comparison.pinned);
  const { monthResult: other } = commitIbpMonth(game, pinned);
  assert.equal(result.planEbtEur, other.planEbtEur);
  assert.equal(result.ebtEur, other.player.ebtEur);
  assert.equal(result.serviceLevelPct, other.player.serviceLevelPct);
  assert.equal(result.workingCapitalEur, other.player.workingCapitalEur);
  assert.deepEqual(result.profitLines, other.actualProfit);
  assert.deepEqual(saved.game, game);
});
