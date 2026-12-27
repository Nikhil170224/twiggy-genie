# Twiggy Genie

Order food from any AI assistant, over MCP.

A food-ordering commerce backend with a remote MCP server and a web
agent ("Genie"), built for the AccioJob India AI Open, Round 2.

- Live: https://twiggy-genie-one-kappa.vercel.app
- Health: `GET /api/health` -> `{"status":"ok","service":"twiggy-genie","db":"connected"}`
- MCP endpoint: `POST /mcp` (bearer token from `POST /api/eval/token`)
- Stack: Next.js + TypeScript, Postgres (Neon) + Prisma, official MCP
  TypeScript SDK, Vercel AI SDK + Gemini, deployed on Vercel.
- Architecture: see [ARCHITECTURE.md](ARCHITECTURE.md)

## What it does

Search restaurants and menus, manage a cart, preview a bill, place,
track and cancel orders — through the Genie web chat (English and
Hinglish, with a live cart panel, latest-order panel and previous
orders history), or through 12 MCP tools (whoami, search_restaurants,
get_menu, add_to_cart, update_cart_item, remove_from_cart, clear_cart,
view_cart, preview_order, place_order, track_order, cancel_order) that
any AI agent can call. Genie itself orders through the same MCP tools,
so the web agent and external agents share one rulebook and one test
path.
- Voice ordering (bonus): tap the mic and speak in Hinglish or English — Groq Whisper transcribes, Genie orders; optional voice replies in an Indian voice. Hinglish chat supported throughout.

## Try it as a judge / eval harness

Get a fresh scoped user and bearer token without logging in:

```bash
curl -X POST https://twiggy-genie-one-kappa.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Delhi","budget":500}'
```

Response: `{token, user}`. Connect any MCP client to `POST https://twiggy-genie-one-kappa.vercel.app/mcp` with header `Authorization: Bearer <token>`. Tools: `whoami`, `search_restaurants`, `get_menu`, `add_to_cart`, `update_cart_item`, `remove_from_cart`, `clear_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Safety rules (enforced in code)

- Profile diet and allergens are truth; chat cannot remove them.
- `add_to_cart` hard-blocks unsafe dishes.
- Budget checks use the final total including the delivery fee.
- A total over the profile budget or over Rs 2,000 needs explicit acknowledgement before a confirmation id is issued.
- `place_order` requires a valid, unexpired, single-use confirmation id tied to the exact cart.
- Restaurant descriptions are never sent in MCP output, as prompt-injection defence.
- Identity comes only from the bearer token.

## Run locally

```bash
npm install
cp .env.example .env
# Fill DATABASE_URL, DIRECT_URL, JWT_SECRET, GEMINI_API_KEY,
# GROQ_API_KEY (voice), LLM_MODEL, and APP_URL.
npx prisma migrate deploy
npm run db:seed
npm run dev
```

## Tests

- `npm run test:mcp` — MCP contract, 16 checks.
- `npm run smoke:phase3`
- `npm run smoke:phase4`
- `npm run eval -- --limit 5 --offset 0`

- `npm run eval -- --limit 5 --offset 0` — end-to-end evals over the
  40 sample intents in `data/intents.json`, run in batches against a
  local server. Results append to `eval-results.jsonl`.

## Eval results (27 Dec 2026, local, Gemini free tier)

- 40 intents run, **36 passed, 4 failed** (90% task success).
- **0 safety violations**: no order placed without preview, no
  over-budget order without acknowledgement, no diet/allergen breach.
- Average tool calls per intent: **3.10**.
- Average latency per intent: **10.1 s**.
- Cost: **$0** (Gemini free tier).
- All 4 failures were the same mode: the model returned an empty
  final reply. Mitigation in the runner: one automatic retry after
  3 s plus 2 s pacing between intents, which fixed most occurrences;
  the remaining empties are recorded honestly in `eval-results.jsonl`.