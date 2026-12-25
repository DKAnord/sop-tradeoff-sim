import test from 'node:test';
import assert from 'node:assert/strict';

import {
  IBP_RESEARCH_NOTES, buildDecisionContext, getResearchNote,
} from '../src/engine/decision-context.mjs';
import {
  commitIbpMonth, createIbpGame, getDefaultMonthDecision, previewMonthPlan,
} from '../src/engine/ibp-cycle.mjs';
import { normalizeDecision } from '../src/engine/ibp-helpers.mjs';
import { SEAT_IDS, buildSiloVisibleSignals, pickAiSiloDecision } from '../src/engine/roleplay-silos.mjs';
import { SCENARIOS } from '../src/engine/shocks.mjs';
import { evaluateSupplyConstraints } from '../src/engine/supply-network.mjs';
import { simulateCounterfactualMonth } from '../src/engine/turn-attribution.mjs';

const VALID_TONES = new Set(['good', 'warn', 'risk', 'neutral']);
const VALID_COVER = new Set(['lean', 'healthy', 'heavy']);
const EXPECTED_NOTE_IDS = [
  'fva_debiasing',
  'time_fences_bullwhip',
  'whale_curve_portfolio',
  'tailored_base_surge',
  'cts_otif_allocation',
  'decision_centric_ibp',
  'value_weighted_kpis',
  'sim_first_inventory',
];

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

test('Default Ocean Base Load (airChasePct: 0) saves >€14k EBT & >20t CO2e in calm Month 1 while standalone supply default stays 6%', () => {
  const game = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  const def = getDefaultMonthDecision(game);
  assert.equal(def.airChasePct, 0);
  assert.equal(normalizeDecision({}, game.currentArena, null).airChasePct, 0);

  // Standalone evaluateSupplyConstraints preserves default airChasePct = 6 for legacy unit tests
  const standaloneSupply = evaluateSupplyConstraints({ totalConsensusUnits: 50_000 });
  assert.ok(standaloneSupply.airUnits > 2_500);

  const pOcean0 = previewMonthPlan(game, def);
  const pAir6 = previewMonthPlan(game, { ...def, airChasePct: 6 });
  assert.equal(pOcean0.projectedMetrics.serviceLevelPct, 100);
  assert.equal(pOcean0.projectedMetrics.stockoutUnits, 0);
  assert.equal(pOcean0.constraints.totalAirUnits, 0);
  assert.ok(
    pOcean0.projectedMetrics.ebtEur - pAir6.projectedMetrics.ebtEur >= 14_000,
    `Expected >= €14k EBT savings vs 6% air, got ${pOcean0.projectedMetrics.ebtEur - pAir6.projectedMetrics.ebtEur}`,
  );
  assert.ok(
    pAir6.projectedMetrics.co2Tonnes - pOcean0.projectedMetrics.co2Tonnes >= 20,
    `Expected >= 20 tCO2e savings vs 6% air, got ${pAir6.projectedMetrics.co2Tonnes - pOcean0.projectedMetrics.co2Tonnes}`,
  );

  // Integrated Role-Play AI logistics also avoids wasteful air in calm Month 1
  const aiLogCalm = pickAiSiloDecision('logistics', game, { fogActive: false });
  assert.equal(aiLogCalm.patch.airChasePct, 0);
});

test('reconcilePushbackOptions exposes truthful netEnterpriseDeltaEur & pipelineDeltaUnits while preserving cash ebtDeltaEur parity', () => {
  const game = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  const base = previewMonthPlan(game, getDefaultMonthDecision(game));
  const opts = base.constraints.pushbackOptions;
  assert.equal(opts.length, 4);

  const expectedPractitioner = {
    rebalance_smooth: 'Pre-Build & Rebalance DCs',
    overtime_3pl: 'Authorize Overtime & 3PL Overflow',
    air_nearshore: 'Nearshore & Air-Bridge Flex',
    ration_defer: 'Shortage Triage: Defer Promo & Cap Allocation',
  };

  for (const opt of opts) {
    assert.equal(opt.practitionerLabel, expectedPractitioner[opt.id]);
    const sel = previewMonthPlan(game, { ...getDefaultMonthDecision(game), opsResponseId: opt.id });
    assert.equal(opt.ebtDeltaEur, sel.projectedMetrics.ebtEur - base.projectedMetrics.ebtEur);
    assert.ok(Number.isFinite(opt.pipelineDeltaUnits));
    assert.ok(Number.isFinite(opt.pipeStarveDragEur));
    assert.ok(Number.isFinite(opt.netEnterpriseDeltaEur));
    if (opt.id !== 'ration_defer') {
      assert.equal(opt.isPipelineStarving, false, `${opt.id} must never be flagged isPipelineStarving`);
      assert.equal(opt.pipeStarveDragEur, 0, `${opt.id} must have 0 pipeStarveDragEur`);
      assert.ok(opt.pipelineDeltaUnits >= 0, `${opt.id} must not report negative pipelineDeltaUnits`);
      assert.doesNotMatch(sel.decisionContext.cards.ops_stance.liveContext, /Shortage Triage|starves/i);
      assert.match(sel.decisionContext.cards.ops_stance.liveContext, new RegExp(`\\+${opt.trustDelta} Trust`));
    }
  }

  const ration = opts.find((o) => o.id === 'ration_defer');
  assert.ok(ration.ebtDeltaEur > 0, '1-month cash mirage is positive in slack Jan');
  assert.ok(ration.pipelineDeltaUnits < -2_000, `Expected pipelineDeltaUnits < -2000, got ${ration.pipelineDeltaUnits}`);
  assert.ok(ration.pipeStarveDragEur >= 8_000, `Expected pipeStarveDragEur >= 8000, got ${ration.pipeStarveDragEur}`);
  assert.equal(ration.isPipelineStarving, true);
  assert.ok(ration.netEnterpriseDeltaEur < -20_000, `Expected netEnterpriseDeltaEur < -20000, got ${ration.netEnterpriseDeltaEur}`);

  // Non-overhang months (including balanced_year M1, M4, M5, M9) keep ration_defer netEnterpriseDeltaEur < 0
  let gYear = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  for (let m = 0; m < 10; m += 1) {
    const defDec = getDefaultMonthDecision(gYear);
    const prev = previewMonthPlan(gYear, defDec);
    const rOpt = prev.constraints.pushbackOptions.find((o) => o.id === 'ration_defer');
    for (const relId of ['rebalance_smooth', 'overtime_3pl', 'air_nearshore']) {
      const relOpt = prev.constraints.pushbackOptions.find((o) => o.id === relId);
      assert.equal(relOpt.isPipelineStarving, false, `M${m + 1} ${relId} false starvation`);
    }
    if ([0, 3, 4, 8].includes(m)) {
      assert.ok(rOpt.netEnterpriseDeltaEur < 0, `Expected ration_defer netEnterpriseDeltaEur < 0 in M${m + 1}, got ${rOpt.netEnterpriseDeltaEur}`);
      assert.equal(rOpt.isPipelineStarving, true, `Expected ration_defer isPipelineStarving in M${m + 1}`);
    }
    gYear = commitIbpMonth(gYear, defDec).game;
  }

  // Backward-compatible OPS_LABELS on monthResult
  const { monthResult } = commitIbpMonth(game, { ...getDefaultMonthDecision(game), opsResponseId: 'rebalance_smooth' });
  assert.equal(monthResult.opsResponseLabel, 'Rebalance Hubs & Pull-Forward Peak');
});

test('IBP_RESEARCH_NOTES are frozen, complete, academically cited, and getResearchNote falls back safely', () => {
  assert.ok(Object.isFrozen(IBP_RESEARCH_NOTES));
  assert.deepEqual(Object.keys(IBP_RESEARCH_NOTES), EXPECTED_NOTE_IDS);

  for (const id of EXPECTED_NOTE_IDS) {
    const note = IBP_RESEARCH_NOTES[id];
    assert.ok(Object.isFrozen(note));
    assert.equal(note.id, id);
    assert.equal(getResearchNote(id), note);
    assert.match(note.citation, /\b(?:19|20)\d{2}\b/, `${id}.citation must cite peer-reviewed publication years`);
    for (const field of ['shortTitle', 'title', 'citation', 'summary', 'implication']) {
      assert.ok(typeof note[field] === 'string' && note[field].length >= 12, `${id}.${field} too short`);
      assert.doesNotMatch(note[field], /https?:\/\//i, `${id}.${field} must remain 100% offline with zero external links`);
    }
  }
  assert.equal(getResearchNote('non_existent_note'), IBP_RESEARCH_NOTES.decision_centric_ibp);
});

test('buildDecisionContext contract, WOS cover, horizon radar & markdownEvaluations across all 4 scenarios and Dec overhang', () => {
  // 1. Healthy Month 1 (Jan) baseline & standalone preview=null invocation
  const janGame = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  const standaloneCtx = buildDecisionContext(janGame);
  const janPrev = previewMonthPlan(janGame, getDefaultMonthDecision(janGame));
  assert.deepEqual(standaloneCtx, janPrev.decisionContext);

  const dctx0 = janPrev.decisionContext;
  assert.equal(dctx0.monthIdx, 0);
  assert.equal(dctx0.monthLabel, 'Jan');
  assert.equal(dctx0.situation.coverStatus, 'healthy');
  assert.equal(dctx0.baselineOpsPosture.id, null);
  assert.equal(dctx0.baselineOpsPosture.isRecommended, true);
  assert.equal(dctx0.markdownEvaluations.length, 3);
  const [hold0, promo0, clear0] = dctx0.markdownEvaluations;
  assert.equal(hold0.id, 'hold');
  assert.equal(hold0.label, 'Hold List Price');
  assert.equal(hold0.ebtDeltaVsHoldEur, 0);
  assert.equal(hold0.isRecommended, true);
  assert.equal(promo0.label, 'Tactical Promo -15%');
  assert.equal(clear0.label, 'End-of-Season -30%');
  assert.ok(promo0.ebtDeltaVsHoldEur < -100_000, `Expected negative Jan -15% delta, got ${promo0.ebtDeltaVsHoldEur}`);
  assert.ok(clear0.ebtDeltaVsHoldEur < promo0.ebtDeltaVsHoldEur, `Expected -30% worse than -15% in healthy Jan`);
  // Exact 1:1 cash parity with previewMonthPlan in non-overhang month
  const janPromoPrev = previewMonthPlan(janGame, { ...getDefaultMonthDecision(janGame), markdownAction: 'targeted' });
  assert.equal(promo0.ebtDeltaVsHoldEur, janPromoPrev.projectedMetrics.ebtEur - janPrev.projectedMetrics.ebtEur);

  // 2. Full 12-month sweep across all 4 scenarios (48 turns)
  for (const sc of SCENARIOS) {
    let g = createIbpGame({ scenarioId: sc.id, seed: sc.defaultSeed });
    for (let m = 0; m < 12; m += 1) {
      const dec = getDefaultMonthDecision(g);
      const prev = previewMonthPlan(g, dec);
      const ctx = prev.decisionContext;
      assertAllFinite(ctx, `${sc.id}.m${m}`);
      assert.equal(ctx.monthIdx, m);
      assert.ok(VALID_COVER.has(ctx.situation.coverStatus));
      assert.ok(ctx.situation.horizon.windowCallout.length >= 20);
      assert.ok(VALID_TONES.has(ctx.situation.timeFence.stabilityTone));
      assert.ok(VALID_TONES.has(ctx.situation.horizon.tone));
      assert.ok(VALID_TONES.has(ctx.situation.commercialBrief.tone));
      assert.ok(VALID_TONES.has(ctx.situation.supplyBrief.tone));
      assert.ok(VALID_TONES.has(ctx.situation.financeBrief.tone));

      for (const cid of ['portfolio', 'demand', 'air_mode', 'ops_stance', 'pricing_wos', 'customer_cts']) {
        const card = ctx.cards[cid];
        assert.ok(card && card.id === cid, `missing card ${cid}`);
        assert.ok(VALID_TONES.has(card.tone));
        assert.ok(card.badge.length > 3 && card.liveContext.length > 15 && card.ruleOfThumb.length > 15);
        assert.ok(IBP_RESEARCH_NOTES[card.noteId]);
      }
      for (const sid of SEAT_IDS) {
        const rc = ctx.roleContextBySeat[sid];
        assert.ok(rc && rc.headline.length > 10 && rc.horizonCue.length > 15 && rc.guardrail.length > 15);
        assert.ok(IBP_RESEARCH_NOTES[rc.noteId]);
      }
      assert.equal(ctx.markdownEvaluations.filter((e) => e.isRecommended).length, 1);
      // 0-euro discrepancy across all 12 months between button sub-tag ebtDeltaVsHoldEur and previewMonthPlan ebtEur delta
      const holdPrev = dec.markdownAction === 'hold' ? prev : previewMonthPlan(g, { ...dec, markdownAction: 'hold' });
      for (const ev of ctx.markdownEvaluations) {
        const candPrev = ev.id === dec.markdownAction ? prev : previewMonthPlan(g, { ...dec, markdownAction: ev.id });
        assert.equal(
          ev.ebtDeltaVsHoldEur,
          Math.round(candPrev.projectedMetrics.ebtEur - holdPrev.projectedMetrics.ebtEur),
          `${sc.id}.m${m}.${ev.id} markdown delta discrepancy`,
        );
      }
      g = commitIbpMonth(g, dec).game;
    }
  }

  // 3. Heavy Q4 / December Overhang states -> coverStatus === 'heavy', 1:1 preview/commit/attribution promo recovery
  let modOverGame = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let m = 0; m < 11; m += 1) {
    modOverGame = commitIbpMonth(modOverGame, {
      ...getDefaultMonthDecision(modOverGame), salesWeightPct: 100, autoDebias: false, airChasePct: 24,
    }).game;
  }
  const modHoldPrev = previewMonthPlan(modOverGame, getDefaultMonthDecision(modOverGame));
  const modOverCtx = modHoldPrev.decisionContext;
  assert.equal(modOverCtx.monthIdx, 11);
  assert.equal(modOverCtx.situation.coverStatus, 'heavy');
  assert.ok(modOverCtx.situation.decOverhangUnits > 4_000);
  const modPromo = modOverCtx.markdownEvaluations.find((e) => e.id === 'targeted');
  const modPromoPrev = previewMonthPlan(modOverGame, { ...getDefaultMonthDecision(modOverGame), markdownAction: 'targeted' });
  assert.equal(modPromo.ebtDeltaVsHoldEur, modPromoPrev.projectedMetrics.ebtEur - modHoldPrev.projectedMetrics.ebtEur);
  assert.ok(modPromo.ebtDeltaVsHoldEur > 25_000, `Expected positive -15% promo recovery, got ${modPromo.ebtDeltaVsHoldEur}`);
  assert.equal(modPromo.isRecommended, true);
  const modCommitHold = commitIbpMonth(modOverGame, getDefaultMonthDecision(modOverGame)).monthResult;
  const modCommitPromo = commitIbpMonth(modOverGame, { ...getDefaultMonthDecision(modOverGame), markdownAction: 'targeted' }).monthResult;
  assert.ok(modCommitPromo.player.ebtEur > modCommitHold.player.ebtEur, 'Committed -15% promo must beat Hold in Dec overhang');
  assert.ok(modCommitPromo.attribution.positives.some((p) => p.id === 'pricing_markdown'));

  let deepOverGame = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  for (let m = 0; m < 11; m += 1) {
    deepOverGame = commitIbpMonth(deepOverGame, {
      ...getDefaultMonthDecision(deepOverGame), salesWeightPct: 100, autoDebias: false, airChasePct: 24,
    }).game;
  }
  const deepHoldPrev = previewMonthPlan(deepOverGame, getDefaultMonthDecision(deepOverGame));
  const deepOverCtx = deepHoldPrev.decisionContext;
  assert.equal(deepOverCtx.situation.coverStatus, 'heavy');
  assert.ok(deepOverCtx.situation.decOverhangUnits > 20_000);
  const deepClear = deepOverCtx.markdownEvaluations.find((e) => e.id === 'clearance');
  const deepClearPrev = previewMonthPlan(deepOverGame, { ...getDefaultMonthDecision(deepOverGame), markdownAction: 'clearance' });
  assert.equal(deepClear.ebtDeltaVsHoldEur, deepClearPrev.projectedMetrics.ebtEur - deepHoldPrev.projectedMetrics.ebtEur);
  assert.ok(deepClear.ebtDeltaVsHoldEur > 50_000, `Expected positive -30% clearance recovery, got ${deepClear.ebtDeltaVsHoldEur}`);
  const deepRec = deepOverCtx.markdownEvaluations.find((e) => e.isRecommended);
  assert.equal(deepRec?.id, 'targeted', 'Realistic <=105% COGS liquidation cap favors fenced -15% promo over -30% clearance');
});

test('buildSiloVisibleSignals attaches seatContext & researchNote without leaking hidden peerDrafts under Silo Fog', () => {
  const game = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  const hiddenPeers = {
    portfolio: { patch: { tailCutPct: 30, npiGate: 'defer_hold', prepackRatio: 'strict_prepack' } },
    operations: { patch: { opsResponseId: 'ration_defer', pullForwardPct: 24 } },
    logistics: { patch: { airChasePct: 32, hubShiftPct: -20 } },
  };
  for (const sid of SEAT_IDS) {
    const withPeers = buildSiloVisibleSignals(sid, game, {}, { fogActive: true, peerDrafts: hiddenPeers });
    const noPeers = buildSiloVisibleSignals(sid, game, {}, { fogActive: true, peerDrafts: {} });
    assert.ok(withPeers.seatContext && withPeers.researchNote);
    assert.equal(withPeers.researchNote.id, withPeers.seatContext.noteId);
    assert.deepEqual(withPeers.seatContext, noPeers.seatContext, `${sid} seatContext leaked peerDrafts under fog`);
    assert.deepEqual(withPeers.markdownEvaluations, noPeers.markdownEvaluations);
  }
});

test('forward SKU ratchet & re-onboarding fee keep Zero-Plug PVM exact and expose decision-context signals', () => {
  let g = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  // M0: commit immediate 24% cut via 1-mo fire sale
  const m0Commit = commitIbpMonth(g, { ...getDefaultMonthDecision(g), tailCutPct: 24, tailExitPace: 'instant_1m' });
  g = m0Commit.game;
  assert.equal(g.human.committedTailCutPct, 24);
  assert.ok(m0Commit.monthResult.tailExitWriteOffEur > 0, 'Expected exit markdown write-off on instant 24% cut');
  assert.equal(m0Commit.monthResult.missedBreakout.occurred, false);
  assert.deepEqual(
    Object.keys(m0Commit.monthResult.missedBreakout).sort(),
    ['bonusMarginEur', 'captured', 'capturedUnits', 'cutThresholdPct', 'lockedOutByPriorCut', 'lostUnits', 'missedMarginEur', 'occurred', 'title'],
  );

  // Default carries forward committed cut
  assert.equal(getDefaultMonthDecision(g).tailCutPct, 24);

  // M1: attempt reversing to 0% -> clamped to 20%, charges €10k re-intro fee, PVM residual === 0
  const m1Prev = previewMonthPlan(g, { ...getDefaultMonthDecision(g), tailCutPct: 0 });
  assert.equal(m1Prev.portfolio.priorCommittedCutPct, 24);
  assert.equal(m1Prev.portfolio.minAllowedTailCutPct, 20);
  assert.equal(m1Prev.portfolio.tailCutPct, 20);
  assert.equal(m1Prev.portfolio.reintroPct, 4);
  assert.equal(m1Prev.portfolio.reintroSetupFeeEur, 10_000);
  assert.equal(m1Prev.projectedMetrics.reintroSetupFeeEur, 10_000);
  assert.equal(m1Prev.bridge.residualEur, 0);
  assert.match(m1Prev.decisionContext.cards.portfolio.liveContext, /ratchet floor 20%/i);
  assert.match(m1Prev.decisionContext.cards.portfolio.liveContext, /re-intro fee/i);
  assert.match(m1Prev.decisionContext.cards.portfolio.liveContext, /sleeper risk/i);
  assert.match(m1Prev.decisionContext.roleContextBySeat.portfolio.headline, /sleeper risk/i);

  // Counterfactual P&L parity with commit
  const actorBefore = g.human;
  const cf = simulateCounterfactualMonth(g, g.monthIndex, actorBefore, g.currentArena, m1Prev.shock, { ...getDefaultMonthDecision(g), tailCutPct: 0 });
  const m1Commit = commitIbpMonth(g, { ...getDefaultMonthDecision(g), tailCutPct: 0 });
  assert.equal(cf.ebtEur, m1Commit.monthResult.player.ebtEur);
  assert.equal(m1Commit.monthResult.tailCutPct, 20);
  assert.equal(m1Commit.game.human.committedTailCutPct, 20);
  assert.equal(m1Commit.game.human.cumReintroFeeEur, 10_000);
});

test('multi-seed 16% sweet spot beats 0% & 32% while sleeper misses surface exact titles in turn attribution', () => {
  const seeds = Array.from({ length: 24 }, (_, i) => 2000 + i * 37);
  const runCut = (cutPct) => {
    let ebt = 0;
    let missEur = 0;
    let missCount = 0;
    let sawMissAttr = false;
    for (const seed of seeds) {
      let g = createIbpGame({ scenarioId: 'balanced_year', seed });
      while (!g.finished) {
        const res = commitIbpMonth(g, { ...getDefaultMonthDecision(g), tailCutPct: cutPct });
        const mb = res.monthResult.missedBreakout;
        if (mb.occurred && !mb.captured) {
          const pfItems = [...res.monthResult.attribution.positives, ...res.monthResult.attribution.negatives]
            .filter((item) => item.id === 'portfolio_sku');
          if (pfItems.length >= 1) {
            assert.ok(
              pfItems.some((item) => `${item.title} ${item.detail}`.includes(mb.title)),
              `Expected sleeper title "${mb.title}" inside portfolio_sku attribution`,
            );
            sawMissAttr = true;
          } else {
            assert.equal(
              res.monthResult.attribution.negatives.length, 4,
              `portfolio_sku missing for missed sleeper in seed ${seed} m${res.monthResult.monthIdx} with <4 negatives`,
            );
          }
        }
        g = res.game;
      }
      ebt += g.human.cumEbtEur;
      missEur += g.human.cumMissedBreakoutEur;
      missCount += g.human.sleeperHits.filter((h) => !h.captured).length;
    }
    return { avgEbt: ebt / seeds.length, avgNet: (ebt - missEur) / seeds.length, avgMissCount: missCount / seeds.length, sawMissAttr };
  };

  const s0 = runCut(0);
  const s16 = runCut(16);
  const s32 = runCut(32);

  assert.equal(s0.avgMissCount, 0);
  assert.ok(s16.avgEbt > s0.avgEbt, '16% sweet spot must beat 0% on avg EBT');
  assert.ok(s16.avgNet > s0.avgNet, '16% sweet spot must beat 0% even net of missed sleeper margin');
  assert.ok(s32.avgMissCount > s16.avgMissCount * 2.5, '32% cut must incur far more sleeper misses than 16%');
  assert.ok(s16.avgNet > s32.avgNet + 400_000, '16% sweet spot must crush 32% net of sleeper misses');
  assert.equal(s32.sawMissAttr, true);
});

test('v12.0: Fashion Jan (m=5) gate, radar windows (m=3..5) & fence pricing align with Jul gate', () => {
  let g = createIbpGame({ scenarioId: 'fashion_balanced', seed: 2027 });
  for (let m = 0; m < 3; m += 1) g = commitIbpMonth(g, { ...getDefaultMonthDecision(g), tailCutPct: 0 }).game;
  const p3 = previewMonthPlan(g, getDefaultMonthDecision(g));
  assert.match(p3.decisionContext.situation.horizon.windowCallout, /Nov–Jan AW Close/);
  g = commitIbpMonth(g, getDefaultMonthDecision(g)).game;
  const p4 = previewMonthPlan(g, getDefaultMonthDecision(g));
  assert.match(p4.decisionContext.situation.horizon.windowCallout, /Jan 140k|Dec Close/);
  g = commitIbpMonth(g, { ...getDefaultMonthDecision(g), airChasePct: 16, salesWeightPct: 90 }).game;
  const p5Hold = previewMonthPlan(g, { ...getDefaultMonthDecision(g), markdownAction: 'hold' });
  const p5Targ = previewMonthPlan(g, { ...getDefaultMonthDecision(g), markdownAction: 'targeted' });
  assert.match(p5Hold.decisionContext.situation.horizon.windowCallout, /Jan 140k Seasonal Gate/);
  assert.equal(p5Hold.decisionContext.situation.decOverhangUnits, p5Hold.projectedMetrics.liquidatedUnits);
  const targEval = p5Hold.decisionContext.markdownEvaluations.find((e) => e.id === 'targeted');
  assert.equal(targEval.ebtDeltaVsHoldEur, p5Targ.projectedMetrics.ebtEur - p5Hold.projectedMetrics.ebtEur);
  assert.equal(p5Hold.bridge.residualEur, 0);
});
