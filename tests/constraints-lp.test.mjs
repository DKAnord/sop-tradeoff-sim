import test from 'node:test';
import assert from 'node:assert/strict';
import { CONSTRAINT_IDS, evaluateMultiConstraints } from '../src/engine/constraints-lp.mjs';
import { evaluateSupplyConstraints } from '../src/engine/supply-network.mjs';
import { getScenario, getShockForMonth } from '../src/engine/shocks.mjs';

function assertNoNanOrInf(value, path = 'root') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `Non-finite number at ${path}: ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoNanOrInf(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assertNoNanOrInf(v, `${path}.${k}`);
    }
  }
}

test('supply-network remains bit-identical on omitted vs neutral portfolioMeta', () => {
  const args = {
    consensusByFamily: { core: 24_000, seasonal: 18_000, hero: 10_000 },
    onHandByFamily: { core: 16_000, seasonal: 12_000, hero: 7_000 },
    leadTimeDays: 38,
    airChasePct: 8,
    hubShiftPct: 6,
    pullForwardPct: 4,
    carbonPriceEur: 95,
    frozenCommitmentUnits: 48_000,
  };
  const omitted = evaluateSupplyConstraints(args);
  const neutral = evaluateSupplyConstraints({
    ...args,
    portfolioMeta: { factoryCapReliefMult: 1.0, palletCapReliefMult: 1.0 },
  });
  assert.deepEqual(neutral, omitted);
});

test('all 5 constraints exist with zero shadow price when slack and positive shadow price when binding', () => {
  const slackSupply = evaluateSupplyConstraints({ totalConsensusUnits: 38_000, airChasePct: 2 });
  const slackRes = evaluateMultiConstraints({
    supplyFlow: slackSupply,
    customerD2cShare: 0.28,
    workingCapitalEur: 1_200_000,
    wcCapEur: 2_350_000,
    co2Tonnes: 30,
    carbonBudgetTonnes: 82,
  });

  assert.deepEqual(slackRes.constraints.map((c) => c.id), [...CONSTRAINT_IDS]);
  assert.equal(slackRes.bindingCount, 0);
  assert.equal(slackRes.extraCapShortfallUnits, 0);
  assert.equal(slackRes.pickOvertimeCostEur, 0);
  for (const c of slackRes.constraints) {
    assert.ok(c.utilPct < 93, `Expected slack constraint ${c.id}, got ${c.utilPct}%`);
    assert.equal(c.shadowPriceEur, 0);
    assert.equal(c.isBinding, false);
    assert.ok(c.slack > 0);
    assert.equal(c.shortfall, 0);
    assert.ok(c.label && c.shortLabel && c.unit && c.driverNote && c.reliefHint);
  }

  const crunchShock = { ...getShockForMonth(getScenario('boom_bust'), 6), hubCapMult: 0.86 };
  const tightSupply = evaluateSupplyConstraints({
    totalConsensusUnits: 68_000,
    airChasePct: 18,
    shock: crunchShock,
  });
  const tightRes = evaluateMultiConstraints({
    supplyFlow: tightSupply,
    portfolioMeta: { tier2MaterialMult: 1.10, pickLaborMult: 1.18 },
    customerD2cShare: 0.46,
    workingCapitalEur: 2_520_000,
    wcCapEur: 2_350_000,
    co2Tonnes: 108,
    carbonBudgetTonnes: 82,
    shock: crunchShock,
  });

  assert.equal(tightRes.constraints.length, 5);
  assert.equal(tightRes.bindingCount, 5);
  assert.ok(tightRes.topBottleneck && CONSTRAINT_IDS.includes(tightRes.topBottleneck.id));
  assert.ok(tightRes.extraCapShortfallUnits > 0);
  assert.ok(tightRes.pickOvertimeCostEur > 0);
  for (const c of tightRes.constraints) {
    assert.ok(c.utilPct >= 100, `Expected binding >= 100% for ${c.id}, got ${c.utilPct}%`);
    assert.equal(c.status, 'red');
    assert.equal(c.isBinding, true);
    assert.ok(c.shadowPriceEur > 0, `Expected positive shadowPriceEur for ${c.id}`);
    assert.ok(c.shortfall > 0);
  }
});

test('strict_prepack lowers dc_pick_labor and defer_hold lowers tier2_material utilization', () => {
  const supply = evaluateSupplyConstraints({ totalConsensusUnits: 56_000, airChasePct: 6 });

  const flexEaches = evaluateMultiConstraints({
    supplyFlow: supply,
    portfolioMeta: { prepackRatio: 'flexible_eaches', pickLaborMult: 1.18, tier2MaterialMult: 1.10 },
    customerD2cShare: 0.38,
  });
  const strictPrepack = evaluateMultiConstraints({
    supplyFlow: supply,
    portfolioMeta: { prepackRatio: 'strict_prepack', pickLaborMult: 0.78, tier2MaterialMult: 1.10 },
    customerD2cShare: 0.38,
  });
  const pickFlex = flexEaches.constraints.find((c) => c.id === 'dc_pick_labor');
  const pickStrict = strictPrepack.constraints.find((c) => c.id === 'dc_pick_labor');
  assert.ok(pickStrict.utilPct < pickFlex.utilPct);
  assert.ok(strictPrepack.pickOvertimeCostEur < flexEaches.pickOvertimeCostEur);

  const fullLaunch = evaluateMultiConstraints({
    supplyFlow: supply,
    portfolioMeta: { npiGate: 'full_launch', tier2MaterialMult: 1.10 },
  });
  const deferHold = evaluateMultiConstraints({
    supplyFlow: supply,
    portfolioMeta: { npiGate: 'defer_hold', tier2MaterialMult: 0.84 },
  });
  const matFull = fullLaunch.constraints.find((c) => c.id === 'tier2_material');
  const matDefer = deferHold.constraints.find((c) => c.id === 'tier2_material');
  assert.ok(matDefer.utilPct < matFull.utilPct);
  assert.ok(matDefer.shadowPriceEur <= matFull.shadowPriceEur);
});

test('tailCutPct = 16 lowers factory_hours & dc_pallets utilization and handles adversarial inputs cleanly', () => {
  const pf0 = { tailCutPct: 0, netDemandRetentionMult: 1.0, factoryCapReliefMult: 1.0, palletCapReliefMult: 1.0 };
  const pf16 = { tailCutPct: 16, netDemandRetentionMult: 0.986, factoryCapReliefMult: 1.055, palletCapReliefMult: 1.065 };

  const flow0 = evaluateSupplyConstraints({ totalConsensusUnits: 58_000, portfolioMeta: pf0 });
  const flow16 = evaluateSupplyConstraints({
    totalConsensusUnits: Math.round(58_000 * pf16.netDemandRetentionMult),
    portfolioMeta: pf16,
  });
  const res0 = evaluateMultiConstraints({ supplyFlow: flow0, portfolioMeta: pf0 });
  const res16 = evaluateMultiConstraints({ supplyFlow: flow16, portfolioMeta: pf16 });

  assert.ok(
    res16.constraints.find((c) => c.id === 'factory_hours').utilPct
      < res0.constraints.find((c) => c.id === 'factory_hours').utilPct,
  );
  assert.ok(
    res16.constraints.find((c) => c.id === 'dc_pallets').utilPct
      < res0.constraints.find((c) => c.id === 'dc_pallets').utilPct,
  );

  // Also verify direct relief when supplyFlow was evaluated before portfolioMeta
  const direct16 = evaluateMultiConstraints({ supplyFlow: flow0, portfolioMeta: pf16 });
  assert.ok(
    direct16.constraints.find((c) => c.id === 'factory_hours').utilPct
      < res0.constraints.find((c) => c.id === 'factory_hours').utilPct,
  );
  assert.ok(
    direct16.constraints.find((c) => c.id === 'dc_pallets').utilPct
      < res0.constraints.find((c) => c.id === 'dc_pallets').utilPct,
  );

  // Adversarial / empty / NaN guards
  const fallbackRes = evaluateMultiConstraints({
    supplyFlow: null,
    portfolioMeta: { tier2MaterialMult: Number.NaN, pickLaborMult: Number.POSITIVE_INFINITY },
    customerD2cShare: Number.NaN,
    workingCapitalEur: -50_000,
    wcCapEur: 0,
    co2Tonnes: Number.NaN,
    carbonBudgetTonnes: 0,
  });
  assertNoNanOrInf(res0);
  assertNoNanOrInf(res16);
  assertNoNanOrInf(fallbackRes);
});

test('dc_pallets honors unified Fashion northCap (46k AW vs 68k SS) and centralCap (28k)', () => {
  const awFlow = evaluateSupplyConstraints({ totalConsensusUnits: 52_000, domainId: 'fashion_house', monthIdx: 2 });
  const ssFlow = evaluateSupplyConstraints({ totalConsensusUnits: 52_000, domainId: 'fashion_house', monthIdx: 8 });
  assert.equal(awFlow.northCap, 46_000);
  assert.equal(ssFlow.northCap, 68_000);
  assert.equal(awFlow.centralCap, 28_000);
  const awPallets = evaluateMultiConstraints({ supplyFlow: awFlow }).constraints.find((c) => c.id === 'dc_pallets');
  const ssPallets = evaluateMultiConstraints({ supplyFlow: ssFlow }).constraints.find((c) => c.id === 'dc_pallets');
  assert.equal(awPallets.cap, Math.round((46_000 + 28_000) / 18));
  assert.equal(ssPallets.cap, Math.round((68_000 + 28_000) / 18));
  assert.ok(awPallets.utilPct > ssPallets.utilPct);
});
