/**
 * Wave 13 regression tests:
 * - skipGraph forwarding in evaluatePlanPhysics / reconcilePushbackOptions / pickBotDecision
 * - stripPackFromHash preserving #challenge= / other hash tokens
 * - copyShareUrlToClipboard awaiting navigator.clipboard.writeText before reporting copied
 * - loadChallenge honoring depth changes & renderBoardroomReview encoding active depth
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { commitIbpMonth, createIbpGame, getDefaultMonthDecision, previewMonthPlan } from '../src/engine/ibp-cycle.mjs';
import { evaluatePlanPhysics, pickBotDecision, reconcilePushbackOptions, resolveHorizonRmse } from '../src/engine/ibp-helpers.mjs';
import { evaluateSupplyConstraints } from '../src/engine/supply-network.mjs';
import { renderMonthCloseModal } from '../src/ui/month-close.mjs';
import { createIbpCockpit } from '../src/ui/ibp-cockpit.mjs';
import {
  bindMetaBarEvents, copyShareUrlToClipboard, decodeChallengeUrl, stripPackFromHash,
} from '../src/ui/run-sessions.mjs';

test('fast projections count the same bottlenecks and warnings as the supply graph', () => {
  for (const domainId of ['fashion_house', 'consumer_goods']) {
    for (const airChasePct of [0, 12, 20]) {
      const plan = { domainId, airChasePct, leadTimeDays: 48, totalConsensusUnits: 95_000, opsResponseId: 'ration_defer' };
      const { graph } = evaluateSupplyConstraints(plan);
      const fast = evaluateSupplyConstraints({ ...plan, skipGraph: true });
      const count = status => graph.nodes.filter(node => node.status === status).length;
      assert.equal(fast.bottleneckCount, count('red'));
      assert.equal(fast.tightCount, count('amber'));
    }
  }
});

test('evaluatePlanPhysics & reconcilePushbackOptions skip SVG graph builds without altering P&L', () => {
  const game = createIbpGame({ scenarioId: 'red_sea_squeeze', seed: 2026 });
  const dec = { ...getDefaultMonthDecision(game), airChasePct: 12, pullForwardPct: 24 };
  const preview = previewMonthPlan(game, dec);
  const selectedModel = preview.selectedModel || preview.arena.models.find((m) => m.id === dec.modelId) || preview.arena.models[0];
  const baseArgs = {
    actor: game.human,
    monthIdx: game.monthIndex,
    decision: dec,
    consensusByFamily: preview.consensus.consensusByFamily,
    vintageConsensusUnits: preview.consensus.totalConsensusUnits,
    shock: preview.shock,
    shockFx: preview.shock?.options?.[0]?.effects || {},
    effLead: game.human.leadTimeDays,
    effCarbon: game.human.carbonPriceEur,
    effAirScale: game.human.airEmissionScale,
    portfolio: preview.portfolio,
    opsResponseId: null,
    skipPushbackOptions: false,
    horizonRmseUnits: resolveHorizonRmse(selectedModel),
    domainId: game.domainId,
  };

  const withGraph = evaluatePlanPhysics({ ...baseArgs, skipGraph: false });
  const withoutGraph = evaluatePlanPhysics({ ...baseArgs, skipGraph: true });
  assert.ok(withGraph.constraints.graph, 'Expected graph when skipGraph is false');
  assert.equal(withoutGraph.constraints.graph, null, 'Expected null graph when skipGraph is true');
  assert.deepEqual(withoutGraph.constraints.hubs, [], 'Expected empty hubs when skipGraph is true');
  assert.equal(withoutGraph.projectedMetrics.ebtEur, withGraph.projectedMetrics.ebtEur);
  assert.equal(withoutGraph.projectedMetrics.serviceLevelPct, withGraph.projectedMetrics.serviceLevelPct);

  const reconciled = reconcilePushbackOptions(baseArgs, withoutGraph);
  assert.equal(reconciled.graph, null, 'reconcilePushbackOptions preserves caller graph setting');
  assert.ok(Array.isArray(reconciled.pushbackOptions));
  for (const opt of reconciled.pushbackOptions) {
    assert.ok(Number.isFinite(opt.ebtDeltaEur));
    assert.ok(Number.isFinite(opt.pipelineDeltaUnits));
  }

  const shockWithMultiOpts = {
    id: 'test_multi_shock',
    title: 'Port Strike',
    options: [
      { id: 'opt_wait', label: 'Wait', effects: { leadTimeDelta: 10, cashDeltaEur: 0 } },
      { id: 'opt_feeder', label: 'Charter Feeder', effects: { leadTimeDelta: 2, cashDeltaEur: -55_000 } },
    ],
  };
  const botDec = pickBotDecision(game, game.human, shockWithMultiOpts, game.domainId, preview.arena);
  assert.ok(['opt_wait', 'opt_feeder'].includes(botDec.shockOptionId));
});

test('stripPackFromHash removes only pack= while preserving challenge= and other tokens', () => {
  assert.equal(stripPackFromHash('#pack=abc123'), '');
  assert.equal(stripPackFromHash('#pack=abc123&challenge=xyz987'), '#challenge=xyz987');
  assert.equal(stripPackFromHash('#challenge=xyz987&pack=abc123'), '#challenge=xyz987');
  assert.equal(stripPackFromHash('#challenge=xyz987'), '#challenge=xyz987');
  assert.equal(stripPackFromHash(''), '');
});

test('copyShareUrlToClipboard awaits clipboard.writeText and rejects cleanly on failure', async () => {
  let resolveWrite;
  const pendingPromise = new Promise((res) => { resolveWrite = res; });
  let replacedUrl = '';
  const fakeWin = {
    history: {
      replaceState(_s, _t, url) {
        replacedUrl = url;
      },
    },
  };
  const copiedValues = [];
  const fakeNav = {
    clipboard: {
      writeText(val) {
        copiedValues.push(val);
        return pendingPromise;
      },
    },
  };

  let settled = false;
  const p = copyShareUrlToClipboard('http://localhost/?foo=1#challenge=abc', {
    win: fakeWin,
    nav: fakeNav,
  }).then((ok) => {
    settled = true;
    return ok;
  });

  await Promise.resolve();
  assert.equal(settled, false, 'Must not resolve before clipboard.writeText settles');
  assert.equal(replacedUrl, '/?foo=1#challenge=abc');
  resolveWrite();
  assert.equal(await p, true);
  assert.deepEqual(copiedValues, ['http://localhost/?foo=1#challenge=abc']);

  const failed = await copyShareUrlToClipboard('http://localhost/#challenge=abc', {
    win: fakeWin,
    nav: { clipboard: { writeText: () => Promise.reject(new Error('denied')) } },
  });
  assert.equal(failed, false, 'Rejected clipboard write must return false');

  const missing = await copyShareUrlToClipboard('http://localhost/#challenge=abc', {
    win: fakeWin,
    nav: {},
  });
  assert.equal(missing, false, 'Missing clipboard API must return false');
});

test('bindMetaBarEvents awaits clipboard resolution before showing Copied! and skips on rejection', async () => {
  const origDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let resolveClip;
  const makeBtnRoot = () => {
    const handlers = {};
    const btn = {
      textContent: 'Share Seed',
      isConnected: true,
      addEventListener(ev, fn) {
        handlers[ev] = fn;
      },
    };
    const rootEl = {
      querySelectorAll: () => [],
      querySelector: (sel) => (sel === '#gm-share-challenge' ? btn : null),
    };
    return { rootEl, btn, handlers };
  };

  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        clipboard: {
          writeText: () => new Promise((res) => { resolveClip = res; }),
        },
      },
    });
    const { rootEl, btn, handlers } = makeBtnRoot();
    bindMetaBarEvents(rootEl, { scenarioId: 'balanced_year', seed: 2026, depth: 'deep' }, {});
    const clickPromise = handlers.click({ currentTarget: btn });
    assert.equal(btn.textContent, 'Share Seed', 'Label must not say Copied! before writeText resolves');
    resolveClip();
    await clickPromise;
    assert.equal(btn.textContent, 'Copied!');

    // Rejecting clipboard must NOT flip label to Copied!
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText: () => Promise.reject(new Error('denied')) } },
    });
    const rej = makeBtnRoot();
    bindMetaBarEvents(rej.rootEl, { scenarioId: 'balanced_year', seed: 2026, depth: 'simple' }, {});
    await rej.handlers.click({ currentTarget: rej.btn });
    assert.equal(rej.btn.textContent, 'Share Seed');
  } finally {
    if (origDesc) Object.defineProperty(globalThis, 'navigator', origDesc);
  }
});

function makeStubEl() {
  const el = {
    innerHTML: '',
    style: {},
    dataset: {},
    hidden: false,
    textContent: '',
    isConnected: true,
    _handlers: {},
    addEventListener(ev, fn) { this._handlers[ev] = fn; },
    setAttribute() {},
    getAttribute: () => null,
    appendChild() {},
    remove() {},
    contains: () => false,
    getContext: () => null,
    querySelectorAll: () => [],
    querySelector(sel) {
      if (sel === '#mc-modal-host') return null;
      if (!this._children) this._children = new Map();
      if (!this._children.has(sel)) this._children.set(sel, makeStubEl());
      return this._children.get(sel);
    },
  };
  return el;
}

test('August workshop shows automated load, projected profit and simulated results separately', () => {
  const root = makeStubEl();
  const cockpit = createIbpCockpit(root, {
    initialChallenge: { scenarioId: 'fashion_balanced', seed: 2027, depth: 'simple' },
  });
  const { game, decision } = cockpit.getRunInfo();
  assert.equal(root.querySelector('#plan-profit').textContent, '€377,100');
  assert.match(root.querySelector('#plan-measures').innerHTML, /Automated hub load<\/dt><dd>120\.2%/);
  const { monthResult } = commitIbpMonth(game, decision);
  const host = makeStubEl();
  const cleanup = renderMonthCloseModal(host, monthResult);
  assert.match(host.innerHTML, /Profit before tax<\/th><td>€377,100<\/td>\s*<td>€361,759<\/td>\s*<td>-€15,341/);
  cleanup();
});

test('leaving a multiplayer match restores the solo scenario, depth and decisions', () => {
  const cockpit = createIbpCockpit(makeStubEl(), {
    initialChallenge: { scenarioId: 'balanced_year', seed: 2026, depth: 'deep' },
  });
  const solo = cockpit.getRunInfo();
  cockpit.backupSoloSession();
  cockpit.enterMpMatch({ scenarioId: 'fashion_balanced', seed: 123, targetMonth: 2, forceSimple: true });
  assert.equal(cockpit.getDepth(), 'simple');
  assert.equal(cockpit.getRunInfo().scenarioId, 'fashion_balanced');
  assert.equal(cockpit.getRunInfo().monthIndex, 2);
  cockpit.exitMpMatch();
  assert.equal(cockpit.getDepth(), 'deep');
  assert.deepEqual(cockpit.getRunInfo(), JSON.parse(JSON.stringify(solo)));
});

test('createIbpCockpit.loadChallenge honors depth changes and Boardroom Review shares active depth', async () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let lastCopiedUrl = '';
  try {
    globalThis.document = {
      documentElement: { getAttribute: () => 'light', classList: { contains: () => false } },
      getElementById: () => null,
      createElement: () => makeStubEl(),
      body: { appendChild() {} },
    };
    globalThis.window = {
      location: { href: 'http://localhost/', pathname: '/', search: '', hash: '' },
      history: { replaceState() {} },
      scrollTo() {},
      setTimeout,
      clearTimeout,
    };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        clipboard: {
          writeText: async (url) => { lastCopiedUrl = url; },
        },
      },
    });

    const rootEl = makeStubEl();
    const cockpit = createIbpCockpit(rootEl, {
      skipLaunchMenu: true,
      initialChallenge: { scenarioId: 'balanced_year', seed: 2026, depth: 'simple' },
    });
    assert.equal(cockpit.getDepth(), 'simple');
    assert.equal(
      cockpit.loadChallenge({ scenarioId: 'balanced_year', seed: 2026, depth: 'simple' }),
      false,
      'Identical scenario + seed + depth is a no-op',
    );
    assert.equal(
      cockpit.loadChallenge({ scenarioId: 'balanced_year', seed: 2026, depth: 'deep' }),
      true,
      'Changing depth on same scenario + seed must succeed',
    );
    assert.equal(cockpit.getDepth(), 'deep');

    // Finish 12 months in deep mode and verify Boardroom Review share link encodes depth='deep'
    let g = cockpit.getRunInfo().game;
    while (!g.finished) {
      const step = commitIbpMonth(g, getDefaultMonthDecision(g));
      g = step.game;
      cockpit.applyMpCommittedTurn(step, {}, { openModal: false });
    }
    const shareBtn = rootEl.querySelector('#rev-share-challenge');
    shareBtn.textContent = 'Share Challenge Link';
    await shareBtn._handlers.click({ currentTarget: shareBtn });
    assert.equal(shareBtn.textContent, 'Challenge Link Copied!');
    const decoded = decodeChallengeUrl(lastCopiedUrl);
    assert.equal(decoded?.depth, 'deep', 'Boardroom Review share URL must preserve active deep mode');
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
    if (origNavDesc) Object.defineProperty(globalThis, 'navigator', origNavDesc);
  }
});
