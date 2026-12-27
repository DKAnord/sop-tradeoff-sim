/**
 * Vintage Forecast Value-Add (FVA) & Late-Churn tax tracker (zero dependencies).
 * Tracks Lag-1 frozen (16%), Lag-2 slushy (8%), and Lag-3/4 liquid (0%) revisions.
 */
import { FAMILY_IDS } from './catalog.mjs';
import { getAvgUnitCogs, getDomainFamMap, getDomainPack } from './domain-packs.mjs';
import { computePortfolioValueMetrics, computeProbabilisticScores } from './forecast-metrics.mjs';
import { round } from './rng.mjs';

export const CHURN_TAX_RATES = Object.freeze({
  lag1: 0.16,
  lag2: 0.08,
  lag3: 0,
  lag4: 0,
});

function sumFamilies(map) {
  let total = 0;
  for (const fid of FAMILY_IDS) {
    total += Math.max(0, Math.round(Number(map?.[fid] ?? 0)));
  }
  return total;
}

function normalizeFamilyMap(map) {
  const out = {};
  for (const fid of FAMILY_IDS) {
    out[fid] = Math.max(0, Math.round(Number(map?.[fid] ?? 0)));
  }
  return out;
}

function forecastErrorCost(predUnits, actualUnits, family) {
  const over = Math.max(0, predUnits - actualUnits);
  const under = Math.max(0, actualUnits - predUnits);
  const margin = Math.max(0, family.aspEur - family.cogsEur);
  return over * family.cogsEur * family.markdownLoss + under * margin * 0.65;
}

/**
 * Initializes a JSON-serializable vintage tracker.
 */
export function createVintageTracker() {
  return { cycles: [] };
}

/**
 * Canonical Late-Churn calculation shared by Stage 3 Supply, Stage 4 P&L/PVM,
 * Stage 5 Vintage Tracker, Coaching Insights, and Score Card.
 */
export function computeLateChurn({
  consensusUnits = 0, prevLag1Total = null, prevLag2Total = null,
  consensusByFamily = null, prevLag1ByFamily = null, prevLag2ByFamily = null,
  domainId = 'consumer_goods',
} = {}) {
  const famMap = getDomainFamMap(domainId);
  const hasFamMaps = Boolean(consensusByFamily && (prevLag1ByFamily || prevLag2ByFamily));
  if (hasFamMaps) {
    let lag1ChurnUnits = 0;
    let lag2ChurnUnits = 0;
    let lateChurnTaxEur = 0;
    const churnByFamily = {};
    for (const fid of FAMILY_IDS) {
      const c = Math.max(0, Math.round(Number(consensusByFamily[fid]) || 0));
      const l1Raw = prevLag1ByFamily?.[fid];
      const l2Raw = prevLag2ByFamily?.[fid];
      const hasL1 = l1Raw !== null && l1Raw !== undefined && Number.isFinite(Number(l1Raw));
      const hasL2 = l2Raw !== null && l2Raw !== undefined && Number.isFinite(Number(l2Raw));
      const l1 = hasL1 ? Math.max(0, Math.round(Number(l1Raw))) : null;
      const l2 = hasL2 ? Math.max(0, Math.round(Number(l2Raw))) : null;
      const famLag1 = l1 !== null ? Math.abs(c - l1) : 0;
      const famLag2 = l2 !== null ? (l1 !== null ? Math.abs(l1 - l2) : Math.abs(c - l2)) : 0;
      const famCogs = famMap[fid]?.cogsEur ?? getAvgUnitCogs(domainId);
      const famTax = Math.round(famLag1 * famCogs * CHURN_TAX_RATES.lag1 + famLag2 * famCogs * CHURN_TAX_RATES.lag2);
      churnByFamily[fid] = famTax;
      lag1ChurnUnits += famLag1;
      lag2ChurnUnits += famLag2;
      lateChurnTaxEur += famTax;
    }
    return {
      lag1ChurnUnits: Math.round(lag1ChurnUnits),
      lag2ChurnUnits: Math.round(lag2ChurnUnits),
      totalChurnUnits: Math.round(lag1ChurnUnits + lag2ChurnUnits),
      lateChurnTaxEur: Math.round(lateChurnTaxEur),
      churnByFamily,
    };
  }
  const cUnits = Math.max(0, Math.round(Number(consensusUnits) || 0));
  const lag1ChurnUnits = prevLag1Total !== null && prevLag1Total !== undefined && Number.isFinite(Number(prevLag1Total))
    ? Math.abs(cUnits - Number(prevLag1Total))
    : 0;
  const lag2ChurnUnits = prevLag2Total !== null && prevLag2Total !== undefined && Number.isFinite(Number(prevLag2Total))
    ? Math.abs(cUnits - Number(prevLag2Total))
    : 0;
  const avgCogs = getAvgUnitCogs(domainId);
  const lag1TaxEur = lag1ChurnUnits * avgCogs * CHURN_TAX_RATES.lag1;
  const lag2TaxEur = lag2ChurnUnits * avgCogs * CHURN_TAX_RATES.lag2;
  const lateChurnTaxEur = Math.round(lag1TaxEur + lag2TaxEur);
  return {
    lag1ChurnUnits: Math.round(lag1ChurnUnits),
    lag2ChurnUnits: Math.round(lag2ChurnUnits),
    totalChurnUnits: Math.round(lag1ChurnUnits + lag2ChurnUnits),
    lateChurnTaxEur,
  };
}

/**
 * Records a planning cycle's forecast vintage and calculates Late-Churn tax.
 */
export function recordCycleVintage(
  tracker,
  {
    monthIdx = 0,
    statByFamily = {},
    salesByFamily = {},
    consensusByFamily = {},
    prevLag1Total = null,
    prevLag2Total = null,
    prevLag1ByFamily = null,
    prevLag2ByFamily = null,
    p10Total = null,
    p50Total = null,
    p90Total = null,
    domainId = 'consumer_goods',
  } = {},
) {
  const isFashion = domainId === 'fashion_house';
  const pack = getDomainPack(isFashion ? 'fashion_house' : 'consumer_goods');
  const famMap = getDomainFamMap(isFashion ? 'fashion_house' : 'consumer_goods');
  const m = ((Math.trunc(monthIdx) % 12) + 12) % 12;
  const stat = normalizeFamilyMap(statByFamily);
  const sales = normalizeFamilyMap(salesByFamily);
  const consensus = normalizeFamilyMap(consensusByFamily);

  const statUnits = sumFamilies(stat);
  const salesUnits = sumFamilies(sales);
  const consensusUnits = sumFamilies(consensus);

  const hasProb = p10Total !== null && p10Total !== undefined
    && p90Total !== null && p90Total !== undefined
    && Number.isFinite(Number(p10Total)) && Number.isFinite(Number(p90Total));
  const recP10 = hasProb ? Math.max(0, Math.round(Number(p10Total))) : null;
  const recP90 = hasProb ? Math.max(recP10, Math.round(Number(p90Total))) : null;
  const recP50 = hasProb
    ? Math.min(recP90, Math.max(recP10, Math.round(Number(p50Total ?? consensusUnits))))
    : null;

  const { lag1ChurnUnits, lag2ChurnUnits, lateChurnTaxEur, churnByFamily: exactChurnByFamily } = computeLateChurn({
    consensusUnits,
    prevLag1Total,
    prevLag2Total,
    consensusByFamily: consensus,
    prevLag1ByFamily,
    prevLag2ByFamily,
    domainId: isFashion ? 'fashion_house' : 'consumer_goods',
  });
  const hasLag1Prev = prevLag1Total !== null && prevLag1Total !== undefined && Number.isFinite(Number(prevLag1Total));
  const hasLag2Prev = prevLag2Total !== null && prevLag2Total !== undefined && Number.isFinite(Number(prevLag2Total));
  const lag1Prev = hasLag1Prev ? Number(prevLag1Total) : 0;
  const lag2Prev = hasLag2Prev ? Number(prevLag2Total) : 0;
  const lag1RevisionUnits = hasLag1Prev ? Math.round(consensusUnits - lag1Prev) : 0;
  const lag2RevisionUnits = hasLag2Prev ? Math.round(consensusUnits - lag2Prev) : 0;
  const asOfDriftPct = lag1Prev > 0 ? round(((consensusUnits - lag1Prev) / lag1Prev) * 100, 1) : 0;

  // Use exact family-level churn when prior family maps exist; otherwise allocate proportionally.
  const churnByFamily = exactChurnByFamily ? { ...exactChurnByFamily } : {};
  if (!exactChurnByFamily) {
    const diffs = FAMILY_IDS.map((fid) => Math.abs(consensus[fid] - stat[fid]));
    const diffSum = diffs.reduce((a, b) => a + b, 0);
    let assignedChurn = 0;
    FAMILY_IDS.forEach((fid, idx) => {
      if (idx === FAMILY_IDS.length - 1) {
        churnByFamily[fid] = round(lateChurnTaxEur - assignedChurn, 2);
      } else {
        const weight = diffSum > 0 ? diffs[idx] / diffSum : famMap[fid].share;
        const alloc = Math.round(lateChurnTaxEur * weight);
        churnByFamily[fid] = alloc;
        assignedChurn += alloc;
      }
    });
  }

  const entry = {
    monthIdx: m,
    monthLabel: pack.monthNames[m],
    statByFamily: stat,
    salesByFamily: sales,
    consensusByFamily: consensus,
    statUnits,
    salesUnits,
    consensusUnits,
    p10Total: recP10,
    p50Total: recP50,
    p90Total: recP90,
    lag1ChurnUnits: Math.round(lag1ChurnUnits),
    lag2ChurnUnits: Math.round(lag2ChurnUnits),
    lag1RevisionUnits,
    lag2RevisionUnits,
    asOfDriftPct,
    lateChurnTaxEur,
    churnByFamily,
    realized: false,
    actualByFamily: null,
    actualUnits: null,
    unitMaePct: null,
    unitBiasPct: null,
    unitScorePct: null,
    valueMaePct: null,
    valueBiasPct: null,
    valueScorePct: null,
    inP10P90: null,
    pinballLoss: null,
    pinballLossPct: null,
    grossFvaEur: 0,
    netFvaEur: round(-lateChurnTaxEur, 2),
    ...(isFashion ? { domainId: 'fashion_house' } : {}),
  };

  const existingIdx = tracker.cycles.findIndex((c) => c.monthIdx === m);
  if (existingIdx >= 0) tracker.cycles[existingIdx] = entry;
  else tracker.cycles.push(entry);

  return entry;
}

/**
 * Realizes actual demand for a previously recorded planning cycle.
 */
export function realizeMonthVintage(tracker, { monthIdx = 0, actualByFamily = {}, domainId = null } = {}) {
  const m = ((Math.trunc(monthIdx) % 12) + 12) % 12;
  const entry = tracker.cycles.find((c) => c.monthIdx === m);
  if (!entry) return null;

  const dId = domainId || entry.domainId || 'consumer_goods';
  const famMap = getDomainFamMap(dId);
  const actual = normalizeFamilyMap(actualByFamily);
  let grossFva = 0;
  for (const fid of FAMILY_IDS) {
    const fam = famMap[fid];
    const statCost = forecastErrorCost(entry.statByFamily[fid], actual[fid], fam);
    const consCost = forecastErrorCost(entry.consensusByFamily[fid], actual[fid], fam);
    grossFva += statCost - consCost;
  }

  const val = computePortfolioValueMetrics([entry.consensusByFamily], [actual], 'margin', dId);
  entry.realized = true;
  entry.actualByFamily = actual;
  entry.actualUnits = sumFamilies(actual);
  entry.unitMaePct = val.unitMaePct;
  entry.unitBiasPct = val.unitBiasPct;
  entry.unitScorePct = val.unitScorePct;
  entry.valueMaePct = val.valueMaePct;
  entry.valueBiasPct = val.valueBiasPct;
  entry.valueScorePct = val.valueScorePct;

  if (entry.p10Total !== null && entry.p10Total !== undefined && entry.p90Total !== null && entry.p90Total !== undefined) {
    const p50 = entry.p50Total ?? entry.consensusUnits;
    entry.inP10P90 = entry.actualUnits >= entry.p10Total && entry.actualUnits <= entry.p90Total;
    const ps = computeProbabilisticScores([{
      actual: entry.actualUnits,
      p10: entry.p10Total,
      p50,
      p90: entry.p90Total,
    }]);
    entry.pinballLoss = ps.pinballTotal;
    entry.pinballLossPct = ps.pinballLossPct;
  } else {
    entry.inP10P90 = null;
    entry.pinballLoss = null;
    entry.pinballLossPct = null;
  }

  entry.grossFvaEur = round(grossFva, 2);
  entry.netFvaEur = round(entry.grossFvaEur - entry.lateChurnTaxEur, 2);
  return entry;
}

function wape(absErrSum, actSum) {
  return actSum > 0 ? round((absErrSum / actSum) * 100, 2) : 0;
}

/**
 * Summarizes vintage accuracy, FVA, Late-Churn tax, and family accountability.
 */
export function summarizeVintageMetrics(tracker, domainId = null) {
  const cycles = tracker?.cycles || [];
  const realized = cycles.filter((c) => c.realized);
  const dId = domainId || realized[0]?.domainId || cycles[0]?.domainId || 'consumer_goods';
  const famMap = getDomainFamMap(dId);

  let totalAct = 0;
  let totalStatAbs = 0;
  let totalSalesAbs = 0;
  let totalConsAbs = 0;
  let grossFvaEur = 0;
  let lateChurnTaxEur = 0;

  const famAcc = Object.fromEntries(
    FAMILY_IDS.map((fid) => [fid, { act: 0, statAbs: 0, salesAbs: 0, consAbs: 0, signed: 0, churn: 0 }]),
  );

  for (const c of cycles) {
    lateChurnTaxEur += c.lateChurnTaxEur || 0;
    for (const fid of FAMILY_IDS) {
      famAcc[fid].churn += c.churnByFamily?.[fid] || 0;
    }
  }

  for (const c of realized) {
    grossFvaEur += c.grossFvaEur || 0;
    for (const fid of FAMILY_IDS) {
      const a = c.actualByFamily[fid];
      const st = c.statByFamily[fid];
      const sl = c.salesByFamily[fid];
      const co = c.consensusByFamily[fid];
      totalAct += a;
      totalStatAbs += Math.abs(st - a);
      totalSalesAbs += Math.abs(sl - a);
      totalConsAbs += Math.abs(co - a);
      famAcc[fid].act += a;
      famAcc[fid].statAbs += Math.abs(st - a);
      famAcc[fid].salesAbs += Math.abs(sl - a);
      famAcc[fid].consAbs += Math.abs(co - a);
      famAcc[fid].signed += co - a;
    }
  }

  const statWapePct = wape(totalStatAbs, totalAct);
  const salesWapePct = wape(totalSalesAbs, totalAct);
  const consensusWapePct = wape(totalConsAbs, totalAct);
  const salesFvaPp = realized.length > 0 ? round(statWapePct - salesWapePct, 2) : 0;
  const consensusFvaPp = realized.length > 0 ? round(statWapePct - consensusWapePct, 2) : 0;

  grossFvaEur = round(grossFvaEur, 2);
  lateChurnTaxEur = round(lateChurnTaxEur, 2);
  const netFvaEur = round(grossFvaEur - lateChurnTaxEur, 2);

  const familyAccountability = FAMILY_IDS.map((fid) => {
    const acc = famAcc[fid];
    const stW = wape(acc.statAbs, acc.act);
    const slW = wape(acc.salesAbs, acc.act);
    const coW = wape(acc.consAbs, acc.act);
    const fvaPp = realized.length > 0 ? round(stW - coW, 2) : 0;
    const biasPct = acc.act > 0 ? round((acc.signed / acc.act) * 100, 1) : 0;
    const status = fvaPp >= 0.5 ? 'value_add' : fvaPp <= -0.5 ? 'value_destroy' : 'neutral';
    return {
      familyId: fid,
      familyName: famMap[fid].name,
      statWapePct: stW,
      salesWapePct: slW,
      consensusWapePct: coW,
      biasPct,
      fvaPp,
      churnTaxEur: round(acc.churn, 2),
      status,
    };
  });

  const monthlyVintages = cycles.map((c) => {
    const statErrorPct = c.realized && c.actualUnits > 0
      ? round(((c.statUnits - c.actualUnits) / c.actualUnits) * 100, 1)
      : null;
    const consensusErrorPct = c.realized && c.actualUnits > 0
      ? round(((c.consensusUnits - c.actualUnits) / c.actualUnits) * 100, 1)
      : null;
    return {
      monthIdx: c.monthIdx,
      monthLabel: c.monthLabel,
      statUnits: c.statUnits,
      salesUnits: c.salesUnits,
      consensusUnits: c.consensusUnits,
      actualUnits: c.realized ? c.actualUnits : null,
      statErrorPct,
      consensusErrorPct,
      grossFvaEur: round(c.grossFvaEur, 2),
      lateChurnTaxEur: round(c.lateChurnTaxEur, 2),
      netFvaEur: round(c.netFvaEur, 2),
    };
  });

  const realizedVal = computePortfolioValueMetrics(
    realized.map((c) => c.consensusByFamily),
    realized.map((c) => c.actualByFamily),
    'margin',
    dId,
  );
  const probCycles = realized.filter(
    (c) => c.p10Total !== null && c.p10Total !== undefined && c.p90Total !== null && c.p90Total !== undefined,
  );
  const probAgg = computeProbabilisticScores(
    probCycles.map((c) => ({
      actual: c.actualUnits,
      p10: c.p10Total,
      p50: c.p50Total ?? c.consensusUnits,
      p90: c.p90Total,
    })),
  );

  return {
    statWapePct,
    salesWapePct,
    consensusWapePct,
    salesFvaPp,
    consensusFvaPp,
    grossFvaEur,
    lateChurnTaxEur,
    netFvaEur,
    familyAccountability,
    monthlyVintages,
    realizedUnitMaePct: realizedVal.unitMaePct,
    realizedUnitBiasPct: realizedVal.unitBiasPct,
    realizedUnitScorePct: realizedVal.unitScorePct,
    realizedValueMaePct: realizedVal.valueMaePct,
    realizedValueBiasPct: realizedVal.valueBiasPct,
    realizedValueScorePct: realizedVal.valueScorePct,
    valueSignFlipDetected: realizedVal.signFlipDetected,
    p10p90CoveragePct: probCycles.length > 0 ? probAgg.coveragePct : null,
    pinballLossPct: probCycles.length > 0 ? probAgg.pinballLossPct : null,
    probabilisticMonths: probCycles.length,
  };
}
