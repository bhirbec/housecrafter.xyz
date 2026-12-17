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

// What a surface starts with when its object's kind calls for something other than its slot's default:
// stone worktops, painted cabinets, timber fences, tiled wet rooms, a concrete garage floor, ballast on a flat roof.
const BY_KIND: Partial<Record<SurfaceSlot, Record<string, string>>> = {
  fixture: { countertop: 'Marble012', sink: 'Marble012', cabinet: 'PaintedWood009C' },
  railing: { fence: 'PaintedWood009C' },
  roomFloor: { bathroom: 'Tiles071', kitchen: 'Tiles141', garage: 'Concrete048' },
  roof: { flat: 'Gravel035' },
};

/**
 * The default material of `slot`; `kind` is what the default can depend on: a fixture's or railing's
 * kind, a room's usage for its floor, a roof's shape.
 */
export function defaultMaterial(slot: SurfaceSlot, kind?: string): string {
  return (kind && BY_KIND[slot]?.[kind]) || DEFAULT_MATERIALS[slot];
}
