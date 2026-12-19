import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_SKU_COUNT,
  NPI_GATES,
  NPI_CATALOG,
  PREPACK_MODES,
  PREPACK_CATALOG,
  evaluatePortfolioPolicy,
} from '../src/engine/portfolio-engine.mjs';

function assertAllFinite(value, path = 'root') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `Expected finite number at ${path}, got ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertAllFinite(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assertAllFinite(v, `${path}.${k}`);
    }
  }
}

test('catalog exports match frozen NPI gates and Pre-Pack standardization specs', () => {
  assert.equal(BASE_SKU_COUNT, 1200);
  assert.deepEqual([...NPI_GATES], ['full_launch', 'phased_focus', 'defer_hold']);
  assert.deepEqual([...PREPACK_MODES], ['flexible_eaches', 'balanced_packs', 'strict_prepack']);
  assert.ok(Object.isFrozen(NPI_GATES) && Object.isFrozen(NPI_CATALOG));
  assert.ok(Object.isFrozen(PREPACK_MODES) && Object.isFrozen(PREPACK_CATALOG));

  assert.equal(NPI_CATALOG.full_launch.tier2MaterialMult, 1.10);
  assert.equal(NPI_CATALOG.phased_focus.aspMixDeltaEur, 0.45);
  assert.equal(NPI_CATALOG.defer_hold.heroDemandMult, 0.78);
  assert.equal(PREPACK_CATALOG.flexible_eaches.pickLaborMult, 1.18);
  assert.equal(PREPACK_CATALOG.balanced_packs.pickLaborMult, 1.00);
  assert.equal(PREPACK_CATALOG.strict_prepack.pickLaborMult, 0.78);
});

test('neutral 0% baseline preserves 1,200 SKUs and 1.0 multipliers', () => {
  const baseDemand = { core: 24_000, seasonal: 18_000, hero: 10_000 };
  const res = evaluatePortfolioPolicy({
    tailCutPct: 0,
    npiGate: 'full_launch',
    prepackRatio: 'balanced_packs',
    baseDemandByFamily: baseDemand,
  });

  assert.equal(res.activeSkuCount, 1200);
  assert.equal(res.prunedSkuCount, 0);
  assert.equal(res.grossPrunedSharePct, 0);
  assert.equal(res.substitutedSharePct, 0);
  assert.equal(res.lostDemandSharePct, 0);
  assert.equal(res.netDemandRetentionMult, 1.0);
  assert.deepEqual(res.familyDemandMultipliers, { core: 1, seasonal: 1, hero: 1 });
  assert.deepEqual(res.adjustedDemandByFamily, baseDemand);
  assert.equal(res.factoryCapReliefMult, 1.0);
  assert.equal(res.palletCapReliefMult, 1.0);
  assert.equal(res.pickLaborMult, 1.0);
  assert.equal(res.handlingDeltaPerUnitEur, 0);
  assert.equal(res.wapeDeltaPp, 0);
  assert.equal(res.complexityCostSavedEur, 0);
  assert.equal(res.aspMixDeltaEur, 0);
  assert.equal(res.trustDelta, 0.5);
  assert.equal(res.sweetSpotStatus, 'under_pruned');
  assertAllFinite(res);
});

test('Pareto curve models convex tail, substitution decay, and economic peak in 12–20%', () => {
  const p15 = evaluatePortfolioPolicy({ tailCutPct: 15 });
  const p20 = evaluatePortfolioPolicy({ tailCutPct: 20 });
  const p35 = evaluatePortfolioPolicy({ tailCutPct: 35 });

  assert.ok(p15.grossPrunedSharePct >= 3.2 && p15.grossPrunedSharePct <= 4.0);
  assert.ok(p20.grossPrunedSharePct >= 5.4 && p20.grossPrunedSharePct <= 6.3);
  assert.ok(p35.grossPrunedSharePct >= 15.0 && p35.grossPrunedSharePct <= 16.0);

  const subRate15 = p15.substitutedSharePct / p15.grossPrunedSharePct;
  const subRate35 = p35.substitutedSharePct / p35.grossPrunedSharePct;
  assert.ok(subRate15 >= 0.66 && subRate15 <= 0.70);
  assert.ok(subRate35 >= 0.30 && subRate35 <= 0.34);

  assert.equal(p15.sweetSpotStatus, 'optimal_zone');
  assert.ok(p15.wapeDeltaPp < 0 && p35.wapeDeltaPp === -1.15);
  assert.equal(p35.factoryCapReliefMult, 1.085);
  assert.equal(p35.palletCapReliefMult, 1.11);
  assert.equal(p35.complexityCostSavedEur, 44_000);

  assert.equal(p15.paretoCurve.length, 11);
  assert.deepEqual(p15.paretoCurve.map((pt) => pt.cutPct), [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40]);
  const peakPoint = p15.paretoCurve.reduce((best, pt) => (
    pt.netMonthlyValueEur > best.netMonthlyValueEur ? pt : best
  ));
  assert.ok(peakPoint.cutPct >= 12 && peakPoint.cutPct <= 20, `Peak at ${peakPoint.cutPct}%`);
  assert.equal(peakPoint.isOptimalZone, true);
  assert.ok(peakPoint.netMonthlyValueEur > 15_000);

  const eff4 = evaluatePortfolioPolicy({ tailCutPct: 4 });
  const eff14 = evaluatePortfolioPolicy({ tailCutPct: 14 });
  const eff28 = evaluatePortfolioPolicy({ tailCutPct: 28 });
  const perLost14 = eff14.complexityCostSavedEur / eff14.lostDemandSharePct;
  assert.ok(perLost14 > eff4.complexityCostSavedEur / eff4.lostDemandSharePct);
  assert.ok(perLost14 > eff28.complexityCostSavedEur / eff28.lostDemandSharePct);
});

test('over-pruning >24% triggers assortment erosion trust penalty and negative net value', () => {
  const optimal = evaluatePortfolioPolicy({ tailCutPct: 18 });
  const over26 = evaluatePortfolioPolicy({ tailCutPct: 26 });
  const over35 = evaluatePortfolioPolicy({ tailCutPct: 35 });

  assert.equal(optimal.trustDelta, 0.5);
  assert.equal(over26.sweetSpotStatus, 'over_pruned');
  assert.ok(over26.trustDelta < optimal.trustDelta);
  assert.equal(over35.trustDelta, -5.0);

  const pt32 = optimal.paretoCurve.find((p) => p.cutPct === 32);
  assert.ok(pt32.netMonthlyValueEur < 0);
});

test('NPI gates, Pre-Pack modes, and adversarial inputs produce clean trade-offs with zero NaN', () => {
  const base = evaluatePortfolioPolicy({ tailCutPct: 12, npiGate: 'full_launch', prepackRatio: 'balanced_packs' });
  const phased = evaluatePortfolioPolicy({ tailCutPct: 12, npiGate: 'phased_focus', prepackRatio: 'strict_prepack' });
  const deferred = evaluatePortfolioPolicy({ tailCutPct: 12, npiGate: 'defer_hold', prepackRatio: 'flexible_eaches' });

  assert.ok(phased.tier2MaterialMult < base.tier2MaterialMult);
  assert.ok(deferred.tier2MaterialMult < phased.tier2MaterialMult);
  assert.ok(phased.factoryCapReliefMult > base.factoryCapReliefMult);
  assert.ok(deferred.factoryCapReliefMult > phased.factoryCapReliefMult);
  assert.ok(phased.pickLaborMult < base.pickLaborMult);
  assert.ok(deferred.pickLaborMult > base.pickLaborMult);
  assert.ok(deferred.familyDemandMultipliers.hero < base.familyDemandMultipliers.hero);
  assert.ok(deferred.familyDemandMultipliers.seasonal > base.familyDemandMultipliers.seasonal);

  for (const weird of [
    {},
    { tailCutPct: -20, npiGate: 'invalid', prepackRatio: 'unknown', baseDemandByFamily: { core: NaN } },
    { tailCutPct: Number.POSITIVE_INFINITY, npiGate: null, prepackRatio: 123, baseDemandByFamily: null },
    { tailCutPct: NaN },
  ]) {
    const out = evaluatePortfolioPolicy(weird);
    assertAllFinite(out);
    assert.ok(out.tailCutPct >= 0 && out.tailCutPct <= 35);
    assert.ok(out.activeSkuCount >= 780 && out.activeSkuCount <= 1200);
  }
});
