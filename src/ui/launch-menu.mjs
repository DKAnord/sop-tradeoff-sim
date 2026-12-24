/**
 * ChainCraft — "Begin Game" Mission Setup Launchpad
 * Pre-selected 1-tap start screen across Solo Control Tower, 5-Seat Role-Play,
 * Live Head-to-Head Arena, and Pareto Sandbox — with Resume banner & Seed setup.
 */

import { MONTH_NAMES } from '../engine/ibp-cycle.mjs';
import { iconSvg } from './icons.mjs';
import { escapeHtml } from './format.mjs';

const PLAY_MODES = Object.freeze([
  {
    id: 'solo',
    icon: 'target',
    title: 'Solo Control Tower',
    badge: 'vs. OR Bot',
    desc: 'Steer 12 months head-to-head against the Shadow OR Optimizer Bot. Start fast or go deep.',
  },
  {
    id: 'roleplay',
    icon: 'users',
    title: '5-Seat Functional Role-Play',
    badge: 'Act I → II',
    desc: 'Take 1 VP seat alongside 4 AI VPs or live team under Act I Silo Fog → Act II Control Tower.',
  },
  {
    id: 'arena',
    icon: 'network',
    title: 'Live Head-to-Head Arena',
    badge: 'Code / QR',
    desc: 'Host or join a real-time room via code or QR on identical seeded supply chain shocks.',
  },
  {
    id: 'sandbox',
    icon: 'sliders',
    title: 'Pareto Trade-Off Sandbox',
    badge: 'Explorer',
    desc: 'Sweep steady-state operational, carbon, and portfolio levers onto live OR frontiers.',
  },
]);

function findResumeCandidate(scenarios, sessions) {
  if (!sessions) return null;
  const activeId = sessions.getActiveScenarioId?.();
  if (activeId && sessions.hasProgress?.(activeId)) {
    const slot = sessions.load(activeId);
    if (slot?.game) return slot;
  }
  for (const sc of scenarios || []) {
    if (sessions.hasProgress?.(sc.id)) {
      const slot = sessions.load(sc.id);
      if (slot?.game) return slot;
    }
  }
  return null;
}

function getScenarioTag(sc) {
  const shocks = Object.keys(sc?.shocksByMonth || {}).length;
  const vol = Number(sc?.baseVolatility) || 18;
  return `${shocks} shock${shocks === 1 ? '' : 's'} · ${vol}% vol`;
}

function getCtaLabel(mode, scName, depth) {
  if (mode === 'roleplay') return 'Open 5-Seat Role-Play Setup →';
  if (mode === 'arena') return 'Open Live Arena Lobby →';
  if (mode === 'sandbox') return 'Open Pareto Sandbox →';
  const depthTxt = depth === 'deep' ? 'Deep 6-Stage' : 'Executive';
  return `Start ${scName} (${depthTxt}) →`;
}

/**
 * Render the Begin Game Mission Setup Launchpad inside rootEl.
 */
export function renderLaunchMenu(rootEl, opts = {}) {
  if (!rootEl) return;
  const {
    scenarios = [],
    sessions = null,
    selectedDomainId = 'consumer_goods',
    activePack = null,
    selectedMode = 'solo',
    selectedDepth = 'simple',
    selectedScenarioId = scenarios[0]?.id || 'balanced_year',
    selectedSeed = 2026,
    seedError = '',
    onSelectDomain,
    onOpenPackModal,
    onSelectMode,
    onSelectDepth,
    onSelectScenario,
    onSeedChange,
    onRollSeed,
    onBenchmarkSeed,
    onResume,
    onStart,
  } = opts;

  const activeSc = scenarios.find((s) => s.id === selectedScenarioId) || scenarios[0];
  const scName = activeSc?.name || 'Balanced Year';
  const resumeSlot = findResumeCandidate(scenarios, sessions);
  const resumeSc = resumeSlot ? scenarios.find((s) => s.id === resumeSlot.scenarioId) : null;
  const resumeIdx = resumeSlot?.game?.monthIndex ?? 0;
  const resumeMonthLbl = resumeSlot?.game?.monthNames?.[resumeIdx] || MONTH_NAMES[resumeIdx] || 'Jan';
  const resumeStatus = resumeSlot?.game?.finished
    ? 'Done'
    : `Month ${resumeIdx + 1}/12 (${resumeMonthLbl})`;
  const resumeDepth = resumeSlot?.depth === 'deep' ? 'Deep 6-Stage' : 'Executive';
  const showScenarioSetup = selectedMode !== 'sandbox';
  const isFashion = selectedDomainId === 'fashion_house';
  const packBtnLabel = activePack?.packName
    ? `Pack: ${activePack.packName}`
    : activePack?.orgName
      ? `Pack: ${activePack.orgName}`
      : 'Workshop Pack';

  const domainBarHtml = `<div class="domain-switch-bar" role="group" aria-label="Industry domain selector">
      <div class="domain-pills-wrap">
        <button type="button" class="pill-btn domain-pill${!isFashion ? ' is-active' : ''}" data-launch-domain="consumer_goods" aria-pressed="${!isFashion}">
          <span>Consumer Goods</span><span class="domain-pill-meta">€24M · 1.2k SKUs</span>
        </button>
        <button type="button" class="pill-btn domain-pill${isFashion ? ' is-active' : ''}" data-launch-domain="fashion_house" aria-pressed="${isFashion}">
          <span>Multi-Brand Fashion House</span><span class="domain-pill-meta">FY Aug–Jul · 100k SKUs</span>
        </button>
      </div>
      <button type="button" class="btn btn-sm" id="launch-pack-btn" title="Configure client-side Workshop Label Pack (${activePack ? 'active' : 'clean-room defaults'})">
        ${iconSvg('layers', 14)} <span>${escapeHtml(packBtnLabel)}</span>
      </button>
    </div>`;

  const resumeBannerHtml = resumeSlot
    ? `<section class="launch-resume-banner" aria-label="Resume saved run">
        <div class="launch-resume-copy">
          <span class="badge badge-cobalt">Saved Run</span>
          <strong>${escapeHtml(resumeSc?.name || resumeSlot.scenarioId)}</strong>
          <span class="mp-label-sub tabular">${escapeHtml(resumeStatus)} · Seed #${resumeSlot.seed} · ${resumeDepth}</span>
        </div>
        <button type="button" class="btn btn-cobalt" id="launch-resume-btn" data-resume-scenario="${escapeHtml(resumeSlot.scenarioId)}">Resume Run →</button>
      </section>`
    : '';

  const modeCardsHtml = PLAY_MODES.map((m) => {
    const act = m.id === selectedMode;
    return `<button type="button" class="launch-mode-card${act ? ' is-selected' : ''}" data-launch-mode="${m.id}" aria-pressed="${act}">
      <div class="lever-top">
        <span class="launch-mode-title">${iconSvg(m.icon, 16)} <strong>${escapeHtml(m.title)}</strong></span>
        <span class="badge ${act ? 'badge-good' : 'badge-neutral'}">${escapeHtml(m.badge)}</span>
      </div>
      <p class="launch-mode-desc">${escapeHtml(m.desc)}</p>
    </button>`;
  }).join('');

  const soloDepthHtml = selectedMode === 'solo'
    ? `<div class="launch-depth-row" role="group" aria-label="Starting cockpit depth">
        <span class="mp-label">Starting Depth:</span>
        <button type="button" class="pill-btn${selectedDepth !== 'deep' ? ' is-active' : ''}" data-launch-depth="simple" aria-pressed="${selectedDepth !== 'deep'}">Executive (Simple)</button>
        <button type="button" class="pill-btn${selectedDepth === 'deep' ? ' is-active' : ''}" data-launch-depth="deep" aria-pressed="${selectedDepth === 'deep'}">Deep 6-Stage IBP</button>
        <span class="launch-depth-note">Swap freely between Executive &amp; Deep anytime mid-game</span>
      </div>`
    : '';

  const scenarioCardsHtml = scenarios.map((sc) => {
    const act = sc.id === activeSc?.id;
    const savedBadge = sessions?.getBadge?.(sc.id, null) || '';
    const oddsTag = getScenarioTag(sc);
    const diffCls = sc.difficulty === 'Expert' ? 'badge-risk' : sc.difficulty === 'Hard' ? 'badge-warn' : 'badge-neutral';
    return `<article class="launch-scenario-card${act ? ' is-selected' : ''}">
      <button type="button" class="launch-scenario-btn" data-launch-scenario="${escapeHtml(sc.id)}" data-scenario="${escapeHtml(sc.id)}" aria-pressed="${act}">
        <div class="lever-top">
          <strong>${escapeHtml(sc.name)}</strong>
          <span style="display:inline-flex;align-items:center;gap:5px">
            ${savedBadge ? `<span class="pill-progress" title="Saved progress">${escapeHtml(savedBadge)}</span>` : ''}
            <span class="badge ${diffCls}">${escapeHtml(sc.difficulty)}</span>
          </span>
        </div>
        <p class="launch-scenario-desc">${escapeHtml(sc.subtitle)}</p>
      </button>
      <div class="launch-scenario-meta">
        <button type="button" class="badge badge-cobalt term-tap" data-term="shocks_vol" title="Explain shocks and volatility">${escapeHtml(oddsTag)}</button>
        <button type="button" class="mp-label-sub tabular term-tap" data-term="seed_benchmark" title="Explain benchmark seed">Benchmark #${sc.defaultSeed}</button>
      </div>
    </article>`;
  }).join('');

  const scenarioSectionHtml = showScenarioSetup
    ? `<section class="launch-section" aria-label="Scenario and seed setup">
        <div class="lever-top" style="flex-wrap:wrap;gap:6px">
          <h2 class="card-title" style="font-size:0.96rem">2. Scenario &amp; Seed</h2>
          <span style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-sm" data-open-glossary="setup">? What do these terms mean?</button>
            <span class="mp-label-sub">${selectedMode === 'solo' ? 'Applies directly to your 12-month run' : 'Carries straight into the room lobby'}</span>
          </span>
        </div>
        <div class="launch-scenario-grid">${scenarioCardsHtml}</div>
        <div class="launch-seed-bar">
          <label for="launch-seed-input" class="mp-label">Run Seed</label>
          <input id="launch-seed-input" type="number" min="1" max="99999" step="1" inputmode="numeric" value="${escapeHtml(String(selectedSeed))}" class="field-input field-input-seed tabular${seedError ? ' is-invalid' : ''}" aria-describedby="launch-seed-error" aria-invalid="${Boolean(seedError)}" />
          <button type="button" class="btn btn-sm" id="launch-roll-seed">${iconSvg('spark', 14)} Random Run</button>
          <button type="button" class="btn btn-sm" id="launch-bench-seed" title="Reset to canonical benchmark seed #${activeSc?.defaultSeed ?? 2026}">Benchmark</button>
          <span id="launch-seed-error" class="field-error" role="alert"${seedError ? '' : ' hidden'}>${escapeHtml(seedError)}</span>
        </div>
      </section>`
    : `<section class="launch-section card-subtle" aria-label="Sandbox note">
        <p style="font-size:0.84rem;color:var(--ink-secondary);line-height:1.45">Pareto Trade-Off Sandbox explores steady-state economics across 4 shock presets, CO₂e pricing, and capacity frontiers independently of 12-month seeds.</p>
      </section>`;

  rootEl.innerHTML = `<div class="launch-shell">
    <header class="section-header">
      <div class="section-title-group">
        <span class="mp-eyebrow">12-Month Enterprise IBP Simulation</span>
        <h1 class="page-title">Begin Game · Mission Setup</h1>
        <p class="page-lead">Choose a play style, scenario, and deterministic seed — defaults are pre-selected for a 1-tap start.</p>
      </div>
    </header>
    ${resumeBannerHtml}
    ${domainBarHtml}
    <section class="launch-section" aria-label="Play style selector">
      <h2 class="card-title" style="font-size:0.96rem">1. Play Style</h2>
      <div class="launch-mode-grid">${modeCardsHtml}</div>
      ${soloDepthHtml}
    </section>
    ${scenarioSectionHtml}
    <footer class="launch-cta-bar">
      <div class="launch-cta-summary">
        <strong>${escapeHtml(PLAY_MODES.find((m) => m.id === selectedMode)?.title || 'Solo Control Tower')}</strong>
        ${showScenarioSetup ? `<span class="mp-label-sub tabular">${escapeHtml(scName)} · Seed #${escapeHtml(String(selectedSeed))}</span>` : '<span class="mp-label-sub">Steady-state frontier explorer</span>'}
      </div>
      <button type="button" class="btn btn-primary btn-lg" id="launch-start-btn">${escapeHtml(getCtaLabel(selectedMode, scName, selectedDepth))}</button>
    </footer>
  </div>`;

  rootEl.querySelector('#launch-resume-btn')?.addEventListener('click', () => {
    if (resumeSlot) onResume?.(resumeSlot.scenarioId);
  });
  rootEl.querySelectorAll('[data-launch-domain]').forEach((btn) => {
    btn.addEventListener('click', () => onSelectDomain?.(btn.dataset.launchDomain));
  });
  rootEl.querySelector('#launch-pack-btn')?.addEventListener('click', () => onOpenPackModal?.());
  rootEl.querySelectorAll('[data-launch-mode]').forEach((btn) => {
    btn.addEventListener('click', () => onSelectMode?.(btn.dataset.launchMode));
  });
  rootEl.querySelectorAll('[data-launch-depth]').forEach((btn) => {
    btn.addEventListener('click', () => onSelectDepth?.(btn.dataset.launchDepth));
  });
  rootEl.querySelectorAll('[data-launch-scenario]').forEach((btn) => {
    btn.addEventListener('click', () => onSelectScenario?.(btn.dataset.launchScenario));
  });
  rootEl.querySelector('#launch-seed-input')?.addEventListener('input', (e) => {
    onSeedChange?.(e.target.value, { commit: false });
  });
  rootEl.querySelector('#launch-seed-input')?.addEventListener('change', (e) => {
    onSeedChange?.(e.target.value, { commit: true });
  });
  rootEl.querySelector('#launch-roll-seed')?.addEventListener('click', () => onRollSeed?.());
  rootEl.querySelector('#launch-bench-seed')?.addEventListener('click', () => onBenchmarkSeed?.());
  rootEl.querySelector('#launch-start-btn')?.addEventListener('click', () => onStart?.());
}
