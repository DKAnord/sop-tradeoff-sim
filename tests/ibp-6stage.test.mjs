import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createIbpGame,
  getDefaultMonthDecision,
  previewMonthPlan,
  commitIbpMonth,
  evaluateIbpGame,
} from '../src/engine/ibp-cycle.mjs';
import { DEFAULT_LEVERS, LEVER_BOUNDS, normalizeLevers, simulateSeason, simulateYear } from '../src/engine/model.mjs';
import { solvePareto } from '../src/engine/optimizer.mjs';
import { SCENARIOS } from '../src/engine/shocks.mjs';
import { createSessionStore } from '../src/ui/run-sessions.mjs';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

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

test('full 12-month 6-stage playthrough across all 4 scenarios maintains zero-plug bridge, conservation & JSON storage parity', () => {
  const policies = ['pocket_margin_lp', 'sla_shield', 'fair_share', 'custom'];
  const gates = ['full_launch', 'phased_focus', 'defer_hold'];
  const packs = ['balanced_packs', 'strict_prepack', 'flexible_eaches'];

  for (const sc of SCENARIOS) {
    const storage = makeMemoryStorage();
    const store = createSessionStore(SCENARIOS, { storage });
    let game = createIbpGame({ scenarioId: sc.id, seed: sc.defaultSeed });

    while (!game.finished) {
      const m = game.monthIndex;
      const decision = {
        ...getDefaultMonthDecision(game),
        salesWeightPct: 40,
        autoDebias: true,
        auditedIds: ['sales_vp', 'ecom_lead', 'ka_dir'],
        opsResponseId: m % 3 === 0 ? 'rebalance_smooth' : null,
        airChasePct: 5,
        hubShiftPct: 14,
        pullForwardPct: 10,
        tailCutPct: 12 + (m % 4) * 2,
        npiGate: gates[m % gates.length],
        prepackRatio: packs[m % packs.length],
        customerPolicy: policies[m % policies.length],
        customerPriorities: { d2c_flagship: 80, key_accounts: 96, specialty_boutiques: 88, offprice_dist: 18 },
      };

      const preview = previewMonthPlan(game, decision);
      assertAllFinite(preview.portfolio, `${sc.id}.m${m}.portfolio`);
      assertAllFinite(preview.multiConstraints, `${sc.id}.m${m}.multiConstraints`);
      assertAllFinite(preview.customerAllocation, `${sc.id}.m${m}.customerAllocation`);
      assert.equal(preview.multiConstraints.constraints.length, 5);
      assert.equal(preview.customerAllocation.tiers.length, 4);
      assert.ok(Math.abs(preview.bridge.residualEur) < 1e-6, `Bridge plug in ${sc.id} m${m}: ${preview.bridge.residualEur}`);
      const bridgeSum = preview.bridge.steps.slice(1, -1).reduce((s, st) => s + st.deltaEur, 0);
      assert.equal(preview.bridge.budgetEbtEur + bridgeSum, preview.bridge.planEbtEur);

      for (const pkg of preview.debate.packages) {
        assert.ok(typeof pkg.decisionPatch.tailCutPct === 'number' && pkg.decisionPatch.tailCutPct > 0);
        assert.ok(typeof pkg.decisionPatch.customerPolicy === 'string');
      }

      // Mid-year localStorage JSON round-trip bit-identity check with full 6-stage state
      if (m === 5) {
        assert.equal(store.save({
          scenarioId: sc.id,
          seed: sc.defaultSeed,
          game,
          decision,
          stage: 5,
          adoptedPackageId: 'balanced_consensus',
          selectedNodeId: 'north_hub',
        }), true);
        const restored = createSessionStore(SCENARIOS, { storage }).load(sc.id);
        assert.ok(restored);
        assert.deepEqual(JSON.parse(JSON.stringify(game)), restored.game);
        const directRes = commitIbpMonth(game, decision);
        const restoredRes = commitIbpMonth(restored.game, restored.decision);
        assert.deepEqual(restoredRes.monthResult, directRes.monthResult);
        assert.deepEqual(restoredRes.game, directRes.game);
      }

      const res = commitIbpMonth(game, decision);
      const mr = res.monthResult;
      assert.ok(mr);
      assert.equal(mr.tailCutPct, preview.portfolio.tailCutPct);
      assert.equal(mr.customerPolicy, decision.customerPolicy);
      assert.equal(mr.activeSkuCount, preview.portfolio.activeSkuCount);
      assert.equal(typeof mr.bindingCount, 'number');
      assert.ok(mr.topBottleneck === null || typeof mr.topBottleneck === 'string');
      assert.ok(Number.isFinite(mr.slaChargebackEur) && mr.slaChargebackEur >= 0);
      assert.ok(Number.isFinite(mr.policyAdvantageEur));
      game = res.game;
    }

    const review = evaluateIbpGame(game);
    assert.ok(review.conservation.residual < 1e-5, `Inventory drift in ${sc.id}: ${review.conservation.residual}`);
    assert.ok(review.player.avgActiveSkus < 1200 && review.player.avgActiveSkus > 900);
    assert.ok(Number.isFinite(review.player.totalSlaChargebacksEur));
    assert.ok(Number.isFinite(review.player.totalCustomerAdvantageEur));
    assert.equal(review.totalSlaChargebacksEur, review.player.totalSlaChargebacksEur);
    assert.equal(review.avgActiveSkus, review.player.avgActiveSkus);
  }
});

test('tailCutPct = 16 + pocket_margin_lp improves EBT and eliminates Key Account SLA chargebacks vs 0% + d2c_cash_first in red_sea_crisis', () => {
  const runPolicy = (patch) => {
    let g = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
    let keyAccountBreaches = 0;
    while (!g.finished) {
      const dec = { ...getDefaultMonthDecision(g), airChasePct: 4, ...patch };
      const prev = previewMonthPlan(g, dec);
      assert.ok(Math.abs(prev.bridge.residualEur) < 1e-6);
      if (prev.customerAllocation.totals.keyAccountSlaBreached) keyAccountBreaches += 1;
      g = commitIbpMonth(g, dec).game;
    }
    return { review: evaluateIbpGame(g), keyAccountBreaches };
  };

  const d2cFirst = runPolicy({ tailCutPct: 0, customerPolicy: 'd2c_cash_first' });
  const optimalLp = runPolicy({ tailCutPct: 16, customerPolicy: 'pocket_margin_lp' });
  const overPruned = runPolicy({ tailCutPct: 35, customerPolicy: 'pocket_margin_lp' });

  assert.ok(d2cFirst.review.player.totalSlaChargebacksEur > 80_000, `Expected heavy Key Account chargebacks on d2c_cash_first, got ${d2cFirst.review.player.totalSlaChargebacksEur}`);
  assert.ok(d2cFirst.keyAccountBreaches >= 1);
  assert.equal(optimalLp.review.player.totalSlaChargebacksEur, 0, `Expected 0 SLA chargebacks under 16% cut + pocket_margin_lp, got ${optimalLp.review.player.totalSlaChargebacksEur}`);
  assert.equal(optimalLp.keyAccountBreaches, 0);
  assert.ok(optimalLp.review.player.ebtEur > d2cFirst.review.player.ebtEur + 250_000);
  assert.ok(optimalLp.review.player.totalCustomerAdvantageEur > d2cFirst.review.player.totalCustomerAdvantageEur);
  assert.ok(optimalLp.review.player.ebtEur > overPruned.review.player.ebtEur, '16% sweet spot must beat 35% over-pruning');
  assert.ok(optimalLp.review.player.trust > overPruned.review.player.trust, '35% over-pruning must erode commercial trust');
});

test('Ops Pushback stated deltas reconcile exactly even with active 6-stage portfolio & customer rules', () => {
  let g = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let m = 0; m < 3; m += 1) g = commitIbpMonth(g, getDefaultMonthDecision(g)).game;
  const advBaseDec = {
    tailCutPct: 16, npiGate: 'phased_focus', prepackRatio: 'strict_prepack',
    customerPolicy: 'pocket_margin_lp', opsResponseId: null,
  };
  const base = previewMonthPlan(g, advBaseDec);
  for (const opt of base.constraints.pushbackOptions) {
    const sel = previewMonthPlan(g, { ...advBaseDec, opsResponseId: opt.id });
    assert.equal(opt.ebtDeltaEur, sel.projectedMetrics.ebtEur - base.projectedMetrics.ebtEur);
    assert.equal(opt.fillRateDeltaPp, Number((sel.projectedMetrics.serviceLevelPct - base.projectedMetrics.serviceLevelPct).toFixed(1)));
  }
});

test('Sandbox advanced levers shift simulateYear & solvePareto deterministically with zero NaN/Infinity', () => {
  assert.equal(DEFAULT_LEVERS.tailCutPct, 0);
  assert.equal(DEFAULT_LEVERS.customerPolicy, 'fair_share');
  assert.equal(DEFAULT_LEVERS.materialCapPct, 100);
  assert.equal(LEVER_BOUNDS.tailCutPct.max, 35);
  assert.equal(LEVER_BOUNDS.materialCapPct.min, 75);

  const base = simulateYear(DEFAULT_LEVERS, { seed: 2026 });
  const baseAlias = simulateSeason(DEFAULT_LEVERS, { seed: 2026 });
  assert.deepEqual(base, baseAlias);

  const prunedLp = simulateYear({ ...DEFAULT_LEVERS, tailCutPct: 16, customerPolicy: 'pocket_margin_lp' }, { seed: 2026 });
  const matCrunchD2c = simulateYear({ ...DEFAULT_LEVERS, materialCapPct: 78, customerPolicy: 'd2c_cash_first' }, { seed: 2026 });
  const matCrunchLp = simulateYear({ ...DEFAULT_LEVERS, materialCapPct: 78, customerPolicy: 'pocket_margin_lp' }, { seed: 2026 });
  const clamped = simulateYear(normalizeLevers({ tailCutPct: 999, materialCapPct: -50, customerPolicy: 'bogus' }), { seed: 2026 });

  for (const sim of [base, prunedLp, matCrunchD2c, matCrunchLp, clamped]) {
    assertAllFinite(sim.kpis);
    assert.ok(sim.conservation.residual < 1e-5, `Sandbox conservation residual: ${sim.conservation.residual}`);
  }

  assert.ok(prunedLp.kpis.ebtEur > base.kpis.ebtEur);
  assert.ok(prunedLp.kpis.peakWorkingCapitalEur < base.kpis.peakWorkingCapitalEur);
  assert.ok(matCrunchD2c.kpis.serviceLevelPct < base.kpis.serviceLevelPct - 5);
  assert.ok(matCrunchLp.kpis.ebtEur > matCrunchD2c.kpis.ebtEur);

  const paretoBase = solvePareto(DEFAULT_LEVERS, { seed: 2026 });
  const paretoAdv = solvePareto({ ...DEFAULT_LEVERS, tailCutPct: 16, customerPolicy: 'pocket_margin_lp', materialCapPct: 90 }, { seed: 2026 });
  assertAllFinite(paretoAdv.balanced);
  assert.notEqual(paretoAdv.balanced.ebtEur, paretoBase.balanced.ebtEur);
  assert.notEqual(paretoAdv.maxEbt.ebtEur, paretoBase.maxEbt.ebtEur);
  assert.equal(paretoAdv.deltasVsBalanced.ebtEur, paretoAdv.human.kpis.ebtEur - paretoAdv.balancedSim.kpis.ebtEur);
});
