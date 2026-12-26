/**
 * ChainCraft — 5-Seat Functional Role-Play IBP Turn Workbench
 * Dedicated asymmetric turn screen for Solo + 4 AI Silos and Live Multiplayer Role-Play tables.
 */

import { ALLOCATION_POLICY_CATALOG, CUSTOMER_TIERS, DEFAULT_CUSTOMER_PRIORITIES } from '../engine/customer-cts.mjs';
import { buildDecisionContext, getResearchNote } from '../engine/decision-context.mjs';
import { MODEL_CATALOG } from '../engine/forecast-models.mjs';
import { MARKDOWN_ACTIONS, MONTH_NAMES, getDefaultMonthDecision, previewMonthPlan } from '../engine/ibp-cycle.mjs';
import { NPI_CATALOG, NPI_GATES, PREPACK_CATALOG, PREPACK_MODES } from '../engine/portfolio-engine.mjs';
import { SEAT_IDS, buildSiloVisibleSignals, getRoleplaySeatsForDomain, isFogActiveForMonth, pickAiSiloDecision } from '../engine/roleplay-silos.mjs';
import { getDomainLogisticsProfile, getDomainPack } from '../engine/domain-packs.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
import { escapeHtml, formatCompactEur, formatCompactUnits, formatEur, formatPct, formatSignedEur, formatSignedPp, formatTons, formatUnits } from './format.mjs';
import { iconSvg } from './icons.mjs';
import { buildLastMonthChip } from './month-close.mjs';
import { formatSeatPatchSummary } from './roleplay-reveal.mjs';
import { buildMonthTrackHtml } from './run-sessions.mjs';

const TACTICAL_OPS = Object.freeze([
  { id: 'rebalance_smooth', label: 'Pre-Build & Rebalance DCs', sub: 'Shift North→Central DC load & smooth early slots' },
  { id: 'overtime_3pl', label: 'Authorize Overtime & 3PL', sub: 'Unlock weekend shifts & overflow space to protect fill' },
  { id: 'air_nearshore', label: 'Nearshore & Air-Bridge Flex', sub: 'Fast transit bridge at higher freight & CO₂e cost' },
  { id: 'ration_defer', label: 'Shortage Triage: Defer Promo & Cap Allocation', sub: 'Cuts future ocean pipeline & burns -6 Trust' },
]);
const MD_LABELS = { hold: 'Hold List Price', targeted: 'Tactical Promo -15%', clearance: 'End-of-Season -30%' };

const fmtTimer = (secRaw) => {
  const s = Math.max(0, Math.ceil(Number(secRaw) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function resolveSeatHolders(room, selfId, selfSeatIds, isSolo, fogActive) {
  const byId = new Map((room?.players || []).map((p) => [p.playerId, p]));
  const locked = new Set(room?.lockedSeats || []), selfSet = new Set(selfSeatIds), aiLbl = fogActive ? 'AI Silo' : 'AI Tower';
  return Object.fromEntries(SEAT_IDS.map((sid) => {
    if (isSolo) {
      const isMe = selfSet.has(sid);
      return [sid, { isSelf: isMe, isAi: !isMe, name: isMe ? 'You' : aiLbl, locked: !isMe }];
    }
    const ownerId = room?.seats?.[sid] || null, p = ownerId ? byId.get(ownerId) : null;
    const isMe = Boolean(selfId && ownerId === selfId) || selfSet.has(sid);
    return [sid, { isSelf: isMe, isAi: !ownerId, name: isMe ? (p?.name || 'You') : (p ? p.name : aiLbl), locked: !ownerId ? true : locked.has(sid) }];
  }));
}

function resolveDeptContext(activeSeatId, game, baseDec, patch, signals) {
  const deptDec = { ...baseDec, ...patch, auditedIds: patch.autoDebias ? ['sales_vp', 'ecom_lead', 'ka_dir'] : [] };
  const activePreview = signals.fullPreview || previewMonthPlan(game, deptDec);
  const dctx = signals.decisionContext || activePreview.decisionContext || buildDecisionContext(game, activePreview, deptDec);
  const seatCtx = signals.seatContext || dctx?.roleContextBySeat?.[activeSeatId] || null;
  const resNote = signals.researchNote || getResearchNote(seatCtx?.noteId || 'decision_centric_ibp');
  return { activePreview, dctx, seatCtx, resNote };
}

const getSeatMeta = (seatMap, sid, labelPack) => {
  const s = seatMap[sid] || seatMap.sales;
  return { ...s, title: resolvePackLabel(labelPack, `seats.${sid}`, s.title), shortTitle: resolvePackLabel(labelPack, `seats.${sid}`, s.shortTitle) };
};

function formatRangeVal(key, v, domainId = 'consumer_goods') {
  if (key === 'tailCutPct') {
    const base = domainId === 'fashion_house' ? 100_000 : 1200;
    return `${v}% cut · ${formatUnits(base - Math.round((base * v) / 100))} SKUs`;
  }
  if (key === 'salesWeightPct') return `${v}% Sales / ${100 - v}% Stat`;
  if (key === 'pullForwardPct') return `${v}% pre-built`;
  if (key === 'airChasePct') return v === 0 ? '0% · Ocean Base' : `${v}% air surge`;
  return `${v > 0 ? '+' : ''}${v}% shift`;
}

const renderSlider = (key, label, val, min, max, step, help, dis, domainId = 'consumer_goods') => `<div class="rp-ctrl-group"><div class="lever-item">
  <div class="lever-top"><label class="lever-label" for="rp-range-${key}">${label}</label><span class="lever-val tabular" id="rp-val-${key}">${formatRangeVal(key, val, domainId)}</span></div>
  <input id="rp-range-${key}" data-rp-range="${key}" type="range" min="${min}" max="${max}" step="${step}" value="${val}"${dis} />
  ${help ? `<p class="lever-help">${help}</p>` : ''}
</div></div>`;

function buildSeatControlsHtml(seatId, patch, signals, dept, dis, blindBudgetVeil = false, isFashion = false, labelPack = null) {
  const { activePreview, dctx } = dept;
  const domainId = isFashion ? 'fashion_house' : 'consumer_goods';
  const pack = getDomainPack(domainId);
  const hub0 = resolvePackLabel(labelPack, 'hubs.auto', pack.hubs[0]?.name || (isFashion ? 'Automated Hub' : 'North Hub DC'));
  const hub1 = resolvePackLabel(labelPack, 'hubs.manual', pack.hubs[1]?.name || (isFashion ? 'Manual Overflow Site' : 'Central Hub DC'));
  if (seatId === 'portfolio') {
    const pf = activePreview?.portfolio || {};
    const minCut = Math.round(pf.minAllowedTailCutPct ?? 0);
    const priorCut = Math.round(pf.priorCommittedCutPct ?? 0);
    const reintroFee = Math.round(pf.reintroSetupFeeEur ?? 0);
    const missRisk = Number(pf.sleeperMissRiskPct ?? 0);
    const missRiskCls = missRisk <= 15 ? 'badge-good' : missRisk <= 30 ? 'badge-warn' : 'badge-risk';
    const cut = Math.max(minCut, Math.round(Number(patch.tailCutPct) || 0));
    const skuBadges = `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:-2px;font-size:0.8rem">
      ${priorCut > 0 ? `<span class="badge badge-warn">Locked Floor: ${minCut}% (max +4% SKUs/mo re-onboard)</span>` : ''}
      ${reintroFee > 0 ? `<span class="badge badge-risk">Re-Onboarding Fee: ${formatCompactEur(reintroFee)}</span>` : ''}
      <span class="badge ${missRiskCls}">Sleeper Miss Risk: ${missRisk.toFixed(1)}%</span>
    </div>`;
    const npiCards = NPI_GATES.map((gid) => {
      const m = NPI_CATALOG[gid], sel = (patch.npiGate || 'full_launch') === gid;
      return `<button type="button" class="rp-opt-btn${sel ? ' is-selected' : ''}" data-rp-choice="npiGate" data-rp-val="${escapeHtml(gid)}" aria-pressed="${sel}"${dis}><strong>${escapeHtml(m.shortLabel)}</strong><span>Hero ${Math.round(m.heroDemandMult * 100)}% · Mat ${Math.round(m.tier2MaterialMult * 100)}%</span></button>`;
    }).join('');
    const packBtns = PREPACK_MODES.map((pid) => {
      const m = PREPACK_CATALOG[pid], sel = (patch.prepackRatio || 'balanced_packs') === pid;
      return `<button type="button" class="seg-btn${sel ? ' is-active' : ''}" data-rp-choice="prepackRatio" data-rp-val="${escapeHtml(pid)}" aria-pressed="${sel}"${dis}>${escapeHtml(m.shortLabel)} (${m.pickLaborMult.toFixed(2)}×)</button>`;
    }).join('');
    const fashionClrHtml = isFashion ? `<div class="rp-ctrl-group"><span class="lever-label">Non-Mover Clearance %</span><div class="seg-group" role="group" aria-label="Non-mover clearance">${[0, 15, 30, 50].map((pct) => {
      const sel = Number(patch.skuClearancePct ?? 0) === pct;
      return `<button type="button" class="seg-btn${sel ? ' is-active' : ''}" data-rp-choice="skuClearancePct" data-rp-val="${pct}" aria-pressed="${sel}"${dis}>${pct}%</button>`;
    }).join('')}</div></div>` : '';
    return `${renderSlider('tailCutPct', 'Long-Tail SKU Rationalization (0–35%)', cut, minCut, 35, 1, 'Pruning cuts complexity every month, but delisted SKUs take months to re-onboard (max +4%/mo) and risk cutting a seasonal breakout hit.', dis, domainId)}
      ${skuBadges}${fashionClrHtml}
      <div class="rp-ctrl-group"><span class="lever-label">NPI / Hero Capsule Launch Gate</span><div class="rp-option-grid is-3" role="group" aria-label="NPI Launch Gate">${npiCards}</div></div>
      <div class="rp-ctrl-group"><span class="lever-label">Master-Carton Pre-Pack Mode</span><div class="seg-group" role="group" aria-label="Pre-pack standardization">${packBtns}</div></div>`;
  }
  if (seatId === 'sales') {
    const models = signals.arena?.models || Object.values(MODEL_CATALOG), recId = signals.arena?.recommendedModelId || 'ensemble';
    const curModel = patch.modelId || recId, wt = Math.round(Number(patch.salesWeightPct ?? 40));
    const mdlBtns = models.map((m) => {
      const sel = m.id === curModel, wapeTxt = Number.isFinite(m.effectiveWapePct ?? m.wapePct) ? `${formatPct(m.effectiveWapePct ?? m.wapePct, 1)} WAPE` : '';
      return `<button type="button" class="rp-opt-btn${sel ? ' is-selected' : ''}" data-rp-choice="modelId" data-rp-val="${escapeHtml(m.id)}" aria-pressed="${sel}"${dis}><strong>${escapeHtml(m.shortName || m.name)}${m.id === recId ? ' ★' : ''}</strong><span>${escapeHtml(wapeTxt)}</span></button>`;
    }).join('');
    const evals = dctx?.markdownEvaluations || Object.values(MARKDOWN_ACTIONS).map((md) => ({
      id: md.id, shortLabel: MD_LABELS[md.id] || md.label, ebtDeltaVsHoldEur: 0, endWosWeeks: dctx?.situation?.projectedEndWosWeeks ?? 3.5, volLiftTxt: '',
    }));
    const coverBadge = dctx?.situation?.coverBadge || 'End Cover WOS';
    const coverCls = dctx?.situation?.coverStatus === 'heavy' || dctx?.situation?.coverStatus === 'lean' ? 'badge-warn' : 'badge-good';
    const mdBtns = evals.map((ev) => {
      const sel = (patch.markdownAction || 'hold') === ev.id;
      const subTxt = ev.id === 'hold' ? `€0 · ${ev.endWosWeeks}w WOS` : `${formatSignedEur(ev.ebtDeltaVsHoldEur)}${ev.volLiftTxt ? ` · ${ev.volLiftTxt}` : ` · ${ev.endWosWeeks}w`}`;
      return `<button type="button" class="seg-btn${sel ? ' is-active' : ''}" data-rp-choice="markdownAction" data-rp-val="${escapeHtml(ev.id)}" aria-pressed="${sel}"${dis}><span>${escapeHtml(ev.shortLabel || MD_LABELS[ev.id] || ev.label)}</span><small class="seg-sub">${escapeHtml(subTxt)}</small></button>`;
    }).join('');
    const budgetU = dctx?.situation?.fourNumbers?.budgetUnits ?? null;
    const budgetVeilNote = blindBudgetVeil
      ? `<div class="v10-info-note" role="status">${iconSvg('shield', 14)}<span><strong>Budget Hidden (Blind Consensus):</strong> separate the unbiased Demand Forecast from Financial Budget to avoid enforcing bias (Vandeput 2023).</span></div>`
      : (budgetU !== null ? `<div class="rp-budget-peek">Ref. Budget Target: <strong class="tabular">${formatUnits(budgetU)} u</strong> <span class="mp-label-sub">(view-only reference)</span></div>` : '');
    return `<div class="rp-ctrl-group"><div class="lever-top"><span class="lever-label">Statistical Baseline Model (★ = Lowest Backtest WAPE)</span><label class="rp-inline-toggle" for="rp-blind-budget-veil" title="View-only: hides budget figures inside the Commercial seat card"><input id="rp-blind-budget-veil" type="checkbox" ${blindBudgetVeil ? 'checked' : ''} /><span>Blind Budget Veil</span></label></div><div class="rp-option-grid is-5" role="group" aria-label="Statistical forecast model">${mdlBtns}</div></div>
      ${budgetVeilNote}
      <div class="rp-ctrl-group"><div class="lever-item">
        <div class="rp-slider-head"><label class="lever-label" for="rp-range-salesWeightPct">Field Sales Consensus &amp; Debias</label><div class="rp-slider-meta"><span class="lever-val tabular" id="rp-val-salesWeightPct">${formatRangeVal('salesWeightPct', wt)}</span><label class="rp-inline-toggle" for="rp-toggle-autoDebias" title="Clips chronic sales optimism while keeping verified signals"><input id="rp-toggle-autoDebias" type="checkbox" ${patch.autoDebias ? 'checked' : ''}${dis} /><span>Auto-Debias</span></label></div></div>
        <input id="rp-range-salesWeightPct" data-rp-range="salesWeightPct" type="range" min="0" max="100" step="5" value="${wt}"${dis} />
      </div></div>
      <div class="rp-ctrl-group"><div class="lever-top"><span class="lever-label">Pricing &amp; Demand Shaping</span><span class="badge ${coverCls}">${escapeHtml(coverBadge)}</span></div><div class="seg-group" role="group" aria-label="Pricing and markdown stance">${mdBtns}</div></div>`;
  }
  if (seatId === 'operations') {
    const curOps = patch.opsResponseId || '', pf = Math.round(Number(patch.pullForwardPct) || 0);
    const optMap = new Map((activePreview?.constraints?.pushbackOptions || []).map((o) => [o.id, o]));
    const baseRec = Boolean(dctx?.baselineOpsPosture?.isRecommended ?? (activePreview?.constraints?.pushbackSeverity === 'none')), baseSel = !curOps;
    const baseBar = `<button type="button" class="ops-baseline-bar${baseSel ? ' is-selected' : ''}" data-rp-choice="opsResponseId" data-rp-val="" aria-pressed="${baseSel}"${dis}><span><strong>Hold Baseline Schedule (€0 flex)</strong> · Standard shift &amp; DC flow, 0 pipeline distortion</span><span class="badge ${baseSel ? 'badge-good' : 'badge-neutral'}">${baseSel ? 'Active' : (baseRec ? 'Recommended' : '€0 Flex')}</span></button>`;
    const opsCards = TACTICAL_OPS.map((o) => {
      const sel = curOps === o.id, live = optMap.get(o.id);
      const isStarve = Boolean(live && (live.isPipelineStarving || (o.id === 'ration_defer' && Number.isFinite(live.netEnterpriseDeltaEur) && live.netEnterpriseDeltaEur < (live.ebtDeltaEur || 0) - 5000)));
      const fallbackSub = isFashion && o.id === 'rebalance_smooth' ? `Shift ${hub0} → ${hub1} flow & smooth early slots` : o.sub;
      const subTxt = isStarve ? `Net ${formatSignedEur(live.netEnterpriseDeltaEur)} · Pipe ${formatCompactUnits(live.pipelineDeltaUnits)} u · Trust ${live.trustDelta}`
        : live ? `Net ${formatSignedEur(live.netEnterpriseDeltaEur ?? live.ebtDeltaEur)} · Fill ${formatSignedPp(live.fillRateDeltaPp)} · Trust ${live.trustDelta >= 0 ? `+${live.trustDelta}` : live.trustDelta}` : fallbackSub;
      return `<button type="button" class="rp-opt-btn${sel ? ' is-selected' : ''}${isStarve ? ' is-warn-opt' : ''}" data-rp-choice="opsResponseId" data-rp-val="${escapeHtml(o.id)}" aria-pressed="${sel}"${dis}><strong>${escapeHtml(live?.practitionerLabel || o.label)}</strong><span>${escapeHtml(subTxt)}</span></button>`;
    }).join('');
    return `<div class="rp-ctrl-group"><span class="lever-label">Manufacturing &amp; Capacity Posture</span>${baseBar}<div class="rp-option-grid" role="group" aria-label="Operations capacity response">${opsCards}</div></div>
      ${renderSlider('pullForwardPct', 'Peak Pull-Forward Production (0–30%)', pf, 0, 30, 2, 'Pre-builds upcoming seasonal ramp in M+1 slushy slots to avoid overtime & churn.', dis, domainId)}`;
  }
  if (seatId === 'logistics') {
    const air = Math.round(Number(patch.airChasePct) || 0), hub = Math.round(Number(patch.hubShiftPct) || 0);
    const fallbackWosHint = isFashion
      ? 'Hold 0% Ocean Base when sellable WOS >= 9.5w; deploy 8–16% Air-Bridge Surge only on <8.0w cover or lane shocks.'
      : 'Hold 0% Ocean Base when WOS >= 4.0w; deploy 8–16% Air-Bridge Surge only on <3.8w cover or lane shocks.';
    const wosHint = dctx?.cards?.air_mode?.liveContext || fallbackWosHint;
    const lp = getDomainLogisticsProfile(domainId);
    const shockNote = signals.shock ? `Active lane disruption: ${signals.shock.title} — pick your tactical response in the alert banner above.` : `No acute transit shock — Ocean Base Load (€${lp.oceanFreightEur.toFixed(2)}/u · ${lp.oceanKgCo2ePerUnit.toFixed(2)} kg CO₂e) & regional DC routing active.`;
    const hubLabel = isFashion ? `Hub Flow Rebalance (${hub0} → ${hub1})` : 'Regional DC Rebalance (North → Central)';
    const hubHelp = isFashion ? `Shifts inbound flow from ${hub0} toward ${hub1} to ease wave saturation.` : 'Diverts inbound containers from North Hub toward Central Hub to prevent >95% dock saturation.';
    const fashionOffHtml = isFashion ? `<div class="rp-ctrl-group"><span class="lever-label">Proactive Manual Overflow Offload (4.0× vs 6.0×)</span><div class="seg-group" role="group" aria-label="Proactive manual overflow offload">${[0, 15, 30].map((pct) => {
      const sel = Number(patch.proactiveOffloadPct ?? 0) === pct;
      return `<button type="button" class="seg-btn${sel ? ' is-active' : ''}" data-rp-choice="proactiveOffloadPct" data-rp-val="${pct}" aria-pressed="${sel}"${dis}>${pct}%</button>`;
    }).join('')}</div></div>` : '';
    return `${renderSlider('airChasePct', 'Mode Split: Ocean Base (0%) vs. Air-Bridge Surge (0–40%)', air, 0, 40, 1, escapeHtml(wosHint), dis)}
      ${renderSlider('hubShiftPct', hubLabel, hub, -30, 40, 2, hubHelp, dis)}${fashionOffHtml}
      <div class="rp-ctrl-group"><span class="lever-help">${escapeHtml(shockNote)}</span></div>`;
  }
  const pol = patch.customerPolicy || 'fair_share', prios = { ...DEFAULT_CUSTOMER_PRIORITIES, ...(patch.customerPriorities || {}) };
  const polCards = ['fair_share', 'pocket_margin_lp', 'sla_shield', 'd2c_cash_first'].map((pid) => {
    const m = ALLOCATION_POLICY_CATALOG[pid], sel = pol === pid;
    return `<button type="button" class="rp-opt-btn${sel ? ' is-selected' : ''}" data-rp-choice="customerPolicy" data-rp-val="${escapeHtml(pid)}" aria-pressed="${sel}"${dis}><strong>${escapeHtml(m.shortLabel)}${pid === 'pocket_margin_lp' ? ' ★' : ''}</strong><span>${escapeHtml(m.badge)}</span></button>`;
  }).join('');
  const tierSliders = CUSTOMER_TIERS.map((t) => {
    const v = Math.round(Number(prios[t.id] ?? t.defaultPriority));
    return `<div class="lever-item"><div class="lever-top"><label class="lever-label" style="font-size:0.8rem" for="rp-prio-${escapeHtml(t.id)}">${escapeHtml(t.shortName)}${t.slaTargetPct ? ` (${t.slaTargetPct}% SLA)` : ''}</label><span class="lever-val tabular" style="font-size:0.8rem" id="rp-prio-val-${escapeHtml(t.id)}">${v}</span></div><input id="rp-prio-${escapeHtml(t.id)}" data-rp-prio="${escapeHtml(t.id)}" type="range" min="0" max="100" step="1" value="${v}"${dis} /></div>`;
  }).join('');
  return `<div class="rp-ctrl-group"><div class="lever-top"><span class="lever-label">Constrained Allocation Rule</span>${pol === 'custom' ? '<span class="badge badge-cobalt">Custom Sliders Active</span>' : ''}</div><div class="rp-option-grid" role="group" aria-label="Customer allocation policy">${polCards}</div></div>
    <div class="rp-ctrl-group"><span class="lever-label">Manual Account Priority Weights (0–100)</span><div class="rp-tier-sliders">${tierSliders}</div></div>`;
}

function buildRightTelemetryHtml(signals, game, activeSeatId, peerDrafts, labelPack = null) {
  const seatMap = getRoleplaySeatsForDomain(game.domainId);
  const kpi = signals.localRoleKpi || { score: 85, label: 'Functional KPI', valueText: '', incentiveHint: '' };
  const meterCls = kpi.score < 60 ? 'is-red' : kpi.score < 75 ? 'is-amber' : '';
  const visCards = (signals.visibleMetrics || []).map((m) => {
    const toneCls = m.tone === 'good' ? ' is-good' : m.tone === 'warn' ? ' is-warn' : m.tone === 'risk' ? ' is-risk' : '';
    return `<div class="rp-vis-metric${toneCls}"><span class="rp-vis-label">${escapeHtml(m.label)}</span><span class="rp-vis-val">${escapeHtml(m.value)}</span><span class="rp-vis-sub">${escapeHtml(m.hint || '')}</span></div>`;
  }).join('');

  let lowerHtml = '';
  if (signals.fogActive || !signals.fullPreview) {
    const fogCards = (signals.blindSpots || []).map((b) => `<div class="rp-fog-card"><div class="rp-fog-top"><span class="rp-fog-dept">${iconSvg('lock', 14)} ${escapeHtml(b.deptLabel)}</span><span class="badge badge-warn">Blind Spot</span></div><div class="rp-fog-locked">${escapeHtml(b.lockedMetricLabel)}</div><p class="rp-fog-rumor">${escapeHtml(b.rumorText)}</p></div>`).join('');
    lowerHtml = `<div class="lever-top"><h3 class="card-title">🔒 Upstream &amp; Downstream Silo Blind Spots</h3><span class="badge badge-warn">4 Seats Hidden</span></div><div class="rp-fog-list">${fogCards}</div>`;
  } else {
    const fp = signals.fullPreview, pm = fp.projectedMetrics, topB = fp.multiConstraints?.topBottleneck;
    const neckTxt = topB && (topB.shadowPriceEur > 0 || topB.utilPct >= 90) ? `${topB.shortLabel || topB.label} (${formatPct(topB.utilPct, 0)} · ${formatEur(topB.shadowPriceEur, 2)}/u)` : 'All 5 Slack (€0.00/u)';
    const kaBreach = fp.customerAllocation?.totals?.keyAccountSlaBreached, slaEur = Math.round(fp.customerAllocation?.totals?.slaChargebackEur || 0);
    const ebtVsBot = pm.ebtEur - (fp.botPreview?.ebtEur || 0);
    const peerRows = SEAT_IDS.filter((id) => id !== activeSeatId).map((id) => {
      const s = getSeatMeta(seatMap, id, labelPack), raw = peerDrafts?.[id];
      const pPatch = raw ? (raw.patch || raw) : pickAiSiloDecision(id, game, { fogActive: false }).patch;
      return `<div class="rp-peer-row"><strong>${s.seatNum}. ${escapeHtml(s.shortTitle)} <span class="mp-label-sub">(${raw ? 'Live Peer' : 'AI Tower'})</span></strong><span>${escapeHtml(formatSeatPatchSummary(id, pPatch, game.domainId))}</span></div>`;
    }).join('');
    lowerHtml = `<div class="rp-tower-panel">
      <div class="lever-top"><h3 class="card-title">🔓 End-to-End Control Tower</h3><span class="badge ${ebtVsBot >= 0 ? 'badge-good' : 'badge-cobalt'}">${formatSignedEur(ebtVsBot)} vs OR Bot</span></div>
      <div class="rp-metrics-grid">
        <div class="rp-vis-metric is-good"><span class="rp-vis-label">Enterprise Proj. EBT</span><span class="rp-vis-val">${formatCompactEur(pm.ebtEur, 2)}</span><span class="rp-vis-sub">OR Bot ${formatCompactEur(fp.botPreview?.ebtEur || 0, 2)}</span></div>
        <div class="rp-vis-metric ${pm.serviceLevelPct < 94 ? 'is-warn' : 'is-good'}"><span class="rp-vis-label">Fill Rate &amp; Peak Hub</span><span class="rp-vis-val">${formatPct(pm.serviceLevelPct, 1)} · ${formatPct(fp.constraints.peakHubUtilPct, 0)} DC</span><span class="rp-vis-sub">CO₂e ${formatTons(pm.co2Tonnes, 1)}</span></div>
        <div class="rp-vis-metric ${topB?.shadowPriceEur > 0 ? 'is-warn' : ''}"><span class="rp-vis-label">Top Bottleneck &amp; Shadow €</span><span class="rp-vis-val" style="font-size:0.85rem">${escapeHtml(neckTxt)}</span><span class="rp-vis-sub">Late-Churn ${formatCompactEur(fp.constraints.lateChurnTaxEur || 0, 1)}</span></div>
        <div class="rp-vis-metric ${kaBreach ? 'is-risk' : 'is-good'}"><span class="rp-vis-label">Key-Account 95% OTIF</span><span class="rp-vis-val" style="font-size:0.86rem">${kaBreach ? `SLA Breach (-${formatCompactEur(slaEur, 1)})` : '95% OTIF Met (€0)'}</span><span class="rp-vis-sub">Balanced Score ${pm.balancedScore.toFixed(1)}</span></div>
      </div>
      <div class="rp-peer-list">${peerRows}</div>
    </div>`;
  }
  return `<div class="rp-kpi-hero">
      <div class="lever-top"><span class="mp-eyebrow">Your Departmental Scorecard</span><span class="badge badge-good">${escapeHtml(kpi.valueText || '')}</span></div>
      <div class="rp-kpi-score">Local Role KPI: ${kpi.score} / 100 · ${escapeHtml(kpi.label)}</div>
      <div class="meter-track"><div class="meter-fill ${meterCls}" style="width:${Math.max(4, Math.min(100, kpi.score))}%"></div></div>
      <p class="rp-kpi-hint">${escapeHtml(kpi.incentiveHint || '')}</p>
    </div>
    <div class="rp-metrics-grid">${visCards}</div>${lowerHtml}`;
}

export function patchRoleplayTelemetry(rootEl, { game, activeSeatId, localPatch = {}, fogActive = false, peerDrafts = {}, labelPack = null } = {}) {
  const telEl = rootEl?.querySelector?.('#rp-telemetry-host');
  if (!telEl || !game || !activeSeatId) return;
  rootEl._rpPeerDrafts = peerDrafts;
  const signals = buildSiloVisibleSignals(activeSeatId, game, localPatch, { fogActive, peerDrafts });
  telEl.innerHTML = buildRightTelemetryHtml(signals, game, activeSeatId, peerDrafts, labelPack);
}

export function renderRoleplayWorkbench(rootEl, ctx = {}) {
  if (!rootEl || !ctx.game) return;
  const { game, room = null } = ctx;
  const isFashion = game.domainId === 'fashion_house';
  const labelPack = ctx.labelPack || null;
  const seatMap = getRoleplaySeatsForDomain(game.domainId);
  const monthIdx = Math.min(11, Math.max(0, Number(game.monthIndex) || 0)), monthName = (game.monthNames || MONTH_NAMES)[monthIdx] || 'Jan';
  const isSolo = Boolean(ctx.isSolo ?? !room), selfId = ctx.selfId || ctx.playerId || '';
  const isHost = Boolean(ctx.isHost ?? (isSolo || (selfId && room?.hostPlayerId === selfId)));
  const derivedOwned = !isSolo && room?.seats && selfId ? SEAT_IDS.filter((id) => room.seats[id] === selfId) : [];
  const selfSeatIds = Array.isArray(ctx.selfSeatIds) && ctx.selfSeatIds.length ? ctx.selfSeatIds : (derivedOwned.length ? derivedOwned : [ctx.activeSeatId || 'sales']);
  const activeSeatId = SEAT_IDS.includes(ctx.activeSeatId) ? ctx.activeSeatId : (selfSeatIds[0] || 'sales');
  const seat = getSeatMeta(seatMap, activeSeatId, labelPack);

  const fogMode = ctx.fogMode ?? room?.config?.fogMode ?? 'workshop_arc';
  const fogOverride = ctx.fogOverride ?? room?.config?.fogOverride ?? null;
  const fogActive = typeof ctx.fogActive === 'boolean' ? ctx.fogActive : isFogActiveForMonth({ fogMode, fogOverride }, monthIdx);
  const holders = ctx.seatHolders || resolveSeatHolders(room, selfId, selfSeatIds, isSolo, fogActive);
  const lockedSet = new Set(Array.isArray(ctx.lockedSeats) ? ctx.lockedSeats : (room?.lockedSeats || []));
  const isOwned = isSolo || selfSeatIds.includes(activeSeatId);
  const seatLocked = Boolean(ctx.seatLocked ?? ctx.turnLocked ?? (!isOwned || lockedSet.has(activeSeatId)));
  const dis = seatLocked ? ' disabled' : '';

  const prevActive = typeof document !== 'undefined' && rootEl.contains(document.activeElement) ? document.activeElement : null;
  const wasResearchOpen = Boolean(rootEl.querySelector('.rp-research-details')?.open);
  const blindBudgetVeil = Boolean(rootEl._rpBlindBudgetVeil);
  const savedFocus = prevActive?.id ? {
    id: prevActive.id, start: typeof prevActive.selectionStart === 'number' ? prevActive.selectionStart : null,
    end: typeof prevActive.selectionEnd === 'number' ? prevActive.selectionEnd : null,
    rangeKey: prevActive.dataset?.rpRange || null, rangeVal: prevActive.type === 'range' ? Number(prevActive.value) : null,
  } : null;

  const baseDec = getDefaultMonthDecision(game), rawDraft = ctx.seatDraft || ctx.seatDrafts?.[activeSeatId] || {};
  const peerDrafts = ctx.peerDrafts || room?.publicRoleDrafts || room?.roleDrafts || {};
  const patch = { ...Object.fromEntries(seat.ownedKeys.map((k) => [k, baseDec[k]])), ...(ctx.localPatch || {}), ...(rawDraft.patch || {}) };
  if (isFashion && activeSeatId === 'portfolio') patch.skuClearancePct = Number(patch.skuClearancePct ?? baseDec.skuClearancePct ?? 0);
  if (isFashion && activeSeatId === 'logistics') patch.proactiveOffloadPct = Number(patch.proactiveOffloadPct ?? baseDec.proactiveOffloadPct ?? 0);
  if (savedFocus?.rangeKey && seat.ownedKeys.includes(savedFocus.rangeKey) && Number.isFinite(savedFocus.rangeVal)) patch[savedFocus.rangeKey] = savedFocus.rangeVal;
  let rationaleId = rawDraft.rationaleId ?? ctx.rationaleId ?? seat.rationales[0]?.id ?? '';
  let rationaleText = (prevActive?.id === 'rp-rationale-note' && prevActive.dataset?.rpSeat === activeSeatId && typeof prevActive.value === 'string')
    ? prevActive.value.slice(0, 72)
    : (rawDraft.rationaleText ?? ctx.rationaleText ?? (seat.rationales.find((r) => r.id === rationaleId)?.text || ''));
  let signals = ctx.signals || buildSiloVisibleSignals(activeSeatId, game, patch, { fogActive, peerDrafts });
  Object.assign(patch, signals.localPatch || {});
  const dept = resolveDeptContext(activeSeatId, game, baseDec, patch, signals);

  const modePill = isSolo ? '<span class="badge badge-cobalt">Solo RP</span>' : `<span class="mp-live-pill"><span class="mp-live-dot" aria-hidden="true"></span><span class="mp-mono">LIVE ${escapeHtml(room.roomCode)}</span></span>`;
  const tSec = ctx.countdownSec;
  const timerHtml = tSec !== null && tSec !== undefined && Number.isFinite(Number(tSec)) ? `<span class="mp-timer-pill tabular${tSec <= 10 ? ' is-risk' : tSec <= 20 ? ' is-warn' : ''}" id="mp-timer-pill">⏱ ${fmtTimer(tSec)}</span>` : '';
  const visPill = fogActive
    ? `<span class="rp-vis-pill is-fog" title="${isFashion ? 'Act I (AW Aug–Jan — Decoupled Planning): upstream &amp; downstream peer calls hidden' : 'Siloed Information Fog: upstream &amp; downstream peer calls are hidden'}">${isFashion ? '🔒 AW Decoupled Planning' : '🔒 Silo Fog'}</span>`
    : `<span class="rp-vis-pill is-clear" title="${isFashion ? 'Act II (SS Feb–Jul — Integrated IBP Control Tower): full end-to-end telemetry visible' : 'Integrated Control Tower: full end-to-end shadow prices, SLAs &amp; peer telemetry visible'}">${isFashion ? '🔓 Integrated IBP Control Tower' : '🔓 Control Tower'}</span>`;
  const act2Badge = (monthIdx >= 6 && !fogActive && fogMode === 'workshop_arc' && fogOverride !== 'fog')
    ? `<span class="badge badge-good rp-act2-badge" role="status" title="${isFashion ? 'Act II (SS Feb–Jul — Integrated IBP Control Tower) unlocked: silo blind spots lifted.' : 'Act II unlocked for Months 7–12: silo blind spots lifted with shared shadow prices, SLA exposure &amp; peer telemetry.'}">${isFashion ? '🔓 Act II (SS Feb–Jul)' : '🔓 Act II Unlocked'}</span>`
    : '';
  const fogBtn = (isSolo || isHost) ? `<button type="button" class="btn btn-sm" id="rp-toggle-fog">${fogActive ? '🔓 Lift Fog' : '🔒 Silo Fog'}</button>` : '';
  const forceBtn = (!isSolo && isHost && room?.phase === 'playing') ? '<button type="button" class="btn btn-sm btn-cobalt" id="rp-force-reveal">Reveal Now →</button>' : '';

  const stripHtml = SEAT_IDS.map((sid) => {
    const s = getSeatMeta(seatMap, sid, labelPack), h = holders[sid] || { isSelf: false, isAi: true, name: 'AI Silo', locked: true };
    const isAct = sid === activeSeatId, canSwitch = h.isSelf || (isSolo && Boolean(ctx.allowDirectSeatSwitch));
    const who = h.isSelf ? ' (You)' : (!h.isAi && h.name ? ` (${h.name})` : '');
    const stTxt = h.isAi ? 'AI' : (h.locked || lockedSet.has(sid)) ? 'Locked ✓' : 'Planning';
    const stCls = h.isAi ? 'is-ai' : (h.locked || lockedSet.has(sid)) ? 'is-locked' : 'is-plan';
    const inner = `<span class="rp-strip-name"><span class="rp-seat-num">${s.seatNum}</span><span class="rp-strip-title">${escapeHtml(s.shortTitle)}${escapeHtml(who)}</span></span><span class="rp-strip-state ${stCls}">${escapeHtml(stTxt)}</span>`;
    const cls = `rp-strip-card rp-seat-pill${isAct ? ' is-active' : ''}${h.isSelf ? ' is-owned' : ''}`, ttl = `${s.seatNum}. ${s.title} — ${h.name}`;
    return canSwitch ? `<button type="button" class="${cls}" data-rp-switch-seat="${escapeHtml(sid)}" aria-current="${isAct ? 'step' : 'false'}" title="${escapeHtml(ttl)}">${inner}</button>` : `<div class="${cls}" title="${escapeHtml(ttl)}">${inner}</div>`;
  }).join('');

  const shock = signals.shock;
  let shockHtml = '';
  if (shock) {
    const activeOpt = patch.shockOptionId || shock.options?.[0]?.id;
    const shockBody = activeSeatId === 'logistics'
      ? `<div class="shock-options">${shock.options.map((o) => `<button type="button" class="shock-option${o.id === activeOpt ? ' is-selected' : ''}" data-rp-shock-opt="${escapeHtml(o.id)}" aria-pressed="${o.id === activeOpt}"${dis}><strong style="font-size:0.82rem">${escapeHtml(o.label)}</strong><span style="font-size:0.8rem;color:var(--ink-secondary)">${escapeHtml(o.detail)}</span></button>`).join('')}</div>`
      : `<div class="rp-shock-note">${iconSvg('info', 14)} <span>Seat 4 (Logistics Director) owns the tactical lane response.</span></div>`;
    shockHtml = `<div class="shock-banner${shock.severity === 'risk' ? ' is-risk' : ''}" role="region" aria-label="Active supply chain shock"><div class="lever-top"><strong style="font-size:0.9rem;display:inline-flex;align-items:center;gap:6px">${iconSvg('alert', 15)} ${escapeHtml(shock.title)}</strong><span class="badge ${shock.severity === 'risk' ? 'badge-risk' : 'badge-warn'}">${escapeHtml(shock.badge)}</span></div><p style="font-size:0.8rem;line-height:1.3">${escapeHtml(shock.summary)}</p>${shockBody}</div>`;
  }

  const sc = dept.seatCtx, rn = dept.resNote;
  const ctxStripHtml = sc ? `<div class="rp-context-strip"><div class="rp-ctx-top"><span class="rp-ctx-headline">${escapeHtml(sc.headline)} · <span class="mp-label-sub">${escapeHtml(sc.horizonCue)}</span></span>${rn ? `<details class="rp-research-details"${wasResearchOpen ? ' open' : ''}><summary title="${escapeHtml(`${rn.shortTitle} (${rn.citation})`)}">? Research</summary><div class="rp-research-note"><strong>${escapeHtml(rn.shortTitle)} (${escapeHtml(rn.citation)}):</strong> ${escapeHtml(rn.summary)} <strong>Practice:</strong> ${escapeHtml(rn.implication)}</div></details>` : ''}</div><span class="rp-ctx-guard">${escapeHtml(sc.guardrail)}</span></div>` : '';
  const chipBtns = seat.rationales.map((r) => `<button type="button" class="rp-intent-chip${rationaleId === r.id ? ' is-active' : ''}" data-rp-rationale="${escapeHtml(r.id)}" aria-pressed="${rationaleId === r.id}"${dis}>${escapeHtml(r.label)}</button>`).join('');
  const lockLbl = !isOwned ? 'Peer / AI Functional Seat' : seatLocked ? '✓ Locked In — Waiting...' : `Lock In ${seat.shortTitle} Call →`;

  rootEl.innerHTML = `<div class="rp-shell">
    <header class="rp-table-bar" aria-label="Role-Play cycle and visibility controls">
      <div class="rp-bar-cluster"><h1 class="rp-cycle-title">${escapeHtml(game.scenario.name)} · ${monthName} (M${monthIdx + 1}/12)</h1>${modePill}${timerHtml}${visPill}${act2Badge}</div>
      <div class="rp-bar-cluster">${buildLastMonthChip(ctx.lastMonthResult || game.monthResults?.at(-1) || null)}${fogBtn}<button type="button" class="btn btn-sm" id="rp-open-lobby">${isSolo ? 'Swap Seat' : 'Invite / Seats'}</button>${forceBtn}<button type="button" class="btn btn-sm mp-btn-danger" id="rp-exit-btn">Exit</button></div>
    </header>
    <div class="rp-cycle-band">${buildMonthTrackHtml(game)}<nav class="rp-seats-strip" aria-label="5-Seat IBP cycle status">${stripHtml}</nav></div>
    ${shockHtml}
    <div class="rp-workbench-grid">
      <section class="card rp-seat-card" aria-label="Your functional seat and levers">
        <div class="card-head" style="margin-bottom:0"><h2 class="card-title" style="font-size:1rem">Seat ${seat.seatNum} · ${escapeHtml(seat.title)}</h2><span class="badge badge-cobalt">IBP Stage ${seat.stageNum}</span></div>
        <div class="rp-mandate-strip"><span class="rp-mandate-eyebrow">Mandate</span><span class="rp-mandate-text">${escapeHtml(seat.mandate)}</span></div>
        ${ctxStripHtml}
        <div class="rp-controls-stack">${buildSeatControlsHtml(activeSeatId, patch, signals, dept, dis, blindBudgetVeil, isFashion, labelPack)}</div>
        <div class="rp-action-dock">
          <div class="rp-rationale-inline" role="group" aria-label="Role intent presets"><span class="rp-why-tag">Why:</span>${chipBtns}</div>
          <div class="rp-dock-submit-row">
            <label class="sr-only" for="rp-rationale-note">Optional rationale note (max 72 characters)</label>
            <input id="rp-rationale-note" data-rp-seat="${escapeHtml(activeSeatId)}" class="field-input rp-note-input" type="text" maxlength="72" placeholder="Optional 72-char note for Month-End Reveal..." value="${escapeHtml(rationaleText)}"${dis} />
            <button type="button" class="btn btn-primary rp-lock-cta" id="rp-lock-seat-btn"${seatLocked ? ' disabled' : ''}>${escapeHtml(lockLbl)}</button>
          </div>
        </div>
      </section>
      <aside class="card rp-intel-card" id="rp-telemetry-host" aria-label="Functional scorecard and visibility telemetry">${buildRightTelemetryHtml(signals, game, activeSeatId, peerDrafts, labelPack)}</aside>
    </div>
  </div>`;

  rootEl._rpPeerDrafts = peerDrafts;
  const emitDraft = (rerenderFull = false) => {
    const livePeers = rootEl._rpPeerDrafts || peerDrafts;
    signals = buildSiloVisibleSignals(activeSeatId, game, patch, { fogActive, peerDrafts: livePeers });
    const payload = { seatId: activeSeatId, patch: { ...patch }, rationaleId, rationaleText };
    ctx.onPatchChange?.(payload.patch, activeSeatId);
    ctx.onDraftChange?.(payload);
    if (rerenderFull) renderRoleplayWorkbench(rootEl, { ...ctx, peerDrafts: livePeers, seatDraft: payload, signals });
    else { const telEl = rootEl.querySelector('#rp-telemetry-host'); if (telEl) telEl.innerHTML = buildRightTelemetryHtml(signals, game, activeSeatId, livePeers, labelPack); }
  };

  rootEl.querySelector('#rp-toggle-fog')?.addEventListener('click', () => ctx.onToggleFog?.(fogActive ? 'clear' : 'fog', !fogActive));
  rootEl.querySelector('#rp-blind-budget-veil')?.addEventListener('change', (e) => {
    rootEl._rpBlindBudgetVeil = Boolean(e.target.checked);
    renderRoleplayWorkbench(rootEl, { ...ctx, peerDrafts: rootEl._rpPeerDrafts || peerDrafts, seatDraft: { seatId: activeSeatId, patch: { ...patch }, rationaleId, rationaleText }, signals });
  });
  rootEl.querySelector('#rp-open-lobby')?.addEventListener('click', () => ctx.onOpenLobby?.());
  rootEl.querySelector('#rp-force-reveal')?.addEventListener('click', () => ctx.onForceReveal?.());
  rootEl.querySelector('#rp-exit-btn')?.addEventListener('click', () => ctx.onExitRoleplay?.());
  rootEl.querySelector('#mc-reopen-last')?.addEventListener('click', () => ctx.onInspectMonth?.(ctx.lastMonthResult?.monthIdx ?? (game.monthResults.length - 1)));
  rootEl.querySelectorAll('[data-open-month]').forEach((b) => b.addEventListener('click', () => ctx.onInspectMonth?.(Number(b.dataset.openMonth))));
  rootEl.querySelectorAll('[data-rp-switch-seat]').forEach((b) => b.addEventListener('click', () => ctx.onSelectSeat?.(b.dataset.rpSwitchSeat)));

  if (!seatLocked) {
    rootEl.querySelectorAll('[data-rp-range]').forEach((inp) => inp.addEventListener('input', (e) => {
      const key = inp.dataset.rpRange;
      const minAttr = Number(inp.min);
      const rawV = Number(e.target.value);
      const v = Number.isFinite(minAttr) ? Math.max(minAttr, rawV) : rawV;
      if (v !== rawV) e.target.value = String(v);
      patch[key] = v;
      const lbl = rootEl.querySelector(`#rp-val-${key}`);
      if (lbl) lbl.textContent = formatRangeVal(key, v, game.domainId);
      emitDraft(false);
    }));
    rootEl.querySelector('#rp-toggle-autoDebias')?.addEventListener('change', (e) => { patch.autoDebias = Boolean(e.target.checked); emitDraft(true); });
    rootEl.querySelectorAll('[data-rp-choice]').forEach((btn) => btn.addEventListener('click', () => {
      const k = btn.dataset.rpChoice, val = btn.dataset.rpVal;
      patch[k] = k === 'opsResponseId' ? (!val || patch.opsResponseId === val ? null : val)
        : (k === 'skuClearancePct' || k === 'proactiveOffloadPct' ? Number(val) : val);
      emitDraft(true);
    }));
    rootEl.querySelectorAll('[data-rp-shock-opt]').forEach((btn) => btn.addEventListener('click', () => { patch.shockOptionId = btn.dataset.rpShockOpt; emitDraft(true); }));
    rootEl.querySelectorAll('[data-rp-prio]').forEach((inp) => {
      const tid = inp.dataset.rpPrio;
      inp.addEventListener('input', (e) => {
        const v = Math.round(Number(e.target.value));
        patch.customerPolicy = 'custom';
        patch.customerPriorities = { ...DEFAULT_CUSTOMER_PRIORITIES, ...(patch.customerPriorities || {}), [tid]: v };
        const lbl = rootEl.querySelector(`#rp-prio-val-${tid}`);
        if (lbl) lbl.textContent = String(v);
        emitDraft(false);
      });
      inp.addEventListener('change', () => emitDraft(true));
    });
    rootEl.querySelectorAll('[data-rp-rationale]').forEach((btn) => btn.addEventListener('click', () => {
      rationaleId = btn.dataset.rpRationale;
      rationaleText = seat.rationales.find((r) => r.id === rationaleId)?.text || rationaleText;
      ctx.onRationaleChange?.({ seatId: activeSeatId, rationaleId, rationaleText });
      emitDraft(true);
    }));
    rootEl.querySelector('#rp-rationale-note')?.addEventListener('input', (e) => {
      rationaleText = e.target.value.slice(0, 72);
      const payload = { seatId: activeSeatId, patch: { ...patch }, rationaleId, rationaleText };
      ctx.onRationaleChange?.({ seatId: activeSeatId, rationaleId, rationaleText });
      ctx.onDraftChange?.(payload);
    });
    rootEl.querySelector('#rp-lock-seat-btn')?.addEventListener('click', () => {
      (ctx.onLockSeat || ctx.onSubmitSeat || ctx.onCommitSeat)?.({ seatId: activeSeatId, patch: { ...patch }, rationaleId, rationaleText });
    });
  }
  if (savedFocus) {
    const nextEl = rootEl.querySelector(`#${savedFocus.id}`);
    if (nextEl && !nextEl.disabled) {
      nextEl.focus({ preventScroll: true });
      if (savedFocus.start !== null && typeof nextEl.setSelectionRange === 'function') {
        try { nextEl.setSelectionRange(savedFocus.start, savedFocus.end ?? savedFocus.start); } catch { /* ignore non-text inputs */ }
      }
    }
  }
}
