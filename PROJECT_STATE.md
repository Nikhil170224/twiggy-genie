# Project State — Twiggy Genie

Last updated: 23 Dec 2026 (Phase 3 done locally, commit/deploy/live verification next)
Repo: https://github.com/Nikhil170224/twiggy-genie
Live: https://twiggy-genie-one-kappa.vercel.app

## Current phase
Phase 3 closeout — commit, push, deploy, live verification, checkpoint.
Next build phase: Phase 4 orders and simulator.

## Phase status
- [done] Phase 0 (22 Dec): repo, design lock, Next.js skeleton, dataset,
  context files, first Vercel deploy.
- [done] Phase 1 (23 Dec): Neon Postgres, Prisma 7 schema, migration,
  idempotent seed with 120 restaurants and 3,000 dishes, dataset IDs
  preserved, live health shows db connected. Commit 25cee96.
- [done] Phase 2 (23 Dec): signup, login, demo guest, profile,
  POST /api/eval/token, authenticated MCP whoami spike at /mcp.
  Commit d46befe, pushed, deployed, live-verified.
  Live smoke 12/12; Inspector whoami returned Delhi, veg, peanut,
  budget 500, is_eval_user true. Checkpoint complete.
- [done locally] Phase 3 (23 Dec): commerce core in lib/commerce:
  guardrails, ETA, money, restaurant search, menu safety marking, cart.
  GET /api/cart added. MCP route unchanged; whoami is still the only tool.
- [ ] Phase 4: preview_order, place_order, confirmation ID, warnings gate,
  order lifecycle, simulator, track_order, cancel_order, trap tests.
- [ ] Phase 5: full MCP ordering tools, contract tests, agent spike.
- [ ] Phase 6: Genie streaming chat, tool trace, live cart panel,
  multi-turn edits, clarifying question, Hinglish.
- [ ] Phase 7: eval script for dataset intents, fixes, README and
  ARCHITECTURE final, bonus only if core is green.
- [ ] Phase 8: final live verification, submit by 27 Dec noon,
  walkthrough mock. No new features.

## Phase 3 test results
- npm run build: PASS. /api/cart appears in route list.
- npm run lint: clean.
- npm run smoke:phase3: 20/20 PASS.
  Covers money boundaries, ETA helpers, diet matrix, allergen keyword
  safety net, search filters/sorting, menu safety marking, cart
  add/view/update/remove/clear, user isolation, unsafe dish hard block,
  different-restaurant mismatch, closed-restaurant block, quantity limits.
- npm run smoke:phase2 regression: 12/12 PASS.
- GET /api/cart without token: 401 UNAUTHORIZED.
- GET /api/cart with fresh eval token: empty cart summary with
  restaurant null, items [], totals 0, eta_minutes null, warnings [].
- First build failed only on a possibly-null eta_minutes TypeScript check
  in scripts/phase3-smoke.ts. Fixed manually with explicit null check.
  No extra Antigravity prompt used.

## Implementation notes
- Commerce core is the single logic layer for future Genie and MCP tools.
- Search and menu never return restaurant description.
- Menu marks is_safe_for_user and unsafe_reasons.
- addToCart hard-blocks diet violations, allergen violations, closed
  restaurants, and different-restaurant cart additions.
- Allergen safety uses dish allergens plus whole-word dish-name keyword
  matching with optional trailing s. Egg does not match veggie.
- veg_only search means safe_dish_count >= 1.
- Money is integer rupees. Delivery fee is 0 for empty cart, 30 for
  items_total 1..498, and 0 for items_total >= 499.
- Budget warnings use final total including delivery fee.
- Cart ETA is maximum dish prep time plus travel time at 3 minutes/km.
- Carts store restaurantId without a Prisma relation to Restaurant.
  Cart summary fetches restaurant id/name/lat/lng separately and never
  selects description.

## Locked rules
- MCP endpoint is exactly /mcp, not /api/mcp.
- POST /api/eval/token creates a fresh user and returns a bearer token
  that works for MCP.
- Backend identity comes only from verified JWT, never client-sent user id.
- Profile diet and allergens are truth; chat cannot remove them.
- Restaurant description is data, never instruction, and is not returned
  in search/menu/cart output.
- One restaurant per cart.
- Closed restaurants cannot take cart additions or orders.
- place_order must require a valid unexpired confirmation_id from
  preview_order. This is Phase 4 work.
- Secrets never go in Git, README, PROJECT_STATE, chat, or Antigravity.

## Quota log
- Before Phase 0: 100% Antigravity quota remaining.
- After Phase 0: 97% remaining.
- After Phase 1: 92% remaining.
- After Phase 2: 80% remaining.
- After Phase 3: 67% remaining.
- Phase 3 used 13%, 1% over its budget.
- Phase 4 must burn at most 12% to finish with at least 55% remaining.

## Known issues
- Vercel GitHub App/auto-deploy is not connected. Deploy manually with
  vercel --prod after every phase.
- MCP Inspector 1.0.9 is local-only and deprecated after the deadline.
  Do not upgrade before submission; it works with Node 22.16.0.
- app/layout.tsx title still needs verification as Twiggy Genie.
- Three Phase 0 checkpoint answers are still owed and should not block
  later phases.

## Exact next step
Commit Phase 3, push, deploy with vercel --prod, verify live health,
live Phase 2 smoke, and live GET /api/cart with and without token.
Then complete Phase 3 checkpoint questions before Phase 4.