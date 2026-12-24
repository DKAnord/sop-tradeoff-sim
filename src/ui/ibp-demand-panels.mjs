/**
 * ChainCraft — Deep IBP Demand Science Panels (Stages 2 & 3)
 * Pure HTML builders for Lag-1 vs. Risk-Horizon Cumulative evaluation,
 * KPI Lens switching (Units / Value € / MAPE Trap), Censored ERP Sales spiral alert,
 * Probabilistic Non-Additivity strip, and 4-Number Separation + Blind Consensus.
 */

import { getFamilyValueWeights } from '../engine/forecast-metrics.mjs';
import { getDomainPack } from '../engine/domain-packs.mjs';
import { iconSvg } from './icons.mjs';
import {
  escapeHtml,
  formatCompactUnits,
  formatPct,
  formatSignedPct,
  formatSignedPp,
  formatUnits,
} from './format.mjs';

function shortNameOf(arena, id) {
  const m = (arena?.models || []).find((row) => row.id === id);
  return m?.shortName || m?.name || id || 'Ensemble';
}

/**
 * Resolve table headers and formatted metric cells for a model under the active
 * Horizon mode (`lag1` | `cum`) and KPI lens (`units` | `value` | `mape`).
 */
export function resolveModelTableMetrics(model, horizonMode = 'lag1', kpiLens = 'units', wapeBonusPp = 0) {
  const isCum = horizonMode === 'cum';
  const effWape = Number(model.effectiveWapePct ?? Math.max(3.5, Number(model.wapePct ?? 0) + wapeBonusPp));
  const fvaCls = model.fvaVsNaivePp > 0.05 ? 'badge-good' : model.fvaVsNaivePp < -0.05 ? 'badge-risk' : 'badge-neutral';

  if (kpiLens === 'mape') {
    return {
      primaryLabel: 'MAPE (Trap)',
      maeLabel: 'WAPE',
      biasLabel: 'Bias',
      extraLabel: 'Score%',
      primaryVal: formatPct(model.mapePct, 2),
      maeVal: formatPct(effWape, 2),
      biasVal: formatSignedPct(model.biasPct, 1),
      extraVal: formatPct(model.scorePct, 2),
      extraBadgeCls: 'badge-neutral',
      isFlip: false,
      flipNote: '',
    };
  }

  if (kpiLens === 'value') {
    if (isCum) {
      return {
        primaryLabel: 'Cumul € Score%',
        maeLabel: 'Cumul € MAE%',
        biasLabel: 'Cumul Bias',
        extraLabel: 'Cumul RMSE',
        primaryVal: formatPct(model.cumValueScorePct, 2),
        maeVal: formatPct(model.cumValueWapePct, 2),
        biasVal: formatSignedPct(model.cumBiasPct, 1),
        extraVal: `${formatUnits(model.cumRmse)} u`,
        extraBadgeCls: 'badge-neutral',
        isFlip: Boolean(model.valueSignFlip),
        flipNote: model.valueSignFlipNote || '',
      };
    }
    return {
      primaryLabel: '€ Score%',
      maeLabel: '€ MAE%',
      biasLabel: '€ Bias%',
      extraLabel: 'Unit vs €',
      primaryVal: formatPct(model.valueScorePct, 2),
      maeVal: formatPct(model.valueWapePct, 2),
      biasVal: formatSignedPct(model.valueBiasPct, 1),
      extraVal: model.valueSignFlip ? 'Sign Flip' : formatSignedPp(model.fvaVsNaivePp),
      extraBadgeCls: model.valueSignFlip ? 'badge-warn' : fvaCls,
      isFlip: Boolean(model.valueSignFlip),
      flipNote: model.valueSignFlipNote || '',
    };
  }

  if (isCum) {
    return {
      primaryLabel: 'Cumul Score%',
      maeLabel: 'Cumul WAPE',
      biasLabel: 'Cumul Bias',
      extraLabel: 'Cumul RMSE',
      primaryVal: formatPct(model.cumScorePct, 2),
      maeVal: formatPct(model.cumWapePct, 2),
      biasVal: formatSignedPct(model.cumBiasPct, 1),
      extraVal: `${formatUnits(model.cumRmse)} u`,
      extraBadgeCls: 'badge-neutral',
      isFlip: false,
      flipNote: '',
    };
  }

  return {
    primaryLabel: 'Score%',
    maeLabel: 'WAPE',
    biasLabel: 'Bias',
    extraLabel: 'FVA vs Naive',
    primaryVal: formatPct(model.scorePct, 2),
    maeVal: formatPct(effWape, 2),
    biasVal: formatSignedPct(model.biasPct, 1),
    extraVal: formatSignedPp(model.fvaVsNaivePp),
    extraBadgeCls: fvaCls,
    isFlip: false,
    flipNote: '',
  };
}

/**
 * Determine the recommended model id for the active Stage 2 lens & horizon mode.
 */
export function resolveActiveRecommendedId(arena, horizonMode = 'lag1', kpiLens = 'units') {
  if (!arena) return 'ensemble';
  if (kpiLens === 'value' && arena.valueRecommendedModelId) return arena.valueRecommendedModelId;
  if (horizonMode === 'cum' && arena.cumRecommendedModelId) return arena.cumRecommendedModelId;
  return arena.recommendedModelId || 'ensemble';
}

/**
 * Build Stage 2 evaluation control bar: Horizon, KPI Lens, ERP Demand Feed,
 * ranking-reversal callouts, MAPE Trap warning, Value sign-flip note, and
 * Censored History stockout death-spiral alert.
 */
export function buildStage2EvalBarHtml({
  arena,
  horizonMode = 'lag1',
  kpiLens = 'units',
  censoredHistory = false,
  invSci = null,
  domainId = 'consumer_goods',
} = {}) {
  const hMonths = Math.max(2, Math.min(4, Number(arena?.horizonMonths) || 3));
  const lagWinner = shortNameOf(arena, arena?.recommendedModelId);
  const cumWinner = shortNameOf(arena, arena?.cumRecommendedModelId);
  const valWinner = shortNameOf(arena, arena?.valueRecommendedModelId);
  const anyFlip = (arena?.models || []).find((m) => m.valueSignFlip);
  const censoredMonths = Number(invSci?.censoredMonthsCount) || 0;
  const lostSignal = Math.round(Number(invSci?.cumulativeLostSignalUnits) || 0);

  const alerts = [];
  if (arena?.hasHorizonRankReversal) {
    alerts.push(
      `<span class="badge badge-warn v10-wrap-badge">${iconSvg('alert', 13)} Horizon Rank Reversal: Lag-1 winner is <strong>${escapeHtml(lagWinner)}</strong>, Risk-Horizon Cumul (M1..M${hMonths}) winner is <strong>${escapeHtml(cumWinner)}</strong></span>`,
    );
  }
  if (arena?.hasValueRankReversal) {
    alerts.push(
      `<span class="badge badge-cobalt v10-wrap-badge">${iconSvg('scale', 13)} Value € Rank Reversal: Units winner is <strong>${escapeHtml(lagWinner)}</strong>, Margin € winner is <strong>${escapeHtml(valWinner)}</strong></span>`,
    );
  }
  if (kpiLens === 'mape') {
    alerts.push(
      `<span class="badge badge-risk v10-wrap-badge">${iconSvg('alert', 13)} MAPE Trap: asymmetric % penalizes over-forecasts far more than under-forecasts near zero, rewarding low-biased forecasts on skewed demand (Hyndman &amp; Athanasopoulos 2021).</span>`,
    );
  }
  if (kpiLens === 'value') {
    const fams = getDomainPack(domainId).families;
    const vw = getFamilyValueWeights(domainId, 'margin');
    const weightTxt = fams.map((f) => `${f.shortName || f.name} €${Number(vw[f.id] || 0).toFixed(2)}/u`).join(' · ');
    const flipMsg = anyFlip
      ? ` Bias sign-flip detected on ${escapeHtml(anyFlip.shortName || anyFlip.name)}: ${escapeHtml(anyFlip.valueSignFlipNote || 'unit bias and € margin bias point in opposite directions.')}`
      : ' No unit-vs-€ bias sign flip on this holdout window.';
    alerts.push(
      `<span class="badge badge-neutral v10-wrap-badge">Gross-margin weighting: ${escapeHtml(weightTxt)}.${flipMsg}</span>`,
    );
  }

  const spiralBanner = censoredHistory && censoredMonths > 0
    ? `<div class="v10-alert-spiral" role="alert">
        ${iconSvg('alert', 17)}
        <div>
          <strong>"100% Accuracy" Stockout Death Spiral</strong>
          <p>Censored ERP sales history has poisoned <strong>${censoredMonths} ${censoredMonths === 1 ? 'month' : 'months'}</strong> and erased <strong>${formatUnits(lostSignal)} u</strong> of true demand signal. Forecasts train on capped shipments, starve future orders, and make stockouts look like accurate plans (Vandeput 2020).</p>
        </div>
      </div>`
    : censoredHistory
      ? `<div class="v10-info-note" role="status">${iconSvg('info', 14)}<span><strong>Censored ERP Sales active:</strong> any future stockout month will record shipped units instead of true demand, triggering the censoring spiral.</span></div>`
      : '';

  return `
    <div class="v10-eval-bar" aria-label="Forecast evaluation horizon, KPI lens, and demand feed">
      <div class="v10-seg-row">
        <div class="v10-seg-cluster">
          <span class="v10-seg-label">Horizon</span>
          <div class="v10-seg-group" role="group" aria-label="Forecast evaluation horizon">
            <button type="button" class="v10-seg-btn ${horizonMode === 'lag1' ? 'is-active' : ''}" data-s2-horizon="lag1" aria-pressed="${horizonMode === 'lag1'}">Lag-1 (1 Mo)</button>
            <button type="button" class="v10-seg-btn ${horizonMode === 'cum' ? 'is-active' : ''}" data-s2-horizon="cum" aria-pressed="${horizonMode === 'cum'}">Risk-Horizon Cumul (M1..M${hMonths})</button>
          </div>
        </div>
        <div class="v10-seg-cluster">
          <span class="v10-seg-label">KPI Lens</span>
          <div class="v10-seg-group" role="group" aria-label="Forecast KPI lens">
            <button type="button" class="v10-seg-btn ${kpiLens === 'units' ? 'is-active' : ''}" data-s2-lens="units" aria-pressed="${kpiLens === 'units'}">Units</button>
            <button type="button" class="v10-seg-btn ${kpiLens === 'value' ? 'is-active' : ''}" data-s2-lens="value" aria-pressed="${kpiLens === 'value'}">Value € (Margin)</button>
            <button type="button" class="v10-seg-btn ${kpiLens === 'mape' ? 'is-active' : ''}" data-s2-lens="mape" aria-pressed="${kpiLens === 'mape'}">MAPE Trap</button>
          </div>
        </div>
        <div class="v10-seg-cluster">
          <span class="v10-seg-label">ERP Demand Feed</span>
          <div class="v10-seg-group" role="group" aria-label="Historical demand feed">
            <button type="button" class="v10-seg-btn ${!censoredHistory ? 'is-active' : ''}" data-s2-feed="unconstrained" aria-pressed="${!censoredHistory}">Unconstrained Demand</button>
            <button type="button" class="v10-seg-btn ${censoredHistory ? 'is-active is-risk' : ''}" data-s2-feed="censored" aria-pressed="${censoredHistory}">Censored ERP Sales</button>
          </div>
        </div>
      </div>
      ${alerts.length ? `<div class="v10-alert-badges">${alerts.join('')}</div>` : ''}
      ${spiralBanner}
    </div>
  `;
}

/**
 * Build compact probabilistic calibration & non-additivity strip below Stage 2 fan chart.
 */
export function buildStage2ProbStripHtml(selectedModel) {
  if (!selectedModel) return '';
  const cov = selectedModel.backtestCoveragePct;
  const pinball = selectedModel.backtestPinballPct;
  const spread = Math.round(Number(selectedModel.nonAdditivitySpreadUnits) || 0);
  const p90 = Math.round(Number(selectedModel.p90Total) || 0);
  const sumP90 = Math.round(Number(selectedModel.sumFamilyP90) || p90);
  const covDiff = Number.isFinite(Number(cov)) ? Math.abs(Number(cov) - 80) : 99;
  const covCls = covDiff <= 8 ? 'badge-good' : covDiff <= 16 ? 'badge-warn' : 'badge-risk';

  return `
    <div class="v10-prob-strip" aria-label="Probabilistic calibration and portfolio non-additivity">
      <div class="v10-prob-cell">
        <span class="v10-prob-label">P10–P90 Backtest Coverage</span>
        <span class="v10-prob-val tabular"><span class="badge ${covCls}">${formatPct(cov, 1)}</span> <small>vs 80% target</small></span>
      </div>
      <div class="v10-prob-cell">
        <span class="v10-prob-label">Pinball Loss % (q=0.1/0.5/0.9)</span>
        <span class="v10-prob-val tabular"><strong>${formatPct(pinball, 2)}</strong> <small>lower is sharper</small></span>
      </div>
      <div class="v10-prob-cell">
        <span class="v10-prob-label">Non-Additivity (Risk Pooling)</span>
        <span class="v10-prob-val tabular">
          <span class="badge badge-cobalt" title="P90(Total) &lt; Sum of Family P90s" aria-label="P90(Total) less than Sum of Family P90s">P90 Total &lt; Σ P90</span>
          <small>-${formatUnits(spread)} u vs naive sum (${formatCompactUnits(p90)} vs ${formatCompactUnits(sumP90)})</small>
        </span>
      </div>
    </div>
  `;
}

/**
 * Build Stage 3 4-Number Separation strip + Blind Consensus toggle + Enforcing Bias alert.
 */
export function buildStage3FourNumberStripHtml({
  fourNumbers = null,
  consensus = null,
  blindConsensus = false,
} = {}) {
  const fn = fourNumbers || {};
  const demandU = fn.demandForecastUnits ?? consensus?.totalConsensusUnits ?? 0;
  const supplyU = fn.supplyPlanUnits ?? 0;
  const salesU = fn.salesTargetUnits ?? 0;
  const budgetU = fn.budgetUnits ?? consensus?.budgetUnits ?? null;
  const gapU = fn.budgetGapUnits ?? consensus?.budgetGapUnits ?? null;
  const hasBudget = budgetU !== null && Number.isFinite(Number(budgetU));
  const gapCls = !hasBudget || blindConsensus ? 'badge-neutral' : gapU < -1000 ? 'badge-warn' : gapU > 1000 ? 'badge-cobalt' : 'badge-good';
  const gapTxt = hasBudget
    ? `${gapU > 0 ? '+' : gapU < 0 ? '-' : ''}${formatUnits(Math.abs(gapU))} u gap`
    : 'No budget';

  return `
    <div class="v10-four-num-wrap" aria-label="Four-number separation governance">
      <div class="v10-four-num-head">
        <span class="v10-seg-label">4-Number Separation · Demand ≠ Supply ≠ Target ≠ Budget</span>
        <label class="v10-inline-check" for="s3-blind-consensus">
          <input id="s3-blind-consensus" type="checkbox" ${blindConsensus ? 'checked' : ''} />
          <span>Blind Consensus — Hide Budget</span>
        </label>
      </div>
      <div class="v10-four-num-strip">
        <div class="v10-fn-card">
          <span class="v10-fn-step">1. Demand Forecast</span>
          <strong class="v10-fn-val tabular">${formatUnits(demandU)} u</strong>
          <span class="v10-fn-sub">Unbiased market signal</span>
        </div>
        <div class="v10-fn-card">
          <span class="v10-fn-step">2. Supply Plan</span>
          <strong class="v10-fn-val tabular">${formatUnits(supplyU)} u</strong>
          <span class="v10-fn-sub">Constrained feasibility</span>
        </div>
        <div class="v10-fn-card">
          <span class="v10-fn-step">3. Sales Target</span>
          <strong class="v10-fn-val tabular">${formatUnits(salesU)} u</strong>
          <span class="v10-fn-sub">Commercial stretch ask</span>
        </div>
        <div class="v10-fn-card ${blindConsensus ? 'is-blind' : ''}">
          <span class="v10-fn-step">4. Budget &amp; Gap</span>
          ${blindConsensus
            ? `<strong class="v10-fn-val">Hidden (Blind)</strong><span class="v10-fn-sub">Shielded from consensus</span>`
            : `<strong class="v10-fn-val tabular">${hasBudget ? `${formatUnits(budgetU)} u` : '—'}</strong><span class="v10-fn-sub"><span class="badge ${gapCls}">${escapeHtml(gapTxt)}</span></span>`}
        </div>
      </div>
      ${consensus?.enforcingBiasDetected
        ? `<div class="v10-bias-pill" role="alert">${iconSvg('alert', 15)}<span>${escapeHtml(consensus.enforcingBiasNote)}</span></div>`
        : ''}
    </div>
  `;
}
