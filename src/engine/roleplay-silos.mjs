import { SEAT_IDS, isRoomFogActive, defineSeat, rationale, freezeSeatMap } from './seat-rules.mjs';
import { MONTH_NAMES } from './catalog.mjs';
import { ALLOCATION_POLICY_CATALOG, DEFAULT_CUSTOMER_PRIORITIES } from './customer-cts.mjs';
import { getResearchNote } from './decision-context.mjs';
import { FASHION_ROLEPLAY_SEATS, getDomainPack } from './domain-packs.mjs';
import { MODEL_CATALOG } from './forecast-models.mjs';
import { MARKDOWN_ACTIONS, sumFamilyUnits } from './game-eval.mjs';
import { commitIbpMonth, getDefaultMonthDecision, previewMonthPlan } from './ibp-cycle.mjs';
import { normalizeDecision } from './ibp-helpers.mjs';
import { NPI_CATALOG, PREPACK_CATALOG } from './portfolio-engine.mjs';
import { clamp, round } from './rng.mjs';
import { getArenaAndShock } from './monthly-plan.mjs';
import { evaluateSupplyConstraints } from './supply-network.mjs';
import { simulateCounterfactualMonth } from './turn-attribution.mjs';

const frz = Object.freeze;
export { SEAT_IDS, FOG_MODES } from './seat-rules.mjs';
const attachLookup = (arr) => { for (const x of arr) if (x?.seatId) Object.defineProperty(arr, x.seatId, { value: x, enumerable: false }); return frz(arr); };

export const ROLEPLAY_SEATS = freezeSeatMap({
  portfolio: defineSeat('portfolio', 1, 1, 'Assortment & Merchandising Lead', 'Assortment', ['tailCutPct', 'npiGate', 'prepackRatio'],
    'SKU Tail Cut · NPI Launch Gate · Pre-Pack Mode', 'Protect brand breadth, Hero capsule excitement & top-line assortment reach',
    'Does not see factory changeover losses, or extra picking costs', [
      rationale('protect_breadth', 'Protect Full Catalog', 'Keeping catalog breadth & Hero excitement to maximize retail door reach'),
      rationale('prune_noise', 'Prune 15% Long-Tail', 'Cutting low-velocity tail SKUs to reduce handling costs & factory setups'),
      rationale('phase_capsule', 'Phase Hero Drop', 'Concentrating capsule launch into top doors to ease upstream capacity')]),
  sales: defineSeat('sales', 2, 3, 'Commercial & Sales VP', 'Commercial', ['modelId', 'salesWeightPct', 'autoDebias', 'markdownAction'],
    'Forecast Model · Sales Weight % · Auto-Debias · Markdown', 'Maximize top-line revenue growth, promo capture & product availability',
    'Does not see frozen-window Late-Churn penalties, DC pallet saturation, or holding WACC', [
      rationale('chase_upside', 'Back Field Stretch', 'Backing field sales growth targets & holding full margin'),
      rationale('debias_guard', 'Debiased Consensus', 'Blending audited commercial signal onto Ensemble stat baseline'),
      rationale('clear_overhang', 'Targeted Markdown', 'Activating disciplined markdown to move seasonal overhang cleanly')]),
  operations: defineSeat('operations', 3, 4, 'Manufacturing & Supply Ops VP', 'Supply Ops', ['opsResponseId', 'pullForwardPct'],
    'Ops Capacity Response · Peak Pull-Forward %', 'Keep factory unit COGS low, avoid unbudgeted overtime & stabilize line schedules',
    'Does not see downstream Key-Account 95% OTIF chargeback cliffs or true retail promo breakouts', [
      rationale('guard_cogs', 'Guard Unit COGS', 'Capping overtime spend & rationing excess order surge'),
      rationale('flex_for_peak', 'Approve OT & 3PL', 'Funding weekend shifts & 3PL overflow to protect downstream fill'),
      rationale('smooth_early', 'Pull-Forward Smooth', 'Pulling peak volume forward to balance lines without rationing')]),
  logistics: defineSeat('logistics', 4, 4, 'Logistics & Network Director', 'Logistics', ['airChasePct', 'hubShiftPct', 'shockOptionId'],
    'Air-Chase % · Hub Shift % · Transit Shock Response', 'Balance North/Central DC hubs (<95%), absorb transit shocks & hold <82t CO₂e corridor',
    'Does not see whether incoming volume is biased Sales optimism or which customer tiers drive pocket margin', [
      rationale('bridge_transit', 'Air-Bridge Delay', 'Reacting to lane transit pressure within freight budget'),
      rationale('hold_green_cap', 'Hold 82t Green Cap', 'Clamping air freight to defend the Scope-3 carbon corridor'),
      rationale('rebalance_dcs', 'Rebalance Central DC', 'Shifting 5% hub load to Central DC with disciplined ocean pacing')]),
  customer: defineSeat('customer', 5, 5, 'Customer & Key-Account VP', 'Customer & CTS', ['customerPolicy', 'customerPriorities'],
    'Tier Allocation Policy · Custom Account Priorities', 'Protect 95% Key-Account / 90% Boutique OTIF SLAs & maximize net pocket margin',
    'Does not see upstream mill/lane bottlenecks until constrained supply arrives at DCs', [
      rationale('shield_ka_sla', 'Shield Wholesale SLAs', 'Protecting 95% Key-Account & 90% Boutique OTIF floors first'),
      rationale('maximize_pocket_lp', 'Pocket-Margin LP', 'Optimizing net pocket contribution & SLA floors via CTS LP'),
      rationale('prioritize_d2c_cash', 'Fast D2C Cash / Parity', 'Splitting allocation across accounts / accelerating fast D2C cash')]),
});

export function getRoleplaySeatsForDomain(domainId) {
  return domainId === 'fashion_house' ? FASHION_ROLEPLAY_SEATS : ROLEPLAY_SEATS;
}

export function isFogActiveForMonth(config = {}, monthIdx = 0) {
  return isRoomFogActive(config || {}, clamp(Math.trunc(Number(monthIdx) || 0), 0, 11));
}

export function getSeatAllowedKeys(seatId, domainId = 'consumer_goods') {
  const seat = ROLEPLAY_SEATS[seatId];
  if (!seat) return [];
  const extraKeys = seatId === 'portfolio'
    ? (domainId === 'fashion_house' ? ['tailExitPace', 'skuClearancePct'] : ['tailExitPace'])
    : (domainId === 'fashion_house' && seatId === 'logistics' ? ['proactiveOffloadPct'] : []);
  return [...seat.ownedKeys, ...extraKeys];
}

function sanitizeSeatPatch(seatId, rawPatch, baseDecision, arena, shock, domainId = 'consumer_goods') {
  const seat = ROLEPLAY_SEATS[seatId];
  if (!seat) return {};
  const src = rawPatch && typeof rawPatch === 'object' ? rawPatch : {}, draft = { ...baseDecision };
  const allowedKeys = getSeatAllowedKeys(seatId, domainId);
  const extraKeys = allowedKeys.slice(seat.ownedKeys.length);
  for (const k of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(src, k) && src[k] !== undefined) draft[k] = k === 'prepackRatio' && src[k] === 'flex_eaches' ? 'flexible_eaches' : src[k];
  }
  const norm = normalizeDecision(draft, arena, shock);
  const outKeys = extraKeys.length ? [...seat.ownedKeys, ...extraKeys.filter((k) => Object.prototype.hasOwnProperty.call(src, k) && src[k] !== undefined)] : seat.ownedKeys;
  return Object.fromEntries(outKeys.map((k) => [k, norm[k]]));
}

// Sharing information must not silently change the decisions of unoccupied seats.
export function pickAiSiloDecision(seatId, game) {
  const domainId = game?.domainId || 'consumer_goods', isFashion = domainId === 'fashion_house';
  const seats = getRoleplaySeatsForDomain(domainId);
  const seat = seats[seatId] || seats.sales, { m, shock, arena } = getArenaAndShock(game);
  const actor = game.human;
  const mk = (patch, rationaleId, rationaleText) => ({ seatId: seat.id, patch, rationaleId, rationaleText, isAi: true, holderName: `Computer · ${seat.shortTitle}` });
  if (seat.id === 'portfolio') return mk({ tailCutPct: 2, npiGate: 'full_launch', prepackRatio: 'flexible_eaches', ...(isFashion ? { skuClearancePct: 0 } : {}) }, 'protect_breadth', isFashion ? 'Keeping 98% of 100k style catalog & full drop to maximize brand reach' : 'Keeping 98% of catalog & full Hero drop to maximize brand reach');
  if (seat.id === 'sales') return mk({ modelId: arena.recommendedModelId, salesWeightPct: (shock?.demandMult ?? 1) > 1.1 ? 85 : 75, autoDebias: false, markdownAction: 'hold' }, 'chase_upside', isFashion ? 'Backing brand growth targets & high face margin' : 'Backing field sales growth targets & holding full margin');
  if (seat.id === 'operations') {
    const rec = arena.models.find((mod) => mod.id === arena.recommendedModelId) || arena.models[0];
    const sup = evaluateSupplyConstraints({ totalConsensusUnits: sumFamilyUnits(rec.forecastByFamily) * 1.07 * Number(shock?.demandMult ?? 1), onHandByFamily: actor.onHandByFamily, leadTimeDays: actor.leadTimeDays, shock, skipPushbackOptions: true, monthIdx: m, domainId });
    const stress = Math.max(sup.factoryUtilPct, sup.basePeakHubUtilPct) >= 96;
    return mk({ opsResponseId: stress ? 'ration_defer' : null, pullForwardPct: 0 }, 'guard_cogs', stress ? 'Capping overtime spend & rationing excess order surge' : 'Holding regular shift cap with zero unbudgeted overtime variance');
  }
  if (seat.id === 'logistics') {
    const opt0 = shock?.options?.[0]?.id ?? null, transit = Boolean(shock && ((shock.leadTimeDelta || 0) > 0 || (shock.hubCapMult ?? 1) < 0.98)) || actor.leadTimeDays >= 42;
    const basePatch = transit ? { airChasePct: 18, hubShiftPct: 5, shockOptionId: opt0 } : { airChasePct: 0, hubShiftPct: 0, shockOptionId: opt0 };
    const patch = isFashion ? { ...basePatch, proactiveOffloadPct: 0 } : basePatch;
    return mk(patch, transit ? 'bridge_transit' : 'hold_green_cap', transit ? 'Use air freight to offset a longer transit time.' : 'Stay with ocean freight to contain cost and emissions.');
  }
  return mk({ customerPolicy: m % 2 === 0 ? 'fair_share' : 'd2c_cash_first', customerPriorities: { ...DEFAULT_CUSTOMER_PRIORITIES } }, 'prioritize_d2c_cash', 'Splitting allocation across accounts / accelerating fast D2C cash');
}

const salesAudit = decision => decision.autoDebias ? ['sales_vp', 'ecom_lead', 'ka_dir'] : [];

export function mergeSeatDecisions(game, seatSubmissions = {}, { seatHolders = {} } = {}) {
  const domainId = game?.domainId || 'consumer_goods';
  const { shock, arena } = getArenaAndShock(game), base = getDefaultMonthDecision(game), merged = { ...base }, resolved = {};
  for (const seatId of SEAT_IDS) {
    const sub = seatSubmissions?.[seatId], hMeta = seatHolders?.[seatId], hName = typeof hMeta === 'string' ? hMeta : hMeta?.name;
    if (sub && typeof sub === 'object') {
      const raw = sub.patch && typeof sub.patch === 'object' && !Array.isArray(sub.patch) ? sub.patch : sub;
      const patch = sanitizeSeatPatch(seatId, raw, base, arena, shock, domainId);
      resolved[seatId] = { seatId, patch, rationaleId: String(sub.rationaleId || ''), rationaleText: String(sub.rationaleText || '').slice(0, 72), isAi: Boolean(sub.isAi ?? false), holderName: String(sub.holderName || sub.playerName || hName || 'Player'), playerId: sub.playerId || hMeta?.playerId || null };
    } else {
      const ai = pickAiSiloDecision(seatId, game);
      resolved[seatId] = { ...ai, patch: sanitizeSeatPatch(seatId, ai.patch, base, arena, shock, domainId), holderName: hName || ai.holderName, playerId: null };
    }
    Object.assign(merged, resolved[seatId].patch);
  }
  merged.auditedIds = salesAudit(merged);
  return { mergedDecision: normalizeDecision(merged, arena, shock), resolvedSeats: freezeSeatMap(resolved) };
}

const QUESTIONS = {
  portfolio: 'Which styles justify the extra picking and storage cost?',
  sales: 'Which customer orders support buying above the model forecast?',
  operations: 'Which deliveries would slip if we stayed within regular hours?',
  logistics: 'How much freight or handling cost would protect a sale?',
  customer: 'Who loses stock when we protect a priority account?',
};

const units = value => Math.round(value).toLocaleString('en-US');
const euros = value => `€${units(value)}`;

function evaluateLocalRoleKpi(seatId, preview) {
  const { projectedMetrics: pm, portfolio, constraints, fashionTelemetry } = preview;
  const [label, valueText] = {
    portfolio: ['Active products', portfolio.activeSkuCount.toLocaleString('en-US')],
    sales: ['Projected revenue', euros(pm.revenueEur)],
    operations: ['Cost of extra capacity', euros(pm.opsResponseCostEur)],
    logistics: fashionTelemetry
      ? ['Overflow handling', euros(pm.manualOverflowCostEur)]
      : ['Peak hub load', `${constraints.peakHubUtilPct}%`],
    customer: ['Service penalties', euros(pm.slaChargebackEur)],
  }[seatId];
  return { label, valueText, incentiveHint: QUESTIONS[seatId] };
}

function buildVisibleMetrics(seatId, preview, game) {
  const { decisionSummary: dec, portfolio: pf, constraints: c, projectedMetrics: pm } = preview;
  const metric = (label, value, hint = '', tone = '') => ({ label, value, hint, tone });
  if (seatId === 'portfolio') return [
    metric('Range removed', `${pf.tailCutPct}%`, `From ${units(getDomainPack(game.domainId).baseSkuCount)} products`),
    metric('Demand retained', `${round(pf.netDemandRetentionMult * 100, 1)}%`, 'After substitutions'),
    metric('Monthly saving', euros(pf.complexityCostSavedEur), 'Catalogue and setup'),
    metric('New products', NPI_CATALOG[pf.npiGate].shortLabel, PREPACK_CATALOG[pf.prepackRatio].shortLabel),
  ];
  if (seatId === 'sales') return [
    metric('Model forecast', units(preview.selectedModel.totalUnits), preview.selectedModel.name),
    metric('Sales estimate', units(preview.salesInputs.totalSalesUnits), 'Before adjustments'),
    metric('Agreed forecast', units(preview.consensus.totalConsensusUnits), dec.autoDebias ? 'Bias adjustment on' : 'No bias adjustment'),
    metric('Expected demand', units(pm.demandUnits), MARKDOWN_ACTIONS[dec.markdownAction].label),
  ];
  if (seatId === 'operations') return [
    metric('Factory load', `${round(c.factoryEffUtilPct ?? c.factoryUtilPct, 1)}%`, `${units(c.factoryLoad)} of ${units(c.effFactoryCap)} units`),
    metric('Overtime volume', units(c.overtimeUnits), 'Above regular hours'),
    metric('Units ordered', units(pm.orderedUnits), 'All transport modes'),
    metric('Early production', `${dec.pullForwardPct}%`, 'Brought forward'),
  ];
  if (seatId === 'logistics') {
    const flow = preview.fashionTelemetry?.fashionFlow;
    const lead = Math.round(game.human.leadTimeDays + (preview.shockFx?.leadTimeDelta || 0));
    return [
      flow ? metric('Automated hub load', `${flow.autoWaveUtilPct}%`, `${flow.manualSpaceUtilPct}% manual space used`)
        : metric('North / Central hub', `${round(c.northHubUtilPct, 0)}% / ${round(c.centralHubUtilPct, 0)}%`, 'Share of capacity'),
      metric('Ocean transit', `${lead} days`, `${units(c.oceanUnits)} units by sea`),
      metric('Freight emissions', `${pm.co2Tonnes.toFixed(1)} t`, `${euros(pm.carbonCostEur)} carbon cost`),
      metric('Freight cost', euros(pm.freightEur), `${units(c.totalAirUnits)} units by air`),
    ];
  }
  const totals = preview.customerAllocation.totals;
  return [
    metric('Allocation rule', ALLOCATION_POLICY_CATALOG[dec.customerPolicy].shortLabel),
    metric('Key accounts', totals.keyAccountSlaBreached ? 'Below target' : 'Target met', '95% on time and in full', totals.keyAccountSlaBreached ? 'risk' : ''),
    metric('Time to payment', `${totals.weightedDsoDays} days`, 'Weighted average'),
    metric('Contribution', euros(totals.pocketMarginTotalEur), 'After fulfilment costs'),
  ];
}

export function buildSiloVisibleSignals(seatId, game, localPatch = {}, { fogActive = true, peerDrafts = {} } = {}) {
  const domainId = game?.domainId || 'consumer_goods', seats = getRoleplaySeatsForDomain(domainId);
  const seat = seats[seatId] || seats.sales, { shock, arena } = getArenaAndShock(game);
  // During independent planning, peers cannot affect even an indirect KPI.
  // During shared planning use precisely the same merge as the month close.
  const base = getDefaultMonthDecision(game);
  // A spectator has no local submission. Never replace the actual holder's plan.
  const inputs = localPatch == null ? peerDrafts : { ...peerDrafts, [seat.id]: localPatch };
  const shared = fogActive ? null : mergeSeatDecisions(game, inputs);
  const cleanLocal = shared?.resolvedSeats[seat.id].patch
    ?? sanitizeSeatPatch(seat.id, localPatch?.patch || localPatch, base, arena, shock, domainId);
  const preview = previewMonthPlan(game, shared?.mergedDecision || { ...base, ...cleanLocal, auditedIds: salesAudit(cleanLocal) });
  const dctx = preview.decisionContext;
  const seatContext = dctx.roleContextBySeat[seat.id];
  return {
    seat, fogActive, localPatch: cleanLocal,
    localRoleKpi: evaluateLocalRoleKpi(seat.id, preview),
    visibleMetrics: buildVisibleMetrics(seat.id, preview, game),
    blindSpots: fogActive ? SEAT_IDS.filter(id => id !== seat.id).map(id => ({
      seatId: id, deptLabel: seats[id].shortTitle, question: QUESTIONS[id],
    })) : [],
    resolvedSeats: shared?.resolvedSeats ?? null,
    seatContext, researchNote: getResearchNote(seatContext.noteId),
    coverBadge: dctx.situation.coverBadge, coverStatus: dctx.situation.coverStatus,
    budgetUnits: dctx.situation.fourNumbers?.budgetUnits, markdownEvaluations: dctx.markdownEvaluations,
    airHint: dctx.cards?.air_mode?.liveContext, portfolio: preview.portfolio,
    baselineOpsPosture: dctx.baselineOpsPosture, pushbackOptions: preview.constraints.pushbackOptions,
    fullPreview: fogActive ? null : preview, shock: preview.shock, arena: preview.arena,
  };
}

const OPS_CALL_LABELS = frz({
  overtime_3pl: 'Overtime & 3PL', rebalance_smooth: 'Rebalance & Pull-Fwd',
  air_nearshore: 'Air & Nearshore', ration_defer: 'Ration & Defer',
});

export function summarizeSeatCall(seatId, p, shock, domainId = 'consumer_goods') {
  const isFashion = domainId === 'fashion_house';
  if (seatId === 'portfolio') {
    const clr = isFashion && p.skuClearancePct !== undefined ? ` · ${p.skuClearancePct}% Clear` : '';
    return `${p.tailCutPct}% SKU cut${clr} · ${NPI_CATALOG[p.npiGate]?.shortLabel} · ${PREPACK_CATALOG[p.prepackRatio]?.shortLabel}`;
  }
  if (seatId === 'sales') {
    const mdl = MODEL_CATALOG[p.modelId]?.shortName || MODEL_CATALOG[p.modelId]?.name || p.modelId;
    return `${mdl} · ${p.salesWeightPct}% Sales wt · ${p.autoDebias ? 'Auto-Debias' : 'Raw Sales'} · ${MARKDOWN_ACTIONS[p.markdownAction]?.label}`;
  }
  if (seatId === 'operations') {
    return `${p.opsResponseId ? (OPS_CALL_LABELS[p.opsResponseId] || p.opsResponseId) : 'Hold Schedule'} · ${p.pullForwardPct}% Pull-Fwd`;
  }
  if (seatId === 'logistics') {
    const sLbl = shock?.options?.find((o) => o.id === p.shockOptionId)?.label;
    const off = isFashion && p.proactiveOffloadPct !== undefined ? ` · ${p.proactiveOffloadPct}% Pre-Offload` : '';
    return `${p.airChasePct}% Air · ${p.hubShiftPct >= 0 ? '+' : ''}${p.hubShiftPct}% Hub Shift${off}${sLbl ? ` · ${sLbl}` : ''}`;
  }
  return ALLOCATION_POLICY_CATALOG[p.customerPolicy]?.shortLabel || p.customerPolicy;
}

export function resolveRoleplayMonth(game, seatSubmissions = {}, { fogActive = true, seatHolders = {} } = {}) {
  if (game.finished || game.monthIndex >= 12) return { game, monthResult: null, roleplayReport: null };
  const domainId = game?.domainId || 'consumer_goods', pack = getDomainPack(domainId), seats = getRoleplaySeatsForDomain(domainId);
  const { m, shock, arena } = getArenaAndShock(game);
  const { mergedDecision, resolvedSeats } = mergeSeatDecisions(game, seatSubmissions, { seatHolders });
  const fullPreview = previewMonthPlan(game, mergedDecision);
  const { game: committedGame, monthResult } = commitIbpMonth(game, mergedDecision);
  const pe = monthResult.player;
  const defaults = getDefaultMonthDecision(game);
  const seatReports = attachLookup(SEAT_IDS.map((seatId) => {
    const seat = seats[seatId], sub = resolvedSeats[seatId];
    const keys = getSeatAllowedKeys(seatId, domainId);
    if (seatId === 'sales') keys.push('auditedIds');
    const baseline = Object.fromEntries(keys.map(k => [k, defaults[k]]));
    const alternative = simulateCounterfactualMonth(game, m, game.human, arena, shock, { ...mergedDecision, ...baseline });
    const kpi = evaluateLocalRoleKpi(seatId, fullPreview);
    return frz({
      seatId, seatNum: seat.seatNum, stageNum: seat.stageNum, title: seat.title, shortTitle: seat.shortTitle,
      holderName: sub.holderName, playerId: sub.playerId || null, isAi: sub.isAi, patch: sub.patch,
      callSummary: summarizeSeatCall(seatId, sub.patch, shock, domainId), rationaleId: sub.rationaleId, rationaleText: sub.rationaleText,
      localRoleKpi: kpi, baseline: summarizeSeatCall(seatId, baseline, shock, domainId),
      alternativeEbtEur: alternative.ebtEur, enterpriseRippleEur: pe.ebtEur - alternative.ebtEur,
    });
  }));

  const mNames = game.monthNames || MONTH_NAMES;
  const entry = frz({
    domainId, baseSkuCount: pack.baseSkuCount,
    monthIdx: m, monthLabel: mNames[m], fogActive: Boolean(fogActive), seatReports,
    companyEbtEur: pe.ebtEur, botEbtEur: monthResult.bot.ebtEur, ebtDeltaVsBotEur: monthResult.ebtDeltaVsBotEur,
    serviceLevelPct: pe.serviceLevelPct, slaChargebackEur: pe.slaChargebackEur, churnTaxEur: pe.churnTaxEur,
    co2Tonnes: pe.co2Tonnes, peakHubUtilPct: pe.peakHubUtilPct,
  });
  const roleplayLog = [...(game.roleplayLog || []), entry], enrichedResult = { ...monthResult, roleplayReport: entry };
  const nextGame = { ...committedGame, roleplayLog, monthResults: [...committedGame.monthResults.slice(0, -1), enrichedResult] };
  if (nextGame.finished) nextGame.roleplaySummary = summarizeRoleplayYear(nextGame);
  return { game: nextGame, monthResult: enrichedResult, roleplayReport: entry };
}

export function summarizeRoleplayYear(game) {
  const domainId = game?.domainId || 'consumer_goods';
  const seats = getRoleplaySeatsForDomain(domainId);
  const log = Array.isArray(game?.roleplayLog) ? game.roleplayLog : [];
  const siloedMonths = log.filter((e) => e.fogActive), integratedMonths = log.filter((e) => !e.fogActive);
  const seatSummaries = attachLookup(SEAT_IDS.map((seatId) => {
    const seat = seats[seatId], reps = log.map((e) => e.seatReports.find((r) => r.seatId === seatId)).filter(Boolean);
    return frz({
      seatId, seatNum: seat.seatNum, stageNum: seat.stageNum, title: seat.title, shortTitle: seat.shortTitle,
      holderName: reps.at(-1)?.holderName || `AI ${seat.shortTitle}`,
      question: QUESTIONS[seatId],
      higherProfitMonths: reps.filter(r => r.enterpriseRippleEur > 0).length,
      lowerProfitMonths: reps.filter(r => r.enterpriseRippleEur < 0).length,
    });
  }));
  const hasBothActs = siloedMonths.length > 0 && integratedMonths.length > 0;
  return {
    totalMonths: log.length, hasBothActs, siloedMonths, integratedMonths,
    companyEbtEur: log.reduce((sum, month) => sum + month.companyEbtEur, 0),
    seatSummaries,
  };
}
