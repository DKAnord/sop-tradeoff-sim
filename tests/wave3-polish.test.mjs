import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluateMultiConstraints } from '../src/engine/constraints-lp.mjs';
import { runExecutiveDebate } from '../src/engine/finance-bridge.mjs';
import { buildIbpCoaching, sumActorPipeline, trimActorPipeline } from '../src/engine/game-eval.mjs';
import {
  commitIbpMonth, createIbpGame, evaluateIbpGame, getDefaultMonthDecision, previewMonthPlan,
} from '../src/engine/ibp-cycle.mjs';
import { buildDecisionPostMortem } from '../src/engine/ibp-helpers.mjs';
import { DEFAULT_LEVERS, simulateYear } from '../src/engine/model.mjs';
import { evaluatePortfolioPolicy } from '../src/engine/portfolio-engine.mjs';
import { evaluateSandboxAdvanced } from '../src/engine/model.mjs';
import { SHOCK_DECK } from '../src/engine/shocks.mjs';
import { evaluateSupplyConstraints } from '../src/engine/supply-network.mjs';

test('ENG-1: Stage 1 Optimal Zone unified to 12–20%, smooth >20% penalty & 1:1 pre-commit Trust parity', () => {
  for (const cut of [0, 8, 11.5]) {
    assert.equal(evaluatePortfolioPolicy({ tailCutPct: cut }).sweetSpotStatus, 'under_pruned');
  }
  for (const cut of [12, 16, 20]) {
    const pf = evaluatePortfolioPolicy({ tailCutPct: cut });
    assert.equal(pf.sweetSpotStatus, 'optimal_zone');
    assert.equal(pf.trustDelta, 0.5);
  }
  const pf21 = evaluatePortfolioPolicy({ tailCutPct: 21 });
  const pf24 = evaluatePortfolioPolicy({ tailCutPct: 24 });
  const pf28 = evaluatePortfolioPolicy({ tailCutPct: 28 });
  const pf35 = evaluatePortfolioPolicy({ tailCutPct: 35 });
  for (const pf of [pf21, pf24, pf28, pf35]) assert.equal(pf.sweetSpotStatus, 'over_pruned');
  assert.ok(pf21.trustDelta < 0.5 && pf21.trustDelta > pf24.trustDelta);
  assert.ok(pf24.trustDelta > pf28.trustDelta && pf28.trustDelta > pf35.trustDelta);
  assert.equal(pf35.trustDelta, -5.0);

  for (const pt of pf21.paretoCurve) {
    const expectedStatus = pt.cutPct < 12 ? 'under_pruned' : pt.cutPct <= 20 ? 'optimal_zone' : 'over_pruned';
    assert.equal(pt.isOptimalZone, expectedStatus === 'optimal_zone');
  }

  // Verify zero -0.5 offset and exact 1:1 preview vs commit trust parity
  const game = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  for (const dec of [
    getDefaultMonthDecision(game),
    { ...getDefaultMonthDecision(game), tailCutPct: 35, npiGate: 'defer_hold' },
    { ...getDefaultMonthDecision(game), tailCutPct: 16, npiGate: 'phased_focus', opsResponseId: 'ration_defer' },
  ]) {
    const prev = previewMonthPlan(game, dec);
    const { game: committed } = commitIbpMonth(game, dec);
    assert.equal(prev.consensus.projectedTrust, committed.human.trust);
    assert.equal(prev.consensus.nextTrust, prev.consensus.projectedTrust);
    assert.equal(
      prev.consensus.projectedTrustDelta,
      Number((committed.human.trust - game.human.trust).toFixed(1)),
    );
  }
});

test('ENG-2: Range changes preserve historical errors and keep consensus between the scaled forecasts', () => {
  const game = createIbpGame({ scenarioId: 'boom_bust_peak', seed: 7712 });
  for (const autoDebias of [false, true]) {
    for (const salesWeightPct of [0, 15, 55, 100]) {
      const prev = previewMonthPlan(game, {
        ...getDefaultMonthDecision(game),
        tailCutPct: 35,
        npiGate: 'defer_hold',
        prepackRatio: 'strict_prepack',
        salesWeightPct,
        autoDebias,
      });
      assert.deepEqual(prev.arena.models.map(m => m.wapePct), game.currentArena.models.map(m => m.wapePct));

      for (const p of prev.salesInputs.proposals) {
        const fid = p.familyId;
        const stat = p.statUnits;
        const effSales = autoDebias ? prev.consensus.debiasedByFamily[fid] : p.salesUnits;
        const cons = prev.consensus.consensusByFamily[fid];
        const lo = Math.min(stat, effSales);
        const hi = Math.max(stat, effSales);
        assert.ok(cons >= lo && cons <= hi, `${fid} w=${salesWeightPct} debias=${autoDebias}: ${cons} not in [${lo}, ${hi}]`);
        if (salesWeightPct === 0) assert.equal(cons, stat);
        if (salesWeightPct === 100) assert.equal(cons, effSales);
      }
      assert.ok(Number.isFinite(prev.consensus.trimmedUnits));
    }
  }
});

test('ENG-3: Stage 4 90/100% shadow thresholds, softer cap, dc_pallets load, Stage 5 wave relief, 82t CSO & >135% throttle', () => {
  const baseFlow = evaluateSupplyConstraints({ totalConsensusUnits: 42_000, airChasePct: 4 });
  // 91.5% covenant -> Amber Tight with positive shadowPriceEur and isBinding === false
  const amber91 = evaluateMultiConstraints({
    supplyFlow: baseFlow, workingCapitalEur: 1_200_000, wcCapEur: 2_350_000, co2Tonnes: 75.0, carbonBudgetTonnes: 82,
  });
  const cov91 = amber91.constraints.find((c) => c.id === 'working_cap_carbon');
  assert.equal(cov91.status, 'amber');
  assert.equal(cov91.isBinding, false);
  assert.ok(cov91.shadowPriceEur > 0, `Expected >0 shadow price at ${cov91.utilPct}%`);

  // 99.0% covenant -> still Amber Tight, isBinding === false (binding starts strictly at >=100%)
  const amber99 = evaluateMultiConstraints({
    supplyFlow: baseFlow, workingCapitalEur: 1_200_000, wcCapEur: 2_350_000, co2Tonnes: 81.2, carbonBudgetTonnes: 82,
  });
  const cov99 = amber99.constraints.find((c) => c.id === 'working_cap_carbon');
  assert.equal(cov99.status, 'amber');
  assert.equal(cov99.isBinding, false);
  assert.ok(cov99.shadowPriceEur > cov91.shadowPriceEur);

  // Two-slope tail: 179% -> 130% relief visibly drops tier2_material shadow price
  const surgeFlow = { ...baseFlow, rawOrder: 93_000 };
  const mat179 = evaluateMultiConstraints({ supplyFlow: surgeFlow, portfolioMeta: { tier2MaterialMult: 1.10 } })
    .constraints.find((c) => c.id === 'tier2_material');
  const mat130 = evaluateMultiConstraints({ supplyFlow: surgeFlow, portfolioMeta: { tier2MaterialMult: 0.80 } })
    .constraints.find((c) => c.id === 'tier2_material');
  assert.ok(mat179.utilPct > 175 && mat130.utilPct > 125);
  assert.ok(mat130.shadowPriceEur < mat179.shadowPriceEur - 6, `Expected visible drop: ${mat179.shadowPriceEur} -> ${mat130.shadowPriceEur}`);

  // dc_pallets uses actual (northLoad + centralLoad) / 18 instead of single-hub peakHubUtilPct
  const asymHubFlow = {
    ...baseFlow, northCap: 48_880, centralCap: 43_240, northLoad: 49_200, centralLoad: 35_628, peakHubUtilPct: 100.7,
  };
  const palRow = evaluateMultiConstraints({ supplyFlow: asymHubFlow }).constraints.find((c) => c.id === 'dc_pallets');
  assert.equal(palRow.load, Math.round((49_200 + 35_628) / 18));
  assert.equal(palRow.status, 'amber');
  assert.equal(palRow.isBinding, false);

  // Stage 5 -> Stage 4 dc_pick_labor: zero phantom relief in unconstrained M1, strict relief in shortage M6
  let g = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  const m1Fair = previewMonthPlan(g, { customerPolicy: 'fair_share' });
  const m1Shield = previewMonthPlan(g, { customerPolicy: 'sla_shield' });
  assert.equal(
    m1Shield.multiConstraints.constraints.find((c) => c.id === 'dc_pick_labor').utilPct,
    m1Fair.multiConstraints.constraints.find((c) => c.id === 'dc_pick_labor').utilPct,
  );
  for (let m = 0; m < 5; m += 1) g = commitIbpMonth(g, getDefaultMonthDecision(g)).game;
  const m6Fair = previewMonthPlan(g, { customerPolicy: 'fair_share' });
  const m6Lp = previewMonthPlan(g, { customerPolicy: 'pocket_margin_lp' });
  const m6Shield = previewMonthPlan(g, { customerPolicy: 'sla_shield' });
  const pickFair6 = m6Fair.multiConstraints.constraints.find((c) => c.id === 'dc_pick_labor').utilPct;
  assert.ok(m6Lp.multiConstraints.constraints.find((c) => c.id === 'dc_pick_labor').utilPct < pickFair6);
  assert.ok(m6Shield.multiConstraints.constraints.find((c) => c.id === 'dc_pick_labor').utilPct < pickFair6);

  // Stage 6 CSO aligned with 82 t green corridor (72 t approves, 78 t cautions, 84 t blocks)
  const mkCso = (co2Tonnes) => runExecutiveDebate({
    planMetrics: { ebtEur: 420_000, serviceLevelPct: 95, co2Tonnes, co2PerUnitKg: 1.39 },
    constraints: baseFlow, consensusMeta: { projectedTrust: 74 }, bridge: { gapToBudgetEur: 10_000 },
  }).personas.find((p) => p.role === 'CSO');
  assert.equal(mkCso(72.0).stance, 'approve');
  assert.doesNotMatch(mkCso(72.0).concern, /exceeds/i);
  assert.equal(mkCso(78.0).stance, 'caution');
  assert.equal(mkCso(84.0).stance, 'block');

  // working_cap_carbon > 135% applies mild supply throttle
  const air40 = previewMonthPlan(g, { airChasePct: 40 });
  const cov40 = air40.multiConstraints.constraints.find((c) => c.id === 'working_cap_carbon');
  assert.ok(cov40.utilPct > 135);
  assert.ok(air40.multiConstraints.extraCapShortfallUnits > 0);
});

test('ENG-4: Shortage DSO WACC not double-counted, topBottleneck post-mortem attribution & Simple-Mode coaching', () => {
  let g = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let m = 0; m < 5; m += 1) g = commitIbpMonth(g, getDefaultMonthDecision(g)).game;
  const pFair = previewMonthPlan(g, { customerPolicy: 'fair_share' });
  const pD2c = previewMonthPlan(g, { customerPolicy: 'd2c_cash_first' });
  assert.ok(pD2c.customerAllocation.shortageUnits > 0);
  assert.ok(pD2c.projectedMetrics.workingCapitalEur < pFair.projectedMetrics.workingCapitalEur);
  assert.ok(pD2c.projectedMetrics.holdingEur < pFair.projectedMetrics.holdingEur);
  const expectedArWaccDelta = Math.round((pFair.projectedMetrics.workingCapitalEur - pD2c.projectedMetrics.workingCapitalEur) * (0.085 / 12));
  assert.ok(Math.abs((pFair.projectedMetrics.holdingEur - pD2c.projectedMetrics.holdingEur) - expectedArWaccDelta) <= 1);
  assert.equal(pD2c.bridge.residualEur, 0);

  const dm = buildDecisionPostMortem({
    monthIdx: 4,
    decision: { modelId: 'ensemble', salesWeightPct: 40, autoDebias: true, opsResponseId: null },
    consensus: { totalConsensusUnits: 62_000 },
    constraints: { peakHubUtilPct: 92, factoryUtilPct: 108, overflowUnits: 0, overtimeUnits: 2_400, absorbed3plUnits: 0 },
    multiConstraints: { topBottleneck: { id: 'tier2_material', shortLabel: 'Tier-2 Material', utilPct: 134.2, isBinding: true } },
    projectedMetrics: { ebtEur: 410_000, serviceLevelPct: 94 },
    realized: { ebtEur: 330_000, serviceLevelPct: 86, stockoutUnits: 8_200 },
    actualByFam: { core: 26_000, seasonal: 22_000, hero: 14_000 },
  });
  assert.equal(dm.status, 'EXECUTION_SLIP');
  assert.match(dm.note, /Tier-2 Material/);

  let simpleGame = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  while (!simpleGame.finished) {
    simpleGame = commitIbpMonth(simpleGame, getDefaultMonthDecision(simpleGame)).game;
  }
  const simpleRev = evaluateIbpGame(simpleGame);
  const coaching = buildIbpCoaching(simpleRev.player, simpleRev.bot, simpleRev.monthlyLog, simpleRev.decisionLog, simpleRev.vintageSummary);
  assert.ok(coaching.some((c) => /Detailed view/i.test(c) && /12–20%/.test(c) && /Pocket-Margin LP/i.test(c)));
});

test('ENG-5: Smooth Sandbox Material Quota 75–115%, €105->€130 tariff copy & SAF-aware hints', () => {
  const s99 = simulateYear({ ...DEFAULT_LEVERS, materialCapPct: 99 }, { seed: 2026 });
  const s100 = simulateYear({ ...DEFAULT_LEVERS, materialCapPct: 100 }, { seed: 2026 });
  const s101 = simulateYear({ ...DEFAULT_LEVERS, materialCapPct: 101 }, { seed: 2026 });
  assert.ok(Number.isFinite(evaluateSandboxAdvanced({ materialCapPct: 100 }).monthlyMaterialCapUnits));
  assert.ok(Math.abs(s100.kpis.ebtEur - s99.kpis.ebtEur) < 35_000, `99->100 cliff: ${s99.kpis.ebtEur} -> ${s100.kpis.ebtEur}`);
  assert.ok(Math.abs(s101.kpis.ebtEur - s100.kpis.ebtEur) < 35_000, `100->101 cliff: ${s100.kpis.ebtEur} -> ${s101.kpis.ebtEur}`);

  assert.match(SHOCK_DECK.eu_carbon_tariff.summary, /from €105 to €130 per tonne CO₂e/);

  const safFlow = evaluateSupplyConstraints({ totalConsensusUnits: 54_000, airChasePct: 24, airEmissionScale: 0.75 });
  const airNode = safFlow.graph.nodes.find((n) => n.id === 'air_lane');
  assert.match(airNode.causalNote, /15× ocean/);
  const safMc = evaluateMultiConstraints({
    supplyFlow: safFlow, workingCapitalEur: 1_200_000, wcCapEur: 2_350_000, co2Tonnes: 95, carbonBudgetTonnes: 82,
  });
  const covRow = safMc.constraints.find((c) => c.id === 'working_cap_carbon');
  assert.doesNotMatch(covRow.reliefHint, /Contract SAF/i);
  assert.match(covRow.reliefHint, /SAF Active/i);
});

test('ENG-6: Q4 Defer Supplier Tail trims pipeline with exact conservation & Red Sea Air Bridge honors airRateDelta', () => {
  // 1) red_sea_crisis Month 10 (q4_forecast_miss): cancel_tail vs hold_nerve
  let gBase = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let m = 0; m < 10; m += 1) gBase = commitIbpMonth(gBase, getDefaultMonthDecision(gBase)).game;

  const prevHold = previewMonthPlan(gBase, { shockOptionId: 'hold_nerve', opsResponseId: null });
  const prevCancel = previewMonthPlan(gBase, { shockOptionId: 'cancel_tail', opsResponseId: null });
  assert.ok(prevCancel.projectedMetrics.workingCapitalEur < prevHold.projectedMetrics.workingCapitalEur);
  assert.ok(prevCancel.projectedMetrics.holdingEur < prevHold.projectedMetrics.holdingEur);
  assert.equal(prevCancel.bridge.residualEur, 0);
  for (const opt of prevCancel.constraints.pushbackOptions) {
    const sel = previewMonthPlan(gBase, { shockOptionId: 'cancel_tail', opsResponseId: opt.id });
    assert.equal(opt.ebtDeltaEur, sel.projectedMetrics.ebtEur - prevCancel.projectedMetrics.ebtEur);
  }

  let gHold = commitIbpMonth(gBase, { shockOptionId: 'hold_nerve', opsResponseId: null }).game;
  let gCancel = commitIbpMonth(gBase, { shockOptionId: 'cancel_tail', opsResponseId: null }).game;
  assert.ok(Math.abs(gCancel.human.cumTrimmed - 14_000) < 1e-6);
  const pipeDiff = sumActorPipeline(gHold.human, 10) - sumActorPipeline(gCancel.human, 10);
  assert.ok(Math.abs(pipeDiff - 14_000) < 1e-6, `Expected 14,000 trimmed from future pipeline, got ${pipeDiff}`);

  gHold = commitIbpMonth(gHold, getDefaultMonthDecision(gHold)).game;
  gCancel = commitIbpMonth(gCancel, getDefaultMonthDecision(gCancel)).game;
  assert.ok(evaluateIbpGame(gCancel).conservation.residual < 1e-5);
  assert.ok(gCancel.human.cumLiquidated < gHold.human.cumLiquidated);

  // 2) boom_bust_peak Month 9 (q4_forecast_miss): cancel_tail through Month 11
  let gBoom = createIbpGame({ scenarioId: 'boom_bust_peak', seed: 7712 });
  for (let m = 0; m < 9; m += 1) gBoom = commitIbpMonth(gBoom, getDefaultMonthDecision(gBoom)).game;
  gBoom = commitIbpMonth(gBoom, { shockOptionId: 'cancel_tail' }).game;
  assert.ok(Math.abs(gBoom.human.cumTrimmed - 14_000) < 1e-6);
  while (!gBoom.finished) gBoom = commitIbpMonth(gBoom, getDefaultMonthDecision(gBoom)).game;
  assert.ok(evaluateIbpGame(gBoom).conservation.residual < 1e-5);

  // 3) trimActorPipeline boundary when requested trim exceeds available future pipeline
  const mockActor = {
    pipelineByFamily: { core: [0, 100, 300, 0], seasonal: [0, 50, 200, 0], hero: [0, 25, 100, 0] },
  };
  const trimmed = trimActorPipeline(mockActor, 0, 5_000);
  assert.equal(trimmed, 775);
  assert.equal(sumActorPipeline(mockActor, 0), 0);
  for (const fid of ['core', 'seasonal', 'hero']) {
    assert.ok(mockActor.pipelineByFamily[fid].every((v) => v >= 0));
  }

  // 4) red_sea_crisis Month 2 (red_sea_reroute): air_bridge honors airRateDelta (-0.60 -> €4.90/u)
  let gRed = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let m = 0; m < 2; m += 1) gRed = commitIbpMonth(gRed, getDefaultMonthDecision(gRed)).game;
  const pBridge = previewMonthPlan(gRed, { shockOptionId: 'air_bridge', opsResponseId: null });
  const c = pBridge.constraints;
  const bunkerMult = Number(c.oceanDistanceDelta || 0) > 0 ? 1 + (Number(c.oceanDistanceDelta) / 18_500) * 0.45 : 1.0;
  const expectedFreight = Math.round(c.oceanUnits * 0.85 * bunkerMult + c.totalAirUnits * 6.15 + c.nearshoreUnits * 2.40);
  assert.equal(pBridge.projectedMetrics.freightEur, expectedFreight);
  assert.equal(pBridge.bridge.residualEur, 0);
});
