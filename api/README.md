# Housecrafter API

The small Node.js TypeScript API (Fastify): health check, Clerk session verification and the agent's OpenAI proxy. No database and no house storage; the house stays in the browser.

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
| `OPENAI_API_KEY_FILE` | Absolute path of a git-ignored file holding the OpenAI key alone on one line; read at startup. Locally `/Users/<you>/…/housecrafter.xyz/.open-ai.key`. |
| `OPENAI_API_KEY` | The OpenAI key itself, used when `OPENAI_API_KEY_FILE` is not set. Without either, `/api/agent` answers 503. |
| `OPENAI_MODEL` | Default `gpt-5.4-mini`. |
| `OPENAI_REASONING_EFFORT` | Sent as `reasoning_effort` when set; unset, the model's own default (`none` for gpt-5.4-mini). Chat Completions refuses tools with any effort but `none` on gpt-5.6-luna. |
| `OPENAI_MAX_OUTPUT_TOKENS` | Cap on one round's output, reasoning included. Default 8000. |
| `PORT` | Default `8787`. |
| `HOST` | Default `127.0.0.1` (behind Nginx). |

The server refuses to start with neither Clerk key set. There is no demo user or fallback.

## Endpoints

- `GET /healthz` → `{"ok": true}`, open.
- `GET /api/me` → `{"userId": "<clerk user id>"}`.
- `GET /api/agent/status` → `{"available": true|false}`: whether a model key is configured, so the Agent tab can say so before a request.
- `POST /api/agent` → one model round. Body `{"messages": [...], "house": "<summary>", "selection": ["id", ...]}` in the wire format of [`packages/agent`](../packages/agent/README.md); answer `{"message": {"role": "assistant", "content", "toolCalls"?}, "usage": {inputTokens, cachedTokens, outputTokens}}`. The server adds the system prompt and the 38 domain actions as tools (`src/agent-tools.json`, kept in step by `packages/agent`'s `npm run export-tools`), puts the house summary in a last user message so the system prompt, tools and conversation stay one cacheable prefix, and calls OpenAI Chat Completions. Each round's token counts are logged (`agent round`), never its text. A reply cut off at the output cap is answered 502 rather than run. 30 requests per account per 10 minutes (429 with `Retry-After`), 400 on a malformed body, 502 when OpenAI fails; the key never leaves the server, and OpenAI's error text is not logged because it can quote the key.

Every `/api/*` route needs `Authorization: Bearer <Clerk session token>` (from `getToken()` in the web app), verified with `@clerk/backend`'s `verifyToken`. A missing or invalid token gets `401 {"error": {"code": "unauthorized", "message": "..."}}`.
