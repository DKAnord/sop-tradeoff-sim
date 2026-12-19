/**
 * ChainCraft — Full 5-Stage Monthly IBP Control Tower Cycle Engine
 * Orchestrates Forecast Arena, Demand Consensus, Supply Network Graph & Ops Pushback,
 * Zero-Plug PVM Bridge, C-Suite Debate, Vintage FVA, Closed-Loop DEC-XX Post-Mortem,
 * and a live Shadow Integrated OR Bot on identical seeded demand & shocks.
 */

import { ANNUAL_BASE_UNITS, FAMILIES, FAMILY_BY_ID, FAMILY_IDS, MONTH_NAMES, SEASONALITY_WEIGHTS } from './catalog.mjs';
import { computeConsensusDemand, generateSalesInputs } from './demand-consensus.mjs';
import { generateDemandHistory, MODEL_IDS, runForecastArena } from './forecast-models.mjs';
import { computeZeroPlugBridge, runExecutiveDebate } from './finance-bridge.mjs';
import {
  buildBudgetBaseline, buildIbpCoaching, classifyIbpArchetype, computeIbpRank,
  computeMonthPnl, MARKDOWN_ACTIONS, sumActorPipeline, sumFamilyUnits, summarizeIbpActor,
} from './game-eval.mjs';
import {
  buildActualDemand, buildDecisionPostMortem, buildSignals, reconcilePushbackOptions, scaleFamilyMap,
} from './ibp-helpers.mjs';
import { clamp, round } from './rng.mjs';
import { getScenario, getShockForMonth } from './shocks.mjs';
import { evaluateSupplyConstraints, PUSHBACK_IDS } from './supply-network.mjs';
import { createVintageTracker, realizeMonthVintage, recordCycleVintage, summarizeVintageMetrics } from './vintage-fva.mjs';

export { MARKDOWN_ACTIONS, MONTH_NAMES, FAMILY_BY_ID };

const OPS_LABELS = Object.freeze({
  overtime_3pl: 'Approve Overtime & 3PL Overflow', air_nearshore: 'Activate Air-Chase & Nearshore Flex',
  rebalance_smooth: 'Rebalance Hubs & Pull-Forward Peak', ration_defer: 'Ops Pushback: Ration Wholesale & Defer Promo',
});

function createActor(scenario, onHandTotal) {
  const onHandByFamily = {};
  const pipelineByFamily = {};
  const lag = Math.max(0.5, scenario.baseLeadTimeDays / 30);
  const full = Math.ceil(lag);
  let assignedOnHand = 0;
  let initialPipeline = 0;
  FAMILIES.forEach((fam, idx) => {
    const oh = idx === FAMILIES.length - 1 ? onHandTotal - assignedOnHand : Math.round(onHandTotal * fam.share);
    onHandByFamily[fam.id] = oh;
    assignedOnHand += oh;
    const pipe = new Array(24).fill(0);
    for (let i = 0; i < full; i += 1) {
      const w = i < full - 1 ? 1 : (lag - Math.floor(lag) || 1);
      const q = (ANNUAL_BASE_UNITS / 12) * fam.share * SEASONALITY_WEIGHTS[i % 12] * 0.92 * w;
      pipe[i] = q;
      initialPipeline += q;
    }
    pipelineByFamily[fam.id] = pipe;
  });
  return {
    cashEur: 2_800_000, onHandByFamily, pipelineByFamily, leadTimeDays: scenario.baseLeadTimeDays,
    carbonPriceEur: scenario.baseCarbonPriceEur, airEmissionScale: 1.0, warehouseFactor: 1.0,
    frozenCommitmentUnits: Math.round((ANNUAL_BASE_UNITS / 12) * SEASONALITY_WEIGHTS[0] * 0.92),
    prevLag1Total: null, prevLag2Total: null, trust: 72,
    initialInflow: onHandTotal + initialPipeline, cumOrdered: 0, cumTrimmed: 0,
    cumRevenueEur: 0, cumEbtEur: 0, cumDemand: 0, cumStockouts: 0, cumSold: 0, cumLiquidated: 0,
    cumMoved: 0, cumCo2Kg: 0, cumChurnTaxEur: 0, peakWorkingCapitalEur: 0, peakHubUtilPct: 0,
    monthlyLog: [], decisionLog: [], vintage: createVintageTracker(),
  };
}

function cloneActor(a) {
  return {
    ...a, onHandByFamily: { ...a.onHandByFamily },
    pipelineByFamily: Object.fromEntries(FAMILY_IDS.map((f) => [f, [...a.pipelineByFamily[f]]])),
    monthlyLog: [...a.monthlyLog], decisionLog: [...a.decisionLog],
    vintage: { cycles: a.vintage.cycles.map((c) => ({ ...c })) },
  };
}

function normalizeDecision(decision, arena, shock) {
  return {
    modelId: MODEL_IDS.includes(decision?.modelId) ? decision.modelId : arena.recommendedModelId,
    salesWeightPct: clamp(Number(decision?.salesWeightPct ?? 40), 0, 100),
    familyWeights: decision?.familyWeights && typeof decision.familyWeights === 'object' ? { ...decision.familyWeights } : {},
    autoDebias: Boolean(decision?.autoDebias),
    auditedIds: Array.isArray(decision?.auditedIds) ? [...decision.auditedIds] : [],
    opsResponseId: decision?.opsResponseId && PUSHBACK_IDS.includes(decision.opsResponseId) ? decision.opsResponseId : null,
    airChasePct: clamp(Number(decision?.airChasePct ?? 6), 0, 40),
    hubShiftPct: clamp(Number(decision?.hubShiftPct ?? 0), -30, 40),
    pullForwardPct: clamp(Number(decision?.pullForwardPct ?? 0), 0, 30),
    markdownAction: MARKDOWN_ACTIONS[decision?.markdownAction] ? decision.markdownAction : 'hold',
    shockOptionId: shock ? (shock.options.find((o) => o.id === decision?.shockOptionId)?.id || shock.options[0].id) : null,
  };
}

function getArenaAndShock(game) {
  const m = Math.min(11, game.monthIndex);
  const shock = getShockForMonth(game.scenario, m);
  const arena = game.currentArena || runForecastArena({
    historyByFamily: game.historyByFamily, promoSignals: game.promoSignals, macroSignals: game.macroSignals,
    monthIdx: m, volatilityPct: game.scenario.baseVolatility, seed: game.seed,
  });
  return { shock, arena };
}

function pickBotDecision(game, actor, shock) {
  const shockOpt = shock
    ? [...shock.options].sort((a, b) =>
      ((b.effects.cashDeltaEur || 0) - (b.effects.leadTimeDelta || 0) * 18_000) -
      ((a.effects.cashDeltaEur || 0) - (a.effects.leadTimeDelta || 0) * 18_000))[0]
    : null;
  return {
    modelId: 'ensemble', salesWeightPct: 38, familyWeights: {}, autoDebias: true,
    auditedIds: ['sales_vp', 'ecom_lead', 'ka_dir'], opsResponseId: 'rebalance_smooth',
    airChasePct: actor.carbonPriceEur >= 115 ? 2 : actor.leadTimeDays >= 46 ? 8 : 4,
    hubShiftPct: 18, pullForwardPct: 14,
    markdownAction: game.monthIndex === 11 && sumFamilyUnits(actor.onHandByFamily) > 42_000 ? 'targeted' : 'hold',
    shockOptionId: shockOpt?.id || null,
  };
}

function evalStagePreview(game, actor, arena, shock, rawDecision, includeDebate) {
  const decision = normalizeDecision(rawDecision, arena, shock);
  const selectedModel = arena.models.find((m) => m.id === decision.modelId) || arena.models[0];
  const salesInputs = generateSalesInputs({
    statByFamily: selectedModel.forecastByFamily, monthIdx: game.monthIndex,
    scenarioId: game.scenario.id, shock, seed: game.seed,
  });
  const consensus = computeConsensusDemand({
    statByFamily: selectedModel.forecastByFamily, proposals: salesInputs.proposals,
    salesWeightPct: decision.salesWeightPct, familyWeights: decision.familyWeights,
    autoDebias: decision.autoDebias, auditedIds: decision.auditedIds, currentTrust: actor.trust,
  });
  const shockOpt = shock ? shock.options.find((o) => o.id === decision.shockOptionId) || shock.options[0] : null;
  const shockFx = shockOpt?.effects || {};
  const effLead = clamp(actor.leadTimeDays + (shockFx.leadTimeDelta || 0), 25, 75);
  const effCarbon = shockFx.carbonPriceSet ?? shockFx.carbonPriceEur ?? actor.carbonPriceEur;
  const effAirScale = clamp(Number(shockFx.airDistanceScale ?? actor.airEmissionScale ?? 1.0), 0.5, 1.5);
  const supplyDemandByFamily = scaleFamilyMap(consensus.consensusByFamily, Number(shockFx.demandMult ?? 1.0));
  let constraints = evaluateSupplyConstraints({
    consensusByFamily: supplyDemandByFamily, totalConsensusUnits: sumFamilyUnits(supplyDemandByFamily),
    onHandByFamily: actor.onHandByFamily, pipeline: actor.pipelineByFamily.core,
    leadTimeDays: effLead, airChasePct: decision.airChasePct, hubShiftPct: decision.hubShiftPct,
    pullForwardPct: decision.pullForwardPct, carbonPriceEur: effCarbon, airEmissionScale: effAirScale,
    instantAirUnits: Number(shockFx.instantAirUnits ?? 0),
    shock: shock ? { ...shock, ...shockFx } : null,
    frozenCommitmentUnits: actor.frozenCommitmentUnits, prevLag1Total: actor.prevLag1Total,
    prevLag2Total: actor.prevLag2Total, useVintageChurn: true,
    vintageConsensusUnits: consensus.totalConsensusUnits, opsResponseId: decision.opsResponseId,
    skipPushbackOptions: !includeDebate,
  });
  if (includeDebate) {
    constraints = reconcilePushbackOptions({
      actor, monthIdx: game.monthIndex, decision, shock, shockFx, effLead, effCarbon, effAirScale,
      supplyDemandByFamily, vintageConsensusUnits: consensus.totalConsensusUnits,
      consensusByFamily: consensus.consensusByFamily, constraints,
    });
  }
  const projectedMetrics = computeMonthPnl({
    actor, monthIdx: game.monthIndex, demandByFamily: consensus.consensusByFamily, shockFx, decision, constraints, isDec: game.monthIndex === 11,
  });
  const bridge = computeZeroPlugBridge({ budgetBaseline: game.budgetBaseline[game.monthIndex], planMetrics: projectedMetrics });
  const debate = includeDebate
    ? runExecutiveDebate({
      planMetrics: projectedMetrics, constraints, consensusMeta: consensus, bridge,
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
  return { decision, selectedModel, salesInputs, consensus, constraints, projectedMetrics, bridge, debate, shockOpt, shockFx };
}

/** Initialize a fresh 12-Month 5-Stage IBP Control Tower session */
export function createIbpGame({ scenarioId = 'balanced_year', seed = null } = {}) {
  const scenario = getScenario(scenarioId);
  const resolvedSeed = Number.isFinite(Number(seed)) && seed !== null ? Math.round(Number(seed)) : scenario.defaultSeed;
  const historyByFamily = generateDemandHistory(resolvedSeed, scenario.baseVolatility);
  const { promoSignals, macroSignals } = buildSignals(resolvedSeed);
  const actualByFamily = buildActualDemand({ scenario, promoSignals, macroSignals, seed: resolvedSeed, volPct: scenario.baseVolatility });
  const currentArena = runForecastArena({
    historyByFamily, promoSignals, macroSignals, monthIdx: 0, volatilityPct: scenario.baseVolatility, seed: resolvedSeed,
  });
  const initOnHand = Math.round((ANNUAL_BASE_UNITS / 12) * SEASONALITY_WEIGHTS[0] * 0.72);
  return {
    scenario, seed: resolvedSeed, monthIndex: 0, finished: false, historyByFamily, promoSignals, macroSignals,
    actualByFamily, budgetBaseline: buildBudgetBaseline(scenario), currentArena,
    human: createActor(scenario, initOnHand), bot: createActor(scenario, initOnHand), review: null,
  };
}

/** Default safe monthly decision (used by Executive Simple Mode & tests) */
export function getDefaultMonthDecision(game) {
  const { shock, arena } = getArenaAndShock(game);
  return {
    modelId: arena.recommendedModelId, salesWeightPct: 40, familyWeights: {}, autoDebias: false,
    auditedIds: [], opsResponseId: null, airChasePct: 6, hubShiftPct: 0,
    pullForwardPct: 0, markdownAction: 'hold', shockOptionId: shock?.options[0]?.id ?? null,
  };
}

/** Live side-effect-free preview powering ALL 5 IBP stages & Executive Simple Mode */
export function previewMonthPlan(game, decision = {}) {
  const m = Math.min(11, game.monthIndex);
  const { shock, arena } = getArenaAndShock(game);
  const p = evalStagePreview(game, game.human, arena, shock, decision, true);
  const b = evalStagePreview(game, game.bot, arena, shock, pickBotDecision(game, game.bot, shock), false);
  return {
    monthIdx: m, monthLabel: MONTH_NAMES[m], scenario: game.scenario, shock, arena,
    selectedModel: p.selectedModel, salesInputs: p.salesInputs, consensus: p.consensus,
    constraints: p.constraints, bridge: p.bridge, debate: p.debate, projectedMetrics: p.projectedMetrics,
    botPreview: {
      decision: b.decision, ebtEur: b.projectedMetrics.ebtEur, serviceLevelPct: b.projectedMetrics.serviceLevelPct,
      co2Tonnes: b.projectedMetrics.co2Tonnes, peakHubUtilPct: b.constraints.peakHubUtilPct,
      balancedScore: b.projectedMetrics.balancedScore, cumEbtEur: Math.round(game.bot.cumEbtEur + b.projectedMetrics.ebtEur),
    },
    decisionSummary: p.decision,
  };
}

function advanceActor(game, actorIn, arena, shock, rawDecision) {
  const m = game.monthIndex;
  const actor = cloneActor(actorIn);
  const { decision, selectedModel, salesInputs, consensus, constraints, projectedMetrics, shockOpt, shockFx } =
    evalStagePreview(game, actor, arena, shock, rawDecision, false);
  const actualByFam = game.actualByFamily[m];
  const realized = computeMonthPnl({ actor, monthIdx: m, demandByFamily: actualByFam, shockFx, decision, constraints, isDec: m === 11 });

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

  // Exact per-family inventory & pipeline conservation (zero rounding drift).
  const lag = Math.max(0.5, actor.leadTimeDays / 30);
  const lo = Math.floor(lag);
  const frac = lag - lo;
  const futureOcean = Math.max(0, constraints.oceanUnits - realized.exactSameMonthOcean);
  let ohUsed = 0;
  let ocUsed = 0;
  FAMILIES.forEach((fam, idx) => {
    const isLast = idx === FAMILIES.length - 1;
    actor.pipelineByFamily[fam.id][m] = 0;
    const famOcean = isLast ? futureOcean - ocUsed : futureOcean * fam.share;
    ocUsed += famOcean;
    if (lo > 0) actor.pipelineByFamily[fam.id][m + lo] = (actor.pipelineByFamily[fam.id][m + lo] || 0) + famOcean * (1 - frac);
    actor.pipelineByFamily[fam.id][m + lo + 1] = (actor.pipelineByFamily[fam.id][m + lo + 1] || 0) + famOcean * frac;
    const famOh = isLast ? realized.exactEndOnHand - ohUsed : realized.exactEndOnHand * fam.share;
    actor.onHandByFamily[fam.id] = famOh;
    ohUsed += famOh;
  });

  const salesByFam = Object.fromEntries(FAMILY_IDS.map((f) => [f, salesInputs.proposals.find((p) => p.familyId === f)?.salesUnits ?? selectedModel.forecastByFamily[f]]));
  const vEntry = recordCycleVintage(actor.vintage, {
    monthIdx: m, statByFamily: selectedModel.forecastByFamily, salesByFamily: salesByFam,
    consensusByFamily: consensus.consensusByFamily, prevLag1Total: actor.prevLag1Total, prevLag2Total: actor.prevLag2Total,
  });
  const realizedVintage = realizeMonthVintage(actor.vintage, { monthIdx: m, actualByFamily: actualByFam });

  const rawOpsTrust = constraints.selectedOpsTrustDelta ?? 0;
  const opsUnderStress = constraints.hasPushback || constraints.basePeakHubUtilPct >= 88;
  const opsTrustDelta = rawOpsTrust < 0 || opsUnderStress ? rawOpsTrust : 0;
  actor.prevLag2Total = actor.prevLag1Total;
  actor.prevLag1Total = consensus.totalConsensusUnits;
  actor.frozenCommitmentUnits = Math.round(constraints.plannedOrderUnits * 0.90);
  actor.trust = round(clamp(consensus.nextTrust + opsTrustDelta, 0, 100), 1);
  actor.cashEur += realized.ebtEur;
  actor.cumOrdered += constraints.oceanUnits + constraints.airUnits + constraints.nearshoreUnits + realized.exactInstantAir;
  actor.cumRevenueEur += realized.revenueEur;
  actor.cumEbtEur += realized.ebtEur;
  actor.cumDemand += realized.demandUnits;
  actor.cumStockouts += realized.stockoutUnits;
  actor.cumSold += realized.exactSold;
  actor.cumLiquidated += realized.exactLiquidated;
  actor.cumMoved += constraints.oceanUnits + constraints.airUnits + constraints.nearshoreUnits + realized.exactInstantAir;
  actor.cumCo2Kg += realized.co2Tonnes * 1000;
  actor.cumChurnTaxEur += vEntry.lateChurnTaxEur;
  if (realized.workingCapitalEur > actor.peakWorkingCapitalEur) actor.peakWorkingCapitalEur = realized.workingCapitalEur;
  if (constraints.peakHubUtilPct > actor.peakHubUtilPct) actor.peakHubUtilPct = constraints.peakHubUtilPct;

  const actualTotal = sumFamilyUnits(actualByFam);
  const decEntry = buildDecisionPostMortem({
    monthIdx: m, decision, consensus, constraints, projectedMetrics, realized, actualByFam,
  });
  const monthEntry = {
    monthIdx: m, month: MONTH_NAMES[m], decId: decEntry.id, status: decEntry.status,
    statTotal: selectedModel.totalUnits, consensusTotal: consensus.totalConsensusUnits, actualTotal,
    ebtEur: realized.ebtEur, revenueEur: realized.revenueEur, workingCapitalEur: realized.workingCapitalEur,
    serviceLevelPct: realized.serviceLevelPct, co2Tonnes: realized.co2Tonnes, peakHubUtilPct: constraints.peakHubUtilPct,
    airChasePct: decision.airChasePct, airOrder: constraints.totalAirUnits, churnTaxEur: vEntry.lateChurnTaxEur,
    autoDebias: decision.autoDebias, biasWarningPct: consensus.biasWarningPct,
    weightedAbsBiasPct: consensus.weightedAbsBiasPct, maxAbsFamilyBiasPct: consensus.maxAbsFamilyBiasPct,
    familyBiasById: consensus.familyBiasById, biasSeverity: consensus.biasSeverity,
    opsResponseId: decision.opsResponseId, trustDelta: consensus.trustDelta, opsTrustDelta,
    trust: actor.trust,
  };
  actor.monthlyLog.push(monthEntry);
  actor.decisionLog.push(decEntry);
  const meta = {
    salesTotal: salesInputs.totalSalesUnits, planEbtEur: projectedMetrics.ebtEur,
    ebtDeltaVsPlanEur: realized.ebtEur - projectedMetrics.ebtEur,
    stockoutUnits: realized.stockoutUnits, liquidatedUnits: realized.liquidatedUnits,
    trustBefore: actorIn.trust, shockTitle: shock ? shock.title : null,
    shockOptionLabel: shockOpt?.label ?? null, modelName: selectedModel.name,
    opsResponseLabel: decision.opsResponseId ? (OPS_LABELS[decision.opsResponseId] ?? null) : null,
    autoDebias: Boolean(decision.autoDebias), salesWeightPct: decision.salesWeightPct,
    monthGrossFvaEur: realizedVintage?.grossFvaEur ?? 0, monthNetFvaEur: realizedVintage?.netFvaEur ?? 0,
  };
  return { actor, monthEntry, decEntry, meta };
}

/** Commit one IBP month immutably alongside the Shadow Integrated OR Bot */
export function commitIbpMonth(game, decision = {}) {
  if (game.finished || game.monthIndex >= 12) return { game, monthResult: null };
  const m = game.monthIndex;
  const { shock, arena } = getArenaAndShock(game);
  const humanRes = advanceActor(game, game.human, arena, shock, decision);
  const botRes = advanceActor(game, game.bot, arena, shock, pickBotDecision(game, game.bot, shock));
  const nextHistory = Object.fromEntries(FAMILY_IDS.map((fid) => [
    fid, [...game.historyByFamily[fid].slice(1), {
      t: 24 + m, monthIdx: m, label: `${MONTH_NAMES[m]} Y3`, units: game.actualByFamily[m][fid],
      promo: game.promoSignals[m], macro: game.macroSignals[m], priceIdx: 1.0 - game.promoSignals[m] * 0.06,
    }],
  ]));
  const nextMonth = m + 1;
  const finished = nextMonth >= 12;
  const nextArena = finished ? null : runForecastArena({
    historyByFamily: nextHistory, promoSignals: game.promoSignals, macroSignals: game.macroSignals,
    monthIdx: nextMonth, volatilityPct: game.scenario.baseVolatility, seed: game.seed,
  });
  const nextGame = { ...game, monthIndex: nextMonth, finished, historyByFamily: nextHistory, currentArena: nextArena, human: humanRes.actor, bot: botRes.actor, review: null };
  if (finished) nextGame.review = evaluateIbpGame(nextGame);
  const cumSeries = (log) => log.reduce((arr, r) => (arr.push((arr.at(-1) ?? 0) + r.ebtEur), arr), []);
  return {
    game: nextGame,
    monthResult: {
      monthIdx: m, monthLabel: MONTH_NAMES[m], player: humanRes.monthEntry, bot: botRes.monthEntry,
      decisionPostMortem: humanRes.decEntry, vintageSummary: summarizeVintageMetrics(humanRes.actor.vintage),
      ...humanRes.meta, ebtDeltaVsBotEur: humanRes.monthEntry.ebtEur - botRes.monthEntry.ebtEur,
      cumPlayerEbtSeries: cumSeries(humanRes.actor.monthlyLog), cumBotEbtSeries: cumSeries(botRes.actor.monthlyLog),
      nextMonthLabel: finished ? null : MONTH_NAMES[nextMonth], isFinalMonth: finished,
    },
  };
}

/** Evaluate full Boardroom Review after Month 12 (or current snapshot) */
export function evaluateIbpGame(game) {
  const player = summarizeIbpActor(game.human);
  const bot = summarizeIbpActor(game.bot);
  const vintageSummary = summarizeVintageMetrics(game.human.vintage);
  const { rank, rankLabel } = computeIbpRank(player.balancedScore, bot.balancedScore);
  const { archetype, archetypeTagline } = classifyIbpArchetype(player, bot, game.human.monthlyLog, vintageSummary);
  const decisionLog = game.human.decisionLog;
  const realizedPct = round((decisionLog.filter((d) => d.status === 'ON_TARGET').length / Math.max(1, decisionLog.length)) * 100, 1);
  const insights = buildIbpCoaching(player, bot, game.human.monthlyLog, decisionLog, vintageSummary);
  const endOnHand = sumFamilyUnits(game.human.onHandByFamily);
  const endPipeline = sumActorPipeline(game.human, game.monthIndex - 1);
  const inflow = game.human.initialInflow + game.human.cumOrdered - game.human.cumTrimmed;
  const outflow = game.human.cumSold + game.human.cumLiquidated + endOnHand + endPipeline;
  const deltas = {
    ebtEur: player.ebtEur - bot.ebtEur, ebtMarginPct: round(player.ebtMarginPct - bot.ebtMarginPct, 2),
    peakWorkingCapitalEur: player.peakWorkingCapitalEur - bot.peakWorkingCapitalEur,
    serviceLevelPct: round(player.serviceLevelPct - bot.serviceLevelPct, 2),
    co2Tonnes: round(player.co2Tonnes - bot.co2Tonnes, 1),
    balancedScore: round(player.balancedScore - bot.balancedScore, 1),
    netFvaPp: round(player.netFvaPp - bot.netFvaPp, 2), netFvaEur: round(player.netFvaEur - bot.netFvaEur, 2),
    orgAlignment: player.orgAlignment - bot.orgAlignment,
  };
  return {
    rank, rankLabel, archetype, archetypeTagline, player, bot, deltas, vintageSummary, decisionLog, realizedPct,
    insights, monthlyLog: game.human.monthlyLog, scenarioName: game.scenario.name, seed: game.seed,
    conservation: { inflow, outflow, residual: Math.abs(inflow - outflow) },
    summary: `Ranked ${rank} (${rankLabel}) as ${archetype}: €${(player.ebtEur / 1_000_000).toFixed(2)}M EBT (${deltas.ebtEur >= 0 ? '+' : '-'}€${Math.round(Math.abs(deltas.ebtEur) / 1000).toLocaleString('en-US')}k vs OR Bot), ${player.serviceLevelPct.toFixed(1)}% fill rate, ${realizedPct.toFixed(0)}% decisions on target.`,
  };
}
