import { SLOT_LABELS, SURFACE_SLOTS, checkMaterial, closestMaterials, resolveMaterial, type MaterialInfo, type SurfaceSlot } from '../materials.ts';
import { boundaries, findRoom } from '../relations.ts';
import { designWarnings } from '../design.ts';
import { OBJECT_TYPES } from '../types.ts';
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
  const column = house.columns.find((c) => c.id === id);
  const railing = house.railings.find((r) => r.id === id);
  const chimney = house.chimneys.find((c) => c.id === id);
  if (!wall && !room && !opening && !roof && !stair && !fixture && !column && !railing && !chimney) return 'missing';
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
    case 'column':
      return column ? { ...house, columns: map(house.columns, (c) => set(c, 'material', mat)) } : null;
    case 'railing':
      return railing ? { ...house, railings: map(house.railings, (r) => set(r, 'material', mat)) } : null;
    case 'chimney':
      return chimney ? { ...house, chimneys: map(house.chimneys, (c) => set(c, 'material', mat)) } : null;
  }
}

export const applyMaterial = defineAction<{ target: Id; slot: SurfaceSlot; materialId: MaterialRef | null }>({
  name: 'apply_material',
  description:
    'Put a material on one surface of one object, or clear it with materialId null. Slots: wallLeft/wallRight (a wall’s two faces), roomFloor/roomCeiling (room), roof, openingFrame (door or window), doorLeaf (door), stair, fixture, column, railing, chimney. For many surfaces at once (the whole facade, a room’s walls, every floor) use apply_material_to_group. Apply exactly the material that was asked for: one that does not fit the slot is refused with the reason, and a different material is never a substitute for it.',
  input_schema: S.object(
    {
      target: S.id('Id of the wall, room, opening, roof, stair, fixture, column, railing or chimney.'),
      slot: { type: 'string', enum: SURFACE_SLOTS },
      materialId: { type: ['string', 'null'], description: 'Material id from the catalogue, its name ("Pale blue paint"), or the words it is asked for by ("pale blue"); null to clear.' },
    },
    ['target', 'slot', 'materialId'],
  ),
  apply(state, { target, slot, materialId }, ctx) {
    let found: ReturnType<typeof resolveMaterial>;
    if (materialId !== null) {
      if (!ctx.materials) return fail('unsupported', 'No material catalogue is loaded', 'materialId');
      found = resolveMaterial(ctx.materials, materialId, slot);
      const err = checkMaterial(ctx.materials, found?.material.id ?? materialId, slot);
      if (err) return { ok: false, error: err };
    }
    const material = found?.material;
    const next = withMaterial(state, target, slot, material?.id);
    if (next === 'missing') return fail('not_found', `No object ${target}`, 'target');
    if (!next) return fail('unsupported', `${target} has no ${slot} surface`, 'slot');
    const text = material ? `Applied ${material.name} to ${target} ${slot}${alsoMatching(found!.others, materialId!)}` : `Cleared ${slot} material of ${target}`;
    return commit(state, next, [{ text, ids: [target] }], [target]);
  },
});

/** Said after an edit that took one of several materials a description fits, so the choice can be changed. */
export function alsoMatching(others: MaterialInfo[], asked: string): string {
  return others.length ? ` (${others.slice(0, 3).map((mat) => `${mat.id} "${mat.name}"`).join(', ')} also match${others.length === 1 ? 'es' : ''} "${asked}")` : '';
}

export const SURFACE_GROUPS = ['facade', 'room_walls', 'floors', 'ceilings', 'roof', 'door_leaves', 'door_frames', 'window_frames'] as const;
export type SurfaceGroup = (typeof SURFACE_GROUPS)[number];

const GROUP_LABELS: Record<SurfaceGroup, string> = {
  facade: 'outdoor wall face',
  room_walls: 'indoor wall face',
  floors: 'floor',
  ceilings: 'ceiling',
  roof: 'roof',
  door_leaves: 'door leaf',
  door_frames: 'door frame',
  window_frames: 'window frame',
};

/** The slot each group's surfaces are, for checking a material against a group with nothing in it yet. */
const GROUP_SLOTS: Record<SurfaceGroup, SurfaceSlot> = {
  facade: 'wallLeft',
  room_walls: 'wallLeft',
  floors: 'roomFloor',
  ceilings: 'roomCeiling',
  roof: 'roof',
  door_leaves: 'doorLeaf',
  door_frames: 'openingFrame',
  window_frames: 'openingFrame',
};

/** The surfaces of `group`, each as the target and slot `apply_material` takes; `roomId` keeps those of one room. */
export function groupSurfaces(house: House, group: SurfaceGroup, roomId?: Id): { target: Id; slot: SurfaceSlot }[] {
  const rooms = house.rooms.filter((r) => !roomId || r.id === roomId);
  if (group === 'floors' || group === 'ceilings') return rooms.map((r) => ({ target: r.id, slot: group === 'floors' ? 'roomFloor' : 'roomCeiling' }));
  if (group === 'roof') return house.roofs.map((r) => ({ target: r.id, slot: 'roof' }));
  const sides = boundaries(house);
  if (group === 'facade' || group === 'room_walls') {
    return sides.flatMap(({ wall, sides: [left, right] }) => {
      const faces: [Id | null, Id | null, SurfaceSlot][] = [[left, right, 'wallLeft'], [right, left, 'wallRight']];
      return faces.flatMap(([facing, behind, slot]) => {
        // An outdoor face is kept when the room behind it is the one asked for; an indoor one when it looks into that room.
        const wanted = group === 'facade' ? facing === null && (!roomId || behind === roomId) : facing !== null && (!roomId || facing === roomId);
        return wanted ? [{ target: wall.id, slot }] : [];
      });
    });
  }
  const inRoom = new Set(sides.filter((b) => !roomId || b.sides.includes(roomId)).map((b) => b.wall.id));
  return house.openings
    .filter((o) => (group === 'window_frames' ? o.kind === 'window' : o.kind === 'door') && (!roomId || inRoom.has(o.wallId)))
    .map((o) => ({ target: o.id, slot: group === 'door_leaves' ? 'doorLeaf' : 'openingFrame' }));
}

export const applyMaterialToGroup = defineAction<{ group: SurfaceGroup; materialId: MaterialRef; roomId?: Id }>({
  name: 'apply_material_to_group',
  description:
    'Put one material on every surface of a kind: facade (every wall face that looks outdoors, and the gables above them), room_walls (wall faces looking into rooms), floors, ceilings, roof, door_leaves, door_frames, window_frames. With roomId only that room’s surfaces (for facade: the outdoor faces of that room’s walls). "A brick house" or "a house in stone" is facade alone: the rooms keep their plaster. "Paint the kitchen blue" is room_walls with the kitchen’s id.',
  input_schema: S.object(
    {
      group: { type: 'string', enum: SURFACE_GROUPS },
      materialId: { type: 'string', description: 'Material id from the catalogue, its name ("Red brick"), or the words it is asked for by ("grey slate").' },
      roomId: S.id('Only this room’s surfaces: its id, or its name when only one room has it.'),
    },
    ['group', 'materialId'],
  ),
  apply(state, { group, materialId, roomId }, ctx) {
    if (!ctx.materials) return fail('unsupported', 'No material catalogue is loaded', 'materialId');
    const room = roomId === undefined ? undefined : findRoom(state, roomId);
    if (room && 'error' in room) return fail('not_found', room.error, 'roomId');
    const surfaces = groupSurfaces(state, group, room?.id);
    // Checked on the group's slot even with nothing to cover, so a material that cannot go there is refused for that reason.
    const slot: SurfaceSlot = surfaces[0]?.slot ?? GROUP_SLOTS[group];
    const found = resolveMaterial(ctx.materials, materialId, slot);
    const material = found?.material;
    const err = checkMaterial(ctx.materials, material?.id ?? materialId, slot);
    if (err) return { ok: false, error: err };
    const where = room ? ` of ${room.name} (${room.id})` : '';
    if (surfaces.length === 0) return fail('conflict', `The house has no ${GROUP_LABELS[group]}${where} yet`, 'group');
    let next = state;
    for (const s of surfaces) {
      const applied = withMaterial(next, s.target, s.slot, material!.id);
      if (applied && applied !== 'missing') next = applied;
    }
    const ids = [...new Set(surfaces.map((s) => s.target))];
    const label = GROUP_LABELS[group];
    const plural = surfaces.length === 1 ? label : label.endsWith('f') ? `${label.slice(0, -1)}ves` : `${label}s`;
    return commit(state, next, [{ text: `Applied ${material!.name} to ${surfaces.length} ${plural}${where}${alsoMatching(found!.others, materialId)}`, ids }], ids);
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
    ...house.columns.map((c) => withLevel({ id: c.id, type: 'column', label: `${c.shape} column` }, c.levelId)),
    ...house.railings.map((r) => withLevel({ id: r.id, type: 'railing', label: r.kind }, r.levelId)),
    ...house.chimneys.map((c) => withLevel({ id: c.id, type: 'chimney', label: 'chimney' }, house.roofs[0]?.levelId)),
  ];
}

export const listObjects = defineAction<{ type?: ObjectType; levelId?: Id }>({
  name: 'list_objects',
  description: 'List objects as {id, type, label, levelId}, optionally filtered by type or level.',
  input_schema: S.object({
    type: { type: 'string', enum: OBJECT_TYPES },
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
  description:
    'Check the house. `issues` are broken invariants (valid is false). `warnings` are design gaps in a house that is still valid: a room with no door or that cannot be reached, no entry door, a window in an interior wall, overlapping rooms, no roof, a fixture in the wrong kind of room.',
  input_schema: S.object({}),
  apply(state) {
    const issues = validateHouse(state);
    return read(state, { valid: issues.length === 0, issues, warnings: designWarnings(state) });
  },
});

/** What `list_materials` returns for one material: enough to choose and apply it, nothing a renderer adds. */
const listed = (mat: MaterialInfo): MaterialInfo => ({ id: mat.id, name: mat.name, category: mat.category, allowedSlots: mat.allowedSlots, ...(mat.tags ? { tags: mat.tags } : {}) });

export const listMaterials = defineAction<{ slot?: SurfaceSlot; group?: SurfaceGroup; search?: string }>({
  name: 'list_materials',
  description:
    'List the material catalogue as {materials: [{id, name, category, allowedSlots}], note?}. Narrow it with `slot` or `group` (only materials that may go there) and `search` (words of a name or category: "slate", "red brick", "oak"), best matches first. When nothing that matches fits the surface, `note` says what does match and where it fits, and what fits the surface instead: one call answers the question.',
  input_schema: S.object({
    slot: { type: 'string', enum: SURFACE_SLOTS, description: 'Only materials allowed on this slot of apply_material.' },
    group: { type: 'string', enum: SURFACE_GROUPS, description: 'Only materials allowed on this group of apply_material_to_group. Use instead of slot.' },
    search: { type: 'string', description: 'Words to look for in names and categories.' },
  }),
  apply: (state, { slot, group, search }, ctx) => {
    if (!ctx.materials) return read(state, { materials: [], note: 'No material catalogue is loaded.' });
    const where = slot ?? (group ? GROUP_SLOTS[group] : undefined);
    const all = [...ctx.materials.values()];
    const fits = (mat: MaterialInfo) => !where || mat.allowedSlots.includes(where);
    if (!search?.trim()) return read(state, { materials: all.filter(fits).map(listed) });
    const matches = closestMaterials(ctx.materials, search, undefined, all.length);
    const found = matches.filter(fits);
    if (found.length) return read(state, { materials: found.map(listed) });
    const quote = (mat: MaterialInfo) => `${mat.id} "${mat.name}"`;
    const names = (list: MaterialInfo[]) => list.slice(0, 6).map(quote).join(', ');
    if (!where) return read(state, { materials: [], note: `Nothing in the catalogue matches "${search}". Its categories are ${[...new Set(all.map((mat) => mat.category))].join(', ')}.` });
    const surface = SLOT_LABELS[where];
    const elsewhere = matches.length
      ? `What matches "${search}" cannot go on ${surface}: ${matches.slice(0, 4).map((mat) => `${quote(mat)} fits ${[...new Set(mat.allowedSlots.map((s) => SLOT_LABELS[s]))].join(', ')}`).join('; ')}.`
      : `Nothing in the catalogue matches "${search}".`;
    return read(state, { materials: [], note: `${elsewhere} Materials that do fit ${surface}: ${names(all.filter(fits))}. Searching again will not change this.` });
  },
});
