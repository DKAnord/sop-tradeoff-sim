/**
 * ChainCraft — Stage 1 Portfolio, Assortment Rationalization & NPI Gate Engine
 * Models an 80/20 consumer-goods SKU Pareto curve (1,200 baseline SKUs),
 * halo substitution decay, factory changeover & DC pallet slot relief,
 * forecast WAPE noise reduction, NPI launch gates, and pre-pack standardization.
 */

import { ANNUAL_BASE_UNITS, FAMILIES, FAMILY_IDS } from './catalog.mjs';
import { FASHION_BASE_SKU_COUNT, getDomainWeightedCogs } from './domain-packs.mjs';
import { clamp, createRng, round } from './rng.mjs';

export const BASE_SKU_COUNT = 1200;
export const SKU_REINTRO_MAX_PCT_PER_MO = 4;
export const SKU_REINTRO_FEE_PER_PCT_EUR = 2_500;
export const PREPACK_SWITCH_FEE_EUR = 6_500;
export const NPI_RELAUNCH_FEE_EUR = 8_000;
export const TAIL_EXIT_PACES = Object.freeze(['instant_1m', 'phased_2m', 'runout_3m']);
export const TAIL_EXIT_CATALOG = Object.freeze({
  instant_1m: Object.freeze({
    id: 'instant_1m', label: '1-Mo Fire Sale (-90% off list)', shortLabel: '1-Mo (-90%)',
    months: 1, discountOffListPct: 90, recoveryOfListFrac: 0.10,
    summary: 'Immediate cut next cycle; deep clearance dump clears stock in 1 month at heavy write-off.',
  }),
  phased_2m: Object.freeze({
    id: 'phased_2m', label: '2-Mo Outlet Exit (-70% off list)', shortLabel: '2-Mo (-70%)',
    months: 2, discountOffListPct: 70, recoveryOfListFrac: 0.30,
    summary: 'Balanced 2-month outlet exit; spreads operational relief and cuts markdown loss sharply.',
  }),
  runout_3m: Object.freeze({
    id: 'runout_3m', label: '3-Mo Managed Run-Out (-60% off list)', shortLabel: '3-Mo (-60%)',
    months: 3, discountOffListPct: 60, recoveryOfListFrac: 0.40,
    summary: 'Gradual 3-month sell-down recovers max margin while phasing capacity relief evenly.',
  }),
});

export function computeTailExitUnitLossEur(paceId, isFashion = false) {
  const pace = TAIL_EXIT_CATALOG[paceId] || TAIL_EXIT_CATALOG.phased_2m;
  const avgList = isFashion ? 45.53 : 42.20;
  const avgCogs = getDomainWeightedCogs(isFashion ? 'fashion_house' : 'consumer_goods');
  return round(Math.max(1.20, avgCogs - avgList * pace.recoveryOfListFrac + 1.40), 2);
}

const SLEEPER_UNIT_MARGIN_EUR = 19.5;
const SLEEPER_TITLES = Object.freeze([
  'Merino Travel Zip',
  'Storm-Shell Parka',
  'Nordic Fleece Capsule',
  'Linen Resort Set',
  'Thermal Knit Beanie',
  'Heritage Canvas Tote',
]);

export const NPI_GATES = Object.freeze(['full_launch', 'phased_focus', 'defer_hold']);

export const NPI_CATALOG = Object.freeze({
  full_launch: Object.freeze({
    id: 'full_launch',
    label: 'Full Hero Capsule Launch',
    shortLabel: 'Full Launch',
    summary: 'Full hero capsule release across all doors; maximum top-line reach with standard specialty material and setup load.',
    heroDemandMult: 1.00,
    seasonalCannibalMult: 1.00,
    tier2MaterialMult: 1.10,
    changeoverLoadMult: 1.05,
    aspMixDeltaEur: 0,
    liquidationRiskMult: 1.08,
    trustDelta: 0.5,
  }),
  phased_focus: Object.freeze({
    id: 'phased_focus',
    label: 'Phased Top-Doors Drop',
    shortLabel: 'Phased Top-Doors',
    summary: 'Concentrate hero drop into high-velocity flagship doors; lifts realized ASP mix and eases specialty material & setups.',
    heroDemandMult: 0.93,
    seasonalCannibalMult: 1.02,
    tier2MaterialMult: 0.96,
    changeoverLoadMult: 0.96,
    aspMixDeltaEur: 0.45,
    liquidationRiskMult: 0.86,
    trustDelta: 0,
  }),
  defer_hold: Object.freeze({
    id: 'defer_hold',
    label: 'Defer NPI & Protect Core',
    shortLabel: 'Defer NPI',
    summary: 'Hold non-essential capsule styles to shield core replenishment and relieve upstream material and factory line pressure.',
    heroDemandMult: 0.78,
    seasonalCannibalMult: 1.04,
    tier2MaterialMult: 0.84,
    changeoverLoadMult: 0.91,
    aspMixDeltaEur: -0.60,
    liquidationRiskMult: 0.68,
    trustDelta: -2.0,
  }),
});

export const PREPACK_MODES = Object.freeze(['flexible_eaches', 'balanced_packs', 'strict_prepack']);

export const PREPACK_CATALOG = Object.freeze({
  flexible_eaches: Object.freeze({
    id: 'flexible_eaches',
    label: 'Flexible Single-Piece Eaches',
    shortLabel: 'Flexible Eaches',
    summary: 'Allow unrestricted break-pack single-piece picking; lifts small-order conversion at +18% DC wave labor.',
    pickLaborMult: 1.18,
    handlingDeltaPerUnitEur: 0.48,
    demandConversionMult: 1.015,
  }),
  balanced_packs: Object.freeze({
    id: 'balanced_packs',
    label: 'Balanced Case & Eaches',
    shortLabel: 'Balanced Packs',
    summary: 'Standard case-pack replenishment for wholesale accounts with single-piece picking reserved for direct orders.',
    pickLaborMult: 1.00,
    handlingDeltaPerUnitEur: 0,
    demandConversionMult: 1.00,
  }),
  strict_prepack: Object.freeze({
    id: 'strict_prepack',
    label: 'Strict Master-Carton Pre-Pack',
    shortLabel: 'Strict Pre-Pack',
    summary: 'Enforce master-carton multiples across accounts; cuts DC pick-pack labor by 22% with minor small-buyer friction.',
    pickLaborMult: 0.78,
    handlingDeltaPerUnitEur: -0.58,
    demandConversionMult: 0.988,
  }),
});

const PARETO_CUT_POINTS = Object.freeze([0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40]);
const MAX_COMPLEXITY_SAVED_EUR = 44_000;
const HILL_P = 2.65;
const HILL_K = 13.8;
const HILL_NORM_35 = (35 ** HILL_P) / ((35 ** HILL_P) + (HILL_K ** HILL_P));

const FASHION_MAX_COMPLEXITY_SAVED_EUR = 62_000;
const FASHION_HILL_P = 2.4;
const FASHION_HILL_K = 18.0;
const FASHION_HILL_NORM_35 = (35 ** FASHION_HILL_P) / ((35 ** FASHION_HILL_P) + (FASHION_HILL_K ** FASHION_HILL_P));

/** Share-weighted tail exposure weights (0.44*0.55 + 0.36*1.15 + 0.20*1.72 === 1.000). */
const FAMILY_TAIL_LOSS_WEIGHT = Object.freeze({
  core: 0.55,
  seasonal: 1.15,
  hero: 1.72,
});

const DEFAULT_MONTHLY_BY_FAMILY = Object.freeze(
  Object.fromEntries(FAMILIES.map((f) => [f.id, Math.round((ANNUAL_BASE_UNITS / 12) * f.share)])),
);

function computeTailPoint(cutPct, isFashion = false) {
  const baseCount = isFashion ? FASHION_BASE_SKU_COUNT : BASE_SKU_COUNT;
  const x = clamp(Number(cutPct) || 0, 0, 40);
  const prunedSkuCount = Math.round(baseCount * (x / 100));
  const activeSkuCount = baseCount - prunedSkuCount;
  if (x <= 0) {
    return {
      activeSkuCount, prunedSkuCount: 0, grossPrunedSharePct: 0, substitutedSharePct: 0,
      lostDemandSharePct: 0, netDemandRetentionMult: 1.0, complexityFrac: 0, complexityCostSavedEur: 0,
    };
  }

  const rawGross = isFashion
    ? 0.032 * x + 6.4 * ((x / 35) ** 2.35)
    : 0.065 * x + 13.225 * ((x / 35) ** 1.90);
  const subRate = isFashion
    ? clamp(0.74 - 0.44 * (Math.max(0, (x - 20) / 15) ** 1.15), 0.24, 0.74)
    : clamp(0.68 - 0.36 * (Math.max(0, (x - 18) / 17) ** 1.15), 0.18, 0.68);
  const grossPrunedSharePct = round(rawGross, 2);
  const substitutedSharePct = round(rawGross * subRate, 2);
  const lostDemandSharePct = round(Math.max(0, grossPrunedSharePct - substitutedSharePct), 2);
  const netDemandRetentionMult = round(1 - (grossPrunedSharePct - substitutedSharePct) / 100, 4);

  const effX = Math.min(35, x);
  const p = isFashion ? FASHION_HILL_P : HILL_P;
  const k = isFashion ? FASHION_HILL_K : HILL_K;
  const norm35 = isFashion ? FASHION_HILL_NORM_35 : HILL_NORM_35;
  const maxSaved = isFashion ? FASHION_MAX_COMPLEXITY_SAVED_EUR : MAX_COMPLEXITY_SAVED_EUR;
  const rawHill = (effX ** p) / ((effX ** p) + (k ** p));
  const complexityFrac = clamp(rawHill / norm35, 0, 1);
  const complexityCostSavedEur = Math.round(maxSaved * complexityFrac);

  return {
    activeSkuCount, prunedSkuCount, grossPrunedSharePct, substitutedSharePct,
    lostDemandSharePct, netDemandRetentionMult, complexityFrac, complexityCostSavedEur,
  };
}

function resolveMonthlyUnits(baseDemandByFamily) {
  if (!baseDemandByFamily || typeof baseDemandByFamily !== 'object') {
    return ANNUAL_BASE_UNITS / 12;
  }
  let sum = 0;
  for (const fid of FAMILY_IDS) {
    const v = Number(baseDemandByFamily[fid]);
    if (Number.isFinite(v) && v > 0) sum += v;
  }
  return sum > 0 ? clamp(sum, 20_000, 120_000) : ANNUAL_BASE_UNITS / 12;
}

function buildSleeperSchedule(seed, isFashion = false) {
  const rng = createRng((Math.trunc(Number(seed)) ^ 0x51ee7) >>> 0);
  const waveCount = rng() < 0.55 ? 3 : 2;
  const monthPool = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (let i = monthPool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [monthPool[i], monthPool[j]] = [monthPool[j], monthPool[i]];
  }
  const waveMonths = monthPool.slice(0, waveCount).sort((a, b) => a - b);
  const titlePool = [...SLEEPER_TITLES];
  for (let i = titlePool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [titlePool[i], titlePool[j]] = [titlePool[j], titlePool[i]];
  }
  return waveMonths.map((month, idx) => {
    const bucket = rng();
    const rawThresh = bucket < 0.14
      ? 9 + Math.floor(rng() * 5)
      : bucket < 0.42
        ? 14 + Math.floor(rng() * 7)
        : 21 + Math.floor(rng() * 14);
    const cutThresholdPct = isFashion ? Math.min(34, rawThresh + 10) : rawThresh;
    const baseUnits = Math.round(1_400 + rng() * 1_600);
    return {
      monthIdx: month,
      title: titlePool[idx % titlePool.length],
      cutThresholdPct,
      baseUnits,
    };
  });
}

/**
 * Pure deterministic helper evaluating ex-ante sleeper miss risk and seeded
 * "Missed Breakout Sleeper" wave outcomes for a given month.
 * @param {object} [params]
 * @returns {object}
 */
export function evaluateSleeperBreakout({
  seed = null,
  monthIdx = 0,
  scenarioId = 'balanced_year',
  tailCutPct = 0,
  priorCommittedCutPct = 0,
  domainId = 'consumer_goods',
} = {}) {
  const isFashion = domainId === 'fashion_house' || String(scenarioId || '').startsWith('fashion_');
  const cleanCutPct = round(clamp(Number(tailCutPct ?? 0), 0, 35), 2);
  const cleanPrior = round(clamp(Number(priorCommittedCutPct ?? 0), 0, 35), 2);
  const minAllowedTailCutPct = Math.max(0, round(cleanPrior - SKU_REINTRO_MAX_PCT_PER_MO, 2));
  const safeThresh = isFashion ? 28 : 18;
  const baseSlope = isFashion ? 0.55 : 0.9;
  const excessSlope = isFashion ? 2.4 : 2.8;
  const sleeperMissRiskPct = round(clamp(
    cleanCutPct <= 0 ? 0 : (cleanCutPct <= safeThresh
      ? baseSlope * cleanCutPct
      : baseSlope * safeThresh + excessSlope * (cleanCutPct - safeThresh)),
    0,
    72,
  ), 1);

  const hasSeed = seed !== null && seed !== undefined && seed !== '' && Number.isFinite(Number(seed));
  const m = Math.trunc(Number(monthIdx ?? 0));
  if (!hasSeed || !Number.isFinite(m) || m <= 0 || m > 11) {
    return {
      occurred: false,
      captured: false,
      title: null,
      cutThresholdPct: null,
      lostUnits: 0,
      missedMarginEur: 0,
      capturedUnits: 0,
      bonusMarginEur: 0,
      lockedOutByPriorCut: false,
      sleeperMissRiskPct,
    };
  }

  const wave = buildSleeperSchedule(seed, isFashion).find((w) => w.monthIdx === m);
  if (!wave) {
    return {
      occurred: false,
      captured: false,
      title: null,
      cutThresholdPct: null,
      lostUnits: 0,
      missedMarginEur: 0,
      capturedUnits: 0,
      bonusMarginEur: 0,
      lockedOutByPriorCut: false,
      sleeperMissRiskPct,
    };
  }

  if (cleanCutPct >= wave.cutThresholdPct) {
    const depthBoost = 1 + clamp((cleanCutPct - wave.cutThresholdPct) / 20, 0, 0.45);
    const lostUnits = Math.round(clamp(wave.baseUnits * depthBoost, 1_400, 4_200));
    return {
      occurred: true,
      captured: false,
      title: wave.title,
      cutThresholdPct: wave.cutThresholdPct,
      lostUnits,
      missedMarginEur: Math.round(lostUnits * SLEEPER_UNIT_MARGIN_EUR),
      capturedUnits: 0,
      bonusMarginEur: 0,
      lockedOutByPriorCut: minAllowedTailCutPct >= wave.cutThresholdPct,
      sleeperMissRiskPct,
    };
  }

  const capturedUnits = Math.round(wave.baseUnits * 0.55);
  return {
    occurred: true,
    captured: true,
    title: wave.title,
    cutThresholdPct: wave.cutThresholdPct,
    lostUnits: 0,
    missedMarginEur: 0,
    capturedUnits,
    bonusMarginEur: Math.round(capturedUnits * SLEEPER_UNIT_MARGIN_EUR),
    lockedOutByPriorCut: false,
    sleeperMissRiskPct,
  };
}

function sanitizeExitQueue(queue) {
  if (!Array.isArray(queue) || !queue.length) return [];
  return queue.reduce((out, raw) => {
    const monthsLeft = Math.trunc(Number(raw?.monthsLeft));
    const remainingCutPct = round(Math.max(0, Number(raw?.remainingCutPct) || 0), 2);
    if (!raw || !Number.isFinite(monthsLeft) || monthsLeft < 1 || remainingCutPct <= 0) return out;
    const paceId = TAIL_EXIT_PACES.includes(raw.paceId) ? raw.paceId : 'phased_2m';
    out.push({
      paceId, stepCutPct: round(Math.max(0, Number(raw.stepCutPct) || remainingCutPct / monthsLeft), 2),
      remainingCutPct, monthsLeft, unitsPerMo: Math.max(0, Math.round(Number(raw.unitsPerMo) || 0)),
      writeOffPerMoEur: Math.max(0, Math.round(Number(raw.writeOffPerMoEur) || 0)),
      discountOffListPct: Math.round(Number(raw.discountOffListPct) || TAIL_EXIT_CATALOG[paceId].discountOffListPct),
    });
    return out;
  }, []);
}

function resolveTailTransition({ rawCutPct, cleanPrior, paceId, priorExitQueue, isFashion }) {
  const queue = sanitizeExitQueue(priorExitQueue), pace = TAIL_EXIT_CATALOG[paceId] || TAIL_EXIT_CATALOG.phased_2m;
  const pendingBeforePct = round(queue.reduce((s, t) => s + t.remainingCutPct, 0), 2);
  const plannedBeforePct = round(clamp(cleanPrior + pendingBeforePct, 0, 35), 2);
  const minAllowedTailCutPct = pendingBeforePct > 0 ? plannedBeforePct : Math.max(0, round(cleanPrior - SKU_REINTRO_MAX_PCT_PER_MO, 2));
  const targetTailCutPct = round(clamp(Math.max(minAllowedTailCutPct, rawCutPct), 0, 35), 2);
  let completedThisMonthCutPct = 0, tailExitUnits = 0, tailExitWriteOffEur = 0, newCutPct = 0;
  const nextExitQueue = [];
  for (const t of queue) {
    const stepCut = t.monthsLeft <= 1 ? t.remainingCutPct : round(Math.min(t.remainingCutPct, t.stepCutPct), 2);
    completedThisMonthCutPct = round(completedThisMonthCutPct + stepCut, 2);
    tailExitUnits += t.unitsPerMo; tailExitWriteOffEur += t.writeOffPerMoEur;
    const remAfter = round(Math.max(0, t.remainingCutPct - stepCut), 2);
    if (t.monthsLeft > 1 && remAfter > 0) nextExitQueue.push({ ...t, remainingCutPct: remAfter, monthsLeft: t.monthsLeft - 1 });
  }
  if (targetTailCutPct > plannedBeforePct) {
    newCutPct = round(targetTailCutPct - plannedBeforePct, 2);
    const dGross = Math.max(0, computeTailPoint(targetTailCutPct, isFashion).grossPrunedSharePct - computeTailPoint(plannedBeforePct, isFashion).grossPrunedSharePct);
    const newUnits = Math.round((ANNUAL_BASE_UNITS / 12) * (dGross / 100) * (isFashion ? 3.4 : 2.6));
    const totalLoss = Math.round(newUnits * computeTailExitUnitLossEur(pace.id, isFashion));
    const step1Cut = pace.months <= 1 ? newCutPct : round(newCutPct / pace.months, 2);
    const step1Units = pace.months <= 1 ? newUnits : Math.round(newUnits / pace.months);
    const step1Loss = pace.months <= 1 ? totalLoss : Math.round(totalLoss / pace.months);
    completedThisMonthCutPct = round(completedThisMonthCutPct + step1Cut, 2);
    tailExitUnits += step1Units; tailExitWriteOffEur += step1Loss;
    const remMo = pace.months - 1, remCut = round(Math.max(0, newCutPct - step1Cut), 2);
    if (remMo > 0 && remCut > 0) {
      nextExitQueue.push({
        paceId: pace.id, stepCutPct: step1Cut, remainingCutPct: remCut, monthsLeft: remMo,
        unitsPerMo: Math.round((newUnits - step1Units) / remMo),
        writeOffPerMoEur: Math.round((totalLoss - step1Loss) / remMo), discountOffListPct: pace.discountOffListPct,
      });
    }
  }
  const reintroPct = pendingBeforePct === 0 ? Math.max(0, round(cleanPrior - targetTailCutPct, 2)) : 0;
  const effectiveTailCutPct = round(clamp(cleanPrior + completedThisMonthCutPct - reintroPct, 0, 35), 2);
  return {
    minAllowedTailCutPct, targetTailCutPct, effectiveTailCutPct, reintroPct, newCutPct,
    pendingExitCutPct: round(nextExitQueue.reduce((s, t) => s + t.remainingCutPct, 0), 2),
    tailExitUnits, tailExitWriteOffEur,
    futureExitWriteOffEur: Math.round(nextExitQueue.reduce((s, t) => s + t.writeOffPerMoEur * t.monthsLeft, 0)),
    nextExitQueue,
  };
}

/** Evaluates Stage 1 Portfolio & SKU Rationalization policy (legacy-safe when tailExitPace is null). */
export function evaluatePortfolioPolicy({
  tailCutPct = 0, npiGate = 'full_launch', prepackRatio = 'balanced_packs', baseDemandByFamily = null,
  priorCommittedCutPct = 0, seed = null, monthIdx = 0, scenarioId = 'balanced_year', domainId = 'consumer_goods',
  tailExitPace = null, priorExitQueue = null, priorPrepackRatio = null, priorNpiGate = null,
} = {}) {
  const isFashion = domainId === 'fashion_house';
  const baseSkuCount = isFashion ? FASHION_BASE_SKU_COUNT : BASE_SKU_COUNT;
  const paretoLabel = isFashion ? '90/10' : '80/20';
  const cleanNpiGate = NPI_GATES.includes(npiGate) ? npiGate : 'full_launch';
  const cleanPrepack = PREPACK_MODES.includes(prepackRatio) ? prepackRatio : 'balanced_packs';
  const cleanPrior = round(clamp(Number(priorCommittedCutPct ?? 0), 0, 35), 2);
  const rawCutPct = round(clamp(Number(tailCutPct ?? 0), 0, 35), 2);
  const hasExitMode = (tailExitPace !== null && tailExitPace !== undefined && tailExitPace !== '')
    || (Array.isArray(priorExitQueue) && priorExitQueue.length > 0);
  const cleanExitPace = TAIL_EXIT_PACES.includes(tailExitPace) ? tailExitPace : 'phased_2m';
  const tailExitMeta = TAIL_EXIT_CATALOG[cleanExitPace];
  const tr = hasExitMode
    ? resolveTailTransition({ rawCutPct, cleanPrior, paceId: cleanExitPace, priorExitQueue, isFashion })
    : (() => {
      const minA = Math.max(0, round(cleanPrior - SKU_REINTRO_MAX_PCT_PER_MO, 2));
      const eff = round(clamp(Math.max(minA, rawCutPct), 0, 35), 2);
      return {
        minAllowedTailCutPct: minA, targetTailCutPct: eff, effectiveTailCutPct: eff,
        reintroPct: Math.max(0, round(cleanPrior - eff, 2)), newCutPct: 0, pendingExitCutPct: 0,
        tailExitUnits: 0, tailExitWriteOffEur: 0, futureExitWriteOffEur: 0, nextExitQueue: [],
      };
    })();
  const { minAllowedTailCutPct, targetTailCutPct, effectiveTailCutPct: cleanCutPct, reintroPct } = tr;
  const { newCutPct, pendingExitCutPct, tailExitUnits, tailExitWriteOffEur, futureExitWriteOffEur, nextExitQueue } = tr;
  const reintroSetupFeeEur = Math.round(reintroPct * SKU_REINTRO_FEE_PER_PCT_EUR);
  const policySwitchFeeEur = (priorPrepackRatio && PREPACK_MODES.includes(priorPrepackRatio) && cleanPrepack !== priorPrepackRatio ? PREPACK_SWITCH_FEE_EUR : 0)
    + (priorNpiGate === 'defer_hold' && cleanNpiGate === 'full_launch' ? NPI_RELAUNCH_FEE_EUR : 0);
  const sleeper = evaluateSleeperBreakout({ seed, monthIdx, scenarioId, tailCutPct: cleanCutPct, priorCommittedCutPct: cleanPrior, domainId });
  const npiMeta = NPI_CATALOG[cleanNpiGate];
  const prepackMeta = PREPACK_CATALOG[cleanPrepack];
  const tail = computeTailPoint(cleanCutPct, isFashion);
  const steadyComplexitySavedEur = computeTailPoint(targetTailCutPct, isFashion).complexityCostSavedEur;
  const priorComplexitySavedEur = computeTailPoint(cleanPrior, isFashion).complexityCostSavedEur;

  const lostFrac = tail.lostDemandSharePct / 100;
  const convMult = prepackMeta.demandConversionMult;
  const familyDemandMultipliers = {
    core: round(clamp(1 - FAMILY_TAIL_LOSS_WEIGHT.core * lostFrac, 0.5, 1.2) * convMult, 4),
    seasonal: round(
      clamp(1 - FAMILY_TAIL_LOSS_WEIGHT.seasonal * lostFrac, 0.5, 1.2) * npiMeta.seasonalCannibalMult * convMult,
      4,
    ),
    hero: round(
      clamp(1 - FAMILY_TAIL_LOSS_WEIGHT.hero * lostFrac, 0.4, 1.2) * npiMeta.heroDemandMult * convMult,
      4,
    ),
  };

  const sourceDemand = baseDemandByFamily && typeof baseDemandByFamily === 'object'
    ? baseDemandByFamily
    : DEFAULT_MONTHLY_BY_FAMILY;
  const adjustedDemandByFamily = {};
  for (const fid of FAMILY_IDS) {
    const baseUnits = Math.max(0, Number(sourceDemand[fid]) || 0);
    adjustedDemandByFamily[fid] = Math.max(0, Math.round(baseUnits * familyDemandMultipliers[fid]));
  }

  const setupCoeff = isFashion ? 0.11 : 0.085;
  const palletCoeff = isFashion ? 0.15 : 0.11;
  const wapeCoeff = isFashion ? -1.55 : -1.15;
  const liqCoeff = isFashion ? 0.24 : 0.16;
  const optLow = isFashion ? 18 : 12;
  const optHigh = isFashion ? 30 : 20;

  const tailSetupRelief = cleanCutPct <= 0 ? 1.0 : 1 + setupCoeff * ((cleanCutPct / 35) ** 0.82);
  const npiSetupRelief = NPI_CATALOG.full_launch.changeoverLoadMult / npiMeta.changeoverLoadMult;
  const factoryCapReliefMult = round(tailSetupRelief * npiSetupRelief, 4);
  const palletCapReliefMult = cleanCutPct <= 0 ? 1.0 : round(1 + palletCoeff * ((cleanCutPct / 35) ** 0.85), 4);

  const wapeDeltaPp = cleanCutPct <= 0 ? 0 : round(wapeCoeff * ((cleanCutPct / 35) ** 0.78), 2);
  const tailLiqRelief = cleanCutPct <= 0 ? 1.0 : 1 - liqCoeff * ((cleanCutPct / 35) ** 0.85);
  const liquidationRiskMult = round(npiMeta.liquidationRiskMult * tailLiqRelief, 4);

  const assortmentPenalty = cleanCutPct <= optHigh
    ? 0
    : -5.5 * (((cleanCutPct - optHigh) / (isFashion ? 10 : 15)) ** 1.35);
  const trustDelta = round(npiMeta.trustDelta + assortmentPenalty, 2);
  const sweetSpotStatus = cleanCutPct < optLow ? 'under_pruned' : cleanCutPct <= optHigh ? 'optimal_zone' : 'over_pruned';

  const monthlyUnits = resolveMonthlyUnits(baseDemandByFamily);
  const unitTailContributionEur = (isFashion ? 24.5 : 20.4) + npiMeta.aspMixDeltaEur * 0.4;
  const carryMaxEur = isFashion ? 14_000 : 8_000;
  const paretoCurve = PARETO_CUT_POINTS.map((cutPct) => {
    const pt = computeTailPoint(cutPct, isFashion);
    const deadStockCarrySavedEur = carryMaxEur * pt.complexityFrac;
    const lostMarginEur = (pt.lostDemandSharePct / 100) * monthlyUnits * unitTailContributionEur;
    return {
      cutPct,
      activeSkus: pt.activeSkuCount,
      revRetainedPct: round(pt.netDemandRetentionMult * 100, 2),
      complexitySavedPct: round(pt.complexityFrac * 100, 1),
      netMonthlyValueEur: Math.round(pt.complexityCostSavedEur + deadStockCarrySavedEur - lostMarginEur),
      isOptimalZone: cutPct >= optLow && cutPct <= optHigh,
    };
  });

  return {
    baseSkuCount,
    paretoLabel,
    tailCutPct: cleanCutPct,
    targetTailCutPct,
    tailExitPace: cleanExitPace,
    tailExitMeta,
    newCutPct,
    pendingExitCutPct,
    tailExitUnits,
    tailExitWriteOffEur,
    futureExitWriteOffEur,
    nextExitQueue,
    policySwitchFeeEur,
    steadyComplexitySavedEur,
    priorComplexitySavedEur,
    priorCommittedCutPct: cleanPrior,
    minAllowedTailCutPct,
    reintroPct,
    reintroSetupFeeEur,
    sleeperMissRiskPct: sleeper.sleeperMissRiskPct,
    npiGate: cleanNpiGate,
    prepackRatio: cleanPrepack,
    npiMeta,
    prepackMeta,
    activeSkuCount: tail.activeSkuCount,
    prunedSkuCount: tail.prunedSkuCount,
    grossPrunedSharePct: tail.grossPrunedSharePct,
    substitutedSharePct: tail.substitutedSharePct,
    lostDemandSharePct: tail.lostDemandSharePct,
    netDemandRetentionMult: tail.netDemandRetentionMult,
    familyDemandMultipliers,
    adjustedDemandByFamily,
    factoryCapReliefMult,
    palletCapReliefMult,
    pickLaborMult: prepackMeta.pickLaborMult,
    handlingDeltaPerUnitEur: prepackMeta.handlingDeltaPerUnitEur,
    tier2MaterialMult: npiMeta.tier2MaterialMult,
    wapeDeltaPp,
    aspMixDeltaEur: npiMeta.aspMixDeltaEur,
    liquidationRiskMult,
    complexityCostSavedEur: tail.complexityCostSavedEur,
    trustDelta,
    sweetSpotStatus,
    paretoCurve,
  };
}
