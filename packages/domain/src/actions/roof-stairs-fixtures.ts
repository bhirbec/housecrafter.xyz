import { convexOverlap, rectangleCorners, wallLength } from '../geometry.ts';
import { LIMITS, levelsByElevation, nextId, roofLevel } from '../house.ts';
import type { ActionFailure, ActionResult, Change, Fixture, FixtureKind, House, Point2, Roof, Room, Size3, Stair } from '../types.ts';
import { checkMaterial, resolveMaterial } from '../materials.ts';
import { findRoom } from '../relations.ts';
import { roomPolygon } from '../validate.ts';
import { FIXTURE_KINDS, ROOF_SHAPES } from '../types.ts';
import { S, commit, defineAction, defined, fail, findById, isFailure, replace, type ActionContext } from './common.ts';
import { alsoMatching } from './materials-queries.ts';

const roofFields = {
  shape: { type: 'string', enum: ROOF_SHAPES, description: 'gable: two slopes and a ridge; hip: four slopes; flat: a slab.' },
  pitch: S.num('Degrees; 0 for a flat roof.', 0, LIMITS.gablePitch.max),
  overhang: S.num('How far the roof sticks out past the walls, m.', LIMITS.roofOverhang.min, LIMITS.roofOverhang.max),
  material: { type: 'string', description: 'The roof covering: a material id, its name, or the words it is asked for by ("grey slate", "thatch").' },
} as const;

type RoofInput = { shape?: Roof['shape']; pitch?: number; overhang?: number; material?: string };

/** The covering a roof action was asked for, checked against the catalogue: its id and what to say of it. */
function covering(ctx: ActionContext, asked: string | undefined): { id?: string; said: string } | ActionFailure {
  if (asked === undefined) return { said: '' };
  if (!ctx.materials) return fail('unsupported', 'No material catalogue is loaded', 'material');
  const found = resolveMaterial(ctx.materials, asked, 'roof');
  const err = checkMaterial(ctx.materials, found?.material.id ?? asked, 'roof');
  if (err) return { ok: false, error: { ...err, field: 'material' } };
  return { id: found!.material.id, said: ` in ${found!.material.name}${alsoMatching(found!.others, asked)}` };
}

export const setRoof = defineAction<RoofInput>({
  name: 'set_roof',
  description: 'Put a roof on the highest level that has walls, replacing the house’s roof (its covering is kept unless `material` is given). Refused while the house has no walls.',
  input_schema: S.object(roofFields),
  apply(state, input, ctx) {
    const level = roofLevel(state);
    if (!level) return fail('conflict', 'A roof sits on walls; add walls before setting a roof');
    const cover = covering(ctx, input.material);
    if (isFailure(cover)) return cover;
    const old = state.roofs.find((r) => r.levelId === level.id) ?? state.roofs[0];
    const shape = input.shape ?? 'gable';
    const roof: Roof = {
      id: old?.id ?? nextId(state, 'roof'),
      levelId: level.id,
      shape,
      pitch: input.pitch ?? (shape === 'flat' ? 0 : 35),
      overhang: input.overhang ?? 0.3,
      ...((cover.id ?? old?.material) ? { material: cover.id ?? old!.material } : {}),
    };
    return commit(
      state,
      { ...state, roofs: [...state.roofs.filter((r) => r.id !== old?.id), roof] },
      [{ text: `Set a ${shape} roof on ${level.name}${cover.said}`, ids: [roof.id] }],
      [roof.id],
    );
  },
});

export const updateRoof = defineAction<{ id: string } & RoofInput>({
  name: 'update_roof',
  description: 'Change a roof’s shape (flat, gable, hip), pitch, overhang or covering. Switching to flat sets the pitch to 0. The roof stays on the highest level that has walls.',
  input_schema: S.object({ id: S.id('Roof id.'), ...roofFields }, ['id']),
  apply(state, { id, material, ...patch }, ctx) {
    const roof = findById(state.roofs, id, 'roof');
    if (isFailure(roof)) return roof;
    const cover = covering(ctx, material);
    if (isFailure(cover)) return cover;
    const level = roofLevel(state);
    if (!level) return fail('conflict', 'A roof sits on walls; add walls before changing the roof', 'id');
    const next = { ...roof, ...defined(patch), levelId: level.id, ...(cover.id ? { material: cover.id } : {}) };
    if (patch.shape === 'flat' && patch.pitch === undefined) next.pitch = 0;
    if (patch.shape && patch.shape !== 'flat' && patch.pitch === undefined && roof.shape === 'flat') next.pitch = 35;
    return commit(state, { ...state, roofs: replace(state.roofs, next) }, [{ text: `Updated roof ${id}${cover.said}`, ids: [id] }], [id]);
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

const FIXTURE_SIZES: Record<FixtureKind, Size3> = {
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

/** How far in front of a door, on both sides of its wall, nothing is stood: room to walk through it. */
const DOOR_CLEARANCE = 0.9;

/**
 * Places for a fixture with its back against each wall of `room`, facing in: along every wall in
 * 25 cm steps, 2 cm off its face, leaving the way through each of the room's doors clear.
 */
function againstWalls(state: House, room: Room, size: Size3): { position: Point2; rotation: number }[] {
  const poly = roomPolygon(state, room);
  if (!poly) return [];
  const cx = poly.reduce((sum, p) => sum + p.x, 0) / poly.length;
  const cz = poly.reduce((sum, p) => sum + p.z, 0) / poly.length;
  const round = (v: number) => Math.round(v * 100) / 100;
  const out: { position: Point2; rotation: number }[] = [];
  const doorways = state.openings.flatMap((o) => {
    const wall = o.kind === 'door' && room.wallIds.includes(o.wallId) ? state.walls.find((w) => w.id === o.wallId) : undefined;
    if (!wall) return [];
    const len = wallLength(wall);
    const u = { x: (wall.end.x - wall.start.x) / len, z: (wall.end.z - wall.start.z) / len };
    const mid = o.offset + o.width / 2;
    const turn = (-Math.atan2(u.z, u.x) * 180) / Math.PI;
    return [rectangleCorners({ x: wall.start.x + u.x * mid, z: wall.start.z + u.z * mid }, o.width + 0.2, 2 * DOOR_CLEARANCE, turn)];
  });
  for (const wallId of room.wallIds) {
    const wall = state.walls.find((w) => w.id === wallId);
    if (!wall) continue;
    const len = wallLength(wall);
    const u = { x: (wall.end.x - wall.start.x) / len, z: (wall.end.z - wall.start.z) / len };
    // The wall's normal that points into the room.
    let n = { x: -u.z, z: u.x };
    if ((cx - (wall.start.x + wall.end.x) / 2) * n.x + (cz - (wall.start.z + wall.end.z) / 2) * n.z < 0) n = { x: -n.x, z: -n.z };
    const inset = wall.thickness / 2 + size.depth / 2 + 0.02;
    // Three.js turns local +z, the fixture's front, to (sin θ, cos θ): face it into the room.
    const rotation = (Math.round((Math.atan2(n.x, n.z) * 180) / Math.PI) + 360) % 360;
    for (let a = size.width / 2 + 0.3; a <= len - size.width / 2 - 0.3 + 1e-6; a += 0.25) {
      const position = { x: round(wall.start.x + u.x * a + n.x * inset), z: round(wall.start.z + u.z * a + n.z * inset) };
      const footprint = rectangleCorners(position, size.width, size.depth, rotation);
      if (!doorways.some((d) => convexOverlap(footprint, d))) out.push({ position, rotation });
    }
  }
  return out;
}

export const addFixture = defineAction<{ roomId: string; kind: FixtureKind } & FixtureInput>({
  name: 'add_fixture',
  description:
    'Add fixed kitchen or bathroom equipment to a room: countertop, sink, cabinet (tall built-in), washbasin, shower, bathtub or wc. Leave out position (and rotation) to stand it with its back against a free stretch of the room’s walls. A given footprint must be inside the room, clear of every wall and of other fixtures; at rotation 0 its back is towards -Z.',
  input_schema: S.object(
    { roomId: S.id('Room id, or its name when only one room has it.'), kind: { type: 'string', enum: FIXTURE_KINDS }, ...fixtureFields },
    ['roomId', 'kind'],
  ),
  apply(state, input) {
    const room = findRoom(state, input.roomId);
    if ('error' in room) return fail('not_found', room.error, 'roomId');
    const size = { ...FIXTURE_SIZES[input.kind], ...defined(input.size ?? {}) };
    const id = nextId(state, 'fixture');
    const at = (position: Point2, rotation: number): ActionResult => {
      const fixture: Fixture = { id, roomId: room.id, kind: input.kind, position, rotation, size };
      return commit(
        state,
        { ...state, fixtures: [...state.fixtures, fixture] },
        [{ text: `Added ${fixture.kind} ${fixture.id} in ${room.name}`, ids: [fixture.id] }],
        [fixture.id],
      );
    };
    if (input.position) return at(input.position, input.rotation ?? 0);
    for (const spot of againstWalls(state, room, size)) {
      const placed = at(spot.position, input.rotation ?? spot.rotation);
      if (placed.ok) return placed;
    }
    return fail('conflict', `${room.name} (${room.id}) has no free stretch of wall for a ${input.kind}; give a position, or make room`, 'roomId');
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
