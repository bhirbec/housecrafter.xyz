import { wallLength } from '../geometry.ts';
import { LIMITS, nextId } from '../house.ts';
import { nearestOpeningOffset } from '../openings.ts';
import type { ActionFailure, Door, House, Opening, Wall, Window } from '../types.ts';
import { S, commit, defineAction, defined, fail, findById, isFailure, m, replace } from './common.ts';

const placement = {
  wallId: S.id('Wall the opening is cut into.'),
  offset: S.num('Distance from the wall’s start to the opening’s near edge, m. Leave it out to centre the opening on the wall, or as near the centre as it fits.', 0),
} as const;

/** The asked offset, or without one the fitting place nearest the wall's middle. */
function placed(state: House, wall: Wall, width: number, offset: number | undefined, what: string): number | ActionFailure {
  if (offset !== undefined) return offset;
  const length = wallLength(wall);
  return nearestOpeningOffset(state, wall, width, (length - width) / 2) ?? fail('conflict', `Wall ${wall.id} (${m(length)}) has no room left for a ${m(width)} ${what}`, 'wallId');
}
const doorFields = {
  width: S.num('m.', LIMITS.doorWidth.min, LIMITS.doorWidth.max),
  height: S.num('m; a door starts at the floor.', LIMITS.doorHeight.min, LIMITS.doorHeight.max),
  hinge: { type: 'string', enum: ['left', 'right'] },
  swing: { type: 'string', enum: ['in', 'out'], description: '`in` opens towards the wall’s left side.' },
} as const;
const windowFields = {
  width: S.num('m.', LIMITS.windowWidth.min, LIMITS.windowWidth.max),
  height: S.num('m.', LIMITS.windowHeight.min, LIMITS.windowHeight.max),
  sill: S.num('Height of the window’s bottom above the floor, m.', 0),
} as const;

export const addDoor = defineAction<{ wallId: string; offset?: number; width?: number; height?: number; hinge?: Door['hinge']; swing?: Door['swing'] }>({
  name: 'add_door',
  description: 'Cut a door into a wall. It must fit inside the wall, 0.2 m clear of its corners and of any wall joining it, and 0.1 m from other openings.',
  input_schema: S.object({ ...placement, ...doorFields }, ['wallId']),
  apply(state, input) {
    const wall = findById(state.walls, input.wallId, 'wall', 'wallId');
    if (isFailure(wall)) return wall;
    const width = input.width ?? 0.9;
    const offset = placed(state, wall, width, input.offset, 'door');
    if (isFailure(offset)) return offset;
    const door: Door = {
      id: nextId(state, 'door'),
      kind: 'door',
      wallId: wall.id,
      offset,
      width,
      height: input.height ?? Math.min(2.1, wall.height),
      hinge: input.hinge ?? 'left',
      swing: input.swing ?? 'in',
      materials: {},
    };
    return commit(
      state,
      { ...state, openings: [...state.openings, door] },
      [{ text: `Added door ${door.id} (${m(door.width)}) in wall ${wall.id}`, ids: [door.id] }],
      [door.id],
    );
  },
});

export const addWindow = defineAction<{ wallId: string; offset?: number; width?: number; height?: number; sill?: number }>({
  name: 'add_window',
  description: 'Cut a window into a wall. It must fit inside the wall and below its top, 0.2 m clear of its corners and of any wall joining it, and 0.1 m from other openings.',
  input_schema: S.object({ ...placement, ...windowFields }, ['wallId']),
  apply(state, input) {
    const wall = findById(state.walls, input.wallId, 'wall', 'wallId');
    if (isFailure(wall)) return wall;
    const width = input.width ?? 1.2;
    const offset = placed(state, wall, width, input.offset, 'window');
    if (isFailure(offset)) return offset;
    const win: Window = {
      id: nextId(state, 'window'),
      kind: 'window',
      wallId: wall.id,
      offset,
      width,
      height: input.height ?? 1.2,
      sill: input.sill ?? 0.9,
      materials: {},
    };
    return commit(
      state,
      { ...state, openings: [...state.openings, win] },
      [{ text: `Added window ${win.id} (${m(win.width)}) in wall ${wall.id}`, ids: [win.id] }],
      [win.id],
    );
  },
});

type OpeningPatch = { offset?: number; width?: number; height?: number; sill?: number; hinge?: Door['hinge']; swing?: Door['swing'] };

export const updateOpening = defineAction<{ id: string } & OpeningPatch>({
  name: 'update_opening',
  description: 'Move or resize a door or window. `sill` is for windows only; `hinge` and `swing` for doors only.',
  input_schema: S.object(
    {
      id: S.id('Door or window id.'),
      offset: placement.offset,
      width: S.num('m.', LIMITS.windowWidth.min, LIMITS.windowWidth.max),
      height: S.num('m.', LIMITS.windowHeight.min, LIMITS.windowHeight.max),
      sill: windowFields.sill,
      hinge: doorFields.hinge,
      swing: doorFields.swing,
    },
    ['id'],
  ),
  apply(state, { id, ...patch }) {
    const opening = findById(state.openings, id, 'opening');
    if (isFailure(opening)) return opening;
    if (opening.kind === 'door' && patch.sill !== undefined) return fail('invalid_input', 'A door has no sill', 'sill');
    if (opening.kind === 'window' && (patch.hinge ?? patch.swing) !== undefined) {
      return fail('invalid_input', 'A window has no hinge or swing', patch.hinge ? 'hinge' : 'swing');
    }
    const next = { ...opening, ...defined(patch) } as Opening;
    return commit(state, { ...state, openings: replace(state.openings, next) }, [{ text: `Updated ${next.kind} ${id}`, ids: [id] }], [id]);
  },
});

export const deleteOpening = defineAction<{ id: string }>({
  name: 'delete_opening',
  description: 'Delete a door or window.',
  input_schema: S.object({ id: S.id('Door or window id.') }, ['id']),
  apply(state, { id }) {
    const opening = findById(state.openings, id, 'opening');
    if (isFailure(opening)) return opening;
    return commit(
      state,
      { ...state, openings: state.openings.filter((o) => o.id !== id) },
      [{ text: `Deleted ${opening.kind} ${id}`, ids: [id] }],
    );
  },
});
