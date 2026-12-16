import { SURFACE_SLOTS, checkMaterial, type SurfaceSlot } from '../materials.ts';
import type { House, Id, MaterialRef, ObjectType } from '../types.ts';
import { validateHouse } from '../validate.ts';
import { S, commit, defineAction, fail, read } from './common.ts';

/** Sets or clears (`undefined`) the material of `slot` on `obj`, or returns null when the slot does not fit it. */
function withMaterial(house: House, id: Id, slot: SurfaceSlot, mat: MaterialRef | undefined): House | null | 'missing' {
  const set = <T extends object>(o: T, key: string, value: unknown): T => {
    const next = { ...o } as Record<string, unknown>;
    if (value === undefined) delete next[key];
    else next[key] = value;
    return next as T;
  };
  const wall = house.walls.find((w) => w.id === id);
  const room = house.rooms.find((r) => r.id === id);
  const opening = house.openings.find((o) => o.id === id);
  const roof = house.roofs.find((r) => r.id === id);
  const stair = house.stairs.find((s) => s.id === id);
  const fixture = house.fixtures.find((f) => f.id === id);
  if (!wall && !room && !opening && !roof && !stair && !fixture) return 'missing';
  const map = <T extends { id: Id }>(list: T[], fn: (o: T) => T) => list.map((o) => (o.id === id ? fn(o) : o));

  switch (slot) {
    case 'wallLeft':
    case 'wallRight':
      if (!wall) return null;
      return { ...house, walls: map(house.walls, (w) => ({ ...w, materials: set(w.materials, slot === 'wallLeft' ? 'left' : 'right', mat) })) };
    case 'roomFloor':
    case 'roomCeiling':
      if (!room) return null;
      return { ...house, rooms: map(house.rooms, (r) => set(r, slot === 'roomFloor' ? 'floorMaterial' : 'ceilingMaterial', mat)) };
    case 'openingFrame':
    case 'doorLeaf':
      if (!opening || (slot === 'doorLeaf' && opening.kind !== 'door')) return null;
      return {
        ...house,
        openings: map(house.openings, (o) => ({ ...o, materials: set(o.materials, slot === 'doorLeaf' ? 'leaf' : 'frame', mat) })),
      };
    case 'roof':
      return roof ? { ...house, roofs: map(house.roofs, (r) => set(r, 'material', mat)) } : null;
    case 'stair':
      return stair ? { ...house, stairs: map(house.stairs, (s) => set(s, 'material', mat)) } : null;
    case 'fixture':
      return fixture ? { ...house, fixtures: map(house.fixtures, (f) => set(f, 'material', mat)) } : null;
  }
}

export const applyMaterial = defineAction<{ target: Id; slot: SurfaceSlot; materialId: MaterialRef | null }>({
  name: 'apply_material',
  description:
    'Put a material on one surface of an object, or clear it with materialId null. Slots: wallLeft/wallRight (wall), roomFloor/roomCeiling (room), roof, openingFrame (door or window), doorLeaf (door), stair, fixture.',
  input_schema: S.object(
    {
      target: S.id('Id of the wall, room, opening, roof, stair or fixture.'),
      slot: { type: 'string', enum: SURFACE_SLOTS },
      materialId: { type: ['string', 'null'], description: 'Material id from the catalogue, or null to clear.' },
    },
    ['target', 'slot', 'materialId'],
  ),
  apply(state, { target, slot, materialId }, ctx) {
    if (materialId !== null) {
      if (!ctx.materials) return fail('unsupported', 'No material catalogue is loaded', 'materialId');
      const err = checkMaterial(ctx.materials, materialId, slot);
      if (err) return { ok: false, error: err };
    }
    const next = withMaterial(state, target, slot, materialId ?? undefined);
    if (next === 'missing') return fail('not_found', `No object ${target}`, 'target');
    if (!next) return fail('unsupported', `${target} has no ${slot} surface`, 'slot');
    const text = materialId ? `Applied ${materialId} to ${target} ${slot}` : `Cleared ${slot} material of ${target}`;
    return commit(state, next, [{ text, ids: [target] }], [target]);
  },
});

export const getHouse = defineAction<Record<string, never>>({
  name: 'get_house',
  description: 'Return the whole house model.',
  input_schema: S.object({}),
  apply: (state) => read(state, state),
});

export interface ObjectSummary {
  id: Id;
  type: ObjectType;
  label: string;
  levelId?: Id;
}

export function summarize(house: House): ObjectSummary[] {
  const wallLevel = new Map(house.walls.map((w) => [w.id, w.levelId]));
  const roomLevel = new Map(house.rooms.map((r) => [r.id, r.levelId]));
  const withLevel = (s: Omit<ObjectSummary, 'levelId'>, levelId: Id | undefined): ObjectSummary =>
    levelId ? { ...s, levelId } : s;
  return [
    ...house.levels.map((l) => withLevel({ id: l.id, type: 'level', label: l.name }, l.id)),
    ...house.walls.map((w) => withLevel({ id: w.id, type: 'wall', label: 'wall' }, w.levelId)),
    ...house.rooms.map((r) => withLevel({ id: r.id, type: 'room', label: `${r.name} (${r.usage})` }, r.levelId)),
    ...house.openings.map((o) => withLevel({ id: o.id, type: 'opening', label: o.kind }, wallLevel.get(o.wallId))),
    ...house.roofs.map((r) => withLevel({ id: r.id, type: 'roof', label: `${r.shape} roof` }, r.levelId)),
    ...house.stairs.map((s) => withLevel({ id: s.id, type: 'stair', label: 'stair' }, s.fromLevelId)),
    ...house.fixtures.map((f) => withLevel({ id: f.id, type: 'fixture', label: f.kind }, roomLevel.get(f.roomId))),
  ];
}

export const listObjects = defineAction<{ type?: ObjectType; levelId?: Id }>({
  name: 'list_objects',
  description: 'List objects as {id, type, label, levelId}, optionally filtered by type or level.',
  input_schema: S.object({
    type: { type: 'string', enum: ['level', 'wall', 'room', 'opening', 'roof', 'stair', 'fixture'] },
    levelId: S.id('Only objects on this level.'),
  }),
  apply: (state, { type, levelId }) =>
    read(
      state,
      summarize(state).filter((o) => (!type || o.type === type) && (!levelId || o.levelId === levelId)),
    ),
});

export const validateHouseAction = defineAction<Record<string, never>>({
  name: 'validate_house',
  description: 'Check every invariant of the house and list what is broken.',
  input_schema: S.object({}),
  apply(state) {
    const issues = validateHouse(state);
    return read(state, { valid: issues.length === 0, issues });
  },
});
