/**
 * ChainCraft — IBP Cycle Causal Helpers (zero dependencies)
 * Coupled 6-stage supply/constraint/customer physics, exact Ops Pushback P&L
 * reconciliation, and truthful DEC-XX attribution.
 */

import { MONTH_NAMES, SEASONALITY_WEIGHTS } from './catalog.mjs';
import { evaluateMultiConstraints } from './constraints-lp.mjs';
import { allocateCustomerSupply } from './customer-cts.mjs';
import { FASHION_SEASONALITY_WEIGHTS, getDomainCoverPolicy, getDomainLogisticsProfile, getDomainWeightedCogs } from './domain-packs.mjs';
import { evaluateFashionFlow } from './fashion-physics.mjs';
import { computeMonthPnl, computeSupplyWindow, sumFamilyUnits } from './game-eval.mjs';
import { scaleFamilyMap } from './ibp-demand-helpers.mjs';
import { clamp, round } from './rng.mjs';
import { evaluateSupplyConstraints } from './supply-network.mjs';

export { pickBotDecision } from './bot-planner.mjs';
export {
  appendHistoryRow, applyPortfolioDemand, buildActualDemand, buildSignals,
  cloneActor, cloneHistoryByFamily, computeUnifiedTrust, createActor,
  isNeutralPortfolio, normalizeDecision, resolveHorizonRmse,
  resolveRealizedDemand, scaleFamilyMap, updateActorVintageHorizons,
} from './ibp-demand-helpers.mjs';

export function resolveEffectiveShockFx(actor, shockFx = {}) {
  const pending = clamp(Number(actor?.pendingHubCapMult ?? 1.0), 0.5, 1.0);
  if (pending >= 0.9999) return shockFx;
  const baseMult = Number.isFinite(Number(shockFx?.hubCapMult)) ? Number(shockFx.hubCapMult) : 1.0;
  return { ...shockFx, hubCapMult: round(clamp(baseMult * pending, 0.5, 1.3), 4) };
}

export function buildEffectiveShock(shock, effShockFx = {}) {
  if (shock) return { ...shock, ...effShockFx };
  if (effShockFx && Number.isFinite(Number(effShockFx.hubCapMult)) && Number(effShockFx.hubCapMult) < 0.9999) {
    return { id: 'pending_hub_squeeze', title: 'Prior Sawtooth Carryover', hubCapMult: effShockFx.hubCapMult };
  }
  return null;
}

export function applyMonthInventoryRoll({ actor, monthIdx, fams, leadTimeDays, futureOcean, endOnHand, deferredArrivalUnits = 0 }) {
  const lag = Math.max(0.5, leadTimeDays / 30);
  const lo = Math.floor(lag);
  const frac = lag - lo;
  const defTotal = Math.max(0, Number(deferredArrivalUnits) || 0);
  const rawArrTot = defTotal > 0 ? fams.reduce((s, f) => s + Math.max(0, actor.pipelineByFamily[f.id][monthIdx] || 0), 0) : 0;
  let ohUsed = 0, ocUsed = 0, defUsed = 0;
  fams.forEach((fam, idx) => {
    const isLast = idx === fams.length - 1;
    const famRawArr = Math.max(0, actor.pipelineByFamily[fam.id][monthIdx] || 0);
    const famDef = defTotal > 0 ? (isLast ? defTotal - defUsed : (rawArrTot > 0 ? defTotal * (famRawArr / rawArrTot) : defTotal * fam.share)) : 0;
    defUsed += famDef;
    actor.pipelineByFamily[fam.id][monthIdx] = 0;
    if (famDef > 0 && monthIdx + 1 < actor.pipelineByFamily[fam.id].length) {
      actor.pipelineByFamily[fam.id][monthIdx + 1] = (actor.pipelineByFamily[fam.id][monthIdx + 1] || 0) + famDef;
    }
    const famOcean = isLast ? futureOcean - ocUsed : futureOcean * fam.share;
    ocUsed += famOcean;
    if (lo > 0) {
      actor.pipelineByFamily[fam.id][monthIdx + lo] = (actor.pipelineByFamily[fam.id][monthIdx + lo] || 0) + famOcean * (1 - frac);
      actor.pipelineByFamily[fam.id][monthIdx + lo + 1] = (actor.pipelineByFamily[fam.id][monthIdx + lo + 1] || 0) + famOcean * frac;
    } else actor.pipelineByFamily[fam.id][monthIdx + 1] = (actor.pipelineByFamily[fam.id][monthIdx + 1] || 0) + famOcean;
    const famOh = isLast ? endOnHand - ohUsed : endOnHand * fam.share;
    actor.onHandByFamily[fam.id] = famOh;
    ohUsed += famOh;
  });
}

/**
 * Single canonical post-supply physical & financial evaluation shared by
 * evaluatePlanPhysics, decision-context evalMarkdownPnl & simulateCounterfactualMonth.
 */
export function evaluateResolvedSupplyPnl({
  actor, monthIdx, demandByFamily, realDemandByFamily = null,
  shockFx = {}, shockObj = null, decision, constraints, portfolio,
  effLead = null, effAirScale = null, domainId = 'consumer_goods',
  weatherProfile = null, fashionFlow = null, fashionFlowFn = null,
  allocateFn = null,
}) {
  const isFashion = domainId === 'fashion_house';
  const unitCogsEur = getDomainWeightedCogs(domainId);
  const realDem = realDemandByFamily || demandByFamily;
  const runAlloc = allocateFn || ((totalDemandUnits, constrainedSupplyUnits, policy, customPriorities, portfolioMeta, dId) =>
    allocateCustomerSupply({ totalDemandUnits, constrainedSupplyUnits, policy, customPriorities, portfolioMeta, domainId: dId }));
  const lead = effLead ?? clamp((actor?.leadTimeDays ?? 34) + (shockFx.leadTimeDelta || 0), 25, 75);
  const airScale = effAirScale ?? Number(constraints.airEmissionScale ?? actor?.airEmissionScale ?? 1.0);
  const effOffloadPct = clamp((Number(decision.proactiveOffloadPct) || 0) + Math.max(0, Number(shockFx?.proactiveOffloadBoostPct) || 0), 0, 40);

  const coverPol = getDomainCoverPolicy(domainId);
  const logProf = getDomainLogisticsProfile(domainId);
  const winPlan = computeSupplyWindow({ actor, monthIdx, demandByFamily, shockFx, decision, constraints, domainId });
  const prelimAvail = isFashion ? winPlan.sellableAvailable : winPlan.physicalAvailable;
  const prelimDeliv = Math.min(prelimAvail, winPlan.baseThroughputCap);
  const prelimSales = Math.min(prelimDeliv, winPlan.demandTotal);
  const prelimWc = Math.round((Math.max(0, winPlan.physicalAvailable - prelimSales) + Math.max(0, winPlan.pipeNow) * 0.82) * unitCogsEur);
  const prelimAlloc = runAlloc(winPlan.demandTotal, prelimDeliv, decision.customerPolicy, decision.customerPriorities, portfolio, domainId);
  const prelimDsoDelta = (prelimAlloc.totals?.dsoWorkingCapDeltaEur || 0) || (prelimAlloc.waveDsoWcDeltaEur || 0);
  const multiConstraints = evaluateMultiConstraints({
    supplyFlow: constraints, portfolioMeta: portfolio,
    customerD2cShare: prelimAlloc.waveD2cShare ?? prelimAlloc.d2cShareAllocated,
    waveBatchMult: prelimAlloc.waveBatchMult ?? 1.0,
    workingCapitalEur: Math.max(0, prelimWc + prelimDsoDelta),
    wcCapEur: coverPol.wcCapEur,
    co2Tonnes: constraints.co2Tonnes, carbonBudgetTonnes: logProf.carbonCorridorCapTonnes,
    airEmissionScale: airScale, shock: shockObj,
    domainId, monthIdx, demandByFamily,
  });

  const winReal = realDemandByFamily
    ? computeSupplyWindow({ actor, monthIdx, demandByFamily: realDem, shockFx, decision, constraints, domainId })
    : winPlan;
  const effThroughputCap = Math.max(4_000, winReal.baseThroughputCap - (multiConstraints.extraCapShortfallUnits || 0));
  const deliverableSupply = Math.min(isFashion ? winReal.sellableAvailable : winReal.physicalAvailable, effThroughputCap);
  const customerAllocation = (realDemandByFamily || multiConstraints.extraCapShortfallUnits > 0)
    ? runAlloc(winReal.demandTotal, deliverableSupply, decision.customerPolicy, decision.customerPriorities, portfolio, domainId)
    : prelimAlloc;
  const effFashionFlow = isFashion
    ? (fashionFlow || (fashionFlowFn
      ? fashionFlowFn({ win: winReal, customerAllocation, effLead: lead, shockFx, proactiveOffloadPct: effOffloadPct })
      : evaluateFashionFlow({
        monthIdx, totalDemandUnits: winReal.demandTotal, onHandUnits: winReal.onHandStart,
        wholesaleShare: 0.35, proactiveOffloadPct: effOffloadPct, skuClearancePct: decision.skuClearancePct,
        tailCutPct: portfolio?.tailCutPct || 0, nonMoverStartUnits: actor?.nonMoverUnits || 0, effLeadDays: lead,
        priorProactiveOffloadPct: monthIdx > 0 ? (actor?.lastProactiveOffloadPct ?? null) : null,
        shockOffloadBoostPct: Math.max(0, Number(shockFx?.proactiveOffloadBoostPct) || 0),
        shock: shockObj, weatherProfile, demandByFamily: realDem,
      })))
    : null;
  const isSeasonalGate = monthIdx === 11 || (isFashion && monthIdx === 5);
  const projectedMetrics = computeMonthPnl({
    actor, monthIdx, demandByFamily: realDem, shockFx, decision, constraints,
    isDec: isSeasonalGate, portfolio, multiConstraints, customerAllocation, domainId, fashionFlow: effFashionFlow,
  });
  const reconciledFlow = effFashionFlow ? {
    ...effFashionFlow,
    nonMoverEndUnits: projectedMetrics.nonMoverEndUnits ?? effFashionFlow.nonMoverEndUnits,
    nonMoverStorageFeeEur: projectedMetrics.nonMoverStorageFeeEur ?? effFashionFlow.nonMoverStorageFeeEur,
    manualSpaceUtilPct: round((((projectedMetrics.nonMoverEndUnits ?? effFashionFlow.nonMoverEndUnits) + Math.round(effFashionFlow.proactiveOffloadUnits * 0.35 + effFashionFlow.reactiveOverflowUnits * 0.45)) / Math.max(1, effFashionFlow.manualStorageCap)) * 100, 1),
  } : null;
  return { multiConstraints, customerAllocation, projectedMetrics, fashionFlow: reconciledFlow };
}

/** Coupled Stage 4 + Stage 5 + Stage 6 physical & financial evaluation */
export function evaluatePlanPhysics({
  actor, monthIdx, decision, consensusByFamily, vintageConsensusUnits,
  shock, shockFx, effLead, effCarbon, effAirScale, portfolio, opsResponseId, skipPushbackOptions,
  skipGraph = false, horizonRmseUnits = 0, domainId = 'consumer_goods', fashionFlow = null, fashionFlowFn = null,
  labelPack = null,
}) {
  const effShockFx = resolveEffectiveShockFx(actor, shockFx);
  const effShockObj = buildEffectiveShock(shock, effShockFx);
  const effOffloadPct = clamp((decision.proactiveOffloadPct || 0) + Math.max(0, Number(effShockFx?.proactiveOffloadBoostPct) || 0), 0, 40);
  const supplyDemandByFamily = scaleFamilyMap(consensusByFamily, Number(effShockFx.demandMult ?? 1.0));
  const constraints = evaluateSupplyConstraints({
    consensusByFamily: supplyDemandByFamily, totalConsensusUnits: sumFamilyUnits(supplyDemandByFamily),
    onHandByFamily: actor.onHandByFamily, pipeline: actor.pipelineByFamily.core,
    leadTimeDays: effLead, airChasePct: decision.airChasePct, hubShiftPct: decision.hubShiftPct,
    pullForwardPct: decision.pullForwardPct, carbonPriceEur: effCarbon, airEmissionScale: effAirScale,
    instantAirUnits: Number(effShockFx.instantAirUnits ?? 0), shock: effShockObj,
    frozenCommitmentUnits: actor.frozenCommitmentUnits,
    prevLag1Total: actor.vintageHorizons?.[monthIdx]?.lag1 ?? null,
    prevLag2Total: actor.vintageHorizons?.[monthIdx]?.lag2 ?? null, useVintageChurn: true,
    vintageConsensusUnits, opsResponseId, skipPushbackOptions, skipGraph, portfolioMeta: portfolio,
    backlogUnits: decision.demandRegime === 'lost_sales' ? 0 : (actor.backlogUnits || 0),
    policyMaturity: decision.policyMaturity || 'default',
    monthIdx, horizonRmseUnits, domainId, proactiveOffloadPct: effOffloadPct, labelPack,
    nonMoverUnits: actor?.nonMoverUnits || 0,
  });
  const res = evaluateResolvedSupplyPnl({
    actor, monthIdx, demandByFamily: consensusByFamily, shockFx: effShockFx, shockObj: effShockObj,
    decision, constraints, portfolio, effLead, effAirScale, domainId, fashionFlow, fashionFlowFn,
  });
  return { constraints, ...res };
}

const PRACTITIONER_OPS_LABELS = Object.freeze({
  rebalance_smooth: 'Pre-Build & Rebalance DCs',
  overtime_3pl: 'Authorize Overtime & 3PL Overflow',
  air_nearshore: 'Nearshore & Air-Bridge Flex',
  ration_defer: 'Shortage Triage: Defer Promo & Cap Allocation',
});

export function reconcilePushbackOptions(baseArgs, evaluated) {
  if (!evaluated.constraints.pushbackOptions?.length) return evaluated.constraints;
  const base0 = evaluatePlanPhysics({ ...baseArgs, opsResponseId: null, skipPushbackOptions: true, skipGraph: true });
  const m = clamp(Math.trunc(Number(baseArgs.monthIdx ?? 0)), 0, 11);
  const rem = Math.max(0, 11 - m);
  const weights = baseArgs.domainId === 'fashion_house' ? FASHION_SEASONALITY_WEIGHTS : SEASONALITY_WEIGHTS;
  const nextRatio = rem > 0 ? weights[m + 1] / weights[m] : 1;
  const futOcean = (x) => Math.max(0, x.constraints.oceanUnits - x.projectedMetrics.exactSameMonthOcean);
  const pullBuilt = (x) => {
    const pPct = clamp(Number(x.constraints.selectedOpsEffects?.effectivePullForwardPct ?? baseArgs.decision?.pullForwardPct ?? 0), 0, 30);
    return x.constraints.effectiveDemand * (pPct / 100) * 0.45;
  };
  const supplyFlow = (x) => futOcean(x) + x.projectedMetrics.exactSameMonthOcean + x.constraints.airUnits + x.constraints.nearshoreUnits + pullBuilt(x);
  const baseFut = futOcean(base0), baseFlowTot = supplyFlow(base0), pm0 = base0.projectedMetrics;
  const isFashion = baseArgs.domainId === 'fashion_house';
  const explosionWos = getDomainCoverPolicy(baseArgs.domainId).explosionWos;
  const isSeasonalGate = m === 11 || (isFashion && m === 5);
  const inGateWindow = (m >= 9) || (isFashion && m >= 3 && m <= 5);
  const nextWeeklyDem = Math.max(1, (pm0.demandUnits * nextRatio) / 4.33);
  const projEndWos0 = ((Number(pm0.endOnHand) || 0) + (isSeasonalGate ? (Number(pm0.liquidatedUnits) || 0) : 0)) / nextWeeklyDem;
  const baseGross = pm0.revenueEur - pm0.cogsEur - pm0.stockoutPenaltyEur;

  const pushbackOptions = evaluated.constraints.pushbackOptions.map((opt) => {
    const sub = evaluatePlanPhysics({ ...baseArgs, opsResponseId: opt.id, skipPushbackOptions: true, skipGraph: true });
    const pmS = sub.projectedMetrics;
    const ebtDeltaEur = pmS.ebtEur - pm0.ebtEur;
    const fillRateDeltaPp = round(pmS.serviceLevelPct - pm0.serviceLevelPct, 1);
    const co2DeltaTonnes = round(pmS.co2Tonnes - pm0.co2Tonnes, 1);
    const hubPeakAfterPct = round(sub.constraints.peakHubUtilPct, 1);
    const isRation = opt.id === 'ration_defer';
    const flowDelta = supplyFlow(sub) - baseFlowTot;
    const pipelineDeltaUnits = isRation ? Math.round(Math.min(futOcean(sub) - baseFut, flowDelta)) : Math.round(Math.max(0, flowDelta));
    const liqDrop = Math.max(0, (pm0.liquidatedUnits || 0) - (pmS.liquidatedUnits || 0));
    const extraFakeSold = isRation ? Math.max(0, (pmS.unitsSold || 0) - (pm0.unitsSold || 0)) : 0;
    const realLiqSaved = Math.max(0, liqDrop - extraFakeSold);
    const hasDeepGlut = (inGateWindow && projEndWos0 >= explosionWos) || (isSeasonalGate && realLiqSaved >= 1_500);
    const phantomOpsRebate = isRation ? Math.max(0, pm0.opsResponseCostEur - pmS.opsResponseCostEur) : 0;
    const subGross = pmS.revenueEur - pmS.cogsEur - pmS.stockoutPenaltyEur;
    const liqSavingEur = Math.max(0, (pm0.liquidationLossEur || 0) - (pmS.liquidationLossEur || 0));
    const phantomFakeSaleLiq = (isRation && extraFakeSold > 0 && liqDrop > 0) ? Math.round(liqSavingEur * clamp(extraFakeSold / liqDrop, 0, 1)) : 0;
    const phantomCapCredit = isRation ? Math.max(0, subGross - baseGross) + Math.max(0, pm0.portfolioCtsNetCostEur - pmS.portfolioCtsNetCostEur) + phantomFakeSaleLiq : 0;
    const cleanCashDelta = ebtDeltaEur - phantomOpsRebate - phantomCapCredit;
    const pipeStarveDragEur = (isRation && !hasDeepGlut && pipelineDeltaUnits < 0)
      ? Math.round(Math.abs(pipelineDeltaUnits) * (rem > 0 ? 7.2 * clamp(nextRatio, 0.85, 1.35) : 5.6)) : 0;
    const trustValEur = opt.trustDelta < 0 ? -Math.round(Math.abs(opt.trustDelta) * (2_600 + rem * 200)) : Math.round(opt.trustDelta * 650);
    const netEnterpriseDeltaEur = Math.round(cleanCashDelta - pipeStarveDragEur + trustValEur);
    const practitionerLabel = PRACTITIONER_OPS_LABELS[opt.id] || opt.practitionerLabel || opt.label;
    return {
      ...opt, practitionerLabel, displayLabel: practitionerLabel, ebtDeltaEur, fillRateDeltaPp, co2DeltaTonnes,
      hubPeakAfterPct, pipelineDeltaUnits, pipeStarveDragEur, trustValEur, netEnterpriseDeltaEur,
      isPipelineStarving: isRation && pipeStarveDragEur >= 8_000,
      effects: { ...opt.effects, hubPeakAfterPct, fillRateDeltaPp, co2DeltaTonnes },
    };
  });
  return { ...evaluated.constraints, pushbackOptions };
}

export function buildDecisionPostMortem({
  monthIdx, decision, consensus, constraints, multiConstraints = null, projectedMetrics, realized, actualByFam,
}) {
  const actualTotal = sumFamilyUnits(actualByFam);
  const demGapPct = Math.abs(actualTotal - consensus.totalConsensusUnits) / Math.max(1, consensus.totalConsensusUnits);
  const deltaEbtEur = realized.ebtEur - projectedMetrics.ebtEur;
  const ebtMissThresh = Math.max(45_000, Math.round(Math.abs(projectedMetrics.ebtEur) * 0.15));
  const hubBreach = constraints.peakHubUtilPct >= 105 && constraints.overflowUnits > 0;
  const hubAbsorbed3pl = constraints.peakHubUtilPct >= 105 && constraints.absorbed3plUnits > 0;
  const millBreach = constraints.factoryUtilPct >= 105 && constraints.overtimeUnits > 0;
  const topBtl = multiConstraints?.topBottleneck || null;

  const status = demGapPct > 0.14 ? 'DEMAND_SURPRISE'
    : (realized.stockoutUnits >= 4_500 && deltaEbtEur < 0) || (hubBreach && deltaEbtEur < -20_000) ? 'EXECUTION_SLIP'
      : deltaEbtEur < -ebtMissThresh ? 'COST_DRIFT' : 'ON_TARGET';

  let note;
  if (status === 'ON_TARGET') {
    const suffix = hubAbsorbed3pl ? ', 3PL absorbed' : '';
    note = `Executed within bounds (${realized.serviceLevelPct}% fill, ${Math.round(constraints.peakHubUtilPct)}% hub peak${suffix}).`;
  } else if (status === 'DEMAND_SURPRISE') {
    note = `Actual demand diverged ${(demGapPct * 100).toFixed(1)}% vs consensus.`;
  } else if (status === 'EXECUTION_SLIP') {
    if (decision.opsResponseId === 'ration_defer') {
      note = `Wholesale rationing drove ${realized.stockoutUnits.toLocaleString('en-US')} unmet units (hub ${Math.round(constraints.peakHubUtilPct)}%).`;
    } else if (topBtl && topBtl.isBinding && topBtl.id !== 'factory_hours' && topBtl.id !== 'dc_pallets' && realized.stockoutUnits > 0) {
      note = `${topBtl.shortLabel} (${Math.round(topBtl.utilPct)}%) bottleneck left ${realized.stockoutUnits.toLocaleString('en-US')} unmet units (fill ${realized.serviceLevelPct}%).`;
    } else if (hubBreach) {
      note = `Hub overflow drove ${constraints.overflowUnits.toLocaleString('en-US')} excess units at ${Math.round(constraints.peakHubUtilPct)}% DC peak.`;
    } else if ((millBreach || (topBtl?.id === 'factory_hours' && topBtl.isBinding)) && realized.stockoutUnits > 0) {
      note = `Factory cap pressure left ${realized.stockoutUnits.toLocaleString('en-US')} unmet units (hub ${Math.round(constraints.peakHubUtilPct)}%).`;
    } else if (topBtl && realized.stockoutUnits > 0) {
      note = `${topBtl.shortLabel} (${Math.round(topBtl.utilPct)}%) constraint left ${realized.stockoutUnits.toLocaleString('en-US')} unmet units (fill ${realized.serviceLevelPct}%).`;
    } else {
      note = `Peak demand surge left ${realized.stockoutUnits.toLocaleString('en-US')} unmet units (hub ${Math.round(constraints.peakHubUtilPct)}%, fill ${realized.serviceLevelPct}%).`;
    }
  } else {
    note = `Realized EBT trailed plan by €${Math.round(Math.abs(deltaEbtEur) / 1000).toLocaleString('en-US')}k (${realized.serviceLevelPct}% fill, ${Math.round(constraints.peakHubUtilPct)}% hub).`;
  }

  const mNames = decision?.monthNames || MONTH_NAMES;
  return {
    id: `DEC-${String(monthIdx + 1).padStart(2, '0')}`, monthIdx, month: mNames[monthIdx],
    modelId: decision.modelId, salesWeightPct: decision.salesWeightPct, autoDebias: decision.autoDebias,
    opsResponseId: decision.opsResponseId || 'none', projectedEbtEur: projectedMetrics.ebtEur,
    realizedEbtEur: realized.ebtEur, deltaEbtEur, projectedFillPct: projectedMetrics.serviceLevelPct,
    realizedFillPct: realized.serviceLevelPct, status, note,
  };
}
