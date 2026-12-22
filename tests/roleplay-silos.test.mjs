import test from 'node:test';
import assert from 'node:assert/strict';
import { createIbpGame } from '../src/engine/ibp-cycle.mjs';
import {
  SEAT_IDS,
  ROLEPLAY_SEATS,
  FOG_MODES,
  isFogActiveForMonth,
  pickAiSiloDecision,
  mergeSeatDecisions,
  buildSiloVisibleSignals,
  resolveRoleplayMonth,
  summarizeRoleplayYear,
} from '../src/engine/roleplay-silos.mjs';

test('SEAT_IDS and ROLEPLAY_SEATS expose frozen 5-seat catalog with disjoint ownedKeys', () => {
  assert.deepEqual([...SEAT_IDS], ['portfolio', 'sales', 'operations', 'logistics', 'customer']);
  assert.ok(Object.isFrozen(SEAT_IDS));
  assert.ok(Object.isFrozen(ROLEPLAY_SEATS));
  assert.deepEqual([...FOG_MODES], ['workshop_arc', 'siloed', 'integrated']);

  const seenKeys = new Set();
  for (const seatId of SEAT_IDS) {
    const seat = ROLEPLAY_SEATS[seatId];
    assert.ok(seat && Object.isFrozen(seat), `Seat ${seatId} must be frozen`);
    assert.equal(seat.id, seatId);
    assert.ok(seat.title.length > 5 && seat.shortTitle.length > 2);
    assert.ok(seat.mandate.length > 15 && seat.blindSpotSummary.length > 15);
    assert.equal(seat.rationales.length, 3);
    for (const key of seat.ownedKeys) {
      assert.equal(seenKeys.has(key), false, `Duplicate ownedKey ${key}`);
      seenKeys.add(key);
    }
  }
  assert.equal(seenKeys.size, 14);
  assert.equal([...ROLEPLAY_SEATS].length, 5);
});

test('Test 1: 12-month integrated AI team beats siloed AI team while siloed seats score >= 78 locally', () => {
  for (const scenarioId of ['balanced_year', 'boom_bust_peak']) {
    let siloGame = createIbpGame({ scenarioId });
    let intGame = createIbpGame({ scenarioId });

    for (let m = 0; m < 12; m += 1) {
      const siloStep = resolveRoleplayMonth(siloGame, {}, { fogActive: true });
      const intStep = resolveRoleplayMonth(intGame, {}, { fogActive: false });
      siloGame = siloStep.game;
      intGame = intStep.game;
      assert.ok(siloStep.monthResult.roleplayReport, 'monthResult must attach roleplayReport');
      assert.equal(siloStep.roleplayReport.seatReports.length, 5);
    }

    const siloSum = summarizeRoleplayYear(siloGame);
    const intSum = summarizeRoleplayYear(intGame);

    assert.ok(
      intSum.companyEbtEur > siloSum.companyEbtEur + 300_000,
      `${scenarioId}: expected integrated EBT (${intSum.companyEbtEur}) >> siloed EBT (${siloSum.companyEbtEur})`,
    );
    assert.ok(
      intSum.totalSlaChargebacksEur < siloSum.totalSlaChargebacksEur,
      `${scenarioId}: expected integrated SLA (${intSum.totalSlaChargebacksEur}) < siloed SLA (${siloSum.totalSlaChargebacksEur})`,
    );
    assert.ok(siloSum.totalSlaChargebacksEur >= 80_000, `${scenarioId}: siloed SLA penalties should be material`);
    assert.ok(
      intSum.totalChurnTaxEur < siloSum.totalChurnTaxEur,
      `${scenarioId}: expected integrated churn (${intSum.totalChurnTaxEur}) < siloed churn (${siloSum.totalChurnTaxEur})`,
    );
    assert.ok(
      intSum.playerBalancedScore > siloSum.playerBalancedScore + 15,
      `${scenarioId}: expected integrated balanced score (${intSum.playerBalancedScore}) >> siloed (${siloSum.playerBalancedScore})`,
    );

    for (const seatSummary of siloSum.seatSummaries) {
      assert.ok(
        seatSummary.avgLocalRoleScore >= 78,
        `${scenarioId} ${seatSummary.seatId}: expected narrow localRoleScore >= 78, got ${seatSummary.avgLocalRoleScore}`,
      );
    }
    const totalSiloTensions = siloSum.seatSummaries.reduce((acc, s) => acc + s.siloTensionCount, 0);
    assert.ok(totalSiloTensions >= 15, `Expected frequent silo_tension verdicts under fog, got ${totalSiloTensions}`);
    assert.equal(
      intSum.seatSummaries.reduce((acc, s) => acc + s.siloTensionCount, 0),
      0,
      'Integrated AI benchmark seats should have 0 silo_tension collisions',
    );
  }
});

test('Test 2: workshop_arc flips isFogActiveForMonth at Month 6 and summarizeRoleplayYear splits H1 vs H2', () => {
  for (let m = 0; m < 12; m += 1) {
    assert.equal(isFogActiveForMonth({ fogMode: 'workshop_arc' }, m), m < 6, `workshop_arc month ${m}`);
    assert.equal(isFogActiveForMonth({}, m), m < 6, `default workshop_arc month ${m}`);
    assert.equal(isFogActiveForMonth({ fogMode: 'siloed' }, m), true);
    assert.equal(isFogActiveForMonth({ fogMode: 'integrated' }, m), false);
    assert.equal(isFogActiveForMonth({ fogMode: 'siloed', fogOverride: 'clear' }, m), false);
    assert.equal(isFogActiveForMonth({ fogMode: 'integrated', fogOverride: 'fog' }, m), true);
  }

  let game = createIbpGame({ scenarioId: 'balanced_year' });
  const holders = {
    portfolio: 'Freja',
    sales: 'Mikkel',
    operations: 'Sofia',
    logistics: 'Kasper',
    customer: 'Astrid',
  };
  for (let m = 0; m < 12; m += 1) {
    const fogActive = isFogActiveForMonth({ fogMode: 'workshop_arc' }, m);
    game = resolveRoleplayMonth(game, {}, { fogActive, seatHolders: holders }).game;
  }

  assert.equal(game.finished, true);
  const summary = summarizeRoleplayYear(game);
  assert.equal(summary.totalMonths, 12);
  assert.equal(summary.hasBothActs, true);
  assert.equal(summary.siloedMonths.length, 6);
  assert.equal(summary.integratedMonths.length, 6);
  assert.ok(summary.actComparison.monthlyEbtLiftEur > 100_000);
  assert.ok(summary.actComparison.ebtVsBotLiftEur > 50_000);
  assert.ok(summary.actComparison.slaSavedPerMonthEur > 0);
  assert.equal(summary.seatSummaries.length, 5);
  assert.equal(summary.seatSummaries.operations.holderName, 'Sofia');
  for (const s of summary.seatSummaries) {
    assert.ok(s.empathyLesson.length > 30);
  }
});

test('Test 3: buildSiloVisibleSignals enforces fog blind spots and calibrates local departmental incentives', () => {
  const game = createIbpGame({ scenarioId: 'balanced_year' });
  const secretPeerDrafts = {
    portfolio: { patch: { tailCutPct: 24, npiGate: 'defer_hold', prepackRatio: 'strict_prepack' } },
    operations: { patch: { opsResponseId: 'ration_defer', pullForwardPct: 0 } },
  };

  const salesFog = buildSiloVisibleSignals('sales', game, { salesWeightPct: 80, autoDebias: false, markdownAction: 'hold' }, {
    fogActive: true,
    peerDrafts: secretPeerDrafts,
  });
  const salesFogNoPeers = buildSiloVisibleSignals('sales', game, { salesWeightPct: 80, autoDebias: false, markdownAction: 'hold' }, {
    fogActive: true,
    peerDrafts: {},
  });

  assert.equal(salesFog.fogActive, true);
  assert.equal(salesFog.fullPreview, null);
  assert.equal(salesFog.blindSpots.length, 4);
  assert.equal(salesFog.blindSpots.some((b) => b.seatId === 'sales'), false);
  for (const b of salesFog.blindSpots) {
    assert.ok(b.deptLabel.length > 4 && b.lockedMetricLabel.includes('Hidden') && b.rumorText.length > 15);
  }
  // Hidden peer drafts must NEVER leak into visible metrics or local KPI while fog is active.
  assert.deepEqual(salesFog.visibleMetrics, salesFogNoPeers.visibleMetrics);
  assert.equal(salesFog.localRoleKpi.score, salesFogNoPeers.localRoleKpi.score);
  assert.ok(salesFog.localRoleKpi.score >= 88 && salesFog.localRoleKpi.score <= 96, `Sales 80% wt KPI: ${salesFog.localRoleKpi.score}`);

  const pfFog = buildSiloVisibleSignals('portfolio', game, { tailCutPct: 0, npiGate: 'full_launch' }, { fogActive: true });
  assert.ok(pfFog.localRoleKpi.score >= 90, `Portfolio 0% cut KPI: ${pfFog.localRoleKpi.score}`);

  const opsFog = buildSiloVisibleSignals('operations', game, { opsResponseId: 'ration_defer', pullForwardPct: 0 }, { fogActive: true });
  assert.ok(opsFog.localRoleKpi.score >= 85, `Ops ration_defer KPI: ${opsFog.localRoleKpi.score}`);

  // Lifting fog unlocks fullPreview and live peerDrafts coordination.
  const salesClear = buildSiloVisibleSignals('sales', game, { salesWeightPct: 38, autoDebias: true }, {
    fogActive: false,
    peerDrafts: secretPeerDrafts,
  });
  assert.equal(salesClear.fogActive, false);
  assert.equal(salesClear.blindSpots.length, 0);
  assert.ok(salesClear.fullPreview !== null);
  assert.equal(salesClear.fullPreview.decisionSummary.tailCutPct, 24);
  assert.equal(salesClear.fullPreview.decisionSummary.opsResponseId, 'ration_defer');

  // Regression: zero NaN/undefined across all 5 seats' visibleMetrics, localRoleKpi & humanized callSummary.
  for (const fog of [true, false]) {
    for (const sid of SEAT_IDS) {
      const sig = buildSiloVisibleSignals(sid, game, {}, { fogActive: fog });
      assert.doesNotMatch(JSON.stringify(sig.localRoleKpi), /NaN|undefined/);
      for (const vm of sig.visibleMetrics) {
        assert.doesNotMatch(`${vm.label} ${vm.value} ${vm.hint}`, /NaN|undefined/, `${sid} fog=${fog} metric NaN/undefined`);
      }
    }
  }
  const rep = resolveRoleplayMonth(game, {
    sales: { patch: { modelId: 'ml_driver', salesWeightPct: 80, autoDebias: false, markdownAction: 'hold' } },
    operations: { patch: { opsResponseId: 'ration_defer', pullForwardPct: 0 } },
  }, { fogActive: true }).roleplayReport;
  assert.match(rep.seatReports.sales.callSummary, /Ridge OLS/);
  assert.match(rep.seatReports.operations.callSummary, /Ration & Defer/);
  for (const sr of rep.seatReports) assert.doesNotMatch(sr.callSummary, /NaN|undefined|ration defer|ml_driver/);
});

test('Test 4: mergeSeatDecisions strictly isolates ownedKeys and resolveRoleplayMonth tags drag vs silo_tension', () => {
  const game = createIbpGame({ scenarioId: 'balanced_year' });
  const { mergedDecision, resolvedSeats } = mergeSeatDecisions(game, {
    portfolio: {
      patch: { tailCutPct: 12, prepackRatio: 'flex_eaches', salesWeightPct: 99 },
      holderName: 'Merch Lead',
    },
    sales: {
      patch: {
        salesWeightPct: 62,
        autoDebias: true,
        tailCutPct: 35,
        customerPolicy: 'sla_shield',
        opsResponseId: 'overtime_3pl',
        airChasePct: 40,
      },
      holderName: 'Sales VP',
      rationaleId: 'debias_guard',
    },
  }, { fogActive: true });

  // Sales cannot overwrite portfolio, customer, operations, or logistics keys.
  assert.deepEqual(Object.keys(resolvedSeats.sales.patch), ['modelId', 'salesWeightPct', 'autoDebias', 'markdownAction']);
  assert.equal('tailCutPct' in resolvedSeats.sales.patch, false);
  assert.equal('customerPolicy' in resolvedSeats.sales.patch, false);
  assert.equal(mergedDecision.salesWeightPct, 62);
  assert.equal(mergedDecision.tailCutPct, 12);
  assert.equal(mergedDecision.prepackRatio, 'flexible_eaches');
  assert.equal(mergedDecision.customerPolicy, pickAiSiloDecision('customer', game, { fogActive: true }).patch.customerPolicy);
  assert.equal(resolvedSeats.logistics.isAi, true);

  // Locally destructive non-silo blunder (35% cut + defer_hold -> low local KPI & negative enterprise ripple -> 'drag').
  const blunderStep = resolveRoleplayMonth(game, {
    portfolio: { patch: { tailCutPct: 35, npiGate: 'defer_hold', prepackRatio: 'strict_prepack' }, holderName: 'Rogue' },
  }, { fogActive: false });
  const pfRep = blunderStep.roleplayReport.seatReports.portfolio;
  assert.ok(pfRep.localRoleScore < 75, `Expected low local score on over-prune + defer, got ${pfRep.localRoleScore}`);
  assert.ok(pfRep.enterpriseRippleEur < -2_500, `Expected negative ripple, got ${pfRep.enterpriseRippleEur}`);
  assert.equal(pfRep.rippleVerdict, 'drag');
});

test('Test 5: Fashion Role-Play assigns proactiveOffloadPct exclusively to logistics and shifts ripple cleanly', () => {
  // Consumer goods omits proactiveOffloadPct from both operations and logistics AI patches
  const cgGame = createIbpGame({ scenarioId: 'balanced_year' });
  for (const fogActive of [true, false]) {
    assert.equal('proactiveOffloadPct' in pickAiSiloDecision('operations', cgGame, { fogActive }).patch, false);
    assert.equal('proactiveOffloadPct' in pickAiSiloDecision('logistics', cgGame, { fogActive }).patch, false);
  }

  let fGame = createIbpGame({ scenarioId: 'fashion_balanced' });
  // Advance to AW peak M2 (monthIndex 2)
  for (let m = 0; m < 2; m += 1) {
    fGame = resolveRoleplayMonth(fGame, {}, { fogActive: false }).game;
  }
  assert.equal(fGame.monthIndex, 2);

  // Operations cannot inject proactiveOffloadPct; logistics owns it exclusively
  const opsAttempt = mergeSeatDecisions(fGame, {
    operations: { patch: { opsResponseId: 'rebalance_smooth', pullForwardPct: 14, proactiveOffloadPct: 30 } },
    logistics: { patch: { airChasePct: 0, hubShiftPct: 5, proactiveOffloadPct: 0 } },
  }, { fogActive: false });
  assert.equal('proactiveOffloadPct' in opsAttempt.resolvedSeats.operations.patch, false);
  assert.equal(opsAttempt.resolvedSeats.logistics.patch.proactiveOffloadPct, 0);
  assert.equal(opsAttempt.mergedDecision.proactiveOffloadPct, 0);

  // If only operations sends proactiveOffloadPct, AI logistics value (25 in M2 integrated) wins
  const opsOnly = mergeSeatDecisions(fGame, {
    operations: { patch: { opsResponseId: 'rebalance_smooth', pullForwardPct: 14, proactiveOffloadPct: 10 } },
  }, { fogActive: false });
  assert.equal('proactiveOffloadPct' in opsOnly.resolvedSeats.operations.patch, false);
  assert.equal(opsOnly.resolvedSeats.logistics.patch.proactiveOffloadPct, 25);
  assert.equal(opsOnly.mergedDecision.proactiveOffloadPct, 25);

  // AI rationales align with exclusive logistics ownership
  const opsAiInt = pickAiSiloDecision('operations', fGame, { fogActive: false });
  const logAiInt = pickAiSiloDecision('logistics', fGame, { fogActive: false });
  assert.equal('proactiveOffloadPct' in opsAiInt.patch, false);
  assert.doesNotMatch(opsAiInt.rationaleText, /pre-stag|offload/i);
  assert.equal(logAiInt.patch.proactiveOffloadPct, 25);
  assert.match(logAiInt.rationaleText, /Pre-offloading 25%/);

  // Changing logistics proactiveOffloadPct (0 -> 30) in AW peak M2 shifts logistics enterpriseRippleEur cleanly
  const rp0 = resolveRoleplayMonth(fGame, {
    logistics: { patch: { airChasePct: 0, hubShiftPct: 5, proactiveOffloadPct: 0 } },
  }, { fogActive: false }).roleplayReport;
  const rp30 = resolveRoleplayMonth(fGame, {
    logistics: { patch: { airChasePct: 0, hubShiftPct: 5, proactiveOffloadPct: 30 } },
  }, { fogActive: false }).roleplayReport;
  assert.doesNotMatch(rp0.seatReports.operations.callSummary, /Pre-Offload/);
  assert.match(rp0.seatReports.logistics.callSummary, /0% Pre-Offload/);
  assert.match(rp30.seatReports.logistics.callSummary, /30% Pre-Offload/);
  assert.notEqual(
    rp0.seatReports.logistics.enterpriseRippleEur,
    rp30.seatReports.logistics.enterpriseRippleEur,
    'Changing logistics proactiveOffloadPct 0 -> 30 in AW peak M2 must shift logistics.enterpriseRippleEur',
  );
  // Fog AI logistics keeps proactiveOffloadPct at 0; fog AI operations omits it
  assert.equal('proactiveOffloadPct' in pickAiSiloDecision('operations', fGame, { fogActive: true }).patch, false);
  assert.equal(pickAiSiloDecision('logistics', fGame, { fogActive: true }).patch.proactiveOffloadPct, 0);
});
