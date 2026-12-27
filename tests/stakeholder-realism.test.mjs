import test from 'node:test';
import assert from 'node:assert/strict';

import { CHANNELS } from '../src/engine/catalog.mjs';
import { computeConsensusDemand, generateSalesInputs } from '../src/engine/demand-consensus.mjs';
import { getDomainLogisticsProfile } from '../src/engine/domain-packs.mjs';
import { computeZeroPlugBridge } from '../src/engine/finance-bridge.mjs';
import { commitIbpMonth, createIbpGame, getDefaultMonthDecision, previewMonthPlan } from '../src/engine/ibp-cycle.mjs';
import { DEFAULT_LEVERS, simulateYear } from '../src/engine/model.mjs';
import { buildSiloVisibleSignals, mergeSeatDecisions, resolveRoleplayMonth } from '../src/engine/roleplay-silos.mjs';
import { applyRoleTurnSubmission, createRoomRecord, normalizeConfig, revealRoleplayMonth } from '../src/engine/room-protocol.mjs';
import { isRoomFogActive } from '../src/engine/seat-rules.mjs';
import { evaluateSupplyConstraints } from '../src/engine/supply-network.mjs';
import { computeLateChurn } from '../src/engine/vintage-fva.mjs';
import { ALL_SCENARIOS } from '../src/engine/shocks.mjs';
import { renderRoleplayWorkbench } from '../src/ui/roleplay-workbench.mjs';
import { createSessionStore } from '../src/ui/run-sessions.mjs';

function makeStubEl() {
  return {
    innerHTML: '',
    textContent: '',
    dataset: {},
    style: {},
    hidden: false,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    contains: () => false,
    focus() {},
  };
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('Cluster 1: modal conservation, pull-forward hold cost, Fashion CO2 ratio & metered SAF cap', () => {
  for (const pullForwardPct of [0, 10, 20, 30]) {
    for (const airChasePct of [0, 10, 25]) {
      const c = evaluateSupplyConstraints({
        totalConsensusUnits: 58_000,
        pullForwardPct,
        airChasePct,
        domainId: 'consumer_goods',
      });
      assert.equal(c.oceanUnits + c.airUnits + c.nearshoreUnits, c.rawOrder, `pull=${pullForwardPct} air=${airChasePct}`);
      if (pullForwardPct > 0) {
        assert.ok(c.pullForwardHoldCostEur > 0, `Expected hold cost for pull=${pullForwardPct}`);
      } else {
        assert.equal(c.pullForwardHoldCostEur, 0);
      }
    }
  }
  const pf0 = evaluateSupplyConstraints({ totalConsensusUnits: 58_000, pullForwardPct: 0 });
  const pf20 = evaluateSupplyConstraints({ totalConsensusUnits: 58_000, pullForwardPct: 20 });
  assert.equal(pf20.rawOrder, pf0.rawOrder, 'Pull-forward must shift load without erasing ordered units');
  assert.equal(pf20.co2Tonnes, pf0.co2Tonnes, 'Pull-forward must not erase freight CO2e');

  const fhLog = getDomainLogisticsProfile('fashion_house');
  assert.equal(fhLog.oceanKgCo2ePerUnit, 0.17);
  const ratio = fhLog.airKgCo2ePerUnit / fhLog.oceanKgCo2ePerUnit;
  assert.ok(ratio >= 14 && ratio <= 25, `Unexpected Fashion air/ocean CO2 ratio: ${ratio}`);

  const cappedSaf = evaluateSupplyConstraints({
    totalConsensusUnits: 60_000,
    airChasePct: 30,
    airEmissionScale: 0.75,
    oceanEmissionScale: 0.85,
    safAirUnitsLeft: 2_000,
    domainId: 'consumer_goods',
  });
  assert.ok(cappedSaf.airEmissionScale > 0.75 && cappedSaf.airEmissionScale < 1.0, `Expected metered SAF blend, got ${cappedSaf.airEmissionScale}`);
  assert.equal(cappedSaf.oceanEmissionScale, 0.85);
});

test('Cluster 2: non-negative leakage, baseline CTS/AR, audit fee & unchanged sandbox anchor', () => {
  for (const scenarioId of ['balanced_year', 'fashion_balanced']) {
    let g = createIbpGame({ scenarioId, seed: 2026 });
    while (!g.finished) {
      const dec = getDefaultMonthDecision(g);
      const prev = previewMonthPlan(g, dec);
      assert.equal(prev.bridge.residualEur, 0);
      assert.ok(prev.projectedMetrics.baselineCtsEur > 0);
      const lineSum = Object.values(prev.projectedMetrics.profitLines).reduce((s, v) => s + v, 0);
      assert.equal(lineSum, prev.projectedMetrics.ebtEur);
      if (scenarioId === 'fashion_balanced') {
        assert.ok(prev.projectedMetrics.faceVsAllIn.otherLeakageEur >= 0, `Negative otherLeakageEur at m=${g.monthIndex}`);
      }
      g = commitIbpMonth(g, dec).game;
    }
  }

  const feeBridge = computeZeroPlugBridge({
    plan: { revenueEur: 100_000, cogsEur: 50_000, freightEur: 5_000, carbonCostEur: 500, holdingEur: 1_000, stockoutPenaltyEur: 0, liquidationLossEur: 0, lateChurnTaxEur: 0, opsResponseCostEur: 0, shockFeeEur: 0, auditFeeEur: 4_500, fixedOpexEur: 10_000, ebtEur: 29_000 },
    budget: { revenueEur: 100_000, cogsEur: 50_000, freightEur: 5_000, carbonCostEur: 500, holdingEur: 1_000, stockoutPenaltyEur: 0, liquidationLossEur: 0, lateChurnTaxEur: 0, opsResponseCostEur: 0, shockFeeEur: 0, auditFeeEur: 0, fixedOpexEur: 10_000, ebtEur: 33_500 },
  });
  assert.equal(feeBridge.residualEur, 0);

  const sandboxBase = simulateYear(DEFAULT_LEVERS, { seed: 2026 });
  assert.equal(sandboxBase.kpis.ebtEur, 3_345_657);
});

test('Cluster 3: unaudited debias non-peeking, audit fee, channel sum & Fashion copy hygiene', () => {
  assert.equal(Math.round(CHANNELS.reduce((s, c) => s + c.share, 0) * 1000) / 1000, 1.0);
  const statByFamily = { core: 20_000, seasonal: 18_000, hero: 10_000 };
  const mkProp = (evidenceQuality) => ([{
    stakeholderId: 'ecom_lead', familyId: 'seasonal', salesBaseUnits: 18_000, statUnits: 18_000,
    salesUnits: 21_600, deltaPct: 20, historicalBiasPct: 3.0, historicalFvaPp: 3.6, evidenceQuality,
  }]);
  const unStrong = computeConsensusDemand({ statByFamily, proposals: mkProp('strong'), salesWeightPct: 100, autoDebias: true, auditedIds: [] });
  const unWeak = computeConsensusDemand({ statByFamily, proposals: mkProp('weak'), salesWeightPct: 100, autoDebias: true, auditedIds: [] });
  assert.equal(unStrong.consensusByFamily.seasonal, unWeak.consensusByFamily.seasonal, 'Unaudited debias must not peek at hidden evidenceQuality');

  const aud1 = computeConsensusDemand({ statByFamily, proposals: mkProp('strong'), autoDebias: true, auditedIds: ['sales_vp'] });
  const aud3 = computeConsensusDemand({ statByFamily, proposals: mkProp('strong'), autoDebias: true, auditedIds: ['sales_vp', 'ecom_lead', 'ka_dir'] });
  assert.equal(aud1.auditFeeEur, 0);
  assert.equal(aud3.auditFeeEur, 9_000);

  const fhGame = createIbpGame({ scenarioId: 'fashion_balanced', seed: 2027 });
  const fhPrev = previewMonthPlan(fhGame, getDefaultMonthDecision(fhGame));
  for (const ev of fhPrev.decisionContext.markdownEvaluations) {
    assert.equal(typeof ev.revDeltaVsHoldEur, 'number');
  }
  assert.ok(!/\bD2C\b/.test(fhPrev.decisionContext.situation.commercialBrief.detail), 'Fashion commercialBrief leaked CG D2C label');
  const fhSales = generateSalesInputs({ statByFamily, monthIdx: 0, scenarioId: 'fashion_balanced', seed: 2027 });
  const fhCons = computeConsensusDemand({ statByFamily, proposals: fhSales.proposals, salesWeightPct: 0, domainId: 'fashion_house' });
  assert.ok(!/\bD2C\b/.test(fhCons.fvaRiskNote), 'Fashion fvaRiskNote leaked CG D2C label');
});

test('Cluster 4: Fog AI baseline parity, UI privacy, family-level mix churn & 6-month sprint', () => {
  const g = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  const fogSig = buildSiloVisibleSignals('sales', g, { salesWeightPct: 50, autoDebias: true }, { fogActive: true, peerDrafts: { operations: { pullForwardPct: 24 } } });
  assert.equal(fogSig.resolvedSeats, null);
  assert.equal(fogSig.fullPreview, null);
  const directMerge = mergeSeatDecisions(g, { sales: { salesWeightPct: 50, autoDebias: true } });
  const directPrev = previewMonthPlan(g, directMerge.mergedDecision);
  assert.equal(fogSig.localRoleKpi.valueText, `€${Math.round(directPrev.projectedMetrics.revenueEur).toLocaleString('en-US')}`);

  const wb = makeStubEl();
  renderRoleplayWorkbench(wb, { game: g, isSolo: true, activeSeatId: 'sales', fogActive: true, signals: fogSig });
  assert.ok(!wb.innerHTML.includes('★'), 'Workbench must not show spoiler star markers');
  assert.ok(wb.innerHTML.includes('Rev '), 'Fog-active Sales pricing buttons should show revenue delta');
  assert.ok(!wb.innerHTML.includes('Profit +') && !wb.innerHTML.includes('Profit -'), 'Fog-active Sales workbench must hide company profit deltas');

  // Family-level mix shift: 0 aggregate change, >0 churn tax, no double-taxing single Lag-1 shock in Lag-2.
  const mixChurn = computeLateChurn({
    consensusByFamily: { core: 15_000, seasonal: 18_000, hero: 15_000 },
    prevLag1ByFamily: { core: 20_000, seasonal: 18_000, hero: 10_000 },
    prevLag2ByFamily: { core: 20_000, seasonal: 18_000, hero: 10_000 },
    domainId: 'consumer_goods',
  });
  assert.equal(mixChurn.lag1ChurnUnits, 10_000);
  assert.equal(mixChurn.lag2ChurnUnits, 0, 'Single Lag-1 shock must not double-charge Lag-2');
  assert.ok(mixChurn.lateChurnTaxEur > 0);
  assert.ok(mixChurn.churnByFamily.hero > mixChurn.churnByFamily.core, 'Higher-COGS hero shift should carry higher churn tax');

  // 6-month sprint completion, halfway fog flip, session round-trip, and room-protocol horizon.
  let sprint = createIbpGame({ scenarioId: 'balanced_year', seed: 2026, horizonMonths: 6 });
  assert.equal(sprint.horizonMonths, 6);
  for (let m = 0; m < 6; m += 1) {
    assert.equal(isRoomFogActive({ fogMode: 'workshop_arc', horizonMonths: 6 }, m), m < 3);
    const res = resolveRoleplayMonth(sprint, {}, { fogActive: m < 3 });
    sprint = res.game;
  }
  assert.equal(sprint.finished, true);
  assert.equal(sprint.monthIndex, 6);
  assert.equal(sprint.monthResults.length, 6);

  const sessions = createSessionStore(ALL_SCENARIOS, { storage: makeMemoryStorage() });
  sessions.save({ scenarioId: 'balanced_year', seed: 2026, game: sprint, decision: {}, depth: 'simple', stage: 1 });
  const loaded = sessions.load('balanced_year');
  assert.equal(loaded.game.horizonMonths, 6);
  assert.equal(loaded.game.finished, true);

  const room = createRoomRecord('SPRN6M', 'tok', normalizeConfig({ matchType: 'roleplay', horizonMonths: 6, fogMode: 'workshop_arc' }));
  room.phase = 'playing';
  room.hostPlayerId = 'host_123';
  room.players.push({ playerId: 'host_123', name: 'Host', colorIdx: 0, joinOrder: 0, connected: true, monthIndex: 0, readyForCurrentMonth: false, finished: false, submissions: {} });
  room.seats.sales = 'host_123';
  for (let m = 0; m < 6; m += 1) {
    const sub = applyRoleTurnSubmission(room, room.players[0], { monthIndex: m, seatDecisions: { sales: { patch: { salesWeightPct: 40 } } } });
    assert.equal(sub.accepted, true);
    const rev = revealRoleplayMonth(room, m, () => null);
    assert.equal(rev.fogWasActive, m < 3);
  }
  assert.equal(room.phase, 'finished');
  assert.equal(room.currentMonth, 6);
});
