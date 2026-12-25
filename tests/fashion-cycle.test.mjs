import assert from 'node:assert/strict';
import test from 'node:test';

import { buildDecisionContext } from '../src/engine/decision-context.mjs';
import { FASHION_MONTH_NAMES, FASHION_SCENARIOS, getDomainCoverPolicy, getDomainPack } from '../src/engine/domain-packs.mjs';
import { evaluateFashionFlow, WHOLESALE_REALIZATION_HAIRCUT_PCT } from '../src/engine/fashion-physics.mjs';
import { runExecutiveDebate } from '../src/engine/finance-bridge.mjs';
import { commitIbpMonth, createIbpGame, getDefaultMonthDecision, previewMonthPlan } from '../src/engine/ibp-cycle.mjs';
import { buildBudgetBaseline, computeMonthPnl } from '../src/engine/game-eval.mjs';
import { computeZeroPlugBridge } from '../src/engine/finance-bridge.mjs';
import { cloneActor, normalizeDecision, resolveHorizonRmse, updateActorVintageHorizons } from '../src/engine/ibp-helpers.mjs';
import { evaluateSupplyConstraints } from '../src/engine/supply-network.mjs';
import { buildInviteUrl, parseMultiplayerUrl } from '../src/engine/mp-client.mjs';
import { ROLEPLAY_SEATS, buildSiloVisibleSignals, getRoleplaySeatsForDomain, mergeSeatDecisions, resolveRoleplayMonth, summarizeRoleplayYear } from '../src/engine/roleplay-silos.mjs';
import { getShockForMonth } from '../src/engine/shocks.mjs';
import { attributeTurnDecisions, simulateCounterfactualMonth } from '../src/engine/turn-attribution.mjs';

function assertNoBadNumbers(value, path = 'root', seen = new Set()) {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `Non-finite number at ${path}: ${value}`);
    return;
  }
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  for (const [k, v] of Object.entries(value)) {
    assertNoBadNumbers(v, `${path}.${k}`, seen);
  }
}

function runFashionYear(scenarioId, decisionFn = () => ({})) {
  let game = createIbpGame({ scenarioId });
  const bridges = [];
  const results = [];
  for (let m = 0; m < 12; m += 1) {
    const dec = { ...getDefaultMonthDecision(game), ...decisionFn(game, m) };
    const preview = previewMonthPlan(game, dec);
    bridges.push(preview.bridge);
    assert.equal(preview.monthLabel, FASHION_MONTH_NAMES[m], `${scenarioId} m=${m} label`);
    assert.ok(preview.fashionTelemetry, `${scenarioId} m=${m} fashionTelemetry present`);
    assert.equal(preview.bridge.residualEur, 0, `${scenarioId} m=${m} zero-plug bridge`);
    assert.ok(preview.decisionContext.fashion, `${scenarioId} m=${m} decisionContext.fashion present`);
    const { game: nextGame, monthResult } = commitIbpMonth(game, dec);
    results.push(monthResult);
    game = nextGame;
  }
  assert.equal(game.finished, true);
  assert.ok(game.review);
  assert.ok(game.review.conservation.residual < 1e-5, `${scenarioId} conservation residual=${game.review.conservation.residual}`);
  assertNoBadNumbers(game.review, `${scenarioId}.review`);
  assertNoBadNumbers(bridges, `${scenarioId}.bridges`);
  return { game, bridges, results };
}

test('all 4 fashion scenarios complete 12-month Aug-Jul runs with exact conservation & zero-plug bridge', () => {
  assert.equal(FASHION_SCENARIOS.length, 4);
  for (const sc of FASHION_SCENARIOS) {
    const { game, results } = runFashionYear(sc.id, (_g, m) => ({
      autoDebias: true,
      tailCutPct: 24,
      proactiveOffloadPct: m <= 3 ? 20 : 0,
      skuClearancePct: m === 5 || m === 11 ? 30 : 0,
      customerPolicy: 'pocket_margin_lp',
    }));
    assert.equal(game.domainId, 'fashion_house');
    assert.deepEqual(game.monthNames, FASHION_MONTH_NAMES);
    assert.deepEqual(results.map((r) => r.monthLabel), [...FASHION_MONTH_NAMES]);
    assert.equal(results[11].nextMonthLabel, null);
    assert.equal(game.review.decisionLog.length, 12);
    assert.equal(game.review.decisionLog[0].month, 'Aug');
    assert.equal(game.review.decisionLog[5].month, 'Jan');
    assert.equal(game.review.decisionLog[11].month, 'Jul');
  }
});

test('proactive wholesale offload (25%) beats 0% reactive double-handling (1.5x) in AW peak', () => {
  let game = createIbpGame({ scenarioId: 'fashion_peak_overflow' });
  // Advance to Oct (m=2), deep AW peak with wholesale surge shock
  for (let m = 0; m < 2; m += 1) {
    game = commitIbpMonth(game, { ...getDefaultMonthDecision(game), autoDebias: true }).game;
  }
  const base = { ...getDefaultMonthDecision(game), autoDebias: true, tailCutPct: 18 };
  const reactive = previewMonthPlan(game, { ...base, proactiveOffloadPct: 0 });
  const proactive = previewMonthPlan(game, { ...base, proactiveOffloadPct: 25 });

  const rf = reactive.fashionTelemetry.fashionFlow;
  const pf = proactive.fashionTelemetry.fashionFlow;
  assert.equal(rf.seasonTag, 'AW');
  assert.ok(rf.reactiveOverflowUnits > 0, `expected AW reactive overflow, got ${rf.reactiveOverflowUnits}`);
  assert.ok(pf.proactiveOffloadUnits > 0, 'expected proactive offload units');
  assert.ok(pf.proactiveSavingsVsReactiveEur > 0, 'expected proactive savings vs reactive');
  assert.ok(
    proactive.projectedMetrics.manualOverflowCostEur < reactive.projectedMetrics.manualOverflowCostEur,
    `expected proactive (${proactive.projectedMetrics.manualOverflowCostEur}) < reactive (${reactive.projectedMetrics.manualOverflowCostEur})`,
  );
  assert.ok(
    proactive.projectedMetrics.ebtEur > reactive.projectedMetrics.ebtEur,
    `expected proactive EBT (${proactive.projectedMetrics.ebtEur}) > reactive EBT (${reactive.projectedMetrics.ebtEur})`,
  );
});

test('SS months (Feb-Jul) have ample Automated Hub speed while Non-Movers bind Manual Overflow space', () => {
  const ssFlow = evaluateFashionFlow({
    monthIdx: 7, // Mar (SS)
    totalDemandUnits: 53_000,
    onHandUnits: 26_000,
    wholesaleShare: 0.35,
    proactiveOffloadPct: 0,
    skuClearancePct: 0,
    tailCutPct: 0,
    nonMoverStartUnits: 24_500,
    effLeadDays: 36,
  });
  assert.equal(ssFlow.seasonTag, 'SS');
  assert.ok(ssFlow.autoWaveUtilPct < 95, `expected ample SS auto wave speed, got ${ssFlow.autoWaveUtilPct}%`);
  assert.ok(ssFlow.manualSpaceUtilPct >= 85, `expected SS manual space bind, got ${ssFlow.manualSpaceUtilPct}%`);
  assert.equal(ssFlow.bindingMode, 'ss_nonmover_space');
});

test('skuClearancePct=30 shrinks nonMoverUnits and lowers Manual Overflow utilization', () => {
  let game = createIbpGame({ scenarioId: 'fashion_balanced' });
  // Advance to Dec (m=4, pre-Jan gate) keeping clearance 0 so non-movers build up
  for (let m = 0; m < 4; m += 1) {
    game = commitIbpMonth(game, { ...getDefaultMonthDecision(game), tailCutPct: 0, skuClearancePct: 0 }).game;
  }
  const startNonMovers = game.human.nonMoverUnits;
  assert.ok(startNonMovers > 11_500, `expected non-movers to grow, got ${startNonMovers}`);

  const base = getDefaultMonthDecision(game);
  const holdPrev = previewMonthPlan(game, { ...base, skuClearancePct: 0 });
  const clearPrev = previewMonthPlan(game, { ...base, skuClearancePct: 30 });

  assert.ok(clearPrev.fashionTelemetry.fashionFlow.proactiveClearedUnits > 0);
  assert.ok(
    clearPrev.fashionTelemetry.fashionFlow.nonMoverEndUnits < holdPrev.fashionTelemetry.fashionFlow.nonMoverEndUnits,
    'expected skuClearancePct=30 to reduce ending nonMoverUnits',
  );
  assert.ok(
    clearPrev.fashionTelemetry.fashionFlow.manualSpaceUtilPct < holdPrev.fashionTelemetry.fashionFlow.manualSpaceUtilPct,
    'expected skuClearancePct=30 to lower Manual Overflow utilization',
  );

  const { game: afterClear, monthResult } = commitIbpMonth(game, { ...base, skuClearancePct: 30 });
  assert.ok(afterClear.human.nonMoverUnits < startNonMovers, 'expected persisted nonMoverUnits drop after commit');
  assert.ok(monthResult.proactiveClearedUnits > 0);
  assert.equal(monthResult.bridge ?? null, null);
});

test('Jan (m=5) and Jul (m=11) dual seasonal clearance gates execute cleanly', () => {
  let game = createIbpGame({ scenarioId: 'fashion_balanced' });
  const seen = {};
  for (let m = 0; m < 12; m += 1) {
    const dec = { ...getDefaultMonthDecision(game), autoDebias: true, salesWeightPct: 65, skuClearancePct: 0, pullForwardPct: 20 };
    const { game: nextGame, monthResult } = commitIbpMonth(game, dec);
    if (m === 5 || m === 11) {
      seen[m] = {
        label: monthResult.monthLabel,
        isClearanceMonth: monthResult.fashionTelemetry.fashionFlow.isClearanceMonth,
        endOnHand: monthResult.player.workingCapitalEur,
        liquidated: monthResult.liquidatedUnits,
        endUnits: nextGame.human.onHandByFamily.core + nextGame.human.onHandByFamily.seasonal + nextGame.human.onHandByFamily.hero,
      };
    }
    game = nextGame;
  }
  const gateCap = getDomainCoverPolicy('fashion_house').gateCapUnits;
  assert.equal(gateCap, 140_000);
  assert.equal(seen[5].label, 'Jan');
  assert.equal(seen[5].isClearanceMonth, true);
  assert.ok(seen[5].endUnits <= gateCap + 0.01, `Jan gate capped end stock <= 140k, got ${seen[5].endUnits}`);
  assert.equal(seen[11].label, 'Jul');
  assert.equal(seen[11].isClearanceMonth, true);
  assert.ok(seen[11].endUnits <= gateCap + 0.01, `Jul gate capped end stock <= 140k, got ${seen[11].endUnits}`);
  assert.ok(game.review.conservation.residual < 1e-5);
});

test('fashion 5-seat role-play, consumer goods isolation & mp-client #pack= URL round-trip', () => {
  assert.equal(getRoleplaySeatsForDomain('consumer_goods'), ROLEPLAY_SEATS);
  const fSeats = getRoleplaySeatsForDomain('fashion_house');
  assert.notEqual(fSeats, ROLEPLAY_SEATS);
  assert.equal(fSeats.portfolio.title, 'Assortment & Brand Tail');
  assert.deepEqual(ROLEPLAY_SEATS.operations.ownedKeys, ['opsResponseId', 'pullForwardPct']);

  const fGame = createIbpGame({ scenarioId: 'fashion_balanced' });
  const merged = mergeSeatDecisions(fGame, {
    portfolio: { patch: { tailCutPct: 20, npiGate: 'full_launch', prepackRatio: 'balanced_packs', skuClearancePct: 30 } },
    operations: { patch: { opsResponseId: 'rebalance_smooth', pullForwardPct: 12 } },
    logistics: { patch: { proactiveOffloadPct: 25 } },
  }, { fogActive: false });
  assert.equal(merged.mergedDecision.skuClearancePct, 30);
  assert.equal(merged.mergedDecision.proactiveOffloadPct, 25);

  const rp = resolveRoleplayMonth(fGame, {
    portfolio: { patch: { tailCutPct: 20, skuClearancePct: 30 } },
    operations: { patch: { opsResponseId: 'rebalance_smooth', pullForwardPct: 12 } },
    logistics: { patch: { proactiveOffloadPct: 25 } },
  }, { fogActive: false });
  assert.equal(rp.roleplayReport.monthLabel, 'Aug');
  assert.ok(rp.monthResult.fashionTelemetry);

  // Default consumer goods stays isolated from fashion telemetry
  const cgGame = createIbpGame({ scenarioId: 'balanced_year' });
  assert.equal(cgGame.domainId, 'consumer_goods');
  const cgPrev = previewMonthPlan(cgGame);
  assert.equal(cgPrev.fashionTelemetry, null);
  assert.equal(buildDecisionContext(cgGame, cgPrev).fashion, undefined);
  assert.equal(getDomainPack('consumer_goods').monthNames[0], 'Jan');

  // mp-client #pack= URL round-trip & sanitization
  const url = buildInviteUrl('https://example.org/sim/?stale=1#old', 'k7m4p2', null, 'AbC_123-xyz!');
  assert.equal(url, 'https://example.org/sim/?room=K7M4P2#pack=AbC_123-xyz');
  const parsed = parseMultiplayerUrl(url);
  assert.equal(parsed.roomCode, 'K7M4P2');
  assert.equal(parsed.relayUrl, null);
  assert.equal(parsed.packHash, 'AbC_123-xyz');

  const noPack = parseMultiplayerUrl('https://example.org/sim/?room=K7M4P2#play');
  assert.deepEqual(noPack, { roomCode: 'K7M4P2', relayUrl: null });
  assert.equal(noPack.packHash, null);
  const badPack = parseMultiplayerUrl('https://example.org/sim/?room=K7M4P2#pack=bad<script>');
  assert.equal(badPack.packHash, null);

  const longUrl = buildInviteUrl('https://example.org/sim/', 'K7M4P2', null, 'a'.repeat(3000));
  assert.equal(parseMultiplayerUrl(longUrl).packHash.length, 2400);
});

test('v11.1: 0/48 Fashion counterfactual parity mismatches across all 4 scenarios × 12 months', () => {
  let total = 0;
  let mismatches = 0;
  for (const sc of FASHION_SCENARIOS) {
    let game = createIbpGame({ scenarioId: sc.id });
    for (let m = 0; m < 12; m += 1) {
      const actorBefore = cloneActor(game.human);
      const arena = game.currentArena;
      const shock = getShockForMonth(game.scenario, m);
      const dec = {
        ...getDefaultMonthDecision(game),
        tailCutPct: 24,
        proactiveOffloadPct: m <= 3 ? 25 : 0,
        skuClearancePct: m === 5 || m === 11 ? 30 : 0,
        customerPolicy: 'pocket_margin_lp',
      };
      const cf = simulateCounterfactualMonth(game, m, actorBefore, arena, shock, dec);
      const { game: nextGame, monthResult } = commitIbpMonth(game, dec);
      const p = monthResult.player;
      total += 1;
      if (Math.abs(cf.ebtEur - p.ebtEur) >= 1 || Math.abs(cf.co2Tonnes - p.co2Tonnes) >= 0.01) mismatches += 1;
      assert.ok(Math.abs(cf.ebtEur - p.ebtEur) < 1, `${sc.id} m=${m} EBT cf=${cf.ebtEur} real=${p.ebtEur}`);
      assert.ok(Math.abs(cf.co2Tonnes - p.co2Tonnes) < 0.01, `${sc.id} m=${m} CO2 cf=${cf.co2Tonnes} real=${p.co2Tonnes}`);
      assert.ok(Math.abs(cf.serviceLevelPct - p.serviceLevelPct) < 0.01, `${sc.id} m=${m} fill cf=${cf.serviceLevelPct} real=${p.serviceLevelPct}`);
      game = nextGame;
    }
  }
  assert.equal(total, 48);
  assert.equal(mismatches, 0);
});

test('v11.1: Fashion attribution, Role-Play ripple/signals & nonMoverUnits conservation under scarce endOnHand', () => {
  let g = createIbpGame({ scenarioId: 'fashion_peak_overflow' });
  for (let m = 0; m < 2; m += 1) {
    g = commitIbpMonth(g, { ...getDefaultMonthDecision(g), autoDebias: true, tailCutPct: 0, skuClearancePct: 0 }).game;
  }
  const attr = attributeTurnDecisions({
    game: g,
    monthIdx: 2,
    actorBefore: cloneActor(g.human),
    arena: g.currentArena,
    shock: getShockForMonth(g.scenario, 2),
    decision: { ...getDefaultMonthDecision(g), tailCutPct: 24, proactiveOffloadPct: 25, skuClearancePct: 30 },
  });
  const allIds = new Set([...attr.positives, ...attr.negatives].map((x) => x.id));
  assert.ok(allIds.has('proactive_offload'), `Expected proactive_offload attribution, got ${[...allIds]}`);
  assert.ok(allIds.has('sku_clearance'), `Expected sku_clearance attribution, got ${[...allIds]}`);
  assert.equal(JSON.stringify(attr).includes('1,200'), false, 'Fashion attribution must never output 1,200');

  const rp0 = resolveRoleplayMonth(g, {
    operations: { patch: { opsResponseId: 'rebalance_smooth', pullForwardPct: 14 } },
    logistics: { patch: { proactiveOffloadPct: 0 } },
    portfolio: { patch: { tailCutPct: 18, skuClearancePct: 0 } },
  }, { fogActive: false });
  const rp1 = resolveRoleplayMonth(g, {
    operations: { patch: { opsResponseId: 'rebalance_smooth', pullForwardPct: 14 } },
    logistics: { patch: { proactiveOffloadPct: 25 } },
    portfolio: { patch: { tailCutPct: 18, skuClearancePct: 30 } },
  }, { fogActive: false });
  assert.equal(rp1.roleplayReport.domainId, 'fashion_house');
  assert.equal(rp1.roleplayReport.baseSkuCount, 100_000);
  assert.notEqual(rp0.roleplayReport.seatReports.logistics.enterpriseRippleEur, rp1.roleplayReport.seatReports.logistics.enterpriseRippleEur);
  assert.notEqual(rp0.roleplayReport.seatReports.portfolio.enterpriseRippleEur, rp1.roleplayReport.seatReports.portfolio.enterpriseRippleEur);

  const pfSig = buildSiloVisibleSignals('portfolio', g, {}, { fogActive: true });
  assert.equal(JSON.stringify(pfSig.visibleMetrics).includes('/ 1,200'), false);
  assert.equal(JSON.stringify(pfSig.blindSpots).includes('1,200'), false);
  assert.match(JSON.stringify(pfSig.visibleMetrics), /100,000/);

  const sum = summarizeRoleplayYear(rp1.game);
  assert.match(sum.seatSummaries.portfolio.empathyLesson, /100,000|Decoupled|Integrated IBP/);

  // Force scarce ending stock so endOnHand < fashionFlow.proactiveClearedUnits
  const scarceActor = cloneActor(g.human);
  scarceActor.onHandByFamily = { core: 500, seasonal: 500, hero: 500 };
  for (const fid of ['core', 'seasonal', 'hero']) scarceActor.pipelineByFamily[fid][g.monthIndex] = 0;
  scarceActor.nonMoverUnits = 45_000;
  const scarce = { ...g, human: scarceActor };
  const scarceBefore = scarce.human.nonMoverUnits;
  const scarceDec = { ...getDefaultMonthDecision(scarce), skuClearancePct: 50, airChasePct: 0, pullForwardPct: 0 };
  const scarceRes = commitIbpMonth(scarce, scarceDec);
  const ff = scarceRes.monthResult.fashionTelemetry.fashionFlow;
  assert.ok(scarceRes.monthResult.proactiveClearedUnits <= ff.proactiveClearedUnits);
  assert.ok(scarceRes.monthResult.proactiveClearedUnits <= 1_500, 'cleared units must respect physical on-hand stock');
  assert.equal(
    scarceRes.game.human.nonMoverUnits, 0,
    `expected reconciled nonMoverUnits === 0 at zero endOnHand, got ${scarceRes.game.human.nonMoverUnits}`,
  );
});

test('v12.0 regressions: continuous skuClearancePct, leadTime<30 mass conservation, uncensored Bot, physical tailExit, split bridge & vintageHorizons', () => {
  // Bug #2: continuous skuClearancePct (20, 10) honored instead of wiped to 0
  const norm20 = normalizeDecision({ skuClearancePct: 20 }, { recommendedModelId: 'ensemble', models: [] }, null);
  const norm10 = normalizeDecision({ skuClearancePct: 10 }, { recommendedModelId: 'ensemble', models: [] }, null);
  assert.equal(norm20.skuClearancePct, 20);
  assert.equal(norm10.skuClearancePct, 10);

  // Bug #7: resolveHorizonRmse prefers cumRmseTotal
  assert.equal(resolveHorizonRmse({ cumRmseTotal: 1234.4, rmseTotal: 9999, rmse: 5555 }), 1234);

  // Bug #9: vintageHorizons same-target-month yields €0 churn at 0% revision across seasonal ramps
  const actorV = cloneActor(createIbpGame({ scenarioId: 'balanced_year' }).human);
  updateActorVintageHorizons(actorV, 0, {
    totalUnits: 40_000,
    bandByMonth: [{ p50: 40_000 }, { p50: 62_000 }, { p50: 78_000 }],
  }, 1);
  assert.equal(actorV.vintageHorizons[1].lag1, 62_000);
  assert.equal(actorV.vintageHorizons[2].lag2, 78_000);
  updateActorVintageHorizons(actorV, 1, {
    totalUnits: 62_000,
    bandByMonth: [{ p50: 62_000 }, { p50: 78_000 }, { p50: 54_000 }],
  }, 1);
  assert.equal(actorV.vintageHorizons[2].lag1, 78_000);
  assert.equal(actorV.vintageHorizons[2].lag2, 78_000);
  const churnZero = evaluateSupplyConstraints({
    totalConsensusUnits: 78_000, prevLag1Total: actorV.vintageHorizons[2].lag1,
    prevLag2Total: actorV.vintageHorizons[2].lag2, useVintageChurn: true,
  });
  assert.equal(churnZero.frozenChurnTaxEur, 0);

  // Bug #10: leadTimeDays = 27 (lo === 0) preserves exact mass conservation (residual === 0)
  let ltGame = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  ltGame = { ...ltGame, human: { ...cloneActor(ltGame.human), leadTimeDays: 27 }, scenario: { ...ltGame.scenario, baseLeadTimeDays: 27 } };
  while (!ltGame.finished) {
    ltGame = commitIbpMonth(ltGame, { ...getDefaultMonthDecision(ltGame), airChasePct: 0 }).game;
  }
  assert.ok(ltGame.review.conservation.residual < 1e-6, `Expected near-zero residual, got ${ltGame.review.conservation.residual}`);

  // Bug #11: human censoredHistory does NOT poison Bot history or Bot forecast
  let cenGame = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 3030 });
  let cleanGame = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 3030 });
  for (let m = 0; m < 6; m += 1) {
    cenGame = commitIbpMonth(cenGame, { ...getDefaultMonthDecision(cenGame), censoredHistory: true, salesWeightPct: 0, airChasePct: 0 }).game;
    cleanGame = commitIbpMonth(cleanGame, { ...getDefaultMonthDecision(cleanGame), censoredHistory: false, salesWeightPct: 0, airChasePct: 0 }).game;
  }
  assert.ok(cenGame.human.censoredMonthsCount > 0, 'Expected human stockout censoring to trigger');
  assert.deepEqual(cenGame.botHistoryByFamily, cleanGame.botHistoryByFamily);
  assert.equal(cenGame.bot.cumEbtEur, cleanGame.bot.cumEbtEur);

  // Bug #4: realistic liquidation write-off <= 105% COGS
  const cgActor = cloneActor(createIbpGame({ scenarioId: 'balanced_year', seed: 2026 }).human);
  cgActor.onHandByFamily = { core: 50_000, seasonal: 50_000, hero: 50_000 };
  const fakeFlow = evaluateSupplyConstraints({ totalConsensusUnits: 30_000, domainId: 'consumer_goods' });
  const cgPnl = computeMonthPnl({
    actor: cgActor, monthIdx: 11, demandByFamily: { core: 10_000, seasonal: 10_000, hero: 10_000 },
    constraints: fakeFlow, isDec: true, domainId: 'consumer_goods',
  });
  assert.ok(cgPnl.liquidatedUnits > 0);
  // Weighted max avg COGS across equal shares (14.5, 19.5, 23.0) = 19.0
  assert.ok(cgPnl.liquidationLossEur / cgPnl.liquidatedUnits <= 19.0 * 1.05 + 0.01);

  // Bug #5: physical tailExitUnits deduction + prorated write-off + zero double-charge
  const pfPnl = computeMonthPnl({
    actor: { ...cgActor, onHandByFamily: { core: 1_000, seasonal: 1_000, hero: 1_000 } },
    monthIdx: 2, demandByFamily: { core: 10_000, seasonal: 10_000, hero: 10_000 },
    constraints: { ...fakeFlow, oceanUnits: 0, airUnits: 0, nearshoreUnits: 0, constrainedSupplyUnits: 3_000 },
    isDec: false, domainId: 'consumer_goods',
    portfolio: { tailExitUnits: 10_000, tailExitWriteOffEur: 100_000, complexityCostSavedEur: 0 },
  });
  assert.equal(pfPnl.actualTailExitUnits, 0);
  assert.equal(pfPnl.tailExitWriteOffEur, 0);

  // Bug #12b: Split Finance Bridge emits Fashion Overflow & Rent with residualEur === 0
  const fGame = createIbpGame({ scenarioId: 'fashion_peak_overflow', seed: 2027 });
  const fPrev = previewMonthPlan(fGame, { ...getDefaultMonthDecision(fGame), tailCutPct: 20, proactiveOffloadPct: 15 });
  const fIds = fPrev.bridge.steps.map((s) => s.id);
  assert.equal(fPrev.bridge.residualEur, 0);
  assert.ok(fIds.includes('portfolio_exit'));
  assert.ok(fIds.includes('fashion_warehouse'));
  assert.ok(fIds.includes('customer_cts'));
  assert.ok(!fIds.includes('portfolio_cts'));

  // Bug #12b: policy_switch attribution card emitted on switch, zero fake fee when holding
  let swGame = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  swGame = commitIbpMonth(swGame, { ...getDefaultMonthDecision(swGame), prepackRatio: 'strict_prepack' }).game;
  const swAttr = attributeTurnDecisions({
    game: swGame, monthIdx: 1, actorBefore: cloneActor(swGame.human), arena: swGame.currentArena,
    shock: getShockForMonth(swGame.scenario, 1),
    decision: { ...getDefaultMonthDecision(swGame), prepackRatio: 'balanced_packs' },
  });
  assert.ok(swAttr.negatives.some((n) => n.id === 'policy_switch'));
  const holdPrev = previewMonthPlan(swGame, { ...getDefaultMonthDecision(swGame), prepackRatio: 'strict_prepack' });
  assert.equal(holdPrev.projectedMetrics.policySwitchFeeEur, 0);
  const legacyBridge = computeZeroPlugBridge({
    budgetBaseline: buildBudgetBaseline(swGame.scenario)[0],
    planMetrics: { ...buildBudgetBaseline(swGame.scenario)[0], portfolioCtsNetCostEur: 12_000 },
  });
  assert.equal(legacyBridge.residualEur, 0);
});

test('v12.1 S3-1 & S3-5: real cash flow (EBT - dWC), CFO negative-FCF flag & 4.5% wholesale realization haircut', () => {
  // S3-1: cashEur moves by freeCashFlowEur === ebtEur - wcDeltaEur; WC build drags FCF immediately
  let g = createIbpGame({ scenarioId: 'fashion_peak_overflow', seed: 2027 });
  const startCash = g.human.cashEur;
  let runningCash = startCash;
  for (let m = 0; m < 6; m += 1) {
    const dec = { ...getDefaultMonthDecision(g), pullForwardPct: m === 0 ? 24 : 0, tailCutPct: 20, proactiveOffloadPct: m <= 3 ? 15 : 0 };
    const prev = previewMonthPlan(g, dec);
    const pm = prev.projectedMetrics;
    assert.equal(prev.bridge.residualEur, 0, `m=${m} bridge residual must be 0`);
    assert.equal(pm.freeCashFlowEur, pm.ebtEur - pm.wcDeltaEur, `m=${m} FCF identity`);

    // S3-5: grossWholesaleRevenueEur vs netInvoicedRevenueEur without double-haircut
    assert.equal(WHOLESALE_REALIZATION_HAIRCUT_PCT, 0.045);
    assert.equal(pm.grossWholesaleRevenueEur, pm.revenueEur + pm.wholesaleRealizationHaircutEur);
    assert.ok(pm.wholesaleRealizationHaircutEur > 0, `m=${m} expected positive wholesale haircut`);
    assert.ok(
      Math.abs(pm.faceVsAllIn.netInvoicedRevenueEur - pm.revenueEur) <= 1,
      `m=${m} faceVsAllIn.netInvoicedRevenueEur (${pm.faceVsAllIn.netInvoicedRevenueEur}) must match revenueEur (${pm.revenueEur})`,
    );

    const { game: nextGame, monthResult } = commitIbpMonth(g, dec);
    const p = monthResult.player;
    assert.equal(p.freeCashFlowEur, p.ebtEur - p.wcDeltaEur);
    runningCash += p.freeCashFlowEur;
    assert.equal(nextGame.human.cashEur, runningCash, `m=${m} cashEur must track EBT - dWC`);
    const entry = nextGame.human.monthlyLog[m];
    assert.equal(entry.wcDeltaEur, p.wcDeltaEur);
    assert.equal(entry.freeCashFlowEur, p.freeCashFlowEur);
    assert.equal(entry.cashEur, runningCash);
    g = nextGame;
  }

  // CFO persona flags negative FCF / large WC build even when EBT > 0
  const debate = runExecutiveDebate({
    planMetrics: { ebtEur: 280_000, freeCashFlowEur: -60_000, wcDeltaEur: 340_000, workingCapitalEur: 1_900_000 },
    constraints: { peakHubUtilPct: 86, serviceLevelPct: 95 },
    domainId: 'fashion_house',
  });
  const cfo = debate.personas.find((x) => x.role === 'CFO');
  assert.ok(cfo && (cfo.stance === 'block' || cfo.stance === 'caution'), `Expected CFO block/caution on negative FCF, got ${cfo?.stance}`);

  // Also check 0/48 Fashion counterfactual parity includes wcDeltaEur & freeCashFlowEur
  let mismatches = 0;
  for (const sc of FASHION_SCENARIOS) {
    let fg = createIbpGame({ scenarioId: sc.id });
    for (let m = 0; m < 12; m += 1) {
      const dec = { ...getDefaultMonthDecision(fg), tailCutPct: 24, proactiveOffloadPct: m <= 3 ? 20 : 0, skuClearancePct: m === 5 || m === 11 ? 30 : 0 };
      const cf = simulateCounterfactualMonth(fg, m, cloneActor(fg.human), fg.currentArena, getShockForMonth(fg.scenario, m), dec);
      const { game: ng, monthResult } = commitIbpMonth(fg, dec);
      if (
        Math.abs(cf.ebtEur - monthResult.player.ebtEur) >= 1
        || Math.abs(cf.wcDeltaEur - monthResult.player.wcDeltaEur) >= 1
        || Math.abs(cf.freeCashFlowEur - monthResult.player.freeCashFlowEur) >= 1
      ) mismatches += 1;
      fg = ng;
    }
  }
  assert.equal(mismatches, 0);
});

test('v12.3: Multi-Brand Fashion week cover calibrates ~8-10w best-in-class, 12-14w portfolio, and explodes >=18w on uncleared season step-out', () => {
  const fPol = getDomainCoverPolicy('fashion_house');
  const cgPol = getDomainCoverPolicy('consumer_goods');
  assert.equal(cgPol.minHealthyWos, 2.2);
  assert.equal(cgPol.maxHealthyWos, 4.8);
  assert.equal(cgPol.gateCapUnits, 22_000);
  assert.equal(fPol.minHealthyWos, 7.0);
  assert.equal(fPol.maxHealthyWos, 14.2);
  assert.equal(fPol.gateCapUnits, 140_000);

  // 1. Best-in-class Integrated IBP (OR Bot) holds average End Cover inside ~7.8w-10.4w across all 4 Fashion scenarios
  for (const sc of FASHION_SCENARIOS) {
    let g = createIbpGame({ scenarioId: sc.id });
    const wosList = [];
    while (!g.finished) {
      const prev0 = previewMonthPlan(g, getDefaultMonthDecision(g));
      const botDec = prev0.botPreview.decision;
      const prev = previewMonthPlan(g, botDec);
      wosList.push(prev.decisionContext.situation.projectedEndWosWeeks);
      if (prev.decisionContext.situation.projectedEndWosWeeks < fPol.minHealthyWos) {
        assert.equal(prev.decisionContext.situation.coverStatus, 'lean');
      }
      g = commitIbpMonth(g, botDec).game;
    }
    const avgWos = wosList.reduce((a, b) => a + b, 0) / wosList.length;
    assert.ok(avgWos >= 7.8 && avgWos <= 10.6, `${sc.id} OR Bot avg WOS ${avgWos.toFixed(2)}w outside ~8-10w best-in-class band`);
  }

  // 2. Uncleared multi-brand portfolio runs ~12-14w across active season and explodes >=18w stepping out of season + binds SS manual cube
  let gUnclr = createIbpGame({ scenarioId: 'fashion_weather_delay' });
  const unclrWos = [];
  let maxStepOutWos = 0;
  let ssManualBinds = 0;
  while (!gUnclr.finished) {
    const m = gUnclr.monthIndex;
    const dec = { ...getDefaultMonthDecision(gUnclr), salesWeightPct: 75, autoDebias: false, tailCutPct: 0, skuClearancePct: 0, markdownAction: 'hold' };
    const prev = previewMonthPlan(gUnclr, dec);
    const endWos = prev.decisionContext.situation.projectedEndWosWeeks;
    unclrWos.push(endWos);
    if (m === 4 || m === 5 || m === 9 || m === 10 || m === 11) {
      maxStepOutWos = Math.max(maxStepOutWos, endWos);
    }
    if (m >= 6 && prev.fashionTelemetry.fashionFlow.manualSpaceUtilPct >= 100) {
      ssManualBinds += 1;
    }
    gUnclr = commitIbpMonth(gUnclr, dec).game;
  }
  const avgUnclrWos = unclrWos.reduce((a, b) => a + b, 0) / unclrWos.length;
  assert.ok(avgUnclrWos >= 12.0, `Expected uncleared portfolio avg WOS >= 12w, got ${avgUnclrWos.toFixed(2)}w`);
  assert.ok(maxStepOutWos >= 18.0, `Expected uncleared season step-out cover explosion >= 18w, got ${maxStepOutWos.toFixed(2)}w`);
  assert.ok(ssManualBinds >= 4, `Expected uncleared AW carryover non-movers to bind SS Manual Overflow cube in >=4 SS months, got ${ssManualBinds}`);
  assert.ok(gUnclr.review.conservation.residual < 1e-6);

  // 3. Pre-Sold cross-dock (~1.2w dwell) vs Sold-from-Stock WOS split: Sold-from-Stock WOS > Blended WOS in drop months, and Pre-Sold share collapses at Jan/Jul step-out
  let gSplit = createIbpGame({ scenarioId: 'fashion_balanced' });
  const sepPrev = previewMonthPlan(commitIbpMonth(gSplit, getDefaultMonthDecision(gSplit)).game, getDefaultMonthDecision(gSplit));
  assert.ok(sepPrev.decisionContext.fashion.preSoldSharePct >= 34, `Expected >=34% Pre-Sold share in Sep AW drop wave, got ${sepPrev.decisionContext.fashion.preSoldSharePct}%`);
  assert.ok(
    sepPrev.decisionContext.fashion.soldFromStockEndWosWeeks > sepPrev.decisionContext.situation.projectedEndWosWeeks,
    `Expected Sold-from-Stock WOS (${sepPrev.decisionContext.fashion.soldFromStockEndWosWeeks}w) > Blended WOS (${sepPrev.decisionContext.situation.projectedEndWosWeeks}w) during pre-order drop window`,
  );
  for (let m = 0; m < 5; m += 1) gSplit = commitIbpMonth(gSplit, getDefaultMonthDecision(gSplit)).game;
  const janPrev = previewMonthPlan(gSplit, getDefaultMonthDecision(gSplit));
  assert.ok(janPrev.decisionContext.fashion.preSoldSharePct <= 14, `Expected <=14% Pre-Sold share at Jan AW step-out, got ${janPrev.decisionContext.fashion.preSoldSharePct}%`);
});
