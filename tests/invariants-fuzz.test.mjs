import test from 'node:test';
import assert from 'node:assert/strict';
import { FAMILIES } from '../src/engine/catalog.mjs';
import { evaluateMultiConstraints } from '../src/engine/constraints-lp.mjs';
import { allocateCustomerSupply } from '../src/engine/customer-cts.mjs';
import { FASHION_FAMILIES, FASHION_SHOCK_DECK, getDomainLogisticsProfile, getDomainPack, getDomainWeightedCogs } from '../src/engine/domain-packs.mjs';
import { AUTO_UNIT_COST_EUR, MANUAL_PROACTIVE_UNIT_EUR, MANUAL_REACTIVE_UNIT_EUR, computeFashionCubeMetrics, evaluateFashionFlow } from '../src/engine/fashion-physics.mjs';
import { runExecutiveDebate } from '../src/engine/finance-bridge.mjs';
import { generateDemandHistory, runForecastArena } from '../src/engine/forecast-models.mjs';
import { commitIbpMonth, createIbpGame, getDefaultMonthDecision, previewMonthPlan } from '../src/engine/ibp-cycle.mjs';
import { normalizeDecision, pickBotDecision } from '../src/engine/ibp-helpers.mjs';
import { DEFAULT_LEVERS, simulateSeason } from '../src/engine/model.mjs';
import { auditScheduleRegistries, buildScenarioRunSchedule, scaleShockInstance } from '../src/engine/probabilistic-run.mjs';
import { SEAT_IDS, getSeatAllowedKeys, mergeSeatDecisions, pickAiSiloDecision, resolveRoleplayMonth } from '../src/engine/roleplay-silos.mjs';
import { ALL_SCENARIOS, SHOCK_DECK, getShockForMonth } from '../src/engine/shocks.mjs';
import { evaluateSupplyConstraints } from '../src/engine/supply-network.mjs';
import { simulateCounterfactualMonth } from '../src/engine/turn-attribution.mjs';

const STALE_CG_IN_FASHION_RE = /North Hub|Central Hub|VP Retail & Wholesale|Core Essentials|Hero Launches|\/ 1,200|1,200 unpruned|Dec 22k Cap|22k cap|2\.2–4\.8w|€2\.35M|Oct–Dec|Black Friday/i;

function assertFiniteTree(val, label, seen = new Set()) {
  if (typeof val === 'number') {
    assert.ok(Number.isFinite(val), `${label} non-finite: ${val}`);
    return;
  }
  if (!val || typeof val !== 'object' || seen.has(val)) return;
  seen.add(val);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i += 1) assertFiniteTree(val[i], `${label}[${i}]`, seen);
  } else {
    for (const [k, v] of Object.entries(val)) {
      if (typeof v === 'number' || (v && typeof v === 'object')) assertFiniteTree(v, `${label}.${k}`, seen);
    }
  }
}

test('Invariant 1: schedule registries, shock scalers & derived SSOT COGS are complete', () => {
  const audit = auditScheduleRegistries();
  assert.equal(audit.ok, true, `Registry audit failed: ${JSON.stringify(audit)}`);
  assert.equal(getDomainWeightedCogs('consumer_goods'), 18.0);
  assert.equal(getDomainWeightedCogs('fashion_house'), 16.93);

  const merged = { ...SHOCK_DECK, ...FASHION_SHOCK_DECK };
  for (const [id, shock] of Object.entries(merged)) {
    for (const mult of [0.8, 1.0, 1.25]) {
      const scaled = scaleShockInstance(shock, mult, { baseCarbonPriceEur: 95, probabilityPct: 35, monthIdx: 4 });
      assert.equal(scaled.id, id);
      assert.ok(scaled.summary && !/undefined|NaN/.test(scaled.summary), `${id} bad summary`);
      assert.equal(scaled.options.length, shock.options.length);
      for (const o of scaled.options) assertFiniteTree(o.effects, `${id}.${o.id}@${mult}`);
    }
  }

  for (const sc of ALL_SCENARIOS) {
    const isFashion = sc.domainId === 'fashion_house' || sc.id.startsWith('fashion_');
    const pack = getDomainPack(sc.id);
    for (const seed of [sc.defaultSeed, 42424, 91919]) {
      const sched = buildScenarioRunSchedule(sc, seed);
      assert.equal(sched.monthlyRiskProfile.length, 12);
      sched.monthlyRiskProfile.forEach((row, m) => {
        assert.equal(row.month, pack.monthNames[m]);
        assert.ok(row.primaryThreat && !/undefined|null/i.test(row.primaryThreat), `${sc.id}@${seed} m=${m} threat`);
        if (isFashion) assert.ok(!STALE_CG_IN_FASHION_RE.test(row.windowLabel), `${sc.id}@${seed} m=${m} window=${row.windowLabel}`);
      });
      for (const [mKey, shId] of Object.entries(sched.shocksByMonth)) {
        assert.ok(sched.resolvedShocksByMonth[mKey], `${sc.id}@${seed} m=${mKey} missing resolved shock ${shId}`);
        if (isFashion) {
          const validBench = sched.isBenchmarkSeed && shId === 'q4_forecast_miss';
          assert.ok(FASHION_SHOCK_DECK[shId] || ['red_sea_reroute', 'port_congestion'].includes(shId) || validBench, `CG shock ${shId} rolled in ${sc.id}`);
        }
      }
    }
  }
});

test('Invariant 2: debate packages, OR bot & AI role-play patches round-trip through normalizeDecision', () => {
  for (const domainId of ['consumer_goods', 'fashion_house']) {
    const scenarioId = domainId === 'fashion_house' ? 'fashion_peak_overflow' : 'balanced_year';
    let g = createIbpGame({ scenarioId, seed: domainId === 'fashion_house' ? 7305 : 2026 });
    const debate = runExecutiveDebate({ planMetrics: { ebtEur: 250_000, freeCashFlowEur: 180_000 }, constraints: { peakHubUtilPct: 102 }, domainId });
    for (const pkg of debate.packages) {
      const norm = normalizeDecision(pkg.decisionPatch, g.currentArena, null);
      for (const [k, v] of Object.entries(pkg.decisionPatch)) {
        if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') {
          assert.equal(norm[k], v, `${domainId} debate ${pkg.id}.${k}: raw=${v} vs norm=${norm[k]}`);
        }
      }
    }

    for (let m = 0; m < 12; m += 1) {
      const shock = getShockForMonth(g.scenario, m);
      const botDec = pickBotDecision(g, g.bot, shock, domainId);
      const botNorm = normalizeDecision(botDec, g.currentArena, shock);
      for (const [k, v] of Object.entries(botDec)) {
        if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') {
          assert.equal(botNorm[k], v, `${domainId} bot m=${m}.${k}: raw=${v} vs norm=${botNorm[k]}`);
        }
      }
      for (const fogActive of [true, false]) {
        for (const sid of SEAT_IDS) {
          const ai = pickAiSiloDecision(sid, g, { fogActive });
          const aiNorm = normalizeDecision({ ...getDefaultMonthDecision(g), ...ai.patch }, g.currentArena, shock);
          for (const [k, v] of Object.entries(ai.patch)) {
            if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') {
              assert.equal(aiNorm[k], v, `${domainId} ai ${sid} fog=${fogActive} m=${m}.${k}: raw=${v} vs norm=${aiNorm[k]}`);
            }
          }
        }
      }
      g = commitIbpMonth(g, botDec).game;
    }
  }
});

test('Invariant 3: Role-Play 5-seat allowed keys are strictly pairwise disjoint across both domains', () => {
  for (const domainId of ['consumer_goods', 'fashion_house']) {
    const owner = new Map();
    for (const sid of SEAT_IDS) {
      const keys = getSeatAllowedKeys(sid, domainId);
      assert.ok(keys.length > 0, `${domainId}.${sid} empty keys`);
      for (const k of keys) {
        assert.ok(!owner.has(k), `${domainId} duplicate seat ownership for "${k}": ${owner.get(k)} & ${sid}`);
        owner.set(k, sid);
      }
    }
    const g = createIbpGame({ scenarioId: domainId === 'fashion_house' ? 'fashion_peak_overflow' : 'balanced_year' });
    for (const fogActive of [true, false]) {
      for (const sid of SEAT_IDS) {
        const allowed = new Set(getSeatAllowedKeys(sid, domainId));
        const ai = pickAiSiloDecision(sid, g, { fogActive });
        for (const k of Object.keys(ai.patch)) {
          assert.ok(allowed.has(k), `${domainId} AI ${sid} emitted disallowed key "${k}"`);
        }
      }
    }
  }
});

test('Invariant 4: universal conservation, bridge, bounds, parity, liquidation & Fashion hygiene fuzz', () => {
  const maxCogsByDomain = {
    consumer_goods: Math.max(...FAMILIES.map((f) => f.cogsEur)),
    fashion_house: Math.max(...FASHION_FAMILIES.map((f) => f.cogsEur)),
  };
  const runs = [];
  for (const sc of ALL_SCENARIOS) {
    runs.push({ scenarioId: sc.id, seed: sc.defaultSeed, decFn: (g, m) => pickBotDecision(g, g.human, getShockForMonth(g.scenario, m), g.domainId) });
    runs.push({ scenarioId: sc.id, seed: 42424, decFn: (g) => getDefaultMonthDecision(g) });
  }
  // Stress runs: leadTime < 30, 35% tail exit, scarce non-mover clearance, backorder/hybrid/L1-L3, sawtooth.
  runs.push({
    scenarioId: 'balanced_year', seed: 2026, initLead: 27,
    decFn: (g, m) => ({ ...getDefaultMonthDecision(g), tailCutPct: m >= 1 ? 35 : 0, tailExitPace: m % 3 === 0 ? 'instant_1m' : m % 3 === 1 ? 'phased_2m' : 'runout_3m', demandRegime: 'backorder', policyMaturity: 'l3_dynamic' }),
  });
  runs.push({
    scenarioId: 'fashion_peak_overflow', seed: 42424,
    decFn: (g, m) => ({ ...getDefaultMonthDecision(g), tailCutPct: m >= 2 ? 35 : 0, tailExitPace: m % 2 === 0 ? 'instant_1m' : 'runout_3m', skuClearancePct: 50, proactiveOffloadPct: m <= 4 ? 40 : 0, demandRegime: 'hybrid', policyMaturity: 'l2_error', opsResponseId: 'ration_defer' }),
  });

  for (const cfg of runs) {
    let g = createIbpGame({ scenarioId: cfg.scenarioId, seed: cfg.seed });
    if (cfg.initLead) {
      g = { ...g, scenario: { ...g.scenario, baseLeadTimeDays: cfg.initLead }, human: { ...g.human, leadTimeDays: cfg.initLead }, bot: { ...g.bot, leadTimeDays: cfg.initLead } };
    }
    const isFashion = g.domainId === 'fashion_house';
    const maxCogs = maxCogsByDomain[g.domainId];

    for (let m = 0; m < 12; m += 1) {
      const shock = getShockForMonth(g.scenario, m);
      const dec = cfg.decFn(g, m);
      const prev = previewMonthPlan(g, dec);
      assert.equal(prev.bridge.residualEur, 0, `${cfg.scenarioId}@${cfg.seed} m=${m} bridge residual`);
      assertFiniteTree(prev.projectedMetrics, `${cfg.scenarioId}@${cfg.seed} m=${m} pm`);

      // markdownEvaluations exact €0 parity vs previewMonthPlan
      for (const ev of prev.decisionContext.markdownEvaluations) {
        if (ev.id === prev.decisionSummary.markdownAction) continue;
        const alt = previewMonthPlan(g, { ...dec, markdownAction: ev.id });
        const hold = prev.decisionSummary.markdownAction === 'hold' ? prev : previewMonthPlan(g, { ...dec, markdownAction: 'hold' });
        assert.equal(ev.ebtDeltaVsHoldEur, Math.round(alt.projectedMetrics.ebtEur - hold.projectedMetrics.ebtEur), `${cfg.scenarioId}@${cfg.seed} m=${m} md=${ev.id} parity`);
      }

      if (isFashion) {
        assert.ok(!STALE_CG_IN_FASHION_RE.test(prev.decisionContext.situation.horizon.windowCallout), `Fashion leak window m=${m}`);
        assert.ok(!STALE_CG_IN_FASHION_RE.test(JSON.stringify(prev.decisionContext.cards || {})), `Fashion leak cards m=${m}`);
        assert.ok(!STALE_CG_IN_FASHION_RE.test(JSON.stringify(prev.decisionContext.situation || {})), `Fashion leak situation m=${m}`);
        assert.ok(!STALE_CG_IN_FASHION_RE.test(JSON.stringify(prev.consensus.proposals || [])), `Fashion leak proposals m=${m}`);
      }

      const before = g.human;
      const arena = g.currentArena;
      const committed = commitIbpMonth(g, dec);
      const mr = committed.monthResult;
      const cf = simulateCounterfactualMonth(g, m, before, arena, shock, dec);
      assert.equal(cf.ebtEur, mr.player.ebtEur, `${cfg.scenarioId}@${cfg.seed} m=${m} CF ebt`);
      assert.equal(cf.wcDeltaEur, mr.player.wcDeltaEur, `${cfg.scenarioId}@${cfg.seed} m=${m} CF wcDelta`);
      assert.equal(cf.freeCashFlowEur, mr.player.freeCashFlowEur, `${cfg.scenarioId}@${cfg.seed} m=${m} CF fcf`);
      assert.ok(Math.abs(cf.co2Tonnes - mr.player.co2Tonnes) < 0.01, `${cfg.scenarioId}@${cfg.seed} m=${m} CF co2`);

      if (isFashion) {
        const endOh = Object.values(committed.game.human.onHandByFamily).reduce((s, v) => s + v, 0);
        assert.ok(committed.game.human.nonMoverUnits >= 0 && committed.game.human.nonMoverUnits <= endOh, `${cfg.scenarioId}@${cfg.seed} m=${m} nonMover bound ${committed.game.human.nonMoverUnits} > ${endOh}`);
        assert.ok(!STALE_CG_IN_FASHION_RE.test(JSON.stringify(mr.attribution || {})), `Fashion leak attribution m=${m}`);
      }
      if (mr.player.liquidatedUnits > 0 && dec.tailCutPct === 0) {
        const ratio = mr.player.liquidationLossEur / (mr.player.liquidatedUnits * maxCogs);
        assert.ok(ratio >= 0 && ratio <= 1.051, `${cfg.scenarioId}@${cfg.seed} m=${m} liq ratio=${ratio.toFixed(3)}`);
      }
      g = committed.game;
    }
    assert.ok(g.review.conservation.residual < 1e-6, `${cfg.scenarioId}@${cfg.seed} mass residual=${g.review.conservation.residual}`);
  }

  // Human censoredHistory never contaminates Shadow OR Bot.
  let gUnc = createIbpGame({ scenarioId: 'boom_bust_peak', seed: 2026 });
  let gCen = createIbpGame({ scenarioId: 'boom_bust_peak', seed: 2026 });
  for (let m = 0; m < 12; m += 1) {
    const lowDec = { ...getDefaultMonthDecision(gUnc), salesWeightPct: 0, airChasePct: 0, opsResponseId: 'ration_defer' };
    gUnc = commitIbpMonth(gUnc, { ...lowDec, censoredHistory: false }).game;
    gCen = commitIbpMonth(gCen, { ...lowDec, censoredHistory: true }).game;
  }
  assert.ok(gCen.human.censoredMonthsCount > 0, 'Expected censored stockouts in stress run');
  assert.equal(gCen.review.bot.ebtEur, gUnc.review.bot.ebtEur, 'Bot EBT must stay isolated from human censoredHistory');
});

test('Invariant 5: lever directionality & Sandbox baseline anchor hold', () => {
  // Seasonal AW/SS cube dc_pallets ordering at equal unit load & cap.
  const fixedSf = { rawOrder: 45_000, effectiveDemand: 45_000, factoryLoad: 42_000, northCap: 46_000, centralCap: 28_000, northLoad: 27_000, centralLoad: 18_000, onHand: 20_000, totalReceipts: 25_000 };
  const aw = evaluateMultiConstraints({ supplyFlow: fixedSf, domainId: 'fashion_house', monthIdx: 2 });
  const feb = evaluateMultiConstraints({ supplyFlow: fixedSf, domainId: 'fashion_house', monthIdx: 6 });
  const cg = evaluateMultiConstraints({ supplyFlow: fixedSf, domainId: 'consumer_goods', monthIdx: 2 });
  const ss = evaluateMultiConstraints({ supplyFlow: fixedSf, domainId: 'fashion_house', monthIdx: 9 });
  const u = (r) => r.constraints.find((c) => c.id === 'dc_pallets').utilPct;
  assert.ok(u(aw) > u(feb) && u(feb) > u(cg) && u(cg) > u(ss), `cube order broken: ${u(aw)} ${u(feb)} ${u(cg)} ${u(ss)}`);

  // NOOS pick-labor > Assortment; Assortment wholesaleWave > NOOS.
  const noosDem = { core: 50_000, seasonal: 0, hero: 0 };
  const asstDem = { core: 0, seasonal: 50_000, hero: 0 };
  const pickNoos = evaluateMultiConstraints({ supplyFlow: fixedSf, domainId: 'fashion_house', monthIdx: 2, demandByFamily: noosDem }).constraints.find((c) => c.id === 'dc_pick_labor').utilPct;
  const pickAsst = evaluateMultiConstraints({ supplyFlow: fixedSf, domainId: 'fashion_house', monthIdx: 2, demandByFamily: asstDem }).constraints.find((c) => c.id === 'dc_pick_labor').utilPct;
  assert.ok(pickNoos > pickAsst, `NOOS pick ${pickNoos} must exceed Assortment ${pickAsst}`);
  const wNoos = evaluateFashionFlow({ monthIdx: 2, totalDemandUnits: 50_000, onHandUnits: 25_000, demandByFamily: noosDem }).wholesaleWaveUnits;
  const wAsst = evaluateFashionFlow({ monthIdx: 2, totalDemandUnits: 50_000, onHandUnits: 25_000, demandByFamily: asstDem }).wholesaleWaveUnits;
  assert.ok(wAsst > wNoos, `Assortment wave ${wAsst} must exceed NOOS ${wNoos}`);

  // Logistics proactiveOffloadPct drops Automated Hub util & shifts Role-Play Shapley ripple.
  const off0 = evaluateSupplyConstraints({ totalConsensusUnits: 64_000, onHandByFamily: { core: 14_000, seasonal: 12_000, hero: 8_000 }, domainId: 'fashion_house', monthIdx: 2, proactiveOffloadPct: 0 });
  const off30 = evaluateSupplyConstraints({ totalConsensusUnits: 64_000, onHandByFamily: { core: 14_000, seasonal: 12_000, hero: 8_000 }, domainId: 'fashion_house', monthIdx: 2, proactiveOffloadPct: 30 });
  assert.ok(off30.northHubUtilPct < off0.northHubUtilPct);
  let fg = createIbpGame({ scenarioId: 'fashion_peak_overflow', seed: 7305 });
  fg = commitIbpMonth(fg, pickBotDecision(fg, fg.human, getShockForMonth(fg.scenario, 0), 'fashion_house')).game;
  fg = commitIbpMonth(fg, pickBotDecision(fg, fg.human, getShockForMonth(fg.scenario, 1), 'fashion_house')).game;
  const r0 = resolveRoleplayMonth(fg, mergeSeatDecisions(fg, { logistics: { proactiveOffloadPct: 0 } }, { fogActive: false }).resolvedSeats, { fogActive: false });
  const r30 = resolveRoleplayMonth(fg, mergeSeatDecisions(fg, { logistics: { proactiveOffloadPct: 30 } }, { fogActive: false }).resolvedSeats, { fogActive: false });
  const logRipple = (r) => r.roleplayReport.seatReports.find((s) => s.seatId === 'logistics').enterpriseRippleEur;
  assert.notEqual(logRipple(r0), logRipple(r30));

  // ration_defer zero rebate, non-positive fill delta & negative enterprise net delta.
  const spike = evaluateSupplyConstraints({ totalConsensusUnits: 72_000, onHandByFamily: { core: 10_000, seasonal: 8_000, hero: 6_000 }, shock: { id: 'viral_sku_spike', demandMult: 1.25, hubCapMult: 0.9, factoryCapMult: 0.95 } });
  const rationOpt = spike.pushbackOptions.find((o) => o.id === 'ration_defer');
  assert.equal(rationOpt.effects.directCostEur, 0);
  assert.ok(rationOpt.fillRateDeltaPp <= 0);
  assert.ok(rationOpt.ebtDeltaEur < 0);
  let sg = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  for (let m = 0; m < 4; m += 1) sg = commitIbpMonth(sg, getDefaultMonthDecision(sg)).game;
  const spPrev = previewMonthPlan(sg, { ...getDefaultMonthDecision(sg), opsResponseId: null });
  const spRation = spPrev.constraints.pushbackOptions.find((o) => o.id === 'ration_defer');
  assert.ok(spRation.netEnterpriseDeltaEur < 0, `expected negative netEnterpriseDeltaEur, got ${spRation.netEnterpriseDeltaEur}`);

  // ml_driver responds meaningfully to promo/price driver signal (no Ridge collapse).
  const hist = generateDemandHistory(2026, 18, 'consumer_goods');
  const mBase = runForecastArena({ historyByFamily: hist, promoSignals: 0, macroSignals: 0, monthIdx: 4, seed: 2026 }).models.find((x) => x.id === 'ml_driver');
  const mLift = runForecastArena({ historyByFamily: hist, promoSignals: 1, macroSignals: 0, monthIdx: 4, seed: 2026 }).models.find((x) => x.id === 'ml_driver');
  assert.ok(mLift.totalUnits - mBase.totalUnits > 200, `ml_driver promo/price delta too small: ${mLift.totalUnits - mBase.totalUnits}`);

  // CFO flags negative FCF despite positive EBT.
  const cfo = runExecutiveDebate({ planMetrics: { ebtEur: 120_000, freeCashFlowEur: -150_000, wcDeltaEur: 270_000 }, constraints: { peakHubUtilPct: 80 }, domainId: 'fashion_house' }).personas.find((p) => p.role === 'CFO');
  assert.ok(['caution', 'block'].includes(cfo.stance));

  // Sandbox baseline anchor.
  assert.equal(simulateSeason(DEFAULT_LEVERS, { seed: 2026 }).kpis.ebtEur, 3345657);
});

test('Invariant 6: European industry-standard logistics, cube, WACC & CTS benchmarks hold across domains', () => {
  const cg = getDomainLogisticsProfile('consumer_goods');
  const fh = getDomainLogisticsProfile('fashion_house');

  // 1. Freight multiples (7–15×) & IATA 1:6,000 volumetric uplift.
  for (const lp of [cg, fh]) {
    const fMult = lp.airFreightEur / lp.oceanFreightEur;
    assert.ok(fMult >= 7 && fMult <= 15, `${lp.domainId} air/ocean cost mult=${fMult.toFixed(2)}`);
    assert.ok(lp.airChargeableKg > lp.unitMassKg, `${lp.domainId} volumetric kg must exceed actual`);
    // 2. GLEC v3 WTW carbon multiples (14–25×) & domain caps.
    const cMult = lp.airKgCo2ePerUnit / lp.oceanKgCo2ePerUnit;
    assert.ok(cMult >= 14 && cMult <= 25, `${lp.domainId} air/ocean CO2 mult=${cMult.toFixed(2)}`);
    // 5. Corporate WACC 8.5% & pre-obsolescence annual carrying rate (14–26%).
    assert.equal(lp.annualWacc, 0.085);
    const carryRate = lp.annualWacc + (12 * lp.holdingFeePerUnitMo) / getDomainWeightedCogs(lp.domainId);
    assert.ok(carryRate >= 0.14 && carryRate <= 0.26, `${lp.domainId} carrying rate=${carryRate.toFixed(3)}`);
  }
  assert.equal(cg.carbonCorridorCapTonnes, 82);
  assert.equal(fh.carbonCorridorCapTonnes, 36);

  // 3. Monotonic unit-cost hierarchies.
  assert.ok(cg.oceanFreightEur < cg.transferFeeEur && cg.transferFeeEur < cg.threePlOverflowFeeEur
    && cg.threePlOverflowFeeEur < cg.nearshoreFreightPremEur && cg.nearshoreFreightPremEur < cg.overtimeFeeEur
    && cg.overtimeFeeEur < cg.airFreightEur);
  assert.ok(fh.oceanFreightEur < fh.transferFeeEur && fh.transferFeeEur < AUTO_UNIT_COST_EUR
    && AUTO_UNIT_COST_EUR < fh.nearshoreFreightPremEur && fh.nearshoreFreightPremEur < MANUAL_PROACTIVE_UNIT_EUR
    && MANUAL_PROACTIVE_UNIT_EUR < fh.overtimeFeeEur && fh.overtimeFeeEur < fh.airFreightEur
    && fh.airFreightEur < MANUAL_REACTIVE_UNIT_EUR);

  // 4. Physical EUR-pallet & carton coherence across all 12 Fashion months (incl. trailing blends).
  for (let m = 0; m < 12; m += 1) {
    const cm = computeFashionCubeMetrics(m);
    assert.ok(cm.ctnsPerPallet >= 15 && cm.ctnsPerPallet <= 20, `m=${m} ctns=${cm.ctnsPerPallet}`);
    assert.ok(cm.pcsPerPallet >= 360 && cm.pcsPerPallet <= 640, `m=${m} pcs=${cm.pcsPerPallet}`);
    if (![0, 6, 7].includes(m)) {
      assert.equal(cm.pcsPerPallet, Math.round(cm.ctnsPerPallet * cm.inboundPcsPerCarton), `m=${m} pure pallet mismatch`);
    }
  }
  assert.equal(computeFashionCubeMetrics(2).pcsPerPallet, 360);
  assert.equal(computeFashionCubeMetrics(9).pcsPerPallet, 640);

  // 6. D2C return rates (28% Fashion > 16% CG), SLA protection & 85% OTIF PO debit band (2.5–5.0%).
  const cgAlloc = allocateCustomerSupply({ totalDemandUnits: 50_000, constrainedSupplyUnits: 42_500, policy: 'pocket_margin_lp', domainId: 'consumer_goods' });
  const fhAlloc = allocateCustomerSupply({ totalDemandUnits: 50_000, constrainedSupplyUnits: 42_500, policy: 'pocket_margin_lp', domainId: 'fashion_house' });
  assert.equal(cgAlloc.tiers[0].returnRatePct, 16);
  assert.equal(fhAlloc.tiers[0].returnRatePct, 28);
  for (const a of [cgAlloc, fhAlloc]) {
    assert.equal(a.tiers[1].slaBreached, false);
    assert.equal(a.tiers[2].slaBreached, false);
  }
  const kaFair85 = allocateCustomerSupply({ totalDemandUnits: 50_000, constrainedSupplyUnits: 42_500, policy: 'fair_share' }).tiers[1];
  const debitPct = (kaFair85.slaPenaltyEur / (kaFair85.demandUnits * kaFair85.invoiceValueEur)) * 100;
  assert.ok(debitPct >= 2.5 && debitPct <= 5.0, `KA 85% OTIF debit=${debitPct.toFixed(2)}%`);
});
