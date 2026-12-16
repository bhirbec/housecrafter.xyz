import type { SurfaceSlot } from '@housecrafter/domain';

/** What an unset slot is drawn with, in the design view and the walk alike. */
export const DEFAULT_MATERIALS: Record<SurfaceSlot, string> = {
  wallLeft: 'PaintedPlaster017',
  wallRight: 'PaintedPlaster017',
  roomFloor: 'WoodFloor051',
  roomCeiling: 'PaintedPlaster017',
  roof: 'RoofingTiles014A',
  openingFrame: 'Wood095',
  doorLeaf: 'Wood049',
  stair: 'WoodFloor043',
  fixture: 'Porcelain001',
  column: 'Concrete048',
  railing: 'Metal027',
  chimney: 'Bricks105',
};

/** A wall side facing outdoors starts with this instead of plaster. */
export const FACADE_MATERIAL = 'Bricks105';

// Stone worktops, painted cabinets and timber fences; everything else takes its slot's default.
const BY_KIND: Record<string, string> = {
  countertop: 'Marble012',
  sink: 'Marble012',
  cabinet: 'PaintedWood009C',
  fence: 'PaintedWood009C',
};

/** The default material of `slot`; `kind` is the fixture's or railing's kind, where the default depends on it. */
export function defaultMaterial(slot: SurfaceSlot, kind?: string): string {
  return ((slot === 'fixture' || slot === 'railing') && kind && BY_KIND[kind]) || DEFAULT_MATERIALS[slot];
}
