# ChainCraft — Enterprise IBP Control Tower

An interactive, zero-dependency, browser-first **Integrated Business Planning (IBP) Control Tower**, **12-Month Executive Simulation Game**, and **Deterministic Pareto Trade-Off Explorer**.

- **Live Demo:** [https://dkanord.github.io/sop-tradeoff-sim/](https://dkanord.github.io/sop-tradeoff-sim/)
- **Source Repository:** [https://github.com/DKAnord/sop-tradeoff-sim](https://github.com/DKAnord/sop-tradeoff-sim)
- **Offline-First & Zero External Dependencies:** Pure ESM JavaScript, semantic HTML, CSS custom properties, inline SVG visualizations (including native ISO/IEC 18004 QR generation), and Canvas2D export. Zero CDNs, zero trackers, zero npm dependencies, zero build step — with real-time multiplayer across Cloudflare Durable Objects, offline `BroadcastChannel`, or zero-dependency Node LAN relay.

---

## Dual Play Style: Begin Game Launchpad, 1-Screen Executive Mode + 6-Stage IBP Workbench

ChainCraft boots into the **Begin Game Mission Setup Launchpad** (skipped automatically on `?room=` invite links) with a conditional **Resume Run** banner, 4 pre-selected play styles (*Solo Control Tower*, *5-Seat Functional Role-Play*, *Live Head-to-Head Arena*, *Pareto Trade-Off Sandbox*), scenario/seed pickers, and a 1-tap start into **Executive (Simple) Mode** or the **6-Stage Enterprise IBP Workbench** — return anytime via the compact in-game **Game Menu** button.

1. **1-Screen Executive (Simple) Cockpit (Default):**
   - Fits above the `1440×900` desktop fold (even during active 3-option supply shocks and live Multiplayer Arena rounds): a compact **Mission Strip** shows the scenario, seed, **Risk Radar** disruption-odds pill, **Last Month** recap chip, active 6-Stage rules, and **Game Menu** button above the live **Situation & Rolling Horizon Strip** (*Stock Cover WOS*, *M+1..M+2 Seasonal Ramp & Lead-Time Lookahead*, *Commercial Pitch & FVA Credibility*, and *Supply Bottleneck & Time-Fence Governance*).
   - Make **4 contextualized executive calls**:
     1. *Demand Review (Stat ↔ Sales Consensus & Auto-Debias)* with live stakeholder bias/credibility context.
     2. *Mode Split: Ocean Base (`0%` default) vs. Air-Bridge Surge (`0–40%`)* guided by available Weeks-of-Supply (`WOS`) cover and stockout exposure.
     3. *5-Posture Supply & Capacity Stance*: explicit **Hold Baseline Schedule — No Flex Spend** (`€0` flex cost, `0` pipeline distortion) alongside *Pre-Build & Rebalance DCs*, *Authorize Overtime & 3PL Overflow*, *Nearshore & Air-Bridge Flex*, and *Shortage Triage: Defer Promo & Cap Allocation* (with truthful multi-month `Net Enterprise EBT Δ` and future ocean `Pipeline Δu` warnings).
     4. *Demand Shaping & Price / Markdown* (*Hold List Price*, *Tactical Promo -15%*, *End-of-Season -30%*) with live projected End-Cover `WOS` (`Lean` / `Healthy` / `Heavy`) and 1-click EBT delta vs. holding list price.
   - **Month-End Actuals Reveal & Zero-Slice Causal Breakdown:** Committing each month opens an animated closing recap with pinned top KPIs (*Actual EBT*, *Fill Rate & Hub Peak*, *Freight CO₂e & Late-Churn*, *Trust & Stockouts*), a hotkeyed (`1` / `2`) **Segmented View Switcher** in Role-Play and Live Arena modes, a *"Who Was Right?"* forecast race, YTD EBT sparkline, and a 2-column **Decision Impact Breakdown** (*What Helped (+)* vs. *What Hurt (-)*).
2. **Full 6-Stage Enterprise IBP Workbench (`Go Deeper: 6-Stage IBP`):**
   - Top-of-stage **Decision Context & Research Backing** cards plus a persistent **Sticky Live Plan Ticker & Stage Footer** updating `Plan EBT`, `Budget Δ`, `Fill %`, `WOS Cover`, `Top Constraint Shadow €/u`, and `Trust` at 60fps across all 6 stages:
   - **Stage 1 — Portfolio & SKU Rationalization:** Prune the `1,200`-SKU 80/20 assortment tail (`0–35%` cut; `12%–20%` Pareto sweet spot) under a **Forward SKU Ratchet & Sleeper Optionality** rule (max `+4%/mo` re-onboarding with setup fees, plus seasonal breakout SKU upside/forfeiture risk), set the **NPI Hero Capsule Gate**, and choose **Master-Carton Pre-Pack Standardization**.
   - **Stage 2 — Statistical Model Fit Arena:** Compare 5 forecasting models (*Seasonal Naive*, *Holt-Winters ETS*, *Damped Trend*, *Driver-Regressed ML*, *Inverse-WAPE Ensemble*) with live WAPE, Bias, Gross FVA, SKU-pruning WAPE bonus, and P10–P50–P90 fan chart.
   - **Stage 3 — Sales Consensus & Bias Audit:** Audit commercial stakeholder proposals (`VP Retail & Wholesale`, `Head of D2C E-Com`, `Key Account Lead`), detect opposing family bias masking, apply **Auto-Debias**, or override consensus weights per product family.
   - **Stage 4 — Supply Network, 5-Constraint Shadow-Price Tower & Ops Stance:** Inspect the interactive 4-tier Supply Chain Graph alongside the **5-Constraint Binding & Shadow-Price Tower** (analytical piecewise-linear dual shadow-price curves across *Tier-2 Material Quota*, *Factory Line Hours*, *Regional DC Pallet Slots*, *DC Pick-Pack Wave Labor*, and *Working Capital & Green Corridor Covenant* — 5 coupled bottleneck metrics, not a solved multi-constraint simplex LP), tune Hub Shift % & Pull-Forward %, and select among the 5 capacity postures.
   - **Stage 5 — Customer Selection & Cost-to-Serve (CTS) Allocation:** Compare **Gross-to-Pocket Margin** and **OTIF SLA floors** across 4 customer tiers (*D2C Flagship E-Com*, *Strategic Key Accounts — 95% OTIF SLA*, *Specialty & Boutiques — 90% SLA*, *Off-Price & Distributors*) using *Pro-Rata Fair Share*, *Pocket-Margin & SLA LP* (exact 1D piecewise-linear knapsack LP over SLA floors and margin tranches), *Wholesale SLA Shield*, *D2C Cash First*, or custom `0–100` priority sliders.
   - **Stage 6 — Zero-Plug PVM Bridge, C-Suite Debate & MBR Sign-Off:** Reconcile gap-to-budget in an exact Price–Volume–Mix waterfall (`Residual: €0.00`), weigh stances across 4 C-Suite personas (`CFO`, `CSCO`, `CCO`, `CSO`), adopt one of 3 Pareto-ranked Pre-S&OP packages, and commit the month.
3. **Boardroom End-of-Year Review & Score Card Studio:**
   - Full **You vs. Shadow OR Optimizer Bot** scorecard (`S+` to `D` rank, Annual EBT, Working Capital, Fill Rate, OTIF Chargebacks, Active SKUs, Freight CO₂e, Net Vintage FVA, Org Alignment), Vintage FVA family accountability, clickable `DEC-01..12` post-mortem rows, Top 3 Coaching Insights, embedded **IBP Research Grounding** primers, and local `1200×675` Canvas PNG export.
4. **Sandbox Explorable:**
   - Sweep operational, commercial, portfolio, constraint, and customer CTS levers across 4 shock presets onto live **EBT vs. CO₂e** and **EBT vs. Working Capital** Pareto frontiers with a 12-month trajectory chart.
5. **Real-Time Multiplayer Seed Arena (`Host / Join Live`):**
   - Up to 32 players compete head-to-head alongside the **Shadow OR Optimizer Bot** on an identical scenario and deterministic seed via scannable inline SVG QR codes and `?room=XXXXXX` links across **Sync Turn-by-Turn** or **Free-Pace Race** formats (Cloudflare Durable Objects WebSocket Hibernation, offline `BroadcastChannel`, or `npm run relay` LAN server).
6. **5-Seat Functional Role-Play IBP Table (`Host / Join Live` → `Role-Play IBP Table`):**
   - Split all 14 enterprise levers across 5 asymmetric seats (*1. Assortment*, *2. Commercial*, *3. Supply Ops*, *4. Logistics*, *5. Customer & CTS*) with compact 2-band cycle headers, fog-safe **Role Decision Context Strips**, sticky rationale/lock docks, **Workshop Arc** (*Act I Months 1–6 Silo Fog → Act II Months 7–12 Integrated Control Tower*), **Solo + 4 AI Silo Peers** or live multi-device rooms, and Month-End **5-Seat Shapley Enterprise EBT Ripple** matrices.

---

## Decision-Context Engine, Rolling Time-Fences & IBP Research Grounding

`src/engine/decision-context.mjs` computes a pure (`<0.5 ms`) pre-S&OP Situation Packet and pairs every stage and role-play seat with empirical operations-management research (`IBP_RESEARCH_NOTES`):

1. **Rolling Time-Fence Governance & 2-Month Horizon Radar:** Distinguishes **M+0 Frozen** (`90%` PO locked; air surge & tier allocation), **M+1 Slushy** (overtime/3PL, nearshore, peak pull-forward), and **M+2..M+3 Liquid** (ocean POs landing after transit lead time) while surfacing forward `M+1..M+2` seasonal demand ramps and Q4 `22,000 u` inventory cap warnings (*Oliver Wight IBP; ASCM S&OP; Sterman 1989; Lee, Padmanabhan & Whang 1997*).
2. **Judgmental Adjustments & FVA Debiasing:** Models asymmetric commercial signal quality — preserving high-signal D2C E-Com intelligence while clipping chronic upward retail optimism and opposing family bias masking (*Fildes, Goodwin, Lawrence & Nikolopoulos 2009; Fildes, Goodwin & De Baets 2025*).
3. **Tailored Base-Surge & Analytical Shadow Pricing:** Defaults steady base volume onto low-carbon ocean (`€0.85/u`, `0.444 kg CO₂e/u` CG; `€0.26/u`, `0.24 kg` Fashion) and triggers nearshore or air-bridge surge (`€6.75/u`, `9.120 kg`, `20.5×` CO₂e CG; `€2.95/u` IATA `1:6,000` volumetric, `3.95 kg`, `16.5×` CO₂e Fashion) only when `WOS` buffer drops or analytical piecewise-linear dual shadow-price curves (5 coupled bottleneck metrics in `constraints-lp.mjs`, not a solved multi-constraint simplex LP) exceed expedite cost (*Allon & Van Mieghem 2010; Cachon & Terwiesch*).
4. **Whale-Curve Assortment Complexity:** Quantifies how bottom `20–30%` long-tail SKUs erode profit via line changeovers, forecast WAPE noise, and D2C pick-pack wave touches (*Kaplan & Narayanan 2001; Fisher 1997*).
5. **Cost-to-Serve & Contractual OTIF Triage:** Allocates constrained supply by net Pocket Margin (after pick-pack, `16%` CG / `28%` Fashion D2C returns, last-mile, and `8.5%` WACC DSO carry) and `95%` Key-Account OTIF penalty cliffs (`€11.50/u ≈3.2%` PO debit at `85%` OTIF) rather than blind pro-rata cuts (*Shapiro et al. 1987; Kaplan & Cooper 1998*).
6. **Decision-Centric IBP & Cross-Silo Alignment:** Demonstrates quantitatively how shared rolling-horizon visibility eliminates local silo sub-optimization (*Olivia & Watson 2011; Tuomikangas & Kaipia 2014*).

---

## Forecast & Inventory Science (v10)

ChainCraft pairs its executive S&OP loop with transparent, simulation-verified forecasting and inventory economics grounded in peer-reviewed operations research:

- **Corrected Model Taxonomy:** Separates **Driver Regression (Ridge OLS)** from **additive-trend × multiplicative-seasonality ETS** so participants compare true econometric vs. exponential-smoothing mechanics rather than mislabeled black boxes.
- **Value-Weighted (`€`) `Score% = MAE% + |Bias%|` & MAPE Trap:** Tracks gross-margin-weighted `Score%` alongside unit error, flags asymmetric **MAPE Trap** distortions on low-volume items, and detects **Unit-vs-Margin Bias Sign Flips** where high-volume SKUs mask expensive misses.
- **Cumulative Risk-Horizon (`M1..M(LT+R)`) vs. Lag-1 Evaluation:** Ranks models over the full replenishment lead-time plus review window (`L+R`), exposing **ranking reversals** where the Lag-1 winner loses across the cumulative horizon that actually drives stockouts.
- **Censored ERP Sales vs. Unconstrained Demand:** Toggle **Censored ERP Sales Feed** in the Sandbox to watch clipped stockout sales trigger the **"100% Accuracy" Stockout Death Spiral** — apparent ERP accuracy rises while true demand fill rate collapses.
- **4-Number Separation Strip & Blind Consensus Guard:** Isolates *Unconstrained Demand Forecast*, *Supply Plan*, *Sales Target*, and *Financial Budget* so commercial quota pressure cannot silently contaminate the statistical baseline.
- **B2C Lost-Sales vs. B2B Backorder / Hybrid Regimes & Ch. 6 Order Jump:** Switch demand-regime carry physics (`0%` / `100%` / `50%` backlog carry) and inspect the next-period order jump after an unbuffered `+65 u` spike.
- **Inventory Policy Maturity (`L1 → L2 → L3`) & Live VN2 Replay:** Sweeps `L1 Static (z·σ·√L)`, `L2 Risk-Horizon (k·RMSE, L+R)`, and `L3 Dynamic Forecast-Coverage` across `1–7` safety cover weeks in `< 10 ms`, benchmarked against **Economic Optimal Targets** (`α* = 1 − hR/b` for backorder regimes and Newsvendor `CR* = Cᵤ/(Cᵤ+Cₒ)` for lost sales).
- **`P10–P90` Coverage, Pinball Loss & Non-Additivity:** Calibrates probabilistic intervals directly via Pinball Loss and empirical coverage while illustrating portfolio pooling (`P90(Total) < Σ P90(Families)`).

**Academic References:** *Vandeput 2020; 2021; 2023* · *Gilliland 2002; 2010* · *Hyndman & Athanasopoulos 2021* · *Makridakis et al. 2022* · *Desmet 2018* · *Oliva & Watson 2009; 2011*.

---

## Multi-Brand Fashion House IBP Mode & Workshop Label Packs (v11–v12.3)

Switch between the baseline **Consumer Goods** model (`2.2–4.8w` DC End Cover, `22k` Dec gate) and **Multi-Brand Fashion House** right from the Begin Game launchpad (keeping Consumer Goods untouched):

- **Fiscal Calendar & Assortment Scale:** `Aug–Jul` fiscal year with dual **Autumn/Winter (AW)** and **Spring/Summer (SS)** peaks, **`100,000` SKUs** following a **`90/10` Pareto tail**, and **3 autonomous brand houses** (*Core Denim*, *Main Wholesale*, and *Fast-Trend*).
- **Pre-Sold Orderbook vs. Sold-from-Stock Cover Physics:** Separates **Pre-Sold forward wholesale drops** (`~1.2w` cross-dock staging dwell, `36–40%` share in `Sep–Oct` / `Mar` drop waves collapsing to `~10%` at `Jan` / `Jul` season step-outs) from **Sold-from-Stock** fulfillment (`NOOS` replenishment, B2B in-season at-once reorders, D2C e-com, and retail). Models realistic apparel cover bands (`7.0–10.4w` Best-in-Class Integrated IBP, `10.5–14.2w` Multi-Brand Portfolio, `140,000 u` seasonal continuity gate, and `18–26w+` step-out cover explosion when broken-size seasonal tails are not cleared timely).
- **Automated Hub vs. Manual Overflow Physics:** Proactive pre-staging into the Manual Overflow Site runs at **`4.0×`** unit handling cost, whereas reactive overflow triggered inside an Automated Hub wave bind incurs an extra **`1.5×` double-handling penalty (`6.0×` effective auto cost)**.
- **SS Non-Mover Storage & Weather Cliff:** Unsold AW stock rolls into SS non-mover racking that eats manual overflow capacity, while weather shifts and late-arrival cliffs create sudden markdown pressure unless cleared early (`0% / 15% / 30% / 50%` proactive clearance).
- **High-Margin Speed Illusion:** Stage 6 contrasts **Brand Face-Value Gross Margin** (~62%) against **True All-In IBP Net Margin** after express air freight, Scope 3 carbon charges, reactive overflow double-handling, and end-of-season clearance leakage.
- **Decoupled Planning → IBP Role-Play:** Runs **Act I (AW Aug–Jan — Decoupled Planning)** → **Act II (SS Feb–Jul — Integrated IBP Control Tower)** with dedicated fashion controls (`proactiveOffloadPct` and `skuClearancePct`).
- **Zero-Dependency Client-Side Workshop Label Packs (`#pack=`):** Customize display labels for organization title, hubs, brands, and role-play seats via an in-browser JSON modal saved locally in `localStorage` and optionally embedded into QR / invite URLs as `#pack=<base64url>` — zero server storage, zero build step, and zero private names in the repo.

---

## Core Physics & Mathematical Invariants

```mermaid
flowchart LR
  S1["Stage 1: Portfolio & SKU<br/>80/20 Tail Cut, NPI & Pre-Pack"] --> S2["Stage 2: Statistical Arena<br/>5 Models & P10-P90 Fan"]
  S2 --> S3["Stage 3: Sales Consensus<br/>Evidence Audit & Debias"]
  S3 --> S4["Stage 4: 5-Constraint Tower<br/>Supply Graph & Shadow €"]
  S4 --> S5["Stage 5: Customer & CTS<br/>Pocket Margin & 95% SLA"]
  S5 --> S6["Stage 6: PVM & MBR Sign-Off<br/>€0.00 Bridge & Vintage FVA"]
  S6 -->|"Closed-Loop Feedback<br/>WOS, Trust, Bias, SLA & Churn"| S1
```

- **Forecasting & Vintage Sailing Net FVA:** `WAPE = Σ|Actual − Forecast| / ΣActual`, `Bias = Σ(Forecast − Actual) / ΣActual`, Inverse-WAPE Ensemble weighting, and `Net FVA = Gross FVA − Canonical Late-Churn Tax`.
- **Zero-Plug Price–Volume–Mix (PVM) Financial Bridge:** `EBT(Actual) − EBT(Budget) = Σ Bridge Steps` with `Residual = €0.00` across every month and stage.
- **GLEC v3.1 Freight Emissions & EU ETS Pricing:** Baseline €24M synthetic enterprise (`600,000 u/yr`, `€40` ASP, `€18` COGS, `1.6 kg/u` CG / `0.52 kg/u` Fashion), pricing Scope-3 Ocean (`0.444` / `0.24 kg`), Nearshore (`1.15` / `0.42 kg`), and Air-Chase (`9.12` / `3.95 kg`) CO₂e under EU ETS (`€85` CG / `€88` Fashion base `/tCO₂e`; `82t` / `36t` monthly corridors).
- **Counterfactual Turn Attribution & Shapley Role Ripples:** Isolates single-lever EBT contributions (`ΔEBT = EBT(Actual) − EBT(Counterfactual)`) and 5-seat Shapley enterprise ripples at every month close.

---

## Running Locally, LAN Multiplayer Relay & Verification

```bash
# 1. Serve static ES modules locally
python3 -m http.server 8093
# Open http://localhost:8093 (Keys: 1 Game · 2 Sandbox · D Depth · T Theme)

# 2. Optional self-hosted offline/LAN WebSocket relay (Node.js >= 20, zero npm deps)
PORT=8787 npm run relay
# Open http://localhost:8093/?relay=ws://localhost:8787/ws

# 3. Full modularity (<600 lines), zero-CDN, clean-room & node --test verification gate
node scripts/check.mjs
```

## License

MIT — see [LICENSE](LICENSE).
