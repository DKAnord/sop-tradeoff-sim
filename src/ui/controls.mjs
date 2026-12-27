import { escapeHtml } from './format.mjs';

export function choiceSet(label, selected, options, attributes) {
  return `<div class="choice-set" role="group" aria-label="${escapeHtml(label)}">${options.map(([id, name]) =>
    `<button type="button" ${attributes(escapeHtml(id))} aria-pressed="${selected === id}">${escapeHtml(name)}</button>`).join('')}</div>`;
}

export const percentChoices = (label, selected, values, attributes) =>
  choiceSet(label, selected, values.map(v => [v, `${v}%`]), attributes);

// Buttons store the value of a choice in the same data attribute that identifies the group.
export function bindChoice(root, attribute, onChoose) {
  for (const button of root.querySelectorAll(`[${attribute}]`)) {
    button.addEventListener('click', () => onChoose?.(button.getAttribute(attribute)));
  }
}

// A drag previews the effect and saves the decision on release.
export function bindDecisionRange(input, label, ctx, patch) {
  const value = () => Number(input.value);
  input.addEventListener('input', () => {
    label.textContent = value() + input.dataset.unit;
    ctx.onDraftDecision(patch(value()));
  });
  input.addEventListener('change', () => ctx.onDecisionChange(patch(value())));
}

// Preserve a text selection when a live room update replaces the form.
export function rememberFocus(root) {
  const active = typeof document !== 'undefined' && root.contains(document.activeElement) ? document.activeElement : null;
  if (!active) return null;
  // Some choices, such as a workshop lever and its value, need both attributes.
  const selector = active.id ? `#${CSS.escape(active.id)}` : active.getAttributeNames?.()
    .filter(name => name.startsWith('data-'))
    .map(name => `[${name}="${CSS.escape(active.getAttribute(name))}"]`).join('');
  if (!selector) return null;
  const selectionStart = 'selectionStart' in active ? active.selectionStart : null;
  const selectionEnd = 'selectionEnd' in active ? active.selectionEnd : null;
  return {
    active,
    restore() {
      const field = root.querySelector(selector);
      if (!field || field.disabled) return;
      field.focus?.({ preventScroll: true });
      if (typeof selectionStart === 'number') {
        try { field.setSelectionRange?.(selectionStart, selectionEnd ?? selectionStart); } catch { /* non-text input */ }
      }
    },
  };
}

const DIALOG_FOCUSABLE = 'summary, button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function installDialogFocus(hostEl, sheetEl, { onEscape, initialFocusEl, restoreTarget, keyFilter } = {}) {
  const opener = restoreTarget ?? (typeof document !== 'undefined' ? document.activeElement : null);
  const getTargets = () => {
    if (!sheetEl?.querySelectorAll) return [];
    return Array.from(sheetEl.querySelectorAll(DIALOG_FOCUSABLE)).filter(
      (el) => !el.hidden && !el.closest?.('[hidden]') && (el.tagName === 'SUMMARY' || !el.closest?.('details:not([open])')),
    );
  };
  const onKeyDown = (e) => {
    if (keyFilter?.(e)) return;
    if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const focusables = getTargets();
      if (!focusables.length) {
        e.preventDefault();
        sheetEl?.focus?.({ preventScroll: true });
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = hostEl?.ownerDocument?.activeElement ?? (typeof document !== 'undefined' ? document.activeElement : null);
      const inside = active && (sheetEl.contains?.(active) || focusables.includes(active));
      if (e.shiftKey) {
        if (!inside || active === first || active === sheetEl) { e.preventDefault(); last.focus?.({ preventScroll: true }); }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus?.({ preventScroll: true });
      }
      return;
    }
    if (e.key === 'Escape' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      e.stopPropagation();
      onEscape?.();
    }
  };
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKeyDown, true);
  initialFocusEl?.focus?.({ preventScroll: true });
  let cleaned = false;
  return function cleanup({ restoreFocus = true } = {}) {
    if (cleaned) return;
    cleaned = true;
    if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeyDown, true);
    if (restoreFocus && opener?.isConnected) opener.focus?.({ preventScroll: true });
  };
}

export function wireRovingTabs(container, tabSelector, onActivate) {
  if (!container?.querySelectorAll) return;
  const tabs = Array.from(container.querySelectorAll(tabSelector));
  const syncRoving = (activeTab) => {
    for (const t of tabs) t.setAttribute('tabindex', t === activeTab ? '0' : '-1');
  };
  const current = tabs.find((t) => t.getAttribute('aria-selected') === 'true') || tabs[0];
  if (current) syncRoving(current);
  container.addEventListener('keydown', (e) => {
    const idx = tabs.indexOf(e.target?.closest?.(tabSelector));
    if (idx < 0 || !tabs.length) return;
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx < 0) return;
    e.preventDefault();
    const target = tabs[nextIdx];
    syncRoving(target);
    target.focus?.({ preventScroll: true });
    onActivate?.(target);
  });
}
