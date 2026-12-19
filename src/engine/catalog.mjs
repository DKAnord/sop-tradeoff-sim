/**
 * Generic consumer-goods planning catalog & structural capacities.
 */

export const MONTH_NAMES = Object.freeze([
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]);

export const ANNUAL_BASE_UNITS = 600_000;

/** 12 monthly weights summing strictly to 12.0. */
export const SEASONALITY_WEIGHTS = Object.freeze([
  0.72, 0.70, 0.86, 0.94, 1.04, 1.08,
  0.96, 1.00, 1.12, 1.14, 1.24, 1.20,
]);

export const GLEC_FACTORS = Object.freeze({
  oceanKgPerUnit: 0.444,
  airKgPerUnit: 9.12,
  nearshoreKgPerUnit: 1.15,
});

export const DEFAULT_HUBS = Object.freeze([
  Object.freeze({ id: 'north', name: 'North Hub DC', capUnits: 52_000 }),
  Object.freeze({ id: 'central', name: 'Central Hub DC', capUnits: 46_000 }),
]);

export const FACTORY_REGULAR_CAP = 58_000;
export const FACTORY_OVERTIME_CAP = 72_000;

export const FAMILY_IDS = Object.freeze(['core', 'seasonal', 'hero']);

export const FAMILIES = Object.freeze([
  Object.freeze({
    id: 'core',
    name: 'Core Essentials',
    share: 0.44,
    aspEur: 32,
    cogsEur: 14.5,
    vol: 0.10,
    markdownLoss: 0.25,
  }),
  Object.freeze({
    id: 'seasonal',
    name: 'Seasonal Line',
    share: 0.36,
    aspEur: 44,
    cogsEur: 19.5,
    vol: 0.24,
    markdownLoss: 0.55,
  }),
  Object.freeze({
    id: 'hero',
    name: 'Hero Launches',
    share: 0.20,
    aspEur: 58,
    cogsEur: 23.0,
    vol: 0.36,
    markdownLoss: 0.65,
  }),
]);

export const FAMILY_BY_ID = Object.freeze(
  Object.fromEntries(FAMILIES.map((family) => [family.id, family])),
);

export const CHANNELS = Object.freeze([
  Object.freeze({ id: 'd2c', name: 'D2C E-Com', share: 0.42, marginMult: 1.12 }),
  Object.freeze({ id: 'wholesale', name: 'Wholesale', share: 0.34, marginMult: 0.90 }),
  Object.freeze({ id: 'retail', name: 'Retail Stores', share: 0.24, marginMult: 1.00 }),
]);

export const CHANNEL_BY_ID = Object.freeze(
  Object.fromEntries(CHANNELS.map((channel) => [channel.id, channel])),
);

export const STAKEHOLDERS = Object.freeze([
  Object.freeze({
    id: 'sales_vp',
    name: 'VP Retail & Wholesale',
    familyId: 'hero',
    historicalBiasPct: 12.5,
    historicalFvaPp: -2.4,
    trustWeight: 0.40,
  }),
  Object.freeze({
    id: 'ecom_lead',
    name: 'Head of D2C E-Com',
    familyId: 'seasonal',
    historicalBiasPct: 2.8,
    historicalFvaPp: 3.6,
    trustWeight: 0.35,
  }),
  Object.freeze({
    id: 'ka_dir',
    name: 'Key Account Lead',
    familyId: 'core',
    historicalBiasPct: -6.5,
    historicalFvaPp: -1.1,
    trustWeight: 0.25,
  }),
]);

export const STAKEHOLDER_BY_ID = Object.freeze(
  Object.fromEntries(STAKEHOLDERS.map((person) => [person.id, person])),
);
