import { along, collinearOverlap, distance, samePoint } from '../geometry.ts';
import { DEFAULT_WALL_THICKNESS, LIMITS, levelsByElevation, nextId } from '../house.ts';
import type { ActionFailure, Change, House, Id, Level, Opening, Point2, Room, RoomUsage, Wall } from '../types.ts';
import { ROOM_USAGES } from '../types.ts';
import { S, commit, defineAction, defined, fail, findById, isFailure, replace } from './common.ts';
import { defaultWallHeight } from './structure.ts';

interface Rect {
  x: number;
  z: number;
  width: number;
  depth: number;
}

const roomFields = {
  name: { type: 'string', description: 'Display name, e.g. "Kitchen".' },
  usage: { type: 'string', enum: ROOM_USAGES, description: 'What the room is for.' },
  wallIds: {
    type: 'array',
    items: { type: 'string' },
    minItems: 3,
    description: 'Walls forming one closed loop on the room’s level, in any order.',
  },
} as const;

/**
 * Splits `wall` at the given points (on its centre line), keeping its id for the first piece.
 * Openings move to the piece they sit on; rooms using the wall get every piece.
 */
function splitWall(house: House, wall: Wall, cuts: Point2[]): House | ActionFailure {
  const sorted = [...cuts].sort((p, q) => distance(wall.start, p) - distance(wall.start, q));
  const points = [wall.start, ...sorted, wall.end];
  const bounds = points.map((p) => distance(wall.start, p));
  const pieces: Wall[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const id = i === 0 ? wall.id : nextId(house, 'wall', pieces.map((p) => p.id));
    pieces.push({ ...wall, id, start: points[i]!, end: points[i + 1]!, materials: { ...wall.materials } });
  }
  const openings: Opening[] = [];
  for (const o of house.openings) {
    if (o.wallId !== wall.id) {
      openings.push(o);
      continue;
    }
    const i = bounds.findIndex((b, k) => k < pieces.length && o.offset >= b - 1e-6 && o.offset + o.width <= bounds[k + 1]! + 1e-6);
    if (i < 0) return fail('conflict', `Opening ${o.id} sits where wall ${wall.id} would be split`, 'rect');
    openings.push({ ...o, wallId: pieces[i]!.id, offset: o.offset - bounds[i]! });
  }
  const ids = pieces.map((p) => p.id);
  return {
    ...house,
    walls: house.walls.flatMap((w) => (w.id === wall.id ? pieces : [w])),
    openings,
    rooms: house.rooms.map((r) => (r.wallIds.includes(wall.id) ? { ...r, wallIds: r.wallIds.flatMap((id) => (id === wall.id ? ids : [id])) } : r)),
  };
}

/** Walls covering the side a→b, reusing collinear walls (split where they stick out) and filling gaps. */
function sideWalls(
  house: House,
  level: Level,
  a: Point2,
  b: Point2,
  make: (start: Point2, end: Point2) => Omit<Wall, 'id'>,
): { house: House; ids: Id[]; created: Id[] } | ActionFailure {
  const L = distance(a, b);
  const covering = (h: House) =>
    h.walls.filter((w) => w.levelId === level.id && collinearOverlap(a, b, w.start, w.end) > 1e-3);

  for (const w of covering(house)) {
    const cuts = [a, b].filter((p) => {
      const t = along(w.start, w.end, p);
      return t > 1e-4 && t < distance(w.start, w.end) - 1e-4;
    });
    if (cuts.length) {
      const next = splitWall(house, w, cuts);
      if (isFailure(next)) return next;
      house = next;
    }
  }

  const spans = covering(house)
    .map((w) => {
      const [s, e] = along(a, b, w.start) <= along(a, b, w.end) ? [w.start, w.end] : [w.end, w.start];
      return { id: w.id, from: s, to: e, lo: along(a, b, s) };
    })
    .sort((x, y) => x.lo - y.lo);

  const ids: Id[] = [];
  const created: Id[] = [];
  let cursor = a;
  const fill = (to: Point2) => {
    if (distance(cursor, to) > 1e-3 && along(a, b, to) > along(a, b, cursor)) {
      const id = nextId(house, 'wall');
      house = { ...house, walls: [...house.walls, { id, ...make(cursor, to) }] };
      ids.push(id);
      created.push(id);
    }
  };
  for (const s of spans) {
    if (!samePoint(cursor, s.from)) fill(s.from);
    ids.push(s.id);
    cursor = s.to;
  }
  if (along(a, b, cursor) < L - 1e-3) fill(b);
  return { house, ids, created };
}

export const addRoom = defineAction<{
  levelId?: string;
  name?: string;
  usage?: RoomUsage;
  wallIds?: Id[];
  rect?: Rect;
  thickness?: number;
  height?: number;
}>({
  name: 'add_room',
  description:
    'Add a room, either from existing walls (`wallIds`) or as a rectangle (`rect`). A rectangle reuses walls already on its sides — a wall shared by two rooms stays one wall — and creates the missing ones.',
  input_schema: S.object({
    levelId: S.id('Level id; defaults to the lowest level.'),
    ...roomFields,
    rect: {
      type: 'object',
      description: 'Axis-aligned rectangle: corner (x, z) and its size along +X and +Z, m. Use instead of wallIds.',
      properties: {
        x: { type: 'number' },
        z: { type: 'number' },
        width: { type: 'number', exclusiveMinimum: 0 },
        depth: { type: 'number', exclusiveMinimum: 0 },
      },
      required: ['x', 'z', 'width', 'depth'],
      additionalProperties: false,
    },
    thickness: S.num('Thickness of walls a rectangle creates, m.', LIMITS.wallThickness.min, LIMITS.wallThickness.max),
    height: S.num('Height of walls a rectangle creates, m.', LIMITS.wallHeight.min, LIMITS.wallHeight.max),
  }),
  apply(state, input) {
    if ((input.wallIds === undefined) === (input.rect === undefined)) {
      return fail('invalid_input', 'Give either wallIds or rect', input.rect ? 'rect' : 'wallIds');
    }
    const level = input.levelId ? findById(state.levels, input.levelId, 'level', 'levelId') : levelsByElevation(state)[0]!;
    if (isFailure(level)) return level;

    let house = state;
    let wallIds = input.wallIds ?? [];
    const changes: Change[] = [];
    if (input.rect) {
      const { x, z, width, depth } = input.rect;
      const corners = [
        { x, z },
        { x: x + width, z },
        { x: x + width, z: z + depth },
        { x, z: z + depth },
      ];
      const make = (start: Point2, end: Point2): Omit<Wall, 'id'> => ({
        levelId: level.id,
        start,
        end,
        thickness: input.thickness ?? DEFAULT_WALL_THICKNESS,
        height: input.height ?? defaultWallHeight(level),
        materials: {},
      });
      const created: Id[] = [];
      for (let i = 0; i < 4; i++) {
        const side = sideWalls(house, level, corners[i]!, corners[(i + 1) % 4]!, make);
        if (isFailure(side)) return side;
        house = side.house;
        wallIds = [...wallIds, ...side.ids];
        created.push(...side.created);
      }
      const reused = wallIds.filter((id) => !created.includes(id));
      if (created.length) changes.push({ text: `Added walls ${created.join(', ')}`, ids: created });
      if (reused.length) changes.push({ text: `Reused walls ${reused.join(', ')}`, ids: reused });
    }

    const room: Room = {
      id: nextId(house, 'room'),
      levelId: level.id,
      name: input.name ?? `Room ${state.rooms.length + 1}`,
      usage: input.usage ?? 'other',
      wallIds,
    };
    changes.unshift({ text: `Added room ${room.name}`, ids: [room.id] });
    return commit(state, { ...house, rooms: [...house.rooms, room] }, changes, [room.id]);
  },
});

export const updateRoom = defineAction<{ id: string; name?: string; usage?: RoomUsage; wallIds?: Id[] }>({
  name: 'update_room',
  description: 'Rename a room, change its usage or the walls around it.',
  input_schema: S.object({ id: S.id('Room id.'), ...roomFields }, ['id']),
  apply(state, { id, ...patch }) {
    const room = findById(state.rooms, id, 'room');
    if (isFailure(room)) return room;
    const next = { ...room, ...defined(patch) };
    return commit(state, { ...state, rooms: replace(state.rooms, next) }, [{ text: `Updated room ${next.name}`, ids: [id] }], [id]);
  },
});

export const deleteRoom = defineAction<{ id: string; walls?: 'keep' | 'remove' }>({
  name: 'delete_room',
  description:
    'Delete a room and its fixtures. Its walls stay, as loose walls, unless `walls` is "remove": then the walls no other room uses go too, with their doors and windows. Use "remove" to take a room off the plan.',
  input_schema: S.object({ id: S.id('Room id.'), walls: { type: 'string', enum: ['keep', 'remove'], description: 'Default keep.' } }, ['id']),
  apply(state, { id, walls }) {
    const room = findById(state.rooms, id, 'room');
    if (isFailure(room)) return room;
    const fixtures = state.fixtures.filter((f) => f.roomId === id).map((f) => f.id);
    const changes: Change[] = [{ text: `Deleted room ${room.name}`, ids: [id] }];
    if (fixtures.length) changes.push({ text: `Deleted fixtures ${fixtures.join(', ')}`, ids: fixtures });
    const rooms = state.rooms.filter((r) => r.id !== id);
    const gone = new Set(walls === 'remove' ? room.wallIds.filter((w) => !rooms.some((r) => r.wallIds.includes(w))) : []);
    const openings = state.openings.filter((o) => gone.has(o.wallId)).map((o) => o.id);
    if (gone.size) changes.push({ text: `Deleted walls ${[...gone].join(', ')}`, ids: [...gone] });
    if (openings.length) changes.push({ text: `Deleted openings ${openings.join(', ')}`, ids: openings });
    return commit(
      state,
      {
        ...state,
        rooms,
        fixtures: state.fixtures.filter((f) => f.roomId !== id),
        walls: state.walls.filter((w) => !gone.has(w.id)),
        openings: state.openings.filter((o) => !gone.has(o.wallId)),
      },
      changes,
    );
  },
});
