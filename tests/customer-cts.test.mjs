import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOMER_TIERS, ALLOCATION_POLICIES, ALLOCATION_POLICY_CATALOG, allocateCustomerSupply,
} from '../src/engine/customer-cts.mjs';

function assertAllFinite(obj, path = 'root') {
  if (obj === null || typeof obj !== 'object') {
    if (typeof obj === 'number') assert.ok(Number.isFinite(obj), `Non-finite at ${path}: ${obj}`);
    return;
  }
  for (const [k, v] of Object.entries(obj)) assertAllFinite(v, `${path}.${k}`);
}

test('CUSTOMER_TIERS and ALLOCATION_POLICY_CATALOG match frozen clean-room contract', () => {
  assert.ok(Object.isFrozen(CUSTOMER_TIERS));
  assert.equal(CUSTOMER_TIERS.length, 4);
  assert.deepEqual(
    CUSTOMER_TIERS.map((t) => t.id),
    ['d2c_flagship', 'key_accounts', 'specialty_boutiques', 'offprice_dist'],
  );
  const shareSum = CUSTOMER_TIERS.reduce((acc, t) => acc + t.demandShare, 0);
  assert.ok(Math.abs(shareSum - 1.0) < 1e-9);
  for (const tier of CUSTOMER_TIERS) assert.ok(Object.isFrozen(tier));

  assert.ok(Object.isFrozen(ALLOCATION_POLICIES));
  assert.deepEqual(
    ALLOCATION_POLICIES,
    ['fair_share', 'pocket_margin_lp', 'sla_shield', 'd2c_cash_first', 'custom'],
  );
  assert.ok(Object.isFrozen(ALLOCATION_POLICY_CATALOG));
  for (const policyId of ALLOCATION_POLICIES) {
    const meta = ALLOCATION_POLICY_CATALOG[policyId];
    assert.ok(meta && Object.isFrozen(meta));
    assert.equal(meta.id, policyId);
    assert.ok(meta.label.length > 3 && meta.shortLabel.length > 2);
    assert.ok(meta.badge.length > 2 && meta.summary.length > 10);
  }
});

test('integer unit conservation & additive CTS identities hold across all 5 policies', () => {
  const demandCases = [0, 1, 3, 10, 47_813, 50_000];
  const supplyRatios = [0, 0.25, 0.62, 0.75, 0.85, 0.99, 1.0, 1.25];
  const customCases = [
    {},
    { d2c_flagship: 100, key_accounts: 0, specialty_boutiques: 0, offprice_dist: 0 },
    { d2c_flagship: 0, key_accounts: 0, specialty_boutiques: 0, offprice_dist: 0 },
    { d2c_flagship: 35, key_accounts: 98, specialty_boutiques: 91, offprice_dist: 5 },
  ];

  for (const demand of demandCases) {
    for (const ratio of supplyRatios) {
      const supply = Math.round(demand * ratio);
      const expectedTarget = Math.min(demand, supply);
      for (const policy of ALLOCATION_POLICIES) {
        const prioList = policy === 'custom' ? customCases : [{}];
        for (const customPriorities of prioList) {
          const res = allocateCustomerSupply({
            totalDemandUnits: demand,
            constrainedSupplyUnits: supply,
            policy,
            customPriorities,
          });
          assertAllFinite(res);

          const sumDemand = res.tiers.reduce((acc, t) => acc + t.demandUnits, 0);
          const sumAlloc = res.tiers.reduce((acc, t) => acc + t.allocatedUnits, 0);
          assert.equal(sumDemand, demand);
          assert.equal(sumAlloc, expectedTarget);
          assert.equal(res.shortageUnits, demand - expectedTarget);
          assert.equal(res.totals.demandUnits, demand);
          assert.equal(res.totals.allocatedUnits, expectedTarget);

          for (const t of res.tiers) {
            assert.ok(Number.isInteger(t.demandUnits) && Number.isInteger(t.allocatedUnits));
            assert.ok(t.allocatedUnits >= 0 && t.allocatedUnits <= t.demandUnits);
            assert.equal(t.pickPackTotalEur + t.returnsTotalEur + t.lastMileTotalEur + t.dsoCarryTotalEur, t.ctsTotalEur);
            assert.equal(t.grossMarginTotalEur - t.ctsTotalEur, t.pocketMarginTotalEur);
            assert.equal(t.pocketMarginTotalEur - t.slaPenaltyEur, t.netPocketContributionEur);
          }
          assert.equal(res.totals.grossMarginTotalEur - res.totals.ctsTotalEur, res.totals.pocketMarginTotalEur);
          assert.equal(res.totals.pocketMarginTotalEur - res.totals.slaChargebackEur, res.totals.netPocketContributionEur);
        }
      }
    }
  }
});

test('unconstrained supply (supply >= demand) yields policyAdvantageEur === 0 across all policies', () => {
  for (const supply of [50_000, 62_500, null]) {
    for (const policy of ALLOCATION_POLICIES) {
      const res = allocateCustomerSupply({
        totalDemandUnits: 50_000,
        constrainedSupplyUnits: supply,
        policy,
        customPriorities: { d2c_flagship: 95, key_accounts: 40, specialty_boutiques: 60, offprice_dist: 10 },
      });
      assert.equal(res.shortageUnits, 0);
      assert.equal(res.overallFillPct, 100);
      assert.equal(res.totals.slaChargebackEur, 0);
      assert.equal(res.totals.policyAdvantageEur, 0);
      assert.equal(res.totals.dsoWorkingCapDeltaEur, 0);
      assert.equal(res.totals.trustDelta, 0);
      assert.equal(res.waveD2cShare, CUSTOMER_TIERS[0].demandShare);
      assert.equal(res.waveBatchMult, 1.0);
      assert.equal(res.waveDsoWcDeltaEur, 0);
    }
  }
});

test('fashion_house scales tier grossMarginEur by 28.61/20.35 while CG default stays bit-identical', () => {
  const args = { totalDemandUnits: 50_000, constrainedSupplyUnits: 42_500, policy: 'pocket_margin_lp' };
  const cgDefault = allocateCustomerSupply(args);
  const cgExplicit = allocateCustomerSupply({ ...args, domainId: 'consumer_goods' });
  assert.deepEqual(cgDefault, cgExplicit);

  const fh = allocateCustomerSupply({ ...args, domainId: 'fashion_house' });
  const ratio = 28.61 / 20.35;
  for (let i = 0; i < CUSTOMER_TIERS.length; i += 1) {
    assert.equal(fh.tiers[i].grossMarginPerUnit, Math.round(CUSTOMER_TIERS[i].grossMarginEur * ratio * 100) / 100);
    assert.ok(fh.tiers[i].grossMarginPerUnit > cgDefault.tiers[i].grossMarginPerUnit);
  }
  assert.ok(fh.totals.grossMarginTotalEur > cgDefault.totals.grossMarginTotalEur);
});

test('pocket_margin_lp strictly beats fair_share under 15% and 25% shortages & protects SLA floors', () => {
  for (const shortagePct of [0.15, 0.25]) {
    const totalDemandUnits = 50_000;
    const constrainedSupplyUnits = Math.round(totalDemandUnits * (1 - shortagePct));

    const fair = allocateCustomerSupply({ totalDemandUnits, constrainedSupplyUnits, policy: 'fair_share' });
    const lp = allocateCustomerSupply({ totalDemandUnits, constrainedSupplyUnits, policy: 'pocket_margin_lp' });

    assert.equal(fair.totals.policyAdvantageEur, 0);
    assert.ok(fair.totals.slaChargebackEur > 0, 'fair_share should breach 95% Key Account SLA at >=15% shortage');
    assert.equal(fair.totals.trustDelta, -3.5);

    assert.equal(lp.totals.slaChargebackEur, 0, 'pocket_margin_lp should protect 95% KA & 90% Boutique floors');
    assert.equal(lp.tiers[1].slaBreached, false);
    assert.equal(lp.tiers[2].slaBreached, false);
    assert.equal(lp.tiers[3].allocatedUnits, 0, 'Off-Price should be rationed first');
    assert.ok(lp.totals.netPocketContributionEur > fair.totals.netPocketContributionEur);
    assert.equal(lp.totals.policyAdvantageEur, lp.totals.netPocketContributionEur - fair.totals.netPocketContributionEur);
    assert.ok(lp.totals.policyAdvantageEur > 50_000);
  }
});

test('d2c_cash_first triggers Key Account SLA chargebacks under 25% shortage while sla_shield earns +1.5 trust', () => {
  const totalDemandUnits = 50_000;
  const constrainedSupplyUnits = 37_500; // 25% shortage

  const d2cFirst = allocateCustomerSupply({ totalDemandUnits, constrainedSupplyUnits, policy: 'd2c_cash_first' });
  const d2cTier = d2cFirst.tiers[0];
  const kaTier = d2cFirst.tiers[1];
  assert.equal(d2cTier.allocatedUnits, d2cTier.demandUnits, 'D2C filled 100% first');
  assert.equal(kaTier.slaBreached, true);
  assert.ok(kaTier.slaPenaltyEur > 40_000, 'Key Account 95% OTIF breach incurs heavy €11.50/u penalty');
  assert.ok(d2cFirst.totals.slaChargebackEur >= kaTier.slaPenaltyEur);
  assert.equal(d2cFirst.totals.trustDelta, -3.5);
  assert.ok(d2cFirst.totals.dsoWorkingCapDeltaEur < 0, '3-day D2C DSO lowers receivables WC vs fair share');

  const shield = allocateCustomerSupply({ totalDemandUnits, constrainedSupplyUnits, policy: 'sla_shield' });
  assert.equal(shield.tiers[1].allocatedUnits, shield.tiers[1].demandUnits);
  assert.equal(shield.tiers[2].allocatedUnits, shield.tiers[2].demandUnits);
  assert.equal(shield.totals.slaChargebackEur, 0);
  assert.equal(shield.totals.trustDelta, 1.5);
});

test('strict_prepack reduces pickPackTotalEur and defensive edge inputs emit zero NaN/Infinity', () => {
  const base = allocateCustomerSupply({
    totalDemandUnits: 48_000,
    constrainedSupplyUnits: 44_000,
    policy: 'pocket_margin_lp',
    portfolioMeta: { pickLaborMult: 1.0, aspMixDeltaEur: 0 },
  });
  const strictByMult = allocateCustomerSupply({
    totalDemandUnits: 48_000,
    constrainedSupplyUnits: 44_000,
    policy: 'pocket_margin_lp',
    portfolioMeta: { pickLaborMult: 0.78, aspMixDeltaEur: 0.45 },
  });
  const strictByMode = allocateCustomerSupply({
    totalDemandUnits: 48_000,
    constrainedSupplyUnits: 44_000,
    policy: 'pocket_margin_lp',
    portfolioMeta: { prepackRatio: 'strict_prepack' },
  });

  assert.ok(strictByMult.totals.pickPackTotalEur < base.totals.pickPackTotalEur);
  assert.equal(strictByMode.totals.pickPackTotalEur, strictByMult.totals.pickPackTotalEur);
  assert.ok(strictByMult.totals.pocketMarginTotalEur > base.totals.pocketMarginTotalEur);

  const malformed = allocateCustomerSupply({
    totalDemandUnits: Number.NaN,
    constrainedSupplyUnits: Number.POSITIVE_INFINITY,
    policy: 'unknown_policy',
    customPriorities: { d2c_flagship: Number.NaN, key_accounts: 999 },
    portfolioMeta: { pickLaborMult: Number.NaN, aspMixDeltaEur: Number.NaN },
    annualWacc: -5,
  });
  assertAllFinite(malformed);
  assert.equal(malformed.policy, 'fair_share');
  assert.equal(malformed.totals.allocatedUnits, 0);
});
