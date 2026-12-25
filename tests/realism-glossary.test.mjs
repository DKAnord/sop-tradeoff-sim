import assert from 'node:assert/strict';
import test from 'node:test';

import {
  NPI_RELAUNCH_FEE_EUR,
  PREPACK_SWITCH_FEE_EUR,
  TAIL_EXIT_CATALOG,
  TAIL_EXIT_PACES,
  computeTailExitUnitLossEur,
  evaluatePortfolioPolicy,
} from '../src/engine/portfolio-engine.mjs';
import {
  FORCED_LIQ_COGS_MULT,
  SHORT_NOTICE_RAMP_SURCHARGE_EUR,
  evaluateFashionFlow,
  getClearanceEconomics,
} from '../src/engine/fashion-physics.mjs';
import {
  DECISION_CADENCE_ROWS,
  GLOSSARY_CATEGORIES,
  GLOSSARY_TERMS,
  getGlossaryTerm,
  getGlossaryTerms,
} from '../src/engine/glossary-data.mjs';
import {
  commitIbpMonth,
  createIbpGame,
  evaluateIbpGame,
  getDefaultMonthDecision,
  previewMonthPlan,
} from '../src/engine/ibp-cycle.mjs';
import { cloneActor } from '../src/engine/ibp-helpers.mjs';
import { FASHION_SCENARIOS } from '../src/engine/domain-packs.mjs';
import { SCENARIOS, getShockForMonth } from '../src/engine/shocks.mjs';
import { buildScenarioRunSchedule } from '../src/engine/probabilistic-run.mjs';
import { runExecutiveDebate } from '../src/engine/finance-bridge.mjs';
import { attributeTurnDecisions, simulateCounterfactualMonth } from '../src/engine/turn-attribution.mjs';
import { createSessionStore } from '../src/ui/run-sessions.mjs';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('tail exit pace monotonicity, unit markdown loss & 3-month queue ramp', () => {
  assert.deepEqual([...TAIL_EXIT_PACES], ['instant_1m', 'phased_2m', 'runout_3m']);
  assert.equal(TAIL_EXIT_CATALOG.instant_1m.discountOffListPct, 90);
  assert.equal(TAIL_EXIT_CATALOG.phased_2m.discountOffListPct, 70);
  assert.equal(TAIL_EXIT_CATALOG.runout_3m.discountOffListPct, 60);

  for (const isFashion of [false, true]) {
    const l1 = computeTailExitUnitLossEur('instant_1m', isFashion);
    const l2 = computeTailExitUnitLossEur('phased_2m', isFashion);
    const l3 = computeTailExitUnitLossEur('runout_3m', isFashion);
    assert.ok(l1 > l2 && l2 > l3, `Expected ${l1} > ${l2} > ${l3} (fashion=${isFashion})`);
  }

  // Legacy omitted pace stays neutral (0 write-off, instant effective cut)
  const legacy = evaluatePortfolioPolicy({ tailCutPct: 18 });
  assert.equal(legacy.tailCutPct, 18);
  assert.equal(legacy.tailExitWriteOffEur, 0);
  assert.equal(legacy.nextExitQueue.length, 0);

  // Instant 18% vs 2-mo vs 3-mo total exit write-off
  const p1 = evaluatePortfolioPolicy({ tailCutPct: 18, tailExitPace: 'instant_1m' });
  const p2 = evaluatePortfolioPolicy({ tailCutPct: 18, tailExitPace: 'phased_2m' });
  const p3 = evaluatePortfolioPolicy({ tailCutPct: 18, tailExitPace: 'runout_3m' });
  assert.ok(p1.tailExitWriteOffEur > p2.tailExitWriteOffEur + p2.futureExitWriteOffEur);
  assert.ok(p2.tailExitWriteOffEur + p2.futureExitWriteOffEur > p3.tailExitWriteOffEur + p3.futureExitWriteOffEur);
  assert.equal(p1.tailCutPct, 18);
  assert.equal(p2.tailCutPct, 9);
  assert.equal(p3.tailCutPct, 6);

  // 3-month queue steps 6% -> 12% -> 18% and locks floor at 18% until drained
  const s2 = evaluatePortfolioPolicy({
    tailCutPct: 0, priorCommittedCutPct: p3.tailCutPct,
    tailExitPace: 'runout_3m', priorExitQueue: p3.nextExitQueue,
  });
  assert.equal(s2.minAllowedTailCutPct, 18);
  assert.equal(s2.targetTailCutPct, 18);
  assert.equal(s2.tailCutPct, 12);
  assert.equal(s2.pendingExitCutPct, 6);
  assert.ok(s2.complexityCostSavedEur > p3.complexityCostSavedEur, 'Savings must ramp up as SKUs exit');

  const s3 = evaluatePortfolioPolicy({
    tailCutPct: 18, priorCommittedCutPct: s2.tailCutPct,
    tailExitPace: 'runout_3m', priorExitQueue: s2.nextExitQueue,
  });
  assert.equal(s3.tailCutPct, 18);
  assert.equal(s3.pendingExitCutPct, 0);
  assert.equal(s3.nextExitQueue.length, 0);
  assert.equal(s3.complexityCostSavedEur, p1.complexityCostSavedEur);
});

test('late-year instant tail cut is net negative & attribution flags panic fire sale', () => {
  let g = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  for (let m = 0; m < 10; m += 1) {
    g = commitIbpMonth(g, { ...getDefaultMonthDecision(g), tailCutPct: 0 }).game;
  }
  const basePrev = previewMonthPlan(g, { ...getDefaultMonthDecision(g), tailCutPct: 0 });
  const instantPrev = previewMonthPlan(g, { ...getDefaultMonthDecision(g), tailCutPct: 18, tailExitPace: 'instant_1m' });
  assert.equal(instantPrev.bridge.residualEur, 0);
  assert.ok(instantPrev.projectedMetrics.tailExitWriteOffEur > 0);
  assert.ok(instantPrev.projectedMetrics.ebtEur < basePrev.projectedMetrics.ebtEur, 'M10 instant cut must lose money');

  const attr = attributeTurnDecisions({
    game: g, monthIdx: 10, actorBefore: cloneActor(g.human), arena: g.currentArena,
    shock: getShockForMonth(g.scenario, 10),
    decision: { ...getDefaultMonthDecision(g), tailCutPct: 18, tailExitPace: 'instant_1m' },
  });
  const pfNeg = attr.negatives.find((n) => n.id === 'portfolio_sku');
  assert.ok(pfNeg && /fire sale|-90%/i.test(`${pfNeg.title} ${pfNeg.detail}`), `Expected fire-sale negative, got ${JSON.stringify(attr.negatives)}`);
});

test('fashion clearance intensity curve rewards paced 15% exits over 50% panic dump', () => {
  const c0 = getClearanceEconomics(0);
  const c15 = getClearanceEconomics(15);
  const c30 = getClearanceEconomics(30);
  const c50 = getClearanceEconomics(50);
  assert.equal(c15.cogsMult, 0.34);
  assert.equal(c30.cogsMult, 0.44);
  assert.equal(c50.cogsMult, 0.62);
  assert.ok(c0.cogsMult <= c15.cogsMult && c15.cogsMult < c30.cogsMult && c30.cogsMult < c50.cogsMult && c50.cogsMult < FORCED_LIQ_COGS_MULT);

  // Clearing 9,000 units: 3 months × 15% of 20k vs 1 month × 45% panic dump
  const f15 = evaluateFashionFlow({ monthIdx: 6, nonMoverStartUnits: 20_000, skuClearancePct: 15 });
  const f45 = evaluateFashionFlow({ monthIdx: 6, nonMoverStartUnits: 20_000, skuClearancePct: 45 });
  const unitLoss15 = f15.proactiveClearanceLossEur / f15.proactiveClearedUnits;
  const unitLoss45 = f45.proactiveClearanceLossEur / f45.proactiveClearedUnits;
  assert.ok(unitLoss15 < unitLoss45 * 0.65, `Expected paced 15% unit loss (${unitLoss15.toFixed(2)}) << panic 45% (${unitLoss45.toFixed(2)})`);
});

test('switching friction charges pre-pack re-slot, NPI relaunch & Fashion abrupt offload ramp fee', () => {
  assert.equal(PREPACK_SWITCH_FEE_EUR, 6_500);
  assert.equal(NPI_RELAUNCH_FEE_EUR, 8_000);
  assert.equal(SHORT_NOTICE_RAMP_SURCHARGE_EUR, 0.55);

  const flipPack = evaluatePortfolioPolicy({ prepackRatio: 'strict_prepack', priorPrepackRatio: 'balanced_packs' });
  assert.equal(flipPack.policySwitchFeeEur, PREPACK_SWITCH_FEE_EUR);

  const relaunch = evaluatePortfolioPolicy({ npiGate: 'full_launch', priorNpiGate: 'defer_hold' });
  assert.equal(relaunch.policySwitchFeeEur, NPI_RELAUNCH_FEE_EUR);

  const both = evaluatePortfolioPolicy({
    prepackRatio: 'flexible_eaches', priorPrepackRatio: 'strict_prepack',
    npiGate: 'full_launch', priorNpiGate: 'defer_hold',
  });
  assert.equal(both.policySwitchFeeEur, PREPACK_SWITCH_FEE_EUR + NPI_RELAUNCH_FEE_EUR);

  const smoothOff = evaluateFashionFlow({
    monthIdx: 2, totalDemandUnits: 54_000, wholesaleShare: 0.35,
    proactiveOffloadPct: 15, priorProactiveOffloadPct: 0,
  });
  const abruptOff = evaluateFashionFlow({
    monthIdx: 2, totalDemandUnits: 54_000, wholesaleShare: 0.35,
    proactiveOffloadPct: 35, priorProactiveOffloadPct: 0,
  });
  assert.equal(smoothOff.shortNoticeRampFeeEur, 0);
  assert.ok(abruptOff.shortNoticeRampFeeEur > 0, 'Expected ramp surcharge when jumping >+15pp in one month');
});

test('0/48 CG & 0/48 Fashion counterfactual parity + storage round-trip with active tailExitQueue', () => {
  const paces = ['runout_3m', 'phased_2m', 'instant_1m'];
  const packs = ['balanced_packs', 'strict_prepack', 'flexible_eaches'];
  const npiSeq = ['full_launch', 'defer_hold', 'full_launch', 'phased_focus'];

  const runSuite = (scenarios, isFashion) => {
    let total = 0;
    let mismatches = 0;
    for (const sc of scenarios) {
      let g = createIbpGame({ scenarioId: sc.id });
      const storage = makeMemoryStorage();
      const store = createSessionStore(scenarios, { storage });
      for (let m = 0; m < 12; m += 1) {
        const actorBefore = cloneActor(g.human);
        const arena = g.currentArena;
        const shock = getShockForMonth(g.scenario, m);
        const dec = {
          ...getDefaultMonthDecision(g),
          tailCutPct: m === 0 ? 12 : m === 1 ? 18 : m === 4 ? (isFashion ? 24 : 20) : Math.round(g.human.plannedTailCutPct || 18),
          tailExitPace: paces[m % paces.length],
          prepackRatio: packs[m % packs.length],
          npiGate: npiSeq[m % npiSeq.length],
          ...(isFashion ? { proactiveOffloadPct: m % 2 === 0 ? 30 : 0, skuClearancePct: m % 3 === 0 ? 15 : 0 } : {}),
        };
        const prev = previewMonthPlan(g, dec);
        assert.equal(prev.bridge.residualEur, 0, `${sc.id} m=${m} bridge residual`);
        const cf = simulateCounterfactualMonth(g, m, actorBefore, arena, shock, dec);
        const { game: nextGame, monthResult } = commitIbpMonth(g, dec);
        const p = monthResult.player;
        total += 1;
        if (Math.abs(cf.ebtEur - p.ebtEur) >= 1 || Math.abs(cf.co2Tonnes - p.co2Tonnes) >= 0.01 || Math.abs(cf.serviceLevelPct - p.serviceLevelPct) >= 0.01) {
          mismatches += 1;
        }
        assert.equal(cf.ebtEur, p.ebtEur, `${sc.id} m=${m} EBT parity`);
        assert.equal(cf.co2Tonnes, p.co2Tonnes, `${sc.id} m=${m} CO2 parity`);
        assert.equal(cf.serviceLevelPct, p.serviceLevelPct, `${sc.id} m=${m} fill parity`);

        if (m === 0) {
          assert.ok(nextGame.human.tailExitQueue.length > 0, `${sc.id} expected queued tranches after M0 runout_3m cut`);
          assert.equal(store.save({ scenarioId: sc.id, seed: g.seed, game: nextGame, decision: dec, stage: 1 }), true);
          const restored = createSessionStore(scenarios, { storage }).load(sc.id);
          assert.deepEqual(restored.game.human.tailExitQueue, nextGame.human.tailExitQueue);
        }
        g = nextGame;
      }
      const review = evaluateIbpGame(g);
      assert.ok(review.conservation.residual < 1e-5, `${sc.id} conservation residual=${review.conservation.residual}`);
    }
    assert.equal(total, 48);
    assert.equal(mismatches, 0);
  };

  runSuite(SCENARIOS, false);
  runSuite(FASHION_SCENARIOS, true);
});

test('glossary-data exports complete plain-English terms, domain filtering & cadence table', () => {
  assert.ok(GLOSSARY_CATEGORIES.length >= 7);
  assert.ok(GLOSSARY_TERMS.length >= 25);
  assert.ok(DECISION_CADENCE_ROWS.length >= 6);

  const cgTerms = getGlossaryTerms('consumer_goods');
  const fhTerms = getGlossaryTerms('fashion_house');
  assert.ok(fhTerms.length > cgTerms.length, 'Fashion glossary should include fashion-specific terms');
  assert.ok(!cgTerms.some((t) => t.id === 'auto_hub'));
  assert.ok(fhTerms.some((t) => t.id === 'auto_hub'));
  assert.ok(fhTerms.some((t) => t.id === 'clearance_gate'));
  assert.ok(fhTerms.some((t) => t.id === 'tail_exit_pace'));
  for (const id of ['free_cash_flow', 'garment_cube', 'noos_assortment', 'eta_sawtooth', 'wholesale_realization']) {
    assert.equal(getGlossaryTerm(id, 'fashion_house')?.id, id, `Expected v12.1 glossary term ${id}`);
  }
  assert.equal(getGlossaryTerm('wos', 'fashion_house')?.id, 'wos');
  assert.equal(getGlossaryTerm('nonexistent_term'), null);
  for (const t of GLOSSARY_TERMS) {
    assert.ok(t.title && t.plainEnglish && t.ruleOfThumb && t.timing, `Incomplete glossary entry ${t.id}`);
  }
});

test('v12.2 review regressions: Face-vs-All-In reconciliation, reconciled nonMover flow, sawtooth guards & cashEur delta', () => {
  // 1. Face-vs-All-In reconciles to €0 and preview fashionFlow matches projectedMetrics nonMoverEndUnits
  let g = createIbpGame({ scenarioId: 'fashion_balanced', seed: 2027 });
  const dec0 = { ...getDefaultMonthDecision(g), proactiveOffloadPct: 15, skuClearancePct: 15 };
  const prev = previewMonthPlan(g, dec0);
  const pm = prev.projectedMetrics;
  const face = pm.faceVsAllIn;
  assert.equal(prev.fashionTelemetry.fashionFlow.nonMoverEndUnits, pm.nonMoverEndUnits);
  assert.equal(prev.fashionTelemetry.fashionFlow.nonMoverStorageFeeEur, pm.nonMoverStorageFeeEur);
  assert.equal(face.faceGrossMarginEur - face.totalLeakageEur - pm.fixedOpexEur, face.allInNetEur);
  assert.equal(face.netInvoicedRevenueEur, pm.revenueEur);

  // 2. Shock-booked offload boost (+12%) does not trigger short-notice ramp fee
  const noRamp = evaluateFashionFlow({
    monthIdx: 2, totalDemandUnits: 60_000, proactiveOffloadPct: 27, priorProactiveOffloadPct: 10, shockOffloadBoostPct: 12,
  });
  assert.equal(noRamp.shortNoticeRampFeeEur, 0);

  // 3. eta_sawtooth_slip never rolls on M11 (month index 11 has no M+1)
  const sc = FASHION_SCENARIOS[0];
  for (let seed = 10_000; seed < 10_060; seed += 1) {
    const sched = buildScenarioRunSchedule(sc, seed);
    assert.notEqual(sched.shocksByMonth?.[11], 'eta_sawtooth_slip');
  }

  // 4. Null freeCashFlowEur does not trigger fake CFO cash-burn penalty & evaluateIbpGame exposes deltas.cashEur
  const debateNull = runExecutiveDebate({ planMetrics: { ebtEur: 400_000, freeCashFlowEur: null, wcDeltaEur: null }, domainId: 'fashion_house' });
  const debateUndef = runExecutiveDebate({ planMetrics: { ebtEur: 400_000 }, domainId: 'fashion_house' });
  assert.equal(debateNull.personas[0].score, debateUndef.personas[0].score);
  const committed = commitIbpMonth(g, dec0).game;
  const rev = evaluateIbpGame(committed);
  assert.equal(rev.deltas.cashEur, rev.player.cashEur - rev.bot.cashEur);
});
