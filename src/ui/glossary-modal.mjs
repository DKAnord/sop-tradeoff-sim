/**
 * ChainCraft — Plain-English Glossary Modal, Tap-to-Explain Popover & Hint Toggle
 * Mobile-first bottom-sheet popovers on `[data-term]`, searchable glossary dialog,
 * and persisted `chaincraft-hints-v1` inline plain-English helper toggle.
 */

import {
  DECISION_CADENCE_ROWS,
  GLOSSARY_CATEGORIES,
  getGlossaryTerm,
  getGlossaryTerms,
} from '../engine/glossary-data.mjs';
import { installDialogFocus } from './controls.mjs';
import { escapeHtml } from './format.mjs';
import { iconSvg } from './icons.mjs';

const HINTS_KEY = 'chaincraft-hints-v1';

export function readHintsPref() {
  try {
    return localStorage.getItem(HINTS_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveHintsPref(on) {
  try {
    localStorage.setItem(HINTS_KEY, on ? '1' : '0');
  } catch {
    /* ignore storage errors */
  }
}

export function applyHintsClass(on) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('has-plain-hints', Boolean(on));
  document.querySelectorAll('#gm-toggle-hints, [data-hints-toggle]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(Boolean(on)));
    btn.classList.toggle('is-active', Boolean(on));
    const lbl = btn.querySelector('.hints-lbl');
    if (lbl) lbl.textContent = on ? 'Hints: On' : 'Hints: Off';
    else btn.textContent = on ? 'Hints: On' : 'Hints';
  });
}

function categoryLabelOf(catId) {
  return GLOSSARY_CATEGORIES.find((c) => c.id === catId)?.label || catId;
}

function buildCadenceTableHtml() {
  const rows = DECISION_CADENCE_ROWS.map((r) => `
    <tr>
      <td><strong>${escapeHtml(r.lever)}</strong></td>
      <td class="nowrap">${escapeHtml(r.horizon)}</td>
      <td>${escapeHtml(r.friction)}</td>
      <td>${escapeHtml(r.verdict)}</td>
    </tr>`).join('');
  return `
    <div class="glossary-cadence-wrap">
      <p class="glossary-lead">How fast each ChainCraft call takes effect in reality — and what it costs to change your mind between months.</p>
      <div class="glossary-table-scroll">
        <table class="glossary-cadence-table">
          <thead><tr><th scope="col">Lever</th><th scope="col">Speed / Lag</th><th scope="col">Real-World Friction</th><th scope="col">Playbook Takeaway</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>`;
}

function buildTermCardsHtml(terms, query, catId) {
  if (catId === 'timing' && !query) return buildCadenceTableHtml();
  const q = query.trim().toLowerCase();
  const filtered = terms.filter((t) => {
    if (catId !== 'all' && catId !== 'timing' && t.category !== catId) return false;
    if (!q) return true;
    return `${t.shortTitle} ${t.title} ${t.plainEnglish} ${t.ruleOfThumb} ${t.timing}`.toLowerCase().includes(q);
  });
  if (!filtered.length) {
    return `<p class="glossary-empty">No terms match "${escapeHtml(query)}". Try "WOS", "AW", "tail", "margin", or "churn".</p>`;
  }
  const extraTable = catId === 'timing' ? buildCadenceTableHtml() : '';
  const cards = filtered.map((t) => `
    <article class="glossary-card" data-glossary-term="${escapeHtml(t.id)}">
      <div class="glossary-card-head">
        <strong>${escapeHtml(t.title)}</strong>
        <span class="badge badge-neutral">${escapeHtml(categoryLabelOf(t.category))}</span>
      </div>
      <p class="glossary-plain">${escapeHtml(t.plainEnglish)}</p>
      <div class="glossary-meta">
        <span><strong>Rule:</strong> ${escapeHtml(t.ruleOfThumb)}</span>
        <span class="badge badge-cobalt">${escapeHtml(t.timing)}</span>
      </div>
    </article>`).join('');
  return `${extraTable}<div class="glossary-card-grid">${cards}</div>`;
}

export function renderGlossaryModal(hostEl, {
  domainId = 'consumer_goods',
  initialCategory = 'all',
  initialTermId = null,
  hintsOn = false,
  onToggleHints = null,
  onClose = null,
} = {}) {
  if (!hostEl) return () => {};
  hostEl._glCleanup?.();

  const terms = getGlossaryTerms(domainId);
  let activeCat = GLOSSARY_CATEGORIES.some((c) => c.id === initialCategory) ? initialCategory : 'all';
  let searchQuery = '';
  let curHints = Boolean(hintsOn);

  const catPillsHtml = GLOSSARY_CATEGORIES.map((c) => `
    <button type="button" class="pill-btn glossary-cat-btn${c.id === activeCat ? ' is-active' : ''}" data-gl-cat="${escapeHtml(c.id)}" aria-pressed="${c.id === activeCat}">${escapeHtml(c.label)}</button>`).join('');

  hostEl.innerHTML = `
    <div class="glossary-backdrop" data-gl-backdrop="1">
      <div class="glossary-modal card" role="dialog" aria-modal="true" aria-labelledby="gl-modal-title">
        <div class="glossary-header">
          <div>
            <span class="badge badge-cobalt">${domainId === 'fashion_house' ? 'Fashion House (Aug–Jul)' : 'Consumer Goods (Jan–Dec)'}</span>
            <h2 class="card-title" id="gl-modal-title" style="margin-top:4px">${iconSvg('layers', 16)} Planning glossary</h2>
          </div>
          <div class="glossary-header-actions">
            <button type="button" class="btn btn-sm${curHints ? ' is-active' : ''}" data-hints-toggle="1" aria-pressed="${curHints}">
              <span class="hints-lbl">${curHints ? 'Hints: On' : 'Hints: Off'}</span>
            </button>
            <button type="button" class="btn btn-sm" id="gl-close-btn" aria-label="Close glossary">${iconSvg('x', 15)} Close</button>
          </div>
        </div>
        <div class="glossary-toolbar">
          <input id="gl-search" type="search" class="field-input glossary-search" placeholder="Search terms (e.g. WOS, Auto, -70%, gate, FVA)…" aria-label="Search glossary terms" autocomplete="off" />
          <div class="glossary-cats" role="group" aria-label="Glossary categories">${catPillsHtml}</div>
        </div>
        <p class="sr-only" id="gl-status" role="status" aria-live="polite"></p>
        <div class="glossary-body" id="gl-body">${buildTermCardsHtml(terms, searchQuery, activeCat)}</div>
        <p class="glossary-lead" style="margin-top:8px;font-size:0.78rem"><strong>Model math note:</strong> Stage 4 <code>constraints-lp.mjs</code> models analytical piecewise-linear dual shadow-price curves across 5 coupled bottlenecks (not a solved multi-constraint simplex LP). Stage 5 <code>customer-cts.mjs</code> solves an exact 1D piecewise-linear knapsack LP over SLA floors and margin tranches.</p>
      </div>
    </div>`;

  const bodyEl = hostEl.querySelector('#gl-body');
  const statusEl = hostEl.querySelector('#gl-status');
  const searchEl = hostEl.querySelector('#gl-search');
  const sheetEl = hostEl.querySelector('.glossary-modal');
  const backdrop = hostEl.querySelector('[data-gl-backdrop]');

  const refreshBody = () => {
    if (bodyEl) bodyEl.innerHTML = buildTermCardsHtml(terms, searchQuery, activeCat);
    if (statusEl) {
      const count = bodyEl ? bodyEl.querySelectorAll('[data-glossary-term]').length : 0;
      statusEl.textContent = activeCat === 'timing' && !searchQuery.trim()
        ? 'Showing decision timing table'
        : `${count} ${count === 1 ? 'term' : 'terms'} found`;
    }
  };

  let closeCleanup = () => {};
  const closeModal = () => {
    closeCleanup({ restoreFocus: true });
    hostEl.innerHTML = '';
    onClose?.();
  };
  let initialTarget = searchEl;
  if (initialTermId) {
    const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(String(initialTermId))
      : String(initialTermId).replace(/[^a-zA-Z0-9_-]/g, '');
    const target = safeId ? hostEl.querySelector(`[data-glossary-term="${safeId}"]`) : null;
    if (target) {
      target.classList.add('is-highlighted');
      target.setAttribute('tabindex', '-1');
      target.scrollIntoView?.({ block: 'center' });
      initialTarget = target;
    } else {
      initialTarget = hostEl.querySelector('#gl-close-btn') || searchEl;
    }
  }
  const trapCleanup = installDialogFocus(hostEl, sheetEl, { onEscape: closeModal, initialFocusEl: initialTarget });
  closeCleanup = (opts) => {
    trapCleanup(opts);
    if (hostEl._glCleanup === cleanup) delete hostEl._glCleanup;
  };
  const cleanup = () => closeCleanup({ restoreFocus: false });
  hostEl._glCleanup = cleanup;

  backdrop?.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });
  hostEl.querySelector('#gl-close-btn')?.addEventListener('click', closeModal);
  hostEl.querySelector('[data-hints-toggle]')?.addEventListener('click', () => {
    curHints = !curHints;
    onToggleHints?.(curHints);
  });
  searchEl?.addEventListener('input', (e) => {
    searchQuery = e.target.value || '';
    refreshBody();
  });
  hostEl.querySelectorAll('[data-gl-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCat = btn.dataset.glCat || 'all';
      hostEl.querySelectorAll('[data-gl-cat]').forEach((b) => {
        const act = b.dataset.glCat === activeCat;
        b.classList.toggle('is-active', act);
        b.setAttribute('aria-pressed', String(act));
      });
      refreshBody();
    });
  });

  return cleanup;
}

export function dismissTermPopover(hostEl) {
  if (!hostEl) return;
  hostEl._tpCleanup?.();
  hostEl.innerHTML = '';
}

export function showTermPopover(hostEl, triggerEl, {
  termId,
  domainId = 'consumer_goods',
  onOpenGlossary = null,
} = {}) {
  if (!hostEl) return () => {};
  const term = getGlossaryTerm(termId, domainId);
  if (!term) return () => {};
  dismissTermPopover(hostEl);

  hostEl.innerHTML = `
    <div class="term-popover-backdrop" data-tp-backdrop="1"></div>
    <div class="term-popover card" role="dialog" aria-modal="true" aria-labelledby="tp-title">
      <div class="term-popover-head">
        <div>
          <span class="badge badge-neutral">${escapeHtml(categoryLabelOf(term.category))}</span>
          <h3 class="term-popover-title" id="tp-title">${escapeHtml(term.title)}</h3>
        </div>
        <button type="button" class="term-popover-close" id="tp-close" aria-label="Close explanation">${iconSvg('x', 15)}</button>
      </div>
      <p class="term-popover-body">${escapeHtml(term.plainEnglish)}</p>
      <p class="term-popover-rule"><strong>Rule of thumb:</strong> ${escapeHtml(term.ruleOfThumb)}</p>
      <div class="term-popover-foot">
        <span class="badge badge-cobalt">${escapeHtml(term.timing)}</span>
        <button type="button" class="btn btn-sm" id="tp-open-full">Full Glossary →</button>
      </div>
    </div>`;

  const pop = hostEl.querySelector('.term-popover');
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 640;
  if (pop && triggerEl && !isMobile) {
    const rect = triggerEl.getBoundingClientRect();
    const popW = Math.min(360, window.innerWidth - 24);
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, rect.left + rect.width / 2 - popW / 2));
    const belowTop = rect.bottom + 8;
    const placeAbove = belowTop + 230 > window.innerHeight && rect.top > 240;
    pop.style.width = `${popW}px`;
    pop.style.left = `${left}px`;
    pop.style.top = placeAbove ? `${Math.max(12, rect.top - 8)}px` : `${belowTop}px`;
    if (placeAbove) pop.style.transform = 'translateY(-100%)';
  }

  let popCleanup = () => {};
  const closePop = (restoreFocus = true) => {
    popCleanup({ restoreFocus });
    hostEl.innerHTML = '';
  };
  const trapCleanup = installDialogFocus(hostEl, pop, {
    onEscape: () => closePop(true),
    initialFocusEl: hostEl.querySelector('#tp-close'),
    restoreTarget: triggerEl,
  });
  popCleanup = (opts) => {
    trapCleanup(opts);
    if (hostEl._tpCleanup === cleanup) delete hostEl._tpCleanup;
  };
  const cleanup = () => popCleanup({ restoreFocus: false });
  hostEl._tpCleanup = cleanup;

  hostEl.querySelector('#tp-close')?.addEventListener('click', () => closePop(true));
  hostEl.querySelector('[data-tp-backdrop]')?.addEventListener('click', () => closePop(true));
  hostEl.querySelector('#tp-open-full')?.addEventListener('click', () => {
    closePop(false);
    onOpenGlossary?.(term.category, term.id);
  });
  return cleanup;
}

/**
 * Single delegated listener handling `[data-term]`, `[data-open-glossary]`,
 * and `#gm-toggle-hints` taps anywhere in the app without interfering with inputs.
 */
export function attachTermExplainer(getContext) {
  const onClick = (e) => {
    const ctx = getContext?.() || {};
    const hintsBtn = e.target?.closest?.('#gm-toggle-hints');
    if (hintsBtn) {
      e.preventDefault();
      ctx.onToggleHints?.();
      return;
    }
    const openGl = e.target?.closest?.('[data-open-glossary]');
    if (openGl) {
      e.preventDefault();
      ctx.onOpenGlossary?.(openGl.dataset.openGlossary || 'all', null);
      return;
    }
    const termEl = e.target?.closest?.('[data-term]');
    if (!termEl) return;
    if (e.target.closest?.('input, select, textarea')) return;
    if (termEl.dataset.term) {
      e.preventDefault();
      e.stopPropagation();
      ctx.onExplainTerm?.(termEl, termEl.dataset.term);
    }
  };
  const onKeyDown = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const termEl = e.target?.closest?.('[data-term][role="button"]');
    if (!termEl || termEl.tagName === 'BUTTON' || !termEl.dataset.term) return;
    e.preventDefault();
    e.stopPropagation();
    const ctx = getContext?.() || {};
    ctx.onExplainTerm?.(termEl, termEl.dataset.term);
  };
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKeyDown);
  return () => {
    document.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKeyDown);
  };
}
