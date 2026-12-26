/**
 * ChainCraft — Zero-PII Boardroom Review JSON & RFC 4180 DEC-01..12 CSV Exporters
 */

import { MODEL_CATALOG } from '../engine/forecast-models.mjs';
import { escapeHtml, formatSignedEur } from './format.mjs';

export function humanizeModelId(modelId) {
  return MODEL_CATALOG?.[modelId]?.shortName || MODEL_CATALOG?.[modelId]?.name || String(modelId || 'Ensemble');
}

export function buildDriverChipsHtml(row, fallbackAttr = null) {
  const pos = row?.topPositive || fallbackAttr?.topPositive || null;
  const neg = row?.topNegative || fallbackAttr?.topNegative || null;
  if (!pos && !neg) return '<span style="color:var(--ink-muted)">—</span>';
  const chips = [];
  if (pos) {
    chips.push(`<span class="dec-chip-pos" title="${escapeHtml(pos.title || '')}">+${escapeHtml(pos.lever)} ${formatSignedEur(pos.ebtImpactEur)}</span>`);
  }
  if (neg) {
    chips.push(`<span class="dec-chip-neg" title="${escapeHtml(neg.title || '')}">-${escapeHtml(neg.lever)} ${formatSignedEur(neg.ebtImpactEur)}</span>`);
  }
  return `<div class="dec-driver-chips">${chips.join('')}</div>`;
}

function formatDriverPlain(drv) {
  if (!drv || typeof drv !== 'object') return '';
  const impact = Number.isFinite(Number(drv.ebtImpactEur)) ? Math.round(Number(drv.ebtImpactEur)) : 0;
  return `${drv.lever || drv.id || 'Driver'} (${impact >= 0 ? '+' : ''}${impact})`;
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  let text = String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function slugifyName(raw) {
  return String(raw || 'run').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'run';
}

/** Build structured zero-PII Boardroom Review & DEC-01..12 JSON payload. */
export function buildBoardroomReviewJson(gameState) {
  const r = gameState?.review || {};
  const domainId = gameState?.domainId || r.domainId || 'consumer_goods';
  const scenarioId = gameState?.scenario?.id || r.scenarioId || 'balanced_year';
  const monthlyLog = Array.isArray(gameState?.human?.monthlyLog) ? gameState.human.monthlyLog : (r.monthlyLog || []);
  const decLog = Array.isArray(r.decisionLog) ? r.decisionLog : (gameState?.human?.decisionLog || []);
  const decisions = decLog.map((row, idx) => {
    const mIdx = Number.isInteger(row.monthIdx) ? row.monthIdx : idx;
    const mRow = monthlyLog[mIdx] || {};
    const attr = gameState?.monthResults?.[mIdx]?.attribution || null;
    const pos = row.topPositive || attr?.topPositive || null;
    const neg = row.topNegative || attr?.topNegative || null;
    return {
      id: row.id || `DEC-${String(mIdx + 1).padStart(2, '0')}`,
      monthIdx: mIdx,
      month: row.month || mRow.month || '',
      modelId: row.modelId || 'ensemble',
      modelName: humanizeModelId(row.modelId),
      salesWeightPct: Math.round(Number(row.salesWeightPct ?? 0)),
      autoDebias: Boolean(row.autoDebias),
      opsResponseId: row.opsResponseId || 'none',
      projectedEbtEur: Math.round(Number(row.projectedEbtEur ?? 0)),
      realizedEbtEur: Math.round(Number(row.realizedEbtEur ?? mRow.ebtEur ?? 0)),
      deltaEbtEur: Math.round(Number(row.deltaEbtEur ?? 0)),
      projectedFillPct: Number(Number(row.projectedFillPct ?? 0).toFixed(1)),
      realizedFillPct: Number(Number(row.realizedFillPct ?? mRow.serviceLevelPct ?? 0).toFixed(1)),
      co2Tonnes: Number(Number(mRow.co2Tonnes ?? 0).toFixed(2)),
      peakHubUtilPct: Number(Number(mRow.peakHubUtilPct ?? 0).toFixed(1)),
      churnTaxEur: Math.round(Number(mRow.churnTaxEur ?? 0)),
      slaChargebackEur: Math.round(Number(mRow.slaChargebackEur ?? 0)),
      activeSkuCount: Math.round(Number(mRow.activeSkuCount ?? 0)),
      tailCutPct: Math.round(Number(mRow.tailCutPct ?? 0)),
      customerPolicy: mRow.customerPolicy || 'fair_share',
      status: row.status || 'ON_TARGET',
      topPositive: formatDriverPlain(pos),
      topNegative: formatDriverPlain(neg),
      note: String(row.note || ''),
    };
  });
  return {
    schemaVersion: 'chaincraft.boardroom-review.v1',
    domainId,
    scenarioId,
    scenarioName: r.scenarioName || gameState?.scenario?.name || scenarioId,
    seed: Number(r.seed ?? gameState?.seed ?? 2026),
    rank: r.rank || '',
    rankLabel: r.rankLabel || '',
    archetype: r.archetype || '',
    conservationResidualUnits: Number(r.conservation?.residual ?? 0),
    summary: {
      player: r.player || null,
      bot: r.bot || null,
      deltas: r.deltas || null,
    },
    decisions,
  };
}

/** Build RFC 4180 CSV export for Closed-Loop Decision Post-Mortem (DEC-01..12). */
export function buildDecisionLogCsv(gameState) {
  const payload = buildBoardroomReviewJson(gameState);
  const columns = [
    ['id', (d) => d.id],
    ['month', (d) => d.month],
    ['scenario_id', () => payload.scenarioId],
    ['domain_id', () => payload.domainId],
    ['seed', () => payload.seed],
    ['model_id', (d) => d.modelId],
    ['sales_weight_pct', (d) => d.salesWeightPct],
    ['auto_debias', (d) => d.autoDebias],
    ['ops_response_id', (d) => d.opsResponseId],
    ['plan_ebt_eur', (d) => d.projectedEbtEur],
    ['actual_ebt_eur', (d) => d.realizedEbtEur],
    ['delta_ebt_eur', (d) => d.deltaEbtEur],
    ['plan_fill_pct', (d) => d.projectedFillPct],
    ['actual_fill_pct', (d) => d.realizedFillPct],
    ['co2_tonnes', (d) => d.co2Tonnes],
    ['peak_hub_util_pct', (d) => d.peakHubUtilPct],
    ['churn_tax_eur', (d) => d.churnTaxEur],
    ['sla_chargeback_eur', (d) => d.slaChargebackEur],
    ['tail_cut_pct', (d) => d.tailCutPct],
    ['customer_policy', (d) => d.customerPolicy],
    ['status', (d) => d.status],
    ['top_positive', (d) => d.topPositive],
    ['top_negative', (d) => d.topNegative],
    ['note', (d) => d.note],
  ];
  const header = columns.map(([name]) => name).join(',');
  const lines = payload.decisions.map((row) => columns.map(([, getter]) => escapeCsvCell(getter(row))).join(','));
  return [header, ...lines].join('\n');
}

export function downloadTextFile(filename, content, mimeType) {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL?.createObjectURL !== 'function') return;
  const blob = new Blob([content], { type: mimeType });
  const href = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href, download: filename });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 250);
}
