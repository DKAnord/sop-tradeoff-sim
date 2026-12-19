/**
 * ChainCraft — Deterministic OR Pareto Optimizer
 * Sweeps 630 feasible (airChasePct, safetyWeeks, markdownWeek) policies at the
 * active lead time, volatility, and hub cap (with debiased demand baseline) to
 * surface Balanced, Max-EBT, Low-Carbon policies and exact 2D Pareto frontiers.
 */

import { simulateSeason, generateDemandSeries, normalizeLevers } from './model.mjs';

export const AIR_GRID = Object.freeze([0, 3, 6, 10, 14, 18, 24, 30, 40]);
export const SAFETY_GRID = Object.freeze([1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6.5, 8]);
export const MARKDOWN_GRID = Object.freeze([4, 5, 6, 7, 8, 9, 10]);

/** Extract the 2D Pareto frontier minimizing `xKey` and maximizing `yKey`. */
export function extractParetoFrontier(points, xKey, yKey) {
  const sorted = [...points].sort((a, b) => (a[xKey] - b[xKey]) || (b[yKey] - a[yKey]));
  const frontier = [];
  let bestY = -Infinity;
  for (const pt of sorted) {
    if (pt[yKey] > bestY + 1e-9) {
      frontier.push(pt);
      bestY = pt[yKey];
    }
  }
  return frontier;
}

function summarizePoint(sim) {
  return {
    airChasePct: sim.levers.airChasePct,
    safetyWeeks: sim.levers.safetyWeeks,
    markdownWeek: sim.levers.markdownWeek,
    tailCutPct: sim.levers.tailCutPct,
    customerPolicy: sim.levers.customerPolicy,
    materialCapPct: sim.levers.materialCapPct,
    ebtEur: sim.kpis.ebtEur,
    ebtMarginPct: sim.kpis.ebtMarginPct,
    peakWorkingCapitalEur: sim.kpis.peakWorkingCapitalEur,
    serviceLevelPct: sim.kpis.serviceLevelPct,
    co2Tonnes: sim.kpis.co2Tonnes,
    co2PerUnitKg: sim.kpis.co2PerUnitKg,
    peakHubUtilPct: sim.kpis.peakHubUtilPct,
    balancedScore: sim.kpis.balancedScore,
  };
}

/** Compute human vs target deltas */
export function computeDeltas(humanKpis, optKpis) {
  return {
    ebtEur: Math.round(humanKpis.ebtEur - optKpis.ebtEur),
    ebtMarginPct: Number((humanKpis.ebtMarginPct - optKpis.ebtMarginPct).toFixed(2)),
    peakWorkingCapitalEur: Math.round(humanKpis.peakWorkingCapitalEur - optKpis.peakWorkingCapitalEur),
    serviceLevelPct: Number((humanKpis.serviceLevelPct - optKpis.serviceLevelPct).toFixed(2)),
    co2Tonnes: Number((humanKpis.co2Tonnes - optKpis.co2Tonnes).toFixed(1)),
    co2PerUnitKg: Number((humanKpis.co2PerUnitKg - optKpis.co2PerUnitKg).toFixed(2)),
    peakHubUtilPct: Number(((humanKpis.peakHubUtilPct ?? 0) - (optKpis.peakHubUtilPct ?? 0)).toFixed(1)),
    balancedScore: Number((humanKpis.balancedScore - optKpis.balancedScore).toFixed(1)),
  };
}

function sampleCloud(allPoints, frontierSet, maxSamples = 200) {
  const dominated = allPoints.filter((p) => !frontierSet.has(p));
  if (dominated.length <= maxSamples) return dominated;
  const stride = Math.ceil(dominated.length / maxSamples);
  const picked = [];
  for (let i = 0; i < dominated.length; i += stride) picked.push(dominated[i]);
  return picked;
}

/**
 * Run deterministic 630-policy grid optimization for current exogenous parameters.
 * Shares one generated demandSeries across all candidates for fair comparison.
 */
export function solvePareto(humanLeversInput = {}, options = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const humanLevers = normalizeLevers(humanLeversInput);
  const seed = options.seed ?? 2026;
  const simOpts = {
    seed,
    carbonPriceEur: options.carbonPriceEur,
    oceanDistanceKm: options.oceanDistanceKm,
    airDistanceKm: options.airDistanceKm,
    demandScale: options.demandScale,
    warehouseFactor: options.warehouseFactor,
    hubCapUnits: options.hubCapUnits,
    includeMonthly: false,
    demandSeries: generateDemandSeries(seed, humanLevers.demandVolatility, options.demandScale ?? 1.0),
  };

  const humanSim = simulateSeason(humanLevers, { ...simOpts, includeMonthly: true });
  const allPoints = [];

  let balanced = null;
  let maxEbt = null;
  let lowCarbonQualified = null;
  let lowCarbonFallback = null;

  // OR Optimizer sweeps debiased plans to expose bias drag cleanly against human inputs
  const botBias = humanLevers.salesBiasPct;

  for (let i = 0; i < AIR_GRID.length; i += 1) {
    const airChasePct = AIR_GRID[i];
    for (let j = 0; j < SAFETY_GRID.length; j += 1) {
      const safetyWeeks = SAFETY_GRID[j];
      for (let k = 0; k < MARKDOWN_GRID.length; k += 1) {
        const markdownWeek = MARKDOWN_GRID[k];
        const sim = simulateSeason(
          {
            airChasePct,
            safetyWeeks,
            leadTimeDays: humanLevers.leadTimeDays,
            markdownWeek,
            demandVolatility: humanLevers.demandVolatility,
            salesBiasPct: botBias,
            autoDebias: true,
            tailCutPct: humanLevers.tailCutPct,
            customerPolicy: humanLevers.customerPolicy,
            materialCapPct: humanLevers.materialCapPct,
          },
          simOpts
        );
        const pt = summarizePoint(sim);
        allPoints.push(pt);

        if (!balanced || pt.balancedScore > balanced.balancedScore) balanced = pt;
        if (!maxEbt || pt.ebtEur > maxEbt.ebtEur) maxEbt = pt;
        if (!lowCarbonFallback || pt.co2Tonnes < lowCarbonFallback.co2Tonnes ||
            (pt.co2Tonnes === lowCarbonFallback.co2Tonnes && pt.ebtEur > lowCarbonFallback.ebtEur)) {
          lowCarbonFallback = pt;
        }
        if (pt.serviceLevelPct >= 92) {
          if (!lowCarbonQualified || pt.co2Tonnes < lowCarbonQualified.co2Tonnes ||
              (pt.co2Tonnes === lowCarbonQualified.co2Tonnes && pt.ebtEur > lowCarbonQualified.ebtEur)) {
            lowCarbonQualified = pt;
          }
        }
      }
    }
  }

  const lowCarbon = lowCarbonQualified || lowCarbonFallback;
  const paretoCarbon = extractParetoFrontier(allPoints, 'co2Tonnes', 'ebtEur');
  const paretoWc = extractParetoFrontier(allPoints, 'peakWorkingCapitalEur', 'ebtEur');
  const carbonSet = new Set(paretoCarbon);
  const wcSet = new Set(paretoWc);

  const balancedSim = simulateSeason(
    {
      ...humanLevers,
      airChasePct: balanced.airChasePct,
      safetyWeeks: balanced.safetyWeeks,
      markdownWeek: balanced.markdownWeek,
      autoDebias: true,
    },
    { ...simOpts, includeMonthly: true }
  );

  const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;

  return {
    evaluatedCount: allPoints.length,
    elapsedMs: Number(elapsedMs.toFixed(2)),
    human: humanSim,
    humanPoint: summarizePoint(humanSim),
    balanced,
    balancedSim,
    maxEbt,
    lowCarbon,
    deltasVsBalanced: computeDeltas(humanSim.kpis, balancedSim.kpis),
    paretoCarbon,
    cloudCarbon: sampleCloud(allPoints, carbonSet, 200),
    paretoWc,
    cloudWc: sampleCloud(allPoints, wcSet, 200),
  };
}
