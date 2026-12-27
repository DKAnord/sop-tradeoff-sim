/**
 * ChainCraft — Interactive 4-Tier Supply Chain Control Tower Graph (SVG)
 * Suppliers → Freight Lanes → Regional Hubs → Channels
 * Pure inline SVG with utilization arcs, pulse bottlenecks & causal inspector.
 */

import { getDomainPack } from '../engine/domain-packs.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
import { iconSvg } from './icons.mjs';
import { escapeHtml, formatCompactUnits, formatPct } from './format.mjs';

const TIER_TITLES = ['Suppliers', 'Freight Lanes', 'Regional Hubs', 'Channels'];

const STATUS_META = {
  ok: { stroke: 'var(--border-strong)', edge: 'var(--primary)', fill: 'var(--primary)', badge: 'badge-good', label: 'Balanced' },
  amber: { stroke: 'var(--amber)', edge: 'var(--amber)', fill: 'var(--amber)', badge: 'badge-warn', label: 'Tight' },
  red: { stroke: 'var(--crimson)', edge: 'var(--crimson)', fill: 'var(--crimson)', badge: 'badge-risk', label: 'Bottleneck' },
};

function getTierIndex(node, oneBased = false) {
  if (typeof node.tier === 'number') {
    const idx = oneBased ? node.tier - 1 : node.tier;
    if (idx >= 0 && idx <= 3) return idx;
    if (idx === 4) return 3;
  }
  const t = String(node.tier || '').toLowerCase();
  if (t.includes('sup') || t.includes('plant') || t.includes('mill')) return 0;
  if (t.includes('freight') || t.includes('lane') || t.includes('transit')) return 1;
  if (t.includes('hub') || t.includes('dc') || t.includes('ware')) return 2;
  if (t.includes('chan') || t.includes('market') || t.includes('cust')) return 3;
  const id = String(node.id || '').toLowerCase();
  if (id.includes('asia') || id.includes('nearshore') || id.includes('mill')) return 0;
  if (id.includes('ocean') || id.includes('air') || id.includes('lane')) return 1;
  if (id.includes('hub')) return 2;
  return 3;
}

function isOneBasedTiers(nodes) {
  const nums = nodes.map((n) => n.tier).filter((t) => typeof t === 'number');
  if (!nums.length) return false;
  return Math.min(...nums) >= 1 && Math.max(...nums) <= 4;
}

const SHORT_COMPACT_LABELS = {
  asia_mill: 'Asia Mill',
  nearshore_plant: 'Nearshore',
  ocean_lane: 'Ocean Lane',
  air_lane: 'Air-Chase',
  north_hub: 'North Hub',
  central_hub: 'Central Hub',
  d2c: 'D2C E-Com',
  wholesale: 'Wholesale',
  retail: 'Retail',
};

const SHORT_MOBILE_LABELS = {
  asia_mill: 'Asia Mill',
  nearshore_plant: 'Nearshore',
  ocean_lane: 'Ocean',
  air_lane: 'Air-Chase',
  north_hub: 'North Hub',
  central_hub: 'Central',
  d2c: 'D2C',
  wholesale: 'Wholesale',
  retail: 'Retail',
};

const MOBILE_TIER_TITLES = ['Suppliers', 'Freight', 'Regional Hubs', 'Channels'];

function shortHubLabel(fullLabel, maxLen = 12) {
  const s = String(fullLabel || '').replace(/\s+DC$/i, '').replace(/\s+Site$/i, '').trim();
  return s.length > maxLen ? `${s.slice(0, maxLen - 1).trim()}…` : s;
}

function applyHubLabelsToNodes(nodes, { domainId = null, labelPack = null, hubLabels = null } = {}) {
  const isFashion = domainId === 'fashion_house';
  const hasCustom = isFashion || Boolean(labelPack?.hubs) || Boolean(hubLabels?.north_hub || hubLabels?.central_hub);
  if (!hasCustom) return { nodes, compactMap: SHORT_COMPACT_LABELS, mobileMap: SHORT_MOBILE_LABELS };
  const pack = getDomainPack(domainId);
  const hub0 = hubLabels?.north_hub || resolvePackLabel(labelPack, 'hubs.auto', pack.hubs[0]?.name || 'Automated Hub');
  const hub1 = hubLabels?.central_hub || resolvePackLabel(labelPack, 'hubs.manual', pack.hubs[1]?.name || 'Manual Overflow Site');
  const hub0Short = hub0.replace(/\s+DC$/i, '');
  const hub1Short = hub1.replace(/\s+DC$/i, '');
  const rewrite = (txt) => String(txt || '')
    .replaceAll('North Hub DC', hub0).replaceAll('North Hub', hub0Short)
    .replaceAll('Central Hub DC', hub1).replaceAll('Central Hub', hub1Short);
  const mapped = nodes.map((n) => {
    if (n.id === 'north_hub') return { ...n, label: hub0, causalNote: rewrite(n.causalNote) };
    if (n.id === 'central_hub') return { ...n, label: hub1, causalNote: rewrite(n.causalNote) };
    return n.causalNote ? { ...n, causalNote: rewrite(n.causalNote) } : n;
  });
  return {
    nodes: mapped,
    compactMap: { ...SHORT_COMPACT_LABELS, north_hub: shortHubLabel(hub0, 15), central_hub: shortHubLabel(hub1, 15) },
    mobileMap: { ...SHORT_MOBILE_LABELS, north_hub: shortHubLabel(hub0, 12), central_hub: shortHubLabel(hub1, 12) },
  };
}

function buildMobileTierGridHtml(nodes, activeId, oneBased, mobileMap = SHORT_MOBILE_LABELS, compactMap = SHORT_COMPACT_LABELS) {
  const tiers = [[], [], [], []];
  nodes.forEach((n) => tiers[getTierIndex(n, oneBased)].push(n));
  return `<div class="sg-mobile-grid" role="group" aria-label="4-tier supply network status">${tiers.map((list, tIdx) => {
    const btns = list.map((n) => {
      const tone = STATUS_META[n.status] ? n.status : 'ok';
      const st = STATUS_META[tone];
      const info = nodeMetricDisplay(n, true, oneBased);
      const isSel = n.id === activeId;
      const isChan = isChannelNode(n, oneBased);
      const name = mobileMap[n.id] || compactMap[n.id] || n.label;
      const pctTxt = `${Math.round(info.pct)}%`;
      const aria = `${n.label}, ${isChan ? 'fill' : 'utilization'} ${pctTxt}, ${st.label}`;
      return `<button type="button" class="sg-mob-node is-${tone}${isSel ? ' is-selected' : ''}" data-node-id="${escapeHtml(n.id)}" aria-pressed="${isSel ? 'true' : 'false'}" aria-label="${escapeHtml(aria)}"><span class="sg-mob-node-top"><span class="sg-mob-node-name">${escapeHtml(name)}</span><span class="sg-mob-node-pct tabular">${escapeHtml(pctTxt)}</span></span><span class="sg-mob-bar" aria-hidden="true"><span class="sg-mob-bar-fill" style="width:${Math.max(2, Math.min(100, info.barPct)).toFixed(0)}%"></span></span></button>`;
    }).join('');
    return `<section class="sg-mob-tier" aria-label="${escapeHtml(MOBILE_TIER_TITLES[tIdx])}"><div class="sg-mob-tier-title">${escapeHtml(MOBILE_TIER_TITLES[tIdx])}</div><div class="sg-mob-tier-nodes">${btns || '<span class="sg-mob-empty">—</span>'}</div></section>`;
  }).join('')}</div>`;
}

const SEV_RANK = { ok: 0, amber: 1, red: 2 };

function worstStatus(...statuses) {
  let best = 'ok';
  for (const s of statuses) {
    if ((SEV_RANK[s] ?? 0) > SEV_RANK[best]) best = s;
  }
  return best;
}

function isChannelNode(node, oneBased) {
  return node?.metricKind === 'fill' || getTierIndex(node, oneBased) === 3 || ['d2c', 'wholesale', 'retail'].includes(String(node?.id || ''));
}

function extractUnitToken(metric) {
  const m = String(metric || '').match(/(\d+(?:\.\d+)?k\s*u(?:\s*\/\s*\d+k)?|\d+(?:\.\d+)?k\s*\/\s*\d+k)/i);
  return m ? m[1].replace(/\s+/g, ' ').replace(' u', 'u') : '';
}

function nodeMetricDisplay(node, compact, oneBased) {
  const isChan = isChannelNode(node, oneBased);
  const rawMetric = String(node.metric || '');
  if (isChan) {
    const pctMatch = rawMetric.match(/(\d+)%\s*$/);
    const fillVal = Number.isFinite(node.fillPct)
      ? Math.min(100, Math.round(node.fillPct))
      : pctMatch ? Math.min(100, Number(pctMatch[1])) : Math.min(100, Math.round(Number(node.utilPct) || 0));
    const unitTok = extractUnitToken(rawMetric).replace(/u$/i, '').trim();
    return {
      pct: fillVal,
      barPct: fillVal,
      text: compact ? `${fillVal}% · ${unitTok || 'fill'}` : `Fill ${fillVal}% · ${unitTok ? `${unitTok} u` : rawMetric}`,
      ariaLabel: `${fillVal}% fill`,
    };
  }
  const util = Math.max(0, Math.min(160, Number(node.utilPct) || 0));
  if (String(node.id) === 'air_lane') {
    const cleanVol = rawMetric.replace(/\s*·\s*\d+%$/, '').trim();
    const shortAir = cleanVol.replace(/\s*·\s*cap\s*\d+k/i, '').replace(/\s*\([^)]+\)/, '').replace(/\s+u$/i, 'u').split('/')[0];
    return {
      pct: util,
      barPct: Math.min(100, util),
      text: compact ? `${formatPct(util, 0)} · ${shortAir.trim()}` : `${formatPct(util, 0)} · ${cleanVol}`,
      ariaLabel: `${formatPct(util, 0)} capacity utilization`,
    };
  }
  const compactTok = rawMetric
    .replace(/\s*·\s*cap\s*(\d+k)/i, '/$1')
    .replace(/\s*flex$/i, '')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s*u$/i, 'u');
  if (compact) {
    const shortPart = compactTok.includes('d · ') ? compactTok.split('d · ')[0] + 'd' : compactTok.split('·')[0].split('/')[0].trim();
    return { pct: util, barPct: Math.min(100, util), text: `${formatPct(util, 0)} · ${shortPart}`, ariaLabel: `${formatPct(util, 0)} utilization` };
  }
  return { pct: util, barPct: Math.min(100, util), text: `${formatPct(util, 0)} · ${rawMetric}`, ariaLabel: `${formatPct(util, 0)} utilization` };
}

function buildMiniArc(cx, cy, r, pct) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const circ = 2 * Math.PI * r;
  const dash = (clamped / 100) * circ;
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--ring-track)" stroke-width="2.6"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" ` +
    `stroke-dasharray="${dash.toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>`;
}

function layoutGraph(nodes, compact, oneBased) {
  const W = compact ? 520 : 880;
  const H = compact ? 156 : 264;
  const nodeW = compact ? 118 : 192;
  const nodeH = compact ? 40 : 66;
  const padX = compact ? 8 : 16;
  const headerY = compact ? 13 : 20;
  const bodyTop = compact ? 19 : 30;
  const bodyBottom = H - (compact ? 3 : 6);
  const availW = W - padX * 2 - nodeW;

  const tiers = [[], [], [], []];
  nodes.forEach((n) => tiers[getTierIndex(n, oneBased)].push(n));

  const positions = new Map();
  const tierX = [0, 1, 2, 3].map((i) => padX + (availW * i) / 3);

  tiers.forEach((list, tIdx) => {
    const count = Math.max(1, list.length);
    const totalH = count * nodeH;
    const gap = Math.max(compact ? 6 : 10, (bodyBottom - bodyTop - totalH) / Math.max(1, count + 1));
    const startY = list.length === 1
      ? bodyTop + (bodyBottom - bodyTop - nodeH) / 2
      : bodyTop + Math.max(1, (bodyBottom - bodyTop - (totalH + gap * (count - 1))) / 2);

    list.forEach((n, idx) => {
      positions.set(n.id, {
        node: n,
        tierIdx: tIdx,
        x: tierX[tIdx],
        y: startY + idx * (nodeH + gap),
        w: nodeW,
        h: nodeH,
      });
    });
  });

  return { W, H, headerY, tierX, nodeW, positions };
}

function edgeColor(edge, nodeById) {
  const fromSt = nodeById?.get(edge.from)?.status;
  const toSt = nodeById?.get(edge.to)?.status;
  const isAir = String(edge.mode || '').toLowerCase() === 'air';
  const eff = isAir ? worstStatus(edge.status, fromSt === 'red' && edge.from === 'air_lane' ? 'red' : 'ok') : worstStatus(edge.status, fromSt, toSt);
  if (eff === 'red') return 'var(--crimson)';
  if (eff === 'amber') return 'var(--amber)';
  if (isAir) return 'var(--cobalt)';
  return 'var(--primary)';
}

function renderInspector(container, nodes, edges, selectedId, oneBased) {
  const host = container.querySelector('.sg-inspector');
  if (!host) return;
  const node = nodes.find((n) => n.id === selectedId);
  if (!node) {
    host.innerHTML = `<div class="sg-inspector-note">${iconSvg('info', 14)} Click any node in the graph to inspect utilization, inbound/outbound flows, and causal bottleneck impact.</div>`;
    return;
  }
  const st = STATUS_META[node.status] || STATUS_META.ok;
  const isChan = isChannelNode(node, oneBased);
  const info = nodeMetricDisplay(node, false, oneBased);
  const inbound = edges.filter((e) => e.to === node.id);
  const outbound = edges.filter((e) => e.from === node.id);
  const labelOf = (id) => nodes.find((n) => n.id === id)?.label || id;
  const flowPills = [
    ...inbound.map((e) => `<span class="sg-flow-pill">In · ${escapeHtml(labelOf(e.from))}: ${formatCompactUnits(e.flowUnits)} u</span>`),
    ...outbound.map((e) => `<span class="sg-flow-pill">Out · ${escapeHtml(labelOf(e.to))}: ${formatCompactUnits(e.flowUnits)} u</span>`),
  ];
  const pulse = node.status === 'red' ? '<span class="status-dot is-pulse" aria-hidden="true"></span>' : '';

  host.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 12px">
      <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;min-width:0">
        <strong style="font-size:0.86rem">${escapeHtml(node.label)}</strong>
        <span class="badge badge-neutral">${escapeHtml(TIER_TITLES[getTierIndex(node, oneBased)])}</span>
        <span class="badge ${st.badge}">${pulse}${st.label} · ${isChan ? 'Fill ' : ''}${formatPct(info.pct, 0)}</span>
        <span class="sg-inspector-note">${escapeHtml(node.causalNote || 'Operating within normal policy bounds across this tier.')}</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        <span class="card-subtitle tabular">${escapeHtml(node.metric || '')}</span>
        ${flowPills.join('')}
      </div>
    </div>
  `;
}

/**
 * Render interactive 4-tier Supply Chain Control Tower SVG into `container`.
 */
export function renderSupplyGraph(container, graph, options = {}) {
  const { compact = false, selectedNodeId = null, onNodeSelect = null, domainId = null, labelPack = null, hubLabels = null, resolvedFillPct = null } = options;
  const rawNodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  if (!rawNodes.length) {
    container.innerHTML = '<div class="chart-empty">Supply network data unavailable for this cycle.</div>';
    return;
  }
  const { nodes: hubNodes, compactMap, mobileMap } = applyHubLabelsToNodes(rawNodes, { domainId, labelPack, hubLabels });
  const oneBased = isOneBasedTiers(hubNodes);
  const hasResolvedFill = resolvedFillPct !== null && resolvedFillPct !== undefined && Number.isFinite(Number(resolvedFillPct));
  const clampedFill = hasResolvedFill ? Math.max(0, Math.min(100, Math.round(Number(resolvedFillPct)))) : null;
  const channelNodes = hubNodes.filter((n) => isChannelNode(n, oneBased));
  const channelsDiffer = new Set(channelNodes.map((n) => Math.round(Number(n.utilPct) || 0))).size > 1;
  const nodes = hasResolvedFill && !channelsDiffer
    ? hubNodes.map((n) => {
      if (!isChannelNode(n, oneBased)) return n;
      const st = clampedFill < 90 ? 'red' : clampedFill < 96 ? 'amber' : 'ok';
      return { ...n, fillPct: clampedFill, status: st };
    })
    : hubNodes;

  let activeId = selectedNodeId;
  if (!compact && !activeId) {
    const worst = [...nodes].sort((a, b) => (SEV_RANK[b.status] || 0) - (SEV_RANK[a.status] || 0) || (Number(b.utilPct) || 0) - (Number(a.utilPct) || 0))[0];
    activeId = worst?.id || nodes[0].id;
  }
  const redCount = nodes.filter((n) => n.status === 'red').length;
  const amberCount = nodes.filter((n) => n.status === 'amber').length;
  const okCount = nodes.length - redCount - amberCount;

  const { W, H, headerY, tierX, nodeW, positions } = layoutGraph(nodes, compact, oneBased);
  const maxFlow = Math.max(1, ...edges.map((e) => Number(e.flowUnits) || 0));
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  const headersSvg = TIER_TITLES.map((title, idx) =>
    `<text x="${(tierX[idx] + nodeW / 2).toFixed(1)}" y="${headerY}" text-anchor="middle" fill="var(--ink-muted)" font-size="${compact ? 13.2 : 13.5}" font-weight="650">${compact && title === 'Freight Lanes' ? 'Freight' : compact && title === 'Regional Hubs' ? 'Hubs' : title}</text>`
  ).join('');
  const labelById = new Map(nodes.map((n) => [n.id, n.label]));

  const edgesSvg = edges.map((e) => {
    const a = positions.get(e.from);
    const b = positions.get(e.to);
    if (!a || !b) return '';
    const x1 = a.x + a.w;
    const y1 = a.y + a.h / 2;
    const x2 = b.x;
    const y2 = b.y + b.h / 2;
    const dx = Math.max(compact ? 10 : 24, (x2 - x1) * 0.48);
    const width = 1.6 + (Math.max(0, Number(e.flowUnits) || 0) / maxFlow) * (compact ? 4.0 : 5.8);
    const col = edgeColor(e, nodeById);
    const isAir = String(e.mode || '').toLowerCase() === 'air';
    const dashed = isAir ? ' stroke-dasharray="5 3"' : '';
    const active = activeId && (e.from === activeId || e.to === activeId);
    const opacity = activeId ? (active ? 0.94 : 0.25) : 0.68;
    const tip = `${labelById.get(e.from) || e.from} → ${labelById.get(e.to) || e.to}: ${formatCompactUnits(e.flowUnits)} units (${e.mode || 'flow'})`;
    return `<path d="M${x1.toFixed(1)},${y1.toFixed(1)} C${(x1 + dx).toFixed(1)},${y1.toFixed(1)} ${(x2 - dx).toFixed(1)},${y2.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}" fill="none" stroke="${col}" stroke-width="${width.toFixed(2)}" stroke-linecap="round" opacity="${opacity}"${dashed}><title>${escapeHtml(tip)}</title></path>`;
  }).join('');

  const nodesSvg = nodes.map((n) => {
    const p = positions.get(n.id);
    if (!p) return '';
    const st = STATUS_META[n.status] || STATUS_META.ok;
    const info = nodeMetricDisplay(n, compact, oneBased);
    const isSel = n.id === activeId;
    const isRed = n.status === 'red';
    const barW = p.w - (compact ? 14 : 20);
    const barFillW = Math.min(barW, Math.max(2, (info.barPct / 100) * barW));
    const stroke = isSel ? 'var(--cobalt)' : st.stroke;
    const strokeW = isSel ? 2.4 : isRed ? 2 : 1.4;
    const bgFill = isSel ? 'var(--cobalt-soft)' : isRed ? 'var(--crimson-soft)' : 'var(--surface)';
    const pulseRect = isRed
      ? `<rect class="sg-pulse-ring" x="${(p.x - 2).toFixed(1)}" y="${(p.y - 2).toFixed(1)}" width="${(p.w + 4).toFixed(1)}" height="${(p.h + 4).toFixed(1)}" rx="13" fill="none" stroke="var(--crimson)" stroke-width="1.8" pointer-events="none"/>`
      : '';
    const labelStr = compact ? (compactMap[n.id] || n.label) : n.label;
    const arcSvg = compact
      ? ''
      : `<g style="color:${st.fill}">${buildMiniArc(p.x + p.w - 17, p.y + 18, 8, info.barPct)}</g>`;
    const lx = p.x + (compact ? 7 : 10);
    const glyph = n.status === 'red' ? '! ' : n.status === 'amber' ? '~ ' : '';
    const clipId = `sg-clip-${escapeHtml(n.id)}`;

    return `
      <g class="sg-node" data-node-id="${escapeHtml(n.id)}" role="button" tabindex="0" aria-pressed="${isSel ? 'true' : 'false'}" aria-label="${escapeHtml(n.label)}, ${escapeHtml(info.ariaLabel)}, ${st.label}">
        <clipPath id="${clipId}"><rect x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" width="${(p.w - 4).toFixed(1)}" height="${p.h.toFixed(1)}" rx="9"/></clipPath>
        ${pulseRect}
        <rect class="sg-node-box" x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" width="${p.w.toFixed(1)}" height="${p.h.toFixed(1)}" rx="9" fill="${bgFill}" stroke="${stroke}" stroke-width="${strokeW}"/>
        <text clip-path="url(#${clipId})" x="${lx.toFixed(1)}" y="${(p.y + (compact ? 14.5 : 20)).toFixed(1)}" fill="var(--ink)" font-size="13.2" font-weight="700">${glyph}${escapeHtml(labelStr)}</text>
        ${arcSvg}
        <text x="${lx.toFixed(1)}" y="${(p.y + (compact ? 27.8 : 39)).toFixed(1)}" fill="${isRed ? 'var(--crimson-ink)' : 'var(--ink-secondary)'}" font-size="13" font-weight="600" class="tabular">${escapeHtml(info.text)}</text>
        <rect x="${lx.toFixed(1)}" y="${(p.y + p.h - (compact ? 7 : 14)).toFixed(1)}" width="${barW.toFixed(1)}" height="${compact ? 4 : 5.5}" rx="2.8" fill="var(--ring-track)"/>
        <rect x="${lx.toFixed(1)}" y="${(p.y + p.h - (compact ? 7 : 14)).toFixed(1)}" width="${barFillW.toFixed(1)}" height="${compact ? 4 : 5.5}" rx="2.8" fill="${st.fill}"/>
      </g>`;
  }).join('');

  const mobileGridHtml = compact ? buildMobileTierGridHtml(nodes, activeId, oneBased, mobileMap, compactMap) : '';

  container.innerHTML = `
    <div class="sg-shell">
      <div class="sg-summary-bar">
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
          ${redCount ? `<span class="badge badge-risk"><span class="status-dot is-pulse" aria-hidden="true"></span>${redCount} Bottleneck${redCount > 1 ? 's' : ''}</span>` : ''}
          ${amberCount ? `<span class="badge badge-warn">${amberCount} Tight</span>` : ''}
          <span class="badge badge-good">${okCount} Balanced node${okCount === 1 ? '' : 's'}</span>
        </div>
        <span class="card-subtitle">${compact ? 'Tap nodes to inspect' : 'Air dashed · Width = volume · Single % per node'}</span>
      </div>
      <div class="sg-frame ${compact ? 'is-compact' : ''}">
        <svg class="sg-svg ${compact ? 'is-compact' : ''}" viewBox="0 0 ${W} ${H}" role="group" aria-label="4-tier supply chain control tower network">
          ${headersSvg}
          ${edgesSvg}
          ${nodesSvg}
        </svg>
      </div>
      ${mobileGridHtml}
      <div class="sg-inspector ${compact ? 'is-compact' : ''}" aria-live="polite"${compact && !activeId ? ' hidden' : ''}></div>
    </div>`;

  if (!compact || activeId) renderInspector(container, nodes, edges, activeId, oneBased);

  const selectNode = (id) => {
    activeId = id;
    const node = nodes.find((n) => n.id === id);
    if (!node) return;
    renderSupplyGraph(container, graph, { ...options, selectedNodeId: id });
    if (typeof onNodeSelect === 'function') onNodeSelect(id, node);
  };

  container.querySelectorAll('.sg-node, .sg-mob-node').forEach((el) => {
    el.addEventListener('click', () => selectNode(el.dataset.nodeId));
    if (el.tagName !== 'BUTTON') {
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectNode(el.dataset.nodeId);
        }
      });
    }
  });
}
