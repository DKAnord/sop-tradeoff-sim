/**
 * ChainCraft — Interactive 4-Tier Supply Chain Control Tower Graph (SVG)
 * Suppliers → Freight Lanes → Regional Hubs → Channels
 * Pure inline SVG with utilization arcs, pulse bottlenecks & causal inspector.
 */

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

function truncText(str, maxLen) {
  const s = String(str || '');
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function buildMiniArc(cx, cy, r, pct) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const circ = 2 * Math.PI * r;
  const dash = (clamped / 100) * circ;
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--bg-muted)" stroke-width="2.5"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" ` +
    `stroke-dasharray="${dash.toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>`;
}

function layoutGraph(nodes, compact, oneBased) {
  const W = compact ? 740 : 880;
  const H = compact ? 236 : 334;
  const nodeW = compact ? 142 : 172;
  const nodeH = compact ? 52 : 70;
  const padX = compact ? 20 : 26;
  const headerY = compact ? 20 : 28;
  const bodyTop = compact ? 34 : 46;
  const bodyBottom = H - (compact ? 14 : 20);
  const availW = W - padX * 2 - nodeW;

  const tiers = [[], [], [], []];
  nodes.forEach((n) => tiers[getTierIndex(n, oneBased)].push(n));

  const positions = new Map();
  const tierX = [0, 1, 2, 3].map((i) => padX + (availW * i) / 3);

  tiers.forEach((list, tIdx) => {
    const count = Math.max(1, list.length);
    const totalH = count * nodeH;
    const gap = Math.max(10, (bodyBottom - bodyTop - totalH) / Math.max(1, count + 1));
    const startY = list.length === 1
      ? bodyTop + (bodyBottom - bodyTop - nodeH) / 2
      : bodyTop + Math.max(4, (bodyBottom - bodyTop - (totalH + gap * (count - 1))) / 2);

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

function edgeColor(edge) {
  if (edge.status === 'red') return 'var(--crimson)';
  if (edge.status === 'amber') return 'var(--amber)';
  if (String(edge.mode || '').toLowerCase() === 'air') return 'var(--cobalt)';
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
  const inbound = edges.filter((e) => e.to === node.id);
  const outbound = edges.filter((e) => e.from === node.id);
  const labelOf = (id) => nodes.find((n) => n.id === id)?.label || id;
  const flowPills = [
    ...inbound.map((e) => `<span class="sg-flow-pill">In · ${escapeHtml(labelOf(e.from))}: ${formatCompactUnits(e.flowUnits)} u</span>`),
    ...outbound.map((e) => `<span class="sg-flow-pill">Out · ${escapeHtml(labelOf(e.to))}: ${formatCompactUnits(e.flowUnits)} u</span>`),
  ];
  const pulse = node.status === 'red' ? '<span class="status-dot is-pulse" aria-hidden="true"></span>' : '';

  host.innerHTML = `
    <div class="sg-inspector-head">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <strong style="font-size:0.9rem">${escapeHtml(node.label)}</strong>
        <span class="badge badge-neutral">${escapeHtml(TIER_TITLES[getTierIndex(node, oneBased)])}</span>
        <span class="badge ${st.badge}">${pulse}${st.label} · ${formatPct(node.utilPct, 0)}</span>
      </div>
      <span class="card-subtitle tabular">${escapeHtml(node.metric || '')}</span>
    </div>
    <p class="sg-inspector-note">${escapeHtml(node.causalNote || 'Operating within normal policy bounds across this tier.')}</p>
    ${flowPills.length ? `<div class="sg-inspector-flows">${flowPills.join('')}</div>` : ''}
  `;
}

/**
 * Render interactive 4-tier Supply Chain Control Tower SVG into `container`.
 */
export function renderSupplyGraph(container, graph, options = {}) {
  const { compact = false, selectedNodeId = null, onNodeSelect = null } = options;
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  if (!nodes.length) {
    container.innerHTML = '<div class="chart-empty">Supply network data unavailable for this cycle.</div>';
    return;
  }

  let activeId = selectedNodeId;
  if (!compact && !activeId) {
    const worst = [...nodes].sort((a, b) => (Number(b.utilPct) || 0) - (Number(a.utilPct) || 0))[0];
    activeId = worst?.id || nodes[0].id;
  }

  const oneBased = isOneBasedTiers(nodes);
  const redCount = nodes.filter((n) => n.status === 'red').length;
  const amberCount = nodes.filter((n) => n.status === 'amber').length;
  const okCount = nodes.length - redCount - amberCount;

  const { W, H, headerY, tierX, nodeW, positions } = layoutGraph(nodes, compact, oneBased);
  const maxFlow = Math.max(1, ...edges.map((e) => Number(e.flowUnits) || 0));

  const headersSvg = TIER_TITLES.map((title, idx) =>
    `<text x="${(tierX[idx] + nodeW / 2).toFixed(1)}" y="${headerY}" text-anchor="middle" fill="var(--ink-muted)" font-size="${compact ? 10 : 11}" font-weight="650">${title}</text>`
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
    const dx = Math.max(24, (x2 - x1) * 0.48);
    const width = 1.4 + (Math.max(0, Number(e.flowUnits) || 0) / maxFlow) * (compact ? 4.2 : 5.8);
    const col = edgeColor(e);
    const isAir = String(e.mode || '').toLowerCase() === 'air';
    const dashed = isAir ? ' stroke-dasharray="5 3"' : '';
    const active = activeId && (e.from === activeId || e.to === activeId);
    const opacity = activeId ? (active ? 0.92 : 0.28) : 0.62;
    const tip = `${labelById.get(e.from) || e.from} → ${labelById.get(e.to) || e.to}: ${formatCompactUnits(e.flowUnits)} units (${e.mode || 'flow'})`;
    return `<path d="M${x1.toFixed(1)},${y1.toFixed(1)} C${(x1 + dx).toFixed(1)},${y1.toFixed(1)} ${(x2 - dx).toFixed(1)},${y2.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}" fill="none" stroke="${col}" stroke-width="${width.toFixed(2)}" stroke-linecap="round" opacity="${opacity}"${dashed}><title>${escapeHtml(tip)}</title></path>`;
  }).join('');

  const nodesSvg = nodes.map((n) => {
    const p = positions.get(n.id);
    if (!p) return '';
    const st = STATUS_META[n.status] || STATUS_META.ok;
    const isSel = n.id === activeId;
    const isRed = n.status === 'red';
    const util = Math.max(0, Math.min(160, Number(n.utilPct) || 0));
    const barW = p.w - 20;
    const barFillW = Math.min(barW, Math.max(2, (Math.min(100, util) / 100) * barW));
    const stroke = isSel ? 'var(--cobalt)' : st.stroke;
    const strokeW = isSel ? 2.4 : isRed ? 2 : 1.4;
    const bgFill = isSel ? 'var(--cobalt-soft)' : isRed ? 'var(--crimson-soft)' : 'var(--surface)';
    const pulseRect = isRed
      ? `<rect class="sg-pulse-ring" x="${(p.x - 2).toFixed(1)}" y="${(p.y - 2).toFixed(1)}" width="${(p.w + 4).toFixed(1)}" height="${(p.h + 4).toFixed(1)}" rx="13" fill="none" stroke="var(--crimson)" stroke-width="1.8" pointer-events="none"/>`
      : '';
    const labelStr = truncText(n.label, compact ? 18 : 21);
    const metricStr = truncText(n.metric, compact ? 15 : 19);
    const arcSvg = compact
      ? ''
      : `<g style="color:${st.fill}">${buildMiniArc(p.x + p.w - 17, p.y + 19, 8.5, util)}</g>`;

    return `
      <g class="sg-node" data-node-id="${escapeHtml(n.id)}" role="button" tabindex="0" aria-pressed="${isSel ? 'true' : 'false'}" aria-label="${escapeHtml(n.label)}, ${formatPct(util, 0)} utilization, ${st.label}">
        ${pulseRect}
        <rect class="sg-node-box" x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" width="${p.w.toFixed(1)}" height="${p.h.toFixed(1)}" rx="11" fill="${bgFill}" stroke="${stroke}" stroke-width="${strokeW}"/>
        <text x="${(p.x + 10).toFixed(1)}" y="${(p.y + (compact ? 17 : 20)).toFixed(1)}" fill="var(--ink)" font-size="${compact ? 10 : 10.8}" font-weight="700">${escapeHtml(labelStr)}</text>
        ${arcSvg}
        <text x="${(p.x + 10).toFixed(1)}" y="${(p.y + (compact ? 31 : 38)).toFixed(1)}" fill="${isRed ? 'var(--crimson-ink)' : 'var(--ink-secondary)'}" font-size="${compact ? 9.2 : 10.2}" font-weight="600" class="tabular">${formatPct(util, 0)} · ${escapeHtml(metricStr)}</text>
        <rect x="${(p.x + 10).toFixed(1)}" y="${(p.y + p.h - (compact ? 12 : 16)).toFixed(1)}" width="${barW.toFixed(1)}" height="${compact ? 4 : 5.5}" rx="3" fill="var(--bg-muted)"/>
        <rect x="${(p.x + 10).toFixed(1)}" y="${(p.y + p.h - (compact ? 12 : 16)).toFixed(1)}" width="${barFillW.toFixed(1)}" height="${compact ? 4 : 5.5}" rx="3" fill="${st.fill}"/>
      </g>`;
  }).join('');

  container.innerHTML = `
    <div class="sg-shell">
      <div class="sg-summary-bar">
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
          ${redCount ? `<span class="badge badge-risk"><span class="status-dot is-pulse" aria-hidden="true"></span>${redCount} Bottleneck${redCount > 1 ? 's' : ''}</span>` : ''}
          ${amberCount ? `<span class="badge badge-warn">${amberCount} Tight</span>` : ''}
          <span class="badge badge-good">${okCount} Balanced</span>
        </div>
        <span class="card-subtitle">${compact ? 'Tap nodes to inspect' : 'Air lanes dashed cobalt · Edge width = flow volume'}</span>
      </div>
      <div class="sg-frame">
        <svg class="sg-svg ${compact ? 'is-compact' : ''}" viewBox="0 0 ${W} ${H}" role="group" aria-label="4-tier supply chain control tower network">
          ${headersSvg}
          ${edgesSvg}
          ${nodesSvg}
        </svg>
      </div>
      ${compact ? '' : '<div class="sg-inspector" aria-live="polite"></div>'}
    </div>`;

  if (!compact) renderInspector(container, nodes, edges, activeId, oneBased);

  const selectNode = (id) => {
    activeId = id;
    const node = nodes.find((n) => n.id === id);
    if (!node) return;
    renderSupplyGraph(container, graph, { ...options, selectedNodeId: id });
    if (typeof onNodeSelect === 'function') onNodeSelect(id, node);
  };

  container.querySelectorAll('.sg-node').forEach((el) => {
    el.addEventListener('click', () => selectNode(el.dataset.nodeId));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectNode(el.dataset.nodeId);
      }
    });
  });
}
