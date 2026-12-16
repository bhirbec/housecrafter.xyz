# Housecrafter

Housecrafter is an AI-agent-assisted 3D house CAD: you design a house — levels, walls, rooms, doors, windows, roof, stairs, kitchen and bathroom fixtures — dressed in real textured materials, then walk through it. The CAD panel and the agent drive the house through the same set of actions, so anything the agent does can be done, inspected and undone by hand. Target: https://housecrafter.xyz (not deployed yet).

## Repository layout

| Path | What it is |
|---|---|
| [`packages/domain`](packages/domain/README.md) | `@housecrafter/domain`, pure TypeScript: the house model (levels, walls, rooms, doors, windows, roofs, stairs, and countertop/sink/washbasin/shower/bathtub fixtures), the action registry shared by the CAD panel and the future agent (each action has a JSON Schema input usable as an agent tool), validation, undo/redo history and the versioned save format. |
| [`packages/textures`](packages/textures/README.md) | `@housecrafter/textures`: 26 curated ambientCG CC0 house materials (1K colour, normal, roughness and some AO maps) with real-world tile sizes, the surface slots each may go on, and [credits](packages/textures/CREDITS.md). |
| [`web`](web/README.md) | The browser app, Vite + React + Three.js: a landing page at `/`, texture credits at `/credits` and the house editor at `/app`, behind a Clerk sign-in. |
| [`api`](api/README.md) | A small Fastify API in TypeScript: `GET /healthz` and `GET /api/me`, which verifies a Clerk session token. No database; the web app does not call it yet. |

Each directory is its own npm project with its own `package-lock.json`; `web` depends on `packages/domain` and `packages/textures` through `file:` links. There is no root `package.json`.

## Run locally

Prerequisites: Node.js 24 with npm 11 (tested with Node 24.14.1, npm 11.11.0), and a Clerk application's publishable key.

```sh
git clone https://github.com/bhirbec/housecrafter.xyz.git
cd housecrafter.xyz/web
npm install
cp .env.example .env.local   # then set VITE_CLERK_PUBLISHABLE_KEY in .env.local
npm run dev                  # http://localhost:5173
```

`VITE_CLERK_PUBLISHABLE_KEY` is the publishable key (`pk_test_…`) of a Clerk application whose allowed origins include `http://localhost:5173`. `.env.local` is git-ignored: never commit a key. Without a key the landing page works and `/app` says "Clerk is not configured". If port 5173 is taken, Vite serves on the next free port and prints it.

The editor does not need the API. To run it anyway (it refuses to start without a Clerk key):

```sh
cd api
npm install
cp .env.example .env   # then set CLERK_JWT_KEY or CLERK_SECRET_KEY in .env
node --env-file=.env --import tsx src/server.ts   # http://127.0.0.1:8787/healthz
```

## Tests and checks

From the repository root:

```sh
(cd packages/domain   && npm install && npm test && npm run typecheck)   # Vitest, 17 tests
(cd packages/textures && npm install && npm test && npm run typecheck)   # Vitest, 5 tests (manifest and assets)
(cd web               && npm install && npm run typecheck && npm run build)   # tsc + Vite production build
(cd api               && npm install && npm test && npm run typecheck)   # Vitest, 11 tests
```

`web` has no unit tests yet.

## What works

- **Domain contract** (`packages/domain`): 26 actions (`add_room`, `update_wall`, `add_door`, `set_roof`, `apply_material`, `list_objects`, `validate_house`, …). Every edit is checked against its input schema and the house invariants in `validate.ts`; a refused edit returns `{ code, message }` and leaves the house untouched. Undo/redo history with grouped steps, `serialize`/`deserialize` save format.
- **Manual CAD in `/app`**: the Objects tab adds, edits and deletes every object type and picks a material per surface slot, each edit running one domain action. New walls, rooms, roofs and stairs start with default materials (brick outside, white plaster inside, oak floors, pantile roofs) in the same undo step. The Three.js view draws walls cut around their doors and windows, room floors, the roof, stairs and fixtures; drag to orbit, click to select. Undo steps back one action; Reset starts over.
- **Per-account local save**: after every successful edit the house is saved in the browser's `localStorage` under `housecrafter:house:<Clerk user id>`, so each account in a browser has its own house.
- **Sign-in**: `/app` is gated by Clerk (`@clerk/react`). The Clerk application uses email address + password, no social providers. A manual sign-up test with a fresh address is still to be done by the owner.
- **Real textures**: 26 ambientCG materials covering every surface slot (walls, floors, ceilings, roofs, door leaves, frames, stairs, fixtures), drawn in the 3D view at their real-world tile size; `/credits` lists each with its source and licence.
- **Play**: the ▶ Play button in `/app` drops the character straight away about 1.75 m outside the ground floor's outdoor door, facing it (with no such door, in front of the house's +z side, facing it), clear of walls, fixtures and stairs; walk in first person at 1.6 m eye height through the opened door. Esc twice or Exit returns to the editor with the house unchanged.
- **API**: `/healthz` and Clerk-verified `/api/me` (`api/`), with tests.

## Not done yet

- The AI agent: the Agent tab is shown as "coming later".
- Redo in the UI (the domain history supports it); server-side saving (the web app does not call the API yet).
- Garden and outdoor ground textures.
- Deployment of the web app and API to housecrafter.xyz, and a production Clerk instance.

## Credits

Textures are from [ambientCG](https://ambientcg.com) by Lennart Demes, released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The per-material list is in [`packages/textures/CREDITS.md`](packages/textures/CREDITS.md) and on the app's `/credits` page.
