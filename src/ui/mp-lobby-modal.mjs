/**
 * ChainCraft — Multiplayer Lobby Modal (Arena & 5-Seat Role-Play)
 */

import { resolveDomainId } from '../engine/domain-packs.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
import { SEAT_IDS, getRoleplaySeatsForDomain } from '../engine/roleplay-silos.mjs';
import { escapeHtml } from './format.mjs';
import { iconSvg } from './icons.mjs';
import { avatarColorClass, initialsOf } from './mp-hud.mjs';
import { bindChoice, installDialogFocus, rememberFocus, wireRovingTabs } from './controls.mjs';
import { ALL_SCENARIOS, SCENARIOS, getScenariosForDomain, rollFreshRunSeed } from '../engine/shocks.mjs';
import { FOG_MODES } from '../engine/seat-rules.mjs';
import { ROOM_CODE_RE, VALID_TIMERS } from '../engine/room-protocol.mjs';
import { copyShareUrlToClipboard, parseValidSeed } from './run-sessions.mjs';
import { renderQrSvg } from './qr-svg.mjs';

// --- Role-Play Lobby Builders ---

// The consumer-goods lobby spells out more detail than the in-game controls.
const LOBBY_LEVERS = {
  portfolio: 'SKU Tail Cut (0–35%) · NPI Hero Gate · Master-Carton Pre-Pack',
  sales: 'Forecast Model · Sales Consensus Weight · Auto-Debias · Markdown Stance',
  operations: 'Operations Pushback Response · Peak Pull-Forward Schedule',
  logistics: 'Air-Chase Expedite · North/Central DC Hub Shift · Shock Transit Response',
  customer: 'Customer Tier Allocation Rule · Account Priority Weights & 95% OTIF SLAs',
};

const FOG_MODE_CARDS = Object.freeze([
  {
    id: 'workshop_arc',
    title: 'Switch halfway',
    desc: 'Plan independently for the first half, then share decisions (seasons still differ across halves).',
    recommended: false,
    shortBadge: 'Switch halfway',
  },
  {
    id: 'siloed',
    title: 'Independent',
    desc: 'Teams see only their own numbers all year. Replay the same seed with shared plans to compare.',
    recommended: true,
    shortBadge: 'Independent all year',
  },
  {
    id: 'integrated',
    title: 'Shared',
    desc: 'See all departments’ plans from the first month.',
    recommended: false,
    shortBadge: 'Shared all year',
  },
]);

function getOrderedSeatList(domainId, labelPack) {
  const fashion = domainId === 'fashion_house';
  const seats = getRoleplaySeatsForDomain(domainId);
  const applyHubs = (text) => fashion && labelPack?.hubs
    ? text.replaceAll('Automated Hub', resolvePackLabel(labelPack, 'hubs.auto', 'Automated Hub'))
      .replaceAll('Manual Overflow Site', resolvePackLabel(labelPack, 'hubs.manual', 'Manual Overflow Site'))
    : text;
  return SEAT_IDS.map(id => {
    const seat = seats[id];
    const label = (fallback) => resolvePackLabel(labelPack, `seats.${id}`, fallback);
    return {
      id, num: seat.seatNum,
      tableTitle: label(!fashion && id === 'sales' ? 'Commercial & Sales' : seat.shortTitle),
      shortTitle: label(seat.shortTitle),
      fullTitle: label(seat.title),
      levers: applyHubs(fashion ? seat.leversSummary : LOBBY_LEVERS[id]),
      mandate: applyHubs(seat.mandate),
    };
  });
}

function getHostSubmitButtonLabel(draft = {}, isConnecting = false) {
  if (isConnecting) return 'Connecting...';
  return draft?.matchType === 'roleplay'
    ? 'Create live workshop →'
    : 'Create live competition →';
}

function buildMatchTypeSwitchHtml(draft = {}) {
  const isRoleplay = draft?.matchType === 'roleplay';
  return `<div class="mp-field">
    <span class="mp-label">Exercise</span>
    <div class="mp-choice-grid" role="group" aria-label="Match format">
      <button type="button" class="mp-choice-card${!isRoleplay ? ' is-selected' : ''}" data-mp-match-type="arena" aria-pressed="${!isRoleplay}">
        <span class="rp-card-top"><strong>Live competition</strong></span>
        <span>Compare individual plans for the same scenario.</span>
      </button>
      <button type="button" class="mp-choice-card${isRoleplay ? ' is-selected' : ''}" data-mp-match-type="roleplay" aria-pressed="${isRoleplay}">
        <span class="rp-card-top"><strong>Team workshop</strong></span>
        <span>Five departments plan together for one company.</span>
      </button>
    </div>
  </div>`;
}

function buildRoleplayHostOptionsHtml(draft = {}, opts = {}) {
  if (draft?.matchType && draft.matchType !== 'roleplay') return '';
  const domainId = resolveDomainId({ domainId: draft?.domainId || opts?.domainId, scenarioId: draft?.scenarioId });
  const labelPack = draft?.labelPack || opts?.labelPack || null;
  const seats = getOrderedSeatList(domainId, labelPack);
  const activeFog = FOG_MODE_CARDS.some((f) => f.id === draft?.fogMode) ? draft.fogMode : 'siloed';
  const rawSeat = draft?.initialSeatId || draft?.seatId || 'sales';
  const activeSeat = seats.find((s) => s.id === rawSeat) || seats[1] || seats[0];

  const fogCardsHtml = FOG_MODE_CARDS.map((f) => {
    const isSel = f.id === activeFog;
    const recBadge = f.recommended ? '<span class="badge badge-good">Recommended</span>' : '';
    return `<button type="button" class="mp-choice-card${isSel ? ' is-selected' : ''}" data-rp-fog-mode="${escapeHtml(f.id)}" aria-pressed="${isSel}">
      <span class="rp-card-top"><strong>${escapeHtml(f.title)}</strong>${recBadge}</span>
      <span>${escapeHtml(f.desc)}</span>
    </button>`;
  }).join('');

  const seatPillsHtml = seats.map((s) => {
    const isAct = s.id === activeSeat.id;
    return `<button type="button" class="pill-btn${isAct ? ' is-active' : ''}" data-rp-initial-seat="${escapeHtml(s.id)}" aria-pressed="${isAct}" title="${escapeHtml(s.fullTitle)}">${s.num}. ${escapeHtml(s.shortTitle)}</button>`;
  }).join('');

  return `<div class="rp-host-box" role="region" aria-label="Role-Play IBP Table configuration">
    <div class="mp-field">
      <span class="mp-label">When should departments see each other’s plans?</span>
      <div class="rp-fog-grid" role="group" aria-label="Information visibility arc">${fogCardsHtml}</div>
    </div>
    <div class="mp-field">
      <span class="mp-label">Your role <span class="mp-label-sub">(The computer fills unclaimed roles.)</span></span>
      <div class="mp-pill-row" role="group" aria-label="Your starting functional seat">${seatPillsHtml}</div>
      <div class="rp-seat-preview">
        <strong>Seat ${activeSeat.num} · ${escapeHtml(activeSeat.fullTitle)}:</strong> ${escapeHtml(activeSeat.levers)}<br/>
        <span>Goal · ${escapeHtml(activeSeat.mandate)}.</span>
      </div>
    </div>
  </div>`;
}

function buildRoleplaySeatTableHtml(room, selfId = '', isHost = false, opts = {}) {
  if (!room) return '';
  const cfg = room.config || {};
  const domainId = resolveDomainId({ domainId: cfg.domainId || opts?.domainId, scenarioId: cfg.scenarioId });
  const labelPack = opts?.labelPack || cfg.labelPack || null;
  const seats = getOrderedSeatList(domainId, labelPack);
  const players = Array.isArray(room.players) ? room.players : [];
  const playerById = new Map(players.map((p, idx) => [p.playerId, { ...p, idx }]));
  const seatMap = room.seats && typeof room.seats === 'object' ? room.seats : {};
  const lockedSet = new Set(Array.isArray(room.lockedSeats) ? room.lockedSeats : []);
  const hostFlag = Boolean(isHost || (selfId && room.hostPlayerId === selfId));
  const inFinished = room.phase === 'finished';

  const fogMeta = FOG_MODE_CARDS.find((f) => f.id === cfg.fogMode) || FOG_MODE_CARDS[0];
  const overrideTxt = cfg.fogOverride === 'clear'
    ? ' · Shared now'
    : cfg.fogOverride === 'fog'
      ? ' · Independent now'
      : '';

  const claimedPlayerIds = new Set();
  let humanSeatCount = 0;

  const seatRowsHtml = seats.map((s) => {
    const ownerId = seatMap[s.id] || null;
    const owner = ownerId ? (playerById.get(ownerId) || { playerId: ownerId, name: 'Planner', idx: 0, connected: true }) : null;
    if (owner) {
      humanSeatCount += 1;
      claimedPlayerIds.add(owner.playerId);
    }
    const isMe = Boolean(selfId && ownerId && ownerId === selfId);
    const isOwnerHost = Boolean(owner && (owner.isHost || owner.playerId === room.hostPlayerId));
    const isOnline = owner ? owner.connected !== false : true;
    const isSeatLocked = room.phase === 'playing' && lockedSet.has(s.id);
    const rowCls = isMe ? ' is-self' : !owner ? ' is-ai' : '';

    let holderIdentHtml = '';
    if (owner) {
      const avCls = avatarColorClass(owner.colorIdx, owner.idx);
      const offTag = !isOnline ? '<span class="badge badge-warn">Offline</span>' : '';
      const lockTag = isSeatLocked ? '<span class="badge badge-good">Locked ✓</span>' : '';
      holderIdentHtml = `<div class="mp-player-ident">
        <span class="mp-avatar ${avCls}" aria-hidden="true">${escapeHtml(initialsOf(owner.name))}</span>
        <span class="mp-player-name">${escapeHtml(owner.name || 'Planner')}</span>
        ${isMe ? '<span class="mp-you-tag">(You)</span>' : ''}
        ${isOwnerHost ? '<span class="mp-host-tag">Host ★</span>' : ''}
        ${offTag}${lockTag}
      </div>`;
    } else {
      holderIdentHtml = `<div class="mp-player-ident">
        <span class="mp-avatar is-bot" aria-hidden="true">${iconSvg('cpu', 14)}</span>
        <span class="rp-ai-label">Computer plan</span>
      </div>`;
    }

    let actionBtnsHtml = '';
    if (!inFinished) {
      if (isMe) {
        actionBtnsHtml = `<button type="button" class="btn btn-sm rp-seat-btn" data-rp-release="${escapeHtml(s.id)}" aria-label="Release ${escapeHtml(s.tableTitle)} seat to computer">Release role</button>`;
      } else if (!owner) {
        actionBtnsHtml = `<button type="button" class="btn btn-sm btn-cobalt rp-seat-btn" data-rp-claim="${escapeHtml(s.id)}" aria-label="Take role: ${escapeHtml(s.tableTitle)}">Take role</button>`;
      } else if (hostFlag || !isOnline) {
        const takeBtn = `<button type="button" class="btn btn-sm rp-seat-btn" data-rp-claim="${escapeHtml(s.id)}" aria-label="Take role: ${escapeHtml(s.tableTitle)}">Take role</button>`;
        const relBtn = hostFlag
          ? `<button type="button" class="btn btn-sm rp-seat-btn" data-rp-release="${escapeHtml(s.id)}" aria-label="Release role: ${escapeHtml(s.tableTitle)}">Release role</button>`
          : '';
        actionBtnsHtml = `${takeBtn}${relBtn}`;
      }
    }

    return `<li class="rp-seat-row${rowCls}">
      <div class="rp-seat-main">
        <span class="rp-seat-num">${s.num}</span>
        <div class="rp-seat-copy">
          <span class="rp-seat-title">${s.num}. ${escapeHtml(s.tableTitle)} <span class="mp-label-sub">· ${escapeHtml(s.fullTitle)}</span></span>
          <span class="rp-seat-levers">${escapeHtml(s.levers)}</span>
        </div>
      </div>
      <div class="rp-seat-holder">${holderIdentHtml}${actionBtnsHtml}</div>
    </li>`;
  }).join('');

  const observers = players.filter((p) => !claimedPlayerIds.has(p.playerId));
  const observersHtml = observers.length > 0
    ? `<div class="rp-observers-bar"><strong>Observers</strong> ${observers.map((p) => `${escapeHtml(p.name || 'Planner')}${selfId && p.playerId === selfId ? ' (You)' : ''}`).join(', ')} — click <strong>Take role</strong> on any open role above.</div>`
    : '';

  const aiCount = Math.max(0, seats.length - humanSeatCount);
  return `<div class="rp-round-table" role="region" aria-label="Workshop roles">
    <div class="rp-round-head">
      <h3 class="mp-section-title">Workshop roles</h3>
      <div class="mp-pill-row">
        <span class="badge badge-good">${humanSeatCount}/5 assigned · ${aiCount} computer</span>
        <span class="badge badge-cobalt">${escapeHtml(fogMeta.shortBadge + overrideTxt)}</span>
      </div>
    </div>
    <ul class="rp-seat-list">${seatRowsHtml}</ul>
    ${observersHtml}
  </div>`;
}

// --- Lobby Modal Controller ---

const TIMER_OPTIONS = Array.from(VALID_TIMERS, sec => ({ sec, label: sec ? `${sec}s` : 'Untimed' }));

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
      fogMode: FOG_MODES.includes(dc.fogMode) ? dc.fogMode : 'siloed',
      initialSeatId: SEAT_IDS.includes(dc.initialSeatId) ? dc.initialSeatId : 'sales',
      scenarioId: baseSc.id, seed: baseSeed, seedTouched: false,
      horizonMonths: Number(dc.horizonMonths) === 6 ? 6 : 12,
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
  const maxMonths = room.config?.horizonMonths === 6 ? 6 : 12;
  const mDone = Math.max(0, Math.min(maxMonths, Number(p.monthIndex) || 0));
  if (p.finished || mDone >= maxMonths || room.phase === 'finished') return { label: 'Finished', cls: 'badge-good' };
  const isSync = (room.config?.paceMode || 'sync') === 'sync';
  if (isSync && p.readyForCurrentMonth) return { label: 'Ready ✓', cls: 'badge-good' };
  return { label: `Month ${Math.min(maxMonths, Math.max(1, (isSync ? Number(room.currentMonth) || 0 : mDone) + 1))}`, cls: 'badge-cobalt' };
}

function buildDisconnectedHtml(draft, ctx) {
  const isHostTab = draft.tab !== 'join', isConnecting = ctx.status === 'connecting', isRoleplay = draft.matchType === 'roleplay';
  const errMsg = ctx.error || draft.localError || '';
  const privacyNote = `<p class="mp-label-sub">${isRoleplay ? 'Practising alone stays on this device. ' : ''}Live rooms send names, decisions and notes through a relay. In shared planning, others see drafts as you edit. Use fictional data.</p>`;
  const activeSc = ALL_SCENARIOS.find((s) => s.id === draft.scenarioId) || SCENARIOS[0];
  const isRace = !isRoleplay && draft.paceMode === 'race';
  const errorHtml = errMsg ? `<div class="mp-error-banner" id="mp-error-banner" role="alert">${iconSvg('alert', 16)}<span>${escapeHtml(errMsg)}</span></div>` : '';
  const hasErr = Boolean(draft.localError);
  const errAttrs = (bad) => (bad && errMsg ? ' aria-invalid="true" aria-describedby="mp-error-banner"' : '');
  const tabsHtml = `<div class="mp-tabs" role="tablist" aria-label="Multiplayer mode"><button type="button" class="mp-tab-btn${isHostTab ? ' is-active' : ''}" id="mp-tab-host" role="tab" aria-selected="${isHostTab}" aria-controls="mp-host-panel" data-mp-tab="host">${iconSvg('network', 15)} <span>Host</span></button><button type="button" class="mp-tab-btn${!isHostTab ? ' is-active' : ''}" id="mp-tab-join" role="tab" aria-selected="${!isHostTab}" aria-controls="mp-join-panel" data-mp-tab="join">${iconSvg('users', 15)} <span>Join with code</span></button></div>`;

  if (!isHostTab) {
    const badCode = hasErr && /room code/i.test(draft.localError);
    return `<header class="mp-modal-header"><div><span class="mp-eyebrow">Live room</span><h2 class="mp-modal-title" id="mp-modal-title">Join live room</h2></div><button type="button" class="mp-close-btn" id="mp-close-btn" aria-label="Close multiplayer modal">×</button></header>
      ${tabsHtml}${errorHtml}
      <div id="mp-join-panel" role="tabpanel" aria-labelledby="mp-tab-join">
      <form class="mp-form" id="mp-join-form" novalidate>
        <div class="mp-field"><label class="mp-label" for="mp-join-code">6-Character Room Code</label><input id="mp-join-code" class="field-input mp-code-input tabular" type="text" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="K7M4P2" value="${escapeHtml(draft.joinCode)}"${errAttrs(badCode)} /><span class="mp-hint">Enter the 6-character code shared by the Host or scan their invite QR code.</span></div>
        <div class="mp-field"><label class="mp-label" for="mp-join-name">Your name</label><input id="mp-join-name" class="field-input mp-text-input" type="text" maxlength="24" autocomplete="nickname" placeholder="e.g. Alex (Supply VP)" value="${escapeHtml(draft.joinName)}" /></div>
        ${privacyNote}
        <div class="mp-form-actions"><button type="submit" class="btn btn-primary btn-lg mp-submit-btn" id="mp-join-submit"${isConnecting ? ' disabled' : ''}>${isConnecting ? 'Connecting...' : 'Join room →'}</button></div>
      </form></div>`;
  }

  const renderScOpts = (list) => list.map((sc) => `<option value="${escapeHtml(sc.id)}"${sc.id === draft.scenarioId ? ' selected' : ''}>${escapeHtml(sc.name)} (${escapeHtml(sc.difficulty)})</option>`).join('');
  const scSelectHtml = `<select id="mp-scenario-select" class="field-select"><optgroup label="Consumer Goods">${renderScOpts(getScenariosForDomain('consumer_goods'))}</optgroup><optgroup label="Multi-Brand Fashion House">${renderScOpts(getScenariosForDomain('fashion_house'))}</optgroup></select>`;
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
        <button type="button" class="mp-choice-card${draft.depthRule !== 'simple' ? ' is-selected' : ''}" data-mp-depth="any" aria-pressed="${draft.depthRule !== 'simple'}"><strong>Free Choice (Executive or Detailed)</strong><span>Planners switch freely between 1-screen Executive view and 6-Stage IBP</span></button>
        <button type="button" class="mp-choice-card${draft.depthRule === 'simple' ? ' is-selected' : ''}" data-mp-depth="simple" aria-pressed="${draft.depthRule === 'simple'}"><strong>Executive only</strong><span>Fast 10-minute group format locked to the 1-screen Executive cockpit</span></button>
      </div></div>`;
  const soloReturnBtn = ctx.soloRoleplay ? '<button type="button" class="btn btn-lg" id="mp-resume-solo-rp">Return to Solo Table →</button>' : '';
  const soloStartBtn = isRoleplay
    ? `<button type="button" class="btn btn-cobalt btn-lg mp-solo-submit-btn" id="mp-start-solo-rp">${iconSvg('play', 14)} Practice with four computer roles</button>`
    : '';
  const badSeed = hasErr && /seed/i.test(draft.localError);

  return `<header class="mp-modal-header"><div><h2 class="mp-modal-title" id="mp-modal-title">${isRoleplay ? 'Team workshop' : 'Live competition'}</h2></div><button type="button" class="mp-close-btn" id="mp-close-btn" aria-label="Close multiplayer modal">×</button></header>
    ${tabsHtml}${errorHtml}
    <div id="mp-host-panel" role="tabpanel" aria-labelledby="mp-tab-host">
    <form class="mp-form" id="mp-host-form" novalidate>
      ${buildMatchTypeSwitchHtml(draft)}
      <div class="mp-field-row">
        <div class="mp-field mp-field-grow"><label class="mp-label" for="mp-host-name">Your name</label><input id="mp-host-name" class="field-input mp-text-input" type="text" maxlength="24" autocomplete="nickname" placeholder="e.g. Sofia (Commercial)" value="${escapeHtml(draft.hostName)}" /></div>
        <div class="mp-field"><label class="mp-label" for="mp-seed-input">Seed</label><div class="mp-seed-controls"><input id="mp-seed-input" class="field-input field-input-seed tabular" type="number" min="1" max="99999" step="1" inputmode="numeric" value="${escapeHtml(String(draft.seed))}"${errAttrs(badSeed)} /><button type="button" class="btn btn-sm" id="mp-roll-seed">${iconSvg('spark', 14)} Random</button></div></div>
      </div>
      <div class="mp-field"><label class="mp-label" for="mp-scenario-select">Scenario <span class="mp-label-sub">(${escapeHtml(activeSc.difficulty)} · ${escapeHtml(activeSc.subtitle)})</span></label>${scSelectHtml}</div>
      <div class="mp-field"><span class="mp-label">Horizon</span><div class="mp-pill-row" role="group" aria-label="Simulation horizon">${[[6, '6-month sprint'], [12, '12-month year']].map(([h, lbl]) => {
        const act = (Number(draft.horizonMonths) === 6 ? 6 : 12) === h;
        return `<button type="button" class="pill-btn${act ? ' is-active' : ''}" data-mp-horizon="${h}" aria-pressed="${act}">${lbl}</button>`;
      }).join('')}</div></div>
      ${isRoleplay ? buildRoleplayHostOptionsHtml(draft, { labelPack: ctx.activePack }) : ''}${arenaRulesHtml}
      <div class="mp-field"><span class="mp-label">Time per month <span class="mp-label-sub">${isRace ? '(Untimed in Free-Pace Race)' : isRoleplay ? '(Shared deadline · live rooms only)' : '(Shared deadline)'}</span></span><div class="mp-pill-row" role="group" aria-label="Turn timer">${timerBtnsHtml}</div></div>
      ${privacyNote}
      <div class="mp-form-actions">${soloReturnBtn}${soloStartBtn}<button type="submit" class="btn btn-primary btn-lg mp-submit-btn" id="mp-create-submit"${isConnecting ? ' disabled' : ''}>${escapeHtml(getHostSubmitButtonLabel(draft, isConnecting))}</button></div>
    </form></div>`;
}

function buildConnectedLobbyHtml(hostEl, room, ctx) {
  const selfId = ctx.playerId || ctx.selfId || '', isHost = Boolean(ctx.isHost ?? (selfId && room.hostPlayerId === selfId));
  const players = Array.isArray(room.players) ? room.players : [], cfg = room.config || {};
  const isRoleplay = cfg.matchType === 'roleplay', isSync = isRoleplay || (cfg.paceMode || 'sync') === 'sync';
  const scName = ALL_SCENARIOS.find((s) => s.id === cfg.scenarioId)?.name || cfg.scenarioId || 'Balanced Year';
  const timerTxt = isSync && Number(cfg.timerSec) > 0 ? `${Number(cfg.timerSec)}s Timer` : 'Untimed';
  const fogTxt = cfg.fogMode === 'siloed' ? 'Independent' : cfg.fogMode === 'integrated' ? 'Shared' : 'Share after six months';
  const depthTxt = cfg.depthRule === 'simple' ? 'Executive only' : 'Executive or Detailed';
  const configSummary = isRoleplay
    ? `${scName} · Seed #${cfg.seed ?? 2026} · Team workshop · ${fogTxt} · ${timerTxt}`
    : `${scName} · Seed #${cfg.seed ?? 2026} · ${isSync ? 'Sync Turn-by-Turn' : 'Free-Pace Race'} · ${depthTxt} · ${timerTxt}`;

  const isLocalTabs = ctx.transport === 'local-tabs';
  const transportBadge = ctx.status === 'reconnecting'
    ? '<span class="badge badge-warn">● Reconnecting…</span>'
    : `<span class="badge ${isLocalTabs ? 'badge-cobalt' : 'badge-good'}">${isLocalTabs ? '● Local Multi-Tab' : '● Live relay'}</span>`;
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
      return `<li class="mp-roster-row${isMe ? ' is-self' : ''}"><div class="mp-player-ident"><span class="mp-avatar ${avatarColorClass(p.colorIdx, idx)}" aria-hidden="true">${escapeHtml(initialsOf(p.name))}</span><span class="mp-player-name">${escapeHtml(p.name || 'Planner')}</span>${isMe ? '<span class="mp-you-tag">(You)</span>' : ''}${pHost ? '<span class="mp-host-tag">Host ★</span>' : ''}</div><div class="mp-player-meta"><span class="mp-conn-dot ${online ? 'is-online' : 'is-offline'}" role="img" title="${online ? 'Connected' : 'Disconnected'}" aria-label="${online ? 'Connected' : 'Disconnected'}"></span><span class="badge ${st.cls}">${escapeHtml(st.label)}</span></div></li>`;
    }).join('');
    rosterBodyHtml = `<div class="mp-roster-head"><h3 class="mp-section-title">Players (${players.length}) + Shadow OR Bot</h3></div>
      <ul class="mp-roster-list">${playerRowsHtml}<li class="mp-roster-row is-bot"><div class="mp-player-ident"><span class="mp-avatar is-bot" aria-hidden="true">${iconSvg('cpu', 15)}</span><div class="mp-bot-copy"><span class="mp-player-name">Shadow OR Optimizer Bot</span><span class="mp-bot-sub">AI Benchmark · Always competes on same seed</span></div></div><span class="badge badge-cobalt">Benchmark</span></li></ul>
      <div class="mp-config-lock">${iconSvg('lock', 14)}<span>${escapeHtml(configSummary)}</span></div>`;
  }

  let primaryActionHtml = '';
  if (room.phase === 'lobby') {
    const startLbl = isRoleplay ? 'Start workshop' : `Start 12-Month Live Match (${players.length} ${players.length === 1 ? 'Player' : 'Players'}) →`;
    primaryActionHtml = isHost
      ? `<button type="button" class="btn btn-primary btn-lg" id="mp-start-btn">${startLbl}</button>`
      : '<span class="mp-wait-host" role="status"><span class="mp-live-dot" aria-hidden="true"></span>Waiting for the host to start</span>';
  } else {
    const revealShortcut = isHost && isSync && room.phase === 'playing' ? '<button type="button" class="btn btn-cobalt" id="mp-lobby-force-reveal">Reveal Current Month Now</button>' : '';
    primaryActionHtml = `${revealShortcut}<button type="button" class="btn btn-primary" id="mp-resume-btn">Return to Match →</button>`;
  }

  return `<header class="mp-modal-header"><div class="mp-header-badges"><span class="mp-room-badge mp-mono">ROOM ${escapeHtml(room.roomCode)}</span>${transportBadge}${isRoleplay ? '<span class="badge badge-good">Team workshop</span>' : ''}<h2 class="sr-only" id="mp-modal-title">Room ${escapeHtml(room.roomCode)} Live Lobby</h2></div><button type="button" class="mp-close-btn" id="mp-close-btn" aria-label="Close multiplayer lobby">×</button></header>
    ${errorHtml}
    <div class="mp-lobby-grid">
      <section class="mp-invite-card" aria-label="Room invite code and QR">
        <span class="mp-eyebrow">Share Room Code</span>
        <div class="mp-big-code mp-mono tabular" id="mp-room-code-display">${escapeHtml(room.roomCode)}</div>
        <button type="button" class="btn ${isCopied ? 'is-adopted' : 'btn-cobalt'} mp-copy-btn" id="mp-copy-link">${isCopied ? '✓ Link Copied' : 'Copy Invite Link'}</button>
        <p id="mp-copy-status" class="mp-hint" role="status" aria-live="polite"></p>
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
  const opener = hostEl._mpOpener;
  hostEl._mpCleanup?.();
  delete hostEl._mpDraft; delete hostEl._mpCopiedUntil; delete hostEl._mpOpener;
  hostEl.innerHTML = '';
  if (opener?.isConnected) opener.focus?.({ preventScroll: true });
}

export function renderMpLobbyModal(hostEl, ctx = {}) {
  if (!hostEl) return () => {};
  const wasOpen = Boolean(hostEl.querySelector('.mp-modal-sheet'));
  const opener = wasOpen && hostEl._mpOpener ? hostEl._mpOpener : (typeof document !== 'undefined' ? document.activeElement : null);
  hostEl._mpOpener = opener;
  const focus = wasOpen && rememberFocus(hostEl);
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
  let trapCleanup = () => {};
  const requestClose = () => {
    const restoreTo = hostEl._mpOpener;
    trapCleanup({ restoreFocus: false });
    if (hostEl._mpCleanup === cleanup) delete hostEl._mpCleanup;
    delete hostEl._mpOpener;
    ctx.onClose?.();
    if (restoreTo?.isConnected && !hostEl.querySelector('.mp-modal-sheet')) restoreTo.focus?.({ preventScroll: true });
  };

  trapCleanup = installDialogFocus(hostEl, sheet, {
    onEscape: requestClose,
    restoreTarget: opener,
  });
  const cleanup = () => {
    if (copyTimer && typeof clearTimeout === 'function') clearTimeout(copyTimer);
    trapCleanup({ restoreFocus: false });
    if (hostEl._mpCleanup === cleanup) delete hostEl._mpCleanup;
  };
  hostEl._mpCleanup = cleanup;

  backdrop?.addEventListener('click', (e) => { if (e.target === backdrop) requestClose(); });
  hostEl.querySelector('#mp-close-btn')?.addEventListener('click', requestClose);

  if (!ctx.room) {
    wireRovingTabs(hostEl.querySelector('.mp-tabs'), '[role="tab"]', (tab) => {
      draft.tab = tab.dataset.mpTab === 'join' ? 'join' : 'host'; draft.localError = '';
      rerender(draft.tab === 'join' ? 'mp-tab-join' : 'mp-tab-host');
    });
    bindChoice(hostEl, 'data-mp-tab', value => {
      draft.tab = value === 'join' ? 'join' : 'host'; draft.localError = '';
      rerender(draft.tab === 'join' ? 'mp-join-code' : 'mp-host-name');
    });
    bindChoice(hostEl, 'data-mp-match-type', value => {
      draft.matchType = value === 'roleplay' ? 'roleplay' : 'arena'; draft.localError = ''; rerender();
    });
    bindChoice(hostEl, 'data-rp-fog-mode', value => {
      if (FOG_MODES.includes(value)) { draft.fogMode = value; rerender(); }
    });
    bindChoice(hostEl, 'data-rp-initial-seat', value => {
      if (SEAT_IDS.includes(value)) { draft.initialSeatId = value; ctx.onSwapSoloSeat?.(draft.initialSeatId); rerender(); }
    });
    bindChoice(hostEl, 'data-mp-horizon', value => { draft.horizonMonths = Number(value) === 6 ? 6 : 12; rerender(); });
    hostEl.querySelector('#mp-start-solo-rp')?.addEventListener('click', () => {
      const seed = parseValidSeed(draft.seed);
      if (seed === null) { draft.localError = 'Enter a valid shared seed between 1 and 99,999.'; rerender('mp-seed-input'); return; }
      draft.localError = '';
      ctx.onStartSoloRoleplay?.({ scenarioId: draft.scenarioId, seed, fogMode: draft.fogMode, initialSeatId: draft.initialSeatId, horizonMonths: Number(draft.horizonMonths) === 6 ? 6 : 12 });
    });
    hostEl.querySelector('#mp-resume-solo-rp')?.addEventListener('click', requestClose);
    hostEl.querySelector('#mp-host-name')?.addEventListener('input', (e) => { draft.hostName = e.target.value.slice(0, 24); });
    hostEl.querySelector('#mp-join-name')?.addEventListener('input', (e) => { draft.joinName = e.target.value.slice(0, 24); });
    const clearFieldError = (inputEl) => {
      draft.localError = '';
      inputEl?.removeAttribute?.('aria-invalid');
      inputEl?.removeAttribute?.('aria-describedby');
      hostEl.querySelector('#mp-error-banner')?.remove?.();
    };
    hostEl.querySelector('#mp-join-code')?.addEventListener('input', (e) => {
      const clean = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      if (e.target.value !== clean) e.target.value = clean;
      draft.joinCode = clean; clearFieldError(e.target);
    });
    hostEl.querySelector('#mp-seed-input')?.addEventListener('input', (e) => { draft.seed = e.target.value; draft.seedTouched = true; clearFieldError(e.target); });
    hostEl.querySelector('#mp-roll-seed')?.addEventListener('click', () => {
      draft.seed = rollFreshRunSeed(parseValidSeed(draft.seed) ?? 2026); draft.seedTouched = true; draft.localError = ''; rerender('mp-roll-seed');
    });
    hostEl.querySelector('#mp-scenario-select')?.addEventListener('change', (e) => {
      const sc = ALL_SCENARIOS.find((s) => s.id === e.target.value) || SCENARIOS[0];
      draft.scenarioId = sc.id; if (!draft.seedTouched) draft.seed = sc.defaultSeed; rerender('mp-scenario-select');
    });
    bindChoice(hostEl, 'data-mp-pace', value => { draft.paceMode = value === 'race' ? 'race' : 'sync'; rerender(); });
    bindChoice(hostEl, 'data-mp-depth', value => { draft.depthRule = value === 'simple' ? 'simple' : 'any'; rerender(); });
    bindChoice(hostEl, 'data-mp-timer', value => { draft.timerSec = Number(value) || 0; rerender(); });
    hostEl.querySelector('#mp-host-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const seed = parseValidSeed(draft.seed);
      if (seed === null) { draft.localError = 'Enter a valid shared seed between 1 and 99,999.'; rerender('mp-seed-input'); return; }
      draft.localError = '';
      const horizonMonths = Number(draft.horizonMonths) === 6 ? 6 : 12;
      const config = draft.matchType === 'roleplay'
        ? { matchType: 'roleplay', fogMode: draft.fogMode, initialSeatId: draft.initialSeatId, scenarioId: draft.scenarioId, seed, horizonMonths, paceMode: 'sync', timerSec: draft.timerSec }
        : { matchType: 'arena', scenarioId: draft.scenarioId, seed, horizonMonths, paceMode: draft.paceMode, depthRule: draft.depthRule, timerSec: draft.paceMode === 'sync' ? draft.timerSec : 0 };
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
    hostEl.querySelector('#mp-copy-link')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const statusEl = hostEl.querySelector('#mp-copy-status');
      const copied = await copyShareUrlToClipboard(inviteUrl, { skipHistory: true });
      if (!hostEl.contains(btn)) return;
      if (copied) {
        hostEl._mpCopiedUntil = Date.now() + 2000;
        btn.textContent = '✓ Link Copied'; btn.classList.add('is-adopted'); btn.classList.remove('btn-cobalt');
        if (statusEl) statusEl.textContent = 'Invite link copied to clipboard.';
        if (copyTimer) clearTimeout(copyTimer);
        copyTimer = setTimeout(() => { if (hostEl.contains(btn)) { btn.textContent = 'Copy Invite Link'; btn.classList.remove('is-adopted'); btn.classList.add('btn-cobalt'); } }, 2000);
      } else if (statusEl) {
        statusEl.innerHTML = `Copy failed — select link: <input type="text" class="copy-fallback-input" readonly value="${escapeHtml(inviteUrl)}" aria-label="Invite link" />`;
        const inp = statusEl.querySelector('input'); inp?.focus?.({ preventScroll: true }); inp?.select?.();
      }
    });
    hostEl.querySelector('#mp-include-pack')?.addEventListener('change', (e) => {
      ctx.onToggleIncludePack?.(Boolean(e.target.checked));
    });
    bindChoice(hostEl, 'data-rp-claim', value => ctx.onClaimSeat?.(value, 'claim'));
    bindChoice(hostEl, 'data-rp-release', value => ctx.onClaimSeat?.(value, 'release'));
    hostEl.querySelector('#mp-leave-btn')?.addEventListener('click', () => ctx.onLeaveRoom?.());
    hostEl.querySelector('#mp-start-btn')?.addEventListener('click', () => ctx.onStartGame?.());
    hostEl.querySelector('#mp-resume-btn')?.addEventListener('click', () => (ctx.onResume ? ctx.onResume() : requestClose()));
    hostEl.querySelector('#mp-lobby-force-reveal')?.addEventListener('click', () => ctx.onForceReveal?.());
  }

  if (focus) focus.restore();
  else if (!wasOpen) {
    hostEl.querySelector('#mp-join-code, #mp-host-name, #mp-start-btn, #mp-resume-btn, #mp-copy-link, #mp-close-btn')?.focus?.({ preventScroll: true });
  }
  return cleanup;
}
