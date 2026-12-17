import { wallLength } from '../geometry.ts';
import { LIMITS, nextId } from '../house.ts';
import { nearestOpeningOffset, openingSlots } from '../openings.ts';
import { COMPASS, OUTDOORS, boundaries, faceDirection, findRoom, joins, roomLabel as named, touching, wallsBetween, type Compass } from '../relations.ts';
import type { ActionFailure, Door, House, Opening, Room, Wall, Window } from '../types.ts';
import { S, commit, defineAction, defined, fail, findById, isFailure, m, replace } from './common.ts';

const offsetField = S.num('Distance from the wall’s start to the opening’s near edge, m. Leave it out to centre the opening on the wall, or as near the centre as it fits.', 0);
const sideField = { type: 'string', enum: COMPASS, description: 'Which side of the house the wall is on, when several fit: front is +Z, back -Z, left -X, right +X.' } as const;

/** Where on `wall` an opening `width` wide goes: the asked offset, or without one the fitting place nearest its middle. */
function spot(state: House, wall: Wall, width: number, offset: number | undefined): number | null {
  return offset ?? nearestOpeningOffset(state, wall, width, (wallLength(wall) - width) / 2);
}

/** The first of `walls` with room for the opening, and where on it. */
function firstFit(state: House, walls: Wall[], width: number, offset: number | undefined): { wall: Wall; offset: number } | null {
  for (const wall of walls) {
    const at = spot(state, wall, width, offset);
    if (at !== null) return { wall, offset: at };
  }
  return null;
}

const pieces = (walls: Wall[]) => walls.map((w) => `${w.id} ${m(wallLength(w))}`).join(', ');

/** Says how wide an opening the walls could still take, when that is at least `least`. */
function widestHint(state: House, walls: Wall[], least: number, what: string): string {
  const free = Math.max(0, ...walls.flatMap((w) => openingSlots(state, w, least).map((slot) => slot.to - slot.from + least)));
  return free >= least - 1e-9 ? `; the widest ${what} that fits is ${m(Math.floor(free * 100 + 1e-6) / 100)}` : '';
}

const doorFields = {
  width: S.num('m; default 0.9.', LIMITS.doorWidth.min, LIMITS.doorWidth.max),
  height: S.num('m; a door starts at the floor. Default 2.1.', LIMITS.doorHeight.min, LIMITS.doorHeight.max),
  hinge: { type: 'string', enum: ['left', 'right'] },
  swing: { type: 'string', enum: ['in', 'out'], description: '`in` opens towards the wall’s left side.' },
} as const;
const windowFields = {
  width: S.num('m; default 1.2.', LIMITS.windowWidth.min, LIMITS.windowWidth.max),
  height: S.num('m; default 1.2.', LIMITS.windowHeight.min, LIMITS.windowHeight.max),
  sill: S.num('Height of the window’s bottom above the floor, m; default 0.9.', 0),
} as const;

type DoorInput = { wallId?: string; between?: string[]; side?: Compass; offset?: number; width?: number; height?: number; hinge?: Door['hinge']; swing?: Door['swing'] };

/** The wall a door asked for by `between` goes in, and its offset there. */
function doorPlace(state: House, input: DoorInput, width: number): { wall: Wall; offset: number } | ActionFailure {
  const ends = input.between ?? [];
  if (ends.length !== 2 || ends[0] === ends[1]) return fail('invalid_input', `between takes two different places: two room ids, or a room id and "${OUTDOORS}"`, 'between');
  const rooms: (Room | null)[] = [];
  for (const id of ends) {
    const room = id.trim().toLowerCase() === OUTDOORS ? null : findRoom(state, id);
    if (room && 'error' in room) return fail('not_found', room.error, 'between');
    rooms.push(room);
  }
  if (rooms[0] === rooms[1]) return fail('invalid_input', 'between takes two different places', 'between');
  const [a, b] = rooms as [Room | null, Room | null];
  const inside = (a ?? b)!;
  const what = `${a ? named(a) : OUTDOORS} and ${b ? named(b) : OUTDOORS}`;
  // `side` names the face that looks outdoors, so it only narrows an entry door.
  const facing = a && b ? undefined : input.side;
  const walls = facing ? wallsBetween(state, inside.id, null, facing) : wallsBetween(state, a?.id ?? null, b?.id ?? null);
  if (walls.length === 0) {
    const where = facing ? ` on the ${facing} side` : '';
    return fail('conflict', `${what} share no wall${where}; ${named(inside)} touches ${touching(state, inside).join(', ') || 'nothing'}`, 'between');
  }
  return (
    firstFit(state, walls, width, input.offset) ??
    fail('conflict', `No wall between ${what} has room left for a ${m(width)} door (${pieces(walls)})${widestHint(state, walls, LIMITS.doorWidth.min, 'door')}`, 'between')
  );
}

export const addDoor = defineAction<DoorInput>({
  name: 'add_door',
  description:
    'Cut a door into a wall. Say where with `between`: two room ids for a door from one room to the other, or a room id and "outdoors" for an entry door (add `side` to choose the front, back, left or right of the house); the house finds the wall and centres the door. Or give `wallId`, with `offset` to place it: it must fit inside the wall, 0.2 m clear of its corners and of any wall joining it, and 0.1 m from other openings.',
  input_schema: S.object({
    between: { type: 'array', items: { type: 'string' }, minItems: 2, description: 'Two rooms (id, or name when only one room has it), or a room and "outdoors". Use instead of wallId.' },
    side: sideField,
    wallId: S.id('Wall the door is cut into. Use instead of between.'),
    offset: offsetField,
    ...doorFields,
  }),
  apply(state, input) {
    if ((input.wallId === undefined) === (input.between === undefined)) return fail('invalid_input', 'Give either between or wallId', input.wallId ? 'between' : 'wallId');
    const width = input.width ?? 0.9;
    let place: { wall: Wall; offset: number } | ActionFailure;
    if (input.between) place = doorPlace(state, input, width);
    else {
      const wall = findById(state.walls, input.wallId!, 'wall', 'wallId');
      if (isFailure(wall)) return wall;
      const at = spot(state, wall, width, input.offset);
      place = at === null ? fail('conflict', `Wall ${wall.id} (${m(wallLength(wall))}) has no room left for a ${m(width)} door`, 'wallId') : { wall, offset: at };
    }
    if (isFailure(place)) return place;
    const { wall } = place;
    const door: Door = {
      id: nextId(state, 'door'),
      kind: 'door',
      wallId: wall.id,
      offset: place.offset,
      width,
      height: input.height ?? Math.min(2.1, wall.height),
      hinge: input.hinge ?? 'left',
      swing: input.swing ?? 'in',
      materials: {},
    };
    return commit(
      state,
      { ...state, openings: [...state.openings, door] },
      [{ text: `Added door ${door.id} (${m(door.width)}) in wall ${wall.id}, between ${joins(state, wall)}`, ids: [door.id] }],
      [door.id],
    );
  },
});

type WindowInput = { wallId?: string; roomId?: string; side?: Compass; offset?: number; width?: number; height?: number; sill?: number };

/** The outdoor wall of a room a window asked for by `roomId` goes in, and its offset there. */
function windowPlace(state: House, input: Pick<WindowInput, 'roomId' | 'side' | 'offset'>, width: number): { wall: Wall; offset: number } | ActionFailure {
  const room = findRoom(state, input.roomId!);
  if ('error' in room) return fail('not_found', room.error, 'roomId');
  const outdoor = wallsBetween(state, room.id, null);
  if (outdoor.length === 0) return fail('conflict', `${named(room)} has no wall facing outdoors, so it cannot have a window`, 'roomId');
  const walls = input.side ? wallsBetween(state, room.id, null, input.side) : outdoor;
  if (walls.length === 0) {
    const sides = [...new Set(boundaries(state).flatMap((b) => (outdoor.includes(b.wall) ? [faceDirection(b.wall, b.sides[1] === null ? 'right' : 'left')] : [])))];
    return fail('conflict', `${named(room)} has no outdoor wall on the ${input.side} side; its outdoor walls face ${sides.join(', ')}`, 'side');
  }
  // A second window goes to a wall that has none before it shares one.
  const lit = new Set(state.openings.filter((o) => o.kind === 'window').map((o) => o.wallId));
  return (
    firstFit(state, [...walls.filter((w) => !lit.has(w.id)), ...walls.filter((w) => lit.has(w.id))], width, input.offset) ??
    fail('conflict', `No outdoor wall of ${named(room)} has room left for a ${m(width)} window (${pieces(walls)})${widestHint(state, walls, LIMITS.windowWidth.min, 'window')}`, 'roomId')
  );
}

export const addWindow = defineAction<WindowInput>({
  name: 'add_window',
  description:
    'Cut a window into a wall. Say where with `roomId`: the house picks an outdoor wall of that room (on `side` when given: front, back, left or right of the house; else its longest one still without a window) and centres the window. Or give `wallId`, with `offset` to place it: it must fit inside the wall and below its top, 0.2 m clear of its corners and of any wall joining it, and 0.1 m from other openings.',
  input_schema: S.object({
    roomId: S.id('Room the window lights: its id, or its name when only one room has it. Use instead of wallId.'),
    side: sideField,
    wallId: S.id('Wall the window is cut into. Use instead of roomId.'),
    offset: offsetField,
    ...windowFields,
  }),
  apply(state, input) {
    if ((input.wallId === undefined) === (input.roomId === undefined)) return fail('invalid_input', 'Give either roomId or wallId', input.wallId ? 'roomId' : 'wallId');
    const width = input.width ?? 1.2;
    let place: { wall: Wall; offset: number } | ActionFailure;
    if (input.roomId) place = windowPlace(state, input, width);
    else {
      const wall = findById(state.walls, input.wallId!, 'wall', 'wallId');
      if (isFailure(wall)) return wall;
      const at = spot(state, wall, width, input.offset);
      place = at === null ? fail('conflict', `Wall ${wall.id} (${m(wallLength(wall))}) has no room left for a ${m(width)} window`, 'wallId') : { wall, offset: at };
    }
    if (isFailure(place)) return place;
    const { wall } = place;
    const win: Window = {
      id: nextId(state, 'window'),
      kind: 'window',
      wallId: wall.id,
      offset: place.offset,
      width,
      height: input.height ?? 1.2,
      sill: input.sill ?? 0.9,
      materials: {},
    };
    return commit(
      state,
      { ...state, openings: [...state.openings, win] },
      [{ text: `Added window ${win.id} (${m(win.width)}) in wall ${wall.id}, ${input.roomId ? `lighting ${input.roomId}` : `between ${joins(state, wall)}`}`, ids: [win.id] }],
      [win.id],
    );
  },
});

type OpeningPatch = {
  wallId?: string;
  between?: string[];
  roomId?: string;
  side?: Compass;
  offset?: number;
  width?: number;
  height?: number;
  sill?: number;
  hinge?: Door['hinge'];
  swing?: Door['swing'];
};

export const updateOpening = defineAction<{ id: string } & OpeningPatch>({
  name: 'update_opening',
  description:
    'Move or resize a door or window. To move a door, give `between` (the two rooms it should join, or a room and "outdoors" with `side`): "the kitchen should open onto the living room" is one call. To move a window, give `roomId` and `side`. Or give `wallId`. It is centred where it lands unless `offset` is given. `sill` is for windows only; `hinge` and `swing` for doors only.',
  input_schema: S.object(
    {
      id: S.id('Door or window id.'),
      between: { type: 'array', items: { type: 'string' }, minItems: 2, description: 'Doors: the two rooms (id or name) the door should join, or a room and "outdoors".' },
      roomId: S.id('Windows: the room (id or name) the window should light.'),
      side: sideField,
      wallId: S.id('Another wall to move the opening to.'),
      offset: offsetField,
      width: S.num('m.', LIMITS.windowWidth.min, LIMITS.windowWidth.max),
      height: S.num('m.', LIMITS.windowHeight.min, LIMITS.windowHeight.max),
      sill: windowFields.sill,
      hinge: doorFields.hinge,
      swing: doorFields.swing,
    },
    ['id'],
  ),
  apply(state, { id, between, roomId, side, ...patch }) {
    const opening = findById(state.openings, id, 'opening');
    if (isFailure(opening)) return opening;
    if (opening.kind === 'door' && patch.sill !== undefined) return fail('invalid_input', 'A door has no sill', 'sill');
    if (opening.kind === 'window' && (patch.hinge ?? patch.swing) !== undefined) {
      return fail('invalid_input', 'A window has no hinge or swing', patch.hinge ? 'hinge' : 'swing');
    }
    if (opening.kind === 'door' && roomId !== undefined) return fail('invalid_input', 'A door is moved with between, not roomId', 'roomId');
    if (opening.kind === 'window' && between !== undefined) return fail('invalid_input', 'A window is moved with roomId and side, not between', 'between');
    const next = { ...opening, ...defined(patch) } as Opening;
    // Placed as a new one would be, with the opening itself out of the way.
    const without = { ...state, openings: state.openings.filter((o) => o.id !== id) };
    let moved = false;
    if (between !== undefined || roomId !== undefined) {
      const place = between ? doorPlace(without, { between, side, offset: patch.offset }, next.width) : windowPlace(without, { roomId, side, offset: patch.offset }, next.width);
      if (isFailure(place)) return place;
      next.wallId = place.wall.id;
      next.offset = place.offset;
      moved = true;
    } else if (patch.wallId !== undefined && patch.wallId !== opening.wallId && patch.offset === undefined) {
      const wall = findById(state.walls, patch.wallId, 'wall', 'wallId');
      if (isFailure(wall)) return wall;
      const at = nearestOpeningOffset(without, wall, next.width, (wallLength(wall) - next.width) / 2);
      if (at === null) return fail('conflict', `Wall ${wall.id} (${m(wallLength(wall))}) has no room left for the ${m(next.width)} ${next.kind} ${id}`, 'wallId');
      next.offset = at;
      moved = true;
    }
    const host = state.walls.find((w) => w.id === next.wallId);
    const text = moved && host ? `Moved ${next.kind} ${id} to wall ${host.id}, between ${joins(state, host)}` : `Updated ${next.kind} ${id}`;
    return commit(state, { ...state, openings: replace(state.openings, next) }, [{ text, ids: [id] }], [id]);
  },
});

export const deleteOpening = defineAction<{ id: string }>({
  name: 'delete_opening',
  description: 'Delete a door or window.',
  input_schema: S.object({ id: S.id('Door or window id.') }, ['id']),
  apply(state, { id }) {
    const opening = findById(state.openings, id, 'opening');
    if (isFailure(opening)) return opening;
    const wall = state.walls.find((w) => w.id === opening.wallId);
    // Says what it joined: asked to move the kitchen's door, gpt-5.4-mini deleted the bathroom's and could not tell.
    const where = wall ? `, which was between ${joins(state, wall)}` : '';
    return commit(state, { ...state, openings: state.openings.filter((o) => o.id !== id) }, [{ text: `Deleted ${opening.kind} ${id}${where}`, ids: [id] }]);
  },
});
