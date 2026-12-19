# ChainCraft — Enterprise IBP Control Tower

An interactive, zero-dependency, browser-first **Integrated Business Planning (IBP) Control Tower**, **12-Month Executive Simulation Game**, and **Deterministic Pareto Trade-Off Explorer**.

- **Live Demo:** [https://dkanord.github.io/sop-tradeoff-sim/](https://dkanord.github.io/sop-tradeoff-sim/)
- **Source Repository:** [https://github.com/DKAnord/sop-tradeoff-sim](https://github.com/DKAnord/sop-tradeoff-sim)
- **100% Offline & Zero External Dependencies:** Pure ESM JavaScript, semantic HTML, CSS custom properties, inline SVG visualizations, and native Canvas2D export. Zero CDNs, zero trackers, zero backend, zero build step.

---

## Progressive Disclosure: Simple on Top, Deep Underneath

ChainCraft boots directly into the **12-Month IBP Game** in **Executive (Simple)** mode so any visitor can steer a €24M European consumer goods business inside 10 seconds — while keeping a full **5-Stage Deep IBP Workbench** one click away.

1. **Executive (Simple) Cockpit (Default):**
   - Pick a scenario and seed, monitor the 12-month progress strip and live supply chain shocks.
   - Make **4 core executive calls**: Stat ↔ Sales Consensus slider, Ops Pushback 1-click Response selector, Air-Chase Expedite %, and Pricing / Markdown stance.
   - Scan the compact 4-tier Supply Network mini-graph and live **You vs. OR Bot** scoreboard, then click **Commit Month →** or **Go Deeper: Open 5-Stage IBP Cycle ▾**.
   - **Month-End Actuals Reveal:** Committing each month triggers an animated closing recap — *"Who was right: Stat vs. Sales?"* demand bar race, rolled-up EBT / Fill Rate / CO₂e / Trust KPIs, a **You vs. OR Bot** YTD EBT sparkline, narrative beats, a reopen chip for the previous month, and a persistent fast-play skip toggle.
2. **Deep IBP Workbench (5-Stage Stepper):**
   - **Stage 1 — Statistical Model Fit Arena:** Compare 5 real mathematical forecasting models (*Seasonal Naive*, *Holt-Winters ETS*, *Damped Trend*, *Driver-Regressed ML*, *Inverse-WAPE Ensemble*) with live WAPE, Bias, FVA, and P10–P50–P90 fan chart.
   - **Stage 2 — Sales Input vs. Stat Baseline Consensus:** Audit commercial stakeholder proposals (`VP Retail & Wholesale`, `Head of D2C E-Com`, `Key Account Lead`) to uncover evidence strength (`strong` / `mixed` / `weak`), apply **Auto-Debias**, or override consensus weight per product family.
   - **Stage 3 — Supply Graph & Operations Pushback:** Inspect the interactive 4-tier Supply Chain Graph (*Suppliers → Freight Lanes → Regional Hubs → Channels*), click any node for causal utilization impact, tune Hub Shift % & Pull-Forward %, track frozen-window Late-Churn tax, and choose from 4 Operations Pushback strategies.
   - **Stage 4 — Zero-Plug PVM Bridge & Executive Debate:** Reconcile gap-to-budget in an exact Price–Volume–Mix waterfall (`Residual: €0.00`), weigh stances across 4 C-Suite personas (`CFO`, `CSCO`, `CCO`, `CSO`), and adopt one of 3 Pareto-ranked Pre-S&OP decision packages in one click.
   - **Stage 5 — MBR Sign-Off, Vintage Sailing & Decision Log:** Review cumulative Vintage Forecast Value Add (FVA) vs. Late-Churn tax, inspect the `DEC-01..12` closed-loop log, and sign off the month.
3. **Boardroom End-of-Year Review & Score Card Studio:**
   - Full **You vs. OR Optimizer Bot** scorecard (`S+` to `D` rank, executive archetype, EBT, Working Capital, Fill Rate, CO₂e, Net FVA, Org Alignment), Vintage FVA family accountability, closed-loop decision post-mortem, Top 3 Coaching Insights, and a local `1200×675` Canvas PNG export.
4. **Sandbox Explorable:**
   - Sweep 5 operational levers plus **Sales Bias %** and **Auto-Debias** across 4 shock presets, watching hundreds of policies map onto live **EBT vs. CO₂e** and **EBT vs. Working Capital** Pareto frontiers with a 12-month trajectory chart.

---

## 5-Stage IBP Cycle Architecture

```mermaid
flowchart LR
  S1["Stage 1: Statistical Arena<br/>5 Real Models & Fan Chart"] --> S2["Stage 2: Demand Consensus<br/>Audit Evidence & Debias"]
  S2 --> S3["Stage 3: Supply Graph & Ops<br/>Hubs, Lanes & Pushback"]
  S3 --> S4["Stage 4: Zero-Plug PVM Bridge<br/>4 C-Suite & Pre-S&OP Options"]
  S4 --> S5["Stage 5: MBR Sign-Off<br/>Vintage FVA & DEC Log"]
  S5 -->|"Closed-Loop Feedback<br/>Trust, Bias & Late-Churn"| S1
```

Every simulation, statistical, optimization, graph, and financial reconciliation module under `src/engine/` is pure ESM shared identically between the browser UI and `node --test`.

---

## Core Physics & Mathematical Formulations

### 1. Statistical Forecasting & Forecast Value Add (FVA)
All five models execute live against generated multi-year seasonal history for 3 product families (*Core Essentials*, *Seasonal Line*, *Hero Launches*):
- **WAPE:** `WAPE = Σ |Actual − Forecast| / Σ Actual`
- **Bias:** `Bias = Σ (Forecast − Actual) / Σ Actual`
- **Gross FVA vs. Naive:** `FVA = WAPE(Naive) − WAPE(Model)` (positive = value added in percentage points)
- **Inverse-WAPE Ensemble:** Weighted blend of ETS, Damped Trend, and Driver-Regressed ML using `wᵢ = (1 / max(WAPEᵢ, ε)) / Σ (1 / max(WAPEⱼ, ε))`
- **Vintage Sailing Net FVA:** Tracks forecast accuracy across horizons minus one canonical frozen-window Late-Churn penalty (`Net FVA = Gross FVA − Late-Churn Tax`), reconciled to the exact Euro across Stages 3–5, Coaching Insights, and the Score Card

### 2. Zero-Plug Price–Volume–Mix (PVM) Financial Bridge
Month-level EBT variance vs. target budget reconciles identically through price, volume, mix, freight/expedite, markdown, holding/WACC, carbon, ops response, shock action fees, and canonical late-churn tax:

```text
EBT(Actual) − EBT(Budget) = Σ Bridge Steps    |    Residual = €0.00
```

### 3. GLEC Freight Emissions & EU ETS Pricing
Baseline synthetic enterprise: **€24M annual revenue** (600,000 units/yr, blended €40 ASP, €18 landed COGS, 1.6 kg packaged mass/unit).

| Mode | Base Freight | Emission Factor | Per-Unit CO₂e | Carbon Cost (@ €85/tCO₂e) |
| --- | --- | --- | --- | --- |
| Ocean | €0.85 / unit | `0.015 kg CO₂e / (t·km)` | **0.444 kg** | €0.038 / unit |
| Nearshore | €2.60 / unit flex | road/short-sea blend | **1.150 kg** | €0.098 / unit |
| Air-Chase | €5.50 / unit | `0.60 kg CO₂e / (t·km)` | **9.120 kg** | €0.775 / unit |

Air-chase expedite freight emits **20.5× more CO₂e per unit** than baseline ocean shipping.

---

## Running Locally

Serve the repository with any static HTTP server (required for native ES modules):

```bash
python3 -m http.server 8093
```

Open `http://localhost:8093`.

Keyboard shortcuts: `1` 12-Month IBP Game · `2` Sandbox Explorable · `D` Toggle Executive / Deep Workbench · `T` Toggle Light / Dark theme.

## Verification & Checks

Requires Node.js >= 20 (zero npm dependencies):

```bash
node scripts/check.mjs
```

Runs:
1. Strict `< 400` line modularity check on every `.mjs`, `.js`, `.css`, and `.html` file
2. Zero external CDN URL / remote asset check
3. Dynamic clean-room, privacy, and secret scan
4. Full `node --test` unit and integration suite (`tests/*.test.mjs`)

## License

MIT — see [LICENSE](LICENSE).
