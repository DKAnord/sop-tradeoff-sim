/**
 * ChainCraft — Multi-Brand Fashion House UI Panels & Ephemeral Workshop Pack Modal
 * Pure HTML builders (zero engine mutation) and client-side `#pack=` label-pack dialog.
 */

import {
  EXAMPLE_LABEL_PACK_TEMPLATE, encodeLabelPackHash, resolvePackLabel, sanitizeLabelPack,
} from '../engine/label-pack.mjs';
import { FASHION_MONTH_NAMES } from '../engine/domain-packs.mjs';
import { AUTO_RENT_PER_UNIT_MO, MANUAL_RENT_PER_UNIT_MO } from '../engine/fashion-physics.mjs';
import { iconSvg } from './icons.mjs';
import { escapeHtml, formatCompactEur, formatCompactUnits, formatEur, formatPct, formatUnits } from './format.mjs';

const OFFLOAD_EXEC_STEPS = [0, 15, 30];
const CLEARANCE_EXEC_STEPS = [0, 15, 30];
const CLEARANCE_DEEP_STEPS = [0, 15, 30, 50];

function getFashionData(preview) {
  const ft = preview?.fashionTelemetry;
  if (!ft?.fashionFlow) return null;
  return {
    flow: ft.fashionFlow,
    face: ft.faceVsAllIn || preview?.projectedMetrics?.faceVsAllIn || null,
    weather: ft.weatherProfile || null,
    seasonTag: ft.seasonTag || ft.fashionFlow.seasonTag || 'AW',
    bindingMode: ft.bindingMode || ft.fashionFlow.bindingMode || 'balanced',
    monthNames: ft.monthNames || FASHION_MONTH_NAMES,
    projectedMetrics: preview?.projectedMetrics || null,
  };
}

function shortWeatherTag(weather) {
  const id = weather?.regimeId || 'mild_normal';
  if (id === 'warm_autumn_delay') return 'Warm AW';
  if (id === 'cold_spring_shift') return 'Cold SS';
  if (id === 'early_winter_snap') return 'Early Snap';
  return 'Normal Wx';
}

function buildUrlWithPackHash(pack) {
  const hash = encodeLabelPackHash(pack);
  if (!hash) return '';
  try {
    const u = new URL(typeof window !== 'undefined' ? window.location.href : 'http://localhost/');
    u.hash = hash.slice(1);
    return u.toString();
  } catch {
    return hash;
  }
}

function renderPackSummary(pack) {
  if (!pack) return 'No valid pack fields detected. Add packName, orgName, subtitle, hubs, brands, or seats.';
  const parts = [];
  if (pack.packName) parts.push(`Pack: ${pack.packName}`);
  if (pack.orgName) parts.push(`Org: ${pack.orgName}`);
  if (pack.hubs?.auto || pack.hubs?.manual) parts.push(`Hubs: ${[pack.hubs?.auto, pack.hubs?.manual].filter(Boolean).join(' / ')}`);
  if (pack.brands) parts.push(`${Object.keys(pack.brands).length} brand label(s)`);
  if (pack.seats) parts.push(`${Object.keys(pack.seats).length} seat label(s)`);
  return parts.join(' · ') || 'Valid workshop label pack.';
}

/**
 * Keyboard-accessible Ephemeral Workshop Label Pack modal (upload, paste/validate,
 * download clean-room template, copy `#pack=` link, or reset to default).
 */
export function renderWorkshopPackModal(hostEl, { activePack = null, onApplyPack, onClearPack, onClose } = {}) {
  if (!hostEl) return () => {};
  hostEl._wpCleanup?.();
  const initialObj = activePack || EXAMPLE_LABEL_PACK_TEMPLATE;
  const initialJson = JSON.stringify(initialObj, null, 2);

  hostEl.innerHTML = `
    <div class="workshop-pack-backdrop" data-pack-backdrop="1">
      <div class="workshop-pack-modal card" role="dialog" aria-modal="true" aria-labelledby="wp-modal-title">
        <div class="lever-top">
          <div>
            <span class="badge badge-cobalt">Local Browser Only · Zero Server Upload</span>
            <h2 class="card-title" id="wp-modal-title" style="margin-top:4px">${iconSvg('layers', 16)} Workshop Label Pack</h2>
          </div>
          <button type="button" class="btn btn-sm" id="wp-close-btn" aria-label="Close Workshop Label Pack dialog">${iconSvg('x', 15)} Close</button>
        </div>
        <p class="page-lead" style="font-size:0.82rem;margin:0">
          Customize hub, brand, and seat display names locally for live workshops. Packs stay in browser storage and optional <code>#pack=</code> URL fragments — never committed or uploaded.
        </p>
        <div class="wp-toolbar">
          <label class="btn btn-sm wp-file-btn" for="wp-file-input">
            ${iconSvg('download', 14)} Upload .json
            <input id="wp-file-input" type="file" accept=".json,application/json" hidden />
          </label>
          <button type="button" class="btn btn-sm" id="wp-download-tpl">${iconSvg('download', 14)} Download Template</button>
          <button type="button" class="btn btn-sm" id="wp-copy-link">${iconSvg('network', 14)} Copy #pack= Link</button>
          <span class="wp-status mp-label-sub" id="wp-status" role="status" aria-live="polite">${activePack ? `Active: ${escapeHtml(activePack.packName || activePack.orgName || 'Custom Pack')}` : 'Using clean-room defaults'}</span>
        </div>
        <div class="wp-editor-wrap">
          <label for="wp-json-input" class="mp-label">Pack JSON (sanitized client-side, max 48 chars/label)</label>
          <textarea id="wp-json-input" class="wp-textarea" rows="11" spellcheck="false" aria-describedby="wp-validation">${escapeHtml(initialJson)}</textarea>
          <div id="wp-validation" class="wp-validation is-ok" role="status" aria-live="polite"></div>
        </div>
        <div class="wp-footer">
          <button type="button" class="btn btn-sm" id="wp-clear-btn"${activePack ? '' : ' disabled'}>${iconSvg('reset', 14)} Reset to Clean-Room Default</button>
          <div style="display:inline-flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-sm" id="wp-cancel-btn">Cancel</button>
            <button type="button" class="btn btn-primary btn-sm" id="wp-apply-btn">Apply Label Pack</button>
          </div>
        </div>
      </div>
    </div>`;

  const backdrop = hostEl.querySelector('[data-pack-backdrop]');
  const textarea = hostEl.querySelector('#wp-json-input');
  const validationEl = hostEl.querySelector('#wp-validation');
  const statusEl = hostEl.querySelector('#wp-status');
  const applyBtn = hostEl.querySelector('#wp-apply-btn');
  const copyBtn = hostEl.querySelector('#wp-copy-link');
  const fileInput = hostEl.querySelector('#wp-file-input');

  let validPack = null;
  const setStatus = (msg) => { if (statusEl) statusEl.textContent = msg; };

  const validateEditor = () => {
    try {
      const clean = sanitizeLabelPack(JSON.parse(textarea.value || ''));
      validPack = clean;
      validationEl.className = `wp-validation ${clean ? 'is-ok' : 'is-err'}`;
      validationEl.textContent = clean
        ? `Valid · ${renderPackSummary(clean)}`
        : 'Invalid pack: provide at least one supported label key.';
    } catch {
      validPack = null;
      validationEl.className = 'wp-validation is-err';
      validationEl.textContent = 'Invalid JSON syntax — check quotes, commas, and braces.';
    }
    if (applyBtn) applyBtn.disabled = !validPack;
    if (copyBtn) copyBtn.disabled = !validPack;
  };

  const closeModal = () => { cleanup(); hostEl.innerHTML = ''; onClose?.(); };
  const onKeyDown = (e) => { if (e.key === 'Escape') { e.preventDefault(); closeModal(); } };
  const cleanup = () => {
    window.removeEventListener('keydown', onKeyDown);
    if (hostEl._wpCleanup === cleanup) delete hostEl._wpCleanup;
  };
  hostEl._wpCleanup = cleanup;
  window.addEventListener('keydown', onKeyDown);

  backdrop?.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });
  hostEl.querySelector('#wp-close-btn')?.addEventListener('click', closeModal);
  hostEl.querySelector('#wp-cancel-btn')?.addEventListener('click', closeModal);
  textarea?.addEventListener('input', validateEditor);
  fileInput?.addEventListener('change', async (e) => {
    const file = e.target?.files?.[0];
    if (!file) return;
    try {
      textarea.value = await file.text();
      validateEditor();
      setStatus(validPack ? `Loaded ${file.name}` : `Check JSON in ${file.name}`);
    } catch { setStatus('Could not read file.'); }
  });
  hostEl.querySelector('#wp-download-tpl')?.addEventListener('click', () => {
    try {
      const url = URL.createObjectURL(new Blob([JSON.stringify(EXAMPLE_LABEL_PACK_TEMPLATE, null, 2)], { type: 'application/json' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: 'chaincraft-workshop-pack.json' });
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      setStatus('Downloaded template JSON.');
    } catch { setStatus('Template download unavailable.'); }
  });
  copyBtn?.addEventListener('click', async () => {
    if (!validPack) return;
    const url = buildUrlWithPackHash(validPack);
    if (!url) { setStatus('Pack too large for URL hash.'); return; }
    try {
      if (navigator?.clipboard?.writeText) await navigator.clipboard.writeText(url);
      else throw new Error('no-clip');
      setStatus('Copied #pack= link.');
    } catch { window.prompt('Copy shareable #pack= link:', url); setStatus('Share link ready.'); }
  });
  hostEl.querySelector('#wp-clear-btn')?.addEventListener('click', () => { cleanup(); hostEl.innerHTML = ''; onClearPack?.(); });
  applyBtn?.addEventListener('click', () => { if (!validPack) return; cleanup(); hostEl.innerHTML = ''; onApplyPack?.(validPack); });

  validateEditor();
  textarea?.focus({ preventScroll: true });
  return cleanup;
}

/**
 * Ultra-compact single-row strip inside Executive Simple (Fashion House only).
 */
export function buildFashionExecBarHtml(preview, decision = {}, labelPack = null) {
  const data = getFashionData(preview);
  if (!data) return '';
  const { flow, face, weather, seasonTag } = data;
  const autoLbl = resolvePackLabel(labelPack, 'hubs.auto', 'Auto');
  const manLbl = resolvePackLabel(labelPack, 'hubs.manual', 'Manual');
  const curOff = Number(decision.proactiveOffloadPct) || 0;
  const curClr = Number(decision.skuClearancePct) || 0;
  const autoCls = flow.autoWaveUtilPct >= 95 ? 'is-risk' : flow.autoWaveUtilPct >= 85 ? 'is-warn' : 'is-ok';
  const manCls = flow.manualSpaceUtilPct >= 95 ? 'is-risk' : flow.manualSpaceUtilPct >= 85 ? 'is-warn' : 'is-ok';
  const faceCls = face?.illusionAlert ? 'badge-risk' : 'badge-neutral';
  const offloadPills = OFFLOAD_EXEC_STEPS.map((pct) => {
    const act = Math.round(curOff) === pct;
    return `<button type="button" class="pill-btn fex-pill${act ? ' is-active' : ''}" data-fashion-exec-offload="${pct}" aria-pressed="${act}">${pct}%</button>`;
  }).join('');
  const clrPills = CLEARANCE_EXEC_STEPS.map((pct) => {
    const act = Math.round(curClr) === pct;
    return `<button type="button" class="pill-btn fex-pill${act ? ' is-active' : ''}" data-fashion-exec-clearance="${pct}" aria-pressed="${act}">${pct}%</button>`;
  }).join('');

  return `<div class="fashion-exec-bar" role="region" aria-label="Fashion house season and flow controls">
    <span class="badge ${seasonTag === 'AW' ? 'badge-cobalt' : 'badge-warn'} fex-badge term-tap" data-term="season_weather" role="button" tabindex="0" title="Tap to explain season &amp; weather tag">${escapeHtml(seasonTag)} · ${escapeHtml(shortWeatherTag(weather))}</span>
    <span class="fex-stat tabular ${autoCls} term-tap" data-term="auto_hub" role="button" tabindex="0" title="${escapeHtml(autoLbl)} wave speed utilization (incl. wholesale drop surge) — tap to explain">Wave ${formatPct(flow.autoWaveUtilPct, 0)}</span>
    <span class="fex-stat tabular ${manCls} term-tap" data-term="manual_hub" role="button" tabindex="0" title="${escapeHtml(manLbl)} non-mover storage cube — tap to explain">Cube ${formatPct(flow.manualSpaceUtilPct, 0)} (${formatCompactUnits(flow.nonMoverEndUnits)} nm)</span>
    <div class="fex-group" role="group" aria-label="Wholesale proactive offload">
      <span class="fex-lbl term-tap" data-term="proactive_offload" role="button" tabindex="0" title="Tap to explain proactive offload">Offload</span>${offloadPills}
    </div>
    <div class="fex-group" role="group" aria-label="Non-mover clearance gate">
      <span class="fex-lbl term-tap" data-term="sku_clearance" role="button" tabindex="0" title="Tap to explain clearance discount tiers">Clear</span>${clrPills}
    </div>
    ${face ? `<span class="badge ${faceCls} fex-badge tabular term-tap" data-term="margin_illusion" role="button" tabindex="0" title="${escapeHtml(face.illusionHeadline || 'Tap to explain GM vs Net')}">GM ${formatPct(face.faceGrossMarginPct, 0)} → Net ${formatPct(face.allInNetPct, 0)}</span>` : ''}
    <p class="plain-hint fex-hint-line">Auto &gt;100% triggers 6&times; reactive overflow (€3.30/u). Offload pre-stages at 4&times; (€2.20/u; +€0.55/u ramp fee if jumped &gt;+15pp). Clear: 15% (-60% · 0.34&times;), 30% (-70% · 0.44&times;) vs 0.72&times; gate.</p>
  </div>`;
}

/**
 * Deep Stage 4 card: AW Wave Speed vs SS Non-Mover Space, 4.0× vs 6.0× handling bar,
 * proactive offload slider, storage rent meter, and Weather-Shift Timing Radar.
 */
export function buildFashionOverflowCardHtml(preview, decision = {}, labelPack = null) {
  const data = getFashionData(preview);
  if (!data) return '';
  const { flow, weather, seasonTag, bindingMode, monthNames } = data;
  const autoLbl = resolvePackLabel(labelPack, 'hubs.auto', 'Automated Hub');
  const manLbl = resolvePackLabel(labelPack, 'hubs.manual', 'Manual Overflow Site');
  const curOff = Math.round(Number(decision.proactiveOffloadPct) || 0);
  const modeMeta = bindingMode === 'aw_wave_speed'
    ? { cls: 'badge-risk', txt: 'AW Wave Bind' }
    : bindingMode === 'ss_nonmover_space'
      ? { cls: 'badge-warn', txt: 'SS Space Bind' }
      : { cls: 'badge-good', txt: 'Balanced Flow' };
  const reactiveUnitBar = Math.min(100, Math.round((flow.manualReactiveUnitEur / 3.5) * 100));
  const proactiveUnitBar = Math.min(100, Math.round((flow.manualProactiveUnitEur / 3.5) * 100));
  const autoUnitBar = Math.min(100, Math.round((flow.autoUnitCostEur / 3.5) * 100));
  const delayedLabels = (weather?.delayedMonths || []).map((idx) => monthNames[idx] || `M${idx + 1}`).join(', ');
  const wavePct = Math.min(100, flow.autoWaveUtilPct);
  const spacePct = Math.min(100, flow.manualSpaceUtilPct);
  const cubeLabel = flow.cubeMetrics?.cubeLabel || '';
  const workloadLabel = flow.workloadMix?.summaryLabel || '';
  const orderbookLabel = flow.orderbookSplit?.summaryLabel || '';

  return `<section class="card fashion-overflow-card" aria-label="Dual-hub fashion flow and overflow economics">
    <div class="card-head">
      <div>
        <h3 class="card-title">${iconSvg('warehouse', 16)} ${escapeHtml(seasonTag)} Dual-Hub Flow: ${escapeHtml(autoLbl)} vs. ${escapeHtml(manLbl)}</h3>
        <p class="card-subtitle">Proactively pre-stage wholesale drops at <strong>4.0×</strong> (€2.20/u) to avoid reactive <strong>1.5×</strong> double-handling (€3.30/u, <strong>6.0×</strong> auto).</p>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:flex-end">
        ${cubeLabel ? `<span class="badge badge-cobalt tabular term-tap" data-term="garment_cube" role="button" tabindex="0" title="Seasonal garment cube (inbound→outbound pcs/carton &amp; pcs/pallet) — tap to explain">${escapeHtml(cubeLabel)}</span>` : ''}
        ${orderbookLabel ? `<span class="badge badge-neutral tabular term-tap" data-term="presold_vs_stock" role="button" tabindex="0" title="Pre-Sold forward wholesale orderbook cross-dock vs Sold-from-Stock replenishment cover — tap to explain">${escapeHtml(orderbookLabel)}</span>` : ''}
        ${workloadLabel ? `<span class="badge badge-neutral tabular term-tap" data-term="noos_assortment" role="button" tabindex="0" title="NOOS replenishment vs Assortment wholesale drop pick intensity — tap to explain">${escapeHtml(workloadLabel)}</span>` : ''}
        <span class="badge ${modeMeta.cls}">${escapeHtml(modeMeta.txt)}</span>
      </div>
    </div>
    <div class="fo-grid">
      <div class="fo-panel">
        <div class="lever-top"><span class="mp-label">${escapeHtml(autoLbl)} Wave Speed</span><strong class="tabular">${formatPct(flow.autoWaveUtilPct, 1)} (${formatUnits(flow.autoWaveLoadUnits)} / ${formatUnits(flow.autoWaveCap)} u)</strong></div>
        <div class="fo-meter"><div class="fo-fill ${flow.autoWaveUtilPct >= 95 ? 'is-risk' : flow.autoWaveUtilPct >= 85 ? 'is-warn' : 'is-ok'}" style="width:${wavePct}%"></div></div>
        <div class="lever-top" style="margin-top:8px"><span class="mp-label">${escapeHtml(manLbl)} Non-Mover Cube</span><strong class="tabular">${formatPct(flow.manualSpaceUtilPct, 1)} (${formatUnits(flow.nonMoverEndUnits)} / ${formatUnits(flow.manualStorageCap)} u)</strong></div>
        <div class="fo-meter"><div class="fo-fill ${flow.manualSpaceUtilPct >= 95 ? 'is-risk' : flow.manualSpaceUtilPct >= 85 ? 'is-warn' : 'is-ok'}" style="width:${spacePct}%"></div></div>
        <p class="mp-label-sub tabular" style="margin:6px 0 0">Incremental rent: €${MANUAL_RENT_PER_UNIT_MO.toFixed(2)}/u/mo vs €${AUTO_RENT_PER_UNIT_MO.toFixed(2)}/u/mo auto → <strong>${formatEur(flow.nonMoverStorageFeeEur)}</strong>/mo fee</p>
      </div>
      <div class="fo-panel">
        <div class="lever-top"><label class="mp-label" for="s4-proactive-offload">Proactive Wholesale Pre-Order Offload</label><strong class="tabular" id="s4-proactive-offload-val">${curOff}% (${formatUnits(flow.proactiveOffloadUnits)} u)</strong></div>
        <input id="s4-proactive-offload" type="range" min="0" max="40" step="5" value="${curOff}" />
        <div class="fo-cost-bars">
          <div class="fo-cost-row"><span>Auto 1.0×</span><div class="fo-meter"><div class="fo-fill is-ok" style="width:${autoUnitBar}%"></div></div><span class="tabular">€${flow.autoUnitCostEur.toFixed(2)}/u</span></div>
          <div class="fo-cost-row"><span>Proactive 4.0×</span><div class="fo-meter"><div class="fo-fill is-cobalt" style="width:${proactiveUnitBar}%"></div></div><span class="tabular">€${flow.manualProactiveUnitEur.toFixed(2)}/u</span></div>
          <div class="fo-cost-row"><span>Reactive 6.0×</span><div class="fo-meter"><div class="fo-fill is-risk" style="width:${reactiveUnitBar}%"></div></div><span class="tabular">€${flow.manualReactiveUnitEur.toFixed(2)}/u</span></div>
        </div>
        <p class="mp-label-sub tabular" style="margin:6px 0 0">
          Spillover cost: <strong>${formatEur(flow.manualOverflowCostEur)}</strong>${flow.proactiveSavingsVsReactiveEur > 0 ? ` · <span class="badge badge-good">Saves ${formatEur(flow.proactiveSavingsVsReactiveEur)} vs reactive 1.5×</span>` : ` · Reactive overflow: ${formatUnits(flow.reactiveOverflowUnits)} u`}
        </p>
      </div>
    </div>
    ${weather ? `<div class="fo-weather">
      <div class="lever-top">
        <strong>${iconSvg('alert', 14)} Weather-Shift Timing Radar: ${escapeHtml(weather.regimeLabel)}</strong>
        <span class="badge ${flow.lateArrivalMissedUnits > 0 ? 'badge-risk' : 'badge-neutral'} tabular">${delayedLabels ? `Delayed: ${escapeHtml(delayedLabels)}` : 'No delayed window'}${flow.lateArrivalMissedUnits > 0 ? ` · ${formatUnits(flow.lateArrivalMissedUnits)} u late-arrival miss` : ''}</span>
      </div>
      <p class="mp-label-sub" style="margin:2px 0 0">${escapeHtml(weather.summary)}</p>
    </div>` : ''}
  </section>`;
}

/**
 * Stage 6 & Stage 3 card contrasting Brand Face-Value Gross Margin vs True All-In IBP Net.
 */
export function buildFashionMarginIllusionHtml(preview, labelPack = null) {
  const data = getFashionData(preview);
  const face = data?.face;
  if (!face) return '';
  const lb = face.leakageBreakdown || {};
  const orgLbl = resolvePackLabel(labelPack, 'orgName', 'Enterprise');
  const leakItems = [
    ['Freight', lb.freightEur],
    ['Carbon ETS', lb.carbonCostEur],
    ['Manual Overflow 4×/6×', lb.manualOverflowCostEur],
    ['Non-Mover Rent', lb.nonMoverStorageFeeEur],
    ['Clearance / Liq', lb.liquidationLossEur],
    ['Holding', lb.holdingEur],
  ];
  const gapPp = (face.faceGrossMarginPct - face.allInNetPct).toFixed(1);
  const pm = data?.projectedMetrics || {};
  const totalGrossRev = Number(face.grossRevenueEur ?? pm.grossWholesaleRevenueEur ?? 0);
  const wsSliceGross = Number(face.grossWholesaleRevenueEur ?? 0);
  const haircutWs = Number(face.wholesaleRealizationHaircutEur ?? pm.wholesaleRealizationHaircutEur ?? 0);
  const netInvoiced = Number(face.netInvoicedRevenueEur ?? pm.revenueEur ?? 0);
  const displayGross = totalGrossRev > 0 ? totalGrossRev : (netInvoiced + Math.max(0, haircutWs));
  const hasRealization = Number.isFinite(displayGross) && Number.isFinite(netInvoiced) && displayGross > 0 && haircutWs > 0;
  const wsHaircutPctTxt = (wsSliceGross > 0 && Number.isFinite(haircutWs))
    ? ((haircutWs / wsSliceGross) * 100).toFixed(1)
    : '4.5';
  if (haircutWs > 0) leakItems.push(['WS Realization', haircutWs]);
  const otherLeak = Number(face.otherLeakageEur || 0);
  if (Math.abs(otherLeak) >= 500) leakItems.push([otherLeak >= 0 ? 'Stockout / SLA / Ops' : 'CTS / Complexity Net', otherLeak]);
  const dispLeakage = Number.isFinite(Number(face.totalLeakageEur)) ? Number(face.totalLeakageEur) : Number(face.hiddenLeakageEur || 0);

  return `<section class="card fashion-margin-illusion${face.illusionAlert ? ' is-alert' : ''}" aria-label="Face gross margin vs all-in net margin">
    <div class="card-head">
      <div>
        <h3 class="card-title">${iconSvg('scale', 16)} Brand Face-Value GM vs. All-In ${escapeHtml(orgLbl)} IBP Net</h3>
        <p class="card-subtitle">Exposes hidden logistics, overflow, realization, storage, and clearance leakage behind headline brand margins.</p>
      </div>
      <span class="badge ${face.illusionAlert ? 'badge-risk' : 'badge-good'} tabular">${face.illusionAlert ? 'Illusion Alert' : 'Aligned'} · ${gapPp} pp gap</span>
    </div>
    ${face.illusionAlert ? `<div class="fmi-ribbon" role="alert">${iconSvg('alert', 14)} <span>${escapeHtml(face.illusionHeadline)}</span></div>` : ''}
    ${hasRealization ? `<div class="mp-label-sub tabular" style="margin-bottom:8px;padding:6px 10px;border-radius:var(--radius-sm);background:var(--bg-muted);border:1px solid var(--border);display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between">
      <span><strong>Gross Revenue → Net Invoiced:</strong> ${formatCompactEur(displayGross, 2)} → <strong>${formatCompactEur(netInvoiced, 2)}</strong></span>
      <span class="badge badge-warn tabular term-tap" data-term="wholesale_realization" role="button" tabindex="0" title="Tap to explain wholesale net realization haircut">−${escapeHtml(wsHaircutPctTxt)}% WS realization (−${formatEur(Math.abs(haircutWs))})</span>
    </div>` : ''}
    <div class="fmi-compare">
      <div class="fmi-kpi"><span class="mp-label">Brand Face-Value GM</span><strong class="tabular">${formatPct(face.faceGrossMarginPct, 1)}</strong><span class="mp-label-sub tabular">${formatCompactEur(face.faceGrossMarginEur, 2)}</span></div>
      <div class="fmi-kpi is-leak"><span class="mp-label">Total Cost-to-Serve &amp; Realization Leakage</span><strong class="tabular">-${formatCompactEur(dispLeakage, 2)}</strong><span class="mp-label-sub">before €740k fixed opex</span></div>
      <div class="fmi-kpi is-net"><span class="mp-label">True All-In Enterprise Net</span><strong class="tabular">${formatPct(face.allInNetPct, 1)}</strong><span class="mp-label-sub tabular">${formatCompactEur(face.allInNetEur, 2)}</span></div>
    </div>
    <div class="fmi-leaks">${leakItems.map(([k, v]) => `<div class="fmi-leak-chip"><span>${escapeHtml(k)}</span><strong class="tabular">${formatCompactEur(v || 0, 1)}</strong></div>`).join('')}</div>
  </section>`;
}

/**
 * Stage 1 card: 100,000-SKU 90/10 Pareto Tail + Interactive IBP SKU Clearance Gate.
 */
export function buildFashionClearanceCardHtml(preview, decision = {}, labelPack = null) {
  const data = getFashionData(preview);
  if (!data) return '';
  const { flow, monthNames } = data;
  const manLbl = resolvePackLabel(labelPack, 'hubs.manual', 'Manual Overflow Site');
  const curClr = Math.round(Number(decision.skuClearancePct) || 0);
  const activeSkus = Number(preview?.portfolio?.activeSkuCount) || 100_000;
  const curMonthLabel = monthNames[flow.monthIdx] || 'Month';
  const clrMult = Number.isFinite(Number(flow.clearanceCogsMult)) ? Number(flow.clearanceCogsMult) : 0.34;
  const clrDisc = Number.isFinite(Number(flow.clearanceDiscountPct)) ? Math.round(flow.clearanceDiscountPct) : 60;
  const clrTier = flow.clearanceTierLabel || 'Hold';
  const gatePills = CLEARANCE_DEEP_STEPS.map((pct) => {
    const act = curClr === pct;
    const tag = pct === 0 ? '0% Hold' : pct === 15 ? '15% (-60%)' : pct === 30 ? '30% (-70%)' : '50% (-85%)';
    return `<button type="button" class="pill-btn${act ? ' is-active' : ''}" data-fashion-clearance="${pct}" aria-pressed="${act}">${tag}</button>`;
  }).join('');

  return `<section class="card fashion-clearance-card" aria-label="Fashion SKU tail and proactive clearance gate">
    <div class="card-head">
      <div>
        <h3 class="card-title">${iconSvg('layers', 16)} 100,000 SKUs (90/10 Pareto Tail) · IBP SKU Clearance Gate <button type="button" class="term-help-btn" data-term="sku_clearance" aria-label="Explain clearance discount tiers">?</button></h3>
        <p class="card-subtitle">Clear slow non-movers early — depth scales with volume (<strong>15%: 0.34×</strong> · <strong>30%: 0.44×</strong> · <strong>50%: 0.62× COGS</strong>) vs. <strong>0.72×</strong> forced gate liquidation at ${escapeHtml(manLbl)}.</p>
      </div>
      <span class="badge ${flow.isClearanceMonth ? 'badge-warn' : 'badge-cobalt'}">${flow.isClearanceMonth ? `${escapeHtml(curMonthLabel)} Dual Gate Active` : 'Next Gate: Jan / Jul'}</span>
    </div>
    <div class="fc-stats">
      <div class="fc-stat"><span class="mp-label">Active Assortment</span><strong class="tabular">${formatUnits(activeSkus)} SKUs</strong></div>
      <div class="fc-stat"><span class="mp-label">Non-Mover Pool (End)</span><strong class="tabular">${formatUnits(flow.nonMoverEndUnits)} u</strong></div>
      <div class="fc-stat"><span class="mp-label">Cube Freed Now</span><strong class="tabular">${formatUnits(flow.proactiveClearedUnits)} u</strong></div>
      <div class="fc-stat"><span class="mp-label">Write-Off (${clrMult.toFixed(2)}× · -${clrDisc}%)</span><strong class="tabular">${formatEur(flow.proactiveClearanceLossEur)}</strong></div>
    </div>
    <div class="lever-top" style="flex-wrap:wrap;gap:8px;margin-top:8px">
      <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap" role="group" aria-label="Clearance gate percentage">${gatePills}</div>
      <span class="mp-label-sub tabular">${escapeHtml(clrTier)} · Bloat: +${formatUnits(flow.tailBloatInflow)} u/mo · Forced gate: <strong>0.72× COGS</strong></span>
    </div>
  </section>`;
}
