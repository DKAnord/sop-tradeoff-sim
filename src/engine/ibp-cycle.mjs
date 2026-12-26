/**
 * ChainCraft — Full 6-Stage Monthly Enterprise IBP Control Tower Cycle Engine
 * Orchestrates Portfolio & SKU Rationalization, Statistical Arena, Sales Consensus,
 * 4-Tier Supply Network + 5-Constraint Shadow-Price Tower, Customer Tier CTS Allocation,
 * Zero-Plug PVM Bridge, C-Suite Debate, Vintage FVA, DEC-XX Log, and Shadow OR Bot.
 */

import { ANNUAL_BASE_UNITS, FAMILIES, FAMILY_BY_ID, FAMILY_IDS, MONTH_NAMES, SEASONALITY_WEIGHTS } from './catalog.mjs';
import { DEFAULT_CUSTOMER_PRIORITIES, allocateCustomerSupply } from './customer-cts.mjs';
import { IBP_RESEARCH_NOTES, buildDecisionContext, getResearchNote } from './decision-context.mjs';
import { computeConsensusDemand, generateSalesInputs } from './demand-consensus.mjs';
import { getDomainCoverPolicy, getDomainLogisticsProfile, getDomainPack, getDomainWeightedCogs, resolveDomainId } from './domain-packs.mjs';
import { computeWeatherProfile, evaluateFashionFlow, reconcileFashionNonMovers } from './fashion-physics.mjs';
import { computeZeroPlugBridge, runExecutiveDebate } from './finance-bridge.mjs';
import { generateDemandHistory, runForecastArena } from './forecast-models.mjs';
import {
  BACKORDER_FEE_PER_UNIT_MO, MARKDOWN_ACTIONS, buildBudgetBaseline, buildIbpCoaching, classifyIbpArchetype, computeIbpRank,
  computeMonthPnl, computeSupplyWindow, sumActorPipeline, sumFamilyUnits, summarizeIbpActor, trimActorPipeline,
} from './game-eval.mjs';
import {
  appendHistoryRow, applyMonthInventoryRoll, applyPortfolioDemand, buildActualDemand, buildDecisionPostMortem, buildEffectiveShock, buildSignals, cloneActor,
  cloneHistoryByFamily, computeUnifiedTrust, createActor, evaluatePlanPhysics, normalizeDecision, pickBotDecision,
  reconcilePushbackOptions, resolveEffectiveShockFx, resolveHorizonRmse, resolveRealizedDemand, updateActorVintageHorizons,
} from './ibp-helpers.mjs';
import { computeEconomicServiceTarget, computeRegimeOrderJumpDemo } from './inventory-science.mjs';
import { evaluatePortfolioPolicy, evaluateSleeperBreakout } from './portfolio-engine.mjs';
import { buildScenarioRunSchedule } from './probabilistic-run.mjs';
import { clamp, round } from './rng.mjs';
import { getScenario, getShockForMonth } from './shocks.mjs';
import { attributeTurnDecisions } from './turn-attribution.mjs';
import { realizeMonthVintage, recordCycleVintage, summarizeVintageMetrics } from './vintage-fva.mjs';

export { MARKDOWN_ACTIONS, MONTH_NAMES, FAMILY_BY_ID, IBP_RESEARCH_NOTES, buildDecisionContext, getResearchNote };

const OPS_LABELS = Object.freeze({
  overtime_3pl: 'Approve Overtime & 3PL Overflow', air_nearshore: 'Activate Air-Chase & Nearshore Flex',
  rebalance_smooth: 'Rebalance Hubs & Pull-Forward Peak', ration_defer: 'Ops Pushback: Ration Wholesale & Defer Promo',
});

function getArenaAndShock(game) {
  const m = Math.min(11, game.monthIndex);
  const shock = getShockForMonth(game.scenario, m);
  const arena = game.currentArena || runForecastArena({
    historyByFamily: game.historyByFamily, promoSignals: game.promoSignals, macroSignals: game.macroSignals,
    monthIdx: m, volatilityPct: game.scenario.effectiveVolatility ?? game.scenario.baseVolatility, seed: game.seed,
    leadTimeDays: game.human?.leadTimeDays ?? game.scenario?.baseLeadTimeDays ?? 34,
    domainId: game.domainId || 'consumer_goods',
  });
  return { shock, arena };
}

function evalStagePreview(game, actor, arena, shock, rawDecision, includeDebate) {
  const domainId = game.domainId || 'consumer_goods';
  const isFashion = domainId === 'fashion_house';
  const decision = normalizeDecision(rawDecision, arena, shock);
  const rawModel = arena.models.find((m) => m.id === decision.modelId) || arena.models[0];
  const rawSalesInputs = generateSalesInputs({
    statByFamily: rawModel.forecastByFamily, monthIdx: game.monthIndex,
    scenarioId: game.scenario.id, shock, seed: game.seed, domainId, labelPack: game.labelPack || null,
  });
  const budgetUnits = game.budgetBaseline[game.monthIndex]?.unitsSold ?? null;
  const rawConsensus = computeConsensusDemand({
    statByFamily: rawModel.forecastByFamily, proposals: rawSalesInputs.proposals,
    salesWeightPct: decision.salesWeightPct, familyWeights: decision.familyWeights,
    autoDebias: decision.autoDebias, auditedIds: decision.auditedIds, currentTrust: actor.trust,
    budgetUnits, blindConsensus: decision.blindConsensus,
    domainId, scenarioId: game.scenario.id, labelPack: game.labelPack || null,
  });
  const portfolio = evaluatePortfolioPolicy({
    tailCutPct: decision.tailCutPct, npiGate: decision.npiGate, prepackRatio: decision.prepackRatio,
    baseDemandByFamily: rawConsensus.consensusByFamily, priorCommittedCutPct: actor.committedTailCutPct || 0,
    tailExitPace: decision.tailExitPace, priorExitQueue: actor.tailExitQueue || [],
    priorPrepackRatio: game.monthIndex > 0 ? (actor.lastPrepackRatio ?? null) : null,
    priorNpiGate: game.monthIndex > 0 ? (actor.lastNpiGate ?? null) : null,
    seed: game.seed, monthIdx: game.monthIndex, scenarioId: game.scenario.id, domainId,
  });
  const {
    arena: scaledArena, selectedModel, salesInputs, consensus: baseConsensus, statByFamily, salesByFamily,
  } = applyPortfolioDemand({
    rawConsensus, arena, selectedModel: rawModel, salesInputs: rawSalesInputs,
    portfolio, decision, currentTrust: actor.trust, budgetUnits,
    domainId, scenarioId: game.scenario.id, labelPack: game.labelPack || null,
  });

  const shockOpt = shock ? shock.options.find((o) => o.id === decision.shockOptionId) || shock.options[0] : null;
  const shockFx = shockOpt?.effects || {};
  const effLead = clamp(actor.leadTimeDays + (shockFx.leadTimeDelta || 0), 25, 75);
  const effCarbon = shockFx.carbonPriceSet ?? shockFx.carbonPriceEur ?? actor.carbonPriceEur;
  const effAirScale = clamp(Number(shockFx.airDistanceScale ?? actor.airEmissionScale ?? 1.0), 0.5, 1.5);
  const horizonRmseUnits = resolveHorizonRmse(selectedModel);
  const fashionFlowFn = isFashion ? ({ win, effLead: fLead, shockFx: fFx, proactiveOffloadPct: fOffload }) => evaluateFashionFlow({
    monthIdx: game.monthIndex, totalDemandUnits: win.demandTotal, onHandUnits: win.onHandStart,
    wholesaleShare: 0.35, proactiveOffloadPct: fOffload ?? decision.proactiveOffloadPct, skuClearancePct: decision.skuClearancePct,
    tailCutPct: portfolio.tailCutPct, nonMoverStartUnits: actor.nonMoverUnits || 0, effLeadDays: fLead,
    priorProactiveOffloadPct: game.monthIndex > 0 ? (actor.lastProactiveOffloadPct ?? null) : null,
    shockOffloadBoostPct: Math.max(0, Number(fFx?.proactiveOffloadBoostPct) || 0),
    shock: buildEffectiveShock(shock, fFx), weatherProfile: game.weatherProfile,
    demandByFamily: baseConsensus.consensusByFamily,
  }) : null;

  const physArgs = {
    actor, monthIdx: game.monthIndex, decision, consensusByFamily: baseConsensus.consensusByFamily,
    vintageConsensusUnits: baseConsensus.totalConsensusUnits, shock, shockFx, effLead, effCarbon, effAirScale, portfolio,
    horizonRmseUnits, domainId, fashionFlowFn, labelPack: game.labelPack || null,
  };
  const evaluated = evaluatePlanPhysics({
    ...physArgs, opsResponseId: decision.opsResponseId, skipPushbackOptions: !includeDebate,
  });
  const constraints = includeDebate ? reconcilePushbackOptions(physArgs, evaluated) : evaluated.constraints;
  const { multiConstraints, customerAllocation, projectedMetrics, fashionFlow } = evaluated;
  const trustInfo = computeUnifiedTrust({
    currentTrust: actor.trust, rawConsensus: baseConsensus, constraints, portfolio, customerAllocation,
  });
  const consensus = { ...baseConsensus, ...trustInfo, nextTrust: trustInfo.projectedTrust };

  const bridge = computeZeroPlugBridge({ budgetBaseline: game.budgetBaseline[game.monthIndex], planMetrics: projectedMetrics });
  const debate = includeDebate
    ? runExecutiveDebate({
      planMetrics: projectedMetrics, constraints, consensusMeta: consensus, bridge, domainId,
      projectPackageFn: (patch) => {
        const sub = evalStagePreview(game, actor, arena, shock, { ...decision, ...patch }, false);
        return {
          projectedEbtEur: sub.projectedMetrics.ebtEur, projectedHubPeakPct: sub.constraints.peakHubUtilPct,
          projectedFillPct: sub.projectedMetrics.serviceLevelPct, projectedCo2Tonnes: sub.projectedMetrics.co2Tonnes,
          projectedScore: sub.projectedMetrics.balancedScore,
        };
      },
    })
    : null;
  return {
    arena: scaledArena, decision, portfolio, selectedModel, salesInputs, consensus, statByFamily, salesByFamily,
    constraints, multiConstraints, customerAllocation, projectedMetrics, fashionFlow, bridge, debate, shockOpt, shockFx,
  };
}

/** Initialize a fresh 12-Month 6-Stage Enterprise IBP Control Tower session */
export function createIbpGame({ scenarioId = 'balanced_year', seed = null, domainId = null } = {}) {
  const resolvedDomain = resolveDomainId({ domainId, scenarioId });
  const pack = getDomainPack(resolvedDomain);
  const baseScenario = getScenario(scenarioId);
  const resolvedSeed = Number.isFinite(Number(seed)) && seed !== null && seed !== ''
    ? Math.round(Number(seed)) : baseScenario.defaultSeed;
  const sched = buildScenarioRunSchedule(baseScenario, resolvedSeed);
  const effVol = sched.isBenchmarkSeed
    ? sched.baseVolatility
    : clamp(sched.baseVolatility * (sched.marketRegime?.volMult ?? 1), 6, 55);
  const scenario = { ...sched, effectiveVolatility: effVol };
  const weatherProfile = resolvedDomain === 'fashion_house' ? computeWeatherProfile(resolvedSeed, baseScenario.id) : null;
  const historyByFamily = generateDemandHistory(resolvedSeed, effVol, resolvedDomain);
  const { promoSignals, macroSignals } = buildSignals(resolvedSeed);
  const rawActual = buildActualDemand({
    scenario, promoSignals, macroSignals, seed: resolvedSeed, volPct: effVol,
    domainId: resolvedDomain, weatherProfile,
  });
  const driftMult = scenario.isBenchmarkSeed ? 1 : 1 + (scenario.marketRegime?.demandDriftPct ?? 0) / 100;
  const actualByFamily = driftMult !== 1
    ? rawActual.map((row) => Object.fromEntries(FAMILY_IDS.map((fid) => [fid, Math.max(2_000, Math.round(row[fid] * driftMult))])))
    : rawActual;
  const currentArena = runForecastArena({
    historyByFamily, promoSignals, macroSignals, monthIdx: 0, volatilityPct: effVol, seed: resolvedSeed,
    leadTimeDays: baseScenario.baseLeadTimeDays, domainId: resolvedDomain,
  });
  const annualBase = pack.annualBaseUnits || ANNUAL_BASE_UNITS;
  const coverPol = getDomainCoverPolicy(resolvedDomain);
  const initBaseMonthly = resolvedDomain === 'fashion_house'
    ? (annualBase / 12) * ((pack.seasonalityWeights[0] + 1.0) * 0.5)
    : (annualBase / 12) * pack.seasonalityWeights[0];
  const initOnHand = Math.round(initBaseMonthly * coverPol.initOnHandMonths);
  return {
    domainId: resolvedDomain, monthNames: pack.monthNames, seasonalityWeights: pack.seasonalityWeights, weatherProfile,
    scenario, seed: resolvedSeed, monthIndex: 0, finished: false, historyByFamily,
    botHistoryByFamily: cloneHistoryByFamily(historyByFamily), promoSignals, macroSignals,
    actualByFamily, budgetBaseline: buildBudgetBaseline(scenario), currentArena,
    human: createActor(scenario, initOnHand, resolvedDomain), bot: createActor(scenario, initOnHand, resolvedDomain),
    monthResults: [], review: null,
  };
}

/** Default safe monthly decision (used by Executive Simple Mode & tests) */
export function getDefaultMonthDecision(game) {
  const { shock, arena } = getArenaAndShock(game);
  return {
    modelId: arena.recommendedModelId, salesWeightPct: 40, familyWeights: {}, autoDebias: false,
    auditedIds: [], opsResponseId: null, airChasePct: 0, hubShiftPct: 0,
    pullForwardPct: 0, markdownAction: 'hold', shockOptionId: shock?.options[0]?.id ?? null,
    tailCutPct: Math.round(game.human?.plannedTailCutPct ?? game.human?.committedTailCutPct ?? 0),
    tailExitPace: 'phased_2m', npiGate: 'full_launch', prepackRatio: 'balanced_packs',
    customerPolicy: 'fair_share', customerPriorities: { ...DEFAULT_CUSTOMER_PRIORITIES },
    censoredHistory: false, blindConsensus: false, demandRegime: 'lost_sales', policyMaturity: 'default',
    proactiveOffloadPct: 0, skuClearancePct: 0,
  };
}

/** Live side-effect-free preview powering ALL 6 IBP stages & Executive Simple Mode */
export function previewMonthPlan(game, decision = {}) {
  const m = Math.min(11, game.monthIndex);
  const mNames = game.monthNames || MONTH_NAMES;
  const isFashion = game.domainId === 'fashion_house';
  const { shock, arena } = getArenaAndShock(game);
  const p = evalStagePreview(game, game.human, arena, shock, decision, true);
  const botHist = (game.human.censoredMonthsCount || 0) > 0 && game.botHistoryByFamily ? game.botHistoryByFamily : null;
  const botArena = botHist ? runForecastArena({ historyByFamily: botHist, promoSignals: game.promoSignals, macroSignals: game.macroSignals, monthIdx: m, volatilityPct: game.scenario.effectiveVolatility ?? game.scenario.baseVolatility, seed: game.seed, leadTimeDays: game.bot.leadTimeDays, domainId: game.domainId || 'consumer_goods' }) : arena;
  const b = evalStagePreview(game, game.bot, botArena, shock, pickBotDecision(game, game.bot, shock, game.domainId, botArena), false);
  const logProf = getDomainLogisticsProfile(game.domainId || 'consumer_goods');
  const economicTarget = computeEconomicServiceTarget({
    demandRegime: p.decision.demandRegime, leadTimeDays: game.human.leadTimeDays,
    unitAspEur: game.budgetBaseline[m]?.avgAspEur ?? 41, unitCogsEur: getDomainWeightedCogs(game.domainId || 'consumer_goods'),
    annualWacc: logProf.annualWacc, holdingFeePerUnitMo: logProf.holdingFeePerUnitMo, stockoutPenaltyEur: 6.5, backorderCostPerUnitMo: BACKORDER_FEE_PER_UNIT_MO,
  });
  const orderJumpDemo = computeRegimeOrderJumpDemo({
    baseDemand: 100, spikeUnits: 65, initialStock: 100, demandRegime: p.decision.demandRegime,
  });
  const fashionTelemetry = isFashion ? {
    seasonTag: p.fashionFlow?.seasonTag ?? (m <= 5 ? 'AW' : 'SS'),
    bindingMode: p.fashionFlow?.bindingMode ?? 'balanced',
    fashionFlow: p.fashionFlow,
    faceVsAllIn: p.projectedMetrics.faceVsAllIn ?? null,
    weatherProfile: game.weatherProfile ?? null,
    monthNames: mNames,
  } : null;
  const resultObj = {
    monthIdx: m, monthLabel: mNames[m], scenario: game.scenario, shock, shockFx: p.shockFx, arena: p.arena,
    portfolio: p.portfolio, selectedModel: p.selectedModel, salesInputs: p.salesInputs, consensus: p.consensus,
    constraints: p.constraints, multiConstraints: p.multiConstraints, customerAllocation: p.customerAllocation,
    bridge: p.bridge, debate: p.debate, projectedMetrics: p.projectedMetrics,
    fashionTelemetry,
    inventoryScience: {
      demandRegime: p.decision.demandRegime,
      policyMaturity: p.decision.policyMaturity,
      economicTarget,
      orderJumpDemo,
      backlogCarryUnits: Math.round(game.human.backlogUnits || 0),
      censoredMonthsCount: game.human.censoredMonthsCount || 0,
      cumulativeLostSignalUnits: Math.round(game.human.cumulativeLostSignalUnits || 0),
    },
    botPreview: {
      decision: b.decision, ebtEur: b.projectedMetrics.ebtEur, serviceLevelPct: b.projectedMetrics.serviceLevelPct,
      co2Tonnes: b.projectedMetrics.co2Tonnes, peakHubUtilPct: b.constraints.peakHubUtilPct,
      balancedScore: b.projectedMetrics.balancedScore, cumEbtEur: Math.round(game.bot.cumEbtEur + b.projectedMetrics.ebtEur),
    },
    decisionSummary: p.decision,
  };
  resultObj.decisionContext = buildDecisionContext(game, resultObj, p.decision);
  return resultObj;
}

function advanceActor(game, actorIn, arena, shock, rawDecision) {
  const m = game.monthIndex;
  const domainId = game.domainId || 'consumer_goods';
  const isFashion = domainId === 'fashion_house';
  const mNames = game.monthNames || MONTH_NAMES;
  const fams = isFashion ? getDomainPack('fashion_house').families : FAMILIES;
  const actor = cloneActor(actorIn);
  const {
    decision, portfolio, selectedModel, consensus, statByFamily, salesByFamily,
    constraints, multiConstraints, projectedMetrics, shockOpt, shockFx,
  } = evalStagePreview(game, actor, arena, shock, rawDecision, false);
  const actualByFam = resolveRealizedDemand({
    rawActualByFam: game.actualByFamily[m],
    rawStatByFam: selectedModel.rawForecastByFamily ?? selectedModel.forecastByFamily,
    portfolio,
  });
  const effShockFx = resolveEffectiveShockFx(actor, shockFx);
  const effOffloadPct = clamp((decision.proactiveOffloadPct || 0) + Math.max(0, Number(effShockFx?.proactiveOffloadBoostPct) || 0), 0, 40);
  const winReal = computeSupplyWindow({ actor, monthIdx: m, demandByFamily: actualByFam, shockFx: effShockFx, decision, constraints, domainId });
  const effCapReal = Math.max(4_000, winReal.baseThroughputCap - (multiConstraints.extraCapShortfallUnits || 0));
  const realizedCustomerAlloc = allocateCustomerSupply({
    totalDemandUnits: winReal.demandTotal, constrainedSupplyUnits: Math.min(isFashion ? winReal.sellableAvailable : winReal.physicalAvailable, effCapReal),
    policy: decision.customerPolicy, customPriorities: decision.customerPriorities, portfolioMeta: portfolio, domainId,
  });
  const realLead = clamp(actor.leadTimeDays + (effShockFx.leadTimeDelta || 0), 25, 75);
  const rawFashionFlow = isFashion ? evaluateFashionFlow({
    monthIdx: m, totalDemandUnits: winReal.demandTotal, onHandUnits: winReal.onHandStart,
    wholesaleShare: 0.35, proactiveOffloadPct: effOffloadPct, skuClearancePct: decision.skuClearancePct,
    tailCutPct: portfolio.tailCutPct, nonMoverStartUnits: actor.nonMoverUnits || 0, effLeadDays: realLead,
    priorProactiveOffloadPct: m > 0 ? (actor.lastProactiveOffloadPct ?? null) : null,
    shockOffloadBoostPct: Math.max(0, Number(effShockFx?.proactiveOffloadBoostPct) || 0),
    shock: buildEffectiveShock(shock, effShockFx), weatherProfile: game.weatherProfile,
    demandByFamily: actualByFam,
  }) : null;
  const realized = computeMonthPnl({
    actor, monthIdx: m, demandByFamily: actualByFam, shockFx: effShockFx, decision, constraints,
    isDec: m === 11 || (isFashion && m === 5), portfolio, multiConstraints, customerAllocation: realizedCustomerAlloc,
    domainId, fashionFlow: rawFashionFlow,
  });
  const fashionFlow = rawFashionFlow ? {
    ...rawFashionFlow,
    nonMoverEndUnits: realized.nonMoverEndUnits ?? rawFashionFlow.nonMoverEndUnits,
    nonMoverStorageFeeEur: realized.nonMoverStorageFeeEur ?? rawFashionFlow.nonMoverStorageFeeEur,
    manualSpaceUtilPct: round((((realized.nonMoverEndUnits ?? rawFashionFlow.nonMoverEndUnits) + Math.round(rawFashionFlow.proactiveOffloadUnits * 0.35 + rawFashionFlow.reactiveOverflowUnits * 0.45)) / Math.max(1, rawFashionFlow.manualStorageCap)) * 100, 1),
  } : null;
  if (isFashion && fashionFlow) {
    actor.nonMoverUnits = realized.nonMoverEndUnits ?? reconcileFashionNonMovers({
      nonMoverStart: actor.nonMoverUnits || 0, proactiveClearedUnits: realized.proactiveClearedUnits || 0,
      forcedLiquidatedUnits: realized.forcedLiquidatedUnits || 0, newNonMoverInflowUnits: fashionFlow.newNonMoverInflowUnits || 0,
      endOnHand: realized.exactEndOnHand,
    });
  }

  const baseLt = game.scenario.baseLeadTimeDays;
  if (shockFx.leadTimeDelta) {
    actor.leadTimeDays = clamp(actor.leadTimeDays + shockFx.leadTimeDelta, 25, 75);
  } else if (actor.leadTimeDays > baseLt) {
    const recover = Math.max(3, Math.round((actor.leadTimeDays - baseLt) * 0.35));
    actor.leadTimeDays = Math.max(baseLt, actor.leadTimeDays - recover);
  }
  if (shockFx.carbonPriceSet || shockFx.carbonPriceEur) actor.carbonPriceEur = shockFx.carbonPriceSet ?? shockFx.carbonPriceEur;
  if (shockFx.airDistanceScale) actor.airEmissionScale = clamp(Number(shockFx.airDistanceScale), 0.5, 1.5);
  if (shockFx.warehouseFactorSet) actor.warehouseFactor = shockFx.warehouseFactorSet;

  // Exact per-family inventory, deferral & pipeline conservation (zero rounding drift).
  applyMonthInventoryRoll({
    actor, monthIdx: m, fams, leadTimeDays: actor.leadTimeDays,
    futureOcean: Math.max(0, constraints.oceanUnits - realized.exactSameMonthOcean),
    endOnHand: realized.exactEndOnHand, deferredArrivalUnits: realized.deferredArrivalUnits || 0,
  });
  actor.pendingHubCapMult = clamp(Number(shockFx.nextMonthHubCapMult ?? 1.0), 0.5, 1.0);
  const trimReq = Math.max(0, Number(shockFx.trimPipelineUnits || 0));
  if (trimReq > 0) {
    actor.cumTrimmed += trimActorPipeline(actor, m, trimReq);
  }

  const vEntry = recordCycleVintage(actor.vintage, {
    monthIdx: m, statByFamily, salesByFamily,
    consensusByFamily: consensus.consensusByFamily,
    prevLag1Total: actor.vintageHorizons?.[m]?.lag1 ?? null, prevLag2Total: actor.vintageHorizons?.[m]?.lag2 ?? null,
    p10Total: selectedModel.p10Total ?? null,
    p50Total: selectedModel.p50Total ?? null,
    p90Total: selectedModel.p90Total ?? null,
    domainId,
  });
  const realizedVintage = realizeMonthVintage(actor.vintage, { monthIdx: m, actualByFamily: actualByFam, domainId });

  const commitTrust = computeUnifiedTrust({
    currentTrust: actorIn.trust, rawConsensus: consensus, constraints, portfolio, customerAllocation: realizedCustomerAlloc,
  });
  const { opsTrustDelta, portfolioTrustDelta, customerTrustDelta } = commitTrust;

  actor.backlogUnits = realized.nextBacklogUnits || 0;
  updateActorVintageHorizons(actor, m, selectedModel, selectedModel.totalUnits > 0 ? consensus.totalConsensusUnits / selectedModel.totalUnits : 1);
  actor.prevLag2Total = actor.prevLag1Total; actor.prevLag1Total = consensus.totalConsensusUnits;
  actor.frozenCommitmentUnits = Math.round(constraints.plannedOrderUnits * 0.90);
  actor.trust = commitTrust.projectedTrust;
  actor.cashEur += realized.freeCashFlowEur;
  actor.prevWorkingCapitalEur = realized.workingCapitalEur;
  actor.cumOrdered += constraints.oceanUnits + constraints.airUnits + constraints.nearshoreUnits + realized.exactInstantAir;
  actor.cumRevenueEur += realized.revenueEur;
  actor.cumEbtEur += realized.ebtEur;
  actor.cumDemand += realized.freshDemandUnits ?? realized.demandUnits;
  actor.cumStockouts += realized.freshShortfallUnits ?? realized.stockoutUnits;
  actor.cumSold += realized.exactSold;
  actor.cumLiquidated += realized.exactLiquidated;
  actor.cumMoved += constraints.oceanUnits + constraints.airUnits + constraints.nearshoreUnits + realized.exactInstantAir;
  actor.cumCo2Kg += realized.co2Tonnes * 1000;
  actor.cumChurnTaxEur += vEntry.lateChurnTaxEur;
  actor.cumSlaChargebacksEur = (actor.cumSlaChargebacksEur || 0) + realized.slaChargebackEur;
  actor.cumCustomerAdvantageEur = (actor.cumCustomerAdvantageEur || 0) + realized.policyAdvantageEur;
  if (realized.workingCapitalEur > actor.peakWorkingCapitalEur) actor.peakWorkingCapitalEur = realized.workingCapitalEur;
  if (constraints.peakHubUtilPct > actor.peakHubUtilPct) actor.peakHubUtilPct = constraints.peakHubUtilPct;

  const effDecision = portfolio.targetTailCutPct !== decision.tailCutPct
    ? { ...decision, tailCutPct: portfolio.targetTailCutPct }
    : decision;
  const rawSleeper = evaluateSleeperBreakout({
    seed: game.seed, monthIdx: m, scenarioId: game.scenario.id,
    tailCutPct: portfolio.tailCutPct, priorCommittedCutPct: actorIn.committedTailCutPct || 0, domainId,
  });
  const missedBreakout = {
    occurred: rawSleeper.occurred,
    captured: rawSleeper.captured,
    title: rawSleeper.title,
    cutThresholdPct: rawSleeper.cutThresholdPct,
    lostUnits: rawSleeper.lostUnits,
    missedMarginEur: rawSleeper.missedMarginEur,
    capturedUnits: rawSleeper.capturedUnits,
    bonusMarginEur: rawSleeper.bonusMarginEur,
    lockedOutByPriorCut: rawSleeper.lockedOutByPriorCut,
  };
  actor.committedTailCutPct = portfolio.tailCutPct;
  actor.plannedTailCutPct = portfolio.targetTailCutPct;
  actor.tailExitQueue = portfolio.nextExitQueue || [];
  actor.cumTailExitWriteOffEur = (actor.cumTailExitWriteOffEur || 0) + (realized.tailExitWriteOffEur || 0);
  actor.cumPolicySwitchFeeEur = (actor.cumPolicySwitchFeeEur || 0) + (portfolio.policySwitchFeeEur || 0);
  actor.lastPrepackRatio = effDecision.prepackRatio;
  actor.lastNpiGate = effDecision.npiGate;
  actor.lastProactiveOffloadPct = isFashion ? effDecision.proactiveOffloadPct : null;
  actor.cumReintroFeeEur = (actor.cumReintroFeeEur || 0) + (portfolio.reintroSetupFeeEur || 0);
  if (missedBreakout.occurred) {
    actor.sleeperHits.push({ monthIdx: m, month: mNames[m], ...missedBreakout });
    if (!missedBreakout.captured) {
      actor.cumMissedBreakoutUnits = (actor.cumMissedBreakoutUnits || 0) + missedBreakout.lostUnits;
      actor.cumMissedBreakoutEur = (actor.cumMissedBreakoutEur || 0) + missedBreakout.missedMarginEur;
    }
  }

  const actualTotal = sumFamilyUnits(actualByFam);
  const decEntry = buildDecisionPostMortem({
    monthIdx: m, decision: { ...effDecision, monthNames: mNames }, consensus, constraints, multiConstraints, projectedMetrics, realized, actualByFam,
  });
  const topBottleneck = multiConstraints.topBottleneck?.shortLabel || null;
  const monthEntry = {
    monthIdx: m, month: mNames[m], decId: decEntry.id, status: decEntry.status,
    statTotal: sumFamilyUnits(statByFamily), consensusTotal: consensus.totalConsensusUnits, actualTotal,
    ebtEur: realized.ebtEur, revenueEur: realized.revenueEur, workingCapitalEur: realized.workingCapitalEur,
    wcDeltaEur: realized.wcDeltaEur, freeCashFlowEur: realized.freeCashFlowEur, cashEur: Math.round(actor.cashEur),
    serviceLevelPct: realized.serviceLevelPct, co2Tonnes: realized.co2Tonnes, peakHubUtilPct: constraints.peakHubUtilPct,
    airChasePct: effDecision.airChasePct, airOrder: constraints.totalAirUnits, churnTaxEur: vEntry.lateChurnTaxEur,
    autoDebias: effDecision.autoDebias, biasWarningPct: consensus.biasWarningPct,
    weightedAbsBiasPct: consensus.weightedAbsBiasPct, maxAbsFamilyBiasPct: consensus.maxAbsFamilyBiasPct,
    familyBiasById: consensus.familyBiasById, biasSeverity: consensus.biasSeverity,
    opsResponseId: effDecision.opsResponseId, trustDelta: consensus.trustDelta, opsTrustDelta,
    slaChargebackEur: realized.slaChargebackEur, policyAdvantageEur: realized.policyAdvantageEur,
    activeSkuCount: portfolio.activeSkuCount, tailCutPct: portfolio.tailCutPct,
    targetTailCutPct: portfolio.targetTailCutPct, tailExitPace: effDecision.tailExitPace,
    tailExitWriteOffEur: realized.tailExitWriteOffEur || 0, policySwitchFeeEur: portfolio.policySwitchFeeEur || 0,
    reintroSetupFeeEur: portfolio.reintroSetupFeeEur || 0,
    missedBreakoutEur: missedBreakout.occurred && !missedBreakout.captured ? missedBreakout.missedMarginEur : 0,
    npiGate: effDecision.npiGate, prepackRatio: effDecision.prepackRatio, customerPolicy: effDecision.customerPolicy,
    demandRegime: effDecision.demandRegime, policyMaturity: effDecision.policyMaturity,
    nextBacklogUnits: realized.nextBacklogUnits || 0, lostUnits: realized.lostUnits ?? realized.stockoutUnits,
    backorderFeeEur: realized.backorderFeeEur || 0,
    topBottleneck, bindingCount: multiConstraints.bindingCount, trust: actor.trust,
  };
  actor.monthlyLog.push(monthEntry);
  actor.decisionLog.push(decEntry);
  const meta = {
    salesTotal: sumFamilyUnits(salesByFamily), planEbtEur: projectedMetrics.ebtEur,
    ebtDeltaVsPlanEur: realized.ebtEur - projectedMetrics.ebtEur,
    demandUnits: realized.demandUnits,
    stockoutUnits: realized.stockoutUnits, liquidatedUnits: realized.liquidatedUnits,
    nextBacklogUnits: realized.nextBacklogUnits || 0, lostUnits: realized.lostUnits ?? realized.stockoutUnits,
    backorderFeeEur: realized.backorderFeeEur || 0,
    trustBefore: actorIn.trust, shockTitle: shock ? shock.title : null,
    shockOptionLabel: shockOpt?.label ?? null, modelName: selectedModel.name,
    opsResponseLabel: effDecision.opsResponseId ? (OPS_LABELS[effDecision.opsResponseId] ?? null) : null,
    autoDebias: Boolean(effDecision.autoDebias), salesWeightPct: effDecision.salesWeightPct,
    monthGrossFvaEur: realizedVintage?.grossFvaEur ?? 0, monthNetFvaEur: realizedVintage?.netFvaEur ?? 0,
    slaChargebackEur: realized.slaChargebackEur, policyAdvantageEur: realized.policyAdvantageEur,
    activeSkuCount: portfolio.activeSkuCount, tailCutPct: portfolio.tailCutPct,
    targetTailCutPct: portfolio.targetTailCutPct, tailExitPace: effDecision.tailExitPace,
    tailExitWriteOffEur: realized.tailExitWriteOffEur || 0, policySwitchFeeEur: portfolio.policySwitchFeeEur || 0,
    reintroSetupFeeEur: portfolio.reintroSetupFeeEur || 0, missedBreakout,
    npiGate: effDecision.npiGate, prepackRatio: effDecision.prepackRatio, customerPolicy: effDecision.customerPolicy,
    topBottleneck, bindingCount: multiConstraints.bindingCount,
    ...(isFashion && fashionFlow ? {
      manualOverflowCostEur: realized.manualOverflowCostEur,
      nonMoverStorageFeeEur: realized.nonMoverStorageFeeEur,
      proactiveClearedUnits: realized.proactiveClearedUnits,
      faceVsAllIn: realized.faceVsAllIn,
    } : {}),
  };
  return { actor, decision: effDecision, monthEntry, decEntry, meta, fashionFlow };
}

/** Commit one IBP month immutably alongside the Shadow Integrated OR Bot */
export function commitIbpMonth(game, decision = {}) {
  if (game.finished || game.monthIndex >= 12) return { game, monthResult: null };
  const m = game.monthIndex;
  const mNames = game.monthNames || MONTH_NAMES;
  const isFashion = game.domainId === 'fashion_house';
  const { shock, arena } = getArenaAndShock(game);
  const humanRes = advanceActor(game, game.human, arena, shock, decision);
  const botHist = (game.human.censoredMonthsCount || 0) > 0 && game.botHistoryByFamily ? game.botHistoryByFamily : null;
  const botArena = botHist ? runForecastArena({ historyByFamily: botHist, promoSignals: game.promoSignals, macroSignals: game.macroSignals, monthIdx: m, volatilityPct: game.scenario.effectiveVolatility ?? game.scenario.baseVolatility, seed: game.seed, leadTimeDays: game.bot.leadTimeDays, domainId: game.domainId || 'consumer_goods' }) : arena;
  const botRes = advanceActor(game, game.bot, botArena, shock, pickBotDecision(game, game.bot, shock, game.domainId, botArena));
  const attribution = attributeTurnDecisions({
    game, monthIdx: m, actorBefore: game.human, arena, shock, decision: humanRes.decision,
    realizedSummary: {
      ebtEur: humanRes.monthEntry.ebtEur, serviceLevelPct: humanRes.monthEntry.serviceLevelPct,
      stockoutUnits: humanRes.meta.stockoutUnits, liquidatedUnits: humanRes.meta.liquidatedUnits,
      co2Tonnes: humanRes.monthEntry.co2Tonnes, slaChargebackEur: humanRes.monthEntry.slaChargebackEur,
      policyAdvantageEur: humanRes.monthEntry.policyAdvantageEur, churnTaxEur: humanRes.monthEntry.churnTaxEur,
      peakHubUtilPct: humanRes.monthEntry.peakHubUtilPct,
    },
  });
  Object.assign(humanRes.decEntry, {
    topPositive: attribution.topPositive, topNegative: attribution.topNegative,
    headlineTakeaway: attribution.headlineTakeaway,
  });
  const actualTot = sumFamilyUnits(game.actualByFamily[m]);
  const stockoutU = humanRes.meta.stockoutUnits || 0;
  const isCensoredThisMonth = Boolean(humanRes.decision.censoredHistory) && stockoutU > 0;
  const fillRatio = isCensoredThisMonth
    ? clamp(1 - stockoutU / Math.max(1, humanRes.meta.demandUnits || actualTot), 0.25, 0.995)
    : 1.0;
  if (isCensoredThisMonth) {
    humanRes.actor.censoredMonthsCount = (humanRes.actor.censoredMonthsCount || 0) + 1;
    humanRes.actor.cumulativeLostSignalUnits = Math.round((humanRes.actor.cumulativeLostSignalUnits || 0) + stockoutU);
  }
  const obsUnitsThisMo = isCensoredThisMonth ? Math.round(actualTot * fillRatio) : actualTot;
  const apparentAccuracyPct = obsUnitsThisMo > 0
    ? round(clamp(100 - (Math.abs(humanRes.monthEntry.consensusTotal - obsUnitsThisMo) / obsUnitsThisMo) * 100, 0, 100), 1)
    : 100;
  humanRes.actor.apparentAccuracyPct = apparentAccuracyPct;
  humanRes.monthEntry.censoredThisMonth = isCensoredThisMonth;
  humanRes.monthEntry.censoredMonthsCount = humanRes.actor.censoredMonthsCount || 0;
  humanRes.monthEntry.cumulativeLostSignalUnits = Math.round(humanRes.actor.cumulativeLostSignalUnits || 0);
  humanRes.monthEntry.apparentAccuracyPct = apparentAccuracyPct;

  const nextHistory = appendHistoryRow(game.historyByFamily, { monthIdx: m, monthName: mNames[m], actualRow: game.actualByFamily[m], promo: game.promoSignals[m], macro: game.macroSignals[m], fillRatio });
  const nextBotHistory = appendHistoryRow(game.botHistoryByFamily || game.historyByFamily, { monthIdx: m, monthName: mNames[m], actualRow: game.actualByFamily[m], promo: game.promoSignals[m], macro: game.macroSignals[m], fillRatio: 1.0 });
  const nextMonth = m + 1;
  const finished = nextMonth >= 12;
  const nextArena = finished ? null : runForecastArena({
    historyByFamily: nextHistory, promoSignals: game.promoSignals, macroSignals: game.macroSignals,
    monthIdx: nextMonth, volatilityPct: game.scenario.effectiveVolatility ?? game.scenario.baseVolatility, seed: game.seed,
    leadTimeDays: humanRes.actor.leadTimeDays, domainId: game.domainId || 'consumer_goods',
  });
  const cumSeries = (log) => log.reduce((arr, r) => (arr.push((arr.at(-1) ?? 0) + r.ebtEur), arr), []);
  const fashionTelemetry = isFashion ? {
    seasonTag: humanRes.fashionFlow?.seasonTag ?? (m <= 5 ? 'AW' : 'SS'),
    bindingMode: humanRes.fashionFlow?.bindingMode ?? 'balanced',
    fashionFlow: humanRes.fashionFlow,
    faceVsAllIn: humanRes.meta.faceVsAllIn ?? null,
    weatherProfile: game.weatherProfile ?? null,
    monthNames: mNames,
  } : null;
  const monthResult = {
    monthIdx: m, monthLabel: mNames[m], player: humanRes.monthEntry, bot: botRes.monthEntry,
    decisionPostMortem: humanRes.decEntry, vintageSummary: summarizeVintageMetrics(humanRes.actor.vintage, game.domainId || 'consumer_goods'),
    ...humanRes.meta, attribution, shockProbabilityPct: shock?.probabilityPct ?? null,
    marketRegimeLabel: game.scenario.marketRegime?.label ?? null,
    ebtDeltaVsBotEur: humanRes.monthEntry.ebtEur - botRes.monthEntry.ebtEur,
    cumPlayerEbtSeries: cumSeries(humanRes.actor.monthlyLog), cumBotEbtSeries: cumSeries(botRes.actor.monthlyLog),
    fashionTelemetry,
    nextMonthLabel: finished ? null : mNames[nextMonth], isFinalMonth: finished,
  };
  const nextGame = {
    ...game, monthIndex: nextMonth, finished, historyByFamily: nextHistory, botHistoryByFamily: nextBotHistory, currentArena: nextArena,
    human: humanRes.actor, bot: botRes.actor, monthResults: [...(game.monthResults || []), monthResult], review: null,
  };
  if (finished) nextGame.review = evaluateIbpGame(nextGame);
  return { game: nextGame, monthResult };
}

/** Evaluate full Boardroom Review after Month 12 (or current snapshot) */
export function evaluateIbpGame(game) {
  const dId = game.domainId || 'consumer_goods';
  const player = summarizeIbpActor(game.human, dId);
  const bot = summarizeIbpActor(game.bot, dId);
  const vintageSummary = summarizeVintageMetrics(game.human.vintage, dId);
  const { rank, rankLabel } = computeIbpRank(player.balancedScore, bot.balancedScore);
  const { archetype, archetypeTagline } = classifyIbpArchetype(player, bot, game.human.monthlyLog, vintageSummary);
  const decisionLog = game.human.decisionLog;
  const realizedPct = round((decisionLog.filter((d) => d.status === 'ON_TARGET').length / Math.max(1, decisionLog.length)) * 100, 1);
  const insights = buildIbpCoaching(player, bot, game.human.monthlyLog, decisionLog, vintageSummary, dId);
  const endOnHand = sumFamilyUnits(game.human.onHandByFamily);
  const endPipeline = sumActorPipeline(game.human, game.monthIndex - 1);
  const inflow = game.human.initialInflow + game.human.cumOrdered - game.human.cumTrimmed;
  const outflow = game.human.cumSold + game.human.cumLiquidated + endOnHand + endPipeline;
  const deltas = {
    ebtEur: player.ebtEur - bot.ebtEur, ebtMarginPct: round(player.ebtMarginPct - bot.ebtMarginPct, 2),
    cashEur: player.cashEur - bot.cashEur,
    peakWorkingCapitalEur: player.peakWorkingCapitalEur - bot.peakWorkingCapitalEur,
    serviceLevelPct: round(player.serviceLevelPct - bot.serviceLevelPct, 2),
    co2Tonnes: round(player.co2Tonnes - bot.co2Tonnes, 1),
    balancedScore: round(player.balancedScore - bot.balancedScore, 1),
    netFvaPp: round(player.netFvaPp - bot.netFvaPp, 2), netFvaEur: round(player.netFvaEur - bot.netFvaEur, 2),
    orgAlignment: player.orgAlignment - bot.orgAlignment,
    totalSlaChargebacksEur: player.totalSlaChargebacksEur - bot.totalSlaChargebacksEur,
    totalCustomerAdvantageEur: player.totalCustomerAdvantageEur - bot.totalCustomerAdvantageEur,
    avgActiveSkus: player.avgActiveSkus - bot.avgActiveSkus,
  };
  return {
    rank, rankLabel, archetype, archetypeTagline, player, bot, deltas, vintageSummary, decisionLog, realizedPct,
    totalSlaChargebacksEur: player.totalSlaChargebacksEur,
    totalCustomerAdvantageEur: player.totalCustomerAdvantageEur,
    avgActiveSkus: player.avgActiveSkus,
    insights, monthlyLog: game.human.monthlyLog, scenarioName: game.scenario.name, seed: game.seed,
    conservation: { inflow, outflow, residual: Math.abs(inflow - outflow) },
    summary: `Ranked ${rank} (${rankLabel}) as ${archetype}: €${(player.ebtEur / 1_000_000).toFixed(2)}M EBT (${deltas.ebtEur >= 0 ? '+' : '-'}€${Math.round(Math.abs(deltas.ebtEur) / 1000).toLocaleString('en-US')}k vs OR Bot), ${player.serviceLevelPct.toFixed(1)}% fill rate, ${realizedPct.toFixed(0)}% decisions on target.`,
  };
}
