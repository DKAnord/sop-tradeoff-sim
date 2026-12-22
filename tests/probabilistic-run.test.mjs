import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BENCHMARK_REGIME,
  MARKET_REGIMES,
  SCENARIOS,
  SHOCK_DECK,
  buildScenarioRunSchedule,
  getScenario,
  getScenariosForDomain,
  getShockForMonth,
  rollFreshRunSeed,
  scaleShockInstance,
} from '../src/engine/shocks.mjs';
import { FASHION_MONTH_NAMES, FASHION_SHOCK_DECK } from '../src/engine/domain-packs.mjs';
import {
  commitIbpMonth,
  createIbpGame,
  evaluateIbpGame,
  getDefaultMonthDecision,
  previewMonthPlan,
} from '../src/engine/ibp-cycle.mjs';
import { buildActualDemand } from '../src/engine/ibp-helpers.mjs';

const DEFAULT_SEEDS = new Set(SCENARIOS.map((s) => s.defaultSeed));
const REGIME_IDS = new Set(MARKET_REGIMES.map((r) => r.id));

function assertFiniteShock(shock, label = '') {
  for (const key of ['leadTimeDelta', 'demandMult', 'factoryCapMult', 'hubCapMult', 'promoBoost']) {
    assert.ok(Number.isFinite(shock[key]), `non-finite ${label}.${key}: ${shock[key]}`);
  }
  if (shock.carbonPriceEur !== null) {
    assert.ok(Number.isFinite(shock.carbonPriceEur), `non-finite ${label}.carbonPriceEur`);
  }
  assert.ok(Array.isArray(shock.options) && shock.options.length >= 2);
  for (const opt of shock.options) {
    assert.ok(typeof opt.id === 'string' && opt.id.length > 0);
    assert.ok(typeof opt.label === 'string' && opt.label.length > 0);
    assert.ok(typeof opt.detail === 'string' && opt.detail.length > 0);
    for (const [ek, ev] of Object.entries(opt.effects)) {
      assert.ok(Number.isFinite(ev), `non-finite ${label}.${opt.id}.effects.${ek}: ${ev}`);
    }
  }
}

test('rollFreshRunSeed returns 5-digit integers excluding excludeSeed and all canonical defaultSeeds', () => {
  const rolled = new Set();
  for (let i = 0; i < 300; i += 1) {
    const exclude = 10_000 + (i * 137);
    const s = rollFreshRunSeed(exclude);
    assert.equal(Number.isInteger(s), true);
    assert.ok(s >= 10_000 && s <= 99_999, `out of [10000, 99999]: ${s}`);
    assert.notEqual(s, exclude);
    assert.equal(DEFAULT_SEEDS.has(s), false);
    rolled.add(s);
  }
  assert.ok(rolled.size >= 250, `expected high entropy in fresh seeds, got ${rolled.size} distinct`);
});

test('canonical benchmark seeds preserve 100% unchanged SHOCK_DECK objects and populate Risk Radar', () => {
  for (const sc of SCENARIOS) {
    const sched = buildScenarioRunSchedule(sc, sc.defaultSeed);
    assert.equal(sched.seed, sc.defaultSeed);
    assert.equal(sched.isBenchmarkSeed, true);
    assert.deepEqual(sched.marketRegime, BENCHMARK_REGIME);
    assert.deepEqual(sched.shocksByMonth, sc.shocksByMonth);
    assert.equal(sched.monthlyRiskProfile.length, 12);

    for (let m = 0; m < 12; m += 1) {
      const rp = sched.monthlyRiskProfile[m];
      assert.equal(rp.monthIdx, m);
      assert.ok(rp.riskPct >= 12 && rp.riskPct <= 68, `${sc.id} m${m} benchmark riskPct=${rp.riskPct}`);
      const expectedLevel = rp.riskPct < 24 ? 'low' : rp.riskPct <= 44 ? 'elevated' : 'high';
      assert.equal(rp.riskLevel, expectedLevel);
      assert.ok(typeof rp.primaryThreat === 'string' && rp.primaryThreat.length > 5);
      assert.ok(typeof rp.windowLabel === 'string' && rp.windowLabel.length > 3);

      const expectedId = sc.shocksByMonth[m];
      const resolved = getShockForMonth(sched, m);
      if (expectedId) {
        assert.equal(resolved, SHOCK_DECK[expectedId], `exact SHOCK_DECK identity required in ${sc.id} m${m}`);
      } else {
        assert.equal(resolved, null);
      }
    }

    // Re-hydrating back to defaultSeed from an already dynamic scenario restores canonical shocks
    const dyn = buildScenarioRunSchedule(sc, 10_999);
    const restored = buildScenarioRunSchedule(dyn, sc.defaultSeed);
    assert.equal(restored.isBenchmarkSeed, true);
    assert.deepEqual(restored.shocksByMonth, sc.shocksByMonth);
  }
});

test('40-seed sweep (10001..10040) across all 4 scenarios verifies variance, cooldowns, regimes & parity', () => {
  const globalRegimesHit = new Set();

  for (const sc of SCENARIOS) {
    const canonicalIds = new Set(Object.values(sc.shocksByMonth));
    const monthsHit = new Set();
    const combosHit = new Set();
    const intensitiesHit = new Set();
    const regimesHit = new Set();
    let wildcardSeen = false;

    for (let seed = 10_001; seed <= 10_040; seed += 1) {
      const s1 = buildScenarioRunSchedule(sc.shortId, seed);
      const s2 = buildScenarioRunSchedule(sc, seed);
      assert.deepEqual(s1, s2, `determinism failed for ${sc.id} seed=${seed}`);
      assert.equal(s1.isBenchmarkSeed, false);
      assert.ok(REGIME_IDS.has(s1.marketRegime.id));
      assert.ok(Number.isFinite(s1.marketRegime.demandDriftPct));
      assert.ok(Number.isFinite(s1.marketRegime.volMult) && s1.marketRegime.volMult >= 1.0);
      regimesHit.add(s1.marketRegime.id);
      globalRegimesHit.add(s1.marketRegime.id);

      // Month 0 orientation guard
      assert.equal(s1.shocksByMonth[0], undefined);
      assert.equal(s1.resolvedShocksByMonth[0], undefined);
      assert.equal(getShockForMonth(s1, 0), null);
      const rp0 = s1.monthlyRiskProfile[0];
      assert.ok(rp0.riskPct >= 8 && rp0.riskPct <= 14, `m0 riskPct=${rp0.riskPct}`);
      assert.equal(rp0.riskLevel, 'low');

      for (let m = 1; m < 12; m += 1) {
        const rp = s1.monthlyRiskProfile[m];
        assert.ok(rp.riskPct >= 12 && rp.riskPct <= 76, `m${m} riskPct=${rp.riskPct}`);
        assert.equal(rp.riskLevel, rp.riskPct < 24 ? 'low' : rp.riskPct <= 44 ? 'elevated' : 'high');
      }

      const shockMonths = Object.keys(s1.shocksByMonth).map(Number).sort((a, b) => a - b);
      const maxAllowed = sc.difficulty === 'Standard' ? 3 : 4;
      assert.ok(
        shockMonths.length >= 2 && shockMonths.length <= maxAllowed,
        `${sc.id} seed=${seed} shock count ${shockMonths.length} outside [2, ${maxAllowed}]`,
      );

      const minExpectedGap = sc.difficulty === 'Standard' ? 3 : 2;
      for (let i = 1; i < shockMonths.length; i += 1) {
        assert.ok(
          shockMonths[i] - shockMonths[i - 1] >= minExpectedGap,
          `cooldown gap breach in ${sc.id} seed=${seed}: ${shockMonths}`,
        );
      }

      const shockIds = shockMonths.map((m) => s1.shocksByMonth[m]);
      assert.equal(new Set(shockIds).size, shockIds.length, `duplicate shock id in ${sc.id} seed=${seed}: ${shockIds}`);
      combosHit.add(shockMonths.map((m) => `${m}:${s1.shocksByMonth[m]}`).join('|'));

      for (const m of shockMonths) {
        monthsHit.add(m);
        const id = s1.shocksByMonth[m];
        if (!canonicalIds.has(id)) wildcardSeen = true;
        const hydrated = getShockForMonth(s1, m);
        assert.ok(hydrated && hydrated === s1.resolvedShocksByMonth[m]);
        assert.equal(hydrated.id, id);
        assert.ok(hydrated.intensityMult >= 0.80 && hydrated.intensityMult <= 1.25);
        assert.equal(hydrated.probabilityPct, s1.monthlyRiskProfile[m].riskPct);
        intensitiesHit.add(hydrated.intensityMult);
        assertFiniteShock(hydrated, `${sc.id}:${seed}:m${m}`);
      }
    }

    assert.ok(monthsHit.size >= 8, `${sc.id} hit only ${monthsHit.size} distinct months across 40 seeds`);
    assert.ok(combosHit.size >= 25, `${sc.id} produced only ${combosHit.size} distinct schedules across 40 seeds`);
    assert.ok(intensitiesHit.size >= 15, `${sc.id} produced only ${intensitiesHit.size} distinct intensityMults`);
    assert.ok(regimesHit.size >= 4, `${sc.id} hit only ${regimesHit.size} market regimes across 40 seeds`);
    assert.equal(wildcardSeen, true, `${sc.id} never drew a non-canonical/wildcard shock across 40 seeds`);
  }

  assert.equal(globalRegimesHit.size, 5, `expected all 5 dynamic regimes hit, got ${[...globalRegimesHit]}`);
});

test('scaleShockInstance maintains 1:1 badge, summary, detail & physics parity across all 6 shocks', () => {
  const viral = scaleShockInstance(SHOCK_DECK.viral_sku_spike, 1.20, { probabilityPct: 48 });
  assert.equal(viral.intensityMult, 1.20);
  assert.equal(viral.probabilityPct, 48);
  assert.equal(viral.badge, '+42% Demand');
  assert.equal(viral.demandMult, 1.42);
  assert.match(viral.summary, /driving demand 42% above baseline/);
  assert.equal(viral.options[0].effects.demandMult, 1.42);
  assert.equal(viral.options[0].effects.instantAirUnits, 18_000);
  assert.match(viral.options[0].detail, /18,000 units/);
  assert.match(viral.options[1].detail, /\+24% effective/);
  assert.equal(viral.options[1].effects.demandMult, 1.24);
  assert.match(viral.options[2].detail, /\+29%/);
  assert.equal(viral.options[2].effects.demandMult, 1.29);

  const redSea = scaleShockInstance(SHOCK_DECK.red_sea_reroute, 0.85, { probabilityPct: 54 });
  assert.equal(redSea.badge, '+14d Lead Time');
  assert.equal(redSea.leadTimeDelta, 14);
  assert.match(redSea.summary, /adding 14 transit days and 5,500 km/);
  assert.equal(redSea.options[0].effects.leadTimeDelta, 14);
  assert.match(redSea.options[0].detail, /\+14d ocean transit/);
  assert.equal(redSea.options[1].effects.leadTimeDelta, 8);
  assert.equal(redSea.options[1].effects.cashDeltaEur, -135_000);
  assert.match(redSea.options[1].detail, /€135k.*?\+8d/);

  for (const baseCarbonPriceEur of [85, 105]) {
    for (const mult of [0.80, 1.00, 1.25]) {
      const ets = scaleShockInstance(SHOCK_DECK.eu_carbon_tariff, mult, { baseCarbonPriceEur, probabilityPct: 60 });
      assert.ok(ets.carbonPriceEur >= 120 && ets.carbonPriceEur <= 148);
      assert.ok(ets.carbonPriceEur > baseCarbonPriceEur);
      assert.equal(ets.badge, `€${ets.carbonPriceEur} / tCO₂e`);
      assert.match(ets.summary, new RegExp(`from €${baseCarbonPriceEur} to €${ets.carbonPriceEur} per tonne CO₂e`));
      assert.equal(ets.options[0].effects.carbonPriceSet, ets.carbonPriceEur);
      assert.ok(ets.options[1].effects.carbonPriceSet < ets.carbonPriceEur);
      assert.ok(ets.options[1].effects.carbonPriceSet > baseCarbonPriceEur);
    }
  }

  const port = scaleShockInstance(SHOCK_DECK.port_congestion, 1.20);
  assert.equal(port.badge, '+10d & Hub Cap -19%');
  assert.equal(port.options[0].effects.leadTimeDelta, 10);
  assert.equal(port.options[0].effects.hubCapMult, 0.81);
  assert.match(port.options[0].detail, /\+10d transit, 0\.81× hub capacity/);

  const moq = scaleShockInstance(SHOCK_DECK.supplier_moq_squeeze, 1.15);
  assert.equal(moq.badge, 'Cap -16% / MOQ');
  assert.equal(moq.options[0].effects.minOceanOrderPct, 113);
  assert.match(moq.options[0].label, /113%/);

  const q4 = scaleShockInstance(SHOCK_DECK.q4_forecast_miss, 1.15, { monthIdx: 10 });
  assert.equal(q4.badge, '-25% Demand');
  assert.equal(q4.demandMult, 0.75);
  assert.match(q4.summary, /Q4 demand 25% below plan/);
  assert.equal(q4.options[0].effects.demandMult, 0.75);
});

test('hydrated dynamic scenario is 100% drop-in compatible across a 12-month IBP season', () => {
  const seed = 10_017;
  const base = getScenario('eu_carbon_crunch');
  const dynScenario = buildScenarioRunSchedule(base, seed);
  let baseGame = createIbpGame({ scenarioId: 'eu_carbon_crunch', seed });
  let game = {
    ...baseGame,
    scenario: dynScenario,
    actualByFamily: buildActualDemand({
      scenario: dynScenario,
      promoSignals: baseGame.promoSignals,
      macroSignals: baseGame.macroSignals,
      seed,
      volPct: dynScenario.baseVolatility * dynScenario.marketRegime.volMult,
    }),
  };

  while (!game.finished) {
    const prev = previewMonthPlan(game, getDefaultMonthDecision(game));
    assert.ok(Math.abs(prev.bridge.residualEur) < 1e-6);
    if (dynScenario.shocksByMonth[game.monthIndex]) {
      assert.equal(prev.shock, dynScenario.resolvedShocksByMonth[game.monthIndex]);
    } else {
      assert.equal(prev.shock, null);
    }
    game = commitIbpMonth(game, getDefaultMonthDecision(game)).game;
  }

  const rev = evaluateIbpGame(game);
  assert.ok(rev.conservation.residual < 1e-3);
  assert.ok(Number.isFinite(rev.player.ebtEur) && Number.isFinite(rev.bot.ebtEur));
});

test('v12.0: Fashion benchmark & random seed 42424 emit Aug–Jul calendar, Fashion shocks & scaled parity', () => {
  const fashionScenarios = getScenariosForDomain('fashion_house');
  const fashionPool = new Set(['aw_weather_delay', 'aw_wholesale_wave', 'ss_cold_spring', 'fashion_scope3_audit', 'eta_sawtooth_slip', 'red_sea_reroute', 'port_congestion']);
  const fashionSpecific = new Set(['aw_weather_delay', 'aw_wholesale_wave', 'ss_cold_spring', 'fashion_scope3_audit', 'eta_sawtooth_slip']);
  let sawFashionSpecificOn42424 = false;

  for (const sc of fashionScenarios) {
    // Benchmark seed preserves exact FASHION_SHOCK_DECK / SHOCK_DECK identity and Aug–Jul calendar.
    const bench = buildScenarioRunSchedule(sc, sc.defaultSeed);
    assert.equal(bench.isBenchmarkSeed, true);
    assert.deepEqual(bench.monthlyRiskProfile.map((r) => r.month), [...FASHION_MONTH_NAMES]);
    for (const rp of bench.monthlyRiskProfile) {
      assert.ok(typeof rp.primaryThreat === 'string' && rp.primaryThreat.length > 5 && !/undefined/i.test(rp.primaryThreat));
      assert.doesNotMatch(rp.windowLabel, /Black Friday/i);
    }
    for (const [mKey, shockId] of Object.entries(sc.shocksByMonth)) {
      const expected = FASHION_SHOCK_DECK[shockId] || SHOCK_DECK[shockId];
      assert.equal(getShockForMonth(bench, Number(mKey)), expected, `benchmark mismatch ${sc.id} m${mKey}`);
    }

    // Dynamic random seed 42424 uses Fashion pool, Aug–Jul labels, zero Black Friday in June, zero undefined threats.
    const dyn = buildScenarioRunSchedule(sc, 42424);
    assert.equal(dyn.isBenchmarkSeed, false);
    assert.deepEqual(dyn.monthlyRiskProfile.map((r) => r.month), [...FASHION_MONTH_NAMES]);
    assert.doesNotMatch(dyn.monthlyRiskProfile[10].windowLabel, /Black Friday/i);
    for (const rp of dyn.monthlyRiskProfile) {
      assert.ok(typeof rp.primaryThreat === 'string' && rp.primaryThreat.length > 5 && !/undefined/i.test(rp.primaryThreat));
    }
    for (const [mKey, shockId] of Object.entries(dyn.shocksByMonth)) {
      assert.ok(fashionPool.has(shockId), `unexpected shock ${shockId} in ${sc.id} seed=42424`);
      if (fashionSpecific.has(shockId)) sawFashionSpecificOn42424 = true;
      const hydrated = getShockForMonth(dyn, Number(mKey));
      assert.ok(hydrated && hydrated === dyn.resolvedShocksByMonth[Number(mKey)]);
      assert.ok(hydrated.intensityMult >= 0.80 && hydrated.intensityMult <= 1.25);
      assertFiniteShock(hydrated, `${sc.id}:42424:m${mKey}`);
    }
  }
  assert.equal(sawFashionSpecificOn42424, true, 'expected Fashion-specific shocks on seed 42424');

  // Verify scaleShockInstance parity across all 4 Fashion shocks.
  const aw = scaleShockInstance(FASHION_SHOCK_DECK.aw_weather_delay, 1.20, { monthIdx: 1 });
  assert.equal(aw.badge, '-17% Sep / AW Shift');
  assert.equal(aw.demandMult, 0.83);
  assert.equal(aw.options[0].effects.demandMult, 0.83);
  assert.match(aw.summary, /17% below plan/);
  assertFiniteShock(aw, 'aw_weather_delay');

  const wave = scaleShockInstance(FASHION_SHOCK_DECK.aw_wholesale_wave, 1.15, { monthIdx: 3 });
  assert.equal(wave.badge, '+32% Wave Spike');
  assert.equal(wave.demandMult, 1.32);
  assert.equal(wave.options[0].effects.demandMult, 1.32);
  assert.match(wave.summary, /\+32% wave peak/);
  assertFiniteShock(wave, 'aw_wholesale_wave');

  const ss = scaleShockInstance(FASHION_SHOCK_DECK.ss_cold_spring, 1.15, { monthIdx: 8 });
  assert.equal(ss.badge, '-21% SS Start');
  assert.equal(ss.demandMult, 0.79);
  assert.equal(ss.options[0].effects.demandMult, 0.79);
  assertFiniteShock(ss, 'ss_cold_spring');

  const s3 = scaleShockInstance(FASHION_SHOCK_DECK.fashion_scope3_audit, 1.15, { baseCarbonPriceEur: 108 });
  assert.ok(s3.carbonPriceEur >= 124 && s3.carbonPriceEur <= 153);
  assert.equal(s3.badge, `€${s3.carbonPriceEur} / tCO₂e`);
  assert.equal(s3.options[0].effects.carbonPriceSet, s3.carbonPriceEur);
  assertFiniteShock(s3, 'fashion_scope3_audit');
});

test('v12.1 S3-4: eta_sawtooth_slip rolls in Fashion seeds, defers arrivals with consRes===0 & squeezes M+1 hub cap', () => {
  // 1. Confirm eta_sawtooth_slip rolls naturally across Fashion dynamic seeds and scales cleanly
  let sawInSweep = false;
  for (const sc of getScenariosForDomain('fashion_house')) {
    for (let seed = 42_400; seed <= 42_440; seed += 1) {
      const sched = buildScenarioRunSchedule(sc, seed);
      for (const [mKey, sid] of Object.entries(sched.shocksByMonth)) {
        if (sid === 'eta_sawtooth_slip') {
          sawInSweep = true;
          const hydrated = getShockForMonth(sched, Number(mKey));
          assertFiniteShock(hydrated, `${sc.id}:${seed}:m${mKey}`);
          const fx0 = hydrated.options[0].effects;
          assert.ok(fx0.delayArrivalsShare > 0 && fx0.delayArrivalsShare <= 0.5);
          assert.ok(fx0.nextMonthHubCapMult > 0.7 && fx0.nextMonthHubCapMult < 1.0);
        }
      }
    }
  }
  assert.equal(sawInSweep, true, 'Expected eta_sawtooth_slip to roll in Fashion probabilistic runs');

  const scaledSaw = scaleShockInstance(FASHION_SHOCK_DECK.eta_sawtooth_slip, 1.0);
  assert.equal(scaledSaw.options[0].effects.delayArrivalsShare, 0.28);
  assert.equal(scaledSaw.options[0].effects.nextMonthHubCapMult, 0.88);
  assert.equal(scaledSaw.options[2].effects.proactiveOffloadBoostPct, 12);

  // 2. Confirm M0 sawtooth defers arrivals into M+1 (consRes === 0), squeezes M+1 even with shock=null, and resets on M+2
  const baseGame = createIbpGame({ scenarioId: 'fashion_peak_overflow', seed: 2027 });
  const forcedSaw = {
    ...baseGame,
    scenario: {
      ...baseGame.scenario,
      shocksByMonth: { 0: 'eta_sawtooth_slip' },
      resolvedShocksByMonth: { 0: scaledSaw },
    },
  };
  const controlNull = {
    ...baseGame,
    scenario: {
      ...baseGame.scenario,
      shocksByMonth: {},
      resolvedShocksByMonth: {},
    },
  };

  const decSaw = { ...getDefaultMonthDecision(forcedSaw), shockOptionId: 'accept_sawtooth', proactiveOffloadPct: 0 };
  const decCtrl = { ...getDefaultMonthDecision(controlNull), proactiveOffloadPct: 0 };
  const resSawM0 = commitIbpMonth(forcedSaw, decSaw);
  const resCtrlM0 = commitIbpMonth(controlNull, decCtrl);

  assert.ok(resSawM0.game.human.pendingHubCapMult < 1.0, `Expected pendingHubCapMult < 1 after sawtooth, got ${resSawM0.game.human.pendingHubCapMult}`);
  const sawM0Pipe = resSawM0.game.human.pipelineByFamily.core[1] + resSawM0.game.human.pipelineByFamily.seasonal[1] + resSawM0.game.human.pipelineByFamily.hero[1];
  const ctrlM0Pipe = resCtrlM0.game.human.pipelineByFamily.core[1] + resCtrlM0.game.human.pipelineByFamily.seasonal[1] + resCtrlM0.game.human.pipelineByFamily.hero[1];
  assert.ok(sawM0Pipe > ctrlM0Pipe, `Expected deferred M0 arrivals in M+1 pipeline (${sawM0Pipe} > ${ctrlM0Pipe})`);

  // M+1 has shock === null yet pendingHubCapMult squeezes hub cap
  const prevSawM1 = previewMonthPlan(resSawM0.game, { ...getDefaultMonthDecision(resSawM0.game), proactiveOffloadPct: 0 });
  const prevCtrlM1 = previewMonthPlan(resCtrlM0.game, { ...getDefaultMonthDecision(resCtrlM0.game), proactiveOffloadPct: 0 });
  assert.equal(prevSawM1.shock, null);
  assert.ok(
    prevSawM1.constraints.peakHubUtilPct > prevCtrlM1.constraints.peakHubUtilPct,
    `Expected M+1 squeezed hub peak (${prevSawM1.constraints.peakHubUtilPct}% > ${prevCtrlM1.constraints.peakHubUtilPct}%)`,
  );

  // Advance M+1 and run out year to verify pendingHubCapMult resets to 1.0 and consRes === 0
  let fg = commitIbpMonth(resSawM0.game, getDefaultMonthDecision(resSawM0.game)).game;
  assert.equal(fg.human.pendingHubCapMult, 1.0, 'Expected pendingHubCapMult to reset to 1.0 on M+2');
  while (!fg.finished) fg = commitIbpMonth(fg, getDefaultMonthDecision(fg)).game;
  assert.ok(fg.review.conservation.residual < 1e-6, `Expected near-zero residual, got ${fg.review.conservation.residual}`);
});
