/**
 * ChainCraft — Shock Deck, Scenarios, Sandbox Presets & Probabilistic Run Schedule
 * Curated supply chain disruptions, macro regimes, cooldown-spaced shock rolls,
 * and intensity-scaled shock cards with deterministic benchmark parity.
 */

import {
  FASHION_SCENARIOS, FASHION_SHOCK_DECK, defineShockDeck, isFashionScenario,
  shockOption, getDomainPack, resolveDomainId,
} from './domain-packs.mjs';
import { MONTH_NAMES } from './catalog.mjs';
import { clamp, createRng, round } from './rng.mjs';

export const SHOCK_DECK = defineShockDeck({
  red_sea_reroute: {
    title: 'Red Sea Rerouting', badge: '+16d Lead Time', severity: 'risk',
    leadTimeDelta: 16, factoryCapMult: 0.96, hubCapMult: 0.94,
    summary: 'Maritime security advisories divert Asia–Europe vessels around the Cape of Good Hope, adding 16 transit days and 6,500 km per voyage.',
    options: [
      shockOption('absorb_cape', 'Reroute & Absorb', 'Accept +16d ocean transit and +6,500 km. Zero upfront fee, higher pipeline capital.',
        { leadTimeDelta: 16, oceanDistanceDelta: 6500, cashDeltaEur: 0, airRateDelta: 0, factoryCapMult: 0.96, hubCapMult: 0.94 }),
      shockOption('spot_feeder', 'Charter Regional Feeder', 'Pay €160k slot reservation to trim delay to +9d and protect Q2–Q3 arrivals.',
        { leadTimeDelta: 9, oceanDistanceDelta: 4200, cashDeltaEur: -160_000, airRateDelta: 0, factoryCapMult: 0.98, hubCapMult: 0.98 }),
      shockOption('air_bridge', 'Trigger Air Bridge', 'Inject 12,000 expedited air units immediately at -15% contract rate, +14d ocean.',
        { leadTimeDelta: 14, oceanDistanceDelta: 6500, instantAirUnits: 12_000, airRateDelta: -0.6, factoryCapMult: 0.97, hubCapMult: 0.95 }),
    ],
  },
  viral_sku_spike: {
    title: 'Viral SKU Demand Spike', badge: '+35% Demand', severity: 'warn',
    demandMult: 1.35, factoryCapMult: 0.95, hubCapMult: 0.96, promoBoost: 0.22,
    summary: 'A flagship seasonal product breaks out across wholesale and retail channels, driving demand 35% above baseline for this month.',
    options: [
      shockOption('protect_fill', 'Air-Chase Replenishment', 'Immediately fly in 15,000 units to protect retail SLAs (+137 tCO₂e air impact; 103 t with SAF).',
        { demandMult: 1.35, instantAirUnits: 15_000, airRateDelta: 0, promoBoost: 0.22, hubCapMult: 0.96 }),
      shockOption('cap_allocation', 'Allocate & Protect Margin', 'Keep full price and accept moderate spillover; demand tapers to +20% effective.',
        { demandMult: 1.2, cashDeltaEur: 0, promoBoost: 0.14, hubCapMult: 1 }),
      shockOption('dynamic_price', 'Lift Price +6%', 'Temper peak demand to +24% and expand unit selling price by €2.40 this month.',
        { demandMult: 1.24, priceBonusEur: 2.4, promoBoost: 0.16, hubCapMult: 0.98 }),
    ],
  },
  port_congestion: {
    title: 'North Sea Port Congestion', badge: '+8d & Hub Cap -16%', severity: 'warn',
    leadTimeDelta: 8, hubCapMult: 0.84,
    summary: 'Terminal backlog and drayage bottlenecks add 8 transit days, lift storage costs 45%, and tighten hub throughput by 16%.',
    options: [
      shockOption('wait_queue', 'Hold Berth Queue', 'Accept +8d transit, 0.84× hub capacity, and 1.45× warehouse holding costs.',
        { leadTimeDelta: 8, warehouseFactorSet: 1.45, hubCapMult: 0.84 }),
      shockOption('divert_alt_port', 'Divert via Secondary Port', 'Spend €110k drayage to keep lead time at +3d, hub cap 0.96×, and holding 1.15×.',
        { leadTimeDelta: 3, warehouseFactorSet: 1.15, hubCapMult: 0.96, cashDeltaEur: -110_000 }),
    ],
  },
  eu_carbon_tariff: {
    title: 'Carbon Border Tariff Surge', badge: '€130 / tCO₂e', severity: 'warn',
    carbonPriceEur: 130,
    summary: 'Tighter maritime and aviation allowances push the effective carbon price from €105 to €130 per tonne CO₂e.',
    options: [
      shockOption('pay_ets', 'Pay Spot Allowances', 'Absorb €130/tCO₂e immediately on all ocean and air freight shipments.',
        { carbonPriceSet: 130, carbonPriceEur: 130 }),
      shockOption('saf_book', 'Contract SAF & Bio-Bunker', 'Pre-buy €95k 4-month certificate book (capped air tonnage, -15% ocean bio-bunker) at €115/t.',
        { carbonPriceSet: 115, carbonPriceEur: 115, airDistanceScale: 0.75, oceanEmissionScale: 0.85, safMonths: 4, safAirCapUnits: 50_000, cashDeltaEur: -95_000 }),
    ],
  },
  supplier_moq_squeeze: {
    title: 'Supplier Capacity & MOQ Squeeze', badge: 'Cap -14% / MOQ', severity: 'risk',
    leadTimeDelta: 2, factoryCapMult: 0.86,
    summary: 'Tier-1 factories trim flexible capacity by 14% and raise minimum ocean commitments to 110% of baseline unless tooling is co-funded.',
    options: [
      shockOption('accept_moq', 'Accept 110% Ocean Floor', 'Lock at least 110% ocean order; avoids upfront fee but raises stock & hub risk.',
        { minOceanOrderPct: 110, factoryCapMult: 0.86, leadTimeDelta: 2 }),
      shockOption('flexible_tooling', 'Fund Flexible Line', 'Pay €125k one-time fee to preserve 0.98× capacity and 60% ordering freedom.',
        { cashDeltaEur: -125_000, minOceanOrderPct: 60, factoryCapMult: 0.98 }),
    ],
  },
  q4_forecast_miss: {
    title: 'Q4 Forecast Miss', badge: '-22% Demand', severity: 'risk',
    demandMult: 0.78, hubCapMult: 0.94, promoBoost: -0.1,
    summary: 'Unseasonably warm weather and weaker consumer sentiment pull realized Q4 demand 22% below plan.',
    options: [
      shockOption('hold_nerve', 'Hold Full Price', 'Protect brand equity on sold units; risk heavier year-end liquidation overhang.',
        { demandMult: 0.78, promoBoost: -0.1 }),
      shockOption('flash_promo', 'Targeted Retail Promo', 'Spend €80k marketing push to lift demand back to 90% of baseline forecast.',
        { demandMult: 0.9, cashDeltaEur: -80_000, promoBoost: 0.08 }),
      shockOption('cancel_tail', 'Defer Supplier Tail', 'Pay €70k reschedule fee to remove 14,000 units from the next ocean arrival.',
        { demandMult: 0.78, cashDeltaEur: -70_000, trimPipelineUnits: 14_000, promoBoost: -0.1 }),
    ],
  },
});

export const SCENARIOS = Object.freeze([
  {
    id: 'balanced_year', shortId: 'balanced', name: 'Balanced Year',
    subtitle: 'Classic seasonality with a mid-year demand breakout and port hiccup.',
    difficulty: 'Standard', defaultSeed: 2026, baseLeadTimeDays: 34, baseVolatility: 18, baseCarbonPriceEur: 85,
    shocksByMonth: { 4: 'viral_sku_spike', 8: 'port_congestion' },
  },
  {
    id: 'red_sea_crisis', shortId: 'red_sea', name: 'Red Sea Reroute Crisis',
    subtitle: 'Extended Cape voyages, port congestion, and late-year demand swing.',
    difficulty: 'Hard', defaultSeed: 4041, baseLeadTimeDays: 36, baseVolatility: 22, baseCarbonPriceEur: 85,
    shocksByMonth: { 2: 'red_sea_reroute', 6: 'port_congestion', 10: 'q4_forecast_miss' },
  },
  {
    id: 'boom_bust_peak', shortId: 'boom_bust', name: 'Boom & Bust Peak',
    subtitle: 'Viral demand shock meets strict MOQs before a sharp Q4 miss.',
    difficulty: 'Hard', defaultSeed: 7712, baseLeadTimeDays: 34, baseVolatility: 28, baseCarbonPriceEur: 85,
    shocksByMonth: { 3: 'viral_sku_spike', 6: 'supplier_moq_squeeze', 9: 'q4_forecast_miss' },
  },
  {
    id: 'eu_carbon_crunch', shortId: 'carbon_crunch', name: 'Carbon Crunch',
    subtitle: 'Surging carbon tariffs punish air-freight chasing across volatile peaks.',
    difficulty: 'Expert', defaultSeed: 9015, baseLeadTimeDays: 38, baseVolatility: 22, baseCarbonPriceEur: 105,
    shocksByMonth: { 2: 'eu_carbon_tariff', 5: 'viral_sku_spike', 8: 'red_sea_reroute' },
  },
]);

export const ALL_SCENARIOS = Object.freeze([...SCENARIOS, ...FASHION_SCENARIOS]);

export function getScenariosForDomain(domainId) {
  return domainId === 'fashion_house' || isFashionScenario(domainId)
    ? FASHION_SCENARIOS
    : SCENARIOS;
}

export function getScenario(id) {
  return ALL_SCENARIOS.find((s) => s.id === id || s.shortId === id) || SCENARIOS[0];
}

export function getShockForMonth(scenario, monthIndex) {
  const resolved = scenario?.resolvedShocksByMonth?.[monthIndex];
  if (resolved) return resolved;
  const shockId = scenario?.shocksByMonth?.[monthIndex];
  const base = shockId ? SHOCK_DECK[shockId] || FASHION_SHOCK_DECK[shockId] || null : null;
  if (base && shockId === 'q4_forecast_miss' && (scenario?.domainId === 'fashion_house' || isFashionScenario(scenario?.id))) {
    return Object.freeze({
      ...base,
      title: 'Late-Season Demand Miss',
      summary: 'Unseasonably mild weather and softer consumer sentiment pull late-season demand 22% below plan.',
    });
  }
  return base;
}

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

// --- Probabilistic Run Schedule & Risk Radar ---

export const BENCHMARK_REGIME = Object.freeze({
  id: 'benchmark', label: 'Benchmark Baseline', demandDriftPct: 0, volMult: 1.0,
  summary: 'Canonical benchmark demand & disruption schedule.',
});

export const MARKET_REGIMES = Object.freeze([
  Object.freeze({ id: 'steady_macro', label: 'Steady Macro', demandDriftPct: 0, volMult: 1.0, weight: 0.24, summary: 'Balanced baseline consumer demand with normal seasonal variance.' }),
  Object.freeze({ id: 'consumer_tailwind', label: 'Consumer Tailwind (+4%)', demandDriftPct: 4, volMult: 1.04, weight: 0.20, summary: 'Resilient retail sell-through lifts baseline demand +4% across channels.' }),
  Object.freeze({ id: 'choppy_whipsaw', label: 'High-Noise Whipsaw', demandDriftPct: 1, volMult: 1.18, weight: 0.19, summary: 'Erratic order swings amplify forecast noise and safety-stock stress.' }),
  Object.freeze({ id: 'margin_headwind', label: 'Soft Retail Demand (-4%)', demandDriftPct: -4, volMult: 1.08, weight: 0.18, summary: 'Cautious consumer spending pulls demand -4% and heightens overstock risk.' }),
  Object.freeze({ id: 'early_peak_pull', label: 'Volatile Peak Surge', demandDriftPct: 2.5, volMult: 1.14, weight: 0.19, summary: 'Accelerated promotional pull-forward drives +2.5% drift with sharper peaks.' }),
]);

const WINDOW_LABELS = Object.freeze([
  'Post-Holiday Reset', 'Post-Lunar Factory Restart', 'Spring Ocean Replenishment', 'Q2 Retail Capsule Launch',
  'Mid-Year Container Allocation', 'Pre-Peak Factory Booking', 'Summer Port & Drayage Wave', 'Peak-Season Ocean Departure',
  'Autumn Back-to-Season Surge', 'Golden-Week & Q4 Ramp', 'Black Friday Peak Execution', 'Holiday Sell-Through Close',
]);

const FASHION_WINDOW_LABELS = Object.freeze([
  'AW Pre-Order Wave', 'AW Inbound Staging', 'AW Peak Automated Hub', 'AW Wholesale Surge',
  'Winter Sell-Through & Tail', 'Jan AW Clearance Gate', 'SS Drop Arrival', 'SS Retail Replenishment',
  'Spring Weather Pivot', 'SS Peak Reorder Window', 'Mid-Season Range Review', 'Jul SS Clearance Gate',
]);

const FASHION_SHOCK_IDS = Object.freeze([
  'aw_weather_delay', 'aw_wholesale_wave', 'ss_cold_spring',
  'fashion_scope3_audit', 'eta_sawtooth_slip', 'red_sea_reroute', 'port_congestion',
]);

const THREAT_BY_SHOCK = Object.freeze({
  red_sea_reroute: 'Maritime transit & feeder capacity',
  viral_sku_spike: 'Viral retail demand breakout',
  port_congestion: 'Port terminal & drayage queue',
  eu_carbon_tariff: 'EU ETS carbon & bunker pricing',
  supplier_moq_squeeze: 'Tier-1 supplier MOQ & line squeeze',
  q4_forecast_miss: 'Q4 weather & consumer sentiment',
  aw_weather_delay: 'Autumn weather & outerwear timing',
  aw_wholesale_wave: 'Wholesale pre-order wave surge',
  ss_cold_spring: 'Late spring chill & denim carryover',
  fashion_scope3_audit: 'Scope 3 apparel & circularity cap',
  eta_sawtooth_slip: 'Port-to-warehouse ETA sawtooth slip',
});

const SHOCK_BY_THREAT = Object.freeze(Object.fromEntries(Object.entries(THREAT_BY_SHOCK).map(([k, v]) => [v, k])));

const BASE_RISK_CURVES = Object.freeze({
  balanced_year: Object.freeze([12, 18, 24, 30, 48, 32, 26, 38, 52, 36, 42, 28]),
  red_sea_crisis: Object.freeze([14, 32, 58, 36, 30, 42, 62, 44, 38, 48, 56, 34]),
  boom_bust_peak: Object.freeze([12, 22, 36, 56, 40, 44, 58, 38, 46, 64, 50, 36]),
  eu_carbon_crunch: Object.freeze([14, 34, 62, 40, 46, 60, 42, 48, 68, 52, 46, 32]),
  fashion_balanced: Object.freeze([14, 24, 34, 48, 30, 22, 26, 36, 46, 32, 24, 20]),
  fashion_weather_delay: Object.freeze([16, 48, 38, 32, 56, 34, 28, 36, 42, 58, 32, 22]),
  fashion_peak_overflow: Object.freeze([16, 32, 58, 46, 34, 28, 54, 38, 34, 42, 56, 28]),
  fashion_margin_trap: Object.freeze([16, 36, 62, 42, 38, 56, 34, 40, 60, 44, 34, 24]),
});

const SCENARIO_SHOCK_WEIGHTS = Object.freeze({
  balanced_year: Object.freeze({ viral_sku_spike: 21, port_congestion: 21, red_sea_reroute: 15, supplier_moq_squeeze: 15, eu_carbon_tariff: 13, q4_forecast_miss: 15 }),
  red_sea_crisis: Object.freeze({ red_sea_reroute: 34, port_congestion: 30, q4_forecast_miss: 16, supplier_moq_squeeze: 10, eu_carbon_tariff: 5, viral_sku_spike: 5 }),
  boom_bust_peak: Object.freeze({ viral_sku_spike: 32, supplier_moq_squeeze: 28, q4_forecast_miss: 26, port_congestion: 6, red_sea_reroute: 4, eu_carbon_tariff: 4 }),
  eu_carbon_crunch: Object.freeze({ eu_carbon_tariff: 36, red_sea_reroute: 28, viral_sku_spike: 16, port_congestion: 10, supplier_moq_squeeze: 6, q4_forecast_miss: 4 }),
  fashion_balanced: Object.freeze({ aw_wholesale_wave: 23, ss_cold_spring: 19, aw_weather_delay: 16, eta_sawtooth_slip: 14, fashion_scope3_audit: 10, red_sea_reroute: 10, port_congestion: 8 }),
  fashion_weather_delay: Object.freeze({ aw_weather_delay: 28, red_sea_reroute: 22, ss_cold_spring: 18, eta_sawtooth_slip: 14, port_congestion: 7, aw_wholesale_wave: 6, fashion_scope3_audit: 5 }),
  fashion_peak_overflow: Object.freeze({ aw_wholesale_wave: 26, port_congestion: 24, eta_sawtooth_slip: 16, aw_weather_delay: 14, ss_cold_spring: 8, red_sea_reroute: 7, fashion_scope3_audit: 5 }),
  fashion_margin_trap: Object.freeze({ fashion_scope3_audit: 30, aw_weather_delay: 21, red_sea_reroute: 21, eta_sawtooth_slip: 12, port_congestion: 7, aw_wholesale_wave: 5, ss_cold_spring: 4 }),
});

function hashScenarioSeed(scenarioId, seed) {
  let h = 2166136261;
  const key = `${scenarioId}:${seed}`;
  for (let i = 0; i < key.length; i += 1) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h ^= Math.imul(Math.trunc(seed) >>> 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}

const classifyRiskLevel = (pct) => (pct < 24 ? 'low' : pct <= 44 ? 'elevated' : 'high');

function monthShockAffinity(shockId, m) {
  if (shockId === 'q4_forecast_miss') return m >= 8 ? 1.65 : m >= 6 ? 0.65 : 0.15;
  if (shockId === 'viral_sku_spike') return m >= 2 && m <= 9 ? 1.25 : 0.85;
  if (shockId === 'port_congestion') return m >= 4 && m <= 10 ? 1.25 : 0.85;
  if (shockId === 'supplier_moq_squeeze') return m >= 3 && m <= 9 ? 1.25 : 0.85;
  if (shockId === 'eu_carbon_tariff') return m <= 7 ? 1.25 : 0.90;
  if (shockId === 'aw_weather_delay') return m >= 1 && m <= 3 ? 1.55 : m === 0 || m === 4 ? 1.15 : 0.35;
  if (shockId === 'aw_wholesale_wave') return m >= 1 && m <= 4 ? 1.50 : 0.45;
  if (shockId === 'ss_cold_spring') return m >= 6 && m <= 9 ? 1.55 : 0.35;
  if (shockId === 'fashion_scope3_audit') return m <= 5 ? 1.25 : 0.90;
  if (shockId === 'eta_sawtooth_slip') return m === 11 ? 0 : ((m >= 1 && m <= 3) || (m >= 6 && m <= 8) ? 1.45 : 0.70);
  return m <= 8 ? 1.20 : 0.90;
}

function weightedPick(items, weightFn, rng) {
  const weights = items.map((it) => Math.max(0.001, Number(weightFn(it)) || 0.001));
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i += 1) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

function freezeShock(baseShock, meta, patch, optionPatches) {
  const options = Object.freeze(baseShock.options.map((baseOpt, idx) => {
    const p = optionPatches[idx] || {};
    return Object.freeze({ ...baseOpt, ...p, effects: Object.freeze({ ...baseOpt.effects, ...(p.effects || {}) }) });
  }));
  return Object.freeze({ ...baseShock, ...meta, ...patch, options });
}

/** Roll a fresh 5-digit run seed in [10000, 99999] excluding excludeSeed and all defaultSeeds. */
export function rollFreshRunSeed(excludeSeed = null) {
  const blocked = new Set(ALL_SCENARIOS.map((s) => Number(s.defaultSeed)));
  if (excludeSeed !== null && excludeSeed !== undefined && excludeSeed !== '' && Number.isFinite(Number(excludeSeed))) {
    blocked.add(Math.round(Number(excludeSeed)));
  }
  const randUnit = () => {
    const c = globalThis.crypto;
    if (c && typeof c.getRandomValues === 'function') {
      const arr = new Uint32Array(1);
      c.getRandomValues(arr);
      return arr[0] / 4294967296;
    }
    return Math.random();
  };
  for (let i = 0; i < 32; i += 1) {
    const candidate = 10_000 + Math.floor(randUnit() * 90_000);
    if (!blocked.has(candidate)) return candidate;
  }
  let fb = 10_000 + Math.floor(Math.random() * 90_000);
  while (blocked.has(fb)) fb = 10_000 + ((fb - 10_000 + 1) % 90_000);
  return fb;
}

/** Scale a shock instance quantitatively with 1:1 badge, summary, detail & effects parity. */
export function scaleShockInstance(baseShock, intensityMult = 1.0, context = {}) {
  const m = round(clamp(Number(intensityMult) || 1.0, 0.80, 1.25), 2);
  const baseCarbon = Math.round(Number(context?.baseCarbonPriceEur) || 105);
  const probPct = context?.probabilityPct !== null && context?.probabilityPct !== undefined && Number.isFinite(Number(context.probabilityPct))
    ? Math.round(Number(context.probabilityPct)) : null;
  const monthIdx = Number.isFinite(Number(context?.monthIdx)) ? Number(context.monthIdx) : null;
  const meta = { intensityMult: m, probabilityPct: probPct };

  if (baseShock.id === 'red_sea_reroute') {
    const capeDays = Math.max(10, Math.round(16 * m));
    const feederDays = Math.max(5, Math.min(capeDays - 3, Math.round(9 * m)));
    const airDays = clamp(Math.round(14 * m), feederDays + 1, capeDays - 1);
    const kmDelta = Math.round((6500 * m) / 100) * 100;
    const feederKm = Math.round((4200 * m) / 100) * 100;
    const feederFeeK = Math.round((160 * m) / 5) * 5;
    const airUnits = Math.round((12_000 * m) / 500) * 500;
    const factoryCapMult = round(clamp(1 - 0.04 * m, 0.90, 0.98), 2);
    const hubCapMult = round(clamp(1 - 0.06 * m, 0.88, 0.97), 2);
    const kmFmt = kmDelta.toLocaleString('en-US');
    return freezeShock(baseShock, meta, {
      badge: `+${capeDays}d Lead Time`, leadTimeDelta: capeDays, factoryCapMult, hubCapMult,
      summary: `Maritime security advisories divert Asia–Europe vessels around the Cape of Good Hope, adding ${capeDays} transit days and ${kmFmt} km per voyage.`,
    }, [
      { detail: `Accept +${capeDays}d ocean transit and +${kmFmt} km. Zero upfront fee, higher pipeline capital.`, effects: { leadTimeDelta: capeDays, oceanDistanceDelta: kmDelta, cashDeltaEur: 0, airRateDelta: 0, factoryCapMult, hubCapMult } },
      { detail: `Pay €${feederFeeK}k slot reservation to trim delay to +${feederDays}d and protect upcoming ocean arrivals.`, effects: { leadTimeDelta: feederDays, oceanDistanceDelta: feederKm, cashDeltaEur: -feederFeeK * 1000, airRateDelta: 0, factoryCapMult: 0.98, hubCapMult: 0.98 } },
      { detail: `Inject ${airUnits.toLocaleString('en-US')} expedited air units immediately at -15% contract rate, +${airDays}d ocean.`, effects: { leadTimeDelta: airDays, oceanDistanceDelta: kmDelta, instantAirUnits: airUnits, airRateDelta: -0.60, factoryCapMult: round(clamp(1 - 0.03 * m, 0.92, 0.99), 2), hubCapMult: round(clamp(1 - 0.05 * m, 0.90, 0.98), 2) } },
    ]);
  }

  if (baseShock.id === 'viral_sku_spike') {
    const spikePct = Math.max(20, Math.round(35 * m));
    const demandMult = round(1 + spikePct / 100, 2);
    const taperPct = Math.max(12, Math.min(spikePct - 8, Math.round(20 * m)));
    const pricedPct = clamp(Math.round(24 * m), taperPct + 2, spikePct - 4);
    const priceLiftPct = Math.max(4, Math.round(6 * m));
    const priceBonusEur = round(priceLiftPct * 0.40, 2);
    const airUnits = Math.round((15_000 * m) / 500) * 500;
    const airCo2 = Math.round((airUnits * 9.12) / 1000);
    const safCo2 = Math.round((airUnits * 9.12 * 0.75) / 1000);
    const promoBoost = round(0.22 * m, 2);
    const factoryCapMult = round(clamp(1 - 0.05 * m, 0.91, 0.97), 2);
    const hubCapMult = round(clamp(1 - 0.04 * m, 0.92, 0.98), 2);
    return freezeShock(baseShock, meta, {
      badge: `+${spikePct}% Demand`, demandMult, factoryCapMult, hubCapMult, promoBoost,
      summary: `A flagship seasonal product breaks out across wholesale and retail channels, driving demand ${spikePct}% above baseline for this month.`,
    }, [
      { detail: `Immediately fly in ${airUnits.toLocaleString('en-US')} units to protect retail SLAs (+${airCo2} tCO₂e air impact; ${safCo2} t with SAF).`, effects: { demandMult, instantAirUnits: airUnits, airRateDelta: 0, promoBoost, hubCapMult } },
      { detail: `Keep full price and accept moderate spillover; demand tapers to +${taperPct}% effective.`, effects: { demandMult: round(1 + taperPct / 100, 2), cashDeltaEur: 0, promoBoost: round(0.14 * m, 2), hubCapMult: 1.0 } },
      { label: `Lift Price +${priceLiftPct}%`, detail: `Temper peak demand to +${pricedPct}% and expand unit selling price by €${priceBonusEur.toFixed(2)} this month.`, effects: { demandMult: round(1 + pricedPct / 100, 2), priceBonusEur, promoBoost: round(0.16 * m, 2), hubCapMult: 0.98 } },
    ]);
  }

  if (baseShock.id === 'port_congestion') {
    const delayDays = Math.max(5, Math.round(8 * m));
    const hubCutPct = Math.max(10, Math.round(16 * m));
    const hubCapMult = round(1 - hubCutPct / 100, 2);
    const holdLiftPct = Math.max(25, Math.round(45 * m));
    const whFactor = round(1 + holdLiftPct / 100, 2);
    const altDelayDays = clamp(Math.round(3 * m), 2, delayDays - 3);
    const drayageFeeK = Math.round((110 * m) / 5) * 5;
    const altHubCap = round(clamp(1 - 0.04 * m, 0.94, 0.98), 2);
    const altWhFactor = round(1 + Math.round(15 * m) / 100, 2);
    return freezeShock(baseShock, meta, {
      badge: `+${delayDays}d & Hub Cap -${hubCutPct}%`, leadTimeDelta: delayDays, hubCapMult,
      summary: `Terminal backlog and drayage bottlenecks add ${delayDays} transit days, lift storage costs ${holdLiftPct}%, and tighten hub throughput by ${hubCutPct}%.`,
    }, [
      { detail: `Accept +${delayDays}d transit, ${hubCapMult.toFixed(2)}× hub capacity, and ${whFactor.toFixed(2)}× warehouse holding costs.`, effects: { leadTimeDelta: delayDays, warehouseFactorSet: whFactor, hubCapMult } },
      { detail: `Spend €${drayageFeeK}k drayage to keep lead time at +${altDelayDays}d, hub cap ${altHubCap.toFixed(2)}×, and holding ${altWhFactor.toFixed(2)}×.`, effects: { leadTimeDelta: altDelayDays, warehouseFactorSet: altWhFactor, hubCapMult: altHubCap, cashDeltaEur: -drayageFeeK * 1000 } },
    ]);
  }

  if (baseShock.id === 'eu_carbon_tariff') {
    const rawTariff = m <= 1.0 ? Math.round(120 + ((m - 0.80) / 0.20) * 10) : Math.round(130 + ((m - 1.00) / 0.25) * 18);
    const newTariff = Math.max(baseCarbon + 10, clamp(rawTariff, 120, 148));
    const safTariff = clamp(newTariff - 15, baseCarbon + 3, newTariff - 8);
    const safFeeK = Math.round((95 * m) / 5) * 5;
    return freezeShock(baseShock, meta, {
      badge: `€${newTariff} / tCO₂e`, carbonPriceEur: newTariff,
      summary: `Tighter maritime and aviation allowances push the effective carbon price from €${baseCarbon} to €${newTariff} per tonne CO₂e.`,
    }, [
      { detail: `Absorb €${newTariff}/tCO₂e immediately on all ocean and air freight shipments.`, effects: { carbonPriceSet: newTariff, carbonPriceEur: newTariff } },
      { detail: `Pre-buy €${safFeeK}k 4-month certificate book (capped air tonnage, -15% ocean bio-bunker) at €${safTariff}/t.`, effects: { carbonPriceSet: safTariff, carbonPriceEur: safTariff, airDistanceScale: 0.75, oceanEmissionScale: 0.85, safMonths: 4, safAirCapUnits: 50_000, cashDeltaEur: -safFeeK * 1000 } },
    ]);
  }

  if (baseShock.id === 'supplier_moq_squeeze') {
    const capCutPct = Math.max(9, Math.round(14 * m));
    const factoryCapMult = round(1 - capCutPct / 100, 2);
    const moqPct = clamp(Math.round(90 + 20 * m), 104, 118);
    const ltDelta = Math.max(1, Math.round(2 * m));
    const toolingFeeK = Math.round((125 * m) / 5) * 5;
    return freezeShock(baseShock, meta, {
      badge: `Cap -${capCutPct}% / MOQ`, leadTimeDelta: ltDelta, factoryCapMult,
      summary: `Tier-1 factories trim flexible capacity by ${capCutPct}% and raise minimum ocean commitments to ${moqPct}% of baseline unless tooling is co-funded.`,
    }, [
      { label: `Accept ${moqPct}% Ocean Floor`, detail: `Lock at least ${moqPct}% ocean order; avoids upfront fee but raises stock & hub risk.`, effects: { minOceanOrderPct: moqPct, factoryCapMult, leadTimeDelta: ltDelta } },
      { detail: `Pay €${toolingFeeK}k one-time fee to preserve 0.98× capacity and 60% ordering freedom.`, effects: { cashDeltaEur: -toolingFeeK * 1000, minOceanOrderPct: 60, factoryCapMult: 0.98 } },
    ]);
  }

  if (baseShock.id === 'q4_forecast_miss') {
    const dropPct = clamp(Math.round(22 * m), 15, 30);
    const demandMult = round(1 - dropPct / 100, 2);
    const promoRecovPct = clamp(100 - Math.max(6, Math.round(dropPct * 0.45)), 84, 94);
    const promoFeeK = Math.round((80 * m) / 5) * 5;
    const cancelFeeK = Math.round((70 * m) / 5) * 5;
    const trimUnits = Math.round((14_000 * m) / 500) * 500;
    const negPromo = round(-0.10 * m, 2);
    const isFashionCtx = context?.domainId === 'fashion_house' || monthIdx !== null && monthIdx < 8;
    const seasonWord = isFashionCtx ? 'late-season' : 'Q4';
    return freezeShock(baseShock, meta, {
      ...(isFashionCtx ? { title: 'Late-Season Demand Miss' } : {}),
      badge: `-${dropPct}% Demand`, demandMult, promoBoost: negPromo,
      summary: `Unseasonably warm weather and weaker consumer sentiment pull realized ${seasonWord} demand ${dropPct}% below plan.`,
    }, [
      { effects: { demandMult, promoBoost: negPromo } },
      { detail: `Spend €${promoFeeK}k marketing push to lift demand back to ${promoRecovPct}% of baseline forecast.`, effects: { demandMult: round(promoRecovPct / 100, 2), cashDeltaEur: -promoFeeK * 1000, promoBoost: 0.08 } },
      { detail: `Pay €${cancelFeeK}k reschedule fee to remove ${trimUnits.toLocaleString('en-US')} units from the next ocean arrival.`, effects: { demandMult, cashDeltaEur: -cancelFeeK * 1000, trimPipelineUnits: trimUnits, promoBoost: negPromo } },
    ]);
  }

  if (baseShock.id === 'aw_weather_delay') {
    const dropPct = clamp(Math.round(14 * m), 10, 22);
    const demandMult = round(1 - dropPct / 100, 2);
    const hubCutPct = clamp(Math.round(10 * m), 6, 15);
    const hubCapMult = round(1 - hubCutPct / 100, 2);
    const whFactor = round(1 + Math.round(25 * m) / 100, 2);
    const promoRecovPct = clamp(100 - Math.max(4, Math.round(dropPct * 0.38)), 88, 97);
    const promoFeeK = Math.round((75 * m) / 5) * 5;
    const deferFeeK = Math.round((65 * m) / 5) * 5;
    const trimUnits = Math.round((12_000 * m) / 500) * 500;
    const negPromo = round(-0.08 * m, 2);
    const badgeTag = monthIdx !== null && monthIdx >= 5 ? 'Season Shift' : (monthIdx === 1 || monthIdx === null ? 'Sep / AW Shift' : 'AW Shift');
    return freezeShock(baseShock, meta, {
      badge: `-${dropPct}% ${badgeTag}`, demandMult, hubCapMult, promoBoost: negPromo,
      summary: `Unseasonably warm weather stalls early outerwear sell-through (${dropPct}% below plan), while incoming main-collection cartons crowd warehouse bins.`,
    }, [
      { detail: `Preserve full ticket prices; accept softer early sell-through (${dropPct}% lower) and ${hubCapMult.toFixed(2)}× hub space.`, effects: { demandMult, promoBoost: negPromo, hubCapMult, warehouseFactorSet: whFactor } },
      { detail: `Invest €${promoFeeK}k in wholesale & digital push to lift sell-through back to ${promoRecovPct}% of plan.`, effects: { demandMult: round(promoRecovPct / 100, 2), cashDeltaEur: -promoFeeK * 1000, promoBoost: 0.06, hubCapMult: round(clamp(1 - 0.05 * m, 0.91, 0.97), 2) } },
      { detail: `Pay €${deferFeeK}k supplier deferral fee to trim ${trimUnits.toLocaleString('en-US')} units from the imminent ocean arrival.`, effects: { demandMult, cashDeltaEur: -deferFeeK * 1000, trimPipelineUnits: trimUnits, hubCapMult: round(clamp(1 - 0.04 * m, 0.93, 0.98), 2) } },
    ]);
  }

  if (baseShock.id === 'aw_wholesale_wave') {
    const spikePct = Math.max(18, Math.round(28 * m));
    const demandMult = round(1 + spikePct / 100, 2);
    const preStagePct = clamp(Math.round(24 * m), 14, spikePct - 2);
    const staggerPct = clamp(Math.round(18 * m), 10, preStagePct - 3);
    const stageFeeK = Math.round((90 * m) / 5) * 5;
    const factoryCapMult = round(clamp(1 - 0.05 * m, 0.91, 0.97), 2);
    const hubCapMult = round(clamp(1 - 0.12 * m, 0.82, 0.92), 2);
    const promoBoost = round(0.14 * m, 2);
    const seasonTag = monthIdx !== null && monthIdx >= 5 ? 'seasonal' : 'AW';
    return freezeShock(baseShock, meta, {
      badge: `+${spikePct}% Wave Spike`, demandMult, factoryCapMult, hubCapMult, promoBoost,
      summary: `Key retail accounts bring forward ${seasonTag} pre-order drops (+${spikePct}% wave peak) into the same shipping window, testing Automated Hub speed.`,
    }, [
      { detail: `Push +${spikePct}% peak wave through Automated Hub (${hubCapMult.toFixed(2)}× cap) and spill excess to manual overflow.`, effects: { demandMult, hubCapMult, promoBoost } },
      { detail: `Pay €${stageFeeK}k staging fee to cap peak at +${preStagePct}% and keep 0.97× Automated Hub wave speed.`, effects: { demandMult: round(1 + preStagePct / 100, 2), cashDeltaEur: -stageFeeK * 1000, hubCapMult: round(clamp(1 - 0.03 * m, 0.94, 0.98), 2), promoBoost: round(0.10 * m, 2) } },
      { detail: `Phase non-tier-1 drops by two weeks; moderates demand peak to +${staggerPct}% with cleaner flow.`, effects: { demandMult: round(1 + staggerPct / 100, 2), hubCapMult: 1.0, promoBoost: round(0.06 * m, 2) } },
    ]);
  }

  if (baseShock.id === 'ss_cold_spring') {
    const dropPct = clamp(Math.round(18 * m), 12, 26);
    const demandMult = round(1 - dropPct / 100, 2);
    const hubCapMult = round(clamp(1 - 0.08 * m, 0.87, 0.95), 2);
    const negPromo = round(-0.06 * m, 2);
    const recovPct = clamp(100 - Math.max(5, Math.round(dropPct * 0.50)), 84, 95);
    const clearFeeK = Math.round((60 * m) / 5) * 5;
    const ssTag = monthIdx !== null && monthIdx < 5 ? 'Season Shift' : 'SS Start';
    return freezeShock(baseShock, meta, {
      badge: `-${dropPct}% ${ssTag}`, demandMult, hubCapMult, promoBoost: negPromo,
      summary: `Prolonged chill slows lightwear and denim reorders (${dropPct}% below plan) while leftover prior-season non-movers occupy overflow racking.`,
    }, [
      { detail: `Avoid early discounts; carry slower stock (${dropPct}% softer) with ${hubCapMult.toFixed(2)}× bin space.`, effects: { demandMult, hubCapMult, promoBoost: negPromo } },
      { detail: `Spend €${clearFeeK}k on partner-channel clearance to lift sell-through to ${recovPct}% and free 0.99× space.`, effects: { demandMult: round(recovPct / 100, 2), cashDeltaEur: -clearFeeK * 1000, hubCapMult: 0.99, promoBoost: 0.05 } },
    ]);
  }

  if (baseShock.id === 'fashion_scope3_audit') {
    const rawTariff = m <= 1.0 ? Math.round(124 + ((m - 0.80) / 0.20) * 11) : Math.round(135 + ((m - 1.00) / 0.25) * 18);
    const newTariff = Math.max(baseCarbon + 10, clamp(rawTariff, 124, 153));
    const greenTariff = clamp(newTariff - 17, baseCarbon + 3, newTariff - 8);
    const nearTariff = clamp(newTariff - 13, baseCarbon + 5, newTariff - 6);
    const greenFeeK = Math.round((105 * m) / 5) * 5;
    const nearFeeK = Math.round((120 * m) / 5) * 5;
    const ltDelta = Math.max(1, Math.round(2 * m));
    const factoryCapMult = round(clamp(1 - 0.06 * m, 0.90, 0.97), 2);
    return freezeShock(baseShock, meta, {
      badge: `€${newTariff} / tCO₂e`, leadTimeDelta: ltDelta, carbonPriceEur: newTariff, factoryCapMult,
      summary: `Stricter apparel Scope 3 reporting and circularity checks push carbon tariffs from €${baseCarbon} to €${newTariff}/tCO₂e and tighten air-freight budgets.`,
    }, [
      { detail: `Absorb €${newTariff}/tCO₂e immediately across all ocean and express air replenishments (+${ltDelta}d lead time).`, effects: { carbonPriceSet: newTariff, carbonPriceEur: newTariff, leadTimeDelta: ltDelta, factoryCapMult } },
      { detail: `Pre-fund €${greenFeeK}k 4-month certificate book (capped air tonnage, -15% ocean bio-bunker) at €${greenTariff}/t.`, effects: { carbonPriceSet: greenTariff, carbonPriceEur: greenTariff, airDistanceScale: 0.75, oceanEmissionScale: 0.85, safMonths: 4, safAirCapUnits: 45_000, cashDeltaEur: -greenFeeK * 1000, factoryCapMult: round(clamp(1 - 0.04 * m, 0.93, 0.98), 2) } },
      { detail: `Pay €${nearFeeK}k mill reservation to trim transit noise and soften carbon price to €${nearTariff}/t.`, effects: { carbonPriceSet: nearTariff, carbonPriceEur: nearTariff, leadTimeDelta: -3, cashDeltaEur: -nearFeeK * 1000, factoryCapMult: 0.98 } },
    ]);
  }

  if (baseShock.id === 'eta_sawtooth_slip') {
    const slipDays = clamp(Math.round(12 * m), 9, 16);
    const minDays = Math.max(6, slipDays - 2);
    const maxDays = slipDays + 2;
    const delayPct = clamp(Math.round(28 * m), 20, 36);
    const expediteDelayPct = clamp(Math.round(10 * m), 6, Math.max(8, delayPct - 10));
    const divertDelayPct = clamp(Math.round(18 * m), expediteDelayPct + 4, delayPct - 6);
    const nextCapMult = round(clamp(1 - 0.12 * m, 0.82, 0.92), 2);
    const expediteCapMult = round(clamp(1 - 0.04 * m, 0.94, 0.98), 2);
    const divertCapMult = round(clamp(1 - 0.06 * m, 0.91, 0.96), 2);
    const expediteFeeK = Math.round(52 * m);
    const divertFeeK = Math.round(28 * m);
    const offloadBoostPct = clamp(Math.round(12 * m), 8, 16);
    return freezeShock(baseShock, meta, {
      badge: `+${slipDays}d Port→WH Slip`,
      summary: `Sea POs looked on-time for M0 on carrier/port ETA, then slipped ${minDays}–${maxDays} days at port/customs into M+1—dipping M0 arrivals and creating an M+1 receiving/overflow spike.`,
    }, [
      { detail: `Let ${delayPct}% of M0 ocean arrivals slip into M+1; zero fee, M+1 hub capacity ${nextCapMult.toFixed(2)}×.`, effects: { delayArrivalsShare: round(delayPct / 100, 2), nextMonthHubCapMult: nextCapMult, cashDeltaEur: 0 } },
      { detail: `Pay €${expediteFeeK}k priority gate & drayage to cap slip at ${expediteDelayPct}% and keep M+1 hub at ${expediteCapMult.toFixed(2)}×.`, effects: { delayArrivalsShare: round(expediteDelayPct / 100, 2), nextMonthHubCapMult: expediteCapMult, cashDeltaEur: -expediteFeeK * 1000 } },
      { detail: `Pay €${divertFeeK}k pre-booking to divert ${divertDelayPct}% delayed tail smoothly (+${offloadBoostPct}% proactive offload boost, ${divertCapMult.toFixed(2)}× M+1 cap).`, effects: { delayArrivalsShare: round(divertDelayPct / 100, 2), nextMonthHubCapMult: divertCapMult, cashDeltaEur: -divertFeeK * 1000, proactiveOffloadBoostPct: offloadBoostPct } },
    ]);
  }

  return Object.freeze({ ...baseShock, ...meta });
}

function buildRiskProfile(scenario, isBenchmarkSeed, marketRegime, rng) {
  const domainId = resolveDomainId({ domainId: scenario.domainId, scenarioId: scenario.id });
  const isFashion = domainId === 'fashion_house';
  const pack = getDomainPack(domainId);
  const baseCurve = BASE_RISK_CURVES[scenario.id] || (isFashion ? BASE_RISK_CURVES.fashion_balanced : BASE_RISK_CURVES.balanced_year);
  const weights = SCENARIO_SHOCK_WEIGHTS[scenario.id] || (isFashion ? SCENARIO_SHOCK_WEIGHTS.fashion_balanced : SCENARIO_SHOCK_WEIGHTS.balanced_year);
  const shockIds = isFashion ? FASHION_SHOCK_IDS : Object.keys(SHOCK_DECK);
  const mergedDeck = isFashion ? { ...SHOCK_DECK, ...FASHION_SHOCK_DECK } : SHOCK_DECK;
  const windowLabels = isFashion ? FASHION_WINDOW_LABELS : WINDOW_LABELS;
  const monthNames = isFashion ? pack.monthNames : MONTH_NAMES;
  const phase1 = isBenchmarkSeed ? 0 : rng() * Math.PI * 2;
  const phase2 = isBenchmarkSeed ? 0 : rng() * Math.PI * 2;
  const diffBase = scenario.difficulty === 'Expert' ? 39 : scenario.difficulty === 'Hard' ? 35 : 29;

  return Array.from({ length: 12 }, (_, m) => {
    let riskPct;
    let topId;
    if (isBenchmarkSeed) {
      riskPct = clamp(Math.round(baseCurve[m]), 12, 68);
      topId = scenario.shocksByMonth?.[m] || [...shockIds].sort(
        (a, b) => (weights[b] || 10) * monthShockAffinity(b, m) - (weights[a] || 10) * monthShockAffinity(a, m),
      )[0];
    } else if (m === 0) {
      riskPct = clamp(Math.round(9 + rng() * 5), 8, 14);
      topId = weightedPick(shockIds, (id) => (weights[id] || 10) * monthShockAffinity(id, 0), rng);
    } else {
      const wave = Math.sin((m / 11) * Math.PI * 2 + phase1) * 14 + Math.cos((m / 5.5) * Math.PI * 2 + phase2) * 6;
      const volBump = ((marketRegime.volMult || 1.0) - 1.0) * 32;
      const raw = diffBase + (m >= 4 && m <= 10 ? 5 : 0) + (baseCurve[m] - 36) * 0.25 + wave + (rng() - 0.5) * 14 + volBump;
      riskPct = clamp(Math.round(raw), 12, 76);
      topId = weightedPick(shockIds, (id) => (weights[id] || 10) * monthShockAffinity(id, m), rng);
    }
    return Object.freeze({
      monthIdx: m, month: monthNames[m], riskPct, riskLevel: classifyRiskLevel(riskPct),
      primaryThreat: THREAT_BY_SHOCK[topId] || mergedDeck[topId]?.title || 'Supply chain disruption',
      windowLabel: windowLabels[m],
    });
  });
}

/** Build a deterministic benchmark or dynamic probabilistic run schedule for (baseScenario, seed). */
export function buildScenarioRunSchedule(baseScenario, seed = null) {
  const inputObj = typeof baseScenario === 'string' ? getScenario(baseScenario) : (baseScenario || SCENARIOS[0]);
  const canonical = ALL_SCENARIOS.find((s) => s.id === inputObj.id) || inputObj;
  const domainId = resolveDomainId({ domainId: canonical.domainId, scenarioId: canonical.id });
  const isFashion = domainId === 'fashion_house';
  const mergedDeck = isFashion ? { ...SHOCK_DECK, ...FASHION_SHOCK_DECK } : SHOCK_DECK;
  const resolvedSeed = seed !== null && seed !== undefined && seed !== '' && Number.isFinite(Number(seed))
    ? Math.round(Number(seed)) : Number(canonical.defaultSeed);
  const isBenchmarkSeed = resolvedSeed === Number(canonical.defaultSeed);
  const rng = createRng(hashScenarioSeed(canonical.id, resolvedSeed));

  if (isBenchmarkSeed) {
    const shocksByMonth = { ...canonical.shocksByMonth };
    const resolvedShocksByMonth = {};
    for (const [mKey, shockId] of Object.entries(shocksByMonth)) {
      if (mergedDeck[shockId]) resolvedShocksByMonth[mKey] = mergedDeck[shockId];
    }
    return {
      ...canonical, seed: resolvedSeed, isBenchmarkSeed: true, marketRegime: BENCHMARK_REGIME,
      monthlyRiskProfile: buildRiskProfile(canonical, true, BENCHMARK_REGIME, rng),
      shocksByMonth, resolvedShocksByMonth,
    };
  }

  const picked = weightedPick(MARKET_REGIMES, (r) => r.weight, rng);
  const marketRegime = Object.freeze({
    id: picked.id, label: picked.label, demandDriftPct: picked.demandDriftPct,
    volMult: picked.volMult, summary: picked.summary,
  });
  const monthlyRiskProfile = buildRiskProfile(canonical, false, marketRegime, rng);

  const isHardOrExpert = canonical.difficulty === 'Hard' || canonical.difficulty === 'Expert';
  const minGap = isHardOrExpert ? 2 : 3;
  const maxShocks = isHardOrExpert ? 4 : 3;
  const candidates = [];
  for (let m = 1; m <= 11; m += 1) {
    const p = monthlyRiskProfile[m].riskPct / 100;
    if (rng() < p) candidates.push({ m, score: p * (0.65 + 0.70 * rng()) });
  }
  candidates.sort((a, b) => b.score - a.score);

  const selectedMonths = [];
  for (const c of candidates) {
    if (selectedMonths.length >= maxShocks) break;
    if (selectedMonths.every((prev) => Math.abs(c.m - prev) >= minGap)) selectedMonths.push(c.m);
  }
  while (selectedMonths.length < 2) {
    let pool = Array.from({ length: 11 }, (_, i) => i + 1).filter((m) => selectedMonths.every((prev) => Math.abs(m - prev) >= minGap));
    if (!pool.length) pool = Array.from({ length: 11 }, (_, i) => i + 1).filter((m) => selectedMonths.every((prev) => Math.abs(m - prev) >= 2));
    selectedMonths.push(weightedPick(pool, (m) => monthlyRiskProfile[m].riskPct, rng));
  }
  selectedMonths.sort((a, b) => a - b);

  const weights = SCENARIO_SHOCK_WEIGHTS[canonical.id] || (isFashion ? SCENARIO_SHOCK_WEIGHTS.fashion_balanced : SCENARIO_SHOCK_WEIGHTS.balanced_year);
  const allShockIds = isFashion ? FASHION_SHOCK_IDS : Object.keys(SHOCK_DECK);
  const usedIds = new Set();
  const shocksByMonth = {};
  const resolvedShocksByMonth = {};

  for (const m of selectedMonths) {
    const avail = allShockIds.filter((id) => !usedIds.has(id));
    const radarHintId = SHOCK_BY_THREAT[monthlyRiskProfile[m].primaryThreat];
    const shockId = rng() < 0.22
      ? avail[Math.floor(rng() * avail.length)]
      : weightedPick(avail, (id) => (weights[id] || 10) * monthShockAffinity(id, m) * (id === radarHintId ? 1.35 : 1.0), rng);
    usedIds.add(shockId);
    const intensityMult = round(0.80 + rng() * 0.45, 2);
    shocksByMonth[m] = shockId;
    resolvedShocksByMonth[m] = scaleShockInstance(mergedDeck[shockId], intensityMult, {
      baseCarbonPriceEur: canonical.baseCarbonPriceEur, probabilityPct: monthlyRiskProfile[m].riskPct, monthIdx: m,
    });
  }

  return {
    ...canonical, seed: resolvedSeed, isBenchmarkSeed: false, marketRegime,
    monthlyRiskProfile, shocksByMonth, resolvedShocksByMonth,
  };
}

/** Audit completeness of scenario risk curves, shock weights & threat maps. */
export function auditScheduleRegistries() {
  const missingRiskCurves = [];
  const badWeightSums = [];
  const missingThreats = [];
  for (const sc of ALL_SCENARIOS) {
    if (!Array.isArray(BASE_RISK_CURVES[sc.id]) || BASE_RISK_CURVES[sc.id].length !== 12) missingRiskCurves.push(sc.id);
    const wObj = SCENARIO_SHOCK_WEIGHTS[sc.id];
    const sum = wObj ? Object.values(wObj).reduce((s, v) => s + Number(v || 0), 0) : -1;
    if (!wObj || sum !== 100) badWeightSums.push({ id: sc.id, sum });
  }
  for (const shockId of Object.keys({ ...SHOCK_DECK, ...FASHION_SHOCK_DECK })) {
    if (!THREAT_BY_SHOCK[shockId]) missingThreats.push(shockId);
  }
  return {
    missingRiskCurves, badWeightSums, missingThreats,
    ok: missingRiskCurves.length === 0 && badWeightSums.length === 0 && missingThreats.length === 0,
  };
}
