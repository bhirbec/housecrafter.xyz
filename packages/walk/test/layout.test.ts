import { readFileSync } from 'node:fs';
import { deserialize, type House } from '@housecrafter/domain';
import { describe, expect, it } from 'vitest';
import { doorLayouts, startPoint, wallPieces } from '../src/layout.ts';

const json = readFileSync(new URL('../demo/sample-house.json', import.meta.url), 'utf8');
const parsed = deserialize(json);
if (!parsed.ok) throw new Error(parsed.error.message);
const house: House = parsed.house;

const piecesOf = (h: House, wallId: string) => wallPieces(h).filter((p) => p.wallId === wallId).sort((a, b) => a.from - b.from || a.bottom - b.bottom);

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
