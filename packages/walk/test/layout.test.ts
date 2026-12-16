import { readFileSync } from 'node:fs';
import { deserialize, type Chimney, type Column, type Fixture, type House, type Railing } from '@housecrafter/domain';
import { describe, expect, it } from 'vitest';
import {
  GLASS_COLLIDER_DEPTH,
  RAILING_COLLIDER_DEPTH,
  ceilingLayouts,
  chimneyLayouts,
  columnLayouts,
  doorLayouts,
  fixtureLayouts,
  floorLayouts,
  frameToWorld,
  railingLayouts,
  startPoint,
  wallFrame,
  wallLeaves,
  wallPieces,
  windowLayouts,
  type Vec3,
} from '../src/layout.ts';

const json = readFileSync(new URL('../demo/sample-house.json', import.meta.url), 'utf8');
const parsed = deserialize(json);
if (!parsed.ok) throw new Error(parsed.error.message);
const house: House = parsed.house;

const piecesOf = (h: House, wallId: string) => wallPieces(h).filter((p) => p.wallId === wallId).sort((a, b) => a.from - b.from || a.bottom - b.bottom);
const leavesOf = (h: House, wallId: string, side: 'left' | 'right') =>
  wallLeaves(h).filter((l) => l.wallId === wallId && l.side === side).sort((a, b) => a.from - b.from || a.bottom - b.bottom);
const frameOf = (wallId: string) => wallFrame(house.walls.find((w) => w.id === wallId)!, 0);
const SIDES = ['left', 'right'] as const;

function expectAt(actual: Vec3, expected: Vec3) {
  expect(actual.x).toBeCloseTo(expected.x);
  expect(actual.y).toBeCloseTo(expected.y);
  expect(actual.z).toBeCloseTo(expected.z);
}

describe('collider layout', () => {
  it('leaves a full-height gap where the door is, with a lintel above it', () => {
    const pieces = piecesOf(house, 'wall_7');
    const door = house.openings.find((o) => o.id === 'opening_1')!;
    const runs = pieces.filter((p) => p.part === 'run');
    expect(runs.map((p) => [p.from, p.to])).toEqual([
      [0.1, 1.5],
      [2.4, 3.9],
    ]);
    expect(pieces.some((p) => p.part === 'below')).toBe(false);
    const lintel = pieces.find((p) => p.part === 'above')!;
    expect([lintel.from, lintel.to, lintel.bottom, lintel.top]).toEqual([1.5, 2.4, door.height, 2.7]);
    // Nothing solid between floor and door head inside the gap.
    const blocking = pieces.filter((p) => p.from < 2.4 && p.to > 1.5 && p.bottom < door.height);
    expect(blocking).toEqual([]);
  });

  it('keeps the wall below a window sill and above its head', () => {
    const pieces = piecesOf(house, 'wall_3');
    const below = pieces.find((p) => p.part === 'below')!;
    const above = pieces.find((p) => p.part === 'above')!;
    expect([below.from, below.bottom, below.top]).toEqual([1.4, 0, 0.9]);
    expect(below.to).toBeCloseTo(2.6);
    expect(above.bottom).toBeCloseTo(2.1);
    expect(above.top).toBe(2.7);
  });

  it('builds a wall shared by two rooms once', () => {
    expect(house.rooms.filter((r) => r.wallIds.includes('wall_7'))).toHaveLength(2);
    expect(piecesOf(house, 'wall_7')).toHaveLength(3);
    // A duplicate of the shared wall (same ends, reversed) adds nothing.
    const twin = { ...house.walls.find((w) => w.id === 'wall_7')!, id: 'wall_7b', start: { x: 4, z: 4 }, end: { x: 4, z: 0 } };
    const doubled: House = { ...house, walls: [...house.walls, twin] };
    expect(wallPieces(doubled)).toHaveLength(wallPieces(house).length);
  });

  it('closes corners without overlapping: one wall fills an L, a wall carrying straight on stays whole', () => {
    const [run] = piecesOf(house, 'wall_1');
    expect([run!.from, run!.to]).toEqual([-0.1, 4]);
    // wall_6 ends where wall_1 starts: it stops at wall_1's face instead of reaching into the corner too.
    expect(piecesOf(house, 'wall_6').at(-1)!.to).toBeCloseTo(3.9);
  });

  it('places solid pieces on the wall centre line, turned along it', () => {
    const run = piecesOf(house, 'wall_7')[0]!;
    expect(run.center.x).toBeCloseTo(4);
    expect(run.center.z).toBeCloseTo((0.1 + 1.5) / 2);
    expect(run.center.y).toBeCloseTo(1.35);
  });

  it('starts the player inside the first room and finds the door', () => {
    const s = startPoint(house);
    expect(s).toEqual({ x: 2, y: 0, z: 2 });
    const [door] = doorLayouts(house);
    expect(door!.center.x).toBeCloseTo(4);
    expect(door!.center.z).toBeCloseTo(1.95);
  });
});

describe('walls drawn as two leaves', () => {
  it('splits a piece into a left and a right leaf, half the thickness each', () => {
    const piece = piecesOf(house, 'wall_7')[0]!;
    const left = leavesOf(house, 'wall_7', 'left')[0]!;
    const right = leavesOf(house, 'wall_7', 'right')[0]!;
    for (const leaf of [left, right]) {
      expect([leaf.from, leaf.to, leaf.bottom, leaf.top]).toEqual([piece.from, piece.to, piece.bottom, piece.top]);
      expect(leaf.thickness).toBeCloseTo(piece.thickness / 2);
      expectAt(leaf.center, frameToWorld(frameOf('wall_7'), (leaf.from + leaf.to) / 2, (leaf.bottom + leaf.top) / 2, leaf.z));
    }
    expect(left.z).toBeCloseTo(-0.12 / 4);
    expect(right.z).toBeCloseTo(0.12 / 4);
    // wall_7 runs towards +z, so its right side faces -x.
    expect(left.center.x).toBeCloseTo(4.03);
    expect(right.center.x).toBeCloseTo(3.97);
  });

  it('leaves the doorway open in both leaves, and the closed door fills exactly that gap', () => {
    const door = house.openings.find((o) => o.id === 'opening_1')!;
    let depth = 0;
    for (const side of SIDES) {
      const leaves = leavesOf(house, 'wall_7', side);
      expect(leaves.filter((l) => l.part === 'run').map((l) => [l.from, l.to])).toEqual([
        [0.1, 1.5],
        [2.4, 3.9],
      ]);
      const lintel = leaves.find((l) => l.part === 'above')!;
      expect([lintel.from, lintel.to, lintel.bottom, lintel.top]).toEqual([1.5, 2.4, door.height, 2.7]);
      expect(leaves.filter((l) => l.from < 2.4 && l.to > 1.5 && l.bottom < door.height)).toEqual([]);
      depth += lintel.thickness;
    }
    const { collider } = doorLayouts(house)[0]!;
    expect(collider.size.w).toBeCloseTo(2.4 - 1.5);
    expect(collider.size.h).toBeCloseTo(door.height);
    expect(collider.size.d).toBeCloseTo(depth);
    expect(depth).toBeCloseTo(0.12);
    expectAt(collider.center, frameToWorld(frameOf('wall_7'), (1.5 + 2.4) / 2, door.height / 2, 0));
    expect(collider.rotationY).toBe(frameOf('wall_7').rotationY);
  });

  it('keeps both leaves below a window sill and above its head, with the glass collider across the opening', () => {
    for (const side of SIDES) {
      const leaves = leavesOf(house, 'wall_3', side);
      const below = leaves.find((l) => l.part === 'below')!;
      const above = leaves.find((l) => l.part === 'above')!;
      expect([below.from, below.bottom, below.top]).toEqual([1.4, 0, 0.9]);
      expect(below.to).toBeCloseTo(2.6);
      expect([above.from, above.top]).toEqual([1.4, 2.7]);
      expect(above.bottom).toBeCloseTo(2.1);
    }
    const { collider } = windowLayouts(house)[0]!;
    expect(collider.size).toEqual({ w: 1.2, h: 1.2, d: GLASS_COLLIDER_DEPTH });
    // wall_3 runs from (8, 0) towards +z: the opening is z 1.4–2.6, y 0.9–2.1.
    expectAt(collider.center, { x: 8, y: 1.5, z: 2 });
    expect(collider.rotationY).toBe(frameOf('wall_3').rotationY);
  });

  it('closes a square corner with the two outer leaves, the inner ones stopping at it', () => {
    // wall_1 fills the corner it makes with wall_6 at (0, 0); the left side of both faces outdoors.
    expect(piecesOf(house, 'wall_1')[0]!.from).toBeCloseTo(-0.1);
    expect(leavesOf(house, 'wall_1', 'left')[0]!.from).toBeCloseTo(-0.1);
    expect(leavesOf(house, 'wall_1', 'right')[0]!.from).toBeCloseTo(0);
    expect(piecesOf(house, 'wall_6').at(-1)!.to).toBeCloseTo(3.9);
    expect(leavesOf(house, 'wall_6', 'left').at(-1)!.to).toBeCloseTo(4);
    expect(leavesOf(house, 'wall_6', 'right').at(-1)!.to).toBeCloseTo(3.9);
  });
});

describe('ceilings and objects', () => {
  it('hangs a ceiling over each closed room at the top of its walls', () => {
    const ceilings = ceilingLayouts(house);
    expect(ceilings.map((c) => [c.roomId, c.y])).toEqual([
      ['room_1', 2.7],
      ['room_2', 2.7],
    ]);
    expect(ceilings.map((c) => c.polygon)).toEqual(floorLayouts(house).map((f) => f.polygon));
    const raised: House = { ...house, levels: house.levels.map((l) => ({ ...l, elevation: 3 })) };
    expect(ceilingLayouts(raised)[0]!.y).toBeCloseTo(5.7);
  });

  it('gives a column and a railing one collider each', () => {
    const column: Column = { id: 'column_1', levelId: 'level_1', position: { x: 2, z: 6 }, shape: 'round', size: 0.3, height: 2.4 };
    const railing: Railing = { id: 'railing_1', levelId: 'level_1', kind: 'guardrail', start: { x: 0, z: 6 }, end: { x: 3, z: 10 }, height: 1 };
    const h: House = { ...house, columns: [column], railings: [railing] };

    const columns = columnLayouts(h);
    expect(columns).toHaveLength(1);
    expect(columns[0]!.collider.size).toEqual({ w: 0.3, h: 2.4, d: 0.3 });
    expectAt(columns[0]!.collider.center, { x: 2, y: 1.2, z: 6 });
    expectAt(columns[0]!.origin, { x: 2, y: 0, z: 6 });

    const railings = railingLayouts(h);
    expect(railings).toHaveLength(1);
    expect(railings[0]!.collider.size).toEqual({ w: 5, h: 1, d: RAILING_COLLIDER_DEPTH });
    expect(RAILING_COLLIDER_DEPTH).toBe(0.08);
    // On the centre line, half way along and half way up; the parts' frame starts at its start.
    expectAt(railings[0]!.collider.center, { x: 1.5, y: 0.5, z: 8 });
    expectAt(railings[0]!.origin, { x: 0, y: 0, z: 6 });
    expect(railings[0]!.collider.rotationY).toBeCloseTo(Math.atan2(-4, 3));
    expect(railings[0]!.rotationY).toBe(railings[0]!.collider.rotationY);
  });

  it('stands a fixture on its room floor and a chimney on the eaves of the first roof', () => {
    const fixture: Fixture = { id: 'fixture_1', roomId: 'room_2', kind: 'countertop', position: { x: 6, z: 0.4 }, rotation: 90, size: { width: 1.8, depth: 0.6, height: 0.9 } };
    const chimney: Chimney = { id: 'chimney_1', position: { x: 2, z: 2 }, width: 0.6, depth: 0.5, height: 1.5 };
    const h: House = { ...house, fixtures: [fixture], chimneys: [chimney] };

    const fixtures = fixtureLayouts(h);
    expect(fixtures).toHaveLength(1);
    expect(fixtures[0]!.collider.size).toEqual({ w: 1.8, h: 0.9, d: 0.6 });
    expectAt(fixtures[0]!.collider.center, { x: 6, y: 0.45, z: 0.4 });
    expect(fixtures[0]!.collider.rotationY).toBeCloseTo(Math.PI / 2);

    expect(chimneyLayouts(h).map((c) => c.origin)).toEqual([{ x: 2, y: 2.7, z: 2 }]);
    expect(chimneyLayouts({ ...h, roofs: [] })).toEqual([]);
  });
});
