import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LEVERS,
  MODEL,
  SEASONALITY,
  simulateSeason,
  freightEmissionsPerUnit,
  generateDemandSeries,
  normalizeLevers,
} from '../src/engine/model.mjs';

test('seasonality sums exactly to 12.00 for €24M baseline', () => {
  const sum = SEASONALITY.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 12.0) < 1e-9, `expected sum 12.0, got ${sum}`);
});

test('seeded PRNG demand generation is deterministic', () => {
  const a = generateDemandSeries(2026, 20);
  const b = generateDemandSeries(2026, 20);
  const c = generateDemandSeries(9999, 20);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.actual, c.actual);
});

function assertNumericKpisFinite(val, label = 'kpis') {
  if (typeof val === 'number') {
    assert.ok(Number.isFinite(val), `non-finite KPI at ${label}: ${val}`);
    return;
  }
  if (Array.isArray(val)) {
    val.forEach((v, idx) => assertNumericKpisFinite(v, `${label}[${idx}]`));
    return;
  }
  if (val && typeof val === 'object') {
    for (const [k, v] of Object.entries(val)) assertNumericKpisFinite(v, `${label}.${k}`);
  }
}

test('inventory conservation holds strictly across levers and extremes', () => {
  const cases = [
    DEFAULT_LEVERS,
    { airChasePct: 0, safetyWeeks: 1, leadTimeDays: 25, markdownWeek: 4, demandVolatility: 10 },
    { airChasePct: 40, safetyWeeks: 8, leadTimeDays: 75, markdownWeek: 10, demandVolatility: 40 },
    { airChasePct: 18, safetyWeeks: 3.5, leadTimeDays: 52, markdownWeek: 6, demandVolatility: 35 },
  ];
  for (const levers of cases) {
    const res = simulateSeason(levers, { seed: 4242 });
    assert.ok(res.conservation.residual < 1e-5, `residual too high: ${res.conservation.residual}`);
    assert.equal(res.monthly.length, 12);
    assertNumericKpisFinite(res.kpis);
  }
});

test('monotonic lever physics: higher air freight spikes CO2e and cuts EBT margin', () => {
  const lowAir = simulateSeason({ ...DEFAULT_LEVERS, airChasePct: 0 }, { seed: 2026 });
  const midAir = simulateSeason({ ...DEFAULT_LEVERS, airChasePct: 15 }, { seed: 2026 });
  const highAir = simulateSeason({ ...DEFAULT_LEVERS, airChasePct: 35 }, { seed: 2026 });

  assert.ok(midAir.kpis.co2Tonnes > lowAir.kpis.co2Tonnes);
  assert.ok(highAir.kpis.co2Tonnes > midAir.kpis.co2Tonnes);
  assert.ok(lowAir.kpis.freightEur < midAir.kpis.freightEur);
  assert.ok(midAir.kpis.freightEur < highAir.kpis.freightEur);
  assert.ok(lowAir.kpis.ebtEur > highAir.kpis.ebtEur);
});

test('longer ocean lead time locks up higher peak working capital', () => {
  const shortLt = simulateSeason({ ...DEFAULT_LEVERS, leadTimeDays: 25 }, { seed: 2026 });
  const longLt = simulateSeason({ ...DEFAULT_LEVERS, leadTimeDays: 68 }, { seed: 2026 });
  assert.ok(longLt.kpis.peakWorkingCapitalEur > shortLt.kpis.peakWorkingCapitalEur);
});

test('higher safety stock boosts service level while increasing working capital', () => {
  const lean = simulateSeason({ ...DEFAULT_LEVERS, airChasePct: 0, safetyWeeks: 1 }, { seed: 2026 });
  const buffered = simulateSeason({ ...DEFAULT_LEVERS, airChasePct: 0, safetyWeeks: 6 }, { seed: 2026 });
  assert.ok(buffered.kpis.serviceLevelPct >= lean.kpis.serviceLevelPct);
  assert.ok(buffered.kpis.peakWorkingCapitalEur > lean.kpis.peakWorkingCapitalEur);
});

test('EU ETS carbon tariff raises carbon cost proportionally', () => {
  const base = simulateSeason({ ...DEFAULT_LEVERS, airChasePct: 20 }, { seed: 2026, carbonPriceEur: 85 });
  const surge = simulateSeason({ ...DEFAULT_LEVERS, airChasePct: 20 }, { seed: 2026, carbonPriceEur: 130 });
  assert.ok(surge.kpis.carbonCostEur > base.kpis.carbonCostEur * 1.45);
  assert.ok(surge.kpis.ebtEur < base.kpis.ebtEur);
});

test('GLEC emissions match >20x intensity ratio for air vs ocean', () => {
  const ef = freightEmissionsPerUnit();
  assert.ok(Math.abs(ef.oceanKg - 0.444) < 0.005);
  assert.ok(Math.abs(ef.airKg - 9.12) < 0.01);
  assert.ok(ef.airKg / ef.oceanKg > 20);
});

test('extreme / NaN inputs are cleanly clamped with zero NaN or Infinity', () => {
  const levers = normalizeLevers({
    airChasePct: NaN,
    safetyWeeks: 999,
    leadTimeDays: -50,
    markdownWeek: Infinity,
    demandVolatility: -10,
  });
  const res = simulateSeason(levers, { carbonPriceEur: Infinity, oceanDistanceKm: -5 });
  assertNumericKpisFinite(res.kpis);
});

test('sales optimism bias inflates working capital while autoDebias restores efficiency', () => {
  const unbiased = simulateSeason({ ...DEFAULT_LEVERS, salesBiasPct: 0, autoDebias: false }, { seed: 2026 });
  const biased = simulateSeason({ ...DEFAULT_LEVERS, salesBiasPct: 22, autoDebias: false }, { seed: 2026 });
  const debiased = simulateSeason({ ...DEFAULT_LEVERS, salesBiasPct: 22, autoDebias: true }, { seed: 2026 });

  assert.ok(biased.kpis.peakWorkingCapitalEur > unbiased.kpis.peakWorkingCapitalEur);
  assert.ok(biased.kpis.peakHubUtilPct > unbiased.kpis.peakHubUtilPct);
  assert.ok(debiased.kpis.peakWorkingCapitalEur < biased.kpis.peakWorkingCapitalEur);
  assert.ok(Math.abs(debiased.kpis.effectiveSalesBiasPct) < Math.abs(biased.kpis.effectiveSalesBiasPct));
  assert.ok(biased.conservation.residual < 1e-5);
});

test('Sandbox real cash flow tracks EBT minus delta working capital every month', () => {
  const res = simulateSeason(DEFAULT_LEVERS, { seed: 2026 });
  assert.equal(res.monthly.length, 12);
  let prevCash = MODEL.initialCashEur;
  let prevWc = res.monthly[0].workingCapitalEur - res.monthly[0].wcDeltaEur;
  for (const row of res.monthly) {
    assert.ok(Number.isFinite(row.wcDeltaEur), 'wcDeltaEur must be finite');
    assert.ok(Number.isFinite(row.freeCashFlowEur), 'freeCashFlowEur must be finite');
    assert.ok(Math.abs(row.wcDeltaEur - (row.workingCapitalEur - prevWc)) <= 2);
    assert.ok(Math.abs(row.freeCashFlowEur - (row.ebtEur - row.wcDeltaEur)) <= 2);
    assert.ok(Math.abs(row.cashEur - (prevCash + row.freeCashFlowEur)) <= 2);
    prevCash = row.cashEur;
    prevWc = row.workingCapitalEur;
  }
});
