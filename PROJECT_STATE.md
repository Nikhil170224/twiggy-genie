# Project State — Twiggy Genie

Last updated: 24 Dec 2026 (Phase 4 done locally, commit/deploy/live verification next)
Repo: https://github.com/Nikhil170224/twiggy-genie
Live: https://twiggy-genie-one-kappa.vercel.app

## Current phase
Phase 4 closeout — commit, push, manual Vercel deploy, live verification, checkpoint.
Phase 5 next: full MCP ordering tools, MCP contract tests, and agent spike.

## Phase status
- [done] Phase 0 (22 Dec): repo, design lock, Next.js skeleton, dataset, context files, first Vercel deploy.
- [done] Phase 1 (23 Dec): Neon Postgres, Prisma schema, idempotent seed with 120 restaurants and 3,000 dishes. Commit 25cee96. Live health verified with db:"connected".
- [done] Phase 2 (23 Dec): signup, login, profile, demo guest, eval token, authenticated MCP whoami spike. Commit d46befe. Live-verified, including MCP Inspector whoami.
- [done] Phase 3 (23 Dec): commerce core for restaurant search, menu safety marking, cart, ETA, money, diet/allergen hard blocks, GET /api/cart. Commit 6220134. Live-verified. Checkpoint complete 24 Dec.
- [done locally] Phase 4 (24 Dec): previewOrder, placeOrder, confirmation flow, warnings acknowledgement gate, lifecycle simulator, trackOrder, cancelOrder, GET /api/orders/[id].
- [ ] Phase 5 (25 Dec): full MCP ordering tools, contract tests, agent spike.
- [ ] Phase 6 (25 Dec): Genie streaming chat, tool trace, live cart panel, multi-turn edits.
- [ ] Phase 7 (26 Dec): evals, README, architecture docs, full regression, bonus only if core is green.
- [ ] Phase 8 (27 Dec): final live verification, submit by noon, walkthrough mock.

## Phase 4 verification
- Migration applied: 20261224085111_confirmation_address.
- Prisma Client regenerated successfully with Prisma 7.10.1.
- npm run build: pass. Route /api/orders/[id] present.
- npm run lint: clean.
- npm run smoke:phase4: 16/16 PASS.
- npm run smoke:phase3: 20/20 PASS.
- npm run smoke:phase2 against http://localhost:3000: PASS.
- GET /api/orders/test-id without token: HTTP 401, code UNAUTHORIZED.

## Important implementation notes
- Confirmation id is issued by previewOrder, expires after 10 minutes, is single-use, and is tied to the exact cart through a SHA-256 cart hash.
- Warnings gate: over profile budget, over max_total, or over ₹2,000 requires acknowledgement before a confirmation id is issued.
- placeOrder is idempotent: retrying with the same confirmation id returns the same order with already_placed:true.
- placeOrder re-checks restaurant open state and diet/allergen safety before creating the order.
- Order status is computed from placed_at on read. Only CANCELLED is stored as a user action.
- Another user's order or confirmation looks exactly like a non-existent one.
- MCP whoami remains the only MCP tool until Phase 5.

## Antigravity quota log
- Before Phase 0: 100% left.
- After Phase 0: 97% left.
- After Phase 1: 92% left.
- After Phase 2: 80% left.
- After Phase 3: 67% left.
- After Phase 4: 56% left.
- Phase 4 used 11%, inside the 12% phase limit.
- Keep Cursor Free untouched as backup unless Antigravity quota fails.

## Known issues
- Vercel GitHub App/auto-deploy is not connected. Deploy manually with vercel --prod after every phase.
- MCP Inspector 1.0.9 is a local testing tool only. Do not upgrade it before submission.
- app/layout.tsx title still needs verification: it should say "Twiggy Genie", not "Create Next App".
- Phase 0 checkpoint answers are still owed. Teach briefly before asking; do not block Phase 5 for them.

## Exact next step
Stage and inspect files, commit Phase 4, push, deploy manually with vercel --prod, verify live health, live Phase 2 smoke, and live GET /api/orders/test-id without token returning 401. Then complete the Phase 4 checkpoint before Phase 5.