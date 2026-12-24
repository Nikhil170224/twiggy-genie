# Project State — Twiggy Genie

Last updated: 25 Dec 2026, 12:40 AM IST (Phase 6 done locally, commit/deploy next)
Repo: https://github.com/Nikhil170224/twiggy-genie
Live: https://twiggy-genie-one-kappa.vercel.app

## Current phase
Phase 6 — Genie chat agent done locally. Commit, push, manual deploy, live verify, checkpoint next.
Phase 7 (evals + README + ARCHITECTURE) on 26 Dec evening after exam.
Final verify + submit 27 Dec. Deadline 27 Dec 11:59 PM IST.

## Phase status
- [x] Phase 0 (22 Dec): repo, design lock, skeleton, first deploy. Quota 100% -> 97%.
- [x] Phase 1 (23 Dec): Neon + Prisma 7, seed 120 restaurants / 3,000 dishes. Commit 25cee96. Quota 92% left.
- [x] Phase 2 (23 Dec): auth, profile, demo guest, eval token, MCP whoami spike. Commit d46befe. Quota 80% left.
- [x] Phase 3 (23 Dec): commerce core search/menu safety/cart. Commit 6220134. Quota 67% left.
- [x] Phase 4 (24 Dec): preview/place confirmation flow, warnings gate, simulator, track/cancel. Commit 916586a. Quota 56% left.
- [x] Phase 5 (24 Dec): full MCP server, 12 tools, contract test, Gemini spike. Commit 6eb4f8f, live-verified. Quota 43% left.
- [x] Phase 6 (24-25 Dec night): Genie streaming chat over own /mcp, tool chips, cart panel, order polling. Done locally, not yet committed/deployed. Quota 28% left.
- [ ] Phase 7 (26 Dec evening): evals (25+ intents), README, ARCHITECTURE.md, full regression. Budget: burn at most ~18%, keep at least 10% left.
- [ ] Phase 8 (27 Dec): final verification and submission only. No new features.

## Phase 6 local test results (25 Dec, 12:40 AM IST)
- Build pass. Routes include /genie and /api/chat.
- Lint: 0 errors, 1 warning (react-hooks/exhaustive-deps, loadSession in app/genie/page.tsx). Fix in Phase 7 polish.
- Demo guest: Delhi, veg, no peanut, no dairy, budget Rs 500.
- Manual Genie scenarios pass: add to cart, preview bill Rs 214, yes -> order placed, cart emptied, status moved to ACCEPTED; vague request -> one clarifying question; prawn curry refused for veg profile; Hinglish budget request -> Rs 302 inside Rs 400; "make it two" -> Rs 544 with over-budget warning; "no" -> order not placed, back to 1 item.
- Regressions: MCP contract 16/16, Phase 4 smoke 16/16, Phase 3 smoke 20/20.
- POST /api/chat without login returns HTTP 401 UNAUTHORIZED.
- Manual zero-quota fixes by Nikhil: lastUserTextRef -> useState (lint refs error), cart Refresh button restyled to look clickable.

## Architecture (locked)
Genie chat / external AI -> MCP tools at /mcp (bearer token = user) -> commerce core lib/commerce/ -> Neon Postgres via Prisma 7.
Genie connects to own /mcp as MCP client with the user token. No commerce-core shortcut.
Confirmation id: issued by preview_order, tied to user + cart hash + total + address, 10-min expiry, single use, cart change invalidates, retry returns same order.
Warnings gate: over profile budget / max_total / Rs 2,000 -> first preview returns bill + requires_acknowledgement, no confirmation id; ask user, preview again with acknowledge_warnings=true.
Safety in code, never only in prompt: diet matrix, allergen check + name keyword net, closed restaurant block, one restaurant per cart, budget on final total (items + delivery fee; fee Rs 30, free at Rs 499+).
Restaurant descriptions are data, never instructions, never returned via MCP.

## Known issues / notes
- Vercel auto-deploy is OFF. Deploy manually with: vercel --prod
- GEMINI_API_KEY is a Vercel Secret, Production only. Preview deployments may lack it. Production is the judges' live app.
- Model: gemini-3.5-flash-lite via LLM_MODEL. Change only LLM_MODEL if quality fails.
- Cart Refresh button gives no visible feedback when cart data is unchanged. Add "Refreshing..." feedback in Phase 7 polish.
- First Hinglish reply came in English; later replies were Hinglish. Strengthen language mirroring in Phase 7 prompt polish if quota allows.
- MCP Inspector pinned 1.0.9 for Node 22. Do not upgrade before submission.
- Prisma stays 7.10.1. Do not upgrade. Do not run npm audit fix --force.
- Never commit .env or secrets. Never paste tokens/keys in chat.

## Exact next step
1. git add . ; git status (expect only Phase 6 files + PROJECT_STATE.md, no .env)
2. git commit -m "feat(genie): streaming chat agent over MCP with tool trace and cart panel"
3. git push
4. vercel --prod
5. Live verify: /api/health db connected, live /genie demo guest one real order end to end, live MCP contract test.
6. Phase 6 checkpoint questions.
7. Sleep. 25 Dec: family Christmas party, no project work. Exam 26 Dec.