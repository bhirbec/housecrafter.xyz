# Smoke tests

`site.mjs` checks a running Housecrafter site in headless Chromium (Playwright). It only reads: it never signs in or signs up (Clerk's sign-up has a Cloudflare check, and a manual sign-up is the owner's to do), and it prints no page source, headers or keys.

## Run

```sh
cd smoke-tests
npm install
npx playwright install chromium        # once per machine, if Playwright has no Chromium yet

node site.mjs https://housecrafter.xyz                              # a deployed site
node site.mjs https://housecrafter.xyz --api https://api.example   # and its API
node site.mjs                                                       # default: http://localhost:4173
```

The default URL is a local `vite preview` of `web/`:

```sh
(cd web && npm install && npm run build && npm run preview)   # http://localhost:4173
```

Each check prints `PASS`, `FAIL` or `SKIP` with what it saw. The exit code is 0 when nothing failed, 1 when a check failed and 2 on bad arguments.

## Checks

| # | Check | Passes when |
|---|---|---|
| 1 | HTTPS certificate | For an `https://` URL, `/` loads with no TLS error (expired, wrong host, untrusted). Skipped for `http://`. |
| 2 | Landing page | `/` answers 2xx, its title names Housecrafter, its heading is the pitch, and it links to `/app`. |
| 3 | `/app` sign-in gate | In a fresh browser with no session, `/app` shows Clerk's sign-in, or "Clerk is not configured" for a build without a publishable key, and never the editor. The output says which one. |
| 4 | `/credits` textures | Clicking Credits from `/` lists the ambientCG materials, and every preview image on the page answers 200 with an `image/*` content type, so the build's `textures/` reached the host. |
| 5 | Deep link fallback | `/credits` loaded directly answers 200 HTML and renders the Credits page: the host serves the app for client-side routes. A host that sends `index.html` with a 404 status fails. |
| 6 | API (`--api <url>`) | `GET <api>/healthz` is `{"ok": true}` and `GET <api>/api/me` without a token answers 401. Skipped without `--api`. |
| 7 | No console errors on `/` | Loading `/` logs no `console.error` and throws no uncaught exception. |
