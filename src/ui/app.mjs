/**
 * ChainCraft — Root Application Controller
 * Manages mode routing (12-Month IBP Game default / Sandbox), cockpit depth
 * (Executive Simple default / Deep IBP Workbench), persistent theme, and hotkeys.
 */

import { wireRovingTabs } from './controls.mjs';
import { iconSvg } from './icons.mjs';
import { parseMultiplayerUrl } from '../engine/mp-client.mjs';
import { createSandboxView } from './sandbox-view.mjs';
import { createIbpCockpit } from './ibp-cockpit.mjs';
import { createMpController } from './mp-controller.mjs';
import { decodeChallengeUrl } from './run-sessions.mjs';
import {
  applyHintsClass, attachTermExplainer, dismissTermPopover,
  readHintsPref, renderGlossaryModal, saveHintsPref, showTermPopover,
} from './glossary-modal.mjs';

const THEME_KEY = 'chaincraft-theme';

export function shouldSuppressGlobalHotkey(e, { doc = globalThis.document, modalOpen = false } = {}) {
  if (!e || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return true;
  const tag = String(e.target?.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return true;
  if (modalOpen) return true;
  if (doc?.querySelector?.('[role="dialog"]:not([hidden]), [aria-modal="true"]:not([hidden]), #mc-modal-host .mc-backdrop')) {
    return true;
  }
  return false;
}

function loadTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage unavailability in restricted browser contexts
  }
  return 'light';
}

function saveTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

function boot() {
  const html = document.documentElement;
  const themeBtn = document.getElementById('theme-toggle');
  const themeIcon = document.getElementById('theme-icon');
  const themeLabel = themeBtn.querySelector('.theme-label');
  const gamePanel = document.getElementById('game-panel');
  const sandboxPanel = document.getElementById('sandbox-panel');
  const tabGame = document.getElementById('tab-game');
  const tabSandbox = document.getElementById('tab-sandbox');
  const depthSwitch = document.getElementById('depth-switch');
  const depthSimple = document.getElementById('depth-simple');
  const depthDeep = document.getElementById('depth-deep');
  const brandHomeBtn = document.getElementById('brand-home-btn');
  const mpOpenBtn = document.getElementById('mp-open-btn');
  const mpModalHost = document.getElementById('mp-modal-host');
  const glossaryOpenBtn = document.getElementById('glossary-open-btn');
  const glossaryModalHost = document.getElementById('glossary-modal-host');
  const termPopoverHost = document.getElementById('term-popover-host');
  const brandSubEl = document.querySelector('.brand-sub');
  const DEFAULT_BRAND_SUB = 'Integrated planning';

  let hintsOn = readHintsPref();
  applyHintsClass(hintsOn);
  const toggleHints = () => {
    hintsOn = !hintsOn;
    saveHintsPref(hintsOn);
    applyHintsClass(hintsOn);
  };
  const openGlossary = (initialCategory = 'all', initialTermId = null) => {
    dismissTermPopover(termPopoverHost);
    const domainId = cockpit?.getRunInfo?.()?.game?.domainId || 'consumer_goods';
    renderGlossaryModal(glossaryModalHost, {
      domainId, initialCategory, initialTermId, hintsOn, onToggleHints: toggleHints,
    });
  };

  function syncBrandSub(pack) {
    if (!brandSubEl) return;
    brandSubEl.textContent = pack?.subtitle
      || (pack?.orgName ? `${pack.orgName} · Integrated planning` : DEFAULT_BRAND_SUB);
  }

  const hasRoomCodeParam = Boolean(parseMultiplayerUrl(window.location.href).roomCode);
  const initialChallenge = !hasRoomCodeParam ? decodeChallengeUrl(window.location.href) : null;
  let currentMode = 'game';
  let currentDepth = initialChallenge?.depth === 'deep' ? 'deep' : 'simple';
  let isLaunchMenuOpen = !hasRoomCodeParam && !initialChallenge;
  let isGameFinished = false;
  let isDepthLockedSimple = false;
  let isRoleplayActive = false;
  let sandbox = null;
  let cockpit = null;
  let mpController = null;

  function syncDepthVisibility() {
    tabGame.parentElement.hidden = currentMode === 'game' && isLaunchMenuOpen;
    depthSwitch.hidden = currentMode !== 'game' || isLaunchMenuOpen || isGameFinished || isRoleplayActive;
    depthDeep.disabled = isDepthLockedSimple;
    depthDeep.hidden = isDepthLockedSimple;
    depthDeep.title = isDepthLockedSimple ? 'Room locked to Executive Simple Only' : '';
  }

  function syncDepthButtons(depth) {
    currentDepth = depth === 'deep' ? 'deep' : 'simple';
    const isDeep = currentDepth === 'deep';
    depthSimple.classList.toggle('is-active', !isDeep);
    depthDeep.classList.toggle('is-active', isDeep);
    depthSimple.setAttribute('aria-pressed', String(!isDeep));
    depthDeep.setAttribute('aria-pressed', String(isDeep));
  }

  function applyTheme(next) {
    const mode = next === 'dark' ? 'dark' : 'light';
    html.setAttribute('data-theme', mode);
    themeIcon.innerHTML = iconSvg(mode === 'dark' ? 'sun' : 'moon', 16);
    themeLabel.textContent = mode === 'dark' ? 'Light' : 'Dark';
    themeBtn.setAttribute('aria-pressed', String(mode === 'dark'));
    saveTheme(mode);
    cockpit?.syncTheme(mode);
  }

  function setMode(mode, { scroll = true } = {}) {
    const isGame = mode !== 'sandbox';
    currentMode = isGame ? 'game' : 'sandbox';
    gamePanel.hidden = !isGame;
    sandboxPanel.hidden = isGame;
    tabGame.classList.toggle('is-active', isGame);
    tabSandbox.classList.toggle('is-active', !isGame);
    tabGame.setAttribute('aria-selected', String(isGame));
    tabSandbox.setAttribute('aria-selected', String(!isGame));
    syncDepthVisibility();
    if (!isGame) {
      if (!sandbox) sandbox = createSandboxView(sandboxPanel);
      else sandbox.refresh();
    }
    if (scroll) window.scrollTo(0, 0);
  }

  function setDepth(depth) {
    if (isGameFinished || isRoleplayActive || (isDepthLockedSimple && depth === 'deep')) return;
    const next = depth === 'deep' ? 'deep' : 'simple';
    syncDepthButtons(next);
    cockpit?.setDepth(next);
    window.scrollTo(0, 0);
  }

  applyTheme(loadTheme());

  themeBtn.addEventListener('click', () => {
    const cur = html.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  tabGame.addEventListener('click', () => setMode('game'));
  tabSandbox.addEventListener('click', () => setMode('sandbox'));
  wireRovingTabs(tabGame.parentElement, '[role="tab"]', (tab) => setMode(tab.dataset.mode === 'sandbox' ? 'sandbox' : 'game'));
  brandHomeBtn?.addEventListener('click', () => {
    if (mpController?.isMatchActive?.() || isRoleplayActive) return;
    setMode('game', { scroll: false });
    cockpit?.openLaunchMenu?.();
  });
  depthSimple.addEventListener('click', () => setDepth('simple'));
  depthDeep.addEventListener('click', () => setDepth('deep'));
  glossaryOpenBtn?.addEventListener('click', () => openGlossary('all', null));
  attachTermExplainer(() => ({
    domainId: cockpit?.getRunInfo?.()?.game?.domainId || 'consumer_goods',
    onToggleHints: toggleHints,
    onOpenGlossary: openGlossary,
    onExplainTerm: (el, termId) => showTermPopover(termPopoverHost, el, {
      termId, domainId: cockpit?.getRunInfo?.()?.game?.domainId || 'consumer_goods', onOpenGlossary: openGlossary,
    }),
  }));

  window.addEventListener('keydown', (e) => {
    if (shouldSuppressGlobalHotkey(e, { doc: document, modalOpen: Boolean(cockpit?.isModalOpen?.()) })) return;
    if (e.key === '1' && !isLaunchMenuOpen) setMode('game');
    else if (e.key === '2' && !isLaunchMenuOpen) setMode('sandbox');
    else if (e.key === 'g' || e.key === 'G') openGlossary('all', null);
    else if ((e.key === 'd' || e.key === 'D') && currentMode === 'game' && !isLaunchMenuOpen && !isGameFinished && !isRoleplayActive && !isDepthLockedSimple) {
      setDepth(currentDepth === 'deep' ? 'simple' : 'deep');
    } else if (e.key === 't' || e.key === 'T') {
      const cur = html.getAttribute('data-theme');
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    }
  });

  cockpit = createIbpCockpit(gamePanel, {
    skipLaunchMenu: hasRoomCodeParam || Boolean(initialChallenge),
    initialChallenge,
    onDepthChange: syncDepthButtons,
    onPackChange: syncBrandSub,
    onLaunchMenuChange: (open) => {
      isLaunchMenuOpen = Boolean(open);
      syncDepthVisibility();
    },
    onFinishedChange: (finished) => {
      isGameFinished = Boolean(finished);
      syncDepthVisibility();
    },
    onOpenSandbox: () => setMode('sandbox'),
    onOpenLobbyFromLaunch: ({ matchType, scenarioId, seed }) => {
      mpController?.openModal({ tab: 'host', matchType, scenarioId, seed });
    },
  });
  syncDepthButtons(cockpit.getDepth());
  setMode('game', { scroll: false });
  mpController = createMpController({
    cockpit,
    openBtnEl: mpOpenBtn,
    modalHostEl: mpModalHost,
    setAppMode: (mode) => setMode(mode),
    onMpRuleChange: ({ depthLockedSimple, roleplayActive }) => {
      isDepthLockedSimple = Boolean(depthLockedSimple);
      isRoleplayActive = Boolean(roleplayActive);
      if (isDepthLockedSimple && currentDepth !== 'simple') syncDepthButtons('simple');
      syncDepthVisibility();
    },
  });
  window.addEventListener('hashchange', () => {
    const nextChallenge = decodeChallengeUrl(window.location.href);
    if (nextChallenge && cockpit?.loadChallenge?.(nextChallenge)) {
      setMode('game', { scroll: true });
    }
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}
