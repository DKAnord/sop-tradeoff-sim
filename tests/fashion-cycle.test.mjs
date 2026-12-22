import assert from 'node:assert/strict';
import test from 'node:test';

import { buildDecisionContext } from '../src/engine/decision-context.mjs';
import { FASHION_MONTH_NAMES, FASHION_SCENARIOS, getDomainPack } from '../src/engine/domain-packs.mjs';
import { evaluateFashionFlow } from '../src/engine/fashion-physics.mjs';
import { commitIbpMonth, createIbpGame, getDefaultMonthDecision, previewMonthPlan } from '../src/engine/ibp-cycle.mjs';
import { cloneActor } from '../src/engine/ibp-helpers.mjs';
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
  // Advance to Feb (m=6) keeping clearance 0 so non-movers build up
  for (let m = 0; m < 6; m += 1) {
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
  assert.equal(seen[5].label, 'Jan');
  assert.equal(seen[5].isClearanceMonth, true);
  assert.ok(seen[5].endUnits <= 22_000.01, `Jan gate capped end stock <= 22k, got ${seen[5].endUnits}`);
  assert.equal(seen[11].label, 'Jul');
  assert.equal(seen[11].isClearanceMonth, true);
  assert.ok(seen[11].endUnits <= 22_000.01, `Jul gate capped end stock <= 22k, got ${seen[11].endUnits}`);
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
    operations: { patch: { opsResponseId: 'rebalance_smooth', pullForwardPct: 12, proactiveOffloadPct: 25 } },
  }, { fogActive: false });
  assert.equal(merged.mergedDecision.skuClearancePct, 30);
  assert.equal(merged.mergedDecision.proactiveOffloadPct, 25);

  const rp = resolveRoleplayMonth(fGame, {
    portfolio: { patch: { tailCutPct: 20, skuClearancePct: 30 } },
    operations: { patch: { opsResponseId: 'rebalance_smooth', pullForwardPct: 12, proactiveOffloadPct: 25 } },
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
    operations: { patch: { opsResponseId: 'rebalance_smooth', pullForwardPct: 14, proactiveOffloadPct: 0 } },
    portfolio: { patch: { tailCutPct: 18, skuClearancePct: 0 } },
  }, { fogActive: false });
  const rp1 = resolveRoleplayMonth(g, {
    operations: { patch: { opsResponseId: 'rebalance_smooth', pullForwardPct: 14, proactiveOffloadPct: 25 } },
    portfolio: { patch: { tailCutPct: 18, skuClearancePct: 30 } },
  }, { fogActive: false });
  assert.equal(rp1.roleplayReport.domainId, 'fashion_house');
  assert.equal(rp1.roleplayReport.baseSkuCount, 100_000);
  assert.notEqual(rp0.roleplayReport.seatReports.operations.enterpriseRippleEur, rp1.roleplayReport.seatReports.operations.enterpriseRippleEur);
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
  assert.ok(scarceRes.monthResult.proactiveClearedUnits < ff.proactiveClearedUnits, `Expected realized clear (${scarceRes.monthResult.proactiveClearedUnits}) < uncapped flow (${ff.proactiveClearedUnits})`);
  const expectedNm = Math.max(0, Math.round(scarceBefore - scarceRes.monthResult.proactiveClearedUnits + ff.newNonMoverInflowUnits));
  assert.equal(scarceRes.game.human.nonMoverUnits, expectedNm, 'nonMoverUnits must conserve realized cleared units');
});
