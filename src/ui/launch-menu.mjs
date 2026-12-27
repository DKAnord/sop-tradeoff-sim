import { bindChoice, choiceSet, rememberFocus } from './controls.mjs';
import { MONTH_NAMES } from '../engine/ibp-cycle.mjs';
import { ALL_SCENARIOS } from '../engine/shocks.mjs';
import { iconSvg } from './icons.mjs';
import { escapeHtml } from './format.mjs';

const PLAY_MODES = [
  { id: 'case', icon: 'spark', title: 'Guided fashion case', action: 'Start guided case',
    desc: 'A 10–15 minute autumn buying exercise: set a forecast, revise it with the team, and compare both plans on the same market.' },
  { id: 'solo', icon: 'person', title: 'Individual simulation', action: 'Start simulation',
    desc: 'Plan a year on your own and compare your decisions with a computer-generated plan.' },
  { id: 'roleplay', icon: 'users', title: 'Team workshop', action: 'Set up workshop',
    desc: 'Take one of five department roles. Plan independently first, then replay the same scenario with shared plans to see what changes.' },
  { id: 'arena', icon: 'network', title: 'Live competition', action: 'Open live room',
    desc: 'Run the same scenario with other planners and compare your results.' },
  { id: 'sandbox', icon: 'sliders', title: 'Sandbox', action: 'Open sandbox',
    desc: 'Try different policies and see how cost, service and emissions change.' },
];

function choices(key, label, options, current) {
  return `<div class="setup-field"><span>${label}</span>
    ${choiceSet(label, current, options, id => `data-launch-${key}="${id}"`)}
  </div>`;
}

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

export function renderLaunchMenu(rootEl, opts = {}) {
  if (!rootEl) return;
  const {
    scenarios = [],
    sessions = null,
    selectedDomainId = 'consumer_goods',
    activePack = null,
    selectedMode = 'case',
    selectedDepth = 'simple',
    selectedHorizon = 12,
    selectedScenarioId = scenarios[0]?.id || 'balanced_year',
    selectedSeed = 2026,
    seedError = '',
    onSelectDomain,
    onOpenPackModal,
    onSelectMode,
    onSelectDepth,
    onSelectHorizon,
    onSelectScenario,
    onSeedChange,
    onRollSeed,
    onBenchmarkSeed,
    onResume,
    onStart,
  } = opts;

  const activeSc = scenarios.find((s) => s.id === selectedScenarioId) || scenarios[0];
  const resumeSlot = findResumeCandidate(ALL_SCENARIOS, sessions);
  const resumeSc = resumeSlot ? ALL_SCENARIOS.find((s) => s.id === resumeSlot.scenarioId) : null;
  const resumeIdx = resumeSlot?.game?.monthIndex ?? 0;
  const resumeMonthLbl = resumeSlot?.game?.monthNames?.[resumeIdx] || MONTH_NAMES[resumeIdx] || 'Jan';
  const resumeDone = Boolean(resumeSlot?.game?.finished);
  const resumeHorizon = resumeSlot?.game?.horizonMonths === 6 ? 6 : 12;
  const resumeStatus = resumeDone
    ? 'Done'
    : `Month ${resumeIdx + 1}/${resumeHorizon} (${resumeMonthLbl})`;
  const mode = PLAY_MODES.find(m => m.id === selectedMode) || PLAY_MODES[0];
  const advanced = rootEl.querySelector('#launch-settings')?.open || seedError;
  const focus = rememberFocus(rootEl);
  const menu = PLAY_MODES.map(m => `
    <button type="button" class="exercise" data-launch-mode="${m.id}" aria-pressed="${m === mode}">
      ${iconSvg(m.icon, 24)}
      <span><strong>${m.title}</strong><span>${m.desc}</span></span>
    </button>`).join('');
  const shocks = Object.keys(activeSc?.shocksByMonth || {}).length;
  const options = scenarios.map(sc => {
    const saved = sessions?.getBadge?.(sc.id, null);
    return `<option value="${escapeHtml(sc.id)}"${sc === activeSc ? ' selected' : ''}>${escapeHtml(sc.name)} · ${escapeHtml(sc.difficulty)}${saved ? ' · ' + escapeHtml(saved) : ''}</option>`;
  }).join('');
  const setup = mode.id === 'case'
    ? `<p>A fashion business is buying its autumn collection. Sales wants stock for the wholesale peak, Logistics faces an automated warehouse cap, and Finance watches cash and slow stock.</p>
      <p><strong>1. Sales forecast</strong> — weigh Sales against the statistical model.<br>
        <strong>2. Team review</strong> — adjust forecast weight, manual warehouse routing, and clearance.<br>
        <strong>3. Results</strong> — compare original and revised plans on identical full-year markets.</p>
      <p>No setup required. Share a link ending in <code>?case</code> to open this exercise directly.</p>`
    : mode.id === 'sandbox'
      ? `<p>The sandbox uses a separate consumer goods model. Compare operating policies under steady demand or choose one of four disruption presets.</p>`
      : `${choices('domain', 'Industry', [['consumer_goods', 'Consumer goods'], ['fashion_house', 'Fashion house']], selectedDomainId)}
      <div class="setup-field">
        <label for="launch-scenario">Scenario</label>
        <select id="launch-scenario" class="field-select">${options}</select>
        <p>${escapeHtml(activeSc?.subtitle || '')}</p>
      </div>
      ${choices('horizon', 'Horizon', [['6', '6-month sprint'], ['12', '12-month year']], String(Number(selectedHorizon) === 6 ? 6 : 12))}
      ${mode.id === 'solo' ? choices('depth', 'Starting view', [['simple', 'Executive'], ['deep', 'Detailed']], selectedDepth) : '<p>You can adjust room settings and invite participants in the lobby.</p>'}
      <details id="launch-settings"${advanced ? ' open' : ''}>
        <summary>Advanced settings</summary>
        <p>${selectedDomainId === 'fashion_house' ? 'August–July · 100,000 SKUs' : 'January–December · 1,200 SKUs'} ·
          <button class="text-btn" data-term="shocks_vol">${shocks} benchmark disruptions · ${activeSc?.baseVolatility}% volatility</button>
        </p>
        <p>Use the same <button class="text-btn" data-term="seed_benchmark">seed</button> to repeat a scenario.</p>
        <div class="seed-options">
          <label for="launch-seed-input">Seed</label>
          <input id="launch-seed-input" type="number" min="1" max="99999" step="1" inputmode="numeric" value="${escapeHtml(String(selectedSeed))}" class="field-input" aria-describedby="launch-seed-error" aria-invalid="${Boolean(seedError)}" />
          <button type="button" class="btn btn-sm" id="launch-roll-seed">Random</button>
          <button type="button" class="btn btn-sm" id="launch-bench-seed">Benchmark ${activeSc?.defaultSeed}</button>
        </div>
        <span id="launch-seed-error" class="field-error" role="alert"${seedError ? '' : ' hidden'}>${escapeHtml(seedError)}</span>
        <button type="button" class="text-btn" id="launch-pack-btn">Workshop labels${activePack ? ' · ' + escapeHtml(activePack.packName || activePack.orgName || 'Custom') : ''}</button>
      </details>`;

  rootEl.innerHTML = `<div class="launch-shell">
    <header class="launch-heading">
      <div><h1 class="page-title">Planning exercises</h1>
      <p class="page-lead">Explore how decisions across the supply chain affect profit, inventory and service.</p></div>
      <img src="./styles/harbour.svg" width="510" height="153" alt="" />
    </header>
    ${resumeSlot ? `<div class="resume-row">
      <span>${escapeHtml(resumeSc?.name || resumeSlot.scenarioId)} · ${escapeHtml(resumeStatus)} · Seed ${resumeSlot.seed}</span>
      <button type="button" class="btn btn-sm" id="launch-resume-btn">${resumeDone ? 'View results' : 'Resume simulation'} ${iconSvg('arrowRight')}</button>
    </div>` : ''}
    <div class="setup-grid">
      <section aria-label="Exercise">
        <h2 class="eyebrow">Choose an exercise</h2>
        ${menu}
      </section>
      <section class="setup-panel" aria-label="${mode.id === 'case' ? 'Opening exercise' : mode.id === 'sandbox' ? 'Sandbox model' : 'Simulation settings'}">
        <h2 class="eyebrow">${mode.id === 'case' ? 'Opening exercise' : mode.id === 'sandbox' ? 'Sandbox model' : 'Simulation settings'}</h2>
        ${setup}
        ${mode.id === 'solo' && sessions?.hasProgress?.(activeSc?.id) ? '<p>Starting again will replace your saved run for this scenario.</p>' : ''}
        <button type="button" class="btn btn-primary btn-lg" id="launch-start-btn">${mode.action} ${iconSvg('arrowRight', 19)}</button>
      </section>
    </div>
  </div>`;

  focus?.restore();
  rootEl.querySelector('#launch-resume-btn')?.addEventListener('click', () => {
    if (resumeSlot) onResume?.(resumeSlot.scenarioId);
  });
  bindChoice(rootEl, 'data-launch-domain', onSelectDomain);
  rootEl.querySelector('#launch-pack-btn')?.addEventListener('click', () => onOpenPackModal?.());
  bindChoice(rootEl, 'data-launch-mode', onSelectMode);
  bindChoice(rootEl, 'data-launch-depth', onSelectDepth);
  bindChoice(rootEl, 'data-launch-horizon', (v) => onSelectHorizon?.(Number(v) === 6 ? 6 : 12));
  rootEl.querySelector('#launch-scenario')?.addEventListener('change', e => onSelectScenario?.(e.target.value));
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
