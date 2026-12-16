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

Checks: `npm run typecheck` and `npm run build` (which type-checks first).

## What works

- `/`: the pitch, a link to `/app`, and a header with Home / App.
- `/app`: signed-out visitors get Clerk's sign-in (with its link to sign up). Signed-in users get the workspace and a Sign out button in the header. `/sign-in` and `/sign-up` are Clerk's own pages.
- With no key, `/app` says "Clerk is not configured". There is no other way in.
- Sign-in methods are the Clerk application's own (email address + password, no social providers); the code configures none. Its bot protection shows a Cloudflare check during sign-up.
- Workspace: a manual house CAD on `@housecrafter/domain`. Every edit runs one action of the domain registry (`src/house/useHouseStore.ts`), the path the Agent tab will use too. The 3D view (`src/scene/buildHouse.ts`) draws walls cut around their openings, room floors, roof, stairs and fixtures; drag to orbit, click to select. The **Objects** tab adds, edits and deletes objects, shows refused actions as `code message`, and picks materials per surface slot. Undo steps back one action; Reset (confirmed) starts over with one level.
- The house is saved to `localStorage` under `houseStorageKey(userId)` (`housecrafter:house:<clerk user id>`) after every successful action, so each account in a browser has its own house.
- Materials are placeholders: flat colours in `src/house/materials.ts`, behind the `MaterialCatalogue` interface the texture package will implement.

## Not done yet

- Real textures, walk-through, the AI agent, redo, server-side saving.
- Deployment and the production Clerk instance.

Clerk comes from `@clerk/react`, the current name of the deprecated `@clerk/clerk-react`.
