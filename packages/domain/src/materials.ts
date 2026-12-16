import type { ActionError, MaterialRef } from './types.ts';

/**
 * A surface a material can go on. `stair` and `fixture` extend the PRD's list so every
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
  | 'fixture';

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
];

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
    return {
      code: 'unsupported',
      message: `${info.name} cannot go on ${slot}; allowed: ${info.allowedSlots.join(', ')}`,
      field: 'slot',
    };
  }
  return null;
}
