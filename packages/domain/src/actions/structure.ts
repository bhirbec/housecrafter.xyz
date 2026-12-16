import { along, collinear, dot, samePoint, sub, wallLength } from '../geometry.ts';
import { DEFAULT_WALL_HEIGHT, DEFAULT_WALL_THICKNESS, LIMITS, levelsByElevation, nextId, topLevel } from '../house.ts';
import type { Change, Level, Point2, Wall } from '../types.ts';
import { S, commit, defineAction, defined, fail, findById, isFailure, m, replace } from './common.ts';

const levelFields = {
  name: { type: 'string', description: 'Display name, e.g. "First floor".' },
  elevation: S.num('Floor height above ground, m.'),
  height: S.num('Floor-to-floor height, m.', LIMITS.levelHeight.min, LIMITS.levelHeight.max),
} as const;

export const addLevel = defineAction<{ name?: string; elevation?: number; height?: number }>({
  name: 'add_level',
  description: 'Add a level (storey). By default it goes on top of the highest level.',
  input_schema: S.object(levelFields),
  apply(state, input) {
    const top = topLevel(state);
    const elevation = input.elevation ?? top.elevation + top.height;
    const roof = state.roofs.find((r) => r.levelId === top.id);
    if (roof && elevation > top.elevation) {
      return fail('conflict', `Roof ${roof.id} sits on ${top.id}; remove it before adding a level above`, 'elevation');
    }
    const level: Level = {
      id: nextId(state, 'level'),
      name: input.name ?? `Level ${state.levels.length + 1}`,
      elevation,
      height: input.height ?? 3,
    };
    return commit(
      state,
      { ...state, levels: [...state.levels, level] },
      [{ text: `Added level ${level.name} at ${m(elevation)}`, ids: [level.id] }],
      [level.id],
    );
  },
});

export const updateLevel = defineAction<{ id: string; name?: string; elevation?: number; height?: number }>({
  name: 'update_level',
  description: 'Rename a level or change its elevation or height.',
  input_schema: S.object({ id: S.id('Level id.'), ...levelFields }, ['id']),
  apply(state, { id, ...patch }) {
    const level = findById(state.levels, id, 'level');
    if (isFailure(level)) return level;
    const next = { ...level, ...defined(patch) };
    return commit(state, { ...state, levels: replace(state.levels, next) }, [{ text: `Updated level ${next.name}`, ids: [id] }], [id]);
  },
});

export const deleteLevel = defineAction<{ id: string }>({
  name: 'delete_level',
  description: 'Delete an empty level. Refused for the last level or one that still holds walls, rooms, a roof, stairs, columns or railings.',
  input_schema: S.object({ id: S.id('Level id.') }, ['id']),
  apply(state, { id }) {
    const level = findById(state.levels, id, 'level');
    if (isFailure(level)) return level;
    if (state.levels.length === 1) return fail('conflict', 'A house needs at least one level', 'id');
    const used =
      state.walls.find((w) => w.levelId === id) ??
      state.rooms.find((r) => r.levelId === id) ??
      state.roofs.find((r) => r.levelId === id) ??
      state.stairs.find((s) => s.fromLevelId === id || s.toLevelId === id) ??
      state.columns.find((c) => c.levelId === id) ??
      state.railings.find((r) => r.levelId === id);
    if (used) return fail('conflict', `Level ${id} still holds ${used.id}`, 'id');
    return commit(
      state,
      { ...state, levels: state.levels.filter((l) => l.id !== id) },
      [{ text: `Deleted level ${level.name}`, ids: [id] }],
    );
  },
});

const wallFields = {
  start: S.point('Start of the centre line, m.'),
  end: S.point('End of the centre line, m.'),
  thickness: S.num('m.', LIMITS.wallThickness.min, LIMITS.wallThickness.max),
  height: S.num('m; at most the level height.', LIMITS.wallHeight.min, LIMITS.wallHeight.max),
} as const;

export function defaultWallHeight(level: Level): number {
  return Math.min(DEFAULT_WALL_HEIGHT, level.height);
}

export const addWall = defineAction<{ levelId?: string; start: Point2; end: Point2; thickness?: number; height?: number }>({
  name: 'add_wall',
  description: 'Add a straight wall between two points of a level’s floor plan.',
  input_schema: S.object(
    { levelId: S.id('Level id; defaults to the lowest level.'), ...wallFields },
    ['start', 'end'],
  ),
  apply(state, input) {
    const level = input.levelId ? findById(state.levels, input.levelId, 'level', 'levelId') : levelsByElevation(state)[0]!;
    if (isFailure(level)) return level;
    const wall: Wall = {
      id: nextId(state, 'wall'),
      levelId: level.id,
      start: input.start,
      end: input.end,
      thickness: input.thickness ?? DEFAULT_WALL_THICKNESS,
      height: input.height ?? defaultWallHeight(level),
      materials: {},
    };
    return commit(
      state,
      { ...state, walls: [...state.walls, wall] },
      [{ text: `Added wall ${wall.id} (${m(wallLength(wall))}) on ${level.name}`, ids: [wall.id] }],
      [wall.id],
    );
  },
});

export const updateWall = defineAction<{ id: string; start?: Point2; end?: Point2; thickness?: number; height?: number }>({
  name: 'update_wall',
  description:
    'Move a wall’s ends or change its thickness or height. Walls joined at a moved end move with it, so rooms stay closed. Refused when a door or window would no longer fit its wall.',
  input_schema: S.object({ id: S.id('Wall id.'), ...wallFields }, ['id']),
  apply(state, { id, ...patch }) {
    const wall = findById(state.walls, id, 'wall');
    if (isFailure(wall)) return wall;
    const moves: [Point2, Point2][] = [];
    if (patch.start && !samePoint(patch.start, wall.start)) moves.push([wall.start, patch.start]);
    if (patch.end && !samePoint(patch.end, wall.end)) moves.push([wall.end, patch.end]);
    const dragged = new Set<string>();
    const walls = state.walls.map((w) => {
      if (w.id === id) return { ...w, ...defined(patch) };
      if (w.levelId !== wall.levelId) return w;
      let next = w;
      for (const [from, to] of moves) {
        if (samePoint(w.start, from)) next = { ...next, start: to };
        if (samePoint(w.end, from)) next = { ...next, end: to };
      }
      if (next !== w) dragged.add(w.id);
      return next;
    });
    // Offsets are measured from the wall's start: when it slides along the wall's own line, the openings stay where they stand.
    const before = new Map(state.walls.map((w) => [w.id, w]));
    const slid = new Map<string, number>();
    for (const w of walls) {
      const old = before.get(w.id)!;
      if (w === old || samePoint(w.start, old.start) || wallLength(w) < 0.01) continue;
      if (collinear(old.start, old.end, w.start, w.end) && dot(sub(old.end, old.start), sub(w.end, w.start)) > 0) {
        slid.set(w.id, along(old.start, old.end, w.start));
      }
    }
    const openings = slid.size ? state.openings.map((o) => (slid.has(o.wallId) ? { ...o, offset: o.offset - slid.get(o.wallId)! } : o)) : state.openings;
    const changes: Change[] = [{ text: `Updated wall ${id}`, ids: [id] }];
    if (dragged.size) changes.push({ text: `Moved joined walls ${[...dragged].join(', ')}`, ids: [...dragged] });
    return commit(state, { ...state, walls, openings }, changes, [id]);
  },
});

export const deleteWall = defineAction<{ id: string }>({
  name: 'delete_wall',
  description: 'Delete a wall and its doors and windows. Refused while a room uses the wall.',
  input_schema: S.object({ id: S.id('Wall id.') }, ['id']),
  apply(state, { id }) {
    const wall = findById(state.walls, id, 'wall');
    if (isFailure(wall)) return wall;
    const room = state.rooms.find((r) => r.wallIds.includes(id));
    if (room) return fail('conflict', `Wall ${id} is part of room ${room.name} (${room.id})`, 'id');
    const openings = state.openings.filter((o) => o.wallId === id).map((o) => o.id);
    const changes: Change[] = [{ text: `Deleted wall ${id}`, ids: [id] }];
    if (openings.length) changes.push({ text: `Deleted openings ${openings.join(', ')}`, ids: openings });
    return commit(
      state,
      { ...state, walls: state.walls.filter((w) => w.id !== id), openings: state.openings.filter((o) => o.wallId !== id) },
      changes,
    );
  },
});
