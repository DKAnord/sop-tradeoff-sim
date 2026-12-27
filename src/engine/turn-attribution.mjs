import { evalStagePreview, getDefaultMonthDecision, settleMonthPlan } from './monthly-plan.mjs';

// Each replay changes one group of settings. Interacting effects cannot be added
// together. Only the signed P&L ledger in game-eval reconciles to booked profit.
/** @type {Array<[string, string, string, string[]]>} */
const COMPARISONS = [
  ['portfolio_sku', 'Assortment', 'Keep the current range target and standard launch', ['tailCutPct', 'tailExitPace', 'npiGate', 'prepackRatio']],
  ['sku_clearance', 'Slow stock', 'Clear no slow stock', ['skuClearancePct']],
  ['forecast', 'Demand plan', 'Use the recommended model and 40% sales input', ['modelId', 'salesWeightPct', 'familyWeights', 'auditedIds', 'blindConsensus', 'autoDebias']],
  ['pricing_markdown', 'Price', 'Hold full price', ['markdownAction']],
  ['operations', 'Production', 'Keep the regular schedule', ['opsResponseId', 'pullForwardPct']],
  ['shipping', 'Freight', 'Use ocean freight and the standard hub split', ['airChasePct', 'hubShiftPct']],
  ['proactive_offload', 'Warehouse', 'Make no voluntary diversion', ['proactiveOffloadPct']],
  ['shock', 'Disruption', 'Use the first response', ['shockOptionId']],
  ['allocation', 'Customers', 'Share available stock proportionally', ['customerPolicy', 'customerPriorities']],
  ['inventory', 'Stock policy', 'Use the standard lost-sales policy', ['demandRegime', 'policyMaturity']],
];

export function simulateCounterfactualMonth(game, monthIdx, actor, arena, shock, decision) {
  const opening = monthIdx === game.monthIndex ? game : { ...game, monthIndex: monthIdx };
  const plan = evalStagePreview(opening, actor, arena, shock, decision, false);
  const { realized, actualByFam } = settleMonthPlan(opening, actor, shock, plan);
  return {
    ...realized, actualByFam, planEbtEur: plan.projectedMetrics.ebtEur, churnTaxEur: realized.lateChurnTaxEur,
    peakHubUtilPct: plan.constraints.peakHubUtilPct,
  };
}

export function attributeTurnDecisions({ game, monthIdx, actorBefore, arena, shock, decision, realizedSummary }) {
  const replay = choice => simulateCounterfactualMonth(game, monthIdx, actorBefore, arena, shock, choice);
  const defaults = getDefaultMonthDecision(game);
  const selected = { ...defaults, ...decision };
  const actual = realizedSummary ?? replay(selected);
  const comparisons = [];
  for (const [id, lever, title, keys] of COMPARISONS) {
    if (keys.every(k => JSON.stringify(selected[k]) === JSON.stringify(defaults[k]))) continue;
    const reset = Object.fromEntries(keys.map(k => [k, defaults[k]]));
    const alternative = replay({ ...selected, ...reset });
    comparisons.push({
      id, lever, title: id === 'shock' ? shock.options[0].label : title,
      alternativeEbtEur: alternative.ebtEur,
      ebtImpactEur: actual.ebtEur - alternative.ebtEur,
    });
  }
  comparisons.sort((a, b) => Math.abs(b.ebtImpactEur) - Math.abs(a.ebtImpactEur));
  const positives = comparisons.filter(c => c.ebtImpactEur > 0);
  const negatives = comparisons.filter(c => c.ebtImpactEur < 0);
  return { comparisons, positives, negatives, topPositive: positives[0] ?? null, topNegative: negatives[0] ?? null };
}
