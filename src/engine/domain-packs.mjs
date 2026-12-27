/**
 * ChainCraft — Domain Packs (Consumer Goods & Multi-Brand Fashion House)
 * Clean-room industry configurations decoupled from core simulation formulas.
 */

import { defineSeat, rationale, freezeSeatMap } from './seat-rules.mjs';
import {
  ANNUAL_BASE_UNITS, DEFAULT_HUBS, FAMILIES, FAMILY_BY_ID,
  MONTH_NAMES, SEASONALITY_WEIGHTS, STAKEHOLDERS,
} from './catalog.mjs';

const frz = Object.freeze;
export const shockOption = (id, label, detail, effects) => frz({ id, label, detail, effects: frz(effects) });

// Neutral effects are implicit in the catalog. Consumers always receive a complete shock.
export function defineShockDeck(entries) {
  return frz(Object.fromEntries(Object.entries(entries).map(([id, shock]) => [id, frz({
    id, leadTimeDelta: 0, demandMult: 1, carbonPriceEur: null, factoryCapMult: 1, hubCapMult: 1, promoBoost: 0,
    ...shock, options: frz(shock.options),
  })])));
}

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

const FASHION_BASE_TARGET_SELLABLE_WEEKS = Math.round(
  FASHION_FAMILIES.reduce((s, f) => s + f.share * f.targetCoverWeeks, 0) * 100,
) / 100;

const FASHION_BASE_STOCK_BACKED_WEEKS = Math.round(
  (FASHION_FAMILIES.reduce((s, f) => s + f.share * (1 - f.preSoldBaseShare) * f.stockBackedCoverWeeks, 0)
    / FASHION_FAMILIES.reduce((s, f) => s + f.share * (1 - f.preSoldBaseShare), 0)) * 100,
) / 100;

const DOMAIN_COVER_POLICIES = frz({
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

const DOMAIN_LOGISTICS_PROFILES = frz({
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
    threePlOverflowFeeEur: 2.75,
    transferFeeEur: 0.45,
    overtimeFeeEur: 2.70,
    oceanKgCo2ePerUnit: 0.17,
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

export const FASHION_SHOCK_DECK = defineShockDeck({
  aw_weather_delay: {
    title: 'Warm Autumn Weather Delay', badge: '-14% Sep / AW Shift', severity: 'risk',
    demandMult: 0.86, hubCapMult: 0.9, promoBoost: -0.08,
    summary: 'Unseasonably warm weather stalls early outerwear sell-through, shifting AW demand later while incoming main-collection cartons crowd warehouse bins.',
    options: [
      shockOption('hold_aw_stock', 'Hold AW Stock in Overflow', 'Preserve full ticket prices; accept softer early sell-through and 0.90× hub space.',
        { demandMult: 0.86, promoBoost: -0.08, hubCapMult: 0.9, warehouseFactorSet: 1.25 }),
      shockOption('early_aw_promo', 'Targeted Early-Season Promo', 'Invest €75k in wholesale & digital push to lift sell-through back to 95% of plan.',
        { demandMult: 0.95, cashDeltaEur: -75_000, promoBoost: 0.06, hubCapMult: 0.95 }),
      shockOption('defer_main_wave', 'Stagger Main-Collection Inbound', 'Pay €65k supplier deferral fee to trim 12,000 units from the imminent ocean arrival.',
        { demandMult: 0.86, cashDeltaEur: -65_000, trimPipelineUnits: 12_000, hubCapMult: 0.96 }),
    ],
  },
  aw_wholesale_wave: {
    title: 'Wholesale Pre-Order Surge', badge: '+28% Wave Spike', severity: 'warn',
    demandMult: 1.28, factoryCapMult: 0.95, hubCapMult: 0.88, promoBoost: 0.14,
    summary: 'Key retail accounts bring forward AW pre-order drops into the same shipping window, testing Automated Hub wave-speed capacity.',
    options: [
      shockOption('absorb_reactive', 'Run Automated Hub Flat-Out', 'Push peak wave through Automated Hub and spill excess to reactive manual overflow.',
        { demandMult: 1.28, hubCapMult: 0.88, promoBoost: 0.14 }),
      shockOption('proactive_manual_split', 'Pre-Stage Wholesale at Manual Site', 'Pay €90k staging fee to protect Automated Hub wave flow and keep 0.97× hub speed.',
        { demandMult: 1.24, cashDeltaEur: -90_000, hubCapMult: 0.97, promoBoost: 0.1 }),
      shockOption('stagger_retail_drops', 'Stagger Account Delivery Windows', 'Phase non-tier-1 drops by two weeks; moderates demand peak to +18% with cleaner flow.',
        { demandMult: 1.18, hubCapMult: 1, promoBoost: 0.06 }),
    ],
  },
  ss_cold_spring: {
    title: 'Late Cold Spring Shift', badge: '-18% SS Start', severity: 'warn',
    demandMult: 0.82, hubCapMult: 0.92, promoBoost: -0.06,
    summary: 'Prolonged spring chill slows lightwear and denim reorders while leftover AW non-movers still occupy Manual Overflow Site racking.',
    options: [
      shockOption('protect_ss_margin', 'Hold Full Price & Wait', 'Avoid early discounts; carry slower stock into late spring with tighter bin space.',
        { demandMult: 0.82, hubCapMult: 0.92, promoBoost: -0.06 }),
      shockOption('clear_tail_now', 'Proactive Outlet Clearance', 'Spend €60k on partner-channel clearance to move slow stock and free 0.99× space.',
        { demandMult: 0.91, cashDeltaEur: -60_000, hubCapMult: 0.99, promoBoost: 0.05 }),
    ],
  },
  fashion_scope3_audit: {
    title: 'Scope 3 & Circularity Crunch', badge: '€135 / tCO₂e', severity: 'risk',
    leadTimeDelta: 2, carbonPriceEur: 135, factoryCapMult: 0.94,
    summary: 'Stricter apparel Scope 3 reporting and recycled-fiber checks push carbon tariffs to €135/tCO₂e and tighten fast-trend air-freight budgets.',
    options: [
      shockOption('absorb_scope3_fee', 'Pay Spot Carbon Allowances', 'Absorb €135/tCO₂e immediately across all ocean and express air replenishments.',
        { carbonPriceSet: 135, carbonPriceEur: 135, leadTimeDelta: 2, factoryCapMult: 0.94 }),
      shockOption('green_corridor_cert', 'Book Low-Carbon Air & Ocean', 'Pre-fund €105k 4-month certificate book (capped air tonnage, -15% ocean bio-bunker) at €118/t.',
        { carbonPriceSet: 118, carbonPriceEur: 118, airDistanceScale: 0.75, oceanEmissionScale: 0.85, safMonths: 4, safAirCapUnits: 45_000, cashDeltaEur: -105_000, factoryCapMult: 0.96 }),
      shockOption('nearshore_core_shift', 'Shift Core Capsule Nearshore', 'Pay €120k mill reservation to trim transit noise and soften carbon price to €122/t.',
        { carbonPriceSet: 122, carbonPriceEur: 122, leadTimeDelta: -3, cashDeltaEur: -120_000, factoryCapMult: 0.98 }),
    ],
  },
  eta_sawtooth_slip: {
    title: 'Port vs. Warehouse ETA Sawtooth Slip', badge: '+12d Port→WH Slip', severity: 'warn',
    summary: 'Sea POs looked on-time for M0 on carrier/port ETA, then slipped 10–14 days at port/customs into M+1—dipping M0 arrivals and creating an M+1 receiving/overflow spike.',
    options: [
      shockOption('accept_sawtooth', 'Accept Sawtooth Re-Phase', 'Let 28% of M0 ocean arrivals slip into M+1; zero fee, M+1 hub capacity 0.88×.',
        { delayArrivalsShare: 0.28, nextMonthHubCapMult: 0.88, cashDeltaEur: 0 }),
      shockOption('customs_drayage_expedite', 'Expedite Customs & Drayage', 'Pay €52k priority gate & drayage to cap slip at 10% and keep M+1 hub at 0.96×.',
        { delayArrivalsShare: 0.1, nextMonthHubCapMult: 0.96, cashDeltaEur: -52_000 }),
      shockOption('pre_divert_manual_wave', 'Pre-Divert Spill to Manual Site', 'Pay €28k pre-booking to divert 18% delayed tail smoothly (+12% proactive offload boost, 0.94× M+1 cap).',
        { delayArrivalsShare: 0.18, nextMonthHubCapMult: 0.94, cashDeltaEur: -28_000, proactiveOffloadBoostPct: 12 }),
    ],
  },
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
    shocksByMonth: frz({ 1: 'aw_weather_delay', 3: 'fashion_scope3_audit', 8: 'red_sea_reroute' }),
  }),
]);

export const FASHION_ROLEPLAY_SEATS = freezeSeatMap({
  portfolio: defineSeat('portfolio', 1, 1, 'Assortment planning', 'Assortment',
    ['tailCutPct', 'npiGate', 'prepackRatio'],
    'Product range · New launches · Packing · Clearance',
    'Free up warehouse space without cutting a style that could take off.',
    'Ask Logistics how much it costs to keep slow stock and handle extra volume.', [
      rationale('protect_breadth', 'Keep variety', 'Keep a wide choice of styles for wholesale customers.'),
      rationale('prune_noise', 'Reduce handling', 'Remove slow sellers to simplify picking and storage.'),
      rationale('phase_capsule', 'Stage the launch', 'Test new styles in selected stores before a full launch.'),
    ]),
  sales: defineSeat('sales', 2, 3, 'Sales and demand', 'Sales',
    ['modelId', 'salesWeightPct', 'autoDebias', 'markdownAction'],
    'Forecast model · Sales estimate · Bias adjustment · Pricing',
    'Agree on a sales forecast and price that reflect the orders you expect to win.',
    'Ask Logistics how much extra volume the automated hub can handle.', [
      rationale('chase_upside', 'Expect growth', 'Give the sales team’s latest order signals more weight.'),
      rationale('debias_guard', 'Limit optimism', 'Reduce the effect of past optimism in sales forecasts.'),
      rationale('clear_overhang', 'Release cash', 'Move unsold stock before the end of the season.'),
    ]),
  operations: defineSeat('operations', 3, 4, 'Operations planning', 'Operations',
    ['opsResponseId', 'pullForwardPct'],
    'Capacity · Production timing',
    'Protect delivery dates and decide whether extra shifts are worth the cost.',
    'Ask Finance which accounts would face penalties for late delivery.', [
      rationale('guard_cogs', 'Protect budget', 'Keep production within the regular shift budget.'),
      rationale('flex_for_peak', 'Add capacity', 'Pay for extra capacity to protect peak deliveries.'),
      rationale('smooth_early', 'Start earlier', 'Make core products early to free up capacity for the peak.'),
    ]),
  logistics: defineSeat('logistics', 4, 4, 'Logistics and distribution', 'Logistics',
    ['airChasePct', 'hubShiftPct', 'shockOptionId'],
    'Air freight · Warehouse routing · Disruptions',
    'Balance the cost of routing orders early against more expensive last-minute handling.',
    'Ask Sales how much of the expected volume is already confirmed.', [
      rationale('bridge_transit', 'Protect delivery', 'Use air freight to protect delivery dates.'),
      rationale('hold_green_cap', 'Limit emissions', 'Keep products on ocean freight to limit emissions.'),
      rationale('rebalance_dcs', 'Route early', 'Send wholesale orders to the manual site before the peak.'),
    ]),
  customer: defineSeat('customer', 5, 5, 'Finance and key accounts', 'Finance',
    ['customerPolicy', 'customerPriorities'],
    'Customer allocation · Channel priorities',
    'Decide who gets scarce stock. Weigh margin and cash against delivery commitments.',
    'Ask Operations how much stock will be available for each channel.', [
      rationale('shield_ka_sla', 'Protect accounts', 'Meet delivery commitments to key accounts first.'),
      rationale('maximize_pocket_lp', 'Protect margin', 'Allocate stock where it earns the most after costs.'),
      rationale('prioritize_d2c_cash', 'Release cash', 'Favour channels that pay quickly.'),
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

const fashionById = frz(Object.fromEntries(FASHION_FAMILIES.map(f => [f.id, f])));
export const getDomainFamMap = domainId => domainId === 'fashion_house' ? fashionById : FAMILY_BY_ID;

const averageCosts = Object.fromEntries(Object.values(DOMAIN_PACKS).map(({ id, families }) => [
  id, families.reduce((sum, f) => sum + f.share * f.cogsEur, 0),
]));

// Vintage error costs use the unrounded average, while monthly accounting uses cents.
export const getAvgUnitCogs = domainId => averageCosts[getDomainPack(domainId).id];
export const getDomainWeightedCogs = domainId => Math.round(getAvgUnitCogs(domainId) * 100) / 100;

/**
 * Unified markdown / clearance unit loss curve shared by Stage 1 tail exits
 * and Fashion proactive non-mover clearance.
 */
export function computeMarkdownUnitLossEur(discountOffListPct = 60, isFashion = false) {
  const avgList = isFashion ? 45.53 : 42.20;
  const avgCogs = getDomainWeightedCogs(isFashion ? 'fashion_house' : 'consumer_goods');
  const disc = Math.max(0, Math.min(95, Number(discountOffListPct) || 0));
  const netWholesaleFactor = 0.68;
  const handlingEur = 1.40;
  const raw = avgCogs - (avgList * (1 - disc / 100) * netWholesaleFactor - handlingEur);
  return Math.round(Math.max(1.50, raw) * 100) / 100;
}

export function getDomainCoverPolicy(idOrDomain = 'consumer_goods') {
  return DOMAIN_COVER_POLICIES[getDomainPack(idOrDomain).id];
}

export function getDomainLogisticsProfile(idOrDomain = 'consumer_goods') {
  const rawId = typeof idOrDomain === 'object' && idOrDomain ? (idOrDomain.domainId ?? idOrDomain.id) : idOrDomain;
  return DOMAIN_LOGISTICS_PROFILES[getDomainPack(rawId).id];
}
