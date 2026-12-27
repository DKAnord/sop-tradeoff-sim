import assert from 'node:assert/strict';
import test from 'node:test';
import { CASES, prepareCase } from '../src/engine/buying-case.mjs';
import { createIbpGame, commitIbpMonth, getDefaultMonthDecision, previewMonthPlan } from '../src/engine/ibp-cycle.mjs';
import { ALL_SCENARIOS } from '../src/engine/shocks.mjs';
import { generateDemandSeries, simulateSeason } from '../src/engine/model.mjs';
import { solvePareto } from '../src/engine/optimizer.mjs';
import { SEAT_IDS, buildSiloVisibleSignals, resolveRoleplayMonth } from '../src/engine/roleplay-silos.mjs';
import { createRoleplayController } from '../src/ui/roleplay-controller.mjs';

const sumLines = ledger => Object.values(ledger).reduce((a, b) => a + b, 0);

test('Forecast method and sales weight cannot move the actual demand used to score them', () => {
  for (const { id } of ALL_SCENARIOS) {
    let game = createIbpGame({ scenarioId: id });
    for (let month = 0; month < 12; month++) {
      const options = { ...getDefaultMonthDecision(game), tailCutPct: 20, prepackRatio: 'strict_prepack' };
      const results = game.currentArena.models.map(({ id: modelId }, i) => commitIbpMonth(game, {
        ...options, modelId, salesWeightPct: i * 25, autoDebias: i % 2 === 0,
      }));
      for (const { game: next, monthResult } of results) {
        assert.equal(monthResult.plannedOrders, next.human.cumOrdered - game.human.cumOrdered);
      }
      const values = f => new Set(results.map(({ monthResult }) => f(monthResult)));
      const label = `${id} month ${month}`;
      assert.equal(values(r => r.player.actualTotal).size, 1, label);
      assert.equal(values(r => r.demandUnits).size, 1, label);
      assert.equal(values(r => r.salesTotal).size, 1, label);
      assert.ok(values(r => r.player.consensusTotal).size > 1, label);
      for (const { monthResult: r } of results) {
        const shipped = Math.min(r.sellableUnits, r.shippingCapacity, r.demandUnits);
        assert.ok(Math.abs(r.demandUnits - shipped - r.stockoutUnits) <= 1, label);
        assert.equal(sumLines(r.planProfit), r.planEbtEur);
        assert.equal(sumLines(r.actualProfit), r.player.ebtEur);
      }
      game = results[0].game;
    }
  }
});

test('A 100% Sales plan stays fixed when the statistical model changes', () => {
  const game = createIbpGame({ scenarioId: 'fashion_balanced' });
  for (const tailCutPct of [0, 25]) {
    for (const autoDebias of [false, true]) {
      const plans = game.currentArena.models.map(({ id: modelId }) =>
        previewMonthPlan(game, { modelId, tailCutPct, salesWeightPct: 100, autoDebias }));
      assert.ok(new Set(plans.map(p => p.selectedModel.totalUnits)).size > 1);
      for (const plan of plans) {
        assert.deepEqual(plan.consensus.consensusByFamily, plans[0].consensus.consensusByFamily);
      }
    }
  }
});

test('The market, range-adjusted demand, orders at the chosen price and units sold remain distinct', () => {
  const opening = createIbpGame({ scenarioId: 'fashion_balanced' });
  const close = patch => commitIbpMonth(opening, patch).monthResult;
  const baseline = close({});
  const narrow = close({ tailCutPct: 30 });
  const discount = close({ tailCutPct: 30, markdownAction: 'targeted' });
  assert.equal(baseline.marketUnits, narrow.marketUnits);
  assert.ok(narrow.player.actualTotal < baseline.player.actualTotal);
  assert.equal(discount.player.actualTotal, narrow.player.actualTotal);
  assert.ok(discount.demandUnits > narrow.demandUnits);
});

test('The guided exercise uses identical markets, independent stock, and an exact earnings bridge', () => {
  const first = { salesWeightPct: 75 };
  const revised = { salesWeightPct: 40, proactiveOffloadPct: 15 };
  for (const id of Object.keys(CASES)) {
    const season = prepareCase(id);
    const { before: a, after: b, isolated } = season.compare(first, revised);
    assert.equal(isolated.length, 2);
    for (const change of isolated) {
      const replay = season.compare(first, { ...first, [change.key]: change.value });
      assert.equal(change.year, replay.after.year.profit - a.year.profit);
      assert.equal(change.august, replay.after.months[0].profit - a.months[0].profit);
    }
    assert.deepEqual(a.months.map(m => m.demand), b.months.map(m => m.demand));
    const start = createIbpGame({ scenarioId: id });
    const run = commitIbpMonth(start, { ...getDefaultMonthDecision(start), ...first });
    assert.equal(season.project(first).ordered, run.game.human.cumOrdered);
    assert.equal(a.months[0].plan, season.project(first).profit);
    assert.equal(b.months[0].plan, season.project(revised).profit);
    assert.notEqual(a.months[0].closing, b.months[0].closing);
    for (const branch of [a, b]) {
      assert.equal(sumLines(branch.year.ledger), branch.year.profit);
      assert.equal(branch.months.reduce((sum, m) => sum + m.profit, 0), branch.year.profit);
    }
    const { before: same, after: repeat } = season.compare(first, first);
    assert.deepEqual(a, same);
    assert.deepEqual(same, repeat);
  }
});

test('Warehouse diversion compares against the handling bill without diversion, even below capacity', () => {
  let game = createIbpGame({ scenarioId: 'fashion_balanced' });
  for (let i = 0; i <= 6; i++) {
    const plan = pct => previewMonthPlan(game, { ...getDefaultMonthDecision(game), proactiveOffloadPct: pct }).fashionTelemetry.fashionFlow;
    const base = plan(0);
    const routed = plan(15);
    assert.equal(routed.proactiveSavingsVsReactiveEur, base.manualOverflowCostEur - routed.manualOverflowCostEur);
    if (i === 0) assert.ok(routed.proactiveSavingsVsReactiveEur > 0);
    if (i === 6) assert.ok(routed.proactiveSavingsVsReactiveEur < 0);
    game = commitIbpMonth(game, getDefaultMonthDecision(game)).game;
  }
});

test('Every department previews the exact merged plan, including vacant seats', () => {
  const game = createIbpGame({ scenarioId: 'fashion_balanced' });
  for (const id of SEAT_IDS) {
    const local = { salesWeightPct: 90, autoDebias: true, skuClearancePct: 30, proactiveOffloadPct: 15 };
    const peerDrafts = { operations: { patch: { pullForwardPct: 12 } } };
    const signals = buildSiloVisibleSignals(id, game, local, { peerDrafts, fogActive: false });
    const { monthResult } = resolveRoleplayMonth(game, { ...peerDrafts, [id]: local }, { fogActive: false });
    assert.equal(signals.fullPreview.projectedMetrics.ebtEur, monthResult.planEbtEur);
    assert.equal(signals.fullPreview.consensus.totalConsensusUnits, monthResult.player.consensusTotal);
    for (const seat of monthResult.roleplayReport.seatReports) {
      assert.deepEqual(signals.resolvedSeats[seat.seatId].patch, seat.patch);
    }
  }
});

test('A spectator sees the shared plan without submitting a default over another department', () => {
  const game = createIbpGame({ scenarioId: 'fashion_balanced' });
  for (const peerDrafts of [{}, { sales: { patch: { salesWeightPct: 90 } } }]) {
    const preview = buildSiloVisibleSignals('sales', game, null, { peerDrafts, fogActive: false });
    const close = resolveRoleplayMonth(game, peerDrafts, { fogActive: false }).monthResult;
    assert.equal(preview.fullPreview.projectedMetrics.ebtEur, close.planEbtEur);
  }
});

test('A workshop participant joining after a visibility change inherits the same company state', () => {
  const config = { scenarioId: 'fashion_balanced', seed: 2027 };
  let game = createIbpGame(config);
  const roleHistory = [true, false, false, true].map((fogWasActive, idx) => {
    const patches = { sales: { salesWeightPct: idx * 15 }, logistics: { proactiveOffloadPct: 20 } };
    game = resolveRoleplayMonth(game, patches, { fogActive: fogWasActive }).game;
    return { patches, fogWasActive };
  });
  const controller = createRoleplayController();
  const joined = controller.enterMultiplayerRoom({ config, roleHistory }, 'guest', { targetMonth: game.monthIndex });
  assert.deepEqual(joined.human, game.human);
  assert.deepEqual(joined.historyByFamily, game.historyByFamily);
});

test('Sandbox forecast changes cannot move demand, including after a range cut', () => {
  const demandSeries = generateDemandSeries();
  const actual = forecast => simulateSeason({ tailCutPct: 25 }, {
    demandSeries: { ...demandSeries, forecast }, includeMonthly: true,
  }).monthly.map(r => r.demand);
  assert.deepEqual(actual(demandSeries.forecast), actual(demandSeries.forecast.map(n => n * 1.5)));
});

test('Every sandbox recommendation reproduces the advertised result with the active assumptions', () => {
  const levers = { policyMaturity: 'l3_dynamic', demandRegime: 'hybrid', censoredHistory: true, tailCutPct: 15, salesBiasPct: 22 };
  const solved = solvePareto(levers);
  for (const candidate of [solved.balanced, solved.lowCarbon, solved.maxEbt]) {
    const { safetyWeeks, markdownWeek, airChasePct } = candidate;
    const { kpis } = simulateSeason({ ...levers, safetyWeeks, markdownWeek, airChasePct, autoDebias: true });
    for (const k of ['ebtEur', 'serviceLevelPct', 'balancedScore', 'co2Tonnes']) assert.equal(candidate[k], kpis[k]);
  }
});
