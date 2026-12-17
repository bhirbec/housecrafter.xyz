import { describe, expect, it } from 'vitest';
import { createActions, createHouse, deserialize, roofArea, roofSolid, serialize, storeyBands, validateHouse, type House, type Triangle } from '../src/index.ts';

const actions = createActions();
function ok(state: House, name: string, input: unknown): House {
  const r = actions[name]!.run(state, input);
  if (!r.ok) throw new Error(`${name} failed: ${r.error.code} ${r.error.message}`);
  return r.state;
}
const room = (h: House, x: number, z: number, width: number, depth: number, levelId?: string) =>
  ok(h, 'add_room', { rect: { x, z, width, depth }, ...(levelId ? { levelId } : {}) });
const heights = (triangles: Triangle[], at: (p: [number, number, number]) => boolean) => triangles.flat().filter(at).map((p) => p[1]);
const TAN35 = Math.tan((35 * Math.PI) / 180);

describe('roof on the walls', () => {
  // 8 × 6 m of 0.2 m walls: outer faces at -0.1 and 8.1, -0.1 and 6.1; ridge along x.
  const box = ok(room(createHouse(), 0, 0, 8, 6), 'set_roof', { shape: 'gable', pitch: 35, overhang: 0.3 });
  const roof = roofSolid(box, box.roofs[0]!)!;

  it('rests its underside on the outer top edge of the eaves walls and runs on down to the overhang', () => {
    const onPlate = heights(roof.trim, (p) => Math.abs(p[2] + 0.1) < 1e-9 || Math.abs(p[2] - 6.1) < 1e-9);
    expect(Math.min(...onPlate)).toBeCloseTo(2.7);
    const eave = heights(roof.trim, (p) => Math.abs(p[2] + 0.4) < 1e-9);
    expect(Math.min(...eave)).toBeCloseTo(2.7 - 0.3 * TAN35);
    // Nothing of the roof hangs below the wall tops between the plate lines.
    expect(roof.trim.flat().every((p) => p[1] > 2.7 - 1e-9 || p[2] < -0.1 + 1e-9 || p[2] > 6.1 - 1e-9)).toBe(true);
  });

  it('closes each gable end with the wall carried up to the slopes, in that wall face', () => {
    expect(roof.gables).toHaveLength(2);
    const west = roof.gables.find((g) => g.triangles.flat().some((p) => p[0] < 0))!;
    const wall = box.walls.find((w) => w.id === west.wallId)!;
    expect([wall.start.x, wall.end.x]).toEqual([0, 0]);
    // Its outer face stands on the wall's, from plate line to plate line, up to the ridge's underside.
    const outer = west.triangles.flat().filter((p) => Math.abs(p[0] + 0.1) < 1e-9);
    expect(outer.map((p) => p[2]).sort((a, b) => a - b)).toEqual([-0.1, 3, 6.1].map((v) => expect.closeTo(v)));
    expect(Math.max(...outer.map((p) => p[1]))).toBeCloseTo(2.7 + 3.1 * TAN35);
    // add_room draws the west wall from (0, 6) to (0, 0): outdoors is on its left.
    expect(west.side).toBe(wall.start.z > wall.end.z ? 'left' : 'right');
    // The roof runs past the gable by the overhang.
    expect(Math.min(...roof.covering.flat().map((p) => p[0]))).toBeCloseTo(-0.4);
  });

  it('gives a flat roof one slab over the walls and the overhang', () => {
    const flat = ok(box, 'update_roof', { id: 'roof_1', shape: 'flat' });
    const s = roofSolid(flat, flat.roofs[0]!)!;
    const xs = s.covering.flat().map((p) => p[0]);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([expect.closeTo(-0.4), expect.closeTo(8.4)]);
    expect(s.covering.flat().every((p) => Math.abs(p[1] - 2.85) < 1e-9)).toBe(true);
    expect(s.gables).toEqual([]);
  });
});

describe('roof over a plan that is not one rectangle', () => {
  // An L: a 10 × 5 m bar and a 4 × 4 m wing in front of its west end.
  const plan = room(room(room(createHouse(), 0, 0, 6, 5), 6, 0, 4, 5), 0, 5, 4, 4);
  const l = ok(plan, 'set_roof', { shape: 'gable', pitch: 35, overhang: 0.3 });
  const roof = roofSolid(l, l.roofs[0]!)!;

  it('covers the rooms and not the open corner of the box around them', () => {
    expect(roofArea(l, l.roofs[0]!)!.rects).toEqual([{ x0: 0, x1: 10, z0: 0, z1: 5 }, { x0: 0, x1: 4, z0: 5, z1: 9 }]);
    const over = (x: number, z: number) => roof.covering.some((t) => {
      const [a, b, c] = t;
      const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(d) < 1e-12) return false;
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
      const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
      return u >= 0 && v >= 0 && u + v <= 1;
    });
    expect(over(2, 7)).toBe(true);
    expect(over(8, 2.5)).toBe(true);
    expect(over(7, 7)).toBe(false);
  });

  it('gives the wing its own ridge out from the bar, with a gable at its free end only', () => {
    // Three gables: both ends of the bar, and the wing's end on z = 9.
    expect(roof.gables).toHaveLength(3);
    const front = roof.gables.find((g) => g.triangles.flat().some((p) => p[2] > 9))!;
    expect(Math.max(...front.triangles.flat().map((p) => p[1]))).toBeCloseTo(2.7 + 2.1 * TAN35);
    // No eave of the bar hangs inside the wing: under the wall tops, nothing over x 0.1–3.9, z 5.1–8.9.
    const inside = roof.trim.flat().filter((p) => p[1] < 2.7 - 1e-6 && p[0] > 0.1 && p[0] < 3.9 && p[2] > 5.1 && p[2] < 8.9);
    expect(inside).toEqual([]);
  });

  it('keeps a chimney over the house, and still opens a save that has one over the open corner', () => {
    expect(ok(l, 'add_chimney', { position: { x: 2, z: 7 } }).chimneys).toHaveLength(1);
    const r = actions.add_chimney!.run(l, { position: { x: 7, z: 7 } });
    expect(!r.ok && r.error.message).toMatch(/does not stand over the house/);
    const saved: House = { ...l, chimneys: [{ id: 'chimney_1', position: { x: 7, z: 7 }, width: 0.6, depth: 0.6, height: 2 }] };
    expect(deserialize(serialize(saved)).ok).toBe(true);
  });
});

describe('walls of different heights under one roof', () => {
  it('carries a lower outdoor wall up to the plate line, in that wall, and leaves a lower partition alone', () => {
    // A living room with 2.7 m walls and a garage beside it with 3 m walls: the plate line is at 3 m.
    let h = room(createHouse(), 0, 0, 8, 6);
    h = ok(h, 'add_room', { rect: { x: 8, z: 0, width: 4, depth: 6 }, height: 3 });
    h = ok(h, 'set_roof', { shape: 'gable' });
    const { gables } = roofSolid(h, h.roofs[0]!)!;
    const strips = gables.filter((g) => g.triangles.flat().every((p) => p[1] <= 3 + 1e-9));
    const low = h.walls.filter((w) => w.height === 2.7);
    // The three outdoor walls of the living room, not the wall it shares with the garage.
    expect(strips.map((g) => g.wallId).sort()).toEqual(low.filter((w) => !(w.start.x === 8 && w.end.x === 8)).map((w) => w.id).sort());
    for (const strip of strips) {
      const ys = strip.triangles.flat().map((p) => p[1]);
      expect([Math.min(...ys), Math.max(...ys)]).toEqual([expect.closeTo(2.7), expect.closeTo(3)]);
    }
    const back = strips.find((g) => g.wallId === 'wall_1')!;
    // wall_1 runs from (0, 0) to (8, 0) with the room on its right: outdoors is its left.
    expect(back.side).toBe('left');
    expect(roofSolid(room(createHouse(), 0, 0, 8, 6), { id: 'r', levelId: 'level_1', shape: 'flat', pitch: 0, overhang: 0.3 })!.gables).toEqual([]);
  });
});

describe('storeys', () => {
  const ground = room(createHouse(), 0, 0, 8, 6);
  const withLevel = ok(ground, 'add_level', {});
  const upper = room(withLevel, 0, 0, 5, 6, 'level_2');

  it('closes the space between 2.7 m walls and the floor of the storey above', () => {
    expect(storeyBands(ground)).toEqual([]);
    expect(storeyBands(upper)).toEqual([{ levelId: 'level_2', center: [2.5, 2.85, 3], size: [expect.closeTo(5.2), expect.closeTo(0.3), expect.closeTo(6.2)] }]);
  });

  it('roofs the part of the ground floor the upper storey leaves open', () => {
    const h = ok(upper, 'set_roof', { shape: 'gable' });
    expect(validateHouse(h)).toEqual([]);
    const low = roofSolid(h, h.roofs[0]!)!.covering.flat().filter((p) => p[1] < 3);
    // A slab on the ground-floor walls, from the upper storey's wall face out to the overhang.
    expect(low.every((p) => Math.abs(p[1] - 2.85) < 1e-9)).toBe(true);
    expect([Math.min(...low.map((p) => p[0])), Math.max(...low.map((p) => p[0]))]).toEqual([expect.closeTo(5.1), expect.closeTo(8.4)]);
  });
});
