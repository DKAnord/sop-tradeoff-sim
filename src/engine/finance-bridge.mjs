/**
 * ChainCraft — Zero-Plug PVM Financial Bridge & C-Suite Pre-S&OP Debate Engine
 * Guarantees exact algebraic reconciliation (residualEur === 0) with zero plug line.
 */

import { getDomainLogisticsProfile } from './domain-packs.mjs';
import { clamp } from './rng.mjs';

function cleanMoney(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function normalizePnl(src = {}) {
  const unitsSold = Math.max(0, cleanMoney(src.unitsSold ?? src.salesUnits ?? 0));
  const revenueEur = cleanMoney(src.revenueEur);
  const cogsEur = cleanMoney(src.cogsEur);
  const freightEur = cleanMoney(src.freightEur);
  const carbonCostEur = cleanMoney(src.carbonCostEur);
  const holdingEur = cleanMoney(src.holdingEur);
  const stockoutPenaltyEur = cleanMoney(src.stockoutPenaltyEur);
  const liquidationLossEur = cleanMoney(src.liquidationLossEur);
  const hasSplit = (
    'lateChurnTaxEur' in src || 'opsResponseCostEur' in src || 'shockFeeEur' in src
  );
  const lateChurnTaxEur = hasSplit ? cleanMoney(src.lateChurnTaxEur) : 0;
  const opsResponseCostEur = hasSplit ? cleanMoney(src.opsResponseCostEur) : 0;
  const shockFeeEur = hasSplit ? cleanMoney(src.shockFeeEur) : 0;
  const churnAndOpsEur = hasSplit ? lateChurnTaxEur + opsResponseCostEur + shockFeeEur : cleanMoney(src.churnAndOpsEur);
  const hasPortfolioCts = 'portfolioCtsNetCostEur' in src;
  const hasPortfolioSplit = (
    'complexitySavedEur' in src || 'handlingCostDeltaEur' in src || 'reintroSetupFeeEur' in src
    || 'tailExitWriteOffEur' in src || 'policySwitchFeeEur' in src || 'fashionLogDeltaEur' in src
    || 'pickOvertimeCostEur' in src || 'customerNetBenefitEur' in src
  );
  const complexitySavedEur = hasPortfolioSplit ? cleanMoney(src.complexitySavedEur) : 0;
  const handlingCostDeltaEur = hasPortfolioSplit ? cleanMoney(src.handlingCostDeltaEur) : 0;
  const reintroSetupFeeEur = hasPortfolioSplit ? cleanMoney(src.reintroSetupFeeEur) : 0;
  const tailExitWriteOffEur = hasPortfolioSplit ? cleanMoney(src.tailExitWriteOffEur) : 0;
  const policySwitchFeeEur = hasPortfolioSplit ? cleanMoney(src.policySwitchFeeEur) : 0;
  const fashionLogDeltaEur = hasPortfolioSplit ? cleanMoney(src.fashionLogDeltaEur) : 0;
  const pickOvertimeCostEur = hasPortfolioSplit ? cleanMoney(src.pickOvertimeCostEur) : 0;
  const customerNetBenefitEur = hasPortfolioSplit ? cleanMoney(src.customerNetBenefitEur) : 0;
  const portfolioExitNetEur = handlingCostDeltaEur + reintroSetupFeeEur + tailExitWriteOffEur + policySwitchFeeEur - complexitySavedEur;
  const customerCtsNetEur = pickOvertimeCostEur - customerNetBenefitEur;
  const portfolioCtsNetCostEur = hasPortfolioSplit
    ? portfolioExitNetEur + fashionLogDeltaEur + customerCtsNetEur
    : (hasPortfolioCts ? cleanMoney(src.portfolioCtsNetCostEur) : 0);
  const fixedOpexEur = cleanMoney(src.fixedOpexEur);
  const ebtEur =
    revenueEur - cogsEur - freightEur - carbonCostEur -
    holdingEur - stockoutPenaltyEur - liquidationLossEur - churnAndOpsEur - portfolioCtsNetCostEur - fixedOpexEur;
  const avgAspEur = unitsSold > 0 ? revenueEur / unitsSold : 40;
  return {
    unitsSold,
    avgAspEur,
    revenueEur,
    cogsEur,
    freightEur,
    carbonCostEur,
    holdingEur,
    stockoutPenaltyEur,
    liquidationLossEur,
    hasSplit,
    lateChurnTaxEur,
    opsResponseCostEur,
    shockFeeEur,
    churnAndOpsEur,
    hasPortfolioCts,
    hasPortfolioSplit,
    portfolioExitNetEur,
    fashionLogDeltaEur,
    customerCtsNetEur,
    portfolioCtsNetCostEur,
    fixedOpexEur,
    ebtEur,
  };
}

/**
 * Exact Zero-Plug Price/Volume/Mix & Cost Bridge from Operating Budget EBT to Plan EBT.
 * Invariant: sum(intermediate deltas) === planEbtEur - budgetEbtEur, |residualEur| < 1e-6.
 */
export function computeZeroPlugBridge({ budgetBaseline = {}, planMetrics = {} } = {}) {
  const b = normalizePnl(budgetBaseline);
  const p = normalizePnl(planMetrics);

  // Exact PVM revenue decomposition: volumeRevDelta + priceMixDelta === p.revenueEur - b.revenueEur
  const volumeRevDelta = Math.round((p.unitsSold - b.unitsSold) * b.avgAspEur);
  const priceMixDelta = (p.revenueEur - b.revenueEur) - volumeRevDelta;

  const drivers = [
    { id: 'volume', label: 'Sales Volume', deltaEur: volumeRevDelta },
    { id: 'price_mix', label: 'Price & Mix', deltaEur: priceMixDelta },
    { id: 'cogs', label: 'Product COGS', deltaEur: -(p.cogsEur - b.cogsEur) },
    { id: 'freight', label: 'Freight Modes', deltaEur: -(p.freightEur - b.freightEur) },
    { id: 'carbon', label: 'Carbon ETS', deltaEur: -(p.carbonCostEur - b.carbonCostEur) },
    { id: 'holding', label: 'WC & Holding', deltaEur: -(p.holdingEur - b.holdingEur) },
    { id: 'service_penalty', label: 'Stockout SLA', deltaEur: -(p.stockoutPenaltyEur - b.stockoutPenaltyEur) },
    { id: 'markdown_liq', label: 'Markdown & Liq', deltaEur: -(p.liquidationLossEur - b.liquidationLossEur) },
  ];

  if (b.hasSplit || p.hasSplit) {
    drivers.push({ id: 'late_churn', label: 'Late-Churn Tax', deltaEur: -(p.lateChurnTaxEur - b.lateChurnTaxEur) });
    drivers.push({ id: 'ops_response', label: 'Ops Response', deltaEur: -(p.opsResponseCostEur - b.opsResponseCostEur) });
    const shockDelta = -(p.shockFeeEur - b.shockFeeEur);
    if (shockDelta !== 0) drivers.push({ id: 'shock_fee', label: 'Shock Action Fee', deltaEur: shockDelta });
  } else {
    drivers.push({ id: 'ops_churn', label: 'Ops & Churn Tax', deltaEur: -(p.churnAndOpsEur - b.churnAndOpsEur) });
  }

  const useSplitPortfolio = (b.hasPortfolioSplit || p.hasPortfolioSplit)
    && !(b.hasPortfolioCts && !b.hasPortfolioSplit && b.portfolioCtsNetCostEur !== 0)
    && !(p.hasPortfolioCts && !p.hasPortfolioSplit && p.portfolioCtsNetCostEur !== 0);
  if (useSplitPortfolio) {
    drivers.push({ id: 'portfolio_exit', label: 'Portfolio & Exit', deltaEur: -(p.portfolioExitNetEur - b.portfolioExitNetEur) });
    const fashionDelta = -(p.fashionLogDeltaEur - b.fashionLogDeltaEur);
    if (fashionDelta !== 0) {
      drivers.push({ id: 'fashion_warehouse', label: 'Fashion Overflow & Rent', deltaEur: fashionDelta });
    }
    drivers.push({ id: 'customer_cts', label: 'Customer CTS & Pick', deltaEur: -(p.customerCtsNetEur - b.customerCtsNetEur) });
  } else {
    const portfolioCtsDelta = -(p.portfolioCtsNetCostEur - b.portfolioCtsNetCostEur);
    if (portfolioCtsDelta !== 0 || p.hasPortfolioCts) {
      drivers.push({ id: 'portfolio_cts', label: 'Portfolio & CTS', deltaEur: portfolioCtsDelta });
    }
  }

  const fixedDelta = -(p.fixedOpexEur - b.fixedOpexEur);
  if (fixedDelta !== 0) {
    drivers.push({ id: 'fixed_opex', label: 'Fixed Opex', deltaEur: fixedDelta });
  }

  let runningEur = b.ebtEur;
  const steps = [{ id: 'budget', label: 'Budget EBT', deltaEur: b.ebtEur, runningEur, kind: 'start' }];

  for (const d of drivers) {
    runningEur += d.deltaEur;
    steps.push({
      id: d.id,
      label: d.label,
      deltaEur: d.deltaEur,
      runningEur,
      kind: d.deltaEur >= 0 ? 'positive' : 'negative',
    });
  }

  steps.push({ id: 'plan', label: 'Plan EBT', deltaEur: p.ebtEur, runningEur: p.ebtEur, kind: 'end' });
  const residualEur = p.ebtEur - runningEur;

  return {
    budgetEbtEur: b.ebtEur,
    planEbtEur: p.ebtEur,
    gapToBudgetEur: p.ebtEur - b.ebtEur,
    residualEur: Math.abs(residualEur) < 1e-9 ? 0 : residualEur,
    steps,
  };
}

function stanceFromScore(score) {
  if (score >= 72) return 'approve';
  if (score >= 52) return 'caution';
  return 'block';
}

function projectFallbackPackage(patch, planMetrics, constraints) {
  const baseEbt = cleanMoney(planMetrics?.ebtEur ?? 500_000);
  const baseHub = Number(constraints?.peakHubUtilPct ?? 92);
  const baseFill = Number(planMetrics?.serviceLevelPct ?? 94);
  const baseCo2 = Number(planMetrics?.co2Tonnes ?? 80);
  const airDelta = (patch.airChasePct ?? 8) - 8;
  const shiftBoost = (patch.hubShiftPct ?? 10) * 0.55;
  const pullBoost = (patch.pullForwardPct ?? 8) * 0.45;

  const projectedEbtEur = Math.round(baseEbt - airDelta * 14_000 + (patch.id === 'margin_protect' ? 58_000 : patch.id === 'balanced_consensus' ? 28_000 : -24_000));
  const projectedHubPeakPct = Number(clamp(baseHub - shiftBoost - pullBoost + (patch.opsResponseId === 'rebalance_smooth' ? -6 : 0), 62, 130).toFixed(1));
  const projectedFillPct = Number(clamp(baseFill + airDelta * 0.32 + (patch.opsResponseId === 'overtime_3pl' ? 1.8 : 0), 75, 99.8).toFixed(1));
  const projectedCo2Tonnes = Number(Math.max(12, baseCo2 + airDelta * 4.1).toFixed(1));
  const projectedScore = Number(clamp(70 + (projectedEbtEur - baseEbt) / 22_000 + (projectedFillPct - 92) * 1.4 - (projectedCo2Tonnes - 60) * 0.14 - Math.max(0, projectedHubPeakPct - 95) * 0.6, 25, 98).toFixed(1));
  return { projectedEbtEur, projectedHubPeakPct, projectedFillPct, projectedCo2Tonnes, projectedScore };
}

/**
 * Generates 4 C-Suite debate personas and 3 Pareto-ranked Pre-S&OP decision packages.
 */
export function runExecutiveDebate({
  planMetrics = {},
  constraints = {},
  consensusMeta = {},
  bridge = {},
  projectPackageFn = null,
  domainId = 'consumer_goods',
} = {}) {
  const isFashion = domainId === 'fashion_house';
  const ebtEur = cleanMoney(planMetrics.ebtEur ?? bridge.planEbtEur ?? 0);
  const gapEur = cleanMoney(bridge.gapToBudgetEur ?? 0);
  const fillPct = Number(planMetrics.serviceLevelPct ?? 93);
  const co2 = Number(planMetrics.co2Tonnes ?? 60);
  const co2PerUnit = Number(planMetrics.co2PerUnitKg ?? 0.7);
  const peakHub = Number(constraints.peakHubUtilPct ?? 88);
  const factoryUtil = Number(constraints.factoryUtilPct ?? 86);
  const churnTax = cleanMoney(constraints.frozenChurnTaxEur ?? 0);
  const slaPen = cleanMoney(planMetrics.slaChargebackEur ?? 0);
  const biasPct = Number(consensusMeta.biasWarningPct ?? 0);
  const trust = Number(consensusMeta.projectedTrust ?? consensusMeta.nextTrust ?? 70);
  const logProf = getDomainLogisticsProfile(domainId);
  const greenCap = logProf.carbonCorridorCapTonnes;
  const greenWarn = logProf.carbonCorridorWarnTonnes;
  const intScale = greenCap / 82;

  const rawFcf = planMetrics.freeCashFlowEur;
  const hasFcf = rawFcf !== null && rawFcf !== undefined && rawFcf !== '' && Number.isFinite(Number(rawFcf));
  const fcfEur = hasFcf ? cleanMoney(rawFcf) : null;
  const rawWcD = planMetrics.wcDeltaEur;
  const wcDeltaEur = rawWcD !== null && rawWcD !== undefined && rawWcD !== '' && Number.isFinite(Number(rawWcD)) ? cleanMoney(rawWcD) : 0;
  const wcDragPenalty = (hasFcf && fcfEur < 0 ? 18 + Math.min(24, Math.abs(fcfEur) / 20_000) : 0)
    + (wcDeltaEur > 220_000 ? Math.min(18, (wcDeltaEur - 220_000) / 25_000) : 0);
  const cfoScore = Math.round(clamp(74 + gapEur / 12_000 - churnTax / 14_000 - Math.max(0, biasPct - 4) * 2.2 - wcDragPenalty, 22, 98));
  let cfoStance = stanceFromScore(cfoScore);
  if (hasFcf && fcfEur < -180_000) cfoStance = 'block';
  else if ((hasFcf && fcfEur < 0) || wcDeltaEur > 220_000) {
    if (cfoStance === 'approve') cfoStance = 'caution';
  }
  const cfoHeadline = (hasFcf && fcfEur < 0)
    ? (ebtEur > 0 ? 'Cash Burn Despite Profit' : 'Negative Free Cash Flow')
    : wcDeltaEur > 220_000
      ? 'Working-Capital Build Alert'
      : gapEur >= 0 ? 'Budget EBT Protected' : 'Margin Gap Under Pressure';
  const cfoConcern = (hasFcf && fcfEur < 0)
    ? `FCF is -€${Math.round(Math.abs(fcfEur) / 1000).toLocaleString('en-US')}k (ΔWC ${wcDeltaEur >= 0 ? '+' : '-'}€${Math.round(Math.abs(wcDeltaEur) / 1000).toLocaleString('en-US')}k) with EBT ${ebtEur >= 0 ? '+' : '-'}€${Math.round(Math.abs(ebtEur) / 1000).toLocaleString('en-US')}k; trim inventory or DSO.`
    : wcDeltaEur > 220_000
      ? `ΔWC surged +€${Math.round(wcDeltaEur / 1000).toLocaleString('en-US')}k${hasFcf ? ` (FCF €${Math.round(fcfEur / 1000).toLocaleString('en-US')}k)` : ''}; check pipeline build and DSO terms.`
      : gapEur < 0
        ? `Plan trails budget by €${Math.round(Math.abs(gapEur) / 1000).toLocaleString('en-US')}k; late-churn tax is €${Math.round(churnTax / 1000).toLocaleString('en-US')}k.`
        : `Zero-plug bridge verifies +€${Math.round(gapEur / 1000).toLocaleString('en-US')}k ahead of budget with €${Math.round(churnTax / 1000).toLocaleString('en-US')}k churn.`;
  const cscoScore = Math.round(clamp(92 - Math.max(0, peakHub - 88) * 2.4 - Math.max(0, factoryUtil - 92) * 1.8 - churnTax / 18_000, 18, 98));
  const ccoScore = Math.round(clamp(68 + (fillPct - 90) * 3.1 + (trust - 65) * 0.55 - slaPen / 8_000 - (constraints.selectedOpsResponseId === 'ration_defer' ? 14 : 0), 20, 98));
  const csoScore = co2 >= greenCap
    ? Math.round(clamp(50 - (co2 - greenCap) * 0.75 - Math.max(0, co2PerUnit - 1.1 * intScale) * 8, 18, 51))
    : co2 > greenWarn
      ? Math.round(clamp(70 - ((co2 - greenWarn) / (greenCap - greenWarn)) * 17 - Math.max(0, co2PerUnit - 1.0 * intScale) * 2, 52, 71))
      : Math.round(clamp(96 - (co2 / greenWarn) * 18 - Math.max(0, co2PerUnit - 0.60 * intScale) * 4, 72, 98));
  const csoStance = stanceFromScore(csoScore);

  const personas = [
    {
      role: 'CFO',
      title: 'Chief Financial Officer',
      iconKey: 'scale',
      stance: cfoStance,
      score: cfoScore,
      headline: cfoHeadline,
      concern: cfoConcern,
    },
    {
      role: 'CSCO',
      title: 'VP Supply Chain & Ops',
      iconKey: 'network',
      stance: stanceFromScore(cscoScore),
      score: cscoScore,
      headline: peakHub >= 100 ? 'Hub Capacity Breached' : peakHub >= 90 ? 'Peak Network Tight' : 'Flow Balanced',
      concern: peakHub >= 100
        ? `Peak DC at ${peakHub.toFixed(0)}% (factory ${factoryUtil.toFixed(0)}%); shift hubs or approve 3PL overflow.`
        : `DC utilization at ${peakHub.toFixed(0)}% with ${Math.round(constraints.overflowUnits || 0)} overflow units.`,
    },
    {
      role: 'CCO',
      title: isFashion ? 'VP Brand & Wholesale' : 'VP Commercial & Sales',
      iconKey: 'users',
      stance: stanceFromScore(ccoScore),
      score: ccoScore,
      headline: fillPct >= 95 ? (isFashion ? 'Wholesale SLAs Defended' : 'Retail SLAs Defended') : (isFashion ? 'Drop Availability Risk' : 'Shelf Availability Risk'),
      concern: fillPct < 94
        ? `Fill rate at ${fillPct.toFixed(1)}% risks wholesale chargebacks; trust stands at ${Math.round(trust)}/100.`
        : `Fill rate holds at ${fillPct.toFixed(1)}% while Commercial Trust tracks ${Math.round(trust)}/100.`,
    },
    {
      role: 'CSO',
      title: 'Head of Sustainability',
      iconKey: 'leaf',
      stance: csoStance,
      score: csoScore,
      headline: csoStance === 'approve' ? 'Low-Carbon Ocean Mix' : csoStance === 'caution' ? 'Elevated Freight CO₂e' : 'Air Emissions Spike',
      concern: csoStance === 'block'
        ? `${co2.toFixed(1)} tCO₂e (${co2PerUnit.toFixed(2)} kg/u) exceeds ${greenCap} t green corridor budget — cut air chase.`
        : csoStance === 'caution'
          ? `${co2.toFixed(1)} tCO₂e (${co2PerUnit.toFixed(2)} kg/u) tightens ${greenCap} t green corridor budget — trim air chase.`
          : `Freight intensity holds at ${co2PerUnit.toFixed(2)} kg CO₂e/u (${co2.toFixed(1)} tCO₂e within ${greenCap} t corridor).`,
    },
  ];

  const defs = isFashion
    ? [
      {
        id: 'margin_protect',
        name: 'All-In Margin Protector',
        tagline: 'Prune 24% long-tail SKUs, pre-offload 25% wholesale, clear 20% non-movers & cut express air.',
        badge: 'Profit & CO₂ Lead',
        decisionPatch: {
          salesWeightPct: 25, familyWeights: {}, autoDebias: true, opsResponseId: 'rebalance_smooth',
          airChasePct: 3, hubShiftPct: 12, pullForwardPct: 16, markdownAction: 'hold',
          tailCutPct: 24, tailExitPace: 'runout_3m', proactiveOffloadPct: 25, skuClearancePct: 20, customerPolicy: 'pocket_margin_lp',
        },
      },
      {
        id: 'balanced_consensus',
        name: 'Balanced House Consensus',
        tagline: 'Prune 20% tail SKUs (2-mo exit), pre-offload 15% wholesale, clear 10% non-movers & balance Automated Hub.',
        badge: 'Pareto Recommended',
        decisionPatch: {
          salesWeightPct: 45,
          familyWeights: {},
          autoDebias: true,
          opsResponseId: (constraints.rawPeakHubUtilPct ?? peakHub) >= 96 ? 'rebalance_smooth' : 'overtime_3pl',
          airChasePct: 7,
          hubShiftPct: 10,
          pullForwardPct: 12,
          markdownAction: 'hold',
          tailCutPct: 20,
          tailExitPace: 'phased_2m',
          proactiveOffloadPct: 15,
          skuClearancePct: 10,
          customerPolicy: 'pocket_margin_lp',
        },
      },
      {
        id: 'service_shield',
        name: 'Wholesale SLA Shield',
        tagline: 'Defend tier-1 drop SLAs with flex shifts, 14% SKU prune (2-mo exit) & proactive express air cover.',
        badge: 'Max SLA',
        decisionPatch: {
          salesWeightPct: 62, familyWeights: {}, autoDebias: true, opsResponseId: 'overtime_3pl',
          airChasePct: 14, hubShiftPct: 8, pullForwardPct: 12, markdownAction: 'targeted',
          tailCutPct: 14, tailExitPace: 'phased_2m', proactiveOffloadPct: 0, skuClearancePct: 0, customerPolicy: 'sla_shield',
        },
      },
    ]
    : [
      {
        id: 'margin_protect',
        name: 'Margin Protector',
        tagline: 'Prune 16% tail SKUs (3-mo run-out), de-bias aggressively, route Pocket-Margin LP & minimize air.',
        badge: 'Profit & CO₂ Lead',
        decisionPatch: {
          salesWeightPct: 25, familyWeights: {}, autoDebias: true, opsResponseId: 'rebalance_smooth',
          airChasePct: 3, hubShiftPct: 20, pullForwardPct: 16, markdownAction: 'hold',
          tailCutPct: 16, tailExitPace: 'runout_3m', customerPolicy: 'pocket_margin_lp',
        },
      },
      {
        id: 'balanced_consensus',
        name: 'Balanced Consensus',
        tagline: 'Prune 12% tail SKUs (2-mo exit), audit commercial signals, balance DC headroom & LP allocation.',
        badge: 'Pareto Recommended',
        decisionPatch: {
          salesWeightPct: 45,
          familyWeights: {},
          autoDebias: true,
          opsResponseId: (constraints.rawPeakHubUtilPct ?? peakHub) >= 96 ? 'rebalance_smooth' : 'overtime_3pl',
          airChasePct: 7,
          hubShiftPct: 14,
          pullForwardPct: 12,
          markdownAction: 'hold',
          tailCutPct: 12,
          tailExitPace: 'phased_2m',
          customerPolicy: 'pocket_margin_lp',
        },
      },
      {
        id: 'service_shield',
        name: 'Service Shield',
        tagline: 'Defend 100% Key Account SLAs with overtime/3PL, light SKU prune (2-mo exit) & proactive air cover.',
        badge: 'Max SLA',
        decisionPatch: {
          salesWeightPct: 62, familyWeights: {}, autoDebias: true, opsResponseId: 'overtime_3pl',
          airChasePct: 14, hubShiftPct: 12, pullForwardPct: 12, markdownAction: 'targeted',
          tailCutPct: 8, tailExitPace: 'phased_2m', customerPolicy: 'sla_shield',
        },
      },
    ];

  const packages = defs.map((def) => {
    const proj = typeof projectPackageFn === 'function'
      ? projectPackageFn(def.decisionPatch)
      : projectFallbackPackage({ ...def.decisionPatch, id: def.id }, planMetrics, constraints);
    return {
      id: def.id,
      name: def.name,
      tagline: def.tagline,
      badge: def.badge,
      decisionPatch: def.decisionPatch,
      projectedEbtEur: cleanMoney(proj.projectedEbtEur),
      projectedHubPeakPct: Number(proj.projectedHubPeakPct),
      projectedFillPct: Number(proj.projectedFillPct),
      projectedCo2Tonnes: Number(proj.projectedCo2Tonnes),
      projectedScore: Number(proj.projectedScore),
    };
  });

  const ranked = [...packages].sort((a, b) => b.projectedScore - a.projectedScore);
  const recommendedPackageId = ranked[0]?.id || 'balanced_consensus';

  packages.forEach((pkg) => {
    if (pkg.id === recommendedPackageId) pkg.badge = 'Recommended';
    else if (pkg.id === 'margin_protect') pkg.badge = 'Profit & CO₂';
    else if (pkg.id === 'service_shield') pkg.badge = 'SLA First';
    else pkg.badge = 'Balanced';
  });

  return { personas, packages, recommendedPackageId, baseEbtEur: ebtEur };
}
