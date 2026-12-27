/**
 * ChainCraft — End-of-Year Evaluation, Ranks, Archetypes, Coaching & IBP P&L Helpers
 */

import { CHANNEL_BY_ID, CHANNELS, FAMILIES, FAMILY_IDS } from './catalog.mjs';
import { allocateCustomerSupply } from './customer-cts.mjs';
import { getDomainCoverPolicy, getDomainLogisticsProfile, getDomainPack, getDomainWeightedCogs } from './domain-packs.mjs';
import { PROACTIVE_CLEARANCE_COGS_MULT, WHOLESALE_REALIZATION_HAIRCUT_PCT, computeFaceVsAllInMargin, computeFashionStepOutAging, computeNonMoverStorageFee, reconcileFashionNonMovers } from './fashion-physics.mjs';
import { FAMILY_DRIVERS } from './forecast-models.mjs';
import { getRegimeCarryShare } from './inventory-science.mjs';
import { clamp, round } from './rng.mjs';
import { summarizeVintageMetrics } from './vintage-fva.mjs';

const CHANNEL_MARGIN_MULT = CHANNELS.reduce((s, c) => s + c.share * c.marginMult, 0);
const WHOLESALE_SHARE = CHANNEL_BY_ID.wholesale.share;
const FIXED_OPEX_EUR = 740_000;
const STOCKOUT_PENALTY_EUR = 6.5;
export const BACKORDER_FEE_PER_UNIT_MO = 6.8;
const BACKORDER_REPEAT_ESCALATION_EUR = 2.2;
const BASE_NPI_LIQ_MULT = 1.08;

export const MARKDOWN_ACTIONS = Object.freeze({
  hold: Object.freeze({ id: 'hold', label: 'Hold Full Price', priceFactor: 1.0, demandLift: 1.0 }),
  targeted: Object.freeze({ id: 'targeted', label: 'Targeted -15%', priceFactor: 0.85, demandLift: 1.18 }),
  clearance: Object.freeze({ id: 'clearance', label: 'Clearance -30%', priceFactor: 0.70, demandLift: 1.34 }),
});

function computeMarkdownDemandLift(md, demandByFamily, rawDemSum) {
  if (!md || md.id === 'hold') return 1.0;
  const disc = md.id === 'targeted' ? 0.15 : 0.30;
  const baseBoost = md.id === 'targeted' ? 0.05 : 0.08;
  let weightedLift = 0;
  for (const fid of FAMILY_IDS) {
    const share = (Math.max(0, Number(demandByFamily?.[fid]) || 0)) / Math.max(1, rawDemSum);
    const elast = Math.abs(FAMILY_DRIVERS[fid]?.priceElast ?? 0.9);
    weightedLift += share * (1 + disc * elast + baseBoost);
  }
  return round(weightedLift || md.demandLift, 4);
}

export function sumProfitLines(ledgers) {
  const sums = {};
  for (const ledger of ledgers) {
    for (const [key, amount] of Object.entries(ledger)) sums[key] = (sums[key] || 0) + amount;
  }
  return sums;
}

export function sumFamilyUnits(map) {
  return FAMILY_IDS.reduce((s, f) => s + Math.max(0, Number(map?.[f]) || 0), 0);
}

export function sumActorPipeline(actor, afterMonth) {
  let total = 0;
  for (const fid of FAMILY_IDS) {
    const arr = actor.pipelineByFamily[fid];
    for (let i = afterMonth + 1; i < arr.length; i += 1) total += arr[i] || 0;
  }
  return total;
}

export function trimActorPipeline(actor, afterMonth, amount) {
  let rem = Math.max(0, Number(amount) || 0);
  if (rem <= 0) return 0;
  let trimmed = 0;
  const len = actor.pipelineByFamily[FAMILY_IDS[0]]?.length || 0;
  for (let i = afterMonth + 1; i < len && rem > 1e-9; i += 1) {
    const bucketTotal = FAMILY_IDS.reduce((s, fid) => s + Math.max(0, actor.pipelineByFamily[fid][i] || 0), 0);
    if (bucketTotal <= 1e-9) continue;
    const take = Math.min(bucketTotal, rem);
    const ratio = take >= bucketTotal - 1e-9 ? 1 : take / bucketTotal;
    let takenHere = 0;
    for (const fid of FAMILY_IDS) {
      const cur = Math.max(0, actor.pipelineByFamily[fid][i] || 0);
      const famTake = ratio === 1 ? cur : cur * ratio;
      actor.pipelineByFamily[fid][i] = ratio === 1 ? 0 : cur - famTake;
      takenHere += famTake;
    }
    trimmed += takenHere;
    rem -= takenHere;
  }
  return trimmed;
}

function calcIbpBalancedScore({
  ebtMarginPct, serviceLevelPct, peakWorkingCapitalEur, co2PerUnitKg,
  netFvaPp = 0, liquidatedUnits = 0, forcedLiquidatedUnits = null, peakHubUtilPct = 0, trust = null, wcCapEur = 2_350_000, carbonCapTonnes = 82,
  freeCashFlowEur = null, fcfConversionRatio = null,
}) {
  const wcScale = Math.max(0.5, (Number(wcCapEur) || 2_350_000) / 2_350_000);
  const normCo2Kg = co2PerUnitKg * (82 / Math.max(10, Number(carbonCapTonnes) || 82));
  const m = clamp((ebtMarginPct / 15) * 100, 0, 100);
  const s = clamp(((serviceLevelPct - 78) / 22) * 100, 0, 100);
  const w = clamp((((3_600_000 * wcScale) - peakWorkingCapitalEur) / (2_100_000 * wcScale)) * 100, 0, 100);
  const c = clamp(((3.2 - normCo2Kg) / 2.75) * 100, 0, 100);
  const fcfRatio = fcfConversionRatio !== null && fcfConversionRatio !== undefined && Number.isFinite(Number(fcfConversionRatio))
    ? Number(fcfConversionRatio)
    : (freeCashFlowEur !== null && freeCashFlowEur !== undefined && Number.isFinite(Number(freeCashFlowEur))
      ? Number(freeCashFlowEur) / Math.max(100_000, 250_000 * wcScale)
      : null);
  const fcfScore = fcfRatio !== null ? clamp(55 + fcfRatio * 40, 0, 100) : w;
  const fvaPen = netFvaPp < 0 ? clamp(-netFvaPp * 4.5, 0, 20) : 0;
  const penLiq = forcedLiquidatedUnits !== null && forcedLiquidatedUnits !== undefined ? forcedLiquidatedUnits : liquidatedUnits;
  const liqFloor = Math.round(4_000 * wcScale);
  const liqSpan = Math.round(24_000 * wcScale);
  const liqPen = penLiq > liqFloor ? clamp(((penLiq - liqFloor) / liqSpan) * 14, 0, 16) : 0;
  const hubPen = peakHubUtilPct > 105 ? clamp((peakHubUtilPct - 105) * 0.45, 0, 8) : 0;
  const trustPen = trust !== null && Number.isFinite(trust) && trust < 55 ? clamp((55 - trust) * 0.3, 0, 10) : 0;
  return round(clamp(0.30 * m + 0.25 * s + 0.15 * w + 0.15 * c + 0.15 * fcfScore - fvaPen - liqPen - hubPen - trustPen, 0, 100), 1);
}

export function buildBudgetBaseline(scenario) {
  const pack = getDomainPack(scenario?.id);
  const isFashion = pack.id === 'fashion_house';
  const coverPol = getDomainCoverPolicy(pack.id);
  const logProf = getDomainLogisticsProfile(pack.id);
  const unitCogsEur = getDomainWeightedCogs(pack.id);
  const { seasonalityWeights: weights, families: fams, annualBaseUnits: annualBase } = pack;
  const avgTrend = fams.reduce((s, f) => s + f.share * (FAMILY_DRIVERS[f.id]?.trendMonthly || 0), 0);
  const baseNmStorageEur = isFashion ? computeNonMoverStorageFee(coverPol.initNonMoverUnits).nonMoverStorageFeeEur : 0;
  return Array.from({ length: 12 }, (_, m) => {
    const trendMult = 1 + avgTrend * (12 + m);
    const total = Math.round((annualBase / 12) * weights[m] * trendMult);
    const grossWholesaleRevenueEur = Math.round(fams.reduce((s, f) => s + total * f.share * f.aspEur * CHANNEL_MARGIN_MULT, 0));
    const wsShare = isFashion ? 0.32 : WHOLESALE_SHARE;
    const wholesaleRealizationMult = isFashion ? (1 - wsShare * WHOLESALE_REALIZATION_HAIRCUT_PCT) : 1;
    const revenueEur = isFashion ? Math.round(grossWholesaleRevenueEur * wholesaleRealizationMult) : grossWholesaleRevenueEur;
    const wholesaleRealizationHaircutEur = grossWholesaleRevenueEur - revenueEur;
    const cogsEur = Math.round(fams.reduce((s, f) => s + total * f.share * f.cogsEur, 0));
    const freightEur = Math.round(total * 0.92 * logProf.oceanFreightEur + total * 0.08 * logProf.nearshoreFreightPremEur);
    const carbonCostEur = Math.round(((total * logProf.oceanKgCo2ePerUnit * 1.08) / 1000) * scenario.baseCarbonPriceEur);
    const baseAlloc = allocateCustomerSupply({ totalDemandUnits: total, constrainedSupplyUnits: total, domainId: pack.id, annualWacc: logProf.annualWacc });
    const baselineCtsEur = baseAlloc.totals.pickPackTotalEur + baseAlloc.totals.returnsTotalEur + baseAlloc.totals.lastMileTotalEur;
    const arWcEur = baseAlloc.totals.receivablesWorkingCapEur;
    const invWcEur = isFashion
      ? Math.round(total * 3.10 * unitCogsEur)
      : Math.round(total * 0.85 * unitCogsEur);
    const holdingEur = Math.round(
      (invWcEur + arWcEur) * (logProf.annualWacc / 12)
      + (isFashion ? total * 2.35 : total * 0.65) * logProf.holdingFeePerUnitMo,
    );
    const fashionLogDeltaEur = baseNmStorageEur;
    const portfolioCtsNetCostEur = fashionLogDeltaEur + baselineCtsEur;
    const ebtEur = revenueEur - cogsEur - freightEur - carbonCostEur - holdingEur - portfolioCtsNetCostEur - FIXED_OPEX_EUR;
    return {
      monthIdx: m, unitsSold: total, avgAspEur: revenueEur / Math.max(1, total), revenueEur,
      grossWholesaleRevenueEur, wholesaleRealizationHaircutEur, cogsEur,
      freightEur, carbonCostEur, holdingEur, stockoutPenaltyEur: 0, liquidationLossEur: 0,
      lateChurnTaxEur: 0, opsResponseCostEur: 0, shockFeeEur: 0, auditFeeEur: 0, churnAndOpsEur: 0,
      complexitySavedEur: 0, handlingCostDeltaEur: 0, reintroSetupFeeEur: 0,
      tailExitWriteOffEur: 0, policySwitchFeeEur: 0, fashionLogDeltaEur,
      pickOvertimeCostEur: 0, baselineCtsEur, customerNetBenefitEur: 0,
      portfolioCtsNetCostEur, fixedOpexEur: FIXED_OPEX_EUR, ebtEur,
    };
  });
}

/** Shared physical availability & demand window for Stage 4/5/6 parity */
export function computeSupplyWindow({ actor, monthIdx, demandByFamily, shockFx = {}, decision = {}, constraints, domainId = 'consumer_goods' }) {
  const isFashion = domainId === 'fashion_house';
  const gateCap = getDomainCoverPolicy(domainId).gateCapUnits;
  const isSeasonalGate = monthIdx === 11 || (isFashion && monthIdx === 5);
  const md = MARKDOWN_ACTIONS[decision?.markdownAction] || MARKDOWN_ACTIONS.hold;
  const rawFamUnits = sumFamilyUnits(demandByFamily);
  const mdLift = computeMarkdownDemandLift(md, demandByFamily, rawFamUnits);
  const postPromoDip = clamp(Number(actor?.postPromoDipMult ?? 1.0), 0.85, 1.0);
  const baseDemMult = Number(shockFx?.demandMult ?? 1.0) * postPromoDip;
  const demandMult = baseDemMult * mdLift;
  const rawArrivalsThisMonth = FAMILY_IDS.reduce((s, f) => s + (actor.pipelineByFamily[f][monthIdx] || 0), 0);
  const delayShare = clamp(Number(shockFx?.delayArrivalsShare) || 0, 0, 0.5);
  const deferredArrivalUnits = delayShare > 0 ? Math.min(rawArrivalsThisMonth, Math.round(rawArrivalsThisMonth * delayShare)) : 0;
  const arrivalsThisMonth = rawArrivalsThisMonth - deferredArrivalUnits;
  const onHandStart = sumFamilyUnits(actor.onHandByFamily);
  const rawNm = Math.max(0, Number(actor?.nonMoverUnits) || 0);
  const lockedNonMovers = isFashion && onHandStart > 8_000
    ? Math.min(Math.round(rawNm * 0.88), Math.max(0, Math.floor(onHandStart - 8_000)))
    : 0;
  const instantAir = Number(shockFx?.instantAirUnits ?? 0);
  const leadMonths = Math.max(0.5, clamp(actor.leadTimeDays + (shockFx?.leadTimeDelta || 0), 25, 75) / 30);
  const sameMonthOcean = leadMonths < 1 ? constraints.oceanUnits * (1 - leadMonths) : 0;
  const physicalAvailable = onHandStart + arrivalsThisMonth + sameMonthOcean
    + constraints.airUnits + constraints.nearshoreUnits + instantAir;
  const sellableAvailable = Math.max(0, physicalAvailable - lockedNonMovers);
  const rawPreClearCap = Math.max(0, constraints.constrainedSupplyUnits + (onHandStart - lockedNonMovers) * 0.88);
  const baseDemandTotal = Math.max(4_000, Math.round(rawFamUnits * baseDemMult));
  const preClearCap = Number(constraints.rationShare || 0) > 0
    ? Math.max(4_000, Math.min(rawPreClearCap, Math.round(baseDemandTotal * (1 - Number(constraints.rationShare) * 0.40))))
    : rawPreClearCap;
  const decSurplus = isSeasonalGate ? Math.max(0, physicalAvailable - baseDemandTotal - gateCap) : 0;
  const decClearCap = (isSeasonalGate && mdLift > 1 && preClearCap >= baseDemandTotal * 0.96)
    ? decSurplus * 0.92 * Math.min(1.2, (mdLift - 1) / 0.28)
    : 0;
  const baseThroughputCap = preClearCap + decClearCap;
  const carryShare = getRegimeCarryShare(decision?.demandRegime);
  const prevBacklog = carryShare > 0 ? Math.max(0, Number(actor.backlogUnits) || 0) : 0;
  const demandTotal = Math.max(4_000, Math.round(rawFamUnits * demandMult) + (prevBacklog > 0 ? Math.round(prevBacklog) : 0));
  const rawPipeNow = sumActorPipeline(actor, monthIdx) + deferredArrivalUnits + constraints.oceanUnits - sameMonthOcean;
  const trimmedPipelineUnits = Math.min(Math.max(0, rawPipeNow), Math.max(0, Number(shockFx?.trimPipelineUnits || 0)));
  const pipeNow = Math.max(0, rawPipeNow - trimmedPipelineUnits);
  return {
    md, mdLift, demandMult, arrivalsThisMonth, deferredArrivalUnits, onHandStart, lockedNonMovers, instantAir, leadMonths, carryShare, prevBacklog, isSeasonalGate,
    sameMonthOcean, physicalAvailable, sellableAvailable, baseThroughputCap, baseDemandTotal, demandTotal, pipeNow, trimmedPipelineUnits,
  };
}

// Only available, sellable units can be shipped. The network can bind first,
// even if the month closes with plenty of physical stock still in the building.
export function fulfilmentLimits(win, multiConstraints, dispatchLimit = Infinity) {
  const shortfall = Math.max(0, Number(multiConstraints?.extraCapShortfallUnits || 0));
  const capacity = Math.min(dispatchLimit, Math.max(4_000, win.baseThroughputCap - shortfall));
  return { capacity, deliverable: Math.min(win.sellableAvailable, capacity) };
}

/**
 * Single-month P&L & physical inventory math (guarantees throughput cap NEVER erases stock).
 */
export function computeMonthPnl({
  actor, monthIdx, demandByFamily, shockFx = {}, decision = {}, constraints, isDec = false,
  portfolio = null, multiConstraints = null, customerAllocation = null,
  domainId = 'consumer_goods', fashionFlow = null, auditFeeEur: auditFeeOverride = 0,
  win = computeSupplyWindow({ actor, monthIdx, demandByFamily, shockFx, decision, constraints, domainId }),
  limits = fulfilmentLimits(win, multiConstraints),
}) {
  const isFashion = domainId === 'fashion_house' && Boolean(fashionFlow);
  const coverPol = getDomainCoverPolicy(domainId);
  const gateCap = coverPol.gateCapUnits;
  const unitCogsEur = getDomainWeightedCogs(domainId);
  const fams = isFashion ? getDomainPack('fashion_house').families : FAMILIES;
  const isSeasonalGate = Boolean(isDec || monthIdx === 11 || (isFashion && monthIdx === 5));
  const priceBonus = Number(shockFx.priceBonusEur ?? 0);
  const aspMixDelta = Number(portfolio?.aspMixDeltaEur || 0);
  const effLiqMult = portfolio
    ? clamp(Number(portfolio.liquidationRiskMult ?? BASE_NPI_LIQ_MULT) / BASE_NPI_LIQ_MULT, 0.45, 1.45)
    : 1.0;
  const rawDemSum = Math.max(1, sumFamilyUnits(demandByFamily));
  const salesTotal = Math.min(limits.deliverable, win.demandTotal);
  const stockoutTotal = Math.max(0, win.demandTotal - salesTotal);
  const freshDemandUnits = Math.max(4_000, Math.round(sumFamilyUnits(demandByFamily) * win.demandMult));
  const freshShortfallUnits = Math.max(0, Math.round(freshDemandUnits - Math.min(salesTotal, freshDemandUnits)));
  const carryShare = win.carryShare ?? 0;
  const nextBacklogUnits = carryShare > 0 ? Math.round(stockoutTotal * carryShare) : 0;
  const lostUnits = carryShare > 0 ? Math.max(0, Math.round(stockoutTotal - nextBacklogUnits)) : Math.round(stockoutTotal);
  const backorderFeeEur = carryShare > 0
    ? Math.round(nextBacklogUnits * BACKORDER_FEE_PER_UNIT_MO + (win.prevBacklog || 0) * BACKORDER_REPEAT_ESCALATION_EUR)
    : 0;
  let endOnHand = Math.max(0, win.physicalAvailable - salesTotal);
  let proactiveClearedUnits = 0;
  let actualTailExitUnits = 0;
  let forcedLiquidated = 0;
  if (isFashion) {
    proactiveClearedUnits = Math.min(endOnHand, Math.max(0, Number(fashionFlow.proactiveClearedUnits) || 0));
    endOnHand = Math.max(0, endOnHand - proactiveClearedUnits);
  }
  const requestedTailExit = Math.max(0, Math.round(Number(portfolio?.tailExitUnits) || 0));
  if (requestedTailExit > 0) {
    actualTailExitUnits = Math.min(endOnHand, requestedTailExit);
    endOnHand = Math.max(0, endOnHand - actualTailExitUnits);
  }
  if (isSeasonalGate && endOnHand > gateCap) {
    forcedLiquidated = endOnHand - gateCap;
    endOnHand = gateCap;
  }
  const liquidated = proactiveClearedUnits + actualTailExitUnits + forcedLiquidated;

  const offpriceAccessMult = clamp(Number(actor?.offpriceAccessMult ?? 1.0), 0.75, 1.0);
  const offpricePenaltyMult = 1 + Math.max(0, 1 - offpriceAccessMult) * 0.60;
  let effPriceFactor = win.md.priceFactor;
  if (win.md.priceFactor < 1 && salesTotal > 0) {
    const wsFenceShare = isFashion
      ? (fashionFlow?.orderbookSplit?.preSoldShare ?? 0.32) * 0.78
      : 0.30;
    const baseSold = Math.min(salesTotal, win.baseDemandTotal);
    const liftSold = Math.max(0, salesTotal - baseSold);
    const fencedUnits = Math.round(baseSold * wsFenceShare);
    const discountedBase = Math.max(0, baseSold - fencedUnits);
    if (isSeasonalGate && liftSold > 0) {
      const prePromoOverhang = Math.max(0, win.physicalAvailable - win.baseDemandTotal - gateCap);
      const gateFenceShare = clamp(Math.min(liftSold, Math.max(0, prePromoOverhang - 400)) / Math.max(1, liftSold), 0, 1);
      const minLeak = win.md.id === 'targeted' ? 0.34 : 0.56;
      const baseFactor = 1 - (1 - win.md.priceFactor) * (1 - (1 - minLeak) * gateFenceShare);
      const blendedBase = Math.min(baseFactor, 1 - (1 - win.md.priceFactor) * (1 - wsFenceShare));
      effPriceFactor = (baseSold * blendedBase + liftSold * win.md.priceFactor) / salesTotal;
    } else {
      effPriceFactor = (fencedUnits * 1.0 + (discountedBase + liftSold) * win.md.priceFactor) / salesTotal;
    }
  }
  const glutHaircut = isSeasonalGate && forcedLiquidated > 0 ? clamp((forcedLiquidated - 18_000) / 20_000, 0, 1) * 14.5 : 0;

  let revenueEur = 0;
  let cogsEur = 0;
  let liquidationLossEur = 0;
  const obsWeightSum = isFashion ? fams.reduce((s, f) => s + ((demandByFamily[f.id] || 0) / rawDemSum) * f.markdownLoss, 0) : 1;
  for (const fam of fams) {
    const share = (demandByFamily[fam.id] || 0) / rawDemSum;
    revenueEur += salesTotal * share * (fam.aspEur + priceBonus + aspMixDelta) * CHANNEL_MARGIN_MULT * effPriceFactor;
    cogsEur += salesTotal * share * fam.cogsEur;
    if (isFashion) {
      const clrMult = Number.isFinite(Number(fashionFlow.clearanceCogsMult)) ? Number(fashionFlow.clearanceCogsMult) : PROACTIVE_CLEARANCE_COGS_MULT;
      liquidationLossEur += proactiveClearedUnits * share * fam.cogsEur * clrMult * effLiqMult * offpricePenaltyMult;
      const obsShare = obsWeightSum > 0 ? (share * fam.markdownLoss) / obsWeightSum : share;
      const unitForcedWriteOff = Math.min(fam.cogsEur * 1.05, fam.cogsEur * (0.45 + 0.65 * fam.markdownLoss) + 1.5 + glutHaircut * 0.35);
      liquidationLossEur += forcedLiquidated * obsShare * unitForcedWriteOff * effLiqMult * offpricePenaltyMult;
    } else {
      const unitLiqWriteOff = Math.min(fam.cogsEur * 1.05, fam.cogsEur * (0.45 + 0.30 * fam.markdownLoss) + 1.8 + glutHaircut * 0.45);
      liquidationLossEur += forcedLiquidated * share * unitLiqWriteOff * effLiqMult * offpricePenaltyMult;
    }
  }
  const grossWholesaleRevenueEur = Math.round(revenueEur);
  const wsHaircutShare = isFashion ? (fashionFlow?.orderbookSplit?.preSoldShare ?? WHOLESALE_SHARE) : WHOLESALE_SHARE;
  const wholesaleRealizationMult = isFashion ? (1 - wsHaircutShare * WHOLESALE_REALIZATION_HAIRCUT_PCT) : 1;
  revenueEur = isFashion ? Math.round(grossWholesaleRevenueEur * wholesaleRealizationMult) : grossWholesaleRevenueEur;
  const wholesaleRealizationHaircutEur = grossWholesaleRevenueEur - revenueEur;
  cogsEur = Math.round(cogsEur);
  liquidationLossEur = Math.round(liquidationLossEur);

  const effCarbon = Number(shockFx.carbonPriceSet ?? shockFx.carbonPriceEur ?? actor.carbonPriceEur);
  const airScale = clamp(Number(shockFx.airDistanceScale ?? constraints.airEmissionScale ?? actor.airEmissionScale ?? 1.0), 0.5, 1.5);
  const orderedUnits = constraints.oceanUnits + constraints.airUnits + constraints.nearshoreUnits + win.instantAir;
  const logProf = getDomainLogisticsProfile(domainId);
  const airRateEur = round(Math.max(logProf.minAirRateEur, logProf.airFreightEur + Number(shockFx.airRateDelta || 0) * logProf.airBridgeDiscountScale), 2);
  const bunkerMult = Number(constraints.oceanDistanceDelta || 0) > 0 ? 1 + (Number(constraints.oceanDistanceDelta) / 18_500) * 0.45 : 1.0;
  const freightEur = Math.round(constraints.oceanUnits * logProf.oceanFreightEur * bunkerMult + (constraints.airUnits + win.instantAir) * airRateEur + constraints.nearshoreUnits * logProf.nearshoreFreightPremEur);
  const missingInstantAir = Math.max(0, win.instantAir - Number(constraints.instantAirUnits || 0));
  const co2Tonnes = round(constraints.co2Tonnes + (missingInstantAir * logProf.airKgCo2ePerUnit * airScale) / 1000, 2);
  const carbonCostEur = Math.round(co2Tonnes * effCarbon);
  const caTotals = customerAllocation?.totals;
  const baselineCtsEur = caTotals ? Math.round((caTotals.pickPackTotalEur || 0) + (caTotals.returnsTotalEur || 0) + (caTotals.lastMileTotalEur || 0)) : 0;
  const receivablesWorkingCapEur = caTotals ? Math.round(caTotals.receivablesWorkingCapEur || 0) : 0;
  const invWorkingCapitalEur = Math.round((endOnHand + Math.max(0, win.pipeNow) * 0.82) * unitCogsEur);
  const shortageDsoWcDelta = Math.round(caTotals?.dsoWorkingCapDeltaEur || 0);
  const waveDsoWcDelta = Math.round(customerAllocation?.waveDsoWcDeltaEur || 0);
  const dsoWcDeltaEur = shortageDsoWcDelta || waveDsoWcDelta;
  const workingCapitalEur = Math.max(0, invWorkingCapitalEur + (caTotals ? receivablesWorkingCapEur : dsoWcDeltaEur));
  const whFactor = Number(shockFx.warehouseFactorSet ?? actor.warehouseFactor);
  const holdingWcBaseEur = workingCapitalEur;
  const pullForwardHoldCostEur = Math.round(Number(constraints.pullForwardHoldCostEur) || 0);
  const holdingEur = Math.round(holdingWcBaseEur * (logProf.annualWacc / 12) + ((win.onHandStart + endOnHand) * 0.5) * logProf.holdingFeePerUnitMo * whFactor) + pullForwardHoldCostEur;
  const totalSlaShortUnits = (customerAllocation?.tiers || []).reduce((s, t) => s + (t.slaShortUnits || 0), 0);
  const rawShortUnits = carryShare > 0 ? lostUnits : Math.round(stockoutTotal);
  const nonSlaShortUnits = Math.max(0, rawShortUnits - totalSlaShortUnits);
  const stockoutPenaltyEur = (carryShare > 0 ? backorderFeeEur : 0)
    + Math.round(nonSlaShortUnits * (caTotals ? 3.5 : STOCKOUT_PENALTY_EUR));
  const lateChurnTaxEur = Math.round(constraints.frozenChurnTaxEur || 0);
  const opsResponseCostEur = Math.round(constraints.opsResponseCostEur || 0);
  const shockFeeEur = shockFx.cashDeltaEur ? -Math.round(shockFx.cashDeltaEur) : 0;
  const auditFeeEur = Math.max(0, Math.round(Number(auditFeeOverride) || 0));
  const churnAndOpsEur = lateChurnTaxEur + opsResponseCostEur + shockFeeEur + auditFeeEur;

  const complexitySavedEur = Math.round(portfolio?.complexityCostSavedEur || 0);
  const handlingCostDeltaEur = Math.round(salesTotal * Number(portfolio?.handlingDeltaPerUnitEur || 0) * (caTotals ? 0.30 : 1.0));
  const pickOvertimeCostEur = Math.round(multiConstraints?.pickOvertimeCostEur || 0);
  const reintroSetupFeeEur = Math.round(portfolio?.reintroSetupFeeEur || 0);
  const rawTailWriteOff = Math.round(portfolio?.tailExitWriteOffEur || 0);
  const tailExitWriteOffEur = requestedTailExit > 0
    ? Math.round(rawTailWriteOff * (actualTailExitUnits / requestedTailExit))
    : rawTailWriteOff;
  const policySwitchFeeEur = Math.round(portfolio?.policySwitchFeeEur || 0);
  const slaChargebackEur = Math.round(caTotals?.slaChargebackEur || 0);
  const policyAdvantageEur = Math.round(caTotals?.policyAdvantageEur || 0);
  const channelMixDeltaEur = (caTotals && customerAllocation.shortageUnits > 0)
    ? Math.round((caTotals.grossMarginTotalEur || 0) - (caTotals.fairShareGrossMarginTotalEur ?? caTotals.grossMarginTotalEur ?? 0))
    : 0;
  const d2cErosionEur = Math.round(caTotals?.d2cErosionEur || 0);
  const customerNetBenefitEur = caTotals ? (channelMixDeltaEur - slaChargebackEur - d2cErosionEur) : 0;
  const rawStartNm = Math.max(0, Number(actor.nonMoverUnits) || 0);
  const forcedLiqNmShare = isSeasonalGate ? 0.40 : 1.0;
  const tailExitClearedUnits = Math.round(actualTailExitUnits * 0.75);
  const survivingNm = Math.max(0, Math.round(rawStartNm) - Math.round(proactiveClearedUnits) - tailExitClearedUnits - Math.round(forcedLiquidated * forcedLiqNmShare));
  const stepOutAgedUnits = isFashion
    ? computeFashionStepOutAging({
      isSeasonalGate, endOnHand, survivingNonMovers: survivingNm, healthyCarryUnits: coverPol.healthyCarryUnits,
    })
    : 0;
  const reconciledNonMoverEnd = isFashion
    ? reconcileFashionNonMovers({
      nonMoverStart: rawStartNm,
      proactiveClearedUnits,
      tailExitClearedUnits,
      forcedLiquidatedUnits: forcedLiquidated,
      forcedLiqNonMoverShare: forcedLiqNmShare,
      newNonMoverInflowUnits: Math.max(0, Number(fashionFlow.newNonMoverInflowUnits) || 0),
      stepOutAgedUnits,
      endOnHand,
    })
    : 0;
  const manualOverflowCostEur = isFashion ? Math.round(fashionFlow.manualOverflowCostEur || 0) : 0;
  const nonMoverStorageFeeEur = isFashion ? computeNonMoverStorageFee(reconciledNonMoverEnd).nonMoverStorageFeeEur : 0;
  const fashionLogDeltaEur = isFashion ? manualOverflowCostEur + nonMoverStorageFeeEur : 0;
  // Signed ledger lines are the single source of truth for earnings and variance tables.
  const profitLines = {
    sales: revenueEur - cogsEur,
    freight: -freightEur - carbonCostEur,
    handling: 0 - manualOverflowCostEur,
    inventory: -holdingEur - nonMoverStorageFeeEur - liquidationLossEur,
    service: customerNetBenefitEur - baselineCtsEur - stockoutPenaltyEur,
    range: complexitySavedEur - handlingCostDeltaEur - pickOvertimeCostEur - reintroSetupFeeEur
      - tailExitWriteOffEur - policySwitchFeeEur,
    operations: 0 - churnAndOpsEur,
    overhead: -FIXED_OPEX_EUR,
  };
  const ebtEur = Object.values(profitLines).reduce((sum, line) => sum + line, 0);
  const portfolioCtsNetCostEur = fashionLogDeltaEur - profitLines.range + baselineCtsEur - customerNetBenefitEur;
  const rawPrevWc = actor.prevWorkingCapitalEur;
  const prevWcEur = rawPrevWc !== null && rawPrevWc !== undefined && rawPrevWc !== '' && Number.isFinite(Number(rawPrevWc))
    ? Number(rawPrevWc)
    : workingCapitalEur;
  const wcDeltaEur = Math.round(workingCapitalEur - prevWcEur);
  const freeCashFlowEur = Math.round(ebtEur - wcDeltaEur);
  const cashEur = Math.round((Number(actor.cashEur) || 0) + freeCashFlowEur);
  const serviceLevelPct = round(Math.min(100, ((win.demandTotal - stockoutTotal) / Math.max(1, win.demandTotal)) * 100), 1);
  const co2PerUnitKg = round((co2Tonnes * 1000) / Math.max(1, orderedUnits), 2);
  const ebtMarginPct = revenueEur > 0 ? (ebtEur / revenueEur) * 100 : 0;

  const otherLeakageEur = Math.max(0, stockoutPenaltyEur + churnAndOpsEur + pickOvertimeCostEur
    + slaChargebackEur + d2cErosionEur + reintroSetupFeeEur + policySwitchFeeEur + Math.max(0, handlingCostDeltaEur));
  const fashionExtras = isFashion ? {
    manualOverflowCostEur,
    proactiveOffloadCostEur: Math.round(fashionFlow.proactiveOffloadCostEur || 0),
    reactiveDoubleHandleCostEur: Math.round(fashionFlow.reactiveDoubleHandleCostEur || 0),
    nonMoverStorageFeeEur,
    nonMoverEndUnits: reconciledNonMoverEnd,
    proactiveClearedUnits: Math.round(proactiveClearedUnits),
    forcedLiquidatedUnits: Math.round(forcedLiquidated),
    faceVsAllIn: computeFaceVsAllInMargin({
      revenueEur: grossWholesaleRevenueEur, wholesaleShare: wsHaircutShare,
      wholesaleRealizationHaircutEur, otherLeakageEur, baselineCtsEur,
      cogsEur, freightEur, carbonCostEur,
      manualOverflowCostEur,
      nonMoverStorageFeeEur,
      liquidationLossEur: liquidationLossEur + tailExitWriteOffEur, holdingEur, fixedOpexEur: FIXED_OPEX_EUR, ebtEur,
    }),
  } : {};

  return {
    unitsSold: Math.round(salesTotal), exactSold: salesTotal, exactLiquidated: liquidated, exactForcedLiquidated: forcedLiquidated, exactEndOnHand: endOnHand,
    exactSameMonthOcean: win.sameMonthOcean, orderedUnits,
    openingStock: Math.round(win.onHandStart), sellableUnits: Math.round(win.sellableAvailable),
    shippingCapacity: Math.round(limits.capacity),
    deferredArrivalUnits: Math.round(win.deferredArrivalUnits || 0),
    demandUnits: win.demandTotal, stockoutUnits: Math.round(stockoutTotal), liquidatedUnits: Math.round(liquidated), forcedLiquidatedUnits: Math.round(forcedLiquidated),
    freshDemandUnits, freshShortfallUnits, actualTailExitUnits,
    nextBacklogUnits, lostUnits, backorderFeeEur,
    endOnHand: Math.round(endOnHand), workingCapitalEur, prevWorkingCapitalEur: workingCapitalEur,
    wcDeltaEur, freeCashFlowEur, cashEur,
    revenueEur, grossWholesaleRevenueEur, wholesaleRealizationHaircutEur, cogsEur, freightEur, carbonCostEur,
    holdingEur, stockoutPenaltyEur, liquidationLossEur, lateChurnTaxEur, opsResponseCostEur, shockFeeEur, auditFeeEur,
    churnAndOpsEur, complexitySavedEur, handlingCostDeltaEur, pickOvertimeCostEur, reintroSetupFeeEur,
    tailExitWriteOffEur, policySwitchFeeEur, fashionLogDeltaEur, baselineCtsEur, customerNetBenefitEur, d2cErosionEur,
    slaChargebackEur, policyAdvantageEur, portfolioCtsNetCostEur,
    activeSkuCount: portfolio?.activeSkuCount ?? (domainId === 'fashion_house' ? 100_000 : 1200), fixedOpexEur: FIXED_OPEX_EUR,
    profitLines, ebtEur, ebtMarginPct: round(ebtMarginPct, 2), serviceLevelPct, co2Tonnes, co2PerUnitKg,
    ...fashionExtras,
    balancedScore: calcIbpBalancedScore({
      ebtMarginPct, serviceLevelPct, peakWorkingCapitalEur: workingCapitalEur, co2PerUnitKg,
      liquidatedUnits: liquidated, forcedLiquidatedUnits: forcedLiquidated, peakHubUtilPct: constraints.peakHubUtilPct || 0, wcCapEur: coverPol.wcCapEur,
      carbonCapTonnes: logProf.carbonCorridorCapTonnes, freeCashFlowEur,
    }),
  };
}

export function summarizeIbpActor(actor, domainId = 'consumer_goods') {
  const baseSkus = getDomainPack(domainId).baseSkuCount;
  const coverPol = getDomainCoverPolicy(domainId);
  const logProf = getDomainLogisticsProfile(domainId);
  const vs = summarizeVintageMetrics(actor.vintage, domainId);
  const ebtMarginPct = actor.cumRevenueEur > 0 ? (actor.cumEbtEur / actor.cumRevenueEur) * 100 : 0;
  const serviceLevelPct = actor.cumDemand > 0 ? Math.min(100, ((actor.cumDemand - actor.cumStockouts) / actor.cumDemand) * 100) : 100;
  const co2Tonnes = actor.cumCo2Kg / 1000;
  const co2PerUnitKg = actor.cumMoved > 0 ? actor.cumCo2Kg / actor.cumMoved : 0.5;
  const canonicalChurn = Math.round(vs.lateChurnTaxEur);
  const cumFcf = actor.cashEur - 2_800_000;
  const fcfConversionRatio = actor.cumEbtEur > 0 ? cumFcf / actor.cumEbtEur : (cumFcf >= 0 ? 1 : -1);
  const balancedScore = calcIbpBalancedScore({
    ebtMarginPct, serviceLevelPct, peakWorkingCapitalEur: actor.peakWorkingCapitalEur, co2PerUnitKg,
    netFvaPp: vs.consensusFvaPp, liquidatedUnits: actor.cumLiquidated, forcedLiquidatedUnits: actor.cumForcedLiquidated ?? actor.cumLiquidated,
    peakHubUtilPct: actor.peakHubUtilPct, trust: actor.trust, wcCapEur: coverPol.wcCapEur,
    carbonCapTonnes: logProf.carbonCorridorCapTonnes, fcfConversionRatio,
  });
  const onTargetShare = actor.decisionLog.filter((d) => d.status === 'ON_TARGET').length / Math.max(1, actor.decisionLog.length);
  const avgActiveSkus = actor.monthlyLog.length > 0
    ? Math.round(actor.monthlyLog.reduce((s, r) => s + (r.activeSkuCount ?? baseSkus), 0) / actor.monthlyLog.length)
    : baseSkus;
  return {
    cashEur: Math.round(actor.cashEur), ebtEur: Math.round(actor.cumEbtEur), ebtMarginPct: round(ebtMarginPct, 2),
    peakWorkingCapitalEur: Math.round(actor.peakWorkingCapitalEur), serviceLevelPct: round(serviceLevelPct, 2),
    co2Tonnes: round(co2Tonnes, 1), co2PerUnitKg: round(co2PerUnitKg, 2), balancedScore,
    netFvaPp: vs.consensusFvaPp, netFvaEur: vs.netFvaEur,
    totalChurnTaxEur: canonicalChurn, lateChurnTaxEur: canonicalChurn,
    peakHubUtilPct: round(actor.peakHubUtilPct, 1), trust: round(actor.trust, 1),
    orgAlignment: round(clamp(actor.trust * 0.8 + onTargetShare * 20, 0, 100), 0),
    totalLiquidated: Math.round(actor.cumLiquidated), totalStockouts: Math.round(actor.cumStockouts),
    totalSlaChargebacksEur: Math.round(actor.cumSlaChargebacksEur || 0),
    totalCustomerAdvantageEur: Math.round(actor.cumCustomerAdvantageEur || 0),
    avgActiveSkus,
  };
}

const RANK_LABELS = Object.freeze({
  'S+': 'Boardroom Legend', S: 'Executive Mastery', A: 'Strong IBP Steward',
  B: 'Solid Operator', C: 'Reactive Planner', D: 'Turnaround Needed',
});

export function computeIbpRank(playerScore, botScore) {
  const diff = playerScore - botScore;
  const rank = playerScore >= 88 && diff >= 1.5 ? 'S+'
    : playerScore >= 82 && diff >= -4 ? 'S'
      : playerScore >= 75 && diff >= 2.5 ? 'S'
        : diff <= -20 || playerScore < 46 ? 'D'
          : diff <= -12 || playerScore < 60 ? 'C'
            : playerScore >= 72 ? 'A' : 'B';
  return { rank, rankLabel: RANK_LABELS[rank] };
}

export function classifyIbpArchetype(player, bot, monthlyLog, vintageSummary) {
  const n = Math.max(1, monthlyLog.length);
  const avgAir = monthlyLog.reduce((s, r) => s + (r.airChasePct || 0), 0) / n;
  const debiasMonths = monthlyLog.filter((r) => r.autoDebias).length;
  const avgSalesBias = monthlyLog.reduce((s, r) => s + (r.biasWarningPct || 0), 0) / n;
  const avgMaxAbsBias = monthlyLog.reduce((s, r) => s + Math.abs(r.maxAbsFamilyBiasPct ?? r.biasWarningPct ?? 0), 0) / n;
  const avgWeightedAbsBias = monthlyLog.reduce((s, r) => s + Math.abs(r.weightedAbsBiasPct ?? r.biasWarningPct ?? 0), 0) / n;
  const netFvaPp = vintageSummary?.consensusFvaPp ?? 0;
  const opsMitigated = monthlyLog.filter((r) => r.opsResponseId === 'rebalance_smooth' || r.opsResponseId === 'overtime_3pl').length;

  if (player.balancedScore >= 83 && player.balancedScore >= bot.balancedScore - 2 && netFvaPp >= 0) {
    return { archetype: 'IBP Maestro', archetypeTagline: 'Balanced stat fit, consensus rigor, hub flow, and PVM near the frontier.' };
  }
  if (avgAir >= 17) return { archetype: 'Air-Freight Gambler', archetypeTagline: 'Leaned heavily on air lanes to defend fill at steep cost and CO₂e.' };
  if (debiasMonths < 5 && (avgSalesBias >= 5.5 || avgMaxAbsBias >= 8.0 || avgWeightedAbsBias >= 5.0 || netFvaPp <= -2.0)) {
    return { archetype: 'Optimism Victim', archetypeTagline: 'Accepted un-debiased bias, bloating working capital and eroding FVA.' };
  }
  if (debiasMonths >= 7 && netFvaPp >= 0.5) return { archetype: 'Bias Buster', archetypeTagline: 'Audited weak commercial claims and turned consensus into positive FVA.' };
  if (player.co2PerUnitKg <= 0.65 && avgAir <= 6) return { archetype: 'Green Navigator', archetypeTagline: 'Protected carbon intensity with disciplined ocean-first pacing.' };
  if (opsMitigated >= 6 && player.peakHubUtilPct <= 104) return { archetype: 'Operations Shield', archetypeTagline: 'Absorbed hub and factory peaks early with balanced ops decisions.' };
  if (player.peakWorkingCapitalEur <= bot.peakWorkingCapitalEur * 0.94) {
    return { archetype: 'Cash-Flow Hawk', archetypeTagline: 'Kept balance-sheet working capital tight across peak seasonality.' };
  }
  if (netFvaPp <= -1.0 || player.totalLiquidated >= 12_000) {
    return { archetype: 'Optimism Victim', archetypeTagline: 'Excess forecast bias left surplus inventory and weakened Net FVA.' };
  }
  return { archetype: 'Operations Shield', archetypeTagline: 'Managed cross-functional supply and demand trade-offs across 12 MBRs.' };
}

export function buildIbpCoaching(player, bot, monthlyLog, decisionLog, vintageSummary, domainId = 'consumer_goods') {
  const isFashion = domainId === 'fashion_house' || (player?.avgActiveSkus ?? 0) > 10_000;
  const baseSkus = isFashion ? 100_000 : 1200;
  const insights = [];
  const netFvaPp = vintageSummary?.consensusFvaPp ?? 0;
  const churnTax = Math.round(vintageSummary?.lateChurnTaxEur ?? player.totalChurnTaxEur ?? 0);
  const debiasMonths = monthlyLog.filter((r) => r.autoDebias).length;
  const wcDeltaEur = player.peakWorkingCapitalEur - bot.peakWorkingCapitalEur;

  if (player.totalLiquidated >= 10_000 || wcDeltaEur > Math.max(250_000, bot.peakWorkingCapitalEur * 0.18)) {
    const wcSign = wcDeltaEur >= 0 ? '+' : '-';
    const mdHint = isFashion ? 'trigger Jan / Jul seasonal clearance & proactive AW overflow earlier' : 'trigger Oct–Dec markdowns earlier';
    insights.push(
      `Year-end liquidated ${player.totalLiquidated.toLocaleString('en-US')} excess units (peak WC €${(player.peakWorkingCapitalEur / 1_000_000).toFixed(2)}M, ${wcSign}€${Math.round(Math.abs(wcDeltaEur) / 1000).toLocaleString('en-US')}k vs computer plan). Trim biased upside and ${mdHint}.`,
    );
  }
  const avgSkus = Math.round(player.avgActiveSkus ?? player.activeSkuCount ?? baseSkus);
  const slaTotal = Math.round(player.totalSlaChargebacksEur ?? player.cumSlaChargebacksEur ?? 0);
  if (avgSkus >= baseSkus || slaTotal > 0) {
    const whyParts = [];
    if (avgSkus >= baseSkus) whyParts.push(isFashion ? '100,000 unpruned SKUs' : '1,200 unpruned SKUs');
    if (slaTotal > 0) whyParts.push(`€${Math.max(1, Math.round(slaTotal / 1000)).toLocaleString('en-US')}k Key-Account OTIF SLA chargebacks`);
    const pruneBand = isFashion ? '18–30%' : '12–20%';
    insights.push(
      `Ran with ${whyParts.join(' and ')}. Switch to Detailed view to unlock Stage 1 ${pruneBand} SKU pruning and Stage 5 Pocket-Margin LP allocation — the computer plan's core structural edge.`,
    );
  }
  const peakHub = [...monthlyLog].sort((a, b) => (b.peakHubUtilPct || 0) - (a.peakHubUtilPct || 0))[0];
  if (peakHub && peakHub.peakHubUtilPct >= 98) {
    insights.push(`${peakHub.month} pushed network hubs to ${peakHub.peakHubUtilPct.toFixed(0)}% utilization. Earlier Hub Shift and Pull-Forward smoothing lowers overtime, 3PL overflow, and stockout risk.`);
  }
  if (netFvaPp < 0 || churnTax >= 95_000) {
    const verb = netFvaPp < 0 ? 'pressed' : 'held';
    const action = debiasMonths >= 9
      ? 'Auto-Debias stayed on — dampen month-to-month consensus swings inside frozen horizons.'
      : 'Lock frozen horizons and enable Auto-Debias on weak-evidence proposals.';
    insights.push(`Late-churn taxes (€${Math.round(churnTax / 1000).toLocaleString('en-US')}k) ${verb} Net FVA to ${netFvaPp >= 0 ? '+' : ''}${netFvaPp.toFixed(1)} pp. ${action}`);
  }
  const worstAir = [...monthlyLog].sort((a, b) => (b.airOrder || 0) - (a.airOrder || 0))[0];
  if (insights.length < 3 && worstAir && worstAir.airOrder >= 5_500) {
    insights.push(`Highest air expedite occurred in ${worstAir.month} (${worstAir.airOrder.toLocaleString('en-US')} units, ${worstAir.co2Tonnes.toFixed(1)} tCO₂e). Ocean pre-build protects both EBT and carbon score.`);
  }
  const slipCount = decisionLog.filter((d) => d.status !== 'ON_TARGET').length;
  if (insights.length < 3 && slipCount >= 4) {
    insights.push(`${slipCount} of 12 MBR decisions drifted from plan. Audit Sales evidence tags in Stage 3 and align Stage 4 Ops Pushback before signing off.`);
  }
  const ebtDiff = player.ebtEur - bot.ebtEur;
  if (insights.length < 3) {
    insights.push(ebtDiff >= 0
      ? `You outperformed the computer plan by €${Math.round(ebtDiff / 1000).toLocaleString('en-US')}k EBT while keeping cross-functional alignment at ${player.orgAlignment}/100.`
      : `The computer plan led by €${Math.round(Math.abs(ebtDiff) / 1000).toLocaleString('en-US')}k EBT mainly through SKU pruning, Auto-Debias, and Pocket-Margin LP allocation.`);
  }
  if (insights.length < 3) {
    insights.push(`Net FVA ended at ${netFvaPp >= 0 ? '+' : ''}${netFvaPp.toFixed(1)} pp with ${player.serviceLevelPct.toFixed(1)}% fill rate and ${player.co2Tonnes.toFixed(1)} tCO₂e total freight emissions.`);
  }
  return insights.slice(0, 3);
}
