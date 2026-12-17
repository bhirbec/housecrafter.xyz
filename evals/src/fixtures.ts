// Deterministic houses built through the shared actions, no model involved: the footprints and roof
// shapes the geometry checks and the screenshots are run on. `npm run fixtures -- <dir>` writes them.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serialize, type House, type Wall } from '@housecrafter/domain';
import { AppHistory, must } from './store.ts';

type Rect = { x: number; z: number; width: number; depth: number };

/** The wall piece of `house` on the segment (ax, az)–(bx, bz), either way round. */
export function wallOn(house: House, ax: number, az: number, bx: number, bz: number, levelId?: string): Wall {
  const near = (p: { x: number; z: number }, x: number, z: number) => Math.hypot(p.x - x, p.z - z) < 1e-6;
  const wall = house.walls.find(
    (w) => (!levelId || w.levelId === levelId) && ((near(w.start, ax, az) && near(w.end, bx, bz)) || (near(w.start, bx, bz) && near(w.end, ax, az))),
  );
  if (!wall) throw new Error(`no wall on (${ax}, ${az})–(${bx}, ${bz})`);
  return wall;
}

function builder() {
  const h = new AppHistory();
  return {
    h,
    room: (name: string, usage: string, rect: Rect, levelId?: string) => must(h, 'add_room', { name, usage, rect, ...(levelId ? { levelId } : {}) }),
    door: (ax: number, az: number, bx: number, bz: number, levelId?: string) => must(h, 'add_door', { wallId: wallOn(h.state, ax, az, bx, bz, levelId).id }),
    window: (ax: number, az: number, bx: number, bz: number, levelId?: string) => must(h, 'add_window', { wallId: wallOn(h.state, ax, az, bx, bz, levelId).id }),
    roof: (shape: string, extra: object = {}) => must(h, 'set_roof', { shape, ...extra }),
  };
}

/** One 8 × 6 m room under a roof of `shape`: the smallest house a roof can be judged on. */
function box(shape: string): House {
  const b = builder();
  b.room('Living room', 'living', { x: 0, z: 0, width: 8, depth: 6 });
  b.door(0, 6, 8, 6);
  b.window(0, 0, 8, 0);
  b.window(8, 0, 8, 6);
  b.roof(shape);
  return b.h.state;
}

/** An L: a 10 × 5 m bar with a 4 × 4 m wing in front of its left end. */
function lShape(shape: string): House {
  const b = builder();
  b.room('Living room', 'living', { x: 0, z: 0, width: 6, depth: 5 });
  b.room('Kitchen', 'kitchen', { x: 6, z: 0, width: 4, depth: 5 });
  b.room('Bedroom', 'bedroom', { x: 0, z: 5, width: 4, depth: 4 });
  b.door(6, 0, 6, 5);
  b.door(0, 5, 4, 5);
  b.door(4, 5, 6, 5);
  b.window(0, 0, 6, 0);
  b.window(6, 0, 10, 0);
  b.window(0, 9, 4, 9);
  b.roof(shape);
  return b.h.state;
}

/** A T: a 12 × 4 m bar with a 4 × 5 m stem in front of its middle. */
function tShape(): House {
  const b = builder();
  b.room('Living room', 'living', { x: 0, z: 0, width: 12, depth: 4 });
  b.room('Bedroom', 'bedroom', { x: 4, z: 4, width: 4, depth: 5 });
  b.door(4, 4, 8, 4);
  b.door(0, 4, 4, 4);
  b.window(0, 0, 12, 0);
  b.window(4, 9, 8, 9);
  b.roof('gable');
  return b.h.state;
}

/** Two storeys; the upper one covers `upper` of the 8 × 6 m ground floor. */
function twoStorey(upper: Rect): House {
  const b = builder();
  b.room('Living room', 'living', { x: 0, z: 0, width: 8, depth: 6 });
  b.door(0, 6, 8, 6);
  b.window(0, 0, 8, 0);
  const level = must(b.h, 'add_level', { name: 'First floor' }).select![0]!;
  b.room('Bedroom', 'bedroom', upper, level);
  b.window(upper.x, upper.z, upper.x + upper.width, upper.z, level);
  must(b.h, 'add_stair', { position: { x: 1, z: 1.2 }, rotation: 0, run: 3.5 });
  b.roof('gable');
  return b.h.state;
}

/** The 8 × 6 m box with a garage of taller walls (3 m against 2.7 m) beside it: one roof over walls of two heights. */
function mixedHeights(): House {
  const b = builder();
  b.room('Living room', 'living', { x: 0, z: 0, width: 8, depth: 6 });
  must(b.h, 'add_room', { name: 'Garage', usage: 'garage', rect: { x: 8, z: 0, width: 4, depth: 6 }, height: 3 });
  b.door(0, 6, 8, 6);
  b.door(8, 0, 8, 6);
  b.window(0, 0, 8, 0);
  b.roof('gable');
  return b.h.state;
}

/** A corridor plan built by hand: four bedrooms, living room, kitchen, bathroom, the entry at the corridor's end. */
function fourBedrooms(): House {
  const b = builder();
  const W = 14;
  b.room('Bedroom 1', 'bedroom', { x: 0, z: 0, width: 3.5, depth: 4 });
  b.room('Bedroom 2', 'bedroom', { x: 3.5, z: 0, width: 3.5, depth: 4 });
  b.room('Bedroom 3', 'bedroom', { x: 7, z: 0, width: 3.5, depth: 4 });
  b.room('Bedroom 4', 'bedroom', { x: 10.5, z: 0, width: 3.5, depth: 4 });
  b.room('Hall', 'hall', { x: 0, z: 4, width: W, depth: 1.5 });
  b.room('Living room', 'living', { x: 0, z: 5.5, width: 6, depth: 4 });
  b.room('Kitchen', 'kitchen', { x: 6, z: 5.5, width: 5, depth: 4 });
  b.room('Bathroom', 'bathroom', { x: 11, z: 5.5, width: 3, depth: 4 });
  for (const [x0, x1] of [[0, 3.5], [3.5, 7], [7, 10.5], [10.5, 14]] as const) {
    b.door(x0, 4, x1, 4);
    b.window(x0, 0, x1, 0);
  }
  for (const [x0, x1] of [[0, 6], [6, 11], [11, 14]] as const) b.door(x0, 5.5, x1, 5.5);
  b.door(0, 4, 0, 5.5);
  b.window(0, 9.5, 6, 9.5);
  b.window(6, 9.5, 11, 9.5);
  const rooms = b.h.state.rooms;
  const id = (name: string) => rooms.find((r) => r.name === name)!.id;
  for (const kind of ['countertop', 'sink']) must(b.h, 'add_fixture', { roomId: id('Kitchen'), kind });
  for (const kind of ['washbasin', 'wc', 'shower']) must(b.h, 'add_fixture', { roomId: id('Bathroom'), kind });
  b.roof('gable');
  return b.h.state;
}

export const FIXTURES: Record<string, () => House> = {
  'gable-box': () => box('gable'),
  'hip-box': () => box('hip'),
  'flat-box': () => box('flat'),
  'l-gable': () => lShape('gable'),
  'l-hip': () => lShape('hip'),
  't-gable': tShape,
  'mixed-heights': mixedHeights,
  'two-storey': () => twoStorey({ x: 0, z: 0, width: 8, depth: 6 }),
  'two-storey-setback': () => twoStorey({ x: 0, z: 0, width: 5, depth: 6 }),
  'four-bedrooms': fourBedrooms,
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = process.argv[2];
  if (!out) throw new Error('usage: npm run fixtures -- <output directory>');
  mkdirSync(out, { recursive: true });
  for (const [name, make] of Object.entries(FIXTURES)) {
    writeFileSync(join(out, `${name}.json`), serialize(make()));
    console.log(`wrote ${name}.json`);
  }
}
