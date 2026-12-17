// Walks a saved house in headless Chromium through the app's own Play (web/eval-walk.html): dropped
// where Play drops the character, it goes door by door to every ground-floor room, opening each door
// as a person would with E, and reports the rooms it could not walk into.
//   npm run walk -- --out <dir> <house.json>...
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, type Page } from 'playwright';
import { boundaries, roomPolygon, type House, type Id, type Point2 } from '@housecrafter/domain';

const WEB = fileURLToPath(new URL('../../web', import.meta.url));
/** How far from a door's wall face the walker lines up before going through. */
const APPROACH = 0.75;

interface Passage {
  doorId: Id;
  /** The rooms either side (null: outdoors). */
  a: Id | null;
  b: Id | null;
  centre: Point2;
  /** Unit normal pointing from `a`'s side to `b`'s side. */
  normal: Point2;
  reach: number;
  width: number;
}

export interface WalkReport {
  house: string;
  spot: { x: number; z: number; doorId: string | null };
  rooms: number;
  reached: string[];
  unreached: string[];
  /** Doors narrower than the walker can pass, by the walk itself. */
  blocked: string[];
  seconds: number;
}

function passages(house: House): Passage[] {
  const ground = [...house.levels].sort((p, q) => p.elevation - q.elevation)[0]!.id;
  const sides = new Map(boundaries(house).map((b) => [b.wall.id, b.sides]));
  return house.openings.flatMap((o) => {
    const wall = house.walls.find((w) => w.id === o.wallId);
    const s = sides.get(o.wallId);
    if (o.kind !== 'door' || !wall || wall.levelId !== ground || !s) return [];
    const len = Math.hypot(wall.end.x - wall.start.x, wall.end.z - wall.start.z);
    const u = { x: (wall.end.x - wall.start.x) / len, z: (wall.end.z - wall.start.z) / len };
    const along = o.offset + o.width / 2;
    // A wall's left is `a`, its right `b`: right of start→end is (-u.z, u.x).
    return [{ doorId: o.id, a: s[0], b: s[1], centre: { x: wall.start.x + u.x * along, z: wall.start.z + u.z * along }, normal: { x: -u.z, z: u.x }, reach: wall.thickness / 2 + APPROACH, width: o.width }];
  });
}

const centreOf = (house: House, roomId: Id): Point2 => {
  const poly = roomPolygon(house, house.rooms.find((r) => r.id === roomId)!) ?? [];
  return { x: poly.reduce((s, p) => s + p.x, 0) / poly.length, z: poly.reduce((s, p) => s + p.z, 0) / poly.length };
};

type Handle = { position(): { x: number; y: number; z: number }; steer(d: Point2 | null): void; doors: { id: string; setOpen(open: boolean): boolean }[] };
declare global {
  interface Window {
    evalWalk: { start(json: string): Promise<{ spot?: WalkReport['spot']; error?: string }> };
    housecrafterWalk: Handle;
  }
}

/** Steers the walker to `target`; false when it stops short (a wall, a door too narrow, a fixture). */
async function walkTo(page: Page, target: Point2): Promise<boolean> {
  let last: Point2 | null = null;
  let still = 0;
  for (let i = 0; i < 400; i++) {
    const p = await page.evaluate((t) => {
      const w = window.housecrafterWalk;
      const at = w.position();
      const d = { x: t.x - at.x, z: t.z - at.z };
      const dist = Math.hypot(d.x, d.z);
      w.steer(dist < 0.2 ? null : { x: d.x / dist, z: d.z / dist });
      return { x: at.x, z: at.z, dist };
    }, target);
    if (p.dist < 0.2) return true;
    still = last && Math.hypot(p.x - last.x, p.z - last.z) < 0.004 ? still + 1 : 0;
    if (still >= 12) break;
    last = p;
    await page.waitForTimeout(60);
  }
  await page.evaluate(() => window.housecrafterWalk.steer(null));
  return false;
}

async function tour(page: Page, house: House, file: string, out: string): Promise<WalkReport> {
  const began = Date.now();
  const json = readFileSync(file, 'utf8');
  const started = await page.evaluate((j) => window.evalWalk.start(j), json);
  if (!started.spot) throw new Error(`${file}: ${started.error}`);
  await page.waitForFunction(() => window.housecrafterWalk !== undefined, null, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const name = basename(file, '.json');
  const all = passages(house);
  const ground = [...house.levels].sort((p, q) => p.elevation - q.elevation)[0]!.id;
  const rooms = house.rooms.filter((r) => r.levelId === ground);
  const reached = new Set<Id>();
  const blocked = new Set<string>();
  let shots = 0;

  /** Goes through `p` from the side of `from`; true once on the other side. */
  const through = async (p: Passage, from: Id | null): Promise<boolean> => {
    const sign = from === p.a ? 1 : -1;
    const near = { x: p.centre.x - p.normal.x * p.reach * sign, z: p.centre.z - p.normal.z * p.reach * sign };
    const far = { x: p.centre.x + p.normal.x * p.reach * sign, z: p.centre.z + p.normal.z * p.reach * sign };
    if (!(await walkTo(page, near))) return false;
    await page.evaluate((id) => window.housecrafterWalk.doors.find((d) => d.id === id)?.setOpen(true), p.doorId);
    if (await walkTo(page, far)) return true;
    blocked.add(`${p.doorId} (${p.width} m)`);
    await walkTo(page, near);
    return false;
  };

  const visit = async (room: Id | null): Promise<void> => {
    for (const p of all) {
      const next = p.a === room ? p.b : p.b === room ? p.a : undefined;
      if (next === undefined || next === null || reached.has(next)) continue;
      if (room !== null) await walkTo(page, centreOf(house, room));
      if (!(await through(p, room))) continue;
      reached.add(next);
      await walkTo(page, centreOf(house, next));
      if (shots++ < 4) await page.screenshot({ path: join(out, `${name}-walk-${house.rooms.find((r) => r.id === next)!.name.replace(/\W+/g, '-').toLowerCase()}.png`) });
      await visit(next);
      // Back out the way it came, to carry on from the room before.
      await walkTo(page, centreOf(house, next));
      await through(p, next);
    }
  };
  await page.screenshot({ path: join(out, `${name}-walk-start.png`) });
  await visit(null);
  return {
    house: name,
    spot: started.spot,
    rooms: rooms.length,
    reached: rooms.filter((r) => reached.has(r.id)).map((r) => r.name),
    unreached: rooms.filter((r) => !reached.has(r.id)).map((r) => r.name),
    blocked: [...blocked],
    seconds: Math.round((Date.now() - began) / 1000),
  };
}

export async function walkHouses(files: string[], out: string): Promise<WalkReport[]> {
  mkdirSync(out, { recursive: true });
  const vite = (await import(pathToFileURL(join(WEB, 'node_modules/vite/dist/node/index.js')).href)) as typeof import('vite');
  const server = await vite.createServer({ root: WEB, configFile: join(WEB, 'vite.config.ts'), server: { port: 5243, strictPort: false }, logLevel: 'error' });
  await server.listen();
  const url = server.resolvedUrls!.local[0]!;
  const context = await chromium.launchPersistentContext(process.env.EVAL_BROWSER_PROFILE ?? mkdtempSync(join(tmpdir(), 'housecrafter-eval-')), {
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const reports: WalkReport[] = [];
  try {
    for (const file of files) {
      // A page per house: the walk owns its WebGL context and its physics world.
      const page = await context.newPage();
      await page.goto(`${url}eval-walk.html`);
      await page.waitForFunction(() => 'evalWalk' in window);
      reports.push(await tour(page, JSON.parse(readFileSync(file, 'utf8')) as House, file, out));
      await page.close();
    }
  } finally {
    await context.close();
    await server.close();
  }
  writeFileSync(join(out, 'walk.json'), JSON.stringify(reports, null, 2));
  return reports;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--out');
  const out = i < 0 ? undefined : args.splice(i, 2)[1];
  if (!out || args.length === 0) throw new Error('usage: npm run walk -- --out <dir> <house.json>...');
  for (const r of await walkHouses(args, out)) {
    console.log(`${r.unreached.length ? 'FAIL' : 'pass'} ${r.house}: walked into ${r.reached.length}/${r.rooms} ground-floor rooms in ${r.seconds} s${r.unreached.length ? `; not ${r.unreached.join(', ')}` : ''}${r.blocked.length ? `; stopped at ${r.blocked.join(', ')}` : ''}`);
  }
}
