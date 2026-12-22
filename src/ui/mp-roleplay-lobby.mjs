/**
 * ChainCraft — Role-Play Match-Format Switcher, Fog Arc Options & 5-Seat IBP Round Table
 * Pure ESM HTML builders & event helpers for Disconnected Host Setup and Connected Room Lobby.
 */

import { resolveDomainId } from '../engine/domain-packs.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
import { SEAT_IDS, getRoleplaySeatsForDomain } from '../engine/roleplay-silos.mjs';
import { escapeHtml } from './format.mjs';
import { iconSvg } from './icons.mjs';
import { avatarColorClass, initialsOf } from './mp-hud.mjs';

const CANONICAL_SEAT_ORDER = ['portfolio', 'sales', 'operations', 'logistics', 'customer'];

const SEAT_LOBBY_META = Object.freeze({
  portfolio: {
    num: 1,
    tableTitle: 'Assortment',
    fullTitle: 'Assortment & Merchandising Lead',
    levers: 'SKU Tail Cut (0–35%) · NPI Hero Gate · Master-Carton Pre-Pack',
    mandate: 'Protect brand breadth, Hero capsule excitement & top-line assortment reach',
  },
  sales: {
    num: 2,
    tableTitle: 'Commercial & Sales',
    fullTitle: 'Commercial & Sales VP',
    levers: 'Forecast Model · Sales Consensus Weight · Auto-Debias · Markdown Stance',
    mandate: 'Maximize top-line revenue growth, promo capture & product availability',
  },
  operations: {
    num: 3,
    tableTitle: 'Supply Ops',
    fullTitle: 'Manufacturing & Supply Ops VP',
    levers: 'Operations Pushback Response · Peak Pull-Forward Schedule',
    mandate: 'Keep factory unit COGS low, avoid unbudgeted overtime & stabilize line schedules',
  },
  logistics: {
    num: 4,
    tableTitle: 'Logistics',
    fullTitle: 'Logistics & Network Director',
    levers: 'Air-Chase Expedite · North/Central DC Hub Shift · Shock Transit Response',
    mandate: 'Balance North/Central DC hubs (<95%), absorb transit shocks & hold <82t CO₂e corridor',
  },
  customer: {
    num: 5,
    tableTitle: 'Customer & CTS',
    fullTitle: 'Customer & Key-Account VP',
    levers: 'Customer Tier Allocation Rule · Account Priority Weights & 95% OTIF SLAs',
    mandate: 'Protect 95% Key-Account / 90% Boutique OTIF SLAs & maximize net pocket margin',
  },
});

const SEAT_LOBBY_META_FASHION = Object.freeze({
  portfolio: {
    num: 1,
    tableTitle: 'Brand Tail',
    fullTitle: 'Assortment & Brand Tail',
    levers: '100k SKU Tail Cut (0–35%) · Capsule Gate · Pre-Pack Mode',
    mandate: 'Trim the 90/10 style tail across houses without starving core replenishment or hero drops',
  },
  sales: {
    num: 2,
    tableTitle: 'Brand Demand',
    fullTitle: 'Brand Margin & Demand VP',
    levers: 'Forecast Model · Brand Weight % · Auto-Debias · Clearance',
    mandate: 'Balance high face gross margin (~62%) against realistic weather-adjusted sell-through',
  },
  operations: {
    num: 3,
    tableTitle: 'Flow Planning',
    fullTitle: 'Supply & Flow Planning Lead',
    levers: 'Capacity Response · Wave Pull-Forward %',
    mandate: 'Smooth NOOS, Main & Express inbound waves so Automated Hub throughput stays inside budget',
  },
  logistics: {
    num: 4,
    tableTitle: 'Flow & Hubs',
    fullTitle: 'Network & Hub Logistics Lead',
    levers: 'Express Air % · Manual Pre-Offload % · Shock Response',
    mandate: 'Proactively pre-stage wholesale waves at 4.0× instead of triggering 6.0× reactive overflow',
  },
  customer: {
    num: 5,
    tableTitle: 'IBP Finance',
    fullTitle: 'IBP Finance & Clearance Controller',
    levers: 'Channel Allocation · All-In Margin & Clearance Guard',
    mandate: 'Convert high face gross margin into real all-in EBT by protecting key accounts & clearing tail stock',
  },
});

const FOG_MODE_CARDS = Object.freeze([
  {
    id: 'workshop_arc',
    title: 'Workshop Arc (Siloed M1–6 → Control Tower M7–12)',
    desc: 'Experience silo blind spots in H1, then unlock full cross-functional visibility in H2',
    recommended: true,
    shortBadge: 'Workshop Arc (Fog M1–6 → Tower M7–12)',
  },
  {
    id: 'siloed',
    title: 'Classic Siloed Fog (All 12 Months)',
    desc: 'Pure functional silos & local KPIs all year',
    recommended: false,
    shortBadge: 'Classic Siloed Fog (M1–12)',
  },
  {
    id: 'integrated',
    title: 'Full Control Tower (All 12 Months)',
    desc: 'Shared end-to-end visibility from Month 1',
    recommended: false,
    shortBadge: 'Full Control Tower (M1–12)',
  },
]);

function lookupEngineSeat(seatId, domainId = 'consumer_goods') {
  const seatMap = getRoleplaySeatsForDomain(domainId);
  if (!seatMap) return null;
  if (Array.isArray(seatMap)) return seatMap.find((s) => s?.id === seatId) || null;
  return seatMap[seatId] || null;
}

function getOrderedSeatList(domainId = 'consumer_goods', labelPack = null) {
  const isFashion = domainId === 'fashion_house';
  const metaMap = isFashion ? SEAT_LOBBY_META_FASHION : SEAT_LOBBY_META;
  const autoHub = resolvePackLabel(labelPack, 'hubs.auto', 'Automated Hub');
  const manHub = resolvePackLabel(labelPack, 'hubs.manual', 'Manual Overflow Site');
  const ids = Array.isArray(SEAT_IDS) && SEAT_IDS.length === 5 ? SEAT_IDS : CANONICAL_SEAT_ORDER;
  return ids.map((id, idx) => {
    const base = metaMap[id] || SEAT_LOBBY_META[id] || { num: idx + 1, tableTitle: id, fullTitle: id, levers: '', mandate: '' };
    const eng = lookupEngineSeat(id, domainId);
    const shortBase = eng?.shortTitle || base.tableTitle;
    const fullBase = eng?.title || base.fullTitle;
    const rawMandate = eng?.mandate || base.mandate;
    const rawLevers = isFashion && eng?.leversSummary ? eng.leversSummary : base.levers;
    const applyHubs = (txt) => (isFashion && labelPack?.hubs
      ? String(txt).replaceAll('Automated Hub', autoHub).replaceAll('Manual Overflow Site', manHub)
      : txt);
    return {
      id,
      num: idx + 1,
      tableTitle: resolvePackLabel(labelPack, `seats.${id}`, base.tableTitle),
      shortTitle: resolvePackLabel(labelPack, `seats.${id}`, shortBase),
      fullTitle: resolvePackLabel(labelPack, `seats.${id}`, fullBase),
      levers: applyHubs(rawLevers),
      mandate: applyHubs(rawMandate),
    };
  });
}

export function getHostSubmitButtonLabel(draft = {}, isConnecting = false) {
  if (isConnecting) return 'Connecting...';
  return draft?.matchType === 'roleplay'
    ? 'Create Live Group Room (QR & Code) →'
    : 'Create Live Room →';
}

export function buildMatchTypeSwitchHtml(draft = {}) {
  const isRoleplay = draft?.matchType === 'roleplay';
  return `<div class="mp-field">
    <span class="mp-label">Match Format</span>
    <div class="mp-choice-grid" role="group" aria-label="Match format">
      <button type="button" class="mp-choice-card${!isRoleplay ? ' is-selected' : ''}" data-mp-match-type="arena" aria-pressed="${!isRoleplay}">
        <span class="rp-card-top"><strong>Head-to-Head Seed Arena</strong><span class="badge badge-neutral">1–8+ Planners</span></span>
        <span>Every player runs their own full company competing on the same seed</span>
      </button>
      <button type="button" class="mp-choice-card${isRoleplay ? ' is-selected' : ''}" data-mp-match-type="roleplay" aria-pressed="${isRoleplay}">
        <span class="rp-card-top"><strong>Role-Play IBP Table (5 Seats)</strong><span class="badge badge-good">Silo Fog → Tower</span></span>
        <span>Players take functional seats (Assortment, Sales, Ops, Logistics, Customer) on one shared company under Silo Fog vs. Control Tower visibility</span>
      </button>
    </div>
  </div>`;
}

export function buildRoleplayHostOptionsHtml(draft = {}, opts = {}) {
  if (draft?.matchType && draft.matchType !== 'roleplay') return '';
  const domainId = resolveDomainId({ domainId: draft?.domainId || opts?.domainId, scenarioId: draft?.scenarioId });
  const labelPack = draft?.labelPack || opts?.labelPack || null;
  const seats = getOrderedSeatList(domainId, labelPack);
  const activeFog = FOG_MODE_CARDS.some((f) => f.id === draft?.fogMode) ? draft.fogMode : 'workshop_arc';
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
      <span class="mp-label">Information Visibility Arc <span class="mp-label-sub">(Silo Fog vs. Integrated Control Tower)</span></span>
      <div class="rp-fog-grid" role="group" aria-label="Information visibility arc">${fogCardsHtml}</div>
    </div>
    <div class="mp-field">
      <span class="mp-label">Your Starting Seat <span class="mp-label-sub">(Unclaimed seats are staffed by AI Silo Peers)</span></span>
      <div class="mp-pill-row" role="group" aria-label="Your starting functional seat">${seatPillsHtml}</div>
      <div class="rp-seat-preview">
        <strong>Seat ${activeSeat.num} · ${escapeHtml(activeSeat.fullTitle)}:</strong> ${escapeHtml(activeSeat.levers)}<br/>
        <span>Local Mandate: ${escapeHtml(activeSeat.mandate)}.</span>
      </div>
    </div>
    <div class="rp-solo-banner">
      <div class="rp-solo-copy">
        <span><strong>Solo or Live Group:</strong> Click <strong>Play Solo Now</strong> below to jump straight into Seat ${activeSeat.num} (${escapeHtml(activeSeat.shortTitle)}) with 4 AI Silo Peers, or create a live QR room for 1–5+ teammates.</span>
      </div>
    </div>
  </div>`;
}

export function buildRoleplaySeatTableHtml(room, selfId = '', isHost = false, opts = {}) {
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
    ? ' · Live Override: Control Tower'
    : cfg.fogOverride === 'fog'
      ? ' · Live Override: Silo Fog'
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
        <span class="rp-ai-label">🤖 AI Silo Peer — Acts on local mandate</span>
      </div>`;
    }

    let actionBtnsHtml = '';
    if (!inFinished) {
      if (isMe) {
        actionBtnsHtml = `<button type="button" class="btn btn-sm rp-seat-btn" data-rp-release="${escapeHtml(s.id)}" aria-label="Release ${escapeHtml(s.tableTitle)} seat to AI">Release to AI</button>`;
      } else if (!owner) {
        actionBtnsHtml = `<button type="button" class="btn btn-sm btn-cobalt rp-seat-btn" data-rp-claim="${escapeHtml(s.id)}" aria-label="Take ${escapeHtml(s.tableTitle)} seat">Take Seat</button>`;
      } else if (hostFlag || !isOnline) {
        const takeBtn = `<button type="button" class="btn btn-sm rp-seat-btn" data-rp-claim="${escapeHtml(s.id)}" aria-label="Take ${escapeHtml(s.tableTitle)} seat">Take Seat</button>`;
        const relBtn = hostFlag
          ? `<button type="button" class="btn btn-sm rp-seat-btn" data-rp-release="${escapeHtml(s.id)}" aria-label="Release ${escapeHtml(s.tableTitle)} seat to AI">Release to AI</button>`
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
    ? `<div class="rp-observers-bar"><strong>At Table (Unseated):</strong> ${observers.map((p) => `${escapeHtml(p.name || 'Planner')}${selfId && p.playerId === selfId ? ' (You)' : ''}`).join(', ')} — click <strong>Take Seat</strong> on any open role above.</div>`
    : '';

  const aiCount = Math.max(0, seats.length - humanSeatCount);
  return `<div class="rp-round-table" role="region" aria-label="5-Seat Functional IBP Round Table">
    <div class="rp-round-head">
      <h3 class="mp-section-title">5-Seat Functional IBP Round Table</h3>
      <div class="mp-pill-row">
        <span class="badge badge-good">${humanSeatCount}/5 Human · ${aiCount} AI Silo</span>
        <span class="badge badge-cobalt">${escapeHtml(fogMeta.shortBadge + overrideTxt)}</span>
      </div>
    </div>
    <ul class="rp-seat-list">${seatRowsHtml}</ul>
    ${observersHtml}
  </div>`;
}
