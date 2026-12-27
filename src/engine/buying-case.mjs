import { sumProfitLines } from './game-eval.mjs';
import { createIbpGame, commitIbpMonth, getDefaultMonthDecision } from './ibp-cycle.mjs';
import { evalStagePreview, getArenaAndShock } from './monthly-plan.mjs';

export const CASES = Object.freeze({
  fashion_balanced: 'Wholesale peak',
  fashion_weather_delay: 'Warm autumn',
});

// Limit the exercise to levers that cannot change market demand or assortment.
// Only August differs. Carry inventory and cash forward on each branch, using
// identical decisions from September onward, including disruption responses.
export function prepareCase(scenarioId = 'fashion_balanced', { seed = null } = {}) {
  if (!Object.hasOwn(CASES, scenarioId)) throw new RangeError('Unknown buying case');
  const opening = createIbpGame(seed !== null && seed !== undefined ? { scenarioId, seed } : { scenarioId });
  const defaults = getDefaultMonthDecision(opening);
  const { arena, shock } = getArenaAndShock(opening);

  const keys = ['salesWeightPct', 'proactiveOffloadPct', 'skuClearancePct'];
  const decide = patch => ({ ...defaults, ...Object.fromEntries(keys.map(key => [key, patch[key] ?? defaults[key]])) });

  function project(patch) {
    const plan = evalStagePreview(opening, opening.human, arena, shock, decide(patch), false);
    const { projectedMetrics: pm, fashionFlow: flow } = plan;
    return {
      model: plan.selectedModel.totalUnits, sales: plan.salesInputs.totalSalesUnits,
      forecast: plan.consensus.totalConsensusUnits, ordered: pm.orderedUnits,
      hub: flow.autoWaveUtilPct, overflow: flow.reactiveOverflowUnits, diverted: flow.proactiveOffloadUnits,
      handling: pm.manualOverflowCostEur, cleared: pm.proactiveClearedUnits,
      capital: pm.workingCapitalEur, wcDelta: pm.wcDeltaEur, fcf: pm.freeCashFlowEur, cash: pm.cashEur,
      profit: pm.ebtEur,
    };
  }

  function compare(first, revised) {
    const original = decide(first), revision = decide(revised);
    const changes = keys.filter(k => original[k] !== revision[k]);
    const choices = changes.length > 1 ? changes.map(k => ({ ...original, [k]: revision[k] })) : [];
    let runs = [original, revision, ...choices].map(choice =>
      commitIbpMonth(opening, choice).game);
    while (!runs[0].finished) {
      const follow = getDefaultMonthDecision(runs[0]);
      runs = runs.map(game => commitIbpMonth(game, follow).game);
    }
    const [before, after, ...individual] = runs.map(summarizeBranch);
    const isolated = individual.map((run, i) => ({
      key: changes[i], value: revision[changes[i]],
      august: run.months[0].profit - before.months[0].profit,
      year: run.year.profit - before.year.profit,
    }));
    return { before, after, isolated };
  }

  return { scenarioId, seed: opening.seed, slowStock: opening.human.nonMoverUnits, project, compare };
}

function summarizeBranch({ monthResults, review }) {
  const months = monthResults.map(m => ({
    opening: m.openingStock, capacity: m.shippingCapacity, sellable: m.sellableUnits, ordered: m.plannedOrders,
    month: m.monthLabel, demand: m.demandUnits, unfilled: m.stockoutUnits, closing: m.closingStock,
    capital: m.player.workingCapitalEur, wcDelta: m.player.wcDeltaEur, fcf: m.player.freeCashFlowEur,
    cash: m.player.cashEur, service: m.player.serviceLevelPct, profit: m.player.ebtEur,
    ledger: m.actualProfit, event: m.shockTitle, forecast: m.planOrders, plan: m.planEbtEur,
  }));
  const sum = f => months.reduce((total, m) => total + f(m), 0);
  const ledger = sumProfitLines(months.map(m => m.ledger));
  return {
    months,
    year: {
      demand: sum(m => m.demand), unfilled: review.player.totalStockouts, closing: months.at(-1).closing,
      capital: review.player.peakWorkingCapitalEur, wcDelta: sum(m => m.wcDelta || 0),
      fcf: sum(m => m.fcf || 0), cash: months.at(-1).cash, service: review.player.serviceLevelPct,
      profit: review.player.ebtEur, ledger,
    },
  };
}
