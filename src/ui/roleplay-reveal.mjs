import { resolvePackLabel } from '../engine/label-pack.mjs';
import { escapeHtml, formatEur, formatPct, formatSignedExactEur, formatSignedPp } from './format.mjs';

const FOG_MODE_LABELS = {
  workshop_arc: 'Switch halfway',
  siloed: 'Independent',
  integrated: 'Shared',
};

function department(seat, selfSeatIds, labelPack) {
  const title = resolvePackLabel(labelPack, `seats.${seat.seatId}`, seat.shortTitle);
  return `${escapeHtml(title)}${selfSeatIds.includes(seat.seatId) ? ' (you)' : ''}`;
}

export function buildRoleplayMonthRevealHtml(report, selfSeatIds = [], { labelPack = null } = {}) {
  if (!report?.seatReports) return '';
  const rows = report.seatReports.map(seat => `<tr>
    <th scope="row">${department(seat, selfSeatIds, labelPack || report.labelPack)}
      <div class="card-subtitle">${seat.isAi ? 'Computer' : escapeHtml(seat.holderName)}</div></th>
    <td class="rp-wrap-cell">${escapeHtml(seat.callSummary)}
      <span class="rp-why-quote">${escapeHtml(seat.rationaleText)}</span></td>
    <td>${escapeHtml(seat.localRoleKpi.label)}<br><strong>${escapeHtml(seat.localRoleKpi.valueText)}</strong></td>
    <td>${seat.baseline ? formatSignedExactEur(seat.enterpriseRippleEur) : '—'}</td>
  </tr>`).join('');
  return `<section class="mc-section-card rp-reveal-section" aria-label="Department decisions">
    <div class="table-scroll"><table class="data-table rp-ripple-table">
      <thead><tr><th>Department</th><th class="rp-left-cell">Decision and reason</th><th>Local projection</th><th>Profit vs default</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p>Each row compares this month’s profit with the result of resetting only that department to its starting settings.
      These comparisons overlap. Which information would have changed your decision?</p>
    <details class="fold"><summary>See the alternatives</summary>
      ${report.seatReports.filter(s => s.baseline).map(s => `<p><strong>${department(s, selfSeatIds, labelPack)}</strong> · ${escapeHtml(s.baseline)} · ${formatEur(s.alternativeEbtEur)} profit</p>`).join('')}
    </details>
  </section>`;
}

export function buildRoleplayYearDebriefHtml(summary, {
  isHost = false, isMultiplayer = false, selfSeatIds = [], labelPack = null,
  replayOppositeLabel = '', sameSeedComparison = null, fogOverrideUsed = false,
} = {}) {
  if (!summary?.seatSummaries) return '';
  const rows = summary.seatSummaries.map(s => `<tr>
    <th scope="row">${department(s, selfSeatIds, labelPack)}</th>
    <td>${s.higherProfitMonths ?? '—'}</td><td>${s.lowerProfitMonths ?? '—'}</td>
    <td class="rp-wrap-cell">${escapeHtml(s.question)}</td></tr>`).join('');
  const mixedOverride = Boolean(
    fogOverrideUsed
    || sameSeedComparison?.previous?.fogOverrideUsed
    || sameSeedComparison?.current?.fogOverrideUsed,
  );
  const overrideNoteHtml = mixedOverride
    ? `<p class="v10-info-note" role="note">Note: Visibility was toggled mid-run, so this run mixes independent and shared months; replay both runs without mid-run toggles for a clean same-seed comparison.</p>`
    : '';
  let compareHtml = '';
  if (sameSeedComparison?.previous && sameSeedComparison?.current) {
    const prev = sameSeedComparison.previous;
    const cur = sameSeedComparison.current;
    const ebtDiff = cur.companyEbtEur - prev.companyEbtEur;
    const svcDiff = cur.serviceLevelPct - prev.serviceLevelPct;
    const wcDiff = cur.peakWorkingCapitalEur - prev.peakWorkingCapitalEur;
    compareHtml = `<div class="table-scroll"><table class="data-table rp-ripple-table" aria-label="Same-seed comparison">
      <thead><tr><th>Same-seed comparison (Seed ${escapeHtml(String(cur.seed))})</th><th>${escapeHtml(FOG_MODE_LABELS[prev.fogMode] || prev.fogMode)}</th><th>${escapeHtml(FOG_MODE_LABELS[cur.fogMode] || cur.fogMode)}</th><th>Difference</th></tr></thead>
      <tbody>
        <tr><th scope="row">Profit before tax</th><td>${formatEur(prev.companyEbtEur)}</td><td>${formatEur(cur.companyEbtEur)}</td><td>${formatSignedExactEur(ebtDiff)}</td></tr>
        <tr><th scope="row">Service level</th><td>${formatPct(prev.serviceLevelPct, 1)}</td><td>${formatPct(cur.serviceLevelPct, 1)}</td><td>${formatSignedPp(svcDiff)}</td></tr>
        <tr><th scope="row">Peak working capital</th><td>${formatEur(prev.peakWorkingCapitalEur)}</td><td>${formatEur(cur.peakWorkingCapitalEur)}</td><td>${formatSignedExactEur(wcDiff)}</td></tr>
      </tbody>
    </table></div>`;
  }
  const oppositeBtn = replayOppositeLabel && (!isMultiplayer || isHost)
    ? `<button class="btn btn-primary" type="button" id="rp-replay-opposite-btn">${escapeHtml(replayOppositeLabel)}</button>`
    : '';
  return `<section class="card">
    <h2 class="card-title">What would we share next time?</h2>
    <p>We planned independently for ${summary.siloedMonths.length} months and shared plans for ${summary.integratedMonths.length}.
    Different seasons, disruptions and opening stock make the two periods unsuitable for measuring the effect of sharing.</p>
    ${overrideNoteHtml}
    ${compareHtml}
    <div class="table-scroll"><table class="data-table rp-ripple-table">
      <thead><tr><th>Department</th><th>Months above default</th><th>Below default</th><th>Question for the next meeting</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <p>Each month compares our profit with a replay using that department’s starting settings. The other decisions stay fixed. Ties are omitted.</p>
    <div class="preset-row">${oppositeBtn}<button class="btn" type="button" id="rp-rematch-btn">${isMultiplayer && !isHost ? 'Open room' : 'Play another role'}</button></div>
  </section>`;
}
