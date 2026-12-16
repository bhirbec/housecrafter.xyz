import { wallLength } from '../geometry.ts';
import { LIMITS, levelsByElevation, nextId } from '../house.ts';
import { roofRise } from '../solids.ts';
import { RAILING_KINDS } from '../types.ts';
import type { Chimney, Column, House, Level, Point2, Railing } from '../types.ts';
import { S, commit, defineAction, defined, fail, findById, isFailure, m, replace } from './common.ts';

function levelOf(state: House, levelId: string | undefined) {
  return levelId ? findById(state.levels, levelId, 'level', 'levelId') : levelsByElevation(state)[0]!;
}

const columnFields = {
  position: S.point('Centre of the footprint, m.'),
  shape: { type: 'string', enum: ['square', 'round'] },
  size: S.num('Side of a square column or diameter of a round one, m.', LIMITS.columnSize.min, LIMITS.columnSize.max),
  height: S.num('m; at most the level height.', LIMITS.columnHeight.min, LIMITS.columnHeight.max),
} as const;

type ColumnInput = { position?: Point2; shape?: Column['shape']; size?: number; height?: number };

export function defaultColumnHeight(level: Level): number {
  return Math.min(2.7, level.height);
}

export const addColumn = defineAction<{ levelId?: string; position: Point2 } & ColumnInput>({
  name: 'add_column',
  description: 'Add a free-standing column (post) on a level, e.g. to carry a porch. It must stand clear of every wall.',
  input_schema: S.object({ levelId: S.id('Level id; defaults to the lowest level.'), ...columnFields }, ['position']),
  apply(state, input) {
    const level = levelOf(state, input.levelId);
    if (isFailure(level)) return level;
    const column: Column = {
      id: nextId(state, 'column'),
      levelId: level.id,
      position: input.position,
      shape: input.shape ?? 'square',
      size: input.size ?? 0.2,
      height: input.height ?? defaultColumnHeight(level),
    };
    return commit(
      state,
      { ...state, columns: [...state.columns, column] },
      [{ text: `Added ${column.shape} column ${column.id} on ${level.name}`, ids: [column.id] }],
      [column.id],
    );
  },
});

export const updateColumn = defineAction<{ id: string } & ColumnInput>({
  name: 'update_column',
  description: 'Move or resize a column, or change its shape.',
  input_schema: S.object({ id: S.id('Column id.'), ...columnFields }, ['id']),
  apply(state, { id, ...patch }) {
    const column = findById(state.columns, id, 'column');
    if (isFailure(column)) return column;
    return commit(state, { ...state, columns: replace(state.columns, { ...column, ...defined(patch) }) }, [{ text: `Updated column ${id}`, ids: [id] }], [id]);
  },
});

export const deleteColumn = defineAction<{ id: string }>({
  name: 'delete_column',
  description: 'Delete a column.',
  input_schema: S.object({ id: S.id('Column id.') }, ['id']),
  apply(state, { id }) {
    const column = findById(state.columns, id, 'column');
    if (isFailure(column)) return column;
    return commit(state, { ...state, columns: state.columns.filter((c) => c.id !== id) }, [{ text: `Deleted column ${id}`, ids: [id] }]);
  },
});

const railingFields = {
  kind: { type: 'string', enum: RAILING_KINDS, description: 'guardrail: posts, a top rail and balusters; fence: posts and boards.' },
  start: S.point('Start of the line, m.'),
  end: S.point('End of the line, m.'),
  height: S.num('m.', LIMITS.railingHeight.min, LIMITS.railingHeight.max),
} as const;

type RailingInput = { kind?: Railing['kind']; start?: Point2; end?: Point2; height?: number };

export const addRailing = defineAction<{ levelId?: string; start: Point2; end: Point2 } & RailingInput>({
  name: 'add_railing',
  description: 'Add a guardrail (around a terrace, a landing or a stairwell) or a garden fence along a straight line.',
  input_schema: S.object({ levelId: S.id('Level id; defaults to the lowest level.'), ...railingFields }, ['start', 'end']),
  apply(state, input) {
    const level = levelOf(state, input.levelId);
    if (isFailure(level)) return level;
    const kind = input.kind ?? 'guardrail';
    const railing: Railing = {
      id: nextId(state, 'railing'),
      levelId: level.id,
      kind,
      start: input.start,
      end: input.end,
      height: input.height ?? (kind === 'fence' ? 1.2 : 1),
    };
    return commit(
      state,
      { ...state, railings: [...state.railings, railing] },
      [{ text: `Added ${kind} ${railing.id} (${m(wallLength(railing))}) on ${level.name}`, ids: [railing.id] }],
      [railing.id],
    );
  },
});

export const updateRailing = defineAction<{ id: string } & RailingInput>({
  name: 'update_railing',
  description: 'Move a guardrail’s or fence’s ends, change its height or switch between guardrail and fence.',
  input_schema: S.object({ id: S.id('Railing id.'), ...railingFields }, ['id']),
  apply(state, { id, ...patch }) {
    const railing = findById(state.railings, id, 'railing');
    if (isFailure(railing)) return railing;
    const next = { ...railing, ...defined(patch) };
    return commit(state, { ...state, railings: replace(state.railings, next) }, [{ text: `Updated ${next.kind} ${id}`, ids: [id] }], [id]);
  },
});

export const deleteRailing = defineAction<{ id: string }>({
  name: 'delete_railing',
  description: 'Delete a guardrail or fence.',
  input_schema: S.object({ id: S.id('Railing id.') }, ['id']),
  apply(state, { id }) {
    const railing = findById(state.railings, id, 'railing');
    if (isFailure(railing)) return railing;
    return commit(state, { ...state, railings: state.railings.filter((r) => r.id !== id) }, [{ text: `Deleted ${railing.kind} ${id}`, ids: [id] }]);
  },
});

const chimneyFields = {
  position: S.point('Centre of the stack on the plan, inside the walls under the roof, m.'),
  width: S.num('Along X, m.', LIMITS.chimneySize.min, LIMITS.chimneySize.max),
  depth: S.num('Along Z, m.', LIMITS.chimneySize.min, LIMITS.chimneySize.max),
  height: S.num('Height above the top of the walls under the roof, m.', LIMITS.chimneyHeight.min, LIMITS.chimneyHeight.max),
} as const;

type ChimneyInput = { position?: Point2; width?: number; depth?: number; height?: number };

export const addChimney = defineAction<{ position: Point2 } & ChimneyInput>({
  name: 'add_chimney',
  description: 'Add a chimney stack through the roof. Needs a roof; by default it tops out 0.6 m above the ridge.',
  input_schema: S.object(chimneyFields, ['position']),
  apply(state, input) {
    const roof = state.roofs[0];
    if (!roof) return fail('conflict', 'A chimney stands on a roof; set a roof first', 'position');
    const rise = Math.min(LIMITS.chimneyHeight.max, Math.max(LIMITS.chimneyHeight.min, Math.round((roofRise(state, roof) + 0.6) * 20) / 20));
    const chimney: Chimney = {
      id: nextId(state, 'chimney'),
      position: input.position,
      width: input.width ?? 0.6,
      depth: input.depth ?? 0.6,
      height: input.height ?? rise,
    };
    return commit(
      state,
      { ...state, chimneys: [...state.chimneys, chimney] },
      [{ text: `Added chimney ${chimney.id} (${m(chimney.height)} above the walls)`, ids: [chimney.id] }],
      [chimney.id],
    );
  },
});

export const updateChimney = defineAction<{ id: string } & ChimneyInput>({
  name: 'update_chimney',
  description: 'Move or resize a chimney.',
  input_schema: S.object({ id: S.id('Chimney id.'), ...chimneyFields }, ['id']),
  apply(state, { id, ...patch }) {
    const chimney = findById(state.chimneys, id, 'chimney');
    if (isFailure(chimney)) return chimney;
    return commit(state, { ...state, chimneys: replace(state.chimneys, { ...chimney, ...defined(patch) }) }, [{ text: `Updated chimney ${id}`, ids: [id] }], [id]);
  },
});

export const deleteChimney = defineAction<{ id: string }>({
  name: 'delete_chimney',
  description: 'Delete a chimney.',
  input_schema: S.object({ id: S.id('Chimney id.') }, ['id']),
  apply(state, { id }) {
    const chimney = findById(state.chimneys, id, 'chimney');
    if (isFailure(chimney)) return chimney;
    return commit(state, { ...state, chimneys: state.chimneys.filter((c) => c.id !== id) }, [{ text: `Deleted chimney ${id}`, ids: [id] }]);
  },
});
