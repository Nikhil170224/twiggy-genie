# Project State — Twiggy Genie

Last updated: 23 Dec 2026 (Phase 1 done locally, Phase 2 next)
Repo: https://github.com/Nikhil170224/twiggy-genie
Live: https://twiggy-genie-one-kappa.vercel.app

## Current phase
Phase 2 — auth, profile, eval token, MCP spike (not started).

## Phase status
- [x] Phase 0 (22 Dec): repo/design/skeleton/deploy
- [x] Phase 1 (23 Dec): DB schema + seed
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
- Neon Postgres connected. Prisma 7.10.1 schema with 8 tables,
  migration 20261223105523_init applied.
- Seed verified twice: exactly 120 restaurants, 3,000 dishes,
  sample IDs R001 and D0001 preserved. Seed is idempotent.
- Local build + lint pass. Local /api/health returns db:"connected".
- Generated Prisma client is ignored by Git and ESLint;
  postinstall regenerates it.

## Decisions
- Stack: Next.js + TS + Postgres/Prisma + MCP TS SDK + Vercel AI SDK, Vercel deploy.
- Builder: Antigravity primary (free weekly quota), Cursor Free untouched backup.
- Design rules locked in AGENTS.md.
- DATABASE_URL is pooled for the app. DIRECT_URL is direct for
  Prisma CLI, migrations, and seed setup.

## Quota log (Antigravity weekly % remaining)
- 22 Dec before Phase 0: 100%
- After Phase 0: 97%
- After Phase 1: 92%

## Known issues
- Vercel GitHub App not installed yet, so auto-deploy on push is off.
  Deploy manually with `vercel --prod` until connected.
- Phase 1 live /api/health still needs verification after deploy.

## Exact next step
Commit and push Phase 1, deploy with `vercel --prod`, verify live
/api/health shows db:"connected", answer Phase 1 checkpoint
questions, then Phase 2 prompt pack from Muse.