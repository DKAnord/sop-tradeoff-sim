import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSupplyConstraints, PUSHBACK_IDS } from '../src/engine/supply-network.mjs';
import { computeZeroPlugBridge, runExecutiveDebate } from '../src/engine/finance-bridge.mjs';
import { getShockForMonth, getScenario } from '../src/engine/shocks.mjs';

test('supply graph renders 4 tiers, 9 nodes, valid edges, and detects peak hub bottleneck', () => {
  const res = evaluateSupplyConstraints({
    consensusByFamily: { core: 30_000, seasonal: 26_000, hero: 16_000 },
    onHandByFamily: { core: 22_000, seasonal: 20_000, hero: 12_000 },
    leadTimeDays: 42,
    airChasePct: 14,
    hubShiftPct: 0,
    pullForwardPct: 0,
    carbonPriceEur: 95,
    frozenCommitmentUnits: 62_000,
  });

  assert.equal(res.graph.nodes.length, 9);
  assert.deepEqual([...new Set(res.graph.nodes.map((n) => n.tier))].sort(), [1, 2, 3, 4]);
  assert.ok(res.graph.edges.length >= 12);
  const nodeIds = new Set(res.graph.nodes.map((n) => n.id));
  for (const e of res.graph.edges) {
    assert.ok(nodeIds.has(e.from) && nodeIds.has(e.to), `dangling edge ${e.from}->${e.to}`);
    assert.ok(Number.isFinite(e.flowUnits) && e.flowUnits >= 0);
    assert.ok(['ok', 'amber', 'red'].includes(e.status));
  }
  assert.equal(res.hasPushback, true);
  assert.equal(res.pushbackSeverity, 'red');
  assert.ok(res.peakHubUtilPct >= 100);
  assert.ok(res.pushbackReasons.length >= 1);
  assert.ok(res.frozenChurnUnits > 0);
  assert.ok(res.frozenChurnTaxEur > 0);
  assert.deepEqual(res.pushbackOptions.map((o) => o.id), [...PUSHBACK_IDS]);
});

test('ops pushback responses and hub rebalancing genuinely relieve bottlenecks', () => {
  const congestedShock = getShockForMonth(getScenario('red_sea'), 6);
  const unmitigated = evaluateSupplyConstraints({
    totalConsensusUnits: 62_000,
    leadTimeDays: 38,
    airChasePct: 4,
    hubShiftPct: 0,
    pullForwardPct: 0,
    shock: congestedShock,
  });
  const rebalanced = evaluateSupplyConstraints({
    totalConsensusUnits: 62_000,
    leadTimeDays: 38,
    airChasePct: 4,
    hubShiftPct: 16,
    pullForwardPct: 14,
    shock: congestedShock,
    opsResponseId: 'rebalance_smooth',
  });
  const airFlex = evaluateSupplyConstraints({
    totalConsensusUnits: 62_000,
    leadTimeDays: 38,
    airChasePct: 4,
    shock: congestedShock,
    opsResponseId: 'air_nearshore',
  });

  assert.ok(rebalanced.peakHubUtilPct < unmitigated.peakHubUtilPct);
  assert.ok(airFlex.co2Tonnes > rebalanced.co2Tonnes);
  assert.ok(unmitigated.pushbackOptions.find((o) => o.id === 'ration_defer').trustDelta < 0);
  assert.ok(unmitigated.pushbackOptions.find((o) => o.id === 'ration_defer').fillRateDeltaPp <= 0);
});

test('Zero-Plug PVM Bridge maintains exact |residualEur| < 1e-6 across extremes', () => {
  const pairs = [
    [
      { unitsSold: 50_000, revenueEur: 2_110_000, cogsEur: 900_000, freightEur: 55_000, carbonCostEur: 3_500, holdingEur: 20_000, stockoutPenaltyEur: 0, liquidationLossEur: 0, churnAndOpsEur: 0, fixedOpexEur: 740_000 },
      { unitsSold: 53_400, revenueEur: 2_198_420, cogsEur: 961_200, freightEur: 112_800, carbonCostEur: 14_250, holdingEur: 29_400, stockoutPenaltyEur: 8_120, liquidationLossEur: 21_500, churnAndOpsEur: 38_900, fixedOpexEur: 740_000 },
    ],
    [
      { unitsSold: 62_000, revenueEur: 2_616_000, cogsEur: 1_116_000, freightEur: 68_000, carbonCostEur: 4_100, holdingEur: 24_000, stockoutPenaltyEur: 0, liquidationLossEur: 0, churnAndOpsEur: 0, fixedOpexEur: 740_000 },
      { unitsSold: 41_200, revenueEur: 1_512_117, cogsEur: 741_600, freightEur: 194_333, carbonCostEur: 31_777, holdingEur: 44_211, stockoutPenaltyEur: 135_200, liquidationLossEur: 185_000, churnAndOpsEur: 96_000, fixedOpexEur: 760_000 },
    ],
  ];

  for (const [budgetBaseline, planMetrics] of pairs) {
    const bridge = computeZeroPlugBridge({ budgetBaseline, planMetrics });
    assert.ok(Math.abs(bridge.residualEur) < 1e-6, `residualEur too high: ${bridge.residualEur}`);
    assert.equal(bridge.steps[0].kind, 'start');
    assert.equal(bridge.steps.at(-1).kind, 'end');
    assert.equal(bridge.steps.at(-1).runningEur, bridge.planEbtEur);
    const sumDeltas = bridge.steps.slice(1, -1).reduce((s, st) => s + st.deltaEur, 0);
    assert.equal(bridge.budgetEbtEur + sumDeltas, bridge.planEbtEur);
  }
});

test('runExecutiveDebate returns 4 C-Suite personas and 3 Pareto-ranked packages', () => {
  const constraints = evaluateSupplyConstraints({
    totalConsensusUnits: 68_000,
    airChasePct: 22,
    carbonPriceEur: 130,
  });
  const bridge = computeZeroPlugBridge({
    budgetBaseline: { unitsSold: 50_000, revenueEur: 2_110_000, cogsEur: 900_000, freightEur: 55_000, carbonCostEur: 3_500, holdingEur: 20_000, stockoutPenaltyEur: 0, liquidationLossEur: 0, churnAndOpsEur: 0, fixedOpexEur: 740_000 },
    planMetrics: { unitsSold: 49_000, revenueEur: 2_050_000, cogsEur: 882_000, freightEur: 165_000, carbonCostEur: 28_000, holdingEur: 30_000, stockoutPenaltyEur: 22_000, liquidationLossEur: 0, churnAndOpsEur: 45_000, fixedOpexEur: 740_000 },
  });
  const debate = runExecutiveDebate({
    planMetrics: { ebtEur: bridge.planEbtEur, serviceLevelPct: 92.4, co2Tonnes: constraints.co2Tonnes, co2PerUnitKg: 1.9 },
    constraints,
    consensusMeta: { biasWarningPct: 9.5, nextTrust: 64 },
    bridge,
  });

  assert.deepEqual(debate.personas.map((p) => p.role), ['CFO', 'CSCO', 'CCO', 'CSO']);
  for (const p of debate.personas) {
    assert.ok(['approve', 'caution', 'block'].includes(p.stance));
    assert.ok(Number.isFinite(p.score) && p.score >= 0 && p.score <= 100);
    assert.ok(p.headline && p.concern);
  }
  assert.equal(debate.packages.length, 3);
  assert.ok(debate.packages.some((pkg) => pkg.id === debate.recommendedPackageId));
  for (const pkg of debate.packages) {
    assert.ok(Number.isFinite(pkg.projectedEbtEur));
    assert.ok(Number.isFinite(pkg.projectedHubPeakPct));
    assert.ok(Number.isFinite(pkg.projectedFillPct));
    assert.ok(Number.isFinite(pkg.projectedCo2Tonnes));
    assert.ok(Number.isFinite(pkg.projectedScore));
  }
});
