/**
 * ChainCraft — Customer Selection, Tier Allocation & Cost-to-Serve (CTS) Engine
 * Models Gross-to-Pocket Margin waterfalls across 4 B2C/B2B customer tiers,
 * contractual OTIF SLA chargeback cliffs, DSO working-capital drag, and
 * 5 constrained supply allocation rules including an exact piecewise-linear LP.
 */

import { clamp, round } from './rng.mjs';

export const CUSTOMER_TIERS = Object.freeze([
  Object.freeze({
    id: 'd2c_flagship', name: 'D2C Flagship E-Com', shortName: 'D2C E-Com',
    demandShare: 0.34, grossMarginEur: 26.5, pickPackEur: 2.25, returnRatePct: 16,
    returnCostEur: 1.85, lastMileEur: 3.15, dsoDays: 3, invoiceValueEur: 52,
    slaTargetPct: 0, slaPenaltyPerShortUnitEur: 0, defaultPriority: 78,
  }),
  Object.freeze({
    id: 'key_accounts', name: 'Strategic Key Accounts', shortName: 'Key Accounts',
    demandShare: 0.32, grossMarginEur: 18.2, pickPackEur: 0.75, returnRatePct: 5,
    returnCostEur: 0.60, lastMileEur: 0.70, dsoDays: 45, invoiceValueEur: 36,
    slaTargetPct: 95, slaPenaltyPerShortUnitEur: 11.5, defaultPriority: 92,
  }),
  Object.freeze({
    id: 'specialty_boutiques', name: 'Specialty & Boutiques', shortName: 'Boutiques',
    demandShare: 0.20, grossMarginEur: 21.0, pickPackEur: 1.45, returnRatePct: 8,
    returnCostEur: 1.10, lastMileEur: 1.00, dsoDays: 30, invoiceValueEur: 42,
    slaTargetPct: 90, slaPenaltyPerShortUnitEur: 4.0, defaultPriority: 84,
  }),
  Object.freeze({
    id: 'offprice_dist', name: 'Off-Price & Distributors', shortName: 'Off-Price',
    demandShare: 0.14, grossMarginEur: 9.4, pickPackEur: 0.35, returnRatePct: 1,
    returnCostEur: 0.15, lastMileEur: 0.40, dsoDays: 60, invoiceValueEur: 22,
    slaTargetPct: 0, slaPenaltyPerShortUnitEur: 0, defaultPriority: 28,
  }),
]);

export const DEFAULT_CUSTOMER_PRIORITIES = Object.freeze(
  Object.fromEntries(CUSTOMER_TIERS.map((tier) => [tier.id, tier.defaultPriority])),
);

export const ALLOCATION_POLICIES = Object.freeze([
  'fair_share', 'pocket_margin_lp', 'sla_shield', 'd2c_cash_first', 'custom',
]);

export const ALLOCATION_POLICY_CATALOG = Object.freeze({
  fair_share: Object.freeze({
    id: 'fair_share', label: 'Pro-Rata Fair Share', shortLabel: 'Fair Share', badge: 'Equal Fill %',
    summary: 'Spreads shortages equally across all 4 tiers; risks Key Account <95% OTIF chargebacks while shipping thin-margin Off-Price pallets.',
  }),
  pocket_margin_lp: Object.freeze({
    id: 'pocket_margin_lp', label: 'Pocket-Margin & SLA LP', shortLabel: 'Pocket-Margin LP', badge: 'Recommended',
    summary: 'Protects 95% Key-Account & 90% Boutique OTIF floors first to avoid €11.50/u chargebacks (≈3.2% PO debit at 85% OTIF), then allocates remaining stock by highest true Pocket Margin, rationing Off-Price first.',
  }),
  sla_shield: Object.freeze({
    id: 'sla_shield', label: 'Wholesale SLA Shield', shortLabel: 'SLA Shield', badge: '0 Chargebacks',
    summary: 'Fills 100% Key Accounts & Boutiques first, then D2C, then Off-Price.',
  }),
  d2c_cash_first: Object.freeze({
    id: 'd2c_cash_first', label: 'D2C Cash & Direct First', shortLabel: 'D2C Cash First', badge: 'Fast 3d DSO',
    summary: 'Fills 100% D2C first for immediate cash, risking heavy Key-Account OTIF penalties under shortage.',
  }),
  custom: Object.freeze({
    id: 'custom', label: 'Custom Account Priorities', shortLabel: 'Custom Priorities', badge: 'Manual Weights',
    summary: 'Allocates proportionally by custom 0–100 account priority sliders.',
  }),
});

const PREPACK_LABOR_FALLBACK = Object.freeze({
  flexible_eaches: 1.18, balanced_packs: 1.0, strict_prepack: 0.78,
});

// Fashion House weighted-avg unit margin vs CG tier weighted-avg gross margin (20.35).
const FASHION_MARGIN_RATIO = 28.61 / 20.35;
const FASHION_TIER_CTS_OVERRIDES = Object.freeze({
  d2c_flagship: Object.freeze({ pickPackEur: 1.65, returnRatePct: 28, returnCostEur: 3.35, lastMileEur: 2.80, invoiceValueEur: 62 }),
  key_accounts: Object.freeze({ invoiceValueEur: 46 }),
  specialty_boutiques: Object.freeze({ invoiceValueEur: 52 }),
  offprice_dist: Object.freeze({ invoiceValueEur: 30 }),
});
const FASHION_CUSTOMER_TIERS = Object.freeze(
  CUSTOMER_TIERS.map((t) => (FASHION_TIER_CTS_OVERRIDES[t.id] ? Object.freeze({ ...t, ...FASHION_TIER_CTS_OVERRIDES[t.id] }) : t)),
);

/** Largest-remainder integer split summing strictly to totalInt. */
function splitIntegerByWeights(totalInt, weights) {
  const n = weights.length;
  if (totalInt <= 0 || n === 0) return new Array(n).fill(0);
  const sumW = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
  const raw = weights.map((w) => (sumW > 0 ? (totalInt * Math.max(0, w)) / sumW : totalInt / n));
  const alloc = raw.map((x) => Math.floor(x + 1e-11));
  const rem = totalInt - alloc.reduce((a, b) => a + b, 0);
  if (rem > 0) {
    const order = raw
      .map((x, idx) => ({ idx, frac: x - alloc[idx], w: weights[idx] }))
      .sort((a, b) => (b.frac - a.frac) || (b.w - a.w) || (a.idx - b.idx));
    for (let k = 0; k < rem && k < order.length; k += 1) alloc[order[k].idx] += 1;
  }
  return alloc;
}

/** Capacity-bounded proportional water-filling + largest-remainder rounding. */
function allocateProportionalCapped(targetInt, caps, priorities) {
  const n = caps.length;
  if (targetInt <= 0) return new Array(n).fill(0);
  if (targetInt >= caps.reduce((a, b) => a + b, 0)) return [...caps];

  const cont = new Array(n).fill(0);
  let remaining = targetInt;
  const active = new Set();
  for (let i = 0; i < n; i += 1) {
    if (caps[i] > 0) active.add(i);
  }

  for (let iter = 0; iter < n && remaining > 1e-9 && active.size > 0; iter += 1) {
    let scoreSum = 0;
    for (const i of active) scoreSum += (caps[i] - cont[i]) * Math.max(0, priorities[i]);
    const useFallback = scoreSum <= 1e-12;
    if (useFallback) { scoreSum = 0; for (const i of active) scoreSum += caps[i] - cont[i]; }
    if (scoreSum <= 0) break;

    let saturatedAny = false;
    for (const i of active) {
      const score = useFallback ? (caps[i] - cont[i]) : (caps[i] - cont[i]) * Math.max(0, priorities[i]);
      if (cont[i] + remaining * (score / scoreSum) >= caps[i] - 1e-9) {
        remaining -= (caps[i] - cont[i]);
        cont[i] = caps[i];
        active.delete(i);
        saturatedAny = true;
      }
    }
    if (!saturatedAny) {
      for (const i of active) {
        const score = useFallback ? (caps[i] - cont[i]) : (caps[i] - cont[i]) * Math.max(0, priorities[i]);
        cont[i] = Math.min(caps[i], cont[i] + remaining * (score / scoreSum));
      }
      remaining = 0;
      break;
    }
  }

  const alloc = cont.map((x, i) => Math.min(caps[i], Math.floor(x + 1e-11)));
  const rem = targetInt - alloc.reduce((a, b) => a + b, 0);
  if (rem > 0) {
    const candidates = cont
      .map((x, idx) => ({ idx, frac: x - alloc[idx], prio: priorities[idx] }))
      .filter((item) => alloc[item.idx] < caps[item.idx])
      .sort((a, b) => (b.frac - a.frac) || (b.prio - a.prio) || (a.idx - b.idx));
    for (let k = 0; k < rem && k < candidates.length; k += 1) alloc[candidates[k].idx] += 1;
  }
  return alloc;
}

/** Waterfall allocation filling ordered tier indices to 100% cap sequentially. */
function allocateWaterfall(targetInt, caps, orderedIndices) {
  const alloc = new Array(caps.length).fill(0);
  let rem = targetInt;
  for (const idx of orderedIndices) {
    if (rem <= 0) break;
    const take = Math.min(caps[idx], rem);
    alloc[idx] = take;
    rem -= take;
  }
  return alloc;
}

/** Exact piecewise-linear LP maximizing sum(pocketMargin - slaChargeback). */
function allocatePocketMarginLp(targetInt, caps, unitEcon, tiersCfg = CUSTOMER_TIERS) {
  if (targetInt <= 0) return new Array(caps.length).fill(0);
  if (targetInt >= caps.reduce((a, b) => a + b, 0)) return [...caps];

  const tranches = [];
  tiersCfg.forEach((tier, idx) => {
    const cap = caps[idx];
    if (cap <= 0) return;
    const slaFloor = tier.slaTargetPct > 0 ? Math.min(cap, Math.ceil(cap * (tier.slaTargetPct / 100))) : 0;
    if (slaFloor > 0) {
      tranches.push({
        idx, qty: slaFloor, prio: tier.defaultPriority,
        marginalEur: unitEcon[idx].pocketMarginPerUnit + tier.slaPenaltyPerShortUnitEur,
      });
    }
    if (cap > slaFloor) {
      tranches.push({ idx, qty: cap - slaFloor, prio: tier.defaultPriority, marginalEur: unitEcon[idx].pocketMarginPerUnit });
    }
  });

  tranches.sort((a, b) => (b.marginalEur - a.marginalEur) || (b.prio - a.prio) || (a.idx - b.idx));
  const alloc = new Array(caps.length).fill(0);
  let rem = targetInt;
  for (const tr of tranches) {
    if (rem <= 0) break;
    const take = Math.min(tr.qty, rem);
    alloc[tr.idx] += take;
    rem -= take;
  }
  return alloc;
}

function solvePolicyUnits(policyId, targetSupply, demandUnits, unitEcon, prioArray, tiersCfg = CUSTOMER_TIERS) {
  const totalDemand = demandUnits.reduce((a, b) => a + b, 0);
  if (targetSupply >= totalDemand) return [...demandUnits];
  if (targetSupply <= 0) return new Array(demandUnits.length).fill(0);
  if (policyId === 'pocket_margin_lp') return allocatePocketMarginLp(targetSupply, demandUnits, unitEcon, tiersCfg);
  if (policyId === 'sla_shield') return allocateWaterfall(targetSupply, demandUnits, [1, 2, 0, 3]);
  if (policyId === 'd2c_cash_first') {
    const d2cTake = Math.min(demandUnits[0], targetSupply);
    const wsAlloc = allocateProportionalCapped(targetSupply - d2cTake, [0, demandUnits[1], demandUnits[2], demandUnits[3]], [0, 1, 1, 1]);
    wsAlloc[0] = d2cTake;
    return wsAlloc;
  }
  if (policyId === 'custom') return allocateProportionalCapped(targetSupply, demandUnits, prioArray);
  return allocateProportionalCapped(targetSupply, demandUnits, [1, 1, 1, 1]);
}

function evaluateAllocationMetrics(allocatedUnits, demandUnits, unitEcon, prioMap, tiersCfg = CUSTOMER_TIERS) {
  const tiers = tiersCfg.map((tier, idx) => {
    const demand = demandUnits[idx];
    const allocated = allocatedUnits[idx];
    const econ = unitEcon[idx];
    const slaFloorUnits = tier.slaTargetPct > 0 ? Math.ceil(demand * (tier.slaTargetPct / 100)) : 0;
    const slaShortUnits = tier.slaTargetPct > 0 ? Math.max(0, slaFloorUnits - allocated) : 0;
    const slaPenaltyEur = tier.slaTargetPct > 0 ? Math.round(slaShortUnits * tier.slaPenaltyPerShortUnitEur) : 0;
    const slaBreached = slaShortUnits > 0;
    const grossMarginTotalEur = Math.round(allocated * econ.grossMarginPerUnit);
    const pickPackTotalEur = Math.round(allocated * econ.pickLaborPerUnit);
    const returnsTotalEur = Math.round(allocated * econ.returnsPerUnit);
    const lastMileTotalEur = Math.round(allocated * econ.lastMilePerUnit);
    const dsoCarryTotalEur = Math.round(allocated * econ.dsoCarryPerUnit);
    const ctsTotalEur = pickPackTotalEur + returnsTotalEur + lastMileTotalEur + dsoCarryTotalEur;
    const pocketMarginTotalEur = grossMarginTotalEur - ctsTotalEur;
    const netPocketContributionEur = pocketMarginTotalEur - slaPenaltyEur;
    const receivablesWorkingCapEur = Math.round(allocated * tier.invoiceValueEur * (tier.dsoDays / 365));

    return {
      id: tier.id, name: tier.name, shortName: tier.shortName, demandShare: tier.demandShare,
      dsoDays: tier.dsoDays, returnRatePct: tier.returnRatePct, invoiceValueEur: tier.invoiceValueEur,
      slaTargetPct: tier.slaTargetPct, slaPenaltyPerShortUnitEur: tier.slaPenaltyPerShortUnitEur,
      defaultPriority: tier.defaultPriority, priorityWeight: prioMap[tier.id], ...econ,
      demandUnits: demand, allocatedUnits: allocated, shortUnits: demand - allocated,
      fillPct: demand > 0 ? round((allocated / demand) * 100, 1) : 100,
      slaFloorUnits, slaShortUnits, slaPenaltyEur, slaBreached,
      grossMarginTotalEur, pickPackTotalEur, returnsTotalEur, lastMileTotalEur,
      dsoCarryTotalEur, ctsTotalEur, pocketMarginTotalEur, netPocketContributionEur, receivablesWorkingCapEur,
    };
  });

  const sum = (key) => tiers.reduce((acc, t) => acc + t[key], 0);
  return {
    tiers, grossMarginTotalEur: sum('grossMarginTotalEur'), pickPackTotalEur: sum('pickPackTotalEur'),
    returnsTotalEur: sum('returnsTotalEur'), lastMileTotalEur: sum('lastMileTotalEur'),
    dsoCarryTotalEur: sum('dsoCarryTotalEur'), ctsTotalEur: sum('ctsTotalEur'),
    pocketMarginTotalEur: sum('pocketMarginTotalEur'), slaChargebackEur: sum('slaPenaltyEur'),
    netPocketContributionEur: sum('netPocketContributionEur'),
    receivablesWorkingCapEur: sum('receivablesWorkingCapEur'),
    slaBreachCount: tiers.filter((t) => t.slaBreached).length,
  };
}

/** Allocates constrained supply across 4 customer tiers with full Cost-to-Serve waterfall. */
export function allocateCustomerSupply({
  totalDemandUnits = 0, constrainedSupplyUnits = null, policy = 'fair_share',
  customPriorities = {}, portfolioMeta = null, annualWacc = 0.085,
  domainId = 'consumer_goods',
} = {}) {
  const resolvedPolicy = ALLOCATION_POLICIES.includes(policy) ? policy : 'fair_share';
  const totalDemand = Number.isFinite(Number(totalDemandUnits)) ? Math.max(0, Math.round(Number(totalDemandUnits))) : 0;
  const rawSupply = constrainedSupplyUnits == null
    ? totalDemand
    : (Number.isFinite(Number(constrainedSupplyUnits)) ? Math.max(0, Math.round(Number(constrainedSupplyUnits))) : 0);
  const targetSupply = Math.min(totalDemand, rawSupply);
  const shortageUnits = totalDemand - targetSupply;

  const fallbackPick = PREPACK_LABOR_FALLBACK[portfolioMeta?.prepackRatio] ?? 1.0;
  const rawPickMult = Number(portfolioMeta?.pickLaborMult ?? fallbackPick);
  const pickLaborMult = clamp(Number.isFinite(rawPickMult) ? rawPickMult : 1.0, 0.65, 1.35);
  const rawAspDelta = Number(portfolioMeta?.aspMixDeltaEur ?? 0);
  const aspMixDelta = Number.isFinite(rawAspDelta) ? rawAspDelta : 0;
  const wacc = clamp(Number.isFinite(Number(annualWacc)) ? Number(annualWacc) : 0.085, 0, 1.0);

  const isFashion = domainId === 'fashion_house';
  const effTiers = isFashion ? FASHION_CUSTOMER_TIERS : CUSTOMER_TIERS;
  const prioMap = {};
  const prioArray = effTiers.map((tier) => {
    const rawP = Number(customPriorities?.[tier.id] ?? tier.defaultPriority);
    const cleanP = clamp(Number.isFinite(rawP) ? rawP : tier.defaultPriority, 0, 100);
    prioMap[tier.id] = cleanP;
    return cleanP;
  });

  const marginScale = isFashion ? FASHION_MARGIN_RATIO : 1.0;
  const unitEcon = effTiers.map((tier) => {
    const grossMarginPerUnit = round(tier.grossMarginEur * marginScale + aspMixDelta * (tier.id === 'offprice_dist' ? 0.25 : 1.0), 2);
    const pickLaborPerUnit = round(tier.pickPackEur * pickLaborMult, 2);
    const returnsPerUnit = tier.returnCostEur;
    const lastMilePerUnit = tier.lastMileEur;
    const dsoCarryPerUnit = round(tier.invoiceValueEur * (tier.dsoDays / 365) * wacc, 2);
    const ctsPerUnit = round(pickLaborPerUnit + returnsPerUnit + lastMilePerUnit + dsoCarryPerUnit, 2);
    const pocketMarginPerUnit = round(grossMarginPerUnit - ctsPerUnit, 2);
    return { grossMarginPerUnit, pickLaborPerUnit, returnsPerUnit, lastMilePerUnit, dsoCarryPerUnit, ctsPerUnit, pocketMarginPerUnit };
  });

  const demandUnits = splitIntegerByWeights(totalDemand, effTiers.map((t) => t.demandShare));
  const allocatedUnits = solvePolicyUnits(resolvedPolicy, targetSupply, demandUnits, unitEcon, prioArray, effTiers);
  const fairShareUnits = resolvedPolicy === 'fair_share' ? allocatedUnits : solvePolicyUnits('fair_share', targetSupply, demandUnits, unitEcon, prioArray, effTiers);
  const activeEval = evaluateAllocationMetrics(allocatedUnits, demandUnits, unitEcon, prioMap, effTiers);
  const fairEval = resolvedPolicy === 'fair_share' ? activeEval : evaluateAllocationMetrics(fairShareUnits, demandUnits, unitEcon, prioMap, effTiers);

  const overallFillPct = totalDemand > 0 ? round((targetSupply / totalDemand) * 100, 1) : 100;
  const baseD2cShare = CUSTOMER_TIERS[0].demandShare;
  const d2cShareAllocated = targetSupply > 0 ? round(allocatedUnits[0] / targetSupply, 4) : baseD2cShare;
  let waveTilt = 0;
  let waveBatchMult = 1.0;
  let waveDsoDaysDelta = 0;
  if (shortageUnits > 0) {
    if (resolvedPolicy === 'pocket_margin_lp') {
      waveTilt = -0.025; waveBatchMult = 0.96; waveDsoDaysDelta = -0.8;
    } else if (resolvedPolicy === 'sla_shield') {
      waveTilt = -0.045; waveBatchMult = 0.94; waveDsoDaysDelta = 2.4;
    } else if (resolvedPolicy === 'd2c_cash_first') {
      waveTilt = 0.045; waveBatchMult = 1.03; waveDsoDaysDelta = -3.8;
    } else if (resolvedPolicy === 'custom') {
      const wsPrio = (prioMap.key_accounts * 0.32 + prioMap.specialty_boutiques * 0.20 + prioMap.offprice_dist * 0.14) / 0.66;
      const diff = (prioMap.d2c_flagship - wsPrio) - 2.5;
      waveTilt = clamp((diff / 100) * 0.075, -0.055, 0.055);
      waveBatchMult = round(clamp(1 + waveTilt * 0.9, 0.93, 1.05), 3);
      waveDsoDaysDelta = round(-waveTilt * 70, 2);
    }
  }
  const waveAnchor = shortageUnits === 0
    ? baseD2cShare
    : (resolvedPolicy === 'pocket_margin_lp' || resolvedPolicy === 'sla_shield')
      ? Math.min(d2cShareAllocated, baseD2cShare)
      : (resolvedPolicy === 'd2c_cash_first' ? Math.max(d2cShareAllocated, baseD2cShare) : d2cShareAllocated);
  const waveD2cShare = shortageUnits === 0 ? baseD2cShare : round(clamp(waveAnchor + waveTilt, 0.15, 0.78), 4);
  const avgInvoiceEur = effTiers.reduce((acc, t) => acc + t.demandShare * t.invoiceValueEur, 0);
  const waveDsoWcDeltaEur = shortageUnits === 0 ? 0 : Math.round(targetSupply * avgInvoiceEur * (waveDsoDaysDelta / 365));

  const d2cTier = activeEval.tiers[0];
  const kaTier = activeEval.tiers[1];
  const offpriceTier = activeEval.tiers[3];
  const d2cErosionEur = shortageUnits === 0 ? 0 : Math.round(Math.max(0, d2cTier.demandUnits * 0.80 - d2cTier.allocatedUnits) * 2.40);
  const offpriceStarvedPct = shortageUnits > 0 && offpriceTier.demandUnits > 0 ? round(Math.max(0, 100 - offpriceTier.fillPct), 1) : 0;
  const trustDelta = kaTier.slaBreached
    ? -3.5
    : (shortageUnits > 0 && kaTier.demandUnits > 0
      ? (kaTier.allocatedUnits === kaTier.demandUnits ? 1.5 : (kaTier.fillPct < 96.5 ? -0.8 : 0))
      : 0);

  const policyAdvantageEur = shortageUnits === 0 ? 0 : activeEval.netPocketContributionEur - fairEval.netPocketContributionEur;
  const dsoWorkingCapDeltaEur = shortageUnits === 0 ? 0 : activeEval.receivablesWorkingCapEur - fairEval.receivablesWorkingCapEur;
  const weightedDsoDays = targetSupply > 0
    ? round(activeEval.tiers.reduce((acc, t) => acc + t.allocatedUnits * t.dsoDays, 0) / targetSupply, 1)
    : round(effTiers.reduce((acc, t) => acc + t.demandShare * t.dsoDays, 0), 1);

  return {
    policy: resolvedPolicy, shortageUnits, overallFillPct, d2cShareAllocated,
    waveD2cShare, waveBatchMult, waveDsoWcDeltaEur,
    tiers: activeEval.tiers,
    totals: {
      demandUnits: totalDemand, allocatedUnits: targetSupply, shortageUnits, overallFillPct,
      grossMarginTotalEur: activeEval.grossMarginTotalEur, pickPackTotalEur: activeEval.pickPackTotalEur,
      returnsTotalEur: activeEval.returnsTotalEur, lastMileTotalEur: activeEval.lastMileTotalEur,
      dsoCarryTotalEur: activeEval.dsoCarryTotalEur, ctsTotalEur: activeEval.ctsTotalEur,
      pocketMarginTotalEur: activeEval.pocketMarginTotalEur, slaChargebackEur: activeEval.slaChargebackEur,
      slaPenaltyTotalEur: activeEval.slaChargebackEur, slaBreachCount: activeEval.slaBreachCount,
      keyAccountSlaBreached: kaTier.slaBreached, netPocketContributionEur: activeEval.netPocketContributionEur,
      fairShareGrossMarginTotalEur: fairEval.grossMarginTotalEur,
      fairShareNetEur: fairEval.netPocketContributionEur, fairShareSlaChargebackEur: fairEval.slaChargebackEur,
      d2cErosionEur, offpriceStarvedPct,
      policyAdvantageEur, receivablesWorkingCapEur: activeEval.receivablesWorkingCapEur,
      fairShareWorkingCapEur: fairEval.receivablesWorkingCapEur, dsoWorkingCapDeltaEur,
      weightedDsoDays, trustDelta,
    },
  };
}
