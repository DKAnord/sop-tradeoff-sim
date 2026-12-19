/**
 * ChainCraft S&OP Trade-Off Lab — Shock Deck & Game Scenarios
 * Curated supply chain disruptions with 2-3 tactical response cards each.
 */

export const SHOCK_DECK = Object.freeze({
  red_sea_reroute: {
    id: 'red_sea_reroute',
    title: 'Red Sea Rerouting',
    badge: '+16d Lead Time',
    severity: 'risk',
    summary: 'Maritime security advisories divert Asia–Europe vessels around the Cape of Good Hope, adding 16 transit days and 6,500 km per voyage.',
    options: [
      {
        id: 'absorb_cape',
        label: 'Reroute & Absorb',
        detail: 'Accept +16d ocean transit and +6,500 km. Zero upfront fee, higher pipeline capital.',
        effects: { leadTimeDelta: 16, oceanDistanceDelta: 6500, cashDeltaEur: 0, airRateDelta: 0 },
      },
      {
        id: 'spot_feeder',
        label: 'Charter Regional Feeder',
        detail: 'Pay €160k slot reservation to trim delay to +9d and protect Q2–Q3 arrivals.',
        effects: { leadTimeDelta: 9, oceanDistanceDelta: 4200, cashDeltaEur: -160_000, airRateDelta: 0 },
      },
      {
        id: 'air_bridge',
        label: 'Trigger Air Bridge',
        detail: 'Inject 12,000 expedited air units immediately at -15% contract rate, +14d ocean.',
        effects: { leadTimeDelta: 14, oceanDistanceDelta: 6500, instantAirUnits: 12_000, airRateDelta: -0.60 },
      },
    ],
  },
  viral_sku_spike: {
    id: 'viral_sku_spike',
    title: 'Viral SKU Demand Spike',
    badge: '+35% Demand',
    severity: 'warn',
    summary: 'A flagship seasonal product breaks out across Nordic and DACH retailers, driving demand 35% above baseline for this month.',
    options: [
      {
        id: 'protect_fill',
        label: 'Air-Chase Replenishment',
        detail: 'Immediately fly in 15,000 units to protect retail SLAs (+137 tCO₂e impact).',
        effects: { demandMult: 1.35, instantAirUnits: 15_000, airRateDelta: 0 },
      },
      {
        id: 'cap_allocation',
        label: 'Allocate & Protect Margin',
        detail: 'Keep full price and accept moderate spillover; demand tapers to +20% effective.',
        effects: { demandMult: 1.20, cashDeltaEur: 0 },
      },
      {
        id: 'dynamic_price',
        label: 'Lift Price +6%',
        detail: 'Temp peak demand to +24% and expand unit selling price by €2.40 this month.',
        effects: { demandMult: 1.24, priceBonusEur: 2.40 },
      },
    ],
  },
  port_congestion: {
    id: 'port_congestion',
    title: 'Rotterdam Port Congestion',
    badge: '+8d & Holding',
    severity: 'warn',
    summary: 'Feeder backlog and terminal labor actions add 8 transit days and elevate European pallet storage fees by 45%.',
    options: [
      {
        id: 'wait_queue',
        label: 'Hold Berth Queue',
        detail: 'Accept +8d transit and 1.45× warehouse holding costs while congestion clears.',
        effects: { leadTimeDelta: 8, warehouseFactorSet: 1.45 },
      },
      {
        id: 'divert_antwerp',
        label: 'Divert via Antwerp',
        detail: 'Spend €110k drayage to keep lead time delta at +3d and warehouse costs at 1.15×.',
        effects: { leadTimeDelta: 3, warehouseFactorSet: 1.15, cashDeltaEur: -110_000 },
      },
    ],
  },
  eu_carbon_tariff: {
    id: 'eu_carbon_tariff',
    title: 'EU Carbon Tariff Surge',
    badge: '€130 / tCO₂e',
    severity: 'warn',
    summary: 'Tighter maritime and aviation allowances push the effective EU ETS carbon price from €85 to €130 per tonne CO₂e.',
    options: [
      {
        id: 'pay_ets',
        label: 'Pay Spot Allowances',
        detail: 'Absorb €130/tCO₂e immediately on all ocean and air freight shipments.',
        effects: { carbonPriceSet: 130 },
      },
      {
        id: 'saf_book',
        label: 'Contract SAF & Bio-Bunker',
        detail: 'Pre-buy €95k green certificates to lower air emission factor by 25% at €115/t.',
        effects: { carbonPriceSet: 115, airDistanceScale: 0.75, cashDeltaEur: -95_000 },
      },
    ],
  },
  supplier_moq_squeeze: {
    id: 'supplier_moq_squeeze',
    title: 'Supplier MOQ Squeeze',
    badge: 'Capacity Tight',
    severity: 'risk',
    summary: 'Tier-1 factories raise minimum ocean order commitments to 110% of forecast unless you co-fund tooling flexibility.',
    options: [
      {
        id: 'accept_moq',
        label: 'Accept 110% Ocean Floor',
        detail: 'Lock at least 110% ocean order this month; avoids upfront fee but risks stock build.',
        effects: { minOceanOrderPct: 110 },
      },
      {
        id: 'flexible_tooling',
        label: 'Fund Flexible Line',
        detail: 'Pay €125k one-time fee to keep ordering freedom down to 60% of forecast.',
        effects: { cashDeltaEur: -125_000, minOceanOrderPct: 60 },
      },
    ],
  },
  q4_forecast_miss: {
    id: 'q4_forecast_miss',
    title: 'Q4 Forecast Miss',
    badge: '-22% Demand',
    severity: 'risk',
    summary: 'Unseasonably warm weather and weaker consumer sentiment pull realized Q4 demand 22% below plan.',
    options: [
      {
        id: 'hold_nerve',
        label: 'Hold Full Price',
        detail: 'Protect brand equity on sold units; risk heavier year-end liquidation overhang.',
        effects: { demandMult: 0.78 },
      },
      {
        id: 'flash_promo',
        label: 'Targeted Retail Promo',
        detail: 'Spend €80k marketing push to lift demand back to 90% of forecast.',
        effects: { demandMult: 0.90, cashDeltaEur: -80_000 },
      },
      {
        id: 'cancel_tail',
        label: 'Defer Supplier Tail',
        detail: 'Pay €70k reschedule fee to remove 14,000 units from the next ocean arrival.',
        effects: { demandMult: 0.78, cashDeltaEur: -70_000, trimPipelineUnits: 14_000 },
      },
    ],
  },
});

export const SCENARIOS = Object.freeze([
  {
    id: 'balanced_year',
    name: 'Balanced Year',
    subtitle: 'Classic European seasonality with mild summer surge & port hiccup.',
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
    name: 'Red Sea Reroute Crisis',
    subtitle: 'Extended Cape voyages, Rotterdam backlog, and late-year demand swing.',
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
    name: 'EU Carbon Crunch',
    subtitle: 'Surging ETS prices punish air-freight gambling across volatile peaks.',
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

export function getScenario(id) {
  return SCENARIOS.find((s) => s.id === id) || SCENARIOS[0];
}

export function getShockForMonth(scenario, monthIndex) {
  const shockId = scenario.shocksByMonth?.[monthIndex];
  return shockId ? SHOCK_DECK[shockId] || null : null;
}

/** Sandbox preset configurations */
export const SANDBOX_PRESETS = Object.freeze([
  {
    id: 'suez_normal',
    label: 'Suez Normal',
    description: '32d ocean transit, 18% volatility, €85/t CO₂e.',
    levers: { airChasePct: 6, safetyWeeks: 3.0, leadTimeDays: 32, markdownWeek: 7, demandVolatility: 18 },
    options: { carbonPriceEur: 85 },
  },
  {
    id: 'cape_reroute',
    label: 'Cape Reroute',
    description: '50d ocean transit (+6,500 km), elevated pipeline lockup.',
    levers: { airChasePct: 16, safetyWeeks: 4.5, leadTimeDays: 50, markdownWeek: 6, demandVolatility: 22 },
    options: { carbonPriceEur: 85, oceanDistanceKm: 25_000 },
  },
  {
    id: 'carbon_shock',
    label: 'Carbon Tax Shock',
    description: '€130/tCO₂e EU ETS tariff penalizes emergency air freight.',
    levers: { airChasePct: 24, safetyWeeks: 3.5, leadTimeDays: 36, markdownWeek: 7, demandVolatility: 20 },
    options: { carbonPriceEur: 130 },
  },
  {
    id: 'high_volatility',
    label: 'High Volatility',
    description: '36% MAPE forecast error driving bullwhip and stockout pressure.',
    levers: { airChasePct: 18, safetyWeeks: 5.0, leadTimeDays: 40, markdownWeek: 5, demandVolatility: 36 },
    options: { carbonPriceEur: 85 },
  },
]);
