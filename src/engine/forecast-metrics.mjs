/**
 * Value-Weighted Forecast Error, Score%, Non-Additive P10-P90 & Probabilistic Scoring (zero deps).
 * Implements unit vs gross-margin/ASP-weighted error (Vandeput 2023; Gilliland 2010),
 * symmetric Score% = MAE% + |Bias%|, MAPE diagnostics, Pinball Loss (Makridakis et al. 2022),
 * and correlation-adjusted portfolio quantile aggregation.
 */
import { FAMILIES, FAMILY_IDS } from './catalog.mjs';
import { getDomainPack } from './domain-packs.mjs';
import { clamp, round } from './rng.mjs';

const Z_90 = 1.28155;
const DEFAULT_PORTFOLIO_RHO = 0.25;

/** Gross-margin EUR/unit weights derived directly from FAMILIES catalog. */
export const FAMILY_VALUE_WEIGHTS = Object.freeze(
  Object.fromEntries(FAMILIES.map((f) => [f.id, round(f.aspEur - f.cogsEur, 2)])),
);

/** Average selling price EUR/unit weights derived directly from FAMILIES catalog. */
export const FAMILY_ASP_WEIGHTS = Object.freeze(
  Object.fromEntries(FAMILIES.map((f) => [f.id, round(f.aspEur, 2)])),
);

const VALUE_WEIGHTS_BY_DOMAIN = Object.freeze({
  consumer_goods: FAMILY_VALUE_WEIGHTS,
  fashion_house: Object.freeze(
    Object.fromEntries(getDomainPack('fashion_house').families.map((f) => [f.id, round(f.aspEur - f.cogsEur, 2)])),
  ),
});

const ASP_WEIGHTS_BY_DOMAIN = Object.freeze({
  consumer_goods: FAMILY_ASP_WEIGHTS,
  fashion_house: Object.freeze(
    Object.fromEntries(getDomainPack('fashion_house').families.map((f) => [f.id, round(f.aspEur, 2)])),
  ),
});

/** Domain-aware gross-margin EUR/unit weights (defaults to CG for backward compatibility). */
export function getFamilyValueWeights(domainId = 'consumer_goods') {
  return VALUE_WEIGHTS_BY_DOMAIN[domainId === 'fashion_house' ? 'fashion_house' : 'consumer_goods'];
}

/** Domain-aware ASP EUR/unit weights (defaults to CG for backward compatibility). */
export function getFamilyAspWeights(domainId = 'consumer_goods') {
  return ASP_WEIGHTS_BY_DOMAIN[domainId === 'fashion_house' ? 'fashion_house' : 'consumer_goods'];
}

/**
 * Computes unit-based accuracy and bias metrics using signed error (pred - actual).
 * Positive biasPct indicates over-forecasting; negative indicates under-forecasting.
 */
export function computeUnitMetrics(preds = [], actuals = []) {
  const n = Math.min(preds?.length ?? 0, actuals?.length ?? 0);
  if (n === 0) {
    return { wapePct: 0, maePct: 0, biasPct: 0, scorePct: 0, mapePct: 0, rmse: 0 };
  }
  let absErr = 0;
  let signedErr = 0;
  let actSum = 0;
  let apeSum = 0;
  let sqErr = 0;
  for (let i = 0; i < n; i += 1) {
    const p = Number(preds[i]) || 0;
    const a = Number(actuals[i]) || 0;
    const err = p - a;
    absErr += Math.abs(err);
    signedErr += err;
    actSum += a;
    apeSum += Math.abs(err) / Math.max(1, a);
    sqErr += err * err;
  }
  const denom = Math.max(1, actSum);
  const wapePct = round((absErr / denom) * 100, 2);
  const biasPct = round((signedErr / denom) * 100, 2);
  return {
    wapePct,
    maePct: wapePct,
    biasPct,
    scorePct: round(wapePct + Math.abs(biasPct), 2),
    mapePct: round((apeSum / n) * 100, 2),
    rmse: Math.sqrt(sqErr / n),
  };
}

/**
 * Compares unit-weighted vs EUR value-weighted (gross margin or ASP) forecast accuracy
 * across family-period rows and detects bias sign flips caused by mix disparity.
 */
export function computePortfolioValueMetrics(
  predByFamilyRows = [],
  actualByFamilyRows = [],
  weightMode = 'margin',
  domainId = 'consumer_goods',
) {
  const n = Math.min(predByFamilyRows?.length ?? 0, actualByFamilyRows?.length ?? 0);
  if (n === 0) {
    return {
      unitMaePct: 0,
      unitBiasPct: 0,
      unitScorePct: 0,
      unitMapePct: 0,
      valueMaePct: 0,
      valueBiasPct: 0,
      valueScorePct: 0,
      signFlipDetected: false,
      signFlipNote: '',
    };
  }
  const valWeights = getFamilyValueWeights(domainId);
  const aspWeights = getFamilyAspWeights(domainId);
  const weights = weightMode === 'asp' ? aspWeights : valWeights;
  let unitAbs = 0;
  let unitSigned = 0;
  let unitAct = 0;
  let unitApe = 0;
  let valAbs = 0;
  let valSigned = 0;
  let valAct = 0;
  let pairs = 0;

  for (let i = 0; i < n; i += 1) {
    const pRow = predByFamilyRows[i] || {};
    const aRow = actualByFamilyRows[i] || {};
    for (const fid of FAMILY_IDS) {
      if (pRow[fid] === undefined && aRow[fid] === undefined) continue;
      const p = Number(pRow[fid]) || 0;
      const a = Number(aRow[fid]) || 0;
      const err = p - a;
      const w = weights[fid] ?? 1;
      unitAbs += Math.abs(err);
      unitSigned += err;
      unitAct += a;
      unitApe += Math.abs(err) / Math.max(1, a);
      valAbs += Math.abs(err) * w;
      valSigned += err * w;
      valAct += a * w;
      pairs += 1;
    }
  }

  const uDen = Math.max(1, unitAct);
  const vDen = Math.max(1, valAct);
  const unitMaePct = round((unitAbs / uDen) * 100, 2);
  const unitBiasPct = round((unitSigned / uDen) * 100, 2);
  const unitScorePct = round(unitMaePct + Math.abs(unitBiasPct), 2);
  const unitMapePct = pairs > 0 ? round((unitApe / pairs) * 100, 2) : 0;
  const valueMaePct = round((valAbs / vDen) * 100, 2);
  const valueBiasPct = round((valSigned / vDen) * 100, 2);
  const valueScorePct = round(valueMaePct + Math.abs(valueBiasPct), 2);

  const signFlipDetected = (
    Math.abs(unitBiasPct) >= 0.3
    && Math.abs(valueBiasPct) >= 0.3
    && Math.sign(unitBiasPct) !== Math.sign(valueBiasPct)
  );
  const coreW = valWeights.core ?? 17.5;
  const heroW = valWeights.hero ?? 35.0;
  const coreAsp = aspWeights.core ?? 32;
  const heroAsp = aspWeights.hero ?? 58;
  const uFmt = `${unitBiasPct >= 0 ? '+' : ''}${unitBiasPct.toFixed(1)}%`;
  const vFmt = `${valueBiasPct >= 0 ? '+' : ''}${valueBiasPct.toFixed(1)}%`;
  const signFlipNote = signFlipDetected
    ? weightMode === 'asp'
      ? `Revenue-weighted € bias (${vFmt}) flips sign vs unit bias (${uFmt}) due to ASP mix gap (Core €${coreAsp}/u vs Hero €${heroAsp}/u).`
      : `Margin-weighted € bias (${vFmt}) flips sign vs unit bias (${uFmt}) due to gross margin mix gap (Core €${coreW.toFixed(2)}/u vs Hero €${heroW.toFixed(2)}/u).`
    : '';

  return {
    unitMaePct,
    unitBiasPct,
    unitScorePct,
    unitMapePct,
    valueMaePct,
    valueBiasPct,
    valueScorePct,
    signFlipDetected,
    signFlipNote,
  };
}

/**
 * Quantile (pinball) loss for a single observation and target quantile q in [0, 1].
 */
export function computePinballLoss(actual, qForecast, q) {
  const a = Number(actual) || 0;
  const f = Number(qForecast) || 0;
  const tau = clamp(Number(q), 0, 1);
  return a >= f ? tau * (a - f) : (1 - tau) * (f - a);
}

/**
 * Evaluates empirical P10-P90 interval coverage (target 80%) and average pinball loss.
 * Each row is { actual, p10, p50, p90 }.
 */
export function computeProbabilisticScores(rows = []) {
  const n = rows?.length ?? 0;
  if (n === 0) {
    return {
      coveragePct: 0,
      targetCoveragePct: 80,
      pinballP10: 0,
      pinballP50: 0,
      pinballP90: 0,
      pinballTotal: 0,
      pinballLossPct: 0,
      sampleCount: 0,
    };
  }
  let covered = 0;
  let sumP10 = 0;
  let sumP50 = 0;
  let sumP90 = 0;
  let sumActual = 0;

  for (let i = 0; i < n; i += 1) {
    const r = rows[i] || {};
    const a = Number(r.actual) || 0;
    const p10 = Number(r.p10) || 0;
    const p50 = Number(r.p50) || 0;
    const p90 = Number(r.p90) || 0;
    if (a >= p10 && a <= p90) covered += 1;
    sumP10 += computePinballLoss(a, p10, 0.1);
    sumP50 += computePinballLoss(a, p50, 0.5);
    sumP90 += computePinballLoss(a, p90, 0.9);
    sumActual += a;
  }

  const avgP10 = sumP10 / n;
  const avgP50 = sumP50 / n;
  const avgP90 = sumP90 / n;
  const avgTotal = avgP10 + avgP50 + avgP90;
  const meanActual = sumActual / n;
  const avgPerQuantile = avgTotal / 3;
  const pinballLossPct = meanActual > 0 ? round((avgPerQuantile / meanActual) * 100, 2) : 0;

  return {
    coveragePct: round((covered / n) * 100, 1),
    targetCoveragePct: 80,
    pinballP10: round(avgP10, 2),
    pinballP50: round(avgP50, 2),
    pinballP90: round(avgP90, 2),
    pinballTotal: round(avgTotal, 2),
    pinballLossPct,
    sampleCount: n,
  };
}

/**
 * Aggregates family-level P10/P50/P90 bands into a diversification-adjusted portfolio band
 * using correlation rho (default 0.25) so sigma_total < sum(sigma_i) for 2+ positive variances.
 */
export function computeNonAdditiveP90(familyBands = {}, rho = DEFAULT_PORTFOLIO_RHO) {
  const keys = Object.keys(familyBands || {});
  const r = clamp(Number.isFinite(Number(rho)) ? Number(rho) : DEFAULT_PORTFOLIO_RHO, 0, 1);
  let sumP10 = 0;
  let sumP50 = 0;
  let sumP90 = 0;
  let sumSigUp = 0;
  let sumSqUp = 0;
  let sumSigDn = 0;
  let sumSqDn = 0;

  for (const key of keys) {
    const b = familyBands[key];
    if (!b) continue;
    const p50 = Number(b.p50) || 0;
    const p10 = Math.min(p50, Number(b.p10 ?? p50));
    const p90 = Math.max(p50, Number(b.p90 ?? p50));
    const sigUp = Math.max(0, (p90 - p50) / Z_90);
    const sigDn = Math.max(0, (p50 - p10) / Z_90);
    sumP10 += p10;
    sumP50 += p50;
    sumP90 += p90;
    sumSigUp += sigUp;
    sumSqUp += sigUp * sigUp;
    sumSigDn += sigDn;
    sumSqDn += sigDn * sigDn;
  }

  const sigmaTotalUp = Math.sqrt(Math.max(0, (1 - r) * sumSqUp + r * sumSigUp * sumSigUp));
  const sigmaTotalDn = Math.sqrt(Math.max(0, (1 - r) * sumSqDn + r * sumSigDn * sumSigDn));
  const p50Total = Math.round(sumP50);
  const p90Total = Math.max(p50Total, Math.round(sumP50 + Z_90 * sigmaTotalUp));
  const p10Total = Math.max(0, Math.min(p50Total, Math.round(sumP50 - Z_90 * sigmaTotalDn)));
  const sumFamilyP90 = Math.max(p50Total, Math.round(sumP90));
  const sumFamilyP10 = Math.max(0, Math.min(p50Total, Math.round(sumP10)));
  const nonAdditivitySpreadUnits = Math.max(0, sumFamilyP90 - p90Total);

  return {
    p10Total,
    p50Total,
    p90Total,
    sumFamilyP90,
    sumFamilyP10,
    nonAdditivitySpreadUnits,
    rho: r,
  };
}
