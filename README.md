# Housecrafter

Housecrafter is an AI-agent-assisted 3D house CAD: you design a house — levels, walls, rooms, doors, windows, a roof and its chimney, stairs, columns, guardrails and fences, kitchen and bathroom fixtures — dressed in real textured materials, then walk through it. The CAD panel and the agent drive the house through the same set of actions, so anything the agent does can be done, inspected and undone by hand. Target: https://housecrafter.xyz (not deployed yet).

## Repository layout

| Path | What it is |
|---|---|
| [`packages/domain`](packages/domain/README.md) | `@housecrafter/domain`, pure TypeScript: the house model, the action registry shared by the CAD and the agent (each action has a JSON Schema input usable as an agent tool), validation, design checks, the solids every view draws from, undo/redo history and the versioned save format. |
| [`packages/textures`](packages/textures/README.md) | `@housecrafter/textures`: 67 curated ambientCG CC0 house materials (1K colour, normal, roughness and some AO maps, plus a thumbnail) with real-world tile sizes, the surface slots each may go on, the default for each slot, and [credits](packages/textures/CREDITS.md). |
| [`packages/agent`](packages/agent/README.md) | `@housecrafter/agent`: the agent's turn loop, run in the browser on the domain actions. |
| [`packages/walk`](packages/walk/README.md) | `@housecrafter/walk`: the first-person walk of the same house on Marble3, with colliders. |
| [`evals`](evals/README.md) | The evaluation suite: fixture houses, agent cases run through the real loop with the Codex CLI, the metered runtime or a recording, objective checks of the result (roof fit included), screenshots and a scripted walk. Not shipped. |
| [`web`](web/README.md) | The browser app, Vite + React + Three.js: a landing page at `/`, texture credits at `/credits`, a blog, and the house editor at `/app`, behind a Clerk sign-in. |
| [`api`](api/README.md) | A small Fastify API in TypeScript: `GET /healthz`, `GET /api/me`, and the agent's model proxy `POST /api/agent`, behind a Clerk session token. No database. |

Each directory is its own npm project with its own `package-lock.json`; `web` depends on the four packages through `file:` links. There is no root `package.json`.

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

The editor works without the API; the Agent tab needs it (it refuses to start without a Clerk key, and answers 503 on `/api/agent` without an OpenAI key):

```sh
cd api
npm install
cp .env.example .env   # then set CLERK_JWT_KEY or CLERK_SECRET_KEY, and OPENAI_API_KEY_FILE, in .env
node --env-file=.env --import tsx src/server.ts   # http://127.0.0.1:8787/healthz
```

## Tests and checks

From the repository root:

```sh
(cd packages/domain   && npm install && npm test && npm run typecheck)   # Vitest, 84 tests
(cd packages/textures && npm install && npm test && npm run typecheck)   # Vitest, 10 tests (manifest, assets, credits, lookup by words)
(cd packages/agent    && npm install && npm test && npm run typecheck)   # Vitest, 23 tests
(cd packages/walk     && npm install && npm test && npm run typecheck)   # Vitest, 13 tests (collider layout)
(cd api               && npm install && npm test && npm run typecheck)   # Vitest, 26 tests
(cd evals             && npm install && npm test && npm run typecheck)   # Vitest, 19 tests (roof fit of every fixture and plan)
(cd web               && npm install && npm test && npm run build)       # Vitest, 47 tests; tsc + Vite production build
```

## What works

- **Domain contract** (`packages/domain`): 38 actions (`start_from_plan`, `add_room`, `update_wall`, `add_door`, `set_roof`, `add_fixture`, `add_column`, `add_railing`, `add_chimney`, `apply_material`, `apply_material_to_group`, `list_materials`, `validate_house`, …). Doors are placed by the rooms they join and windows by the room they light; the roof rests on the walls with eaves, gable ends in the wall's own material and one ridge per wing of an L or a T. Every edit is checked against its input schema and the house invariants in `validate.ts`; a refused edit returns `{ code, message }` and leaves the house untouched. Doors and windows keep clear of corners, joints and each other; fixtures stay inside their room and off each other. Undo/redo history with grouped steps, `serialize`/`deserialize` save format that still opens older saves.
- **Editor in `/app`**: the 3D canvas fills the window and every control floats over it, after MilliSketch: no site header, footer or link list there, a collapsible Objects · Agent panel, Light and Dark, and MilliSketch's trackpad and mouse navigation (two fingers orbit, pinch zooms, Shift pans; `?` lists it all). A floating Add launcher makes each object with defaults in view; the Objects tab edits and deletes it; a selected object can be dragged in the view, with the domain saying on every move whether the place is valid. Doors and windows cut real openings with reveals. A visual material picker dresses one surface at a time. 3D, Plan and Play show the same house and materials. Undo, Redo, Light and Dark.
- **Agent**: the Agent tab sends a request to the model through the API and runs the tool calls it returns as the same domain actions; one request is one undo step. A whole house starts from one of six plans (`start_from_plan`) and is adapted from there. The loop sends the model back to refused edits and, on a whole-house request, to the gaps it left, the rooms the request named included; the tab lists refusals and what was not done. The runtime model is OpenAI `gpt-5.4-mini` through the API (`OPENAI_MODEL`); how it was chosen and tested is in [`evals/README.md`](evals/README.md).
- **Per-account local save**: after every successful edit the house is saved in the browser's `localStorage` under `housecrafter:house:<Clerk user id>`, so each account in a browser has its own house.
- **Sign-in**: `/app` is gated by Clerk (`@clerk/react`). The Clerk application uses email address + password, no social providers.
- **Real textures**: 67 ambientCG materials covering every surface slot, drawn at their real-world tile size in the editor and the walk; `/credits` lists each with its source, licence and the date it was verified.
- **Play**: the ▶ Play button drops the character about 1.75 m outside the ground floor's outdoor door, facing it (with no such door, in front of the house's +z side), clear of walls, fixtures and stairs; walk in first person at 1.6 m eye height through the opened door, E opens and closes doors, closed doors and windows stop you. Esc twice or Exit returns to the editor with the house unchanged.
- **API**: `/healthz`, Clerk-verified `/api/me`, `/api/agent` and `/api/agent/status` (`api/`), with tests.

## Not done yet

- Server-side saving: the house lives in the browser.
- Garden and outdoor ground textures; bay and roof windows, dormers, shutters, beams, landings, building services (see the PRD's later roadmap).
- Deployment of the web app and API to housecrafter.xyz, and a production Clerk instance.

## Credits

Textures are from [ambientCG](https://ambientcg.com) by Lennart Demes, released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The per-material list is in [`packages/textures/CREDITS.md`](packages/textures/CREDITS.md) and on the app's `/credits` page.
