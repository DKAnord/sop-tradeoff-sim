/**
 * ChainCraft — Shock Deck, Game Scenarios & Sandbox Presets
 * Curated supply chain disruptions with 2-3 tactical response options each.
 */

import { FASHION_SCENARIOS, FASHION_SHOCK_DECK, isFashionScenario } from './domain-packs.mjs';

export const SHOCK_DECK = Object.freeze({
  red_sea_reroute: {
    id: 'red_sea_reroute',
    title: 'Red Sea Rerouting',
    badge: '+16d Lead Time',
    severity: 'risk',
    leadTimeDelta: 16,
    demandMult: 1.0,
    carbonPriceEur: null,
    factoryCapMult: 0.96,
    hubCapMult: 0.94,
    promoBoost: 0,
    summary: 'Maritime security advisories divert Asia–Europe vessels around the Cape of Good Hope, adding 16 transit days and 6,500 km per voyage.',
    options: [
      {
        id: 'absorb_cape',
        label: 'Reroute & Absorb',
        detail: 'Accept +16d ocean transit and +6,500 km. Zero upfront fee, higher pipeline capital.',
        effects: { leadTimeDelta: 16, oceanDistanceDelta: 6500, cashDeltaEur: 0, airRateDelta: 0, factoryCapMult: 0.96, hubCapMult: 0.94 },
      },
      {
        id: 'spot_feeder',
        label: 'Charter Regional Feeder',
        detail: 'Pay €160k slot reservation to trim delay to +9d and protect Q2–Q3 arrivals.',
        effects: { leadTimeDelta: 9, oceanDistanceDelta: 4200, cashDeltaEur: -160_000, airRateDelta: 0, factoryCapMult: 0.98, hubCapMult: 0.98 },
      },
      {
        id: 'air_bridge',
        label: 'Trigger Air Bridge',
        detail: 'Inject 12,000 expedited air units immediately at -15% contract rate, +14d ocean.',
        effects: { leadTimeDelta: 14, oceanDistanceDelta: 6500, instantAirUnits: 12_000, airRateDelta: -0.60, factoryCapMult: 0.97, hubCapMult: 0.95 },
      },
    ],
  },
  viral_sku_spike: {
    id: 'viral_sku_spike',
    title: 'Viral SKU Demand Spike',
    badge: '+35% Demand',
    severity: 'warn',
    leadTimeDelta: 0,
    demandMult: 1.35,
    carbonPriceEur: null,
    factoryCapMult: 0.95,
    hubCapMult: 0.96,
    promoBoost: 0.22,
    summary: 'A flagship seasonal product breaks out across wholesale and retail channels, driving demand 35% above baseline for this month.',
    options: [
      {
        id: 'protect_fill',
        label: 'Air-Chase Replenishment',
        detail: 'Immediately fly in 15,000 units to protect retail SLAs (+137 tCO₂e air impact; 103 t with SAF).',
        effects: { demandMult: 1.35, instantAirUnits: 15_000, airRateDelta: 0, promoBoost: 0.22, hubCapMult: 0.96 },
      },
      {
        id: 'cap_allocation',
        label: 'Allocate & Protect Margin',
        detail: 'Keep full price and accept moderate spillover; demand tapers to +20% effective.',
        effects: { demandMult: 1.20, cashDeltaEur: 0, promoBoost: 0.14, hubCapMult: 1.0 },
      },
      {
        id: 'dynamic_price',
        label: 'Lift Price +6%',
        detail: 'Temper peak demand to +24% and expand unit selling price by €2.40 this month.',
        effects: { demandMult: 1.24, priceBonusEur: 2.40, promoBoost: 0.16, hubCapMult: 0.98 },
      },
    ],
  },
  port_congestion: {
    id: 'port_congestion',
    title: 'North Sea Port Congestion',
    badge: '+8d & Hub Cap -16%',
    severity: 'warn',
    leadTimeDelta: 8,
    demandMult: 1.0,
    carbonPriceEur: null,
    factoryCapMult: 1.0,
    hubCapMult: 0.84,
    promoBoost: 0,
    summary: 'Terminal backlog and drayage bottlenecks add 8 transit days, lift storage costs 45%, and tighten hub throughput by 16%.',
    options: [
      {
        id: 'wait_queue',
        label: 'Hold Berth Queue',
        detail: 'Accept +8d transit, 0.84× hub capacity, and 1.45× warehouse holding costs.',
        effects: { leadTimeDelta: 8, warehouseFactorSet: 1.45, hubCapMult: 0.84 },
      },
      {
        id: 'divert_alt_port',
        label: 'Divert via Secondary Port',
        detail: 'Spend €110k drayage to keep lead time at +3d, hub cap 0.96×, and holding 1.15×.',
        effects: { leadTimeDelta: 3, warehouseFactorSet: 1.15, hubCapMult: 0.96, cashDeltaEur: -110_000 },
      },
    ],
  },
  eu_carbon_tariff: {
    id: 'eu_carbon_tariff',
    title: 'Carbon Border Tariff Surge',
    badge: '€130 / tCO₂e',
    severity: 'warn',
    leadTimeDelta: 0,
    demandMult: 1.0,
    carbonPriceEur: 130,
    factoryCapMult: 1.0,
    hubCapMult: 1.0,
    promoBoost: 0,
    summary: 'Tighter maritime and aviation allowances push the effective carbon price from €105 to €130 per tonne CO₂e.',
    options: [
      {
        id: 'pay_ets',
        label: 'Pay Spot Allowances',
        detail: 'Absorb €130/tCO₂e immediately on all ocean and air freight shipments.',
        effects: { carbonPriceSet: 130, carbonPriceEur: 130 },
      },
      {
        id: 'saf_book',
        label: 'Contract SAF & Bio-Bunker',
        detail: 'Pre-buy €95k green certificates to lower air emission factor by 25% at €115/t.',
        effects: { carbonPriceSet: 115, carbonPriceEur: 115, airDistanceScale: 0.75, cashDeltaEur: -95_000 },
      },
    ],
  },
  supplier_moq_squeeze: {
    id: 'supplier_moq_squeeze',
    title: 'Supplier Capacity & MOQ Squeeze',
    badge: 'Cap -14% / MOQ',
    severity: 'risk',
    leadTimeDelta: 2,
    demandMult: 1.0,
    carbonPriceEur: null,
    factoryCapMult: 0.86,
    hubCapMult: 1.0,
    promoBoost: 0,
    summary: 'Tier-1 factories trim flexible capacity by 14% and raise minimum ocean commitments to 110% of baseline unless tooling is co-funded.',
    options: [
      {
        id: 'accept_moq',
        label: 'Accept 110% Ocean Floor',
        detail: 'Lock at least 110% ocean order; avoids upfront fee but raises stock & hub risk.',
        effects: { minOceanOrderPct: 110, factoryCapMult: 0.86, leadTimeDelta: 2 },
      },
      {
        id: 'flexible_tooling',
        label: 'Fund Flexible Line',
        detail: 'Pay €125k one-time fee to preserve 0.98× capacity and 60% ordering freedom.',
        effects: { cashDeltaEur: -125_000, minOceanOrderPct: 60, factoryCapMult: 0.98 },
      },
    ],
  },
  q4_forecast_miss: {
    id: 'q4_forecast_miss',
    title: 'Q4 Forecast Miss',
    badge: '-22% Demand',
    severity: 'risk',
    leadTimeDelta: 0,
    demandMult: 0.78,
    carbonPriceEur: null,
    factoryCapMult: 1.0,
    hubCapMult: 0.94,
    promoBoost: -0.10,
    summary: 'Unseasonably warm weather and weaker consumer sentiment pull realized Q4 demand 22% below plan.',
    options: [
      {
        id: 'hold_nerve',
        label: 'Hold Full Price',
        detail: 'Protect brand equity on sold units; risk heavier year-end liquidation overhang.',
        effects: { demandMult: 0.78, promoBoost: -0.10 },
      },
      {
        id: 'flash_promo',
        label: 'Targeted Retail Promo',
        detail: 'Spend €80k marketing push to lift demand back to 90% of baseline forecast.',
        effects: { demandMult: 0.90, cashDeltaEur: -80_000, promoBoost: 0.08 },
      },
      {
        id: 'cancel_tail',
        label: 'Defer Supplier Tail',
        detail: 'Pay €70k reschedule fee to remove 14,000 units from the next ocean arrival.',
        effects: { demandMult: 0.78, cashDeltaEur: -70_000, trimPipelineUnits: 14_000, promoBoost: -0.10 },
      },
    ],
  },
});

export const SCENARIOS = Object.freeze([
  {
    id: 'balanced_year',
    shortId: 'balanced',
    name: 'Balanced Year',
    subtitle: 'Classic seasonality with a mid-year demand breakout and port hiccup.',
    difficulty: 'Standard',
    defaultSeed: 2026,
    baseLeadTimeDays: 34,
    baseVolatility: 18,
    baseCarbonPriceEur: 85,
    shocksByMonth: {
      4: 'viral_sku_spike',
      8: 'port_congestion',
    },
  },
  {
    id: 'red_sea_crisis',
    shortId: 'red_sea',
    name: 'Red Sea Reroute Crisis',
    subtitle: 'Extended Cape voyages, port congestion, and late-year demand swing.',
    difficulty: 'Hard',
    defaultSeed: 4041,
    baseLeadTimeDays: 36,
    baseVolatility: 22,
    baseCarbonPriceEur: 85,
    shocksByMonth: {
      2: 'red_sea_reroute',
      6: 'port_congestion',
      10: 'q4_forecast_miss',
    },
  },
  {
    id: 'boom_bust_peak',
    shortId: 'boom_bust',
    name: 'Boom & Bust Peak',
    subtitle: 'Viral demand shock meets strict MOQs before a sharp Q4 miss.',
    difficulty: 'Hard',
    defaultSeed: 7712,
    baseLeadTimeDays: 34,
    baseVolatility: 28,
    baseCarbonPriceEur: 85,
    shocksByMonth: {
      3: 'viral_sku_spike',
      6: 'supplier_moq_squeeze',
      9: 'q4_forecast_miss',
    },
  },
  {
    id: 'eu_carbon_crunch',
    shortId: 'carbon_crunch',
    name: 'Carbon Crunch',
    subtitle: 'Surging carbon tariffs punish air-freight chasing across volatile peaks.',
    difficulty: 'Expert',
    defaultSeed: 9015,
    baseLeadTimeDays: 38,
    baseVolatility: 22,
    baseCarbonPriceEur: 105,
    shocksByMonth: {
      2: 'eu_carbon_tariff',
      5: 'viral_sku_spike',
      8: 'red_sea_reroute',
    },
  },
]);

const SCENARIO_ALIASES = Object.freeze({
  balanced: 'balanced_year',
  red_sea: 'red_sea_crisis',
  boom_bust: 'boom_bust_peak',
  carbon_crunch: 'eu_carbon_crunch',
});

export const ALL_SCENARIOS = Object.freeze([...SCENARIOS, ...FASHION_SCENARIOS]);

export function getScenariosForDomain(domainId) {
  return domainId === 'fashion_house' || isFashionScenario(domainId)
    ? FASHION_SCENARIOS
    : SCENARIOS;
}

export function getScenario(id) {
  const resolved = SCENARIO_ALIASES[id] || id;
  return ALL_SCENARIOS.find((s) => s.id === resolved || s.shortId === id) || SCENARIOS[0];
}

export function getShockForMonth(scenario, monthIndex) {
  const resolved = scenario?.resolvedShocksByMonth?.[monthIndex];
  if (resolved) return resolved;
  const shockId = scenario?.shocksByMonth?.[monthIndex];
  return shockId ? SHOCK_DECK[shockId] || FASHION_SHOCK_DECK[shockId] || null : null;
}

export {
  BENCHMARK_REGIME,
  MARKET_REGIMES,
  buildScenarioRunSchedule,
  rollFreshRunSeed,
  scaleShockInstance,
} from './probabilistic-run.mjs';

/** Sandbox preset configurations */
export const SANDBOX_PRESETS = Object.freeze([
  {
    id: 'suez_normal',
    label: 'Normal Canal',
    description: '32d ocean transit, 18% volatility, €85/t CO₂e.',
    levers: { airChasePct: 6, safetyWeeks: 3.0, leadTimeDays: 32, markdownWeek: 7, demandVolatility: 18, salesBiasPct: 0, autoDebias: false },
    options: { carbonPriceEur: 85 },
  },
  {
    id: 'cape_reroute',
    label: 'Cape Reroute',
    description: '50d ocean transit (+6,500 km), elevated pipeline lockup.',
    levers: { airChasePct: 16, safetyWeeks: 4.5, leadTimeDays: 50, markdownWeek: 6, demandVolatility: 22, salesBiasPct: 6, autoDebias: false },
    options: { carbonPriceEur: 85, oceanDistanceKm: 25_000 },
  },
  {
    id: 'carbon_shock',
    label: 'Carbon Tax Shock',
    description: '€130/tCO₂e tariff penalizes emergency air freight.',
    levers: { airChasePct: 24, safetyWeeks: 3.5, leadTimeDays: 36, markdownWeek: 7, demandVolatility: 20, salesBiasPct: 8, autoDebias: false },
    options: { carbonPriceEur: 130 },
  },
  {
    id: 'high_volatility',
    label: 'High Volatility',
    description: '36% MAPE forecast error with +14% Sales optimism bias.',
    levers: { airChasePct: 18, safetyWeeks: 5.0, leadTimeDays: 40, markdownWeek: 5, demandVolatility: 36, salesBiasPct: 14, autoDebias: false },
    options: { carbonPriceEur: 85 },
  },
]);
