# LinkedIn Launch Draft — ChainCraft

Every enterprise planning deck promises "end-to-end visibility" and "consensus alignment." Then a Red Sea reroute stretches ocean transit, regional hubs hit 104% capacity, and Sales insists the forecast needs another +18% upside — right before Q4 misses.

I built **ChainCraft — Enterprise IBP Control Tower** to make those trade-offs interactive, honest, and playable in the browser.

**Live demo (zero login, zero backend, 100% offline):** https://dkanord.github.io/sop-tradeoff-sim/

The design philosophy is **simple on top, deep underneath**:
- **Executive Cockpit (default):** Four crisp monthly calls — Stat vs. Sales Consensus, Ops Pushback response, Air-Chase expedite %, and Pricing/Markdown stance — with a live mini supply graph and a Shadow OR Optimizer Bot racing you on the exact same seeded demand.
- **Month-End Actuals Reveal:** After each commit, an animated closing recap reveals *"Who was right: Stat vs. Sales?"* alongside rolled-up EBT / Fill Rate / CO₂e / Trust KPIs and a live YTD EBT race sparkline vs. the OR Bot (with a fast-play skip toggle).
- **Deep 5-Stage IBP Workbench (one click away):**
  1. **Statistical Model Fit Arena** — Compare 5 real mathematical models (Seasonal Naive, Holt-Winters ETS, Damped Trend, Driver-Regressed ML, Inverse-WAPE Ensemble) with a P10–P50–P90 fan chart.
  2. **Consensus Demand & Bias Audit** — Audit Sales proposals to uncover evidence quality, apply Auto-Debias, or adjust weights per product family.
  3. **Interactive 4-Tier Supply Graph & Ops Pushback** — Click Suppliers, Freight Lanes, Regional Hubs, and Channels to trace bottlenecks, Late-Churn frozen-window tax, and 4 mitigation strategies.
  4. **Zero-Plug PVM Bridge & C-Suite Debate** — Exact €0.00-residual variance waterfall alongside CFO, CSCO, CCO, and CSO stances and 3 Pareto-ranked Pre-S&OP decision packages.
  5. **MBR Sign-Off & Vintage Sailing FVA** — Closed-loop `DEC-01..12` decision log feeding trust, bias, and boardroom review — ending with a downloadable `1200×675` PNG Score Card.

Built in pure zero-dependency ESM JavaScript, inline SVG, and Canvas2D, verified by automated unit tests and zero-CDN checks.

When the Sales forecast runs +14% hot and your hub hits red, which lever do you pull first?

#SupplyChain #IBP #SOP #OperationsResearch #DemandPlanning #Logistics #Sustainability #OpenSource

---

## 20-Second Screen-Recording Script

- **0:00–0:04:** Boot on **Executive (Simple)** cockpit in Light mode. Drag the **Stat ↔ Sales Consensus** slider up to show the live Bias warning pill & Trust readout react.
- **0:04–0:08:** Click **Go Deeper: Open 5-Stage IBP Cycle ▾**. On **Stage 1**, switch forecasting model from `ETS` to `ML Driver` / `Ensemble` as the P10–P90 fan chart snaps live.
- **0:08–0:12:** Step to **Stage 2** → click **Audit Evidence** on a proposal and toggle **Auto-Debias**; jump to **Stage 3** → click a red Hub node on the 4-tier Supply Graph to inspect causal impact.
- **0:12–0:16:** Step to **Stage 4** → hover the **Zero-Plug PVM Bridge** (`Residual: €0.00` badge visible) and click **Adopt Package** on a Pre-S&OP option.
- **0:16–0:20:** Cut to **Boardroom Review** showing Rank badge, Vintage FVA chart, `1200×675` Score Card canvas, and toggle Light → Dark mode once at the end.
