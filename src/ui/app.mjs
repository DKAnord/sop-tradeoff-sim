/**
 * ChainCraft — Root Application Controller
 * Manages mode routing (Sandbox / Game), persistent Light/Dark theme, and hotkeys.
 */

import { iconSvg } from './icons.mjs';
import { createSandboxView } from './sandbox-view.mjs';
import { createGameView } from './game-view.mjs';

const THEME_KEY = 'chaincraft-theme';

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
  const sandboxPanel = document.getElementById('sandbox-panel');
  const gamePanel = document.getElementById('game-panel');
  const tabSandbox = document.getElementById('tab-sandbox');
  const tabGame = document.getElementById('tab-game');

  const sandbox = createSandboxView(sandboxPanel);
  const game = createGameView(gamePanel);

  function applyTheme(next) {
    html.setAttribute('data-theme', next);
    themeIcon.innerHTML = iconSvg(next === 'dark' ? 'sun' : 'moon', 16);
    themeLabel.textContent = next === 'dark' ? 'Light' : 'Dark';
    saveTheme(next);
    game.syncTheme(next);
  }

  function setMode(mode) {
    const isGame = mode === 'game';
    sandboxPanel.hidden = isGame;
    gamePanel.hidden = !isGame;
    tabSandbox.classList.toggle('is-active', !isGame);
    tabGame.classList.toggle('is-active', isGame);
    tabSandbox.setAttribute('aria-selected', String(!isGame));
    tabGame.setAttribute('aria-selected', String(isGame));
    if (!isGame) sandbox.refresh();
  }

  applyTheme(loadTheme());
  setMode('sandbox');

  themeBtn.addEventListener('click', () => {
    const cur = html.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  tabSandbox.addEventListener('click', () => setMode('sandbox'));
  tabGame.addEventListener('click', () => setMode('game'));

  window.addEventListener('keydown', (e) => {
    const tag = (e.target?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '1') setMode('sandbox');
    else if (e.key === '2') setMode('game');
    else if (e.key === 't' || e.key === 'T') {
      const cur = html.getAttribute('data-theme');
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
