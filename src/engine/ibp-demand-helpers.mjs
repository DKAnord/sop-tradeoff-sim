/**
 * ChainCraft — IBP Actor, Demand, Portfolio & Trust Helpers (zero dependencies)
 */

import { ANNUAL_BASE_UNITS, FAMILIES, FAMILY_IDS, SEASONALITY_WEIGHTS } from './catalog.mjs';
import { ALLOCATION_POLICIES, DEFAULT_CUSTOMER_PRIORITIES } from './customer-cts.mjs';
import { computeConsensusDemand, generateSalesInputs } from './demand-consensus.mjs';
import {
  FASHION_ANNUAL_BASE_UNITS, FASHION_FAMILIES, FASHION_SEASONALITY_WEIGHTS,
  getDomainCoverPolicy, getDomainWeightedCogs,
} from './domain-packs.mjs';
import { FAMILY_DRIVERS, MODEL_IDS } from './forecast-models.mjs';
import { MARKDOWN_ACTIONS, sumFamilyUnits } from './game-eval.mjs';
import { DEMAND_REGIME_IDS, POLICY_MATURITY_IDS } from './inventory-science.mjs';
import { NPI_GATES, PREPACK_MODES, TAIL_EXIT_PACES } from './portfolio-engine.mjs';
import { clamp, createRng, round } from './rng.mjs';
import { getShockForMonth } from './shocks.mjs';
import { PUSHBACK_IDS } from './supply-network.mjs';
import { createVintageTracker } from './vintage-fva.mjs';

export function createActor(scenario, onHandTotal, domainId = 'consumer_goods') {
  const isFashion = domainId === 'fashion_house';
  const unitCogsEur = getDomainWeightedCogs(domainId);
  const fams = isFashion ? FASHION_FAMILIES : FAMILIES;
  const weights = isFashion ? FASHION_SEASONALITY_WEIGHTS : SEASONALITY_WEIGHTS;
  const annualBase = isFashion ? FASHION_ANNUAL_BASE_UNITS : ANNUAL_BASE_UNITS;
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
  const prevWorkingCapitalEur = Math.round((onHandTotal + initialPipeline * 0.82) * unitCogsEur);
  return {
    cashEur: 2_800_000, prevWorkingCapitalEur, pendingHubCapMult: 1.0,
    onHandByFamily, pipelineByFamily, leadTimeDays: scenario.baseLeadTimeDays,
    carbonPriceEur: scenario.baseCarbonPriceEur, airEmissionScale: 1.0, warehouseFactor: 1.0,
    frozenCommitmentUnits: Math.round((annualBase / 12) * weights[0] * 0.92),
    prevLag1Total: null, prevLag2Total: null, vintageHorizons: {}, trust: 72,
    initialInflow: onHandTotal + initialPipeline, cumOrdered: 0, cumTrimmed: 0,
    cumRevenueEur: 0, cumEbtEur: 0, cumDemand: 0, cumStockouts: 0, cumSold: 0, cumLiquidated: 0,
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
    vintageHorizons: Object.fromEntries(Object.entries(a.vintageHorizons || {}).map(([k, v]) => [k, { ...v }])),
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
    ?? (((selectedModel?.effectiveWapePct ?? selectedModel?.wapePct ?? 12) / 100) * (selectedModel?.totalUnits || 50_000) * 1.25),
  );
}

export function updateActorVintageHorizons(actor, monthIdx, selectedModel, consensusRatio = 1) {
  const horizons = actor.vintageHorizons || (actor.vintageHorizons = {});
  const band = selectedModel?.bandByMonth || [];
  const safeRatio = Number.isFinite(Number(consensusRatio)) && Number(consensusRatio) > 0 ? Number(consensusRatio) : 1;
  if (monthIdx + 1 < 12 && Number.isFinite(Number(band[1]?.p50))) {
    const t1 = monthIdx + 1;
    const prev1 = horizons[t1] || {};
    horizons[t1] = {
      lag2: prev1.lag2 ?? prev1.lag1 ?? null,
      lag1: Math.max(0, Math.round(Number(band[1].p50) * safeRatio)),
    };
  }
  if (monthIdx + 2 < 12 && Number.isFinite(Number(band[2]?.p50))) {
    const t2 = monthIdx + 2;
    const prev2 = horizons[t2] || {};
    horizons[t2] = {
      lag1: prev2.lag1 ?? null,
      lag2: Math.max(0, Math.round(Number(band[2].p50) * safeRatio)),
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

export function buildSignals(seed) {
  const rng = createRng(seed ^ 0x51f1);
  const promoSignals = Array.from({ length: 12 }, (_, m) =>
    round(clamp((m === 10 || m === 11 ? 0.52 : m === 4 || m === 5 || m === 8 ? 0.28 : 0.08) + (rng() - 0.4) * 0.24, 0, 1), 3));
  const macroSignals = Array.from({ length: 12 }, (_, m) =>
    round(clamp(Math.sin((m + 1.2) * 0.65) * 0.55 + (rng() - 0.5) * 0.4, -1.2, 1.2), 3));
  return { promoSignals, macroSignals };
}

export function buildActualDemand({ scenario, promoSignals, macroSignals, seed, volPct, domainId = 'consumer_goods', weatherProfile = null }) {
  const isFashion = domainId === 'fashion_house';
  const fams = isFashion ? FASHION_FAMILIES : FAMILIES;
  const weights = isFashion ? FASHION_SEASONALITY_WEIGHTS : SEASONALITY_WEIGHTS;
  const annualBase = isFashion ? FASHION_ANNUAL_BASE_UNITS : ANNUAL_BASE_UNITS;
  const rng = createRng(seed ^ 0x9e37);
  const vol = clamp(volPct, 6, 55) / 100;
  const unitStat = { core: 1000, seasonal: 1000, hero: 1000 };

  return Array.from({ length: 12 }, (_, m) => {
    const shock = getShockForMonth(scenario, m);
    const sigInputs = generateSalesInputs({ statByFamily: unitStat, monthIdx: m, scenarioId: scenario.id, shock, seed, domainId });
    const sigByFam = Object.fromEntries(sigInputs.proposals.map((p) => [p.familyId, p.trueSignalPct ?? 0]));
    const shockId = String(shock?.id || '');
    const shockLiftAdj = shockId.includes('viral') || shockId.includes('spike') ? 0.06
      : shockId.includes('miss') || shockId.includes('q4') ? -0.05 : 0;
    const promo = promoSignals[m] ?? 0;
    const macro = macroSignals[m] ?? 0;
    const priceIdx = 1.0 - promo * 0.06;
    const weatherMult = isFashion ? (weatherProfile?.monthlyDemandMults?.[m] ?? 1) : 1;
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

export function isNeutralPortfolio(pf) {
  return !pf || (
    pf.tailCutPct === 0
    && (pf.targetTailCutPct ?? 0) === 0
    && (pf.tailExitWriteOffEur ?? 0) === 0
    && (pf.policySwitchFeeEur ?? 0) === 0
    && pf.npiGate === 'full_launch'
    && pf.prepackRatio === 'balanced_packs'
  );
}

export function applyPortfolioDemand({ rawConsensus, arena = null, selectedModel, salesInputs, portfolio, decision = {}, currentTrust = 70, budgetUnits = null, domainId = null, scenarioId = null, labelPack = null }) {
  const rawSalesByFam = Object.fromEntries(FAMILY_IDS.map((f) => [f, salesInputs.proposals.find((p) => p.familyId === f)?.salesUnits ?? selectedModel.forecastByFamily[f]]));
  const wapeDeltaPp = round(Number(portfolio?.wapeDeltaPp ?? 0), 2);
  if (isNeutralPortfolio(portfolio)) {
    const decNeutral = (m) => ({ ...m, rawWapePct: m.wapePct, effectiveWapeDeltaPp: 0, effectiveWapePct: m.wapePct, rawForecastByFamily: m.forecastByFamily });
    const nextArena = arena ? { ...arena, effectiveWapeDeltaPp: 0, models: arena.models.map(decNeutral) } : arena;
    const nextSel = nextArena?.models?.find((m) => m.id === selectedModel.id) || decNeutral(selectedModel);
    const proposals = salesInputs.proposals.map((p) => {
      const debiasedUnits = rawConsensus.debiasedByFamily?.[p.familyId] ?? p.salesUnits;
      return { ...p, rawStatUnits: p.statUnits, rawSalesUnits: p.salesUnits, debiasedUnits, trimmedUnits: Math.abs(p.salesUnits - debiasedUnits) };
    });
    return { arena: nextArena, selectedModel: nextSel, salesInputs: { ...salesInputs, proposals }, consensus: rawConsensus, statByFamily: selectedModel.forecastByFamily, salesByFamily: rawSalesByFam };
  }

  const mults = portfolio.familyDemandMultipliers;
  const scaleModel = (m) => {
    const forecastByFamily = scaleFamilyMap(m.forecastByFamily, mults), totalUnits = sumFamilyUnits(forecastByFamily);
    const ratio = m.totalUnits > 0 ? totalUnits / m.totalUnits : 1;
    const bandByMonth = m.bandByMonth.map((b, idx) => {
      const p50 = idx === 0 ? totalUnits : Math.max(0, Math.round(b.p50 * ratio));
      const p10 = Math.min(p50, Math.max(0, Math.round(b.p10 * ratio))), p90 = Math.max(p50, Math.round(b.p90 * ratio)), naive = Math.max(0, Math.round(b.naive * ratio));
      return { ...b, p10, p50, p90, naive, seasonalNaive: naive };
    });
    const effectiveWapePct = round(Math.max(3.5, m.wapePct + wapeDeltaPp), 2);
    return { ...m, rawWapePct: m.wapePct, effectiveWapeDeltaPp: wapeDeltaPp, effectiveWapePct, rawForecastByFamily: m.forecastByFamily, forecastByFamily, totalUnits, p10Total: bandByMonth[0].p10, p50Total: totalUnits, p90Total: bandByMonth[0].p90, bandByMonth };
  };
  const nextArena = arena ? { ...arena, effectiveWapeDeltaPp: wapeDeltaPp, models: arena.models.map(scaleModel) } : arena;
  const nextSel = nextArena?.models?.find((m) => m.id === selectedModel.id) || scaleModel(selectedModel), statByFamily = nextSel.forecastByFamily;
  const scaledProposals = salesInputs.proposals.map((p) => ({ ...p, rawStatUnits: p.statUnits, rawSalesUnits: p.salesUnits, statUnits: statByFamily[p.familyId], salesUnits: Math.max(0, Math.round(p.salesUnits * Number(mults?.[p.familyId] ?? 1))) }));
  const scaledConsensus = computeConsensusDemand({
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

export function resolveRealizedDemand({ rawActualByFam, rawStatByFam, portfolio }) {
  if (isNeutralPortfolio(portfolio)) return rawActualByFam;
  const mults = portfolio.familyDemandMultipliers;
  const noiseDamp = portfolio.wapeDeltaPp < 0 ? clamp(1 + portfolio.wapeDeltaPp * 0.06, 0.88, 1.0) : 1.0;
  const out = {};
  for (const fid of FAMILY_IDS) {
    const actScaled = (Number(rawActualByFam[fid]) || 0) * (mults[fid] ?? 1);
    const statScaled = (Number(rawStatByFam[fid]) || 0) * (mults[fid] ?? 1);
    out[fid] = Math.max(1_500, Math.round(statScaled + (actScaled - statScaled) * noiseDamp));
  }
  return out;
}
