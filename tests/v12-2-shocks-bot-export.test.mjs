import test from 'node:test';
import assert from 'node:assert/strict';

import { commitIbpMonth, createIbpGame, evaluateIbpGame, getDefaultMonthDecision, previewMonthPlan } from '../src/engine/ibp-cycle.mjs';
import { cloneActor, pickBotDecision } from '../src/engine/ibp-helpers.mjs';
import { encodeLabelPackHash } from '../src/engine/label-pack.mjs';
import { DEFAULT_LEVERS, simulateSeason } from '../src/engine/model.mjs';
import { SHOCK_DECK, getShockForMonth } from '../src/engine/shocks.mjs';
import { evaluateSupplyConstraints } from '../src/engine/supply-network.mjs';
import { simulateCounterfactualMonth } from '../src/engine/turn-attribution.mjs';
import { shouldSuppressGlobalHotkey } from '../src/ui/app.mjs';
import { buildBoardroomReviewJson, buildDecisionLogCsv } from '../src/ui/game-review.mjs';
import { renderMonthCloseModal } from '../src/ui/month-close.mjs';
import { buildChallengeUrl, decodeChallengeUrl, encodeChallengeHash } from '../src/ui/run-sessions.mjs';

test('SHOCK_DECK minOceanOrderPct (110%) and oceanDistanceDelta (+6500/+4200 km) wire cleanly into supply-network', () => {
  // 1. supplier_moq_squeeze: 110% ocean floor forces surplus ocean units, mill & hub load vs 60% flexible tooling
  const moqShock = SHOCK_DECK.supplier_moq_squeeze;
  const acceptFx = { ...moqShock, ...moqShock.options[0].effects };
  const flexFx = { ...moqShock, ...moqShock.options[1].effects };

  const flowAccept = evaluateSupplyConstraints({
    totalConsensusUnits: 50_000,
    onHandByFamily: { core: 16_000, seasonal: 12_000, hero: 8_000 },
    airChasePct: 6,
    pullForwardPct: 12,
    shock: acceptFx,
  });
  const flowFlex = evaluateSupplyConstraints({
    totalConsensusUnits: 50_000,
    onHandByFamily: { core: 16_000, seasonal: 12_000, hero: 8_000 },
    airChasePct: 6,
    pullForwardPct: 12,
    shock: flexFx,
  });

  assert.equal(flowAccept.minOceanOrderPct, 110);
  assert.equal(flowAccept.moqFloorUnits, 55_000);
  assert.equal(flowAccept.oceanUnits, 55_000);
  assert.ok(flowAccept.moqSurplusUnits > 5_000, `expected MOQ surplus > 5000, got ${flowAccept.moqSurplusUnits}`);
  assert.ok(flowAccept.oceanUnits > flowFlex.oceanUnits);
  assert.ok(flowAccept.factoryUtilPct > flowFlex.factoryUtilPct);
  assert.ok(flowAccept.peakHubUtilPct > flowFlex.peakHubUtilPct);

  // Full IBP turn in boom_bust_peak Month 6 (supplier_moq_squeeze) keeps €0 bridge & exact CF parity
  let gBoom = createIbpGame({ scenarioId: 'boom_bust_peak', seed: 7712 });
  for (let m = 0; m < 6; m += 1) gBoom = commitIbpMonth(gBoom, getDefaultMonthDecision(gBoom)).game;
  const pAccept = previewMonthPlan(gBoom, { shockOptionId: 'accept_moq' });
  const pFlex = previewMonthPlan(gBoom, { shockOptionId: 'flexible_tooling' });
  assert.equal(pAccept.bridge.residualEur, 0);
  assert.equal(pFlex.bridge.residualEur, 0);
  assert.ok(pAccept.constraints.oceanUnits > pFlex.constraints.oceanUnits);
  assert.ok(pAccept.projectedMetrics.workingCapitalEur > pFlex.projectedMetrics.workingCapitalEur);

  const beforeM6 = cloneActor(gBoom.human);
  const shockM6 = getShockForMonth(gBoom.scenario, 6);
  const cfM6 = simulateCounterfactualMonth(gBoom, 6, beforeM6, gBoom.currentArena, shockM6, { shockOptionId: 'accept_moq' });
  const committedM6 = commitIbpMonth(gBoom, { shockOptionId: 'accept_moq' });
  assert.equal(cfM6.ebtEur, committedM6.monthResult.player.ebtEur);

  // 2. red_sea_reroute: oceanDistanceDelta (+6500 vs +4200 vs 0 km) scales GLEC CO2e & pipeline buffer
  const base45 = evaluateSupplyConstraints({ totalConsensusUnits: 48_000, leadTimeDays: 45, airChasePct: 0, oceanDistanceDelta: 0 });
  const feeder45 = evaluateSupplyConstraints({ totalConsensusUnits: 48_000, leadTimeDays: 45, airChasePct: 0, oceanDistanceDelta: 4200 });
  const cape45 = evaluateSupplyConstraints({ totalConsensusUnits: 48_000, leadTimeDays: 45, airChasePct: 0, oceanDistanceDelta: 6500 });
  assert.equal(feeder45.oceanDistanceKm, 22_700);
  assert.equal(cape45.oceanDistanceKm, 25_000);
  assert.ok(cape45.oceanUnits > feeder45.oceanUnits && feeder45.oceanUnits > base45.oceanUnits);
  assert.ok(cape45.co2Tonnes > feeder45.co2Tonnes && feeder45.co2Tonnes > base45.co2Tonnes);
  const oceanNode = cape45.graph.nodes.find((n) => n.id === 'ocean_lane');
  assert.match(oceanNode.causalNote, /\+6,500 km/);

  // 3. Default Sandbox DEFAULT_LEVERS seed 2026 anchor preserved bit-identically
  assert.equal(simulateSeason(DEFAULT_LEVERS, { seed: 2026 }).kpis.ebtEur, 3345657);
});

test('1-step preview Shadow OR Bot dynamically weighs cancel_tail, saf_book, and flexible_tooling without hardcoding', () => {
  // 1. eu_carbon_tariff: picks saf_book early in year (M2, 9 payback months) vs pay_ets in final month (M11, 0 payback months)
  let gCarb = createIbpGame({ scenarioId: 'eu_carbon_crunch', seed: 9015 });
  for (let m = 0; m < 2; m += 1) gCarb = commitIbpMonth(gCarb, getDefaultMonthDecision(gCarb)).game;
  const carbShock = getShockForMonth(gCarb.scenario, 2);
  assert.equal(carbShock.id, 'eu_carbon_tariff');
  const snapCarb = JSON.stringify(gCarb.bot);
  const botEarlyCarb = pickBotDecision(gCarb, gCarb.bot, carbShock, 'consumer_goods');
  assert.equal(botEarlyCarb.shockOptionId, 'saf_book');
  assert.equal(JSON.stringify(gCarb.bot), snapCarb, 'pickBotDecision must never mutate actor');

  const gLateCarb = { ...gCarb, monthIndex: 11 };
  const botLateCarb = pickBotDecision(gLateCarb, gLateCarb.bot, carbShock, 'consumer_goods');
  assert.equal(botLateCarb.shockOptionId, 'pay_ets');

  // 2. supplier_moq_squeeze: picks flexible_tooling under mid-year peak squeeze vs accept_moq when late & slack
  let gMoq = createIbpGame({ scenarioId: 'boom_bust_peak', seed: 7712 });
  for (let m = 0; m < 6; m += 1) gMoq = commitIbpMonth(gMoq, pickBotDecision(gMoq, gMoq.human, getShockForMonth(gMoq.scenario, m))).game;
  const moqShock = getShockForMonth(gMoq.scenario, 6);
  assert.equal(moqShock.id, 'supplier_moq_squeeze');
  const botPeakMoq = pickBotDecision(gMoq, gMoq.bot, moqShock, 'consumer_goods');
  assert.equal(botPeakMoq.shockOptionId, 'flexible_tooling');

  const leanLowActor = {
    ...cloneActor(gMoq.bot),
    onHandByFamily: { core: 3_000, seasonal: 2_000, hero: 1_000 },
    pipelineByFamily: { core: new Array(24).fill(0), seasonal: new Array(24).fill(0), hero: new Array(24).fill(0) },
  };
  const lowArena = {
    ...gMoq.currentArena,
    models: gMoq.currentArena.models.map((mod) => ({
      ...mod,
      totalUnits: 24_000,
      forecastByFamily: { core: 10_000, seasonal: 9_000, hero: 5_000 },
    })),
  };
  const botSlackMoq = pickBotDecision({ ...gMoq, monthIndex: 10, currentArena: lowArena }, leanLowActor, moqShock, 'consumer_goods', lowArena);
  assert.equal(botSlackMoq.shockOptionId, 'accept_moq');

  // 3. q4_forecast_miss: picks cancel_tail under heavy Q4 pipeline glut vs non-cancel when lean
  let gQ4 = createIbpGame({ scenarioId: 'red_sea_crisis', seed: 4041 });
  for (let m = 0; m < 10; m += 1) gQ4 = commitIbpMonth(gQ4, getDefaultMonthDecision(gQ4)).game;
  const q4Shock = getShockForMonth(gQ4.scenario, 10);
  assert.equal(q4Shock.id, 'q4_forecast_miss');
  const glutActor = cloneActor(gQ4.bot);
  glutActor.onHandByFamily = { core: 28_000, seasonal: 22_000, hero: 14_000 };
  glutActor.pipelineByFamily.core[11] = 28_000;
  glutActor.pipelineByFamily.seasonal[11] = 20_000;
  const botGlutQ4 = pickBotDecision(gQ4, glutActor, q4Shock, 'consumer_goods');
  assert.equal(botGlutQ4.shockOptionId, 'cancel_tail');

  const leanQ4Actor = cloneActor(gQ4.bot);
  leanQ4Actor.onHandByFamily = { core: 4_000, seasonal: 3_000, hero: 2_000 };
  leanQ4Actor.pipelineByFamily = { core: new Array(24).fill(0), seasonal: new Array(24).fill(0), hero: new Array(24).fill(0) };
  const botLeanQ4 = pickBotDecision(gQ4, leanQ4Actor, q4Shock, 'consumer_goods');
  assert.notEqual(botLeanQ4.shockOptionId, 'cancel_tail');
});

test('#challenge= Base64url links & DEC-01..12 JSON/CSV Boardroom Review exports round-trip cleanly', () => {
  // 1. Base64url #challenge= round-trip across CG & Fashion + coexistence with #pack=
  const hash = encodeChallengeHash({ scenarioId: 'fashion_peak_overflow', seed: 7305, depth: 'deep' });
  assert.match(hash, /^#challenge=[A-Za-z0-9\-_]+$/);
  const packFrag = encodeLabelPackHash({ orgName: 'Nordic Workshop' });
  const combinedUrl = buildChallengeUrl(`https://dkanord.github.io/sop-tradeoff-sim/${packFrag}`, {
    scenarioId: 'fashion_peak_overflow',
    seed: 7305,
    depth: 'deep',
  });
  assert.match(combinedUrl, /#pack=[A-Za-z0-9\-_]+&challenge=[A-Za-z0-9\-_]+$/);
  const decoded = decodeChallengeUrl(combinedUrl);
  assert.deepEqual(decoded, {
    scenarioId: 'fashion_peak_overflow',
    scenarioName: 'AW Wholesale Wave & Non-Mover Crunch',
    domainId: 'fashion_house',
    seed: 7305,
    depth: 'deep',
  });

  // Query-param fallback, MP ?room= precedence, and invalid input rejection
  assert.equal(decodeChallengeUrl('https://example.com/?scenario=red_sea&seed=4041')?.scenarioId, 'red_sea_crisis');
  assert.equal(decodeChallengeUrl('https://example.com/?room=K7M4P2&scenario=red_sea&seed=4041'), null);
  assert.equal(encodeChallengeHash({ scenarioId: 'unknown_scenario', seed: 2026 }), '');
  assert.equal(encodeChallengeHash({ scenarioId: 'balanced_year', seed: 0 }), '');
  assert.equal(encodeChallengeHash({ scenarioId: 'balanced_year', seed: 100000 }), '');
  assert.equal(decodeChallengeUrl('#challenge=not-valid-json-b64!'), null);

  // 2. Full 12-month run -> DEC-01..12 JSON & CSV export integrity + formula-injection guard
  let game = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
  while (!game.finished) {
    game = commitIbpMonth(game, pickBotDecision(game, game.human, getShockForMonth(game.scenario, game.monthIndex))).game;
  }
  assert.ok(evaluateIbpGame(game).conservation.residual < 1e-6);

  const jsonPayload = buildBoardroomReviewJson(game);
  assert.equal(jsonPayload.schemaVersion, 'chaincraft.boardroom-review.v1');
  assert.equal(jsonPayload.scenarioId, 'balanced_year');
  assert.equal(jsonPayload.seed, 2026);
  assert.equal(jsonPayload.decisions.length, 12);
  assert.equal(jsonPayload.decisions[0].id, 'DEC-01');
  assert.equal(jsonPayload.decisions[11].id, 'DEC-12');
  assert.equal(jsonPayload.decisions[4].realizedEbtEur, game.review.decisionLog[4].realizedEbtEur);

  // Inject an adversarial spreadsheet formula note & commas/quotes to verify RFC 4180 + injection guard
  const tampered = structuredClone(game);
  tampered.review.decisionLog[0].note = '=CMD|\' /C calc\'!A0, "quoted"';
  tampered.review.decisionLog[0].deltaEbtEur = -12_345;
  const csv = buildDecisionLogCsv(tampered);
  const lines = csv.split('\n');
  assert.equal(lines.length, 13);
  assert.match(lines[0], /^id,month,scenario_id,domain_id,seed,model_id,/);
  assert.ok(lines[1].includes(',-12345,'), 'negative numeric deltaEbtEur must remain numeric');
  assert.ok(lines[1].includes('"\'=CMD|\' /C calc\'!A0, ""quoted"""'), 'formula-prefixed text cell must be neutralized & RFC4180-quoted');
});

test('Month-End Actuals Reveal modal suppresses global 1/2/D/T hotkeys and traps Tab/Shift+Tab focus', () => {
  // 1. Root hotkey guard unit check
  const fakeKey = (key, tagName = 'DIV') => ({ key, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, target: { tagName } });
  assert.equal(shouldSuppressGlobalHotkey(fakeKey('1'), { doc: { querySelector: () => null }, modalOpen: false }), false);
  assert.equal(shouldSuppressGlobalHotkey(fakeKey('1'), { doc: { querySelector: () => null }, modalOpen: true }), true);
  assert.equal(shouldSuppressGlobalHotkey(fakeKey('d'), { doc: { querySelector: () => ({ id: 'mc-sheet' }) }, modalOpen: false }), true);
  assert.equal(shouldSuppressGlobalHotkey(fakeKey('t', 'INPUT'), { doc: { querySelector: () => null }, modalOpen: false }), true);

  // 2. Capture-phase suppression & Tab focus trap inside renderMonthCloseModal
  const listeners = [];
  const prevWin = globalThis.window;
  let activeEl = null;
  const makeBtn = (id) => ({
    id,
    hidden: false,
    dataset: id === 'mc-tab-primary' ? { mcTab: 'primary' } : id === 'mc-tab-impact' ? { mcTab: 'impact' } : {},
    classList: { toggle() {} },
    setAttribute() {},
    addEventListener() {},
    closest: () => null,
    focus() { activeEl = this; },
  });
  const firstBtn = makeBtn('mc-tab-primary');
  const secondBtn = makeBtn('mc-tab-impact');
  const hiddenInput = { id: 'mc-skip-toggle', hidden: true, closest: () => ({ hidden: true }), focus() { activeEl = this; } };
  const lastBtn = makeBtn('mc-continue-btn');
  const sheetEl = {
    scrollTop: 0,
    focus() { activeEl = this; },
    contains: (el) => [firstBtn, secondBtn, hiddenInput, lastBtn].includes(el),
    querySelectorAll: () => [firstBtn, secondBtn, hiddenInput, lastBtn],
  };
  const ownerDocument = { get activeElement() { return activeEl; } };
  const hostEl = {
    innerHTML: '',
    ownerDocument,
    querySelector: (sel) => {
      if (sel === '.mc-sheet') return sheetEl;
      if (sel === '#mc-continue-btn') return lastBtn;
      return null;
    },
    querySelectorAll: (sel) => (sel === '[data-mc-tab]' ? [firstBtn, secondBtn] : []),
  };

  globalThis.window = {
    addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }),
    removeEventListener: (type, fn, capture) => {
      const idx = listeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === capture);
      if (idx >= 0) listeners.splice(idx, 1);
    },
    matchMedia: () => ({ matches: true }),
  };

  try {
    let g = createIbpGame({ scenarioId: 'balanced_year', seed: 2026 });
    const mr = commitIbpMonth(g, getDefaultMonthDecision(g)).monthResult;
    const tabbedMr = { ...mr, mpRoundStandings: [{ playerId: 'p1', name: 'A', cumEbtEur: 100_000 }] };
    const cleanup = renderMonthCloseModal(hostEl, tabbedMr, { skipRecaps: false });
    assert.equal(listeners.length, 1);
    assert.equal(listeners[0].capture, true);
    assert.equal(activeEl, lastBtn);

    // Global hotkeys 1, 2, d, D, t, T, g must be intercepted in capture phase
    for (const key of ['1', '2', 'd', 'D', 't', 'T', 'g']) {
      let prevented = false, stopped = false, immediateStopped = false;
      listeners[0].fn({
        key,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        preventDefault() { prevented = true; },
        stopPropagation() { stopped = true; },
        stopImmediatePropagation() { immediateStopped = true; },
      });
      assert.ok(prevented && stopped && immediateStopped, `Expected capture suppression for key "${key}"`);
    }

    // Tab on lastBtn wraps to firstBtn; Shift+Tab on firstBtn wraps to lastBtn (skipping hiddenInput)
    activeEl = lastBtn;
    let tabPrevented = false;
    listeners[0].fn({ key: 'Tab', shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, preventDefault() { tabPrevented = true; } });
    assert.equal(tabPrevented, true);
    assert.equal(activeEl, firstBtn);

    let shiftTabPrevented = false;
    listeners[0].fn({ key: 'Tab', shiftKey: true, altKey: false, ctrlKey: false, metaKey: false, preventDefault() { shiftTabPrevented = true; } });
    assert.equal(shiftTabPrevented, true);
    assert.equal(activeEl, lastBtn);

    cleanup();
    assert.equal(listeners.length, 0);
  } finally {
    globalThis.window = prevWin;
  }
});
