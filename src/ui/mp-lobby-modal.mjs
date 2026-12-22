/**
 * ChainCraft — Accessible Real-Time Multiplayer Host / Join & Live Lobby Invite Modal
 * Pure ESM modal dialog supporting Disconnected Host/Join forms, Arena Rosters, and 5-Seat Role-Play Tables.
 */

import { ALL_SCENARIOS, SCENARIOS, getScenariosForDomain, rollFreshRunSeed } from '../engine/shocks.mjs';
import { SEAT_IDS } from '../engine/roleplay-silos.mjs';
import { parseValidSeed } from './run-sessions.mjs';
import { iconSvg } from './icons.mjs';
import { escapeHtml } from './format.mjs';
import { renderQrSvg } from './qr-svg.mjs';
import { avatarColorClass, initialsOf } from './mp-hud.mjs';
import {
  buildMatchTypeSwitchHtml, buildRoleplayHostOptionsHtml, buildRoleplaySeatTableHtml, getHostSubmitButtonLabel,
} from './mp-roleplay-lobby.mjs';

const TIMER_OPTIONS = [{ sec: 0, label: 'Untimed' }, { sec: 60, label: '60s' }, { sec: 90, label: '90s' }, { sec: 120, label: '120s' }];
const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
const VALID_FOG = ['workshop_arc', 'siloed', 'integrated'];

function fallbackInviteUrl(roomCode) {
  try {
    if (typeof window !== 'undefined' && window.location?.href) {
      const u = new URL(window.location.href);
      u.search = `?room=${encodeURIComponent(roomCode)}`; u.hash = '';
      return u.toString();
    }
  } catch { /* ignore */ }
  return `?room=${encodeURIComponent(roomCode)}`;
}

function safeQrHtml(inviteUrl, roomCode) {
  const label = `Scan QR code to join room ${roomCode}`;
  try { return renderQrSvg(inviteUrl, { size: 136, margin: 3, label }); } catch {
    try { return renderQrSvg(String(roomCode || 'LIVE00'), { size: 136, margin: 3, label }); } catch {
      return `<div class="mp-qr-fallback mp-mono">${escapeHtml(roomCode)}</div>`;
    }
  }
}

function ensureDraft(hostEl, ctx) {
  const cleanPrefill = String(ctx.prefillCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const dc = ctx.draftConfig || {}, baseScId = dc.scenarioId || ctx.scenarioId || SCENARIOS[0].id;
  const baseSc = ALL_SCENARIOS.find((s) => s.id === baseScId) || SCENARIOS[0];
  const baseSeed = parseValidSeed(dc.seed ?? ctx.seed) ?? baseSc.defaultSeed;
  const prev = hostEl._mpDraft;

  if (!prev) {
    hostEl._mpDraft = {
      tab: ctx.tab === 'join' || (ctx.tab !== 'host' && Boolean(cleanPrefill)) ? 'join' : 'host',
      lastPrefill: cleanPrefill, hostName: String(ctx.playerName || '').slice(0, 24),
      joinName: String(ctx.playerName || '').slice(0, 24), joinCode: cleanPrefill,
      matchType: dc.matchType === 'roleplay' || ctx.matchType === 'roleplay' ? 'roleplay' : 'arena',
      fogMode: VALID_FOG.includes(dc.fogMode) ? dc.fogMode : 'workshop_arc',
      initialSeatId: SEAT_IDS.includes(dc.initialSeatId) ? dc.initialSeatId : 'sales',
      scenarioId: baseSc.id, seed: baseSeed, seedTouched: false,
      paceMode: dc.paceMode === 'race' ? 'race' : 'sync', depthRule: dc.depthRule === 'simple' ? 'simple' : 'any',
      timerSec: [0, 60, 90, 120].includes(Number(dc.timerSec)) ? Number(dc.timerSec) : 0, localError: '',
    };
  } else if (cleanPrefill && prev.lastPrefill !== cleanPrefill) {
    prev.lastPrefill = cleanPrefill; prev.joinCode = cleanPrefill; prev.tab = 'join';
  }
  return hostEl._mpDraft;
}

function formatPlayerLobbyStatus(p, room) {
  if (room.phase === 'lobby') return { label: 'In Lobby', cls: 'badge-neutral' };
  const mDone = Math.max(0, Math.min(12, Number(p.monthIndex) || 0));
  if (p.finished || mDone >= 12 || room.phase === 'finished') return { label: 'Finished', cls: 'badge-good' };
  const isSync = (room.config?.paceMode || 'sync') === 'sync';
  if (isSync && p.readyForCurrentMonth) return { label: 'Ready ✓', cls: 'badge-good' };
  return { label: `Month ${Math.min(12, Math.max(1, (isSync ? Number(room.currentMonth) || 0 : mDone) + 1))}`, cls: 'badge-cobalt' };
}

function buildDisconnectedHtml(draft, ctx) {
  const isHostTab = draft.tab !== 'join', isConnecting = ctx.status === 'connecting', isRoleplay = draft.matchType === 'roleplay';
  const errMsg = ctx.error || draft.localError || '';
  const activeSc = ALL_SCENARIOS.find((s) => s.id === draft.scenarioId) || SCENARIOS[0];
  const isRace = !isRoleplay && draft.paceMode === 'race';
  const errorHtml = errMsg ? `<div class="mp-error-banner" id="mp-error-banner" role="alert">${iconSvg('alert', 16)}<span>${escapeHtml(errMsg)}</span></div>` : '';
  const tabsHtml = `<div class="mp-tabs" role="tablist" aria-label="Multiplayer mode"><button type="button" class="mp-tab-btn${isHostTab ? ' is-active' : ''}" id="mp-tab-host" role="tab" aria-selected="${isHostTab}" data-mp-tab="host">${iconSvg('network', 15)} <span>Host Live Game</span></button><button type="button" class="mp-tab-btn${!isHostTab ? ' is-active' : ''}" id="mp-tab-join" role="tab" aria-selected="${!isHostTab}" data-mp-tab="join">${iconSvg('users', 15)} <span>Join with Code</span></button></div>`;

  if (!isHostTab) {
    return `<header class="mp-modal-header"><div><span class="mp-eyebrow">Real-Time Seed Arena &amp; Role-Play Table</span><h2 class="mp-modal-title" id="mp-modal-title">Join Live Multiplayer Room</h2></div><button type="button" class="mp-close-btn" id="mp-close-btn" aria-label="Close multiplayer modal">×</button></header>
      ${tabsHtml}${errorHtml}
      <form class="mp-form" id="mp-join-form" novalidate>
        <div class="mp-field"><label class="mp-label" for="mp-join-code">6-Character Room Code</label><input id="mp-join-code" class="field-input mp-code-input tabular" type="text" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="K7M4P2" value="${escapeHtml(draft.joinCode)}" /><span class="mp-hint">Enter the 6-character code shared by the Host or scan their invite QR code.</span></div>
        <div class="mp-field"><label class="mp-label" for="mp-join-name">Your Display Name</label><input id="mp-join-name" class="field-input mp-text-input" type="text" maxlength="24" autocomplete="nickname" placeholder="e.g. Alex (Supply VP)" value="${escapeHtml(draft.joinName)}" /></div>
        <div class="mp-form-actions"><button type="submit" class="btn btn-primary btn-lg mp-submit-btn" id="mp-join-submit"${isConnecting ? ' disabled' : ''}>${isConnecting ? 'Connecting...' : 'Join Live Arena →'}</button></div>
      </form>`;
  }

  const renderScOpts = (list) => list.map((sc) => `<option value="${escapeHtml(sc.id)}"${sc.id === draft.scenarioId ? ' selected' : ''}>${escapeHtml(sc.name)} (${escapeHtml(sc.difficulty)})</option>`).join('');
  const scSelectHtml = `<select id="mp-scenario-select" class="field-select" aria-label="Scenario"><optgroup label="Consumer Goods">${renderScOpts(getScenariosForDomain('consumer_goods'))}</optgroup><optgroup label="Multi-Brand Fashion House">${renderScOpts(getScenariosForDomain('fashion_house'))}</optgroup></select>`;
  const timerBtnsHtml = TIMER_OPTIONS.map((t) => {
    const act = !isRace && draft.timerSec === t.sec;
    return `<button type="button" class="pill-btn mp-timer-btn${act ? ' is-active' : ''}" data-mp-timer="${t.sec}" aria-pressed="${act}"${isRace ? ' disabled' : ''}>${t.label}</button>`;
  }).join('');
  const arenaRulesHtml = isRoleplay ? '' : `
      <div class="mp-field"><span class="mp-label">Pacing Mode</span><div class="mp-choice-grid" role="group" aria-label="Pacing mode">
        <button type="button" class="mp-choice-card${!isRace ? ' is-selected' : ''}" data-mp-pace="sync" aria-pressed="${!isRace}"><strong>Sync Turn-by-Turn</strong><span>Everyone plays each month together; actuals &amp; standings reveal simultaneously</span></button>
        <button type="button" class="mp-choice-card${isRace ? ' is-selected' : ''}" data-mp-pace="race" aria-pressed="${isRace}"><strong>Free-Pace Race</strong><span>Race all 12 months at your own speed on a live leaderboard</span></button>
      </div></div>
      <div class="mp-field"><span class="mp-label">Play Depth Rule</span><div class="mp-choice-grid" role="group" aria-label="Play depth rule">
        <button type="button" class="mp-choice-card${draft.depthRule !== 'simple' ? ' is-selected' : ''}" data-mp-depth="any" aria-pressed="${draft.depthRule !== 'simple'}"><strong>Free Choice (Simple or 6-Stage)</strong><span>Planners switch freely between 4-lever Executive view and 6-Stage IBP</span></button>
        <button type="button" class="mp-choice-card${draft.depthRule === 'simple' ? ' is-selected' : ''}" data-mp-depth="simple" aria-pressed="${draft.depthRule === 'simple'}"><strong>Executive Simple Only</strong><span>Fast 10-minute group format locked to the 1-screen Executive cockpit</span></button>
      </div></div>`;
  const soloReturnBtn = ctx.soloRoleplay ? '<button type="button" class="btn btn-lg" id="mp-resume-solo-rp">Return to Solo Table →</button>' : '';
  const soloStartBtn = isRoleplay
    ? `<button type="button" class="btn btn-cobalt btn-lg mp-solo-submit-btn" id="mp-start-solo-rp">${iconSvg('play', 14)} Play Solo Now (You + 4 AI Silo Peers)</button>`
    : '';

  return `<header class="mp-modal-header"><div><span class="mp-eyebrow">${isRoleplay ? '5-Seat Functional IBP Table' : 'Real-Time Seed Arena'}</span><h2 class="mp-modal-title" id="mp-modal-title">${isRoleplay ? 'Host Role-Play IBP Workshop' : 'Host Live Multiplayer Game'}</h2></div><button type="button" class="mp-close-btn" id="mp-close-btn" aria-label="Close multiplayer modal">×</button></header>
    ${tabsHtml}${errorHtml}
    <form class="mp-form" id="mp-host-form" novalidate>
      ${buildMatchTypeSwitchHtml(draft)}
      <div class="mp-field-row">
        <div class="mp-field mp-field-grow"><label class="mp-label" for="mp-host-name">Your Display Name</label><input id="mp-host-name" class="field-input mp-text-input" type="text" maxlength="24" autocomplete="nickname" placeholder="e.g. Sofia (Commercial)" value="${escapeHtml(draft.hostName)}" /></div>
        <div class="mp-field"><label class="mp-label" for="mp-seed-input">Shared Seed</label><div class="mp-seed-controls"><input id="mp-seed-input" class="field-input field-input-seed tabular" type="number" min="1" max="99999" step="1" inputmode="numeric" value="${escapeHtml(String(draft.seed))}" /><button type="button" class="btn btn-sm" id="mp-roll-seed">${iconSvg('spark', 14)} Roll Fresh Odds</button></div></div>
      </div>
      <div class="mp-field"><label class="mp-label" for="mp-scenario-select">Scenario <span class="mp-label-sub">(${escapeHtml(activeSc.difficulty)} · ${escapeHtml(activeSc.subtitle)})</span></label>${scSelectHtml}</div>
      ${isRoleplay ? buildRoleplayHostOptionsHtml(draft, { labelPack: ctx.activePack }) : ''}${arenaRulesHtml}
      <div class="mp-field"><span class="mp-label">Turn Timer <span class="mp-label-sub">${isRace ? '(Untimed in Free-Pace Race)' : '(Sync turn deadline)'}</span></span><div class="mp-pill-row" role="group" aria-label="Turn timer">${timerBtnsHtml}</div></div>
      <div class="mp-form-actions">${soloReturnBtn}${soloStartBtn}<button type="submit" class="btn btn-primary btn-lg mp-submit-btn" id="mp-create-submit"${isConnecting ? ' disabled' : ''}>${escapeHtml(getHostSubmitButtonLabel(draft, isConnecting))}</button></div>
    </form>`;
}

function buildConnectedLobbyHtml(hostEl, room, ctx) {
  const selfId = ctx.playerId || ctx.selfId || '', isHost = Boolean(ctx.isHost ?? (selfId && room.hostPlayerId === selfId));
  const players = Array.isArray(room.players) ? room.players : [], cfg = room.config || {};
  const isRoleplay = cfg.matchType === 'roleplay', isSync = isRoleplay || (cfg.paceMode || 'sync') === 'sync';
  const scName = ALL_SCENARIOS.find((s) => s.id === cfg.scenarioId)?.name || cfg.scenarioId || 'Balanced Year';
  const timerTxt = isSync && Number(cfg.timerSec) > 0 ? `${Number(cfg.timerSec)}s Timer` : 'Untimed';
  const fogTxt = cfg.fogMode === 'siloed' ? 'Siloed Fog' : cfg.fogMode === 'integrated' ? 'Control Tower' : 'Workshop Arc';
  const depthTxt = cfg.depthRule === 'simple' ? 'Executive Simple Only' : 'Simple or 6-Stage';
  const configSummary = isRoleplay
    ? `${scName} · Seed #${cfg.seed ?? 2026} · 5-Seat Role-Play · ${fogTxt} · ${timerTxt}`
    : `${scName} · Seed #${cfg.seed ?? 2026} · ${isSync ? 'Sync Turn-by-Turn' : 'Free-Pace Race'} · ${depthTxt} · ${timerTxt}`;

  const isLocalTabs = ctx.transport === 'local-tabs';
  const transportBadge = ctx.status === 'reconnecting'
    ? '<span class="badge badge-warn">● Reconnecting…</span>'
    : `<span class="badge ${isLocalTabs ? 'badge-cobalt' : 'badge-good'}">${isLocalTabs ? '● Local Multi-Tab' : '● Live Cloud Relay'}</span>`;
  const errorHtml = ctx.error ? `<div class="mp-error-banner" id="mp-error-banner" role="alert">${iconSvg('alert', 16)}<span>${escapeHtml(ctx.error)}</span></div>` : '';
  const inviteUrl = ctx.inviteUrl || fallbackInviteUrl(room.roomCode);
  const isCopied = (hostEl._mpCopiedUntil || 0) > Date.now();
  const packToggleHtml = ctx.activePack
    ? `<label class="mp-pack-include" for="mp-include-pack"><input id="mp-include-pack" type="checkbox"${ctx.includePackInInvite !== false ? ' checked' : ''} /><span>Include Workshop Pack in QR / Invite Link</span></label>`
    : '';

  let rosterBodyHtml = '';
  if (isRoleplay) {
    rosterBodyHtml = `${buildRoleplaySeatTableHtml(room, selfId, isHost, { labelPack: ctx.activePack })}<div class="mp-config-lock">${iconSvg('lock', 14)}<span>${escapeHtml(configSummary)}</span></div>`;
  } else {
    const playerRowsHtml = players.map((p, idx) => {
      const isMe = Boolean(selfId && p.playerId === selfId), pHost = Boolean(p.isHost || p.playerId === room.hostPlayerId);
      const online = p.connected !== false, st = formatPlayerLobbyStatus(p, room);
      return `<li class="mp-roster-row${isMe ? ' is-self' : ''}"><div class="mp-player-ident"><span class="mp-avatar ${avatarColorClass(p.colorIdx, idx)}" aria-hidden="true">${escapeHtml(initialsOf(p.name))}</span><span class="mp-player-name">${escapeHtml(p.name || 'Planner')}</span>${isMe ? '<span class="mp-you-tag">(You)</span>' : ''}${pHost ? '<span class="mp-host-tag">Host ★</span>' : ''}</div><div class="mp-player-meta"><span class="mp-conn-dot ${online ? 'is-online' : 'is-offline'}" title="${online ? 'Connected' : 'Disconnected'}" aria-label="${online ? 'Connected' : 'Disconnected'}"></span><span class="badge ${st.cls}">${escapeHtml(st.label)}</span></div></li>`;
    }).join('');
    rosterBodyHtml = `<div class="mp-roster-head"><h3 class="mp-section-title">Players (${players.length}) + Shadow OR Bot</h3></div>
      <ul class="mp-roster-list">${playerRowsHtml}<li class="mp-roster-row is-bot"><div class="mp-player-ident"><span class="mp-avatar is-bot" aria-hidden="true">${iconSvg('cpu', 15)}</span><div class="mp-bot-copy"><span class="mp-player-name">Shadow OR Optimizer Bot</span><span class="mp-bot-sub">AI Benchmark · Always competes on same seed</span></div></div><span class="badge badge-cobalt">Benchmark</span></li></ul>
      <div class="mp-config-lock">${iconSvg('lock', 14)}<span>${escapeHtml(configSummary)}</span></div>`;
  }

  let primaryActionHtml = '';
  if (room.phase === 'lobby') {
    const startLbl = isRoleplay ? 'Start 12-Month Role-Play Match →' : `Start 12-Month Live Match (${players.length} ${players.length === 1 ? 'Player' : 'Players'}) →`;
    primaryActionHtml = isHost
      ? `<button type="button" class="btn btn-primary btn-lg" id="mp-start-btn">${startLbl}</button>`
      : '<span class="mp-wait-host" role="status"><span class="mp-live-dot" aria-hidden="true"></span>Waiting for Host to launch Month 1...</span>';
  } else {
    const revealShortcut = isHost && isSync && room.phase === 'playing' ? '<button type="button" class="btn btn-cobalt" id="mp-lobby-force-reveal">Reveal Current Month Now</button>' : '';
    primaryActionHtml = `${revealShortcut}<button type="button" class="btn btn-primary" id="mp-resume-btn">Return to Match →</button>`;
  }

  return `<header class="mp-modal-header"><div class="mp-header-badges"><span class="mp-room-badge mp-mono">ROOM ${escapeHtml(room.roomCode)}</span>${transportBadge}${isRoleplay ? '<span class="badge badge-good">5-Seat Role-Play</span>' : ''}<h2 class="sr-only" id="mp-modal-title">Room ${escapeHtml(room.roomCode)} Live Lobby</h2></div><button type="button" class="mp-close-btn" id="mp-close-btn" aria-label="Close multiplayer lobby">×</button></header>
    ${errorHtml}
    <div class="mp-lobby-grid">
      <section class="mp-invite-card" aria-label="Room invite code and QR">
        <span class="mp-eyebrow">Share Room Code</span>
        <div class="mp-big-code mp-mono tabular" id="mp-room-code-display">${escapeHtml(room.roomCode)}</div>
        <button type="button" class="btn ${isCopied ? 'is-adopted' : 'btn-cobalt'} mp-copy-btn" id="mp-copy-link">${isCopied ? '✓ Link Copied' : 'Copy Invite Link'}</button>
        <div class="mp-qr-frame">${safeQrHtml(inviteUrl, room.roomCode)}</div>
        ${packToggleHtml}
        <p class="mp-qr-caption">Scan with phone camera to join on the same seed</p>
      </section>
      <section class="mp-roster-card" aria-label="${isRoleplay ? '5-seat functional round table' : 'Connected players'}">${rosterBodyHtml}</section>
    </div>
    <footer class="mp-modal-footer"><button type="button" class="btn mp-btn-danger" id="mp-leave-btn">Leave Room</button><div class="mp-footer-right">${primaryActionHtml}</div></footer>`;
}

export function closeMpLobbyModal(hostEl) {
  if (!hostEl) return;
  hostEl._mpCleanup?.();
  delete hostEl._mpDraft; delete hostEl._mpCopiedUntil;
  hostEl.innerHTML = '';
}

export function renderMpLobbyModal(hostEl, ctx = {}) {
  if (!hostEl) return () => {};
  const wasOpen = Boolean(hostEl.querySelector('.mp-modal-sheet'));
  const prevActive = wasOpen && hostEl.contains(document.activeElement) ? document.activeElement : null;
  const prevFocus = prevActive?.id ? {
    id: prevActive.id,
    start: typeof prevActive.selectionStart === 'number' ? prevActive.selectionStart : null,
    end: typeof prevActive.selectionEnd === 'number' ? prevActive.selectionEnd : null,
  } : null;
  hostEl._mpCleanup?.();

  const draft = ensureDraft(hostEl, ctx);
  const wideSheet = ctx.room ? ctx.room.config?.matchType === 'roleplay' : draft.matchType === 'roleplay';
  const innerHtml = ctx.room ? buildConnectedLobbyHtml(hostEl, ctx.room, ctx) : buildDisconnectedHtml(draft, ctx);
  hostEl.innerHTML = `<div class="mp-backdrop" data-mp-backdrop="1"><div class="mp-modal-sheet"${wideSheet ? ' style="max-width:920px"' : ''} role="dialog" aria-modal="true" aria-labelledby="mp-modal-title" tabindex="-1">${innerHtml}</div></div>`;

  const backdrop = hostEl.querySelector('.mp-backdrop'), sheet = hostEl.querySelector('.mp-modal-sheet');
  let copyTimer = 0;
  const rerender = (focusId = '') => {
    ctx.onDraftChange?.({ ...draft });
    renderMpLobbyModal(hostEl, ctx);
    if (focusId) hostEl.querySelector(`#${focusId}`)?.focus?.({ preventScroll: true });
  };
  const requestClose = () => { cleanup(); ctx.onClose?.(); };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); requestClose(); return; }
    if (e.key === 'Tab' && sheet) {
      const focusables = [...sheet.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')];
      if (!focusables.length) return;
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === sheet)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };

  const cleanup = () => {
    if (copyTimer && typeof clearTimeout === 'function') clearTimeout(copyTimer);
    if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeyDown, true);
    if (hostEl._mpCleanup === cleanup) delete hostEl._mpCleanup;
  };
  hostEl._mpCleanup = cleanup;
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKeyDown, true);

  backdrop?.addEventListener('click', (e) => { if (e.target === backdrop) requestClose(); });
  hostEl.querySelector('#mp-close-btn')?.addEventListener('click', requestClose);

  if (!ctx.room) {
    hostEl.querySelectorAll('[data-mp-tab]').forEach((btn) => btn.addEventListener('click', () => {
      draft.tab = btn.dataset.mpTab === 'join' ? 'join' : 'host'; draft.localError = '';
      rerender(draft.tab === 'join' ? 'mp-join-code' : 'mp-host-name');
    }));
    hostEl.querySelectorAll('[data-mp-match-type]').forEach((btn) => btn.addEventListener('click', () => {
      draft.matchType = btn.dataset.mpMatchType === 'roleplay' ? 'roleplay' : 'arena'; draft.localError = ''; rerender();
    }));
    hostEl.querySelectorAll('[data-rp-fog-mode]').forEach((btn) => btn.addEventListener('click', () => {
      if (VALID_FOG.includes(btn.dataset.rpFogMode)) { draft.fogMode = btn.dataset.rpFogMode; rerender(); }
    }));
    hostEl.querySelectorAll('[data-rp-initial-seat]').forEach((btn) => btn.addEventListener('click', () => {
      if (SEAT_IDS.includes(btn.dataset.rpInitialSeat)) { draft.initialSeatId = btn.dataset.rpInitialSeat; ctx.onSwapSoloSeat?.(draft.initialSeatId); rerender(); }
    }));
    hostEl.querySelector('#mp-start-solo-rp')?.addEventListener('click', () => {
      const seed = parseValidSeed(draft.seed);
      if (seed === null) { draft.localError = 'Enter a valid shared seed between 1 and 99,999.'; rerender('mp-seed-input'); return; }
      draft.localError = '';
      ctx.onStartSoloRoleplay?.({ scenarioId: draft.scenarioId, seed, fogMode: draft.fogMode, initialSeatId: draft.initialSeatId });
    });
    hostEl.querySelector('#mp-resume-solo-rp')?.addEventListener('click', requestClose);
    hostEl.querySelector('#mp-host-name')?.addEventListener('input', (e) => { draft.hostName = e.target.value.slice(0, 24); });
    hostEl.querySelector('#mp-join-name')?.addEventListener('input', (e) => { draft.joinName = e.target.value.slice(0, 24); });
    hostEl.querySelector('#mp-join-code')?.addEventListener('input', (e) => {
      const clean = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      if (e.target.value !== clean) e.target.value = clean;
      draft.joinCode = clean; draft.localError = '';
    });
    hostEl.querySelector('#mp-seed-input')?.addEventListener('input', (e) => { draft.seed = e.target.value; draft.seedTouched = true; draft.localError = ''; });
    hostEl.querySelector('#mp-roll-seed')?.addEventListener('click', () => {
      draft.seed = rollFreshRunSeed(parseValidSeed(draft.seed) ?? 2026); draft.seedTouched = true; draft.localError = ''; rerender('mp-roll-seed');
    });
    hostEl.querySelector('#mp-scenario-select')?.addEventListener('change', (e) => {
      const sc = ALL_SCENARIOS.find((s) => s.id === e.target.value) || SCENARIOS[0];
      draft.scenarioId = sc.id; if (!draft.seedTouched) draft.seed = sc.defaultSeed; rerender('mp-scenario-select');
    });
    hostEl.querySelectorAll('[data-mp-pace]').forEach((btn) => btn.addEventListener('click', () => { draft.paceMode = btn.dataset.mpPace === 'race' ? 'race' : 'sync'; rerender(); }));
    hostEl.querySelectorAll('[data-mp-depth]').forEach((btn) => btn.addEventListener('click', () => { draft.depthRule = btn.dataset.mpDepth === 'simple' ? 'simple' : 'any'; rerender(); }));
    hostEl.querySelectorAll('[data-mp-timer]').forEach((btn) => btn.addEventListener('click', () => { draft.timerSec = Number(btn.dataset.mpTimer) || 0; rerender(); }));
    hostEl.querySelector('#mp-host-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const seed = parseValidSeed(draft.seed);
      if (seed === null) { draft.localError = 'Enter a valid shared seed between 1 and 99,999.'; rerender('mp-seed-input'); return; }
      draft.localError = '';
      const config = draft.matchType === 'roleplay'
        ? { matchType: 'roleplay', fogMode: draft.fogMode, initialSeatId: draft.initialSeatId, scenarioId: draft.scenarioId, seed, paceMode: 'sync', timerSec: draft.timerSec }
        : { matchType: 'arena', scenarioId: draft.scenarioId, seed, paceMode: draft.paceMode, depthRule: draft.depthRule, timerSec: draft.paceMode === 'sync' ? draft.timerSec : 0 };
      ctx.onCreateRoom?.({ name: String(draft.hostName || '').trim().slice(0, 24) || 'Host Planner', config });
    });
    hostEl.querySelector('#mp-join-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const roomCode = String(draft.joinCode || '').trim().toUpperCase();
      if (!ROOM_CODE_RE.test(roomCode)) { draft.localError = 'Enter a valid 6-character room code (A–Z excluding I/O, digits 2–9).'; rerender('mp-join-code'); return; }
      draft.localError = '';
      ctx.onJoinRoom?.({ roomCode, name: String(draft.joinName || '').trim().slice(0, 24) || 'Planner' });
    });
  } else {
    const inviteUrl = ctx.inviteUrl || fallbackInviteUrl(ctx.room.roomCode);
    hostEl.querySelector('#mp-copy-link')?.addEventListener('click', (e) => {
      const btn = e.currentTarget;
      try { navigator.clipboard?.writeText?.(inviteUrl)?.catch?.(() => {}); } catch { /* ignore */ }
      hostEl._mpCopiedUntil = Date.now() + 2000;
      btn.textContent = '✓ Link Copied'; btn.classList.add('is-adopted'); btn.classList.remove('btn-cobalt');
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { if (hostEl.contains(btn)) { btn.textContent = 'Copy Invite Link'; btn.classList.remove('is-adopted'); btn.classList.add('btn-cobalt'); } }, 2000);
    });
    hostEl.querySelector('#mp-include-pack')?.addEventListener('change', (e) => {
      ctx.onToggleIncludePack?.(Boolean(e.target.checked));
    });
    hostEl.querySelectorAll('[data-rp-claim]').forEach((b) => b.addEventListener('click', () => ctx.onClaimSeat?.(b.dataset.rpClaim, 'claim')));
    hostEl.querySelectorAll('[data-rp-release]').forEach((b) => b.addEventListener('click', () => ctx.onClaimSeat?.(b.dataset.rpRelease, 'release')));
    hostEl.querySelector('#mp-leave-btn')?.addEventListener('click', () => ctx.onLeaveRoom?.());
    hostEl.querySelector('#mp-start-btn')?.addEventListener('click', () => ctx.onStartGame?.());
    hostEl.querySelector('#mp-resume-btn')?.addEventListener('click', () => (ctx.onResume ? ctx.onResume() : requestClose()));
    hostEl.querySelector('#mp-lobby-force-reveal')?.addEventListener('click', () => ctx.onForceReveal?.());
  }

  if (prevFocus) {
    const nextEl = hostEl.querySelector(`#${prevFocus.id}`);
    if (nextEl) {
      nextEl.focus?.({ preventScroll: true });
      if (prevFocus.start !== null && typeof nextEl.setSelectionRange === 'function') {
        try { nextEl.setSelectionRange(prevFocus.start, prevFocus.end ?? prevFocus.start); } catch { /* ignore */ }
      }
    }
  } else if (!wasOpen) {
    hostEl.querySelector('#mp-join-code, #mp-host-name, #mp-start-btn, #mp-resume-btn, #mp-copy-link, #mp-close-btn')?.focus?.({ preventScroll: true });
  }
  return cleanup;
}
