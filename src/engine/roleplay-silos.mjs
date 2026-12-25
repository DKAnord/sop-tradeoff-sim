/**
 * ChainCraft — Asymmetric 5-Seat Functional Role-Play IBP Engine
 * Models departmental incentives, Silo Information Fog vs. Integrated Control Tower
 * visibility, counterfactual Enterprise EBT ripples, and cross-silo collisions.
 */
import { FAMILY_IDS, MONTH_NAMES, SEASONALITY_WEIGHTS } from './catalog.mjs';
import { ALLOCATION_POLICY_CATALOG, DEFAULT_CUSTOMER_PRIORITIES } from './customer-cts.mjs';
import { getResearchNote } from './decision-context.mjs';
import { FASHION_ROLEPLAY_SEATS, getDomainCoverPolicy, getDomainPack } from './domain-packs.mjs';
import { MODEL_CATALOG, runForecastArena } from './forecast-models.mjs';
import { MARKDOWN_ACTIONS, sumFamilyUnits, summarizeIbpActor } from './game-eval.mjs';
import { commitIbpMonth, getDefaultMonthDecision, previewMonthPlan } from './ibp-cycle.mjs';
import { normalizeDecision } from './ibp-helpers.mjs';
import { NPI_CATALOG, PREPACK_CATALOG, SKU_REINTRO_MAX_PCT_PER_MO } from './portfolio-engine.mjs';
import { clamp, round } from './rng.mjs';
import { getShockForMonth } from './shocks.mjs';
import { evaluateSupplyConstraints } from './supply-network.mjs';
import { simulateCounterfactualMonth } from './turn-attribution.mjs';

const frz = Object.freeze;
export const SEAT_IDS = frz(['portfolio', 'sales', 'operations', 'logistics', 'customer']);
export const FOG_MODES = frz(['workshop_arc', 'siloed', 'integrated']);
export const FOG_MODE_CATALOG = frz({
  workshop_arc: frz({ id: 'workshop_arc', label: 'Workshop Arc (Siloed M1–6 → Control Tower M7–12)', shortLabel: 'Workshop Arc' }),
  siloed: frz({ id: 'siloed', label: 'Classic Siloed Fog (All 12 Months)', shortLabel: 'Siloed Fog' }),
  integrated: frz({ id: 'integrated', label: 'Full Control Tower (All 12 Months)', shortLabel: 'Control Tower' }),
});

const mkRat = (id, label, text) => frz({ id, label, text });
const mkSeat = (id, seatNum, stageNum, title, shortTitle, ownedKeys, leversSummary, mandate, blindSpotSummary, rationales) =>
  frz({ id, seatNum, stageNum, title, shortTitle, ownedKeys: frz(ownedKeys), leversSummary, mandate, blindSpotSummary, rationales: frz(rationales) });
const attachIter = (obj) => (Object.defineProperty(obj, Symbol.iterator, { value: function* it() { for (const k of SEAT_IDS) yield obj[k]; }, enumerable: false }), frz(obj));
const attachLookup = (arr) => { for (const x of arr) if (x?.seatId) Object.defineProperty(arr, x.seatId, { value: x, enumerable: false }); return frz(arr); };

export const ROLEPLAY_SEATS = attachIter({
  portfolio: mkSeat('portfolio', 1, 1, 'Assortment & Merchandising Lead', 'Assortment', ['tailCutPct', 'npiGate', 'prepackRatio'],
    'SKU Tail Cut · NPI Launch Gate · Pre-Pack Mode', 'Protect brand breadth, Hero capsule excitement & top-line assortment reach',
    'Does not see factory changeover losses, forecast WAPE noise, or DC pick-pack overtime', [
      mkRat('protect_breadth', 'Protect Full Catalog', 'Keeping catalog breadth & Hero excitement to maximize retail door reach'),
      mkRat('prune_noise', 'Prune 15% Long-Tail', 'Cutting low-velocity tail SKUs to strip WAPE noise & factory setups'),
      mkRat('phase_capsule', 'Phase Hero Drop', 'Concentrating capsule launch into top doors to ease upstream capacity')]),
  sales: mkSeat('sales', 2, 3, 'Commercial & Sales VP', 'Commercial', ['modelId', 'salesWeightPct', 'autoDebias', 'markdownAction'],
    'Forecast Model · Sales Weight % · Auto-Debias · Markdown', 'Maximize top-line revenue growth, promo capture & product availability',
    'Does not see frozen-window Late-Churn penalties, DC pallet saturation, or holding WACC', [
      mkRat('chase_upside', 'Back Field Stretch', 'Backing field sales growth targets & holding full margin'),
      mkRat('debias_guard', 'Debiased Consensus', 'Blending audited commercial signal onto Ensemble stat baseline'),
      mkRat('clear_overhang', 'Targeted Markdown', 'Activating disciplined markdown to move seasonal overhang cleanly')]),
  operations: mkSeat('operations', 3, 4, 'Manufacturing & Supply Ops VP', 'Supply Ops', ['opsResponseId', 'pullForwardPct'],
    'Ops Capacity Response · Peak Pull-Forward %', 'Keep factory unit COGS low, avoid unbudgeted overtime & stabilize line schedules',
    'Does not see downstream Key-Account 95% OTIF chargeback cliffs or true retail promo breakouts', [
      mkRat('guard_cogs', 'Guard Unit COGS', 'Capping overtime spend & rationing excess order surge'),
      mkRat('flex_for_peak', 'Approve OT & 3PL', 'Funding weekend shifts & 3PL overflow to protect downstream fill'),
      mkRat('smooth_early', 'Pull-Forward Smooth', 'Pulling peak volume forward to balance lines without rationing')]),
  logistics: mkSeat('logistics', 4, 4, 'Logistics & Network Director', 'Logistics', ['airChasePct', 'hubShiftPct', 'shockOptionId'],
    'Air-Chase % · Hub Shift % · Transit Shock Response', 'Balance North/Central DC hubs (<95%), absorb transit shocks & hold <82t CO₂e corridor',
    'Does not see whether incoming volume is biased Sales optimism or which customer tiers drive pocket margin', [
      mkRat('bridge_transit', 'Air-Bridge Delay', 'Reacting to lane transit pressure within freight budget'),
      mkRat('hold_green_cap', 'Hold 82t Green Cap', 'Clamping air freight to defend the Scope-3 carbon corridor'),
      mkRat('rebalance_dcs', 'Rebalance Central DC', 'Shifting 5% hub load to Central DC with disciplined ocean pacing')]),
  customer: mkSeat('customer', 5, 5, 'Customer & Key-Account VP', 'Customer & CTS', ['customerPolicy', 'customerPriorities'],
    'Tier Allocation Policy · Custom Account Priorities', 'Protect 95% Key-Account / 90% Boutique OTIF SLAs & maximize net pocket margin',
    'Does not see upstream mill/lane bottlenecks until constrained supply arrives at DCs', [
      mkRat('shield_ka_sla', 'Shield Wholesale SLAs', 'Protecting 95% Key-Account & 90% Boutique OTIF floors first'),
      mkRat('maximize_pocket_lp', 'Pocket-Margin LP', 'Optimizing net pocket contribution & SLA floors via CTS LP'),
      mkRat('prioritize_d2c_cash', 'Fast D2C Cash / Parity', 'Splitting allocation across accounts / accelerating fast D2C cash')]),
});

export function getRoleplaySeatsForDomain(domainId) {
  return domainId === 'fashion_house' ? FASHION_ROLEPLAY_SEATS : ROLEPLAY_SEATS;
}

export function isFogActiveForMonth(config = {}, monthIdx = 0) {
  const cfg = config && typeof config === 'object' ? config : {};
  if (cfg.fogOverride === 'fog') return true;
  if (cfg.fogOverride === 'clear') return false;
  if (cfg.fogMode === 'siloed') return true;
  if (cfg.fogMode === 'integrated') return false;
  return clamp(Math.trunc(Number(monthIdx) || 0), 0, 11) < 6;
}

function resolveArenaShock(game) {
  const m = clamp(Math.trunc(Number(game?.monthIndex ?? 0)), 0, 11), shock = getShockForMonth(game.scenario, m);
  const arena = game.currentArena || runForecastArena({
    historyByFamily: game.historyByFamily, promoSignals: game.promoSignals, macroSignals: game.macroSignals,
    monthIdx: m, volatilityPct: game.scenario.effectiveVolatility ?? game.scenario.baseVolatility, seed: game.seed,
    domainId: game.domainId || 'consumer_goods',
  });
  return { m, shock, arena };
}

function pickIntegratedShockOption(shock) {
  if (!shock?.options?.length) return null;
  const sc = (o) => (o.effects?.cashDeltaEur || 0) - (o.effects?.leadTimeDelta || 0) * 18_000 + (o.effects?.instantAirUnits || 0) * 2.5 + ((o.effects?.hubCapMult ?? 1) - 1) * 200_000;
  return [...shock.options].sort((a, b) => sc(b) - sc(a))[0].id;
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

export function pickAiSiloDecision(seatId, game, { fogActive = true } = {}) {
  const domainId = game?.domainId || 'consumer_goods', isFashion = domainId === 'fashion_house';
  const seats = getRoleplaySeatsForDomain(domainId);
  const seat = seats[seatId] || seats.sales, { m, shock, arena } = resolveArenaShock(game);
  const actor = game.human, onHand = sumFamilyUnits(actor.onHandByFamily);
  const mk = (patch, rationaleId, rationaleText) => ({ seatId: seat.id, patch, rationaleId, rationaleText, isAi: true, holderName: `AI ${seat.shortTitle}` });
  if (fogActive) {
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
      const hiCarb = (shock?.carbonPriceEur ?? actor.carbonPriceEur) >= 115;
      const basePatch = transit ? { airChasePct: 18, hubShiftPct: 5, shockOptionId: opt0 } : hiCarb ? { airChasePct: 0, hubShiftPct: 0, shockOptionId: opt0 } : { airChasePct: 4, hubShiftPct: 2, shockOptionId: opt0 };
      const patch = isFashion ? { ...basePatch, proactiveOffloadPct: 0 } : basePatch;
      return mk(patch, hiCarb && !transit ? 'hold_green_cap' : 'bridge_transit', 'Reacting to lane transit pressure within freight budget');
    }
    return mk({ customerPolicy: m % 2 === 0 ? 'fair_share' : 'd2c_cash_first', customerPriorities: { ...DEFAULT_CUSTOMER_PRIORITIES } }, 'prioritize_d2c_cash', 'Splitting allocation across accounts / accelerating fast D2C cash');
  }
  if (seat.id === 'portfolio') {
    const baseCut = isFashion ? 24 : 15;
    const cut = Math.max(baseCut, Math.max(0, (actor.plannedTailCutPct ?? actor.committedTailCutPct ?? 0) - SKU_REINTRO_MAX_PCT_PER_MO));
    const nm = actor.nonMoverUnits || 0;
    const clrPct = isFashion ? (nm > 12_000 || ((m === 4 || m === 5 || m === 10 || m === 11) && nm > 5_000) ? 30 : nm > 5_500 ? 15 : 0) : undefined;
    return mk({ tailCutPct: cut, tailExitPace: 'phased_2m', npiGate: shock ? 'phased_focus' : 'full_launch', prepackRatio: 'balanced_packs', ...(isFashion ? { skuClearancePct: clrPct } : {}) }, shock ? 'phase_capsule' : 'prune_noise', shock ? `Pruning ${cut}% tail SKUs (2-mo exit) & phasing Hero drop to ease network constraint` : `Pruning ${cut}% long-tail SKUs (2-mo exit) to reduce WAPE noise & setup losses`);
  }
  if (seat.id === 'sales') {
    const mdThresh = getDomainCoverPolicy(domainId).botMarkdownOnHandUnits;
    const clear = isFashion ? (m === 5 || m === 11) && onHand > mdThresh : m === 11 && onHand > mdThresh;
    return mk({ modelId: 'ensemble', salesWeightPct: 38, autoDebias: true, markdownAction: clear ? 'targeted' : 'hold' }, clear ? 'clear_overhang' : 'debias_guard', clear ? 'Targeted seasonal clearance + Auto-Debias to clear stock cleanly' : 'Blending 38% debiased commercial signal onto Ensemble stat baseline');
  }
  if (seat.id === 'operations') {
    const viral = Boolean(shock && (String(shock.id || '').includes('viral') || String(shock.id || '').includes('wave') || (shock.demandMult ?? 1) >= 1.2));
    return mk({ opsResponseId: viral ? 'overtime_3pl' : 'rebalance_smooth', pullForwardPct: 14 }, viral ? 'flex_for_peak' : 'smooth_early', isFashion ? (viral ? 'Unlocking flex shifts & 14% pull-forward to absorb peak wholesale wave' : 'Pulling 14% NOOS/Core replenishment forward to keep Automated Hub smooth') : (viral ? 'Unlocking overtime & 3PL flex + 14% pull-forward for breakout demand' : 'Pulling 14% peak load forward & rebalancing lines to protect SLAs'));
  }
  if (seat.id === 'logistics') {
    const shockOptionId = pickIntegratedShockOption(shock), sFx = shock?.options?.find((o) => o.id === shockOptionId)?.effects || {};
    const effCarb = sFx.carbonPriceSet ?? shock?.carbonPriceEur ?? actor.carbonPriceEur, effLead = actor.leadTimeDays + (sFx.leadTimeDelta ?? shock?.leadTimeDelta ?? 0);
    const rec = arena.models.find((mod) => mod.id === 'ensemble') || arena.models[0];
    const demEst = sumFamilyUnits(rec.forecastByFamily) * Number(sFx.demandMult ?? shock?.demandMult ?? 1);
    const arrivals = FAMILY_IDS.reduce((s, f) => s + (Number(actor.pipelineByFamily?.[f]?.[m]) || 0), 0);
    const sellableOh = isFashion ? Math.max(0, onHand - (actor.nonMoverUnits || 0) * 0.88) : onHand;
    const minAvailMult = isFashion ? (getDomainCoverPolicy('fashion_house').airGuardAvailWos / 4.33) : 1.08;
    const healthyCover = (sellableOh + arrivals) >= demEst * minAvailMult && Number(sFx.demandMult ?? shock?.demandMult ?? 1) <= 1.05;
    const airPct = effCarb >= 115 ? (effLead >= 46 ? 2 : 0) : effLead >= 46 ? 8 : (healthyCover ? 0 : 4);
    const offPct = isFashion ? (m <= 3 ? 25 : 0) : undefined;
    return mk({ airChasePct: airPct, hubShiftPct: 5, shockOptionId, ...(isFashion ? { proactiveOffloadPct: offPct } : {}) }, 'rebalance_dcs', isFashion ? `Pre-offloading ${offPct}% AW wholesale wave + balanced 5% hub split & Scope 3 air guard` : 'Shifting 5% load to Central DC with ocean-first base load & surge air guard');
  }
  return mk({ customerPolicy: 'pocket_margin_lp', customerPriorities: { ...DEFAULT_CUSTOMER_PRIORITIES } }, 'maximize_pocket_lp', 'Protecting 95% Key-Account & 90% Boutique OTIF floors via Pocket-Margin LP');
}

export function mergeSeatDecisions(game, seatSubmissions = {}, { fogActive = true, seatHolders = {} } = {}) {
  const domainId = game?.domainId || 'consumer_goods', seats = getRoleplaySeatsForDomain(domainId);
  const { shock, arena } = resolveArenaShock(game), base = getDefaultMonthDecision(game), merged = { ...base }, resolved = {};
  for (const seatId of SEAT_IDS) {
    const seat = seats[seatId], sub = seatSubmissions?.[seatId], hMeta = seatHolders?.[seatId], hName = typeof hMeta === 'string' ? hMeta : hMeta?.name;
    if (sub && typeof sub === 'object') {
      const raw = sub.patch && typeof sub.patch === 'object' && !Array.isArray(sub.patch) ? sub.patch : sub;
      const patch = sanitizeSeatPatch(seatId, raw, base, arena, shock, domainId), preset = seat.rationales.find((r) => r.id === sub.rationaleId) || seat.rationales[0];
      resolved[seatId] = { seatId, patch, rationaleId: String(sub.rationaleId || preset.id), rationaleText: String(sub.rationaleText || preset.text).slice(0, 110), isAi: Boolean(sub.isAi ?? false), holderName: String(sub.holderName || sub.playerName || hName || 'Player'), playerId: sub.playerId || hMeta?.playerId || null };
    } else {
      const ai = pickAiSiloDecision(seatId, game, { fogActive });
      resolved[seatId] = { ...ai, patch: sanitizeSeatPatch(seatId, ai.patch, base, arena, shock, domainId), holderName: hName || ai.holderName, playerId: null };
    }
    Object.assign(merged, resolved[seatId].patch);
  }
  merged.auditedIds = merged.autoDebias ? ['sales_vp', 'ecom_lead', 'ka_dir'] : [];
  return { mergedDecision: normalizeDecision(merged, arena, shock), resolvedSeats: attachIter(resolved) };
}

function evaluateLocalRoleKpi(seatId, dec, preview, game) {
  const domainId = game?.domainId || 'consumer_goods', isFashion = domainId === 'fashion_house';
  const baseSkuLabel = getDomainPack(domainId).baseSkuCount.toLocaleString('en-US');
  const pf = preview.portfolio, c = preview.constraints, pm = preview.projectedMetrics;
  const kpi = (score, label, valueText, incentiveHint) => ({ score: Math.round(clamp(score, 35, 99)), label, valueText, incentiveHint });
  if (seatId === 'portfolio') {
    const adj = (dec.npiGate === 'full_launch' ? 3 : dec.npiGate === 'phased_focus' ? -1 : -13) + (dec.prepackRatio === 'flexible_eaches' ? 2 : dec.prepackRatio === 'strict_prepack' ? -5 : 0);
    return kpi(90 - dec.tailCutPct * (isFashion ? 0.65 : 0.85) + adj, isFashion ? 'Style Breadth & Showroom Reach' : 'Assortment Reach & Brand Breadth', `${pf.activeSkuCount.toLocaleString('en-US')} SKUs · ${round(pf.netDemandRetentionMult * 100, 1)}% reach`, isFashion ? `Merchandising KPI rewards full ${baseSkuLabel}-SKU breadth (ignores non-mover rent & wave-speed spills).` : `Merchandising KPI rewards full ${baseSkuLabel}-SKU breadth & Hero buzz (ignores mill setups & DC pick labor).`);
  }
  if (seatId === 'sales') {
    const w = dec.salesWeightPct, md = dec.markdownAction === 'hold' ? 2 : dec.markdownAction === 'targeted' ? -4 : -10;
    return kpi(62 + Math.min(w, 85) * 0.36 - Math.max(0, w - 88) * 0.45 + (dec.autoDebias ? -3 : 2) + md, isFashion ? 'Face Margin & Brand Ambition' : 'Top-Line Growth & Promo Ambition', `${Math.round(preview.consensus.totalConsensusUnits).toLocaleString('en-US')} u (${w}% wt)`, isFashion ? 'Brand KPI chases ~62% face margin & full price (blind to 6× reactive overflow & non-mover rent).' : 'Commercial KPI rewards stretch volume & full-price ASP (ignores frozen churn & inventory WACC).');
  }
  if (seatId === 'operations') {
    const cost = Math.max(0, c.opsResponseCostEur || 0);
    const sc = dec.opsResponseId === 'ration_defer' ? 88 : dec.opsResponseId === null ? clamp(90 - dec.pullForwardPct * 0.25 - (c.overtimeUnits + c.overflowUnits) / 1100, 52, 95) : dec.opsResponseId === 'rebalance_smooth' ? clamp(79 - cost / 22_000, 68, 84) : clamp(73 - cost / 25_000, 58, 78);
    return kpi(sc, isFashion ? 'Flow Budget & Shift Stability' : 'Factory Unit Cost & Schedule Stability', `${round(c.factoryEffUtilPct ?? c.factoryUtilPct, 0)}% mill · €${Math.round(cost / 1000)}k flex OpEx`, 'Ops KPI penalizes weekend overtime & 3PL variance (ignores downstream stockouts & SLA cliffs).');
  }
  if (seatId === 'logistics') {
    const lead = game.human.leadTimeDays + (preview.shockFx?.leadTimeDelta ?? preview.shock?.leadTimeDelta ?? 0), carb = preview.shockFx?.carbonPriceSet ?? preview.shock?.carbonPriceEur ?? game.human.carbonPriceEur;
    const raw = lead >= 42 || (preview.shock?.leadTimeDelta || 0) > 0 ? 74 + (dec.airChasePct >= 10 ? 9 : -4) + ((preview.shockFx?.cashDeltaEur || 0) === 0 ? 5 : -2) - Math.max(0, dec.airChasePct - 22) * 0.9 : carb >= 115 ? 89 - dec.airChasePct * 1.4 : 83 + (pm.co2Tonnes <= 82 ? 5 : -9) - Math.max(0, dec.airChasePct - 4) * 0.7;
    return kpi(clamp(raw, 40, 96), isFashion ? 'Wave Speed & Scope 3 Corridor' : 'Transit Speed & Freight Corridor', `${round(c.peakHubUtilPct, 0)}% peak hub · ${pm.co2Tonnes.toFixed(1)}t CO₂e`, 'Logistics KPI tracks lane speed, charter budget & 82t CO₂e cap (blind to brand bias & tier CTS).');
  }
  const polScores = { d2c_cash_first: 89, fair_share: 86, sla_shield: 85, pocket_margin_lp: 84, custom: 82 };
  return kpi(polScores[dec.customerPolicy] ?? 84, isFashion ? 'Channel Parity & Cash Velocity' : 'Account Parity & Cash Velocity', `${ALLOCATION_POLICY_CATALOG[dec.customerPolicy]?.shortLabel || dec.customerPolicy} · ${preview.customerAllocation.totals.weightedDsoDays}d DSO`, 'Account team favors equal fill parity or fast 3d D2C cash when upstream shortages are hidden.');
}

function buildVisibleMetrics(seatId, dec, preview, game) {
  const domainId = game?.domainId || 'consumer_goods', isFashion = domainId === 'fashion_house';
  const baseSkuLabel = getDomainPack(domainId).baseSkuCount.toLocaleString('en-US');
  const pf = preview.portfolio, c = preview.constraints, pm = preview.projectedMetrics, tot = preview.customerAllocation.totals, lead = Math.round(game.human.leadTimeDays + (preview.shockFx?.leadTimeDelta || 0));
  const hubPairLabel = isFashion ? 'Auto / Manual Hub' : 'North / Central DC';
  const m = (label, value, tone, hint) => ({ label, value, tone, hint });
  const bySeat = {
    portfolio: [m('Active Catalog', `${pf.activeSkuCount.toLocaleString('en-US')} / ${baseSkuLabel}`, pf.tailCutPct <= (isFashion ? 30 : 20) ? 'good' : 'warn', `${pf.tailCutPct}% long-tail pruned`), m('Demand Reach', `${round(pf.netDemandRetentionMult * 100, 1)}%`, pf.netDemandRetentionMult >= 0.97 ? 'good' : 'warn', 'Net of halo substitution'), m('Complexity Saved', `€${Math.round(pf.complexityCostSavedEur / 1000)}k/mo`, pf.complexityCostSavedEur >= 15_000 ? 'good' : 'neutral', 'Catalog & setup OpEx saved'), m('NPI & Pack Mode', NPI_CATALOG[pf.npiGate].shortLabel, pf.npiGate === 'defer_hold' ? 'warn' : 'good', PREPACK_CATALOG[pf.prepackRatio].shortLabel)],
    sales: [m('Stat Baseline', `${Math.round(preview.selectedModel.totalUnits).toLocaleString('en-US')} u`, 'neutral', preview.selectedModel.name), m('Commercial Ask', `${Math.round(preview.salesInputs.totalSalesUnits).toLocaleString('en-US')} u`, preview.salesInputs.aggregateDeltaPct > 10 ? 'warn' : 'neutral', `${preview.salesInputs.aggregateDeltaPct >= 0 ? '+' : ''}${preview.salesInputs.aggregateDeltaPct}% vs Stat`), m('Consensus Target', `${Math.round(preview.consensus.totalConsensusUnits).toLocaleString('en-US')} u`, dec.autoDebias ? 'good' : 'warn', dec.autoDebias ? 'Auto-Debias ON' : 'Unfiltered bias'), m('Commercial Trust', `${round(preview.consensus.nextTrust, 0)} / 100`, preview.consensus.nextTrust >= 68 ? 'good' : 'warn', MARKDOWN_ACTIONS[dec.markdownAction].label)],
    operations: [m('Tier-1 Mill Load', `${round(c.factoryEffUtilPct ?? c.factoryUtilPct, 1)}%`, c.factoryCapShortfall > 0 ? 'risk' : c.factoryUtilPct >= 95 ? 'warn' : 'good', `${Math.round(c.factoryLoad / 1000)}k / ${Math.round(c.effFactoryCap / 1000)}k u`), m('Overtime Units', `${c.overtimeUnits.toLocaleString('en-US')} u`, c.overtimeUnits > 4_000 ? 'warn' : 'good', 'Above 58k regular shift cap'), m('Flex OpEx Spend', `€${Math.round(Math.max(0, c.opsResponseCostEur) / 1000)}k`, c.opsResponseCostEur > 25_000 ? 'warn' : 'good', 'Overtime, 3PL & transfer variance'), m('Pull-Forward', `${dec.pullForwardPct}%`, dec.pullForwardPct >= 10 ? 'good' : 'neutral', 'Pre-built ahead of peak')],
    logistics: [m(hubPairLabel, `${round(c.northHubUtilPct, 0)}% / ${round(c.centralHubUtilPct, 0)}%`, c.peakHubUtilPct >= 100 ? 'risk' : c.peakHubUtilPct >= 92 ? 'warn' : 'good', 'Regional hub utilization'), m('Ocean Transit', `${lead} days`, lead >= 44 ? 'warn' : 'good', `${Math.round(c.oceanUnits / 1000)}k ocean · ${Math.round(c.totalAirUnits / 1000)}k air`), m('Freight CO₂e', `${pm.co2Tonnes.toFixed(1)} / 82 t`, pm.co2Tonnes > 82 ? 'risk' : pm.co2Tonnes > 70 ? 'warn' : 'good', `€${Math.round(pm.carbonCostEur / 1000)}k ETS carbon cost`), m('Lane Freight Spend', `€${Math.round(pm.freightEur / 1000)}k`, dec.airChasePct >= 16 ? 'warn' : 'good', `${dec.airChasePct}% air · ${dec.hubShiftPct >= 0 ? '+' : ''}${dec.hubShiftPct}% shift`)],
    customer: [m('Allocation Rule', ALLOCATION_POLICY_CATALOG[dec.customerPolicy]?.shortLabel || 'Fair Share', dec.customerPolicy === 'pocket_margin_lp' ? 'good' : 'neutral', 'Stage 5 tier priority'), m('Key-Account Floor', '95% OTIF SLA', tot.keyAccountSlaBreached ? 'risk' : 'good', '€11.50/u short-ship chargeback'), m('Receivables DSO', `${tot.weightedDsoDays} days`, tot.weightedDsoDays <= 28 ? 'good' : 'neutral', '3d D2C vs 45d Key Accounts'), m('Gross-to-Pocket', `€${Math.round(tot.pocketMarginTotalEur / 1000)}k`, 'good', 'Net of pick, returns, freight & DSO')],
  };
  return bySeat[seatId] || bySeat.customer;
}

function buildBlindSpots(activeSeatId, game, shock) {
  const domainId = game?.domainId || 'consumer_goods', isFashion = domainId === 'fashion_house';
  const pack = getDomainPack(domainId), baseSkuLabel = pack.baseSkuCount.toLocaleString('en-US');
  const weights = game?.seasonalityWeights || pack.seasonalityWeights || SEASONALITY_WEIGHTS;
  const hi = weights[game.monthIndex] >= 1.04 || Boolean(shock);
  const cat = {
    portfolio: { deptLabel: isFashion ? 'Assortment & Brand Tail' : 'Assortment & Merchandising', lockedMetricLabel: 'Exact SKU Tail Cut & Pack Labor Load: Hidden', rumorText: `Hallway rumor: ${isFashion ? 'Brand leads want' : 'Merchandising wants'} full ${baseSkuLabel}-SKU breadth and flexible eaches to maximize retail buzz.` },
    sales: { deptLabel: isFashion ? 'Brand Margin & Demand' : 'Commercial & Sales', lockedMetricLabel: 'Exact Consensus Forecast & Bias: Hidden', rumorText: (shock?.demandMult ?? 1) > 1.1 ? 'Hallway rumor: Brand leads are chasing the demand spike with unfiltered stretch targets.' : 'Hallway rumor: Commercial leads are pushing aggressive volume targets to beat revenue quota.' },
    operations: { deptLabel: isFashion ? 'Supply & Flow Planning' : 'Manufacturing & Supply Ops', lockedMetricLabel: 'Exact Overtime vs. Order Rationing: Hidden', rumorText: hi ? 'Hallway rumor: Flow controllers are resisting weekend overtime and considering order rationing.' : 'Hallway rumor: Supply Ops is defending strict unit-COGS variance on regular shifts.' },
    logistics: { deptLabel: isFashion ? 'Network & Hub Logistics' : 'Logistics & Network', lockedMetricLabel: 'Exact Hub Saturation & Air/CO₂e Load: Hidden', rumorText: (shock?.leadTimeDelta || 0) > 0 || game.human.leadTimeDays >= 42 ? 'Hallway rumor: Freight desk is debating express air bridges against extended ocean transit.' : `Hallway rumor: Network Logistics is watching ${isFashion ? 'Automated Hub wave' : 'North Hub dock'} congestion and the 82t CO₂e cap.` },
    customer: { deptLabel: isFashion ? 'IBP Finance & Clearance' : 'Customer & Key-Account CTS', lockedMetricLabel: 'Exact Tier Allocation & SLA Penalty Exposure: Hidden', rumorText: 'Hallway rumor: Account leads are torn between fast 3-day D2C cash and pro-rata wholesale parity.' },
  };
  return SEAT_IDS.filter((id) => id !== activeSeatId).map((id) => ({ seatId: id, ...cat[id] }));
}

export function buildSiloVisibleSignals(seatId, game, localPatch = {}, { fogActive = true, peerDrafts = {} } = {}) {
  const domainId = game?.domainId || 'consumer_goods', seats = getRoleplaySeatsForDomain(domainId);
  const seat = seats[seatId] || seats.sales, { shock, arena } = resolveArenaShock(game);
  const base = getDefaultMonthDecision(game), previewDec = { ...base };
  if (!fogActive && peerDrafts && typeof peerDrafts === 'object') {
    for (const id of SEAT_IDS) if (id !== seat.id && peerDrafts[id]) Object.assign(previewDec, sanitizeSeatPatch(id, peerDrafts[id].patch || peerDrafts[id], base, arena, shock, domainId));
  }
  const cleanLocal = sanitizeSeatPatch(seat.id, localPatch?.patch || localPatch, base, arena, shock, domainId);
  Object.assign(previewDec, cleanLocal);
  previewDec.auditedIds = previewDec.autoDebias ? ['sales_vp', 'ecom_lead', 'ka_dir'] : [];
  const preview = previewMonthPlan(game, previewDec);
  const dctx = preview.decisionContext;
  const seatContext = dctx.roleContextBySeat[seat.id];
  return {
    seat, fogActive, localPatch: cleanLocal,
    localRoleKpi: evaluateLocalRoleKpi(seat.id, preview.decisionSummary, preview, game),
    visibleMetrics: buildVisibleMetrics(seat.id, preview.decisionSummary, preview, game),
    blindSpots: fogActive ? buildBlindSpots(seat.id, game, preview.shock) : [],
    seatContext, researchNote: getResearchNote(seatContext.noteId),
    coverBadge: dctx.situation.coverBadge, markdownEvaluations: dctx.markdownEvaluations,
    baselineOpsPosture: dctx.baselineOpsPosture, pushbackOptions: preview.constraints.pushbackOptions,
    fullPreview: fogActive ? null : preview, shock: preview.shock, arena: preview.arena,
  };
}

const OPS_CALL_LABELS = frz({
  overtime_3pl: 'Overtime & 3PL', rebalance_smooth: 'Rebalance & Pull-Fwd',
  air_nearshore: 'Air & Nearshore', ration_defer: 'Ration & Defer',
});

function summarizeSeatCall(seatId, p, shock, domainId = 'consumer_goods') {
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

function adjustedEnterpriseValue(simRes, monthIdx, maxLead, maxCarb, isFashion = false) {
  const rem = Math.max(0, 11 - monthIdx), cover = simRes.realized.endOnHand + simRes.futureOcean;
  const targetLo = isFashion ? 2.65 : 1.08, targetHi = isFashion ? 3.85 : 1.45;
  const pipeAdj = rem > 0 ? Math.min(cover, simRes.actualTotal * targetLo) * 1.6 - Math.max(0, cover - simRes.actualTotal * targetHi) * 2.4 : 0;
  const leadCarry = rem > 0 ? Math.max(0, maxLead - simRes.effLead) * Math.min(rem, 4) * 5_500 : 0;
  const carbCarry = rem > 0 ? rem * Math.max(0, maxCarb - simRes.effCarbon) * 48 + Math.max(0, 1 - simRes.effAirScale) * Math.min(rem, 6) * 52_000 : 0;
  return simRes.ebtEur + pipeAdj + leadCarry + carbCarry + (simRes.trustDelta ?? 0) * 1_800;
}

function detectCollision(dec, pe, mr, seatReports, domainId = 'consumer_goods') {
  const isFashion = domainId === 'fashion_house';
  const col = (id, severity, title, summary, takeaway) => frz({ id, severity, title, summary, takeaway });
  if ((dec.opsResponseId === 'ration_defer' || pe.slaChargebackEur >= 12_000) && (pe.slaChargebackEur >= 8_000 || (mr.stockoutUnits >= 2_500 && dec.customerPolicy !== 'pocket_margin_lp' && dec.customerPolicy !== 'sla_shield'))) {
    return col('cost_saving_sla_boomerang', 'risk', 'Cost-Saving → SLA Chargeback Boomerang', `Supply rationing / tight capacity collided with ${ALLOCATION_POLICY_CATALOG[dec.customerPolicy]?.shortLabel}, triggering €${Math.round(pe.slaChargebackEur / 1000)}k in OTIF SLA chargebacks (${mr.stockoutUnits.toLocaleString('en-US')} short units).`, 'Saving overtime in Supply Ops boomerangs into 3–5× larger Key-Account 95% OTIF penalties without Stage 5 SLA coordination.');
  }
  if (dec.airChasePct >= 15 && (pe.co2Tonnes > 78 || pe.airOrder >= 7_500)) {
    return col('transit_air_carbon_spike', pe.co2Tonnes > 85 ? 'risk' : 'warn', 'Transit Shock → Emergency Air & Carbon Tax', `Logistics flew ${dec.airChasePct}% expedited air (${pe.airOrder.toLocaleString('en-US')} u, ${pe.co2Tonnes.toFixed(1)} tCO₂e), compounding upstream volume into heavy air & ETS fees.`, 'Early 12–16% Pull-Forward and port/feeder diversion outperform knee-jerk 18% air-chasing on both margin and CO₂e.');
  }
  if (!dec.autoDebias && dec.salesWeightPct >= 60 && (pe.churnTaxEur >= 12_000 || pe.peakHubUtilPct >= 95 || pe.consensusTotal > pe.actualTotal * 1.05)) {
    return col('commercial_bullwhip_spike', pe.peakHubUtilPct >= 100 || pe.churnTaxEur >= 25_000 ? 'risk' : 'warn', 'Commercial Bullwhip → Hub & Churn Spike', `Un-debiased ${dec.salesWeightPct}% Sales weight pushed plan to ${pe.consensusTotal.toLocaleString('en-US')} u vs ${pe.actualTotal.toLocaleString('en-US')} actual (${Math.round(pe.peakHubUtilPct)}% hub peak, €${Math.round(pe.churnTaxEur / 1000)}k churn).`, 'Uncoordinated commercial optimism whipsaws the 90% frozen window and saturates hubs without lifting real demand.');
  }
  if ((dec.tailCutPct < (isFashion ? 14 : 8) || dec.prepackRatio === 'flexible_eaches') && seatReports.some((s) => s.rippleVerdict === 'silo_tension')) {
    return col('assortment_capacity_squeeze', 'warn', 'Assortment Complexity → Capacity Squeeze', `Carrying ${pe.activeSkuCount.toLocaleString('en-US')} active SKUs with ${PREPACK_CATALOG[dec.prepackRatio]?.shortLabel} taxed line setups, forecast noise, and pick labor.`, `Pruning ${isFashion ? '18–30%' : '12–20%'} long-tail SKUs and balancing case packs frees shared capacity across every downstream team.`);
  }
  const worst = [...seatReports].sort((a, b) => a.enterpriseRippleEur - b.enterpriseRippleEur)[0];
  if (worst && worst.enterpriseRippleEur < -2_500) return col('local_silo_friction', 'warn', `${worst.shortTitle} Silo Friction → Margin Drag`, `${worst.title} scored ${worst.localRoleScore}/100 locally while costing -€${Math.max(1, Math.round(Math.abs(worst.enterpriseRippleEur) / 1000))}k in enterprise value.`, 'Narrow departmental incentives reward local comfort; shared Integrated IBP visibility aligns levers to company EBT.');
  return col('synchronized_ibp_alignment', 'good', 'Synchronized IBP Alignment', `All 5 seats aligned across ${pe.activeSkuCount.toLocaleString('en-US')} SKUs, debiased demand, ${Math.round(pe.peakHubUtilPct)}% peak hub load, and ${pe.serviceLevelPct.toFixed(1)}% fill.`, 'Shared end-to-end visibility converts cross-functional trade-offs into higher EBT, low churn, and zero SLA cliffs.');
}

export function resolveRoleplayMonth(game, seatSubmissions = {}, { fogActive = true, seatHolders = {} } = {}) {
  if (game.finished || game.monthIndex >= 12) return { game, monthResult: null, roleplayReport: null };
  const domainId = game?.domainId || 'consumer_goods', pack = getDomainPack(domainId), seats = getRoleplaySeatsForDomain(domainId);
  const { m, shock, arena } = resolveArenaShock(game);
  const { mergedDecision, resolvedSeats } = mergeSeatDecisions(game, seatSubmissions, { fogActive, seatHolders });
  const intTeam = mergeSeatDecisions(game, {}, { fogActive: false }).mergedDecision, siloTeam = mergeSeatDecisions(game, {}, { fogActive: true }).mergedDecision;
  const fullPreview = previewMonthPlan(game, mergedDecision), cache = { sales: new Map(), demand: new Map(), supply: new Map() };
  const withAudit = (d) => ({ ...d, auditedIds: d.autoDebias ? ['sales_vp', 'ecom_lead', 'ka_dir'] : [] });
  const maxLead = game.human.leadTimeDays + Math.max(0, ...(shock?.options?.map((o) => o.effects?.leadTimeDelta || 0) || [0]));
  const maxCarb = Math.max(game.human.carbonPriceEur, ...(shock?.options?.map((o) => o.effects?.carbonPriceSet || o.effects?.carbonPriceEur || 0) || [0]));
  const simVal = (dec) => adjustedEnterpriseValue(simulateCounterfactualMonth(game, m, game.human, arena, shock, withAudit(dec), cache, false), m, maxLead, maxCarb, domainId === 'fashion_house');
  const actualVal = simVal(mergedDecision), intTeamVal = simVal(intTeam), siloTeamVal = simVal(siloTeam);

  const seatReports = attachLookup(SEAT_IDS.map((seatId) => {
    const seat = seats[seatId], sub = resolvedSeats[seatId];
    const intPatch = pickAiSiloDecision(seatId, game, { fogActive: false }).patch, siloPatch = pickAiSiloDecision(seatId, game, { fogActive: true }).patch;
    const deltaVsInt = Math.round(0.5 * (actualVal - simVal({ ...mergedDecision, ...intPatch })) + 0.5 * (simVal({ ...intTeam, ...sub.patch }) - intTeamVal));
    const gainVsSilo = Math.round(0.5 * (actualVal - simVal({ ...mergedDecision, ...siloPatch })) + 0.5 * (simVal({ ...siloTeam, ...sub.patch }) - siloTeamVal));
    const enterpriseRippleEur = deltaVsInt < -2_500 ? deltaVsInt : Math.max(deltaVsInt, gainVsSilo);
    const kpi = evaluateLocalRoleKpi(seatId, mergedDecision, fullPreview, game);
    const rippleVerdict = enterpriseRippleEur >= -2_500 ? 'aligned' : (kpi.score >= 75 ? 'silo_tension' : 'drag');
    return frz({
      seatId, seatNum: seat.seatNum, stageNum: seat.stageNum, title: seat.title, shortTitle: seat.shortTitle,
      holderName: sub.holderName, playerId: sub.playerId || null, isAi: sub.isAi, patch: sub.patch,
      callSummary: summarizeSeatCall(seatId, sub.patch, shock, domainId), rationaleId: sub.rationaleId, rationaleText: sub.rationaleText,
      localRoleScore: kpi.score, localRoleLabel: kpi.label, localRoleKpi: kpi, enterpriseRippleEur, rippleVerdict,
      rippleLabel: rippleVerdict === 'silo_tension' ? 'Locally Rational · Hurt System' : rippleVerdict === 'drag' ? 'System Drag' : 'Aligned',
    });
  }));

  const { game: committedGame, monthResult } = commitIbpMonth(game, mergedDecision), pe = monthResult.player;
  const mNames = game.monthNames || MONTH_NAMES;
  const entry = frz({
    domainId, baseSkuCount: pack.baseSkuCount,
    monthIdx: m, monthLabel: mNames[m], fogActive: Boolean(fogActive), seatReports,
    collision: detectCollision(mergedDecision, pe, monthResult, seatReports, domainId),
    companyEbtEur: pe.ebtEur, botEbtEur: monthResult.bot.ebtEur, ebtDeltaVsBotEur: monthResult.ebtDeltaVsBotEur,
    serviceLevelPct: pe.serviceLevelPct, slaChargebackEur: pe.slaChargebackEur, churnTaxEur: pe.churnTaxEur,
    co2Tonnes: pe.co2Tonnes, peakHubUtilPct: pe.peakHubUtilPct,
    siloTensionCount: seatReports.filter((s) => s.rippleVerdict === 'silo_tension').length,
  });
  const roleplayLog = [...(game.roleplayLog || []), entry], enrichedResult = { ...monthResult, roleplayReport: entry };
  const nextGame = { ...committedGame, roleplayLog, monthResults: [...committedGame.monthResults.slice(0, -1), enrichedResult] };
  if (nextGame.finished) nextGame.roleplaySummary = summarizeRoleplayYear(nextGame);
  return { game: nextGame, monthResult: enrichedResult, roleplayReport: entry };
}

const EMPATHY_LESSONS = frz({
  portfolio: frz(['Full 1,200-SKU breadth & single-piece eaches feel commercial in Merchandising, but quietly tax line setups, WAPE noise, and DC pick labor.', 'Disciplined 12–20% Pareto SKU pruning retained ~98% demand while unlocking cleaner forecasts, fewer mill setups, and faster DC waves.']),
  sales: frz(['Stretch revenue forecasts score high locally in Sales, yet unfiltered optimism whipsaws the 90% frozen window into Late-Churn & excess stock.', 'Pairing Ensemble statistical baselines with Auto-Debias captured real promo upside without frozen-horizon churn or Q4 overhang.']),
  operations: frz(['Capping plant overtime & rationing orders protects unit-COGS variance in Ops, but starves shelves and triggers 3–5× larger SLA penalties.', 'Early 14% Pull-Forward smoothing and targeted shift/3PL flex protected downstream fill and prevented costly OTIF chargebacks.']),
  logistics: frz(['Knee-jerk 18% air-chasing or leaving North Hub unbalanced relieves acute transit anxiety at steep air freight and Scope-3 carbon cost.', 'Balanced +5% Central Hub rebalancing, smart port/feeder routing, and green-corridor discipline absorbed transit shocks cleanly.']),
  customer: frz(['Pro-rata cuts or D2C cash grabs look fair in isolation, but breach 95% Key-Account OTIF cliffs (€11.50/u) whenever upstream supply pinches.', 'Pocket-Margin LP allocation shielded 95% Key-Account & 90% Boutique OTIF floors first while rationing thin-margin Off-Price pallets.']),
});
const FASHION_EMPATHY_LESSONS = frz({
  portfolio: frz(['In Decoupled Planning, defending all 100,000 styles breeds SS non-movers that choke Manual Overflow Site racking long after launch.', 'Integrated IBP 18–30% tail pruning and proactive Jan/Jul clearance kept Automated Hub waves fast and Manual Overflow storage lean.']),
  sales: frz(['Chasing ~62% face gross margin creates the High-Margin Speed Illusion when late sell-through and express air silently erase net EBT.', 'Pairing debiased brand demand with realistic clearance windows turned face gross margin into durable all-in pocket profit.']),
  operations: frz(['Holding shift caps without wave smoothing pushes peak NOOS & Core volume into costly overtime and OTIF breaches.', 'Integrated IBP 14% pull-forward and flex shift capacity kept Automated Hub waves smooth without rationing key accounts.']),
  logistics: frz(['Unplanned AW overflow forces 6× reactive double-handling while panic express air spikes Scope 3 tariffs across every brand house.', 'Balanced 5% hub split, proactive 4× manual pre-staging, and ocean-first pacing kept Scope 3 emissions and unit handling under control.']),
  customer: frz(['Decoupled pro-rata cuts breach 95% wholesale OTIF cliffs while leaving excess non-movers trapped in 72% COGS forced liquidation.', 'All-In Margin LP balanced key-account SLA floors with Jan/Jul clearance to protect cash conversion across the full FY.']),
});

function summarizePhase(entries) {
  const n = entries.length;
  if (!n) return { monthCount: 0, totalEbtEur: 0, avgMonthlyEbtEur: 0, avgBotEbtEur: 0, avgEbtDeltaVsBotEur: 0, avgServiceLevelPct: 0, avgFillPct: 0, totalSlaChargebacksEur: 0, avgSlaChargebackEur: 0, totalChurnTaxEur: 0, avgChurnTaxEur: 0, siloTensionCount: 0 };
  const sum = (fn) => entries.reduce((a, e) => a + fn(e), 0);
  const totEbt = Math.round(sum((e) => e.companyEbtEur)), totBot = Math.round(sum((e) => e.botEbtEur)), totSla = Math.round(sum((e) => e.slaChargebackEur)), totChurn = Math.round(sum((e) => e.churnTaxEur)), fill = round(sum((e) => e.serviceLevelPct) / n, 1);
  return { monthCount: n, totalEbtEur: totEbt, avgMonthlyEbtEur: Math.round(totEbt / n), avgBotEbtEur: Math.round(totBot / n), avgEbtDeltaVsBotEur: Math.round((totEbt - totBot) / n), avgServiceLevelPct: fill, avgFillPct: fill, totalSlaChargebacksEur: totSla, avgSlaChargebackEur: Math.round(totSla / n), totalChurnTaxEur: totChurn, avgChurnTaxEur: Math.round(totChurn / n), siloTensionCount: sum((e) => e.siloTensionCount || 0) };
}

export function summarizeRoleplayYear(game) {
  const domainId = game?.domainId || 'consumer_goods', isFashion = domainId === 'fashion_house';
  const seats = getRoleplaySeatsForDomain(domainId);
  const lessons = isFashion ? FASHION_EMPATHY_LESSONS : EMPATHY_LESSONS;
  const log = Array.isArray(game?.roleplayLog) ? game.roleplayLog : [];
  const siloedMonths = log.filter((e) => e.fogActive), integratedMonths = log.filter((e) => !e.fogActive);
  const siloedStats = summarizePhase(siloedMonths), integratedStats = summarizePhase(integratedMonths), allStats = summarizePhase(log);
  const pSum = game?.human ? summarizeIbpActor(game.human, domainId) : null, bSum = game?.bot ? summarizeIbpActor(game.bot, domainId) : null;
  const seatSummaries = attachLookup(SEAT_IDS.map((seatId) => {
    const seat = seats[seatId], reps = log.map((e) => e.seatReports.find((r) => r.seatId === seatId)).filter(Boolean);
    const n = Math.max(1, reps.length), siloTensionCount = reps.filter((r) => r.rippleVerdict === 'silo_tension').length;
    return frz({
      seatId, seatNum: seat.seatNum, stageNum: seat.stageNum, title: seat.title, shortTitle: seat.shortTitle,
      holderName: reps.at(-1)?.holderName || `AI ${seat.shortTitle}`,
      avgLocalRoleScore: round(reps.reduce((s, r) => s + r.localRoleScore, 0) / n, 1),
      cumEnterpriseRippleEur: Math.round(reps.reduce((s, r) => s + r.enterpriseRippleEur, 0)),
      siloTensionCount, collisionCount: siloTensionCount, empathyLesson: lessons[seatId][siloTensionCount > 0 ? 0 : 1],
    });
  }));
  const hasBothActs = siloedMonths.length > 0 && integratedMonths.length > 0;
  return {
    totalMonths: log.length, hasBothActs, siloedMonths, integratedMonths, siloedStats, integratedStats,
    actComparison: hasBothActs ? {
      monthlyEbtLiftEur: integratedStats.avgMonthlyEbtEur - siloedStats.avgMonthlyEbtEur,
      ebtVsBotLiftEur: integratedStats.avgEbtDeltaVsBotEur - siloedStats.avgEbtDeltaVsBotEur,
      fillLiftPp: round(integratedStats.avgServiceLevelPct - siloedStats.avgServiceLevelPct, 1),
      slaSavedPerMonthEur: siloedStats.avgSlaChargebackEur - integratedStats.avgSlaChargebackEur,
      churnSavedPerMonthEur: siloedStats.avgChurnTaxEur - integratedStats.avgChurnTaxEur,
    } : null,
    companyEbtEur: pSum ? pSum.ebtEur : allStats.totalEbtEur,
    botEbtEur: bSum ? bSum.ebtEur : allStats.avgBotEbtEur * log.length,
    ebtDeltaVsBotEur: pSum && bSum ? pSum.ebtEur - bSum.ebtEur : allStats.avgEbtDeltaVsBotEur * log.length,
    playerBalancedScore: pSum?.balancedScore ?? 0, botBalancedScore: bSum?.balancedScore ?? 0,
    balancedScoreDeltaVsBot: pSum && bSum ? round(pSum.balancedScore - bSum.balancedScore, 1) : 0,
    serviceLevelPct: pSum?.serviceLevelPct ?? allStats.avgServiceLevelPct,
    totalSlaChargebacksEur: pSum?.totalSlaChargebacksEur ?? allStats.totalSlaChargebacksEur,
    totalChurnTaxEur: pSum?.totalChurnTaxEur ?? allStats.totalChurnTaxEur,
    seatSummaries, seats: seatSummaries,
  };
}
