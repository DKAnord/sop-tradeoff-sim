/**
 * ChainCraft — Domain Packs (Consumer Goods & Multi-Brand Fashion House)
 * Clean-room industry configurations decoupled from core simulation formulas.
 */

import {
  ANNUAL_BASE_UNITS, DEFAULT_HUBS, FAMILIES,
  MONTH_NAMES, SEASONALITY_WEIGHTS, STAKEHOLDERS,
} from './catalog.mjs';

const frz = Object.freeze;
const mkOpt = (id, label, detail, effects) => frz({ id, label, detail, effects: frz(effects) });
const mkShock = (id, title, badge, severity, leadTimeDelta, demandMult, carbonPriceEur, factoryCapMult, hubCapMult, promoBoost, summary, options) =>
  frz({ id, title, badge, severity, leadTimeDelta, demandMult, carbonPriceEur, factoryCapMult, hubCapMult, promoBoost, summary, options: frz(options) });

export const DOMAIN_IDS = frz(['consumer_goods', 'fashion_house']);

export const FASHION_MONTH_NAMES = frz([
  'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan',
  'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul',
]);

/** 12 fiscal-year weights (Aug–Jul) summing strictly to 12.00; AW peak Sep–Nov & SS peak Mar–May. */
export const FASHION_SEASONALITY_WEIGHTS = frz([
  0.88, 1.14, 1.24, 1.28, 1.06, 0.72,
  0.80, 1.06, 1.14, 1.06, 0.92, 0.70,
]);

export const FASHION_ANNUAL_BASE_UNITS = 600_000;
export const FASHION_BASE_SKU_COUNT = 100_000;

export const FASHION_PRESOLD_MONTH_MULTS = frz([
  1.12, 1.20, 1.16, 0.95, 0.52, 0.30,
  1.14, 1.20, 1.12, 0.92, 0.54, 0.30,
]);

export const FASHION_PRESOLD_DWELL_WEEKS = 1.2;

export const FASHION_FAMILIES = frz([
  frz({
    id: 'core', name: 'Core / Denim House', share: 0.42, aspEur: 36, cogsEur: 14.4,
    vol: 0.12, markdownLoss: 0.25, speedMix: '60% NOOS · 35% Main · 5% Express',
    archetype: 'noos', pickTouchMult: 1.22, waveConcentration: 0.72,
    preSoldBaseShare: 0.18, stockBackedCoverWeeks: 13.5,
    targetCoverWeeks: 11.3, targetCoverMonths: 2.61, shortLabel: 'NOOS',
  }),
  frz({
    id: 'seasonal', name: 'Wholesale / Main House', share: 0.35, aspEur: 48, cogsEur: 18.2,
    vol: 0.24, markdownLoss: 0.55, speedMix: '25% NOOS · 65% Main · 10% Express',
    archetype: 'assortment', pickTouchMult: 0.90, waveConcentration: 1.32,
    preSoldBaseShare: 0.54, stockBackedCoverWeeks: 14.8,
    targetCoverWeeks: 7.5, targetCoverMonths: 1.73, shortLabel: 'Assortment',
  }),
  frz({
    id: 'hero', name: 'Fast-Trend House', share: 0.23, aspEur: 56, cogsEur: 19.6,
    vol: 0.38, markdownLoss: 0.68, speedMix: '15% NOOS · 45% Main · 40% Express',
    archetype: 'express', pickTouchMult: 1.05, waveConcentration: 1.10,
    preSoldBaseShare: 0.26, stockBackedCoverWeeks: 7.2,
    targetCoverWeeks: 5.6, targetCoverMonths: 1.29, shortLabel: 'Express',
  }),
]);

export const FASHION_BASE_TARGET_SELLABLE_WEEKS = Math.round(
  FASHION_FAMILIES.reduce((s, f) => s + f.share * f.targetCoverWeeks, 0) * 100,
) / 100;

export const FASHION_BASE_STOCK_BACKED_WEEKS = Math.round(
  (FASHION_FAMILIES.reduce((s, f) => s + f.share * (1 - f.preSoldBaseShare) * f.stockBackedCoverWeeks, 0)
    / FASHION_FAMILIES.reduce((s, f) => s + f.share * (1 - f.preSoldBaseShare), 0)) * 100,
) / 100;

export const DOMAIN_COVER_POLICIES = frz({
  consumer_goods: frz({
    domainId: 'consumer_goods',
    initOnHandMonths: 0.72,
    initNonMoverUnits: 0,
    baseTargetSellableWeeks: 3.4,
    tailFragmentationExtraWeeks: 0,
    minHealthyWos: 2.2,
    bestInClassMaxWos: 3.6,
    maxHealthyWos: 4.8,
    explosionWos: 6.5,
    airNeedAvailWos: 3.8,
    airGuardAvailWos: 4.0,
    airWasteAvailWos: 4.2,
    gateCapUnits: 22_000,
    gateCapLabel: '22k',
    healthyCarryUnits: 22_000,
    botMarkdownOnHandUnits: 42_000,
    overhangWarnUnits: 4_000,
    wcCapEur: 2_350_000,
    wcCapLabel: '€2.35M',
    healthyBandLabel: '2.2–4.8w',
  }),
  fashion_house: frz({
    domainId: 'fashion_house',
    initOnHandMonths: 3.10,
    initNonMoverUnits: 22_000,
    preSoldDwellWeeks: FASHION_PRESOLD_DWELL_WEEKS,
    baseStockBackedWeeks: FASHION_BASE_STOCK_BACKED_WEEKS,
    tailFragStockBackedWeeks: 4.8,
    baseTargetSellableWeeks: FASHION_BASE_TARGET_SELLABLE_WEEKS,
    tailFragmentationExtraWeeks: 3.1,
    minHealthyWos: 7.0,
    bestInClassMaxWos: 10.4,
    maxHealthyWos: 14.2,
    explosionWos: 16.5,
    airNeedAvailWos: 8.0,
    airGuardAvailWos: 9.5,
    airWasteAvailWos: 10.0,
    gateCapUnits: 140_000,
    gateCapLabel: '140k',
    healthyCarryUnits: 92_000,
    botMarkdownOnHandUnits: 132_000,
    overhangWarnUnits: 6_000,
    wcCapEur: 3_950_000,
    wcCapLabel: '€3.95M',
    healthyBandLabel: '8–14w (8–10w best-in-class)',
  }),
});

export const DOMAIN_LOGISTICS_PROFILES = frz({
  consumer_goods: frz({
    domainId: 'consumer_goods',
    unitMassKg: 1.60,
    airChargeableKg: 1.75,
    unitsPerFeu: 4_300,
    designUnitsPerPallet: 18,
    oceanFreightEur: 0.85,
    airFreightEur: 6.75,
    minAirRateEur: 3.50,
    airBridgeDiscountScale: 1.0,
    nearshoreFreightPremEur: 2.40,
    threePlOverflowFeeEur: 2.25,
    transferFeeEur: 1.05,
    overtimeFeeEur: 3.10,
    oceanKgCo2ePerUnit: 0.444,
    airKgCo2ePerUnit: 9.12,
    nearshoreKgCo2ePerUnit: 1.15,
    carbonCorridorCapTonnes: 82,
    carbonCorridorWarnTonnes: 74,
    annualWacc: 0.085,
    holdingFeePerUnitMo: 0.22,
  }),
  fashion_house: frz({
    domainId: 'fashion_house',
    unitMassKg: 0.52,
    airChargeableKg: 0.68,
    unitsPerFeu: 15_500,
    designUnitsPerPallet: 480,
    oceanFreightEur: 0.26,
    airFreightEur: 2.95,
    minAirRateEur: 1.60,
    airBridgeDiscountScale: 0.45,
    nearshoreFreightPremEur: 1.65,
    threePlOverflowFeeEur: 0,
    transferFeeEur: 0.45,
    overtimeFeeEur: 2.70,
    oceanKgCo2ePerUnit: 0.24,
    airKgCo2ePerUnit: 3.95,
    nearshoreKgCo2ePerUnit: 0.42,
    carbonCorridorCapTonnes: 36,
    carbonCorridorWarnTonnes: 32,
    annualWacc: 0.085,
    holdingFeePerUnitMo: 0.10,
  }),
});

export const FASHION_HUBS = frz([
  frz({ id: 'north', name: 'Automated Hub', capUnits: 52_000 }),
  frz({ id: 'central', name: 'Manual Overflow Site', capUnits: 28_000 }),
]);

export const FASHION_STAKEHOLDERS = frz([
  frz({ id: 'sales_vp', name: 'Fast-Trend Brand Director', familyId: 'hero', historicalBiasPct: 14.0, historicalFvaPp: -2.8, trustWeight: 0.38 }),
  frz({ id: 'ecom_lead', name: 'Wholesale / Main Brand Director', familyId: 'seasonal', historicalBiasPct: 3.0, historicalFvaPp: 3.2, trustWeight: 0.34 }),
  frz({ id: 'ka_dir', name: 'Core / Denim Brand Director', familyId: 'core', historicalBiasPct: -5.0, historicalFvaPp: -0.8, trustWeight: 0.28 }),
]);

export const FASHION_SHOCK_DECK = frz({
  aw_weather_delay: mkShock(
    'aw_weather_delay', 'Warm Autumn Weather Delay', '-14% Sep / AW Shift', 'risk',
    0, 0.86, null, 1.0, 0.90, -0.08,
    'Unseasonably warm weather stalls early outerwear sell-through, shifting AW demand later while incoming main-collection cartons crowd warehouse bins.',
    [
      mkOpt('hold_aw_stock', 'Hold AW Stock in Overflow', 'Preserve full ticket prices; accept softer early sell-through and 0.90× hub space.',
        { demandMult: 0.86, promoBoost: -0.08, hubCapMult: 0.90, warehouseFactorSet: 1.25 }),
      mkOpt('early_aw_promo', 'Targeted Early-Season Promo', 'Invest €75k in wholesale & digital push to lift sell-through back to 95% of plan.',
        { demandMult: 0.95, cashDeltaEur: -75_000, promoBoost: 0.06, hubCapMult: 0.95 }),
      mkOpt('defer_main_wave', 'Stagger Main-Collection Inbound', 'Pay €65k supplier deferral fee to trim 12,000 units from the imminent ocean arrival.',
        { demandMult: 0.86, cashDeltaEur: -65_000, trimPipelineUnits: 12_000, hubCapMult: 0.96 }),
    ],
  ),
  aw_wholesale_wave: mkShock(
    'aw_wholesale_wave', 'Wholesale Pre-Order Surge', '+28% Wave Spike', 'warn',
    0, 1.28, null, 0.95, 0.88, 0.14,
    'Key retail accounts bring forward AW pre-order drops into the same shipping window, testing Automated Hub wave-speed capacity.',
    [
      mkOpt('absorb_reactive', 'Run Automated Hub Flat-Out', 'Push peak wave through Automated Hub and spill excess to reactive manual overflow.',
        { demandMult: 1.28, hubCapMult: 0.88, promoBoost: 0.14 }),
      mkOpt('proactive_manual_split', 'Pre-Stage Wholesale at Manual Site', 'Pay €90k staging fee to protect Automated Hub wave flow and keep 0.97× hub speed.',
        { demandMult: 1.24, cashDeltaEur: -90_000, hubCapMult: 0.97, promoBoost: 0.10 }),
      mkOpt('stagger_retail_drops', 'Stagger Account Delivery Windows', 'Phase non-tier-1 drops by two weeks; moderates demand peak to +18% with cleaner flow.',
        { demandMult: 1.18, hubCapMult: 1.0, promoBoost: 0.06 }),
    ],
  ),
  ss_cold_spring: mkShock(
    'ss_cold_spring', 'Late Cold Spring Shift', '-18% SS Start', 'warn',
    0, 0.82, null, 1.0, 0.92, -0.06,
    'Prolonged spring chill slows lightwear and denim reorders while leftover AW non-movers still occupy Manual Overflow Site racking.',
    [
      mkOpt('protect_ss_margin', 'Hold Full Price & Wait', 'Avoid early discounts; carry slower stock into late spring with tighter bin space.',
        { demandMult: 0.82, hubCapMult: 0.92, promoBoost: -0.06 }),
      mkOpt('clear_tail_now', 'Proactive Outlet Clearance', 'Spend €60k on partner-channel clearance to move slow stock and free 0.99× space.',
        { demandMult: 0.91, cashDeltaEur: -60_000, hubCapMult: 0.99, promoBoost: 0.05 }),
    ],
  ),
  fashion_scope3_audit: mkShock(
    'fashion_scope3_audit', 'Scope 3 & Circularity Crunch', '€135 / tCO₂e', 'risk',
    2, 1.0, 135, 0.94, 1.0, 0,
    'Stricter apparel Scope 3 reporting and recycled-fiber checks push carbon tariffs to €135/tCO₂e and tighten fast-trend air-freight budgets.',
    [
      mkOpt('absorb_scope3_fee', 'Pay Spot Carbon Allowances', 'Absorb €135/tCO₂e immediately across all ocean and express air replenishments.',
        { carbonPriceSet: 135, carbonPriceEur: 135, leadTimeDelta: 2, factoryCapMult: 0.94 }),
      mkOpt('green_corridor_cert', 'Book Low-Carbon Air & Ocean', 'Pre-fund €105k certified bio-bunker & SAF book to cut air intensity 25% at €118/t.',
        { carbonPriceSet: 118, carbonPriceEur: 118, airDistanceScale: 0.75, cashDeltaEur: -105_000, factoryCapMult: 0.96 }),
      mkOpt('nearshore_core_shift', 'Shift Core Capsule Nearshore', 'Pay €120k mill reservation to trim transit noise and soften carbon price to €122/t.',
        { carbonPriceSet: 122, carbonPriceEur: 122, leadTimeDelta: -3, cashDeltaEur: -120_000, factoryCapMult: 0.98 }),
    ],
  ),
  eta_sawtooth_slip: mkShock(
    'eta_sawtooth_slip', 'Port vs. Warehouse ETA Sawtooth Slip', '+12d Port→WH Slip', 'warn',
    0, 1.0, null, 1.0, 1.0, 0,
    'Sea POs looked on-time for M0 on carrier/port ETA, then slipped 10–14 days at port/customs into M+1—dipping M0 arrivals and creating an M+1 receiving/overflow spike.',
    [
      mkOpt('accept_sawtooth', 'Accept Sawtooth Re-Phase', 'Let 28% of M0 ocean arrivals slip into M+1; zero fee, M+1 hub capacity 0.88×.',
        { delayArrivalsShare: 0.28, nextMonthHubCapMult: 0.88, cashDeltaEur: 0 }),
      mkOpt('customs_drayage_expedite', 'Expedite Customs & Drayage', 'Pay €52k priority gate & drayage to cap slip at 10% and keep M+1 hub at 0.96×.',
        { delayArrivalsShare: 0.10, nextMonthHubCapMult: 0.96, cashDeltaEur: -52_000 }),
      mkOpt('pre_divert_manual_wave', 'Pre-Divert Spill to Manual Site', 'Pay €28k pre-booking to divert 18% delayed tail smoothly (+12% proactive offload boost, 0.94× M+1 cap).',
        { delayArrivalsShare: 0.18, nextMonthHubCapMult: 0.94, cashDeltaEur: -28_000, proactiveOffloadBoostPct: 12 }),
    ],
  ),
});

export const FASHION_SCENARIOS = frz([
  frz({
    id: 'fashion_balanced', shortId: 'f_balanced', domainId: 'fashion_house',
    name: 'Balanced FY (Aug–Jul)',
    subtitle: 'Dual AW/SS peaks with a wholesale pre-order wave and late cold spring shift.',
    difficulty: 'Standard', defaultSeed: 2027, baseLeadTimeDays: 36, baseVolatility: 20, baseCarbonPriceEur: 88,
    shocksByMonth: frz({ 3: 'aw_wholesale_wave', 8: 'ss_cold_spring' }),
  }),
  frz({
    id: 'fashion_weather_delay', shortId: 'f_weather', domainId: 'fashion_house',
    name: 'Warm Autumn & Late-Arrival Cliff',
    subtitle: 'Delayed autumn sell-through collides with ocean rerouting and a late cold spring.',
    difficulty: 'Hard', defaultSeed: 4108, baseLeadTimeDays: 38, baseVolatility: 24, baseCarbonPriceEur: 90,
    shocksByMonth: frz({ 1: 'aw_weather_delay', 4: 'red_sea_reroute', 9: 'ss_cold_spring' }),
  }),
  frz({
    id: 'fashion_peak_overflow', shortId: 'f_overflow', domainId: 'fashion_house',
    name: 'AW Wholesale Wave & Non-Mover Crunch',
    subtitle: 'Heavy AW wholesale surge meets port congestion and winter non-mover overhang.',
    difficulty: 'Hard', defaultSeed: 7305, baseLeadTimeDays: 36, baseVolatility: 26, baseCarbonPriceEur: 90,
    shocksByMonth: frz({ 2: 'aw_wholesale_wave', 6: 'port_congestion', 10: 'q4_forecast_miss' }),
  }),
  frz({
    id: 'fashion_margin_trap', shortId: 'f_margin', domainId: 'fashion_house',
    name: 'High-Margin Illusion & Scope 3 Cap',
    subtitle: '62% face gross margin eroded by express air, Scope 3 tariffs, and manual overflow.',
    difficulty: 'Expert', defaultSeed: 9120, baseLeadTimeDays: 40, baseVolatility: 24, baseCarbonPriceEur: 108,
    shocksByMonth: frz({ 2: 'fashion_scope3_audit', 5: 'aw_weather_delay', 8: 'red_sea_reroute' }),
  }),
]);

const SEAT_IDS = frz(['portfolio', 'sales', 'operations', 'logistics', 'customer']);
const mkRat = (id, label, text) => frz({ id, label, text });
const mkSeat = (id, seatNum, stageNum, title, shortTitle, ownedKeys, leversSummary, mandate, blindSpotSummary, rationales) =>
  frz({ id, seatNum, stageNum, title, shortTitle, ownedKeys: frz(ownedKeys), leversSummary, mandate, blindSpotSummary, rationales: frz(rationales) });
const attachIter = (obj) => {
  Object.defineProperty(obj, Symbol.iterator, {
    value: function* iterateSeats() { for (const k of SEAT_IDS) yield obj[k]; },
    enumerable: false,
  });
  return frz(obj);
};

export const FASHION_ROLEPLAY_SEATS = attachIter({
  portfolio: mkSeat('portfolio', 1, 1, 'Assortment & Brand Tail', 'Brand Tail',
    ['tailCutPct', 'npiGate', 'prepackRatio'],
    '100k SKU Tail Cut · Capsule Gate · Pre-Pack Mode',
    'Trim the 90/10 style tail across houses without starving core replenishment or hero drops',
    'Does not see Automated Hub wave-speed spills or Manual Overflow Site non-mover rent', [
      mkRat('protect_breadth', 'Defend Style Breadth', 'Keeping broad multi-brand assortments to maximize wholesale showroom options'),
      mkRat('prune_noise', 'Cut 22% Long-Tail', 'Rationalizing low-velocity style-colorways to shrink non-movers and forecast noise'),
      mkRat('phase_capsule', 'Phase Trend Drops', 'Staging fast-trend capsules into top doors to calm upstream flow'),
    ]),
  sales: mkSeat('sales', 2, 3, 'Brand Margin & Demand VP', 'Brand Demand',
    ['modelId', 'salesWeightPct', 'autoDebias', 'markdownAction'],
    'Forecast Model · Brand Weight % · Auto-Debias · Clearance',
    'Balance high face gross margin (~62%) against realistic weather-adjusted sell-through',
    'Does not see reactive 6.0× manual overflow charges or late-arrival non-mover cliffs', [
      mkRat('chase_upside', 'Back Brand Ambition', 'Backing brand director growth targets and full-price AW/SS margin plans'),
      mkRat('debias_guard', 'Debiased Sell-Through', 'Anchoring on Ensemble baseline with Auto-Debias to filter brand optimism'),
      mkRat('clear_overhang', 'Proactive Clearance', 'Running disciplined Jan/Jul clearance before stock traps manual racking'),
    ]),
  operations: mkSeat('operations', 3, 4, 'Supply & Flow Planning Lead', 'Flow Planning',
    ['opsResponseId', 'pullForwardPct'],
    'Capacity Response · Wave Pull-Forward %',
    'Smooth NOOS, Main & Express inbound waves so Automated Hub throughput stays inside budget',
    'Does not see wholesale OTIF chargeback cliffs or hidden express-air Scope 3 leakage', [
      mkRat('guard_cogs', 'Hold Shift Budget', 'Protecting regular-shift cost baseline and rationing excess surge'),
      mkRat('flex_for_peak', 'Unlock Flex Capacity', 'Funding weekend shifts & 3PL flex to absorb peak wholesale drops'),
      mkRat('smooth_early', 'Smooth Pre-Build', 'Pulling NOOS & Core replenishment forward ahead of AW/SS peaks'),
    ]),
  logistics: mkSeat('logistics', 4, 4, 'Network & Hub Logistics Lead', 'Flow & Hubs',
    ['airChasePct', 'hubShiftPct', 'shockOptionId'],
    'Express Air % · Manual Pre-Offload % · Shock Response',
    'Proactively pre-stage wholesale waves at 4.0× instead of triggering 6.0× reactive overflow',
    'Does not see brand director bias or true all-in pocket margin after hidden leakage', [
      mkRat('bridge_transit', 'Express Air Rescue', 'Chasing late-arriving trend drops with express air within freight allowance'),
      mkRat('hold_green_cap', 'Guard Scope 3 Cap', 'Clamping express air to defend Scope 3 carbon targets across brands'),
      mkRat('rebalance_dcs', 'Proactive Manual Split', 'Pre-staging AW wholesale volume at Manual Overflow Site before wave bind'),
    ]),
  customer: mkSeat('customer', 5, 5, 'IBP Finance & Clearance Controller', 'IBP Finance',
    ['customerPolicy', 'customerPriorities'],
    'Channel Allocation · All-In Margin & Clearance Guard',
    'Convert high face gross margin into real all-in EBT by protecting key accounts & clearing tail stock',
    'Sees upstream mill & manual overflow bottlenecks only after inbound waves arrive', [
      mkRat('shield_ka_sla', 'Protect Wholesale SLA', 'Defending 95% key-account OTIF floors ahead of discretionary channels'),
      mkRat('maximize_pocket_lp', 'All-In Margin LP', 'Optimizing net pocket contribution net of overflow, Scope 3 & markdowns'),
      mkRat('prioritize_d2c_cash', 'Fast D2C Cash / Parity', 'Prioritizing quick-pay direct cash or equal pro-rata allocation'),
    ]),
});

export const DOMAIN_PACKS = frz({
  consumer_goods: frz({
    id: 'consumer_goods', label: 'Consumer Goods', shortLabel: 'Consumer Goods',
    fiscalLabel: 'Calendar Year (Jan–Dec)', monthNames: MONTH_NAMES,
    seasonalityWeights: SEASONALITY_WEIGHTS, annualBaseUnits: ANNUAL_BASE_UNITS,
    baseSkuCount: 1200, paretoLabel: '80/20', families: FAMILIES,
    hubs: DEFAULT_HUBS, stakeholders: STAKEHOLDERS,
  }),
  fashion_house: frz({
    id: 'fashion_house', label: 'Multi-Brand Fashion House', shortLabel: 'Fashion House',
    fiscalLabel: 'Fiscal Year (Aug–Jul)', monthNames: FASHION_MONTH_NAMES,
    seasonalityWeights: FASHION_SEASONALITY_WEIGHTS, annualBaseUnits: FASHION_ANNUAL_BASE_UNITS,
    baseSkuCount: FASHION_BASE_SKU_COUNT, paretoLabel: '90/10', families: FASHION_FAMILIES,
    hubs: FASHION_HUBS, stakeholders: FASHION_STAKEHOLDERS, shockDeck: FASHION_SHOCK_DECK,
    scenarios: FASHION_SCENARIOS, roleplaySeats: FASHION_ROLEPLAY_SEATS,
  }),
});

export function isFashionScenario(id) {
  return String(id || '').startsWith('fashion_');
}

export function resolveDomainId({ domainId, scenarioId } = {}) {
  return domainId === 'fashion_house' || isFashionScenario(scenarioId) ? 'fashion_house' : 'consumer_goods';
}

export function getDomainPack(idOrDomain) {
  return DOMAIN_PACKS[idOrDomain === 'fashion_house' || isFashionScenario(idOrDomain) ? 'fashion_house' : 'consumer_goods'];
}

export function getDomainWeightedCogs(idOrDomain = 'consumer_goods') {
  const fams = getDomainPack(idOrDomain).families;
  return Math.round(fams.reduce((s, f) => s + f.share * f.cogsEur, 0) * 100) / 100;
}

export function getDomainCoverPolicy(idOrDomain = 'consumer_goods') {
  const key = idOrDomain === 'fashion_house' || isFashionScenario(idOrDomain) ? 'fashion_house' : 'consumer_goods';
  return DOMAIN_COVER_POLICIES[key];
}

export function getDomainLogisticsProfile(idOrDomain = 'consumer_goods') {
  const rawId = typeof idOrDomain === 'object' && idOrDomain ? (idOrDomain.domainId ?? idOrDomain.id) : idOrDomain;
  const key = rawId === 'fashion_house' || isFashionScenario(rawId) ? 'fashion_house' : 'consumer_goods';
  return DOMAIN_LOGISTICS_PROFILES[key];
}
