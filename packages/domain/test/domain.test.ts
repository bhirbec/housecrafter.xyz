import { describe, expect, it } from 'vitest';
import {
  History,
  createActions,
  createHouse,
  createMaterialRegistry,
  deserialize,
  serialize,
  validateHouse,
  type ActionResult,
  type ActionSuccess,
  type House,
} from '../src/index.ts';

const materials = createMaterialRegistry([
  { id: 'oak_floor', name: 'Oak floor', category: 'wood', allowedSlots: ['roomFloor'] },
  { id: 'white_paint', name: 'White paint', category: 'paint', allowedSlots: ['wallLeft', 'wallRight', 'roomCeiling'] },
]);
const actions = createActions({ materials });

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.values(o).forEach(deepFreeze);
    Object.freeze(o);
  }
  return o;
}

function run(state: House, name: string, input: unknown): ActionResult {
  return actions[name]!.run(deepFreeze(state), input);
}

function ok(state: House, name: string, input: unknown): ActionSuccess {
  const r = run(state, name, input);
  if (!r.ok) throw new Error(`${name} failed: ${r.error.code} ${r.error.message}`);
  expect(validateHouse(r.state)).toEqual([]);
  return r;
}

function errorOf(r: ActionResult) {
  if (r.ok) throw new Error('expected a failure');
  return r.error;
}

/** A 4 × 4 m room at the origin. */
function oneRoom() {
  return ok(createHouse(), 'add_room', { name: 'Living', usage: 'living', rect: { x: 0, z: 0, width: 4, depth: 4 } }).state;
}

function wallAtX(state: House, x: number) {
  return state.walls.find((w) => w.start.x === x && w.end.x === x)!;
}

describe('action registry', () => {
  it('has every action of the contract, each with an object schema', () => {
    const names = [
      'add_level', 'update_level', 'delete_level', 'add_wall', 'update_wall', 'delete_wall',
      'add_room', 'update_room', 'delete_room', 'add_door', 'add_window', 'update_opening',
      'delete_opening', 'set_roof', 'update_roof', 'remove_roof', 'add_stair', 'update_stair',
      'delete_stair', 'add_fixture', 'update_fixture', 'delete_fixture', 'add_column', 'update_column',
      'delete_column', 'add_railing', 'update_railing', 'delete_railing', 'add_chimney', 'update_chimney',
      'delete_chimney', 'list_materials', 'apply_material', 'apply_material_to_group', 'start_from_plan', 'get_house', 'list_objects', 'validate_house',
    ];
    expect(Object.keys(actions).sort()).toEqual([...names].sort());
    for (const a of Object.values(actions)) {
      expect(a.input_schema.type).toBe('object');
      expect(a.description.length).toBeGreaterThan(0);
    }
  });

  it('refuses input that does not match the schema', () => {
    expect(errorOf(run(createHouse(), 'add_wall', { start: { x: 0, z: 0 } }))).toMatchObject({ code: 'invalid_input', field: 'end' });
    expect(errorOf(run(createHouse(), 'add_wall', { start: { x: 0, z: 0 }, end: { x: 3, z: 0 }, thickness: 1 }))).toMatchObject({
      code: 'out_of_range',
      field: 'thickness',
    });
  });
});

describe('rooms and walls', () => {
  it('shares one wall between two adjacent rectangle rooms', () => {
    const state = ok(oneRoom(), 'add_room', { name: 'Kitchen', usage: 'kitchen', rect: { x: 4, z: 0, width: 3, depth: 4 } }).state;
    expect(state.walls).toHaveLength(7);
    const shared = wallAtX(state, 4);
    expect(state.rooms.every((r) => r.wallIds.includes(shared.id))).toBe(true);
  });

  it('splits a longer collinear wall instead of overlapping it', () => {
    const state = ok(oneRoom(), 'add_room', { rect: { x: 4, z: 0, width: 3, depth: 2 } }).state;
    const onX4 = state.walls.filter((w) => w.start.x === 4 && w.end.x === 4);
    expect(onX4).toHaveLength(2);
    expect(state.rooms[0]!.wallIds).toHaveLength(5);
  });

  it('refuses deleting a wall a room uses', () => {
    const state = oneRoom();
    expect(errorOf(run(state, 'delete_wall', { id: state.walls[0]!.id })).code).toBe('conflict');
  });

  it('moves joined walls with a moved wall end, keeping the room closed', () => {
    const state = oneRoom();
    const right = wallAtX(state, 4);
    const next = ok(state, 'update_wall', { id: right.id, start: { x: 5, z: right.start.z }, end: { x: 5, z: right.end.z } }).state;
    expect(next.walls.filter((w) => w.start.x === 5 || w.end.x === 5)).toHaveLength(3);
  });
});

describe('openings', () => {
  it('refuses a door outside its wall', () => {
    const state = oneRoom();
    const err = errorOf(run(state, 'add_door', { wallId: state.walls[0]!.id, offset: 3.5, width: 0.9 }));
    expect(err.code).toBe('out_of_range');
  });

  it('refuses overlapping openings on one wall', () => {
    const state = oneRoom();
    const wallId = state.walls[0]!.id;
    const withDoor = ok(state, 'add_door', { wallId, offset: 0.5, width: 0.9 }).state;
    expect(errorOf(run(withDoor, 'add_window', { wallId, offset: 1.2, width: 1 })).code).toBe('conflict');
    ok(withDoor, 'add_window', { wallId, offset: 2, width: 1 });
  });

  it('refuses a window whose top is above the wall', () => {
    const state = oneRoom();
    const err = errorOf(run(state, 'add_window', { wallId: state.walls[0]!.id, offset: 1, sill: 1.5, height: 1.5 }));
    expect(err.code).toBe('out_of_range');
  });
});

describe('stairs and roof', () => {
  it('refuses a stair with one level and accepts it with two', () => {
    const state = oneRoom();
    expect(errorOf(run(state, 'add_stair', { position: { x: 1, z: 1 } })).code).toBe('unsupported');
    const twoLevels = ok(state, 'add_level', { name: 'First floor' }).state;
    const stair = ok(twoLevels, 'add_stair', { position: { x: 1, z: 1 } });
    expect(stair.state.stairs[0]).toMatchObject({ fromLevelId: 'level_1', toLevelId: 'level_2' });
  });

  it('puts the roof on the top level and refuses a pitched flat roof', () => {
    const state = ok(oneRoom(), 'set_roof', { shape: 'flat' }).state;
    expect(state.roofs[0]).toMatchObject({ levelId: 'level_1', pitch: 0 });
    expect(errorOf(run(state, 'update_roof', { id: state.roofs[0]!.id, pitch: 20 })).code).toBe('out_of_range');
  });

  it('puts the roof on the highest level with walls, not on an empty level above', () => {
    const twoLevels = ok(oneRoom(), 'add_level', { name: 'First floor' }).state;
    const roofed = ok(twoLevels, 'set_roof', {}).state;
    expect(roofed.roofs[0]).toMatchObject({ levelId: 'level_1' });
    expect(ok(roofed, 'update_roof', { id: roofed.roofs[0]!.id, overhang: 0.5 }).state.roofs[0]).toMatchObject({ levelId: 'level_1' });
    expect(ok(roofed, 'remove_roof', {}).state.roofs).toEqual([]);
  });

  it('refuses a roof while the house has no walls', () => {
    const twoLevels = ok(createHouse(), 'add_level', {}).state;
    expect(errorOf(run(twoLevels, 'set_roof', {})).code).toBe('conflict');
  });

  it('moves a new roof up once the level above has walls', () => {
    const twoLevels = ok(oneRoom(), 'add_level', { name: 'First floor' }).state;
    const roofed = ok(twoLevels, 'set_roof', {}).state;
    const upstairs = { name: 'Bedroom', levelId: 'level_2', rect: { x: 0, z: 0, width: 4, depth: 4 } };
    expect(errorOf(run(roofed, 'add_room', upstairs)).code).toBe('conflict');
    const built = ok(ok(roofed, 'remove_roof', {}).state, 'add_room', upstairs).state;
    expect(ok(built, 'set_roof', {}).state.roofs[0]).toMatchObject({ levelId: 'level_2' });
  });

  it('reports a roof whose level has no walls', () => {
    const twoLevels = ok(oneRoom(), 'add_level', {}).state;
    const floating = { ...twoLevels, roofs: [{ id: 'roof_1', levelId: 'level_2', shape: 'flat' as const, pitch: 0, overhang: 0.3 }] };
    expect(validateHouse(floating)).toMatchObject([{ code: 'conflict', ids: ['roof_1'], field: 'levelId' }]);
    expect(ok(floating, 'set_roof', {}).state.roofs).toMatchObject([{ id: 'roof_1', levelId: 'level_1' }]);
    const bare = { ...createHouse(), roofs: floating.roofs.map((r) => ({ ...r, levelId: 'level_1' })) };
    expect(validateHouse(bare)).toMatchObject([{ code: 'conflict', ids: ['roof_1'] }]);
  });
});

describe('fixtures', () => {
  it('refuses a fixture outside its room or through a wall, accepts one inside', () => {
    const state = oneRoom();
    const roomId = state.rooms[0]!.id;
    expect(errorOf(run(state, 'add_fixture', { roomId, kind: 'bathtub', position: { x: 6, z: 2 } })).code).toBe('out_of_range');
    expect(errorOf(run(state, 'add_fixture', { roomId, kind: 'shower', position: { x: 0.5, z: 2 } })).code).toBe('conflict');
    ok(state, 'add_fixture', { roomId, kind: 'shower', position: { x: 0.6, z: 2 } });
  });
});

describe('materials', () => {
  it('refuses a material on a slot it is not allowed on', () => {
    const state = oneRoom();
    const roomId = state.rooms[0]!.id;
    const err = errorOf(run(state, 'apply_material', { target: state.walls[0]!.id, slot: 'wallLeft', materialId: 'oak_floor' }));
    expect(err).toMatchObject({ code: 'unsupported', field: 'slot' });
    const floored = ok(state, 'apply_material', { target: roomId, slot: 'roomFloor', materialId: 'oak_floor' }).state;
    expect(floored.rooms[0]!.floorMaterial).toBe('oak_floor');
  });

  it('refuses a slot the target does not have', () => {
    const state = oneRoom();
    const err = errorOf(run(state, 'apply_material', { target: state.rooms[0]!.id, slot: 'wallLeft', materialId: 'white_paint' }));
    expect(err.code).toBe('unsupported');
  });
});

describe('state safety', () => {
  it('leaves the state unchanged on failure', () => {
    const state = oneRoom();
    const before = JSON.stringify(state);
    const r = run(state, 'delete_wall', { id: state.walls[0]!.id });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(state)).toBe(before);
  });

  it('undoes one action, and a group in one step', () => {
    const history = new History(actions, createHouse());
    history.apply('add_room', { rect: { x: 0, z: 0, width: 4, depth: 4 } });
    const afterRoom = history.state;
    history.group(() => {
      history.apply('add_door', { wallId: history.state.walls[0]!.id, offset: 1 });
      history.apply('set_roof', {});
      history.apply('delete_wall', { id: 'wall_1' }); // refused, no step
    });
    expect(history.state.openings).toHaveLength(1);
    expect(history.undo()).toBe(true);
    expect(history.state).toBe(afterRoom);
    expect(history.undo()).toBe(true);
    expect(history.state).toEqual(createHouse());
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(true);
    expect(history.state).toBe(afterRoom);
  });

  it('round-trips through serialize/deserialize and refuses another schemaVersion', () => {
    const state = ok(oneRoom(), 'add_door', { wallId: 'wall_1', offset: 1 }).state;
    const back = deserialize(serialize(state));
    expect(back).toEqual({ ok: true, house: state });
    const err = deserialize(JSON.stringify({ ...state, schemaVersion: 2 }));
    expect(err).toMatchObject({ ok: false, error: { code: 'unsupported', field: 'schemaVersion' } });
  });
});
