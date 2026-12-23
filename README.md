# Twiggy Genie

Order food from any AI assistant, over MCP.

Live link: [Twiggy Genie live app](https://twiggy-genie-one-kappa.vercel.app/)

## Run Locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Health check: `GET /api/health` -> `{ "status": "ok", "service": "twiggy-genie" }`.

## Auth and Eval Token

- **Signup / Login / Demo**: Users can create an account at `/signup` (`POST /api/auth/signup`), sign in at `/login` (`POST /api/auth/login`), or start a fresh guest session (`POST /api/auth/demo`). Profile preferences are managed at `/profile` (`GET /api/auth/me`, `PUT /api/profile`).
- **Judges / Eval Token**: Obtain a fresh scoped user and bearer token without logging in:

```bash
curl -X POST https://twiggy-genie-one-kappa.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"non-veg","allergens":["prawn","milk"],"city":"mumbai","budget":500}'
```

Then connect your MCP client to `/mcp` with header `Authorization: Bearer <token>`.

## MCP Connection

_Coming in Phase 5._

## Eval Results

_Coming in Phase 7._

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the system diagram, component table, data model, dataset fields, and locked design rules.
