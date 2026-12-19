/**
 * ChainCraft S&OP Trade-Off Lab — Core Simulation Physics Engine
 * Pure zero-dependency ESM module shared identically by browser UI and Node tests.
 */

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Sum is exactly 12.00 so annual baseline demand stays 600,000 units (€24M @ €40/unit)
export const SEASONALITY = [0.72, 0.70, 0.85, 0.92, 0.98, 1.05, 0.95, 1.08, 1.15, 1.18, 1.32, 1.10];

export const MODEL = Object.freeze({
  annualRevenueEur: 24_000_000,
  unitPriceEur: 40.0,
  unitCostEur: 18.0,
  unitMassKg: 1.6,
  oceanFreightEur: 0.85,
  airFreightEur: 5.50,
  oceanEfKgPerTkm: 0.015,
  oceanBaseKm: 18_500,
  airEfKgPerTkm: 0.60,
  airBaseKm: 9_500,
  carbonPriceEur: 85.0,
  annualWacc: 0.18,
  warehouseFeePerUnitMo: 0.18,
  stockoutPenaltyEur: 6.50,
  fixedOpexMonthlyEur: 740_000,
  markdownPriceFactor: 0.72,
  clearanceRecoveryEur: 16.50,
  liquidationSalvageEur: 8.50,
  initialCashEur: 2_800_000,
  baselineMonthlyDemand: 50_000,
  weeksPerMonth: 4.3333,
});

export const LEVER_BOUNDS = Object.freeze({
  airChasePct: { min: 0, max: 40, step: 1, default: 12 },
  safetyWeeks: { min: 1, max: 8, step: 0.5, default: 3.5 },
  leadTimeDays: { min: 25, max: 75, step: 1, default: 34 },
  markdownWeek: { min: 4, max: 10, step: 1, default: 7 },
  demandVolatility: { min: 10, max: 40, step: 1, default: 20 },
});

export const DEFAULT_LEVERS = Object.freeze({
  airChasePct: 12,
  safetyWeeks: 3.5,
  leadTimeDays: 34,
  markdownWeek: 7,
  demandVolatility: 20,
});

/** Deterministic Mulberry32 PRNG */
export function createRng(seed = 2026) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Clamp a numeric value cleanly with finite fallback */
export function clamp(val, min, max, fallback = min) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** Sanitize and bound user levers */
export function normalizeLevers(input = {}) {
  return {
    airChasePct: clamp(input.airChasePct, LEVER_BOUNDS.airChasePct.min, LEVER_BOUNDS.airChasePct.max, DEFAULT_LEVERS.airChasePct),
    safetyWeeks: clamp(input.safetyWeeks, LEVER_BOUNDS.safetyWeeks.min, LEVER_BOUNDS.safetyWeeks.max, DEFAULT_LEVERS.safetyWeeks),
    leadTimeDays: clamp(input.leadTimeDays, LEVER_BOUNDS.leadTimeDays.min, LEVER_BOUNDS.leadTimeDays.max, DEFAULT_LEVERS.leadTimeDays),
    markdownWeek: Math.round(clamp(input.markdownWeek, LEVER_BOUNDS.markdownWeek.min, LEVER_BOUNDS.markdownWeek.max, DEFAULT_LEVERS.markdownWeek)),
    demandVolatility: clamp(input.demandVolatility, LEVER_BOUNDS.demandVolatility.min, LEVER_BOUNDS.demandVolatility.max, DEFAULT_LEVERS.demandVolatility),
  };
}

/** Unit CO₂e (kg) for ocean and air given distance overrides */
export function freightEmissionsPerUnit(oceanDistanceKm = MODEL.oceanBaseKm, airDistanceKm = MODEL.airBaseKm) {
  const tonnesPerUnit = MODEL.unitMassKg / 1000;
  return {
    oceanKg: MODEL.oceanEfKgPerTkm * oceanDistanceKm * tonnesPerUnit,
    airKg: MODEL.airEfKgPerTkm * airDistanceKm * tonnesPerUnit,
  };
}

/** Standard normal draw via Box-Muller using seeded PRNG */
function sampleNormal(rng) {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Generates deterministic 12-month forecast & realized demand series.
 * Forecast reflects clean seasonality; realized demand adds seeded MAPE noise.
 */
export function generateDemandSeries(seed = 2026, demandVolatility = 20, demandScale = 1.0) {
  const rng = createRng(seed);
  const sigma = clamp(demandVolatility, 0, 80, 20) / 100;
  // Convert MAPE (~0.7979 * sigma) to normal std dev
  const std = sigma / 0.7979;
  const forecast = [];
  const actual = [];
  for (let m = 0; m < 12; m += 1) {
    const base = MODEL.baselineMonthlyDemand * SEASONALITY[m] * demandScale;
    const noise = clamp(sampleNormal(rng) * std, -0.55, 0.75, 0);
    // Keep slight correlation across neighboring peak months for realistic bullwhip
    forecast.push(Math.round(base));
    actual.push(Math.max(5_000, Math.round(base * (1 + noise))));
  }
  return { forecast, actual };
}

/** Distribute an order quantity into future arrival month buckets; returns any same-month arrival (<30d lead time) */
export function scheduleOceanOrder(pipeline, currentMonth, qty, leadTimeDays) {
  const lagMonths = Math.max(0.5, leadTimeDays / 30);
  const lo = Math.floor(lagMonths);
  const hi = lo + 1;
  const frac = lagMonths - lo;
  const immediate = lo === 0 ? qty * (1 - frac) : 0;
  if (lo > 0) {
    pipeline[currentMonth + lo] = (pipeline[currentMonth + lo] || 0) + qty * (1 - frac);
  }
  pipeline[currentMonth + hi] = (pipeline[currentMonth + hi] || 0) + qty * frac;
  return immediate;
}

/** Sum pipeline units not yet arrived strictly after month m */
export function sumPipelineUnits(pipeline, afterMonth) {
  let total = 0;
  for (let k = afterMonth + 1; k < pipeline.length; k += 1) {
    total += pipeline[k] || 0;
  }
  return total;
}

/** Compute transparent 0-100 Composite Balanced Score from KPIs */
export function computeBalancedScore({ ebtMarginPct, serviceLevelPct, peakWorkingCapitalEur, co2PerUnitKg }) {
  const marginScore = clamp(((ebtMarginPct - 0) / 16) * 100, 0, 100, 0);
  const serviceScore = clamp(((serviceLevelPct - 78) / 22) * 100, 0, 100, 0);
  const wcScore = clamp(((4_200_000 - peakWorkingCapitalEur) / 2_900_000) * 100, 0, 100, 0);
  const carbonScore = clamp(((3.6 - co2PerUnitKg) / 3.2) * 100, 0, 100, 0);
  return 0.35 * marginScore + 0.25 * serviceScore + 0.20 * wcScore + 0.20 * carbonScore;
}

const SCRATCH_PIPE = new Float64Array(24);

/** Pre-seed steady-state ocean pipeline buckets matching leadTimeDays and forecast */
function seedInitialPipeline(leadTimeDays, airShare, forecast, target) {
  target.fill(0);
  const lag = Math.max(0.5, leadTimeDays / 30);
  const fullMonths = Math.ceil(lag);
  const oceanShare = 1 - airShare;
  for (let idx = 0; idx < fullMonths; idx += 1) {
    const f = forecast[idx % 12] * oceanShare;
    const weight = idx < fullMonths - 1 ? 1 : (lag - Math.floor(lag) || 1);
    target[idx] += f * weight;
  }
  return target;
}

/**
 * Runs a full 12-month deterministic seasonal S&OP simulation.
 * Guarantees exact unit inventory conservation across initial + ordered vs sold + ending.
 */
export function simulateSeason(leverInput = {}, options = {}) {
  const levers = normalizeLevers(leverInput);
  const seed = options.seed ?? 2026;
  const carbonPriceEur = clamp(options.carbonPriceEur, 0, 400, MODEL.carbonPriceEur);
  const oceanDistanceKm = clamp(options.oceanDistanceKm, 8_000, 35_000,
    MODEL.oceanBaseKm + Math.max(0, levers.leadTimeDays - 35) * 325);
  const airDistanceKm = clamp(options.airDistanceKm, 3_000, 20_000, MODEL.airBaseKm);
  const demandScale = clamp(options.demandScale, 0.5, 1.8, 1.0);
  const warehouseFactor = clamp(options.warehouseFactor, 0.5, 3.0, 1.0);

  const ef = freightEmissionsPerUnit(oceanDistanceKm, airDistanceKm);
  const series = options.demandSeries || generateDemandSeries(seed, levers.demandVolatility, demandScale);
  const forecast = series.forecast;
  const actual = series.actual;

  const includeMonthly = options.includeMonthly !== false;
  const airShare = levers.airChasePct / 100;
  const pipelineBuf = includeMonthly ? new Float64Array(24) : SCRATCH_PIPE;
  const pipeline = seedInitialPipeline(levers.leadTimeDays, airShare, forecast, pipelineBuf);
  const initialPipeline = sumPipelineUnits(pipeline, -1);

  const safetyFactor = levers.safetyWeeks / MODEL.weeksPerMonth;
  let onHand = forecast[0] * Math.min(safetyFactor * 0.52, 0.95);
  const initialOnHand = onHand;

  let cash = MODEL.initialCashEur;
  let totalDemand = 0;
  let totalFullPriceSales = 0;
  let totalMarkdownSales = 0;
  let totalLiquidated = 0;
  let totalStockouts = 0;
  let totalOrderedOcean = 0;
  let totalOrderedAir = 0;
  let totalRevenue = 0;
  let totalCogs = 0;
  let totalFreight = 0;
  let totalCarbonCost = 0;
  let totalHolding = 0;
  let totalStockoutPenalty = 0;
  let totalLiquidationLoss = 0;
  let totalFixedOpex = 0;
  let totalCo2Kg = 0;
  let peakWorkingCapitalEur = 0;

  const monthly = includeMonthly ? [] : null;

  for (let m = 0; m < 12; m += 1) {
    const startOnHand = onHand;
    const arrivalsOcean = pipeline[m] || 0;
    pipeline[m] = 0;

    // Forecast upcoming period around ocean arrival ETA to avoid blind bullwhip
    const lookIdx = Math.min(11, Math.round(m + levers.leadTimeDays / 30));
    const targetDemand = forecast[lookIdx];
    const safetyTarget = targetDemand * safetyFactor * 0.88;
    const futurePipeline = sumPipelineUnits(pipeline, m);

    // Order-up-to replenishment position targeting safetyWeeks cover at ETA
    const expectedOnHandAtEta = Math.max(0, startOnHand + arrivalsOcean + futurePipeline - forecast[m] * Math.max(1, levers.leadTimeDays / 30));
    const rawGap = Math.max(0, targetDemand + safetyTarget - expectedOnHandAtEta);
    // Partial smoothing (0.58) mirrors realistic monthly S&OP consensus damping
    const baseOrder = Math.max(0, rawGap * 0.58 + forecast[m] * 0.42);

    // Air chase arrives same month and bridges immediate peak forecast deviations
    const airOrder = Math.max(0, Math.min(baseOrder * airShare * 1.15, forecast[m] * airShare * 1.35));
    const oceanOrder = Math.max(0, baseOrder * (1 - airShare * 0.92));

    const fastOceanArrival = scheduleOceanOrder(pipeline, m, oceanOrder, levers.leadTimeDays);
    totalOrderedOcean += oceanOrder;
    totalOrderedAir += airOrder;

    // Air (and sub-30d fast ocean fraction) arrives same month
    const available = startOnHand + arrivalsOcean + fastOceanArrival + airOrder;
    const demand = actual[m];
    const fullPricePotential = Math.min(available, demand);
    const stockout = Math.max(0, demand - available);

    // Q4 markdown trade-off: early markdown trims surplus loss but cannibalizes peak price
    let fullPriceSales = fullPricePotential;
    let cannibalMarkdown = 0;
    let clearanceUnits = 0;
    let liquidated = 0;
    let endOnHand = available - fullPricePotential;

    if (m >= 9) {
      const earliness = (10 - levers.markdownWeek) / 6; // 1.0 at wk4, 0.0 at wk10
      if (m === 10) {
        const cannibal = Math.min(fullPriceSales, demand * earliness * 0.14);
        fullPriceSales -= cannibal;
        cannibalMarkdown = cannibal;
      }
      if (m === 11) {
        const normEndTarget = MODEL.baselineMonthlyDemand * 0.28;
        const surplus = Math.max(0, endOnHand - normEndTarget);
        const clearanceShare = 0.24 + earliness * 0.68;
        clearanceUnits = surplus * clearanceShare;
        liquidated = surplus * (1 - clearanceShare);
        endOnHand -= surplus;
      }
    }

    const markdownSales = cannibalMarkdown + clearanceUnits;
    const unitsSoldAll = fullPriceSales + markdownSales;
    const revenue =
      fullPriceSales * MODEL.unitPriceEur +
      cannibalMarkdown * MODEL.unitPriceEur * MODEL.markdownPriceFactor +
      clearanceUnits * MODEL.clearanceRecoveryEur;
    const cogs = unitsSoldAll * MODEL.unitCostEur;
    const freightCost = oceanOrder * MODEL.oceanFreightEur + airOrder * MODEL.airFreightEur;
    const monthCo2Kg = oceanOrder * ef.oceanKg + airOrder * ef.airKg;
    const carbonCost = (monthCo2Kg / 1000) * carbonPriceEur;

    const endPipeline = sumPipelineUnits(pipeline, m);
    const avgOnHand = (startOnHand + endOnHand) * 0.5;
    const onHandValue = endOnHand * MODEL.unitCostEur;
    const pipelineValue = endPipeline * MODEL.unitCostEur;
    const workingCapital = onHandValue + pipelineValue;

    const holdingCost =
      (avgOnHand * MODEL.unitCostEur + pipelineValue) * (MODEL.annualWacc / 12) +
      avgOnHand * MODEL.warehouseFeePerUnitMo * warehouseFactor;
    const stockoutPenalty = stockout * MODEL.stockoutPenaltyEur;
    const liquidationLoss = liquidated * (MODEL.unitCostEur - MODEL.liquidationSalvageEur);
    const fixedOpex = MODEL.fixedOpexMonthlyEur;

    const monthEbt = revenue - cogs - freightCost - carbonCost - holdingCost - stockoutPenalty - liquidationLoss - fixedOpex;
    cash += monthEbt;

    onHand = endOnHand;
    totalDemand += demand;
    totalFullPriceSales += fullPriceSales;
    totalMarkdownSales += markdownSales;
    totalLiquidated += liquidated;
    totalStockouts += stockout;
    totalRevenue += revenue;
    totalCogs += cogs;
    totalFreight += freightCost;
    totalCarbonCost += carbonCost;
    totalHolding += holdingCost;
    totalStockoutPenalty += stockoutPenalty;
    totalLiquidationLoss += liquidationLoss;
    totalFixedOpex += fixedOpex;
    totalCo2Kg += monthCo2Kg;
    if (workingCapital > peakWorkingCapitalEur) peakWorkingCapitalEur = workingCapital;

    if (monthly) {
      monthly.push({
        month: MONTHS[m],
        index: m,
        forecast: Math.round(forecast[m]),
        demand: Math.round(demand),
        sales: Math.round(fullPriceSales + markdownSales),
        fullPriceSales: Math.round(fullPriceSales),
        markdownSales: Math.round(markdownSales),
        liquidated: Math.round(liquidated),
        stockout: Math.round(stockout),
        oceanOrder: Math.round(oceanOrder),
        airOrder: Math.round(airOrder),
        arrivalsOcean: Math.round(arrivalsOcean),
        endOnHand: Math.round(endOnHand),
        endPipeline: Math.round(endPipeline),
        workingCapitalEur: Math.round(workingCapital),
        ebtEur: Math.round(monthEbt),
        cashEur: Math.round(cash),
        co2Tonnes: Number((monthCo2Kg / 1000).toFixed(2)),
      });
    }
  }

  const endPipeline = sumPipelineUnits(pipeline, 11);
  const ebtEur =
    totalRevenue - totalCogs - totalFreight - totalCarbonCost -
    totalHolding - totalStockoutPenalty - totalLiquidationLoss - totalFixedOpex;
  const ebtMarginPct = totalRevenue > 0 ? (ebtEur / totalRevenue) * 100 : 0;
  const serviceLevelPct = totalDemand > 0 ? Math.min(100, ((totalDemand - totalStockouts) / totalDemand) * 100) : 100;
  const co2Tonnes = totalCo2Kg / 1000;
  const totalMoved = Math.max(1, totalOrderedOcean + totalOrderedAir);
  const co2PerUnitKg = totalCo2Kg / totalMoved;
  const balancedScore = computeBalancedScore({
    ebtMarginPct,
    serviceLevelPct,
    peakWorkingCapitalEur,
    co2PerUnitKg,
  });

  // Inventory balance ledger for strict conservation assertions in tests
  const conservation = {
    inflow: initialOnHand + initialPipeline + totalOrderedOcean + totalOrderedAir,
    outflow: totalFullPriceSales + totalMarkdownSales + totalLiquidated + onHand + endPipeline,
    residual: Math.abs(
      (initialOnHand + initialPipeline + totalOrderedOcean + totalOrderedAir) -
      (totalFullPriceSales + totalMarkdownSales + totalLiquidated + onHand + endPipeline)
    ),
  };

  return {
    levers,
    seed,
    carbonPriceEur,
    oceanDistanceKm,
    airDistanceKm,
    kpis: {
      revenueEur: Math.round(totalRevenue),
      cogsEur: Math.round(totalCogs),
      freightEur: Math.round(totalFreight),
      carbonCostEur: Math.round(totalCarbonCost),
      holdingEur: Math.round(totalHolding),
      stockoutPenaltyEur: Math.round(totalStockoutPenalty),
      liquidationLossEur: Math.round(totalLiquidationLoss),
      fixedOpexEur: Math.round(totalFixedOpex),
      ebtEur: Math.round(ebtEur),
      ebtMarginPct: Number(ebtMarginPct.toFixed(2)),
      peakWorkingCapitalEur: Math.round(peakWorkingCapitalEur),
      serviceLevelPct: Number(serviceLevelPct.toFixed(2)),
      co2Tonnes: Number(co2Tonnes.toFixed(1)),
      co2PerUnitKg: Number(co2PerUnitKg.toFixed(2)),
      balancedScore: Number(balancedScore.toFixed(1)),
      totalDemandUnits: Math.round(totalDemand),
      totalStockoutUnits: Math.round(totalStockouts),
      totalLiquidatedUnits: Math.round(totalLiquidated),
    },
    monthly,
    conservation,
  };
}
