import test from 'node:test';
import assert from 'node:assert/strict';

import { commitIbpMonth, createIbpGame, getDefaultMonthDecision } from '../src/engine/ibp-cycle.mjs';
import { cloneActor, pickBotDecision } from '../src/engine/ibp-helpers.mjs';
import { getShockForMonth } from '../src/engine/shocks.mjs';
import { simulateCounterfactualMonth } from '../src/engine/turn-attribution.mjs';

test('simulateCounterfactualMonth matches commitIbpMonth P&L exactly without double-counting churnTaxEur or SLA fees', () => {
  let game = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let m = 0; m < 12; m += 1) {
    const actorBefore = cloneActor(game.human);
    const arena = game.currentArena;
    const shock = getShockForMonth(game.scenario, m);
    const decision = m % 2 === 0
      ? getDefaultMonthDecision(game)
      : { ...pickBotDecision(game, game.human, shock), tailCutPct: 16 };
    const cf = simulateCounterfactualMonth(game, m, actorBefore, arena, shock, decision);
    const { game: nextGame, monthResult } = commitIbpMonth(game, decision);
    const p = monthResult.player;
    assert.equal(cf.ebtEur, p.ebtEur, `Month ${m} EBT exact match`);
    assert.equal(cf.churnTaxEur, p.churnTaxEur, `Month ${m} Late-Churn exact match`);
    assert.equal(cf.slaChargebackEur, p.slaChargebackEur, `Month ${m} SLA chargeback exact match`);
    assert.equal(cf.policyAdvantageEur, p.policyAdvantageEur, `Month ${m} CTS advantage exact match`);
    assert.equal(cf.serviceLevelPct, p.serviceLevelPct, `Month ${m} fill exact match`);
    assert.equal(cf.co2Tonnes, p.co2Tonnes, `Month ${m} CO2e exact match`);
    assert.equal(cf.peakHubUtilPct, p.peakHubUtilPct, `Month ${m} hub util exact match`);
    game = nextGame;
  }
});

test('v12.1: Fashion counterfactual parity matches wcDeltaEur, freeCashFlowEur & eta_sawtooth_slip offload boost', () => {
  let g = createIbpGame({ scenarioId: 'fashion_peak_overflow', seed: 2027 });
  const sawShock = {
    id: 'eta_sawtooth_slip',
    label: 'Port→WH ETA Slip',
    badge: '+12d Port→WH Slip',
    delayArrivalsShare: 0.28,
    nextMonthHubCapMult: 0.88,
    options: [
      { id: 'pre_divert_manual_wave', label: 'Pre-Divert Wave', detail: '', effects: { delayArrivalsShare: 0.18, nextMonthHubCapMult: 0.94, cashDeltaEur: -28_000, proactiveOffloadBoostPct: 12 } },
    ],
  };
  for (let m = 0; m < 4; m += 1) {
    const shock = m === 1 ? sawShock : getShockForMonth(g.scenario, m);
    const dec = {
      ...getDefaultMonthDecision(g),
      tailCutPct: 20,
      proactiveOffloadPct: m <= 2 ? 15 : 0,
      ...(m === 1 ? { shockOptionId: 'pre_divert_manual_wave' } : {}),
    };
    const actorBefore = cloneActor(g.human);
    const cf = simulateCounterfactualMonth(g, m, actorBefore, g.currentArena, shock, dec);
    const { game: nextGame, monthResult } = commitIbpMonth(
      m === 1 ? { ...g, scenario: { ...g.scenario, resolvedShocksByMonth: { ...(g.scenario.resolvedShocksByMonth || {}), 1: sawShock } } } : g,
      dec,
    );
    const p = monthResult.player;
    assert.ok(Math.abs(cf.ebtEur - p.ebtEur) < 1, `m=${m} EBT cf=${cf.ebtEur} real=${p.ebtEur}`);
    assert.ok(Math.abs(cf.wcDeltaEur - p.wcDeltaEur) < 1, `m=${m} wcDelta cf=${cf.wcDeltaEur} real=${p.wcDeltaEur}`);
    assert.ok(Math.abs(cf.freeCashFlowEur - p.freeCashFlowEur) < 1, `m=${m} FCF cf=${cf.freeCashFlowEur} real=${p.freeCashFlowEur}`);
    assert.equal(cf.freeCashFlowEur, cf.ebtEur - cf.wcDeltaEur);
    g = nextGame;
  }
});

test('A default turn has no invented successes or costs', () => {
  const game = createIbpGame({ scenarioId: 'fashion_balanced' });
  const result = commitIbpMonth(game, getDefaultMonthDecision(game)).monthResult;
  assert.deepEqual(result.attribution.comparisons, []);
  assert.equal(result.attribution.topPositive, null);
  assert.equal(result.attribution.topNegative, null);
});

test('Alternatives use the identical opening state and preserve the sign of each profit change', () => {
  const game = createIbpGame({ scenarioId: 'fashion_balanced' });
  const saved = structuredClone(game);
  const defaults = getDefaultMonthDecision(game);
  const inputs = { skuClearancePct: 30, salesWeightPct: 75, proactiveOffloadPct: 15 };
  const decision = { ...defaults, ...inputs };
  const result = commitIbpMonth(game, decision).monthResult;
  const { comparisons } = result.attribution;
  assert.equal(comparisons.length, 3);
  for (const [id, key] of Object.entries({ sku_clearance: 'skuClearancePct', forecast: 'salesWeightPct', proactive_offload: 'proactiveOffloadPct' })) {
    const alternative = commitIbpMonth(game, { ...decision, [key]: defaults[key] }).monthResult;
    const item = comparisons.find(c => c.id === id);
    assert.equal(item.alternativeEbtEur, alternative.player.ebtEur);
    assert.equal(item.ebtImpactEur, result.player.ebtEur - alternative.player.ebtEur);
  }
  const clearance = commitIbpMonth(game, { ...defaults, skuClearancePct: 30 }).monthResult.attribution;
  assert.equal(clearance.topPositive, null);
  assert.equal(clearance.topNegative.ebtImpactEur, -57_376);
  assert.deepEqual(game, saved);
});

test('v11.1: 0/12 counterfactual parity mismatches across non-default CG demandRegime & policyMaturity', () => {
  const configs = [
    ['backorder', 'l1_static'],
    ['backorder', 'l2_error'],
    ['backorder', 'l3_dynamic'],
    ['hybrid', 'l2_error'],
    ['lost_sales', 'l3_dynamic'],
  ];
  for (const [demandRegime, policyMaturity] of configs) {
    let g = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
    for (let m = 0; m < 12; m += 1) {
      const actorBefore = cloneActor(g.human);
      const arena = g.currentArena;
      const shock = getShockForMonth(g.scenario, m);
      const dec = { ...getDefaultMonthDecision(g), airChasePct: 0, demandRegime, policyMaturity };
      const cf = simulateCounterfactualMonth(g, m, actorBefore, arena, shock, dec);
      const { game: ng, monthResult } = commitIbpMonth(g, dec);
      const p = monthResult.player;
      assert.ok(Math.abs(cf.ebtEur - p.ebtEur) < 1, `${demandRegime}/${policyMaturity} m=${m} EBT cf=${cf.ebtEur} real=${p.ebtEur}`);
      assert.ok(Math.abs(cf.co2Tonnes - p.co2Tonnes) < 0.01, `${demandRegime}/${policyMaturity} m=${m} CO2 cf=${cf.co2Tonnes} real=${p.co2Tonnes}`);
      assert.ok(Math.abs(cf.serviceLevelPct - p.serviceLevelPct) < 0.01, `${demandRegime}/${policyMaturity} m=${m} fill cf=${cf.serviceLevelPct} real=${p.serviceLevelPct}`);
      g = ng;
    }
  }
});

