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
  FAMILY_ASP_WEIGHTS,
  FAMILY_VALUE_WEIGHTS,
  computeNonAdditiveP90,
  computePinballLoss,
  computePortfolioValueMetrics,
  computeProbabilisticScores,
  computeUnitMetrics,
} from '../src/engine/forecast-metrics.mjs';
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

test('forecast-metrics derives catalog weights, Score%, sign-flip, Pinball Loss & non-additive P90', () => {
  // Weights derive directly from FAMILIES (core 32-14.5=17.5, seasonal 44-19.5=24.5, hero 58-23=35).
  for (const fam of FAMILIES) {
    assert.equal(FAMILY_VALUE_WEIGHTS[fam.id], round(fam.aspEur - fam.cogsEur, 2));
    assert.equal(FAMILY_ASP_WEIGHTS[fam.id], fam.aspEur);
  }

  // Score% = MAE% + |Bias%| and positive bias = over-forecast.
  const um = computeUnitMetrics([110, 90], [100, 100]);
  assert.equal(um.wapePct, um.maePct);
  assert.equal(um.wapePct, 10);
  assert.equal(um.biasPct, 0);
  assert.equal(um.scorePct, 10);
  assert.equal(um.mapePct, 10);
  const umBias = computeUnitMetrics([120, 100], [100, 100]);
  assert.equal(umBias.biasPct, 10);
  assert.equal(umBias.scorePct, round(umBias.maePct + Math.abs(umBias.biasPct), 2));

  // Unit-vs-EUR gross margin sign flip: Core (+1000 u @ €17.50) vs Hero (-700 u @ €35.00).
  const flip = computePortfolioValueMetrics(
    [{ core: 21_000, seasonal: 16_000, hero: 9_300 }],
    [{ core: 20_000, seasonal: 16_000, hero: 10_000 }],
    'margin',
  );
  assert.ok(flip.unitBiasPct > 0.3, `Expected positive unitBiasPct, got ${flip.unitBiasPct}`);
  assert.ok(flip.valueBiasPct < -0.3, `Expected negative valueBiasPct, got ${flip.valueBiasPct}`);
  assert.equal(flip.signFlipDetected, true);
  assert.match(flip.signFlipNote, /margin/i);
  assert.equal(flip.unitScorePct, round(flip.unitMaePct + Math.abs(flip.unitBiasPct), 2));
  assert.equal(flip.valueScorePct, round(flip.valueMaePct + Math.abs(flip.valueBiasPct), 2));

  // Pinball Loss exact formula & probabilistic scoring.
  assert.ok(Math.abs(computePinballLoss(110, 100, 0.9) - 9) < 1e-9);
  assert.ok(Math.abs(computePinballLoss(90, 100, 0.9) - 1) < 1e-9);
  assert.ok(Math.abs(computePinballLoss(110, 100, 0.1) - 1) < 1e-9);
  const ps = computeProbabilisticScores([
    { actual: 100, p10: 80, p50: 100, p90: 120 },
    { actual: 130, p10: 80, p50: 100, p90: 120 },
  ]);
  assert.equal(ps.sampleCount, 2);
  assert.equal(ps.coveragePct, 50);
  assert.equal(ps.targetCoveragePct, 80);
  assert.ok(ps.pinballTotal > 0 && ps.pinballLossPct > 0);
  assertFiniteTree(ps);

  // Non-additive P90: correlated portfolio P90 strictly below sum of family P90s.
  const na = computeNonAdditiveP90({
    core: { p10: 18_000, p50: 20_000, p90: 22_000 },
    seasonal: { p10: 14_000, p50: 16_000, p90: 18_000 },
    hero: { p10: 7_500, p50: 10_000, p90: 12_500 },
  });
  assert.ok(na.p10Total <= na.p50Total && na.p50Total <= na.p90Total);
  assert.ok(na.sumFamilyP90 > na.p90Total, `Expected sumFamilyP90 (${na.sumFamilyP90}) > p90Total (${na.p90Total})`);
  assert.equal(na.nonAdditivitySpreadUnits, na.sumFamilyP90 - na.p90Total);
});

test('v10 taxonomy, cumulative risk-horizon arena, non-additive bands & backtest coverage', () => {
  assert.match(MODEL_CATALOG.ets.description, /Additive level & trend with multiplicative/i);
  assert.equal(MODEL_CATALOG.ml_driver.name, 'Driver Regression (Ridge OLS)');
  assert.equal(MODEL_CATALOG.ml_driver.shortName, 'Ridge OLS');
  assert.match(MODEL_CATALOG.ml_driver.description, /Ridge OLS/i);
  assert.match(MODEL_CATALOG.ensemble.description, /Driver Regression \(Ridge OLS\)/i);

  const hist = generateDemandHistory(2026, 18);
  const arena = runForecastArena({ historyByFamily: hist, monthIdx: 4, volatilityPct: 18, seed: 2026 });
  assert.equal(arena.horizonMonths, 3);
  assert.equal(typeof arena.hasHorizonRankReversal, 'boolean');
  assert.equal(typeof arena.hasValueRankReversal, 'boolean');
  assert.equal(arena.hasHorizonRankReversal, arena.cumRecommendedModelId !== arena.recommendedModelId);
  assert.equal(arena.hasValueRankReversal, arena.valueRecommendedModelId !== arena.recommendedModelId);
  assert.ok(MODEL_IDS.includes(arena.cumRecommendedModelId));
  assert.ok(MODEL_IDS.includes(arena.valueRecommendedModelId));

  // Lead-time horizon scaling.
  assert.equal(runForecastArena({ historyByFamily: hist, monthIdx: 4, leadTimeDays: 25 }).horizonMonths, 2);
  assert.equal(runForecastArena({ historyByFamily: hist, monthIdx: 4, leadTimeDays: 65 }).horizonMonths, 4);

  for (const m of arena.models) {
    assert.equal(m.scorePct, round(m.wapePct + Math.abs(m.biasPct), 2));
    assert.equal(m.valueScorePct, round(m.valueWapePct + Math.abs(m.valueBiasPct), 2));
    assert.equal(m.cumScorePct, round(m.cumWapePct + Math.abs(m.cumBiasPct), 2));
    assert.ok(m.sumFamilyP90 > m.p90Total, `${m.id} expected sumFamilyP90 > p90Total`);
    assert.equal(m.nonAdditivitySpreadUnits, m.sumFamilyP90 - m.p90Total);
    assert.ok(m.p10Total <= m.p50Total && m.p50Total <= m.p90Total);
    assert.ok(m.backtestCoveragePct >= 0 && m.backtestCoveragePct <= 100);
    assert.ok(m.backtestPinballPct >= 0);
  }
});

test('vintage-fva tracks probabilistic bands, value metrics & Blind Consensus enforcing bias', () => {
  const tracker = createVintageTracker();
  recordCycleVintage(tracker, {
    monthIdx: 0,
    statByFamily: { core: 20_000, seasonal: 16_000, hero: 10_000 },
    salesByFamily: { core: 20_000, seasonal: 16_000, hero: 10_000 },
    consensusByFamily: { core: 21_000, seasonal: 16_000, hero: 9_300 },
    p10Total: 42_000,
    p50Total: 46_300,
    p90Total: 51_000,
  });
  const r0 = realizeMonthVintage(tracker, {
    monthIdx: 0,
    actualByFamily: { core: 20_000, seasonal: 16_000, hero: 10_000 },
  });
  assert.equal(r0.inP10P90, true);
  assert.ok(r0.pinballLoss > 0 && r0.pinballLossPct > 0);
  assert.ok(r0.unitBiasPct > 0 && r0.valueBiasPct < 0);

  recordCycleVintage(tracker, {
    monthIdx: 1,
    statByFamily: { core: 20_000, seasonal: 16_000, hero: 10_000 },
    salesByFamily: { core: 20_000, seasonal: 16_000, hero: 10_000 },
    consensusByFamily: { core: 20_000, seasonal: 16_000, hero: 10_000 },
    p10Total: 44_000,
    p50Total: 46_000,
    p90Total: 48_000,
  });
  const r1 = realizeMonthVintage(tracker, {
    monthIdx: 1,
    actualByFamily: { core: 24_000, seasonal: 17_000, hero: 11_000 },
  });
  assert.equal(r1.inP10P90, false);

  const summary = summarizeVintageMetrics(tracker);
  assertFiniteTree(summary);
  assert.equal(summary.probabilisticMonths, 2);
  assert.equal(summary.p10p90CoveragePct, 50);
  assert.ok(summary.pinballLossPct > 0);
  assert.equal(summary.realizedUnitScorePct, round(summary.realizedUnitMaePct + Math.abs(summary.realizedUnitBiasPct), 2));
  assert.equal(summary.realizedValueScorePct, round(summary.realizedValueMaePct + Math.abs(summary.realizedValueBiasPct), 2));

  // Enforcing Bias detection vs Blind Consensus.
  const statByFamily = { core: 20_000, seasonal: 16_000, hero: 10_000 }; // 46,000 u
  const proposals = [
    { stakeholderId: 'sales_vp', familyId: 'hero', statUnits: 10_000, salesUnits: 12_500, deltaPct: 25, evidenceQuality: 'weak', trueSignalPct: 0, historicalBiasPct: 12.5, historicalFvaPp: -2.4 },
    { stakeholderId: 'ecom_lead', familyId: 'seasonal', statUnits: 16_000, salesUnits: 18_500, deltaPct: 15.6, evidenceQuality: 'mixed', trueSignalPct: 2, historicalBiasPct: 2.8, historicalFvaPp: 3.6 },
    { stakeholderId: 'ka_dir', familyId: 'core', statUnits: 20_000, salesUnits: 20_000, deltaPct: 0, evidenceQuality: 'weak', trueSignalPct: 0, historicalBiasPct: -6.5, historicalFvaPp: -1.1 },
  ];
  const openTarget = computeConsensusDemand({
    statByFamily, proposals, salesWeightPct: 100, autoDebias: false, budgetUnits: 51_000, blindConsensus: false,
  });
  const blind = computeConsensusDemand({
    statByFamily, proposals, salesWeightPct: 100, autoDebias: false, budgetUnits: 51_000, blindConsensus: true,
  });
  assert.equal(openTarget.enforcingBiasDetected, true);
  assert.match(openTarget.enforcingBiasNote, /Enforcing Bias/i);
  assert.equal(openTarget.budgetUnits, 51_000);
  assert.equal(openTarget.budgetGapUnits, openTarget.totalConsensusUnits - 51_000);
  assert.equal(blind.enforcingBiasDetected, false);
  assert.equal(blind.blindConsensus, true);
});

test('v12.0: cumRmseTotal portfolio scale, Ridge priceDelta sensitivity, Fashion bias-masking & vintage revision fields', () => {
  // 1) cumRmseTotal reflects portfolio-summed cumulative risk horizon (>> per-family cumRmse).
  const arena = runForecastArena({ historyByFamily: generateDemandHistory(2026, 18), monthIdx: 4, volatilityPct: 18, seed: 2026 });
  for (const m of arena.models) {
    assert.ok(Number.isFinite(m.cumRmseTotal) && m.cumRmseTotal > 0, `${m.id} cumRmseTotal must be finite positive`);
    assert.ok(m.cumRmseTotal > m.cumRmse * 1.8, `${m.id} expected portfolio cumRmseTotal (${m.cumRmseTotal}) >> per-family cumRmse (${m.cumRmse})`);
  }

  // 2) Standardized Ridge preserves priceDelta sensitivity on non-12-periodic small-std price series.
  const priceOnlyHist = Object.fromEntries(FAMILY_IDS.map((fid) => [fid, Array.from({ length: 24 }, (_, t) => {
    const m = t % 12;
    const priceIdx = round(1.0 + ((t % 5) - 2) * 0.028, 3);
    const units = Math.max(500, Math.round((ANNUAL_BASE_UNITS / 12) * FAMILY_BY_ID[fid].share * SEASONALITY_WEIGHTS[m] * (1 - 1.8 * (priceIdx - 1))));
    return { t, monthIdx: m, label: `${MONTH_NAMES[m]} Y${Math.floor(t / 12) + 1}`, units, promo: 0.25, macro: 0, priceIdx };
  })]));
  const mlLow = runForecastArena({ historyByFamily: priceOnlyHist, promoSignals: 0, macroSignals: 0, monthIdx: 4, seed: 2026 }).models.find((m) => m.id === 'ml_driver').totalUnits;
  const mlHigh = runForecastArena({ historyByFamily: priceOnlyHist, promoSignals: 1, macroSignals: 0, monthIdx: 4, seed: 2026 }).models.find((m) => m.id === 'ml_driver').totalUnits;
  assert.ok(mlHigh > mlLow * 1.05, `Expected standardized Ridge to capture priceDelta lift (${mlHigh} vs ${mlLow})`);

  // 3) computeConsensusDemand infers Fashion domain from scenarioId and honors labelPack in bias-masking notes.
  const statByFamily = { core: 20_000, seasonal: 16_000, hero: 10_000 };
  const proposals = [
    { stakeholderId: 'sales_vp', familyId: 'hero', statUnits: 10_000, salesUnits: 12_200, deltaPct: 22, evidenceQuality: 'mixed', trueSignalPct: 0, historicalBiasPct: 14, historicalFvaPp: -2.8 },
    { stakeholderId: 'ecom_lead', familyId: 'seasonal', statUnits: 16_000, salesUnits: 16_000, deltaPct: 0, evidenceQuality: 'strong', trueSignalPct: 0, historicalBiasPct: 3, historicalFvaPp: 3.2 },
    { stakeholderId: 'ka_dir', familyId: 'core', statUnits: 20_000, salesUnits: 18_000, deltaPct: -10, evidenceQuality: 'mixed', trueSignalPct: 0, historicalBiasPct: -5, historicalFvaPp: -0.8 },
  ];
  const fashionDefault = computeConsensusDemand({ statByFamily, proposals, salesWeightPct: 100, autoDebias: true, scenarioId: 'fashion_balanced' });
  assert.equal(fashionDefault.hasBiasOffsetMasking, true);
  assert.match(fashionDefault.fvaRiskNote, /Fast-Trend House/);
  assert.doesNotMatch(fashionDefault.fvaRiskNote, /Hero Launches|Core Essentials|Seasonal Line/);

  const fashionPacked = computeConsensusDemand({ statByFamily, proposals, salesWeightPct: 100, autoDebias: true, scenarioId: 'fashion_balanced', labelPack: { brands: { hero: 'Atelier Capsule' } } });
  assert.match(fashionPacked.fvaRiskNote, /Atelier Capsule/);
  assert.doesNotMatch(fashionPacked.fvaRiskNote, /Hero Launches/);

  // 4) recordCycleVintage records signed lag1RevisionUnits, lag2RevisionUnits, and asOfDriftPct.
  const tracker = createVintageTracker();
  const c0 = recordCycleVintage(tracker, { monthIdx: 0, statByFamily, salesByFamily: statByFamily, consensusByFamily: statByFamily, prevLag1Total: null, prevLag2Total: null });
  assert.equal(c0.lag1RevisionUnits, 0);
  assert.equal(c0.lag2RevisionUnits, 0);
  assert.equal(c0.asOfDriftPct, 0);

  const c1 = recordCycleVintage(tracker, { monthIdx: 1, statByFamily, salesByFamily: statByFamily, consensusByFamily: { core: 22_000, seasonal: 16_000, hero: 10_000 }, prevLag1Total: 40_000, prevLag2Total: 50_000 });
  assert.equal(c1.lag1RevisionUnits, 8_000);
  assert.equal(c1.lag2RevisionUnits, -2_000);
  assert.equal(c1.asOfDriftPct, 20);
  assert.equal(c1.lag1ChurnUnits, 8_000);
  assert.equal(c1.lag2ChurnUnits, 2_000);
});
