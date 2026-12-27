/**
 * ChainCraft — IBP Cycle Causal Helpers, Demand Planning & Bot Planner
 * Actor state, demand consensus/portfolio scaling, supply/constraint/customer physics,
 * exact Ops Pushback P&L reconciliation, DEC-XX attribution, and 1-step OR bot planner.
 */

import { FAMILY_IDS, MONTH_NAMES, SEASONALITY_WEIGHTS } from './catalog.mjs';
import { ALLOCATION_POLICIES, DEFAULT_CUSTOMER_PRIORITIES, allocateCustomerSupply } from './customer-cts.mjs';
import { computeConsensusDemand, generateMarketSignals, generateSalesInputs } from './demand-consensus.mjs';
import {
  getDomainCoverPolicy, getDomainPack, getDomainWeightedCogs, getDomainLogisticsProfile,
  FASHION_SEASONALITY_WEIGHTS,
} from './domain-packs.mjs';
import { FAMILY_DRIVERS, MODEL_IDS, runForecastArena } from './forecast-models.mjs';
import {
  MARKDOWN_ACTIONS, sumFamilyUnits, computeMonthPnl, computeSupplyWindow,
  fulfilmentLimits, sumActorPipeline,
} from './game-eval.mjs';
import { DEMAND_REGIME_IDS, POLICY_MATURITY_IDS } from './inventory-science.mjs';
import {
  evaluatePortfolioPolicy, NPI_GATES, PREPACK_MODES, TAIL_EXIT_PACES,
  SKU_REINTRO_MAX_PCT_PER_MO,
} from './portfolio-engine.mjs';
import { clamp, createRng, round } from './rng.mjs';
import { getShockForMonth, getScenario } from './shocks.mjs';
import { PUSHBACK_IDS, evaluateSupplyConstraints } from './supply-network.mjs';
import { createVintageTracker } from './vintage-fva.mjs';
import { evaluateMultiConstraints } from './constraints-lp.mjs';
import { evaluateFashionFlow } from './fashion-physics.mjs';

export function createActor(scenario, onHandTotal, domainId = 'consumer_goods') {
  const unitCogsEur = getDomainWeightedCogs(domainId);
  const { families: fams, seasonalityWeights: weights, annualBaseUnits: annualBase } = getDomainPack(domainId);
  const onHandByFamily = {};
  const pipelineByFamily = {};
  const lag = Math.max(0.5, scenario.baseLeadTimeDays / 30);
  const full = Math.ceil(lag);
  let assignedOnHand = 0;
  let initialPipeline = 0;
  fams.forEach((fam, idx) => {
    const oh = idx === fams.length - 1 ? onHandTotal - assignedOnHand : Math.round(onHandTotal * fam.share);
    onHandByFamily[fam.id] = oh;
    assignedOnHand += oh;
    const pipe = new Array(24).fill(0);
    for (let i = 0; i < full; i += 1) {
      const w = i < full - 1 ? 1 : (lag - Math.floor(lag) || 1);
      const q = (annualBase / 12) * fam.share * weights[i % 12] * 0.92 * w;
      pipe[i] = q;
      initialPipeline += q;
    }
    pipelineByFamily[fam.id] = pipe;
  });
  const initMonthlyDem = Math.round((annualBase / 12) * weights[0]);
  const initArWcEur = allocateCustomerSupply({ totalDemandUnits: initMonthlyDem, constrainedSupplyUnits: initMonthlyDem, domainId }).totals.receivablesWorkingCapEur;
  const prevWorkingCapitalEur = Math.round((onHandTotal + initialPipeline * 0.82) * unitCogsEur) + initArWcEur;
  return {
    cashEur: 2_800_000, prevWorkingCapitalEur, pendingHubCapMult: 1.0,
    offpriceAccessMult: 1.0, postPromoDipMult: 1.0,
    onHandByFamily, pipelineByFamily, leadTimeDays: scenario.baseLeadTimeDays,
    carbonPriceEur: scenario.baseCarbonPriceEur, airEmissionScale: 1.0, oceanEmissionScale: 1.0,
    safMonthsLeft: 0, safAirUnitsLeft: 0, warehouseFactor: 1.0,
    frozenCommitmentUnits: Math.round((annualBase / 12) * weights[0] * 0.92),
    prevLag1Total: null, prevLag2Total: null, vintageHorizons: {}, trust: 72,
    initialInflow: onHandTotal + initialPipeline, cumOrdered: 0, cumTrimmed: 0,
    cumRevenueEur: 0, cumEbtEur: 0, cumDemand: 0, cumStockouts: 0, cumSold: 0, cumLiquidated: 0, cumForcedLiquidated: 0,
    cumMoved: 0, cumCo2Kg: 0, cumChurnTaxEur: 0, cumSlaChargebacksEur: 0, cumCustomerAdvantageEur: 0,
    committedTailCutPct: 0, plannedTailCutPct: 0, tailExitQueue: [],
    cumTailExitWriteOffEur: 0, cumPolicySwitchFeeEur: 0,
    lastPrepackRatio: null, lastNpiGate: null, lastProactiveOffloadPct: null,
    cumReintroFeeEur: 0, cumMissedBreakoutUnits: 0, cumMissedBreakoutEur: 0, sleeperHits: [],
    backlogUnits: 0, censoredMonthsCount: 0, cumulativeLostSignalUnits: 0,
    nonMoverUnits: getDomainCoverPolicy(domainId).initNonMoverUnits,
    peakWorkingCapitalEur: 0, peakHubUtilPct: 0,
    monthlyLog: [], decisionLog: [], vintage: createVintageTracker(),
  };
}

export function cloneActor(a) {
  return {
    ...a, onHandByFamily: { ...a.onHandByFamily },
    pipelineByFamily: Object.fromEntries(FAMILY_IDS.map((f) => [f, [...a.pipelineByFamily[f]]])),
    monthlyLog: [...a.monthlyLog], decisionLog: [...a.decisionLog],
    sleeperHits: (a.sleeperHits || []).map((h) => ({ ...h })),
    tailExitQueue: (a.tailExitQueue || []).map((t) => ({ ...t })),
    vintageHorizons: Object.fromEntries(Object.entries(a.vintageHorizons || {}).map(([k, v]) => [k, {
      ...v,
      ...(v?.lag1ByFamily ? { lag1ByFamily: { ...v.lag1ByFamily } } : {}),
      ...(v?.lag2ByFamily ? { lag2ByFamily: { ...v.lag2ByFamily } } : {}),
    }])),
    vintage: { cycles: a.vintage.cycles.map((c) => ({ ...c })) },
  };
}

export function normalizeDecision(decision, arena, shock) {
  const rawPrio = decision?.customerPriorities && typeof decision.customerPriorities === 'object'
    ? decision.customerPriorities
    : {};
  const customerPriorities = { ...DEFAULT_CUSTOMER_PRIORITIES, ...rawPrio };
  for (const k of Object.keys(DEFAULT_CUSTOMER_PRIORITIES)) {
    customerPriorities[k] = clamp(Number(customerPriorities[k] ?? DEFAULT_CUSTOMER_PRIORITIES[k]), 0, 100);
  }
  return {
    modelId: MODEL_IDS.includes(decision?.modelId) ? decision.modelId : arena.recommendedModelId,
    salesWeightPct: clamp(Number(decision?.salesWeightPct ?? 40), 0, 100),
    familyWeights: decision?.familyWeights && typeof decision.familyWeights === 'object' ? { ...decision.familyWeights } : {},
    autoDebias: Boolean(decision?.autoDebias),
    auditedIds: Array.isArray(decision?.auditedIds) ? [...decision.auditedIds] : [],
    opsResponseId: decision?.opsResponseId && PUSHBACK_IDS.includes(decision.opsResponseId) ? decision.opsResponseId : null,
    airChasePct: clamp(Number(decision?.airChasePct ?? 0), 0, 40),
    hubShiftPct: clamp(Number(decision?.hubShiftPct ?? 0), -30, 40),
    pullForwardPct: clamp(Number(decision?.pullForwardPct ?? 0), 0, 30),
    markdownAction: MARKDOWN_ACTIONS[decision?.markdownAction] ? decision.markdownAction : 'hold',
    shockOptionId: shock ? (shock.options.find((o) => o.id === decision?.shockOptionId)?.id || shock.options[0].id) : null,
    tailCutPct: clamp(Number(decision?.tailCutPct ?? 0), 0, 35),
    tailExitPace: TAIL_EXIT_PACES.includes(decision?.tailExitPace) ? decision.tailExitPace : 'phased_2m',
    npiGate: NPI_GATES.includes(decision?.npiGate) ? decision.npiGate : 'full_launch',
    prepackRatio: PREPACK_MODES.includes(decision?.prepackRatio) ? decision.prepackRatio : 'balanced_packs',
    customerPolicy: ALLOCATION_POLICIES.includes(decision?.customerPolicy) ? decision.customerPolicy : 'fair_share',
    customerPriorities,
    censoredHistory: Boolean(decision?.censoredHistory),
    blindConsensus: Boolean(decision?.blindConsensus),
    demandRegime: DEMAND_REGIME_IDS.includes(decision?.demandRegime) ? decision.demandRegime : 'lost_sales',
    policyMaturity: POLICY_MATURITY_IDS.includes(decision?.policyMaturity) ? decision.policyMaturity : 'default',
    proactiveOffloadPct: clamp(Number(decision?.proactiveOffloadPct ?? 0), 0, 40),
    skuClearancePct: clamp(Math.round(Number(decision?.skuClearancePct ?? 0)), 0, 50),
  };
}

export function resolveHorizonRmse(selectedModel) {
  return Math.round(
    selectedModel?.cumRmseTotal ?? selectedModel?.rmseTotal ?? selectedModel?.rmse
    ?? (((selectedModel?.wapePct ?? 12) / 100) * (selectedModel?.totalUnits || 50_000) * 1.25),
  );
}

function scaleFamilySharesToTotal(forecastByFamily, total) {
  const cleanTotal = Math.max(0, Math.round(Number(total) || 0));
  const fSum = FAMILY_IDS.reduce((s, fid) => s + Math.max(0, Number(forecastByFamily?.[fid]) || 0), 0);
  const out = {};
  let assigned = 0;
  FAMILY_IDS.forEach((fid, idx) => {
    if (idx === FAMILY_IDS.length - 1) {
      out[fid] = Math.max(0, cleanTotal - assigned);
    } else {
      const share = fSum > 0 ? Math.max(0, Number(forecastByFamily?.[fid]) || 0) / fSum : 1 / FAMILY_IDS.length;
      const val = Math.round(cleanTotal * share);
      out[fid] = val;
      assigned += val;
    }
  });
  return out;
}

export function updateActorVintageHorizons(actor, monthIdx, selectedModel, consensusRatio = 1) {
  const horizons = actor.vintageHorizons || (actor.vintageHorizons = {});
  const band = selectedModel?.bandByMonth || [];
  const safeRatio = Number.isFinite(Number(consensusRatio)) && Number(consensusRatio) > 0 ? Number(consensusRatio) : 1;
  const fByFam = selectedModel?.forecastByFamily || null;
  if (monthIdx + 1 < 12 && Number.isFinite(Number(band[1]?.p50))) {
    const t1 = monthIdx + 1;
    const prev1 = horizons[t1] || {};
    const lag1Total = Math.max(0, Math.round(Number(band[1].p50) * safeRatio));
    horizons[t1] = {
      lag2: prev1.lag2 ?? prev1.lag1 ?? null,
      lag1: lag1Total,
      lag2ByFamily: prev1.lag2ByFamily ?? prev1.lag1ByFamily ?? null,
      lag1ByFamily: fByFam ? scaleFamilySharesToTotal(fByFam, lag1Total) : null,
    };
  }
  if (monthIdx + 2 < 12 && Number.isFinite(Number(band[2]?.p50))) {
    const t2 = monthIdx + 2;
    const prev2 = horizons[t2] || {};
    const lag2Total = Math.max(0, Math.round(Number(band[2].p50) * safeRatio));
    horizons[t2] = {
      lag1: prev2.lag1 ?? null,
      lag2: lag2Total,
      lag1ByFamily: prev2.lag1ByFamily ?? null,
      lag2ByFamily: fByFam ? scaleFamilySharesToTotal(fByFam, lag2Total) : null,
    };
  }
}

export function cloneHistoryByFamily(historyByFamily) {
  return Object.fromEntries(FAMILY_IDS.map((fid) => [fid, (historyByFamily?.[fid] || []).map((r) => ({ ...r }))]));
}

export function appendHistoryRow(historyByFamily, { monthIdx, monthName, actualRow, promo, macro, fillRatio = 1.0 }) {
  return Object.fromEntries(FAMILY_IDS.map((fid) => [
    fid, [...historyByFamily[fid].slice(1), {
      t: 24 + monthIdx, monthIdx, label: `${monthName} Y3`,
      units: fillRatio < 1.0 ? Math.round(actualRow[fid] * fillRatio) : actualRow[fid],
      promo, macro, priceIdx: 1.0 - promo * 0.06,
    }],
  ]));
}

export function buildSignals(seed, domainId = 'consumer_goods') {
  const rng = createRng(seed ^ 0x51f1);
  const isFashion = domainId === 'fashion_house';
  const promoSignals = Array.from({ length: 12 }, (_, m) => {
    const base = isFashion
      ? (m === 3 ? 0.38 : m === 4 || m === 5 || m === 11 ? 0.34 : m === 9 ? 0.24 : 0.08)
      : (m === 10 || m === 11 ? 0.52 : m === 4 || m === 5 || m === 8 ? 0.28 : 0.08);
    return round(clamp(base + (rng() - 0.4) * 0.24, 0, 1), 3);
  });
  const macroSignals = Array.from({ length: 12 }, (_, m) =>
    round(clamp(Math.sin((m + 1.2) * 0.65) * 0.55 + (rng() - 0.5) * 0.4, -1.2, 1.2), 3));
  return { promoSignals, macroSignals };
}

export function buildActualDemand({ scenario, promoSignals, macroSignals, seed, volPct, domainId = 'consumer_goods', weatherProfile = null }) {
  const isFashion = domainId === 'fashion_house';
  const { families: fams, seasonalityWeights: weights, annualBaseUnits: annualBase } = getDomainPack(domainId);
  const rng = createRng(seed ^ 0x9e37);
  const vol = clamp(volPct, 6, 55) / 100;

  return Array.from({ length: 12 }, (_, m) => {
    const shock = getShockForMonth(scenario, m);
    const signals = generateMarketSignals({ monthIdx: m, scenarioId: scenario.id, shock, seed, domainId });
    const sigByFam = Object.fromEntries(signals.map(s => [s.person.familyId, s.trueSignalPct]));
    const shockId = String(shock?.id || '');
    const shockLiftAdj = shockId.includes('viral') || shockId.includes('spike') ? 0.06
      : shockId.includes('miss') || shockId.includes('q4') ? -0.05 : 0;
    const promo = promoSignals[m] ?? 0;
    const macro = macroSignals[m] ?? 0;
    const priceIdx = 1.0 - promo * 0.06;
    const weatherMult = isFashion && shockId !== 'aw_weather_delay' && shockId !== 'ss_cold_spring'
      ? (weatherProfile?.monthlyDemandMults?.[m] ?? 1)
      : 1;
    const out = {};

    for (const fam of fams) {
      const drv = FAMILY_DRIVERS[fam.id];
      const baseMonthly = (annualBase / 12) * fam.share;
      const trendMult = 1 + drv.trendMonthly * (24 + m - 12);
      const driverMult = 1 + drv.promoLift * promo + drv.macroLift * macro + drv.priceElast * (priceIdx - 1);
      const trueSigMult = 1 + clamp((sigByFam[fam.id] ?? 0) / 100 - shockLiftAdj, -0.14, 0.22) * 0.85;
      const z = Math.sqrt(-2 * Math.log(Math.max(1e-7, rng()))) * Math.cos(2 * Math.PI * rng());
      const noiseMult = clamp(1 + z * vol * (fam.vol / 0.24) * 0.28, 0.76, 1.28);
      out[fam.id] = Math.max(2_000, Math.round(baseMonthly * weights[m] * trendMult * driverMult * trueSigMult * noiseMult * weatherMult));
    }
    return out;
  });
}

export function scaleFamilyMap(map, mult) {
  const out = {};
  for (const fid of FAMILY_IDS) {
    const fMult = typeof mult === 'object' ? Number(mult?.[fid] ?? 1) : Number(mult);
    out[fid] = Math.max(0, Math.round((Number(map?.[fid]) || 0) * fMult));
  }
  return out;
}

function isNeutralPortfolio(pf) {
  return !pf || (
    pf.tailCutPct === 0
    && (pf.targetTailCutPct ?? 0) === 0
    && (pf.tailExitWriteOffEur ?? 0) === 0
    && (pf.policySwitchFeeEur ?? 0) === 0
    && pf.npiGate === 'full_launch'
    && pf.prepackRatio === 'balanced_packs'
  );
}

export function openingModel(arena) {
  return arena.models.find(m => m.id === arena.recommendedModelId) || arena.models[0];
}

// Use the same sales proposals, consensus and assortment gates for the player,
// bot and counterfactuals. Only the interactive view needs every model scaled.
export function buildDemandPlan({
  actor, arena, decision, shock, monthIdx, scenarioId, seed, domainId, budgetUnits,
  labelPack = null, currentTrust = actor.trust, includeArena = false,
}) {
  const selectedModel = arena.models.find(m => m.id === decision.modelId) || arena.models[0];
  const statByFamily = selectedModel.forecastByFamily;
  // Sales submits once against the opening recommendation. Switching models
  // changes the statistical side of the blend only, even after bias adjustment.
  const reference = openingModel(arena);
  const salesInputs = generateSalesInputs({
    statByFamily, salesBaseByFamily: reference.forecastByFamily, monthIdx, scenarioId, shock, seed, domainId, labelPack,
  });
  const context = { currentTrust, budgetUnits, domainId, scenarioId, labelPack };
  const rawConsensus = computeConsensusDemand({
    ...context, statByFamily, proposals: salesInputs.proposals, salesWeightPct: decision.salesWeightPct,
    familyWeights: decision.familyWeights, autoDebias: decision.autoDebias,
    auditedIds: decision.auditedIds, blindConsensus: decision.blindConsensus,
  });
  const portfolio = evaluatePortfolioPolicy({
    tailCutPct: decision.tailCutPct, npiGate: decision.npiGate, prepackRatio: decision.prepackRatio,
    baseDemandByFamily: rawConsensus.consensusByFamily, priorCommittedCutPct: actor.committedTailCutPct || 0,
    tailExitPace: decision.tailExitPace, priorExitQueue: actor.tailExitQueue || [],
    priorPrepackRatio: monthIdx > 0 ? (actor.lastPrepackRatio ?? null) : null,
    priorNpiGate: monthIdx > 0 ? (actor.lastNpiGate ?? null) : null,
    seed, monthIdx, scenarioId, domainId,
  });
  const demand = applyPortfolioDemand({
    ...context, rawConsensus, arena: includeArena ? arena : null, selectedModel, salesInputs, portfolio, decision,
  });
  return { portfolio, ...demand };
}

function applyPortfolioDemand({ rawConsensus, arena = null, selectedModel, salesInputs, portfolio, decision = {}, currentTrust = 70, budgetUnits = null, domainId = null, scenarioId = null, labelPack = null }) {
  // Backtest errors describe historical data. A range change can scale future
  // volumes but cannot earn a discount on errors already measured.
  const neutral = isNeutralPortfolio(portfolio);
  const mults = portfolio.familyDemandMultipliers;
  const scaleModel = (m) => {
    if (neutral) return m;
    const forecastByFamily = scaleFamilyMap(m.forecastByFamily, mults), totalUnits = sumFamilyUnits(forecastByFamily);
    const ratio = m.totalUnits > 0 ? totalUnits / m.totalUnits : 1;
    const bandByMonth = m.bandByMonth.map((b, idx) => {
      const p50 = idx === 0 ? totalUnits : Math.max(0, Math.round(b.p50 * ratio));
      const p10 = Math.min(p50, Math.max(0, Math.round(b.p10 * ratio))), p90 = Math.max(p50, Math.round(b.p90 * ratio)), naive = Math.max(0, Math.round(b.naive * ratio));
      return { ...b, p10, p50, p90, naive, seasonalNaive: naive };
    });
    return { ...m, forecastByFamily, totalUnits, p10Total: bandByMonth[0].p10, p50Total: totalUnits, p90Total: bandByMonth[0].p90, bandByMonth };
  };
  const nextArena = arena ? { ...arena, models: arena.models.map(scaleModel) } : arena;
  const nextSel = nextArena?.models?.find((m) => m.id === selectedModel.id) || scaleModel(selectedModel), statByFamily = nextSel.forecastByFamily;
  const scaledProposals = salesInputs.proposals.map(p => {
    const scale = value => Math.max(0, Math.round(value * Number(mults?.[p.familyId] ?? 1)));
    return {
      ...p, rawStatUnits: p.statUnits, rawSalesUnits: p.salesUnits, statUnits: statByFamily[p.familyId],
      salesBaseUnits: scale(p.salesBaseUnits), salesUnits: scale(p.salesUnits),
    };
  });
  const scaledConsensus = neutral ? rawConsensus : computeConsensusDemand({
    statByFamily, proposals: scaledProposals, salesWeightPct: decision.salesWeightPct,
    familyWeights: decision.familyWeights, autoDebias: decision.autoDebias, auditedIds: decision.auditedIds,
    currentTrust, budgetUnits, blindConsensus: Boolean(decision.blindConsensus),
    domainId, scenarioId, labelPack,
  });
  const proposals = scaledProposals.map((p) => {
    const debiasedUnits = scaledConsensus.debiasedByFamily?.[p.familyId] ?? p.salesUnits;
    return { ...p, debiasedUnits, trimmedUnits: Math.abs(p.salesUnits - debiasedUnits) };
  });
  const totalStatUnits = sumFamilyUnits(statByFamily), totalSalesUnits = proposals.reduce((s, p) => s + p.salesUnits, 0);
  const salesByFamily = Object.fromEntries(proposals.map((p) => [p.familyId, p.salesUnits]));
  portfolio.adjustedDemandByFamily = { ...scaledConsensus.consensusByFamily };
  return {
    arena: nextArena, selectedModel: nextSel,
    salesInputs: { ...salesInputs, proposals, totalStatUnits, totalSalesUnits, rawTotalStatUnits: salesInputs.totalStatUnits, rawTotalSalesUnits: salesInputs.totalSalesUnits, aggregateDeltaPct: totalStatUnits > 0 ? round(((totalSalesUnits - totalStatUnits) / totalStatUnits) * 100, 1) : 0 },
    consensus: { ...scaledConsensus, totalStatUnits }, statByFamily, salesByFamily,
  };
}

export function computeUnifiedTrust({ currentTrust, rawConsensus, constraints, portfolio, customerAllocation }) {
  const baseTrust = Number(currentTrust ?? 70);
  const demandNext = Number(rawConsensus?.demandNextTrust ?? rawConsensus?.nextTrust ?? baseTrust);
  const demandTrustDelta = Number(rawConsensus?.demandTrustDelta ?? rawConsensus?.trustDelta ?? 0);
  const rawOpsTrust = Number(constraints?.selectedOpsTrustDelta ?? 0);
  const opsUnderStress = Boolean(constraints?.hasPushback) || Number(constraints?.basePeakHubUtilPct ?? 0) >= 88;
  const opsTrustDelta = rawOpsTrust < 0 || opsUnderStress ? rawOpsTrust : 0;
  const portfolioTrustDelta = round(Number(portfolio?.trustDelta ?? 0), 2);
  const customerTrustDelta = Number(customerAllocation?.totals?.trustDelta ?? 0);
  const projectedTrust = round(clamp(demandNext + opsTrustDelta + portfolioTrustDelta + customerTrustDelta, 0, 100), 1);
  const projectedTrustDelta = round(projectedTrust - baseTrust, 1);
  return {
    demandNextTrust: demandNext, demandTrustDelta, opsTrustDelta,
    portfolioTrustDelta, customerTrustDelta, projectedTrust, projectedTrustDelta,
  };
}

// The market is drawn once. Assortment changes what customers can buy.
// Pricing and disruption effects are applied once, later, in computeSupplyWindow.
export function resolveRealizedDemand({ rawActualByFam, portfolio }) {
  return isNeutralPortfolio(portfolio)
    ? rawActualByFam
    : scaleFamilyMap(rawActualByFam, portfolio.familyDemandMultipliers);
}

// --- Supply, Constraints, Reconciliation & Post-Mortem ---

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
  actor, monthIdx, demandByFamily,
  shockFx = {}, shockObj = null, decision, constraints, portfolio,
  effLead = null, effAirScale = null, domainId = 'consumer_goods',
  weatherProfile = null, fashionFlow = null, auditFeeEur = 0,
}) {
  const unitCogsEur = getDomainWeightedCogs(domainId);
  const airScale = effAirScale ?? Number(constraints.airEmissionScale ?? actor?.airEmissionScale ?? 1.0);
  const coverPol = getDomainCoverPolicy(domainId);
  const logProf = getDomainLogisticsProfile(domainId);
  const winPlan = computeSupplyWindow({ actor, monthIdx, demandByFamily, shockFx, decision, constraints, domainId });
  const prelimDeliv = fulfilmentLimits(winPlan).deliverable;
  const prelimSales = Math.min(prelimDeliv, winPlan.demandTotal);
  const prelimWc = Math.round((Math.max(0, winPlan.physicalAvailable - prelimSales) + Math.max(0, winPlan.pipeNow) * 0.82) * unitCogsEur);
  const prelimAlloc = allocateSupply(winPlan.demandTotal, prelimDeliv, decision.customerPolicy, decision.customerPriorities, portfolio, domainId);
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

  return settleSupplyWindow({
    actor, monthIdx, decision, constraints, portfolio, multiConstraints, shockFx, shockObj, domainId,
    demandByFamily, weatherProfile, fashionFlow, effLead, auditFeeEur,
    supplyWindow: winPlan, prelimAlloc,
  });
}

function effectiveOffload(decision, shockFx) {
  const boost = Math.max(0, Number(shockFx?.proactiveOffloadBoostPct) || 0);
  return clamp((Number(decision.proactiveOffloadPct) || 0) + boost, 0, 40);
}

function allocateSupply(totalDemandUnits, constrainedSupplyUnits, policy, customPriorities, portfolioMeta, domainId) {
  return allocateCustomerSupply({ totalDemandUnits, constrainedSupplyUnits, policy, customPriorities, portfolioMeta, domainId });
}

// Both a projection and a committed month must account for the same capacity,
// customer allocation and warehouse costs, given the demand for that evaluation.
export function settleSupplyWindow({
  actor, monthIdx, decision, constraints, portfolio, multiConstraints, shockFx, shockObj, domainId,
  demandByFamily, weatherProfile, fashionFlow = null, effLead = null, auditFeeEur = 0,
  supplyWindow = null, prelimAlloc = null, dispatchLimit = Infinity,
}) {
  const isFashion = domainId === 'fashion_house';
  const winReal = supplyWindow ?? computeSupplyWindow({ actor, monthIdx, demandByFamily, shockFx, decision, constraints, domainId });
  const lead = effLead ?? clamp((actor.leadTimeDays ?? 34) + (shockFx.leadTimeDelta || 0), 25, 75);
  const effOffloadPct = effectiveOffload(decision, shockFx);
  const limits = fulfilmentLimits(winReal, multiConstraints, dispatchLimit);
  const customerAllocation = (!prelimAlloc || multiConstraints.extraCapShortfallUnits > 0 || Number.isFinite(dispatchLimit))
    ? allocateSupply(winReal.demandTotal, limits.deliverable, decision.customerPolicy, decision.customerPriorities, portfolio, domainId)
    : prelimAlloc;
  const effFashionFlow = isFashion ? (fashionFlow || evaluateFashionFlow({
    monthIdx, totalDemandUnits: winReal.demandTotal, onHandUnits: winReal.onHandStart,
    wholesaleShare: null, proactiveOffloadPct: effOffloadPct, skuClearancePct: decision.skuClearancePct,
    tailCutPct: portfolio?.tailCutPct || 0, nonMoverStartUnits: actor.nonMoverUnits || 0, effLeadDays: lead,
    priorProactiveOffloadPct: monthIdx > 0 ? (actor.lastProactiveOffloadPct ?? null) : null,
    shockOffloadBoostPct: Math.max(0, Number(shockFx?.proactiveOffloadBoostPct) || 0),
    shock: shockObj, weatherProfile, demandByFamily,
    hubShiftPct: Number(constraints?.selectedOpsEffects?.effectiveHubShiftPct ?? decision.hubShiftPct ?? 0),
    equalizeHubs: Boolean(constraints?.selectedOpsEffects?.equalizeHubs),
    overflow3pl: Boolean(constraints?.overflow3pl),
    absorbed3plUnits: Number(constraints?.absorbed3plUnits || 0),
  })) : null;
  const projectedMetrics = computeMonthPnl({
    actor, monthIdx, demandByFamily, shockFx, decision, constraints, auditFeeEur,
    win: winReal, limits, portfolio, multiConstraints, customerAllocation, domainId, fashionFlow: effFashionFlow,
  });
  if (!effFashionFlow) return { multiConstraints, customerAllocation, projectedMetrics, fashionFlow: null };
  const nonMoverEndUnits = projectedMetrics.nonMoverEndUnits ?? effFashionFlow.nonMoverEndUnits;
  const staging = Math.round(effFashionFlow.proactiveOffloadUnits * 0.35 + effFashionFlow.reactiveOverflowUnits * 0.45);
  const reconciledFlow = {
    ...effFashionFlow, nonMoverEndUnits,
    nonMoverStorageFeeEur: projectedMetrics.nonMoverStorageFeeEur ?? effFashionFlow.nonMoverStorageFeeEur,
    manualSpaceUtilPct: round(((nonMoverEndUnits + staging) / Math.max(1, effFashionFlow.manualStorageCap)) * 100, 1),
  };
  return { multiConstraints, customerAllocation, projectedMetrics, fashionFlow: reconciledFlow };
}

/** Coupled Stage 4 + Stage 5 + Stage 6 physical & financial evaluation */
export function evaluatePlanPhysics({
  actor, monthIdx, decision, consensusByFamily, vintageConsensusUnits,
  shock, shockFx, effLead, effCarbon, effAirScale, portfolio, opsResponseId, skipPushbackOptions,
  skipGraph = false, horizonRmseUnits = 0, domainId = 'consumer_goods', fashionFlow = null, weatherProfile = null,
  labelPack = null, auditFeeEur = 0,
}) {
  const effShockFx = resolveEffectiveShockFx(actor, shockFx);
  const effShockObj = buildEffectiveShock(shock, effShockFx);
  const effOffloadPct = effectiveOffload(decision, effShockFx);
  const supplyDemandByFamily = scaleFamilyMap(consensusByFamily, Number(effShockFx.demandMult ?? 1.0));
  const constraints = evaluateSupplyConstraints({
    consensusByFamily: supplyDemandByFamily, totalConsensusUnits: sumFamilyUnits(supplyDemandByFamily),
    onHandByFamily: actor.onHandByFamily, pipeline: actor.pipelineByFamily.core,
    leadTimeDays: effLead, airChasePct: decision.airChasePct, hubShiftPct: decision.hubShiftPct,
    pullForwardPct: decision.pullForwardPct, carbonPriceEur: effCarbon, airEmissionScale: effAirScale,
    oceanEmissionScale: clamp(Number(effShockFx.oceanEmissionScale ?? actor?.oceanEmissionScale ?? 1.0), 0.5, 1.5),
    safAirUnitsLeft: Number(effShockFx.safAirCapUnits) > 0
      ? Number(effShockFx.safAirCapUnits)
      : ((actor?.safMonthsLeft || 0) > 0 ? actor.safAirUnitsLeft : null),
    instantAirUnits: Number(effShockFx.instantAirUnits ?? 0), shock: effShockObj,
    frozenCommitmentUnits: actor.frozenCommitmentUnits,
    prevLag1Total: actor.vintageHorizons?.[monthIdx]?.lag1 ?? null,
    prevLag2Total: actor.vintageHorizons?.[monthIdx]?.lag2 ?? null,
    prevLag1ByFamily: actor.vintageHorizons?.[monthIdx]?.lag1ByFamily ?? null,
    prevLag2ByFamily: actor.vintageHorizons?.[monthIdx]?.lag2ByFamily ?? null, useVintageChurn: true,
    vintageConsensusByFamily: consensusByFamily,
    vintageConsensusUnits, opsResponseId, skipPushbackOptions, skipGraph, portfolioMeta: portfolio,
    backlogUnits: decision.demandRegime === 'lost_sales' ? 0 : (actor.backlogUnits || 0),
    policyMaturity: decision.policyMaturity || 'default',
    monthIdx, horizonRmseUnits, domainId, proactiveOffloadPct: effOffloadPct, labelPack,
    nonMoverUnits: actor?.nonMoverUnits || 0,
  });
  const res = evaluateResolvedSupplyPnl({
    actor, monthIdx, demandByFamily: consensusByFamily, shockFx: effShockFx, shockObj: effShockObj,
    decision, constraints, portfolio, effLead, effAirScale, domainId, fashionFlow, weatherProfile, auditFeeEur,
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
  const pm0 = base0.projectedMetrics;
  const futureOcean = plan => plan.constraints.oceanUnits - plan.projectedMetrics.exactSameMonthOcean;
  const pushbackOptions = evaluated.constraints.pushbackOptions.map((opt) => {
    const sub = evaluatePlanPhysics({ ...baseArgs, opsResponseId: opt.id, skipPushbackOptions: true, skipGraph: true });
    const pmS = sub.projectedMetrics;
    const ebtDeltaEur = pmS.ebtEur - pm0.ebtEur;
    const fillRateDeltaPp = round(pmS.serviceLevelPct - pm0.serviceLevelPct, 1);
    const co2DeltaTonnes = round(pmS.co2Tonnes - pm0.co2Tonnes, 1);
    const hubPeakAfterPct = round(sub.constraints.peakHubUtilPct, 1);
    const pipelineDeltaUnits = Math.round(futureOcean(sub) - futureOcean(base0));
    const practitionerLabel = PRACTITIONER_OPS_LABELS[opt.id] || opt.practitionerLabel || opt.label;
    return {
      ...opt, practitionerLabel, displayLabel: practitionerLabel, ebtDeltaEur, fillRateDeltaPp, co2DeltaTonnes,
      hubPeakAfterPct, pipelineDeltaUnits,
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

// --- Shadow OR Bot 1-Step Preview Planner ---

function buildBaseBotDecision(actor, shock, monthIdx, isFashion) {
  const m = clamp(Math.trunc(Number(monthIdx) || 0), 0, 11);
  const priorCut = actor?.plannedTailCutPct ?? actor?.committedTailCutPct ?? 0;
  const mdThresh = getDomainCoverPolicy(isFashion ? 'fashion_house' : 'consumer_goods').botMarkdownOnHandUnits;
  return {
    modelId: 'ensemble',
    salesWeightPct: 38,
    familyWeights: {},
    autoDebias: true,
    auditedIds: shock?.id?.includes('miss') || shock?.id?.includes('delay') || shock?.id?.includes('cold') ? ['sales_vp', 'ka_dir'] : ['sales_vp'],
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
  const score = ({ effects }) => (effects?.cashDeltaEur || 0) - (effects?.leadTimeDelta || 0) * 18_000
    - Math.max(0, 1 - Number(effects?.nextMonthHubCapMult ?? 1)) * 260_000;
  return [...shock.options].sort((a, b) => score(b) - score(a))[0];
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
  const { portfolio, selectedModel, consensus } = buildDemandPlan({
    actor, arena, decision: baseDec, shock, monthIdx: m, scenarioId: scenario.id, seed, domainId: domId,
    budgetUnits, labelPack: game?.labelPack || null, currentTrust: actor.trust ?? 72,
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
