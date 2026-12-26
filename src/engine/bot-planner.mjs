/**
 * ChainCraft — Shadow OR Optimizer Bot 1-Step Preview Planner
 * Pure, zero-peek 1-step preview evaluator dynamically weighing tactical shock
 * responses (including cancel_tail, saf_book, flexible_tooling, feeder charters,
 * and Fashion wave offloads) strictly from visible turn state and forecast arena.
 */

import { SEASONALITY_WEIGHTS } from './catalog.mjs';
import { computeConsensusDemand, generateSalesInputs } from './demand-consensus.mjs';
import { FASHION_SEASONALITY_WEIGHTS, getDomainCoverPolicy } from './domain-packs.mjs';
import { runForecastArena } from './forecast-models.mjs';
import { sumActorPipeline, sumFamilyUnits } from './game-eval.mjs';
import { applyPortfolioDemand, evaluatePlanPhysics, resolveHorizonRmse } from './ibp-helpers.mjs';
import { evaluatePortfolioPolicy, SKU_REINTRO_MAX_PCT_PER_MO } from './portfolio-engine.mjs';
import { clamp } from './rng.mjs';
import { getScenario } from './shocks.mjs';

function buildBaseBotDecision(actor, shock, monthIdx, isFashion) {
  const m = clamp(Math.trunc(Number(monthIdx) || 0), 0, 11);
  const priorCut = actor?.plannedTailCutPct ?? actor?.committedTailCutPct ?? 0;
  const mdThresh = getDomainCoverPolicy(isFashion ? 'fashion_house' : 'consumer_goods').botMarkdownOnHandUnits;
  return {
    modelId: 'ensemble',
    salesWeightPct: 38,
    familyWeights: {},
    autoDebias: true,
    auditedIds: ['sales_vp', 'ecom_lead', 'ka_dir'],
    opsResponseId: 'rebalance_smooth',
    airChasePct: (actor?.carbonPriceEur ?? 85) >= 115 ? 2 : (actor?.leadTimeDays ?? 34) >= 46 ? 8 : 4,
    hubShiftPct: 5,
    pullForwardPct: 14,
    markdownAction: ((isFashion ? (m === 5 || m === 11) : m === 11) && sumFamilyUnits(actor?.onHandByFamily) > mdThresh)
      ? 'targeted'
      : 'hold',
    shockOptionId: shock?.options?.[0]?.id || null,
    tailExitPace: 'phased_2m',
    tailCutPct: isFashion
      ? Math.max(24, Math.max(0, priorCut - SKU_REINTRO_MAX_PCT_PER_MO))
      : Math.max(14, Math.max(0, priorCut - SKU_REINTRO_MAX_PCT_PER_MO)),
    npiGate: shock ? 'phased_focus' : 'full_launch',
    prepackRatio: 'balanced_packs',
    customerPolicy: 'pocket_margin_lp',
    ...(isFashion ? {
      proactiveOffloadPct: m <= 3 ? 25 : 0,
      skuClearancePct: (actor?.nonMoverUnits || 0) > 12_000
        || ((m === 4 || m === 5 || m === 10 || m === 11) && (actor?.nonMoverUnits || 0) > 5_000)
        ? 30 : (actor?.nonMoverUnits || 0) > 5_500 ? 15 : 0,
    } : {}),
  };
}

function resolveBotArena(game, actor, monthIdx, domainId, arenaOverride) {
  if (arenaOverride?.models?.length) return arenaOverride;
  const useUncensoredBotHist = actor === game?.bot
    && (game?.human?.censoredMonthsCount || 0) > 0
    && game?.botHistoryByFamily;
  if (useUncensoredBotHist) {
    return runForecastArena({
      historyByFamily: game.botHistoryByFamily,
      promoSignals: game.promoSignals,
      macroSignals: game.macroSignals,
      monthIdx,
      volatilityPct: game.scenario?.effectiveVolatility ?? game.scenario?.baseVolatility ?? 18,
      seed: game.seed,
      leadTimeDays: actor?.leadTimeDays ?? game.scenario?.baseLeadTimeDays ?? 34,
      domainId,
    });
  }
  if (game?.currentArena?.models?.length) return game.currentArena;
  if (game?.historyByFamily) {
    return runForecastArena({
      historyByFamily: game.historyByFamily,
      promoSignals: game.promoSignals,
      macroSignals: game.macroSignals,
      monthIdx,
      volatilityPct: game.scenario?.effectiveVolatility ?? game.scenario?.baseVolatility ?? 18,
      seed: game.seed ?? 2026,
      leadTimeDays: actor?.leadTimeDays ?? game.scenario?.baseLeadTimeDays ?? 34,
      domainId,
    });
  }
  return null;
}

function fallbackStaticShockSort(shock) {
  return [...shock.options].sort((a, b) =>
    ((b.effects?.cashDeltaEur || 0) - (b.effects?.leadTimeDelta || 0) * 18_000 - Math.max(0, 1 - Number(b.effects?.nextMonthHubCapMult ?? 1)) * 260_000)
    - ((a.effects?.cashDeltaEur || 0) - (a.effects?.leadTimeDelta || 0) * 18_000 - Math.max(0, 1 - Number(a.effects?.nextMonthHubCapMult ?? 1)) * 260_000))[0];
}

function scoreOptionHorizonCarryover({
  preview, shockFx, effLead, effCarbon, effAirScale, maxLead, maxCarbon,
  actor, monthIdx, consensusTotal, isFashion,
}) {
  const rem = Math.max(0, 11 - monthIdx);
  const pm = preview.projectedMetrics;
  const c = preview.constraints;
  const leadCarry = Math.max(0, maxLead - effLead) * Math.min(rem, 4) * 6_200;
  const nextHubCarry = -Math.max(0, 1 - Number(shockFx?.nextMonthHubCapMult ?? 1)) * 260_000;

  const carbonRateSaved = Math.max(0, maxCarbon - effCarbon);
  const airSaved = Math.max(0, 1.0 - effAirScale);
  const expectedMonthlyCo2 = Math.max(isFashion ? 22 : 52, Number(pm.co2Tonnes) || 0);
  const safCarbonCarry = rem * (carbonRateSaved * expectedMonthlyCo2 + airSaved * (isFashion ? 11 : 24) * effCarbon)
    + airSaved * Math.min(rem, 6) * 55_000;

  const existingFuturePipe = actor?.pipelineByFamily ? sumActorPipeline(actor, monthIdx) : 0;
  const futureOceanAdded = Math.max(0, (c.oceanUnits || 0) - (pm.exactSameMonthOcean || 0));
  const trimReq = Math.max(0, Number(shockFx?.trimPipelineUnits) || 0);
  const seasonWeights = isFashion ? FASHION_SEASONALITY_WEIGHTS : SEASONALITY_WEIGHTS;
  const gateIdx = isFashion && monthIdx < 5 ? 5 : 11;
  const monthsToGate = Math.max(0, gateIdx - monthIdx);
  let gateBalanceCarry = 0;
  if (monthsToGate <= 3 || trimReq > 0) {
    const curW = Math.max(0.2, seasonWeights[monthIdx] || 1);
    let remDemandToGate = 0;
    for (let k = monthIdx + 1; k <= gateIdx; k += 1) {
      remDemandToGate += consensusTotal * ((seasonWeights[k] || 1) / curW);
    }
    const gateCap = getDomainCoverPolicy(isFashion ? 'fashion_house' : 'consumer_goods').gateCapUnits;
    const actualTrimmed = Math.min(trimReq, existingFuturePipe + futureOceanAdded);
    const postTrimInv = Math.max(0, (pm.endOnHand || 0) + existingFuturePipe + futureOceanAdded - actualTrimmed);
    const overhangUnits = Math.max(0, postTrimInv - (remDemandToGate * 0.72 + gateCap));
    const overhangDrag = overhangUnits * 14.5 + Math.max(0, overhangUnits - 18_000) * 3.5;
    const starvedFloor = isFashion ? 78_000 : 12_000;
    const starvedUnits = trimReq > 0 ? Math.max(0, (remDemandToGate * 0.92 + starvedFloor) - postTrimInv) : 0;
    gateBalanceCarry = -Math.round(overhangDrag + Math.min(actualTrimmed, starvedUnits) * 9.5);
  }

  const moqSurplus = Math.max(0, Number(c.moqSurplusUnits) || 0);
  const stockCoverRatio = (sumFamilyUnits(actor?.onHandByFamily) + existingFuturePipe) / Math.max(1, consensusTotal);
  const moqOverhangDrag = moqSurplus > 0
    ? moqSurplus * clamp(3.5 + stockCoverRatio * 5.2 + (monthIdx >= 5 ? 2.8 : 0), 4.0, 14.5)
    : 0;
  const factoryStrainDrag = (!c.overtimeFlex && (c.overtimeUnits || 0) > 0) ? c.overtimeUnits * 4.2 : 0;

  return Math.round(leadCarry + nextHubCarry + safCarbonCarry + gateBalanceCarry - moqOverhangDrag - factoryStrainDrag);
}

/**
 * Select the Shadow OR Optimizer Bot's monthly decision using a 1-step Stage 1–6
 * preview evaluation across active shock options (zero future actuals peeking).
 */
export function pickBotDecision(game, actor, shock, domainId = null, arenaOverride = null) {
  const domId = (domainId || game?.domainId) === 'fashion_house' ? 'fashion_house' : 'consumer_goods';
  const isFashion = domId === 'fashion_house';
  const m = clamp(Math.trunc(Number(game?.monthIndex ?? 0)), 0, 11);
  const baseDec = buildBaseBotDecision(actor, shock, m, isFashion);

  if (!shock || !Array.isArray(shock.options) || shock.options.length === 0) {
    return { ...baseDec, shockOptionId: null };
  }
  if (shock.options.length === 1) {
    return { ...baseDec, shockOptionId: shock.options[0].id };
  }

  const arena = resolveBotArena(game, actor, m, domId, arenaOverride);
  if (!arena || !actor?.onHandByFamily || !actor?.pipelineByFamily) {
    return { ...baseDec, shockOptionId: fallbackStaticShockSort(shock)?.id || shock.options[0].id };
  }

  const scenario = game?.scenario || getScenario(isFashion ? 'fashion_balanced' : 'balanced_year');
  const seed = Number.isFinite(Number(game?.seed)) ? Math.round(Number(game.seed)) : (scenario.defaultSeed || 2026);
  const budgetUnits = game?.budgetBaseline?.[m]?.unitsSold ?? null;
  const rawModel = arena.models.find((mod) => mod.id === baseDec.modelId) || arena.models[0];
  const rawSalesInputs = generateSalesInputs({
    statByFamily: rawModel.forecastByFamily, monthIdx: m, scenarioId: scenario.id,
    shock, seed, domainId: domId, labelPack: game?.labelPack || null,
  });
  const rawConsensus = computeConsensusDemand({
    statByFamily: rawModel.forecastByFamily, proposals: rawSalesInputs.proposals,
    salesWeightPct: baseDec.salesWeightPct, familyWeights: baseDec.familyWeights,
    autoDebias: baseDec.autoDebias, auditedIds: baseDec.auditedIds, currentTrust: actor.trust ?? 72,
    budgetUnits, blindConsensus: false, domainId: domId, scenarioId: scenario.id, labelPack: game?.labelPack || null,
  });
  const portfolio = evaluatePortfolioPolicy({
    tailCutPct: baseDec.tailCutPct, npiGate: baseDec.npiGate, prepackRatio: baseDec.prepackRatio,
    baseDemandByFamily: rawConsensus.consensusByFamily, priorCommittedCutPct: actor.committedTailCutPct || 0,
    tailExitPace: baseDec.tailExitPace, priorExitQueue: actor.tailExitQueue || [],
    priorPrepackRatio: m > 0 ? (actor.lastPrepackRatio ?? null) : null,
    priorNpiGate: m > 0 ? (actor.lastNpiGate ?? null) : null,
    seed, monthIdx: m, scenarioId: scenario.id, domainId: domId,
  });
  const { selectedModel, consensus } = applyPortfolioDemand({
    rawConsensus, arena: null, selectedModel: rawModel, salesInputs: rawSalesInputs,
    portfolio, decision: baseDec, currentTrust: actor.trust ?? 72, budgetUnits,
    domainId: domId, scenarioId: scenario.id, labelPack: game?.labelPack || null,
  });
  const horizonRmseUnits = resolveHorizonRmse(selectedModel);

  const candidates = shock.options.map((opt) => {
    const shockFx = opt.effects || {};
    const candDec = { ...baseDec, shockOptionId: opt.id };
    const effLead = clamp((actor.leadTimeDays ?? 34) + (shockFx.leadTimeDelta || 0), 25, 75);
    const effCarbon = Number(shockFx.carbonPriceSet ?? shockFx.carbonPriceEur ?? actor.carbonPriceEur ?? 85);
    const effAirScale = clamp(Number(shockFx.airDistanceScale ?? actor.airEmissionScale ?? 1.0), 0.5, 1.5);
    const preview = evaluatePlanPhysics({
      actor, monthIdx: m, decision: candDec, consensusByFamily: consensus.consensusByFamily,
      vintageConsensusUnits: consensus.totalConsensusUnits, shock, shockFx,
      effLead, effCarbon, effAirScale, portfolio, opsResponseId: candDec.opsResponseId,
      skipPushbackOptions: true, skipGraph: true, horizonRmseUnits, domainId: domId, labelPack: game?.labelPack || null,
    });
    return { opt, shockFx, effLead, effCarbon, effAirScale, preview };
  });

  const maxLead = Math.max(...candidates.map((x) => x.effLead));
  const maxCarbon = Math.max(...candidates.map((x) => x.effCarbon));
  let bestOpt = candidates[0].opt;
  let bestScore = -Infinity;
  for (const cand of candidates) {
    const carryEur = scoreOptionHorizonCarryover({
      ...cand, maxLead, maxCarbon, actor, monthIdx: m,
      consensusTotal: consensus.totalConsensusUnits, isFashion,
    });
    const totalScore = cand.preview.projectedMetrics.ebtEur + carryEur;
    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestOpt = cand.opt;
    }
  }

  return { ...baseDec, shockOptionId: bestOpt.id };
}
