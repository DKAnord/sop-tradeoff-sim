/**
 * ChainCraft — Inventory Science & Demand-Regime Economics (zero dependencies)
 * Implements Vandeput (2020; 2021; 2023) demand-regime carry physics, economic
 * service-level targets (α* & Newsvendor CR*), Policy Maturity (L1/L2/L3),
 * and the fast 21-point VN2 policy replay sweep.
 */

import { getDomainWeightedCogs } from './domain-packs.mjs';

export const DEMAND_REGIME_IDS = Object.freeze(['lost_sales', 'backorder', 'hybrid']);

export const DEMAND_REGIME_CATALOG = Object.freeze({
  lost_sales: Object.freeze({
    id: 'lost_sales',
    shortLabel: 'Lost Sales',
    label: 'B2C Lost Sales',
    backlogCarryShare: 0,
    description: '0% backlog carry — unmet demand vanishes immediately (retail/D2C stockout loss, Vandeput 2020).',
  }),
  backorder: Object.freeze({
    id: 'backorder',
    shortLabel: 'Backorder',
    label: 'B2B Backorder',
    backlogCarryShare: 1.0,
    description: '100% backlog carry — unmet orders persist and force a 1:1 next-period order jump pass-through (Vandeput 2020).',
  }),
  hybrid: Object.freeze({
    id: 'hybrid',
    shortLabel: 'Hybrid',
    label: 'Hybrid 50/50',
    backlogCarryShare: 0.5,
    description: '50% B2B backlog / 50% B2C lost sales — blended omnichannel demand obligation carry.',
  }),
});

export const POLICY_MATURITY_IDS = Object.freeze(['default', 'l1_static', 'l2_error', 'l3_dynamic']);

export const POLICY_MATURITY_CATALOG = Object.freeze({
  default: Object.freeze({
    id: 'default',
    shortLabel: 'Standard',
    label: 'Standard Baseline',
    description: 'Baseline S&OP ordering policy with standard lookahead buffer.',
  }),
  l1_static: Object.freeze({
    id: 'l1_static',
    shortLabel: 'L1 Static',
    label: 'L1: Static z·σ·√L',
    description: 'Static safety stock formula ignoring review period R, forecast bias, and seasonal slope (Vandeput 2020).',
  }),
  l2_error: Object.freeze({
    id: 'l2_error',
    shortLabel: 'L2 Error',
    label: 'L2: Risk-Horizon k·RMSE (L+R)',
    description: 'Forecast-error buffer scaled by RMSE over the full risk horizon L+R (Vandeput 2020; 2021).',
  }),
  l3_dynamic: Object.freeze({
    id: 'l3_dynamic',
    shortLabel: 'L3 Dynamic',
    label: 'L3: Dynamic Forecast-Coverage',
    description: 'Forward month-by-month projected coverage across L+R that pre-builds peaks and drains before liquidation (Vandeput 2020; 2023).',
  }),
});

export const VN2_COVER_WEEKS = Object.freeze([1, 2, 3, 4, 5, 6, 7]);
export const VN2_MATURITIES = Object.freeze(['l1_static', 'l2_error', 'l3_dynamic']);

function clamp(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function round(val, decimals = 0) {
  const p = 10 ** decimals;
  return Math.round((Number(val) || 0) * p) / p;
}

/** Return backlog carry share (0, 0.5, or 1.0) for a given demand regime. */
export function getRegimeCarryShare(demandRegime = 'lost_sales') {
  return DEMAND_REGIME_CATALOG[demandRegime]?.backlogCarryShare ?? 0;
}

/**
 * Compute optimal economic service targets under Backorder (α*) and Lost Sales
 * (Newsvendor Critical Ratio CR*) following Vandeput (2020).
 */
export function computeEconomicServiceTarget({
  demandRegime = 'lost_sales',
  leadTimeDays = 34,
  reviewMonths = 1,
  unitAspEur = 41,
  unitCogsEur = getDomainWeightedCogs('consumer_goods'),
  annualWacc = 0.085,
  holdingFeePerUnitMo = 0.22,
  stockoutPenaltyEur = 6.5,
  backorderCostPerUnitMo = 3.2,
  markdownSalvageRatio = 0.55,
} = {}) {
  const lt = clamp(leadTimeDays, 1, 180);
  const rv = clamp(reviewMonths, 0.25, 6);
  const asp = Math.max(1, Number(unitAspEur) || 41);
  const cogs = Math.max(0.5, Number(unitCogsEur) || getDomainWeightedCogs('consumer_goods'));
  const wacc = clamp(annualWacc, 0, 0.8);
  const fee = Math.max(0, Number(holdingFeePerUnitMo) || 0);
  const pen = Math.max(0, Number(stockoutPenaltyEur) || 0);
  const boCost = Math.max(0.5, Number(backorderCostPerUnitMo) || 3.2);
  const salvage = clamp(markdownSalvageRatio, 0, 1);

  const riskHorizonMonths = Math.max(1, lt / 30 + rv);
  const holdingPerPeriodEur = cogs * (wacc / 12) + fee;
  const alphaStar = clamp(1 - (holdingPerPeriodEur * rv) / boCost, 0.55, 0.995);
  const underageEur = (asp - cogs) + pen;
  const overageEur = holdingPerPeriodEur * riskHorizonMonths + cogs * (1 - salvage);
  const criticalRatio = clamp(underageEur / Math.max(1e-6, underageEur + overageEur), 0.50, 0.99);

  const alphaBackorderPct = round(alphaStar * 100, 1);
  const newsvendorCriticalRatioPct = round(criticalRatio * 100, 1);
  const regime = DEMAND_REGIME_IDS.includes(demandRegime) ? demandRegime : 'lost_sales';

  const recommendedTargetPct = regime === 'backorder'
    ? alphaBackorderPct
    : regime === 'hybrid'
      ? round(((alphaStar + criticalRatio) / 2) * 100, 1)
      : newsvendorCriticalRatioPct;

  const formulaLabel = regime === 'backorder'
    ? 'α* = 1 − (h·R)/b'
    : regime === 'hybrid'
      ? '½(α* + CR*)'
      : 'CR* = Cᵤ/(Cᵤ+Cₒ)';

  const sixDrivers = [
    {
      id: 'holding',
      label: 'Holding Cost (h)',
      valueLabel: `€${holdingPerPeriodEur.toFixed(2)}/u/mo`,
      effect: 'Lower target',
      detail: `WACC ${(wacc * 100).toFixed(0)}%/yr + €${fee.toFixed(2)} warehouse fee`,
    },
    {
      id: 'risk_horizon',
      label: 'Risk Horizon (L+R)',
      valueLabel: `${round(riskHorizonMonths, 2).toFixed(2)} mo`,
      effect: 'Lower CR*',
      detail: `${Math.round(lt)}d transit + ${rv} mo review window`,
    },
    {
      id: 'margin_loss',
      label: 'Gross Margin + SLA (Cᵤ)',
      valueLabel: `€${underageEur.toFixed(2)}/u`,
      effect: 'Higher target',
      detail: `€${(asp - cogs).toFixed(2)} margin + €${pen.toFixed(2)} stockout penalty`,
    },
    {
      id: 'obsolescence',
      label: 'Markdown Overage (Cₒ)',
      valueLabel: `€${overageEur.toFixed(2)}/u`,
      effect: 'Lower CR*',
      detail: `${Math.round((1 - salvage) * 100)}% write-off exposure + L+R holding`,
    },
    {
      id: 'backorder_fee',
      label: 'Backorder Fee (b)',
      valueLabel: `€${boCost.toFixed(2)}/u/mo`,
      effect: 'Higher α*',
      detail: 'Monthly penalty per unfilled carried B2B unit',
    },
    {
      id: 'regime',
      label: 'Demand Regime',
      valueLabel: DEMAND_REGIME_CATALOG[regime].shortLabel,
      effect: `${Math.round(getRegimeCarryShare(regime) * 100)}% carry`,
      detail: formulaLabel,
    },
  ];

  return {
    alphaBackorderPct,
    newsvendorCriticalRatioPct,
    recommendedTargetPct,
    formulaLabel,
    holdingPerPeriodEur: round(holdingPerPeriodEur, 2),
    underageEur: round(underageEur, 2),
    overageEur: round(overageEur, 2),
    riskHorizonMonths: round(riskHorizonMonths, 2),
    sixDrivers,
  };
}

/**
 * Pedagogical Ch. 6 order-jump demo (Vandeput 2020) contrasting Lost Sales,
 * Backorder, and Hybrid replenishment orders after an unbuffered spike.
 */
export function computeRegimeOrderJumpDemo({
  baseDemand = 100,
  spikeUnits = 65,
  initialStock = 100,
  demandRegime = 'lost_sales',
} = {}) {
  const base = Math.max(0, Math.round(Number(baseDemand) || 100));
  const spike = Math.max(0, Math.round(Number(spikeUnits) || 65));
  const init = Math.max(0, Math.round(Number(initialStock) || 100));
  const lostSalesNextOrder = base;
  const backorderNextOrder = base + spike;
  const hybridNextOrder = Math.round(base + spike * 0.5);
  const orderJumpDelta = spike;
  const regime = DEMAND_REGIME_IDS.includes(demandRegime) ? demandRegime : 'lost_sales';

  const explanation = `Starting at ${init} u stock with ${base} u base demand and a +${spike} u spike: `
    + `Lost Sales writes off unmet units and reorders ${lostSalesNextOrder} u; `
    + `Backorder carries +${spike} u forward and jumps to ${backorderNextOrder} u; `
    + `Hybrid splits the obligation and orders ${hybridNextOrder} u.`;

  return {
    demandRegime: regime,
    baseDemand: base,
    spikeUnits: spike,
    initialStock: init,
    lostSalesNextOrder,
    backorderNextOrder,
    hybridNextOrder,
    orderJumpDelta,
    explanation,
  };
}

/**
 * Run a fast 21-point VN2 policy maturity replay sweeping L1/L2/L3 across
 * safety cover weeks 1..7 to quantify dynamic forecast-coverage cost savings.
 */
export function runVn2PolicyReplay({ levers = {}, options = {}, simulateFn } = {}) {
  if (typeof simulateFn !== 'function') {
    throw new TypeError('runVn2PolicyReplay requires a simulateFn function');
  }
  const series = {};
  const bestByMaturity = {};

  for (const maturity of VN2_MATURITIES) {
    const pts = [];
    for (const safetyWeeks of VN2_COVER_WEEKS) {
      const sim = simulateFn(
        { ...levers, policyMaturity: maturity, safetyWeeks },
        { ...options, includeMonthly: false },
      );
      const holdingEur = Math.round(sim.kpis.holdingEur || 0);
      const shortageEur = Math.round(sim.kpis.stockoutPenaltyEur || 0);
      const liquidationEur = Math.round(sim.kpis.liquidationLossEur || 0);
      const totalInvCostEur = holdingEur + shortageEur + liquidationEur;
      pts.push({
        safetyWeeks,
        totalInvCostEur,
        holdingEur,
        shortageEur,
        liquidationEur,
        ebtEur: Math.round(sim.kpis.ebtEur || 0),
        serviceLevelPct: Number(sim.kpis.serviceLevelPct || 0),
      });
    }
    series[maturity] = pts;
    bestByMaturity[maturity] = pts.reduce((best, p) => (p.totalInvCostEur < best.totalInvCostEur ? p : best), pts[0]);
  }

  const bestL1 = bestByMaturity.l1_static;
  const bestL3 = bestByMaturity.l3_dynamic;
  const l3SavingsVsL1Eur = Math.round(bestL1.totalInvCostEur - bestL3.totalInvCostEur);
  const l3EbtGainVsL1Eur = Math.round(bestL3.ebtEur - bestL1.ebtEur);
  const economicTarget = computeEconomicServiceTarget({
    demandRegime: levers.demandRegime ?? 'lost_sales',
    leadTimeDays: levers.leadTimeDays ?? 34,
  });

  return {
    coverWeeks: [...VN2_COVER_WEEKS],
    series,
    bestByMaturity,
    l3SavingsVsL1Eur,
    l3EbtGainVsL1Eur,
    economicTarget,
  };
}
