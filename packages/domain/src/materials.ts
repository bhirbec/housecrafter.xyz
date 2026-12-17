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

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** The catalogue entry for an id, or for a material's exact name whatever its case. */
export function findMaterial(registry: MaterialRegistry, idOrName: string): MaterialInfo | undefined {
  const wanted = idOrName.trim().toLowerCase();
  return registry.get(idOrName) ?? [...registry.values()].find((m) => m.id.toLowerCase() === wanted || m.name.toLowerCase() === wanted);
}

/** The materials whose name, category or id shares the most words with `text`, best first; with `slot`, only those that fit it. */
export function closestMaterials(registry: MaterialRegistry, text: string, slot?: SurfaceSlot, limit = 4): MaterialInfo[] {
  const wanted = words(text);
  return [...registry.values()]
    .filter((m) => !slot || m.allowedSlots.includes(slot))
    .map((m) => {
      const own = words(`${m.name} ${m.category} ${m.id}`);
      return { m, score: wanted.filter((w) => own.some((o) => o === w || (w.length > 3 && (o.startsWith(w) || w.startsWith(o))))).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.m);
}

const quote = (m: MaterialInfo) => `${m.id} "${m.name}"`;

/** Null when `materialId` exists in `registry` and may go on `slot`. */
export function checkMaterial(
  registry: MaterialRegistry,
  materialId: MaterialRef,
  slot: SurfaceSlot,
): ActionError | null {
  const info = registry.get(materialId);
  if (!info) {
    const near = closestMaterials(registry, materialId, slot);
    const hint = near.length ? `; on ${SLOT_LABELS[slot]} the closest are ${near.map(quote).join(', ')}` : '; list_materials has the catalogue';
    return { code: 'not_found', message: `Unknown material ${materialId}${hint}`, field: 'materialId' };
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
