# LinkedIn Post Draft — ChainCraft

Every supply chain trade-off looks easy in a slide deck. It gets a lot more honest when a Red Sea reroute hits your working capital in March, Rotterdam backs up in July, and a warm autumn wipes out 22% of Q4 demand.

So I built **ChainCraft — S&OP Trade-Off Lab**: a zero-dependency browser simulator and 12-month supply chain challenge that puts you head-to-head against a deterministic OR Pareto optimizer.

What you can explore (100% locally in your browser, no sign-up, no backend):
- **5-Lever Sandbox Explorable:** Sweep air-chase share, safety stock cover, ocean lead time, Q4 markdown timing, and demand volatility — watching 630 candidate policies plot into live **EBT vs. CO₂e** and **EBT vs. Working Capital** Pareto frontiers in ~10–30 ms.
- **GLEC Freight Physics:** Ocean (`0.015 kg CO₂e/t·km`) vs. Air-Chase (`0.60 kg CO₂e/t·km` — over 20× more carbon-intensive per unit) priced directly under EU ETS (`€85–€130/tCO₂e`).
- **12-Month Season Challenge:** Four scenarios (*Balanced Year*, *Red Sea Reroute Crisis*, *Boom & Bust Peak*, *EU Carbon Crunch*) with tactical response cards and a live **Shadow OR Optimizer Bot** facing the exact same seeded demand.
- **Boardroom Review & Score Card:** End the year with a grade (`S`–`D`), executive archetype, automated coaching takeaways from your actual turn log, and a downloadable **1200×675 PNG Score Card**.

Under the hood: pure ESM JavaScript, exact inventory conservation verified in `node --test`, crisp inline SVG charts, warm editorial light & dark modes, and zero external dependencies.

Which lever do you reach for first when ocean transit stretches from 34 days to 50?

#SupplyChain #SOP #OperationsResearch #Logistics #Sustainability #Simulation #OpenSource
