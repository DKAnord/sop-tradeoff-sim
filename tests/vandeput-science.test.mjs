import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEMAND_REGIME_CATALOG,
  DEMAND_REGIME_IDS,
  POLICY_MATURITY_CATALOG,
  POLICY_MATURITY_IDS,
  computeEconomicServiceTarget,
  computeRegimeOrderJumpDemo,
} from '../src/engine/inventory-science.mjs';
import {
  DEFAULT_LEVERS,
  generateDemandSeries,
  normalizeLevers,
  runVn2Replay,
  simulateSeason,
} from '../src/engine/model.mjs';
import { evaluateSupplyConstraints } from '../src/engine/supply-network.mjs';
import {
  commitIbpMonth,
  createIbpGame,
  evaluateIbpGame,
  getDefaultMonthDecision,
  previewMonthPlan,
} from '../src/engine/ibp-cycle.mjs';

test('catalog metadata and economic service targets (α* & Newsvendor CR*) follow Vandeput (2020)', () => {
  assert.deepEqual(DEMAND_REGIME_IDS, ['lost_sales', 'backorder', 'hybrid']);
  assert.deepEqual(POLICY_MATURITY_IDS, ['default', 'l1_static', 'l2_error', 'l3_dynamic']);
  assert.equal(DEMAND_REGIME_CATALOG.lost_sales.backlogCarryShare, 0);
  assert.equal(DEMAND_REGIME_CATALOG.backorder.backlogCarryShare, 1.0);
  assert.equal(DEMAND_REGIME_CATALOG.hybrid.backlogCarryShare, 0.5);
  assert.equal(POLICY_MATURITY_CATALOG.l3_dynamic.shortLabel, 'L3 Dynamic');

  const ls = computeEconomicServiceTarget({ demandRegime: 'lost_sales', leadTimeDays: 34 });
  const bo = computeEconomicServiceTarget({ demandRegime: 'backorder', leadTimeDays: 34 });
  const hy = computeEconomicServiceTarget({ demandRegime: 'hybrid', leadTimeDays: 34 });

  assert.equal(ls.sixDrivers.length, 6);
  assert.ok(bo.alphaBackorderPct > ls.newsvendorCriticalRatioPct);
  assert.equal(bo.recommendedTargetPct, bo.alphaBackorderPct);
  assert.equal(ls.recommendedTargetPct, ls.newsvendorCriticalRatioPct);
  const expectedHybrid = Number((((bo.alphaBackorderPct + ls.newsvendorCriticalRatioPct) / 2)).toFixed(1));
  assert.ok(Math.abs(hy.recommendedTargetPct - expectedHybrid) <= 0.1);
  assert.ok(ls.overageEur > 0 && ls.underageEur > 0 && ls.riskHorizonMonths > 2);

  // Longer lead time increases risk horizon L+R and lowers Newsvendor CR*
  const longLt = computeEconomicServiceTarget({ demandRegime: 'lost_sales', leadTimeDays: 70 });
  assert.ok(longLt.riskHorizonMonths > ls.riskHorizonMonths);
  assert.ok(longLt.overageEur > ls.overageEur);
  assert.ok(longLt.newsvendorCriticalRatioPct < ls.newsvendorCriticalRatioPct);

  const demo = computeRegimeOrderJumpDemo({ baseDemand: 100, spikeUnits: 65, initialStock: 100, demandRegime: 'backorder' });
  assert.equal(demo.lostSalesNextOrder, 100);
  assert.equal(demo.backorderNextOrder, 165);
  assert.equal(demo.hybridNextOrder, 133);
  assert.equal(demo.orderJumpDelta, 65);
  assert.match(demo.explanation, /165/);
});

test('Sandbox demand regimes: lost_sales default stays exact, backorder & hybrid trigger order jump with exact conservation', () => {
  const normBad = normalizeLevers({ demandRegime: 'bogus', policyMaturity: 'invalid', censoredHistory: 0 });
  assert.equal(normBad.demandRegime, 'lost_sales');
  assert.equal(normBad.policyMaturity, 'default');
  assert.equal(normBad.censoredHistory, false);

  // Construct a sharp unbuffered demand spike in month 2 (with headroom on material cap so order jump is uncapped)
  const baseSeries = generateDemandSeries(2026, 20);
  const spikedSeries = {
    forecast: [...baseSeries.forecast],
    actual: baseSeries.actual.map((v, i) => (i === 2 ? Math.round(v * 1.65) : v)),
  };
  const tight = { ...DEFAULT_LEVERS, airChasePct: 0, safetyWeeks: 1.5, leadTimeDays: 34, materialCapPct: 115 };
  const ls = simulateSeason({ ...tight, demandRegime: 'lost_sales' }, { seed: 2026, demandSeries: spikedSeries });
  const bo = simulateSeason({ ...tight, demandRegime: 'backorder' }, { seed: 2026, demandSeries: spikedSeries });
  const hy = simulateSeason({ ...tight, demandRegime: 'hybrid' }, { seed: 2026, demandSeries: spikedSeries });

  for (const sim of [ls, bo, hy]) {
    assert.ok(sim.conservation.residual < 1e-5, `residual too high: ${sim.conservation.residual}`);
    assert.ok(Number.isFinite(sim.kpis.ebtEur));
    assert.ok(Number.isFinite(sim.kpis.totalBackorderedUnits));
  }

  assert.equal(ls.kpis.totalBackorderedUnits, 0);
  assert.equal(ls.kpis.endBacklogUnits, 0);
  assert.ok(bo.kpis.totalBackorderedUnits > hy.kpis.totalBackorderedUnits);
  assert.ok(hy.kpis.totalBackorderedUnits > 0);
  assert.ok(bo.monthly[2].backlog > 0);
  assert.ok(bo.monthly[2].backorderFeeEur > 0);

  // Ch. 6 order jump in the month immediately after the stockout spike (month 3)
  const orderAfterLs = ls.monthly[3].oceanOrder + ls.monthly[3].airOrder;
  const orderAfterHy = hy.monthly[3].oceanOrder + hy.monthly[3].airOrder;
  const orderAfterBo = bo.monthly[3].oceanOrder + bo.monthly[3].airOrder;
  assert.ok(orderAfterBo > orderAfterHy, `expected BO order (${orderAfterBo}) > Hybrid (${orderAfterHy})`);
  assert.ok(orderAfterHy > orderAfterLs, `expected Hybrid order (${orderAfterHy}) > Lost Sales (${orderAfterLs})`);
});

test('Sandbox policy maturity (L1/L2/L3) & fast 21-point VN2 replay produce finite cost curves', () => {
  const t0 = performance.now();
  const replay = runVn2Replay({ ...DEFAULT_LEVERS, airChasePct: 4, demandVolatility: 26 }, { seed: 2026 });
  const elapsed = performance.now() - t0;

  assert.deepEqual(replay.coverWeeks, [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(elapsed < 250, `VN2 replay too slow: ${elapsed.toFixed(1)}ms`);
  for (const mat of ['l1_static', 'l2_error', 'l3_dynamic']) {
    assert.equal(replay.series[mat].length, 7);
    assert.ok(replay.bestByMaturity[mat]);
    for (const pt of replay.series[mat]) {
      assert.equal(pt.totalInvCostEur, pt.holdingEur + pt.shortageEur + pt.liquidationEur);
      assert.ok(Number.isFinite(pt.ebtEur) && Number.isFinite(pt.serviceLevelPct));
    }
  }
  assert.equal(
    replay.l3SavingsVsL1Eur,
    replay.bestByMaturity.l1_static.totalInvCostEur - replay.bestByMaturity.l3_dynamic.totalInvCostEur,
  );
  assert.equal(
    replay.l3EbtGainVsL1Eur,
    replay.bestByMaturity.l3_dynamic.ebtEur - replay.bestByMaturity.l1_static.ebtEur,
  );
  assert.ok(replay.economicTarget && replay.economicTarget.sixDrivers.length === 6);

  // Verify conservation across all maturity levels
  for (const mat of ['l1_static', 'l2_error', 'l3_dynamic']) {
    const sim = simulateSeason({ ...DEFAULT_LEVERS, policyMaturity: mat, safetyWeeks: 3.5 }, { seed: 2026 });
    assert.ok(sim.conservation.residual < 1e-5, `${mat} residual: ${sim.conservation.residual}`);
  }
});

test('Sandbox censoredHistory triggers stockout poisoning spiral and tracks lost signal', () => {
  const baseSeries = generateDemandSeries(2026, 22);
  const spikedSeries = {
    forecast: [...baseSeries.forecast],
    actual: baseSeries.actual.map((v, i) => (i === 1 || i === 2 ? Math.round(v * 1.9) : v)),
  };
  const tight = { ...DEFAULT_LEVERS, airChasePct: 0, safetyWeeks: 1.5, leadTimeDays: 38 };
  const trueHist = simulateSeason({ ...tight, censoredHistory: false }, { seed: 2026, demandSeries: spikedSeries });
  const censored = simulateSeason({ ...tight, censoredHistory: true }, { seed: 2026, demandSeries: spikedSeries });

  assert.ok(censored.conservation.residual < 1e-5);
  assert.equal(trueHist.kpis.censoredMonths, 0);
  assert.equal(trueHist.kpis.cumulativeLostSignalUnits, 0);
  assert.ok(censored.kpis.censoredMonths >= 1);
  assert.ok(censored.kpis.cumulativeLostSignalUnits > 0);
  assert.ok(censored.monthly[5].planForecast < trueHist.monthly[5].planForecast, 'poisoned forecast must drop below true plan');
  assert.ok(Number.isFinite(censored.kpis.apparentAccuracyPct));
});

test('supply-network honors backlog order jump and policy maturity modes', () => {
  const baseDef = evaluateSupplyConstraints({ totalConsensusUnits: 52_000, onHandByFamily: { core: 14_000, seasonal: 11_000, hero: 6_000 } });
  const withBacklog = evaluateSupplyConstraints({
    totalConsensusUnits: 52_000, onHandByFamily: { core: 14_000, seasonal: 11_000, hero: 6_000 },
    backlogUnits: 6_000,
  });
  assert.equal(withBacklog.rawOrder - baseDef.rawOrder, 6_000);

  const l1 = evaluateSupplyConstraints({
    totalConsensusUnits: 62_000, onHandByFamily: { core: 10_000, seasonal: 8_000, hero: 5_000 },
    policyMaturity: 'l1_static', monthIdx: 8,
  });
  const l2 = evaluateSupplyConstraints({
    totalConsensusUnits: 62_000, onHandByFamily: { core: 10_000, seasonal: 8_000, hero: 5_000 },
    policyMaturity: 'l2_error', monthIdx: 8, horizonRmseUnits: 14_000,
  });
  const l3Peak = evaluateSupplyConstraints({
    totalConsensusUnits: 62_000, onHandByFamily: { core: 10_000, seasonal: 8_000, hero: 5_000 },
    policyMaturity: 'l3_dynamic', monthIdx: 8,
  });
  const l3Drain = evaluateSupplyConstraints({
    totalConsensusUnits: 62_000, onHandByFamily: { core: 10_000, seasonal: 8_000, hero: 5_000 },
    policyMaturity: 'l3_dynamic', monthIdx: 11,
  });
  assert.ok(l3Peak.rawOrder > l1.rawOrder, 'L3 pre-peak must ramp higher than flat L1');
  assert.ok(l3Peak.rawOrder > l3Drain.rawOrder, 'L3 Dec drain must order less than pre-peak ramp');
  assert.ok(l2.rawOrder > l1.rawOrder, 'L2 risk-horizon RMSE buffer must exceed flat L1');
});

test('6-Stage IBP full 12-month runs for backorder, hybrid, l3_dynamic & censoredHistory preserve Zero-Plug Bridge and conservation', () => {
  const configs = [
    { demandRegime: 'backorder', policyMaturity: 'l3_dynamic', censoredHistory: false },
    { demandRegime: 'hybrid', policyMaturity: 'l2_error', censoredHistory: false },
    { demandRegime: 'lost_sales', policyMaturity: 'l1_static', censoredHistory: false },
  ];

  for (const cfg of configs) {
    let g = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
    let sawBacklog = false;
    while (!g.finished) {
      const dec = { ...getDefaultMonthDecision(g), airChasePct: 0, ...cfg };
      const prev = previewMonthPlan(g, dec);
      assert.ok(Math.abs(prev.bridge.residualEur) < 1e-6, `Bridge plug in ${cfg.demandRegime}/${cfg.policyMaturity} m${g.monthIndex}: ${prev.bridge.residualEur}`);
      assert.ok(prev.inventoryScience, 'preview must expose inventoryScience');
      assert.equal(prev.inventoryScience.demandRegime, cfg.demandRegime);
      assert.equal(prev.inventoryScience.policyMaturity, cfg.policyMaturity);
      assert.equal(prev.inventoryScience.economicTarget.sixDrivers.length, 6);
      assert.equal(prev.inventoryScience.orderJumpDemo.orderJumpDelta, 65);
      const res = commitIbpMonth(g, dec);
      if ((res.monthResult.nextBacklogUnits || 0) > 0) sawBacklog = true;
      g = res.game;
    }
    const review = evaluateIbpGame(g);
    assert.ok(review.conservation.residual < 1e-5, `IBP conservation residual for ${cfg.demandRegime}/${cfg.policyMaturity}: ${review.conservation.residual}`);
    if (cfg.demandRegime !== 'lost_sales') {
      assert.ok(sawBacklog, `Expected active backlog at least once in red_sea_crisis under ${cfg.demandRegime}`);
    }
  }

  // Test 6-Stage IBP censoredHistory poisoning loop directly
  let gCens = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  let poisonedFound = false;
  for (let m = 0; m < 10; m += 1) {
    const dec = { ...getDefaultMonthDecision(gCens), airChasePct: 0, censoredHistory: true, demandRegime: 'lost_sales' };
    const prevTrueHistSum = gCens.actualByFamily[m].core + gCens.actualByFamily[m].seasonal + gCens.actualByFamily[m].hero;
    const res = commitIbpMonth(gCens, dec);
    gCens = res.game;
    const lastHistSum = gCens.historyByFamily.core.at(-1).units
      + gCens.historyByFamily.seasonal.at(-1).units
      + gCens.historyByFamily.hero.at(-1).units;
    if (res.monthResult.stockoutUnits > 0) {
      assert.ok(lastHistSum < prevTrueHistSum, `Expected censored history (${lastHistSum}) < true demand (${prevTrueHistSum}) after stockout in m${m}`);
      poisonedFound = true;
    }
  }
  assert.ok(poisonedFound, 'Expected at least one stockout month in red_sea_crisis to trigger censoredHistory poisoning');
  assert.ok(gCens.human.censoredMonthsCount >= 1);
  assert.ok(gCens.human.cumulativeLostSignalUnits > 0);
  assert.ok(Number.isFinite(gCens.human.apparentAccuracyPct));
});
