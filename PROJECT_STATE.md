# Project State — Twiggy Genie

Last updated: 23 Dec 2026 (Phase 0 done, Phase 1 next)
Repo: https://github.com/Nikhil170224/twiggy-genie
Live: https://twiggy-genie-one-kappa.vercel.app

## Current phase
Phase 1 — DB schema + seed (not started).

## Phase status
- [x] Phase 0 (22 Dec): repo/design/skeleton/deploy
- [ ] Phase 1 (23 Dec): DB schema + seed
- [ ] Phase 2 (23 Dec): auth, profile, eval token, MCP spike
- [ ] Phase 3 (24 Dec): commerce core search/menu/cart
- [ ] Phase 4 (24 Dec): guardrails, preview/place, simulator
- [ ] Phase 5 (25 Dec): MCP server full tools + agent spike
- [ ] Phase 6 (25 Dec): Genie agent chat
- [ ] Phase 7 (26 Dec): evals, docs, bonus if green
- [ ] Phase 8 (27 Dec): final verification, submit by noon, walkthrough mock

## Done so far
- Phase plan v2 + quota strategy agreed (22 Dec).
- Next.js 16.5.3 skeleton, dataset in data/, AGENTS.md + ARCHITECTURE.md.
- Build + lint pass. First commit pushed. Vercel production live,
  /api/health verified live.

## Decisions
- Stack: Next.js + TS + Postgres/Prisma + MCP TS SDK + Vercel AI SDK, Vercel deploy.
- Builder: Antigravity primary (free weekly quota), Cursor Free untouched backup.
- Design rules locked in AGENTS.md.

## Quota log (Antigravity weekly % remaining)
- 22 Dec before Phase 0: 100%
- After Phase 0: 97%

## Known issues
- Vercel GitHub App not installed yet, so auto-deploy on push is off.
  Deploy manually with `vercel --prod` until connected.

## Exact next step
Phase 1 prompt pack from Muse (Neon + Prisma schema + seed).
Do not start Phase 1 without the pack.