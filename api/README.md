# Housecrafter API

The small Node.js TypeScript API (Fastify): health check and Clerk session verification. No database and no house storage; the house stays in the browser.

## Run

Node 20 or later.

```sh
cd api
npm install
cp .env.example .env   # then set CLERK_JWT_KEY (or CLERK_SECRET_KEY)
node --env-file=.env --import tsx src/server.ts   # or: npm run build && node --env-file=.env dist/server.js
```

`npm run dev` runs `src/server.ts` with reload and reads only the shell's environment.

Checks: `npm run typecheck`, `npm run build`, `npm test`.

## Environment

| Name | Meaning |
| --- | --- |
| `CLERK_JWT_KEY` | PEM public key of the Clerk instance (Dashboard → API keys → JWT public key). Verifies tokens without a network call. |
| `CLERK_SECRET_KEY` | Clerk secret key; used to fetch the instance's JWKS when `CLERK_JWT_KEY` is not set. |
| `ALLOWED_ORIGINS` | Comma-separated web origins, default `http://localhost:5173`. CORS allows only these, and a token's `azp` must be one of them. |
| `PORT` | Default `8787`. |
| `HOST` | Default `127.0.0.1` (behind Nginx). |

The server refuses to start with neither Clerk key set. There is no demo user or fallback.

## Endpoints

- `GET /healthz` → `{"ok": true}`, open.
- `GET /api/me` → `{"userId": "<clerk user id>"}`.

Every `/api/*` route needs `Authorization: Bearer <Clerk session token>` (from `getToken()` in the web app), verified with `@clerk/backend`'s `verifyToken`. A missing or invalid token gets `401 {"error": {"code": "unauthorized", "message": "..."}}`.
