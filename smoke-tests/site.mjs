#!/usr/bin/env node
// Smoke test of a deployed Housecrafter site: node site.mjs [baseUrl] [--api <url>]
// Read-only: it never signs in or signs up, and prints no page source or headers.
import { chromium } from "playwright";

const USAGE = "usage: node site.mjs [baseUrl] [--api <url>]   (baseUrl defaults to http://localhost:4173)";
const TIMEOUT = 20_000;

function parseArgs(argv) {
  let base = "http://localhost:4173";
  let api = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--api") {
      api = argv[++i];
      if (!api) throw new Error("--api needs a URL");
    } else if (arg.startsWith("--api=")) {
      api = arg.slice("--api=".length);
    } else if (arg === "-h" || arg === "--help") {
      console.log(USAGE);
      process.exit(0);
    } else if (arg.startsWith("-")) {
      throw new Error(`unknown option ${arg}`);
    } else {
      base = arg;
    }
  }
  return { base: new URL(base).origin, api: api && new URL(api).href.replace(/\/$/, "") };
}

let args;
try {
  args = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(`${error.message}\n${USAGE}`);
  process.exit(2);
}
const { base, api } = args;

const results = [];
async function check(name, fn) {
  try {
    const detail = await fn();
    if (detail?.skip) {
      results.push("SKIP");
      console.log(`SKIP  ${name} — ${detail.skip}`);
    } else {
      results.push("PASS");
      console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
    }
  } catch (error) {
    results.push("FAIL");
    console.log(`FAIL  ${name} — ${String(error.message ?? error).split("\n")[0]}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

console.log(`Housecrafter smoke test of ${base}${api ? ` (API ${api})` : ""}\n`);

const browser = await chromium.launch({ headless: true });
try {
  // A fresh context per page, so nothing (cookies, a Clerk session) carries over between checks.
  const newPage = async () => (await browser.newContext()).newPage();

  const home = await newPage();
  const consoleErrors = [];
  home.on("console", (msg) => msg.type() === "error" && consoleErrors.push(msg.text()));
  home.on("pageerror", (error) => consoleErrors.push(error.message));
  let homeLoad;
  try {
    homeLoad = { response: await home.goto(`${base}/`, { waitUntil: "load", timeout: TIMEOUT }) };
  } catch (error) {
    homeLoad = { error };
  }

  await check("1 HTTPS certificate", async () => {
    if (new URL(base).protocol !== "https:") return { skip: "the URL is not https" };
    if (homeLoad.error) throw homeLoad.error;
    return "the page loaded over TLS without certificate errors";
  });

  await check("2 Landing page", async () => {
    if (homeLoad.error) throw homeLoad.error;
    assert(homeLoad.response?.ok(), `/ answered HTTP ${homeLoad.response?.status()}`);
    const h1 = home.locator("h1").first();
    await h1.waitFor({ timeout: TIMEOUT });
    const pitch = (await h1.innerText()).trim();
    assert(/house/i.test(pitch), `the heading "${pitch}" is not the Housecrafter pitch`);
    assert(/housecrafter/i.test(await home.title()), "the page title does not name Housecrafter");
    assert((await home.locator('a[href="/app"]').count()) > 0, "no link to /app");
    return `"${pitch}", links to /app`;
  });

  await check("3 /app sign-in gate", async () => {
    const page = await newPage();
    const response = await page.goto(`${base}/app`, { waitUntil: "load", timeout: TIMEOUT });
    assert(response?.ok(), `/app answered HTTP ${response?.status()}`);
    const signIn = page.locator(".cl-signIn-root, .cl-rootBox");
    const notConfigured = page.getByRole("heading", { name: "Clerk is not configured" });
    const editor = page.locator(".workspace");
    await signIn.or(notConfigured).or(editor).first().waitFor({ timeout: TIMEOUT });
    // Give a signed-in redirect or a late editor render a moment to show before judging.
    await page.waitForTimeout(1000);
    assert((await editor.count()) === 0, "the editor is shown without a session");
    if (await signIn.count()) return "Clerk's sign-in is shown, not the editor";
    if (await notConfigured.count()) return 'the "Clerk is not configured" message is shown (the build has no Clerk key)';
    throw new Error("neither the sign-in nor the not-configured message is shown");
  });

  await check("4 /credits textures", async () => {
    // Reached by clicking the nav link from /, so it exercises client-side routing; check 5 loads it directly.
    if (homeLoad.error) throw homeLoad.error;
    await home.getByRole("link", { name: "Credits" }).first().click({ timeout: TIMEOUT });
    await home.waitForURL(`${base}/credits`, { timeout: TIMEOUT });
    const rows = home.locator("tr[data-material]");
    await rows.first().waitFor({ timeout: TIMEOUT });
    const count = await rows.count();
    assert(/ambientCG/.test(await home.locator("section.credits").innerText()), "the page does not credit ambientCG");
    const srcs = await home.locator("tr[data-material] img").evaluateAll((imgs) => imgs.map((img) => img.src));
    assert(srcs.length > 0, "no texture preview images");
    const bad = [];
    for (const src of srcs) {
      const response = await home.request.get(src, { timeout: TIMEOUT });
      const type = response.headers()["content-type"] ?? "";
      if (response.status() !== 200 || !type.startsWith("image/")) bad.push(`${new URL(src).pathname} → ${response.status()} ${type}`);
    }
    assert(bad.length === 0, `${bad.length}/${srcs.length} texture images failed: ${bad.slice(0, 3).join(", ")}`);
    return `${count} ambientCG materials listed, ${srcs.length}/${srcs.length} texture images return 200 image/*`;
  });

  await check("5 Deep link fallback", async () => {
    const page = await newPage();
    const response = await page.goto(`${base}/credits`, { waitUntil: "load", timeout: TIMEOUT });
    assert(response?.status() === 200, `/credits answered HTTP ${response?.status()}, not 200`);
    assert((response.headers()["content-type"] ?? "").startsWith("text/html"), "/credits is not HTML");
    await page.getByRole("heading", { name: "Credits" }).waitFor({ timeout: TIMEOUT });
    return "/credits loaded directly answers 200 and renders the Credits page";
  });

  await check("6 API", async () => {
    if (!api) return { skip: "no --api given" };
    const health = await fetch(`${api}/healthz`, { signal: AbortSignal.timeout(TIMEOUT) });
    assert(health.status === 200, `/healthz answered HTTP ${health.status}`);
    const body = await health.json();
    assert(body?.ok === true, `/healthz returned ${JSON.stringify(body)}, not {"ok":true}`);
    const me = await fetch(`${api}/api/me`, { signal: AbortSignal.timeout(TIMEOUT) });
    assert(me.status === 401, `/api/me without a token answered HTTP ${me.status}, not 401`);
    return '/healthz is {"ok":true}, /api/me without a token is 401';
  });

  await check("7 No console errors on /", async () => {
    if (homeLoad.error) throw homeLoad.error;
    assert(consoleErrors.length === 0, `${consoleErrors.length} error(s), first: ${consoleErrors[0]?.slice(0, 200)}`);
    return "none";
  });
} finally {
  await browser.close();
}

const failed = results.filter((r) => r === "FAIL").length;
const passed = results.filter((r) => r === "PASS").length;
const skipped = results.filter((r) => r === "SKIP").length;
console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
process.exit(failed ? 1 : 0);
