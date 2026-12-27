import { simulateCounterfactualMonth } from './turn-attribution.mjs';
import { sumFamilyUnits } from './game-eval.mjs';
import { openingModel, scaleFamilyMap } from './ibp-helpers.mjs';
import { evalStagePreview, getArenaAndShock, getDefaultMonthDecision, settleMonthPlan } from './monthly-plan.mjs';

// Both plans face the same hypothetical market, set before anyone chooses a
// forecast. The delivery limit represents a carrier cancelling collection slots.
export const CONDITIONS = [
  { id: 'plan', name: 'Each plan’s forecast' },
  { id: 'base', name: 'Same demand', multiplier: 1 },
  { id: 'low', name: 'Soft demand (−20%)', multiplier: 0.8 },
  { id: 'high', name: 'Demand surge (+30%)', multiplier: 1.3 },
  { id: 'dispatch', name: 'Carrier shortage', multiplier: 1, dispatchShare: 0.8 },
];

export function comparePlans(game, preview, { opening = null, pinned = null } = {}, conditionId = 'plan') {
  const { arena, shock } = getArenaAndShock(game);
  const original = evalStagePreview(game, game.human, arena, shock, pinned ?? opening ?? getDefaultMonthDecision(game), false);
  const draft = { ...preview, decision: preview.decisionSummary, fashionFlow: preview.fashionTelemetry?.fashionFlow };
  const anchor = openingModel(arena);
  const condition = CONDITIONS.find(c => c.id === conditionId) ?? CONDITIONS[0];
  const test = scenario => testPlans(game, shock, anchor, original, draft, scenario);
  return { ...test(condition), reference: pinned ? 'Pinned' : 'Opening', test };
}

function testPlans(game, shock, anchor, original, draft, condition) {
  const market = condition.multiplier ? scaleFamilyMap(anchor.forecastByFamily, condition.multiplier) : null;
  const dispatchLimit = condition.dispatchShare ? Math.round(anchor.totalUnits * condition.dispatchShare) : undefined;
  function evaluate(plan) {
    if (!market) return plan;
    const { realized, realizedCustomerAlloc, fashionFlow } = settleMonthPlan(game, game.human, shock, plan, { market, dispatchLimit });
    return { ...plan, projectedMetrics: realized, customerAllocation: realizedCustomerAlloc, fashionFlow };
  }
  return {
    condition, marketUnits: market ? sumFamilyUnits(market) : null, dispatchLimit,
    before: evaluate(original), after: evaluate(draft),
  };
}

// Only run this after the month closes. Store a small receipt with the monthly
// results so a later replay is independent of future decisions and models.
export function replayPinnedPlan(game, pinned) {
  const { arena, shock, m } = getArenaAndShock(game);
  const { planEbtEur, ebtEur, serviceLevelPct, workingCapitalEur, profitLines } =
    simulateCounterfactualMonth(game, m, game.human, arena, shock, pinned);
  return { planEbtEur, ebtEur, serviceLevelPct, workingCapitalEur, profitLines };
}
