import test from 'node:test';
import assert from 'node:assert/strict';

import { computeConsensusDemand, generateSalesInputs } from '../src/engine/demand-consensus.mjs';
import { runForecastArena } from '../src/engine/forecast-models.mjs';
import { computeZeroPlugBridge, runExecutiveDebate } from '../src/engine/finance-bridge.mjs';
import { buildBudgetBaseline, buildIbpCoaching, computeMonthPnl } from '../src/engine/game-eval.mjs';
import {
  commitIbpMonth, createIbpGame, evaluateIbpGame, getDefaultMonthDecision, previewMonthPlan,
} from '../src/engine/ibp-cycle.mjs';
import { buildDecisionPostMortem } from '../src/engine/ibp-helpers.mjs';
import { getScenario, SCENARIOS } from '../src/engine/shocks.mjs';
import { evaluateSupplyConstraints } from '../src/engine/supply-network.mjs';

test('canonical Late-Churn figure matches exactly across Stage 3, 4, 5, Insights & Family table', () => {
  for (const sc of SCENARIOS) {
    let game = createIbpGame({ scenarioId: sc.id, seed: sc.defaultSeed });
    while (!game.finished) {
      const dec = { ...getDefaultMonthDecision(game), salesWeightPct: 45, autoDebias: true };
      const preview = previewMonthPlan(game, dec);
      const { game: next, monthResult } = commitIbpMonth(game, dec);
      assert.equal(preview.constraints.frozenChurnTaxEur, preview.constraints.lateChurnTaxEur);
      assert.equal(preview.projectedMetrics.lateChurnTaxEur, preview.constraints.frozenChurnTaxEur);
      assert.equal(monthResult.player.churnTaxEur, preview.constraints.frozenChurnTaxEur);
      game = next;
    }
    const r = evaluateIbpGame(game);
    const vsChurn = Math.round(r.vintageSummary.lateChurnTaxEur);
    const logChurn = r.monthlyLog.reduce((s, m) => s + m.churnTaxEur, 0);
    const famChurn = Math.round(r.vintageSummary.familyAccountability.reduce((s, f) => s + f.churnTaxEur, 0));
    assert.equal(r.player.totalChurnTaxEur, vsChurn);
    assert.equal(r.player.lateChurnTaxEur, vsChurn);
    assert.equal(logChurn, vsChurn);
    assert.equal(famChurn, vsChurn);
    const churnInsight = r.insights.find((s) => /Late-churn taxes/i.test(s));
    if (churnInsight) {
      assert.ok(churnInsight.includes(`€${Math.round(vsChurn / 1000)}k`), `Insight churn mismatch: ${churnInsight}`);
    }
  }
});

test('forecast arena prevents naive dominance, exposes ensemble weights & separates prior actuals', () => {
  let naiveWins = 0;
  let totalMonths = 0;
  for (const sc of SCENARIOS) {
    let game = createIbpGame({ scenarioId: sc.id, seed: sc.defaultSeed });
    while (!game.finished) {
      const p = previewMonthPlan(game, getDefaultMonthDecision(game));
      if (p.arena.recommendedModelId === 'naive') naiveWins += 1;
      totalMonths += 1;
      const ens = p.arena.models.find((m) => m.id === 'ensemble');
      assert.ok(ens.ensembleWeights && p.arena.ensembleWeightsByFamily);
      const wSum = ens.ensembleWeights.ets + ens.ensembleWeights.damped + ens.ensembleWeights.ml_driver;
      assert.ok(Math.abs(wSum - 1) < 0.02, `bad ensemble weight sum: ${wSum}`);
      for (const b of ens.bandByMonth) {
        assert.equal(b.actual, null);
        assert.ok(b.priorYrActual > 0 && b.prior2YrAvg > 0);
        assert.equal(b.seasonalNaive, b.naive);
      }
      game = commitIbpMonth(game, getDefaultMonthDecision(game)).game;
    }
  }
  assert.ok(naiveWins / totalMonths < 0.2, `naive dominated too often: ${naiveWins}/${totalMonths}`);
  const standalone = runForecastArena({ monthIdx: 3, seed: 2026 });
  assert.ok(standalone.ensembleWeightsByFamily.core);
});

test('trueSignalPct correlates meaningfully with realized demand in actualByFamily', () => {
  const game = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  let ecomErrSum = 0;
  let salesErrSum = 0;
  for (let m = 0; m < 12; m += 1) {
    const base = { core: 1000, seasonal: 1000, hero: 1000 };
    const si = generateSalesInputs({ statByFamily: base, monthIdx: m, scenarioId: game.scenario.id, seed: game.seed });
    const ecom = si.proposals.find((p) => p.stakeholderId === 'ecom_lead');
    const vp = si.proposals.find((p) => p.stakeholderId === 'sales_vp');
    ecomErrSum += Math.abs(ecom.deltaPct - ecom.trueSignalPct);
    salesErrSum += Math.abs(vp.deltaPct - vp.trueSignalPct);
  }
  assert.ok(ecomErrSum < salesErrSum * 0.45, `ecom signal (${ecomErrSum}) should be much cleaner than sales vp (${salesErrSum})`);
});

test('family bias masking, anti-pattern scoring, trust incentives & coaching work honestly', () => {
  const stat = { core: 24_000, seasonal: 18_000, hero: 10_000 };
  const proposals = [
    { stakeholderId: 'ka_dir', familyId: 'core', statUnits: 24_000, salesUnits: 21_840, deltaPct: -9, evidenceQuality: 'weak', trueSignalPct: 0, historicalBiasPct: -6.5, historicalFvaPp: -1.1 },
    { stakeholderId: 'ecom_lead', familyId: 'seasonal', statUnits: 18_000, salesUnits: 20_340, deltaPct: 13, evidenceQuality: 'strong', trueSignalPct: 11, historicalBiasPct: 2.8, historicalFvaPp: 3.6 },
    { stakeholderId: 'sales_vp', familyId: 'hero', statUnits: 10_000, salesUnits: 12_500, deltaPct: 25, evidenceQuality: 'weak', trueSignalPct: 0, historicalBiasPct: 12.5, historicalFvaPp: -2.4 },
  ];
  const masked = computeConsensusDemand({ statByFamily: stat, proposals, salesWeightPct: 100, autoDebias: false, currentTrust: 70 });
  assert.equal(masked.hasBiasOffsetMasking, true);
  assert.equal(masked.biasSeverity, 'red');
  assert.ok(masked.maxAbsFamilyBiasPct >= 20);
  assert.ok(masked.trustDelta < 0, `unaudited 100% weak Sales must lose trust, got ${masked.trustDelta}`);

  const audited = computeConsensusDemand({
    statByFamily: stat, proposals, salesWeightPct: 100, autoDebias: false,
    auditedIds: ['ka_dir', 'ecom_lead', 'sales_vp'], currentTrust: 70,
  });
  assert.ok(audited.trustDelta > masked.trustDelta, `auditing must not score worse than skipping: ${audited.trustDelta} vs ${masked.trustDelta}`);

  const zeroWeight = computeConsensusDemand({ statByFamily: stat, proposals, salesWeightPct: 0, autoDebias: true, currentTrust: 70 });
  assert.match(zeroWeight.fvaRiskNote, /0% Sales weight/i);
  assert.doesNotMatch(zeroWeight.fvaRiskNote, /clipped/i);

  let badGame = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  while (!badGame.finished) {
    badGame = commitIbpMonth(badGame, { salesWeightPct: 100, autoDebias: false, opsResponseId: 'overtime_3pl' }).game;
  }
  const badRev = evaluateIbpGame(badGame);
  assert.ok(badRev.player.balancedScore < badRev.bot.balancedScore - 20);
  assert.notEqual(badRev.rank, 'S');
  assert.notEqual(badRev.rank, 'S+');
  assert.equal(badRev.archetype, 'Optimism Victim');
  assert.ok(badRev.insights.some((s) => /liquidated|WC/i.test(s)));

  const debiasOnInsights = buildIbpCoaching(
    { ...badRev.player, totalLiquidated: 0, peakWorkingCapitalEur: 1_500_000 },
    { ...badRev.bot, peakWorkingCapitalEur: 1_500_000 },
    badRev.monthlyLog.map((m) => ({ ...m, autoDebias: true })),
    badRev.decisionLog,
    { consensusFvaPp: -1.5, lateChurnTaxEur: 250_000 },
  );
  assert.ok(debiasOnInsights.every((s) => !/enable Auto-Debias/i.test(s)));
});

test('ration_defer trustDelta is applied in advanceActor', () => {
  let gRation = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  let gRebal = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let m = 0; m < 6; m += 1) {
    const base = { salesWeightPct: 0, autoDebias: true, auditedIds: ['sales_vp', 'ecom_lead', 'ka_dir'] };
    gRation = commitIbpMonth(gRation, { ...base, opsResponseId: 'ration_defer' }).game;
    gRebal = commitIbpMonth(gRebal, { ...base, opsResponseId: 'rebalance_smooth' }).game;
  }
  assert.ok(gRation.human.trust < gRebal.human.trust - 25, `expected ration_defer trust << rebalance: ${gRation.human.trust} vs ${gRebal.human.trust}`);
});

test('SAF airDistanceScale cuts air CO2e and persists in IBP mode', () => {
  let g = createIbpGame({ scenarioId: 'eu_carbon_crunch', seed: 9015 });
  for (let m = 0; m < 2; m += 1) g = commitIbpMonth(g, getDefaultMonthDecision(g)).game;
  const pPay = previewMonthPlan(g, { airChasePct: 15, shockOptionId: 'pay_ets' });
  const pSaf = previewMonthPlan(g, { airChasePct: 15, shockOptionId: 'saf_book' });
  assert.equal(pSaf.constraints.co2Tonnes, pSaf.projectedMetrics.co2Tonnes);
  assert.ok(pSaf.constraints.co2Tonnes < pPay.constraints.co2Tonnes - 10, `SAF failed to cut CO2e: ${pSaf.constraints.co2Tonnes} vs ${pPay.constraints.co2Tonnes}`);
  const after = commitIbpMonth(g, { airChasePct: 15, shockOptionId: 'saf_book' }).game;
  assert.equal(after.human.airEmissionScale, 0.75);
});

test('instantAirUnits has parity across Supply Graph, Stage 3 CO2e & summarizeIbpActor denominator', () => {
  let g = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let m = 0; m < 2; m += 1) g = commitIbpMonth(g, getDefaultMonthDecision(g)).game;
  const pAir = previewMonthPlan(g, { shockOptionId: 'air_bridge', opsResponseId: null });
  assert.equal(pAir.constraints.instantAirUnits, 12_000);
  assert.equal(pAir.constraints.totalAirUnits, pAir.constraints.airUnits + 12_000);
  assert.equal(pAir.constraints.co2Tonnes, pAir.projectedMetrics.co2Tonnes);
  assert.equal(pAir.constraints.co2PerUnitKg, pAir.projectedMetrics.co2PerUnitKg);
  const airNode = pAir.constraints.graph.nodes.find((n) => n.id === 'air_lane');
  assert.doesNotMatch(airNode.metric, /%/);
  assert.match(airNode.metric, /bridge/i);
  const after = commitIbpMonth(g, { shockOptionId: 'air_bridge', opsResponseId: null }).game;
  assert.equal(after.human.cumMoved, after.human.cumOrdered);
});

test('Ops Pushback stated deltas match Stage 4 exactly and Adopt Package resets familyWeights', () => {
  let g = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let m = 0; m < 2; m += 1) g = commitIbpMonth(g, getDefaultMonthDecision(g)).game;
  const base = previewMonthPlan(g, { shockOptionId: 'absorb_cape', opsResponseId: null });
  for (const opt of base.constraints.pushbackOptions) {
    const sel = previewMonthPlan(g, { shockOptionId: 'absorb_cape', opsResponseId: opt.id });
    assert.equal(opt.ebtDeltaEur, sel.projectedMetrics.ebtEur - base.projectedMetrics.ebtEur);
    assert.equal(opt.fillRateDeltaPp, Number((sel.projectedMetrics.serviceLevelPct - base.projectedMetrics.serviceLevelPct).toFixed(1)));
    assert.equal(opt.hubPeakAfterPct, sel.constraints.peakHubUtilPct);
    assert.equal(sel.constraints.mitigatedPeakHubUtilPct, sel.constraints.peakHubUtilPct);
    assert.equal(sel.constraints.basePeakHubUtilPct, sel.constraints.rawPeakHubUtilPct);
    if (opt.id === 'ration_defer') assert.ok(sel.projectedMetrics.opsResponseCostEur <= 0);
  }
  for (const pkg of base.debate.packages) {
    assert.deepEqual(pkg.decisionPatch.familyWeights, {});
  }
});

test('Supply node semantics, Q4 -22% shock flow, CSO stance, PVM split & DEC attribution', () => {
  let g = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let m = 0; m < 10; m += 1) g = commitIbpMonth(g, getDefaultMonthDecision(g)).game;
  const pMiss = previewMonthPlan(g, { shockOptionId: 'hold_nerve' });
  const pPromo = previewMonthPlan(g, { shockOptionId: 'flash_promo' });
  assert.ok(pMiss.constraints.oceanUnits < pPromo.constraints.oceanUnits, 'Q4 -22% demand shock must reduce Stage 3 ocean load');
  for (const ch of pMiss.constraints.graph.nodes.filter((n) => n.tier === 4)) {
    assert.equal(ch.metricKind, 'fill');
    assert.ok(ch.utilPct <= 100);
    assert.doesNotMatch(ch.metric, /%/);
    if (ch.utilPct === 100) assert.notEqual(ch.status, 'red');
  }

  const highCo2Debate = runExecutiveDebate({
    planMetrics: { ebtEur: 400_000, serviceLevelPct: 95, co2Tonnes: 120, co2PerUnitKg: 1.45 },
    constraints: evaluateSupplyConstraints({ totalConsensusUnits: 50_000, airChasePct: 16 }),
    consensusMeta: { biasWarningPct: 0, nextTrust: 75 },
    bridge: { gapToBudgetEur: 0 },
  });
  const cso = highCo2Debate.personas.find((p) => p.role === 'CSO');
  assert.notEqual(cso.stance, 'approve');
  assert.equal(cso.headline, 'Air Emissions Spike');

  const baseBud = buildBudgetBaseline(getScenario('balanced_year'))[8];
  const pm = computeMonthPnl({
    actor: g.human, monthIdx: 8, demandByFamily: { core: 24_000, seasonal: 18_000, hero: 10_000 },
    shockFx: { cashDeltaEur: -110_000 }, decision: { markdownAction: 'hold' },
    constraints: { oceanUnits: 45_000, airUnits: 3_000, nearshoreUnits: 4_000, co2Tonnes: 52, constrainedSupplyUnits: 52_000, frozenChurnTaxEur: 47_000, opsResponseCostEur: 7_500 },
    isDec: false,
  });
  const br = computeZeroPlugBridge({ budgetBaseline: baseBud, planMetrics: pm });
  assert.equal(br.residualEur, 0);
  assert.equal(br.steps.find((s) => s.id === 'late_churn').deltaEur, -47_000);
  assert.equal(br.steps.find((s) => s.id === 'ops_response').deltaEur, -7_500);
  assert.equal(br.steps.find((s) => s.id === 'shock_fee').deltaEur, -110_000);

  const dCost = buildDecisionPostMortem({
    monthIdx: 1, decision: { modelId: 'ensemble', salesWeightPct: 40, autoDebias: true, opsResponseId: null },
    consensus: { totalConsensusUnits: 40_000 }, constraints: { peakHubUtilPct: 70, factoryUtilPct: 72, overflowUnits: 0, overtimeUnits: 0, absorbed3plUnits: 0 },
    projectedMetrics: { ebtEur: 55_000, serviceLevelPct: 98 }, realized: { ebtEur: -31_000, serviceLevelPct: 97, stockoutUnits: 500 },
    actualByFam: { core: 20_000, seasonal: 14_000, hero: 6_000 },
  });
  assert.equal(dCost.status, 'COST_DRIFT');

  const dBeat = buildDecisionPostMortem({
    monthIdx: 10, decision: { modelId: 'ensemble', salesWeightPct: 40, autoDebias: true, opsResponseId: 'overtime_3pl' },
    consensus: { totalConsensusUnits: 60_000 }, constraints: { peakHubUtilPct: 114, factoryUtilPct: 102, overflowUnits: 0, overtimeUnits: 0, absorbed3plUnits: 4_500 },
    projectedMetrics: { ebtEur: 300_000, serviceLevelPct: 100 }, realized: { ebtEur: 349_000, serviceLevelPct: 100, stockoutUnits: 0 },
    actualByFam: { core: 28_000, seasonal: 22_000, hero: 10_000 },
  });
  assert.equal(dBeat.status, 'ON_TARGET');

  const dRation = buildDecisionPostMortem({
    monthIdx: 8, decision: { modelId: 'ensemble', salesWeightPct: 0, autoDebias: true, opsResponseId: 'ration_defer' },
    consensus: { totalConsensusUnits: 55_000 }, constraints: { peakHubUtilPct: 85, factoryUtilPct: 88, overflowUnits: 0, overtimeUnits: 0, absorbed3plUnits: 0 },
    projectedMetrics: { ebtEur: 400_000, serviceLevelPct: 92 }, realized: { ebtEur: 380_000, serviceLevelPct: 90, stockoutUnits: 5_200 },
    actualByFam: { core: 24_000, seasonal: 20_000, hero: 11_000 },
  });
  assert.equal(dRation.status, 'EXECUTION_SLIP');
  assert.match(dRation.note, /rationing/i);
});

test('lead time decays smoothly after shocks and Jan defaults start neutral', () => {
  let g = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  const def = getDefaultMonthDecision(g);
  assert.equal(def.hubShiftPct, 0);
  assert.equal(def.pullForwardPct, 0);
  assert.equal(def.opsResponseId, null);

  const lts = [];
  for (let m = 0; m < 6; m += 1) {
    lts.push(g.human.leadTimeDays);
    g = commitIbpMonth(g, { ...getDefaultMonthDecision(g), shockOptionId: m === 2 ? 'absorb_cape' : undefined }).game;
  }
  assert.equal(lts[2], 36);
  assert.equal(lts[3], 52);
  assert.ok(lts[4] < lts[3] && lts[5] < lts[4], `lead time did not recover: ${lts.join('->')}`);
});
