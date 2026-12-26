/**
 * ChainCraft — Plain-English Glossary & Decision Realism Timing Data
 * Zero-dependency reference powering the searchable `? Terms` drawer,
 * mobile-first `[data-term]` popovers, and inline Hint Mode definitions.
 */

const frz = Object.freeze;

export const GLOSSARY_CATEGORIES = frz([
  frz({ id: 'all', label: 'All Terms' }),
  frz({ id: 'setup', label: 'Setup & Modes' }),
  frz({ id: 'calendar', label: 'Calendar & Risk' }),
  frz({ id: 'horizon', label: 'Stock & Horizon' }),
  frz({ id: 'forecast', label: 'Forecast & Sales' }),
  frz({ id: 'supply', label: 'Supply & Hubs' }),
  frz({ id: 'portfolio', label: 'SKU & Portfolio' }),
  frz({ id: 'timing', label: 'Timing & Realism' }),
]);

const mk = (id, category, shortTitle, title, plainEnglish, ruleOfThumb, timing, domain = 'all') =>
  frz({ id, category, shortTitle, title, plainEnglish, ruleOfThumb, timing, domain });

export const GLOSSARY_TERMS = frz([
  // Setup & Modes
  mk('ibp', 'setup', 'IBP', 'Integrated Business Planning (IBP)',
    'Running sales forecasts, SKU assortment, factories, warehouses, and finance as one connected monthly plan instead of separate departments pulling in opposite directions.',
    'Optimize total company profit (EBT), fill rate, cash, and carbon together — not one department KPI alone.',
    'Monthly cycle (12 turns/year)'),
  mk('fy_seasons', 'setup', 'FY · AW / SS', 'Fiscal Year & Seasons (Aug–Jul · AW / SS)',
    'Fashion runs its fiscal year from August through July. AW is Autumn/Winter (Aug–Jan) and SS is Spring/Summer (Feb–Jul), each ending with a seasonal clearance gate.',
    'Watch AW wave speed in Sep–Nov and non-mover warehouse space during SS (Feb–Jul).',
    'AW: Aug–Jan · SS: Feb–Jul', 'fashion_house'),
  mk('shocks_vol', 'setup', 'Shocks & Vol', 'Shocks & Volatility (e.g. 2 shocks · 20% vol)',
    'Shocks are major surprise events during the year (port delays, weather shifts, wholesale surges, carbon hikes). Volatility (vol) is how bumpy monthly demand is around the forecast.',
    'Higher volatility means carrying a bit more buffer stock or keeping ocean pre-builds steady.',
    'Shocks roll per scenario seed'),
  mk('seed_benchmark', 'setup', 'Seed / Benchmark', 'Run Seed vs. Benchmark Seed',
    'A seed controls every random roll in the 12-month run (demand bumps, weather, shock timing). The Benchmark seed gives a repeatable standard year; Random Run gives a fresh surprise year.',
    'Replay the same seed to test whether a strategy change genuinely beat your previous plan.',
    'Fixed at game start'),
  mk('shadow_bot', 'setup', 'Shadow OR Bot', 'Shadow OR Bot (Benchmark Competitor)',
    'An Operations Research math benchmark playing the exact same 12-month year and shocks alongside you. It trims tail SKUs calmly, de-biases forecasts, and allocates shortages by margin.',
    'Use the live scoreboard delta ("vs OR") to spot structural leaks like excess air freight or unchecked Sales hype.',
    'Evaluated every month'),
  mk('scope3_illusion', 'setup', 'Scope 3 & Illusion', 'Scope 3 Carbon Cap & High-Margin Illusion',
    'Scope 3 covers shipping emissions (air emits ~16.5× ocean in Fashion, ~20.5× in CG under GLEC v3.1 WTW). High-Margin Illusion happens when shiny 62% face gross margin collapses after freight, carbon, overflow, and markdowns.',
    'Stay under the 36t Fashion (82t CG) CO₂e/mo corridor and judge decisions by all-in Net EBT, not headline gross margin.',
    'Carbon priced monthly (EU ETS)', 'fashion_house'),

  // Calendar & Risk Radar
  mk('risk_radar', 'calendar', 'Risk Radar', 'Odds: X% Risk (Monthly Disruption Radar)',
    'Estimated probability that a surprise disruption shock hits the current month based on the scenario risk profile. Low (<20%) means calm baseline; high warns to keep buffer ready.',
    'Treat high-risk months like storm warnings — avoid running inventory dangerously lean entering them.',
    'Updates each month'),
  mk('clearance_gate', 'calendar', 'Gold Gate Border', 'Seasonal Clearance Gate (Solid Gold Border)',
    'Solid gold month borders mark mandatory stock-cap checkpoints (Nov–Dec holiday close at 22,000 u in Consumer Goods; Jan & Jul season step-outs at 140,000 u in Fashion, where excess seasonal stock above 92k also ages into carryover non-movers).',
    'Shape demand or clear slow stock 1–2 months before the gate rather than eating forced liquidation (0.72× COGS in Fashion) or carryover storage bloat.',
    'Hard checkpoint at gate close'),
  mk('high_risk_month', 'calendar', 'Dashed Gold Border', 'High-Risk Upcoming Month (Dashed Gold Border)',
    'Dashed gold borders flag upcoming months with elevated disruption probability on your Risk Radar (e.g., peak-season congestion, weather shifts, or surge waves).',
    'Pre-build ocean stock 1–2 months ahead of dashed gold months since ocean freight takes 36+ days to arrive.',
    'Look-ahead warning (M+1..M+6)'),

  // Stock & Horizon
  mk('wos', 'horizon', 'WOS Cover', 'Stock Cover — Weeks of Supply (Avail vs. End)',
    'How many weeks of sales your inventory covers. Avail WOS includes sellable stock arriving this month to serve today; End Cover projects what remains entering next month.',
    'Keep End Cover inside 2.2–4.8w in Consumer Goods, or ~8–10w best-in-class (12–14w across a multi-brand portfolio) in Fashion — clearing timely before season exit so cover does not explode to 18w+.',
    'Rolling monthly snapshot'),
  mk('rolling_horizon', 'horizon', 'M+1..M+2 · Ocean', 'Rolling Horizon (M+1..M+2) & Ocean Lead Time',
    'M+1 is next month and M+2 is two months out. Because ocean containers take ~36 days (longer during disruptions), orders placed today land in M+1 or M+2 — not instantly.',
    'Ramp ocean orders ahead of peak demand (+30%..+41%) instead of waiting until shelves run dry and paying for air freight.',
    '36d+ ocean lead time'),
  mk('supply_timefence', 'horizon', 'Time-Fence & Shadow €', 'Time-Fence, Tier-2 Material & Shadow Price (€/u)',
    'Time-Fence defines what is locked: M+0 Frozen (90% PO locked), M+1 Slushy (overtime/3PL/rebalance), M+2+ Liquid (ocean POs). Tier-2 % shows raw material load; Shadow Price (€/u) uses analytical piecewise-linear dual shadow-price curves across 5 coupled bottlenecks (not a solved multi-constraint simplex LP) to estimate marginal cost past 90% load.',
    'When a bottleneck crosses 90–100% with a high shadow price, relieve it via SKU pruning, NPI phasing, or pre-building.',
    'M+0 locked · M+1 flex · M+2+ open'),
  mk('late_churn', 'horizon', 'Late-Churn Tax', 'Late-Churn Tax (Schedule Whipsaw Penalty)',
    'A penalty charged when your monthly forecast/order swings sharply away from prior Lag-1 and Lag-2 commitments inside frozen supplier horizons.',
    'Keep month-to-month consensus changes smooth and avoid erratic over-reactions to noisy single-month data.',
    'Charged inside M+0..M+1 window'),

  // Forecast & Sales
  mk('commercial_fva', 'forecast', 'Stat / Ask / FVA', 'Stat Baseline, Sales Ask & FVA',
    'Stat is the neutral mathematical forecast. Sales Ask is what commercial directors want to build (some bring real signal; others chronically over-forecast). FVA (Forecast Value Added) measures whether human edits actually improved accuracy.',
    'Keep Auto-Debias ON so helpful D2C signals stay while chronic +12–14% hype gets trimmed.',
    'Measured after actuals reveal'),
  mk('demand_consensus', 'forecast', 'Sales Wt & Debias', 'Demand Consensus, Auto-Debias & Trust',
    'The Sales Weight slider blends mathematical Stat (0%) with commercial Sales Ask (100%). Auto-Debias automatically strips documented historical bias. Commercial Trust tracks cross-functional alignment (0–100).',
    'Usually 35–45% Sales weight with Auto-Debias ON hits the accuracy sweet spot without angering commercial teams.',
    'M+0 instant call (churn applies)'),
  mk('wape_score', 'forecast', 'WAPE / Score%', 'WAPE & Value-Weighted Score%',
    'WAPE measures total forecast error as a % of actual volume (lower is better). Score% = MAE% + |Bias%| penalizes both inaccuracy and systematic over/under-forecasting — weighed in Euros so high-margin SKUs count more.',
    'Check unit-vs-Euro error flips in Stage 2: a small miss on expensive Hero items can cost more than a bigger miss on Core basics.',
    'Tracked on closed vintages'),

  // Supply & Hubs
  mk('season_weather', 'supply', 'AW · Weather', 'Season Tag & Weather Regime',
    'Shows the active fashion season (AW or SS) and the weather shift rolled for this run (e.g., Warm Autumn Delay or Late Cold Spring Shift). Weather shifts move demand between adjacent months.',
    'During delayed seasons, avoid panic discounts in month 1 of the shift if demand rebounds next month — watch WOS cover.',
    'Rolled per seed (Aug–Jul)', 'fashion_house'),
  mk('auto_hub', 'supply', 'Auto Hub %', 'Automated Hub Wave Speed (€0.55/u vs. 6.0×)',
    'Fast automated sorting handles picks cheaply at €0.55/unit. When peak AW wholesale waves push utilization past 100%, excess boxes spill reactively into manual double-handling at €3.30/unit (6.0× cost!).',
    'Whenever Auto util nears or exceeds 100%, trigger Proactive Offload (15–30%) to keep cost at 4.0× instead of 6.0×.',
    'Binds in AW peak waves', 'fashion_house'),
  mk('manual_hub', 'supply', 'Manual % (nm)', 'Manual Overflow Site & Non-Movers (nm)',
    'Your secondary manual warehouse holds pre-staged wholesale drops and slow/unsold non-mover stock (nm). Non-movers pay €0.34/u/mo rent vs. €0.10/u/mo in the Automated Hub (+€0.24/u/mo delta), plus overflow surcharges above 28k units.',
    'Clear non-movers proactively before SS months or Jan/Jul gates so they do not clog racking and bleed rent.',
    'Binds in SS storage months', 'fashion_house'),
  mk('proactive_offload', 'supply', 'Offload %', 'Proactive Wholesale Pre-Offload (4.0× + Ramp Fee)',
    'Stages wholesale pre-order drops straight to the Manual site before they jam the Automated Hub (€2.20/u = 4.0× instead of €3.30/u = 6.0× reactive). Jumping more than +15 pp in one month adds a short-notice labor ramp surcharge (€0.55/u).',
    'Step offload up smoothly ahead of AW peaks (e.g. 15% → 30%) and drop back toward 0% during calm SS months.',
    'M+0 tactical (+ramp fee >15pp)', 'fashion_house'),
  mk('sku_clearance', 'supply', 'Clear %', 'Proactive Non-Mover Clearance (Volume-Scaled)',
    'Clears slow non-mover inventory early through outlet channels. Discount depth scales with monthly volume: 1–15% costs 0.34× COGS (-60% off list), 30% costs 0.44× (-70%), and 50% panic dumps cost 0.62× (-85%). Forced Jan/Jul gate liquidation costs 0.72×.',
    'Pace 15% outlet clearance across 2–3 months rather than waiting for a single 50% fire sale or 0.72× forced gate write-off.',
    'Executes monthly; depth scales', 'fashion_house'),
  mk('margin_illusion', 'supply', 'GM → Net', 'Face Gross Margin vs. All-In Enterprise Net',
    'Compares headline brand margin (Revenue minus product COGS) against true EBT net margin after freight, carbon ETS, manual overflow, non-mover rent, tail exit markdowns, clearance losses, and fixed overhead.',
    'If the gap widens sharply or the badge turns red, look for hidden Cost-to-Serve leakage in air freight, overflow, or clearance.',
    'Recalculated every month', 'fashion_house'),
  mk('air_bridge', 'supply', 'Air-Bridge %', 'Ocean Base vs. Air-Bridge Surge',
    'Consumer Goods ocean costs €0.85/u (0.444 kg CO₂e/u) vs air €6.75/u (9.12 kg, ~20.5× CO₂e). Fashion FEU ocean costs €0.26/u (0.24 kg) vs IATA 1:6,000 volumetric air €2.95/u (3.95 kg, ~16.5× CO₂e; 0.68 kg chargeable vs 0.52 kg garment).',
    'Keep Air-Bridge at 0% whenever available cover meets domain guardrails (>=4.0w CG / >=9.5w Fashion) with zero stockouts; reserve 8–14% air strictly for acute shortages.',
    'M+0 instant arrival'),
  mk('ops_stance', 'supply', 'Ops Stance', 'Supply & Capacity Stance (M+1 Flex)',
    'Hold Baseline (€0 flex) runs regular shifts. Tactical options relieve bottlenecks: Pre-Build & Rebalance DCs, Authorize Overtime & 3PL, Nearshore/Air Flex, or Shortage Triage (which rations -8% wholesale and hurts Trust).',
    'Use Hold Baseline in calm months, Pre-Build ahead of ramps, and reserve Overtime/3PL for real >=95% breaches.',
    'M+0/M+1 tactical lever'),
  mk('markdown_pricing', 'supply', 'Price / MD', 'Demand Shaping & Markdown Stance',
    'Hold List Price preserves full margin. Tactical Promo -15% lifts volume +12%; Clearance -30% lifts volume +28% — both dilute unit margin across all units sold.',
    'Hold List Price inside healthy cover (2.2–4.8w CG; 8–14w Fashion). Use Promo/Clearance ahead of seasonal gates (22k CG / 140k Fashion) so step-out cover does not explode.',
    'M+0 commercial lever'),

  // Portfolio & Realism
  mk('tail_cut', 'portfolio', 'SKU Tail Cut', 'Long-Tail SKU Rationalization (80/20 & 90/10)',
    'The bottom 12–20% of Consumer Goods SKUs (18–30% in 100k-SKU Fashion) contribute tiny sales while driving setups, forecast error noise, and warehouse clutter. Pruning frees capacity and cuts complexity OpEx — with a forward ratchet limiting re-onboarding to +4%/mo at €2.5k/%.',
    'Target 12–20% (Consumer Goods) or 18–30% (Fashion) to stay in the Pareto sweet spot without triggering over-pruning or sleeper misses.',
    'Forward ratchet · +4%/mo back'),
  mk('tail_exit_pace', 'portfolio', 'Exit Pace', 'Tail-Cut Exit Pace (-90% / -70% / -60%)',
    'Cutting active SKUs is never instant and free — remaining inventory has to be cleared. 1-Mo Fire Sale clears immediately at -90% off list (huge write-off); 2-Mo Outlet Exit clears over 2 months at -70% off; 3-Mo Run-Out clears over 3 months at -60% off. Complexity savings ramp in only as SKUs actually exit.',
    'Use 2-Mo (-70%) or 3-Mo (-60%) early in the year. Avoid 1-Mo (-90%) fire sales and avoid launching big new cuts right before year-end close.',
    '1, 2, or 3 month queue'),
  mk('npi_gate', 'portfolio', 'NPI Gate', 'New Product / Hero Capsule Gate',
    'Controls whether new seasonal launches roll out to all stores (Full Launch), top flagship doors only (Phased Top-Doors), or get paused (Defer NPI). Relaunching from Defer straight back to Full Launch incurs an €8k relaunch fee.',
    'Use Phased Top-Doors during Tier-2 material tightness to raise average price mix while easing changeover pressure.',
    '€8k relaunch from Defer'),
  mk('prepack_mode', 'portfolio', 'Pre-Pack Mode', 'Master-Carton Pre-Pack Standardization',
    'Enforces case multiples (Strict Pre-Pack: 0.78× DC labor) vs. mixed cases (Balanced: 1.0×) vs. break-pack single units (Flexible Eaches: 1.18× labor). Switching packing mode between months triggers a €6.5k warehouse re-slotting fee.',
    'Pick one mode early (e.g. Strict Pre-Pack before peak) rather than flipping back and forth every month.',
    '€6.5k switching fee'),
  mk('customer_cts', 'portfolio', 'CTS & OTIF', 'Cost-to-Serve (CTS) & 95% OTIF SLA',
    'During shortages, Fair Share cuts every customer equally — breaching contractual 95% Key-Account OTIF SLA cliffs (€11.50/u ≈3.2% PO debit at 85% OTIF; D2C returns 16% CG / 28% Fashion). Pocket-Margin LP solves an exact 1D piecewise-linear knapsack LP over SLA floors and margin tranches to shield contractual floors first and ration Off-Price pallets.',
    'Switch to Pocket-Margin LP before peak months so shortage triage protects real profit automatically.',
    'Applies whenever supply < demand'),
  mk('free_cash_flow', 'basics', 'FCF (EBT − ΔWC)', 'Real Free Cash Flow & Working Capital Drag',
    'Accounting profit (EBT) ignores cash tied up in inventory and wholesale receivables. Real Free Cash Flow equals EBT minus ΔWorking Capital: building stock burns cash immediately, while selling down stock releases cash.',
    'Watch FCF in Stage 6 & Sandbox: a profitable month with heavy inventory build can still burn cash and trigger a CFO block.',
    'Settled monthly in cash balance'),
  mk('garment_cube', 'supply', 'AW/SS Cube', 'Seasonal Garment Cube (pcs/pallet & pcs/carton)',
    'Heavy AW knitwear and outerwear pack far fewer pieces per EUR-pallet (360 pcs/plt: 15 ctns×24 pcs; 24→19 pcs/ctn) than light SS tees (640 pcs/plt: 20 ctns×32 pcs; 32→26 pcs/ctn; 480 pcs/plt rack design). Rack cube tightens in autumn even when unit volume looks flat — and stock cube reflects a trailing blend of recent arrivals.',
    'Pre-build or prune tail SKUs ahead of Sep–Jan AW cube peaks before pallet rack utilization breaches 100%.',
    'Trailing seasonal blend', 'fashion_house'),
  mk('noos_assortment', 'supply', 'NOOS vs. Assortment', 'Replenishment (NOOS) vs. Pre-Order Assortment Archetypes',
    'Core / NOOS replenishment runs high single-unit pick-line intensity (1.28× touches) with smooth demand, while Wholesale Assortment ships in concentrated bulk drop waves (1.35× wave surge) into the Automated Hub.',
    'Stage Assortment wholesale waves proactively to Manual Overflow while protecting Automated Hub pick labor for NOOS & D2C.',
    'Structural brand split', 'fashion_house'),
  mk('presold_vs_stock', 'horizon', 'Pre-Sold vs. Stock', 'Pre-Sold Orderbook vs. Sold from Stock (NOOS / At-Once / D2C)',
    'Pre-Sold wholesale pre-orders are committed months ahead in showrooms and cross-dock through hubs in ~1.2 weeks without needing multi-week safety stock. Sold-from-Stock demand (NOOS basics, B2B at-once reorders, D2C, and retail) must be served immediately from uncommitted warehouse stock (12–18w cover). When pre-sold drops finish at season exit (Jan / Jul), remaining demand is ~90% Sold-from-Stock — causing portfolio WOS to explode if seasonal stock was not cleared timely.',
    'Never size stock buffers on Pre-Sold drops; track From-Stock WOS alongside Blended End Cover (~8–10w best-in-class, 12–14w portfolio) and clear before season step-out.',
    'Drop cross-dock vs. stock pool', 'fashion_house'),
  mk('eta_sawtooth', 'supply', 'ETA Sawtooth', 'Carrier vs. Warehouse ETA Visibility Slip',
    'When sea containers depart, ERP ETA often shifts from Warehouse ETA to earlier Port/Carrier ETA — then snaps back at customs/port. That defers ~16% of M0 ocean arrivals into M+1, creating a fake M0 stock dip followed by an M+1 dock crunch.',
    'Use Pre-Book Manual Offload (+12% offload) or Air-Bridge Critical NOOS to cushion M0 fill and protect M+1 dock capacity.',
    'M0 dip + M+1 dock spike', 'fashion_house'),
  mk('wholesale_realization', 'basics', 'Net Realization', 'Gross Revenue vs. Net Invoiced Realization (-4.5%)',
    'Fashion planners value stock and orderbooks on gross wholesale list price, while Finance books Net Invoiced EUR after order-level trade discounts, rebates, and claims (-4.5% on the 35% wholesale slice).',
    'Compare gross margin against net invoiced revenue in Stage 6 so trade-discount leakage is never mistaken for operational profit.',
    'Applied monthly on wholesale', 'fashion_house'),
]);

export const DECISION_CADENCE_ROWS = frz([
  frz({ lever: 'Air-Bridge Surge %', horizon: 'M+0 Instant', friction: '€6.75/u + 9.1 kg CO₂e (CG) · €2.95/u + 4.0 kg (Fashion)', verdict: 'Fast rescue lever — expensive & carbon-heavy' }),
  frz({ lever: 'Sales Wt / Auto-Debias', horizon: 'M+0 Plan Lock', friction: 'Late-Churn Tax if swinging past prior commitments', verdict: 'Immediate planning call with schedule-stability guard' }),
  frz({ lever: 'Price / Markdown', horizon: 'M+0 Immediate', friction: 'Dilutes margin across full monthly demand', verdict: 'Realistic promo lever; reserve for gate overhang' }),
  frz({ lever: 'Proactive AW Offload', horizon: 'M+0 Tactical', friction: '4.0× handling + €0.55/u ramp fee if jumped >+15 pp', verdict: 'Needs advance staging for big surges' }),
  frz({ lever: 'Non-Mover Clearance', horizon: 'M+0 Monthly', friction: 'Depth scales: -60% (<=15%) → -70% (30%) → -85% (50%)', verdict: 'Paced 15%/mo beats panic fire sales' }),
  frz({ lever: 'Ocean Replenishment', horizon: '36d+ Lag (M+1..M+2)', friction: 'Disruptions push arrivals to 44–75 days', verdict: 'Core physical inertia — pre-build early' }),
  frz({ lever: 'Tail-Cut SKU Exit', horizon: '1 / 2 / 3-Mo Queue', friction: '1-Mo -90% · 2-Mo -70% · 3-Mo -60% + 4%/mo back', verdict: 'No free instant cut; savings phase in with exits' }),
  frz({ lever: 'Pre-Pack & NPI Mode', horizon: 'Structural Change', friction: '€6.5k re-slot / €8k relaunch fee on flip-flops', verdict: 'Commit steadily instead of switching monthly' }),
]);

export function getGlossaryTerms(domainId = 'consumer_goods') {
  return GLOSSARY_TERMS.filter((t) => t.domain === 'all' || t.domain === domainId);
}

export function getGlossaryTerm(termId, domainId = 'consumer_goods') {
  if (!termId) return null;
  return GLOSSARY_TERMS.find((t) => t.id === termId && (t.domain === 'all' || t.domain === domainId))
    || GLOSSARY_TERMS.find((t) => t.id === termId)
    || null;
}
