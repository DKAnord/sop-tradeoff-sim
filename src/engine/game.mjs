/**
 * ChainCraft S&OP Trade-Off Lab — 12-Month Season Challenge Game Engine
 * Pure immutable turn-based engine running player decisions alongside a live
 * Shadow OR Optimizer Bot facing the exact same seeded demand and shock deck.
 */

import {
  MODEL,
  MONTHS,
  clamp,
  generateDemandSeries,
  freightEmissionsPerUnit,
  scheduleOceanOrder,
  sumPipelineUnits,
  computeBalancedScore,
} from './model.mjs';
import { getScenario, getShockForMonth } from './shocks.mjs';
import { classifyArchetype, computeGrade, buildCoachingTakeaways } from './game-eval.mjs';

export const MARKDOWN_MODES = Object.freeze({
  hold: { id: 'hold', label: 'Hold Full Price', priceFactor: 1.0, demandLift: 1.0 },
  targeted: { id: 'targeted', label: 'Targeted -15%', priceFactor: 0.85, demandLift: 1.14 },
  clearance: { id: 'clearance', label: 'Clearance -30%', priceFactor: 0.64, demandLift: 1.32 },
});

function createActor(scenario, forecast) {
  const lag = Math.max(0.5, scenario.baseLeadTimeDays / 30);
  const fullMonths = Math.ceil(lag);
  const pipeline = new Array(20).fill(0);
  for (let i = 0; i < fullMonths; i += 1) {
    const w = i < fullMonths - 1 ? 1 : (lag - Math.floor(lag) || 1);
    pipeline[i] += forecast[i % 12] * w;
  }
  const onHand = Math.round(forecast[0] * 0.85);
  return {
    cashEur: MODEL.initialCashEur,
    onHand,
    pipeline,
    leadTimeDays: scenario.baseLeadTimeDays,
    oceanDistanceKm: MODEL.oceanBaseKm + Math.max(0, scenario.baseLeadTimeDays - 35) * 325,
    airDistanceKm: MODEL.airBaseKm,
    carbonPriceEur: scenario.baseCarbonPriceEur,
    warehouseFactor: 1.0,
    airRateEur: MODEL.airFreightEur,
    cumRevenueEur: 0,
    cumEbtEur: 0,
    cumDemand: 0,
    cumStockouts: 0,
    cumSold: 0,
    cumLiquidated: 0,
    cumMoved: 0,
    cumCo2Kg: 0,
    peakWorkingCapitalEur: 0,
    log: [],
  };
}

function summarizeActor(actor) {
  const ebtMarginPct = actor.cumRevenueEur > 0 ? (actor.cumEbtEur / actor.cumRevenueEur) * 100 : 0;
  const serviceLevelPct = actor.cumDemand > 0 ? Math.min(100, ((actor.cumDemand - actor.cumStockouts) / actor.cumDemand) * 100) : 100;
  const co2Tonnes = actor.cumCo2Kg / 1000;
  const co2PerUnitKg = actor.cumMoved > 0 ? actor.cumCo2Kg / actor.cumMoved : 0.44;
  const balancedScore = computeBalancedScore({
    ebtMarginPct,
    serviceLevelPct,
    peakWorkingCapitalEur: actor.peakWorkingCapitalEur,
    co2PerUnitKg,
  });
  return {
    cashEur: Math.round(actor.cashEur),
    onHand: Math.round(actor.onHand),
    pipelineUnits: Math.round(sumPipelineUnits(actor.pipeline, (actor.log.length || 0) - 1)),
    ebtEur: Math.round(actor.cumEbtEur),
    ebtMarginPct: Number(ebtMarginPct.toFixed(2)),
    peakWorkingCapitalEur: Math.round(actor.peakWorkingCapitalEur),
    serviceLevelPct: Number(serviceLevelPct.toFixed(2)),
    co2Tonnes: Number(co2Tonnes.toFixed(1)),
    co2PerUnitKg: Number(co2PerUnitKg.toFixed(2)),
    balancedScore: Number(balancedScore.toFixed(1)),
    totalLiquidated: Math.round(actor.cumLiquidated),
    totalStockouts: Math.round(actor.cumStockouts),
  };
}

function cloneActor(actor) {
  return {
    ...actor,
    pipeline: [...actor.pipeline],
    log: [...actor.log],
  };
}

function applyTrimPipeline(pipeline, currentMonth, amount) {
  let rem = amount;
  for (let i = currentMonth + 1; i < pipeline.length && rem > 0; i += 1) {
    const avail = pipeline[i] || 0;
    const take = Math.min(avail, rem);
    pipeline[i] = avail - take;
    rem -= take;
  }
}

/** Deterministic single-turn physics shared identically by Human and OR Bot */
function executeActorTurn(actorIn, monthIdx, forecastSeries, baseDemand, decision, shock, optionId) {
  const actor = cloneActor(actorIn);
  const forecast = forecastSeries[monthIdx];
  let option = null;
  let shockCash = 0;
  let demandMult = 1.0;
  let priceBonus = 0;
  let instantAir = 0;
  let minOceanPct = 60;

  if (shock) {
    option = shock.options.find((o) => o.id === optionId) || shock.options[0];
    const fx = option.effects || {};
    if (fx.leadTimeDelta) actor.leadTimeDays = clamp(actor.leadTimeDays + fx.leadTimeDelta, 25, 75, actor.leadTimeDays);
    if (fx.oceanDistanceDelta) actor.oceanDistanceKm = clamp(actor.oceanDistanceKm + fx.oceanDistanceDelta, 12_000, 35_000, actor.oceanDistanceKm);
    if (fx.warehouseFactorSet) actor.warehouseFactor = fx.warehouseFactorSet;
    if (fx.carbonPriceSet) actor.carbonPriceEur = fx.carbonPriceSet;
    if (fx.airDistanceScale) actor.airDistanceKm = Math.round(MODEL.airBaseKm * fx.airDistanceScale);
    if (fx.airRateDelta) actor.airRateEur = Math.max(3.5, actor.airRateEur + fx.airRateDelta);
    if (fx.cashDeltaEur) shockCash = fx.cashDeltaEur;
    if (fx.demandMult) demandMult = fx.demandMult;
    if (fx.priceBonusEur) priceBonus = fx.priceBonusEur;
    if (fx.instantAirUnits) instantAir = fx.instantAirUnits;
    if (fx.minOceanOrderPct) minOceanPct = fx.minOceanOrderPct;
    if (fx.trimPipelineUnits) applyTrimPipeline(actor.pipeline, monthIdx, fx.trimPipelineUnits);
  }

  const oceanPct = clamp(decision.oceanOrderPct, minOceanPct, 150, 100);
  const airPct = clamp(decision.airChasePct, 0, 40, 0);
  const md = MARKDOWN_MODES[decision.markdownMode] || MARKDOWN_MODES.hold;

  const oceanOrder = Math.round(forecast * (oceanPct / 100));
  const airOrder = Math.round(forecast * (airPct / 100)) + instantAir;

  const arrivalsOcean = actor.pipeline[monthIdx] || 0;
  actor.pipeline[monthIdx] = 0;

  const fastOceanArrival = scheduleOceanOrder(actor.pipeline, monthIdx, oceanOrder, actor.leadTimeDays);

  const available = actor.onHand + arrivalsOcean + fastOceanArrival + airOrder;
  const effectiveDemand = Math.max(4_000, Math.round(baseDemand * demandMult * md.demandLift));
  const sales = Math.min(available, effectiveDemand);
  const stockout = Math.max(0, effectiveDemand - available);
  let endOnHand = available - sales;

  let liquidated = 0;
  if (monthIdx === 11) {
    const carryover = MODEL.baselineMonthlyDemand * 0.40;
    if (endOnHand > carryover) {
      liquidated = endOnHand - carryover;
      endOnHand = carryover;
    }
  }

  const ef = freightEmissionsPerUnit(actor.oceanDistanceKm, actor.airDistanceKm);
  const revenue = sales * ((MODEL.unitPriceEur + priceBonus) * md.priceFactor);
  const cogs = sales * MODEL.unitCostEur;
  const freight = oceanOrder * MODEL.oceanFreightEur + airOrder * actor.airRateEur;
  const monthCo2Kg = oceanOrder * ef.oceanKg + airOrder * ef.airKg;
  const carbonCost = (monthCo2Kg / 1000) * actor.carbonPriceEur;

  const endPipeline = sumPipelineUnits(actor.pipeline, monthIdx);
  const avgOnHand = (actor.onHand + endOnHand) * 0.5;
  const workingCapital = (endOnHand + endPipeline) * MODEL.unitCostEur;
  const holdingCost =
    (avgOnHand * MODEL.unitCostEur + endPipeline * MODEL.unitCostEur) * (MODEL.annualWacc / 12) +
    avgOnHand * MODEL.warehouseFeePerUnitMo * actor.warehouseFactor;
  const stockoutPenalty = stockout * MODEL.stockoutPenaltyEur;
  const liquidationLoss = liquidated * (MODEL.unitCostEur - MODEL.liquidationSalvageEur);
  const monthEbt = revenue - cogs - freight - carbonCost - holdingCost - stockoutPenalty - liquidationLoss - MODEL.fixedOpexMonthlyEur + shockCash;

  actor.cashEur += monthEbt;
  actor.onHand = endOnHand;
  actor.cumRevenueEur += revenue;
  actor.cumEbtEur += monthEbt;
  actor.cumDemand += effectiveDemand;
  actor.cumStockouts += stockout;
  actor.cumSold += sales;
  actor.cumLiquidated += liquidated;
  actor.cumMoved += oceanOrder + airOrder;
  actor.cumCo2Kg += monthCo2Kg;
  if (workingCapital > actor.peakWorkingCapitalEur) actor.peakWorkingCapitalEur = workingCapital;

  const entry = {
    month: MONTHS[monthIdx],
    monthIndex: monthIdx,
    forecast,
    demand: effectiveDemand,
    sales: Math.round(sales),
    stockout: Math.round(stockout),
    liquidated: Math.round(liquidated),
    oceanOrderPct: oceanPct,
    airChasePct: airPct,
    markdownMode: md.id,
    oceanOrder,
    airOrder,
    arrivalsOcean: Math.round(arrivalsOcean),
    endOnHand: Math.round(endOnHand),
    endPipeline: Math.round(endPipeline),
    workingCapitalEur: Math.round(workingCapital),
    ebtEur: Math.round(monthEbt),
    cashEur: Math.round(actor.cashEur),
    co2Tonnes: Number((monthCo2Kg / 1000).toFixed(2)),
    shockId: shock ? shock.id : null,
    shockOptionId: option ? option.id : null,
    shockOptionLabel: option ? option.label : null,
  };
  actor.log.push(entry);
  return actor;
}

/**
 * Deterministic Shadow OR Optimizer Bot choosing strictly from information
 * visible on the current turn (forecast + active shock, never peeking future demand).
 */
function pickBotDecision(botActor, monthIdx, forecastSeries, shock) {
  const forecast = forecastSeries[monthIdx];
  let bestOptId = shock ? shock.options[0].id : null;
  if (shock) {
    // Evaluate shock options using current inventory buffer vs disruption penalty
    const coverNow = (botActor.onHand + (botActor.pipeline[monthIdx] || 0)) / Math.max(1, forecast);
    let bestOptScore = -Infinity;
    for (const opt of shock.options) {
      const fx = opt.effects || {};
      const demandNeed = forecast * (fx.demandMult || 1.0);
      const addedAir = fx.instantAirUnits || 0;
      const delayCost = (fx.leadTimeDelta || 0) * 28;
      const cashTerm = (fx.cashDeltaEur || 0) / 1000;
      const carbonCost = (fx.carbonPriceSet || botActor.carbonPriceEur) * 1.4;
      const priceGain = (fx.priceBonusEur || 0) * 110;
      const fillBonus = coverNow < 1.15 && addedAir > 0 ? addedAir * 0.012 : -addedAir * 0.004;
      const trimBonus = coverNow > 1.35 && fx.trimPipelineUnits ? fx.trimPipelineUnits * 0.011 : 0;
      const moqPenalty = monthIdx >= 6 && (fx.minOceanOrderPct || 60) > 100 ? -180 : 0;
      const s = cashTerm - delayCost - carbonCost + priceGain + fillBonus + trimBonus + moqPenalty + (demandNeed > forecast ? 0 : 0);
      if (s > bestOptScore) {
        bestOptScore = s;
        bestOptId = opt.id;
      }
    }
  }

  const optFx = shock ? (shock.options.find((o) => o.id === bestOptId)?.effects || {}) : {};
  const minOcean = optFx.minOceanOrderPct || 60;
  const arr = botActor.pipeline[monthIdx] || 0;
  const lagMonths = Math.max(1, Math.round(botActor.leadTimeDays / 30));
  const futureIdx = Math.min(11, monthIdx + lagMonths);
  // Target 1.0 month future demand + modest safety cover (leaner heading into Dec)
  const safetyCoverMonths = monthIdx >= 9 ? 0.35 : monthIdx >= 7 ? 0.65 : 0.72;
  const targetPosition = forecastSeries[futureIdx] * (1 + safetyCoverMonths);
  const pipeAhead = sumPipelineUnits(botActor.pipeline, monthIdx);
  const projInv = Math.max(0, botActor.onHand + arr + pipeAhead - forecast * lagMonths);
  const desiredPct = Math.round(((targetPosition - projInv) / Math.max(1, forecast)) * 100 / 10) * 10;
  const oceanOrderPct = monthIdx >= 10
    ? clamp(Math.min(desiredPct, 65), minOcean, 100, minOcean)
    : clamp(desiredPct + 35, minOcean, 130, 100);

  const immediateNeed = forecast * (optFx.demandMult || 1.0) * 1.08;
  const shortage = Math.max(0, immediateNeed - (botActor.onHand + arr + (optFx.instantAirUnits || 0)));
  const airPctRaw = Math.ceil((shortage / Math.max(1, forecast)) * 100 / 5) * 5;
  const airCap = botActor.carbonPriceEur >= 115 ? 10 : botActor.leadTimeDays >= 45 ? 20 : 12;
  const airChasePct = clamp(airPctRaw, 0, airCap, 0);

  let markdownMode = 'hold';
  const coverMonths = (botActor.onHand + arr) / Math.max(1, forecast);
  if (monthIdx === 11 && coverMonths > 1.45) markdownMode = 'clearance';
  else if (monthIdx >= 10 && coverMonths > 1.9) markdownMode = 'targeted';

  return { oceanOrderPct, airChasePct, markdownMode, shockOptionId: bestOptId };
}

/** Initialize a fresh 12-Month Season Challenge state */
export function createGame(scenarioId = 'balanced_year', seedInput = null) {
  const scenario = getScenario(scenarioId);
  const seed = Number.isFinite(Number(seedInput)) ? Math.round(Number(seedInput)) : scenario.defaultSeed;
  const series = generateDemandSeries(seed, scenario.baseVolatility, 1.0);
  return {
    scenario,
    seed,
    monthIndex: 0,
    finished: false,
    forecast: series.forecast,
    actualDemand: series.actual,
    human: createActor(scenario, series.forecast),
    bot: createActor(scenario, series.forecast),
    review: null,
  };
}

/** Get current active shock (null when finished or quiet month) */
export function getActiveShock(state) {
  if (state.finished || state.monthIndex >= 12) return null;
  return getShockForMonth(state.scenario, state.monthIndex);
}

/** Build end-of-year Boardroom Review from final state */
export function finalizeGame(state) {
  const human = summarizeActor(state.human);
  const bot = summarizeActor(state.bot);
  const grade = computeGrade(human.balancedScore, bot.balancedScore);
  const archetype = classifyArchetype(human, bot, state.human.log);
  const coaching = buildCoachingTakeaways(state.human.log, state.bot.log, human, bot);
  return {
    scenarioName: state.scenario.name,
    seed: state.seed,
    grade,
    archetype,
    human,
    bot,
    deltas: {
      ebtEur: human.ebtEur - bot.ebtEur,
      ebtMarginPct: Number((human.ebtMarginPct - bot.ebtMarginPct).toFixed(2)),
      peakWorkingCapitalEur: human.peakWorkingCapitalEur - bot.peakWorkingCapitalEur,
      serviceLevelPct: Number((human.serviceLevelPct - bot.serviceLevelPct).toFixed(2)),
      co2Tonnes: Number((human.co2Tonnes - bot.co2Tonnes).toFixed(1)),
      balancedScore: Number((human.balancedScore - bot.balancedScore).toFixed(1)),
    },
    coaching,
  };
}

/** Advance exactly one turn for both Human and Shadow OR Bot */
export function stepTurn(state, decision = {}) {
  if (state.finished || state.monthIndex >= 12) return state;
  const monthIdx = state.monthIndex;
  const shock = getShockForMonth(state.scenario, monthIdx);
  const baseDemand = state.actualDemand[monthIdx];

  const botDecision = pickBotDecision(state.bot, monthIdx, state.forecast, shock);
  const nextHuman = executeActorTurn(
    state.human,
    monthIdx,
    state.forecast,
    baseDemand,
    decision,
    shock,
    decision.shockOptionId
  );
  const nextBot = executeActorTurn(
    state.bot,
    monthIdx,
    state.forecast,
    baseDemand,
    botDecision,
    shock,
    botDecision.shockOptionId
  );

  const nextMonth = monthIdx + 1;
  const finished = nextMonth >= 12;
  const nextState = {
    ...state,
    monthIndex: nextMonth,
    finished,
    human: nextHuman,
    bot: nextBot,
    review: null,
  };
  if (finished) {
    nextState.review = finalizeGame(nextState);
  }
  return nextState;
}

export { summarizeActor };
export { SCENARIOS, getScenario } from './shocks.mjs';
export { MONTH_NAMES } from './catalog.mjs';
export { createIbpGame, getDefaultMonthDecision, previewMonthPlan, commitIbpMonth, evaluateIbpGame, MARKDOWN_ACTIONS } from './ibp-cycle.mjs';
