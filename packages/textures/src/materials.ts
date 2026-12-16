import type { MaterialInfo, SurfaceSlot } from '@housecrafter/domain';

export type TextureCategory = 'roof' | 'woodFloor' | 'tile' | 'carpet' | 'interiorWall' | 'facade' | 'stone' | 'metal' | 'wood' | 'ceramic';

/** Map paths are relative to the package root, e.g. `assets/WoodFloor051/color.jpg`. */
export interface TextureMaps {
  color: string;
  normal: string;
  roughness: string;
  ao?: string;
}

export interface TextureMaterial extends MaterialInfo {
  category: TextureCategory;
  /** Real-world size one repeat of the maps covers, in metres (u along the image width). */
  tileSizeMeters: { u: number; v: number };
  maps: TextureMaps;
  credit: { source: 'ambientCG'; url: string; author: 'Lennart Demes'; license: 'CC0 1.0' };
}

const WALLS: SurfaceSlot[] = ['wallLeft', 'wallRight'];
const OPENING: SurfaceSlot[] = ['doorLeaf', 'openingFrame'];

function material(
  id: string,
  name: string,
  category: TextureCategory,
  allowedSlots: SurfaceSlot[],
  u: number,
  v: number,
  hasAo: boolean,
): TextureMaterial {
  const dir = `assets/${id}`;
  return {
    id,
    name,
    category,
    allowedSlots,
    tileSizeMeters: { u, v },
    maps: {
      color: `${dir}/color.jpg`,
      normal: `${dir}/normal.jpg`,
      roughness: `${dir}/roughness.jpg`,
      ...(hasAo ? { ao: `${dir}/ao.jpg` } : {}),
    },
    credit: { source: 'ambientCG', url: `https://ambientcg.com/a/${id}`, author: 'Lennart Demes', license: 'CC0 1.0' },
  };
}

// Tile sizes come from ambientCG's published dimensions where it gives them; the ones marked
// "est." were sized from the texture's own features (brick, plank, slate, board widths).
export const MATERIALS: readonly TextureMaterial[] = [
  material('RoofingTiles001', 'Slate scale roof', 'roof', ['roof'], 1.8, 1.8, false), // est.
  material('RoofingTiles006', 'Terracotta flat tile roof', 'roof', ['roof'], 3.2, 3.2, true),
  material('RoofingTiles014A', 'Clay pantile roof', 'roof', ['roof'], 2.9, 2.9, true),
  material('RoofingTiles003', 'Rectangular slate roof', 'roof', ['roof'], 2.0, 2.0, false), // est.

  material('WoodFloor043', 'Rustic oak planks', 'woodFloor', ['roomFloor', 'stair'], 1.3, 0.65, true),
  material('WoodFloor051', 'Light oak strip floor', 'woodFloor', ['roomFloor', 'stair'], 1.8, 1.8, true),
  material('WoodFloor064', 'Walnut strip floor', 'woodFloor', ['roomFloor', 'stair'], 2.0, 2.0, false), // est.
  material('WoodFloor070', 'Basket-weave parquet', 'woodFloor', ['roomFloor'], 1.2, 1.2, false), // est.
  material('WoodFloor066A', 'Light oak laminate', 'woodFloor', ['roomFloor', 'stair'], 2.0, 2.0, true), // est.

  material('Tiles074', 'Black and cream checker tiles', 'tile', ['roomFloor'], 2.1, 2.1, false),
  material('Tiles107', 'White square wall tiles', 'tile', ['roomFloor', ...WALLS, 'fixture'], 1.0, 1.0, true),
  material('Tiles141', 'Travertine floor tiles', 'tile', ['roomFloor', ...WALLS, 'stair'], 2.0, 2.0, false),
  material('Tiles136A', 'White offset kitchen tiles', 'tile', [...WALLS, 'fixture'], 1.0, 1.0, true), // est.
  material('Tiles071', 'White hexagon mosaic', 'tile', ['roomFloor', ...WALLS, 'fixture'], 0.45, 0.45, true),
  material('Tiles138', 'Black slate tiles', 'tile', ['roomFloor', ...WALLS, 'stair'], 1.2, 1.2, true), // est.
  material('Tiles139', 'Limestone floor tiles', 'tile', ['roomFloor', ...WALLS, 'stair'], 2.0, 2.0, false),

  material('Carpet016', 'Beige carpet', 'carpet', ['roomFloor', 'stair'], 1.7, 1.7, true),

  material('PaintedPlaster017', 'White painted plaster', 'interiorWall', [...WALLS, 'roomCeiling'], 4.0, 2.0, false), // est.
  material('PaintedPlaster004', 'Yellow painted plaster', 'interiorWall', [...WALLS, 'roomCeiling'], 2.0, 2.0, false), // est.
  material('Plaster001', 'Off-white plaster', 'interiorWall', [...WALLS, 'roomCeiling'], 2.0, 2.0, false), // est.

  material('Bricks105', 'Buff brick', 'facade', WALLS, 2.4, 1.2, true),
  material('Bricks113A', 'Rough stone wall', 'facade', WALLS, 2.0, 2.0, true), // est.
  material('WoodSiding009', 'Cream lap siding', 'facade', WALLS, 2.4, 1.2, true), // est.
  material('Plaster002', 'White render', 'facade', WALLS, 2.0, 2.0, false), // est.
  material('Bricks084', 'Sandstone rubble wall', 'facade', WALLS, 2.0, 1.0, true), // est.
  material('Bricks060', 'White painted brick', 'facade', WALLS, 1.05, 1.05, true),
  material('Bricks066', 'Grey stone blocks', 'facade', WALLS, 2.4, 2.4, true),

  material('Concrete049', 'Terrazzo concrete', 'stone', ['roomFloor', ...WALLS, 'stair'], 1.1, 1.1, true),
  material('Marble012', 'Grey marble', 'stone', ['roomFloor', ...WALLS, 'stair', 'fixture'], 2.0, 2.0, false), // est.
  material('Concrete048', 'Polished concrete', 'stone', ['roomFloor', ...WALLS, 'stair'], 2.0, 2.0, true), // est.

  material('CorrugatedSteel009', 'Corrugated steel', 'metal', ['roof', ...WALLS], 3.2, 1.6, true), // est.
  material('CorrugatedSteel005', 'Galvanised corrugated steel', 'metal', ['roof', ...WALLS], 4.2, 4.2, true), // est. 76 mm pitch
  material('Metal032', 'Grey aluminium', 'metal', ['openingFrame'], 1.0, 1.0, false), // est.
  material('Metal009', 'Brushed stainless steel', 'metal', ['fixture', 'openingFrame'], 1.0, 1.0, false), // est.
  material('Metal027', 'Black powder-coated steel', 'metal', ['openingFrame', 'fixture'], 1.0, 1.0, false), // est.
  material('Metal046A', 'Anthracite metal', 'metal', ['openingFrame', 'fixture'], 1.0, 1.0, false), // est.

  material('Wood095', 'Light ash veneer', 'wood', OPENING, 1.6, 0.8, false), // est.
  material('Wood049', 'Oak veneer', 'wood', OPENING, 0.8, 0.8, false),
  material('Wood051', 'Espresso hardwood', 'wood', OPENING, 0.8, 0.8, false),
  material('PaintedWood009C', 'Off-white painted wood', 'wood', OPENING, 1.0, 1.0, true), // est.
  material('PaintedWood008A', 'Blue painted wood', 'wood', OPENING, 1.0, 1.0, true), // est.

  material('Porcelain001', 'White gloss porcelain', 'ceramic', ['fixture', ...OPENING], 1.0, 1.0, false), // est.
];

export const MATERIALS_BY_ID: ReadonlyMap<string, TextureMaterial> = new Map(MATERIALS.map((m) => [m.id, m]));

/** Resolve a manifest map path against wherever the web app serves this package's `assets/`. */
export function textureUrl(base: string, mapPath: string): string {
  return `${base.replace(/\/$/, '')}/${mapPath.replace(/^assets\//, '')}`;
}

export const RECOMMENDED_CREDIT = 'Textures: ambientCG.com (Lennart Demes), CC0';
