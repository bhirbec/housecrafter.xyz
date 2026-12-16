import type { House, Id, Level } from './types.ts';

/** Bounds every action and `validateHouse` share. */
export const LIMITS = {
  levelHeight: { min: 2, max: 6 },
  wallThickness: { min: 0.05, max: 0.6 },
  wallHeight: { min: 2, max: 4 },
  doorWidth: { min: 0.6, max: 1.2 },
  doorHeight: { min: 1.8, max: 3 },
  windowWidth: { min: 0.3, max: 4 },
  windowHeight: { min: 0.3, max: 3 },
  gablePitch: { min: 5, max: 60 },
  roofOverhang: { min: 0, max: 1.5 },
  stairWidth: { min: 0.6, max: 2 },
  stairRun: { min: 1, max: 8 },
  fixtureSize: { min: 0.2, max: 3 },
  columnSize: { min: 0.1, max: 1 },
  columnHeight: { min: 1, max: 6 },
  railingHeight: { min: 0.5, max: 2.2 },
  railingLength: { min: 0.3, max: 40 },
  chimneySize: { min: 0.3, max: 1.5 },
  chimneyHeight: { min: 0.5, max: 8 },
} as const;

/** Wall kept clear between an opening and a wall joint, a wall end or another opening. */
export const OPENING_MARGIN = 0.1;

export const DEFAULT_WALL_THICKNESS = 0.2;
export const DEFAULT_WALL_HEIGHT = 2.7;

/** A new house: one ground level, nothing else. */
export function createHouse(): House {
  return {
    schemaVersion: 1,
    levels: [{ id: 'level_1', name: 'Ground floor', elevation: 0, height: 3 }],
    walls: [],
    rooms: [],
    openings: [],
    roofs: [],
    stairs: [],
    fixtures: [],
    columns: [],
    railings: [],
    chimneys: [],
  };
}

export function allObjects(house: House): { id: Id }[] {
  return [
    ...house.levels,
    ...house.walls,
    ...house.rooms,
    ...house.openings,
    ...house.roofs,
    ...house.stairs,
    ...house.fixtures,
    ...house.columns,
    ...house.railings,
    ...house.chimneys,
  ];
}

/** Next free `<prefix>_<n>` id, skipping every id already used in the house. */
export function nextId(house: House, prefix: string, taken: Iterable<Id> = []): Id {
  const used = new Set([...allObjects(house).map((o) => o.id), ...taken]);
  let n = 1;
  for (const id of used) {
    const m = id.startsWith(`${prefix}_`) ? Number(id.slice(prefix.length + 1)) : NaN;
    if (Number.isInteger(m) && m >= n) n = m + 1;
  }
  return `${prefix}_${n}`;
}

export function levelsByElevation(house: House): Level[] {
  return [...house.levels].sort((a, b) => a.elevation - b.elevation);
}

export function topLevel(house: House): Level {
  return levelsByElevation(house).at(-1)!;
}

/** The level a roof sits on: the highest one holding at least one wall, or undefined with no walls. */
export function roofLevel(house: House): Level | undefined {
  const walled = new Set(house.walls.map((w) => w.levelId));
  return levelsByElevation(house).filter((l) => walled.has(l.id)).at(-1);
}
