/**
 * ChainCraft — Mission Strip, Risk Radar, Month Track & Scoreboard UI Builders
 */

import { MONTH_NAMES } from '../engine/ibp-cycle.mjs';
import { getShockForMonth, rollFreshRunSeed } from '../engine/shocks.mjs';
import { buildChallengeUrl, copyShareUrlToClipboard, parseValidSeed } from './challenge-url.mjs';
import { escapeHtml, formatCompactEur, formatPct, formatTons } from './format.mjs';
import { iconSvg } from './icons.mjs';
import { buildLastMonthChip } from './month-close.mjs';

export function formatRunMonthLabel(game) {
  if (!game) return 'Jan';
  if (game.finished) return 'Done';
  const names = game.monthNames || MONTH_NAMES;
  return names[Math.max(0, Math.min(11, game.monthIndex))] || 'Jan';
}

export function buildRiskRadarPillHtml(game) {
  if (!game?.scenario || game.finished) return '';
  const mIdx = Math.max(0, Math.min(11, Number(game.monthIndex) || 0));
  const sc = game.scenario;
  const risk = sc.monthlyRiskProfile?.[mIdx] || null;
  const shock = getShockForMonth(sc, mIdx);
  if (!risk && !shock) return '';
  const regimeLbl = sc.marketRegime?.label || (sc.isBenchmarkSeed ? 'Benchmark Baseline' : 'Dynamic Macro');
  const threat = risk?.primaryThreat || shock?.title || 'Baseline window';
  const title = `${threat} · Regime: ${regimeLbl}`;
  if (shock) {
    const odds = Number.isFinite(Number(shock.probabilityPct))
      ? Math.round(shock.probabilityPct) : (risk ? Math.round(risk.riskPct) : null);
    const txt = odds !== null ? `Shock Hit (${odds}% odds)` : 'Shock Hit';
    return `<span class="risk-radar-pill is-high term-tap" data-term="risk_radar" role="button" tabindex="0" title="${escapeHtml(title)}" aria-label="Risk Radar: ${escapeHtml(txt)}. ${escapeHtml(title)}"><span class="status-dot" aria-hidden="true"></span><span>${escapeHtml(txt)}</span></span>`;
  }
  const pct = Math.round(Number(risk.riskPct) || 0);
  const lvl = risk.riskLevel === 'high' ? 'is-high' : risk.riskLevel === 'elevated' ? 'is-elevated' : 'is-low';
  const txt = `Odds: ${pct}% Risk`;
  return `<span class="risk-radar-pill ${lvl} term-tap" data-term="risk_radar" role="button" tabindex="0" title="${escapeHtml(title)}" aria-label="Risk Radar: ${escapeHtml(txt)}. ${escapeHtml(title)}"><span class="status-dot" aria-hidden="true"></span><span>${escapeHtml(txt)}</span></span>`;
}

export function buildMonthTrackHtml(game) {
  const names = game?.monthNames || MONTH_NAMES;
  const isFashion = game?.domainId === 'fashion_house';
  const pips = names.map((label, idx) => {
    const isGate = isFashion ? (idx === 5 || idx === 11) : (idx === 10 || idx === 11);
    const gateCls = isGate ? ' is-clearance-gate' : '';
    const gateNote = isGate ? (isFashion ? ' · Clearance Gate' : ' · Peak Close') : '';
    if (idx < game.monthIndex) {
      const hadShock = Boolean(game.scenario.shocksByMonth?.[idx]);
      return `<button type="button" class="month-pip is-done${hadShock ? ' is-shock' : ''}${gateCls}" data-open-month="${idx}" title="Click to inspect ${label} closing breakdown${gateNote}" aria-label="Inspect ${label} closing recap${gateNote}">${label}</button>`;
    }
    if (idx === game.monthIndex) {
      const hasShockNow = Boolean(game.scenario.shocksByMonth?.[idx]);
      return `<div class="month-pip is-current${hasShockNow ? ' is-shock' : ''}${gateCls}" title="${label}${hasShockNow ? ' — Shock event' : ''}${gateNote}" aria-label="${label} (current${hasShockNow ? ', shock event' : ''}${gateNote})">${label}</div>`;
    }
    const rp = game.scenario.monthlyRiskProfile?.[idx];
    const hiCls = rp?.riskLevel === 'high' ? ' is-high-risk' : '';
    const title = rp ? `${label} — ${Math.round(rp.riskPct)}% disruption risk (${rp.primaryThreat})${gateNote}` : `${label}${gateNote}`;
    const aria = rp ? `${label} (upcoming, ${Math.round(rp.riskPct)}% disruption risk${gateNote})` : `${label} (upcoming${gateNote})`;
    if (isGate || rp?.riskLevel === 'high') {
      const termId = isGate ? 'clearance_gate' : 'high_risk_month';
      return `<button type="button" class="month-pip${hiCls}${gateCls}" data-term="${termId}" title="${escapeHtml(title)} — tap to explain" aria-label="${escapeHtml(aria)}">${label}</button>`;
    }
    return `<div class="month-pip${hiCls}${gateCls}" title="${escapeHtml(title)}" aria-label="${escapeHtml(aria)}">${label}</div>`;
  }).join('');
  const legendHtml = `<div class="month-track-legend" aria-label="Calendar border legend">
    <span class="legend-chip"><span class="legend-swatch is-now"></span>Current</span>
    <span class="legend-chip term-tap" data-term="clearance_gate" role="button" tabindex="0"><span class="legend-swatch is-gate"></span>${isFashion ? 'Jan/Jul 140k Clearance Gate' : 'Nov–Dec Peak Close Gate'}</span>
    <span class="legend-chip term-tap" data-term="high_risk_month" role="button" tabindex="0"><span class="legend-swatch is-risk"></span>High Disruption Risk</span>
  </div>`;
  return `<div class="month-track" aria-label="12 month progress">${pips}</div>${legendHtml}`;
}

export function buildShockBannerHtml(shock, activeOptId) {
  if (!shock) return '';
  const opts = shock.options.map((o) => `<button type="button" class="shock-option ${o.id === activeOptId ? 'is-selected' : ''}" data-shock-opt="${escapeHtml(o.id)}" aria-pressed="${o.id === activeOptId}"><strong style="font-size:0.82rem">${escapeHtml(o.label)}</strong><span style="font-size:0.8rem;color:var(--ink-secondary)">${escapeHtml(o.detail)}</span></button>`).join('');
  const probBadge = typeof shock.probabilityPct === 'number' && Number.isFinite(shock.probabilityPct)
    ? `<span class="badge badge-neutral" title="Probabilistic disruption draw">${Math.round(shock.probabilityPct)}% risk roll</span>`
    : '';
  return `<div class="shock-banner ${shock.severity === 'risk' ? 'is-risk' : ''}" role="region" aria-label="Active supply chain shock"><div class="lever-top" style="flex-wrap:wrap;gap:8px"><strong style="font-size:0.96rem;display:inline-flex;align-items:center;gap:7px">${iconSvg('alert', 17)} ${escapeHtml(shock.title)}</strong><span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap"><span class="badge ${shock.severity === 'risk' ? 'badge-risk' : 'badge-warn'}">${escapeHtml(shock.badge)}</span>${probBadge}</span></div><p style="font-size:0.84rem;line-height:1.45">${escapeHtml(shock.summary)}</p><div class="shock-options">${opts}</div></div>`;
}

export function bindMetaBarEvents(rootEl, ui, {
  hasMidRunProgress, armConfirm, switchScenario, startRun, onReopenLast, onInspectMonth, onOpenMenu,
}) {
  rootEl.querySelectorAll('[data-scenario]').forEach((btn) => btn.addEventListener('click', () => switchScenario(btn.dataset.scenario)));
  rootEl.querySelectorAll('[data-open-month]').forEach((btn) => btn.addEventListener('click', () => onInspectMonth?.(Number(btn.dataset.openMonth))));
  rootEl.querySelector('#gm-open-menu')?.addEventListener('click', () => onOpenMenu?.());
  const seedInput = rootEl.querySelector('#gm-seed-input');
  const seedErr = rootEl.querySelector('#gm-seed-error');
  const setSeedErr = (msg) => {
    ui.seedError = msg;
    if (seedErr) { seedErr.textContent = msg; seedErr.hidden = !msg; }
    if (seedInput) { seedInput.setAttribute('aria-invalid', String(Boolean(msg))); seedInput.classList.toggle('is-invalid', Boolean(msg)); }
  };
  seedInput?.addEventListener('input', (e) => {
    if (!e.target.validity?.badInput && parseValidSeed(e.target.value) !== null) setSeedErr('');
  });
  seedInput?.addEventListener('change', (e) => {
    const parsed = e.target.validity?.badInput ? null : parseValidSeed(e.target.value);
    if (parsed === null) { e.target.value = String(ui.seed); setSeedErr(`Enter integer 1–99,999 (kept ${ui.seed}).`); return; }
    if (parsed === ui.seed) return;
    if (hasMidRunProgress() && !window.confirm(`Start a new run with seed ${parsed}? Your saved progress in ${formatRunMonthLabel(ui.game)} will reset.`)) {
      e.target.value = String(ui.seed);
      return;
    }
    startRun(ui.scenarioId, parsed);
  });
  rootEl.querySelector('#gm-shuffle')?.addEventListener('click', () => {
    if (hasMidRunProgress() && ui.confirmAction !== 'shuffle') { armConfirm('shuffle'); return; }
    startRun(ui.scenarioId, rollFreshRunSeed(ui.seed));
  });
  rootEl.querySelector('#gm-restart')?.addEventListener('click', () => {
    if (hasMidRunProgress() && ui.confirmAction !== 'restart') { armConfirm('restart'); return; }
    startRun(ui.scenarioId, ui.seed);
  });
  rootEl.querySelector('#gm-share-challenge')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const baseHref = typeof window !== 'undefined' ? window.location.href : 'http://localhost/';
    const shareUrl = buildChallengeUrl(baseHref, { scenarioId: ui.scenarioId, seed: ui.seed, depth: ui.depth });
    if (!shareUrl) return;
    const copied = await copyShareUrlToClipboard(shareUrl);
    if (btn && copied) {
      const prevTxt = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => { if (btn.isConnected) btn.textContent = prevTxt; }, 1600);
    }
  });
  rootEl.querySelector('#mc-reopen-last')?.addEventListener('click', onReopenLast);
  rootEl.querySelector('#gm-notice-dismiss')?.addEventListener('click', () => {
    ui.sessionNotice = '';
    rootEl.querySelector('#gm-session-notice')?.remove();
  });
}

export const bindMissionStrip = bindMetaBarEvents;

const CTS_PILL_LABELS = { pocket_margin_lp: 'CTS LP', sla_shield: 'SLA Shield', d2c_cash_first: 'D2C First', custom: 'CTS Custom' };

export function buildAdvActivePill(d = {}) {
  const tags = [];
  if ((Number(d.tailCutPct) || 0) > 0) tags.push(`-${Math.round(d.tailCutPct)}% SKUs`);
  if (d.npiGate && d.npiGate !== 'full_launch') tags.push(d.npiGate === 'phased_focus' ? 'NPI Phased' : 'NPI Deferred');
  if (d.prepackRatio && d.prepackRatio !== 'balanced_packs') tags.push(d.prepackRatio === 'strict_prepack' ? 'Pre-Pack' : 'Flex Eaches');
  if (d.customerPolicy && d.customerPolicy !== 'fair_share') tags.push(CTS_PILL_LABELS[d.customerPolicy] || 'CTS Rule');
  return tags.length ? `<span class="adv-active-pill" id="exec-adv-pill" title="Active 6-Stage IBP rules">${escapeHtml(tags.join(' · '))}</span>` : '';
}

export function buildScoreboardRows(game, preview) {
  const { projectedMetrics: pm, botPreview: bp } = preview;
  const rows = [
    ['Proj. YTD EBT', formatCompactEur(game.human.cumEbtEur + pm.ebtEur, 2), formatCompactEur(bp.cumEbtEur, 2)],
    ['Month Fill Rate', formatPct(pm.serviceLevelPct, 1), formatPct(bp.serviceLevelPct, 1)],
    ['Peak Hub Util', formatPct(preview.constraints.peakHubUtilPct, 0), formatPct(bp.peakHubUtilPct, 0)],
    ['YTD Freight CO₂e', formatTons(game.human.cumCo2Kg / 1000 + pm.co2Tonnes, 0), formatTons(game.bot.cumCo2Kg / 1000 + bp.co2Tonnes, 0)],
    ['Comm. Trust', `${Math.round(preview.consensus.projectedTrust ?? preview.consensus.nextTrust)} / 100`, `${Math.round(game.bot.trust)} / 100`],
    ['Month Score', pm.balancedScore.toFixed(1), bp.balancedScore.toFixed(1)],
  ];
  return rows.map(([k, y, b]) => `<div class="scoreboard-row"><span>${k}</span><strong>${y}</strong><span style="color:var(--ink-muted)">${b}</span></div>`).join('');
}

export function buildMetaBarHtml(ui, scenarios, sessionStore, { confirmAction = null, mpLock = null } = {}) {
  const lockTitle = mpLock ? `Locked to Live Room ${mpLock.roomCode} (Seed ${mpLock.seed})` : '';
  const scBtns = scenarios.map((sc) => {
    const act = ui.scenarioId === sc.id;
    const badge = mpLock ? '' : sessionStore.getBadge(sc.id, ui.scenarioId);
    const badgeHtml = badge ? `<span class="pill-progress" aria-hidden="true">${escapeHtml(badge)}</span>` : '';
    const ariaExtra = act ? ' (active)' : badge === '✓' ? ' (completed run saved)' : badge ? ` (saved at Month ${badge.slice(1)})` : '';
    const titleTxt = mpLock ? lockTitle : `${sc.subtitle}${ariaExtra}`;
    const disAttr = mpLock ? ' disabled style="opacity:0.6;cursor:not-allowed"' : '';
    return `<button type="button" class="pill-btn ${act ? 'is-active' : ''}" data-scenario="${escapeHtml(sc.id)}" aria-pressed="${act}" aria-label="${escapeHtml(sc.name)}${ariaExtra}" title="${escapeHtml(titleTxt)}"${disAttr}>${escapeHtml(sc.name)}${badgeHtml}</button>`;
  }).join('');

  const shuffleArmed = !mpLock && confirmAction === 'shuffle';
  const restartArmed = !mpLock && confirmAction === 'restart';
  const radarPill = buildRiskRadarPillHtml(ui.game);
  const lastChip = buildLastMonthChip(ui.lastMonthResult);
  const noticeHtml = ui.sessionNotice
    ? `<div class="mc-session-notice" id="gm-session-notice" role="status" aria-live="polite"><span>${escapeHtml(ui.sessionNotice)}</span><button type="button" class="mc-notice-dismiss" id="gm-notice-dismiss" aria-label="Dismiss notice">×</button></div>`
    : '';
  const seedLockAttr = mpLock ? ` disabled title="${escapeHtml(lockTitle)}" style="opacity:0.6;cursor:not-allowed"` : '';
  const shuffleTitle = mpLock ? lockTitle : (shuffleArmed ? 'Click again to discard active run and start a fresh probabilistic run' : 'Start a fresh probabilistic run with new disruption odds and demand');
  const restartTitle = mpLock ? lockTitle : (restartArmed ? 'Click again to reset and replay this exact seed from Jan' : 'Replay this exact deterministic seed from Jan');

  return `<div class="exec-meta-bar"><div class="scenario-picker-row" role="group" aria-label="Game scenarios">${scBtns}</div><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">${radarPill}${lastChip}<div class="meta-seed-cluster"><label for="gm-seed-input" style="font-size:0.8rem;font-weight:620;color:var(--ink-muted)">Seed</label><input id="gm-seed-input" type="number" min="1" max="99999" step="1" inputmode="numeric" value="${ui.seed}" class="field-input field-input-seed tabular${ui.seedError ? ' is-invalid' : ''}" aria-describedby="gm-seed-error" aria-invalid="${Boolean(ui.seedError)}"${seedLockAttr} /><button type="button" class="btn btn-sm${shuffleArmed ? ' btn-confirm' : ''}" id="gm-shuffle" title="${escapeHtml(shuffleTitle)}"${mpLock ? ' disabled' : ''}>${shuffleArmed ? 'Confirm New Run?' : 'New Run'}</button><button type="button" class="btn btn-sm${restartArmed ? ' btn-confirm' : ''}" id="gm-restart" title="${escapeHtml(restartTitle)}"${mpLock ? ' disabled' : ''}>${iconSvg('reset', 14)} ${restartArmed ? 'Confirm Replay?' : 'Replay Seed'}</button></div><span id="gm-seed-error" class="field-error" role="alert"${ui.seedError ? '' : ' hidden'}>${escapeHtml(ui.seedError || '')}</span></div></div>${noticeHtml}`;
}

export function buildCompactMissionStripHtml(ui, scenarios, { mpLock = null, advPill = '' } = {}) {
  const sc = (scenarios || []).find((s) => s.id === ui?.scenarioId) || ui?.game?.scenario;
  const scName = sc?.name || 'Balanced Year';
  const radarPill = buildRiskRadarPillHtml(ui?.game);
  const lastChip = buildLastMonthChip(ui?.lastMonthResult);
  const noticeHtml = ui?.sessionNotice
    ? `<div class="mc-session-notice" id="gm-session-notice" role="status" aria-live="polite"><span>${escapeHtml(ui.sessionNotice)}</span><button type="button" class="mc-notice-dismiss" id="gm-notice-dismiss" aria-label="Dismiss notice">×</button></div>`
    : '';
  const hintsOn = typeof document !== 'undefined' && document.documentElement?.classList?.contains('has-plain-hints');
  const helpControls = `<button type="button" class="btn btn-sm${hintsOn ? ' is-active' : ''}" id="gm-toggle-hints" aria-pressed="${Boolean(hintsOn)}" title="Toggle inline plain-English hints"><span class="hints-lbl">${hintsOn ? 'Hints: On' : 'Hints: Off'}</span></button>`;
  const rightAction = mpLock
    ? `<span class="badge badge-neutral mp-mono" title="Locked to Live Room ${escapeHtml(mpLock.roomCode)} (Seed ${escapeHtml(String(mpLock.seed ?? ui?.seed ?? ''))})">ROOM ${escapeHtml(mpLock.roomCode)}</span>`
    : `<button type="button" class="btn btn-sm" id="gm-share-challenge" title="Copy shareable #challenge= link for this scenario and seed">Share Seed</button>${helpControls}<button type="button" class="btn btn-sm" id="gm-open-menu" title="Open Game Menu to switch mode, scenario, or seed">${iconSvg('sliders', 14)} <span>Game Menu</span></button>`;
  return `<div class="mission-strip" role="region" aria-label="Active mission status">
    <div class="mission-strip-status">
      <span class="badge badge-cobalt">${escapeHtml(scName)}</span>
      <span class="badge badge-neutral tabular">Seed #${escapeHtml(String(ui?.seed ?? ''))}</span>
      ${radarPill}${lastChip}${advPill}
    </div>
    <div class="mission-strip-actions">${rightAction}</div>
  </div>${noticeHtml}`;
}
