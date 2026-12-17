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
  /** Words the material is also asked for by: its colour, what it is made of, its other names. */
  tags?: string[];
}

export type MaterialRegistry = ReadonlyMap<MaterialRef, MaterialInfo>;

export function createMaterialRegistry(materials: Iterable<MaterialInfo>): MaterialRegistry {
  return new Map([...materials].map((m) => [m.id, m]));
}

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

const sameWord = (a: string, b: string) => a === b || (a.length > 3 && b.length > 3 && (a.startsWith(b) || b.startsWith(a)));
/** The words a material answers to: its name's, and its tags (its colour, what it is made of). */
const ownWords = (mat: MaterialInfo) => [...words(mat.name), ...(mat.tags ?? []).flatMap(words)];

/**
 * The catalogue entry a person or a model means, and the others the same words fit: an id, a
 * material's exact name whatever its case, or a description every word of which a material that
 * fits `slot` answers to ("pale blue", "grey slate", "red brick"). When several answer to it, the
 * one whose own name says the most of it is taken and the rest are named, for the caller to pass on.
 */
export function resolveMaterial(registry: MaterialRegistry, idOrName: string, slot?: SurfaceSlot): { material: MaterialInfo; others: MaterialInfo[] } | undefined {
  const wanted = idOrName.trim().toLowerCase();
  const exact = registry.get(idOrName) ?? [...registry.values()].find((mat) => mat.id.toLowerCase() === wanted || mat.name.toLowerCase() === wanted);
  if (exact) return { material: exact, others: [] };
  const asked = words(idOrName);
  if (asked.length === 0) return undefined;
  const inName = (mat: MaterialInfo) => asked.filter((w) => words(mat.name).some((o) => sameWord(o, w))).length;
  const full = [...registry.values()]
    .filter((mat) => (!slot || mat.allowedSlots.includes(slot)) && asked.every((w) => ownWords(mat).some((o) => sameWord(o, w))))
    .sort((p, q) => inName(q) - inName(p));
  return full[0] ? { material: full[0], others: full.slice(1) } : undefined;
}

export function findMaterial(registry: MaterialRegistry, idOrName: string, slot?: SurfaceSlot): MaterialInfo | undefined {
  return resolveMaterial(registry, idOrName, slot)?.material;
}

/** The materials whose name, category or id shares the most words with `text`, best first; with `slot`, only those that fit it. */
export function closestMaterials(registry: MaterialRegistry, text: string, slot?: SurfaceSlot, limit = 4): MaterialInfo[] {
  const wanted = words(text);
  return [...registry.values()]
    .filter((m) => !slot || m.allowedSlots.includes(slot))
    .map((m) => {
      const own = [...ownWords(m), ...words(`${m.category} ${m.id}`)];
      return { m, score: wanted.filter((w) => own.some((o) => sameWord(o, w))).length };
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
    // What was described may exist and simply not go there: say so before offering what does.
    const best = closestMaterials(registry, materialId, undefined, 1)[0];
    const elsewhere = best && !best.allowedSlots.includes(slot) ? `; the closest, ${quote(best)}, cannot go on ${SLOT_LABELS[slot]}` : '';
    const hint = near.length ? `; on ${SLOT_LABELS[slot]} the closest are ${near.map(quote).join(', ')}` : elsewhere ? '' : '; list_materials has the catalogue';
    return { code: 'not_found', message: `Unknown material ${materialId}${elsewhere}${hint}`, field: 'materialId' };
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
