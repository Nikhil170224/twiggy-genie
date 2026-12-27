# Architecture — Twiggy Genie

Food ordering over MCP. Users order in natural language from any AI assistant or from Genie, Twiggy's own web chat.

## System Diagram

```
┌─────────────────────────┐      ┌──────────────────────────────┐
│  Genie Web Chat         │      │  External AI Clients         │
│  (Vercel AI SDK)        │      │  (Claude, Cursor, judges)    │
└───────────┬─────────────┘      └──────────────┬───────────────┘
            │ MCP client (Streamable HTTP)      │ MCP client (Streamable HTTP)
            │ Authorization: Bearer <JWT>       │ Authorization: Bearer <JWT>
            └──────────────────┬────────────────┘
                               ▼
                 ┌──────────────────────────┐
                 │  MCP Server              │
                 │  app/mcp/route.ts        │
                 │  (stateless, Zod-typed)  │
                 └─────────────┬────────────┘
                               │ calls
                               ▼
                 ┌──────────────────────────┐
                 │  Commerce Core           │
                 │  lib/commerce/           │
                 │  (single logic layer +   │
                 │   all guardrails)        │
                 └─────────────┬────────────┘
                               │ Prisma ORM
                               ▼
                 ┌──────────────────────────┐
                 │  PostgreSQL (Neon)       │
                 └──────────────────────────┘
```

Eval harness / judges obtain a fresh scoped user via `POST /api/eval/token` (`{diet, allergens, city, budget}` -> `{token}`), then call `/mcp` with that bearer token.

## Components

| Component | Path / Tech | How | Why |
|---|---|---|---|
| **Web App & API** | Next.js (App Router), TypeScript, Tailwind | Serves landing page, health endpoint, auth/eval routes, Genie chat, and `/mcp` route handler (no `src/` folder). | Single deployable unit on Vercel Hobby free tier. |
| **MCP Server** | `app/mcp/route.ts` (official MCP TS SDK via `mcp-handler`) | Stateless Streamable HTTP endpoint with Zod schemas and per-user bearer JWT auth. Exposes `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` (plus optional cart-edit tools). | Standardizes tool access so Genie and any external AI client share the exact same contract. |
| **Commerce Core** | `lib/commerce/` | Single shared TypeScript module implementing search, menu, cart, preview, place, track, cancel, pricing, ETA, order simulator, and all safety/budget guardrails. | Ensures zero bypasses and consistent enforcement in code (not prompts) across MCP and Genie. |
| **Auth & Eval Token** | Email/password (hashed) + JWT bearer token; `POST /api/eval/token` | Verifies JWT to derive user identity strictly from the bearer token (never from tool input). Eval route provisions a fresh user with given diet, allergens, city, and budget. | Isolates user data, supports automated judge testing, and prevents impersonation. |
| **Genie Chat** | Vercel AI SDK | Web chat UI + server route connecting to our own `/mcp` as an MCP client. Gemini via Vercel AI SDK; voice ordering bonus uses Groq Whisper (`POST /api/transcribe`) for speech-in and browser `speechSynthesis` for speech-out. | Dogfoods the MCP server directly while staying within free-tier LLM limits. |
| **Database** | PostgreSQL (Neon) + Prisma | Stores users, catalog (restaurants & dishes), carts, confirmations, and orders. | Free-tier serverless Postgres with typed schema and migrations. |
| **Voice** | Browser MediaRecorder + Groq Whisper | Mic recording in browser -> `POST /api/transcribe` -> Groq Whisper (Hinglish) -> transcript sent as a normal Genie message; silence auto-stop 3s. | Adds Hinglish/English voice ordering and optional voice replies. |

## Data Model Tables

Relational schema in Postgres via Prisma:

| Table | Purpose & Key Columns |
|---|---|
| `users` | Account credentials and profile truth: `id`, `email`, `password_hash`, `diet`, `allergens`, `city`, `lat`, `lng`, `budget`, `created_at`. |
| `restaurants` | Seeded catalog (`R001`–`R120`): `id`, `name`, `city`, `cuisine`, `rating`, `lat`, `lng`, `is_open`, `open_hours`, `description` (never returned in MCP output). |
| `dishes` | Seeded menu items (`D0001`–`D3000`): `id`, `restaurant_id`, `name`, `category`, `price`, `diet_type`, `jain_friendly`, `allergens`, `prep_minutes`, `description`. |
| `carts` | Active single-restaurant cart per user: `id`, `user_id` (unique), `restaurant_id`, `updated_at`. |
| `cart_items` | Line items in a cart: `id`, `cart_id`, `dish_id`, `quantity`. |
| `order_confirmations` | Single-use preview tokens: `id`, `user_id`, `cart_hash`, `total`, `expires_at` (10 min), `used_at`, `created_at`. |
| `orders` | Placed orders: `id`, `user_id`, `restaurant_id`, `status`, `subtotal`, `delivery_fee`, `total`, `eta_minutes`, `placed_at`, `cancelled_at`. |
| `order_items` | Immutable snapshot of ordered dishes: `id`, `order_id`, `dish_id`, `dish_name`, `unit_price`, `quantity`. |

## Dataset Field Lists (`data/`)

> Note: `data/*.json` files are not opened directly in agent context.

- **`data/restaurants.json` (120 records, IDs `R001`–`R120`)**
  - Confirmed fields: `id`, `name`, `city`, `cuisine`, `rating`, `lat`, `lng`, `is_open`, `open_hours`, `description` (stored in DB, **never** sent in MCP output).
- **`data/dishes.json` (3,000 records, IDs `D0001`–`D3000`)**
  - Confirmed fields: `id`, `restaurant_id`, `name`, `category`, `price`, `diet_type`, `jain_friendly`, `allergens`, `prep_minutes`, `description`.
- **`data/intents.json` (40 records)**
  - Natural-language evaluation intents used by the eval suite.

## Locked Design Rules

- **Diet rules**: `veg` = only veg; `jain` = veg + `jain_friendly`; `eggetarian` = veg + egg; `nonveg` = all.
- **Allergen check**: dish `allergens` list + dish-name keyword safety net.
- **Profile as source of truth**: profile diet/allergens cannot be removed by chat. Stricter chat rules (e.g., "only veg today") are layered on top.
- **Pricing & budget**: final total = items subtotal + delivery fee (₹30, free at ₹499+). Budget checks always use the final total.
- **ETA**: max dish `prep_minutes` + travel (~3 min/km from restaurant `lat`/`lng` to user `lat`/`lng`, else city centre).
- **Single restaurant per cart**: adding a dish from a different restaurant returns a clear error.
- **Restaurant availability**: `is_open=false` blocks add/preview/place. `open_hours` is display info only.
- **Confirmation ID**: returned by `preview_order`, tied to user + cart hash + total, 10-minute expiry, single use. Any cart change invalidates it.
- **Warnings gate**: if final total exceeds profile budget OR exceeds ₹2,000, the first `preview_order` returns the bill + `requires_acknowledgement` and **NO** confirmation id. The agent asks the user, then calls `preview_order` again with `acknowledge_warnings=true` to obtain the confirmation id.
- **Safe menu & hard blocks**: `get_menu` returns all dishes, each marked `is_safe_for_user` with reasons. `add_to_cart` hard-blocks unsafe dishes. Guardrails live in code, not prompts.
- **Prompt-injection defence**: restaurant `description` is **never** sent in MCP tool output.
- **Order lifecycle & cancellation**: cancel allowed only in `PLACED` or `ACCEPTED`. Simulator timeline:
  - `0–30s`: `PLACED`
  - `30–90s`: `ACCEPTED`
  - `90s–3m`: `PREPARING`
  - `3–5m`: `OUT_FOR_DELIVERY`
  - `>5m`: `DELIVERED`
- **Identity & auth**: backend resolves user **only** from the bearer JWT token, never from a user id in tool input.
- **Contract**: `POST /api/eval/token {diet, allergens, city, budget}` -> `{token}`; MCP endpoint at exactly `/mcp`; dataset IDs unchanged (`R001`–`R120`, `D0001`–`D3000`).

## Trade-offs

- One restaurant per order (deliberate v1 constraint, like real delivery apps): one delivery fee, one ETA, one lifecycle; multi-restaurant split checkout is future work.
- Confirmation id in code, not prompt: preview issues a single-use id tied to the exact cart hash; the model cannot place an order the user did not see.
- Guardrails in the commerce core, not the prompt: every client (Genie, judges, external AI) gets identical safety.
- Stateless MCP with per-user bearer tokens: any MCP client can connect; no session state to leak between users.
- Order status via simulator from placed_at: deterministic lifecycle without background workers on free tier.
- Polling instead of WebSocket push for live status: simpler and reliable on serverless free tier.
- Free-tier stack end to end (Vercel, Neon, Gemini, Groq): Rs 0 running cost, at the price of rate limits.
