/**
 * ChainCraft — Counterfactual Turn Decision Attribution Engine
 * Pure, fast (<3ms/turn), side-effect-free causal attribution isolating each lever's
 * realized EBT, forecast fit, fill rate, CO₂e, SLA, and bottleneck impact vs actual demand.
 */

import { FAMILIES, FAMILY_IDS } from './catalog.mjs';
import { evaluateMultiConstraints } from './constraints-lp.mjs';
import { ALLOCATION_POLICY_CATALOG, allocateCustomerSupply } from './customer-cts.mjs';
import { computeConsensusDemand, generateSalesInputs } from './demand-consensus.mjs';
import { getDomainPack, resolveDomainId } from './domain-packs.mjs';
import { evaluateFashionFlow } from './fashion-physics.mjs';
import { runForecastArena } from './forecast-models.mjs';
import { MARKDOWN_ACTIONS, computeMonthPnl, computeSupplyWindow, sumFamilyUnits } from './game-eval.mjs';
import { applyPortfolioDemand, buildEffectiveShock, computeUnifiedTrust, isNeutralPortfolio, normalizeDecision, resolveEffectiveShockFx, resolveHorizonRmse, resolveRealizedDemand, scaleFamilyMap } from './ibp-helpers.mjs';
import { evaluatePortfolioPolicy, evaluateSleeperBreakout } from './portfolio-engine.mjs';
import { clamp, round } from './rng.mjs';
import { getScenario, getShockForMonth } from './shocks.mjs';
import { evaluateSupplyConstraints } from './supply-network.mjs';

const NEUTRAL_PORTFOLIO_BY_DOMAIN = Object.freeze({
  consumer_goods: Object.freeze(evaluatePortfolioPolicy({ domainId: 'consumer_goods' })),
  fashion_house: Object.freeze(evaluatePortfolioPolicy({ domainId: 'fashion_house' })),
});
const OPS_LABELS = Object.freeze({ overtime_3pl: 'Approve Overtime & 3PL Overflow', air_nearshore: 'Activate Air-Chase & Nearshore Flex', rebalance_smooth: 'Rebalance Hubs & Pull-Forward Peak', ration_defer: 'Ration Wholesale & Defer Promo' });
const RELIEF_OPS_IDS = Object.freeze(['overtime_3pl', 'rebalance_smooth', 'air_nearshore']);
const FAIR_NO_SHORTAGE = Object.freeze({
  policy: 'fair_share', shortageUnits: 0, overallFillPct: 100, d2cShareAllocated: 0.34, waveD2cShare: 0.34, waveBatchMult: 1.0, waveDsoWcDeltaEur: 0,
  totals: Object.freeze({ shortageUnits: 0, slaChargebackEur: 0, policyAdvantageEur: 0, fairShareSlaChargebackEur: 0, dsoWorkingCapDeltaEur: 0, trustDelta: 0 }),
});

const fmtUnits = (val) => {
  const n = Math.round(Number(val) || 0);
  return `${n < 0 ? '-' : ''}${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
};
const fmtEurK = (val) => {
  const abs = Math.abs(Math.round(Number(val) || 0));
  if (abs >= 1_000_000) return `€${(abs / 1_000_000).toFixed(2)}M`;
  return abs >= 1_000 ? `€${fmtUnits(Math.max(1, Math.round(abs / 1_000)))}k` : `€${fmtUnits(abs)}`;
};
const mkPos = (id, lever, stage, ebtImpactEur, title, metricChip, detail) => ({ id, lever, title, ebtImpactEur: Math.round(ebtImpactEur), metricChip, detail, stage });
const mkNeg = (id, lever, stage, ebtImpactEur, title, metricChip, detail, isMissed = false, stageHint = null, extra = null) => ({
  id, lever, title, ebtImpactEur: Math.round(ebtImpactEur), metricChip, detail, isMissedOpportunity: Boolean(isMissed), stage, ...(stageHint ? { stageHint } : {}), ...(extra || {}),
});
const allocOrFastFair = (totalDemandUnits, constrainedSupplyUnits, policy, customPriorities, portfolioMeta, domainId = 'consumer_goods') => (
  policy === 'fair_share' && constrainedSupplyUnits >= totalDemandUnits ? FAIR_NO_SHORTAGE : allocateCustomerSupply({ totalDemandUnits, constrainedSupplyUnits, policy, customPriorities, portfolioMeta, domainId })
);

function evalForecastFit(predByFam, actualByFam, fams = FAMILIES) {
  let absErr = 0, signedErr = 0, actSum = 0, errorCostEur = 0;
  for (const fam of fams) {
    const p = Math.max(0, Math.round(Number(predByFam?.[fam.id]) || 0)), a = Math.max(0, Math.round(Number(actualByFam?.[fam.id]) || 0));
    absErr += Math.abs(p - a); signedErr += p - a; actSum += a;
    errorCostEur += Math.max(0, p - a) * fam.cogsEur * fam.markdownLoss + Math.max(0, a - p) * (fam.aspEur - fam.cogsEur) * 0.65;
  }
  const d = Math.max(1, actSum);
  return { wapePct: round((absErr / d) * 100, 2), signedErrPct: round((signedErr / d) * 100, 1), errorCostEur: Math.round(errorCostEur) };
}

function computeShockCarryoverEur(s, monthIdx, maxLeadDays, maxOptionCarbon) {
  const rem = Math.max(0, 11 - monthIdx);
  if (rem <= 0) return 0;
  const leadCarry = Math.max(0, maxLeadDays - s.effLead) * Math.min(rem, 4) * 5_800, airSaved = Math.max(0, 1.0 - s.effAirScale);
  const carbonCarry = rem * (Math.max(0, maxOptionCarbon - s.effCarbon) * 52 + airSaved * 24 * s.effCarbon) + airSaved * Math.min(rem, 6) * 55_000;
  const trim = Math.max(0, Number(s.shockFx?.trimPipelineUnits) || 0);
  return Math.round(leadCarry + carbonCarry + (monthIdx >= 8 && trim > 0 ? Math.min(trim, Math.max(0, s.realized.endOnHand + s.futureOcean - 48_000)) * 6.5 : 0));
}

/** Pure single-month realized evaluator mirroring advanceActor with zero input mutation. */
export function simulateCounterfactualMonth(game, monthIdx, actorBefore, arena, shock, candidateDecision, cache = null, preNormalized = false) {
  const m = clamp(Math.trunc(Number(monthIdx ?? game?.monthIndex ?? 0)), 0, 11);
  const scenario = game?.scenario || getScenario('balanced_year');
  const domainId = game?.domainId || resolveDomainId({ scenarioId: scenario.id });
  const isFashion = domainId === 'fashion_house';
  const pack = getDomainPack(domainId);
  const unitCogsEur = isFashion ? 16.93 : 18.0;
  const seed = Number.isFinite(Number(game?.seed)) ? Math.round(Number(game.seed)) : scenario.defaultSeed;
  const rawActualByFam = game?.rawActualByFam || game?.actualByFamily?.[m];
  const decision = preNormalized ? candidateDecision : normalizeDecision(candidateDecision, arena, shock);
  const fw = decision.familyWeights;
  const budgetUnits = game?.budgetBaseline?.[m]?.unitsSold ?? null;
  const salesKey = `${domainId}|${decision.modelId}`;
  const demandKey = `${domainId}|${decision.modelId}|${decision.salesWeightPct}|${decision.autoDebias ? 1 : 0}|${decision.blindConsensus ? 1 : 0}|${decision.auditedIds.join(',')}|${decision.tailCutPct}|${decision.tailExitPace}|${decision.npiGate}|${decision.prepackRatio}|${fw.core ?? ''}:${fw.seasonal ?? ''}:${fw.hero ?? ''}`;

  let dem = cache?.demand.get(demandKey);
  if (!dem) {
    const rawModel = arena.models.find((mod) => mod.id === decision.modelId) || arena.models[0];
    let rawSales = cache?.sales.get(salesKey);
    if (!rawSales) {
      rawSales = generateSalesInputs({
        statByFamily: rawModel.forecastByFamily, monthIdx: m, scenarioId: scenario.id,
        shock, seed, domainId, labelPack: game?.labelPack || null,
      });
      cache?.sales.set(salesKey, rawSales);
    }
    const rawConsensus = computeConsensusDemand({
      statByFamily: rawModel.forecastByFamily, proposals: rawSales.proposals, salesWeightPct: decision.salesWeightPct,
      familyWeights: fw, autoDebias: decision.autoDebias, auditedIds: decision.auditedIds, currentTrust: actorBefore.trust,
      budgetUnits, blindConsensus: decision.blindConsensus,
      domainId, scenarioId: scenario.id, labelPack: game?.labelPack || null,
    });
    const priorCut = actorBefore.committedTailCutPct || 0;
    const hasQueue = Boolean(actorBefore.tailExitQueue?.length > 0);
    const hasPriorGates = m > 0 && Boolean(actorBefore.lastPrepackRatio || actorBefore.lastNpiGate);
    const isNeutPf = !hasQueue && !hasPriorGates && priorCut === 0 && decision.tailCutPct === 0 && decision.npiGate === 'full_launch' && decision.prepackRatio === 'balanced_packs';
    const portfolio = isNeutPf ? NEUTRAL_PORTFOLIO_BY_DOMAIN[domainId] : evaluatePortfolioPolicy({
      tailCutPct: decision.tailCutPct, npiGate: decision.npiGate, prepackRatio: decision.prepackRatio,
      baseDemandByFamily: rawConsensus.consensusByFamily, priorCommittedCutPct: priorCut,
      tailExitPace: decision.tailExitPace, priorExitQueue: actorBefore.tailExitQueue || [],
      priorPrepackRatio: m > 0 ? (actorBefore.lastPrepackRatio ?? null) : null,
      priorNpiGate: m > 0 ? (actorBefore.lastNpiGate ?? null) : null,
      seed, monthIdx: m, scenarioId: scenario.id, domainId,
    });
    const { selectedModel, consensus: baseConsensus, statByFamily, salesByFamily } = applyPortfolioDemand({
      rawConsensus, arena: null, selectedModel: rawModel, salesInputs: rawSales, portfolio, decision, currentTrust: actorBefore.trust, budgetUnits,
      domainId, scenarioId: scenario.id, labelPack: game?.labelPack || null,
    });
    const actualByFam = resolveRealizedDemand({ rawActualByFam, rawStatByFam: selectedModel.rawForecastByFamily ?? selectedModel.forecastByFamily, portfolio });
    dem = {
      portfolio, selectedModel, baseConsensus, statByFamily, salesByFamily, actualByFam,
      statTotal: sumFamilyUnits(statByFamily), salesTotal: sumFamilyUnits(salesByFamily), actualTotal: sumFamilyUnits(actualByFam),
      statFit: evalForecastFit(statByFamily, actualByFam, pack.families), consFit: evalForecastFit(baseConsensus.consensusByFamily, actualByFam, pack.families),
    };
    cache?.demand.set(demandKey, dem);
  }

  const shockOpt = shock ? shock.options.find((o) => o.id === decision.shockOptionId) || shock.options[0] : null;
  const rawShockFx = shockOpt?.effects || {};
  const shockFx = resolveEffectiveShockFx(actorBefore, rawShockFx);
  const effShockObj = buildEffectiveShock(shock, shockFx);
  const effLead = clamp(actorBefore.leadTimeDays + (shockFx.leadTimeDelta || 0), 25, 75);
  const effCarbon = Number(shockFx.carbonPriceSet ?? shockFx.carbonPriceEur ?? actorBefore.carbonPriceEur);
  const effAirScale = clamp(Number(shockFx.airDistanceScale ?? actorBefore.airEmissionScale ?? 1.0), 0.5, 1.5);
  const policyMaturity = decision.policyMaturity || game?.policyMaturity || 'default';
  const demandRegime = decision.demandRegime || 'lost_sales';
  const proactiveOffloadPct = clamp((decision.proactiveOffloadPct || 0) + Math.max(0, Number(shockFx?.proactiveOffloadBoostPct) || 0), 0, 40);
  const skuClearancePct = decision.skuClearancePct || 0;
  const supplyKey = `${demandKey}|${decision.shockOptionId ?? ''}|${decision.airChasePct}|${decision.hubShiftPct}|${decision.pullForwardPct}|${decision.opsResponseId ?? ''}|${demandRegime}|${policyMaturity}|${proactiveOffloadPct}|${skuClearancePct}`;

  let constraints = cache?.supply.get(supplyKey);
  if (!constraints) {
    const horizonRmseUnits = resolveHorizonRmse(dem.selectedModel);
    const supDem = scaleFamilyMap(dem.baseConsensus.consensusByFamily, Number(shockFx.demandMult ?? 1.0));
    constraints = evaluateSupplyConstraints({
      consensusByFamily: supDem, totalConsensusUnits: sumFamilyUnits(supDem), onHandByFamily: actorBefore.onHandByFamily,
      pipeline: actorBefore.pipelineByFamily.core, leadTimeDays: effLead, airChasePct: decision.airChasePct,
      hubShiftPct: decision.hubShiftPct, pullForwardPct: decision.pullForwardPct, carbonPriceEur: effCarbon,
      airEmissionScale: effAirScale, instantAirUnits: Number(shockFx.instantAirUnits ?? 0), shock: effShockObj,
      frozenCommitmentUnits: actorBefore.frozenCommitmentUnits,
      prevLag1Total: actorBefore.vintageHorizons?.[m]?.lag1 ?? null,
      prevLag2Total: actorBefore.vintageHorizons?.[m]?.lag2 ?? null, useVintageChurn: true, vintageConsensusUnits: dem.baseConsensus.totalConsensusUnits,
      opsResponseId: decision.opsResponseId, skipPushbackOptions: true, portfolioMeta: dem.portfolio,
      backlogUnits: demandRegime === 'lost_sales' ? 0 : (actorBefore.backlogUnits || 0),
      policyMaturity, monthIdx: m, horizonRmseUnits, domainId, proactiveOffloadPct, labelPack: game?.labelPack || null,
    });
    cache?.supply.set(supplyKey, constraints);
  }

  const winPlan = computeSupplyWindow({ actor: actorBefore, monthIdx: m, demandByFamily: dem.baseConsensus.consensusByFamily, shockFx, decision, constraints, domainId });
  const prelimDeliv = Math.min(winPlan.physicalAvailable, winPlan.baseThroughputCap);
  const prelimWc = Math.round((Math.max(0, winPlan.physicalAvailable - Math.min(prelimDeliv, winPlan.demandTotal)) + Math.max(0, winPlan.pipeNow) * 0.82) * unitCogsEur);
  const prelimAlloc = allocOrFastFair(winPlan.demandTotal, prelimDeliv, decision.customerPolicy, decision.customerPriorities, dem.portfolio, domainId);
  const prelimDso = (prelimAlloc.totals?.dsoWorkingCapDeltaEur || 0) || (prelimAlloc.waveDsoWcDeltaEur || 0);
  const multiConstraints = evaluateMultiConstraints({
    supplyFlow: constraints, portfolioMeta: dem.portfolio, customerD2cShare: prelimAlloc.waveD2cShare ?? prelimAlloc.d2cShareAllocated,
    waveBatchMult: prelimAlloc.waveBatchMult ?? 1.0, workingCapitalEur: Math.max(0, prelimWc + prelimDso),
    co2Tonnes: constraints.co2Tonnes, airEmissionScale: effAirScale, shock: effShockObj,
    domainId, monthIdx: m, demandByFamily: dem.baseConsensus.consensusByFamily,
  });

  const winReal = computeSupplyWindow({ actor: actorBefore, monthIdx: m, demandByFamily: dem.actualByFam, shockFx, decision, constraints, domainId });
  const effCapReal = Math.max(4_000, winReal.baseThroughputCap - (multiConstraints.extraCapShortfallUnits || 0));
  const customerAllocation = allocOrFastFair(winReal.demandTotal, Math.min(winReal.physicalAvailable, effCapReal), decision.customerPolicy, decision.customerPriorities, dem.portfolio, domainId);
  const fashionFlow = isFashion ? evaluateFashionFlow({
    monthIdx: m, totalDemandUnits: winReal.demandTotal, onHandUnits: winReal.onHandStart,
    wholesaleShare: 0.35, proactiveOffloadPct, skuClearancePct,
    tailCutPct: dem.portfolio.tailCutPct, nonMoverStartUnits: actorBefore.nonMoverUnits || 0, effLeadDays: effLead,
    priorProactiveOffloadPct: m > 0 ? (actorBefore.lastProactiveOffloadPct ?? null) : null,
    shock: effShockObj, weatherProfile: game?.weatherProfile || null,
    demandByFamily: dem.actualByFam,
  }) : null;
  const realized = computeMonthPnl({
    actor: actorBefore, monthIdx: m, demandByFamily: dem.actualByFam, shockFx, decision, constraints,
    isDec: m === 11 || (isFashion && m === 5), portfolio: dem.portfolio, multiConstraints, customerAllocation, domainId, fashionFlow,
  });
  const commitTrust = computeUnifiedTrust({ currentTrust: actorBefore.trust, rawConsensus: dem.baseConsensus, constraints, portfolio: dem.portfolio, customerAllocation });

  return {
    decision, portfolio: dem.portfolio, selectedModel: dem.selectedModel, consensus: dem.baseConsensus,
    statByFamily: dem.statByFamily, salesByFamily: dem.salesByFamily, actualByFam: dem.actualByFam,
    statTotal: dem.statTotal, salesTotal: dem.salesTotal, consensusTotal: dem.baseConsensus.totalConsensusUnits, actualTotal: dem.actualTotal,
    constraints, multiConstraints, customerAllocation, realized, ebtEur: realized.ebtEur, serviceLevelPct: realized.serviceLevelPct,
    wcDeltaEur: realized.wcDeltaEur, freeCashFlowEur: realized.freeCashFlowEur, deferredArrivalUnits: realized.deferredArrivalUnits || 0,
    stockoutUnits: realized.stockoutUnits, liquidatedUnits: realized.liquidatedUnits, co2Tonnes: realized.co2Tonnes,
    slaChargebackEur: realized.slaChargebackEur, policyAdvantageEur: realized.policyAdvantageEur, churnTaxEur: realized.lateChurnTaxEur,
    peakHubUtilPct: constraints.peakHubUtilPct, trustDelta: commitTrust.projectedTrustDelta, portfolioTrustDelta: commitTrust.portfolioTrustDelta,
    futureOcean: Math.max(0, constraints.oceanUnits - realized.exactSameMonthOcean),
    statWapePct: dem.statFit.wapePct, consWapePct: dem.consFit.wapePct, statSignedErrPct: dem.statFit.signedErrPct, consSignedErrPct: dem.consFit.signedErrPct,
    statErrorCostEur: dem.statFit.errorCostEur, consErrorCostEur: dem.consFit.errorCostEur, grossFvaEur: dem.statFit.errorCostEur - dem.consFit.errorCostEur,
    effLead, effCarbon, effAirScale, shockOpt, shockFx,
  };
}

function selectTopNegatives(candidates) {
  const clean = (arr) => arr.map(({ hasCashPenalty: _h, ...rest }) => rest).sort((a, b) => a.ebtImpactEur - b.ebtImpactEur);
  if (candidates.length <= 4) return clean(candidates);
  const nonChurn = candidates.filter((c) => c.id !== 'frozen_churn');
  const pool = nonChurn.length >= 4 ? nonChurn : candidates;
  const direct = pool.filter((c) => !c.isMissedOpportunity).sort((a, b) => a.ebtImpactEur - b.ebtImpactEur);
  const missed = pool.filter((c) => c.isMissedOpportunity).sort((a, b) => ((b.hasCashPenalty ? 1 : 0) - (a.hasCashPenalty ? 1 : 0)) || (a.ebtImpactEur - b.ebtImpactEur));
  const cap = missed.length > 0 ? Math.min(direct.length, 3) : Math.min(direct.length, 4);
  return clean([...direct.slice(0, cap), ...missed.slice(0, 4 - cap)]);
}

function buildHeadlineTakeaway(positives, negatives) {
  const topPos = positives[0], topNeg = negatives[0];
  if (!topNeg) return `Clean boardroom execution: ${topPos.lever} led +${fmtEurK(topPos.ebtImpactEur)} EBT contribution with zero material value leaks.`;
  if (topNeg.isMissedOpportunity) {
    return `${topPos.lever} added +${fmtEurK(topPos.ebtImpactEur)}, while unlocking ${topNeg.stageHint ? `${topNeg.stageHint} (${topNeg.lever})` : topNeg.lever} offered +${fmtEurK(Math.abs(topNeg.ebtImpactEur))} additional EBT.`;
  }
  return `${topPos.lever} contributed +${fmtEurK(topPos.ebtImpactEur)}, partially offset by ${topNeg.lever} (-${fmtEurK(Math.abs(topNeg.ebtImpactEur))}).`;
}

/** Counterfactual Turn Decision Attribution Engine. */
export function attributeTurnDecisions(ctx = {}) {
  const game = ctx.game || null;
  const m = clamp(Math.trunc(Number(ctx.monthIdx ?? game?.monthIndex ?? 0)), 0, 11);
  const scenario = ctx.scenario || game?.scenario || getScenario('balanced_year');
  const domainId = ctx.domainId || game?.domainId || resolveDomainId({ scenarioId: scenario.id });
  const isFashion = domainId === 'fashion_house';
  const pruneCfg = isFashion ? { min: 18, max: 30, target: 24, baseSkus: '100,000' } : { min: 12, max: 20, target: 16, baseSkus: '1,200' };
  const seed = Number.isFinite(Number(ctx.seed ?? game?.seed)) ? Math.round(Number(ctx.seed ?? game?.seed)) : scenario.defaultSeed;
  const actorBefore = ctx.actorBefore || game?.human;
  const shock = ctx.shock !== undefined ? ctx.shock : getShockForMonth(scenario, m);
  const arena = ctx.arena || ((game?.monthIndex === m && game?.currentArena) ? game.currentArena : runForecastArena({
    historyByFamily: game?.historyByFamily, promoSignals: game?.promoSignals, macroSignals: game?.macroSignals,
    monthIdx: m, volatilityPct: scenario.effectiveVolatility ?? scenario.baseVolatility, seed, domainId,
  }));
  const rawActualByFam = ctx.rawActualByFam || game?.actualByFamily?.[m] || Object.fromEntries(FAMILY_IDS.map((f) => [f, arena.models[0].forecastByFamily[f]]));
  const evalGame = {
    scenario, seed, rawActualByFam, domainId,
    weatherProfile: ctx.weatherProfile ?? game?.weatherProfile ?? null,
    labelPack: ctx.labelPack ?? game?.labelPack ?? null,
    budgetBaseline: game?.budgetBaseline ?? null,
  };
  const cache = { sales: new Map(), demand: new Map(), supply: new Map() };
  const cur = simulateCounterfactualMonth(evalGame, m, actorBefore, arena, shock, ctx.decision || {}, cache, false);
  const dec = cur.decision;
  const sim = (patch) => simulateCounterfactualMonth(evalGame, m, actorBefore, arena, shock, { ...dec, ...patch }, cache, true);
  const exChurnCarryGain = (a, b) => (a.ebtEur + a.churnTaxEur) - (b.ebtEur + b.churnTaxEur) + (m < 11 ? Math.round((a.futureOcean - b.futureOcean) * 1.2) : 0);
  const rawPos = [], rawNeg = [];

  if (cur.consensus.effectiveSalesSharePct >= 1) {
    const statSim = sim({ salesWeightPct: 0, familyWeights: {} }), actTot = Math.max(1, cur.actualTotal);
    const consSignedPct = ((cur.consensusTotal - actTot) / actTot) * 100, statSignedPct = ((cur.statTotal - actTot) / actTot) * 100;
    const absConsAggErrPct = Math.abs(consSignedPct), absStatAggErrPct = Math.abs(statSignedPct);
    const aggErrGainPp = round(absStatAggErrPct - absConsAggErrPct, 1), wapeGainPp = round(statSim.consWapePct - cur.consWapePct, 2);
    const surgeCarry = (aggErrGainPp > 0 && actTot > cur.statTotal && cur.consensusTotal <= actTot * 1.04 && m < 11)
      ? Math.round(Math.max(0, cur.futureOcean - statSim.futureOcean) * 8.5)
      : (m < 11 ? Math.round((cur.futureOcean - statSim.futureOcean) * 1.2) : 0);
    const fairExChurnGain = (cur.ebtEur + cur.churnTaxEur) - (statSim.ebtEur + statSim.churnTaxEur) + surgeCarry;
    const wPct = Math.round(cur.consensus.effectiveSalesSharePct);
    if (absConsAggErrPct > absStatAggErrPct + 0.4) {
      const errWorsePp = round(absConsAggErrPct - absStatAggErrPct, 1);
      if (fairExChurnGain <= -3_000 || (errWorsePp >= 2.0 && (cur.realized.endOnHand > actTot * 0.12 || cur.stockoutUnits > 0 || cur.grossFvaEur <= -3_000))) {
        rawNeg.push(mkNeg('sales_consensus', 'Sales Consensus', 3, fairExChurnGain <= -3_000 ? fairExChurnGain : Math.min(-3_000, cur.grossFvaEur), `${wPct}% Sales weight bought commercial bias (${consSignedPct >= 0 ? '+' : ''}${consSignedPct.toFixed(1)}% vs actual)`, `${cur.consWapePct.toFixed(1)}% WAPE`, `Commercial blend shifted forecast away from actual demand (${fmtUnits(cur.consensusTotal)} vs ${fmtUnits(actTot)} u).`));
      }
    } else if ((aggErrGainPp >= 0.8 && fairExChurnGain >= -2_000) || (fairExChurnGain >= 2_500 && aggErrGainPp >= -0.4)) {
      const impact = fairExChurnGain >= 2_500 ? fairExChurnGain : Math.max(2_500, Math.round(Math.max(cur.grossFvaEur * 0.55, aggErrGainPp * 2_200)));
      rawPos.push(mkPos('sales_consensus', 'Sales Consensus', 3, impact, aggErrGainPp >= 0.5 ? `${wPct}% Sales blend landed ${aggErrGainPp.toFixed(1)} pp closer to actual demand than Stat` : `${wPct}% Sales blend tightened forecast fit vs Stat`, aggErrGainPp >= 0.5 ? `+${aggErrGainPp.toFixed(1)} pp vs Stat` : `${cur.consWapePct.toFixed(1)}% WAPE`, `Commercial signal improved demand accuracy (${fmtUnits(cur.consensusTotal)} consensus vs ${fmtUnits(actTot)} actual u).`));
    } else if (fairExChurnGain <= -4_000) {
      rawNeg.push(mkNeg('sales_consensus', 'Sales Consensus', 3, fairExChurnGain, wapeGainPp <= -2.0 ? `${wPct}% Sales blend masked family mix error (+${Math.abs(wapeGainPp).toFixed(1)} pp WAPE)` : `${wPct}% Sales uplift added volume into a full pipeline`, `${cur.consWapePct.toFixed(1)}% WAPE`, wapeGainPp <= -2.0 ? 'Opposing family overrides mismatched product mix despite close aggregate volume.' : 'Higher volume added holding/congestion cost in an already full pipeline.'));
    }
  }

  if (cur.consensus.effectiveSalesSharePct >= 5) {
    if (dec.autoDebias) {
      const offSim = sim({ autoDebias: false, auditedIds: [] }), ebtGain = cur.ebtEur - offSim.ebtEur, wapeGainPp = round(offSim.consWapePct - cur.consWapePct, 2);
      const trimmed = cur.consensus.trimmedUnits || Math.abs(offSim.consensusTotal - cur.consensusTotal);
      if (ebtGain <= -3_000 && wapeGainPp <= -0.5) {
        rawNeg.push(mkNeg('bias_governance', 'Auto-Debias', 3, ebtGain, 'Auto-Debias clipped a true demand breakout', `-${fmtUnits(trimmed)} u clipped`, `Trimming ${fmtUnits(trimmed)} uplift units left supply short during a genuine demand surge.`));
      } else if (trimmed >= 150 && (ebtGain >= 2_500 || (wapeGainPp >= 0.25 && ebtGain >= -1_500) || (offSim.consensusTotal > cur.actualTotal && cur.consensusTotal < offSim.consensusTotal && ebtGain >= 0))) {
        rawPos.push(mkPos('bias_governance', 'Auto-Debias', 3, ebtGain >= 2_500 ? ebtGain : Math.max(2_500, offSim.consErrorCostEur - cur.consErrorCostEur, trimmed * 4.5), `Auto-Debias${dec.auditedIds.length ? ' & Evidence Audit' : ''} trimmed ${fmtUnits(trimmed)} biased units`, `${fmtUnits(trimmed)} u trimmed`, 'Stripped chronic commercial optimism while preserving high-evidence demand signal.'));
      }
    } else {
      const onSim = sim({ autoDebias: true, auditedIds: ['sales_vp', 'ecom_lead', 'ka_dir'] }), ebtLoss = cur.ebtEur - onSim.ebtEur;
      const trustDrag = cur.consensus.biasSeverity === 'red' ? Math.round(Math.max(0, (onSim.trustDelta ?? 0) - (cur.trustDelta ?? 0)) * 2_500) : 0;
      const fairLoss = ebtLoss - trustDrag;
      if ((cur.consWapePct - onSim.consWapePct > 0.2 || cur.consensusTotal > cur.actualTotal * 1.02 || cur.consensus.biasSeverity === 'red') && fairLoss <= -3_000) {
        rawNeg.push(mkNeg('bias_governance', 'Auto-Debias', 3, fairLoss, `Auto-Debias left Off — unchecked Sales bias cost ${fmtEurK(Math.abs(fairLoss))}`, `${cur.consWapePct.toFixed(1)}% WAPE`, 'Enable Auto-Debias & proposal audit in Stage 3 to strip chronic Hero optimism.'));
      }
    }
  }

  let modelNeg = false;
  if (dec.modelId !== arena.recommendedModelId) {
    const recSim = sim({ modelId: arena.recommendedModelId }), curW = round(cur.statWapePct, 1), recW = round(recSim.statWapePct, 1);
    const wapeLossPp = round(curW - recW, 1), fairVsRec = exChurnCarryGain(cur, recSim), fvaVsRec = recSim.statErrorCostEur - cur.statErrorCostEur;
    if (wapeLossPp >= 0.4 && (fairVsRec <= -3_500 || (wapeLossPp >= 1.5 && fvaVsRec <= -4_000))) {
      modelNeg = true;
      rawNeg.push(mkNeg('stat_model', 'Forecast Model', 2, fairVsRec <= -3_500 ? fairVsRec : Math.min(-3_500, Math.round(fvaVsRec * 0.6)), `${cur.selectedModel.shortName || cur.selectedModel.name} trailed ${recSim.selectedModel.shortName || recSim.selectedModel.name}`, `${curW.toFixed(1)}% stat WAPE`, `Recommended ${recSim.selectedModel.name} fit realized demand closer (${recW.toFixed(1)}% vs ${curW.toFixed(1)}% WAPE).`));
    }
  }
  if (!modelNeg && dec.modelId !== 'naive') {
    const naiveSim = sim({ modelId: 'naive' }), curW = round(cur.statWapePct, 1), naiveW = round(naiveSim.statWapePct, 1);
    const wapeGainPp = round(naiveW - curW, 1), rawExGain = exChurnCarryGain(cur, naiveSim), fvaVsNaive = naiveSim.statErrorCostEur - cur.statErrorCostEur;
    const fairEbtGain = rawExGain >= 3_500 ? rawExGain : (rawExGain >= -500 && wapeGainPp >= 1.0 ? Math.round(fvaVsNaive * 0.55) : rawExGain);
    if (wapeGainPp >= 0.4 && fairEbtGain >= 3_500) {
      rawPos.push(mkPos('stat_model', 'Forecast Model', 2, fairEbtGain, `${cur.selectedModel.name} beat Seasonal Naive baseline`, `+${wapeGainPp.toFixed(1)} pp fit`, `Achieved ${curW.toFixed(1)}% realized WAPE vs ${naiveW.toFixed(1)}% on Seasonal Naive.`));
    }
  }

  const rZeroAir = dec.airChasePct === 0 ? cur : sim({ airChasePct: 0 }), airVsZero = cur.ebtEur - rZeroAir.ebtEur;
  const rSixAir = dec.airChasePct >= 18 ? sim({ airChasePct: 6 }) : null, airVsSix = rSixAir ? (cur.ebtEur - rSixAir.ebtEur) : 0;
  if (dec.airChasePct >= 18 && airVsSix <= -2_500 && airVsSix < airVsZero) {
    rawNeg.push(mkNeg('air_chase', 'Air-Chase', 4, Math.min(airVsZero < 0 ? airVsZero : 0, airVsSix), `${dec.airChasePct}% Air-Chase over-flew demand vs a 6% air bridge`, `+${round(cur.co2Tonnes - rSixAir.co2Tonnes, 1)} tCO₂e · €${Math.round(cur.effCarbon)}/t`, 'Excess air freight and ETS carbon charges eroded margin past the optimal bridge level.'));
  } else if (dec.airChasePct > 0 && airVsZero >= 3_000) {
    const rescued = Math.max(0, rZeroAir.stockoutUnits - cur.stockoutUnits);
    rawPos.push(mkPos('air_chase', 'Air-Chase', 4, airVsZero, `${dec.airChasePct}% Air-Chase rescued ${fmtUnits(rescued)} units (+${round(cur.serviceLevelPct - rZeroAir.serviceLevelPct, 1).toFixed(1)} pp fill)`, `+${fmtUnits(rescued)} u · ${cur.co2Tonnes.toFixed(1)} tCO₂e`, 'Targeted expedited air bridged ocean lead-time gaps to protect high-margin sales.'));
  } else if (dec.airChasePct > 0 && airVsZero <= -2_500) {
    rawNeg.push(mkNeg('air_chase', 'Air-Chase', 4, airVsZero, `${dec.airChasePct}% Air-Chase spent air & ETS fees without rescuing sales`, `+${round(cur.co2Tonnes - rZeroAir.co2Tonnes, 1)} tCO₂e · €${Math.round(cur.effCarbon)}/t`, 'On-hand and ocean arrivals already covered demand; dial Air-Chase toward 0% in slack months.'));
  } else if (dec.airChasePct <= 2 && cur.stockoutUnits > 0) {
    const r12 = sim({ airChasePct: 12 }), r8 = sim({ airChasePct: 8 }), bestAir = r12.ebtEur >= r8.ebtEur ? { pct: 12, sim: r12 } : { pct: 8, sim: r8 };
    const upside = bestAir.sim.ebtEur - cur.ebtEur;
    if (upside >= 12_000) rawNeg.push(mkNeg('air_chase', 'Air-Chase', 4, -upside, `Low/${dec.airChasePct}% Air-Chase left ${fmtUnits(cur.stockoutUnits)} u unserved (+${fmtEurK(upside)} missed)`, `Missed +${fmtEurK(upside)}`, `A modest ${bestAir.pct}% air bridge had +${fmtEurK(upside)} net upside.`, true, 'Stage 4'));
  }

  if (dec.opsResponseId === 'ration_defer') {
    const rNullOps = sim({ opsResponseId: null }), gainVsNull = cur.ebtEur - rNullOps.ebtEur;
    let bestOps = null;
    for (const id of RELIEF_OPS_IDS) { const s = sim({ opsResponseId: id }); if (!bestOps || s.ebtEur > bestOps.sim.ebtEur) bestOps = { id, sim: s }; }
    const rawGapToBest = bestOps ? (cur.ebtEur - bestOps.sim.ebtEur) : 0;
    const liqSaved = Math.max(0, rNullOps.liquidatedUnits - cur.liquidatedUnits);
    const lostPipe = m < 11 ? Math.max(0, rNullOps.futureOcean - cur.futureOcean) : 0;
    const hasOverhang = liqSaved >= 1_000 || (((m >= 10) || (isFashion && (m === 4 || m === 5))) && cur.realized.endOnHand > cur.actualTotal * 0.65);
    const pipeStarveEur = (!hasOverhang && m < 11) ? Math.round(lostPipe * 4.5) : 0;
    const trustLoss = Math.max(0, (rNullOps.trustDelta ?? 0) - (cur.trustDelta ?? 0));
    const fairVsNull = gainVsNull - pipeStarveEur - Math.round(trustLoss * 3_000);
    const bestPipeLoss = (!hasOverhang && m < 11 && bestOps) ? Math.round(Math.max(0, bestOps.sim.futureOcean - cur.futureOcean) * 4.5) : 0;
    const bestTrustLoss = bestOps ? Math.max(0, (bestOps.sim.trustDelta ?? 0) - (cur.trustDelta ?? 0)) : 0;
    const fairGapToBest = bestOps ? (rawGapToBest - bestPipeLoss - Math.round(bestTrustLoss * 3_000)) : 0;
    const extraShort = Math.max(0, cur.stockoutUnits - rNullOps.stockoutUnits);
    if (liqSaved >= 1_200 && extraShort === 0 && fairVsNull >= 5_000 && fairGapToBest >= -3_000) {
      rawPos.push(mkPos('ops_pushback', 'Ops Pushback', 4, fairVsNull, 'Controlled rationing curbed year-end overhang & write-downs', `${fmtUnits(liqSaved)} u liq avoided`, `Trimmed ${fmtUnits(liqSaved)} excess year-end units from costly liquidation.`));
    } else if (bestOps && (rawGapToBest <= -8_000 || (fairGapToBest <= -12_000 && (rNullOps.constraints.overflowUnits > 0 || rNullOps.constraints.factoryCapShortfall > 0 || cur.stockoutUnits > 0)))) {
      const drag = Math.min(-4_000, rawGapToBest <= -8_000 ? rawGapToBest : fairGapToBest);
      rawNeg.push(mkNeg('ops_pushback', 'Ops Pushback', 4, drag, `Wholesale rationing trailed "${OPS_LABELS[bestOps.id]}"`, cur.stockoutUnits > 0 ? `${fmtUnits(cur.stockoutUnits)} u short` : `Hub ${Math.round(cur.peakHubUtilPct)}% · -6 trust`, `"${OPS_LABELS[bestOps.id]}" relieves capacity pressure without rationing sales, starving pipeline, or losing -6 trust.`));
    } else if (gainVsNull <= -3_000 || extraShort > 0) {
      rawNeg.push(mkNeg('ops_pushback', 'Ops Pushback', 4, Math.min(-3_000, gainVsNull, fairVsNull), `Wholesale rationing choked profitable sales${extraShort > 0 ? ` (+${fmtUnits(extraShort)} u unserved)` : ' & commercial trust'}`, `${cur.serviceLevelPct.toFixed(1)}% fill · -6 trust`, 'Throttling demand -8% forfeited wholesale margin and cost -6 commercial trust without relieving a binding bottleneck.'));
    } else if (fairVsNull <= -4_000) {
      rawNeg.push(mkNeg('ops_pushback', 'Ops Pushback', 4, fairVsNull, lostPipe > 0 ? `Unnecessary rationing starved ${fmtUnits(lostPipe)} pipeline units & cost -6 trust` : 'Unnecessary wholesale rationing eroded commercial trust (-6)', lostPipe > 0 ? `-${fmtUnits(lostPipe)} u pipe · -6 trust` : `-6 trust · Hub ${Math.round(cur.peakHubUtilPct)}%`, `Throttling orders -8% in a ${Math.round(rNullOps.peakHubUtilPct)}% hub month under-stocked upcoming ocean arrivals and hurt retailer alignment.`));
    }
  } else if (dec.opsResponseId !== null) {
    const rNullOps = sim({ opsResponseId: null }), gainVsNull = cur.ebtEur - rNullOps.ebtEur, lbl = OPS_LABELS[dec.opsResponseId] || dec.opsResponseId;
    const rescued = Math.max(0, rNullOps.stockoutUnits - cur.stockoutUnits);
    if (gainVsNull <= -3_000) rawNeg.push(mkNeg('ops_pushback', 'Ops Pushback', 4, gainVsNull, `${lbl} added unnecessary flex cost`, `Hub ${Math.round(cur.peakHubUtilPct)}%`, 'Network capacity held without paid overtime or 3PL flex.'));
    else if (gainVsNull >= 3_000) rawPos.push(mkPos('ops_pushback', 'Ops Pushback', 4, gainVsNull, rescued > 0 ? `${lbl} relieved bottlenecks & protected fill` : `${lbl} smoothed network load & lowered congestion cost`, `${cur.serviceLevelPct.toFixed(1)}% fill · Hub ${Math.round(cur.peakHubUtilPct)}%`, rescued > 0 ? `Mitigated congestion and rescued ${fmtUnits(rescued)} units.` : `Balanced hub & factory utilization (${Math.round(rNullOps.peakHubUtilPct)}% → ${Math.round(cur.peakHubUtilPct)}% peak hub).`));
  } else if (cur.stockoutUnits > 0 || cur.constraints.overflowUnits > 0 || cur.constraints.factoryCapShortfall > 0) {
    let bestOps = null;
    for (const id of RELIEF_OPS_IDS) { const s = sim({ opsResponseId: id }); if (!bestOps || s.ebtEur > bestOps.sim.ebtEur) bestOps = { id, sim: s }; }
    const upside = bestOps ? (bestOps.sim.ebtEur - cur.ebtEur) : 0;
    if (bestOps && upside >= 12_000) rawNeg.push(mkNeg('ops_pushback', 'Ops Pushback', 4, -upside, `No Ops Pushback selected — "${OPS_LABELS[bestOps.id]}" would have rescued +${fmtEurK(upside)}`, `Missed +${fmtEurK(upside)} · Stage 4`, `Approving "${OPS_LABELS[bestOps.id]}" in Stage 4 relieves peak hub/factory pressure.`, true, 'Stage 4'));
  }

  if (dec.markdownAction !== 'hold') {
    const rHold = sim({ markdownAction: 'hold' }), gainVsHold = cur.ebtEur - rHold.ebtEur, mdLabel = MARKDOWN_ACTIONS[dec.markdownAction]?.label || dec.markdownAction;
    if (gainVsHold >= 3_000) rawPos.push(mkPos('pricing_markdown', 'Pricing & Markdown', 4, gainVsHold, `${mdLabel} moved surplus stock & beat Hold Full Price`, `${fmtUnits(Math.max(0, rHold.liquidatedUnits - cur.liquidatedUnits))} u saved`, 'Timely markdown recovered higher gross contribution than year-end liquidation.'));
    else if (gainVsHold <= -3_000) rawNeg.push(mkNeg('pricing_markdown', 'Pricing & Markdown', 4, gainVsHold, `Premature ${mdLabel} diluted margin vs Hold Full Price`, `${cur.serviceLevelPct.toFixed(1)}% fill`, 'Discounting eroded revenue when organic demand did not require clearance.'));
  } else if ((m === 11 || (isFashion && m === 5)) && cur.liquidatedUnits > 0) {
    const upside = sim({ markdownAction: 'targeted' }).ebtEur - cur.ebtEur;
    if (upside >= 10_000) rawNeg.push(mkNeg('pricing_markdown', 'Pricing & Markdown', 4, -upside, `Holding full price in ${isFashion && m === 5 ? 'Jan' : 'Dec'} left ${fmtUnits(cur.liquidatedUnits)} u liquidated`, `Missed +${fmtEurK(upside)}`, `Targeted -15% markdown had +${fmtEurK(upside)} EBT upside over write-downs.`, true, 'Stage 4'));
  }

  if (shock && Array.isArray(shock.options) && shock.options.length > 1) {
    const rawSims = shock.options.map((opt) => ({ opt, sim: opt.id === dec.shockOptionId ? cur : sim({ shockOptionId: opt.id }) }));
    const maxLead = Math.max(...rawSims.map((x) => x.sim.effLead)), maxCarb = Math.max(...rawSims.map((x) => x.sim.effCarbon));
    const evals = rawSims.map(({ opt, sim: s }) => ({ opt, rawEbtEur: s.ebtEur, fairEbtEur: s.ebtEur + computeShockCarryoverEur(s, m, maxLead, maxCarb), savedLeadDays: Math.max(0, maxLead - s.effLead) })).sort((a, b) => b.fairEbtEur - a.fairEbtEur);
    const best = evals[0], worst = evals[evals.length - 1], chosen = evals.find((x) => x.opt.id === dec.shockOptionId) || best;
    const gapToBest = chosen.fairEbtEur - best.fairEbtEur, beatWorstFair = chosen.fairEbtEur - worst.fairEbtEur;
    if (gapToBest <= -12_000) rawNeg.push(mkNeg('shock_response', 'Shock Response', 4, gapToBest, `"${chosen.opt.label}" trailed "${best.opt.label}" on ${shock.title}`, shock.badge || shock.title, `"${best.opt.label}" outperformed by +${fmtEurK(Math.abs(gapToBest))} on realized disruption physics.`));
    else if (gapToBest >= -3_000 && (beatWorstFair >= 3_000 || chosen.savedLeadDays >= 5)) {
      rawPos.push(mkPos('shock_response', 'Shock Response', 4, Math.max(3_000, chosen.rawEbtEur - worst.rawEbtEur, beatWorstFair), `"${chosen.opt.label}" navigated ${shock.title} effectively`, chosen.savedLeadDays >= 5 ? `-${chosen.savedLeadDays}d transit saved` : (shock.badge || 'Optimal response'), chosen.savedLeadDays >= 5 ? `Protected upcoming pipeline arrivals by trimming ${chosen.savedLeadDays}d ocean transit delay.` : `Outperformed "${worst.opt.label}" on realized ${shock.title} physics.`));
    }
  }

  const sleeper = evaluateSleeperBreakout({
    seed, monthIdx: m, scenarioId: scenario.id,
    tailCutPct: cur.portfolio.tailCutPct, priorCommittedCutPct: actorBefore.committedTailCutPct || 0, domainId,
  });
  const sleeperMissNote = (sleeper.occurred && !sleeper.captured)
    ? ` Missed sleeper "${sleeper.title}" (cut threshold ${sleeper.cutThresholdPct}%): -${fmtUnits(sleeper.lostUnits)} u / ${fmtEurK(sleeper.missedMarginEur)} est. margin${sleeper.lockedOutByPriorCut ? ' (locked out by prior SKU cut)' : ''}.`
    : '';
  const reintroNote = cur.portfolio.reintroSetupFeeEur > 0
    ? ` Includes ${fmtEurK(cur.portfolio.reintroSetupFeeEur)} SKU re-onboarding fee (${cur.portfolio.reintroPct}% restored).`
    : '';
  const effCut = cur.portfolio.tailCutPct;
  const planCut = cur.portfolio.targetTailCutPct ?? effCut;
  const remMo = Math.max(0, 11 - m);
  const tailCarry = cur.portfolio.newCutPct > 0
    ? Math.round((cur.portfolio.steadyComplexitySavedEur - cur.portfolio.priorComplexitySavedEur) * Math.min(remMo, 6) * 0.65 - (cur.portfolio.futureExitWriteOffEur || 0))
    : 0;
  let pfEmitted = false;
  if (dec.tailExitPace === 'instant_1m' && cur.portfolio.newCutPct >= 6) {
    const phasedSim = sim({ tailExitPace: 'phased_2m' });
    const curNet = cur.ebtEur - (cur.portfolio.futureExitWriteOffEur || 0);
    const phasedNet = phasedSim.ebtEur - (phasedSim.portfolio.futureExitWriteOffEur || 0);
    const gapEur = curNet - phasedNet;
    if (gapEur <= -12_000 && phasedSim.stockoutUnits - cur.stockoutUnits < 1_500) {
      pfEmitted = true;
      rawNeg.push(mkNeg('portfolio_sku', 'Portfolio & SKU', 1, gapEur, `1-Mo fire sale (-90%) overpaid vs 2-Mo outlet exit (-70%)`, `-${fmtEurK(cur.portfolio.tailExitWriteOffEur)} exit loss`, `Instant delisting liquidated ${fmtUnits(cur.portfolio.tailExitUnits)} u at -90% off list; phasing over 2–3 months cuts exit markdowns.${reintroNote}${sleeperMissNote}`));
    }
  }
  if (!pfEmitted && !isNeutralPortfolio(cur.portfolio)) {
    const neutActor = { ...actorBefore, lastPrepackRatio: 'balanced_packs', lastNpiGate: 'full_launch' };
    const neutSim = simulateCounterfactualMonth(evalGame, m, neutActor, arena, shock, { ...dec, tailCutPct: 0, npiGate: 'full_launch', prepackRatio: 'balanced_packs' }, null, true);
    const gainVsNeut = cur.ebtEur - neutSim.ebtEur;
    const fairGainVsNeut = gainVsNeut + tailCarry;
    const gapVsSweet = planCut > pruneCfg.max ? (cur.ebtEur - sim({ tailCutPct: pruneCfg.target }).ebtEur) : 0;
    const gainDefer = dec.npiGate === 'defer_hold' ? (cur.ebtEur - sim({ npiGate: 'full_launch' }).ebtEur) : 0;
    if (planCut > pruneCfg.max && (fairGainVsNeut <= -3_000 || gapVsSweet <= -3_000 || cur.portfolioTrustDelta <= -1.5)) {
      pfEmitted = true;
      rawNeg.push(mkNeg('portfolio_sku', 'Portfolio & SKU', 1, Math.min(-3_000, gainVsNeut, gapVsSweet), `Over-pruning (${planCut}% SKU cut) eroded halo demand & trust`, `${fmtUnits(cur.portfolio.activeSkuCount)} SKUs · ${cur.portfolioTrustDelta} trust`, `Cutting past the ${pruneCfg.min}–${pruneCfg.max}% Pareto sweet spot forfeited revenue and retailer confidence.${reintroNote}${sleeperMissNote}`));
    } else if (dec.npiGate === 'defer_hold' && gainDefer < 3_000 && (fairGainVsNeut <= -3_000 || gainDefer <= -3_000 || cur.portfolioTrustDelta <= -1.5)) {
      pfEmitted = true;
      rawNeg.push(mkNeg('portfolio_sku', 'Portfolio & SKU', 1, Math.min(-3_000, gainVsNeut, gainDefer), 'Deferring Hero NPI depressed ASP mix & commercial trust', `${cur.portfolioTrustDelta} trust`, `Reserve Defer NPI for severe Tier-2 specialty material bottlenecks.${reintroNote}${sleeperMissNote}`));
    } else if (fairGainVsNeut >= 3_000) {
      pfEmitted = true;
      rawPos.push(mkPos('portfolio_sku', 'Portfolio & SKU', 1, Math.max(3_000, gainVsNeut > 0 ? gainVsNeut : fairGainVsNeut), `${effCut > 0 ? `${effCut}% SKU pruning` : 'Stage 1 assortment'} cut complexity & relieved capacity`, `${fmtUnits(cur.portfolio.activeSkuCount)} SKUs · ${cur.portfolio.wapeDeltaPp.toFixed(2)} pp WAPE`, `Saved ${fmtEurK(cur.portfolio.complexityCostSavedEur)} complexity OpEx while easing factory and DC load.${cur.portfolio.tailExitWriteOffEur > 0 ? ` Exit write-off: -${fmtEurK(cur.portfolio.tailExitWriteOffEur)}.` : ''}${reintroNote}${sleeperMissNote}`));
    } else if (fairGainVsNeut <= -3_000) {
      pfEmitted = true;
      rawNeg.push(mkNeg('portfolio_sku', 'Portfolio & SKU', 1, Math.min(-3_000, fairGainVsNeut), `Assortment settings trailed baseline by ${fmtEurK(Math.abs(fairGainVsNeut))}`, `${fmtUnits(cur.portfolio.activeSkuCount)} SKUs`, `Re-align Stage 1 SKU cut (${pruneCfg.min}–${pruneCfg.max}%), exit pace, NPI gate, and pre-pack mode.${reintroNote}${sleeperMissNote}`));
    }
  }
  if (!pfEmitted && sleeper.occurred && !sleeper.captured) {
    pfEmitted = true;
    rawNeg.push(mkNeg('portfolio_sku', 'Portfolio & SKU', 1, -Math.max(3_000, sleeper.missedMarginEur), `SKU cut missed breakout sleeper "${sleeper.title}"`, `-${fmtUnits(sleeper.lostUnits)} u · ${fmtEurK(sleeper.missedMarginEur)}`, `Breakout demand threshold was ${sleeper.cutThresholdPct}% cut (active cut ${effCut}%).${reintroNote}${sleeperMissNote}`, true, 'Stage 1'));
  }
  if (!pfEmitted && effCut === 0 && (cur.multiConstraints.bindingCount > 0 || cur.constraints.hasPushback || cur.stockoutUnits > 0 || cur.peakHubUtilPct >= 90)) {
    const upsideSweet = sim({ tailCutPct: pruneCfg.target }).ebtEur - cur.ebtEur;
    if (upsideSweet >= 18_000) rawNeg.push(mkNeg('portfolio_sku', 'Portfolio & SKU', 1, -upsideSweet, `${pruneCfg.baseSkus} unpruned SKUs left +${fmtEurK(upsideSweet)} Stage 1 upside on the table`, `Missed +${fmtEurK(upsideSweet)} · Stage 1`, `Open Go Deeper → Stage 1 and prune ${pruneCfg.min}–${pruneCfg.max}% long-tail SKUs to cut changeovers, WAPE noise, and complexity OpEx.`, true, 'Stage 1'));
  }
  const swFee = Math.round(cur.portfolio.policySwitchFeeEur || 0);
  if (swFee > 0) {
    rawNeg.push(mkNeg('policy_switch', 'Policy Switch Fee', 1, -swFee, `Policy switch incurred ${fmtEurK(swFee)} transition fee`, `-${fmtEurK(swFee)} switch fee`, 'Switching pre-pack mode or relaunching a deferred NPI carries a one-time transition charge.'));
  }

  if (isFashion) {
    const offPct = dec.proactiveOffloadPct || 0;
    const offRef = offPct > 0 ? sim({ proactiveOffloadPct: 0 }) : (m <= 5 ? sim({ proactiveOffloadPct: 25 }) : null);
    if (offRef) {
      const offDelta = offPct > 0 ? cur.ebtEur - offRef.ebtEur : offRef.ebtEur - cur.ebtEur;
      if (offPct > 0 && offDelta >= 2_500) rawPos.push(mkPos('proactive_offload', 'Proactive AW Offload', 4, offDelta, `${offPct}% proactive offload avoided 6× reactive overflow`, `+${fmtEurK(offDelta)} flow`, 'Pre-staging wholesale waves at 4× manual rate beat reactive double-handling.'));
      else if (offPct > 0 && offDelta <= -2_500) rawNeg.push(mkNeg('proactive_offload', 'Proactive AW Offload', 4, offDelta, `${offPct}% proactive offload spent staging fees without wave relief`, `${offPct}% offload`, 'Automated Hub wave speed had headroom; hold 0% manual offload in slack months.'));
      else if (offPct === 0 && offDelta >= 4_000) rawNeg.push(mkNeg('proactive_offload', 'Proactive AW Offload', 4, -offDelta, `0% proactive offload triggered reactive overflow (+${fmtEurK(offDelta)} missed)`, `Missed +${fmtEurK(offDelta)} · Stage 4`, 'Pre-stage ~25% of AW wholesale volume at Manual Overflow Site (4× vs 6× reactive double-handling).', true, 'Stage 4'));
    }
    const clrPct = dec.skuClearancePct || 0;
    const clrRef = clrPct > 0 ? sim({ skuClearancePct: 0 }) : ((actorBefore.nonMoverUnits || 0) > 8_000 ? sim({ skuClearancePct: 30 }) : null);
    if (clrRef) {
      const clrDelta = clrPct > 0 ? cur.ebtEur - clrRef.ebtEur : clrRef.ebtEur - cur.ebtEur;
      const freed = Math.abs((cur.realized.proactiveClearedUnits || 0) - (clrRef.realized.proactiveClearedUnits || 0));
      if (clrPct > 0 && (clrDelta >= 2_500 || freed >= 1_500)) rawPos.push(mkPos('sku_clearance', 'SKU Clearance', 1, Math.max(2_500, clrDelta), `${clrPct}% SKU clearance freed ${fmtUnits(freed)} non-mover units`, `${fmtUnits(freed)} u cleared`, 'Proactive outlet clearance eased Manual Overflow Site racking ahead of Jan/Jul seasonal gates.'));
      else if (clrPct > 0 && clrDelta <= -3_500) rawNeg.push(mkNeg('sku_clearance', 'SKU Clearance', 1, clrDelta, `${clrPct}% SKU clearance discounted stock prematurely`, `${fmtUnits(freed)} u cleared`, 'Reserve aggressive clearance for heavy non-mover overhang or pre-Jan/Jul gates.'));
      else if (clrPct === 0 && clrDelta >= 4_000) rawNeg.push(mkNeg('sku_clearance', 'SKU Clearance', 1, -clrDelta, `Holding ${fmtUnits(actorBefore.nonMoverUnits)} non-movers missed +${fmtEurK(clrDelta)}`, `Missed +${fmtEurK(clrDelta)} · Stage 1`, 'Clear ~30% slow stock ahead of Jan/Jul gates to avoid 72% COGS forced liquidation.', true, 'Stage 1'));
    }
  }

  const rFair = dec.customerPolicy === 'fair_share' ? cur : sim({ customerPolicy: 'fair_share' });
  const hasShortage = cur.customerAllocation.shortageUnits > 0 || cur.slaChargebackEur > 0 || rFair.slaChargebackEur > 0;
  const rLp = dec.customerPolicy === 'pocket_margin_lp' ? cur : (hasShortage ? sim({ customerPolicy: 'pocket_margin_lp' }) : null);
  const gainVsFair = cur.ebtEur - rFair.ebtEur, gapVsLp = rLp ? (cur.ebtEur - rLp.ebtEur) : 0;
  const polLabel = ALLOCATION_POLICY_CATALOG[dec.customerPolicy]?.shortLabel || dec.customerPolicy;
  if (cur.slaChargebackEur >= 5_000 || (hasShortage && gapVsLp <= -10_000)) {
    const isMissed = dec.customerPolicy === 'fair_share';
    rawNeg.push(mkNeg('customer_cts', 'Customer & SLAs', 5, Math.min(-5_000, gapVsLp, -cur.slaChargebackEur), cur.slaChargebackEur >= 5_000 ? `-${fmtEurK(cur.slaChargebackEur)} Key-Account OTIF chargebacks & CTS drag vs Pocket-Margin LP` : `${polLabel} trailed Pocket-Margin LP by ${fmtEurK(Math.abs(gapVsLp))}`, cur.slaChargebackEur > 0 ? `-${fmtEurK(cur.slaChargebackEur)} SLA · Stage 5` : `Missed +${fmtEurK(Math.abs(gapVsLp))} · Stage 5`, 'Stage 5 Pocket-Margin LP shields 95% Key-Account OTIF floors first and rations thin-margin Off-Price pallets.', isMissed, isMissed ? 'Stage 5' : null, { hasCashPenalty: cur.slaChargebackEur >= 5_000 }));
  } else if (dec.customerPolicy !== 'fair_share' && (gainVsFair >= 3_000 || (hasShortage && cur.slaChargebackEur === 0 && rFair.slaChargebackEur > 0))) {
    const impact = Math.max(3_000, gainVsFair, rFair.slaChargebackEur);
    rawPos.push(mkPos('customer_cts', 'Customer & SLAs', 5, impact, `${polLabel} protected 95% Key-Account SLAs & Pocket Margin`, cur.slaChargebackEur === 0 && rFair.slaChargebackEur > 0 ? `€0 SLA (saved ${fmtEurK(rFair.slaChargebackEur)})` : `+${fmtEurK(impact)} CTS`, 'Prioritized high-pocket-margin tiers and contractual OTIF floors while rationing Off-Price demand.'));
  }

  const churnTaxEur = Math.round(ctx.realizedSummary?.churnTaxEur ?? cur.churnTaxEur ?? 0);
  if (churnTaxEur >= 12_000) rawNeg.push(mkNeg('frozen_churn', 'Frozen Window', 4, -churnTaxEur, 'Order swing inside 90% frozen window triggered Late-Churn Tax', `-${fmtEurK(churnTaxEur)} churn`, 'Dampen month-to-month consensus swings and pull peak volume forward early to reduce frozen-horizon penalties.'));

  if (!rawPos.some((p) => p.ebtImpactEur >= 2_500)) {
    if (dec.airChasePct <= 8 && dec.markdownAction === 'hold') {
      const savedEur = Math.max(3_000, cur.ebtEur - sim({ airChasePct: 18 }).ebtEur);
      rawPos.push(mkPos('ocean_price_discipline', 'Steady Ocean & Price Discipline', 4, savedEur, `Ocean-first pacing & full-price discipline delivered ${cur.serviceLevelPct.toFixed(1)}% fill`, `${cur.serviceLevelPct.toFixed(1)}% fill · ${cur.co2Tonnes.toFixed(1)} tCO₂e`, `Avoided +${fmtEurK(savedEur)} in unnecessary expedited air & carbon spend while holding full gross margin.`));
    } else {
      rawPos.push(mkPos('consensus_fit', 'Consensus Forecast Fit', 3, Math.max(2_500, cur.grossFvaEur, 3_500), `Demand & supply plan served ${fmtUnits(cur.realized.unitsSold)} realized units (${cur.serviceLevelPct.toFixed(1)}% fill)`, `${cur.consWapePct.toFixed(1)}% WAPE · ${cur.serviceLevelPct.toFixed(1)}% fill`, `Maintained ${cur.serviceLevelPct.toFixed(1)}% customer availability across regional distribution hubs.`));
    }
  }

  const positives = rawPos.sort((a, b) => b.ebtImpactEur - a.ebtImpactEur).slice(0, 4);
  const negatives = selectTopNegatives(rawNeg);
  return {
    positives, negatives, totalPositiveEur: positives.reduce((s, item) => s + item.ebtImpactEur, 0),
    totalNegativeEur: negatives.reduce((s, item) => s + item.ebtImpactEur, 0),
    isCleanExecution: negatives.length === 0, topPositive: positives[0] || null, topNegative: negatives[0] || null,
    headlineTakeaway: buildHeadlineTakeaway(positives, negatives),
  };
}
