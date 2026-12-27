import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOMAIN_IDS, DOMAIN_PACKS, FASHION_ANNUAL_BASE_UNITS, FASHION_BASE_SKU_COUNT,
  FASHION_FAMILIES, FASHION_HUBS, FASHION_MONTH_NAMES, FASHION_ROLEPLAY_SEATS,
  FASHION_SCENARIOS, FASHION_SEASONALITY_WEIGHTS, FASHION_SHOCK_DECK,
  FASHION_STAKEHOLDERS, getDomainPack, isFashionScenario, resolveDomainId,
} from '../src/engine/domain-packs.mjs';
import {
  AUTO_RENT_PER_UNIT_MO, AUTO_UNIT_COST_EUR, FORCED_LIQ_COGS_MULT,
  MANUAL_OVERFLOW_SURCHARGE_EUR, MANUAL_PROACTIVE_MULT, MANUAL_PROACTIVE_UNIT_EUR,
  MANUAL_REACTIVE_MULT, MANUAL_REACTIVE_UNIT_EUR, MANUAL_RENT_PER_UNIT_MO,
  PROACTIVE_CLEARANCE_COGS_MULT, PROACTIVE_INCR_EUR, REACTIVE_INCR_EUR,
  WHOLESALE_REALIZATION_HAIRCUT_PCT,
  computeFaceVsAllInMargin, computeFashionCubeMetrics, computeFashionWorkloadMix,
  computeNonMoverStorageFee, computeWeatherProfile,
  evaluateFashionFlow, getFashionAutoWaveCap, reconcileFashionNonMovers,
} from '../src/engine/fashion-physics.mjs';
import { evaluateMultiConstraints } from '../src/engine/constraints-lp.mjs';
import {
  EXAMPLE_LABEL_PACK_TEMPLATE, LABEL_PACK_STORAGE_KEY, clearLabelPack,
  decodeLabelPackHash, encodeLabelPackHash, loadSavedLabelPack,
  resolvePackLabel, sanitizeLabelPack, saveLabelPack,
} from '../src/engine/label-pack.mjs';
import { BASE_SKU_COUNT, computeTailExitUnitLossEur, evaluatePortfolioPolicy } from '../src/engine/portfolio-engine.mjs';
import { computeEconomicServiceTarget } from '../src/engine/inventory-science.mjs';
import {
  ALL_SCENARIOS, SCENARIOS, getScenario, getScenariosForDomain, getShockForMonth,
} from '../src/engine/shocks.mjs';
import {
  FAMILY_ASP_WEIGHTS, FAMILY_VALUE_WEIGHTS, computePortfolioValueMetrics,
  getFamilyAspWeights, getFamilyValueWeights,
} from '../src/engine/forecast-metrics.mjs';
import { generateDemandHistory, runForecastArena } from '../src/engine/forecast-models.mjs';
import { generateSalesInputs } from '../src/engine/demand-consensus.mjs';
import { createVintageTracker, realizeMonthVintage, recordCycleVintage, summarizeVintageMetrics } from '../src/engine/vintage-fva.mjs';
import { evaluateSupplyConstraints } from '../src/engine/supply-network.mjs';
import { evaluateSleeperBreakout } from '../src/engine/portfolio-engine.mjs';
import { runExecutiveDebate } from '../src/engine/finance-bridge.mjs';

test('domain-packs exports valid fiscal calendar, weights summing to 12.00, and dual peaks', () => {
  assert.deepEqual([...DOMAIN_IDS], ['consumer_goods', 'fashion_house']);
  assert.equal(FASHION_MONTH_NAMES.length, 12);
  assert.equal(FASHION_MONTH_NAMES[0], 'Aug');
  assert.equal(FASHION_MONTH_NAMES[5], 'Jan');
  assert.equal(FASHION_MONTH_NAMES[11], 'Jul');

  const weightSum = FASHION_SEASONALITY_WEIGHTS.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(weightSum - 12.0) < 1e-9, `Expected sum 12.0, got ${weightSum}`);
  assert.ok(FASHION_SEASONALITY_WEIGHTS[1] > 1.0 && FASHION_SEASONALITY_WEIGHTS[3] > 1.2);
  assert.ok(FASHION_SEASONALITY_WEIGHTS[7] > 1.0 && FASHION_SEASONALITY_WEIGHTS[8] > 1.1);

  assert.equal(FASHION_ANNUAL_BASE_UNITS, 600_000);
  assert.equal(FASHION_BASE_SKU_COUNT, 100_000);
  assert.ok(Math.abs(FASHION_FAMILIES.reduce((s, f) => s + f.share, 0) - 1.0) < 1e-9);
  assert.ok(Math.abs(FASHION_STAKEHOLDERS.reduce((s, st) => s + st.trustWeight, 0) - 1.0) < 1e-9);
  assert.equal(FASHION_HUBS.length, 2);
  assert.equal(Object.keys(FASHION_SHOCK_DECK).length, 5);
  assert.equal(FASHION_SCENARIOS.length, 4);
  assert.ok(FASHION_SCENARIOS.every((s) => s.id.startsWith('fashion_') && s.domainId === 'fashion_house'));

  const seatIds = [...FASHION_ROLEPLAY_SEATS].map((s) => s.id);
  assert.deepEqual(seatIds, ['portfolio', 'sales', 'operations', 'logistics', 'customer']);
  assert.deepEqual([...FASHION_ROLEPLAY_SEATS.logistics.ownedKeys], ['airChasePct', 'hubShiftPct', 'shockOptionId']);

  assert.equal(isFashionScenario('fashion_balanced'), true);
  assert.equal(isFashionScenario('balanced_year'), false);
  assert.equal(resolveDomainId({ scenarioId: 'fashion_weather_delay' }), 'fashion_house');
  assert.equal(resolveDomainId({ domainId: 'fashion_house' }), 'fashion_house');
  assert.equal(resolveDomainId({}), 'consumer_goods');
  assert.equal(getDomainPack('fashion_balanced'), DOMAIN_PACKS.fashion_house);
  assert.equal(getDomainPack('consumer_goods'), DOMAIN_PACKS.consumer_goods);
});

test('fashion-physics handling cost multipliers match 4.0x proactive and 1.5x (6.0x auto) reactive', () => {
  assert.equal(AUTO_UNIT_COST_EUR, 0.55);
  assert.equal(MANUAL_PROACTIVE_MULT, 4.0);
  assert.equal(MANUAL_REACTIVE_MULT, 1.5);
  assert.ok(Math.abs(MANUAL_PROACTIVE_UNIT_EUR - AUTO_UNIT_COST_EUR * 4.0) < 1e-9);
  assert.ok(Math.abs(MANUAL_REACTIVE_UNIT_EUR - MANUAL_PROACTIVE_UNIT_EUR * 1.5) < 1e-9);
  assert.ok(Math.abs(MANUAL_REACTIVE_UNIT_EUR - AUTO_UNIT_COST_EUR * 6.0) < 1e-9);
  assert.ok(Math.abs(PROACTIVE_INCR_EUR - (MANUAL_PROACTIVE_UNIT_EUR - AUTO_UNIT_COST_EUR)) < 1e-9);
  assert.ok(Math.abs(REACTIVE_INCR_EUR - (MANUAL_REACTIVE_UNIT_EUR - AUTO_UNIT_COST_EUR)) < 1e-9);
  assert.equal(MANUAL_RENT_PER_UNIT_MO, 0.34);
  assert.equal(AUTO_RENT_PER_UNIT_MO, 0.10);
  assert.ok(Math.abs(MANUAL_RENT_PER_UNIT_MO - AUTO_RENT_PER_UNIT_MO - 0.24) < 1e-9);
  assert.equal(MANUAL_OVERFLOW_SURCHARGE_EUR, 0.35);
  assert.equal(PROACTIVE_CLEARANCE_COGS_MULT, 0.3514);
  assert.equal(FORCED_LIQ_COGS_MULT, 0.86);
});

test('evaluateFashionFlow distinguishes AW wave-speed bind vs SS non-mover space bind and late-arrival cliff', () => {
  const awBase = evaluateFashionFlow({
    monthIdx: 2, totalDemandUnits: 54_000, onHandUnits: 32_000, wholesaleShare: 0.35,
    proactiveOffloadPct: 0, nonMoverStartUnits: 12_000, effLeadDays: 36,
  });
  assert.equal(awBase.seasonTag, 'AW');
  assert.equal(awBase.bindingMode, 'aw_wave_speed');
  assert.ok(awBase.reactiveOverflowUnits > 0);
  assert.equal(awBase.reactiveDoubleHandleCostEur, Math.round(awBase.reactiveOverflowUnits * REACTIVE_INCR_EUR));
  assert.equal(awBase.lateArrivalMissedUnits, 0);

  const awOffload = evaluateFashionFlow({
    monthIdx: 2, totalDemandUnits: 54_000, onHandUnits: 32_000, wholesaleShare: 0.35,
    proactiveOffloadPct: 35, nonMoverStartUnits: 12_000, effLeadDays: 36,
  });
  assert.ok(awOffload.reactiveOverflowUnits < awBase.reactiveOverflowUnits);
  assert.ok(awOffload.manualOverflowCostEur < awBase.manualOverflowCostEur);
  assert.equal(awOffload.proactiveSavingsVsReactiveEur, Math.round(awOffload.proactiveOffloadUnits * 1.10));

  const awLate = evaluateFashionFlow({
    monthIdx: 2, totalDemandUnits: 54_000, effLeadDays: 50, nonMoverStartUnits: 12_000,
  });
  assert.ok(awLate.lateArrivalMissedUnits > 0);
  assert.ok(awLate.nonMoverEndUnits > awBase.nonMoverEndUnits);

  const ssBound = evaluateFashionFlow({
    monthIdx: 8, totalDemandUnits: 48_000, onHandUnits: 30_000, wholesaleShare: 0.35,
    proactiveOffloadPct: 0, nonMoverStartUnits: 29_000, effLeadDays: 36,
  });
  assert.equal(ssBound.seasonTag, 'SS');
  assert.equal(ssBound.bindingMode, 'ss_nonmover_space');
  assert.ok(ssBound.manualOverflowSurchargeEur > 0);
  assert.equal(ssBound.autoWaveLoadUnits <= ssBound.autoWaveCap, true);

  const janClear = evaluateFashionFlow({
    monthIdx: 5, totalDemandUnits: 36_000, onHandUnits: 30_000, skuClearancePct: 25, nonMoverStartUnits: 16_000,
  });
  assert.equal(janClear.isClearanceMonth, true);
  assert.equal(janClear.proactiveClearedUnits, 4_000);
  assert.ok(janClear.proactiveClearanceLossEur > 0);
});

test('computeWeatherProfile is deterministic and fashion_weather_delay triggers warm autumn shift', () => {
  const p1 = computeWeatherProfile(4108, 'fashion_weather_delay');
  const p2 = computeWeatherProfile(4108, 'fashion_weather_delay');
  assert.deepEqual(p1, p2);
  assert.equal(p1.regimeId, 'warm_autumn_delay');
  assert.equal(p1.monthlyDemandMults.length, 12);
  assert.ok(p1.monthlyDemandMults[0] < 0.95 && p1.monthlyDemandMults[1] < 0.95);
  assert.ok(p1.monthlyDemandMults[2] > 1.08 && p1.monthlyDemandMults[3] > 1.10);
  assert.ok(p1.monthlyDemandMults.every((v) => v >= 0.84 && v <= 1.18));
});

test('computeFaceVsAllInMargin flags high-margin illusion when leakage erodes face GM', () => {
  const trapped = computeFaceVsAllInMargin({
    revenueEur: 2_500_000, cogsEur: 950_000,
    freightEur: 180_000, carbonCostEur: 95_000,
    manualOverflowCostEur: 85_000, nonMoverStorageFeeEur: 60_000,
    liquidationLossEur: 90_000, holdingEur: 45_000, fixedOpexEur: 700_000,
    ebtEur: 295_000,
  });
  assert.equal(trapped.faceGrossMarginPct, 62);
  assert.equal(trapped.allInNetPct, 11.8);
  assert.equal(trapped.illusionAlert, true);
  assert.equal(trapped.hiddenLeakageEur, 555_000);

  const healthy = computeFaceVsAllInMargin({
    revenueEur: 2_500_000, cogsEur: 950_000,
    freightEur: 90_000, carbonCostEur: 15_000,
    manualOverflowCostEur: 12_000, nonMoverStorageFeeEur: 8_000,
    liquidationLossEur: 15_000, holdingEur: 20_000, fixedOpexEur: 700_000,
    ebtEur: 690_000,
  });
  assert.equal(healthy.illusionAlert, false);
  assert.equal(healthy.allInNetPct, 27.6);
});

test('portfolio-engine keeps CG 1,200 80/20 bit-identical and models fashion 100k 90/10 curve', () => {
  const cgOmitted = evaluatePortfolioPolicy({ tailCutPct: 16, npiGate: 'phased_focus' });
  const cgExplicit = evaluatePortfolioPolicy({ tailCutPct: 16, npiGate: 'phased_focus', domainId: 'consumer_goods' });
  assert.deepEqual(cgOmitted, cgExplicit);
  assert.equal(cgOmitted.baseSkuCount, BASE_SKU_COUNT);
  assert.equal(cgOmitted.paretoLabel, '80/20');
  assert.equal(cgOmitted.sweetSpotStatus, 'optimal_zone');

  const f0 = evaluatePortfolioPolicy({ tailCutPct: 0, domainId: 'fashion_house' });
  const f24 = evaluatePortfolioPolicy({ tailCutPct: 24, domainId: 'fashion_house' });
  const f30 = evaluatePortfolioPolicy({ tailCutPct: 30, domainId: 'fashion_house' });
  const f35 = evaluatePortfolioPolicy({ tailCutPct: 35, domainId: 'fashion_house' });

  assert.equal(f0.baseSkuCount, 100_000);
  assert.equal(f0.activeSkuCount, 100_000);
  assert.equal(f0.paretoLabel, '90/10');
  assert.equal(f0.sweetSpotStatus, 'under_pruned');
  assert.equal(f24.sweetSpotStatus, 'optimal_zone');
  assert.equal(f24.activeSkuCount, 76_000);
  assert.equal(f30.sweetSpotStatus, 'optimal_zone');
  assert.ok(f30.netDemandRetentionMult >= 0.97, `Expected >=0.97 retention at 30%, got ${f30.netDemandRetentionMult}`);
  assert.equal(f35.sweetSpotStatus, 'over_pruned');
  assert.ok(f35.complexityCostSavedEur > evaluatePortfolioPolicy({ tailCutPct: 35 }).complexityCostSavedEur);

  const peak = f24.paretoCurve.reduce((best, pt) => (pt.netMonthlyValueEur > best.netMonthlyValueEur ? pt : best));
  assert.ok(peak.cutPct >= 18 && peak.cutPct <= 30, `Fashion Pareto peak at ${peak.cutPct}%`);
});

test('label-pack sanitizes unsafe inputs, round-trips #pack= hash, and manages storage', () => {
  assert.equal(sanitizeLabelPack(null), null);
  assert.equal(sanitizeLabelPack([]), null);
  const dirty = {
    packName: '  <b>Workshop\u0000 Pack</b>  ' + 'X'.repeat(80),
    orgName: 'Alpha Group',
    unknownKey: 'dropped',
    __proto__: { polluted: true },
    hubs: { auto: 'Fast<script>Hub', extra: 'no' },
    brands: { hero: 'Trend Line' },
  };
  const clean = sanitizeLabelPack(dirty);
  assert.ok(clean && Object.isFrozen(clean));
  assert.ok(!clean.packName.includes('<') && !clean.packName.includes('>') && clean.packName.length <= 48);
  assert.equal('unknownKey' in clean, false);
  assert.equal(({}).polluted, undefined);
  assert.equal(clean.hubs.auto, 'FastscriptHub');
  assert.equal(resolvePackLabel(clean, 'brands.hero', 'fallback'), 'Trend Line');
  assert.equal(resolvePackLabel(clean, 'brands.core', 'Core Fallback'), 'Core Fallback');
  assert.equal(resolvePackLabel(clean, '__proto__.polluted', 'safe'), 'safe');

  const hash = encodeLabelPackHash(EXAMPLE_LABEL_PACK_TEMPLATE);
  assert.ok(hash.startsWith('#pack='));
  assert.deepEqual(decodeLabelPackHash(`https://example.org/app/${hash}`), EXAMPLE_LABEL_PACK_TEMPLATE);
  assert.equal(decodeLabelPackHash('#pack=!!!invalid!!!'), null);
  assert.equal(decodeLabelPackHash(''), null);

  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k),
  };
  saveLabelPack(clean, mockStorage);
  assert.ok(mem.has(LABEL_PACK_STORAGE_KEY));
  assert.deepEqual(loadSavedLabelPack(mockStorage), clean);
  clearLabelPack(mockStorage);
  assert.equal(loadSavedLabelPack(mockStorage), null);
});

test('shocks.mjs preserves CG SCENARIOS while serving fashion scenarios and shocks', () => {
  assert.equal(SCENARIOS.length, 4);
  assert.equal(ALL_SCENARIOS.length, 8);
  assert.deepEqual(getScenariosForDomain('consumer_goods'), SCENARIOS);
  assert.deepEqual(getScenariosForDomain('fashion_house'), FASHION_SCENARIOS);
  assert.equal(getScenario('red_sea').id, 'red_sea_crisis');
  assert.equal(getScenario('fashion_weather_delay').id, 'fashion_weather_delay');
  assert.equal(getScenario('f_margin').id, 'fashion_margin_trap');

  const sc = getScenario('fashion_weather_delay');
  assert.equal(getShockForMonth(sc, 1)?.id, 'aw_weather_delay');
  assert.equal(getShockForMonth(sc, 4)?.id, 'red_sea_reroute');
  assert.equal(getShockForMonth(sc, 9)?.id, 'ss_cold_spring');
  assert.equal(getShockForMonth(sc, 0), null);
});

test('v11.1 Fashion forecast history, arena labels, and value weights are domain-coherent', () => {
  const cgHist = generateDemandHistory(2026, 18);
  assert.deepEqual(cgHist, generateDemandHistory(2026, 18, 'consumer_goods'));
  assert.equal(cgHist.core[0].label, 'Jan Y1');

  const fhHist = generateDemandHistory(2027, 20, 'fashion_house');
  assert.equal(fhHist.core[0].label, 'Aug Y1');
  assert.equal(fhHist.core[11].label, 'Jul Y1');
  assert.equal(fhHist.core[12].label, 'Aug Y2');
  const coreSum = fhHist.core.reduce((s, p) => s + p.units, 0);
  const totalSum = coreSum + fhHist.seasonal.reduce((s, p) => s + p.units, 0) + fhHist.hero.reduce((s, p) => s + p.units, 0);
  const coreShare = coreSum / totalSum;
  assert.ok(coreShare > 0.36 && coreShare < 0.48, `Expected ~0.42 core share, got ${coreShare.toFixed(3)}`);

  const arena = runForecastArena({ historyByFamily: fhHist, monthIdx: 0, domainId: 'fashion_house' });
  assert.equal(arena.models[0].bandByMonth[0].label, 'Aug');
  assert.equal(arena.models[0].bandByMonth[5].label, 'Jan');
  assert.equal(arena.models[0].bandByMonth[11].label, 'Jul');

  assert.deepEqual(FAMILY_VALUE_WEIGHTS, { core: 17.5, seasonal: 24.5, hero: 35 });
  assert.deepEqual(FAMILY_ASP_WEIGHTS, { core: 32, seasonal: 44, hero: 58 });
  assert.deepEqual(getFamilyValueWeights('fashion_house'), { core: 21.6, seasonal: 29.8, hero: 36.4 });
  assert.deepEqual(getFamilyAspWeights('fashion_house'), { core: 36, seasonal: 48, hero: 56 });

  const preds = [{ core: 20_000, seasonal: 18_000, hero: 14_000 }];
  const acts = [{ core: 22_000, seasonal: 18_000, hero: 12_000 }];
  const cgVal = computePortfolioValueMetrics(preds, acts, 'margin');
  const fhVal = computePortfolioValueMetrics(preds, acts, 'margin', 'fashion_house');
  assert.notEqual(cgVal.valueBiasPct, fhVal.valueBiasPct);

  const vt = createVintageTracker();
  const rec = recordCycleVintage(vt, {
    monthIdx: 0, statByFamily: preds[0], salesByFamily: preds[0], consensusByFamily: preds[0],
    prevLag1Total: 48_000, domainId: 'fashion_house',
  });
  assert.equal(rec.monthLabel, 'Aug');
  realizeMonthVintage(vt, { monthIdx: 0, actualByFamily: acts[0], domainId: 'fashion_house' });
  const sum = summarizeVintageMetrics(vt, 'fashion_house');
  assert.equal(sum.familyAccountability.find((f) => f.familyId === 'hero').familyName, 'Fast-Trend House');
});

test('v11.1 Fashion stakeholders and labelPack brands propagate through generateSalesInputs', () => {
  const cg = generateSalesInputs({ statByFamily: { core: 22_000, seasonal: 18_000, hero: 10_000 }, seed: 2026 });
  assert.equal(cg.proposals[0].stakeholderName, 'VP Retail & Wholesale');
  assert.equal(cg.proposals[0].historicalBiasPct, 12.5);

  const pack = sanitizeLabelPack({ brands: { hero: 'Trend Studio', core: 'Denim Lab' } });
  const fh = generateSalesInputs({
    statByFamily: { core: 21_000, seasonal: 17_500, hero: 11_500 },
    seed: 7305, domainId: 'fashion_house', labelPack: pack,
  });
  assert.equal(fh.proposals[0].stakeholderName, 'Fast-Trend Brand Director');
  assert.equal(fh.proposals[0].historicalBiasPct, 14.0);
  assert.equal(fh.proposals[0].familyName, 'Trend Studio');
  assert.equal(fh.proposals[1].historicalBiasPct, 3.0);
  assert.equal(fh.proposals[2].historicalBiasPct, -5.0);
  assert.equal(fh.proposals[2].familyName, 'Denim Lab');
});

test('v11.1 supply-network uses Fashion hubs, labelPack, proactiveOffloadPct, and fixes ration_defer', () => {
  const pack = sanitizeLabelPack({ hubs: { auto: 'AutoHub Alpha', manual: 'Overflow Beta' } });
  const fh0 = evaluateSupplyConstraints({
    totalConsensusUnits: 64_000, onHandByFamily: { core: 14_000, seasonal: 12_000, hero: 8_000 },
    domainId: 'fashion_house', proactiveOffloadPct: 0, labelPack: pack, monthIdx: 4, policyMaturity: 'l3_dynamic',
  });
  const fh20 = evaluateSupplyConstraints({
    totalConsensusUnits: 64_000, onHandByFamily: { core: 14_000, seasonal: 12_000, hero: 8_000 },
    domainId: 'fashion_house', proactiveOffloadPct: 20, labelPack: pack, monthIdx: 4, policyMaturity: 'l3_dynamic',
  });
  const fh40 = evaluateSupplyConstraints({
    totalConsensusUnits: 64_000, onHandByFamily: { core: 14_000, seasonal: 12_000, hero: 8_000 },
    domainId: 'fashion_house', proactiveOffloadPct: 40, labelPack: pack, monthIdx: 4, policyMaturity: 'l3_dynamic',
  });

  assert.equal(fh0.hubs[0].name, 'AutoHub Alpha');
  assert.equal(fh0.hubs[1].name, 'Overflow Beta');
  assert.equal(fh0.northCap, 46_000);
  assert.equal(fh0.centralCap, 28_000);
  assert.equal(fh0.graph.nodes.find((n) => n.id === 'north_hub').label, 'AutoHub Alpha');
  assert.equal(fh0.graph.nodes.find((n) => n.id === 'central_hub').label, 'Overflow Beta');
  assert.ok(fh20.northHubUtilPct < fh0.northHubUtilPct, 'proactiveOffloadPct=20 must lower Automated Hub util');
  assert.ok(fh40.northHubUtilPct < fh20.northHubUtilPct, 'proactiveOffloadPct=40 must further lower Automated Hub util');
  assert.ok(fh20.peakHubUtilPct < fh0.peakHubUtilPct, 'proactiveOffloadPct=20 must relieve peak hub util');

  // Verify ration_defer has zero cash rebate and never boosts peak fill rate
  const spikeBase = evaluateSupplyConstraints({
    totalConsensusUnits: 72_000, onHandByFamily: { core: 10_000, seasonal: 8_000, hero: 6_000 },
    shock: { id: 'viral_sku_spike', demandMult: 1.25, hubCapMult: 0.9, factoryCapMult: 0.95 },
  });
  const spikeRation = evaluateSupplyConstraints({
    totalConsensusUnits: 72_000, onHandByFamily: { core: 10_000, seasonal: 8_000, hero: 6_000 },
    shock: { id: 'viral_sku_spike', demandMult: 1.25, hubCapMult: 0.9, factoryCapMult: 0.95 },
    opsResponseId: 'ration_defer',
  });
  assert.equal(spikeRation.opsResponseCostEur, 0);
  assert.ok(spikeRation.constrainedSupplyUnits < spikeBase.constrainedSupplyUnits);
  const rationOpt = spikeBase.pushbackOptions.find((o) => o.id === 'ration_defer');
  assert.equal(rationOpt.effects.directCostEur, 0);
  assert.ok(rationOpt.fillRateDeltaPp <= 0);
});

test('v11.1 Fashion sleeper threshold (28%) and executive debate packages match Fashion calibration', () => {
  const cg24 = evaluateSleeperBreakout({ seed: null, monthIdx: 5, tailCutPct: 24 });
  const fh24 = evaluateSleeperBreakout({ seed: null, monthIdx: 5, tailCutPct: 24, domainId: 'fashion_house' });
  assert.equal(cg24.sleeperMissRiskPct, 33.0);
  assert.ok(fh24.sleeperMissRiskPct < 20, `Expected Fashion 24% sleeper risk < 20%, got ${fh24.sleeperMissRiskPct}`);

  const cgDebate = runExecutiveDebate({ planMetrics: { ebtEur: 300_000 }, constraints: { peakHubUtilPct: 98 } });
  assert.deepEqual(cgDebate.packages.map((p) => p.decisionPatch.tailCutPct), [16, 12, 8]);

  const fhDebate = runExecutiveDebate({
    planMetrics: { ebtEur: 300_000 }, constraints: { peakHubUtilPct: 98 }, domainId: 'fashion_house',
  });
  assert.deepEqual(fhDebate.packages.map((p) => p.decisionPatch.tailCutPct), [24, 20, 14]);
  assert.deepEqual(fhDebate.packages.map((p) => p.decisionPatch.proactiveOffloadPct), [25, 15, 0]);
  assert.deepEqual(fhDebate.packages.map((p) => p.decisionPatch.skuClearancePct), [20, 10, 0]);
});

test('v11.1.1 generateSalesInputs infers Fashion domain from scenarioId when domainId omitted', () => {
  const res = generateSalesInputs({
    statByFamily: { core: 18_000, seasonal: 15_000, hero: 10_000 },
    monthIdx: 2,
    scenarioId: 'fashion_peak_overflow',
    seed: 2026,
  });
  assert.deepEqual(res.proposals.map((p) => p.stakeholderName), FASHION_STAKEHOLDERS.map((s) => s.name));
});

test('v12.0 fashion-physics helpers: unified auto wave cap, non-mover bounds, clearance inflow fix & reconciliation', () => {
  assert.equal(getFashionAutoWaveCap(0), 52_000);
  assert.equal(getFashionAutoWaveCap(5), 46_000);
  assert.equal(getFashionAutoWaveCap(6), 56_000);
  assert.equal(getFashionAutoWaveCap(7), 64_000);
  assert.equal(getFashionAutoWaveCap(11, 0.9), Math.round(68_000 * 0.9));
  assert.equal(getFashionAutoWaveCap(-1), 68_000);

  // Clearance month does NOT inflate tailBloatInflow with onHand excess
  const m4 = evaluateFashionFlow({ monthIdx: 4, totalDemandUnits: 40_000, onHandUnits: 42_000, tailCutPct: 12, nonMoverStartUnits: 12_000 });
  const m5 = evaluateFashionFlow({ monthIdx: 5, totalDemandUnits: 40_000, onHandUnits: 42_000, tailCutPct: 12, nonMoverStartUnits: 12_000 });
  assert.equal(m5.isClearanceMonth, true);
  assert.equal(m5.tailBloatInflow, m4.tailBloatInflow);
  assert.equal(m5.tailBloatInflow, Math.round((32 - 12) * 85 * (40_000 / 50_000)));

  // NONMOVER_AVG_COGS_EUR = 16.93
  const clr10 = evaluateFashionFlow({ monthIdx: 5, totalDemandUnits: 36_000, onHandUnits: 30_000, skuClearancePct: 10, nonMoverStartUnits: 10_000 });
  assert.equal(clr10.proactiveClearedUnits, 1_000);
  assert.ok(Math.abs(clr10.proactiveClearanceLossEur - Math.round(1_000 * 16.93 * 0.3514)) <= 1);

  // Bound cleanNonMoverStart by onHandUnits & cap proactiveClearedUnits by availableClearanceCap
  const bounded = evaluateFashionFlow({
    monthIdx: 5, totalDemandUnits: 36_000, onHandUnits: 8_000, skuClearancePct: 50,
    nonMoverStartUnits: 25_000, availableClearanceCap: 2_500,
  });
  assert.equal(bounded.proactiveClearedUnits, 2_500);
  const feeCheck = computeNonMoverStorageFee(bounded.nonMoverEndUnits);
  assert.equal(bounded.manualBaseRentEur, feeCheck.manualBaseRentEur);
  assert.equal(bounded.manualOverflowSurchargeEur, feeCheck.manualOverflowSurchargeEur);
  assert.equal(bounded.nonMoverStorageFeeEur, feeCheck.nonMoverStorageFeeEur);

  // Omitting onHandUnits does not artificially clamp unit tests to 30k
  const omittedOh = evaluateFashionFlow({ monthIdx: 8, totalDemandUnits: 40_000, nonMoverStartUnits: 35_000, skuClearancePct: 0 });
  assert.ok(omittedOh.nonMoverEndUnits >= 35_000);
  assert.ok(omittedOh.manualOverflowSurchargeEur > 0);

  // reconcileFashionNonMovers draws down forcedLiquidatedUnits FIRST and bounds by endOnHand
  assert.equal(
    reconcileFashionNonMovers({
      nonMoverStart: 15_000, proactiveClearedUnits: 3_000, forcedLiquidatedUnits: 8_000,
      newNonMoverInflowUnits: 1_500, endOnHand: 22_000,
    }),
    5_500,
  );
  assert.equal(
    reconcileFashionNonMovers({
      nonMoverStart: 10_000, proactiveClearedUnits: 2_000, forcedLiquidatedUnits: 12_000,
      newNonMoverInflowUnits: 5_000, endOnHand: 4_000,
    }),
    4_000,
  );
});

test('v12.0 supply-network, portfolio & inventory-science coherence fixes', () => {
  // SS cap = 68k, rebalance_smooth never undoes proactiveOffloadPct, overtime_3pl suppresses 3PL double-bill
  const fhRebal = evaluateSupplyConstraints({
    totalConsensusUnits: 64_000, onHandByFamily: { core: 14_000, seasonal: 12_000, hero: 8_000 },
    domainId: 'fashion_house', proactiveOffloadPct: 35, monthIdx: 2, policyMaturity: 'l3_dynamic',
  });
  const fhRebalApplied = evaluateSupplyConstraints({
    totalConsensusUnits: 64_000, onHandByFamily: { core: 14_000, seasonal: 12_000, hero: 8_000 },
    domainId: 'fashion_house', proactiveOffloadPct: 35, monthIdx: 2, policyMaturity: 'l3_dynamic',
    opsResponseId: 'rebalance_smooth',
  });
  assert.equal(fhRebal.northCap, 46_000);
  assert.ok(fhRebalApplied.northLoad <= fhRebal.northLoad, 'rebalance_smooth must never reverse proactiveOffloadPct back onto Automated Hub');

  const fhSs = evaluateSupplyConstraints({
    totalConsensusUnits: 64_000, onHandByFamily: { core: 14_000, seasonal: 12_000, hero: 8_000 },
    domainId: 'fashion_house', monthIdx: 8,
  });
  assert.equal(fhSs.northCap, 68_000);

  const fhOtBase = evaluateSupplyConstraints({
    totalConsensusUnits: 74_000, onHandByFamily: { core: 14_000, seasonal: 12_000, hero: 8_000 },
    domainId: 'fashion_house', monthIdx: 2, opsResponseId: 'overtime_3pl',
  });
  assert.ok(fhOtBase.absorbed3plUnits > 0, 'Expected Fashion AW spike to absorb 3PL units');
  assert.equal(fhOtBase.opsResponseCostEur, Math.round(fhOtBase.overtimeUnits * 2.7 + fhOtBase.absorbed3plUnits * 2.75));

  // Bug #18: instantAirUnits adds 0.72x to factoryLoad
  const noAir = evaluateSupplyConstraints({ totalConsensusUnits: 50_000, instantAirUnits: 0 });
  const withAir = evaluateSupplyConstraints({ totalConsensusUnits: 50_000, instantAirUnits: 10_000 });
  assert.equal(withAir.factoryLoad - noAir.factoryLoad, 7_200);

  // CG weighted COGS = 18.00 in portfolio-engine and inventory-science (unified markdown curve)
  assert.equal(computeTailExitUnitLossEur('phased_2m', false), Math.round(Math.max(1.50, 18.00 - (42.20 * (1 - 0.70) * 0.68 - 1.40)) * 100) / 100);
  assert.deepEqual(computeEconomicServiceTarget({}), computeEconomicServiceTarget({ unitCogsEur: 18.0 }));
});

test('v12.1 S3-2, S3-3 & S3-5: seasonal AW/SS cube, NOOS vs Assortment workload, and 4.5% wholesale realization', () => {
  // S3-2: AW (360 pcs/plt · 15 ctns×24, 24->19) vs SS (640 pcs/plt · 20 ctns×32, 32->26) and Feb m=6 blend (458)
  const aug = computeFashionCubeMetrics(0);
  const aw = computeFashionCubeMetrics(2);
  const feb = computeFashionCubeMetrics(6);
  const mar = computeFashionCubeMetrics(7);
  const ss = computeFashionCubeMetrics(8);
  assert.equal(aug.pcsPerPallet, 542);
  assert.equal(aw.pcsPerPallet, 360);
  assert.equal(aw.ctnsPerPallet, 15);
  assert.equal(aw.inboundPcsPerCarton, 24);
  assert.equal(aw.outboundPcsPerCarton, 19);
  assert.equal(feb.pcsPerPallet, 458);
  assert.equal(mar.pcsPerPallet, 556);
  assert.equal(ss.pcsPerPallet, 640);
  assert.equal(ss.ctnsPerPallet, 20);
  assert.equal(ss.inboundPcsPerCarton, 32);
  assert.equal(ss.outboundPcsPerCarton, 26);

  const sfBase = evaluateSupplyConstraints({
    totalConsensusUnits: 52_000, onHandByFamily: { core: 10_000, seasonal: 10_000, hero: 6_000 },
    domainId: 'fashion_house', monthIdx: 2,
  });
  const mcAw = evaluateMultiConstraints({ supplyFlow: sfBase, domainId: 'fashion_house', monthIdx: 2 });
  const mcFeb = evaluateMultiConstraints({ supplyFlow: sfBase, domainId: 'fashion_house', monthIdx: 6 });
  const mcSs = evaluateMultiConstraints({ supplyFlow: sfBase, domainId: 'fashion_house', monthIdx: 8 });
  const mcCg = evaluateMultiConstraints({ supplyFlow: sfBase, domainId: 'consumer_goods', monthIdx: 2 });
  const plt = (mc) => mc.constraints.find((c) => c.id === 'dc_pallets');
  assert.ok(plt(mcAw).utilPct > plt(mcFeb).utilPct, 'AW 360 pcs/plt must exceed Feb blend 458 pcs/plt');
  assert.ok(plt(mcFeb).utilPct > plt(mcSs).utilPct, 'Feb blend 458 pcs/plt must exceed SS 640 pcs/plt');
  assert.equal(mcAw.cubeMetrics.pcsPerPallet, 360);
  assert.equal(mcCg.cubeMetrics, null);
  assert.equal(mcCg.workloadMix, null);

  // S3-3: NOOS (core) pickTouchMult=1.22 lifts dc_pick_labor vs Assortment (seasonal) 0.90; Assortment lifts wholesale waves
  const coreFam = FASHION_FAMILIES.find((f) => f.id === 'core');
  const seasFam = FASHION_FAMILIES.find((f) => f.id === 'seasonal');
  assert.equal(coreFam.archetype, 'noos');
  assert.equal(coreFam.pickTouchMult, 1.22);
  assert.equal(coreFam.waveConcentration, 0.72);
  assert.equal(seasFam.archetype, 'assortment');
  assert.equal(seasFam.pickTouchMult, 0.90);
  assert.equal(seasFam.waveConcentration, 1.32);

  const noosHeavy = { core: 45_000, seasonal: 5_000, hero: 0 };
  const asstHeavy = { core: 5_000, seasonal: 45_000, hero: 0 };
  const mixNoos = computeFashionWorkloadMix(noosHeavy);
  const mixAsst = computeFashionWorkloadMix(asstHeavy);
  assert.ok(mixNoos.pickTouchMult > mixAsst.pickTouchMult);
  assert.ok(mixAsst.waveConcMult > mixNoos.waveConcMult);

  const sfPick = evaluateSupplyConstraints({
    totalConsensusUnits: 50_000, onHandByFamily: { core: 10_000, seasonal: 10_000, hero: 5_000 },
    domainId: 'fashion_house', monthIdx: 2,
  });
  const mcNoos = evaluateMultiConstraints({ supplyFlow: sfPick, domainId: 'fashion_house', monthIdx: 2, demandByFamily: noosHeavy });
  const mcAsst = evaluateMultiConstraints({ supplyFlow: sfPick, domainId: 'fashion_house', monthIdx: 2, demandByFamily: asstHeavy });
  const pick = (mc) => mc.constraints.find((c) => c.id === 'dc_pick_labor');
  assert.ok(pick(mcNoos).load > pick(mcAsst).load, 'NOOS-heavy mix must lift dc_pick_labor load');

  const flowNoos = evaluateFashionFlow({ monthIdx: 2, totalDemandUnits: 50_000, demandByFamily: noosHeavy });
  const flowAsst = evaluateFashionFlow({ monthIdx: 2, totalDemandUnits: 50_000, demandByFamily: asstHeavy });
  assert.ok(flowAsst.wholesaleWaveUnits > flowNoos.wholesaleWaveUnits, 'Assortment-heavy mix must concentrate wholesale waves');
  assert.ok(flowNoos.cubeMetrics.cubeLabel && flowNoos.workloadMix.summaryLabel);

  // S3-5: WHOLESALE_REALIZATION_HAIRCUT_PCT === 0.045 in computeFaceVsAllInMargin
  assert.equal(WHOLESALE_REALIZATION_HAIRCUT_PCT, 0.045);
  const face = computeFaceVsAllInMargin({ revenueEur: 2_000_000, cogsEur: 800_000, wholesaleShare: 0.35, ebtEur: 300_000 });
  assert.equal(face.grossWholesaleRevenueEur, 700_000);
  assert.equal(face.wholesaleRealizationHaircutEur, Math.round(700_000 * 0.045));
  assert.equal(face.netInvoicedRevenueEur, 2_000_000 - face.wholesaleRealizationHaircutEur);
});
