/**
 * ChainCraft — IBP Cycle Causal Helpers (zero dependencies)
 * Driver-consistent actual demand generation, coupled 6-stage supply/constraint/customer
 * physics, exact Ops Pushback P&L reconciliation, and truthful DEC-XX attribution.
 */

import { ANNUAL_BASE_UNITS, FAMILIES, FAMILY_IDS, MONTH_NAMES, SEASONALITY_WEIGHTS } from './catalog.mjs';
import { evaluateMultiConstraints } from './constraints-lp.mjs';
import { ALLOCATION_POLICIES, DEFAULT_CUSTOMER_PRIORITIES, allocateCustomerSupply } from './customer-cts.mjs';
import { computeConsensusDemand, generateSalesInputs } from './demand-consensus.mjs';
import { FASHION_ANNUAL_BASE_UNITS, FASHION_FAMILIES, FASHION_SEASONALITY_WEIGHTS, getDomainWeightedCogs } from './domain-packs.mjs';
import { evaluateFashionFlow } from './fashion-physics.mjs';
import { FAMILY_DRIVERS, MODEL_IDS } from './forecast-models.mjs';
import { MARKDOWN_ACTIONS, computeMonthPnl, computeSupplyWindow, sumFamilyUnits } from './game-eval.mjs';
import { DEMAND_REGIME_IDS, POLICY_MATURITY_IDS } from './inventory-science.mjs';
import { NPI_GATES, PREPACK_MODES, SKU_REINTRO_MAX_PCT_PER_MO, TAIL_EXIT_PACES } from './portfolio-engine.mjs';
import { clamp, createRng, round } from './rng.mjs';
import { getShockForMonth } from './shocks.mjs';
import { PUSHBACK_IDS, evaluateSupplyConstraints } from './supply-network.mjs';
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
    nonMoverUnits: isFashion ? 11_500 : 0,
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

export function pickBotDecision(game, actor, shock, domainId = null) {
  const isFashion = (domainId || game?.domainId) === 'fashion_house';
  const shockOpt = shock
    ? [...shock.options].sort((a, b) =>
      ((b.effects.cashDeltaEur || 0) - (b.effects.leadTimeDelta || 0) * 18_000 - Math.max(0, 1 - Number(b.effects.nextMonthHubCapMult ?? 1)) * 260_000)
      - ((a.effects.cashDeltaEur || 0) - (a.effects.leadTimeDelta || 0) * 18_000 - Math.max(0, 1 - Number(a.effects.nextMonthHubCapMult ?? 1)) * 260_000))[0]
    : null;
  return {
    modelId: 'ensemble', salesWeightPct: 38, familyWeights: {}, autoDebias: true,
    auditedIds: ['sales_vp', 'ecom_lead', 'ka_dir'], opsResponseId: 'rebalance_smooth',
    airChasePct: actor.carbonPriceEur >= 115 ? 2 : actor.leadTimeDays >= 46 ? 8 : 4,
    hubShiftPct: 5, pullForwardPct: 14,
    markdownAction: ((isFashion ? (game.monthIndex === 5 || game.monthIndex === 11) : game.monthIndex === 11) && sumFamilyUnits(actor.onHandByFamily) > 42_000) ? 'targeted' : 'hold',
    shockOptionId: shockOpt?.id || null,
    tailExitPace: 'phased_2m',
    tailCutPct: isFashion
      ? Math.max(24, Math.max(0, (actor.plannedTailCutPct ?? actor.committedTailCutPct ?? 0) - SKU_REINTRO_MAX_PCT_PER_MO))
      : Math.max(14, Math.max(0, (actor.plannedTailCutPct ?? actor.committedTailCutPct ?? 0) - SKU_REINTRO_MAX_PCT_PER_MO)),
    npiGate: shock ? 'phased_focus' : 'full_launch',
    prepackRatio: 'balanced_packs', customerPolicy: 'pocket_margin_lp',
    ...(isFashion ? {
      proactiveOffloadPct: game.monthIndex <= 3 ? 25 : 0,
      skuClearancePct: (actor.nonMoverUnits || 0) > 10_000
        || ((game.monthIndex === 4 || game.monthIndex === 5 || game.monthIndex === 10 || game.monthIndex === 11) && (actor.nonMoverUnits || 0) > 4_000)
        ? 30 : (actor.nonMoverUnits || 0) > 6_000 ? 15 : 0,
    } : {}),
  };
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
 * Expects pre-resolved effShockFx / effShockObj (never double-applies pendingHubCapMult).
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

  const winPlan = computeSupplyWindow({ actor, monthIdx, demandByFamily, shockFx, decision, constraints, domainId });
  const prelimDeliv = Math.min(winPlan.physicalAvailable, winPlan.baseThroughputCap);
  const prelimSales = Math.min(prelimDeliv, winPlan.demandTotal);
  const prelimWc = Math.round((Math.max(0, winPlan.physicalAvailable - prelimSales) + Math.max(0, winPlan.pipeNow) * 0.82) * unitCogsEur);
  const prelimAlloc = runAlloc(winPlan.demandTotal, prelimDeliv, decision.customerPolicy, decision.customerPriorities, portfolio, domainId);
  const prelimDsoDelta = (prelimAlloc.totals?.dsoWorkingCapDeltaEur || 0) || (prelimAlloc.waveDsoWcDeltaEur || 0);
  const multiConstraints = evaluateMultiConstraints({
    supplyFlow: constraints, portfolioMeta: portfolio,
    customerD2cShare: prelimAlloc.waveD2cShare ?? prelimAlloc.d2cShareAllocated,
    waveBatchMult: prelimAlloc.waveBatchMult ?? 1.0,
    workingCapitalEur: Math.max(0, prelimWc + prelimDsoDelta),
    co2Tonnes: constraints.co2Tonnes, airEmissionScale: airScale, shock: shockObj,
    domainId, monthIdx, demandByFamily,
  });

  const winReal = realDemandByFamily
    ? computeSupplyWindow({ actor, monthIdx, demandByFamily: realDem, shockFx, decision, constraints, domainId })
    : winPlan;
  const effThroughputCap = Math.max(4_000, winReal.baseThroughputCap - (multiConstraints.extraCapShortfallUnits || 0));
  const deliverableSupply = Math.min(winReal.physicalAvailable, effThroughputCap);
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
  horizonRmseUnits = 0, domainId = 'consumer_goods', fashionFlow = null, fashionFlowFn = null,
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
    vintageConsensusUnits, opsResponseId, skipPushbackOptions, portfolioMeta: portfolio,
    backlogUnits: decision.demandRegime === 'lost_sales' ? 0 : (actor.backlogUnits || 0),
    policyMaturity: decision.policyMaturity || 'default',
    monthIdx, horizonRmseUnits, domainId, proactiveOffloadPct: effOffloadPct, labelPack,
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
  const base0 = evaluatePlanPhysics({ ...baseArgs, opsResponseId: null, skipPushbackOptions: true });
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
  const isSeasonalGate = m === 11 || (isFashion && m === 5);
  const inGateWindow = (m >= 9) || (isFashion && m >= 3 && m <= 5);
  const nextWeeklyDem = Math.max(1, (pm0.demandUnits * nextRatio) / 4.33);
  const projEndWos0 = ((Number(pm0.endOnHand) || 0) + (isSeasonalGate ? (Number(pm0.liquidatedUnits) || 0) : 0)) / nextWeeklyDem;
  const baseGross = pm0.revenueEur - pm0.cogsEur - pm0.stockoutPenaltyEur;

  const pushbackOptions = evaluated.constraints.pushbackOptions.map((opt) => {
    const sub = evaluatePlanPhysics({ ...baseArgs, opsResponseId: opt.id, skipPushbackOptions: true });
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
    const hasDeepGlut = (inGateWindow && projEndWos0 >= 6.5) || (isSeasonalGate && realLiqSaved >= 1_500);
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
