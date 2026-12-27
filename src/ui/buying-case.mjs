import { CASES, prepareCase } from '../engine/buying-case.mjs';
import { choiceSet, percentChoices, rememberFocus } from './controls.mjs';
import { escapeHtml, formatEur, formatPct, formatSignedExactEur, formatUnits, fullMonth } from './format.mjs';
import { iconSvg } from './icons.mjs';
import { profitBridge } from './profit-bridge.mjs';

const steps = ['Sales forecast', 'Team review', 'Results'];
const advance = label => `<button type="button" class="btn btn-primary case-next" data-case="next">${label} ${iconSvg('arrowRight', 20)}</button>`;
const euros = ['profit', 'capital', 'handling', 'plan', 'fcf', 'wcDelta', 'cash'];
const number = (key, value) => euros.includes(key) ? formatEur(value)
  : key === 'hub' || key === 'service' ? formatPct(value, key === 'hub' ? 1 : 2) : formatUnits(value);

const HIGHER_BETTER = new Set(['profit', 'plan', 'service', 'fcf', 'cash', 'capacity', 'sellable']);
const LOWER_BETTER = new Set(['unfilled', 'capital', 'handling', 'hub']);

function comparison(before, after, rows, header) {
  function row(key, label) {
    let cls = '';
    if (after[key] !== before[key]) {
      const isBetter = (HIGHER_BETTER.has(key) && after[key] > before[key])
        || (LOWER_BETTER.has(key) && after[key] < before[key]);
      const isWorse = (HIGHER_BETTER.has(key) && after[key] < before[key])
        || (LOWER_BETTER.has(key) && after[key] > before[key]);
      cls = isBetter ? 'changed is-better' : isWorse ? 'changed is-worse' : 'changed';
    }
    return `<tr><th scope="row">${label}</th><td>${number(key, before[key])}</td>
      <td class="${cls}">${number(key, after[key])}</td></tr>`;
  }
  return `<table class="comparison-table">
    <thead><tr><th>${header}</th><th>Original</th><th>Revised</th></tr></thead>
    <tbody>${Object.entries(rows).map(([key, label]) => row(key, label)).join('')}</tbody>
    <tfoot>${row('profit', 'Profit before tax')}</tfoot></table>`;
}

function forecastRange(plan, weight) {
  return `<div class="case-range">
    <label for="case-weight">Weight on the sales estimate <output id="case-share" for="case-weight">${weight}%</output></label>
    <input type="range" id="case-weight" min="0" max="100" step="5" value="${weight}" style="--weight:${weight}%" />
    <div class="case-ends">
      <button type="button" data-choice="salesWeightPct" data-value="0">Model <b>${formatUnits(plan.model)}</b></button>
      <button type="button" data-choice="salesWeightPct" data-value="100">Sales <b>${formatUnits(plan.sales)}</b></button>
    </div>
  </div>`;
}

function proposal(plan, draft) {
  return `<div class="case-start">
    <section>
      <p class="eyebrow">Fashion house &nbsp; / &nbsp; August</p>
      <h1>How much will <br>we sell this month?</h1>
      <p class="case-lead">Sales expects a strong start to the autumn collection. The forecast model is more cautious. Choose a number for the buying team to plan against.</p>
      ${forecastRange(plan, draft.salesWeightPct)}
      <div class="case-number"><span>Your forecast</span>
        <span><output id="case-forecast" for="case-weight">${formatUnits(plan.forecast)}</output> units</span>
      </div>
      ${advance('Take this forecast to the team')}
    </section>
    <figure class="collection">
      <figcaption>Autumn / Winter <span>01</span></figcaption>
      <img src="./styles/collection.svg" width="540" height="536" alt="Technical sketch of a double-breasted coat from the autumn collection" />
      <div class="swatches" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    </figure>
  </div>`;
}

function options(key, title, current, values) {
  return `<div class="case-choice"><h3>${title}</h3>
    ${percentChoices(title, current, values, v => `data-choice="${key}" data-value="${v}"`)}
  </div>`;
}

function projection(first, plan) {
  const change = plan.profit - first.profit;
  const impact = plan.ordered - first.ordered;
  return `${comparison(first, plan, {
    forecast: 'Forecast units', ordered: 'Units to order', hub: 'Automated hub load',
    handling: 'Overflow handling', capital: 'Working capital', fcf: 'Free cash flow',
  }, 'August projection')}
  <p class="case-annotation">${impact ? `Buying would order <strong>${formatUnits(Math.abs(impact))} ${impact > 0 ? 'more' : 'fewer'} units</strong>.` : 'The order quantity is unchanged.'}
    ${change ? `Projected profit changes by <strong>${formatSignedExactEur(change)}</strong>.` : 'Projected profit is unchanged.'}
    Each plan assumes its own forecast comes true.</p>`;
}

function colleagueFacts(first, season) {
  return `<div class="case-facts" role="region" aria-label="What each department sees">
    <div class="card"><strong>Sales &amp; Buying</strong><p>Forecasts ${formatUnits(first.forecast)} units (Model ${formatUnits(first.model)} vs Sales ${formatUnits(first.sales)}).</p></div>
    <div class="card"><strong>Logistics</strong><p>Automated hub sits at ${formatPct(first.hub, 1)}; proactive manual routing costs €1.65/u extra vs €2.75/u reactive overflow.</p></div>
    <div class="card"><strong>Finance &amp; Merch</strong><p>Holds ${formatUnits(season.slowStock)} slow units. Working capital is ${formatEur(first.capital)} · August FCF ${formatEur(first.fcf)}.</p></div>
  </div>`;
}

function teamReview(first, plan, draft, season, note) {
  return `<header class="case-caption">
    <h1>Can we deliver the plan?</h1>
    <p class="case-lead">Sales wants stock for the wholesale peak. The original plan puts the automated hub at ${formatPct(first.hub)} of capacity. What should the team change?</p>
    ${colleagueFacts(first, season)}
  </header>
  <div class="case-columns">
    <section class="case-controls">
      <p class="eyebrow">Sales &amp; buying</p>
      ${forecastRange(plan, draft.salesWeightPct)}
      <div class="case-field">
        <p class="eyebrow">Logistics</p>
        ${options('proactiveOffloadPct', 'Route wholesale to the manual site', draft.proactiveOffloadPct, [0, 15, 30, 40])}
        <p id="case-warehouse">${warehouseNote(plan)}</p>
      </div>
      <div class="case-field">
        <p class="eyebrow">Merchandising &amp; finance</p>
        ${options('skuClearancePct', 'Clear slow stock now', draft.skuClearancePct, [0, 15, 30, 50])}
        <p>${plan.cleared
          ? `Sell ${formatUnits(plan.cleared)} units below cost to free up space and cash.`
          : `Keep all ${formatUnits(season.slowStock)} slow-moving units and pay for storage.`}</p>
      </div>
      <details class="fold" id="case-record">
        <summary>Record the decision</summary>
        <label for="case-note">Who owns the decision and what would make you revisit it?</label>
        <textarea id="case-note" rows="3" maxlength="400" placeholder="For example, Buying will review confirmed orders on Friday.">${escapeHtml(note)}</textarea>
        <small>Kept in this tab until you restart or refresh.</small>
      </details>
    </section>
    <aside class="case-projection">
      <div id="case-metrics" aria-live="polite">${projection(first, plan)}</div>
      <div class="case-preset">
        <button type="button" class="text-btn" data-case="example">Compare with a lower-risk mix</button>
        <button type="button" class="text-btn" data-case="reset">Reset</button>
      </div>
      ${advance('Reveal both outcomes')}
    </aside>
  </div>`;
}

function warehouseNote(plan) {
  return `${formatUnits(plan.diverted)} units routed in advance. ${formatUnits(plan.overflow)} still need costlier last-minute handling.`;
}

function timeline(first, revised, period) {
  const changes = first.months.map((m, i) => revised.months[i].profit - m.profit);
  const max = Math.max(1, ...changes.map(Math.abs));
  const buttons = changes.map((value, i) => {
    const month = first.months[i].month;
    const label = `${fullMonth(month)} ${formatSignedExactEur(value)}`;
    return `<button type="button" data-period="${i}" aria-pressed="${period === i}" aria-label="${label}" title="${label}">
      <span class="case-bar"><i class="${value < 0 ? 'down' : ''}" style="height:${Math.abs(value) / max * 48}%"></i></span>
      <span>${month}</span></button>`;
  }).join('');
  return `<div class="case-chart" role="group" aria-label="Monthly profit differences">
    <div class="case-chart-label"><strong>Monthly profit difference</strong>
      <button class="btn btn-sm" type="button" data-period="year" aria-pressed="${period === 'year'}">Full year</button></div>
    <div class="case-bars">${buttons}</div>
    <p>Select any month to see the figures. Bars above zero favour the revision.</p>
  </div>`;
}

function availability(a, b) {
  const gap = b.unfilled - a.unfilled;
  if (!gap) return a.unfilled ? `Both plans left ${formatUnits(a.unfilled)} units unfilled.` : 'Both plans met demand in full.';
  return `The revision left ${formatUnits(Math.abs(gap))} ${gap > 0 ? 'more' : 'fewer'} units unfilled.`;
}

function discussion(original, revised, period, otherId) {
  const changes = original.months.map((m, i) => revised.months[i].profit - m.profit);
  const peak = changes.reduce((best, value, i) => i > 0 && Math.abs(value) > Math.abs(changes[best]) ? i : best, 1);
  if (!changes.some(Boolean)) return `<h2>No difference in profit</h2>
    <p>Go back and try a different forecast or routing decision. What would your team expect to change first?</p>
    <button class="btn" type="button" data-case="back">Revise plan</button>`;
  if (period === peak && changes[peak]) {
    const m = revised.months[peak];
    const change = m.opening - original.months[peak].opening;
    const constraint = m.capacity < m.sellable
      ? 'The warehouse had stock left, but the network could not ship it all. In this model, opening stock that can be sold adds to shipping capacity.'
      : 'The team could have shipped more if it had enough stock available for sale.';
    return `<h2>What carried over?</h2>
      <p>${change ? `The revision started ${fullMonth(m.month)} with ${formatUnits(Math.abs(change))} ${change > 0 ? 'more' : 'fewer'} units in stock.` : 'Opening stock was the same.'}
      ${m.unfilled ? constraint : 'The revised plan served all demand.'}</p>
      <p>Would you make the same decision knowing the cost over the full year?</p>
      <button class="btn" type="button" data-jump="year">Review the year ${iconSvg('arrowRight')}</button>`;
  }
  if (changes[peak] && !period) {
    const a = original.months[peak], b = revised.months[peak];
    const label = fullMonth(a.month);
    return `<h2>What changed in ${label}?</h2>
      <p>The biggest difference after August came in ${label}. Profit was ${formatEur(Math.abs(changes[peak]))} ${changes[peak] > 0 ? 'higher' : 'lower'} with the revision. ${availability(a, b)}</p>
      <p>When could the team have adjusted the order?</p>
      <button class="btn" type="button" data-jump="${peak}">Inspect ${label} ${iconSvg('arrowRight')}</button>`;
  }
  return `<h2>What would change your mind?</h2>
    <p>Which early signal would tell Buying to change the order? Test the same choices in a different market.</p>
    <button class="btn" type="button" data-season="${otherId}">Try ${CASES[otherId].toLowerCase()} ${iconSvg('arrowRight')}</button>`;
}

function individualChanges(isolated) {
  if (!isolated.length) return '';
  const labels = { salesWeightPct: 'Sales weight', proactiveOffloadPct: 'Manual routing', skuClearancePct: 'Clearance' };
  return `<section class="case-isolated">
    <h2 class="card-title">What if we changed just one decision?</h2>
    <p>Each row replays one change against the original plan. Effects can overlap.</p>
    <table class="comparison-table">
      <thead><tr><th>Change in profit</th><th>August</th><th>Full year</th></tr></thead>
      <tbody>${isolated.map(({ key, value, august, year }) => `<tr><th scope="row">${labels[key]} to ${value}%</th>
        <td>${formatSignedExactEur(august)}</td><td>${formatSignedExactEur(year)}</td></tr>`).join('')}</tbody>
    </table>
  </section>`;
}

function results({ before, after, isolated }, period, season, first, draft, note) {
  const year = period === 'year';
  const [a, b] = [before, after].map(branch => year ? branch.year : branch.months[period]);
  const delta = b.profit - a.profit;
  const month = year ? 'August – July' : fullMonth(a.month);
  const otherId = Object.keys(CASES).find(id => id !== season.scenarioId);
  const choices = p => `${p.salesWeightPct}% sales · ${p.proactiveOffloadPct}% manual · ${p.skuClearancePct}% clearance`;
  return `<div class="case-caption">
    <div class="case-result-top">
      <div><p class="eyebrow">${month} &nbsp; / &nbsp; Change in profit before tax</p><h1>${formatSignedExactEur(delta)}</h1></div>
      ${choiceSet('Market scenario', season.scenarioId, Object.entries(CASES), id => `data-season="${id}"`)}
    </div>
    <p class="case-lead" aria-live="polite">Customers wanted ${formatUnits(a.demand)} units. ${availability(a, b)}${a.event ? ` The business faced “${escapeHtml(a.event)}”.` : ''}</p>
  </div>
  <div class="case-columns case-results">
    <section>
      ${timeline(before, after, period)}
      ${comparison(a, b, {
        ...(period === 0 ? { forecast: 'August forecast', ordered: 'Units ordered', plan: 'Projected profit' } : {}),
        ...(!year && (a.unfilled || b.unfilled)
          ? { opening: 'Opening stock', sellable: 'Sellable units', capacity: 'Shipping capacity' } : {}),
        demand: 'Demand (units)', unfilled: 'Unfilled units', service: 'Service level',
        closing: 'Closing stock', capital: year ? 'Peak working capital' : 'Working capital',
        fcf: 'Free cash flow', cash: 'Ending cash',
      }, month)}
    </section>
    <section>
      ${profitBridge(a.ledger, b.ledger, 'Revised less original')}
      ${year ? individualChanges(isolated) : ''}
      <div class="case-discussion">
        ${discussion(before, after, period, otherId)}
      </div>
    </section>
  </div>
  <div class="case-method">
    <div><strong>Original</strong> · ${choices(first)}<br><strong>Revised</strong> · ${choices(draft)}</div>
    <p>Within each scenario, both plans start with identical stock and face the same customer demand. After August, both use the same monthly decisions. Stock and cash carry forward separately. ${CASES[season.scenarioId]} · Seed ${season.seed}.</p>
    ${note ? `<p class="case-memo">${escapeHtml(note)}</p>` : ''}
  </div>
  <div class="case-actions">
    <button class="btn btn-primary" type="button" data-case="launch-solo">Continue in Individual simulation ${iconSvg('arrowRight', 16)}</button>
    <button class="btn" type="button" data-case="launch-workshop">Run as Team workshop ${iconSvg('arrowRight', 16)}</button>
    <button class="btn" type="button" data-case="print">Print decision record</button>
    <button class="btn" type="button" data-case="restart">Start again</button>
  </div>`;
}

export function createBuyingCase(root, { onMenu, getResume, onLaunchSolo, onLaunchWorkshop }) {
  const opening = prepareCase();
  const initial = () => ({ salesWeightPct: 75, proactiveOffloadPct: 0, skuClearancePct: 0 });
  let stage = 0, first = initial(), draft = { ...first }, note = '';
  let period = 0, season = opening, branches;

  function render({ navigate = false } = {}) {
    const focus = navigate ? null : rememberFocus(root);
    const open = root.querySelector('#case-record')?.open;
    const plan = stage < 2 ? opening.project(draft) : null;
    const body = stage === 0 ? proposal(plan, draft)
      : stage === 1 ? teamReview(opening.project(first), plan, draft, opening, note)
      : results(branches, period, season, first, draft, note);
    root.innerHTML = `<article class="buying-case">
      <div class="case-nav">
        <ol>${steps.map((text, i) => `<li ${i === stage ? 'aria-current="step"' : ''}><span>0${i + 1}</span> ${text}</li>`).join('')}</ol>
        <div class="case-actions">
          ${stage ? `<button class="text-btn" data-case="back">← ${stage === 1 ? 'Forecast' : 'Revise plan'}</button>` : ''}
          ${!stage && getResume() ? '<button class="text-btn" id="launch-resume-btn" data-case="resume">Resume simulation</button>' : ''}
          <button type="button" class="btn btn-sm" data-case="menu">← Game menu</button>
        </div>
      </div>
      ${body}
    </article>`;
    if (open && stage === 1) root.querySelector('#case-record').open = true;
    const article = root.querySelector('.buying-case');
    article.addEventListener('click', handleClick);
    article.addEventListener('input', handleInput);
    if (navigate) {
      window.scrollTo(0, 0);
      const heading = article.querySelector('h1');
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    } else focus?.restore();
  }

  function handleInput({ target }) {
    if (target.id === 'case-note') note = target.value;
    if (target.id !== 'case-weight') return;
    draft.salesWeightPct = Number(target.value);
    const weight = `${target.value}%`;
    target.style.setProperty('--weight', weight);
    target.setAttribute('aria-valuetext', `${weight} sales`);
    root.querySelector('#case-share').value = weight;
    const plan = opening.project(draft);
    if (!stage) root.querySelector('#case-forecast').value = formatUnits(plan.forecast);
    else {
      root.querySelector('#case-warehouse').textContent = warehouseNote(plan);
      root.querySelector('#case-metrics').innerHTML = projection(opening.project(first), plan);
    }
  }

  function handleClick(e) {
    const button = e.target.closest('button');
    if (!button) return;
    const { case: action, choice, value, period: selected, season: scenario } = button.dataset;
    if (action === 'menu') return onMenu();
    if (action === 'resume') return getResume()?.();
    if (action === 'launch-solo') return onLaunchSolo?.({ scenarioId: season.scenarioId, seed: season.seed });
    if (action === 'launch-workshop') return onLaunchWorkshop?.({ scenarioId: season.scenarioId, seed: season.seed });
    if (action === 'print') return window.print();
    if (choice) draft[choice] = Number(value);
    const target = button.dataset.jump || selected;
    if (target) period = target === 'year' ? target : Number(target);
    if (action === 'next') {
      if (stage === 0) first = { ...draft };
      else period = 0;
      stage++;
    }
    if (stage === 2 && (action === 'next' || scenario)) {
      season = scenario ? prepareCase(scenario, { seed: opening.seed }) : season;
      branches = season.compare(first, draft);
    }
    if (action === 'back') {
      stage--;
      if (!stage) draft = { ...first };
    }
    if (action === 'example') draft = { ...initial(), salesWeightPct: 40, proactiveOffloadPct: 15 };
    if (action === 'reset') draft = { ...first };
    if (action === 'restart') {
      stage = 0;
      season = opening;
      draft = initial();
      note = '';
    }
    render({ navigate: Boolean(button.dataset.jump) || ['next', 'back', 'restart'].includes(action) });
    if ((selected || scenario) && root.querySelector('h1').getBoundingClientRect().top < 0) window.scrollTo(0, 0);
  }
  return render;
}
