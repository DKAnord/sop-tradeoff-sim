/**
 * ChainCraft — Game End-of-Year Evaluation, Archetype & Coaching
 */

export function classifyArchetype(humanSummary, botSummary, humanLog) {
  const avgAir = humanLog.reduce((s, r) => s + r.airChasePct, 0) / Math.max(1, humanLog.length);
  const orderSwings =
    humanLog.slice(1).reduce((s, r, i) => s + Math.abs(r.oceanOrderPct - humanLog[i].oceanOrderPct), 0) /
    Math.max(1, humanLog.length - 1);

  if (humanSummary.balancedScore >= 82 && humanSummary.balancedScore >= botSummary.balancedScore - 2) {
    return {
      name: 'Pareto Grandmaster',
      tagline: 'Balanced margin, service, capital lockup, and emissions near the efficient frontier.',
    };
  }
  if (avgAir >= 18) {
    return {
      name: 'Air-Freight Gambler',
      tagline: 'Leaned heavily on expedited air capacity to rescue short-term fill rates.',
    };
  }
  if (orderSwings >= 32 || humanSummary.totalLiquidated >= 45_000) {
    return {
      name: 'Bullwhip Survivor',
      tagline: 'Rode sharp ordering swings and post-season overstock through volatile peaks.',
    };
  }
  if (humanSummary.co2PerUnitKg <= 0.62 && avgAir <= 4) {
    return {
      name: 'Green Navigator',
      tagline: 'Protected freight carbon intensity with disciplined ocean-first planning.',
    };
  }
  if (humanSummary.peakWorkingCapitalEur <= botSummary.peakWorkingCapitalEur * 0.92) {
    return {
      name: 'Cash-Flow Hawk',
      tagline: 'Kept balance-sheet working capital tight across the seasonal peak.',
    };
  }
  if (humanSummary.serviceLevelPct >= 97.5) {
    return {
      name: 'Service Hero',
      tagline: 'Prioritized retail availability above almost every other cost constraint.',
    };
  }
  return {
    name: 'Pareto Grandmaster',
    tagline: 'Navigated the seasonal trade-offs with disciplined execution.',
  };
}

export function computeGrade(humanScore, botScore) {
  const diff = humanScore - botScore;
  if (humanScore >= 86 || (humanScore >= 76 && diff >= 3.0)) return 'S';
  if (humanScore >= 76) return 'A';
  if (humanScore >= 64) return 'B';
  if (humanScore >= 50) return 'C';
  return 'D';
}

export function buildCoachingTakeaways(humanLog, botLog, humanSum, botSum) {
  const notes = [];
  const worstAir = [...humanLog].sort((a, b) => b.airOrder - a.airOrder)[0];
  if (worstAir && worstAir.airOrder >= 5_000) {
    notes.push(
      `Peak air-chase hit in ${worstAir.month} (${worstAir.airOrder.toLocaleString('en-US')} units, ${worstAir.co2Tonnes.toFixed(1)} tCO₂e). Ordering ocean 1–2 months earlier cuts freight and carbon sharply.`
    );
  }
  const worstStockout = [...humanLog].sort((a, b) => b.stockout - a.stockout)[0];
  if (worstStockout && worstStockout.stockout >= 4_000) {
    notes.push(
      `${worstStockout.month} suffered ${worstStockout.stockout.toLocaleString('en-US')} unmet units. Buffer safety stock before seasonal ramps or viral spikes.`
    );
  }
  if (humanSum.totalLiquidated >= 20_000) {
    notes.push(
      `Year-end liquidated ${humanSum.totalLiquidated.toLocaleString('en-US')} leftover units. Triggering Targeted/Clearance pricing in Oct–Dec recovers more gross margin.`
    );
  }
  const ebtDiff = humanSum.ebtEur - botSum.ebtEur;
  if (notes.length < 2) {
    notes.push(
      ebtDiff >= 0
        ? `You beat the OR Bot by €${Math.round(ebtDiff / 1000)}k EBT while staying disciplined on pipeline timing.`
        : `The OR Bot finished €${Math.round(Math.abs(ebtDiff) / 1000)}k EBT ahead by keeping ocean pacing steadier across Q2–Q4.`
    );
  }
  if (notes.length < 2) {
    const sign = humanSum.co2Tonnes - botSum.co2Tonnes >= 0 ? '+' : '';
    notes.push(
      `Carbon delta vs OR Bot: ${sign}${(humanSum.co2Tonnes - botSum.co2Tonnes).toFixed(1)} tCO₂e across the full season.`
    );
  }
  return notes.slice(0, 2);
}
