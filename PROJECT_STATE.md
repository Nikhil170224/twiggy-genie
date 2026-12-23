# Project State — Twiggy Genie

Last updated: 23 Dec 2026 (Phase 2 done locally, commit/deploy/live verification next)
Repo: https://github.com/Nikhil170224/twiggy-genie
Live: https://twiggy-genie-one-kappa.vercel.app

## Current phase
Phase 2 closeout — commit, push, deploy, and verify live.
Next build phase: Phase 3 — commerce core (restaurant search, menu safety marking, cart, ETA, money).

## Phase status
- [done] Phase 0 — Next.js skeleton, dataset, architecture/context files, first Vercel deploy.
- [done] Phase 1 — Neon Postgres, Prisma schema, migration, idempotent seed, live health DB check.
  - Commit: 25cee96
  - Seed verified twice: 120 restaurants, 3,000 dishes.
  - Dataset IDs preserved, including R001 and D0001.
  - Live /api/health verified with db: "connected".
- [done locally] Phase 2 — signup, login, demo guest, profile, eval token, authenticated MCP whoami spike.
  - Packages: bcryptjs 3.0.3, jose 6.3.1, zod 4.6.7, mcp-handler 2.6.0, @modelcontextprotocol/server 2.6.0.
  - Build passed and lint is clean.
  - Phase 2 smoke test passed 12/12.
  - Demo guest login and profile saving verified locally.
  - MCP Inspector 1.0.9 connected to http://localhost:3000/mcp using an eval token.
  - whoami returned Mumbai, nonveg, allergens shellfish and dairy, default_budget 500, is_eval_user true.
- [next] Phase 3 — commerce core.
- [pending] Phase 4 — guardrails, preview/place confirmation flow, order lifecycle, simulator, track/cancel.
- [pending] Phase 5 — full MCP ordering tools and agent spike.
- [pending] Phase 6 — Genie streaming chat, tool trace, live cart panel.
- [pending] Phase 7 — evals, README/ARCHITECTURE completion, regression, bonus only if core is green.
- [pending] Phase 8 — final verification, submission, walkthrough mock.

## Locked rules
- MCP endpoint is exactly /mcp.
- Judges obtain a token from POST /api/eval/token and use it as the MCP bearer token.
- Backend identity comes only from the verified token, never from a client-sent user id.
- Profile diet and allergens are the source of truth.
- Restaurant descriptions are data, never instructions, and are not returned by MCP tools.
- Money is integer rupees. Budget checks use final total including delivery fee.
- One restaurant per cart.
- Closed restaurants cannot take orders.
- place_order requires a valid confirmation id from preview_order.

## Antigravity quota log
- Before Phase 0: 100% left
- After Phase 0: 97% left
- After Phase 1: 92% left
- After Phase 2: 80% left

## Known issues
- Vercel GitHub App/auto-deploy is still not connected. Deploy manually with `vercel --prod`.
- MCP Inspector 1.0.9 is a local testing tool only. It is deprecated from 1 Jan 2027, after the submission deadline, and is not shipped with the app.
- app/layout.tsx title still needs verification.

## Exact next step
Commit and push Phase 2, deploy with `vercel --prod`, verify live health/demo/eval-token/MCP whoami, answer Phase 2 checkpoint questions, then prepare Phase 3.