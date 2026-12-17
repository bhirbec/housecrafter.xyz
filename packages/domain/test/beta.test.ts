import { describe, expect, it } from 'vitest';
import {
  FIXTURE_KINDS,
  History,
  createActions,
  createHouse,
  createMaterialRegistry,
  deserialize,
  designWarnings,
  fixtureParts,
  nearestOpeningOffset,
  openingSlots,
  openingSolids,
  roofSolid,
  serialize,
  validateHouse,
  wallClearance,
  type ActionResult,
  type Door,
  type House,
} from '../src/index.ts';

const materials = createMaterialRegistry([
  { id: 'oak_floor', name: 'Oak floor', category: 'wood', allowedSlots: ['roomFloor'] },
  { id: 'brick', name: 'Brick', category: 'facade', allowedSlots: ['wallLeft', 'wallRight', 'chimney', 'column'] },
]);
const actions = createActions({ materials });
const run = (state: House, name: string, input: unknown): ActionResult => actions[name]!.run(state, input);
function ok(state: House, name: string, input: unknown): House {
  const r = run(state, name, input);
  if (!r.ok) throw new Error(`${name} failed: ${r.error.code} ${r.error.message}`);
  expect(validateHouse(r.state)).toEqual([]);
  return r.state;
}
function refused(state: House, name: string, input: unknown) {
  const r = run(state, name, input);
  if (r.ok) throw new Error(`${name} was accepted`);
  return r.error;
}

/** Two 4 × 4 m rooms side by side: the wall on x = 4 is shared, and the walls on z = 0 and z = 4 run 0–4 and 4–8. */
function twoRooms(): House {
  const a = ok(createHouse(), 'add_room', { name: 'Living', usage: 'living', rect: { x: 0, z: 0, width: 4, depth: 4 } });
  return ok(a, 'add_room', { name: 'Kitchen', usage: 'kitchen', rect: { x: 4, z: 0, width: 4, depth: 4 } });
}
const wallBetween = (h: House, ax: number, az: number, bx: number, bz: number) =>
  h.walls.find((w) => (w.start.x === ax && w.start.z === az && w.end.x === bx && w.end.z === bz) || (w.start.x === bx && w.start.z === bz && w.end.x === ax && w.end.z === az))!;

describe('opening bounds', () => {
  it('keeps an opening clear of both corners of its wall', () => {
    const h = twoRooms();
    const wall = wallBetween(h, 0, 0, 0, 4);
    // 0.2 m walls: the corner takes 0.1 m and the margin 0.1 m more.
    expect(wallClearance(h, wall).span).toEqual({ from: 0.2, to: 3.8 });
    expect(refused(h, 'add_door', { wallId: wall.id, offset: 0.1 })).toMatchObject({ code: 'out_of_range', field: 'offset' });
    expect(refused(h, 'add_door', { wallId: wall.id, offset: 3 }).message).toMatch(/clear of the corner/);
    ok(h, 'add_door', { wallId: wall.id, offset: 0.2 });
    ok(h, 'add_door', { wallId: wall.id, offset: 2.9 });
  });

  it('refuses an opening that would cut the joint with a wall ending on its wall', () => {
    // One 8 m wall with a partition ending on its middle.
    let h = ok(createHouse(), 'add_wall', { start: { x: 0, z: 0 }, end: { x: 8, z: 0 } });
    h = ok(h, 'add_wall', { start: { x: 4, z: 0 }, end: { x: 4, z: 3 } });
    const long = h.walls[0]!;
    expect(wallClearance(h, long).joints).toMatchObject([{ wallId: h.walls[1]!.id, at: 4, from: 3.8, to: 4.2 }]);
    expect(refused(h, 'add_window', { wallId: long.id, offset: 3.5, width: 1.2 })).toMatchObject({ code: 'conflict' });
    ok(h, 'add_window', { wallId: long.id, offset: 2.6, width: 1.2 });
    ok(h, 'add_window', { wallId: long.id, offset: 4.2, width: 1.2 });
  });

  it('keeps 0.1 m of wall between two openings and refuses an overlap', () => {
    const h = twoRooms();
    const wall = wallBetween(h, 0, 0, 0, 4);
    const withDoor = ok(h, 'add_door', { wallId: wall.id, offset: 1, width: 0.9 });
    expect(refused(withDoor, 'add_window', { wallId: wall.id, offset: 1.5, width: 1 }).message).toMatch(/overlap/);
    expect(refused(withDoor, 'add_window', { wallId: wall.id, offset: 1.95, width: 1 }).message).toMatch(/of wall between them/);
    ok(withDoor, 'add_window', { wallId: wall.id, offset: 2, width: 1 });
  });

  it('refuses a door taller than its wall and a window whose top passes it', () => {
    const h = twoRooms();
    const wall = wallBetween(h, 0, 0, 0, 4);
    expect(refused(h, 'add_door', { wallId: wall.id, offset: 1, height: 2.8 })).toMatchObject({ code: 'out_of_range', field: 'height' });
    expect(refused(h, 'add_window', { wallId: wall.id, offset: 1, sill: 1.6, height: 1.2 })).toMatchObject({ code: 'out_of_range', field: 'height' });
    expect(refused(h, 'add_door', { wallId: wall.id, offset: 1, width: 5 })).toMatchObject({ code: 'out_of_range', field: 'width' });
  });

  it('lists where an opening fits and finds the nearest fitting offset', () => {
    const h = twoRooms();
    const wall = wallBetween(h, 0, 0, 0, 4);
    const withDoor = ok(h, 'add_door', { wallId: wall.id, offset: 1.5, width: 0.9 });
    expect(openingSlots(withDoor, wall, 1)).toEqual([{ from: 0.2, to: 0.4 }, { from: 2.5, to: 2.8 }]);
    expect(nearestOpeningOffset(withDoor, wall, 1, 1.2)).toBe(0.4);
    expect(nearestOpeningOffset(withDoor, wall, 1, 3.9)).toBe(2.8);
    expect(nearestOpeningOffset(withDoor, wall, 2, 1)).toBeNull();
    // The opening being moved does not block itself.
    expect(nearestOpeningOffset(withDoor, wall, 0.9, 1.6, withDoor.openings[0]!.id)).toBe(1.6);
  });

  it('moves and resizes through update_opening with the same checks', () => {
    const h = twoRooms();
    const wall = wallBetween(h, 0, 0, 0, 4);
    const withDoor = ok(h, 'add_door', { wallId: wall.id, offset: 1 });
    const id = withDoor.openings[0]!.id;
    expect(refused(withDoor, 'update_opening', { id, offset: 3.2 }).code).toBe('out_of_range');
    expect(refused(withDoor, 'update_opening', { id, width: 3.5 }).code).toBe('out_of_range');
    expect(ok(withDoor, 'update_opening', { id, offset: 2.5, width: 1 }).openings[0]).toMatchObject({ offset: 2.5, width: 1 });
  });
});

describe('placing without a position', () => {
  it('centres a door on its wall, or puts it as near the middle as other openings allow', () => {
    const h = twoRooms();
    const wall = wallBetween(h, 0, 0, 0, 4);
    const first = ok(h, 'add_door', { wallId: wall.id });
    expect(first.openings[0]).toMatchObject({ offset: 1.55, width: 0.9 });
    const second = ok(first, 'add_window', { wallId: wall.id, width: 1 });
    expect(second.openings[1]!.offset).toBe(2.55);
    expect(refused(second, 'add_window', { wallId: wall.id, width: 2 })).toMatchObject({ code: 'conflict', field: 'wallId' });
  });

  it('stands a fixture with its back to a wall, facing into the room, clear of the doorway and of other fixtures', () => {
    let h = ok(createHouse(), 'add_room', { name: 'Bath', usage: 'bathroom', rect: { x: 0, z: 0, width: 3, depth: 2.4 } });
    h = ok(h, 'add_door', { wallId: wallBetween(h, 0, 0, 3, 0).id });
    for (const kind of ['wc', 'washbasin', 'shower'] as const) h = ok(h, 'add_fixture', { roomId: 'room_1', kind });
    for (const f of h.fixtures) {
      // 0.1 m of wall, 2 cm of air, then half the fixture's depth, from whichever wall it backs onto.
      const gaps = [f.position.x, 3 - f.position.x, f.position.z, 2.4 - f.position.z];
      expect(Math.min(...gaps), f.kind).toBeCloseTo(0.12 + f.size.depth / 2, 1);
      // The door is centred on the z = 0 wall (x 1.05–1.95): 0.9 m in front of it stays free.
      const half = Math.max(f.size.width, f.size.depth) / 2;
      expect(f.position.z - half > 0.9 || f.position.x + half < 0.95 || f.position.x - half > 2.05, `${f.kind} off the doorway`).toBe(true);
    }
    // First free stretch: beside the door on the z = 0 wall, its front turned into the room (+z).
    expect(h.fixtures[0]).toMatchObject({ kind: 'wc', rotation: 0, position: { x: 0.5, z: 0.47 } });
    const small = ok(createHouse(), 'add_room', { name: 'Cupboard', rect: { x: 0, z: 0, width: 1.2, depth: 1.2 } });
    expect(refused(small, 'add_fixture', { roomId: 'room_1', kind: 'bathtub' }).message).toMatch(/no free stretch of wall for a bathtub/);
  });
});

describe('walls and their openings', () => {
  it('refuses shortening a wall past its opening, with the reason', () => {
    let h = ok(createHouse(), 'add_wall', { start: { x: 0, z: 0 }, end: { x: 5, z: 0 } });
    const wall = h.walls[0]!;
    h = ok(h, 'add_door', { wallId: wall.id, offset: 3.5 });
    expect(refused(h, 'update_wall', { id: wall.id, end: { x: 4, z: 0 } }).message).toMatch(/spans 3.5 m–4.4 m but wall wall_1 is 4 m long/);
    ok(h, 'update_wall', { id: wall.id, end: { x: 4.6, z: 0 } });
  });

  it('keeps an opening where it stands when the wall start slides along the wall', () => {
    let h = ok(createHouse(), 'add_wall', { start: { x: 0, z: 0 }, end: { x: 5, z: 0 } });
    const wall = h.walls[0]!;
    h = ok(h, 'add_window', { wallId: wall.id, offset: 3 });
    const longer = ok(h, 'update_wall', { id: wall.id, start: { x: -2, z: 0 } });
    expect(longer.openings[0]!.offset).toBe(5);
    const shorter = ok(h, 'update_wall', { id: wall.id, start: { x: 1, z: 0 } });
    expect(shorter.openings[0]!.offset).toBe(2);
    expect(refused(h, 'update_wall', { id: wall.id, start: { x: 3, z: 0 } }).code).toBe('out_of_range');
  });

  it('refuses thickening a wall into a neighbour’s door', () => {
    const h = twoRooms();
    const wall = wallBetween(h, 0, 0, 0, 4);
    const withDoor = ok(h, 'add_door', { wallId: wall.id, offset: 0.2 });
    // The door's wall starts at (0, 4), where it meets the wall on z = 4.
    const corner = wallBetween(withDoor, 4, 4, 0, 4);
    expect(refused(withDoor, 'update_wall', { id: corner.id, thickness: 0.5 }).message).toMatch(/clear of the corner/);
  });
});

describe('opening cut geometry', () => {
  it('frames a door inside its opening and hangs the leaf on its hinge, opening to its swing side', () => {
    const door: Door = { id: 'door_1', kind: 'door', wallId: 'wall_1', offset: 1, width: 0.9, height: 2.1, hinge: 'left', swing: 'in', materials: {} };
    const { parts, leaf } = openingSolids(door, 0.2);
    for (const p of parts) {
      expect(p.position[0] - p.size[0] / 2).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(p.position[0] + p.size[0] / 2).toBeLessThanOrEqual(1.9 + 1e-9);
      expect(p.position[1] + p.size[1] / 2).toBeLessThanOrEqual(2.1 + 1e-9);
      // 0.1 m deep in a 0.2 m wall: 0.05 m of reveal shows either side.
      expect(p.size[2]).toBeLessThanOrEqual(0.1);
    }
    expect(leaf).toMatchObject({ hinge: { x: 1.05, z: 0 }, dir: 1, openSign: 1 });
    expect(leaf!.size[0]).toBeCloseTo(0.8);
    const right = openingSolids({ ...door, hinge: 'right' }, 0.2).leaf!;
    expect(right).toMatchObject({ dir: -1, openSign: -1 });
    expect(right.hinge.x).toBeCloseTo(1.85);
    expect(openingSolids({ ...door, swing: 'out' }, 0.2).leaf!.openSign).toBe(-1);
  });

  it('glazes a window between its sill and head', () => {
    const { parts, leaf } = openingSolids({ id: 'window_1', kind: 'window', wallId: 'wall_1', offset: 1, width: 1.2, height: 1.2, sill: 0.9, materials: {} }, 0.2);
    expect(leaf).toBeUndefined();
    const glass = parts.find((p) => p.finish === 'glass')!;
    expect(glass.position).toEqual([1.6, 1.5, 0]);
    expect(glass.size[0]).toBeCloseTo(1.1);
    for (const p of parts) {
      expect(p.position[1] - p.size[1] / 2).toBeGreaterThanOrEqual(0.9 - 1e-9);
      expect(p.position[1] + p.size[1] / 2).toBeLessThanOrEqual(2.1 + 1e-9);
    }
  });
});

describe('roof, chimney, column, railing, fixtures', () => {
  it('slopes a hip roof on four sides, its ridge half a span short of each end', () => {
    const h = ok(ok(createHouse(), 'add_room', { rect: { x: 0, z: 0, width: 8, depth: 4 } }), 'set_roof', { shape: 'hip', pitch: 45, overhang: 0.4 });
    const roof = roofSolid(h, h.roofs[0]!)!;
    const under = roof.trim.flat();
    // Plate lines on the walls' outer faces, 8.2 × 4.2 m: the ridge's underside runs x 2 to 6 at 2.7 + 2.1 m.
    const ridge = under.filter((p) => Math.abs(p[1] - 4.8) < 1e-9);
    expect(Math.min(...ridge.map((p) => p[0]))).toBeCloseTo(2);
    expect(Math.max(...ridge.map((p) => p[0]))).toBeCloseTo(6);
    expect(ridge.every((p) => Math.abs(p[2] - 2) < 1e-9)).toBe(true);
    expect(roof.gables).toEqual([]);
    expect(ok(h, 'update_roof', { id: h.roofs[0]!.id, shape: 'gable' }).roofs[0]!.pitch).toBe(45);
  });

  it('stands a chimney on the roof, inside the walls, and removes it with the roof', () => {
    const room = ok(createHouse(), 'add_room', { rect: { x: 0, z: 0, width: 8, depth: 4 } });
    expect(refused(room, 'add_chimney', { position: { x: 2, z: 2 } }).message).toMatch(/set a roof first/);
    const roofed = ok(room, 'set_roof', { shape: 'gable', pitch: 30 });
    expect(refused(roofed, 'add_chimney', { position: { x: 9, z: 2 } })).toMatchObject({ code: 'out_of_range', field: 'position' });
    const h = ok(roofed, 'add_chimney', { position: { x: 2, z: 2 } });
    // Ridge 1.33 m above the walls (2.1 m half span at 30°, 0.12 m of roof): the stack tops out 0.6 m above it, to the nearest 5 cm.
    expect(h.chimneys[0]).toMatchObject({ width: 0.6, depth: 0.6, height: 1.95 });
    expect(ok(h, 'update_chimney', { id: 'chimney_1', position: { x: 6, z: 1 }, height: 3 }).chimneys[0]).toMatchObject({ height: 3 });
    expect(ok(h, 'apply_material', { target: 'chimney_1', slot: 'chimney', materialId: 'brick' }).chimneys[0]!.material).toBe('brick');
    const bare = run(h, 'remove_roof', {});
    expect(bare.ok && bare.state.chimneys).toEqual([]);
    expect(bare.ok && bare.changes.map((c) => c.text)).toEqual(['Removed roof roof_1', 'Removed chimneys chimney_1']);
    expect(ok(h, 'delete_chimney', { id: 'chimney_1' }).chimneys).toEqual([]);
  });

  it('adds, moves, resizes and deletes a column, clear of walls', () => {
    const room = ok(createHouse(), 'add_room', { rect: { x: 0, z: 0, width: 4, depth: 4 } });
    expect(refused(room, 'add_column', { position: { x: 0.1, z: 2 } })).toMatchObject({ code: 'conflict', field: 'position' });
    const h = ok(room, 'add_column', { position: { x: 2, z: 6 }, shape: 'round' });
    expect(h.columns[0]).toMatchObject({ id: 'column_1', levelId: 'level_1', shape: 'round', size: 0.2, height: 2.7 });
    expect(refused(h, 'update_column', { id: 'column_1', height: 3.5 }).message).toMatch(/taller than level/);
    expect(ok(h, 'update_column', { id: 'column_1', position: { x: 3, z: 6 }, size: 0.3 }).columns[0]).toMatchObject({ position: { x: 3, z: 6 }, size: 0.3 });
    expect(refused(h, 'delete_level', { id: 'level_1' }).code).toBe('conflict');
    expect(ok(h, 'delete_column', { id: 'column_1' }).columns).toEqual([]);
  });

  it('adds a guardrail or a fence along a line and refuses one too short', () => {
    const h = ok(createHouse(), 'add_railing', { start: { x: 0, z: 5 }, end: { x: 3, z: 5 } });
    expect(h.railings[0]).toMatchObject({ kind: 'guardrail', height: 1 });
    expect(ok(h, 'update_railing', { id: 'railing_1', kind: 'fence', end: { x: 6, z: 5 }, height: 1.5 }).railings[0]).toMatchObject({ kind: 'fence', height: 1.5 });
    expect(refused(h, 'update_railing', { id: 'railing_1', end: { x: 0.1, z: 5 } })).toMatchObject({ code: 'out_of_range' });
    expect(ok(ok(h, 'add_railing', { kind: 'fence', start: { x: 0, z: 6 }, end: { x: 0, z: 9 } }), 'delete_railing', { id: 'railing_1' }).railings).toHaveLength(1);
  });

  it('builds every fixture kind inside its footprint, a wc and a cabinet included', () => {
    const room = ok(createHouse(), 'add_room', { usage: 'bathroom', rect: { x: 0, z: 0, width: 4, depth: 4 } });
    let h = room;
    FIXTURE_KINDS.forEach((kind, i) => {
      h = ok(h, 'add_fixture', { roomId: 'room_1', kind, position: { x: 1 + (i % 2) * 2, z: 0.6 + Math.floor(i / 2) * 0.9 } });
      const f = h.fixtures.at(-1)!;
      for (const p of fixtureParts(f)) {
        expect(Math.abs(p.position[0]) + p.size[0] / 2, `${kind} x`).toBeLessThanOrEqual(f.size.width / 2 + 1e-9);
        expect(p.position[1] - p.size[1] / 2, `${kind} floor`).toBeGreaterThanOrEqual(-1e-9);
      }
    });
    expect(h.fixtures.map((f) => f.kind)).toEqual([...FIXTURE_KINDS]);
    expect(refused(h, 'add_fixture', { roomId: 'room_1', kind: 'wc', position: { x: 1.2, z: 0.6 } }).message).toMatch(/overlap/);
    expect(refused(h, 'update_fixture', { id: h.fixtures[0]!.id, position: h.fixtures[1]!.position }).code).toBe('conflict');
    expect(h.fixtures.find((f) => f.kind === 'wc')!.size).toEqual({ width: 0.4, depth: 0.7, height: 0.8 });
  });
});

describe('materials and checks', () => {
  it('lists the catalogue, filtered by slot', () => {
    const all = run(createHouse(), 'list_materials', {});
    expect(all.ok && (all.data as { materials: unknown[] }).materials).toHaveLength(2);
    const floors = run(createHouse(), 'list_materials', { slot: 'roomFloor' });
    expect(floors.ok && floors.data).toMatchObject({ materials: [{ id: 'oak_floor', name: 'Oak floor' }] });
  });

  it('says in words why a material does not fit a surface', () => {
    const h = twoRooms();
    const err = refused(h, 'apply_material', { target: 'room_1', slot: 'roomFloor', materialId: 'brick' });
    expect(err).toMatchObject({ code: 'unsupported', field: 'slot' });
    expect(err.message).toBe('Brick cannot go on a room floor (roomFloor); it fits a wall face, a chimney, a column');
  });

  it('warns about what a finished house still lacks, and stops once it is there', () => {
    const h = twoRooms();
    expect(designWarnings(h).map((w) => w.kind)).toEqual(['no_entry_door', 'room_without_door', 'room_without_door', 'room_without_window', 'room_without_window', 'room_without_fixture', 'no_roof']);
    let done = ok(h, 'add_door', { wallId: wallBetween(h, 0, 0, 0, 4).id, offset: 1.5 });
    expect(designWarnings(done).map((w) => w.kind)).toEqual(['room_without_door', 'room_without_window', 'room_without_window', 'room_without_fixture', 'no_roof']);
    done = ok(done, 'add_door', { wallId: wallBetween(h, 4, 0, 4, 4).id, offset: 1.5 });
    done = ok(done, 'set_roof', {});
    done = ok(done, 'add_fixture', { roomId: 'room_2', kind: 'sink' });
    done = ok(done, 'add_window', { wallId: wallBetween(h, 0, 0, 4, 0).id, offset: 1.4 });
    done = ok(done, 'add_window', { wallId: wallBetween(h, 4, 0, 8, 0).id, offset: 1.4 });
    expect(designWarnings(done)).toEqual([]);
    const windowed = ok(done, 'add_window', { wallId: wallBetween(h, 4, 0, 4, 4).id, offset: 0.2, width: 1 });
    expect(designWarnings(windowed)).toMatchObject([{ kind: 'interior_window', ids: ['window_3', wallBetween(h, 4, 0, 4, 4).id] }]);
    const check = run(windowed, 'validate_house', {});
    expect(check.ok && check.data).toMatchObject({ valid: true, issues: [], warnings: [{ kind: 'interior_window' }] });
  });

  it('warns when a bedroom is the only way into another room', () => {
    let h = ok(createHouse(), 'add_room', { name: 'Hall', usage: 'hall', rect: { x: 0, z: 0, width: 8, depth: 2 } });
    h = ok(h, 'add_room', { name: 'Bedroom 1', usage: 'bedroom', rect: { x: 0, z: 2, width: 4, depth: 4 } });
    h = ok(h, 'add_room', { name: 'Bedroom 2', usage: 'bedroom', rect: { x: 4, z: 2, width: 4, depth: 4 } });
    h = ok(h, 'add_door', { wallId: wallBetween(h, 0, 0, 0, 2).id });
    h = ok(h, 'add_door', { wallId: wallBetween(h, 0, 2, 4, 2).id });
    const chained = ok(h, 'add_door', { wallId: wallBetween(h, 4, 2, 4, 6).id });
    expect(designWarnings(chained).filter((w) => w.kind === 'passage_room')).toMatchObject([{ ids: ['room_3', 'room_2'], message: expect.stringContaining('Bedroom 2 (room_3) can only be reached through Bedroom 1 (room_2)') }]);
    const direct = ok(chained, 'add_door', { wallId: wallBetween(h, 4, 2, 8, 2).id });
    expect(designWarnings(direct).some((w) => w.kind === 'passage_room')).toBe(false);
  });

  it('warns about a room too small for its use', () => {
    const h = ok(createHouse(), 'add_room', { name: 'Living', usage: 'living', rect: { x: 0, z: 0, width: 1.5, depth: 3.5 } });
    expect(designWarnings(h).find((w) => w.kind === 'room_too_small')?.message).toBe('Living (room_1) is 5.3 m²; a living room needs at least 12 m²');
    expect(designWarnings(twoRooms()).some((w) => w.kind === 'room_too_small')).toBe(false);
  });

  it('warns about overlapping rooms and a fixture in the wrong room', () => {
    let h = ok(createHouse(), 'add_room', { name: 'Living', usage: 'living', rect: { x: 0, z: 0, width: 6, depth: 4 } });
    h = ok(h, 'add_room', { name: 'Bedroom', usage: 'bedroom', rect: { x: 0, z: 0, width: 3, depth: 4 } });
    h = ok(h, 'add_fixture', { roomId: 'room_2', kind: 'wc', position: { x: 1.5, z: 2 } });
    const kinds = designWarnings(h).map((w) => w.kind);
    expect(kinds).toContain('room_overlap');
    expect(kinds).toContain('fixture_room');
  });
});

describe('older saves', () => {
  it('loads a house saved before columns, railings and chimneys existed', () => {
    const { columns: _c, railings: _r, chimneys: _ch, ...old } = twoRooms();
    const back = deserialize(JSON.stringify(old));
    expect(back).toMatchObject({ ok: true, house: { columns: [], railings: [], chimneys: [] } });
  });

  it('loads a saved door that sits closer to a corner than edits now allow, and still reports it', () => {
    const h = twoRooms();
    const wall = wallBetween(h, 0, 0, 0, 4);
    const tight: House = { ...h, openings: [{ id: 'door_1', kind: 'door', wallId: wall.id, offset: 0.05, width: 0.9, height: 2.1, hinge: 'left', swing: 'in', materials: {} }] };
    expect(validateHouse(tight)).toMatchObject([{ code: 'out_of_range', rule: 'opening-clearance', ids: ['door_1', wall.id] }]);
    expect(deserialize(serialize(tight))).toMatchObject({ ok: true });
    // Other edits still go through; the door itself can only move to a valid place.
    expect(run(tight, 'set_roof', {}).ok).toBe(true);
    expect(run(tight, 'update_opening', { id: 'door_1', offset: 0.08 }).ok).toBe(false);
    expect(run(tight, 'update_opening', { id: 'door_1', offset: 0.5 }).ok).toBe(true);
  });
});

describe('undo steps', () => {
  it('keeps an edit that groups its own follow-ups inside the turn that made it: one step', () => {
    const history = new History(actions, createHouse());
    history.beginGroup();
    for (const rect of [{ x: 0, z: 0, width: 4, depth: 4 }, { x: 4, z: 0, width: 4, depth: 4 }]) {
      history.group(() => {
        history.apply('add_room', { rect });
        history.apply('apply_material', { target: history.state.rooms.at(-1)!.id, slot: 'roomFloor', materialId: 'oak_floor' });
      });
    }
    history.endGroup();
    expect(history.state.rooms).toHaveLength(2);
    expect(history.undo()).toBe(true);
    expect(history.state).toEqual(createHouse());
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(true);
    expect(history.state.rooms.map((r) => r.floorMaterial)).toEqual(['oak_floor', 'oak_floor']);
  });
});
