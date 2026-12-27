/**
 * ChainCraft — Boardroom Year-End Review Modal & JSON/CSV Exports
 */

import { MODEL_CATALOG } from '../engine/forecast-models.mjs';
import {
  escapeHtml, formatSignedExactEur, formatCompactEur, formatEur,
  formatPct, formatUnits, fullMonth, formatSignedEur,
  formatSignedPct, formatSignedPp, formatSignedTons, formatTons,
} from './format.mjs';
import { IBP_RESEARCH_NOTES } from '../engine/decision-context.mjs';
import { getDomainPack } from '../engine/domain-packs.mjs';
import { resolvePackLabel } from '../engine/label-pack.mjs';
import { summarizeRoleplayYear } from '../engine/roleplay-silos.mjs';
import { sumProfitLines } from '../engine/game-eval.mjs';
import { profitBridge, profitChanges } from './profit-bridge.mjs';
import { renderVintageFvaChart } from './charts.mjs';
import { iconSvg } from './icons.mjs';
import { buildMpChampionshipPodiumHtml } from './mp-hud.mjs';
import { buildRoleplayYearDebriefHtml } from './roleplay-reveal.mjs';
import { buildChallengeUrl, copyShareUrlToClipboard } from './run-sessions.mjs';
import { downloadScoreCardPng, renderScoreCardCanvas } from './scorecard.mjs';

// --- Export & Driver Chip Helpers ---

const STATUS_BADGE = {
  ON_TARGET: 'badge-good',
  DEMAND_SURPRISE: 'badge-warn',
  EXECUTION_SLIP: 'badge-risk',
  COST_DRIFT: 'badge-cobalt',
};

function statusBadge(status) {
  return `<span class="badge ${STATUS_BADGE[status] || 'badge-neutral'}">${escapeHtml(status.replace('_', ' '))}</span>`;
}

function humanizeModelId(modelId, fallback = modelId) {
  return MODEL_CATALOG?.[modelId]?.shortName || MODEL_CATALOG?.[modelId]?.name || String(fallback || 'Ensemble');
}

function buildDriverChipsHtml(row, fallbackAttr = null) {
  const pos = row?.topPositive || fallbackAttr?.topPositive || null;
  const neg = row?.topNegative || fallbackAttr?.topNegative || null;
  if (!pos && !neg) return '<span style="color:var(--ink-muted)">—</span>';
  const chips = [];
  if (pos) {
    chips.push(`<span class="dec-chip-pos" title="${escapeHtml(pos.title || '')}">+${escapeHtml(pos.lever)} ${formatSignedExactEur(pos.ebtImpactEur)}</span>`);
  }
  if (neg) {
    chips.push(`<span class="dec-chip-neg" title="${escapeHtml(neg.title || '')}">-${escapeHtml(neg.lever)} ${formatSignedExactEur(neg.ebtImpactEur)}</span>`);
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

function slugifyName(raw) {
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
      revenueEur: Math.round(Number(mRow.revenueEur ?? 0)),
      cogsEur: Math.round(Number(mRow.cogsEur ?? 0)),
      baselineCtsEur: Math.round(Number(mRow.baselineCtsEur ?? 0)),
      workingCapitalEur: Math.round(Number(mRow.workingCapitalEur ?? 0)),
      wcDeltaEur: Math.round(Number(mRow.wcDeltaEur ?? 0)),
      freeCashFlowEur: Math.round(Number(mRow.freeCashFlowEur ?? 0)),
      cashEur: Math.round(Number(mRow.cashEur ?? 0)),
      profitLines: mRow.profitLines || gameState?.monthResults?.[mIdx]?.actualProfit || null,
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
    ...(Array.isArray(gameState?.roleplayLog) && gameState.roleplayLog.length ? { roleplayLog: gameState.roleplayLog } : {}),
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
    ['revenue_eur', (d) => d.revenueEur],
    ['cogs_eur', (d) => d.cogsEur],
    ['baseline_cts_eur', (d) => d.baselineCtsEur],
    ['working_capital_eur', (d) => d.workingCapitalEur],
    ['wc_delta_eur', (d) => d.wcDeltaEur],
    ['free_cash_flow_eur', (d) => d.freeCashFlowEur],
    ['cash_eur', (d) => d.cashEur],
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

function downloadTextFile(filename, content, mimeType) {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL?.createObjectURL !== 'function') return;
  const blob = new Blob([content], { type: mimeType });
  const href = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href, download: filename });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 250);
}

// --- Boardroom Review View ---

export function syncReviewMpPodium(
  container,
  {
    mpRoom = null, mpSelfId = '', botSummary = null, mpIsHost = false, onMpRematch = null, onMpOpenRoom = null,
    rpSummary = null, rpSelfSeatIds = [], onRpRematch = null, labelPack = null,
    rpReplayOppositeLabel = '', onRpReplayOpposite = null, rpSameSeedComparison = null, rpFogOverrideUsed = false,
  } = {},
) {
  const isRoleplayRoom = Boolean(mpRoom && mpRoom.config?.matchType === 'roleplay');
  const rpHost = container?.querySelector?.('#rp-debrief-host');
  if (rpHost) {
    const rpHtml = rpSummary
      ? buildRoleplayYearDebriefHtml(rpSummary, {
        isHost: mpRoom ? mpIsHost : true,
        isMultiplayer: Boolean(mpRoom),
        selfSeatIds: rpSelfSeatIds,
        labelPack,
        replayOppositeLabel: rpReplayOppositeLabel,
        sameSeedComparison: rpSameSeedComparison,
        fogOverrideUsed: rpFogOverrideUsed,
      })
      : '';
    rpHost.innerHTML = rpHtml;
    rpHost.hidden = !rpHtml;
    if (rpHtml) {
      rpHost.querySelector('#rp-rematch-btn')?.addEventListener('click', () => (onRpRematch || onMpRematch)?.());
      rpHost.querySelector('#rp-replay-opposite-btn')?.addEventListener('click', () => onRpReplayOpposite?.());
    }
  }
  const host = container?.querySelector?.('#mp-podium-host');
  if (!host) return;
  const html = mpRoom && mpRoom.phase !== 'lobby' && !isRoleplayRoom
    ? buildMpChampionshipPodiumHtml(mpRoom, mpSelfId, botSummary, { isHost: mpIsHost })
    : '';
  host.innerHTML = html;
  host.hidden = !html;
  if (html) {
    host.querySelector('#mp-rematch-btn')?.addEventListener('click', () => onMpRematch?.());
    host.querySelector('#mp-review-room-btn')?.addEventListener('click', () => onMpOpenRoom?.());
  }
}

const FAM_STATUS = {
  value_add: { cls: 'badge-good', label: 'Value Add' },
  value_destroy: { cls: 'badge-risk', label: 'Value Destroy' },
  neutral: { cls: 'badge-neutral', label: 'Neutral' },
};

function gradeClass(rank) {
  if (rank === 'S+' || rank === 'S' || rank === 'A') return '';
  if (rank === 'B') return 'is-cobalt';
  if (rank === 'C') return 'is-warn';
  return 'is-risk';
}

function businessReview({ review, monthResults }, canInspect) {
  const { player } = review;
  const planned = sumProfitLines(monthResults.map(m => m.planProfit));
  const delivered = sumProfitLines(monthResults.map(m => m.actualProfit));
  const totalRevenue = monthResults.reduce((s, m) => s + (m.player?.revenueEur || 0), 0);
  const totalFcf = monthResults.reduce((s, m) => s + (m.player?.freeCashFlowEur || 0), 0);
  const metrics = [
    ['Net revenue', formatEur(totalRevenue)],
    ['Profit before tax', formatEur(player.ebtEur)],
    ['Free cash flow', formatEur(totalFcf)],
    ['Ending cash', formatEur(player.cashEur)],
    ['Service level', formatPct(player.serviceLevelPct, 2)],
    ['Unfilled units', formatUnits(player.totalStockouts)],
    ['Peak working capital', formatEur(player.peakWorkingCapitalEur)],
  ];
  const bySize = m => Math.abs(m.ebtDeltaVsPlanEur);
  const months = [...monthResults].sort((a, b) => bySize(b) - bySize(a)).slice(0, 3);
  const monthRow = m => {
    const [driver, contribution] = profitChanges(m.planProfit, m.actualProfit)[0] || [];
    const detail = `<strong>${fullMonth(m.monthLabel)}</strong><b>${formatSignedExactEur(m.ebtDeltaVsPlanEur)}</b>
      <span>${driver ? `${driver} · ${formatSignedExactEur(contribution)}` : 'All items matched the plan'}</span>`;
    return canInspect ? `<button type="button" class="review-month" data-inspect-month="${m.monthIdx}">${detail} ${iconSvg('arrowRight', 18)}</button>`
      : `<div class="review-month">${detail}</div>`;
  };
  return `<dl class="year-totals">${metrics.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>
    <div class="review-grid">
      <section>
        <h2 class="card-title">Where did profit differ from plan?</h2>
        <p>Each month’s actual profit compared with the projection when the team committed.</p>
        ${profitBridge(planned, delivered, 'Actual less planned')}
      </section>
      <section>
        <h2 class="card-title">Months to revisit</h2>
        <p>The three largest gaps and the biggest contributor to each. ${canInspect ? 'Select a month to review the decisions.' : ''}</p>
        ${months.map(monthRow).join('')}
      </section>
    </div>`;
}

export function renderBoardroomReview(
  container,
  gameState,
  {
    depth = 'simple', cardTheme = 'light', onThemeChange = null, onOpenMenu = null,
    onNewRun = null, onReplay = null, onSwitchScenario = null, onInspectMonth = null,
    mpRoom = null, mpSelfId = '', mpIsHost = false, onMpRematch = null, onMpOpenRoom = null, onMpLeaveRoom = null,
    rpSelfSeatIds = [], onRpRematch = null, onRpExit = null, labelPack = null,
    rpReplayOppositeLabel = '', onRpReplayOpposite = null, rpSameSeedComparison = null, rpFogOverrideUsed = false,
  } = {},
) {
  const r = gameState.review;
  const effPack = labelPack || gameState.labelPack || null;
  const orgName = resolvePackLabel(effPack, 'orgName', '');
  const pack = getDomainPack(gameState.domainId || r.domainId);
  const baseSkuCount = pack.baseSkuCount || 1200;
  const baseSkuTxt = baseSkuCount.toLocaleString('en-US');
  const famLabel = (fid, fallback) => resolvePackLabel(effPack, `brands.${fid}`, pack.families.find((fm) => fm.id === fid)?.name || fallback || fid);
  const hasRoleplay = Array.isArray(gameState.roleplayLog) && gameState.roleplayLog.length > 0;
  const rpSummary = hasRoleplay ? (gameState.roleplaySummary || summarizeRoleplayYear(gameState)) : null;
  const canInspect = typeof onInspectMonth === 'function';
  const regimeLbl = gameState.scenario?.marketRegime?.label;
  const mpLocked = Boolean(mpRoom && mpRoom.phase !== 'lobby');
  const mpLockAttr = mpLocked
    ? ` disabled title="Locked to Live Room ${escapeHtml(mpRoom.roomCode)} (Seed ${escapeHtml(String(mpRoom.config?.seed ?? r.seed))})"`
    : '';
  const p = r.player, b = r.bot, d = r.deltas, vs = r.vintageSummary, cons = r.conservation;
  const pSla = Math.round(Number(p.totalSlaChargebacksEur ?? p.slaChargebacksEur ?? 0));
  const bSla = Math.round(Number(b.totalSlaChargebacksEur ?? b.slaChargebacksEur ?? 0));
  const dSla = Math.round(Number(d.totalSlaChargebacksEur ?? (pSla - bSla)));
  const pCtsAdv = Math.round(Number(p.totalCustomerAdvantageEur ?? p.customerAdvantageEur ?? 0));
  const bCtsAdv = Math.round(Number(b.totalCustomerAdvantageEur ?? b.customerAdvantageEur ?? 0));
  const dCtsAdv = Math.round(Number(d.totalCustomerAdvantageEur ?? (pCtsAdv - bCtsAdv)));
  const pSkus = Math.round(Number(p.avgActiveSkus ?? p.activeSkuCount ?? baseSkuCount));
  const bSkus = Math.round(Number(b.avgActiveSkus ?? b.activeSkuCount ?? baseSkuCount));
  const dSkus = pSkus - bSkus;
  const sleeperHits = Array.isArray(gameState.human?.sleeperHits) ? gameState.human.sleeperHits : [];
  const missedBreakoutEur = Math.round(Number(gameState.human?.cumMissedBreakoutEur) || 0);
  const reintroFeeEur = Math.round(Number(gameState.human?.cumReintroFeeEur) || 0);
  const capturedCount = sleeperHits.filter((h) => h?.captured).length;
  const missedCount = sleeperHits.filter((h) => h && !h.captured).length;
  const sleeperSummaryHtml = (missedBreakoutEur > 0 || sleeperHits.length > 0 || reintroFeeEur > 0)
    ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
        ${missedBreakoutEur > 0 ? `<span class="badge badge-risk">Sleeper Opportunity Missed (coaching note, not in P&amp;L): ${missedCount || 1} (~${formatCompactEur(missedBreakoutEur, 1)})</span>` : ''}
        ${capturedCount > 0 ? `<span class="badge badge-good">Sleeper Opportunities Kept (coaching note): ${capturedCount}</span>` : ''}
        ${reintroFeeEur > 0 ? `<span class="badge badge-warn">SKU Re-Onboarding Fees: ${formatCompactEur(reintroFeeEur, 1)}</span>` : ''}
      </div>`
    : '';
  const row = (label, you, bot, delta) => `<tr><td>${label}</td><td>${you}</td><td>${bot}</td><td>${delta}</td></tr>`;
  const cashDelta = Number.isFinite(d.cashEur) ? d.cashEur : Number.isFinite(b.cashEur) ? p.cashEur - b.cashEur : null;
  const skuCount = n => `${n.toLocaleString('en-US')} / ${baseSkuTxt}`;
  const fva = result => `${formatSignedEur(result.netFvaEur)} (${formatSignedPp(result.netFvaPp)})`;
  const fmtSlaVal = (sla) => (sla === 0 ? '€0' : formatCompactEur(sla, 2));
  const fmtSkuDelta = (diff) => (diff === 0 ? '0 SKUs' : `${diff > 0 ? '+' : ''}${diff.toLocaleString('en-US')} SKUs`);
  const rpActionsHtml = `${mpLocked && hasRoleplay ? `<button type="button" class="btn" id="rp-review-room-btn">${iconSvg('users', 15)} Invite / Seats</button>` : ''}${mpLocked && !hasRoleplay && onMpLeaveRoom ? `<button type="button" class="btn mp-btn-danger" id="mp-review-leave">Leave room</button>` : ''}${hasRoleplay && onRpExit ? `<button type="button" class="btn mp-btn-danger" id="rp-review-exit">${mpLocked ? 'Leave Room' : 'Exit Role-Play'}</button>` : ''}`;

  const cardOpen = container.querySelector('#review-card')?.open;
  container.innerHTML = `
    <div class="section-header">
      <div class="section-title-group">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <h1 class="page-title">Annual review</h1>
          ${orgName ? `<span class="badge badge-cobalt">${escapeHtml(orgName)}</span>` : ''}
        </div>
        <p class="page-lead">${escapeHtml(r.scenarioName)} · Seed ${r.seed}${regimeLbl ? ` (${escapeHtml(regimeLbl)})` : ''}</p>
      </div>
      <div class="preset-row">
        ${rpActionsHtml}
        <button type="button" class="btn" id="rev-share-challenge" title="Copy zero-backend #challenge= scenario &amp; seed link">Copy scenario link</button>
        <span id="rev-copy-status" class="plain-status" role="status" aria-live="polite"></span>
        ${hasRoleplay ? (mpLocked ? '' : '<button type="button" class="btn btn-primary" id="rev-menu">All exercises</button>') : `<button type="button" class="btn" id="rev-replay"${mpLockAttr}>${iconSvg('reset', 15)} Replay year</button>
        <button type="button" class="btn btn-primary" id="rev-menu"${mpLockAttr}>All exercises</button>`}
      </div>
    </div>

    <div class="game-stack">
      ${businessReview(gameState, canInspect)}
      <div id="rp-debrief-host" hidden></div>
      <div id="mp-podium-host" hidden></div>
      ${!hasRoleplay && !mpLocked ? `<div class="preset-row">
        <button type="button" class="btn" id="rev-new-run">New simulation</button>
        <button type="button" class="btn" id="rev-switch">Next scenario</button>
      </div>` : ''}
      <details class="fold">
      <summary>Game score and computer comparison</summary>
      <div class="card" style="display:flex;align-items:center;gap:18px;flex-wrap:wrap">
        <div class="grade-orb ${gradeClass(r.rank)}" id="rev-grade" aria-label="Rank ${escapeHtml(r.rank)}">${escapeHtml(r.rank)}</div>
        <div style="flex:1 1 220px;min-width:0">
          <h2 class="page-title" style="font-size:1.32rem" id="rev-archetype">${escapeHtml(r.archetype)}</h2>
          <p class="page-lead" style="margin-top:4px">${escapeHtml(r.archetypeTagline)}</p>
          ${sleeperSummaryHtml}
        </div>
        <div style="text-align:right">
          <div style="font-size:0.8rem;color:var(--ink-muted);font-weight:700;letter-spacing:0.04em">BALANCED SCORE</div>
          <div class="kpi-value">${p.balancedScore.toFixed(1)} <span style="font-size:0.86rem;color:var(--ink-muted);font-weight:600">/ ${b.balancedScore.toFixed(1)} computer</span></div>
          <div class="card-subtitle">${escapeHtml(r.rankLabel)} · Balance Δ ${cons.residual < 1e-4 ? '0.00' : cons.residual.toFixed(2)} u</div>
          ${Number.isFinite(p.cashEur) ? `<div class="card-subtitle tabular" style="margin-top:2px">Ending Cash (Open + EBT − ΔWC): <strong>${formatCompactEur(p.cashEur, 2)}</strong></div>` : ''}
        </div>
      </div>

      <div class="review-grid">
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">${iconSvg('trophy', 17)} Your results and the computer plan</h2>
            <span class="badge ${d.balancedScore >= 0 ? 'badge-good' : 'badge-cobalt'}">${d.balancedScore >= 0 ? `+${d.balancedScore.toFixed(1)} pts ahead` : `${d.balancedScore.toFixed(1)} pts vs computer`}</span>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Metric</th><th>Your Plan</th><th>Computer</th><th>Delta</th></tr></thead>
              <tbody>
                ${row('Profit before tax', `<strong>${formatCompactEur(p.ebtEur)}</strong>`, formatCompactEur(b.ebtEur), formatSignedEur(d.ebtEur))}
                ${row('Profit margin', formatPct(p.ebtMarginPct), formatPct(b.ebtMarginPct), formatSignedPp(d.ebtMarginPct))}
                ${row('Peak Working Capital', formatCompactEur(p.peakWorkingCapitalEur), formatCompactEur(b.peakWorkingCapitalEur), formatSignedEur(d.peakWorkingCapitalEur))}
                ${Number.isFinite(p.cashEur) ? row('Ending Cash (Open + EBT − ΔWC)', `<strong>${formatCompactEur(p.cashEur)}</strong>`,
                  Number.isFinite(b.cashEur) ? formatCompactEur(b.cashEur) : '—', Number.isFinite(cashDelta) ? formatSignedEur(cashDelta) : '—') : ''}
                ${row('Service Level (Fill)', formatPct(p.serviceLevelPct), formatPct(b.serviceLevelPct), formatSignedPp(d.serviceLevelPct))}
                ${row('Customer OTIF Chargebacks', fmtSlaVal(pSla), fmtSlaVal(bSla), formatSignedEur(dSla))}
                ${row('Net CTS Advantage (vs. Fair Share)', formatSignedEur(pCtsAdv), formatSignedEur(bCtsAdv), formatSignedEur(dCtsAdv))}
                ${row('Active Portfolio SKUs (Avg)', skuCount(pSkus), skuCount(bSkus), fmtSkuDelta(dSkus))}
                ${row('Freight CO₂e', formatTons(p.co2Tonnes), formatTons(b.co2Tonnes), formatSignedTons(d.co2Tonnes))}
                ${row('Net Vintage FVA', fva(p), fva(b), formatSignedEur(d.netFvaEur))}
                ${row('Org Alignment (Trust)', `${Math.round(p.orgAlignment)} / 100`, `${Math.round(b.orgAlignment)} / 100`, `${d.orgAlignment >= 0 ? '+' : ''}${Math.round(d.orgAlignment)}`)}
                ${row('<strong>Balanced Score</strong>', `<strong>${p.balancedScore.toFixed(1)}</strong>`,
                  `<strong>${b.balancedScore.toFixed(1)}</strong>`, `<strong>${d.balancedScore >= 0 ? '+' : ''}${d.balancedScore.toFixed(1)}</strong>`)}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h2 class="card-title" style="margin-bottom:10px">${iconSvg('check', 17)} Simulation coaching</h2>
          <div style="display:flex;flex-direction:column;gap:9px">
            ${(r.insights || []).slice(0, 3).map((note, idx) => `<div class="insight-card"><strong>${idx + 1}.</strong> ${escapeHtml(note)}</div>`).join('')}
          </div>
          <details class="ibp-research-drawer" style="margin-top:10px">
            <summary>Planning research and references</summary>
            <div style="display:flex;flex-direction:column;gap:6px;margin-top:6px">
              ${Object.values(IBP_RESEARCH_NOTES || {}).map((n) => `<div class="ibp-research-card"><strong>${escapeHtml(n.shortTitle)} <span class="mp-label-sub">(${escapeHtml(n.citation)})</span></strong><span>${escapeHtml(n.summary)} <strong>Practice:</strong> ${escapeHtml(n.implication)}</span></div>`).join('')}
            </div>
          </details>
        </div>
      </div>

      </details>
      <details class="fold" id="review-card"${cardOpen ? ' open' : ''}>
        <summary>Download a scorecard</summary>
        <div class="card-head">
          <p class="card-subtitle">1200 × 675 PNG · Created on this device</p>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <div class="preset-row" role="group" aria-label="Score card theme">
              <button type="button" class="pill-btn ${cardTheme === 'light' ? 'is-active' : ''}" data-card-theme="light" aria-pressed="${cardTheme === 'light'}">Light</button>
              <button type="button" class="pill-btn ${cardTheme === 'dark' ? 'is-active' : ''}" data-card-theme="dark" aria-pressed="${cardTheme === 'dark'}">Dark</button>
            </div>
            <button type="button" class="btn btn-sm" id="rev-zoom-card" aria-pressed="false">Zoom 1:1</button>
            <button type="button" class="btn btn-primary" id="rev-download">${iconSvg('download', 16)} Download PNG</button>
          </div>
        </div>
        <canvas id="scorecard-canvas" class="scorecard-canvas" width="1200" height="675" style="max-width:860px;margin:0 auto;cursor:zoom-in" aria-label="1200 by 675 LinkedIn score card preview"></canvas>
      </details>
    </div>

    <div class="card">
      <div class="card-head">
        <h2 class="card-title">${iconSvg('trending', 17)} Forecast value and the cost of late changes</h2>
        <span class="badge badge-neutral">On-target decisions: ${formatPct(r.realizedPct, 0)}</span>
      </div>
      <div id="rev-vintage-chart"></div>
      <div class="table-scroll" style="margin-top:12px">
        <table class="data-table">
          <thead><tr><th>Product Family</th><th>Stat WAPE</th><th>Sales WAPE</th><th>Consensus WAPE</th><th>Bias</th><th>FVA</th><th>Churn Tax</th><th>Status</th></tr></thead>
          <tbody>
            ${vs.familyAccountability.map((f) => {
              const fs = FAM_STATUS[f.status] || FAM_STATUS.neutral;
              return `<tr><td><strong>${escapeHtml(famLabel(f.familyId, f.familyName))}</strong></td><td>${formatPct(f.statWapePct, 1)}</td><td>${formatPct(f.salesWapePct, 1)}</td><td>${formatPct(f.consensusWapePct, 1)}</td><td>${formatSignedPct(f.biasPct, 1)}</td><td>${formatSignedPp(f.fvaPp)}</td><td>${formatEur(f.churnTaxEur)}</td><td><span class="badge ${fs.cls}">${fs.label}</span></td></tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-head" style="flex-wrap:wrap;gap:8px">
        <h2 class="card-title">${iconSvg('layers', 17)} Monthly decision log</h2>
        <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span class="badge badge-neutral">${r.decisionLog.length} logged cycles${canInspect ? ' · Click any row to inspect month recap' : ''}</span>
          <button type="button" class="btn btn-sm" id="rev-export-csv" title="Download DEC-01..12 post-mortem table as CSV">${iconSvg('download', 14)} Export CSV</button>
          <button type="button" class="btn btn-sm" id="rev-export-json" title="Download full Boardroom Review &amp; DEC-01..12 summary as JSON">${iconSvg('download', 14)} Export JSON</button>
        </div>
      </div>
      <div class="table-scroll">
        <table class="data-table" id="rev-dec-table">
          <thead><tr><th>ID</th><th>Mo</th><th>Model</th><th>Sales Wt</th><th>Debias</th><th>Plan EBT</th><th>Actual EBT</th><th>Δ EBT</th><th>Fill</th><th>Status</th><th style="text-align:left">Decision Impact (+ / -)</th><th style="text-align:left">Outcome Note</th></tr></thead>
          <tbody>
            ${r.decisionLog.map((row, idx) => {
              const mIdx = Number.isInteger(row.monthIdx) ? row.monthIdx : idx;
              const rowAttrs = canInspect ? ` class="is-clickable-row" data-inspect-month="${mIdx}" tabindex="0" title="Click or press Enter to inspect ${escapeHtml(row.month)} closing breakdown"` : '';
              return `<tr${rowAttrs}><td><strong>${escapeHtml(row.id)}</strong></td><td>${escapeHtml(row.month)}</td><td title="${escapeHtml(MODEL_CATALOG?.[row.modelId]?.name || row.modelId)}">${escapeHtml(humanizeModelId(row.modelId))}</td><td>${Math.round(row.salesWeightPct)}%</td><td>${row.autoDebias ? 'On' : 'Off'}</td><td>${formatCompactEur(row.projectedEbtEur, 2)}</td><td>${formatCompactEur(row.realizedEbtEur, 2)}</td><td>${formatSignedEur(row.deltaEbtEur)}</td><td>${formatPct(row.realizedFillPct, 1)}</td><td>${statusBadge(row.status)}</td><td style="text-align:left">${buildDriverChipsHtml(row, gameState.monthResults?.[mIdx]?.attribution)}</td><td style="white-space:normal;min-width:200px;text-align:left;color:var(--ink-secondary)">${escapeHtml(row.note)}</td></tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  renderVintageFvaChart(container.querySelector('#rev-vintage-chart'), vs);
  syncReviewMpPodium(container, {
    mpRoom, mpSelfId, botSummary: r.bot, mpIsHost, onMpRematch, onMpOpenRoom,
    rpSummary, rpSelfSeatIds, onRpRematch, labelPack: effPack,
    rpReplayOppositeLabel, onRpReplayOpposite, rpSameSeedComparison, rpFogOverrideUsed,
  });

  const canvas = container.querySelector('#scorecard-canvas');
  const zoomBtn = container.querySelector('#rev-zoom-card');
  renderScoreCardCanvas(canvas, r, { theme: cardTheme, domainId: gameState.domainId, labelPack: effPack });

  let isZoomed = false;
  const toggleZoom = () => {
    isZoomed = !isZoomed;
    canvas.style.maxWidth = isZoomed ? '1200px' : '860px';
    canvas.style.cursor = isZoomed ? 'zoom-out' : 'zoom-in';
    if (zoomBtn) {
      zoomBtn.textContent = isZoomed ? 'Fit Preview' : 'Zoom 1:1';
      zoomBtn.setAttribute('aria-pressed', String(isZoomed));
    }
  };
  canvas.addEventListener('click', toggleZoom);
  zoomBtn?.addEventListener('click', toggleZoom);

  container.querySelector('#rev-download').addEventListener('click', () => downloadScoreCardPng(canvas, r.scenarioName));
  const baseSlug = `chaincraft-${slugifyName(gameState.scenario?.id || r.scenarioName)}-seed-${r.seed}`;
  container.querySelector('#rev-export-csv')?.addEventListener('click', () => {
    downloadTextFile(`${baseSlug}-dec01-12.csv`, buildDecisionLogCsv(gameState), 'text/csv;charset=utf-8');
  });
  container.querySelector('#rev-export-json')?.addEventListener('click', () => {
    downloadTextFile(`${baseSlug}-review.json`, JSON.stringify(buildBoardroomReviewJson(gameState), null, 2), 'application/json;charset=utf-8');
  });
  container.querySelector('#rev-share-challenge')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const baseHref = typeof window !== 'undefined' ? window.location.href : 'http://localhost/';
    const shareUrl = buildChallengeUrl(baseHref, {
      scenarioId: gameState.scenario?.id || r.scenarioId || r.scenarioName,
      seed: r.seed,
      depth: depth === 'deep' ? 'deep' : 'simple',
    });
    if (!shareUrl) return;
    const copied = await copyShareUrlToClipboard(shareUrl);
    const statusEl = container.querySelector('#rev-copy-status');
    if (btn && copied) {
      const prev = btn.textContent;
      btn.textContent = 'Challenge Link Copied!';
      if (statusEl) statusEl.textContent = 'Scenario link copied.';
      setTimeout(() => { if (btn.isConnected) btn.textContent = prev; }, 1800);
    } else if (statusEl) {
      statusEl.innerHTML = `Copy failed — select link: <input type="text" class="copy-fallback-input" readonly value="${escapeHtml(shareUrl)}" aria-label="Scenario link" />`;
      const inp = statusEl.querySelector('input'); inp?.focus?.({ preventScroll: true }); inp?.select?.();
    }
  });
  container.querySelector('#rp-review-room-btn')?.addEventListener('click', () => onMpOpenRoom?.());
  container.querySelector('#mp-review-leave')?.addEventListener('click', () => onMpLeaveRoom?.());
  container.querySelector('#rp-review-exit')?.addEventListener('click', () => onRpExit?.());
  container.querySelector('#rev-menu')?.addEventListener('click', () => onOpenMenu?.());
  container.querySelector('#rev-new-run')?.addEventListener('click', () => (onNewRun || onReplay)?.());
  container.querySelector('#rev-replay')?.addEventListener('click', () => onReplay?.());
  container.querySelector('#rev-switch')?.addEventListener('click', () => onSwitchScenario?.());
  if (canInspect) {
    container.querySelectorAll('[data-inspect-month]').forEach((tr) => {
      const openRow = () => onInspectMonth(Number(tr.dataset.inspectMonth));
      tr.addEventListener('click', openRow);
      if (tr.tagName === 'BUTTON') return;
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openRow();
        }
      });
    });
  }
  container.querySelectorAll('[data-card-theme]').forEach((btn) => {
    btn.addEventListener('click', () => onThemeChange?.(btn.dataset.cardTheme));
  });
}
