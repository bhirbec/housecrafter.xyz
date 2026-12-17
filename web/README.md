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

The Agent tab calls `POST /api/agent` on the same origin; `npm run dev` proxies `/api` to the API at `http://127.0.0.1:8787` (`HOUSECRAFTER_API` points it at another instance). Run the API in a second terminal (see [`api/README.md`](../api/README.md)) with the same Clerk instance as the web app and the OpenAI key server-side only:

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

- `/`: the pitch, a link to `/app`, and a header with Home / App / Blog / Credits and the Light / Dark theme.
- `/privacy` and `/terms`: what the app stores and the plain terms, contact `dev@squad33.ai`.
- `/blog` and `/blog/:slug`: the technical blog (`src/blog/`), three articles with Mermaid diagrams; the blog and Mermaid are separate lazy chunks.
- A footer on every page but the editor links Home, App, Blog, Credits, Privacy and Terms; unknown paths get an in-app "Page not found".
- `/credits`: every texture the app ships (from `@housecrafter/textures`) with its ambientCG link, author and CC0 licence.
- `/app`: signed-out visitors get Clerk's sign-in (with its link to sign up). Signed-in users get the editor, with Sign out in its menu. `/sign-in` and `/sign-up` are Clerk's own pages.
- With no key, `/app` says "Clerk is not configured". There is no other way in.
- Sign-in methods are the Clerk application's own (email address + password, no social providers); the code configures none. Its bot protection shows a Cloudflare check during sign-up.
- **Editor layout**, after MilliSketch: signed in, `/app` is the 3D canvas over the whole window and renders no site header, footer or link list (they stay on `/`). Everything floats over the canvas, so nothing that opens resizes it: the top bar (the house menu with New house, Shortcuts, Theme and Sign out; 3D | Plan; Play; Undo/Redo; `?`; theme; panel toggle), the Add launcher, the view tools with the navigation device, and the collapsible Objects · Agent panel, a bottom sheet under 720 px. The view frames the house in the part of the window the panel leaves free (`setViewOffset`). With the panel closed, a selection bar offers Edit, Materials, Frame and Delete. Light and Dark are the `data-theme` tokens in `src/styles.css`; the 3D view's studio colours follow them (`src/scene/palette.ts`).
- **Add launcher** (`src/editor/AddLauncher.tsx`, `src/house/placement.ts`): a tree of categories (Structure, Doors & windows, Roof, Stairs & railings, Kitchen, Bathroom) that opens on click, tap or Enter/Space; arrows move, Enter adds, Esc closes and returns focus. An entry runs the real `add_*` action with defaults in view: a door or window goes on the selected wall or asks for one, a fixture into the room that suits it, outdoor objects in front of the house. The action's refusal is shown in the menu.
- **Objects tab**: an inspector for the selection (Frame, Delete, Deselect; its surfaces with their material; its properties with units, one `update_*` per Apply), then every object by group with a filter, and **Checks** — broken invariants and design gaps (`designWarnings`). Selection is shared both ways: a row selects and outlines the object in the view, gliding it into sight when it is off screen, and a pick in the view opens its group and scrolls to its row; ↑/↓ walk the rows. Every edit runs one action of the domain registry (`src/house/useHouseStore.ts`); Undo and Redo (⌘Z, ⇧⌘Z) step one action or one agent turn.
- **3D view** (`src/scene/buildHouse.ts`): walls are two leaves, each in its own face's material, cut around doors and windows so reveals, wall ends and tops show both finishes; doors are drawn ajar so the opening reads as a hole. Fixtures, columns, railings, chimneys and roofs come from the domain's shared solids. Click selects an object and the surface under the pointer, drawn with an accent outline (faint through what hides it) and tint (`src/scene/selection.ts`); the object under the pointer lightens. Double-click opens that surface's materials. Drag a selected opening along its wall, or a fixture, stair, column, chimney, railing or wall over the plan: each pointer move asks the domain action whether the position is valid (green preview, or a red box and the action's reason), and release applies it or changes nothing. **Plan** looks straight down with roof and ceilings off; **Roof** lifts them off in 3D.
- **Material browser** (`src/editor/MaterialPicker.tsx`), in the Objects tab: thumbnails of only the materials allowed on the picked surface, grouped by category, with counts, chips and search; the one in use is marked and named. Pointing at or focusing a tile previews it on the model, which stays outlined; a click or Enter applies it at once through `apply_material`, one undo step (Undo is offered in place), and the browser stays on the same surface. A search also lists materials that do not fit, and choosing one shows the action's reason. It reads the catalogue (`src/house/materials.ts`), so new materials appear without UI changes.
- The house is saved to `localStorage` under `houseStorageKey(userId)` (`housecrafter:house:<clerk user id>`) after every successful action, so each account in a browser has its own house. A save that cannot be read is kept under `…:unreadable` instead of being overwritten.
- Materials are the real ambientCG textures of `packages/textures` (`src/house/materials.ts`). Surfaces carry UVs in metres (`src/scene/surfaces.ts`), so each map repeats every `tileSizeMeters`; an unset surface is drawn with the same default as in the walk (`defaultMaterial`).
- The texture JPEGs are served at `/textures` by a plugin in `vite.config.ts` in dev, and copied to `dist/textures` by `npm run build`.
- New objects get starting materials through `apply_material`, in the same undo step as the add: brick outdoors, white plaster on wall sides facing a room and on ceilings, oak floors and stairs, ash frames and oak door leaves, clay pantile roofs, porcelain sanitaryware, stone worktops, a brick chimney (`src/house/defaults.ts`).
- **Agent tab** (`src/agent/`), after MilliSketch's chat: a request runs `@housecrafter/agent`'s turn; each round is a `POST /api/agent` with the Clerk session token and each tool call runs through the store's `apply`. One request is one undo step. The composer grows with its text (Enter sends, Shift+Enter writes a line) and shows the selection the agent is told about; Send turns into Stop while it works, with the elapsed time. Each run of edits folds into one activity block (its latest lines stay in sight while it runs; a line selects the object it changed), refusals included. The tab says which of three things is wrong when it cannot run (signed out, API unreachable, no model key) with Check again; a failed request offers Try again, and after the turn the tab adds its own "Not done" line for refusals nothing made good.
- **Navigating the view** (`src/scene/navigation.ts`, MilliSketch's mapping): on a trackpad two fingers orbit (pan in Plan), a pinch or ⌘/Ctrl with two fingers zooms towards the pointer, Shift or Alt with two fingers pans; a mouse's wheel zooms and Shift + wheel pans; left or middle drag orbits, right or Shift drag pans; touch keeps one finger to orbit and two to pinch and pan. Auto guesses the device from the wheel events (`senseDevice`); the view tools' select or `?` names it, kept as `housecrafter-navigation`. The wheel is taken on the canvas alone, so the page never scrolls, zooms or swipes back, and the panels keep their own scroll. Safari's trackpad pinch arrives as `gesture*` events and zooms the same way. Fit, Top, Front and a frame of the selection (F) glide in 0.35 s. Keys: `?` lists every gesture and key; Delete deletes the selection; Home fits the house.
- **Play** (`src/walk/`): ▶ Play drops the character outside the entry door, facing it, with that door open, and walks the same house (`@housecrafter/walk`, loaded on demand); Esc with the mouse free, or Exit, returns to the editor. In development builds the walk handle is on `window.housecrafterWalk`, for browser checks that cannot take pointer lock.

## Not done yet

- Server-side saving.
- Deployment and the production Clerk instance.

Clerk comes from `@clerk/react`, the current name of the deprecated `@clerk/clerk-react`.
