// Photographs saved houses in headless Chromium through web/eval.html, which draws them with the
// editor's own scene builder: `npm run shots -- --out <dir> [--views a,b] <house.json>...`.
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import type { House } from '@housecrafter/domain';

type V3 = [number, number, number];

const WEB = fileURLToPath(new URL('../../web', import.meta.url));
export const ORBIT_VIEWS = ['iso', 'iso-back', 'front', 'back', 'left', 'right', 'low', 'top'];
export const CLOSE_VIEWS = ['eave', 'gable', 'corner'];

/** Cameras standing under the roof's edge, where a gap between the walls and the roof shows. */
function closeUps(house: House): Record<string, { position: V3; target: V3 }> {
  const levels = [...house.levels].sort((a, b) => a.elevation - b.elevation);
  const level = levels.filter((l) => house.walls.some((w) => w.levelId === l.id)).at(-1);
  const walls = house.walls.filter((w) => w.levelId === level?.id);
  if (!level || walls.length === 0) return {};
  const xs = walls.flatMap((w) => [w.start.x, w.end.x]);
  const zs = walls.flatMap((w) => [w.start.z, w.end.z]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const top = level.elevation + Math.max(...walls.map((w) => w.height));
  const eave: V3 = [x0 + 0.3 * (x1 - x0), top, z1];
  const gable: V3 = [x1, top + 0.5, (z0 + z1) / 2];
  const corner: V3 = [x1, top, z1];
  return {
    eave: { target: eave, position: [eave[0] + 1.5, eave[1] - 0.9, eave[2] + 3.2] },
    gable: { target: gable, position: [gable[0] + 6, gable[1] + 0.6, gable[2] + 1.5] },
    corner: { target: corner, position: [corner[0] + 3, corner[1] - 0.5, corner[2] + 3] },
  };
}

export interface ShotOptions {
  out: string;
  views?: string[];
  size?: { width: number; height: number };
}

/** Writes `<out>/<name>-<view>.png` for every house file and view; returns the files written. */
export async function shoot(files: string[], options: ShotOptions): Promise<string[]> {
  const views = options.views ?? [...ORBIT_VIEWS, ...CLOSE_VIEWS, 'plan'];
  mkdirSync(options.out, { recursive: true });
  // web's own Vite, so its config, plugins and the /textures route are the app's.
  const vite = (await import(pathToFileURL(join(WEB, 'node_modules/vite/dist/node/index.js')).href)) as typeof import('vite');
  const server = await vite.createServer({ root: WEB, configFile: join(WEB, 'vite.config.ts'), server: { port: 5241, strictPort: false }, logLevel: 'error' });
  await server.listen();
  const url = server.resolvedUrls!.local[0]!;
  const context = await chromium.launchPersistentContext(process.env.EVAL_BROWSER_PROFILE ?? mkdtempSync(join(tmpdir(), 'housecrafter-eval-')), {
    headless: true,
    viewport: options.size ?? { width: 1280, height: 800 },
    // Software WebGL is slow and drops anisotropy; on a Mac, Metal renders headless (packages/walk/smoke).
    args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const written: string[] = [];
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${url}eval.html`);
    await page.waitForFunction(() => 'evalView' in window);
    for (const file of files) {
      const json = readFileSync(file, 'utf8');
      const close = closeUps(JSON.parse(json) as House);
      const name = basename(file, '.json');
      for (const view of views) {
        if (CLOSE_VIEWS.includes(view) && !close[view]) continue;
        const problem = await page.evaluate(([j, plan]) => window.evalView.show(j as string, plan as boolean), [json, view === 'plan'] as const);
        if (problem) throw new Error(`${file}: ${problem}`);
        const c = close[view];
        await page.evaluate(([v, p, t]) => window.evalView.look(v as string, p as V3 | undefined, t as V3 | undefined), [view === 'plan' ? 'top' : view, c?.position, c?.target] as const);
        await page.evaluate(() => window.evalView.settled());
        const path = join(options.out, `${name}-${view}.png`);
        await page.screenshot({ path });
        written.push(path);
      }
    }
    if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
    await server.close();
  }
  return written;
}

declare global {
  interface Window {
    evalView: { show(json: string, plan?: boolean): string | null; look(view: string, position?: V3, target?: V3): void; settled(): Promise<void> };
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const take = (flag: string) => {
    const i = args.indexOf(flag);
    return i < 0 ? undefined : args.splice(i, 2)[1];
  };
  const out = take('--out');
  const views = take('--views')?.split(',');
  if (!out || args.length === 0) throw new Error('usage: npm run shots -- --out <dir> [--views iso,eave,...] <house.json>...');
  const written = await shoot(args, { out, ...(views ? { views } : {}) });
  console.log(`wrote ${written.length} screenshots to ${out}`);
}
