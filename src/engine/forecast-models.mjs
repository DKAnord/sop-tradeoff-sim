/**
 * Statistical Forecast Model Fit Arena (zero dependencies).
 * Implements Seasonal Naive, Holt-Winters ETS, Damped-Trend ETS,
 * Driver Regression (Ridge OLS), and Inverse-WAPE Ensemble with
 * value-weighted (€) Score%, cumulative risk-horizon backtesting, and non-additive P10-P90.
 */
import {
  ANNUAL_BASE_UNITS,
  FAMILIES,
  FAMILY_IDS,
  MONTH_NAMES,
  SEASONALITY_WEIGHTS,
} from './catalog.mjs';
import { getDomainPack } from './domain-packs.mjs';
import {
  computeNonAdditiveP90,
  computePortfolioValueMetrics,
  computeProbabilisticScores,
  computeUnitMetrics,
} from './forecast-metrics.mjs';
import { clamp, createRng, round } from './rng.mjs';

export const MODEL_IDS = Object.freeze(['naive', 'ets', 'damped', 'ml_driver', 'ensemble']);

export const MODEL_CATALOG = Object.freeze({
  naive: Object.freeze({
    id: 'naive',
    name: 'Seasonal Naive',
    shortName: 'Naive',
    description: 'Repeats the prior-year observation for the same calendar month as benchmark.',
  }),
  ets: Object.freeze({
    id: 'ets',
    name: 'Holt-Winters ETS',
    shortName: 'ETS',
    description: 'Additive level & trend with multiplicative 12-month seasonality smoothing and grid tuning.',
  }),
  damped: Object.freeze({
    id: 'damped',
    name: 'Damped-Trend ETS',
    shortName: 'Damped',
    description: 'Attenuates trend extrapolation via Gardner-McKenzie damping to prevent overshoot.',
  }),
  ml_driver: Object.freeze({
    id: 'ml_driver',
    name: 'Driver Regression (Ridge OLS)',
    shortName: 'Ridge OLS',
    description: 'Regularized Ridge OLS driver regression on promo intensity, macro index, price elasticity, and lag demand.',
  }),
  ensemble: Object.freeze({
    id: 'ensemble',
    name: 'Inverse-WAPE Ensemble',
    shortName: 'Ensemble',
    description: 'Backtest-weighted blend of ETS, Damped Trend, and Driver Regression (Ridge OLS) models.',
  }),
});

export const FAMILY_DRIVERS = Object.freeze({
  core: { trendMonthly: 0.005, promoLift: 0.24, macroLift: 0.09, priceElast: -0.65 },
  seasonal: { trendMonthly: 0.008, promoLift: 0.38, macroLift: 0.14, priceElast: -0.95 },
  hero: { trendMonthly: 0.011, promoLift: 0.46, macroLift: 0.18, priceElast: -1.15 },
});

const DEFAULT_PROMO = (m) => (m === 10 || m === 11 ? 0.50 : m === 4 || m === 5 || m === 8 ? 0.28 : 0.08);
const wrapMonth = (m) => ((Math.trunc(m) % 12) + 12) % 12;

function gaussian(rng) {
  return Math.sqrt(-2 * Math.log(Math.max(1e-7, rng()))) * Math.cos(2 * Math.PI * rng());
}

/**
 * Generates 24 months of realistic demand history with causal driver features.
 */
export function generateDemandHistory(seed = 2026, volatilityPct = 18, domainId = 'consumer_goods') {
  const isFashion = domainId === 'fashion_house';
  const pack = isFashion ? getDomainPack('fashion_house') : null;
  const families = isFashion ? pack.families : FAMILIES;
  const annualBase = isFashion ? pack.annualBaseUnits : ANNUAL_BASE_UNITS;
  const seasonWeights = isFashion ? pack.seasonalityWeights : SEASONALITY_WEIGHTS;
  const monthNames = isFashion ? pack.monthNames : MONTH_NAMES;
  const rng = createRng(seed);
  const volScale = clamp(volatilityPct, 4, 60) / 100;
  const result = {};

  for (const family of families) {
    const drv = FAMILY_DRIVERS[family.id];
    const baseMonthly = (annualBase / 12) * family.share;
    const sigma = volScale * (family.vol / 0.24) * 0.28;
    const series = [];

    for (let t = 0; t < 24; t++) {
      const m = t % 12;
      const promo = round(clamp(DEFAULT_PROMO(m) + (rng() - 0.35) * 0.5, 0, 1), 3);
      const macro = round(clamp(Math.sin((t + 1.5) * 0.72) * 0.7 + gaussian(rng) * 0.35, -1.5, 1.5), 3);
      const priceIdx = round(clamp(1.0 - promo * 0.08 + (rng() - 0.5) * 0.05, 0.88, 1.12), 3);
      const trendMult = 1 + drv.trendMonthly * (t - 12);
      const driverMult = 1 + drv.promoLift * promo + drv.macroLift * macro + drv.priceElast * (priceIdx - 1);
      const noiseMult = clamp(1 + gaussian(rng) * sigma, 0.58, 1.52);
      const units = Math.max(500, Math.round(baseMonthly * seasonWeights[m] * trendMult * driverMult * noiseMult));

      series.push({ t, monthIdx: m, label: `${monthNames[m]} Y${Math.floor(t / 12) + 1}`, units, promo, macro, priceIdx });
    }
    result[family.id] = series;
  }
  return result;
}

function estimateSeasonals(series, baseWeights = SEASONALITY_WEIGHTS) {
  const sums = new Array(12).fill(0);
  const counts = new Array(12).fill(0);
  const mean = series.reduce((a, pt) => a + pt.units, 0) / Math.max(1, series.length);
  for (let i = 0; i < series.length; i++) {
    const m = series[i].monthIdx ?? (i % 12);
    sums[m] += series[i].units / Math.max(1, mean);
    counts[m] += 1;
  }
  const raw = sums.map((s, m) => {
    const obsMean = counts[m] > 0 ? s / counts[m] : baseWeights[m];
    const shrink = counts[m] / (counts[m] + 1.0);
    return Math.max(0.25, shrink * obsMean + (1 - shrink) * baseWeights[m]);
  });
  const sMean = raw.reduce((a, b) => a + b, 0) / 12;
  return raw.map((s) => s / Math.max(0.01, sMean));
}

function fitHoltWinters(series, alpha, beta, gamma, phi = 1.0, baseWeights = SEASONALITY_WEIGHTS) {
  const n = series.length;
  if (n === 0) return { level: 1000, trend: 0, season: baseWeights.slice(), sse: 0 };
  const season = estimateSeasonals(series, baseWeights);
  const des = series.map((pt, idx) => pt.units / Math.max(0.2, season[pt.monthIdx ?? (idx % 12)]));
  const firstLen = Math.min(12, n);
  let level = des.slice(0, firstLen).reduce((a, v) => a + v, 0) / firstLen;
  let trend = n >= 18
    ? series.slice(0, n - 12).reduce((sum, pt, i) => sum + (series[i + 12].units - pt.units) / 12, 0) / (n - 12)
    : n >= 6 ? (des[n - 1] - des[0]) / Math.max(1, n - 1) : 0;
  trend = clamp(trend, -level * 0.04, level * 0.04);

  let sse = 0;
  for (let t = 0; t < n; t++) {
    const m = series[t].monthIdx ?? (t % 12);
    const prevS = Math.max(0.2, season[m]);
    const dampedT = phi * trend;
    const err = series[t].units - Math.max(1, (level + dampedT) * prevS);
    if (t >= 3) sse += err * err;

    const nextLevel = Math.max(1, alpha * (series[t].units / prevS) + (1 - alpha) * (level + dampedT));
    const nextTrend = beta * (nextLevel - level) + (1 - beta) * dampedT;
    season[m] = clamp(gamma * (series[t].units / Math.max(1, nextLevel)) + (1 - gamma) * prevS, 0.25, 2.5);
    level = nextLevel;
    trend = clamp(nextTrend, -nextLevel * 0.08, nextLevel * 0.08);
  }
  return { level, trend, season, sse };
}

function forecastHoltWinters(series, steps, phi, startMonth, baseWeights = SEASONALITY_WEIGHTS) {
  let best = null;
  for (const a of [0.22, 0.36, 0.52]) {
    for (const b of [0.05, 0.14]) {
      for (const g of [0.15, 0.30]) {
        const fit = fitHoltWinters(series, a, b, g, phi, baseWeights);
        if (!best || fit.sse < best.sse) best = fit;
      }
    }
  }
  const out = [];
  let phiSum = 0;
  for (let h = 1; h <= steps; h++) {
    phiSum += phi === 1.0 ? 1 : phi ** h;
    const m = wrapMonth(startMonth + h - 1);
    out.push(Math.max(100, (best.level + phiSum * best.trend) * best.season[m]));
  }
  return out;
}

function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const diag = Math.abs(M[col][col]) < 1e-9 ? 1e-9 : M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

function forecastMlDriver(series, futureDrivers, baseWeights = SEASONALITY_WEIGHTS) {
  const season = estimateSeasonals(series, baseWeights);
  const n = series.length;
  const p = 5; // [intercept, tNorm, promo, macro, priceDelta]
  const meanLevel = series.reduce((a, pt) => a + pt.units, 0) / Math.max(1, n);
  const rawX = [];
  const zVals = [];

  for (let i = 0; i < n; i++) {
    const pt = series[i];
    zVals.push(pt.units / Math.max(0.2, season[pt.monthIdx ?? (i % 12)]));
    rawX.push([1, (i - n / 2) / Math.max(1, n), pt.promo ?? 0, pt.macro ?? 0, (pt.priceIdx ?? 1) - 1]);
  }

  // Standardize non-intercept features so ridge lambdas apply uniformly across scales.
  const colMean = new Array(p).fill(0);
  const colStd = new Array(p).fill(1);
  for (let k = 1; k < p; k++) {
    const mu = rawX.reduce((s, row) => s + row[k], 0) / Math.max(1, n);
    const variance = rawX.reduce((s, row) => s + (row[k] - mu) ** 2, 0) / Math.max(1, n);
    colMean[k] = mu;
    colStd[k] = Math.max(1e-3, Math.sqrt(variance));
  }

  const XtX = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty = new Array(p).fill(0);
  for (let i = 0; i < n; i++) {
    const xs = [
      1,
      (rawX[i][1] - colMean[1]) / colStd[1],
      (rawX[i][2] - colMean[2]) / colStd[2],
      (rawX[i][3] - colMean[3]) / colStd[3],
      (rawX[i][4] - colMean[4]) / colStd[4],
    ];
    const z = zVals[i];
    for (let r = 0; r < p; r++) {
      Xty[r] += xs[r] * z;
      for (let c = 0; c < p; c++) XtX[r][c] += xs[r] * xs[c];
    }
  }
  const lambdas = [0, 0.35, 0.15, 0.25, 0.6];
  for (let r = 0; r < p; r++) XtX[r][r] += lambdas[r];
  const betaStd = solveLinearSystem(XtX, Xty);

  // Convert standardized coefficients back to original feature units.
  const beta = new Array(p).fill(0);
  beta[0] = betaStd[0];
  for (let k = 1; k < p; k++) {
    beta[k] = betaStd[k] / colStd[k];
    beta[0] -= beta[k] * colMean[k];
  }

  return futureDrivers.map((fd, idx) => {
    const m = wrapMonth(fd.monthIdx ?? (n + idx));
    const x = [1, (n + idx - n / 2) / Math.max(1, n), fd.promo ?? 0, fd.macro ?? 0, (fd.priceIdx ?? 1) - 1];
    const deseasonal = x.reduce((sum, val, k) => sum + val * beta[k], 0);
    return Math.max(100, clamp(deseasonal, meanLevel * 0.4, meanLevel * 2.2) * season[m]);
  });
}

function forecastNaive(series, steps, startMonth) {
  const latestByMonth = new Array(12).fill(null);
  for (let i = 0; i < series.length; i++) {
    latestByMonth[series[i].monthIdx ?? (i % 12)] = series[i].units;
  }
  const fallback = series.length > 0 ? series[series.length - 1].units : 1000;
  return Array.from({ length: steps }, (_, idx) => {
    const m = wrapMonth(startMonth + idx);
    return Math.max(100, latestByMonth[m] ?? fallback);
  });
}

function resolveSignal(input, familyId, monthIdx, fallback) {
  if (typeof input === 'number' && Number.isFinite(input)) return input;
  if (Array.isArray(input) && Number.isFinite(input[monthIdx])) return input[monthIdx];
  if (input && typeof input === 'object') {
    const famVal = input[familyId];
    if (typeof famVal === 'number' && Number.isFinite(famVal)) return famVal;
    if (Array.isArray(famVal) && Number.isFinite(famVal[monthIdx])) return famVal[monthIdx];
  }
  return fallback;
}

function invWapeWeights(btPreds, actuals, count) {
  if (count <= 0) return { ets: 1 / 3, damped: 1 / 3, ml_driver: 1 / 3 };
  const sl = actuals.slice(0, count);
  const wE = 1 / Math.max(0.5, computeUnitMetrics(btPreds.ets.slice(0, count), sl).wapePct);
  const wD = 1 / Math.max(0.5, computeUnitMetrics(btPreds.damped.slice(0, count), sl).wapePct);
  const wM = 1 / Math.max(0.5, computeUnitMetrics(btPreds.ml_driver.slice(0, count), sl).wapePct);
  const sum = wE + wD + wM;
  return { ets: wE / sum, damped: wD / sum, ml_driver: wM / sum };
}

function backtestFamily(series, horizonMonths = 3, baseWeights = SEASONALITY_WEIGHTS) {
  const start = Math.max(12, series.length - 9);
  const actuals = [];
  const preds = { naive: [], ets: [], damped: [], ml_driver: [] };
  const cumActuals = [];
  const cumPreds = { naive: [], ets: [], damped: [], ml_driver: [] };
  for (let t = start; t < series.length; t++) {
    const train = series.slice(0, t);
    const target = series[t];
    const m = target.monthIdx ?? (t % 12);
    const canCum = t + horizonMonths <= series.length;
    const steps = canCum ? horizonMonths : 1;
    const futureDrivers = Array.from({ length: steps }, (_, s) => {
      const pt = series[t + s];
      const sm = pt.monthIdx ?? wrapMonth(m + s);
      const plannedPromo = pt.promo ?? DEFAULT_PROMO(sm);
      const macroLag1 = t > 0 ? (train[t - 1].macro ?? 0) * (0.45 ** (s + 1)) : 0;
      const macroLag12 = t + s >= 12 && t + s - 12 < train.length ? (train[t + s - 12].macro ?? 0) * 0.2 : 0;
      return { monthIdx: sm, promo: plannedPromo, macro: macroLag1 + macroLag12, priceIdx: 1.0 - plannedPromo * 0.07 };
    });
    const fN = forecastNaive(train, steps, m);
    const fE = forecastHoltWinters(train, steps, 1.0, m, baseWeights);
    const fD = forecastHoltWinters(train, steps, 0.86, m, baseWeights);
    const fM = forecastMlDriver(train, futureDrivers, baseWeights);

    actuals.push(target.units);
    preds.naive.push(fN[0]);
    preds.ets.push(fE[0]);
    preds.damped.push(fD[0]);
    preds.ml_driver.push(fM[0]);

    if (canCum) {
      let aSum = 0;
      for (let s = 0; s < horizonMonths; s++) aSum += series[t + s].units;
      cumActuals.push(aSum);
      cumPreds.naive.push(fN.reduce((a, b) => a + b, 0));
      cumPreds.ets.push(fE.reduce((a, b) => a + b, 0));
      cumPreds.damped.push(fD.reduce((a, b) => a + b, 0));
      cumPreds.ml_driver.push(fM.reduce((a, b) => a + b, 0));
    }
  }
  return { actuals, preds, cumActuals, cumPreds };
}

/**
 * Runs the 5-model forecast arena with expanding Lag-1 and cumulative risk-horizon validation.
 */
export function runForecastArena({
  historyByFamily, promoSignals, macroSignals, monthIdx = 0, volatilityPct = 18, seed = 2026,
  leadTimeDays = 34, domainId = 'consumer_goods',
} = {}) {
  const isFashion = domainId === 'fashion_house';
  const pack = isFashion ? getDomainPack('fashion_house') : null;
  const seasonWeights = isFashion ? pack.seasonalityWeights : SEASONALITY_WEIGHTS;
  const monthNames = isFashion ? pack.monthNames : MONTH_NAMES;
  const history = historyByFamily || generateDemandHistory(seed, volatilityPct, domainId);
  const startMonth = wrapMonth(monthIdx);
  const horizonMonths = clamp(Math.ceil((Number(leadTimeDays) || 34) / 30) + 1, 2, 4);
  const familyPreds = Object.fromEntries(MODEL_IDS.map((id) => [id, {}]));
  const famBtPreds = Object.fromEntries(MODEL_IDS.map((id) => [id, {}]));
  const famBtActuals = {};
  const aggPreds = Object.fromEntries(MODEL_IDS.map((id) => [id, []]));
  const cumAggPreds = Object.fromEntries(MODEL_IDS.map((id) => [id, []]));
  const stepPreds = Object.fromEntries(MODEL_IDS.map((id) => [id, []]));
  const predRowsByModel = Object.fromEntries(MODEL_IDS.map((id) => [id, []]));
  const cumPredRowsByModel = Object.fromEntries(MODEL_IDS.map((id) => [id, []]));
  const actualRows = [];
  const cumActualRows = [];
  const stepActuals = [];
  const aggActuals = [];
  const cumAggActuals = [];
  const horizonByModel = Object.fromEntries(MODEL_IDS.map((id) => [id, new Array(12).fill(0)]));
  const recentActualByMonth = new Array(12).fill(0);
  const avgActualByMonth = new Array(12).fill(0);
  const ensembleWeightsByFamily = {};

  for (const fid of FAMILY_IDS) {
    const series = history[fid] || generateDemandHistory(seed, volatilityPct, domainId)[fid];
    for (let m = 0; m < 12; m++) {
      const obs = series.filter((pt) => pt.monthIdx === m);
      recentActualByMonth[m] += obs.length ? obs[obs.length - 1].units : 0;
      avgActualByMonth[m] += obs.length ? obs.reduce((a, p) => a + p.units, 0) / obs.length : 0;
    }

    const bt = backtestFamily(series, horizonMonths, seasonWeights);
    famBtActuals[fid] = bt.actuals;
    aggActuals.push(...bt.actuals);
    cumAggActuals.push(...bt.cumActuals);
    for (let i = 0; i < bt.actuals.length; i++) {
      stepActuals[i] = (stepActuals[i] || 0) + bt.actuals[i];
      if (!actualRows[i]) actualRows[i] = {};
      actualRows[i][fid] = bt.actuals[i];
    }
    for (let j = 0; j < bt.cumActuals.length; j++) {
      if (!cumActualRows[j]) cumActualRows[j] = {};
      cumActualRows[j][fid] = bt.cumActuals[j];
    }
    for (const id of ['naive', 'ets', 'damped', 'ml_driver']) {
      famBtPreds[id][fid] = bt.preds[id];
      aggPreds[id].push(...bt.preds[id]);
      cumAggPreds[id].push(...bt.cumPreds[id]);
      for (let i = 0; i < bt.actuals.length; i++) {
        stepPreds[id][i] = (stepPreds[id][i] || 0) + bt.preds[id][i];
        if (!predRowsByModel[id][i]) predRowsByModel[id][i] = {};
        predRowsByModel[id][i][fid] = bt.preds[id][i];
      }
      for (let j = 0; j < bt.cumActuals.length; j++) {
        if (!cumPredRowsByModel[id][j]) cumPredRowsByModel[id][j] = {};
        cumPredRowsByModel[id][j][fid] = bt.cumPreds[id][j];
      }
    }

    // Strictly out-of-sample expanding weights for holdout ensemble evaluation.
    const ensBt = [];
    for (let i = 0; i < bt.actuals.length; i++) {
      const wi = invWapeWeights(bt.preds, bt.actuals, i);
      const ep = bt.preds.ets[i] * wi.ets + bt.preds.damped[i] * wi.damped + bt.preds.ml_driver[i] * wi.ml_driver;
      ensBt.push(ep);
      aggPreds.ensemble.push(ep);
      stepPreds.ensemble[i] = (stepPreds.ensemble[i] || 0) + ep;
      if (!predRowsByModel.ensemble[i]) predRowsByModel.ensemble[i] = {};
      predRowsByModel.ensemble[i][fid] = ep;
    }
    famBtPreds.ensemble[fid] = ensBt;
    for (let j = 0; j < bt.cumActuals.length; j++) {
      const wj = invWapeWeights(bt.cumPreds, bt.cumActuals, j);
      const cep = bt.cumPreds.ets[j] * wj.ets + bt.cumPreds.damped[j] * wj.damped + bt.cumPreds.ml_driver[j] * wj.ml_driver;
      cumAggPreds.ensemble.push(cep);
      if (!cumPredRowsByModel.ensemble[j]) cumPredRowsByModel.ensemble[j] = {};
      cumPredRowsByModel.ensemble[j][fid] = cep;
    }

    // Full past-holdout weights apply only to forward (unseen) 12-month forecasts.
    const w = invWapeWeights(bt.preds, bt.actuals, bt.actuals.length);
    ensembleWeightsByFamily[fid] = { ets: round(w.ets, 3), damped: round(w.damped, 3), ml_driver: round(w.ml_driver, 3) };

    const futureDrivers = Array.from({ length: 12 }, (_, step) => {
      const m = wrapMonth(startMonth + step);
      const promo = clamp(resolveSignal(promoSignals, fid, m, DEFAULT_PROMO(m)), 0, 1);
      const macro = clamp(resolveSignal(macroSignals, fid, m, 0), -1.5, 1.5);
      return { monthIdx: m, promo, macro, priceIdx: 1.0 - promo * 0.07 };
    });

    const fEts = forecastHoltWinters(series, 12, 1.0, startMonth, seasonWeights);
    const fDamped = forecastHoltWinters(series, 12, 0.86, startMonth, seasonWeights);
    const fMl = forecastMlDriver(series, futureDrivers, seasonWeights);
    const forecasts = {
      naive: forecastNaive(series, 12, startMonth), ets: fEts, damped: fDamped, ml_driver: fMl,
      ensemble: fEts.map((v, i) => v * w.ets + fDamped[i] * w.damped + fMl[i] * w.ml_driver),
    };
    for (const id of MODEL_IDS) {
      familyPreds[id][fid] = Math.round(forecasts[id][0]);
      for (let step = 0; step < 12; step++) horizonByModel[id][step] += forecasts[id][step];
    }
  }

  const naiveWape = computeUnitMetrics(aggPreds.naive, aggActuals).wapePct;
  const avgWeights = {
    ets: round(FAMILY_IDS.reduce((s, f) => s + ensembleWeightsByFamily[f].ets, 0) / FAMILY_IDS.length, 3),
    damped: round(FAMILY_IDS.reduce((s, f) => s + ensembleWeightsByFamily[f].damped, 0) / FAMILY_IDS.length, 3),
    ml_driver: round(FAMILY_IDS.reduce((s, f) => s + ensembleWeightsByFamily[f].ml_driver, 0) / FAMILY_IDS.length, 3),
  };
  const cumStepActuals = cumActualRows.map((row) => FAMILY_IDS.reduce((s, fid) => s + (row?.[fid] || 0), 0));
  const models = MODEL_IDS.map((id) => {
    const meta = MODEL_CATALOG[id];
    const stats = computeUnitMetrics(aggPreds[id], aggActuals);
    const valMetrics = computePortfolioValueMetrics(predRowsByModel[id], actualRows, 'margin', domainId);
    const cumStats = computeUnitMetrics(cumAggPreds[id], cumAggActuals);
    const cumStepPreds = cumPredRowsByModel[id].map((row) => FAMILY_IDS.reduce((s, fid) => s + (row?.[fid] || 0), 0));
    const cumTotalStats = computeUnitMetrics(cumStepPreds, cumStepActuals);
    const cumValMetrics = computePortfolioValueMetrics(cumPredRowsByModel[id], cumActualRows, 'margin', domainId);
    const forecastByFamily = { core: familyPreds[id].core, seasonal: familyPreds[id].seasonal, hero: familyPreds[id].hero };
    const totalUnits = forecastByFamily.core + forecastByFamily.seasonal + forecastByFamily.hero;

    const famRmse = {};
    const familyBands = {};
    for (const fid of FAMILY_IDS) {
      famRmse[fid] = computeUnitMetrics(famBtPreds[id][fid], famBtActuals[fid]).rmse;
      const p50 = forecastByFamily[fid];
      const fsig = Math.max(p50 * 0.045, famRmse[fid]);
      familyBands[fid] = {
        p10: Math.max(0, Math.round(p50 - 1.28155 * fsig)),
        p50,
        p90: Math.max(p50, Math.round(p50 + 1.28155 * fsig)),
      };
    }
    const nonAdd = computeNonAdditiveP90(familyBands);
    const btProbRows = stepActuals.map((actual, i) => {
      const sb = {};
      for (const fid of FAMILY_IDS) {
        const fp50 = famBtPreds[id][fid][i];
        const fsig = Math.max(fp50 * 0.045, famRmse[fid]);
        sb[fid] = { p10: Math.max(0, fp50 - 1.28155 * fsig), p50: fp50, p90: fp50 + 1.28155 * fsig };
      }
      const na = computeNonAdditiveP90(sb);
      return { actual, p10: na.p10Total, p50: na.p50Total, p90: na.p90Total };
    });
    const probScores = computeProbabilisticScores(btProbRows);

    const dnSpread = nonAdd.p50Total - nonAdd.p10Total;
    const upSpread = nonAdd.p90Total - nonAdd.p50Total;
    const bandByMonth = Array.from({ length: 12 }, (_, step) => {
      const m = wrapMonth(startMonth + step);
      const p50 = step === 0 ? totalUnits : Math.round(horizonByModel[id][step]);
      const stepScale = Math.sqrt(1 + 0.055 * step);
      const p10 = step === 0 ? nonAdd.p10Total : Math.max(0, Math.min(p50, Math.round(p50 - dnSpread * stepScale)));
      const p90 = step === 0 ? nonAdd.p90Total : Math.max(p50, Math.round(p50 + upSpread * stepScale));
      const naiveVal = Math.round(horizonByModel.naive[step]);
      return {
        monthIdx: m, label: monthNames[m], p10, p50, p90,
        actual: null, priorYrActual: Math.round(recentActualByMonth[m]), prior2YrAvg: Math.round(avgActualByMonth[m]),
        naive: naiveVal, seasonalNaive: naiveVal,
      };
    });
    const out = {
      id, name: meta.name, shortName: meta.shortName, description: meta.description,
      wapePct: stats.wapePct, biasPct: stats.biasPct, scorePct: stats.scorePct, mapePct: stats.mapePct,
      fvaVsNaivePp: round(naiveWape - stats.wapePct, 2),
      valueWapePct: valMetrics.valueMaePct, valueBiasPct: valMetrics.valueBiasPct, valueScorePct: valMetrics.valueScorePct,
      valueSignFlip: valMetrics.signFlipDetected, valueSignFlipNote: valMetrics.signFlipNote,
      cumWapePct: cumStats.wapePct, cumBiasPct: cumStats.biasPct, cumScorePct: cumStats.scorePct,
      cumValueWapePct: cumValMetrics.valueMaePct, cumValueScorePct: cumValMetrics.valueScorePct,
      cumRmse: round(cumStats.rmse, 2),
      cumRmseTotal: round(cumTotalStats.rmse, 2),
      forecastByFamily, familyBands, totalUnits,
      p10Total: bandByMonth[0].p10, p50Total: bandByMonth[0].p50, p90Total: bandByMonth[0].p90,
      sumFamilyP90: nonAdd.sumFamilyP90, sumFamilyP10: nonAdd.sumFamilyP10,
      nonAdditivitySpreadUnits: nonAdd.nonAdditivitySpreadUnits,
      backtestCoveragePct: probScores.coveragePct, backtestPinballPct: probScores.pinballLossPct,
      bandByMonth,
    };
    if (id === 'ensemble') {
      out.ensembleWeights = avgWeights;
      out.ensembleWeightsByFamily = ensembleWeightsByFamily;
    }
    return out;
  });

  const recommendedModelId = models.reduce((best, cur) => (cur.wapePct < best.wapePct ? cur : best), models[0]).id;
  const cumRecommendedModelId = models.reduce((best, cur) => (cur.cumScorePct < best.cumScorePct ? cur : best), models[0]).id;
  const valueRecommendedModelId = models.reduce((best, cur) => (cur.valueScorePct < best.valueScorePct ? cur : best), models[0]).id;
  return {
    models, recommendedModelId, ensembleWeightsByFamily, horizonMonths,
    cumRecommendedModelId, valueRecommendedModelId,
    hasHorizonRankReversal: cumRecommendedModelId !== recommendedModelId,
    hasValueRankReversal: valueRecommendedModelId !== recommendedModelId,
  };
}
