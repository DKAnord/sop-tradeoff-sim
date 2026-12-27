/**
 * ChainCraft — Simultaneous Multi-Constraint & Shadow-Price Engine
 * Evaluates 5 coupled physical, labor, treasury, and green-corridor constraints
 * using analytical piecewise-linear dual shadow-price curves (€/unit), wave
 * overtime, and surge shortfalls (not a multi-constraint simplex LP solver).
 */

import { DEFAULT_HUBS, FACTORY_OVERTIME_CAP, FACTORY_REGULAR_CAP } from './catalog.mjs';
import { getDomainLogisticsProfile, getDomainPack } from './domain-packs.mjs';
import { computeFashionCubeMetrics, computeFashionWorkloadMix } from './fashion-physics.mjs';
import { clamp, round } from './rng.mjs';

export const CONSTRAINT_IDS = Object.freeze([
  'tier2_material',
  'factory_hours',
  'dc_pallets',
  'dc_pick_labor',
  'working_cap_carbon',
]);

const BASE_TIER2_MATERIAL_CAP = 57_000;
const UNITS_PER_LINE_HR = 12;
const UNITS_PER_PALLET = 18;
const BASE_PICK_LABOR_CAP_HRS = 4_800;
const TOUCHES_PER_LABOR_HR = 11.5;

const SHADOW_PROFILES = Object.freeze({
  tier2_material: Object.freeze({ base: 0.85, slope: 0.42, surgeSlope: 0.62, tailSlope: 0.85, cap: 48.00 }),
  factory_hours: Object.freeze({ base: 0.75, slope: 0.38, surgeSlope: 0.56, tailSlope: 0.78, cap: 45.00 }),
  dc_pallets: Object.freeze({ base: 0.65, slope: 0.35, surgeSlope: 0.50, tailSlope: 0.70, cap: 42.00 }),
  dc_pick_labor: Object.freeze({ base: 0.70, slope: 0.36, surgeSlope: 0.52, tailSlope: 0.72, cap: 44.00 }),
  working_cap_carbon: Object.freeze({ base: 0.55, slope: 0.32, surgeSlope: 0.45, tailSlope: 0.65, cap: 40.00 }),
});

function numOr(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function computeShadowPriceEur(utilPct, profile) {
  if (utilPct < 90) return 0;
  const approach = Math.min(utilPct, 100) - 90;
  const breachNear = Math.min(Math.max(0, utilPct - 100), 25);
  const breachTail = Math.max(0, utilPct - 125);
  const raw = profile.base
    + approach * profile.slope
    + breachNear * profile.surgeSlope
    + breachTail * (profile.tailSlope ?? 0.18);
  return round(clamp(raw, 0, profile.cap), 2);
}

function buildConstraintRow({ id, label, shortLabel, unit, load, cap, driverNote, reliefHint }) {
  const safeLoad = Math.max(0, numOr(load, 0));
  const safeCap = Math.max(1, numOr(cap, 1));
  const utilPct = round((safeLoad / safeCap) * 100, 1);
  const roundedLoad = Math.round(safeLoad);
  const roundedCap = Math.round(safeCap);
  const status = utilPct >= 100 ? 'red' : utilPct >= 90 ? 'amber' : 'ok';
  const isBinding = utilPct >= 100;
  const shadowPriceEur = computeShadowPriceEur(utilPct, SHADOW_PROFILES[id]);

  return {
    id,
    label,
    shortLabel,
    unit,
    load: roundedLoad,
    cap: roundedCap,
    utilPct,
    slack: Math.max(0, Math.round(safeCap - safeLoad)),
    shortfall: Math.max(0, Math.round(safeLoad - safeCap)),
    status,
    isBinding,
    shadowPriceEur,
    driverNote,
    reliefHint,
  };
}

/**
 * Evaluate 5 simultaneous physical, labor & financial constraints and dual shadow prices.
 */
export function evaluateMultiConstraints({
  supplyFlow,
  portfolioMeta = null,
  customerD2cShare = 0.34,
  waveBatchMult = 1.0,
  workingCapitalEur = 1_550_000,
  wcCapEur = 2_350_000,
  co2Tonnes = 45,
  carbonBudgetTonnes = null,
  airEmissionScale = null,
  shock = null,
  domainId = 'consumer_goods',
  monthIdx = 0,
  demandByFamily = null,
} = {}) {
  const isFashion = domainId === 'fashion_house';
  const logProf = getDomainLogisticsProfile(domainId);
  const cubeMetrics = isFashion ? computeFashionCubeMetrics(monthIdx) : null;
  const workloadMix = isFashion ? computeFashionWorkloadMix(demandByFamily) : null;
  const effUnitsPerPallet = isFashion ? cubeMetrics.pcsPerPallet : UNITS_PER_PALLET;

  const sf = supplyFlow && typeof supplyFlow === 'object' ? supplyFlow : {};
  const rawOrder = Math.max(1_000, numOr(sf.rawOrder ?? sf.plannedOrderUnits, 44_000));
  const effectiveDemand = Math.max(1_000, numOr(sf.effectiveDemand ?? sf.demand, 42_000));

  const shockFactoryMult = clamp(numOr(shock?.factoryCapMult, 1.0), 0.60, 1.30);
  const shockHubMult = clamp(numOr(shock?.hubCapMult, 1.0), 0.60, 1.30);
  const shockMatMult = clamp(
    numOr(shock?.materialCapMult ?? shock?.tier2CapMult ?? shock?.factoryCapMult, 1.0),
    0.55,
    1.30,
  );

  const factoryCapRelief = clamp(numOr(portfolioMeta?.factoryCapReliefMult, 1.0), 0.85, 1.20);
  const palletCapRelief = clamp(numOr(portfolioMeta?.palletCapReliefMult, 1.0), 0.85, 1.25);
  const appliedFactoryRelief = clamp(numOr(sf.appliedFactoryCapReliefMult, 1.0), 0.85, 1.20);
  const appliedPalletRelief = clamp(numOr(sf.appliedPalletCapReliefMult, 1.0), 0.85, 1.25);
  const extraFactoryRelief = factoryCapRelief / appliedFactoryRelief;
  const extraPalletRelief = palletCapRelief / appliedPalletRelief;

  // 1. Tier-2 Specialty Material Quota
  const domainScale = (getDomainPack(domainId).annualBaseUnits || 600_000) / 600_000;
  const tier2Mult = clamp(numOr(portfolioMeta?.tier2MaterialMult, 1.0), 0.55, 1.45);
  const tier2Load = rawOrder * tier2Mult;
  const tier2Cap = Math.max(20_000, BASE_TIER2_MATERIAL_CAP * domainScale * shockMatMult);
  const tier2Row = buildConstraintRow({
    id: 'tier2_material',
    label: 'Tier-2 Specialty Material Quota',
    shortLabel: 'Tier-2 Material',
    unit: 'u eq',
    load: tier2Load,
    cap: tier2Cap,
    driverNote: tier2Mult > 1.02
      ? `Full capsule launch lifts specialty fabric & trim draw (${tier2Mult.toFixed(2)}× intensity).`
      : tier2Mult < 0.98
        ? `Phased/deferred NPI gate conserves upstream specialty material (${tier2Mult.toFixed(2)}× intensity).`
        : 'Baseline upstream mill fabric and trim reservation against replenishment order.',
    reliefHint: 'Phased/Defer NPI Gate (Stage 1) or Long-Tail SKU Cut',
  });

  // 2. Factory Line Hours (Net of Changeovers)
  const factoryLoadUnits = Math.max(1_000, numOr(sf.factoryLoad, rawOrder * 0.92));
  const rawEffFactoryCap = numOr(sf.effFactoryCap, 0);
  const factoryCapUnits = rawEffFactoryCap > 0
    ? rawEffFactoryCap * extraFactoryRelief
    : (sf.overtimeFlex ? FACTORY_OVERTIME_CAP : FACTORY_REGULAR_CAP) * shockFactoryMult * factoryCapRelief;
  const factoryLoadHrs = factoryLoadUnits / UNITS_PER_LINE_HR;
  const factoryCapHrs = Math.max(500, factoryCapUnits / UNITS_PER_LINE_HR);
  const factoryRow = buildConstraintRow({
    id: 'factory_hours',
    label: 'Factory Line Hours (Net of Changeovers)',
    shortLabel: 'Factory Lines',
    unit: 'hrs',
    load: factoryLoadHrs,
    cap: factoryCapHrs,
    driverNote: sf.overtimeFlex
      ? 'Weekend overtime shifts active (+24% line-hour ceiling net of style changeovers).'
      : factoryCapRelief > 1.02
        ? 'SKU tail pruning reduced line setups, unlocking extra productive sewing hours.'
        : 'Regular shift assembly hours net of style changeover setup downtime.',
    reliefHint: 'Long-Tail SKU Cut (fewer changeovers) or Approve Overtime',
  });

  // 3. Regional DC Pallet Slots (North + Central)
  const northCapUnits = numOr(sf.northCap, 0) > 0
    ? Number(sf.northCap) * extraPalletRelief
    : DEFAULT_HUBS[0].capUnits * shockHubMult * palletCapRelief;
  const centralCapUnits = numOr(sf.centralCap, 0) > 0
    ? Number(sf.centralCap) * extraPalletRelief
    : DEFAULT_HUBS[1].capUnits * shockHubMult * palletCapRelief;
  const basePalletsCap = Math.max(isFashion ? 60 : 500, (northCapUnits + centralCapUnits) / logProf.designUnitsPerPallet);
  const hasHubLoads = Number.isFinite(Number(sf.northLoad)) && Number.isFinite(Number(sf.centralLoad))
    && (Number(sf.northLoad) + Number(sf.centralLoad)) > 0;
  const combinedHubUnits = hasHubLoads
    ? Math.max(0, Number(sf.northLoad)) + Math.max(0, Number(sf.centralLoad))
    : rawOrder * 0.92;
  const palletsLoad = combinedHubUnits / effUnitsPerPallet;
  const combinedPalletUtilPct = (palletsLoad / Math.max(1, basePalletsCap)) * 100;
  const threePlBuffer = sf.overflow3pl
    ? Math.max(basePalletsCap * 0.18, (Math.max(0, numOr(sf.absorbed3plUnits, 0)) / effUnitsPerPallet) * 1.15)
    : 0;
  const palletsCap = basePalletsCap + threePlBuffer;
  const rawPeakHubPct = numOr(sf.peakHubUtilPct, combinedPalletUtilPct);
  const adjPeakHubPct = rawPeakHubPct / extraPalletRelief;
  const effPalletsLoad = isFashion && !sf.overflow3pl && adjPeakHubPct >= 115
    ? Math.max(palletsLoad, palletsCap * (adjPeakHubPct / 100) * 0.92)
    : palletsLoad;
  const palletsDriverNote = isFashion
    ? (sf.overflow3pl
      ? `Temporary 3PL overflow pallet lease buffering rack slots (${cubeMetrics.cubeLabel}).`
      : `Cube-adjusted rack density (${round(combinedPalletUtilPct, 1)}%; peak hub ${round(rawPeakHubPct, 1)}%) — ${cubeMetrics.cubeLabel} (AW 360 pcs/plt · 15 ctns×24 pcs vs SS 640 pcs/plt · 20 ctns×32 pcs).`)
    : (sf.overflow3pl
      ? 'Temporary 3PL overflow pallet lease buffering combined regional DC rack slots.'
      : `Combined regional rack density (${round(combinedPalletUtilPct, 1)}%; peak hub ${round(rawPeakHubPct, 1)}%) across North & Central DCs.`);
  const palletsRow = buildConstraintRow({
    id: 'dc_pallets',
    label: isFashion ? 'Regional Hub Pallet Slots (Automated + Manual)' : 'Regional DC Pallet Slots (North + Central)',
    shortLabel: 'DC Pallet Slots',
    unit: 'pallets',
    load: effPalletsLoad,
    cap: palletsCap,
    driverNote: palletsDriverNote,
    reliefHint: 'Pull-Forward Peak, SKU Tail Cut, or 3PL Overflow (Stage 4)',
  });

  // 4. DC Pick-Pack Wave Labor
  const d2cShare = clamp(numOr(customerD2cShare, 0.34), 0, 1);
  const pickLaborMult = clamp(numOr(portfolioMeta?.pickLaborMult, 1.0), 0.55, 1.50);
  const cleanWaveMult = clamp(numOr(waveBatchMult, 1.0), 0.85, 1.15);
  const workloadTouchMult = isFashion ? workloadMix.pickTouchMult : 1.0;
  const pickLoadHrs = (effectiveDemand * (0.55 + 1.35 * d2cShare) * pickLaborMult * cleanWaveMult * workloadTouchMult) / TOUCHES_PER_LABOR_HR;
  const pickCapHrs = Math.max(1_200, BASE_PICK_LABOR_CAP_HRS * (1 - Math.max(0, 1 - shockHubMult) * 0.35));
  const pickDriverNote = isFashion
    ? `${workloadMix.summaryLabel} (${workloadMix.pickTouchMult.toFixed(2)}× touch: NOOS order-line intensity vs Assortment wave bulk) · D2C ${Math.round(d2cShare * 100)}% (${pickLaborMult.toFixed(2)}× pack mode).`
    : `Single-piece D2C eaches (${Math.round(d2cShare * 100)}% wave mix) burn 3.0× touches vs pre-pack cases (${pickLaborMult.toFixed(2)}× pack mode).`;
  const pickRow = buildConstraintRow({
    id: 'dc_pick_labor',
    label: 'DC Pick-Pack Wave Labor',
    shortLabel: 'Pick-Pack Labor',
    unit: 'hrs',
    load: pickLoadHrs,
    cap: pickCapHrs,
    driverNote: pickDriverNote,
    reliefHint: 'Strict Pre-Pack (Stage 1), Wholesale SLA Shield / LP Wave Batching (Stage 5), or Ration Ops',
  });

  // 5. Working Capital & Green Corridor Covenant
  const effWcEur = Math.max(0, numOr(workingCapitalEur, 1_550_000));
  const effWcCapEur = Math.max(100_000, numOr(wcCapEur, 2_350_000));
  const effCo2 = Math.max(0, numOr(co2Tonnes, 45));
  const effCarbonCap = Math.max(5, numOr(carbonBudgetTonnes, logProf.carbonCorridorCapTonnes));
  const effAirScale = clamp(numOr(airEmissionScale ?? sf.airEmissionScale, 1.0), 0.5, 1.5);
  const safActive = effAirScale < 0.9;
  const wcPct = (effWcEur / effWcCapEur) * 100;
  const co2Pct = (effCo2 / effCarbonCap) * 100;
  const covenantLoad = Math.max(wcPct, co2Pct);
  const covenantDualBreach = wcPct >= 100 && co2Pct >= 100;
  const covenantRow = {
    ...buildConstraintRow({
      id: 'working_cap_carbon',
      label: 'Working Capital & Green Corridor Covenant',
      shortLabel: 'WC & Carbon Cap',
      unit: 'idx %',
      load: covenantLoad,
      cap: 100,
      driverNote: covenantDualBreach
        ? `Dual breach: WC at ${round(wcPct, 1)}% (€${(effWcCapEur / 1_000_000).toFixed(2)}M cap) & CO₂e at ${round(co2Pct, 1)}% (${Math.round(effCarbonCap)} t cap).`
        : wcPct >= co2Pct
          ? `Working capital at ${round(wcPct, 1)}% of €${(effWcCapEur / 1_000_000).toFixed(2)}M ceiling (CO₂e ${round(co2Pct, 1)}%).`
          : `Scope-3 freight CO₂e at ${round(co2Pct, 1)}% of ${Math.round(effCarbonCap)} t corridor cap (${safActive ? 'SAF active, ' : ''}WC ${round(wcPct, 1)}%).`,
      reliefHint: wcPct >= co2Pct
        ? 'SKU Tail Cut, D2C 3-Day DSO Mix, or Trim Pipeline Stock'
        : (safActive
          ? 'Lower Air-Chase % or Shift Volume to Ocean/Nearshore (SAF Active)'
          : 'Lower Air-Chase %, Contract SAF, or Shift to Ocean/Nearshore'),
    }),
    wcUtilPct: round(wcPct, 1),
    co2UtilPct: round(co2Pct, 1),
  };

  const constraints = [tier2Row, factoryRow, palletsRow, pickRow, covenantRow];
  const bindingConstraints = constraints
    .filter((c) => c.isBinding)
    .sort((a, b) => b.utilPct - a.utilPct || b.shadowPriceEur - a.shadowPriceEur);
  const stressed = constraints
    .filter((c) => c.status !== 'ok')
    .sort((a, b) => b.utilPct - a.utilPct || b.shadowPriceEur - a.shadowPriceEur);
  const topBottleneck = bindingConstraints[0] || stressed[0] || null;

  const matBreach = tier2Row.utilPct > 105;
  const pickBreach = pickRow.utilPct > 105;
  const covBreach = covenantRow.utilPct > 135;
  let extraCapShortfallUnits = 0;
  if (matBreach || pickBreach || covBreach) {
    const matShort = matBreach ? Math.max(0, tier2Load - tier2Cap * 1.05) * 0.45 : 0;
    const pickUnitsPerHr = TOUCHES_PER_LABOR_HR / Math.max(0.5, 0.55 + 1.35 * d2cShare);
    const pickShort = pickBreach ? Math.max(0, pickLoadHrs - pickCapHrs * 1.05) * pickUnitsPerHr : 0;
    const covShort = covBreach ? Math.min(effectiveDemand * 0.08, (covenantRow.utilPct - 135) * 28) : 0;
    const maxFunShortfall = Math.max(1_500, Math.min(9_500, Math.round(effectiveDemand * 0.16)));
    extraCapShortfallUnits = clamp(Math.max(1, Math.round(matShort + pickShort + covShort)), 1, maxFunShortfall);
  }

  let pickOvertimeCostEur = 0;
  if (pickRow.utilPct > 95) {
    const otHrs = Math.max(0, pickLoadHrs - pickCapHrs * 0.95);
    const surgeHrs = Math.max(0, pickLoadHrs - pickCapHrs);
    pickOvertimeCostEur = clamp(Math.max(1, Math.round(otHrs * 26 + surgeHrs * 10)), 1, 55_000);
  }

  return {
    constraints,
    bindingConstraints,
    bindingCount: bindingConstraints.length,
    topBottleneck,
    extraCapShortfallUnits,
    pickOvertimeCostEur,
    cubeMetrics,
    workloadMix,
  };
}
