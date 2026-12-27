// A single path for live plans, monthly settlement and same-month alternatives.
import { computeZeroPlugBridge, runExecutiveDebate } from './finance-bridge.mjs';
import { runForecastArena } from './forecast-models.mjs';
import { buildDemandPlan } from './ibp-helpers.mjs';
import {
  buildEffectiveShock, computeUnifiedTrust, evaluatePlanPhysics, normalizeDecision,
  reconcilePushbackOptions, resolveEffectiveShockFx, resolveHorizonRmse, resolveRealizedDemand, settleSupplyWindow,
} from './ibp-helpers.mjs';
import { clamp } from './rng.mjs';
import { getShockForMonth } from './shocks.mjs';

export function forecastMonth(game, monthIdx, historyByFamily, leadTimeDays) {
  return runForecastArena({
    monthIdx, historyByFamily, leadTimeDays, promoSignals: game.promoSignals, macroSignals: game.macroSignals,
    volatilityPct: game.scenario.effectiveVolatility ?? game.scenario.baseVolatility,
    seed: game.seed, domainId: game.domainId,
  });
}

export function getArenaAndShock(game) {
  const m = Math.min(11, game.monthIndex);
  const shock = getShockForMonth(game.scenario, m);
  const arena = game.currentArena || forecastMonth(game, m, game.historyByFamily, game.human.leadTimeDays);
  return { m, shock, arena };
}

export function getDefaultMonthDecision(game) {
  const { shock, arena } = getArenaAndShock(game);
  const { plannedTailCutPct, committedTailCutPct } = game.human;
  return normalizeDecision({ tailCutPct: plannedTailCutPct ?? committedTailCutPct ?? 0 }, arena, shock);
}

export function evalStagePreview(game, actor, arena, shock, rawDecision, includeDebate) {
  const domainId = game.domainId || 'consumer_goods';
  const decision = normalizeDecision(rawDecision, arena, shock);
  const {
    portfolio, arena: scaledArena, selectedModel, salesInputs, consensus: baseConsensus, statByFamily, salesByFamily,
  } = buildDemandPlan({
    actor, arena, decision, shock, monthIdx: game.monthIndex, scenarioId: game.scenario.id, seed: game.seed,
    domainId, budgetUnits: game.budgetBaseline[game.monthIndex]?.unitsSold ?? null,
    labelPack: game.labelPack || null, includeArena: includeDebate,
  });

  const shockOpt = shock ? shock.options.find((o) => o.id === decision.shockOptionId) || shock.options[0] : null;
  const shockFx = shockOpt?.effects || {};
  const effLead = clamp(actor.leadTimeDays + (shockFx.leadTimeDelta || 0), 25, 75);
  const effCarbon = shockFx.carbonPriceSet ?? shockFx.carbonPriceEur ?? actor.carbonPriceEur;
  const effAirScale = clamp(Number(shockFx.airDistanceScale ?? actor.airEmissionScale ?? 1.0), 0.5, 1.5);
  const horizonRmseUnits = resolveHorizonRmse(selectedModel);
  const physArgs = {
    actor, monthIdx: game.monthIndex, decision, consensusByFamily: baseConsensus.consensusByFamily,
    vintageConsensusUnits: baseConsensus.totalConsensusUnits, shock, shockFx, effLead, effCarbon, effAirScale, portfolio,
    horizonRmseUnits, domainId, weatherProfile: game.weatherProfile, labelPack: game.labelPack || null,
    auditFeeEur: baseConsensus.auditFeeEur || 0,
  };
  const evaluated = evaluatePlanPhysics({
    ...physArgs, opsResponseId: decision.opsResponseId, skipPushbackOptions: !includeDebate, skipGraph: !includeDebate,
  });
  const constraints = includeDebate ? reconcilePushbackOptions(physArgs, evaluated) : evaluated.constraints;
  const { multiConstraints, customerAllocation, projectedMetrics, fashionFlow } = evaluated;
  const trustInfo = computeUnifiedTrust({
    currentTrust: actor.trust, rawConsensus: baseConsensus, constraints, portfolio, customerAllocation,
  });
  const consensus = { ...baseConsensus, ...trustInfo, nextTrust: trustInfo.projectedTrust };

  const bridge = includeDebate ? computeZeroPlugBridge({ budgetBaseline: game.budgetBaseline[game.monthIndex], planMetrics: projectedMetrics }) : null;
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

export function settleMonthPlan(game, actor, shock, plan, test = null) {
  const { monthIndex: m, domainId } = game;
  const { decision, constraints, portfolio, multiConstraints, shockFx, consensus } = plan;
  const actualByFam = resolveRealizedDemand({ rawActualByFam: test?.market ?? game.actualByFamily[m], portfolio });
  const effShockFx = resolveEffectiveShockFx(actor, shockFx);
  // The committed capacity limits stay fixed when the actual demand is revealed.
  const { projectedMetrics: realized, customerAllocation: realizedCustomerAlloc, fashionFlow } = settleSupplyWindow({
    actor, monthIdx: m, demandByFamily: actualByFam, dispatchLimit: test?.dispatchLimit, decision, constraints, portfolio, multiConstraints,
    shockFx: effShockFx, shockObj: buildEffectiveShock(shock, effShockFx), domainId, weatherProfile: game.weatherProfile,
    auditFeeEur: consensus?.auditFeeEur || 0,
  });
  return { actualByFam, realized, realizedCustomerAlloc, fashionFlow };
}
