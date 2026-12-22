/**
 * ChainCraft — Advanced Sandbox Modifiers (Portfolio, Tier-2 Material & Customer CTS)
 * Pure zero-dependency ESM module extending the 12-month Sandbox & OR Pareto sweep
 * while keeping default baseline levers 100% bit-identical.
 */

import { DEMAND_REGIME_IDS, POLICY_MATURITY_IDS } from './inventory-science.mjs';

export const SANDBOX_CUSTOMER_POLICIES = Object.freeze([
  'fair_share', 'pocket_margin_lp', 'sla_shield', 'd2c_cash_first', 'custom',
]);

export const SANDBOX_CUSTOMER_POLICY_CATALOG = Object.freeze({
  fair_share: Object.freeze({ id: 'fair_share', label: 'Pro-Rata Fair Share', shortLabel: 'Fair Share' }),
  pocket_margin_lp: Object.freeze({ id: 'pocket_margin_lp', label: 'Pocket-Margin & SLA LP', shortLabel: 'Pocket-Margin LP' }),
  sla_shield: Object.freeze({ id: 'sla_shield', label: 'Wholesale SLA Shield', shortLabel: 'SLA Shield' }),
  d2c_cash_first: Object.freeze({ id: 'd2c_cash_first', label: 'D2C Cash First', shortLabel: 'D2C Cash First' }),
  custom: Object.freeze({ id: 'custom', label: 'Custom Account Priorities', shortLabel: 'Custom Mix' }),
});

export const ADVANCED_LEVER_BOUNDS = Object.freeze({
  tailCutPct: Object.freeze({ min: 0, max: 35, step: 1, default: 0 }),
  materialCapPct: Object.freeze({ min: 75, max: 115, step: 1, default: 100 }),
});

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function normalizeSandboxAdvanced(input = {}) {
  return {
    tailCutPct: clampNum(input.tailCutPct, ADVANCED_LEVER_BOUNDS.tailCutPct.min, ADVANCED_LEVER_BOUNDS.tailCutPct.max, 0),
    customerPolicy: SANDBOX_CUSTOMER_POLICIES.includes(input.customerPolicy) ? input.customerPolicy : 'fair_share',
    materialCapPct: clampNum(input.materialCapPct, ADVANCED_LEVER_BOUNDS.materialCapPct.min, ADVANCED_LEVER_BOUNDS.materialCapPct.max, 100),
    demandRegime: DEMAND_REGIME_IDS.includes(input.demandRegime) ? input.demandRegime : 'lost_sales',
    policyMaturity: POLICY_MATURITY_IDS.includes(input.policyMaturity) ? input.policyMaturity : 'default',
    censoredHistory: Boolean(input.censoredHistory),
  };
}

/**
 * Evaluate continuous, inventory-conserving Sandbox modifiers for SKU pruning,
 * Tier-2 material quota, and Customer Cost-to-Serve allocation rules.
 */
export function evaluateSandboxAdvanced(levers = {}, baseStockoutPenaltyEur = 6.50, baselineMonthlyDemand = 50_000) {
  const { tailCutPct, customerPolicy, materialCapPct } = normalizeSandboxAdvanced(levers);
  const isDefault = tailCutPct === 0 && customerPolicy === 'fair_share' && materialCapPct === 100;
  const baseMatCapAt100 = baselineMonthlyDemand * 1.40;

  if (isDefault) {
    return {
      isDefault: true, tailCutPct: 0, customerPolicy: 'fair_share', materialCapPct: 100,
      activeSkuCount: 1200, demandRetentionMult: 1.0, forecastNoiseDampMult: 1.0,
      safetyBufferMult: 1.0, hubCapMult: 1.0, monthlyComplexitySavedEur: 0, portfolioAspDeltaEur: 0,
      monthlyMaterialCapUnits: baseMatCapAt100, materialRespMult: 1.0, monthlyMaterialRetainerEur: 0,
      unitMarginDeltaEur: 0, shortageMixBonusPerUnitEur: 0,
      stockoutPenaltyEur: baseStockoutPenaltyEur, dsoWcMult: 1.0,
    };
  }

  const u = tailCutPct / 35;
  const activeSkuCount = Math.round(1200 * (1 - tailCutPct / 100));
  const grossPrunedShare = 0.155 * Math.pow(u, 1.72);
  const subRate = tailCutPct <= 18
    ? 0.68 - 0.04 * (tailCutPct / 18)
    : 0.64 - 0.32 * ((tailCutPct - 18) / 17);
  const demandRetentionMult = 1 - grossPrunedShare * (1 - subRate);
  const forecastNoiseDampMult = 1 - 0.22 * Math.pow(u, 0.85);
  const safetyBufferMult = 1 - 0.14 * Math.min(1, tailCutPct / 20);
  const hubCapMult = 1 + 0.11 * u;
  const monthlyComplexitySavedEur = tailCutPct === 0 ? 0 : Math.round(44_000 * (1 - Math.pow(1 - u, 1.65)));
  const portfolioAspDeltaEur = tailCutPct === 0
    ? 0
    : tailCutPct <= 20
      ? 0.35 * Math.sin((tailCutPct / 20) * (Math.PI / 2))
      : 0.35 - 2.15 * Math.pow((tailCutPct - 20) / 15, 1.35);

  const matRelief = 1 + 0.05 * u;
  const quotaFactor = 1.40 + (materialCapPct - 100) * 0.0256;
  const monthlyMaterialCapUnits = baselineMonthlyDemand * quotaFactor * matRelief;
  const materialRespMult = materialCapPct > 100 ? 1 + ((materialCapPct - 100) / 15) * 0.08 : 1.0;
  const monthlyMaterialRetainerEur = materialCapPct > 100
    ? Math.round(Math.pow((materialCapPct - 100) / 15, 1.3) * 9_500)
    : 0;

  let unitMarginDeltaEur = 0;
  let shortageMixBonusPerUnitEur = 0;
  let stockoutPenaltyEur = baseStockoutPenaltyEur;
  let dsoWcMult = 1.0;
  if (customerPolicy === 'pocket_margin_lp') {
    unitMarginDeltaEur = 0.42;
    shortageMixBonusPerUnitEur = 5.20;
    stockoutPenaltyEur = 2.60;
    dsoWcMult = 0.955;
  } else if (customerPolicy === 'sla_shield') {
    unitMarginDeltaEur = -0.28;
    shortageMixBonusPerUnitEur = 2.10;
    stockoutPenaltyEur = 2.20;
    dsoWcMult = 1.05;
  } else if (customerPolicy === 'd2c_cash_first') {
    unitMarginDeltaEur = 0.55;
    shortageMixBonusPerUnitEur = -1.50;
    stockoutPenaltyEur = 12.40;
    dsoWcMult = 0.88;
  } else if (customerPolicy === 'custom') {
    unitMarginDeltaEur = 0.20;
    shortageMixBonusPerUnitEur = 2.40;
    stockoutPenaltyEur = 4.50;
    dsoWcMult = 0.98;
  }

  return {
    isDefault: false, tailCutPct, customerPolicy, materialCapPct, activeSkuCount,
    demandRetentionMult, forecastNoiseDampMult, safetyBufferMult, hubCapMult,
    monthlyComplexitySavedEur, portfolioAspDeltaEur, monthlyMaterialCapUnits,
    materialRespMult, monthlyMaterialRetainerEur, unitMarginDeltaEur,
    shortageMixBonusPerUnitEur, stockoutPenaltyEur, dsoWcMult,
  };
}
