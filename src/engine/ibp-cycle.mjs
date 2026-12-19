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
import { clamp, createRng, round } from './rng.mjs';
import { getScenario, getShockForMonth } from './shocks.mjs';
import { evaluateSupplyConstraints, PUSHBACK_IDS } from './supply-network.mjs';
import { createVintageTracker, realizeMonthVintage, recordCycleVintage, summarizeVintageMetrics } from './vintage-fva.mjs';

export { MARKDOWN_ACTIONS, MONTH_NAMES, FAMILY_BY_ID };

function buildSignals(seed) {
  const rng = createRng(seed ^ 0x51f1);
  const promoSignals = Array.from({ length: 12 }, (_, m) =>
    round(clamp((m === 10 || m === 11 ? 0.52 : m === 4 || m === 5 || m === 8 ? 0.28 : 0.08) + (rng() - 0.4) * 0.24, 0, 1), 3));
  const macroSignals = Array.from({ length: 12 }, (_, m) =>
    round(clamp(Math.sin((m + 1.2) * 0.65) * 0.55 + (rng() - 0.5) * 0.4, -1.2, 1.2), 3));
  return { promoSignals, macroSignals };
}

function buildActualDemand(historyByFamily, seed, volPct) {
  const rng = createRng(seed ^ 0x9e37);
  const vol = clamp(volPct, 6, 55) / 100;
  return Array.from({ length: 12 }, (_, m) => {
    const out = {};
    for (const fam of FAMILIES) {
      const prior = historyByFamily[fam.id]?.filter((pt) => pt.monthIdx === m).slice(-1)[0];
      const base = prior ? prior.units * 1.02 : (ANNUAL_BASE_UNITS / 12) * fam.share * SEASONALITY_WEIGHTS[m];
      const z = Math.sqrt(-2 * Math.log(Math.max(1e-7, rng()))) * Math.cos(2 * Math.PI * rng());
      out[fam.id] = Math.max(2_000, Math.round(base * clamp(1 + z * vol * (fam.vol / 0.24) * 0.42, 0.68, 1.42)));
    }
    return out;
  });
}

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
    carbonPriceEur: scenario.baseCarbonPriceEur, warehouseFactor: 1.0,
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
    hubShiftPct: clamp(Number(decision?.hubShiftPct ?? 10), -30, 40),
    pullForwardPct: clamp(Number(decision?.pullForwardPct ?? 8), 0, 30),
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
  const constraints = evaluateSupplyConstraints({
    consensusByFamily: consensus.consensusByFamily, totalConsensusUnits: consensus.totalConsensusUnits,
    onHandByFamily: actor.onHandByFamily, pipeline: actor.pipelineByFamily.core,
    leadTimeDays: clamp(actor.leadTimeDays + (shockFx.leadTimeDelta || 0), 25, 75),
    airChasePct: decision.airChasePct, hubShiftPct: decision.hubShiftPct, pullForwardPct: decision.pullForwardPct,
    carbonPriceEur: shockFx.carbonPriceSet ?? shockFx.carbonPriceEur ?? actor.carbonPriceEur,
    shock: shock ? { ...shock, ...shockFx } : null,
    frozenCommitmentUnits: actor.frozenCommitmentUnits, opsResponseId: decision.opsResponseId,
  });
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
  return { decision, selectedModel, salesInputs, consensus, constraints, projectedMetrics, bridge, debate, shockFx };
}

/** Initialize a fresh 12-Month 5-Stage IBP Control Tower session */
export function createIbpGame({ scenarioId = 'balanced_year', seed = null } = {}) {
  const scenario = getScenario(scenarioId);
  const resolvedSeed = Number.isFinite(Number(seed)) && seed !== null ? Math.round(Number(seed)) : scenario.defaultSeed;
  const historyByFamily = generateDemandHistory(resolvedSeed, scenario.baseVolatility);
  const { promoSignals, macroSignals } = buildSignals(resolvedSeed);
  const actualByFamily = buildActualDemand(historyByFamily, resolvedSeed, scenario.baseVolatility);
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
    auditedIds: [], opsResponseId: 'rebalance_smooth', airChasePct: 6, hubShiftPct: 12,
    pullForwardPct: 10, markdownAction: 'hold', shockOptionId: shock?.options[0]?.id ?? null,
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
  const { decision, selectedModel, salesInputs, consensus, constraints, projectedMetrics, shockFx } =
    evalStagePreview(game, actor, arena, shock, rawDecision, false);
  const actualByFam = game.actualByFamily[m];
  const realized = computeMonthPnl({ actor, monthIdx: m, demandByFamily: actualByFam, shockFx, decision, constraints, isDec: m === 11 });

  if (shockFx.leadTimeDelta) actor.leadTimeDays = clamp(actor.leadTimeDays + shockFx.leadTimeDelta, 25, 75);
  if (shockFx.carbonPriceSet || shockFx.carbonPriceEur) actor.carbonPriceEur = shockFx.carbonPriceSet ?? shockFx.carbonPriceEur;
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
  recordCycleVintage(actor.vintage, {
    monthIdx: m, statByFamily: selectedModel.forecastByFamily, salesByFamily: salesByFam,
    consensusByFamily: consensus.consensusByFamily, prevLag1Total: actor.prevLag1Total, prevLag2Total: actor.prevLag2Total,
  });
  realizeMonthVintage(actor.vintage, { monthIdx: m, actualByFamily: actualByFam });

  actor.prevLag2Total = actor.prevLag1Total;
  actor.prevLag1Total = consensus.totalConsensusUnits;
  actor.frozenCommitmentUnits = Math.round(constraints.plannedOrderUnits * 0.90);
  actor.trust = consensus.nextTrust;
  actor.cashEur += realized.ebtEur;
  actor.cumOrdered += constraints.oceanUnits + constraints.airUnits + constraints.nearshoreUnits + realized.exactInstantAir;
  actor.cumRevenueEur += realized.revenueEur;
  actor.cumEbtEur += realized.ebtEur;
  actor.cumDemand += realized.demandUnits;
  actor.cumStockouts += realized.stockoutUnits;
  actor.cumSold += realized.exactSold;
  actor.cumLiquidated += realized.exactLiquidated;
  actor.cumMoved += constraints.oceanUnits + constraints.airUnits + constraints.nearshoreUnits;
  actor.cumCo2Kg += realized.co2Tonnes * 1000;
  actor.cumChurnTaxEur += constraints.frozenChurnTaxEur;
  if (realized.workingCapitalEur > actor.peakWorkingCapitalEur) actor.peakWorkingCapitalEur = realized.workingCapitalEur;
  if (constraints.peakHubUtilPct > actor.peakHubUtilPct) actor.peakHubUtilPct = constraints.peakHubUtilPct;

  const actualTotal = sumFamilyUnits(actualByFam);
  const demGapPct = Math.abs(actualTotal - consensus.totalConsensusUnits) / Math.max(1, consensus.totalConsensusUnits);
  const status = demGapPct > 0.14 ? 'DEMAND_SURPRISE'
    : realized.stockoutUnits >= 4_500 || constraints.peakHubUtilPct >= 104 ? 'EXECUTION_SLIP'
      : realized.ebtEur < projectedMetrics.ebtEur - 95_000 ? 'COST_DRIFT' : 'ON_TARGET';
  const decEntry = {
    id: `DEC-${String(m + 1).padStart(2, '0')}`, monthIdx: m, month: MONTH_NAMES[m],
    modelId: decision.modelId, salesWeightPct: decision.salesWeightPct, autoDebias: decision.autoDebias,
    opsResponseId: decision.opsResponseId || 'none', projectedEbtEur: projectedMetrics.ebtEur,
    realizedEbtEur: realized.ebtEur, deltaEbtEur: realized.ebtEur - projectedMetrics.ebtEur,
    projectedFillPct: projectedMetrics.serviceLevelPct, realizedFillPct: realized.serviceLevelPct, status,
    note: status === 'ON_TARGET'
      ? `Executed within bounds (${realized.serviceLevelPct}% fill, ${constraints.peakHubUtilPct.toFixed(0)}% hub peak).`
      : status === 'DEMAND_SURPRISE' ? `Actual demand diverged ${(demGapPct * 100).toFixed(1)}% vs consensus.`
        : status === 'EXECUTION_SLIP' ? `Capacity pressure triggered ${realized.stockoutUnits.toLocaleString('en-US')} unmet units at ${constraints.peakHubUtilPct.toFixed(0)}% hub.`
          : `Unplanned costs eroded EBT by €${Math.round(Math.abs(realized.ebtEur - projectedMetrics.ebtEur) / 1000)}k vs plan.`,
  };
  const monthEntry = {
    monthIdx: m, month: MONTH_NAMES[m], decId: decEntry.id, status,
    statTotal: selectedModel.totalUnits, consensusTotal: consensus.totalConsensusUnits, actualTotal,
    ebtEur: realized.ebtEur, revenueEur: realized.revenueEur, workingCapitalEur: realized.workingCapitalEur,
    serviceLevelPct: realized.serviceLevelPct, co2Tonnes: realized.co2Tonnes, peakHubUtilPct: constraints.peakHubUtilPct,
    airChasePct: decision.airChasePct, airOrder: constraints.airUnits, churnTaxEur: constraints.frozenChurnTaxEur,
    autoDebias: decision.autoDebias, biasWarningPct: consensus.biasWarningPct, opsResponseId: decision.opsResponseId,
    trust: actor.trust,
  };
  actor.monthlyLog.push(monthEntry);
  actor.decisionLog.push(decEntry);
  return { actor, monthEntry, decEntry };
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
  return {
    game: nextGame,
    monthResult: {
      monthIdx: m, monthLabel: MONTH_NAMES[m], player: humanRes.monthEntry, bot: botRes.monthEntry,
      decisionPostMortem: humanRes.decEntry, vintageSummary: summarizeVintageMetrics(humanRes.actor.vintage),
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
    summary: `Ranked ${rank} (${rankLabel}) as ${archetype}: €${(player.ebtEur / 1_000_000).toFixed(2)}M EBT (${deltas.ebtEur >= 0 ? '+' : ''}€${Math.round(deltas.ebtEur / 1000)}k vs OR Bot), ${player.serviceLevelPct.toFixed(1)}% fill rate, ${realizedPct.toFixed(0)}% decisions on target.`,
  };
}
