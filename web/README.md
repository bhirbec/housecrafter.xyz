# Housecrafter web

The browser app: a landing page at `/` and the house editor at `/app`, which needs a Clerk sign-in.

## Run

```sh
cd web
npm install
cp .env.example .env.local   # then set VITE_CLERK_PUBLISHABLE_KEY
npm run dev                  # http://localhost:5173
```

`VITE_CLERK_PUBLISHABLE_KEY` is the publishable key (`pk_test_…` / `pk_live_…`) of the Housecrafter Clerk application, whose allowed origins must include `http://localhost:5173` (and `https://housecrafter.xyz` in production). `.env.local` is git-ignored; never commit a key.

Checks: `npm run typecheck`, `npm test` (Vitest) and `npm run build` (which type-checks first).

### With the agent

The Agent tab calls `POST /api/agent` on the same origin; `npm run dev` proxies `/api` to the API at `http://127.0.0.1:8787`. Run the API in a second terminal (see [`api/README.md`](../api/README.md)) with the same Clerk instance as the web app and the OpenAI key server-side only:

```sh
cd api
npm install
cp .env.example .env   # set CLERK_JWT_KEY (or CLERK_SECRET_KEY) and OPENAI_API_KEY_FILE=/absolute/path/to/.open-ai.key
node --env-file=.env --import tsx src/server.ts
```

The browser holds no model key and there is no `VITE_*` variable for one. Without the API the tab says the API is unreachable; without a key on the API it shows the server's 503.

## Static hosting

`npm run build` writes a static site to `dist/`, to be served from the site root (`https://housecrafter.xyz/`): asset URLs are absolute (`/assets/…`, `/textures/…`, `/favicon.svg`). Set `VITE_CLERK_PUBLISHABLE_KEY` at build time; it is baked into the bundle.

Routing happens in the browser, so **every client route must fall back to `index.html`** with status 200: `/`, `/app`, `/blog`, `/blog/*`, `/credits`, `/privacy`, `/terms`, `/sign-in/*`, `/sign-up/*`, and any unknown path (the app draws its own 404). Files that exist under `dist/` are served as they are. Locally: `npx serve -s dist` or `npm run preview`. On S3 + CloudFront, map 403 and 404 to `/index.html` with response 200.

## What works

- `/`: the pitch, a link to `/app`, and a header with Home / App / Credits.
- `/privacy` and `/terms`: what the app stores and the plain terms, contact `dev@squad33.ai`.
- `/blog` and `/blog/:slug`: the technical blog (`src/blog/`), three articles with Mermaid diagrams; the blog and Mermaid are separate lazy chunks.
- A footer on every page links Home, App, Blog, Credits, Privacy and Terms; unknown paths get an in-app "Page not found".
- `/credits`: every texture the app ships (from `@housecrafter/textures`) with its ambientCG link, author and CC0 licence.
- `/app`: signed-out visitors get Clerk's sign-in (with its link to sign up). Signed-in users get the workspace and a Sign out button in the header. `/sign-in` and `/sign-up` are Clerk's own pages.
- With no key, `/app` says "Clerk is not configured". There is no other way in.
- Sign-in methods are the Clerk application's own (email address + password, no social providers); the code configures none. Its bot protection shows a Cloudflare check during sign-up.
- Workspace: a manual house CAD on `@housecrafter/domain`. Every edit runs one action of the domain registry (`src/house/useHouseStore.ts`), the path the Agent tab will use too. The 3D view (`src/scene/buildHouse.ts`) draws walls cut around their openings, room floors, roof, stairs and fixtures; drag to orbit, click to select. The **Objects** tab adds, edits and deletes objects, shows refused actions as `code message`, and picks materials per surface slot. Undo steps back one action; Reset (confirmed) starts over with one level.
- The house is saved to `localStorage` under `houseStorageKey(userId)` (`housecrafter:house:<clerk user id>`) after every successful action, so each account in a browser has its own house.
- Materials are the real ambientCG textures of `packages/textures` (`src/house/materials.ts`), grouped by category in each slot's picker; a slot no texture covers would offer a labelled flat-colour placeholder (none today). Surfaces carry UVs in metres (`src/scene/surfaces.ts`), so each map repeats every `tileSizeMeters`.
- The texture JPEGs are served at `/textures` by a plugin in `vite.config.ts` in dev, and copied to `dist/textures` by `npm run build`.
- New walls, rooms, roofs and stairs get starting materials through `apply_material`, in the same undo step as the add: brick outdoors, white plaster on wall sides facing a room and on ceilings, oak floors and stairs, ash frames and oak door leaves, clay pantile roofs (`src/house/defaults.ts`).
- Agent tab: a request typed in the tab runs `@housecrafter/agent`'s turn (`src/agent/`): each round is a `POST /api/agent` with the Clerk session token (`getToken()`), and each tool call the model returns runs through the store's `apply`, so it is drawn, saved and undoable like an Objects-tab edit (one undo step per edit). The tab lists every applied edit, refusals as `code message`, and the agent's answer; Stop aborts the request and keeps the edits made so far.
- Play (`src/walk/`): ▶ Play takes a snapshot of the house and shows its ground-floor plan. Hover shows a ghost character, click drops it; spots within 0.3 m of a wall, fixture or stair are refused with a short reason (`placement.ts`). The suggestion is 1.5 m outside the first door that leads outdoors, facing it. The walk (`@housecrafter/walk`, loaded on demand) starts there with the faced door open; Esc with the mouse free, or Exit, disposes it and returns to the editor.

## Not done yet

- Redo, server-side saving.
- Deployment and the production Clerk instance.

Clerk comes from `@clerk/react`, the current name of the deprecated `@clerk/clerk-react`.
