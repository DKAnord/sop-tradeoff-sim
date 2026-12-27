/**
 * ChainCraft — Multi-Brand Fashion House UI Panels & Ephemeral Workshop Pack Modal
 * Pure HTML builders (zero engine mutation) and client-side `#pack=` label-pack dialog.
 */

import {
  EXAMPLE_LABEL_PACK_TEMPLATE, encodeLabelPackHash, resolvePackLabel, sanitizeLabelPack,
} from '../engine/label-pack.mjs';
import { installDialogFocus, percentChoices } from './controls.mjs';
import { iconSvg } from './icons.mjs';
import { escapeHtml, formatPct, formatUnits } from './format.mjs';

const EXEC_STEPS = [0, 15, 30, 40];

function getFashionData(preview) {
  const ft = preview?.fashionTelemetry;
  if (!ft?.fashionFlow) return null;
  return {
    flow: ft.fashionFlow,
    face: ft.faceVsAllIn || preview?.projectedMetrics?.faceVsAllIn || null,
    weather: ft.weatherProfile || null,
    seasonTag: ft.seasonTag || ft.fashionFlow.seasonTag || 'AW',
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

  const sheetEl = hostEl.querySelector('.workshop-pack-modal');
  let trapCleanup = () => {};
  const closeModal = (restore = true) => { trapCleanup({ restoreFocus: restore }); hostEl.innerHTML = ''; onClose?.(); };
  const cleanup = () => {
    trapCleanup({ restoreFocus: false });
    if (hostEl._wpCleanup === cleanup) delete hostEl._wpCleanup;
  };
  trapCleanup = installDialogFocus(hostEl, sheetEl, { onEscape: () => closeModal(true), initialFocusEl: textarea });
  hostEl._wpCleanup = cleanup;

  backdrop?.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(true); });
  hostEl.querySelector('#wp-close-btn')?.addEventListener('click', () => closeModal(true));
  hostEl.querySelector('#wp-cancel-btn')?.addEventListener('click', () => closeModal(true));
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
  hostEl.querySelector('#wp-clear-btn')?.addEventListener('click', () => { trapCleanup({ restoreFocus: true }); hostEl.innerHTML = ''; onClearPack?.(); });
  applyBtn?.addEventListener('click', () => { if (!validPack) return; trapCleanup({ restoreFocus: true }); hostEl.innerHTML = ''; onApplyPack?.(validPack); });

  validateEditor();
  return cleanup;
}

/**
 * Ultra-compact single-row strip inside Executive Simple (Fashion House only).
 */
export function buildFashionExecBarHtml(preview, decision = {}, labelPack = null) {
  const data = getFashionData(preview);
  if (!data) return '';
  const { flow, face, weather, seasonTag } = data;
  const manual = resolvePackLabel(labelPack, 'hubs.manual', 'manual hub');
  const choice = (key, selected, title, caption, term) => {
    const values = [...new Set([...EXEC_STEPS, selected])].sort((a, b) => a - b);
    return `<div class="plan-row">
      <div><h2>${escapeHtml(title)} <button class="term-help-btn" data-term="${term}" aria-label="Explain ${escapeHtml(title)}">?</button></h2>
      <p>${caption}</p></div>
      ${percentChoices(title, selected, values, pct => `data-fashion-exec-${key}="${pct}"`)}
    </div>`;
  };
  return `${choice('offload', Number(decision.proactiveOffloadPct) || 0, `Route to ${manual}`,
    `${formatUnits(flow.proactiveOffloadUnits)} of ${formatUnits(flow.wholesaleWaveUnits)} wholesale units${flow.shortNoticeRampFeeEur > 0 ? ` · +${formatEur(flow.shortNoticeRampFeeEur)} short-notice ramp fee` : ''}`, 'proactive_offload')}
    ${choice('clearance', Number(decision.skuClearancePct) || 0, 'Clear slow stock',
    `${formatUnits(flow.proactiveClearedUnits)} units cleared · ${formatUnits(flow.nonMoverEndUnits)} remaining`, 'sku_clearance')}
    <div class="season-note">
      <button data-term="season_weather">${escapeHtml(seasonTag)} · ${escapeHtml(shortWeatherTag(weather))}</button>
      <button data-term="manual_hub">Manual storage ${formatPct(flow.manualSpaceUtilPct, 1)}</button>
      ${face ? `<button data-term="margin_illusion" title="${escapeHtml(face.illusionHeadline)}">Gross ${formatPct(face.faceGrossMarginPct, 1)} · Net ${formatPct(face.allInNetPct, 1)}</button>` : ''}
    </div>`;
}
