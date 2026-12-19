import test from 'node:test';
import assert from 'node:assert/strict';

import { clamp, createRng, round } from '../src/engine/rng.mjs';
import {
  ANNUAL_BASE_UNITS,
  CHANNEL_BY_ID,
  CHANNELS,
  DEFAULT_HUBS,
  FACTORY_OVERTIME_CAP,
  FACTORY_REGULAR_CAP,
  FAMILIES,
  FAMILY_BY_ID,
  FAMILY_IDS,
  GLEC_FACTORS,
  MONTH_NAMES,
  SEASONALITY_WEIGHTS,
  STAKEHOLDER_BY_ID,
  STAKEHOLDERS,
} from '../src/engine/catalog.mjs';
import {
  MODEL_CATALOG,
  MODEL_IDS,
  generateDemandHistory,
  runForecastArena,
} from '../src/engine/forecast-models.mjs';
import {
  computeConsensusDemand,
  generateSalesInputs,
} from '../src/engine/demand-consensus.mjs';
import {
  CHURN_TAX_RATES,
  createVintageTracker,
  realizeMonthVintage,
  recordCycleVintage,
  summarizeVintageMetrics,
} from '../src/engine/vintage-fva.mjs';

function assertFiniteTree(value, path = 'root') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `Expected finite number at ${path}, got ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertFiniteTree(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assertFiniteTree(v, `${path}.${k}`);
    }
  }
}

test('rng helpers are deterministic and safe', () => {
  const a = createRng(42);
  const b = createRng(42);
  const c = createRng(99);
  const seqA = Array.from({ length: 12 }, () => a());
  const seqB = Array.from({ length: 12 }, () => b());
  const seqC = Array.from({ length: 12 }, () => c());

  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  for (const x of seqA) {
    assert.ok(x >= 0 && x < 1, `PRNG out of range: ${x}`);
  }
  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(Number.NaN, 2, 10), 2);
  assert.equal(round(3.14159, 2), 3.14);
  assert.ok(Object.is(round(-0.0001, 2), 0));
});

test('catalog constants and weights satisfy exact invariants', () => {
  assert.equal(MONTH_NAMES.length, 12);
  assert.equal(ANNUAL_BASE_UNITS, 600_000);
  assert.equal(SEASONALITY_WEIGHTS.length, 12);
  const seasonSum = SEASONALITY_WEIGHTS.reduce((s, w) => s + w, 0);
  assert.ok(Math.abs(seasonSum - 12.0) < 1e-9, `Seasonality sum=${seasonSum}`);

  assert.equal(GLEC_FACTORS.oceanKgPerUnit, 0.444);
  assert.equal(GLEC_FACTORS.airKgPerUnit, 9.12);
  assert.equal(GLEC_FACTORS.nearshoreKgPerUnit, 1.15);
  assert.equal(DEFAULT_HUBS.length, 2);
  assert.equal(FACTORY_REGULAR_CAP, 58_000);
  assert.equal(FACTORY_OVERTIME_CAP, 72_000);

  assert.deepEqual(FAMILY_IDS, ['core', 'seasonal', 'hero']);
  assert.ok(Math.abs(FAMILIES.reduce((s, f) => s + f.share, 0) - 1.0) < 1e-9);
  assert.ok(Math.abs(CHANNELS.reduce((s, c) => s + c.share, 0) - 1.0) < 1e-9);
  assert.ok(Math.abs(STAKEHOLDERS.reduce((s, p) => s + p.trustWeight, 0) - 1.0) < 1e-9);

  assert.equal(FAMILY_BY_ID.hero.aspEur, 58);
  assert.equal(CHANNEL_BY_ID.d2c.marginMult, 1.12);
  assert.equal(STAKEHOLDER_BY_ID.ecom_lead.historicalFvaPp, 3.6);
});

test('forecast arena is deterministic, mathematically ranked, and respects p10<=p50<=p90', () => {
  const hist1 = generateDemandHistory(2026, 18);
  const hist2 = generateDemandHistory(2026, 18);
  assert.deepEqual(hist1, hist2);
  for (const fid of FAMILY_IDS) {
    assert.equal(hist1[fid].length, 24);
  }

  const arena1 = runForecastArena({
    historyByFamily: hist1,
    promoSignals: { core: 0.2, seasonal: 0.5, hero: 0.6 },
    macroSignals: 0.3,
    monthIdx: 4,
    volatilityPct: 18,
    seed: 2026,
  });
  const arena2 = runForecastArena({
    historyByFamily: hist2,
    promoSignals: { core: 0.2, seasonal: 0.5, hero: 0.6 },
    macroSignals: 0.3,
    monthIdx: 4,
    volatilityPct: 18,
    seed: 2026,
  });

  assert.deepEqual(arena1, arena2);
  assertFiniteTree(arena1);
  assert.deepEqual(arena1.models.map((m) => m.id), MODEL_IDS);
  for (const id of MODEL_IDS) {
    assert.ok(MODEL_CATALOG[id]?.name);
  }

  const byId = Object.fromEntries(arena1.models.map((m) => [m.id, m]));
  assert.equal(byId.naive.fvaVsNaivePp, 0);

  // Best fitted model (ensemble/ml_driver/ets/damped) should beat or match seasonal naive.
  const bestModel = byId[arena1.recommendedModelId];
  assert.ok(bestModel, 'Recommended model must exist');
  assert.ok(
    bestModel.wapePct <= byId.naive.wapePct,
    `Expected ${bestModel.id} (${bestModel.wapePct}%) <= naive (${byId.naive.wapePct}%)`,
  );
  assert.ok(byId.ensemble.fvaVsNaivePp > 0, `Expected ensemble positive FVA, got ${byId.ensemble.fvaVsNaivePp}`);
  // ML driver should respond visibly to promo lift vs zero promo.
  const noPromo = runForecastArena({ historyByFamily: hist1, promoSignals: 0, macroSignals: 0, monthIdx: 4, seed: 2026 });
  const highPromo = runForecastArena({ historyByFamily: hist1, promoSignals: 0.9, macroSignals: 0.8, monthIdx: 4, seed: 2026 });
  const mlLow = noPromo.models.find((m) => m.id === 'ml_driver').totalUnits;
  const mlHigh = highPromo.models.find((m) => m.id === 'ml_driver').totalUnits;
  assert.ok(mlHigh > mlLow, `Expected ML Driver forecast to increase with promo/macro (${mlHigh} vs ${mlLow})`);

  for (const model of arena1.models) {
    assert.equal(
      model.totalUnits,
      model.forecastByFamily.core + model.forecastByFamily.seasonal + model.forecastByFamily.hero,
    );
    assert.ok(model.p10Total <= model.p50Total, `${model.id} p10Total > p50Total`);
    assert.ok(model.p50Total <= model.p90Total, `${model.id} p50Total > p90Total`);
    assert.equal(model.p50Total, model.totalUnits);
    assert.equal(model.bandByMonth.length, 12);
    assert.equal(model.bandByMonth[0].monthIdx, 4);
    for (const pt of model.bandByMonth) {
      assert.ok(pt.p10 <= pt.p50 && pt.p50 <= pt.p90, `${model.id} bad band at ${pt.label}`);
      assert.ok(pt.p10 >= 0);
    }
  }

  // Seasonal alignment check: all models agree on May magnitude and peak Nov > trough Feb.
  const ratios = arena1.models.map((m) => m.totalUnits / byId.ml_driver.totalUnits);
  for (const r of ratios) {
    assert.ok(r > 0.80 && r < 1.25, `Model calendar-month drift detected: ratio=${r}`);
  }
  const janArena = runForecastArena({ historyByFamily: hist1, monthIdx: 1, volatilityPct: 18, seed: 2026 });
  const novArena = runForecastArena({ historyByFamily: hist1, monthIdx: 10, volatilityPct: 18, seed: 2026 });
  for (const id of MODEL_IDS) {
    const febUnits = janArena.models.find((m) => m.id === id).totalUnits;
    const novUnits = novArena.models.find((m) => m.id === id).totalUnits;
    assert.ok(novUnits > febUnits * 1.4, `Expected ${id} Nov (${novUnits}) >> Feb (${febUnits})`);
  }
});

test('auto-debias clips chronic bias while preserving strong D2C uplift and trust physics', () => {
  const statByFamily = { core: 22_000, seasonal: 18_000, hero: 10_000 };
  const proposals = [
    {
      stakeholderId: 'sales_vp',
      stakeholderName: 'VP Retail & Wholesale',
      familyId: 'hero',
      familyName: 'Hero Launches',
      statUnits: 10_000,
      salesUnits: 12_200,
      deltaPct: 22.0,
      rationale: 'Trade show optimism.',
      evidenceQuality: 'weak',
      trueSignalPct: 3.0,
      historicalBiasPct: 12.5,
      historicalFvaPp: -2.4,
    },
    {
      stakeholderId: 'ecom_lead',
      stakeholderName: 'Head of D2C E-Com',
      familyId: 'seasonal',
      familyName: 'Seasonal Line',
      statUnits: 18_000,
      salesUnits: 20_160,
      deltaPct: 12.0,
      rationale: 'ROAS tracking +32% above plan.',
      evidenceQuality: 'strong',
      trueSignalPct: 11.0,
      historicalBiasPct: 2.8,
      historicalFvaPp: 3.6,
    },
    {
      stakeholderId: 'ka_dir',
      stakeholderName: 'Key Account Lead',
      familyId: 'core',
      familyName: 'Core Essentials',
      statUnits: 22_000,
      salesUnits: 20_240,
      deltaPct: -8.0,
      rationale: 'Cautious buffer.',
      evidenceQuality: 'weak',
      trueSignalPct: 0.0,
      historicalBiasPct: -6.5,
      historicalFvaPp: -1.1,
    },
  ];

  const rawSales = computeConsensusDemand({
    statByFamily,
    proposals,
    salesWeightPct: 100,
    autoDebias: false,
    currentTrust: 70,
  });
  const debiased = computeConsensusDemand({
    statByFamily,
    proposals,
    salesWeightPct: 100,
    autoDebias: true,
    auditedIds: ['sales_vp'],
    currentTrust: 70,
  });
  const zeroedBlind = computeConsensusDemand({
    statByFamily,
    proposals,
    salesWeightPct: 0,
    autoDebias: false,
    auditedIds: [],
    currentTrust: 70,
  });
  const balancedAudited = computeConsensusDemand({
    statByFamily,
    proposals,
    salesWeightPct: 50,
    familyWeights: { hero: 15, seasonal: 85, core: 25 },
    autoDebias: true,
    auditedIds: ['sales_vp', 'ecom_lead', 'ka_dir'],
    currentTrust: 70,
  });

  assertFiniteTree(rawSales);
  assertFiniteTree(debiased);
  assertFiniteTree(zeroedBlind);
  assertFiniteTree(balancedAudited);

  // Hero chronic optimism clipped heavily by autoDebias.
  assert.ok(debiased.consensusByFamily.hero < rawSales.consensusByFamily.hero - 1000);
  // Key account sandbagging lifted back closer to baseline.
  assert.ok(debiased.consensusByFamily.core > rawSales.consensusByFamily.core + 600);
  // Strong positive-FVA D2C uplift is preserved (>= 90% of requested +2,160 units).
  const rawD2cLift = rawSales.consensusByFamily.seasonal - statByFamily.seasonal;
  const debD2cLift = debiased.consensusByFamily.seasonal - statByFamily.seasonal;
  assert.ok(debD2cLift >= rawD2cLift * 0.90, `D2C lift eroded: ${debD2cLift} vs ${rawD2cLift}`);

  // Blindly zeroing valid intel damages trust relative to balanced audited collaboration.
  assert.ok(zeroedBlind.trustDelta < 0, `Expected negative trustDelta when zeroing, got ${zeroedBlind.trustDelta}`);
  assert.ok(balancedAudited.trustDelta > zeroedBlind.trustDelta);
  assert.ok(balancedAudited.nextTrust > 70);

  // Un-debiased full Sales acceptance inflates biasWarningPct above auto-debiased consensus.
  assert.ok(rawSales.biasWarningPct > debiased.biasWarningPct);
});

test('generateSalesInputs is deterministic and encodes stakeholder personas', () => {
  const statByFamily = { core: 24_000, seasonal: 19_000, hero: 11_000 };
  const s1 = generateSalesInputs({ statByFamily, monthIdx: 5, scenarioId: 'balanced_year', seed: 2026 });
  const s2 = generateSalesInputs({ statByFamily, monthIdx: 5, scenarioId: 'balanced_year', seed: 2026 });
  assert.deepEqual(s1, s2);
  assertFiniteTree(s1);
  assert.equal(s1.proposals.length, 3);
  assert.equal(s1.totalStatUnits, 54_000);

  const byId = Object.fromEntries(s1.proposals.map((p) => [p.stakeholderId, p]));
  assert.ok(['strong', 'mixed', 'weak'].includes(byId.sales_vp.evidenceQuality));
  assert.ok(byId.sales_vp.deltaPct > 0);
  assert.ok(byId.ka_dir.deltaPct < 6);
  assert.equal(s1.totalSalesUnits, s1.proposals.reduce((s, p) => s + p.salesUnits, 0));
});

test('vintage tracker enforces Lag-1/Lag-2 churn tax rates and accurate FVA accounting', () => {
  assert.equal(CHURN_TAX_RATES.lag1, 0.16);
  assert.equal(CHURN_TAX_RATES.lag2, 0.08);
  assert.equal(CHURN_TAX_RATES.lag3, 0);
  assert.equal(CHURN_TAX_RATES.lag4, 0);

  const empty = summarizeVintageMetrics(createVintageTracker());
  assertFiniteTree(empty);
  assert.equal(empty.statWapePct, 0);
  assert.equal(empty.monthlyVintages.length, 0);

  const tracker = createVintageTracker();
  // Cycle 0: accurate consensus improvement, zero churn (no prior lag totals).
  recordCycleVintage(tracker, {
    monthIdx: 0,
    statByFamily: { core: 20_000, seasonal: 16_000, hero: 10_000 },
    salesByFamily: { core: 19_000, seasonal: 18_500, hero: 12_500 },
    consensusByFamily: { core: 20_200, seasonal: 17_800, hero: 10_100 },
    prevLag1Total: null,
    prevLag2Total: null,
  });
  realizeMonthVintage(tracker, {
    monthIdx: 0,
    actualByFamily: { core: 20_200, seasonal: 18_000, hero: 10_000 },
  });

  // Cycle 1: huge Lag-1 (10,000 unit swing) and Lag-2 (5,000 unit swing) churn -> exact tax!
  // Weighted avg COGS = 0.44*14.5 + 0.36*19.5 + 0.20*23.0 = 18.00 EUR/unit.
  // Expected churn tax = 10,000 * 18 * 0.16 + 5,000 * 18 * 0.08 = 28,800 + 7,200 = 36,000 EUR.
  recordCycleVintage(tracker, {
    monthIdx: 1,
    statByFamily: { core: 20_000, seasonal: 16_000, hero: 10_000 },
    salesByFamily: { core: 20_000, seasonal: 16_000, hero: 10_000 },
    consensusByFamily: { core: 20_000, seasonal: 16_200, hero: 10_000 },
    prevLag1Total: 36_200,
    prevLag2Total: 41_200,
  });
  realizeMonthVintage(tracker, {
    monthIdx: 1,
    actualByFamily: { core: 20_000, seasonal: 16_200, hero: 10_000 },
  });

  // Cycle 2: unrealized — should appear with null actuals and not break WAPE.
  recordCycleVintage(tracker, {
    monthIdx: 2,
    statByFamily: { core: 21_000, seasonal: 17_000, hero: 11_000 },
    salesByFamily: { core: 21_000, seasonal: 17_000, hero: 11_000 },
    consensusByFamily: { core: 21_000, seasonal: 17_000, hero: 11_000 },
  });

  const summary = summarizeVintageMetrics(tracker);
  assertFiniteTree(summary);
  assert.ok(summary.consensusFvaPp > 0, `Expected positive consensus FVA pp, got ${summary.consensusFvaPp}`);
  assert.ok(summary.grossFvaEur > 0, `Expected positive gross FVA EUR, got ${summary.grossFvaEur}`);
  assert.equal(summary.lateChurnTaxEur, 36_000);
  assert.equal(summary.netFvaEur, round(summary.grossFvaEur - summary.lateChurnTaxEur, 2));
  assert.ok(summary.monthlyVintages[1].netFvaEur < 0, 'Heavy churn should make Month 2 net FVA negative');
  assert.equal(summary.monthlyVintages[2].actualUnits, null);

  assert.equal(summary.familyAccountability.length, 3);
  const famChurnSum = summary.familyAccountability.reduce((s, f) => s + f.churnTaxEur, 0);
  assert.ok(Math.abs(famChurnSum - 36_000) < 0.05, `Family churn sum mismatch: ${famChurnSum}`);
});
