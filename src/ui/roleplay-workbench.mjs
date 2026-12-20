/**
 * ChainCraft — 5-Seat Functional Role-Play IBP Turn Workbench
 * Dedicated asymmetric turn screen for Solo + 4 AI Silos and Live Multiplayer Role-Play tables.
 */

import { ALLOCATION_POLICY_CATALOG, CUSTOMER_TIERS, DEFAULT_CUSTOMER_PRIORITIES } from '../engine/customer-cts.mjs';
import { MODEL_CATALOG } from '../engine/forecast-models.mjs';
import { MARKDOWN_ACTIONS, MONTH_NAMES, getDefaultMonthDecision } from '../engine/ibp-cycle.mjs';
import { NPI_CATALOG, NPI_GATES, PREPACK_CATALOG, PREPACK_MODES } from '../engine/portfolio-engine.mjs';
import {
  ROLEPLAY_SEATS, SEAT_IDS, buildSiloVisibleSignals, isFogActiveForMonth, pickAiSiloDecision,
} from '../engine/roleplay-silos.mjs';
import {
  escapeHtml, formatCompactEur, formatEur, formatPct, formatSignedEur, formatTons, formatUnits,
} from './format.mjs';
import { iconSvg } from './icons.mjs';
import { buildLastMonthChip } from './month-close.mjs';
import { formatSeatPatchSummary } from './roleplay-reveal.mjs';
import { buildMonthTrackHtml } from './run-sessions.mjs';

const OPS_OPTIONS = Object.freeze([
  { id: '', label: 'Hold Standard Schedule', sub: '0 overtime spend · hard cap at regular shift capacity' },
  { id: 'overtime_3pl', label: 'Approve Overtime & 3PL', sub: 'Unlock weekend shifts & overflow space to protect fill' },
  { id: 'rebalance_smooth', label: 'Rebalance & Pull-Forward', sub: 'Shift North→Central DC load & smooth early production' },
  { id: 'air_nearshore', label: 'Air-Chase & Nearshore Flex', sub: 'Fast transit bridge at higher freight & CO₂e cost' },
  { id: 'ration_defer', label: 'Ops Pushback: Ration & Defer', sub: 'Cap plant OpEx by rationing wholesale & promo volume' },
]);

const fmtTimer = (secRaw) => {
  const s = Math.max(0, Math.ceil(Number(secRaw) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function resolveSeatHolders(room, selfId, selfSeatIds, isSolo, fogActive) {
  const byId = new Map((room?.players || []).map((p) => [p.playerId, p]));
  const locked = new Set(room?.lockedSeats || []);
  const selfSet = new Set(selfSeatIds);
  const aiLbl = fogActive ? 'AI Silo' : 'AI Tower';
  return Object.fromEntries(SEAT_IDS.map((sid) => {
    if (isSolo) {
      const isMe = selfSet.has(sid);
      return [sid, { isSelf: isMe, isAi: !isMe, name: isMe ? 'You' : aiLbl, locked: !isMe }];
    }
    const ownerId = room?.seats?.[sid] || null;
    const p = ownerId ? byId.get(ownerId) : null;
    const isMe = Boolean(selfId && ownerId === selfId) || selfSet.has(sid);
    return [sid, {
      isSelf: isMe, isAi: !ownerId,
      name: isMe ? (p?.name || 'You') : (p ? p.name : aiLbl),
      locked: !ownerId ? true : locked.has(sid),
    }];
  }));
}

function formatRangeVal(key, v) {
  if (key === 'tailCutPct') return `${v}% cut · ${formatUnits(1200 - Math.round((1200 * v) / 100))} SKUs`;
  if (key === 'salesWeightPct') return `${v}% Sales / ${100 - v}% Stat`;
  if (key === 'pullForwardPct') return `${v}% pre-built`;
  if (key === 'airChasePct') return `${v}% expedited air`;
  return `${v > 0 ? '+' : ''}${v}% shift`;
}

function renderSlider(key, label, val, min, max, step, help, dis) {
  return `<div class="rp-ctrl-group"><div class="lever-item">
    <div class="lever-top"><label class="lever-label" for="rp-range-${key}">${label}</label><span class="lever-val tabular" id="rp-val-${key}">${formatRangeVal(key, val)}</span></div>
    <input id="rp-range-${key}" data-rp-range="${key}" type="range" min="${min}" max="${max}" step="${step}" value="${val}"${dis} />
    ${help ? `<p class="lever-help">${help}</p>` : ''}
  </div></div>`;
}

function buildSeatControlsHtml(seatId, patch, signals, dis) {
  if (seatId === 'portfolio') {
    const cut = Math.round(Number(patch.tailCutPct) || 0);
    const npiCards = NPI_GATES.map((gid) => {
      const m = NPI_CATALOG[gid], sel = (patch.npiGate || 'full_launch') === gid;
      return `<button type="button" class="rp-opt-btn${sel ? ' is-selected' : ''}" data-rp-choice="npiGate" data-rp-val="${escapeHtml(gid)}" aria-pressed="${sel}"${dis}><strong>${escapeHtml(m.shortLabel)}</strong><span>Hero ${Math.round(m.heroDemandMult * 100)}% · Mat ${Math.round(m.tier2MaterialMult * 100)}%</span></button>`;
    }).join('');
    const packBtns = PREPACK_MODES.map((pid) => {
      const m = PREPACK_CATALOG[pid], sel = (patch.prepackRatio || 'balanced_packs') === pid;
      return `<button type="button" class="seg-btn${sel ? ' is-active' : ''}" data-rp-choice="prepackRatio" data-rp-val="${escapeHtml(pid)}" aria-pressed="${sel}"${dis}>${escapeHtml(m.shortLabel)} (${m.pickLaborMult.toFixed(2)}×)</button>`;
    }).join('');
    return `${renderSlider('tailCutPct', 'Long-Tail SKU Rationalization (0–35%)', cut, 0, 35, 1, '12–20% Pareto sweet spot removes low-velocity tail noise while retaining &gt;97% demand via halo substitution.', dis)}
      <div class="rp-ctrl-group"><span class="lever-label">NPI / Hero Capsule Launch Gate</span><div class="rp-option-grid is-3" role="group" aria-label="NPI Launch Gate">${npiCards}</div></div>
      <div class="rp-ctrl-group"><span class="lever-label">Master-Carton Pre-Pack Mode</span><div class="seg-group" role="group" aria-label="Pre-pack standardization">${packBtns}</div></div>`;
  }
  if (seatId === 'sales') {
    const models = signals.arena?.models || Object.values(MODEL_CATALOG);
    const recId = signals.arena?.recommendedModelId || 'ensemble';
    const curModel = patch.modelId || recId, wt = Math.round(Number(patch.salesWeightPct ?? 40));
    const mdlBtns = models.map((m) => {
      const sel = m.id === curModel;
      const wapeTxt = Number.isFinite(m.effectiveWapePct ?? m.wapePct) ? `WAPE ${formatPct(m.effectiveWapePct ?? m.wapePct, 1)}` : '';
      return `<button type="button" class="rp-opt-btn${sel ? ' is-selected' : ''}" data-rp-choice="modelId" data-rp-val="${escapeHtml(m.id)}" aria-pressed="${sel}"${dis}><strong>${escapeHtml(m.shortName || m.name)}${m.id === recId ? ' ★' : ''}</strong><span>${escapeHtml(wapeTxt)}</span></button>`;
    }).join('');
    const mdBtns = Object.values(MARKDOWN_ACTIONS).map((md) => {
      const sel = (patch.markdownAction || 'hold') === md.id;
      return `<button type="button" class="seg-btn${sel ? ' is-active' : ''}" data-rp-choice="markdownAction" data-rp-val="${escapeHtml(md.id)}" aria-pressed="${sel}"${dis}>${escapeHtml(md.label)}</button>`;
    }).join('');
    return `<div class="rp-ctrl-group"><span class="lever-label">Statistical Baseline Model (★ = Lowest Backtest WAPE)</span><div class="rp-option-grid is-3" role="group" aria-label="Statistical forecast model">${mdlBtns}</div></div>
      ${renderSlider('salesWeightPct', 'Consensus Weight on Field Sales', wt, 0, 100, 5, '', dis)}
      <label class="toggle-row" for="rp-toggle-autoDebias"><input id="rp-toggle-autoDebias" type="checkbox" ${patch.autoDebias ? 'checked' : ''}${dis} /><span class="toggle-copy"><strong>Auto-Debias Governance</strong><span>Clips chronic sales optimism while keeping verified commercial signals.</span></span></label>
      <div class="rp-ctrl-group"><span class="lever-label">Pricing &amp; Markdown Stance</span><div class="seg-group" role="group" aria-label="Pricing and markdown stance">${mdBtns}</div></div>`;
  }
  if (seatId === 'operations') {
    const curOps = patch.opsResponseId || '', pf = Math.round(Number(patch.pullForwardPct) || 0);
    const opsCards = OPS_OPTIONS.map((o) => {
      const sel = curOps === o.id;
      return `<button type="button" class="rp-opt-btn${sel ? ' is-selected' : ''}" data-rp-choice="opsResponseId" data-rp-val="${escapeHtml(o.id)}" aria-pressed="${sel}"${dis}><strong>${escapeHtml(o.label)}</strong><span>${escapeHtml(o.sub)}</span></button>`;
    }).join('');
    return `<div class="rp-ctrl-group"><span class="lever-label">Manufacturing &amp; Capacity Response</span><div class="rp-option-grid" role="group" aria-label="Operations capacity response">${opsCards}</div></div>
      ${renderSlider('pullForwardPct', 'Peak Pull-Forward Production (0–30%)', pf, 0, 30, 2, 'Advances upcoming peak load into earlier mill slots to flatten bottlenecks and reduce frozen churn.', dis)}`;
  }
  if (seatId === 'logistics') {
    const air = Math.round(Number(patch.airChasePct) || 0), hub = Math.round(Number(patch.hubShiftPct) || 0);
    const shockNote = signals.shock
      ? `Active transit disruption: ${signals.shock.title} — select your lane response in the alert banner above.`
      : 'No acute transit shock this month — standard ocean & regional DC routing active.';
    return `${renderSlider('airChasePct', 'Air-Chase Expedite Share (0–40%)', air, 0, 40, 1, 'Instant same-month arrival at €5.50/u &amp; 9.12 kg CO₂e/u (20× ocean emissions).', dis)}
      ${renderSlider('hubShiftPct', 'Regional DC Rebalance (North → Central)', hub, -30, 40, 2, 'Diverts inbound containers from North Hub toward Central Hub to prevent &gt;95% dock saturation.', dis)}
      <div class="rp-ctrl-group"><span class="lever-help">${escapeHtml(shockNote)}</span></div>`;
  }
  const pol = patch.customerPolicy || 'fair_share';
  const prios = { ...DEFAULT_CUSTOMER_PRIORITIES, ...(patch.customerPriorities || {}) };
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

function buildRightTelemetryHtml(signals, game, activeSeatId, peerDrafts) {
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
    const neckTxt = topB && (topB.shadowPriceEur > 0 || topB.utilPct >= 90)
      ? `${topB.shortLabel || topB.label} (${formatPct(topB.utilPct, 0)} · ${formatEur(topB.shadowPriceEur, 2)}/u)`
      : 'All 5 Slack (€0.00/u)';
    const kaBreach = fp.customerAllocation?.totals?.keyAccountSlaBreached;
    const slaEur = Math.round(fp.customerAllocation?.totals?.slaChargebackEur || 0);
    const ebtVsBot = pm.ebtEur - (fp.botPreview?.ebtEur || 0);
    const peerRows = SEAT_IDS.filter((id) => id !== activeSeatId).map((id) => {
      const s = ROLEPLAY_SEATS[id], raw = peerDrafts?.[id];
      const pPatch = raw ? (raw.patch || raw) : pickAiSiloDecision(id, game, { fogActive: false }).patch;
      return `<div class="rp-peer-row"><strong>${s.seatNum}. ${escapeHtml(s.shortTitle)} <span class="mp-label-sub">(${raw ? 'Live Peer Draft' : 'AI Tower Sync'})</span></strong><span>${escapeHtml(formatSeatPatchSummary(id, pPatch))}</span></div>`;
    }).join('');
    lowerHtml = `<div class="rp-tower-panel">
      <div class="lever-top"><h3 class="card-title">🔓 Live End-to-End Control Tower Telemetry</h3><span class="badge ${ebtVsBot >= 0 ? 'badge-good' : 'badge-cobalt'}">${formatSignedEur(ebtVsBot)} vs OR Bot</span></div>
      <div class="rp-metrics-grid">
        <div class="rp-vis-metric is-good"><span class="rp-vis-label">Enterprise Proj. EBT</span><span class="rp-vis-val">${formatCompactEur(pm.ebtEur, 2)}</span><span class="rp-vis-sub">OR Bot ${formatCompactEur(fp.botPreview?.ebtEur || 0, 2)}</span></div>
        <div class="rp-vis-metric ${pm.serviceLevelPct < 94 ? 'is-warn' : 'is-good'}"><span class="rp-vis-label">Fill Rate &amp; Peak Hub</span><span class="rp-vis-val">${formatPct(pm.serviceLevelPct, 1)} · ${formatPct(fp.constraints.peakHubUtilPct, 0)} DC</span><span class="rp-vis-sub">CO₂e ${formatTons(pm.co2Tonnes, 1)}</span></div>
        <div class="rp-vis-metric ${topB?.shadowPriceEur > 0 ? 'is-warn' : ''}"><span class="rp-vis-label">Top Bottleneck &amp; Shadow €</span><span class="rp-vis-val" style="font-size:0.86rem">${escapeHtml(neckTxt)}</span><span class="rp-vis-sub">Late-Churn ${formatCompactEur(fp.constraints.lateChurnTaxEur || 0, 1)}</span></div>
        <div class="rp-vis-metric ${kaBreach ? 'is-risk' : 'is-good'}"><span class="rp-vis-label">Key-Account 95% OTIF</span><span class="rp-vis-val" style="font-size:0.88rem">${kaBreach ? `SLA Breach (-${formatCompactEur(slaEur, 1)})` : '95% OTIF Met (€0)'}</span><span class="rp-vis-sub">Balanced Score ${pm.balancedScore.toFixed(1)}</span></div>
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

export function patchRoleplayTelemetry(rootEl, { game, activeSeatId, localPatch = {}, fogActive = false, peerDrafts = {} } = {}) {
  const telEl = rootEl?.querySelector?.('#rp-telemetry-host');
  if (!telEl || !game || !activeSeatId) return;
  rootEl._rpPeerDrafts = peerDrafts;
  const signals = buildSiloVisibleSignals(activeSeatId, game, localPatch, { fogActive, peerDrafts });
  telEl.innerHTML = buildRightTelemetryHtml(signals, game, activeSeatId, peerDrafts);
}

export function renderRoleplayWorkbench(rootEl, ctx = {}) {
  if (!rootEl || !ctx.game) return;
  const { game, room = null } = ctx;
  const monthIdx = Math.min(11, Math.max(0, Number(game.monthIndex) || 0));
  const monthName = MONTH_NAMES[monthIdx] || 'Jan';
  const isSolo = Boolean(ctx.isSolo ?? !room);
  const selfId = ctx.selfId || ctx.playerId || '';
  const isHost = Boolean(ctx.isHost ?? (isSolo || (selfId && room?.hostPlayerId === selfId)));
  const derivedOwned = !isSolo && room?.seats && selfId ? SEAT_IDS.filter((id) => room.seats[id] === selfId) : [];
  const selfSeatIds = Array.isArray(ctx.selfSeatIds) && ctx.selfSeatIds.length
    ? ctx.selfSeatIds
    : (derivedOwned.length ? derivedOwned : [ctx.activeSeatId || 'sales']);
  const activeSeatId = SEAT_IDS.includes(ctx.activeSeatId) ? ctx.activeSeatId : (selfSeatIds[0] || 'sales');
  const seat = ROLEPLAY_SEATS[activeSeatId] || ROLEPLAY_SEATS.sales;

  const fogMode = ctx.fogMode ?? room?.config?.fogMode ?? 'workshop_arc';
  const fogOverride = ctx.fogOverride ?? room?.config?.fogOverride ?? null;
  const fogActive = typeof ctx.fogActive === 'boolean' ? ctx.fogActive : isFogActiveForMonth({ fogMode, fogOverride }, monthIdx);
  const holders = ctx.seatHolders || resolveSeatHolders(room, selfId, selfSeatIds, isSolo, fogActive);
  const lockedSet = new Set(Array.isArray(ctx.lockedSeats) ? ctx.lockedSeats : (room?.lockedSeats || []));
  const isOwned = isSolo || selfSeatIds.includes(activeSeatId);
  const seatLocked = Boolean(ctx.seatLocked ?? ctx.turnLocked ?? (!isOwned || lockedSet.has(activeSeatId)));
  const dis = seatLocked ? ' disabled' : '';

  const prevActive = typeof document !== 'undefined' && rootEl.contains(document.activeElement) ? document.activeElement : null;
  const savedFocus = prevActive?.id ? {
    id: prevActive.id,
    start: typeof prevActive.selectionStart === 'number' ? prevActive.selectionStart : null,
    end: typeof prevActive.selectionEnd === 'number' ? prevActive.selectionEnd : null,
  } : null;

  const baseDec = getDefaultMonthDecision(game);
  const rawDraft = ctx.seatDraft || ctx.seatDrafts?.[activeSeatId] || {};
  const peerDrafts = ctx.peerDrafts || room?.publicRoleDrafts || room?.roleDrafts || {};
  const patch = { ...Object.fromEntries(seat.ownedKeys.map((k) => [k, baseDec[k]])), ...(ctx.localPatch || {}), ...(rawDraft.patch || {}) };
  let rationaleId = rawDraft.rationaleId ?? ctx.rationaleId ?? seat.rationales[0]?.id ?? '';
  let rationaleText = (prevActive?.id === 'rp-rationale-note' && prevActive.dataset?.rpSeat === activeSeatId && typeof prevActive.value === 'string')
    ? prevActive.value.slice(0, 72)
    : (rawDraft.rationaleText ?? ctx.rationaleText ?? (seat.rationales.find((r) => r.id === rationaleId)?.text || ''));
  let signals = ctx.signals || buildSiloVisibleSignals(activeSeatId, game, patch, { fogActive, peerDrafts });
  Object.assign(patch, signals.localPatch || {});

  const modePill = isSolo
    ? '<span class="badge badge-cobalt">Solo Role-Play</span>'
    : `<span class="mp-live-pill"><span class="mp-live-dot" aria-hidden="true"></span><span class="mp-mono">LIVE ROOM ${escapeHtml(room.roomCode)}</span></span>`;
  const tSec = ctx.countdownSec;
  const timerHtml = tSec !== null && tSec !== undefined && Number.isFinite(Number(tSec))
    ? `<span class="mp-timer-pill tabular${tSec <= 10 ? ' is-risk' : tSec <= 20 ? ' is-warn' : ''}" id="mp-timer-pill">⏱ ${fmtTimer(tSec)}</span>`
    : '';
  const visPill = fogActive
    ? '<span class="rp-vis-pill is-fog">🔒 Siloed Information Fog (Partial View)</span>'
    : '<span class="rp-vis-pill is-clear">🔓 Integrated Control Tower (Full Picture)</span>';
  const fogBtn = (isSolo || isHost) ? `<button type="button" class="btn btn-sm" id="rp-toggle-fog">${fogActive ? '🔓 Lift Silo Fog' : '🔒 Restore Silo Fog'}</button>` : '';
  const forceBtn = (!isSolo && isHost && room?.phase === 'playing') ? '<button type="button" class="btn btn-sm btn-cobalt" id="rp-force-reveal">Reveal Month Now →</button>' : '';

  const stripHtml = SEAT_IDS.map((sid) => {
    const s = ROLEPLAY_SEATS[sid], h = holders[sid] || { isSelf: false, isAi: true, name: 'AI Silo', locked: true };
    const isAct = sid === activeSeatId, canSwitch = h.isSelf || (isSolo && Boolean(ctx.allowDirectSeatSwitch));
    const badge = h.isAi ? `<span class="badge badge-neutral">${fogActive ? 'AI Silo' : 'AI Tower'}</span>`
      : (h.locked || lockedSet.has(sid)) ? '<span class="badge badge-good">Locked ✓</span>' : '<span class="badge badge-cobalt">Planning…</span>';
    const inner = `<div class="rp-strip-top"><span class="rp-strip-name"><span class="rp-seat-num">${s.seatNum}</span><span>${escapeHtml(s.shortTitle)}</span></span>${h.isSelf ? '<span class="mp-you-tag">(You)</span>' : ''}</div><div class="rp-strip-sub"><span class="rp-strip-holder">${escapeHtml(h.name)}</span>${badge}</div>`;
    const cls = `rp-strip-card${isAct ? ' is-active' : ''}${h.isSelf ? ' is-owned' : ''}`;
    return canSwitch
      ? `<button type="button" class="${cls}" data-rp-switch-seat="${escapeHtml(sid)}" aria-current="${isAct ? 'step' : 'false'}">${inner}</button>`
      : `<div class="${cls}">${inner}</div>`;
  }).join('');

  const act2Html = (monthIdx === 6 && !fogActive && fogMode === 'workshop_arc' && fogOverride !== 'fog')
    ? '<div class="rp-act2-banner" role="status">🔓 <strong>Act II: Control Tower Visibility Unlocked!</strong> Silo blind spots are lifted for Months 7–12 — watch how shared shadow prices and SLA visibility change your team\'s calls.</div>'
    : '';

  const shock = signals.shock;
  let shockHtml = '';
  if (shock) {
    const activeOpt = patch.shockOptionId || shock.options?.[0]?.id;
    const shockBody = activeSeatId === 'logistics'
      ? `<div class="shock-options">${shock.options.map((o) => `<button type="button" class="shock-option${o.id === activeOpt ? ' is-selected' : ''}" data-rp-shock-opt="${escapeHtml(o.id)}" aria-pressed="${o.id === activeOpt}"${dis}><strong style="font-size:0.82rem">${escapeHtml(o.label)}</strong><span style="font-size:0.8rem;color:var(--ink-secondary)">${escapeHtml(o.detail)}</span></button>`).join('')}</div>`
      : `<div class="rp-shock-note">${iconSvg('info', 14)} <span>Logistics &amp; Network Director owns the tactical transit response.</span></div>`;
    shockHtml = `<div class="shock-banner${shock.severity === 'risk' ? ' is-risk' : ''}" role="region" aria-label="Active supply chain shock"><div class="lever-top"><strong style="font-size:0.94rem;display:inline-flex;align-items:center;gap:7px">${iconSvg('alert', 16)} ${escapeHtml(shock.title)}</strong><span class="badge ${shock.severity === 'risk' ? 'badge-risk' : 'badge-warn'}">${escapeHtml(shock.badge)}</span></div><p style="font-size:0.83rem;line-height:1.42">${escapeHtml(shock.summary)}</p>${shockBody}</div>`;
  }

  const chipBtns = seat.rationales.map((r) => `<button type="button" class="rp-intent-chip${rationaleId === r.id ? ' is-active' : ''}" data-rp-rationale="${escapeHtml(r.id)}" aria-pressed="${rationaleId === r.id}"${dis}>${escapeHtml(r.label)}</button>`).join('');
  const lockLbl = !isOwned ? 'Peer / AI Functional Seat' : seatLocked ? '✓ Locked In — Waiting for Peers...' : `Lock In ${seat.shortTitle} Call →`;

  rootEl.innerHTML = `<div class="rp-shell">
    <header class="rp-table-bar" aria-label="Role-Play cycle and visibility controls">
      <div class="rp-bar-cluster"><h1 class="rp-cycle-title">${escapeHtml(game.scenario.name)} — ${monthName} (Month ${monthIdx + 1} / 12)</h1>${modePill}${timerHtml}${visPill}</div>
      <div class="rp-bar-cluster">${buildLastMonthChip(ctx.lastMonthResult || game.monthResults?.at(-1) || null)}${fogBtn}<button type="button" class="btn btn-sm" id="rp-open-lobby">${isSolo ? 'Swap Seat' : 'Invite / Seats'}</button>${forceBtn}<button type="button" class="btn btn-sm mp-btn-danger" id="rp-exit-btn">Exit Role-Play</button></div>
    </header>
    ${buildMonthTrackHtml(game)}
    <nav class="rp-seats-strip" aria-label="5-Seat IBP cycle status">${stripHtml}</nav>
    ${act2Html}${shockHtml}
    <div class="rp-workbench-grid">
      <section class="card rp-seat-card" aria-label="Your functional seat and levers">
        <div class="card-head" style="margin-bottom:0"><div style="display:flex;flex-direction:column;gap:2px"><span class="mp-eyebrow">Functional Role Assignment</span><h2 class="card-title" style="font-size:1.06rem">Seat ${seat.seatNum} · ${escapeHtml(seat.title)}</h2></div><span class="badge badge-cobalt">IBP Stage ${seat.stageNum}</span></div>
        <div class="rp-mandate-box"><span class="rp-mandate-eyebrow">Functional Bonus Mandate</span><p class="rp-mandate-text">${escapeHtml(seat.mandate)}</p></div>
        <div class="rp-controls-stack">${buildSeatControlsHtml(activeSeatId, patch, signals, dis)}</div>
        <div class="rp-rationale-box">
          <span class="lever-label">"Why I'm Making This Call" <span class="mp-label-sub">(Shared at Month-End Reveal)</span></span>
          <div class="rp-chip-row" role="group" aria-label="Role intent presets">${chipBtns}</div>
          <label class="sr-only" for="rp-rationale-note">Optional rationale note (max 72 characters)</label>
          <input id="rp-rationale-note" data-rp-seat="${escapeHtml(activeSeatId)}" class="field-input rp-note-input" type="text" maxlength="72" placeholder="Optional 72-char note for your cross-functional teammates..." value="${escapeHtml(rationaleText)}"${dis} />
        </div>
        <button type="button" class="btn btn-primary btn-lg rp-lock-cta" id="rp-lock-seat-btn"${seatLocked ? ' disabled' : ''}>${escapeHtml(lockLbl)}</button>
      </section>
      <aside class="card rp-intel-card" id="rp-telemetry-host" aria-label="Functional scorecard and visibility telemetry">${buildRightTelemetryHtml(signals, game, activeSeatId, peerDrafts)}</aside>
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
    else { const telEl = rootEl.querySelector('#rp-telemetry-host'); if (telEl) telEl.innerHTML = buildRightTelemetryHtml(signals, game, activeSeatId, livePeers); }
  };

  rootEl.querySelector('#rp-toggle-fog')?.addEventListener('click', () => ctx.onToggleFog?.(fogActive ? 'clear' : 'fog', !fogActive));
  rootEl.querySelector('#rp-open-lobby')?.addEventListener('click', () => ctx.onOpenLobby?.());
  rootEl.querySelector('#rp-force-reveal')?.addEventListener('click', () => ctx.onForceReveal?.());
  rootEl.querySelector('#rp-exit-btn')?.addEventListener('click', () => ctx.onExitRoleplay?.());
  rootEl.querySelector('#mc-reopen-last')?.addEventListener('click', () => ctx.onInspectMonth?.(ctx.lastMonthResult?.monthIdx ?? (game.monthResults.length - 1)));
  rootEl.querySelectorAll('[data-open-month]').forEach((b) => b.addEventListener('click', () => ctx.onInspectMonth?.(Number(b.dataset.openMonth))));
  rootEl.querySelectorAll('[data-rp-switch-seat]').forEach((b) => b.addEventListener('click', () => ctx.onSelectSeat?.(b.dataset.rpSwitchSeat)));

  if (!seatLocked) {
    rootEl.querySelectorAll('[data-rp-range]').forEach((inp) => inp.addEventListener('input', (e) => {
      const key = inp.dataset.rpRange, v = Number(e.target.value);
      patch[key] = v;
      const lbl = rootEl.querySelector(`#rp-val-${key}`);
      if (lbl) lbl.textContent = formatRangeVal(key, v);
      emitDraft(false);
    }));
    rootEl.querySelector('#rp-toggle-autoDebias')?.addEventListener('change', (e) => { patch.autoDebias = Boolean(e.target.checked); emitDraft(true); });
    rootEl.querySelectorAll('[data-rp-choice]').forEach((btn) => btn.addEventListener('click', () => {
      const k = btn.dataset.rpChoice;
      patch[k] = k === 'opsResponseId' && btn.dataset.rpVal === '' ? null : btn.dataset.rpVal;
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
