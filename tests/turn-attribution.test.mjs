import test from 'node:test';
import assert from 'node:assert/strict';

import { commitIbpMonth, createIbpGame, getDefaultMonthDecision } from '../src/engine/ibp-cycle.mjs';
import { cloneActor, pickBotDecision } from '../src/engine/ibp-helpers.mjs';
import { getShockForMonth } from '../src/engine/shocks.mjs';
import { attributeTurnDecisions, simulateCounterfactualMonth } from '../src/engine/turn-attribution.mjs';

function assertAllFinite(value, label = 'root') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `Non-finite number at ${label}: ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, idx) => assertAllFinite(v, `${label}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertAllFinite(v, `${label}.${k}`);
  }
}

function assertValidAttributionShape(attr, label = 'attr') {
  assertAllFinite(attr, label);
  assert.ok(Array.isArray(attr.positives) && attr.positives.length >= 1 && attr.positives.length <= 4, `${label}: positives length`);
  assert.ok(Array.isArray(attr.negatives) && attr.negatives.length <= 4, `${label}: negatives length`);
  for (let i = 0; i < attr.positives.length; i += 1) {
    const p = attr.positives[i];
    assert.ok(p.ebtImpactEur > 0, `${label}: positive[${i}] ebtImpactEur must be > 0`);
    assert.equal(typeof p.id, 'string');
    assert.equal(typeof p.lever, 'string');
    assert.ok(p.title.length > 5 && p.metricChip.length > 1 && p.detail.length > 10);
    assert.ok(p.stage >= 1 && p.stage <= 5);
    if (i > 0) assert.ok(attr.positives[i - 1].ebtImpactEur >= p.ebtImpactEur, `${label}: positives sorted desc`);
  }
  for (let i = 0; i < attr.negatives.length; i += 1) {
    const n = attr.negatives[i];
    assert.ok(n.ebtImpactEur < 0, `${label}: negative[${i}] ebtImpactEur must be < 0`);
    assert.equal(typeof n.isMissedOpportunity, 'boolean');
    assert.ok(n.title.length > 5 && n.metricChip.length > 1 && n.detail.length > 10);
    assert.ok(n.stage >= 1 && n.stage <= 5);
    if (i > 0) assert.ok(attr.negatives[i - 1].ebtImpactEur <= n.ebtImpactEur, `${label}: negatives sorted asc`);
  }
  const posSum = attr.positives.reduce((s, x) => s + x.ebtImpactEur, 0);
  const negSum = attr.negatives.reduce((s, x) => s + x.ebtImpactEur, 0);
  assert.equal(attr.totalPositiveEur, posSum);
  assert.equal(attr.totalNegativeEur, negSum);
  assert.ok(attr.totalPositiveEur > 0);
  assert.equal(attr.isCleanExecution, attr.negatives.length === 0);
  if (attr.isCleanExecution) {
    assert.equal(attr.totalNegativeEur, 0);
    assert.equal(attr.topNegative, null);
  } else {
    assert.ok(attr.totalNegativeEur < 0);
    assert.deepEqual(attr.topNegative, attr.negatives[0]);
  }
  assert.deepEqual(attr.topPositive, attr.positives[0]);
  assert.ok(typeof attr.headlineTakeaway === 'string' && attr.headlineTakeaway.length >= 20);
}

test('simulateCounterfactualMonth matches commitIbpMonth P&L exactly without double-counting churnTaxEur or SLA fees', () => {
  let game = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let m = 0; m < 12; m += 1) {
    const actorBefore = cloneActor(game.human);
    const arena = game.currentArena;
    const shock = getShockForMonth(game.scenario, m);
    const decision = m % 2 === 0
      ? getDefaultMonthDecision(game)
      : { ...pickBotDecision(game, game.human, shock), tailCutPct: 16 };
    const cf = simulateCounterfactualMonth(game, m, actorBefore, arena, shock, decision);
    const { game: nextGame, monthResult } = commitIbpMonth(game, decision);
    const p = monthResult.player;
    assert.equal(cf.ebtEur, p.ebtEur, `Month ${m} EBT exact match`);
    assert.equal(cf.churnTaxEur, p.churnTaxEur, `Month ${m} Late-Churn exact match`);
    assert.equal(cf.slaChargebackEur, p.slaChargebackEur, `Month ${m} SLA chargeback exact match`);
    assert.equal(cf.policyAdvantageEur, p.policyAdvantageEur, `Month ${m} CTS advantage exact match`);
    assert.equal(cf.serviceLevelPct, p.serviceLevelPct, `Month ${m} fill exact match`);
    assert.equal(cf.co2Tonnes, p.co2Tonnes, `Month ${m} CO2e exact match`);
    assert.equal(cf.peakHubUtilPct, p.peakHubUtilPct, `Month ${m} hub util exact match`);
    game = nextGame;
  }
});

test('v12.1: Fashion counterfactual parity matches wcDeltaEur, freeCashFlowEur & eta_sawtooth_slip offload boost', () => {
  let g = createIbpGame({ scenarioId: 'fashion_peak_overflow', seed: 2027 });
  const sawShock = {
    id: 'eta_sawtooth_slip',
    label: 'Port→WH ETA Slip',
    badge: '+12d Port→WH Slip',
    delayArrivalsShare: 0.28,
    nextMonthHubCapMult: 0.88,
    options: [
      { id: 'pre_divert_manual_wave', label: 'Pre-Divert Wave', detail: '', effects: { delayArrivalsShare: 0.18, nextMonthHubCapMult: 0.94, cashDeltaEur: -28_000, proactiveOffloadBoostPct: 12 } },
    ],
  };
  for (let m = 0; m < 4; m += 1) {
    const shock = m === 1 ? sawShock : getShockForMonth(g.scenario, m);
    const dec = {
      ...getDefaultMonthDecision(g),
      tailCutPct: 20,
      proactiveOffloadPct: m <= 2 ? 15 : 0,
      ...(m === 1 ? { shockOptionId: 'pre_divert_manual_wave' } : {}),
    };
    const actorBefore = cloneActor(g.human);
    const cf = simulateCounterfactualMonth(g, m, actorBefore, g.currentArena, shock, dec);
    const { game: nextGame, monthResult } = commitIbpMonth(
      m === 1 ? { ...g, scenario: { ...g.scenario, resolvedShocksByMonth: { ...(g.scenario.resolvedShocksByMonth || {}), 1: sawShock } } } : g,
      dec,
    );
    const p = monthResult.player;
    assert.ok(Math.abs(cf.ebtEur - p.ebtEur) < 1, `m=${m} EBT cf=${cf.ebtEur} real=${p.ebtEur}`);
    assert.ok(Math.abs(cf.wcDeltaEur - p.wcDeltaEur) < 1, `m=${m} wcDelta cf=${cf.wcDeltaEur} real=${p.wcDeltaEur}`);
    assert.ok(Math.abs(cf.freeCashFlowEur - p.freeCashFlowEur) < 1, `m=${m} FCF cf=${cf.freeCashFlowEur} real=${p.freeCashFlowEur}`);
    assert.equal(cf.freeCashFlowEur, cf.ebtEur - cf.wcDeltaEur);
    g = nextGame;
  }
});

test('Test 1: Over-biased + heavy-air + Fair-Share shortage turn produces clear negative attributions', () => {
  let game = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let i = 0; i < 4; i += 1) game = commitIbpMonth(game, getDefaultMonthDecision(game)).game;

  // Month 5 (index 4) in red_sea_crisis has acute post-detour shortage
  const m = game.monthIndex;
  const actorBefore = cloneActor(game.human);
  const arena = game.currentArena;
  const shock = getShockForMonth(game.scenario, m);
  const badShortageDecision = {
    ...getDefaultMonthDecision(game),
    salesWeightPct: 95,
    autoDebias: false,
    airChasePct: 28,
    customerPolicy: 'fair_share',
    tailCutPct: 12,
  };

  const attr = attributeTurnDecisions({ game, monthIdx: m, actorBefore, arena, shock, decision: badShortageDecision });
  assertValidAttributionShape(attr, 'test1.shortage');
  const negIds = new Set(attr.negatives.map((n) => n.id));
  assert.ok(negIds.has('sales_consensus') || negIds.has('bias_governance'), `Expected Sales Consensus / Auto-Debias negative, got ${[...negIds]}`);
  assert.ok(negIds.has('air_chase'), `Expected Air-Chase negative, got ${[...negIds]}`);
  assert.ok(negIds.has('customer_cts'), `Expected Customer & SLAs negative, got ${[...negIds]}`);

  // Also verify unchecked optimism overshoot explicitly triggers Auto-Debias negative in M4 balanced_year
  let gBias = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  for (let i = 0; i < 3; i += 1) gBias = commitIbpMonth(gBias, getDefaultMonthDecision(gBias)).game;
  const biasAttr = attributeTurnDecisions({
    game: gBias, monthIdx: 3, actorBefore: cloneActor(gBias.human), arena: gBias.currentArena, shock: null,
    decision: { ...getDefaultMonthDecision(gBias), salesWeightPct: 90, autoDebias: false, airChasePct: 22, tailCutPct: 14 },
  });
  assertValidAttributionShape(biasAttr, 'test1.bias');
  const biasNegIds = new Set(biasAttr.negatives.map((n) => n.id));
  assert.ok(biasNegIds.has('sales_consensus') && biasNegIds.has('bias_governance') && biasNegIds.has('air_chase'));
});

test('Test 2: Smart 6-stage OR-like turn in a peak/shock month produces positive attributions & clean execution on disciplined turns', () => {
  let game = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  for (let i = 0; i < 4; i += 1) game = commitIbpMonth(game, getDefaultMonthDecision(game)).game;

  // Month 5 (index 4) viral_sku_spike peak shock month
  const m = game.monthIndex;
  const shock = getShockForMonth(game.scenario, m);
  const smartDecision = {
    ...pickBotDecision(game, game.human, shock),
    tailCutPct: 16,
    autoDebias: true,
    customerPolicy: 'pocket_margin_lp',
    opsResponseId: 'rebalance_smooth',
    shockOptionId: 'dynamic_price',
  };

  const attr = attributeTurnDecisions({
    game, monthIdx: m, actorBefore: cloneActor(game.human), arena: game.currentArena, shock, decision: smartDecision,
  });
  assertValidAttributionShape(attr, 'test2.peakShock');
  const posIds = new Set(attr.positives.map((p) => p.id));
  assert.ok(posIds.has('portfolio_sku'), `Expected Portfolio & SKU positive, got ${[...posIds]}`);
  assert.ok(posIds.has('customer_cts'), `Expected Customer & SLAs positive, got ${[...posIds]}`);
  assert.ok(posIds.has('ops_pushback') || posIds.has('bias_governance'), `Expected Ops Pushback or Auto-Debias positive, got ${[...posIds]}`);

  // Also verify Auto-Debias positive & clean zero-negative execution (isCleanExecution === true) in Month 1
  const gJan = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  const cleanAttr = attributeTurnDecisions({
    game: gJan, monthIdx: 0, actorBefore: cloneActor(gJan.human), arena: gJan.currentArena, shock: null,
    decision: {
      ...getDefaultMonthDecision(gJan),
      tailCutPct: 16, autoDebias: true, auditedIds: ['sales_vp', 'ecom_lead', 'ka_dir'],
      airChasePct: 0, customerPolicy: 'pocket_margin_lp',
    },
  });
  assertValidAttributionShape(cleanAttr, 'test2.cleanJan');
  assert.equal(cleanAttr.isCleanExecution, true);
  assert.equal(cleanAttr.negatives.length, 0);
  assert.ok(cleanAttr.positives.some((p) => p.id === 'bias_governance' || p.id === 'portfolio_sku'));

  // Verify lead-time-saving shock charter (spot_feeder in red_sea_reroute) is fairly credited, not falsely penalized
  let gRed = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let i = 0; i < 2; i += 1) gRed = commitIbpMonth(gRed, getDefaultMonthDecision(gRed)).game;
  const redShock = getShockForMonth(gRed.scenario, 2);
  const feederAttr = attributeTurnDecisions({
    game: gRed, monthIdx: 2, actorBefore: cloneActor(gRed.human), arena: gRed.currentArena, shock: redShock,
    decision: { ...pickBotDecision(gRed, gRed.human, redShock), tailCutPct: 16, airChasePct: 0, opsResponseId: null, shockOptionId: 'spot_feeder' },
  });
  assertValidAttributionShape(feederAttr, 'test2.spotFeeder');
  assert.ok(!feederAttr.negatives.some((n) => n.id === 'shock_response'), 'spot_feeder saving 7d transit must not be falsely flagged negative');
  assert.ok(feederAttr.positives.some((p) => p.id === 'shock_response'));
});

test('Test 3: Simple-Mode default turn in a constrained month surfaces isMissedOpportunity coaching hints without mutating inputs', () => {
  let game = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  for (let i = 0; i < 4; i += 1) game = commitIbpMonth(game, getDefaultMonthDecision(game)).game;

  const m = game.monthIndex;
  const actorBefore = cloneActor(game.human);
  const arena = game.currentArena;
  const shock = getShockForMonth(game.scenario, m);
  const simpleDecision = getDefaultMonthDecision(game);

  const gameSnap = JSON.stringify(game);
  const actorSnap = JSON.stringify(actorBefore);
  const decSnap = JSON.stringify(simpleDecision);

  const attr = attributeTurnDecisions({ game, monthIdx: m, actorBefore, arena, shock, decision: simpleDecision });
  assertValidAttributionShape(attr, 'test3.simpleConstrained');
  assert.equal(JSON.stringify(game), gameSnap, 'game must not be mutated');
  assert.equal(JSON.stringify(actorBefore), actorSnap, 'actorBefore must not be mutated');
  assert.equal(JSON.stringify(simpleDecision), decSnap, 'decision must not be mutated');

  const missed = attr.negatives.filter((n) => n.isMissedOpportunity);
  assert.ok(missed.length >= 2, `Expected >= 2 missed opportunity items, got ${missed.length}`);
  const missedIds = new Set(missed.map((n) => n.id));
  assert.ok(missedIds.has('portfolio_sku'), 'Should coach Simple-Mode player on Stage 1 SKU pruning');
  assert.ok(missedIds.has('customer_cts'), 'Should coach Simple-Mode player on Stage 5 Pocket-Margin LP');
  assert.ok(missedIds.has('ops_pushback'), 'Should coach Simple-Mode player on Stage 4 Ops Pushback');
  assert.equal(missed.find((n) => n.id === 'portfolio_sku')?.stageHint, 'Stage 1');
  assert.equal(missed.find((n) => n.id === 'customer_cts')?.stageHint, 'Stage 5');
  assert.ok(attr.headlineTakeaway.includes('Stage') || attr.headlineTakeaway.includes('Shock') || attr.headlineTakeaway.includes('Ops'));
});

test('Test 4: 12 consecutive months run in < 60ms total with zero mutation of inputs and guaranteed >= 1 positive per turn', () => {
  let game = createIbpGame({ scenarioId: 'eu_carbon_crunch', seed: 9015 });
  const turns = [];
  for (let m = 0; m < 12; m += 1) {
    const actorBefore = cloneActor(game.human);
    const arena = game.currentArena;
    const shock = getShockForMonth(game.scenario, m);
    const decision = m % 3 === 0 ? pickBotDecision(game, game.human, shock) : getDefaultMonthDecision(game);
    const res = commitIbpMonth(game, decision);
    turns.push({
      ctx: { game, monthIdx: m, actorBefore, arena, shock, decision, realizedSummary: res.monthResult.player },
      snap: JSON.stringify({ actorBefore, arena, shock, decision }),
    });
    game = res.game;
  }

  // Warmup full 12-turn pass to stabilize V8 TurboFan JIT under concurrent runner load
  for (const { ctx } of turns) attributeTurnDecisions(ctx);

  let bestMs = Infinity;
  let results = null;
  for (let pass = 0; pass < 3; pass += 1) {
    const t0 = performance.now();
    const out = turns.map(({ ctx }) => attributeTurnDecisions(ctx));
    const dt = performance.now() - t0;
    if (dt < bestMs) { bestMs = dt; results = out; }
  }
  const elapsedMs = bestMs;

  assert.ok(elapsedMs < 60, `Expected 12 consecutive months in < 60ms, took ${elapsedMs.toFixed(2)}ms`);
  results.forEach((attr, idx) => {
    assertValidAttributionShape(attr, `month-${idx}`);
    const { actorBefore, arena, shock, decision } = turns[idx].ctx;
    assert.equal(JSON.stringify({ actorBefore, arena, shock, decision }), turns[idx].snap, `Zero mutation on month ${idx}`);
  });
});

test('Edge levers: over-pruning >20%, premature clearance, naive model, ration_defer, and 0% air missed-bridge attribute truthfully', () => {
  const gJan = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  const baseJan = getDefaultMonthDecision(gJan);

  // Over-pruning (35% SKU cut) + premature clearance + suboptimal naive model
  const overPrunedAttr = attributeTurnDecisions({
    game: gJan, monthIdx: 0, actorBefore: cloneActor(gJan.human), arena: gJan.currentArena, shock: null,
    decision: { ...baseJan, tailCutPct: 35, markdownAction: 'clearance', modelId: 'naive', airChasePct: 0 },
  });
  assertValidAttributionShape(overPrunedAttr, 'edge.overPruned');
  const negIds1 = new Set(overPrunedAttr.negatives.map((n) => n.id));
  assert.ok(negIds1.has('portfolio_sku'), '35% over-pruning must trigger negative portfolio_sku');
  assert.ok(negIds1.has('pricing_markdown'), 'Premature clearance in Jan must trigger negative pricing_markdown');
  assert.ok(negIds1.has('stat_model'), 'Suboptimal naive model must trigger negative stat_model');

  // 0% Air-Chase missed bridge & ration_defer choking sales during acute shortage (red_sea_crisis M4)
  let gRed = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let i = 0; i < 3; i += 1) gRed = commitIbpMonth(gRed, getDefaultMonthDecision(gRed)).game;
  const zeroAirAttr = attributeTurnDecisions({
    game: gRed, monthIdx: 3, actorBefore: cloneActor(gRed.human), arena: gRed.currentArena, shock: null,
    decision: { ...getDefaultMonthDecision(gRed), airChasePct: 0, tailCutPct: 16, customerPolicy: 'pocket_margin_lp', opsResponseId: 'overtime_3pl' },
  });
  assertValidAttributionShape(zeroAirAttr, 'edge.zeroAirShortage');
  const airMiss = zeroAirAttr.negatives.find((n) => n.id === 'air_chase');
  assert.ok(airMiss && airMiss.isMissedOpportunity === true, '0% air in shortage should flag missed air bridge');

  let gPeak = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  for (let i = 0; i < 4; i += 1) gPeak = commitIbpMonth(gPeak, getDefaultMonthDecision(gPeak)).game;
  const peakShock = getShockForMonth(gPeak.scenario, 4);
  const rationAttr = attributeTurnDecisions({
    game: gPeak, monthIdx: 4, actorBefore: cloneActor(gPeak.human), arena: gPeak.currentArena, shock: peakShock,
    decision: { ...pickBotDecision(gPeak, gPeak.human, peakShock), tailCutPct: 16, shockOptionId: 'dynamic_price', opsResponseId: 'ration_defer' },
  });
  assertValidAttributionShape(rationAttr, 'edge.rationDefer');
  assert.ok(rationAttr.negatives.some((n) => n.id === 'ops_pushback'), 'ration_defer choking peak sales should trigger negative ops_pushback');
});

test('Regression: ration_defer in slack M0 & stockout-inducing turns is Negative with truthful rationing copy (never flex-cost or rescued 0 u)', () => {
  // 1. Slack M0 balanced_year (2026) + full 12-month ration_defer sweep
  let gSweep = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  for (let m = 0; m < 12; m += 1) {
    const dec = { ...getDefaultMonthDecision(gSweep), opsResponseId: 'ration_defer' };
    const attr = attributeTurnDecisions({
      game: gSweep, monthIdx: m, actorBefore: cloneActor(gSweep.human),
      arena: gSweep.currentArena, shock: getShockForMonth(gSweep.scenario, m), decision: dec,
    });
    assertValidAttributionShape(attr, `rationSweep.m${m}`);
    assert.ok(!attr.positives.some((p) => p.id === 'ops_pushback'), `M${m}: ration_defer must not be falsely praised as positive`);
    const negOps = attr.negatives.find((n) => n.id === 'ops_pushback');
    if (m === 0) assert.ok(negOps, 'M0 slack ration_defer must emit negative ops_pushback');
    if (negOps) {
      assert.doesNotMatch(negOps.title, /unnecessary flex cost/i, `M${m}: ration_defer has no flex cost`);
      assert.match(negOps.title, /rationing/i, `M${m}: negative title must attribute to rationing`);
    }
    for (const item of [...attr.positives, ...attr.negatives]) {
      assert.doesNotMatch(`${item.title} ${item.detail}`, /rescued 0 units/i);
    }
    gSweep = commitIbpMonth(gSweep, dec).game;
  }

  // 2. Dynamic seeds where ration_defer chokes sales or increases stockouts + standalone effectiveVolatility fallback
  for (const [scenarioId, seed, targetM] of [
    ['balanced_year', 12392, 2],
    ['balanced_year', 18768, 8],
    ['red_sea_crisis', 17205, 5],
  ]) {
    let g = createIbpGame({ scenarioId, seed });
    const savedActors = [];
    for (let m = 0; m <= targetM; m += 1) {
      savedActors[m] = cloneActor(g.human);
      const dec = { ...getDefaultMonthDecision(g), opsResponseId: 'ration_defer' };
      if (m === targetM) {
        const attr = attributeTurnDecisions({
          game: g, monthIdx: m, actorBefore: savedActors[m],
          arena: g.currentArena, shock: getShockForMonth(g.scenario, m), decision: dec,
        });
        assertValidAttributionShape(attr, `${scenarioId}:${seed}:m${m}`);
        assert.ok(!attr.positives.some((p) => p.id === 'ops_pushback'), `${scenarioId}:${seed}:m${m} must not praise ration_defer`);
        const negOps = attr.negatives.find((n) => n.id === 'ops_pushback');
        if (negOps) assert.doesNotMatch(negOps.title, /unnecessary flex cost/i);
      }
      g = commitIbpMonth(g, dec).game;
    }
    // Standalone call on historical month (game.monthIndex !== 0, arena omitted) exercises effectiveVolatility fallback
    const standalone = attributeTurnDecisions({
      game: g, monthIdx: 0, actorBefore: savedActors[0], decision: { opsResponseId: 'ration_defer' },
    });
    assertValidAttributionShape(standalone, `${scenarioId}:${seed}:standalone`);
  }
});

test('Regression (#140): stat_model positive strictly guarantees curWape < naiveWape and sales_consensus aligns with Who Was Right? ex-churn', () => {
  for (const [scenarioId, seed] of [
    ['balanced_year', 2026],
    ['red_sea_crisis', 4041],
    ['boom_bust_peak', 7712],
    ['eu_carbon_crunch', 9015],
    ['red_sea_crisis', 31415],
  ]) {
    let g = createIbpGame({ scenarioId, seed });
    for (let m = 0; m < 12; m += 1) {
      const actorBefore = cloneActor(g.human);
      const arena = g.currentArena;
      const shock = getShockForMonth(g.scenario, m);
      const dec = m === 2
        ? { ...getDefaultMonthDecision(g), salesWeightPct: 95, autoDebias: false, airChasePct: 32 }
        : (m % 2 === 0 ? pickBotDecision(g, g.human, shock) : { ...getDefaultMonthDecision(g), modelId: 'damped', salesWeightPct: 80 });
      const curSim = simulateCounterfactualMonth(g, m, actorBefore, arena, shock, dec);
      const attr = attributeTurnDecisions({ game: g, monthIdx: m, actorBefore, arena, shock, decision: dec });

      const posModel = attr.positives.find((p) => p.id === 'stat_model');
      if (posModel) {
        const match = posModel.detail.match(/Achieved (\d+\.\d+)% realized WAPE vs (\d+\.\d+)% on Seasonal Naive/);
        assert.ok(match, `Unexpected stat_model positive detail: ${posModel.detail}`);
        assert.ok(Number(match[1]) < Number(match[2]), `WAPE inversion in ${scenarioId}:${seed}:m${m}: ${posModel.detail}`);
      }
      const negModel = attr.negatives.find((n) => n.id === 'stat_model');
      if (negModel) {
        const match = negModel.detail.match(/\((\d+\.\d+)% vs (\d+\.\d+)% WAPE\)/);
        if (match) assert.ok(Number(match[1]) < Number(match[2]), `Rec WAPE inversion in ${scenarioId}:${seed}:m${m}: ${negModel.detail}`);
      }

      const absConsPct = Math.abs(curSim.consensusTotal - curSim.actualTotal) / Math.max(1, curSim.actualTotal) * 100;
      const absStatPct = Math.abs(curSim.statTotal - curSim.actualTotal) / Math.max(1, curSim.actualTotal) * 100;
      if (absConsPct < absStatPct) {
        const negSales = attr.negatives.find((n) => n.id === 'sales_consensus');
        if (negSales) {
          assert.doesNotMatch(`${negSales.title} ${negSales.detail}`, /shifted forecast away from actual demand|bought commercial bias/i);
        }
      }
      if (m === 2 && scenarioId === 'red_sea_crisis' && curSim.churnTaxEur >= 12_000 && absConsPct + 0.8 <= absStatPct) {
        assert.ok(attr.positives.some((p) => p.id === 'sales_consensus'), `Expected positive sales_consensus when closer than Stat in ${seed}:m2`);
        assert.ok(attr.negatives.some((n) => n.id === 'frozen_churn'), `Expected frozen_churn negative for high Late-Churn Tax in ${seed}:m2`);
      }

      g = commitIbpMonth(g, dec).game;
    }
  }
});

test('v11.1: 0/12 counterfactual parity mismatches across non-default CG demandRegime & policyMaturity', () => {
  const configs = [
    ['backorder', 'l1_static'],
    ['backorder', 'l2_error'],
    ['backorder', 'l3_dynamic'],
    ['hybrid', 'l2_error'],
    ['lost_sales', 'l3_dynamic'],
  ];
  for (const [demandRegime, policyMaturity] of configs) {
    let g = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
    for (let m = 0; m < 12; m += 1) {
      const actorBefore = cloneActor(g.human);
      const arena = g.currentArena;
      const shock = getShockForMonth(g.scenario, m);
      const dec = { ...getDefaultMonthDecision(g), airChasePct: 0, demandRegime, policyMaturity };
      const cf = simulateCounterfactualMonth(g, m, actorBefore, arena, shock, dec);
      const { game: ng, monthResult } = commitIbpMonth(g, dec);
      const p = monthResult.player;
      assert.ok(Math.abs(cf.ebtEur - p.ebtEur) < 1, `${demandRegime}/${policyMaturity} m=${m} EBT cf=${cf.ebtEur} real=${p.ebtEur}`);
      assert.ok(Math.abs(cf.co2Tonnes - p.co2Tonnes) < 0.01, `${demandRegime}/${policyMaturity} m=${m} CO2 cf=${cf.co2Tonnes} real=${p.co2Tonnes}`);
      assert.ok(Math.abs(cf.serviceLevelPct - p.serviceLevelPct) < 0.01, `${demandRegime}/${policyMaturity} m=${m} fill cf=${cf.serviceLevelPct} real=${p.serviceLevelPct}`);
      g = ng;
    }
  }
});

