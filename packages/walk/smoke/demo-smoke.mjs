// Headless smoke of the demo page: it loads without errors, a wall stops the player, a closed door
// stops it, E opens the door and the player walks through. Positions are in the sample house's metres.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const demo = fileURLToPath(new URL('../demo', import.meta.url));
const server = await createServer({ root: demo, configFile: join(demo, 'vite.config.ts'), server: { port: 0 }, logLevel: 'warn' });
await server.listen();
const url = server.resolvedUrls.local[0];

const profile = process.env.WALK_SMOKE_PROFILE ?? mkdtempSync(join(tmpdir(), 'walk-smoke-'));
const context = await chromium.launchPersistentContext(profile, {
  headless: true,
  viewport: { width: 1280, height: 720 },
  // Software WebGL runs this scene at about 1 fps; on a Mac, Metal gives real frame rates headless.
  args:
    process.platform === 'darwin'
      ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = context.pages()[0] ?? (await context.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failures++;
};

// Walks from `from` along `dir` until the player has gone `far` metres or stops moving: a slow
// frame rate slows the simulation down, so time alone says nothing.
const walkUntil = async (from, dir, far = 3) => {
  await page.evaluate(([p, d]) => {
    window.walk.teleport(p);
    window.walk.steer(d);
  }, [from, dir]);
  const start = Date.now();
  let last = null;
  let still = 0;
  while (Date.now() - start < 30_000) {
    await page.waitForTimeout(250);
    const p = await page.evaluate(() => window.walk.position());
    if (Math.hypot(p.x - from.x, p.z - from.z) >= far) break;
    still = last && Math.hypot(p.x - last.x, p.z - last.z) < 0.002 ? still + 1 : 0;
    if (still >= 4) break;
    last = p;
  }
  return page.evaluate(() => {
    window.walk.steer(null);
    return window.walk.position();
  });
};

try {
  await page.goto(url);
  await page.waitForFunction(() => window.walk && !window.walk.fps.paused, null, { timeout: 60_000 });
  await page.waitForTimeout(500);
  check('page loads without errors', errors.length === 0, errors.join(' | '));
  if (process.env.WALK_SMOKE_SCREENSHOT) await page.screenshot({ path: process.env.WALK_SMOKE_SCREENSHOT });

  // wall_6 runs along x = 0, 0.2 thick: its inner face is x = 0.1, the capsule radius 0.3.
  let p = await walkUntil({ x: 1, z: 2 }, { x: -1, z: 0 });
  check('wall blocks the player', p.x > 0.3 && p.x < 0.6, `x=${p.x.toFixed(3)}`);

  // The door is on wall_7 at x = 4 (0.12 thick), z 1.5–2.4.
  p = await walkUntil({ x: 3, z: 1.95 }, { x: 1, z: 0 });
  check('closed door blocks the player', p.x < 3.7 && p.x > 3.4, `x=${p.x.toFixed(3)}`);

  await page.keyboard.press('KeyE');
  const open = await page.evaluate(() => window.walk.doors[0].open);
  check('E opens the door', open === true);
  p = await walkUntil({ x: 3, z: 1.95 }, { x: 1, z: 0 });
  check('open door lets the player through', p.x > 4.5, `x=${p.x.toFixed(3)}`);

  await page.evaluate(() => window.walk.teleport({ x: 5, z: 1.95 }));
  await page.waitForTimeout(200);
  await page.keyboard.press('KeyE');
  const closed = await page.evaluate(() => !window.walk.doors[0].open);
  check('E closes the door again', closed);
  p = await walkUntil({ x: 5, z: 1.95 }, { x: -1, z: 0 });
  check('closed door blocks from the other side', p.x > 4.3 && p.x < 4.6, `x=${p.x.toFixed(3)}`);

  await page.evaluate(() => window.walk.dispose());
  check('dispose leaves no errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('smoke ran to the end', false, String(e));
} finally {
  await context.close();
  await server.close();
}
console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
