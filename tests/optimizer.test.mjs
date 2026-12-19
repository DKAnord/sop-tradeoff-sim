import test from 'node:test';
import assert from 'node:assert/strict';
import { solvePareto, extractParetoFrontier } from '../src/engine/optimizer.mjs';

test('Pareto frontier extraction keeps strictly non-dominated points', () => {
  const pts = [
    { co2Tonnes: 100, ebtEur: 10 },
    { co2Tonnes: 120, ebtEur: 8 },  // dominated by (100, 10)
    { co2Tonnes: 150, ebtEur: 15 },
    { co2Tonnes: 180, ebtEur: 14 }, // dominated by (150, 15)
    { co2Tonnes: 210, ebtEur: 20 },
  ];
  const f = extractParetoFrontier(pts, 'co2Tonnes', 'ebtEur');
  assert.equal(f.length, 3);
  assert.deepEqual(f.map((p) => p.co2Tonnes), [100, 150, 210]);
  for (let i = 1; i < f.length; i += 1) {
    assert.ok(f[i].ebtEur > f[i - 1].ebtEur);
  }
});

test('OR optimizer beats naive high-air and zero-buffer baselines', () => {
  const highAir = solvePareto({
    airChasePct: 35,
    safetyWeeks: 7,
    leadTimeDays: 36,
    markdownWeek: 4,
    demandVolatility: 22,
  });
  assert.ok(highAir.balanced.balancedScore > highAir.humanPoint.balancedScore);
  assert.ok(highAir.balanced.ebtEur > highAir.humanPoint.ebtEur);
  assert.ok(highAir.balanced.co2Tonnes < highAir.humanPoint.co2Tonnes);

  const zeroBuf = solvePareto({
    airChasePct: 0,
    safetyWeeks: 1,
    leadTimeDays: 42,
    markdownWeek: 10,
    demandVolatility: 28,
  });
  assert.ok(zeroBuf.balanced.balancedScore > zeroBuf.humanPoint.balancedScore);
  assert.ok(zeroBuf.balanced.serviceLevelPct >= zeroBuf.humanPoint.serviceLevelPct);
});

test('solver returns valid Balanced, Max-EBT, Low-Carbon policies and exact deltas', () => {
  const res = solvePareto({
    airChasePct: 14,
    safetyWeeks: 3.5,
    leadTimeDays: 38,
    markdownWeek: 7,
    demandVolatility: 24,
  });
  assert.ok(res.evaluatedCount >= 500);
  assert.ok(res.elapsedMs < 250, `unexpectedly slow sweep: ${res.elapsedMs}ms`);
  assert.ok(res.maxEbt.ebtEur >= res.balanced.ebtEur - 1e-6);
  assert.ok(res.lowCarbon.co2Tonnes <= res.balanced.co2Tonnes + 1e-6);
  assert.ok(res.paretoCarbon.length >= 2);
  assert.ok(res.paretoWc.length >= 4);
  assert.equal(res.deltasVsBalanced.ebtEur, res.human.kpis.ebtEur - res.balancedSim.kpis.ebtEur);
  assert.equal(res.deltasVsBalanced.co2Tonnes, Number((res.human.kpis.co2Tonnes - res.balancedSim.kpis.co2Tonnes).toFixed(1)));
  assert.ok(Number.isFinite(res.balanced.peakHubUtilPct));
  assert.ok(Number.isFinite(res.deltasVsBalanced.peakHubUtilPct));
});

test('optimizer exposes debiasing uplift when human applies un-debiased optimism bias', () => {
  const res = solvePareto({
    airChasePct: 10,
    safetyWeeks: 3.5,
    leadTimeDays: 36,
    markdownWeek: 7,
    demandVolatility: 20,
    salesBiasPct: 20,
    autoDebias: false,
  });
  assert.ok(res.evaluatedCount === 630);
  assert.ok(res.balanced.balancedScore >= res.humanPoint.balancedScore);
  assert.ok(res.balanced.peakWorkingCapitalEur < res.humanPoint.peakWorkingCapitalEur);
});
