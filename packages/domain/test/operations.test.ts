import { describe, expect, it } from 'vitest';
import {
  createActions,
  createHouse,
  createMaterialRegistry,
  designWarnings,
  faceDirection,
  groupSurfaces,
  roofSolid,
  validateHouse,
  wallSides,
  wallsBetween,
  type ActionResult,
  type House,
  type MaterialInfo,
} from '../src/index.ts';

const catalogue: MaterialInfo[] = [
  { id: 'Bricks059', name: 'Red brick', category: 'facade', allowedSlots: ['wallLeft', 'wallRight', 'chimney'] },
  { id: 'Bricks105', name: 'Buff brick', category: 'facade', allowedSlots: ['wallLeft', 'wallRight', 'chimney'] },
  { id: 'Paint004', name: 'Pale blue paint', category: 'interiorWall', allowedSlots: ['wallLeft', 'wallRight', 'roomCeiling'] },
  { id: 'WoodFloor051', name: 'Light oak strip floor', category: 'woodFloor', allowedSlots: ['roomFloor', 'stair'] },
  { id: 'RoofingTiles003', name: 'Rectangular slate roof', category: 'roof', allowedSlots: ['roof'], tags: ['grey', 'dark'] },
  { id: 'RoofingTiles001', name: 'Slate scale roof', category: 'roof', allowedSlots: ['roof'], tags: ['grey', 'scales'] },
  { id: 'RoofingTiles015A', name: 'Grey pantile roof', category: 'roof', allowedSlots: ['roof'], tags: ['concrete'] },
  { id: 'Metal027', name: 'Black powder-coated steel', category: 'metal', allowedSlots: ['openingFrame', 'doorLeaf'] },
];
const actions = createActions({ materials: createMaterialRegistry(catalogue) });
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

/**
 * Front (+z) row: Living x 0–5, Kitchen x 5–8, both z 3–7. Back row: Bedroom x 0–4, Hall x 4–5.5, Bathroom x 5.5–8, z 0–3.
 * room_1 Living, room_2 Kitchen, room_3 Bedroom, room_4 Hall, room_5 Bathroom.
 */
function cottage(): House {
  let h = createHouse();
  const rooms: [string, string, number, number, number, number][] = [
    ['Living room', 'living', 0, 3, 5, 4],
    ['Kitchen', 'kitchen', 5, 3, 3, 4],
    ['Bedroom', 'bedroom', 0, 0, 4, 3],
    ['Hall', 'hall', 4, 0, 1.5, 3],
    ['Bathroom', 'bathroom', 5.5, 0, 2.5, 3],
  ];
  for (const [name, usage, x, z, width, depth] of rooms) h = ok(h, 'add_room', { name, usage, rect: { x, z, width, depth } });
  return h;
}
const rooms = (h: House, o: { wallId: string }) => wallSides(h, h.walls.find((w) => w.id === o.wallId)!).sort();

describe('doors by the rooms they join', () => {
  const h = cottage();

  it('puts a door in the wall two rooms share, centred', () => {
    const withDoor = ok(h, 'add_door', { between: ['room_4', 'room_3'] });
    const door = withDoor.openings[0]!;
    expect(rooms(withDoor, door)).toEqual(['room_3', 'room_4']);
    // The wall on x = 4 between bedroom and hall is 3 m long.
    expect(door).toMatchObject({ offset: 1.05, width: 0.9, height: 2.1 });
  });

  it('says how wide a door the shared wall could take when the one asked for does not fit', () => {
    // Hall and living room share 1 m of wall, x 4–5: 0.2 m clear of each corner leaves 0.6 m.
    expect(refused(h, 'add_door', { between: ['room_4', 'room_1'] }).message).toMatch(
      /^No wall between Hall \(room_4\) and Living room \(room_1\) has room left for a 0\.9 m door \(wall_\d+ 1 m\); the widest door that fits is 0\.6 m$/,
    );
    expect(ok(h, 'add_door', { between: ['room_4', 'room_1'], width: 0.6 }).openings[0]).toMatchObject({ offset: 0.2, width: 0.6 });
  });

  it('says what a room does touch when the two asked for share no wall', () => {
    const e = refused(h, 'add_door', { between: ['room_3', 'room_2'] });
    expect(e).toMatchObject({ code: 'conflict', field: 'between' });
    expect(e.message).toBe('Bedroom (room_3) and Kitchen (room_2) share no wall; Bedroom (room_3) touches Living room (room_1), outdoors, Hall (room_4)');
    expect(refused(h, 'add_door', { between: ['room_9', 'room_1'] }).message).toMatch(/No room room_9; the rooms are Living room \(room_1\), Kitchen \(room_2\)/);
    expect(refused(h, 'add_door', { between: ['room_1', 'Living room'] }).message).toBe('between takes two different places');
    expect(refused(h, 'add_door', { between: ['room_1'] }).code).toBe('invalid_input');
    expect(refused(h, 'add_door', {}).message).toBe('Give either between or wallId');
  });

  it('takes a room by its name when only one room has it, and says what a deleted door joined', () => {
    const byName = ok(h, 'add_door', { between: ['hall', 'Bathroom'] });
    expect(rooms(byName, byName.openings[0]!)).toEqual(['room_4', 'room_5']);
    const added = run(h, 'add_door', { between: ['Hall', 'Bedroom'] });
    expect(added.ok && added.changes[0]!.text).toMatch(/^Added door door_1 \(0\.9 m\) in wall wall_\d+, between (Bedroom \(room_3\) and Hall \(room_4\)|Hall \(room_4\) and Bedroom \(room_3\))$/);
    const gone = run(byName, 'delete_opening', { id: 'door_1' });
    expect(gone.ok && gone.changes[0]!.text).toMatch(/^Deleted door door_1, which was between (Hall \(room_4\) and Bathroom \(room_5\)|Bathroom \(room_5\) and Hall \(room_4\))$/);
    expect(ok(h, 'add_window', { roomId: 'kitchen', side: 'front' }).openings).toHaveLength(1);
    expect(ok(h, 'add_fixture', { roomId: 'Bathroom', kind: 'wc' }).fixtures[0]!.roomId).toBe('room_5');
    const twins = ok(h, 'add_room', { name: 'Hall', usage: 'hall', rect: { x: 8, z: 0, width: 2, depth: 3 } });
    expect(refused(twins, 'add_door', { between: ['Hall', 'Bathroom'] }).message).toBe('2 rooms are called Hall: use an id (room_4, room_6)');
  });

  it('puts an entry door on the side of the house that is asked for', () => {
    const front = ok(h, 'add_door', { between: ['outdoors', 'room_1'], side: 'front' });
    const wall = front.walls.find((w) => w.id === front.openings[0]!.wallId)!;
    expect([wall.start.z, wall.end.z]).toEqual([7, 7]);
    expect(designWarnings(front).some((w) => w.kind === 'no_entry_door')).toBe(false);
    const left = ok(h, 'add_door', { between: ['room_1', 'outdoors'], side: 'left' });
    expect(left.walls.find((w) => w.id === left.openings[0]!.wallId)!.start.x).toBe(0);
    expect(refused(h, 'add_door', { between: ['room_4', 'outdoors'], side: 'front' }).message).toMatch(/share no wall on the front side; Hall \(room_4\) touches/);
  });
});

describe('windows by the room they light', () => {
  const h = cottage();

  it('picks an outdoor wall of the room, the longest without a window first', () => {
    let lit = ok(h, 'add_window', { roomId: 'room_1' });
    const first = lit.walls.find((w) => w.id === lit.openings[0]!.wallId)!;
    // The living room's outdoor walls: front, 5 m, and left, 4 m.
    expect(wallSides(lit, first)).toContain(null);
    expect([first.start.z, first.end.z]).toEqual([7, 7]);
    lit = ok(lit, 'add_window', { roomId: 'room_1' });
    expect(lit.walls.find((w) => w.id === lit.openings[1]!.wallId)!.start.x).toBe(0);
    // A third shares the front wall with the first, beside it.
    lit = ok(lit, 'add_window', { roomId: 'room_1' });
    expect(lit.openings[2]!.wallId).toBe(first.id);
    expect(designWarnings(lit).filter((w) => w.kind === 'interior_window')).toEqual([]);
  });

  it('takes the side asked for, and says which sides a room has', () => {
    const back = ok(h, 'add_window', { roomId: 'room_3', side: 'back', width: 1.6 });
    const wall = back.walls.find((w) => w.id === back.openings[0]!.wallId)!;
    expect(faceDirection(wall, wallSides(back, wall)[0] === null ? 'left' : 'right')).toBe('back');
    expect(refused(h, 'add_window', { roomId: 'room_3', side: 'front' }).message).toBe('Bedroom (room_3) has no outdoor wall on the front side; its outdoor walls face back, left');
    expect(refused(h, 'add_window', { roomId: 'room_3', wallId: 'wall_1' }).code).toBe('invalid_input');
  });

  it('refuses a window for a room with no outdoor wall', () => {
    // A store walled off inside the living room.
    const inner = ok(h, 'add_room', { name: 'Store', usage: 'storage', rect: { x: 1.5, z: 4, width: 2, depth: 2 } });
    expect(refused(inner, 'add_window', { roomId: 'room_6' }).message).toBe('Store (room_6) has no wall facing outdoors, so it cannot have a window');
  });
});

describe('moving an opening, and taking a room off the plan', () => {
  it('moves a door to the wall between two rooms, and a window to another side of its room, in one call each', () => {
    let h = ok(cottage(), 'add_door', { between: ['Kitchen', 'Bathroom'] });
    const r = run(h, 'update_opening', { id: 'door_1', between: ['Kitchen', 'Living room'] });
    expect(r.ok && r.changes[0]!.text).toMatch(/^Moved door door_1 to wall wall_\d+, between (Living room \(room_1\) and Kitchen \(room_2\)|Kitchen \(room_2\) and Living room \(room_1\))$/);
    h = ok(h, 'update_opening', { id: 'door_1', between: ['Kitchen', 'Living room'] });
    expect(rooms(h, h.openings[0]!)).toEqual(['room_1', 'room_2']);
    expect(h.openings).toHaveLength(1);
    expect(refused(h, 'update_opening', { id: 'door_1', between: ['Kitchen', 'Bedroom'] }).message).toMatch(/share no wall/);
    h = ok(h, 'add_window', { roomId: 'Bedroom', side: 'back' });
    const moved = ok(h, 'update_opening', { id: 'window_1', roomId: 'Bedroom', side: 'left' });
    expect(moved.walls.find((w) => w.id === moved.openings[1]!.wallId)!.start.x).toBe(0);
    expect(refused(h, 'update_opening', { id: 'window_1', between: ['Bedroom', 'Hall'] }).code).toBe('invalid_input');
    expect(refused(h, 'update_opening', { id: 'door_1', roomId: 'Bedroom' }).code).toBe('invalid_input');
  });

  it('moves a door to another wall and centres it there', () => {
    const h = ok(cottage(), 'add_door', { between: ['room_2', 'room_5'] });
    const target = wallsBetween(h, 'room_2', 'room_1')[0]!;
    const moved = ok(h, 'update_opening', { id: 'door_1', wallId: target.id });
    expect(moved.openings[0]).toMatchObject({ wallId: target.id, offset: 1.55 });
    expect(rooms(moved, moved.openings[0]!)).toEqual(['room_1', 'room_2']);
  });

  it('deletes a room with the walls nothing else uses, their openings and its fixtures', () => {
    let h = ok(cottage(), 'add_window', { roomId: 'room_5', side: 'back', width: 0.6 });
    h = ok(h, 'add_door', { between: ['room_5', 'room_4'] });
    h = ok(h, 'add_fixture', { roomId: 'room_5', kind: 'wc' });
    const kept = ok(h, 'delete_room', { id: 'room_5' });
    expect(kept.walls).toHaveLength(h.walls.length);
    const gone = ok(h, 'delete_room', { id: 'room_5', walls: 'remove' });
    // Its back and right walls go, with the window; the walls it shares with the hall and the kitchen stay, with the door.
    expect(h.walls.length - gone.walls.length).toBe(2);
    expect(gone.openings.map((o) => o.kind)).toEqual(['door']);
    expect(gone.fixtures).toEqual([]);
    expect(gone.rooms.map((r) => r.id)).toEqual(['room_1', 'room_2', 'room_3', 'room_4']);
  });
});

describe('materials', () => {
  const h = ok(cottage(), 'set_roof', {});

  it('dresses the whole facade in one call, and nothing indoors', () => {
    const brick = ok(h, 'apply_material_to_group', { group: 'facade', materialId: 'Bricks059' });
    const faces = brick.walls.flatMap((w) => {
      const [left, right] = wallSides(brick, w);
      return [[left, w.materials.left], [right, w.materials.right]] as const;
    });
    expect(faces.filter(([room]) => room === null).every(([, m]) => m === 'Bricks059')).toBe(true);
    expect(faces.filter(([room]) => room !== null).every(([, m]) => m === undefined)).toBe(true);
    const r = run(h, 'apply_material_to_group', { group: 'facade', materialId: 'Bricks059' });
    expect(r.ok && r.changes[0]!.text).toMatch(/^Applied Red brick to \d+ outdoor wall faces$/);
    // The gables are the end walls carried up, so they take the same face.
    const gable = roofSolid(brick, brick.roofs[0]!)!.gables[0]!;
    expect(brick.walls.find((w) => w.id === gable.wallId)!.materials[gable.side!]).toBe('Bricks059');
  });

  it('paints one room, floors every room, and dresses doors and frames', () => {
    const blue = ok(h, 'apply_material_to_group', { group: 'room_walls', materialId: 'Paint004', roomId: 'room_2' });
    const painted = blue.walls.flatMap((w) => [w.materials.left, w.materials.right]).filter(Boolean);
    expect(painted).toHaveLength(groupSurfaces(h, 'room_walls', 'room_2').length);
    expect(groupSurfaces(h, 'room_walls', 'room_2').length).toBeGreaterThanOrEqual(4);
    expect(ok(h, 'apply_material_to_group', { group: 'floors', materialId: 'WoodFloor051' }).rooms.every((r) => r.floorMaterial === 'WoodFloor051')).toBe(true);
    const doors = ok(ok(h, 'add_door', { between: ['room_1', 'room_2'] }), 'add_window', { roomId: 'room_1' });
    expect(ok(doors, 'apply_material_to_group', { group: 'window_frames', materialId: 'Metal027' }).openings.map((o) => o.materials.frame)).toEqual([undefined, 'Metal027']);
    expect(ok(doors, 'apply_material_to_group', { group: 'door_leaves', materialId: 'Metal027' }).openings[0]!.materials).toEqual({ leaf: 'Metal027' });
  });

  it('refuses a material that does not fit the group, or a group with nothing in it, and says why', () => {
    expect(refused(h, 'apply_material_to_group', { group: 'floors', materialId: 'Bricks059' }).message).toBe('Red brick cannot go on a room floor (roomFloor); it fits a wall face, a chimney');
    expect(refused(h, 'apply_material_to_group', { group: 'door_leaves', materialId: 'Metal027' }).message).toBe('The house has no door leaf yet');
    expect(refused(h, 'apply_material_to_group', { group: 'floors', materialId: 'WoodFloor051', roomId: 'room_9' })).toMatchObject({ code: 'not_found', field: 'roomId' });
  });

  it('takes a material by its name or by words only it has, and names the closest when several or none fit', () => {
    expect(ok(h, 'apply_material', { target: 'roof_1', slot: 'roof', materialId: 'rectangular slate roof' }).roofs[0]!.material).toBe('RoofingTiles003');
    // "pale blue" is every word of one material's name; "red bricks" too, plural and all.
    expect(ok(h, 'apply_material_to_group', { group: 'room_walls', roomId: 'Kitchen', materialId: 'pale blue' }).walls.some((w) => w.materials.left === 'Paint004' || w.materials.right === 'Paint004')).toBe(true);
    expect(ok(h, 'apply_material', { target: 'wall_1', slot: 'wallLeft', materialId: 'red bricks' }).walls[0]!.materials.left).toBe('Bricks059');
    // "brick" is said of two: the first is taken and the other named, so the choice can be changed.
    const brick = run(h, 'apply_material', { target: 'wall_1', slot: 'wallLeft', materialId: 'brick' });
    expect(brick.ok && brick.changes[0]!.text).toBe('Applied Red brick to wall_1 wallLeft (Bricks105 "Buff brick" also matches "brick")');
    // Half a description is not enough: "blue brick" is neither the bricks nor the paint.
    const e = refused(h, 'apply_material', { target: 'wall_1', slot: 'wallLeft', materialId: 'blue brick' });
    expect(e).toMatchObject({ code: 'not_found', field: 'materialId' });
    expect(e.message).toBe('Unknown material blue brick; on a wall face the closest are Bricks059 "Red brick", Bricks105 "Buff brick", Paint004 "Pale blue paint"');
    // What was described exists but goes elsewhere: said before anything that fits is offered.
    expect(refused(h, 'apply_material', { target: 'roof_1', slot: 'roof', materialId: 'oak strip' }).message).toBe(
      'Unknown material oak strip; the closest, WoodFloor051 "Light oak strip floor", cannot go on a roof',
    );
    expect(refused(h, 'apply_material', { target: 'wall_1', slot: 'wallLeft', materialId: 'zzz' }).message).toBe('Unknown material zzz; list_materials has the catalogue');
  });

  it('takes the roof covering by the words it is asked for, in the roof action itself or as a group', () => {
    // "grey slate": both slates are grey by their tags; the pantile is grey but no slate.
    const slate = run(h, 'update_roof', { id: 'roof_1', shape: 'hip', pitch: 25, material: 'grey slate' });
    expect(slate.ok && slate.changes[0]!.text).toBe('Updated roof roof_1 in Rectangular slate roof (RoofingTiles001 "Slate scale roof" also matches "grey slate")');
    expect(slate.ok && slate.state.roofs[0]).toMatchObject({ shape: 'hip', pitch: 25, material: 'RoofingTiles003' });
    expect(ok(h, 'apply_material_to_group', { group: 'roof', materialId: 'pantile' }).roofs[0]!.material).toBe('RoofingTiles015A');
    expect(ok(cottage(), 'set_roof', { shape: 'gable', material: 'RoofingTiles001' }).roofs[0]!.material).toBe('RoofingTiles001');
    // A covering that is no roof covering stops the whole call: the roof is not reshaped without it.
    const e = refused(h, 'update_roof', { id: 'roof_1', shape: 'hip', material: 'light oak strip floor' });
    expect(e).toMatchObject({ code: 'unsupported', field: 'material', message: 'Light oak strip floor cannot go on a roof (roof); it fits a room floor, a stair' });
    // Replacing the roof keeps its covering.
    const kept = ok(ok(h, 'apply_material_to_group', { group: 'roof', materialId: 'RoofingTiles001' }), 'set_roof', { shape: 'hip' });
    expect(kept.roofs[0]).toMatchObject({ shape: 'hip', material: 'RoofingTiles001' });
  });

  it('searches the catalogue by words, best match first, within a slot', () => {
    const list = (input: unknown) => (run(h, 'list_materials', input) as { data: { materials: MaterialInfo[]; note?: string } }).data;
    const found = (input: unknown) => list(input).materials.map((m) => m.id);
    expect(found({ search: 'red brick' })).toEqual(['Bricks059', 'Bricks105']);
    expect(found({ search: 'oak', slot: 'roomFloor' })).toEqual(['WoodFloor051']);
    expect(found({ search: 'pale blue', group: 'room_walls' })).toEqual(['Paint004']);
    expect(found({})).toHaveLength(catalogue.length);
    expect(Object.keys(list({}).materials[0]!)).toEqual(['id', 'name', 'category', 'allowedSlots']);
    // One call settles it: what was asked for exists, where it goes, and what goes on a roof instead.
    expect(list({ search: 'oak', slot: 'roof' })).toEqual({
      materials: [],
      note: 'What matches "oak" cannot go on a roof: WoodFloor051 "Light oak strip floor" fits a room floor, a stair. Materials that do fit a roof: RoofingTiles003 "Rectangular slate roof", RoofingTiles001 "Slate scale roof", RoofingTiles015A "Grey pantile roof". Searching again will not change this.',
    });
    expect(list({ search: 'marble' }).note).toMatch(/^Nothing in the catalogue matches "marble"\. Its categories are facade, interiorWall, woodFloor, roof, metal\.$/);
  });
});

describe('design checks', () => {
  it('flags a strip too narrow for its use, a kitchen or bathroom with nothing in it, and a room standing apart', () => {
    let h = ok(createHouse(), 'add_room', { name: 'Bedroom', usage: 'bedroom', rect: { x: 0, z: 0, width: 2, depth: 6 } });
    h = ok(h, 'add_room', { name: 'Kitchen', usage: 'kitchen', rect: { x: 2, z: 0, width: 3, depth: 3 } });
    h = ok(h, 'add_room', { name: 'Office', usage: 'office', rect: { x: 9, z: 0, width: 3, depth: 3 } });
    h = ok(h, 'add_room', { name: 'Shed', usage: 'storage', rect: { x: 9, z: 6, width: 2, depth: 2 } });
    const kinds = (house: House) => designWarnings(house).filter((w) => ['room_too_narrow', 'room_without_fixture', 'detached_room'].includes(w.kind)).map((w) => `${w.kind}: ${w.message}`);
    expect(kinds(h)).toEqual([
      'room_too_narrow: Bedroom (room_1) is 2 m wide; a bedroom room needs at least 2.4 m',
      'room_without_fixture: Kitchen (room_2) has no kitchen fixture; give it a countertop and a sink',
      'detached_room: Office (room_3) shares no wall with another room; move it against the rest of the house',
    ]);
    expect(kinds(ok(h, 'add_fixture', { roomId: 'room_2', kind: 'sink' }))).toHaveLength(2);
  });
});
