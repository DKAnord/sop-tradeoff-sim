/**
 * ChainCraft — Multi-Brand Fashion House Warehouse, Weather & Margin Physics
 * Clean-room model of Automated Hub wave-speed bottlenecks (AW), Manual Overflow Site
 * non-mover racking bottlenecks (SS), 4.0× proactive vs 6.0× reactive handling costs,
 * weather-delayed demand shifts, late-arrival cliffs, and face-vs-all-in margin leakage.
 */

import {
  FASHION_FAMILIES, FASHION_PRESOLD_DWELL_WEEKS, FASHION_PRESOLD_MONTH_MULTS,
  computeMarkdownUnitLossEur, getDomainCoverPolicy, getDomainWeightedCogs,
} from './domain-packs.mjs';
import { clamp, createRng, round } from './rng.mjs';

export const AUTO_UNIT_COST_EUR = 0.55;
export const MANUAL_PROACTIVE_MULT = 4.0;
export const MANUAL_REACTIVE_MULT = 1.5;
export const MANUAL_PROACTIVE_UNIT_EUR = 2.20;
export const MANUAL_REACTIVE_UNIT_EUR = 3.30;
export const PROACTIVE_INCR_EUR = 1.65;
export const REACTIVE_INCR_EUR = 2.75;
export const MANUAL_RENT_PER_UNIT_MO = 0.34;
export const MANUAL_OVERFLOW_SURCHARGE_EUR = 0.35;
export const AUTO_RENT_PER_UNIT_MO = 0.10;
export const PROACTIVE_CLEARANCE_COGS_MULT = 0.3514;
export const FORCED_LIQ_COGS_MULT = 0.86;
export const SHORT_NOTICE_RAMP_SURCHARGE_EUR = 0.55;
export const WHOLESALE_REALIZATION_HAIRCUT_PCT = 0.045;

const NONMOVER_AVG_COGS_EUR = getDomainWeightedCogs('fashion_house');
const MANUAL_STORAGE_CAP = 28_000;

/**
 * Operational NOOS vs Assortment vs Express workload mix weighted by demandByFamily
 * (or default FASHION_FAMILIES shares when omitted).
 */
export function computeFashionWorkloadMix(demandByFamily = null) {
  const raw = {};
  let total = 0;
  if (demandByFamily && typeof demandByFamily === 'object') {
    for (const fam of FASHION_FAMILIES) {
      const entry = Array.isArray(demandByFamily)
        ? demandByFamily.find((f) => f && f.id === fam.id)
        : null;
      const val = entry
        ? Number(entry.demand ?? entry.units ?? entry.actual ?? entry.share ?? 0)
        : Number(demandByFamily[fam.id] ?? 0);
      const clean = Number.isFinite(val) && val > 0 ? val : 0;
      raw[fam.id] = clean;
      total += clean;
    }
  }
  const useDefaults = total <= 0;
  const shareMap = {};
  let pickTouchMult = 0;
  let waveConcMult = 0;
  for (const fam of FASHION_FAMILIES) {
    const w = useDefaults ? fam.share : raw[fam.id] / total;
    shareMap[fam.archetype] = w;
    pickTouchMult += w * (fam.pickTouchMult ?? 1.0);
    waveConcMult += w * (fam.waveConcentration ?? 1.0);
  }
  const noosShare = round(shareMap.noos ?? 0.42, 3);
  const assortmentShare = round(shareMap.assortment ?? 0.35, 3);
  const expressShare = round(shareMap.express ?? 0.23, 3);
  const summaryLabel = `${Math.round(noosShare * 100)}% NOOS · ${Math.round(assortmentShare * 100)}% Assortment · ${Math.round(expressShare * 100)}% Express`;
  return {
    noosShare,
    assortmentShare,
    expressShare,
    pickTouchMult: round(pickTouchMult, 3),
    waveConcMult: round(waveConcMult, 3),
    summaryLabel,
  };
}

/**
 * Splits Multi-Brand Fashion demand & inventory between Pre-Sold Forward Orderbook
 * (cross-docked wholesale drops at ~1.2w dwell) and Sold-from-Stock (NOOS replenishment,
 * B2B at-once reorders, D2C & Retail served from uncommitted warehouse inventory).
 */
export function computeFashionOrderbookSplit({
  monthIdx = 0,
  totalDemandUnits = 50_000,
  onHandUnits = null,
  nonMoverUnits = 0,
  demandByFamily = null,
} = {}) {
  const m = ((Math.trunc(Number(monthIdx) || 0) % 12) + 12) % 12;
  const cleanDemand = Math.max(0, Number(totalDemandUnits) || 0);
  let famTotal = 0;
  const famUnits = {};
  if (demandByFamily && typeof demandByFamily === 'object') {
    for (const fam of FASHION_FAMILIES) {
      const entry = Array.isArray(demandByFamily) ? demandByFamily.find((x) => x && x.id === fam.id) : null;
      const v = entry ? Number(entry.demand ?? entry.units ?? entry.actual ?? 0) : Number(demandByFamily[fam.id] ?? 0);
      const clean = Number.isFinite(v) && v > 0 ? v : 0;
      famUnits[fam.id] = clean;
      famTotal += clean;
    }
  }
  let basePreSoldShare = 0;
  for (const fam of FASHION_FAMILIES) {
    const w = famTotal > 0 ? famUnits[fam.id] / famTotal : fam.share;
    basePreSoldShare += w * (fam.preSoldBaseShare ?? 0.32);
  }
  const monthMult = FASHION_PRESOLD_MONTH_MULTS[m] ?? 1.0;
  const preSoldShare = round(clamp(basePreSoldShare * monthMult, 0.08, 0.55), 3);
  const soldFromStockShare = round(1 - preSoldShare, 3);
  const preSoldDemandUnits = Math.round(cleanDemand * preSoldShare);
  const soldFromStockDemandUnits = Math.max(0, Math.round(cleanDemand) - preSoldDemandUnits);
  const hasOh = onHandUnits !== null && onHandUnits !== undefined && Number.isFinite(Number(onHandUnits));
  const cleanOh = hasOh ? Math.max(0, Number(onHandUnits)) : 0;
  const cleanNm = Math.min(cleanOh, Math.max(0, Number(nonMoverUnits) || 0));
  const preSoldStagingUnits = hasOh
    ? Math.min(Math.max(0, Math.round(cleanOh - cleanNm)), Math.round((preSoldDemandUnits / 4.33) * FASHION_PRESOLD_DWELL_WEEKS))
    : Math.round((preSoldDemandUnits / 4.33) * FASHION_PRESOLD_DWELL_WEEKS);
  const uncommittedStockUnits = hasOh ? Math.max(0, Math.round(cleanOh - preSoldStagingUnits)) : 0;
  const weeklyTotal = Math.max(1, cleanDemand / 4.33);
  const weeklyStockBacked = Math.max(1, soldFromStockDemandUnits / 4.33);
  const blendedWosWeeks = hasOh ? round(cleanOh / weeklyTotal, 1) : 0;
  const soldFromStockWosWeeks = hasOh ? round(uncommittedStockUnits / weeklyStockBacked, 1) : 0;
  return {
    preSoldShare,
    soldFromStockShare,
    preSoldDwellWeeks: FASHION_PRESOLD_DWELL_WEEKS,
    preSoldDemandUnits,
    soldFromStockDemandUnits,
    preSoldStagingUnits,
    uncommittedStockUnits,
    blendedWosWeeks,
    soldFromStockWosWeeks,
    summaryLabel: `${Math.round(preSoldShare * 100)}% Pre-Sold (${FASHION_PRESOLD_DWELL_WEEKS}w flow) · ${Math.round(soldFromStockShare * 100)}% From-Stock`,
  };
}

/**
 * Seasonal AW/SS garment carton & pallet cube with trailing stock mix across transitions.
 */
export function computeFashionCubeMetrics(monthIdx = 0, trailingAwShare = null) {
  const m = ((Math.trunc(Number(monthIdx) || 0) % 12) + 12) % 12;
  const seasonTag = m <= 5 ? 'AW' : 'SS';
  const hasExplicit = trailingAwShare !== null && trailingAwShare !== undefined && Number.isFinite(Number(trailingAwShare));
  const awShare = hasExplicit
    ? clamp(Number(trailingAwShare), 0, 1)
    : m === 0
      ? 0.35
      : m <= 5
        ? 1.0
        : m === 6
          ? 0.65
          : m === 7
            ? 0.30
            : 0.0;
  const inboundPcsPerCarton = seasonTag === 'AW' ? 24 : 32;
  const outboundPcsPerCarton = seasonTag === 'AW' ? 19 : 26;
  const ctnsPerPallet = round(15 * awShare + 20 * (1 - awShare), 1);
  const pcsPerPallet = Math.round(360 * awShare + 640 * (1 - awShare));
  const cubeLabel = awShare > 0 && awShare < 1
    ? `${seasonTag} (${Math.round(awShare * 100)}% AW cube) · ${pcsPerPallet} pcs/plt (${ctnsPerPallet} ctns · ${inboundPcsPerCarton}→${outboundPcsPerCarton} pcs/ctn)`
    : `${seasonTag} · ${pcsPerPallet} pcs/plt (${ctnsPerPallet} ctns · ${inboundPcsPerCarton}→${outboundPcsPerCarton} pcs/ctn)`;
  return { seasonTag, inboundPcsPerCarton, outboundPcsPerCarton, ctnsPerPallet, pcsPerPallet, cubeLabel };
}

/**
 * Single source of truth for Fashion Automated Hub monthly wave capacity.
 * Smoothed across Aug/Feb cube transitions so pallet mix blends match wave cap.
 */
export function getFashionAutoWaveCap(monthIdx, hubCapMult = 1) {
  const m = ((Math.trunc(Number(monthIdx) || 0) % 12) + 12) % 12;
  const baseCap = m === 0 ? 52_000 : m <= 5 ? 46_000 : m === 6 ? 56_000 : m === 7 ? 64_000 : 68_000;
  const hm = clamp(Number(hubCapMult) || 1, 0.5, 1.3);
  return Math.round(baseCap * hm);
}

/**
 * Computes seasonal step-out carryover aging when stepping out of AW (Jan, m=5)
 * or SS (Jul, m=11) with un-cleared seasonal stock above the healthy continuity base.
 */
export function computeFashionStepOutAging({
  isSeasonalGate = false,
  endOnHand = 0,
  survivingNonMovers = 0,
  healthyCarryUnits = getDomainCoverPolicy('fashion_house').healthyCarryUnits,
  agingShare = 0.50,
} = {}) {
  if (!isSeasonalGate) return 0;
  const activeRemaining = Math.max(0, Math.round(Number(endOnHand) || 0) - Math.max(0, Math.round(Number(survivingNonMovers) || 0)));
  const excessActive = Math.max(0, activeRemaining - Math.max(0, Math.round(Number(healthyCarryUnits) || 0)));
  return Math.round(excessActive * clamp(Number(agingShare) || 0, 0, 1));
}

/**
 * Reconciles end-of-month non-mover units after proactive clearance, forced seasonal
 * liquidation, seasonal step-out carryover aging, new inflow, and physical on-hand cap.
 */
export function reconcileFashionNonMovers({
  nonMoverStart = 0,
  proactiveClearedUnits = 0,
  tailExitClearedUnits = 0,
  forcedLiquidatedUnits = 0,
  forcedLiqNonMoverShare = 1.0,
  newNonMoverInflowUnits = 0,
  stepOutAgedUnits = 0,
  endOnHand = Infinity,
} = {}) {
  let nm = Math.max(0, Math.round(Number(nonMoverStart) || 0));
  nm = Math.max(0, nm - Math.max(0, Math.round(Number(proactiveClearedUnits) || 0)));
  nm = Math.max(0, nm - Math.max(0, Math.round(Number(tailExitClearedUnits) || 0)));
  const liqShare = clamp(Number(forcedLiqNonMoverShare ?? 1.0), 0, 1);
  const liqFromNm = Math.round(Math.max(0, Number(forcedLiquidatedUnits) || 0) * liqShare);
  nm = Math.max(0, nm - liqFromNm);
  nm = Math.max(0, nm + Math.round(Number(newNonMoverInflowUnits) || 0) + Math.max(0, Math.round(Number(stepOutAgedUnits) || 0)));
  if (Number.isFinite(endOnHand)) {
    nm = Math.max(0, Math.min(Math.floor(endOnHand), nm));
  }
  return nm;
}

/**
 * Computes incremental Manual Overflow Site monthly storage rent & overflow surcharge.
 */
export function computeNonMoverStorageFee(nonMoverEndUnits = 0) {
  const nm = Math.max(0, Number(nonMoverEndUnits) || 0);
  const manualBaseRentEur = Math.round(nm * round(MANUAL_RENT_PER_UNIT_MO - AUTO_RENT_PER_UNIT_MO, 4));
  const manualOverflowSurchargeEur = Math.round(
    Math.max(0, nm - MANUAL_STORAGE_CAP) * MANUAL_OVERFLOW_SURCHARGE_EUR,
  );
  return {
    manualBaseRentEur,
    manualOverflowSurchargeEur,
    nonMoverStorageFeeEur: manualBaseRentEur + manualOverflowSurchargeEur,
  };
}

/**
 * Volume-scaled proactive non-mover clearance economics unified on computeMarkdownUnitLossEur:
 * 0% hold, 1-15% controlled outlet (-60%), 16-30% bulk outlet (-70%), 31-50% fire sale (-85%).
 */
export function getClearanceEconomics(skuClearancePct = 0) {
  const pct = clamp(Number(skuClearancePct) || 0, 0, 50);
  let discountOffListPct = 60;
  let tierLabel = 'Hold';
  if (pct > 0 && pct <= 15) {
    discountOffListPct = 60;
    tierLabel = 'Controlled Outlet (-60%)';
  } else if (pct > 15 && pct <= 30) {
    const t = (pct - 15) / 15;
    discountOffListPct = Math.round(60 + t * 10);
    tierLabel = 'Bulk Outlet (-70%)';
  } else if (pct > 30) {
    const t = (pct - 30) / 20;
    discountOffListPct = Math.round(70 + t * 15);
    tierLabel = 'Fire Sale (-85%)';
  }
  const unitLossEur = computeMarkdownUnitLossEur(discountOffListPct, true);
  const cogsMult = round(unitLossEur / NONMOVER_AVG_COGS_EUR, 4);
  return { cogsMult, unitLossEur, discountOffListPct, tierLabel };
}

const WEATHER_REGIMES = Object.freeze({
  mild_normal: Object.freeze({
    regimeId: 'mild_normal',
    regimeLabel: 'Balanced European Weather',
    delayedMonths: Object.freeze([]),
    baseMults: Object.freeze([0.99, 1.00, 1.01, 1.02, 1.00, 0.99, 0.99, 1.00, 1.01, 1.01, 0.99, 0.99]),
    summary: 'Seasonal transitions track historical averages with minimal AW/SS weather displacement.',
  }),
  warm_autumn_delay: Object.freeze({
    regimeId: 'warm_autumn_delay',
    regimeLabel: 'Warm Autumn Delay',
    delayedMonths: Object.freeze([0, 1]),
    baseMults: Object.freeze([0.88, 0.86, 1.12, 1.16, 1.04, 0.98, 0.97, 1.00, 1.02, 1.01, 0.99, 0.97]),
    summary: 'Warm Aug–Sep weather defers early outerwear demand into Oct–Nov peak waves.',
  }),
  cold_spring_shift: Object.freeze({
    regimeId: 'cold_spring_shift',
    regimeLabel: 'Late Cold Spring Shift',
    delayedMonths: Object.freeze([7, 8]),
    baseMults: Object.freeze([1.00, 1.01, 1.02, 1.01, 1.02, 1.04, 0.99, 0.87, 0.89, 1.11, 1.10, 0.96]),
    summary: 'Prolonged spring chill pushes Mar–Apr lightwear sell-through into May–Jun.',
  }),
  early_winter_snap: Object.freeze({
    regimeId: 'early_winter_snap',
    regimeLabel: 'Early Winter Snap',
    delayedMonths: Object.freeze([4, 5]),
    baseMults: Object.freeze([0.98, 1.10, 1.14, 1.12, 0.92, 0.88, 0.96, 1.01, 1.02, 1.00, 0.95, 0.92]),
    summary: 'Early cold front pulls AW outerwear forward into Sep–Nov, leaving thinner Dec–Jan traffic.',
  }),
});

function hashKey(str, seed) {
  let h = 2166136261;
  const key = `${str}:${seed}`;
  for (let i = 0; i < key.length; i += 1) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return (h ^ Math.trunc(Number(seed) || 0)) >>> 0;
}

/**
 * Deterministic 12-month weather demand multiplier profile (Aug–Jul).
 * `fashion_weather_delay` always selects `warm_autumn_delay`.
 */
export function computeWeatherProfile(seed = 2027, scenarioId = 'fashion_balanced') {
  const rng = createRng(hashKey(String(scenarioId || 'fashion_balanced'), seed));
  let regimeId;
  if (scenarioId === 'fashion_weather_delay') {
    regimeId = 'warm_autumn_delay';
  } else {
    const roll = rng();
    if (roll < 0.34) regimeId = 'warm_autumn_delay';
    else if (roll < 0.62) regimeId = 'cold_spring_shift';
    else if (roll < 0.80) regimeId = 'early_winter_snap';
    else regimeId = 'mild_normal';
  }

  const regime = WEATHER_REGIMES[regimeId];
  const monthlyDemandMults = Object.freeze(
    regime.baseMults.map((base) => round(clamp(base + (rng() - 0.5) * 0.04, 0.84, 1.18), 3)),
  );

  return Object.freeze({
    regimeId: regime.regimeId,
    regimeLabel: regime.regimeLabel,
    monthlyDemandMults,
    delayedMonths: regime.delayedMonths,
    summary: regime.summary,
  });
}

/**
 * Evaluates monthly Automated Hub wave speed vs Manual Overflow Site non-mover storage physics.
 */
export function evaluateFashionFlow({
  monthIdx = 0,
  totalDemandUnits = 50_000,
  onHandUnits = undefined,
  wholesaleShare = null,
  proactiveOffloadPct = 0,
  skuClearancePct = 0,
  tailCutPct = 0,
  nonMoverStartUnits = 11_500,
  effLeadDays = 36,
  shock = null,
  weatherProfile = null,
  priorProactiveOffloadPct = null,
  shockOffloadBoostPct = 0,
  availableClearanceCap = null,
  demandByFamily = null,
  trailingAwShare = null,
  hubShiftPct = 0,
  equalizeHubs = false,
  overflow3pl = false,
  absorbed3plUnits = 0,
} = {}) {
  const m = clamp(Math.trunc(Number(monthIdx) || 0), 0, 11);
  const seasonTag = m <= 5 ? 'AW' : 'SS';
  const isClearanceMonth = m === 5 || m === 11;
  const workloadMix = computeFashionWorkloadMix(demandByFamily);
  const cubeMetrics = computeFashionCubeMetrics(m, trailingAwShare);
  const orderbookSplit = computeFashionOrderbookSplit({
    monthIdx: m, totalDemandUnits, onHandUnits: onHandUnits ?? null, nonMoverUnits: nonMoverStartUnits, demandByFamily,
  });

  const hasOnHand = onHandUnits !== undefined && onHandUnits !== null;
  const cleanDemand = Math.max(0, Number(totalDemandUnits) || 0);
  const cleanOnHand = hasOnHand ? Math.max(0, Number(onHandUnits) || 0) : 30_000;
  const rawWs = wholesaleShare === null || wholesaleShare === undefined ? orderbookSplit.preSoldShare : Number(wholesaleShare);
  const cleanWholesaleShare = clamp(Number.isFinite(rawWs) ? rawWs : 0.35, 0, 1);
  const cleanProactivePct = clamp(Number(proactiveOffloadPct) || 0, 0, 40);
  const cleanClearancePct = clamp(Number(skuClearancePct) || 0, 0, 50);
  const cleanTailCutPct = clamp(Number(tailCutPct) || 0, 0, 40);
  const rawNonMoverStart = Math.max(0, Number(nonMoverStartUnits) || 0);
  const cleanNonMoverStart = hasOnHand ? Math.min(rawNonMoverStart, cleanOnHand) : rawNonMoverStart;
  const cleanLead = Math.max(0, Number(effLeadDays) || 0);
  const hubMult = clamp(Number(shock?.hubCapMult ?? 1), 0.5, 1.3);

  const autoWaveCap = getFashionAutoWaveCap(m, hubMult);
  const autoBinStockCap = seasonTag === 'AW' ? 118_000 : 112_000;
  const manualStorageCap = MANUAL_STORAGE_CAP;

  const wholesaleWaveUnits = Math.round(
    cleanDemand * cleanWholesaleShare * (m <= 3 ? 1.48 : m <= 5 ? 1.15 : 1.05) * workloadMix.waveConcMult,
  );
  const proactiveOffloadUnits = Math.round((wholesaleWaveUnits * cleanProactivePct) / 100);
  const unroutedLoad = Math.round(cleanDemand + wholesaleWaveUnits * 0.35);
  const effHubShift = equalizeHubs ? Math.max(clamp(Number(hubShiftPct) || 0, 0, 35), 14) : clamp(Number(hubShiftPct) || 0, 0, 35);
  const hubShiftDivertUnits = effHubShift > 0
    ? Math.min(Math.max(0, unroutedLoad - proactiveOffloadUnits), Math.round(unroutedLoad * (effHubShift / 100) * 0.45))
    : 0;
  const autoWaveLoadUnits = Math.max(0, unroutedLoad - proactiveOffloadUnits - hubShiftDivertUnits);
  const autoWaveUtilPct = round((autoWaveLoadUnits / Math.max(1, autoWaveCap)) * 100, 1);
  const rawReactiveOverflow = Math.max(0, autoWaveLoadUnits - autoWaveCap);
  const leased3plUnits = overflow3pl ? Math.min(rawReactiveOverflow, Math.max(0, Math.round(Number(absorbed3plUnits) || 0))) : 0;
  const reactiveOverflowUnits = Math.max(0, rawReactiveOverflow - leased3plUnits);

  const hasPriorOff = priorProactiveOffloadPct !== null && priorProactiveOffloadPct !== undefined && Number.isFinite(Number(priorProactiveOffloadPct));
  const playerOffloadPct = Math.max(0, cleanProactivePct - Math.max(0, Number(shockOffloadBoostPct) || 0));
  const abruptRampPct = hasPriorOff ? Math.max(0, playerOffloadPct - (Number(priorProactiveOffloadPct) + 15)) : 0;
  const shortNoticeRampUnits = abruptRampPct > 0 ? Math.round((wholesaleWaveUnits * abruptRampPct) / 100) : 0;
  const shortNoticeRampFeeEur = Math.round(shortNoticeRampUnits * SHORT_NOTICE_RAMP_SURCHARGE_EUR);

  const hubShiftTransferFeeEur = (!equalizeHubs && hubShiftDivertUnits > 0) ? Math.round(hubShiftDivertUnits * 0.45) : 0;
  const proactiveOffloadCostEur = Math.round(proactiveOffloadUnits * PROACTIVE_INCR_EUR) + shortNoticeRampFeeEur + hubShiftTransferFeeEur;
  const reactiveDoubleHandleCostEur = Math.round(reactiveOverflowUnits * REACTIVE_INCR_EUR);
  const manualOverflowCostEur = proactiveOffloadCostEur + reactiveDoubleHandleCostEur;

  const clrEcon = getClearanceEconomics(cleanClearancePct);
  const rawClearedUnits = Math.round(cleanNonMoverStart * (cleanClearancePct / 100));
  const hasClrCap = availableClearanceCap !== undefined && availableClearanceCap !== null && Number.isFinite(Number(availableClearanceCap));
  const clearanceCap = hasClrCap
    ? Math.max(0, Math.round(Number(availableClearanceCap)))
    : (hasOnHand ? cleanOnHand : Infinity);
  const proactiveClearedUnits = Math.min(rawClearedUnits, clearanceCap);
  const proactiveClearanceLossEur = Math.round(
    proactiveClearedUnits * clrEcon.unitLossEur,
  );

  const peakArrivalMonth = m === 2 || m === 3 || m === 4 || m === 8 || m === 9 || m === 10;
  const lateArrivalMissedUnits = cleanLead >= 44 && peakArrivalMonth
    ? Math.round(cleanDemand * clamp((cleanLead - 42) / 120, 0.03, 0.14))
    : 0;
  const tailBloatInflow = Math.round(Math.max(0, 32 - cleanTailCutPct) * 85 * clamp(cleanDemand / 50_000, 0.5, 1.8));
  const newNonMoverInflowUnits = tailBloatInflow + lateArrivalMissedUnits;
  const nonMoverEndUnits = Math.max(
    0,
    Math.round(cleanNonMoverStart - proactiveClearedUnits + newNonMoverInflowUnits),
  );

  const stagedManualUnits = Math.round((proactiveOffloadUnits + hubShiftDivertUnits) * 0.35 + reactiveOverflowUnits * 0.45);
  const manualSpaceUtilPct = round(((nonMoverEndUnits + stagedManualUnits) / manualStorageCap) * 100, 1);
  const {
    manualBaseRentEur,
    manualOverflowSurchargeEur,
    nonMoverStorageFeeEur,
  } = computeNonMoverStorageFee(nonMoverEndUnits);
  const totalFashionLogisticsDeltaEur = manualOverflowCostEur + nonMoverStorageFeeEur;
  const activeAutoStockUnits = Math.max(0, cleanOnHand - cleanNonMoverStart);
  const autoBinUtilPct = round((activeAutoStockUnits / Math.max(1, autoBinStockCap)) * 100, 1);

  let bindingMode = 'balanced';
  if (seasonTag === 'AW' && autoWaveUtilPct >= 95) bindingMode = 'aw_wave_speed';
  else if (seasonTag === 'SS' && manualSpaceUtilPct >= 85) bindingMode = 'ss_nonmover_space';
  else if (manualSpaceUtilPct >= 95) bindingMode = 'ss_nonmover_space';

  // Compare handling bills at the same volume. Below capacity, diversion costs money.
  const reactiveOnlyCostEur = Math.round(Math.max(0, unroutedLoad - hubShiftDivertUnits - autoWaveCap - leased3plUnits) * REACTIVE_INCR_EUR) + hubShiftTransferFeeEur;
  const proactiveSavingsVsReactiveEur = reactiveOnlyCostEur - manualOverflowCostEur;
  const weatherDemandMult = Number(weatherProfile?.monthlyDemandMults?.[m] ?? 1.0);

  return {
    monthIdx: m,
    seasonTag,
    isClearanceMonth,
    autoWaveCap,
    autoBinStockCap,
    autoBinUtilPct,
    manualStorageCap,
    wholesaleWaveUnits,
    proactiveOffloadUnits,
    hubShiftDivertUnits,
    leased3plUnits,
    autoWaveLoadUnits,
    autoWaveUtilPct,
    reactiveOverflowUnits,
    proactiveOffloadCostEur,
    shortNoticeRampFeeEur,
    reactiveDoubleHandleCostEur,
    manualOverflowCostEur,
    proactiveClearedUnits,
    proactiveClearanceLossEur,
    clearanceCogsMult: clrEcon.cogsMult,
    clearanceUnitLossEur: clrEcon.unitLossEur,
    clearanceDiscountPct: clrEcon.discountOffListPct,
    clearanceTierLabel: clrEcon.tierLabel,
    lateArrivalMissedUnits,
    tailBloatInflow,
    newNonMoverInflowUnits,
    nonMoverEndUnits,
    manualSpaceUtilPct,
    manualBaseRentEur,
    manualOverflowSurchargeEur,
    nonMoverStorageFeeEur,
    totalFashionLogisticsDeltaEur,
    bindingMode,
    proactiveSavingsVsReactiveEur,
    weatherDemandMult: Number.isFinite(weatherDemandMult) ? weatherDemandMult : 1.0,
    autoUnitCostEur: AUTO_UNIT_COST_EUR,
    manualProactiveUnitEur: MANUAL_PROACTIVE_UNIT_EUR,
    manualReactiveUnitEur: MANUAL_REACTIVE_UNIT_EUR,
    cubeMetrics,
    workloadMix,
    orderbookSplit,
  };
}

/**
 * Compares headline face gross margin against all-in net EBT after logistics & liquidation leakage.
 */
export function computeFaceVsAllInMargin({
  revenueEur = 0,
  cogsEur = 0,
  freightEur = 0,
  carbonCostEur = 0,
  manualOverflowCostEur = 0,
  nonMoverStorageFeeEur = 0,
  liquidationLossEur = 0,
  holdingEur = 0,
  baselineCtsEur = 0,
  fixedOpexEur = 0,
  ebtEur = 0,
  wholesaleShare = 0.35,
  wholesaleRealizationHaircutEur: haircutOverride = null,
  otherLeakageEur = 0,
} = {}) {
  const rev = Number.isFinite(Number(revenueEur)) ? Number(revenueEur) : 0;
  const cogs = Number.isFinite(Number(cogsEur)) ? Number(cogsEur) : 0;
  const freight = Number.isFinite(Number(freightEur)) ? Number(freightEur) : 0;
  const carbon = Number.isFinite(Number(carbonCostEur)) ? Number(carbonCostEur) : 0;
  const manualOverflow = Number.isFinite(Number(manualOverflowCostEur)) ? Number(manualOverflowCostEur) : 0;
  const nonMoverStorage = Number.isFinite(Number(nonMoverStorageFeeEur)) ? Number(nonMoverStorageFeeEur) : 0;
  const liq = Number.isFinite(Number(liquidationLossEur)) ? Number(liquidationLossEur) : 0;
  const holding = Number.isFinite(Number(holdingEur)) ? Number(holdingEur) : 0;
  const baseCts = Number.isFinite(Number(baselineCtsEur)) ? Number(baselineCtsEur) : 0;
  const fixedOpex = Number.isFinite(Number(fixedOpexEur)) ? Number(fixedOpexEur) : 0;
  const ebt = Number.isFinite(Number(ebtEur)) ? Number(ebtEur) : 0;
  const otherLeak = Number.isFinite(Number(otherLeakageEur)) ? Number(otherLeakageEur) : 0;
  const cleanWsShare = clamp(Number.isFinite(Number(wholesaleShare)) ? Number(wholesaleShare) : 0.35, 0, 1);

  const grossRevenueEur = Math.round(rev);
  const grossWholesaleRevenueEur = Math.round(rev * cleanWsShare);
  const hasHaircutOverride = haircutOverride !== null && haircutOverride !== undefined && haircutOverride !== '' && Number.isFinite(Number(haircutOverride));
  const wholesaleRealizationHaircutEur = hasHaircutOverride
    ? Math.round(Number(haircutOverride))
    : Math.round(grossWholesaleRevenueEur * WHOLESALE_REALIZATION_HAIRCUT_PCT);
  const netInvoicedRevenueEur = Math.round(grossRevenueEur - wholesaleRealizationHaircutEur);

  const faceGrossMarginEur = Math.round(rev - cogs);
  const faceGrossMarginPct = rev > 0 ? round((faceGrossMarginEur / rev) * 100, 1) : 0;
  const allInNetEur = Math.round(ebt);
  const allInNetPct = rev > 0 ? round((allInNetEur / rev) * 100, 1) : 0;
  const netMarginPct = netInvoicedRevenueEur > 0 ? round((allInNetEur / netInvoicedRevenueEur) * 100, 1) : 0;
  const hiddenLeakageEur = Math.round(freight + carbon + manualOverflow + nonMoverStorage + liq + holding + baseCts);
  const totalLeakageEur = Math.round(hiddenLeakageEur + wholesaleRealizationHaircutEur + otherLeak);

  const illusionAlert = faceGrossMarginPct >= 52
    && (hiddenLeakageEur >= faceGrossMarginEur * 0.30 || allInNetPct <= 14);
  const gapPp = round(faceGrossMarginPct - allInNetPct, 1);
  const illusionHeadline = illusionAlert
    ? `High-margin illusion: ${faceGrossMarginPct}% face GM shrinks ${gapPp} pp to ${allInNetPct}% all-in net after hidden flow & clearance leakage.`
    : `${faceGrossMarginPct}% face GM converts cleanly to ${allInNetPct}% all-in net (${gapPp} pp total cost-to-serve gap).`;

  return {
    faceGrossMarginEur,
    faceGrossMarginPct,
    allInNetEur,
    allInNetPct,
    netMarginPct,
    hiddenLeakageEur,
    totalLeakageEur,
    otherLeakageEur: Math.round(otherLeak),
    grossRevenueEur,
    grossWholesaleRevenueEur,
    wholesaleRealizationHaircutEur,
    netInvoicedRevenueEur,
    leakageBreakdown: {
      freightEur: Math.round(freight),
      carbonCostEur: Math.round(carbon),
      manualOverflowCostEur: Math.round(manualOverflow),
      nonMoverStorageFeeEur: Math.round(nonMoverStorage),
      liquidationLossEur: Math.round(liq),
      holdingEur: Math.round(holding),
      baselineCtsEur: Math.round(baseCts),
      fixedOpexEur: Math.round(fixedOpex),
    },
    illusionAlert,
    illusionHeadline,
  };
}
