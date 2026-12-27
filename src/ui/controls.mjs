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
