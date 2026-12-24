# Project State — Twiggy Genie

Last updated: 24 Dec 2026 (Phase 5 done locally, commit/deploy/live verification next)
Repo: https://github.com/Nikhil170224/twiggy-genie
Live: https://twiggy-genie-one-kappa.vercel.app

## Current phase
Phase 5 closeout — full MCP server done locally. Next: commit, push,
manual deploy, live verification, Phase 5 checkpoint. Phase 6 next after
that: Genie streaming chat UI.

## Phase status
- [x] Phase 0 (22 Dec): repo/design/skeleton/context files/first deploy.
- [x] Phase 1 (23 Dec): Neon Postgres + Prisma 7 schema + idempotent seed
  (120 restaurants, 3,000 dishes, dataset IDs kept). Commit 25cee96,
  live-verified, checkpoint complete.
- [x] Phase 2 (23 Dec): signup/login/profile/eval token/demo guest +
  authenticated MCP whoami spike. Commit d46befe, live-verified,
  checkpoint complete.
- [x] Phase 3 (23 Dec): commerce core — restaurant search, menu safety
  marking, one-restaurant cart, ETA, money, diet/allergen hard blocks,
  GET /api/cart. Commit 6220134, live-verified, checkpoint complete.
- [x] Phase 4 (24 Dec): preview/place confirmation flow, warnings gate,
  lifecycle simulator, track/cancel, GET /api/orders/[id].
  Commit 916586a, live-verified, checkpoint complete.
- [x] Phase 5 (24 Dec, started early): full MCP server at /mcp with
  12 tools (8 required + update_cart_item/remove_from_cart/clear_cart +
  whoami), thin wrappers on the commerce core, MCP contract test,
  Gemini agent spike. Done locally, not yet committed/deployed.
- [ ] Phase 6: Genie streaming chat, tool trace, live cart panel,
  multi-turn edits, clarifying question, preview-before-order, Hinglish.
- [ ] Phase 7: eval script (40 intents), README/ARCHITECTURE, regression.
- [ ] Phase 8: final live verification, submit by 27 Dec noon,
  walkthrough mock. Repo + live link due 27 Dec 11:59 PM IST.

## Phase 5 verification (local, 24 Dec night)
- AI SDK pinned exactly: ai@7.1.20, @ai-sdk/mcp@2.0.119,
  @ai-sdk/google@4.0.149. Model: gemini-3.5-flash-lite.
- Env: GEMINI_API_KEY + LLM_MODEL + APP_URL in local .env; on Vercel the
  Gemini key is a Secret (Production only), LLM_MODEL and APP_URL are
  Config. Secret values are never in chat, README, or git.
- First build failed TypeScript in scripts/llm-smoke.ts (MCP client tools
  type not assignable to AI SDK ToolSet). Fixed by hand, zero quota:
  import type ToolSet from "ai" and pass
  tools: tools as unknown as ToolSet. Remember this pattern for Phase 6.
- npm run build: PASS, /mcp in route list.
- npm run lint: clean.
- npm run test:mcp: 16 passed, 0 failed (12 tools listed, whoami,
  search, menu safety marking, add/view cart, unsafe dish blocked with
  ALLERGEN_VIOLATION, warnings gate, acknowledged confirmation,
  place PLACED, idempotent retry, track, idempotent cancel, made-up
  confirmation rejected, cross-user NOT_FOUND, missing auth HTTP 401,
  camelCase restaurantId alias).
- npm run smoke:llm: PASS — Gemini called whoami and search_restaurants
  through our own /mcp and answered from real tool data.
- npm run smoke:phase4: 16/16 PASS. npm run smoke:phase3: 20/20 PASS.
- MCP Inspector 1.0.9 local: connected to http://localhost:3000/mcp with
  a fresh eval token, 12 tools listed, search_restaurants with empty
  input returned 10 restaurants.

## Implementation notes
- MCP tools are thin wrappers: identity only from the bearer token
  (ctx.http?.authInfo?.extra?.userId), fresh user row loaded per call,
  one commerce-core function per tool, no guardrail logic in MCP layer.
- Success returns structuredContent + text JSON. Failure returns
  isError with { error: { code, message, next_action } }.
- Snake_case canonical inputs; camelCase aliases dishId, restaurantId,
  orderId, confirmationId accepted; conflicting values rejected.
- Restaurant description, lat, lng are never returned by any tool.
- Confirmation id: 10-minute expiry, single use, tied to cart hash;
  retry returns already_placed: true. Warnings gate needs
  acknowledge_warnings: true before a confirmation id is issued.
- Order status is computed from placed_at (simulator); only CANCELLED
  is stored. Cross-user order/confirmation access returns NOT_FOUND /
  CONFIRMATION_INVALID, never another user's data.

## Antigravity quota log
100% start -> 97% after Phase 0 -> 92% after Phase 1 -> 80% after
Phase 2 -> 67% after Phase 3 -> 56% after Phase 4 -> 43% after Phase 5.
Phase 5 used 13%, inside its 15% limit. No Phase 5 fix prompt used.
Cursor Free stays untouched as backup. Phase 6 should burn at most
about 18% to finish with at least 25% left.

## Known issues
- Vercel auto-deploy is still off (GitHub App not connected). Deploys
  are manual: vercel --prod.
- MCP Inspector 1.0.9 is a local test tool only; do not upgrade before
  the 27 Dec submission.
- Gemini key on Vercel is Production only, so Preview deployments may
  not have it. Production is the judges' live app.
- app/layout.tsx title still needs verification ("Twiggy Genie", not
  "Create Next App").
- Phase 0 checkpoint answers still owed. Teach briefly before asking;
  do not block Phase 6.

## Exact next step
Stage and inspect (git add . then git status — no .env, no
lib/generated, no secrets), commit Phase 5, push, manual vercel --prod,
verify live /api/health db:"connected", run contract test against live
(APP_URL set to live URL in that terminal only), Inspector live /mcp
lists 12 tools, then Phase 5 checkpoint before Phase 6.