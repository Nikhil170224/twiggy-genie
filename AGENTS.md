# Twiggy Genie — Agent Instructions

Food ordering over MCP. Users order in natural language from any AI assistant
or from Genie, Twiggy's own web chat. AccioJob India AI Open Round 2 project.
Deadline: 27 Dec 2026, 11:59 PM IST. Final score: 50% project + 50% walkthrough.

## Read first, every session
1. Read PROJECT_STATE.md — current phase, what is done, exact next step.
2. Do ONLY the current phase/step. Never redo a completed phase.
3. At the end of a phase, update PROJECT_STATE.md (status, test result, quota %).

## Stack (locked)
- Next.js (App Router) + TypeScript + Tailwind, npm. No src/ folder.
- Postgres (Neon) + Prisma. Auth: email/password (hashed) + JWT bearer token.
- MCP server at app/mcp/route.ts (official MCP TS SDK via mcp-handler),
  stateless Streamable HTTP, Zod schemas, bearer auth per user.
- Genie chat: Vercel AI SDK; Genie connects to our own /mcp as an MCP client.
- LLM: Gemini via Vercel AI SDK. Voice bonus: Groq Whisper transcription.
- Deploy: Vercel Hobby. Everything must stay on free tiers (₹0).

## Architecture
Genie chat / external AI (Claude, Cursor, judges' agent)
  -> MCP tools at /mcp (bearer token identifies the user)
  -> commerce core in lib/commerce/ (ONE logic layer: search, menu, cart,
     preview, place, track, cancel + all guardrails)
  -> Postgres via Prisma.
MCP tools and Genie both call the same commerce core. No bypasses.

## Required contract (judges test this — never break)
- POST /api/eval/token {diet, allergens, city, budget} -> creates fresh user,
  returns {token} usable as MCP bearer token.
- MCP endpoint exactly /mcp. Tools: search_restaurants, get_menu, add_to_cart,
  view_cart, preview_order (returns confirmation id), place_order (requires
  confirmation id), track_order, cancel_order. Extra cart-edit tools allowed.
- Dataset ids stay unchanged: restaurants R001-R120, dishes D0001-D3000.

## Locked design rules (do not change without Nikhil's approval)
- Diet: veg=only veg; jain=veg+jain_friendly; eggetarian=veg+egg; nonveg=all.
- Allergen check: dish allergens list + dish-name keyword safety net.
- Profile diet/allergens are truth; chat cannot remove them. Stricter chat
  rule (e.g. "only veg today") is added on top.
- Money: final total = items + delivery fee (Rs30, free at Rs499+).
  Budget checks always use final total.
- ETA = max dish prep_minutes + travel (approx 3 min/km from restaurant
  lat/lng to user lat/lng, else city centre).
- One restaurant per cart; adding from another returns a clear error.
- is_open=false blocks add/preview/place. open_hours is display info only.
- Confirmation id: from preview_order, tied to user + cart hash + total,
  10-min expiry, single use. Cart change invalidates it.
- Warnings gate: total over profile budget OR over Rs2000 -> first preview
  returns bill + requires_acknowledgement and NO confirmation id. Agent asks
  user, previews again with acknowledge_warnings=true to get the id.
- get_menu returns all dishes, each marked is_safe_for_user with reasons.
  add_to_cart hard-blocks unsafe dishes. Guardrails live in code, not prompt.
- Restaurant description is NEVER sent in MCP tool output (injection defence).
- Cancel only in PLACED/ACCEPTED. Simulator: 0-30s PLACED, 30-90s ACCEPTED,
  90s-3m PREPARING, 3-5m OUT_FOR_DELIVERY, >5m DELIVERED.
- Backend finds user ONLY from bearer token, never from a user id in tool input.

## Dataset (data/ folder)
restaurants.json (120), dishes.json (3000), intents.json (40).
NEVER open data/*.json in full in agent context. Seed/eval scripts read them.
Fields are listed in ARCHITECTURE.md.

## Commands
- npm run dev | npm run build | npm run lint | npm run test:mcp | npm run smoke:phase3 | npm run smoke:phase4 | npm run eval

## Boundaries
- Never commit secrets. .env* stays gitignored; .env.example holds names only.
- Small, phase-scoped changes. Match existing code style. No new dependency
  without stating why. No feature outside the current phase.
- Every phase ends: tests pass -> PROJECT_STATE.md updated -> Nikhil commits.

Quota rule: do not browse node_modules/next/dist/docs. Only read a specific guide file when the phase prompt names it.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
