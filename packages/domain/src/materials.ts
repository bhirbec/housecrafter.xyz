import type { ActionError, MaterialRef } from './types.ts';

/**
 * A surface a material can go on. Everything after `doorLeaf` extends the PRD's list so every
 * material in the house goes through the same slot check.
 */
export type SurfaceSlot =
  | 'wallLeft'
  | 'wallRight'
  | 'roomFloor'
  | 'roomCeiling'
  | 'roof'
  | 'openingFrame'
  | 'doorLeaf'
  | 'stair'
  | 'fixture'
  | 'column'
  | 'railing'
  | 'chimney';

export const SURFACE_SLOTS: readonly SurfaceSlot[] = [
  'wallLeft',
  'wallRight',
  'roomFloor',
  'roomCeiling',
  'roof',
  'openingFrame',
  'doorLeaf',
  'stair',
  'fixture',
  'column',
  'railing',
  'chimney',
];

/** How a slot reads in a sentence: "… cannot go on a room floor". */
export const SLOT_LABELS: Record<SurfaceSlot, string> = {
  wallLeft: 'a wall face',
  wallRight: 'a wall face',
  roomFloor: 'a room floor',
  roomCeiling: 'a ceiling',
  roof: 'a roof',
  openingFrame: 'a door or window frame',
  doorLeaf: 'a door leaf',
  stair: 'a stair',
  fixture: 'a fixture',
  column: 'a column',
  railing: 'a railing',
  chimney: 'a chimney',
};

export interface MaterialInfo {
  id: MaterialRef;
  name: string;
  category: string;
  allowedSlots: SurfaceSlot[];
}

export type MaterialRegistry = ReadonlyMap<MaterialRef, MaterialInfo>;

export function createMaterialRegistry(materials: Iterable<MaterialInfo>): MaterialRegistry {
  return new Map([...materials].map((m) => [m.id, m]));
}

/** Null when `materialId` exists in `registry` and may go on `slot`. */
export function checkMaterial(
  registry: MaterialRegistry,
  materialId: MaterialRef,
  slot: SurfaceSlot,
): ActionError | null {
  const info = registry.get(materialId);
  if (!info) {
    return { code: 'not_found', message: `Unknown material ${materialId}`, field: 'materialId' };
  }
  if (!info.allowedSlots.includes(slot)) {
    const fits = [...new Set(info.allowedSlots.map((s) => SLOT_LABELS[s]))].join(', ');
    return {
      code: 'unsupported',
      message: `${info.name} cannot go on ${SLOT_LABELS[slot]} (${slot}); it fits ${fits}`,
      field: 'slot',
    };
  }
  return null;
}
