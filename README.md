# ChainCraft

An interactive exercise for sales and operations planning (S&OP) and integrated business planning (IBP). A fashion business is buying its autumn collection. Sales wants enough stock for the wholesale peak. Logistics needs a plan the warehouse can handle. Finance wants to know what both choices will cost over the year.

The markets, products, prices, capacities and financial results are simulated. No company data is needed.

## Run locally

From the repository root, run

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

Open [ChainCraft](http://127.0.0.1:8080/) in a modern browser. Refresh after editing files. The browser loads JavaScript modules, styles and illustrations directly. There is no build or package installation step.

## Present the guided case

Choose **Guided fashion case** from the opening **Planning exercises** menu, or append `?case` to the URL to open it directly.

1. Ask Sales how much confidence to put in its latest estimate. For a repeatable demonstration, keep **75%** and take the forecast to the team.
2. Ask Logistics where the extra orders will go and ask Finance how much cash the business will tie up. Select **Try 40% sales and 15% manual routing**. This changes two decisions and keeps slow stock. Optionally record who owns the decision and what would trigger another review.
3. Reveal the results. Look at August, then November, then the full year. Ask which decision the group would keep. The full-year view replays each change separately.
4. Switch to **Warm autumn**. Ask which early signal would have changed the order, who sees that signal first and when the team could still respond. Print the decision record to keep the current comparison and note.

In the wholesale peak example (seed 2027), the revision orders 1,182 fewer units. By November it has less opening stock and ships 1,022 fewer units during a surge. The group can see why a warehouse can still hold stock when customers go unserved.

| Decision relative to the original | August profit change | August–July profit change |
| --- | ---: | ---: |
| Reduce the sales weight to 40% only | +€3,776 | −€27,540 |
| Route 15% manually only | +€4,649 | +€4,649 |
| Make both changes | +€8,425 | −€22,891 |

In the warm autumn scenario the same combined revision earns €23,909 more over the year. Each scenario has its own demand and disruption assumptions. Compare the original with the revision **within** a scenario.

## Other exercises

Select another exercise directly from the **Planning exercises** menu (or return with **← Game menu** from inside the guided case). There are four fashion scenarios (August–July) and four consumer goods scenarios (January–December).

- **Individual simulation** offers an Executive view for a short meeting and a Detailed view for six planning stages. Review assortment, statistical forecasts, sales input, supply, customer allocation and financial sign-off. The two views share a decision and a monthly close. The annual review links the largest profit surprises to the monthly records and offers CSV, JSON and PNG exports.
- **Team workshop** gives each department its own decisions and local performance measures. Practise on one device or assign roles in a live room. In independent planning, estimates use standard settings for other departments. In shared planning, the preview combines submitted drafts and uses the computer policy for missing roles. At close, each department can compare the actual outcome with a replay that resets only its own settings.
- **Live competition** lets participants run separate companies against the same scenario and seed.
- **Sandbox** uses a separate consumer goods simulation for policy experiments. The search compares candidate settings under the current assumptions. Its suggestions depend on the objectives and candidates considered.

In the workshop, visibility changes what participants can see. It grants no performance bonus. The two halves of a seasonal year face different conditions, so a difference in results cannot establish the value of sharing information. For a closer comparison, replay the same seed and record which decisions changed.

## Run a detailed planning meeting

Start a fresh [August plan](http://127.0.0.1:8080/?scenario=fashion_balanced&seed=2027&depth=deep) for each exercise. Both examples use **Fashion house → Balanced FY (Aug–Jul) → Detailed**, seed 2027. Use a separate browser profile if you want to keep an existing run for that scenario.

The six stages share one draft. Move between **Range**, **Forecast**, **Sales**, **Supply**, **Customers** and **Review** as questions come up. The comparison starts with the opening plan. **Pin draft** saves the current proposal as the reference for the rest of the month.

### Can Sales improve profit by raising its forecast?

1. In **Sales**, pin the opening draft at 40% sales weight. Raise the weight to 75%. The business orders 1,182 extra units and projects €35,788 more profit before tax.
2. Select **Test both plans against the same demand**. The extra orders now cost €3,776 in profit. Ask Finance how much more cash is tied up and ask Sales what evidence would justify the extra stock.
3. In **Review**, expand **Would the decision hold up?** to see how the two plans fare if demand falls 20% or rises 30% from the opening model estimate.
4. Choose **Return to forecast**, then **Close August**. Open the pinned comparison. In the simulated market the 75% plan earned €614,050 against €617,826 for the pinned plan. Which decision would the team revisit in September?

### Who gets the last delivery slots?

In a fresh August plan, go to **Customers** and select **Test a carrier shortage**. The carrier can ship only 80% of the opening estimate. Compare **Equal share**, **Wholesale** and **Margin**. All three leave 10,202 units unfilled. Equal share incurs €32,244 in contract penalties. The other two avoid those penalties, but different customers go without stock. Ask which commitments the team would protect and who would explain the shortfall.

The tests last one month and leave the underlying market unchanged. Edits to the draft during a test stay in the plan when you end the test. Use **Restore opening plan** or **Restore pinned plan** to undo them.

## Reading the numbers

- **Demand and sales.** The seed determines the market, including seasonality, commercial signals and disruptions. Sales prepares an estimate against the opening model recommendation. Choosing another forecast changes the planning input. The market and sales estimate stay fixed for the same opening state. Assortment can change addressable demand. Prices, disruption responses and backorders can change requested volume. Inventory and the network limit shipments. Optional sales-only history can hide unmet demand from future forecasts.
- **Physical flow.** Units ordered include ocean, air, emergency air and nearshore supply. They can arrive in different months. Some slow stock is unavailable for normal orders. The simplified fulfilment model allows a portion of sellable opening stock to supplement current supply capacity. The monthly close distinguishes insufficient stock from insufficient shipping capacity.
- **Replay.** In the guided case, only the August decisions change. Both plans use the same September–July decisions and market path. Inventory, pipeline and cash carry forward separately. This isolates the consequences of the August decision under a fixed follow-up policy. Real planners could adapt later.
- **Profit before tax.** Signed revenue and expense lines reconcile to profit. The guided case compares revised with original. The annual review compares actual profit with the sum of monthly projections. The optional computer comparison uses a different policy. A one-decision replay can include effects shared with another decision, so those comparisons should not be added.
- **Scores.** The game score, trust measure and coaching are illustrative rules. Treat the results as discussion prompts. They have not been calibrated to a retailer’s financial statements.

## Local data and live rooms

The guided case and its note live in the current page until restart or refresh. Individual simulations save one run per scenario in the browser, including unfinished first-month decisions and the pinned plan. **Resume simulation** returns to the forecast with those decisions intact. A scenario link starts a fresh setup. Editing it can replace the saved run for that scenario. This engine uses version 2 storage, leaving version 1 saves untouched because the previous market and earnings rules differ. Workshop labels can also travel in an invitation link. Use fictional names and figures.

The guided case, individual simulation, practice workshop and sandbox run locally. Hosting or joining a live room normally connects to an external WebSocket relay. Participant names, room setup, shared drafts, submitted decisions, rationales and results can pass through that relay. For a local two-tab rehearsal, start the included relay in a second terminal with Node.js 20 or newer.

```sh
HOST=127.0.0.1 PORT=8787 npm run relay
```

Open [ChainCraft with the local relay](http://127.0.0.1:8080/?relay=ws://127.0.0.1:8787/ws) and use the room invitation in a second tab. The loopback addresses work on this machine only. Use matching client and relay versions. Rejoining a workshop in progress requires a relay that can provide the revealed decision history.

## Development

| Change | Start here |
| --- | --- |
| Guided exercise and handout | [Case model](src/engine/buying-case.mjs), [view](src/ui/buying-case.mjs), [styles](styles/editorial.css) |
| Detailed stages and comparisons | [Controls](src/ui/ibp-stages.mjs), [comparison panel](src/ui/ibp-stages.mjs), [scenario tests and replay](src/engine/plan-comparison.mjs), [styles](styles/editorial.css) |
| Market signals and consensus | [Demand helpers](src/engine/ibp-helpers.mjs), [sales inputs](src/engine/demand-consensus.mjs) |
| Planning, settlement and the next month | [Monthly plan](src/engine/monthly-plan.mjs), [cycle](src/engine/ibp-cycle.mjs) |
| Stock, profit and comparisons | [Earnings](src/engine/game-eval.mjs), [replays](src/engine/turn-attribution.mjs), [profit tables](src/ui/profit-bridge.mjs) |
| Workshops and live rooms | [Role decisions](src/engine/roleplay-silos.mjs), [room protocol](src/engine/room-protocol.mjs), [local relay](relay/local-ws-relay.mjs) |
| Policy search | [Sandbox model](src/engine/model.mjs), [optimizer](src/engine/optimizer.mjs) |

Run the repository checks with Node.js 20 or newer. The relay tests open a local socket.

```sh
node scripts/check.mjs
```

For faster feedback on demand independence, earnings reconciliation, scenario tests, replays, shared plans and sandbox recommendations, run `node --test tests/planning-integrity.test.mjs tests/plan-comparison.test.mjs`.

## License

[MIT](LICENSE)
