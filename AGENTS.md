# Repository Guide (`sop-tradeoff-sim` / ChainCraft)

Zero-dependency, offline-first S&OP and Integrated Business Planning (IBP) simulator (`Consumer Goods` and `Multi-Brand Fashion House`) built with native ES modules.

## Architecture & Entry Points
- Entry & UI: `index.html`, `styles/`, `src/`.
- Simulation engine: `src/engine/` (`domain-packs.mjs`, `ibp-helpers.mjs`, `model.mjs`).
- Live relay & verification: `relay/`, `scripts/check.mjs`, `tests/*.test.mjs`.

## Hard Invariants
- Zero build step, zero runtime npm dependencies, and zero external CDN URLs or remote font/script/stylesheet assets.
- Keep every `.mjs`, `.js`, `.css`, and `.html` file strictly under 600 lines.
- Single source of truth: pull domain rates, WACC, GLEC v3.1 factors, and cover policies from `getDomainLogisticsProfile()`, `getDomainCoverPolicy()`, and `getDomainWeightedCogs()` in `src/engine/domain-packs.mjs` instead of duplicating constants.
- Route monthly evaluations, previews, counterfactuals, and attribution through `evaluateResolvedSupplyPnl()` in `src/engine/ibp-helpers.mjs`.
- Preserve the locked Sandbox baseline (`src/engine/model.mjs` `DEFAULT_LEVERS` seed `2026` at `ebtEur === 3345657`), pairwise disjoint Role-Play seats (`getSeatAllowedKeys()`), and `auditScheduleRegistries().ok === true`.
- Clean-room hygiene: never commit real employer, company, brand, or city names; never commit commercial planning, WMS, or carrier vendor names; never commit private IPs, secrets, or local filesystem paths. Use `#pack=` URL hashes for private workshop labels and `"Decoupled Planning -> Integrated IBP"` terminology.
- Commit identity: `ChainCraft Author <author@example.com>`.
- Never create or push release tags unless explicitly requested.

## Verification
- Requires Node `>= 20`. Run the full offline gate:
  ```sh
  make check
  ```
  (Runs `node scripts/check.mjs`: zero-CDN scan, privacy/path hygiene scan, and `tests/*.test.mjs`.)
