/**
 * ChainCraft — Core S&OP Sandbox Simulation Physics Engine
 * Pure zero-dependency ESM module shared identically by browser UI and Node tests.
 */

import {
  DEMAND_REGIME_CATALOG,
  DEMAND_REGIME_IDS,
  POLICY_MATURITY_CATALOG,
  POLICY_MATURITY_IDS,
  computeEconomicServiceTarget,
  computeRegimeOrderJumpDemo,
  getRegimeCarryShare,
  runVn2PolicyReplay,
} from './inventory-science.mjs';
import {
  ADVANCED_LEVER_BOUNDS,
  SANDBOX_CUSTOMER_POLICIES,
  SANDBOX_CUSTOMER_POLICY_CATALOG,
  evaluateSandboxAdvanced,
  normalizeSandboxAdvanced,
} from './sandbox-advanced.mjs';

export {
  SANDBOX_CUSTOMER_POLICIES,
  SANDBOX_CUSTOMER_POLICY_CATALOG,
  DEMAND_REGIME_IDS,
  DEMAND_REGIME_CATALOG,
  POLICY_MATURITY_IDS,
  POLICY_MATURITY_CATALOG,
  computeEconomicServiceTarget,
  computeRegimeOrderJumpDemo,
};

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
  defaultHubCapUnits: 98_000,
  weeksPerMonth: 4.3333,
});

export const LEVER_BOUNDS = Object.freeze({
  airChasePct: { min: 0, max: 40, step: 1, default: 12 },
  safetyWeeks: { min: 1, max: 8, step: 0.5, default: 3.5 },
  leadTimeDays: { min: 25, max: 75, step: 1, default: 34 },
  markdownWeek: { min: 4, max: 10, step: 1, default: 7 },
  demandVolatility: { min: 10, max: 40, step: 1, default: 20 },
  salesBiasPct: { min: -15, max: 25, step: 1, default: 0 },
  tailCutPct: ADVANCED_LEVER_BOUNDS.tailCutPct,
  materialCapPct: ADVANCED_LEVER_BOUNDS.materialCapPct,
});

export const DEFAULT_LEVERS = Object.freeze({
  airChasePct: 12,
  safetyWeeks: 3.5,
  leadTimeDays: 34,
  markdownWeek: 7,
  demandVolatility: 20,
  salesBiasPct: 0,
  autoDebias: false,
  tailCutPct: 0,
  customerPolicy: 'fair_share',
  materialCapPct: 100,
  demandRegime: 'lost_sales',
  policyMaturity: 'default',
  censoredHistory: false,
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

/** Sanitize and bound user levers (incl. optional bias & advanced portfolio/CTS/material levers) */
export function normalizeLevers(input = {}) {
  return {
    airChasePct: clamp(input.airChasePct, LEVER_BOUNDS.airChasePct.min, LEVER_BOUNDS.airChasePct.max, DEFAULT_LEVERS.airChasePct),
    safetyWeeks: clamp(input.safetyWeeks, LEVER_BOUNDS.safetyWeeks.min, LEVER_BOUNDS.safetyWeeks.max, DEFAULT_LEVERS.safetyWeeks),
    leadTimeDays: clamp(input.leadTimeDays, LEVER_BOUNDS.leadTimeDays.min, LEVER_BOUNDS.leadTimeDays.max, DEFAULT_LEVERS.leadTimeDays),
    markdownWeek: Math.round(clamp(input.markdownWeek, LEVER_BOUNDS.markdownWeek.min, LEVER_BOUNDS.markdownWeek.max, DEFAULT_LEVERS.markdownWeek)),
    demandVolatility: clamp(input.demandVolatility, LEVER_BOUNDS.demandVolatility.min, LEVER_BOUNDS.demandVolatility.max, DEFAULT_LEVERS.demandVolatility),
    salesBiasPct: clamp(input.salesBiasPct, LEVER_BOUNDS.salesBiasPct.min, LEVER_BOUNDS.salesBiasPct.max, DEFAULT_LEVERS.salesBiasPct),
    autoDebias: Boolean(input.autoDebias),
    ...normalizeSandboxAdvanced(input),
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

function sampleNormal(rng) {
  const u1 = Math.max(1e-7, rng());
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng());
}

/** Deterministic 12-month forecast & realized demand series */
export function generateDemandSeries(seed = 2026, demandVolatility = 20, demandScale = 1.0) {
  const rng = createRng(seed);
  const std = (clamp(demandVolatility, 0, 80, 20) / 100) / 0.7979;
  const forecast = [];
  const actual = [];
  for (let m = 0; m < 12; m += 1) {
    const base = MODEL.baselineMonthlyDemand * SEASONALITY[m] * demandScale;
    const noise = clamp(sampleNormal(rng) * std, -0.55, 0.75, 0);
    forecast.push(Math.round(base));
    actual.push(Math.max(5_000, Math.round(base * (1 + noise))));
  }
  return { forecast, actual };
}

/** Distribute an order quantity into future arrival month buckets; returns same-month arrival (<30d) */
export function scheduleOceanOrder(pipeline, currentMonth, qty, leadTimeDays) {
  const lagMonths = Math.max(0.5, leadTimeDays / 30);
  const lo = Math.floor(lagMonths);
  const frac = lagMonths - lo;
  const immediate = lo === 0 ? qty * (1 - frac) : 0;
  if (lo > 0) pipeline[currentMonth + lo] = (pipeline[currentMonth + lo] || 0) + qty * (1 - frac);
  pipeline[currentMonth + lo + 1] = (pipeline[currentMonth + lo + 1] || 0) + qty * frac;
  return immediate;
}

/** Sum pipeline units not yet arrived strictly after month m */
export function sumPipelineUnits(pipeline, afterMonth) {
  let total = 0;
  for (let k = afterMonth + 1; k < pipeline.length; k += 1) total += pipeline[k] || 0;
  return total;
}

/** Transparent 0-100 Composite Balanced Score from KPIs */
export function computeBalancedScore({ ebtMarginPct, serviceLevelPct, peakWorkingCapitalEur, co2PerUnitKg }) {
  const marginScore = clamp((ebtMarginPct / 16) * 100, 0, 100, 0);
  const serviceScore = clamp(((serviceLevelPct - 78) / 22) * 100, 0, 100, 0);
  const wcScore = clamp(((4_200_000 - peakWorkingCapitalEur) / 2_900_000) * 100, 0, 100, 0);
  const carbonScore = clamp(((3.6 - co2PerUnitKg) / 3.2) * 100, 0, 100, 0);
  return 0.35 * marginScore + 0.25 * serviceScore + 0.20 * wcScore + 0.20 * carbonScore;
}

const SCRATCH_PIPE = new Float64Array(24);

function seedInitialPipeline(leadTimeDays, airShare, forecast, target) {
  target.fill(0);
  const lag = Math.max(0.5, leadTimeDays / 30);
  const fullMonths = Math.ceil(lag);
  const oceanShare = 1 - airShare;
  for (let idx = 0; idx < fullMonths; idx += 1) {
    const weight = idx < fullMonths - 1 ? 1 : (lag - Math.floor(lag) || 1);
    target[idx] += forecast[idx % 12] * oceanShare * weight;
  }
  return target;
}

/**
 * Full 12-month deterministic seasonal S&OP simulation.
 * Supports Sales bias, Auto-Debias, Hub utilization, and Advanced Portfolio/Material/Customer CTS levers.
 */
export function simulateSeason(leverInput = {}, options = {}) {
  const levers = normalizeLevers(leverInput);
  const demandScale = clamp(options.demandScale, 0.5, 1.8, 1.0);
  const adv = evaluateSandboxAdvanced(levers, MODEL.stockoutPenaltyEur, MODEL.baselineMonthlyDemand * demandScale);
  const seed = options.seed ?? 2026;
  const carbonPriceEur = clamp(options.carbonPriceEur, 0, 400, MODEL.carbonPriceEur);
  const oceanDistanceKm = clamp(options.oceanDistanceKm, 8_000, 35_000, MODEL.oceanBaseKm + Math.max(0, levers.leadTimeDays - 35) * 325);
  const airDistanceKm = clamp(options.airDistanceKm, 3_000, 20_000, MODEL.airBaseKm);
  const warehouseFactor = clamp(options.warehouseFactor, 0.5, 3.0, 1.0);
  const hubCapUnits = clamp(options.hubCapUnits, 40_000, 240_000, MODEL.defaultHubCapUnits);
  const effHubCap = hubCapUnits * adv.hubCapMult;

  const effectiveSalesBiasPct = levers.autoDebias ? levers.salesBiasPct * 0.22 : levers.salesBiasPct;
  const biasFactor = 1 + effectiveSalesBiasPct / 100;
  const ef = freightEmissionsPerUnit(oceanDistanceKm, airDistanceKm);
  const rawSeries = options.demandSeries || generateDemandSeries(seed, levers.demandVolatility, demandScale);
  const forecast = adv.isDefault
    ? rawSeries.forecast
    : rawSeries.forecast.map((f) => Math.max(5_000, Math.round(f * adv.demandRetentionMult)));
  const actual = adv.isDefault
    ? rawSeries.actual
    : rawSeries.actual.map((a, idx) => {
      const f0 = rawSeries.forecast[idx];
      return Math.max(5_000, Math.round((f0 + (a - f0) * adv.forecastNoiseDampMult) * adv.demandRetentionMult));
    });
  const planForecast = effectiveSalesBiasPct === 0 ? forecast : forecast.map((f) => Math.max(5_000, f * biasFactor));
  const carryShare = getRegimeCarryShare(levers.demandRegime);
  const policyMaturity = levers.policyMaturity;
  const censoredHistory = Boolean(levers.censoredHistory);
  const isDefaultScience = carryShare === 0 && policyMaturity === 'default' && !censoredHistory;
  const workForecast = censoredHistory ? [...planForecast] : planForecast;
  const avgMonthlyDemand = forecast.reduce((s, v) => s + v, 0) / 12;
  const baseMonthlyStd = avgMonthlyDemand * (levers.demandVolatility / 100) * 1.15;
  const leadMonths = Math.max(0.5, levers.leadTimeDays / 30);
  const riskMonths = leadMonths + 1;
  const rmseMonthly = Math.sqrt(baseMonthlyStd * baseMonthlyStd * 0.68 + Math.pow(avgMonthlyDemand * Math.abs(effectiveSalesBiasPct) / 100, 2));

  const includeMonthly = options.includeMonthly !== false;
  const airShare = levers.airChasePct / 100;
  const pipeline = seedInitialPipeline(levers.leadTimeDays, airShare, planForecast, includeMonthly ? new Float64Array(24) : SCRATCH_PIPE);
  const initialPipeline = sumPipelineUnits(pipeline, -1);
  const safetyFactor = levers.safetyWeeks / MODEL.weeksPerMonth;
  let onHand = planForecast[0] * Math.min(safetyFactor * 0.52 * adv.safetyBufferMult, 0.95);
  const initialOnHand = onHand;

  let cash = MODEL.initialCashEur;
  let prevWorkingCapital = (initialOnHand + initialPipeline) * MODEL.unitCostEur * adv.dsoWcMult;
  let totalDemand = 0, totalFullPriceSales = 0, totalMarkdownSales = 0, totalLiquidated = 0;
  let totalStockouts = 0, totalOrderedOcean = 0, totalOrderedAir = 0, totalRevenue = 0;
  let totalCogs = 0, totalFreight = 0, totalCarbonCost = 0, totalHolding = 0;
  let totalStockoutPenalty = 0, totalLiquidationLoss = 0, totalFixedOpex = 0, totalCo2Kg = 0;
  let peakWorkingCapitalEur = 0, peakHubUtilPct = 0;
  let backlog = 0, totalBackordered = 0, totalPeriodShortage = 0;
  let censoredMonths = 0, cumulativeLostSignalUnits = 0, sumAbsErrObs = 0, sumObsSales = 0;
  const monthly = includeMonthly ? [] : null;
  const unitPrice = MODEL.unitPriceEur + adv.portfolioAspDeltaEur + adv.unitMarginDeltaEur;

  for (let m = 0; m < 12; m += 1) {
    const startOnHand = onHand;
    const arrivalsOcean = pipeline[m] || 0;
    pipeline[m] = 0;

    const lookIdx = Math.min(11, Math.round(m + leadMonths));
    const curPlan = workForecast[m];
    const futurePipeline = sumPipelineUnits(pipeline, m);
    let baseOrder;
    if (policyMaturity === 'l1_static') {
      const zStatic = 0.35 + safetyFactor * 1.45;
      const safetyTarget = zStatic * baseMonthlyStd * Math.sqrt(leadMonths) * adv.safetyBufferMult;
      const expOnHand = Math.max(0, startOnHand + arrivalsOcean + futurePipeline - avgMonthlyDemand * leadMonths);
      const rawGap = Math.max(0, avgMonthlyDemand + safetyTarget + backlog - expOnHand) * adv.materialRespMult;
      baseOrder = Math.max(0, rawGap * 0.65 + avgMonthlyDemand * 0.35);
    } else if (policyMaturity === 'l2_error') {
      const kErr = 0.30 + safetyFactor * 1.15;
      const safetyTarget = kErr * rmseMonthly * Math.sqrt(riskMonths) * adv.safetyBufferMult;
      const expOnHand = Math.max(0, startOnHand + arrivalsOcean + futurePipeline - curPlan * leadMonths);
      const rawGap = Math.max(0, workForecast[lookIdx] + safetyTarget + backlog - expOnHand) * adv.materialRespMult;
      baseOrder = Math.max(0, rawGap * 0.62 + curPlan * 0.38);
    } else if (policyMaturity === 'l3_dynamic') {
      const fullH = Math.floor(riskMonths);
      const fracH = riskMonths - fullH;
      const drainTarget = MODEL.baselineMonthlyDemand * 0.28 * adv.demandRetentionMult;
      let projDemandSum = 0;
      for (let k = 0; k < fullH; k += 1) projDemandSum += m + k < 12 ? workForecast[m + k] : drainTarget;
      if (fracH > 0) projDemandSum += (m + fullH < 12 ? workForecast[m + fullH] : drainTarget) * fracH;
      const drainMult = m === 11 ? 0.20 : m === 10 ? 0.50 : 1.0;
      const fwdTarget = m + 1 < 12 ? workForecast[m + 1] : drainTarget;
      const safetyTarget = fwdTarget * Math.max(0.08, (safetyFactor - 0.18) * 0.55) * drainMult * adv.safetyBufferMult;
      const rawGap = Math.max(0, projDemandSum + safetyTarget + backlog - (startOnHand + arrivalsOcean + futurePipeline)) * adv.materialRespMult;
      baseOrder = Math.max(0, rawGap);
    } else {
      const targetDemand = workForecast[lookIdx];
      const safetyTarget = targetDemand * safetyFactor * 0.88 * adv.safetyBufferMult;
      const expectedOnHandAtEta = Math.max(0, startOnHand + arrivalsOcean + futurePipeline - curPlan * Math.max(1, leadMonths));
      const rawGap = Math.max(0, targetDemand + safetyTarget + backlog - expectedOnHandAtEta) * adv.materialRespMult;
      baseOrder = Math.max(0, rawGap * 0.58 + curPlan * 0.42);
    }

    let airOrder = Math.max(0, Math.min(baseOrder * airShare * 1.15, curPlan * airShare * 1.35));
    let oceanOrder = Math.max(0, baseOrder * (1 - airShare * 0.92));
    if (Number.isFinite(adv.monthlyMaterialCapUnits)) {
      const mCap = adv.monthlyMaterialCapUnits * (0.4 + 0.6 * SEASONALITY[m]);
      const sumOrd = airOrder + oceanOrder;
      if (sumOrd > mCap && sumOrd > 0) {
        const ratio = mCap / sumOrd;
        airOrder *= ratio;
        oceanOrder *= ratio;
      }
    }

    const fastOceanArrival = scheduleOceanOrder(pipeline, m, oceanOrder, levers.leadTimeDays);
    totalOrderedOcean += oceanOrder;
    totalOrderedAir += airOrder;

    const available = startOnHand + arrivalsOcean + fastOceanArrival + airOrder;
    const hubUtilPct = (available / effHubCap) * 100;
    if (hubUtilPct > peakHubUtilPct) peakHubUtilPct = hubUtilPct;

    const demand = actual[m];
    const effDemand = carryShare > 0 ? demand + backlog : demand;
    const fullPricePotential = Math.min(available, effDemand);
    const unmet = Math.max(0, effDemand - available);
    const nextBacklog = carryShare > 0 ? unmet * carryShare : 0;
    const stockout = carryShare > 0 ? unmet * (1 - carryShare) : unmet;
    if (carryShare > 0) {
      totalBackordered += nextBacklog;
      totalPeriodShortage += Math.min(demand, unmet);
    }
    const obsSales = Math.min(available, demand);
    sumAbsErrObs += Math.abs(curPlan - obsSales);
    sumObsSales += obsSales;
    if (censoredHistory && obsSales < demand) {
      censoredMonths += 1;
      cumulativeLostSignalUnits += demand - obsSales;
      const obsRatio = clamp(obsSales / Math.max(1, demand), 0.55, 1.0);
      const poisonMult = 0.58 + 0.42 * obsRatio;
      for (let k = m + 1; k < 12; k += 1) workForecast[k] = Math.max(5_000, workForecast[k] * poisonMult);
    }

    let fullPriceSales = fullPricePotential;
    let cannibalMarkdown = 0, clearanceUnits = 0, liquidated = 0;
    let endOnHand = available - fullPricePotential;

    if (m >= 9) {
      const earliness = (10 - levers.markdownWeek) / 6;
      if (m === 10) {
        const cannibal = Math.min(fullPriceSales, demand * earliness * 0.14);
        fullPriceSales -= cannibal;
        cannibalMarkdown = cannibal;
      }
      if (m === 11) {
        const normEndTarget = MODEL.baselineMonthlyDemand * 0.28 * adv.demandRetentionMult;
        const surplus = Math.max(0, endOnHand - normEndTarget);
        const clearanceShare = 0.24 + earliness * 0.68;
        clearanceUnits = surplus * clearanceShare;
        liquidated = surplus * (1 - clearanceShare);
        endOnHand -= surplus;
      }
    }

    const markdownSales = cannibalMarkdown + clearanceUnits;
    const unitsSoldAll = fullPriceSales + markdownSales;
    const shortageMixGain = !adv.isDefault && stockout > 0 && unitsSoldAll > 0
      ? Math.min(stockout, unitsSoldAll * 0.35) * adv.shortageMixBonusPerUnitEur
      : 0;
    const revenue = fullPriceSales * unitPrice + cannibalMarkdown * unitPrice * MODEL.markdownPriceFactor
      + clearanceUnits * MODEL.clearanceRecoveryEur + shortageMixGain;
    const cogs = unitsSoldAll * MODEL.unitCostEur;
    const freightCost = oceanOrder * MODEL.oceanFreightEur + airOrder * MODEL.airFreightEur;
    const monthCo2Kg = oceanOrder * ef.oceanKg + airOrder * ef.airKg;
    const carbonCost = (monthCo2Kg / 1000) * carbonPriceEur;

    const endPipeline = sumPipelineUnits(pipeline, m);
    const avgOnHand = (startOnHand + endOnHand) * 0.5;
    const workingCapital = (endOnHand + endPipeline) * MODEL.unitCostEur * adv.dsoWcMult;
    const overflowSurcharge = Math.max(0, available - effHubCap) * 0.85;
    const holdingCost = ((avgOnHand + endPipeline) * MODEL.unitCostEur * adv.dsoWcMult) * (MODEL.annualWacc / 12)
      + avgOnHand * MODEL.warehouseFeePerUnitMo * warehouseFactor + overflowSurcharge;
    const backorderFee = carryShare > 0 ? nextBacklog * 3.20 : 0;
    const stockoutPenalty = stockout * adv.stockoutPenaltyEur + backorderFee;
    const liquidationLoss = liquidated * (MODEL.unitCostEur - MODEL.liquidationSalvageEur);
    const fixedOpex = MODEL.fixedOpexMonthlyEur - adv.monthlyComplexitySavedEur + adv.monthlyMaterialRetainerEur;

    const monthEbt = revenue - cogs - freightCost - carbonCost - holdingCost - stockoutPenalty - liquidationLoss - fixedOpex;
    const wcDeltaEur = workingCapital - prevWorkingCapital;
    const freeCashFlowEur = monthEbt - wcDeltaEur;
    cash += freeCashFlowEur;
    prevWorkingCapital = workingCapital;
    onHand = endOnHand;
    backlog = nextBacklog;

    totalDemand += demand; totalFullPriceSales += fullPriceSales; totalMarkdownSales += markdownSales;
    totalLiquidated += liquidated; totalStockouts += stockout; totalRevenue += revenue; totalCogs += cogs;
    totalFreight += freightCost; totalCarbonCost += carbonCost; totalHolding += holdingCost;
    totalStockoutPenalty += stockoutPenalty; totalLiquidationLoss += liquidationLoss;
    totalFixedOpex += fixedOpex; totalCo2Kg += monthCo2Kg;
    if (workingCapital > peakWorkingCapitalEur) peakWorkingCapitalEur = workingCapital;

    if (monthly) {
      monthly.push({
        month: MONTHS[m], index: m, forecast: Math.round(forecast[m]), planForecast: Math.round(curPlan),
        demand: Math.round(demand), sales: Math.round(unitsSoldAll), fullPriceSales: Math.round(fullPriceSales),
        markdownSales: Math.round(markdownSales), liquidated: Math.round(liquidated), stockout: Math.round(stockout),
        backlog: Math.round(nextBacklog), backorderFeeEur: Math.round(backorderFee),
        oceanOrder: Math.round(oceanOrder), airOrder: Math.round(airOrder), arrivalsOcean: Math.round(arrivalsOcean),
        endOnHand: Math.round(endOnHand), endPipeline: Math.round(endPipeline),
        hubUtilPct: Number(hubUtilPct.toFixed(1)), workingCapitalEur: Math.round(workingCapital),
        wcDeltaEur: Math.round(wcDeltaEur), freeCashFlowEur: Math.round(freeCashFlowEur),
        ebtEur: Math.round(monthEbt), cashEur: Math.round(cash), co2Tonnes: Number((monthCo2Kg / 1000).toFixed(2)),
      });
    }
  }

  const endPipeline = sumPipelineUnits(pipeline, 11);
  const ebtEur = totalRevenue - totalCogs - totalFreight - totalCarbonCost
    - totalHolding - totalStockoutPenalty - totalLiquidationLoss - totalFixedOpex;
  const ebtMarginPct = totalRevenue > 0 ? (ebtEur / totalRevenue) * 100 : 0;
  const serviceShortage = isDefaultScience ? totalStockouts : (carryShare > 0 ? totalPeriodShortage : totalStockouts);
  const serviceLevelPct = totalDemand > 0 ? Math.min(100, ((totalDemand - serviceShortage) / totalDemand) * 100) : 100;
  const co2Tonnes = totalCo2Kg / 1000;
  const co2PerUnitKg = totalCo2Kg / Math.max(1, totalOrderedOcean + totalOrderedAir);
  const balancedScore = computeBalancedScore({ ebtMarginPct, serviceLevelPct, peakWorkingCapitalEur, co2PerUnitKg });
  const inflow = initialOnHand + initialPipeline + totalOrderedOcean + totalOrderedAir;
  const outflow = totalFullPriceSales + totalMarkdownSales + totalLiquidated + onHand + endPipeline;
  const apparentAccuracyPct = sumObsSales > 0 ? Number(clamp(100 - (sumAbsErrObs / sumObsSales) * 100, 0, 100).toFixed(1)) : 100;
  const economicTarget = computeEconomicServiceTarget({
    demandRegime: levers.demandRegime,
    leadTimeDays: levers.leadTimeDays,
    unitAspEur: unitPrice,
    unitCogsEur: MODEL.unitCostEur,
    annualWacc: MODEL.annualWacc,
    holdingFeePerUnitMo: MODEL.warehouseFeePerUnitMo * warehouseFactor,
    stockoutPenaltyEur: adv.stockoutPenaltyEur,
  });

  return {
    levers, seed, carbonPriceEur, oceanDistanceKm, airDistanceKm, hubCapUnits: Math.round(effHubCap),
    kpis: {
      revenueEur: Math.round(totalRevenue), cogsEur: Math.round(totalCogs), freightEur: Math.round(totalFreight),
      carbonCostEur: Math.round(totalCarbonCost), holdingEur: Math.round(totalHolding),
      stockoutPenaltyEur: Math.round(totalStockoutPenalty), liquidationLossEur: Math.round(totalLiquidationLoss),
      fixedOpexEur: Math.round(totalFixedOpex), ebtEur: Math.round(ebtEur),
      ebtMarginPct: Number(ebtMarginPct.toFixed(2)), peakWorkingCapitalEur: Math.round(peakWorkingCapitalEur),
      serviceLevelPct: Number(serviceLevelPct.toFixed(2)), co2Tonnes: Number(co2Tonnes.toFixed(1)),
      co2PerUnitKg: Number(co2PerUnitKg.toFixed(2)), balancedScore: Number(balancedScore.toFixed(1)),
      peakHubUtilPct: Number(peakHubUtilPct.toFixed(1)),
      effectiveSalesBiasPct: Number(effectiveSalesBiasPct.toFixed(1)),
      totalDemandUnits: Math.round(totalDemand), totalStockoutUnits: Math.round(totalStockouts),
      totalLiquidatedUnits: Math.round(totalLiquidated), activeSkuCount: adv.activeSkuCount,
      demandRegime: levers.demandRegime, policyMaturity, censoredHistory,
      endBacklogUnits: Math.round(backlog), totalBackorderedUnits: Math.round(totalBackordered),
      censoredMonths, cumulativeLostSignalUnits: Math.round(cumulativeLostSignalUnits),
      apparentAccuracyPct, economicTarget,
    },
    monthly,
    conservation: { inflow, outflow, residual: Math.abs(inflow - outflow) },
  };
}

/** Fast 21-point VN2 Policy Maturity replay (L1/L2/L3 across safetyWeeks 1..7) */
export function runVn2Replay(leverInput = {}, options = {}) {
  return runVn2PolicyReplay({ levers: normalizeLevers(leverInput), options, simulateFn: simulateSeason });
}

export const simulateYear = simulateSeason;
