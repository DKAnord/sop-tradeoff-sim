/**
 * ChainCraft — IBP Cycle Causal Helpers (zero dependencies)
 * Driver-consistent actual demand generation, exact Ops Pushback P&L reconciliation,
 * and truthful DEC-XX post-mortem attribution.
 */

import { ANNUAL_BASE_UNITS, FAMILIES, FAMILY_IDS, MONTH_NAMES, SEASONALITY_WEIGHTS } from './catalog.mjs';
import { generateSalesInputs } from './demand-consensus.mjs';
import { FAMILY_DRIVERS } from './forecast-models.mjs';
import { computeMonthPnl, sumFamilyUnits } from './game-eval.mjs';
import { clamp, createRng, round } from './rng.mjs';
import { getShockForMonth } from './shocks.mjs';
import { evaluateSupplyConstraints } from './supply-network.mjs';

export function buildSignals(seed) {
  const rng = createRng(seed ^ 0x51f1);
  const promoSignals = Array.from({ length: 12 }, (_, m) =>
    round(clamp((m === 10 || m === 11 ? 0.52 : m === 4 || m === 5 || m === 8 ? 0.28 : 0.08) + (rng() - 0.4) * 0.24, 0, 1), 3));
  const macroSignals = Array.from({ length: 12 }, (_, m) =>
    round(clamp(Math.sin((m + 1.2) * 0.65) * 0.55 + (rng() - 0.5) * 0.4, -1.2, 1.2), 3));
  return { promoSignals, macroSignals };
}

/**
 * Generates Year 3 actual demand from the same causal drivers as Years 1-2
 * plus each stakeholder's deterministic true market signal (independent of player choices).
 */
export function buildActualDemand({ scenario, promoSignals, macroSignals, seed, volPct }) {
  const rng = createRng(seed ^ 0x9e37);
  const vol = clamp(volPct, 6, 55) / 100;
  const unitStat = { core: 1000, seasonal: 1000, hero: 1000 };

  return Array.from({ length: 12 }, (_, m) => {
    const shock = getShockForMonth(scenario, m);
    const sigInputs = generateSalesInputs({
      statByFamily: unitStat,
      monthIdx: m,
      scenarioId: scenario.id,
      shock,
      seed,
    });
    const sigByFam = Object.fromEntries(sigInputs.proposals.map((p) => [p.familyId, p.trueSignalPct ?? 0]));
    const shockId = String(shock?.id || '');
    const shockLiftAdj = shockId.includes('viral') || shockId.includes('spike') ? 0.06
      : shockId.includes('miss') || shockId.includes('q4') ? -0.05 : 0;

    const promo = promoSignals[m] ?? 0;
    const macro = macroSignals[m] ?? 0;
    const priceIdx = 1.0 - promo * 0.06;
    const out = {};

    for (const fam of FAMILIES) {
      const drv = FAMILY_DRIVERS[fam.id];
      const baseMonthly = (ANNUAL_BASE_UNITS / 12) * fam.share;
      const trendMult = 1 + drv.trendMonthly * (24 + m - 12);
      const driverMult = 1 + drv.promoLift * promo + drv.macroLift * macro + drv.priceElast * (priceIdx - 1);
      const trueSigMult = 1 + clamp((sigByFam[fam.id] ?? 0) / 100 - shockLiftAdj, -0.14, 0.22) * 0.85;
      const z = Math.sqrt(-2 * Math.log(Math.max(1e-7, rng()))) * Math.cos(2 * Math.PI * rng());
      const noiseMult = clamp(1 + z * vol * (fam.vol / 0.24) * 0.28, 0.76, 1.28);
      out[fam.id] = Math.max(2_000, Math.round(baseMonthly * SEASONALITY_WEIGHTS[m] * trendMult * driverMult * trueSigMult * noiseMult));
    }
    return out;
  });
}

export function scaleFamilyMap(map, mult) {
  const out = {};
  for (const fid of FAMILY_IDS) {
    out[fid] = Math.max(0, Math.round((Number(map?.[fid]) || 0) * mult));
  }
  return out;
}

/**
 * Reconciles every Ops Pushback option's stated EBT, Fill, CO₂e, and Hub Peak deltas
 * directly against Stage 4 computeMonthPnl vs no-ops baseline (zero sign flips).
 */
export function reconcilePushbackOptions({
  actor, monthIdx, decision, shock, shockFx, effLead, effCarbon, effAirScale,
  supplyDemandByFamily, vintageConsensusUnits, consensusByFamily, constraints,
}) {
  if (!constraints.pushbackOptions?.length) return constraints;
  const baseEvalArgs = {
    consensusByFamily: supplyDemandByFamily,
    totalConsensusUnits: sumFamilyUnits(supplyDemandByFamily),
    onHandByFamily: actor.onHandByFamily,
    pipeline: actor.pipelineByFamily.core,
    leadTimeDays: effLead,
    airChasePct: decision.airChasePct,
    hubShiftPct: decision.hubShiftPct,
    pullForwardPct: decision.pullForwardPct,
    carbonPriceEur: effCarbon,
    airEmissionScale: effAirScale,
    instantAirUnits: Number(shockFx.instantAirUnits ?? 0),
    shock: shock ? { ...shock, ...shockFx } : null,
    frozenCommitmentUnits: actor.frozenCommitmentUnits,
    prevLag1Total: actor.prevLag1Total,
    prevLag2Total: actor.prevLag2Total,
    useVintageChurn: true,
    vintageConsensusUnits,
    skipPushbackOptions: true,
  };
  const c0 = evaluateSupplyConstraints({ ...baseEvalArgs, opsResponseId: null });
  const pm0 = computeMonthPnl({
    actor, monthIdx, demandByFamily: consensusByFamily, shockFx, decision, constraints: c0, isDec: monthIdx === 11,
  });

  const pushbackOptions = constraints.pushbackOptions.map((opt) => {
    const cOpt = evaluateSupplyConstraints({ ...baseEvalArgs, opsResponseId: opt.id });
    const pmOpt = computeMonthPnl({
      actor, monthIdx, demandByFamily: consensusByFamily, shockFx, decision, constraints: cOpt, isDec: monthIdx === 11,
    });
    const ebtDeltaEur = pmOpt.ebtEur - pm0.ebtEur;
    const fillRateDeltaPp = round(pmOpt.serviceLevelPct - pm0.serviceLevelPct, 1);
    const co2DeltaTonnes = round(pmOpt.co2Tonnes - pm0.co2Tonnes, 1);
    const hubPeakAfterPct = round(cOpt.peakHubUtilPct, 1);
    return {
      ...opt,
      ebtDeltaEur,
      fillRateDeltaPp,
      co2DeltaTonnes,
      hubPeakAfterPct,
      effects: { ...opt.effects, hubPeakAfterPct, fillRateDeltaPp, co2DeltaTonnes },
    };
  });

  return { ...constraints, pushbackOptions };
}

/**
 * Classifies closed-loop DEC-XX post-mortem status with truthful causal attribution.
 */
export function buildDecisionPostMortem({
  monthIdx, decision, consensus, constraints, projectedMetrics, realized, actualByFam,
}) {
  const actualTotal = sumFamilyUnits(actualByFam);
  const demGapPct = Math.abs(actualTotal - consensus.totalConsensusUnits) / Math.max(1, consensus.totalConsensusUnits);
  const deltaEbtEur = realized.ebtEur - projectedMetrics.ebtEur;
  const ebtMissThresh = Math.max(45_000, Math.round(Math.abs(projectedMetrics.ebtEur) * 0.15));
  const hubBreach = constraints.peakHubUtilPct >= 105 && constraints.overflowUnits > 0;
  const hubAbsorbed3pl = constraints.peakHubUtilPct >= 105 && constraints.absorbed3plUnits > 0;
  const millBreach = constraints.factoryUtilPct >= 105 && constraints.overtimeUnits > 0;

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
    } else if (hubBreach) {
      note = `Hub overflow drove ${constraints.overflowUnits.toLocaleString('en-US')} excess units at ${Math.round(constraints.peakHubUtilPct)}% DC peak.`;
    } else if (millBreach && realized.stockoutUnits > 0) {
      note = `Factory cap pressure left ${realized.stockoutUnits.toLocaleString('en-US')} unmet units (hub ${Math.round(constraints.peakHubUtilPct)}%).`;
    } else {
      note = `Peak demand surge left ${realized.stockoutUnits.toLocaleString('en-US')} unmet units (hub ${Math.round(constraints.peakHubUtilPct)}%, fill ${realized.serviceLevelPct}%).`;
    }
  } else {
    note = `Realized EBT trailed plan by €${Math.round(Math.abs(deltaEbtEur) / 1000).toLocaleString('en-US')}k (${realized.serviceLevelPct}% fill, ${Math.round(constraints.peakHubUtilPct)}% hub).`;
  }

  return {
    id: `DEC-${String(monthIdx + 1).padStart(2, '0')}`,
    monthIdx,
    month: MONTH_NAMES[monthIdx],
    modelId: decision.modelId,
    salesWeightPct: decision.salesWeightPct,
    autoDebias: decision.autoDebias,
    opsResponseId: decision.opsResponseId || 'none',
    projectedEbtEur: projectedMetrics.ebtEur,
    realizedEbtEur: realized.ebtEur,
    deltaEbtEur,
    projectedFillPct: projectedMetrics.serviceLevelPct,
    realizedFillPct: realized.serviceLevelPct,
    status,
    note,
  };
}
