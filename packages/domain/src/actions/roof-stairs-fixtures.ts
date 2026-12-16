import { LIMITS, levelsByElevation, nextId, roofLevel } from '../house.ts';
import type { Change, Fixture, FixtureKind, Point2, Roof, Size3, Stair } from '../types.ts';
import { FIXTURE_KINDS, ROOF_SHAPES } from '../types.ts';
import { S, commit, defineAction, defined, fail, findById, isFailure, replace } from './common.ts';

const roofFields = {
  shape: { type: 'string', enum: ROOF_SHAPES, description: 'gable: two slopes and a ridge; hip: four slopes; flat: a slab.' },
  pitch: S.num('Degrees; 0 for a flat roof.', 0, LIMITS.gablePitch.max),
  overhang: S.num('How far the roof sticks out past the walls, m.', LIMITS.roofOverhang.min, LIMITS.roofOverhang.max),
} as const;

type RoofInput = { shape?: Roof['shape']; pitch?: number; overhang?: number };

export const setRoof = defineAction<RoofInput>({
  name: 'set_roof',
  description: 'Put a roof on the highest level that has walls, replacing the house’s roof. Refused while the house has no walls.',
  input_schema: S.object(roofFields),
  apply(state, input) {
    const level = roofLevel(state);
    if (!level) return fail('conflict', 'A roof sits on walls; add walls before setting a roof');
    const old = state.roofs.find((r) => r.levelId === level.id) ?? state.roofs[0];
    const shape = input.shape ?? 'gable';
    const roof: Roof = {
      id: old?.id ?? nextId(state, 'roof'),
      levelId: level.id,
      shape,
      pitch: input.pitch ?? (shape === 'flat' ? 0 : 35),
      overhang: input.overhang ?? 0.3,
      ...(old?.material ? { material: old.material } : {}),
    };
    return commit(
      state,
      { ...state, roofs: [...state.roofs.filter((r) => r.id !== old?.id), roof] },
      [{ text: `Set a ${shape} roof on ${level.name}`, ids: [roof.id] }],
      [roof.id],
    );
  },
});

export const updateRoof = defineAction<{ id: string } & RoofInput>({
  name: 'update_roof',
  description: 'Change a roof’s shape (flat, gable, hip), pitch or overhang. Switching to flat sets the pitch to 0. The roof stays on the highest level that has walls.',
  input_schema: S.object({ id: S.id('Roof id.'), ...roofFields }, ['id']),
  apply(state, { id, ...patch }) {
    const roof = findById(state.roofs, id, 'roof');
    if (isFailure(roof)) return roof;
    const level = roofLevel(state);
    if (!level) return fail('conflict', 'A roof sits on walls; add walls before changing the roof', 'id');
    const next = { ...roof, ...defined(patch), levelId: level.id };
    if (patch.shape === 'flat' && patch.pitch === undefined) next.pitch = 0;
    if (patch.shape && patch.shape !== 'flat' && patch.pitch === undefined && roof.shape === 'flat') next.pitch = 35;
    return commit(state, { ...state, roofs: replace(state.roofs, next) }, [{ text: `Updated roof ${id}`, ids: [id] }], [id]);
  },
});

export const removeRoof = defineAction<{ id?: string }>({
  name: 'remove_roof',
  description: 'Remove the roof (by id, or the house’s roof), and the chimneys standing on it.',
  input_schema: S.object({ id: S.id('Roof id; defaults to the house’s roof.') }),
  apply(state, { id }) {
    const roof = id ? state.roofs.find((r) => r.id === id) : state.roofs[0];
    if (!roof) return fail('not_found', id ? `No roof ${id}` : 'The house has no roof', 'id');
    const roofs = state.roofs.filter((r) => r.id !== roof.id);
    const changes: Change[] = [{ text: `Removed roof ${roof.id}`, ids: [roof.id] }];
    const chimneys = roofs.length ? [] : state.chimneys.map((c) => c.id);
    if (chimneys.length) changes.push({ text: `Removed chimneys ${chimneys.join(', ')}`, ids: chimneys });
    return commit(state, { ...state, roofs, chimneys: roofs.length ? state.chimneys : [] }, changes);
  },
});

const stairFields = {
  position: S.point('Centre of the bottom step’s front edge, m.'),
  rotation: S.num('Degrees about Y; at 0 the stair climbs towards +Z.'),
  width: S.num('m.', LIMITS.stairWidth.min, LIMITS.stairWidth.max),
  run: S.num('Horizontal length of the flight, m.', LIMITS.stairRun.min, LIMITS.stairRun.max),
} as const;

type StairInput = { position?: Point2; rotation?: number; width?: number; run?: number };

export const addStair = defineAction<{ fromLevelId?: string; position: Point2 } & StairInput>({
  name: 'add_stair',
  description: 'Add a straight stair from a level to the level directly above. Needs at least two levels.',
  input_schema: S.object(
    { fromLevelId: S.id('Bottom level; defaults to the lowest level.'), ...stairFields },
    ['position'],
  ),
  apply(state, input) {
    const levels = levelsByElevation(state);
    if (levels.length < 2) return fail('unsupported', 'A stair needs two levels; add a level first', 'fromLevelId');
    const i = input.fromLevelId ? levels.findIndex((l) => l.id === input.fromLevelId) : 0;
    if (i < 0) return fail('not_found', `No level ${input.fromLevelId}`, 'fromLevelId');
    const to = levels[i + 1];
    if (!to) return fail('conflict', `No level above ${levels[i]!.id}`, 'fromLevelId');
    const stair: Stair = {
      id: nextId(state, 'stair'),
      fromLevelId: levels[i]!.id,
      toLevelId: to.id,
      position: input.position,
      rotation: input.rotation ?? 0,
      width: input.width ?? 0.9,
      run: input.run ?? 3.5,
    };
    return commit(
      state,
      { ...state, stairs: [...state.stairs, stair] },
      [{ text: `Added stair ${stair.id} from ${levels[i]!.name} to ${to.name}`, ids: [stair.id] }],
      [stair.id],
    );
  },
});

export const updateStair = defineAction<{ id: string } & StairInput>({
  name: 'update_stair',
  description: 'Move, turn or resize a stair.',
  input_schema: S.object({ id: S.id('Stair id.'), ...stairFields }, ['id']),
  apply(state, { id, ...patch }) {
    const stair = findById(state.stairs, id, 'stair');
    if (isFailure(stair)) return stair;
    return commit(state, { ...state, stairs: replace(state.stairs, { ...stair, ...defined(patch) }) }, [{ text: `Updated stair ${id}`, ids: [id] }], [id]);
  },
});

export const deleteStair = defineAction<{ id: string }>({
  name: 'delete_stair',
  description: 'Delete a stair.',
  input_schema: S.object({ id: S.id('Stair id.') }, ['id']),
  apply(state, { id }) {
    const stair = findById(state.stairs, id, 'stair');
    if (isFailure(stair)) return stair;
    return commit(state, { ...state, stairs: state.stairs.filter((s) => s.id !== id) }, [{ text: `Deleted stair ${id}`, ids: [id] }]);
  },
});

export const FIXTURE_SIZES: Record<FixtureKind, Size3> = {
  countertop: { width: 1.2, depth: 0.6, height: 0.9 },
  sink: { width: 0.6, depth: 0.5, height: 0.9 },
  cabinet: { width: 0.6, depth: 0.6, height: 2.1 },
  washbasin: { width: 0.6, depth: 0.45, height: 0.85 },
  shower: { width: 0.9, depth: 0.9, height: 2 },
  bathtub: { width: 1.7, depth: 0.75, height: 0.55 },
  wc: { width: 0.4, depth: 0.7, height: 0.8 },
};

const sizeSchema = {
  type: 'object',
  description: 'Footprint width (local X) and depth (local Z), and height, m.',
  properties: {
    width: S.num('m.', LIMITS.fixtureSize.min, LIMITS.fixtureSize.max),
    depth: S.num('m.', LIMITS.fixtureSize.min, LIMITS.fixtureSize.max),
    height: S.num('m.', LIMITS.fixtureSize.min, LIMITS.fixtureSize.max),
  },
  additionalProperties: false,
} as const;

const fixtureFields = {
  position: S.point('Centre of the footprint, m.'),
  rotation: S.num('Degrees about Y.'),
  size: sizeSchema,
} as const;

type FixtureInput = { position?: Point2; rotation?: number; size?: Partial<Size3> };

export const addFixture = defineAction<{ roomId: string; kind: FixtureKind; position: Point2 } & FixtureInput>({
  name: 'add_fixture',
  description:
    'Add fixed kitchen or bathroom equipment to a room: countertop, sink, cabinet (tall built-in), washbasin, shower, bathtub or wc. Its footprint must be inside the room and clear of every wall; at rotation 0 its back is towards -Z.',
  input_schema: S.object(
    { roomId: S.id('Room id.'), kind: { type: 'string', enum: FIXTURE_KINDS }, ...fixtureFields },
    ['roomId', 'kind', 'position'],
  ),
  apply(state, input) {
    const room = findById(state.rooms, input.roomId, 'room', 'roomId');
    if (isFailure(room)) return room;
    const fixture: Fixture = {
      id: nextId(state, 'fixture'),
      roomId: room.id,
      kind: input.kind,
      position: input.position,
      rotation: input.rotation ?? 0,
      size: { ...FIXTURE_SIZES[input.kind], ...defined(input.size ?? {}) },
    };
    return commit(
      state,
      { ...state, fixtures: [...state.fixtures, fixture] },
      [{ text: `Added ${fixture.kind} ${fixture.id} in ${room.name}`, ids: [fixture.id] }],
      [fixture.id],
    );
  },
});

export const updateFixture = defineAction<{ id: string; roomId?: string } & FixtureInput>({
  name: 'update_fixture',
  description: 'Move, turn or resize a fixture, or move it to another room.',
  input_schema: S.object({ id: S.id('Fixture id.'), roomId: S.id('Room id.'), ...fixtureFields }, ['id']),
  apply(state, { id, size, ...patch }) {
    const fixture = findById(state.fixtures, id, 'fixture');
    if (isFailure(fixture)) return fixture;
    const next: Fixture = { ...fixture, ...defined(patch), size: { ...fixture.size, ...defined(size ?? {}) } };
    return commit(state, { ...state, fixtures: replace(state.fixtures, next) }, [{ text: `Updated ${next.kind} ${id}`, ids: [id] }], [id]);
  },
});

export const deleteFixture = defineAction<{ id: string }>({
  name: 'delete_fixture',
  description: 'Delete a fixture.',
  input_schema: S.object({ id: S.id('Fixture id.') }, ['id']),
  apply(state, { id }) {
    const fixture = findById(state.fixtures, id, 'fixture');
    if (isFailure(fixture)) return fixture;
    return commit(state, { ...state, fixtures: state.fixtures.filter((f) => f.id !== id) }, [{ text: `Deleted ${fixture.kind} ${id}`, ids: [id] }]);
  },
});
