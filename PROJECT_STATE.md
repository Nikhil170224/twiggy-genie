# Project State — Twiggy Genie

Last updated: 27 Dec 2026 (all phases complete; voice bonus live; final verify + submit today)
Repo: https://github.com/Nikhil170224/twiggy-genie
Live: https://twiggy-genie-one-kappa.vercel.app

## Status
All phases complete and live-verified. Deadline 27 Dec 11:59 PM IST.
Score: 50% project + 50% AI walkthrough (link 1-24h after submit,
48h to take).

## Phase status
- [x] Phase 0 (22 Dec): repo, design lock, skeleton, first deploy.
- [x] Phase 1 (23 Dec): Neon + Prisma 7, seed 120 restaurants / 3,000 dishes. Commit 25cee96.
- [x] Phase 2 (23 Dec): auth, profile, demo guest, eval token, MCP whoami spike. Commit d46befe.
- [x] Phase 3 (23 Dec): commerce core search/menu safety/cart. Commit 6220134.
- [x] Phase 4 (24 Dec): preview/place confirmation flow, warnings gate, simulator, track/cancel. Commit 916586a.
- [x] Phase 5 (24 Dec): full MCP server, 12 tools, contract test, Gemini spike. Commit 6eb4f8f.
- [x] Phase 6 (24-25 Dec): Genie streaming chat over own /mcp, tool chips, cart panel, order polling. Commits 1500c3d + e026195. Live Hinglish order placed.
- [x] Phase 7 (26-27 Dec): polish (latest-order items, refresh feedback, ask before clearing cart), Previous Orders history with fold/unfold, final README, evals. Commits a32ce80, f3a0199, 64f1dfb.
- [x] Phase 8 (27 Dec): final QA fixes by Nikhil — retry-after-error fix, long-chat trim, Previous Orders popup with direct cancel, error dismiss button, voice ordering bonus (Groq Whisper + Indian voice replies), profile-to-chat link. Commits a9dd0e2, 2b8ead9, 9b6461e. Live MCP contract 16/16, live voice verified.

## Test evidence
- Commerce smoke 20/20, confirmation/lifecycle 16/16, MCP contract 16/16.
- Evals: all 40 sample intents, 36 passed (90%), 0 safety violations,
  avg 3.10 tool calls, avg 10.1s latency, $0 (Gemini free tier).
  All 4 failures: empty model reply. See eval-results.jsonl.
- Demo guest: Delhi, veg, no peanut, no dairy, budget Rs 500.

## Known limitation
One restaurant per order (deliberate v1 constraint, like real delivery
apps). Forgot-password is not implemented (no email sending); demo guest
instant signup cover judges. Future work: multi-restaurant split checkout.
Genie asks before clearing a cart on restaurant switch.

## Deploy
Manual `vercel --prod` (auto-deploy off). No secrets in repo.