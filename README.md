# ChainCraft — S&OP Trade-Off Lab

An interactive, zero-dependency, browser-first **Sales & Operations Planning (S&OP) Trade-Off Explorable** and **12-Month Season Challenge Simulation Game** powered by a deterministic Operations Research (OR) Pareto optimizer.

- **100% Offline & Zero External Dependencies:** Pure ESM JavaScript, semantic HTML, modern CSS custom properties, inline SVG charts, and native Canvas2D export. Zero CDNs, zero trackers, zero build step.
- **Dual Mode:**
  1. **Sandbox Explorable:** Manipulate 5 core S&OP levers (Air-Chase Share, Safety Stock Cover, Ocean Lead Time, Q4 Markdown Trigger, Demand Volatility) and compare your policy live against **630 swept candidates** and exact **2D Pareto frontiers** (`EBT vs. CO₂e` and `EBT vs. Working Capital`).
  2. **12-Month Season Challenge:** Steer a fictional €24M European consumer goods brand from January through December across 4 scenarios and curated supply chain shocks while racing a **Shadow OR Optimizer Bot** on the exact same seeded demand stream. Finishes with a **Boardroom End-of-Year Review** and downloadable **1200×675 LinkedIn PNG Score Card**.

---

## Architecture

```mermaid
flowchart LR
  UI["src/ui/app.mjs (Mode Router & Theme)"] --> SB["sandbox-view.mjs"]
  UI --> GM["game-view.mjs"]
  SB --> OPT["src/engine/optimizer.mjs (Pareto Sweep)"]
  SB --> CH["charts.mjs (SVG Pareto + Trajectory)"]
  OPT --> MOD["src/engine/model.mjs (Mulberry32 + Physics)"]
  GM --> GE["src/engine/game.mjs (12-Turn + Shadow Bot)"]
  GM --> RV["game-review.mjs"]
  RV --> SC["scorecard.mjs (1200×675 Canvas PNG)"]
  GE --> MOD
  GE --> EV["game-eval.mjs (Grades & Coaching)"]
  GE --> SH["src/engine/shocks.mjs (Scenarios & Shock Deck)"]
```

Every simulation module under `src/engine/` is pure ESM shared identically between the browser app and `node --test`.

---

## Baseline Economics (€24M European Consumer Goods)

| Parameter | Baseline Value | Notes |
| --- | --- | --- |
| Annual Revenue Baseline | €24,000,000 | 600,000 units/yr across 12 seasonal months |
| Average Selling Price (ASP) | €40.00 / unit | Markdown `-28%`, clearance recovery €16.50, salvage €8.50 |
| Unit Landed COGS (ex-freight) | €18.00 / unit | Used for inventory & pipeline working capital valuation |
| Unit Packaged Mass | 1.6 kg / unit | `0.0016 t / unit` for GLEC freight emission accounting |
| Fixed SG&A / Overhead | €740,000 / month | €8.88M / yr |
| Working Capital WACC | 18% annual | `1.5% / month` on avg on-hand + in-transit pipeline value |
| Warehousing Fee | €0.18 / unit / month | Scales up during port congestion shocks |
| Stockout Penalty | €6.50 / unit | Emergency SLA / expedite / lost-LTV charge beyond lost margin |

### Exact Inventory Conservation

Each monthly transition tracks discrete integer arrival buckets allocated across fractional ocean lead time `L = leadTimeDays / 30`. Air-chase replenishment arrives inside the same month. Across every 12-month Sandbox run:

```text
initialOnHand + initialPipeline + totalOrderedOcean + totalOrderedAir
  === totalFullPriceSales + totalMarkdownSales + totalLiquidated + endOnHand + endPipeline
```

Conservation residual is verified to `< 1e-5` units in automated tests.

### Freight Cost & GLEC Carbon Methodology

| Mode | Base Freight | Distance (Baseline) | GLEC Factor | Emissions per Unit (1.6 kg) |
| --- | --- | --- | --- | --- |
| Ocean | €0.85 / unit | 18,500 km (+325 km/d past 35d) | `0.015 kg CO₂e / (t·km)` | **0.444 kg CO₂e / unit** |
| Air-Chase | €5.50 / unit | 9,500 km | `0.60 kg CO₂e / (t·km)` | **9.120 kg CO₂e / unit** |

Air freight is **20.5× more carbon-intensive per unit** than baseline ocean shipping. Default EU ETS carbon pricing is **€85 / tCO₂e** (surging to €130 / tCO₂e under the Carbon Tax Shock preset and scenario).

### Composite Balanced Score (0–100)

- **35%** EBT Margin (`0%` → 0, `16%` → 100)
- **25%** Service Level / Fill Rate (`78%` → 0, `100%` → 100)
- **20%** Peak Working Capital Efficiency (`€4.2M` → 0, `€1.3M` → 100)
- **20%** Freight Carbon Intensity (`3.6 kg/u` → 0, `0.4 kg/u` → 100)

---

## Running Locally

Serve the repo with any static HTTP server (needed for ES modules):

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`. Keyboard shortcuts: `1` Sandbox Explorable, `2` 12-Month Season Challenge, `T` Light / Dark theme.

## Verification & Checks

Requires Node.js >= 20 (zero npm dependencies):

```bash
node scripts/check.mjs
```

This enforces:
1. `< 400` lines on every authored `.mjs`, `.js`, `.css`, and `.html` file
2. Zero external CDN URLs or remote assets
3. Zero sensitive/private strings across source and docs
4. Full `node --test` suite (`tests/model.test.mjs`, `tests/optimizer.test.mjs`, `tests/game.test.mjs`)

## License

MIT — see [LICENSE](LICENSE).
