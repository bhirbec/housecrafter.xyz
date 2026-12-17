import type { MaterialInfo, SurfaceSlot } from '@housecrafter/domain';

export type TextureCategory = 'roof' | 'woodFloor' | 'tile' | 'carpet' | 'interiorWall' | 'facade' | 'stone' | 'metal' | 'wood' | 'ceramic';

/** Map paths are relative to the package root, e.g. `assets/WoodFloor051/color.jpg`. */
export interface TextureMaps {
  color: string;
  normal: string;
  roughness: string;
  ao?: string;
  /** 160 px square of the colour map, for pickers: a few KB instead of a 1K map. */
  thumb: string;
}

export interface TextureMaterial extends MaterialInfo {
  category: TextureCategory;
  /** Real-world size one repeat of the maps covers, in metres (u along the image width). */
  tileSizeMeters: { u: number; v: number };
  maps: TextureMaps;
  /** `verified` is the ISO date the asset was last looked up through ambientCG's API (see CREDITS.md). */
  credit: { source: 'ambientCG'; url: string; author: 'Lennart Demes'; license: 'CC0 1.0'; verified: string };
}

/** Bump when the CREDITS.md check is rerun for every asset; the test holds the two together. */
const VERIFIED = '2026-12-16';

const WALLS: SurfaceSlot[] = ['wallLeft', 'wallRight'];
const OPENING: SurfaceSlot[] = ['doorLeaf', 'openingFrame'];
// Brick, stone and render: a wall face, a pier or a chimney stack.
const MASONRY: SurfaceSlot[] = [...WALLS, 'column', 'chimney'];
// Painted plaster carries on over the ceiling and around a column.
const PLASTER: SurfaceSlot[] = [...WALLS, 'roomCeiling', 'column'];
// Stone slabs: floors, wall cladding, steps, worktops and columns.
const SLAB: SurfaceSlot[] = ['roomFloor', ...WALLS, 'stair', 'fixture', 'column'];
// Timber and painted timber: doors and frames, built-in cabinets, posts, balustrades and fences.
const JOINERY: SurfaceSlot[] = [...OPENING, 'fixture', 'column', 'railing'];

/**
 * Words each material is also asked for by, beyond those of its name: its colour, what it is made
 * of, its other names. "Grey slate" finds both slates and not the grey pantile; "oak" every oak.
 */
const TAGS: Record<string, string> = {
  RoofingTiles001: 'grey dark fishscale',
  RoofingTiles006: 'clay red orange tiles',
  RoofingTiles014A: 'terracotta red orange tiles',
  RoofingTiles015A: 'concrete tiles',
  RoofingTiles003: 'grey dark black',
  Gravel035: 'ballast grey flat',
  ThatchedRoof001A: 'thatched straw reed',
  WoodFloor043: 'wood timber brown',
  WoodFloor051: 'wood timber parquet blond',
  WoodFloor064: 'wood timber dark brown parquet',
  WoodFloor070: 'wood timber',
  WoodFloor034: 'wood timber',
  WoodFloor066A: 'wood timber',
  WoodFloor041: 'wood timber brown hardwood',
  WoodFloor052: 'wood timber',
  Tiles074: 'checkerboard chequered',
  Tiles107: 'ceramic bathroom',
  Tiles141: 'stone beige cream',
  Tiles136A: 'metro subway splashback ceramic',
  Tiles071: 'ceramic bathroom',
  Tiles138: 'dark stone',
  Tiles139: 'stone beige sand',
  Tiles027: 'clay orange red quarry',
  Tiles101: 'azulejo encaustic ceramic',
  Tiles108: 'dark ceramic',
  Tiles133A: 'turquoise green glass',
  Carpet016: 'cream',
  Fabric022: 'blue dark',
  PaintedPlaster017: 'paint',
  PaintedPlaster004: 'paint warm',
  PaintedPlaster001: 'paint',
  Paint004: 'light sky',
  Plaster001: 'cream ivory',
  Wallpaper001A: 'white',
  Paint005: 'navy dark',
  Bricks105: 'yellow sand tan',
  Bricks059: 'bricks',
  Bricks058: 'black dark grey',
  Bricks113A: 'cut masonry',
  WoodSiding009: 'clapboard weatherboard white wood timber cladding',
  Plaster002: 'stucco plaster rendered',
  Bricks084: 'stone masonry beige',
  Bricks060: 'bricks',
  Bricks066: 'ashlar masonry',
  Planks028: 'timber wood barn',
  Planks021: 'timber wood light',
  WoodSiding013: 'wood timber shakes grey',
  Concrete034: 'grey cement exposed',
  Concrete049: 'speckled',
  Marble012: 'stone',
  Marble016: 'stone dark',
  Travertine009: 'stone',
  Granite002A: 'stone',
  Concrete048: 'grey cement',
  CorrugatedSteel009: 'metal tin grey',
  CorrugatedSteel005: 'metal tin zinc galvanized silver',
  Metal032: 'aluminum metal',
  Metal009: 'metal silver',
  Metal027: 'metal',
  Metal046A: 'grey dark',
  Wood095: 'wood timber',
  Wood049: 'wood timber',
  Wood051: 'dark brown wood timber',
  Planks009: 'wood timber paneling',
  PaintedWood009C: 'white cream',
  PaintedWood008A: 'timber',
  Porcelain001: 'ceramic lacquer',
};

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
    tags: (TAGS[id] ?? '').split(' ').filter(Boolean),
    tileSizeMeters: { u, v },
    maps: {
      color: `${dir}/color.jpg`,
      normal: `${dir}/normal.jpg`,
      roughness: `${dir}/roughness.jpg`,
      ...(hasAo ? { ao: `${dir}/ao.jpg` } : {}),
      thumb: `${dir}/thumb.jpg`,
    },
    credit: {
      source: 'ambientCG',
      url: `https://ambientcg.com/a/${id}`,
      author: 'Lennart Demes',
      license: 'CC0 1.0',
      verified: VERIFIED,
    },
  };
}

// Tile sizes come from ambientCG's published dimensions where it gives them; the ones marked
// "est." were sized from the texture's own features (brick, plank, slate, board widths).
export const MATERIALS: readonly TextureMaterial[] = [
  material('RoofingTiles001', 'Slate scale roof', 'roof', ['roof'], 1.8, 1.8, false), // est.
  material('RoofingTiles006', 'Terracotta flat tile roof', 'roof', ['roof'], 3.2, 3.2, true),
  material('RoofingTiles014A', 'Clay pantile roof', 'roof', ['roof'], 2.9, 2.9, true),
  material('RoofingTiles015A', 'Grey pantile roof', 'roof', ['roof'], 2.9, 2.9, true),
  material('RoofingTiles003', 'Rectangular slate roof', 'roof', ['roof'], 2.0, 2.0, false), // est.
  material('Gravel035', 'Roof gravel', 'roof', ['roof'], 1.9, 1.9, true),
  material('ThatchedRoof001A', 'Thatch', 'roof', ['roof'], 2.0, 2.0, true), // est.

  material('WoodFloor043', 'Rustic oak planks', 'woodFloor', ['roomFloor', 'stair'], 1.3, 0.65, true),
  material('WoodFloor051', 'Light oak strip floor', 'woodFloor', ['roomFloor', 'stair'], 1.8, 1.8, true),
  material('WoodFloor064', 'Walnut strip floor', 'woodFloor', ['roomFloor', 'stair'], 2.0, 2.0, false), // est.
  material('WoodFloor070', 'Basket-weave parquet', 'woodFloor', ['roomFloor'], 1.2, 1.2, false), // est.
  material('WoodFloor034', 'Rustic herringbone parquet', 'woodFloor', ['roomFloor'], 1.9, 1.9, true),
  material('WoodFloor066A', 'Light oak laminate', 'woodFloor', ['roomFloor', 'stair'], 2.0, 2.0, true), // est.
  material('WoodFloor041', 'Dark rustic plank floor', 'woodFloor', ['roomFloor', 'stair'], 1.9, 1.9, true),
  material('WoodFloor052', 'Chevron parquet', 'woodFloor', ['roomFloor'], 1.8, 1.8, true),

  material('Tiles074', 'Black and cream checker tiles', 'tile', ['roomFloor'], 2.1, 2.1, false),
  material('Tiles107', 'White square wall tiles', 'tile', ['roomFloor', ...WALLS, 'fixture'], 1.0, 1.0, true),
  material('Tiles141', 'Travertine floor tiles', 'tile', ['roomFloor', ...WALLS, 'stair'], 2.0, 2.0, false),
  material('Tiles136A', 'White offset kitchen tiles', 'tile', [...WALLS, 'fixture'], 1.0, 1.0, true), // est.
  material('Tiles071', 'White hexagon mosaic', 'tile', ['roomFloor', ...WALLS, 'fixture'], 0.45, 0.45, true),
  material('Tiles138', 'Black slate tiles', 'tile', ['roomFloor', ...WALLS, 'stair'], 1.2, 1.2, true), // est.
  material('Tiles139', 'Limestone floor tiles', 'tile', ['roomFloor', ...WALLS, 'stair'], 2.0, 2.0, false),
  material('Tiles027', 'Terracotta floor tiles', 'tile', ['roomFloor', 'stair'], 1.2, 1.2, true), // est. 6 x 20 cm tiles
  material('Tiles101', 'Blue and white patterned tiles', 'tile', ['roomFloor', ...WALLS, 'fixture'], 1.0, 1.0, true),
  material('Tiles108', 'Black square tiles', 'tile', ['roomFloor', ...WALLS, 'fixture'], 1.0, 1.0, true),
  material('Tiles133A', 'Pale aqua mosaic', 'tile', ['roomFloor', ...WALLS, 'fixture'], 0.4, 0.4, true), // est. 3 cm tesserae

  material('Carpet016', 'Beige carpet', 'carpet', ['roomFloor', 'stair'], 1.7, 1.7, true),
  material('Fabric022', 'Navy cord carpet', 'carpet', ['roomFloor', 'stair'], 0.6, 0.6, false), // est. 128 ribs

  material('PaintedPlaster017', 'White painted plaster', 'interiorWall', PLASTER, 4.0, 2.0, false), // est.
  material('PaintedPlaster004', 'Yellow painted plaster', 'interiorWall', PLASTER, 2.0, 2.0, false), // est.
  material('PaintedPlaster001', 'Red painted plaster', 'interiorWall', PLASTER, 2.0, 2.0, false), // est.
  material('Paint004', 'Pale blue paint', 'interiorWall', PLASTER, 1.0, 1.0, true), // est.
  material('Plaster001', 'Off-white plaster', 'interiorWall', [...PLASTER, 'chimney'], 2.0, 2.0, false), // est.
  material('Wallpaper001A', 'Woodchip wallpaper', 'interiorWall', [...WALLS, 'roomCeiling'], 1.0, 1.0, false), // est.
  material('Paint005', 'Midnight blue paint', 'interiorWall', PLASTER, 1.0, 1.0, true), // est.

  material('Bricks105', 'Buff brick', 'facade', MASONRY, 2.4, 1.2, true),
  material('Bricks059', 'Red brick', 'facade', MASONRY, 1.05, 1.05, true),
  material('Bricks058', 'Charcoal brick', 'facade', MASONRY, 1.05, 1.05, true),
  material('Bricks113A', 'Rough stone wall', 'facade', MASONRY, 2.0, 2.0, true), // est.
  material('WoodSiding009', 'Cream lap siding', 'facade', WALLS, 2.4, 1.2, true), // est.
  material('Plaster002', 'White render', 'facade', MASONRY, 2.0, 2.0, false), // est.
  material('Bricks084', 'Sandstone rubble wall', 'facade', MASONRY, 2.0, 1.0, true), // est.
  material('Bricks060', 'White painted brick', 'facade', MASONRY, 1.05, 1.05, true),
  material('Bricks066', 'Grey stone blocks', 'facade', MASONRY, 2.4, 2.4, true),
  material('Planks028', 'Red painted board cladding', 'facade', [...WALLS, 'railing'], 0.8, 0.8, true),
  material('Planks021', 'Pine board cladding', 'facade', [...WALLS, 'roomCeiling', 'railing'], 1.4, 1.4, true),
  material('WoodSiding013', 'Weathered cedar shingles', 'facade', [...WALLS, 'roof'], 1.4, 1.4, true),
  material('Concrete034', 'Fair-faced concrete', 'facade', [...MASONRY, 'stair'], 1.1, 0.55, false),

  material('Concrete049', 'Terrazzo concrete', 'stone', SLAB, 1.1, 1.1, true),
  material('Marble012', 'Grey marble', 'stone', SLAB, 2.0, 2.0, false), // est.
  material('Marble016', 'Black marble', 'stone', SLAB, 2.0, 2.0, false), // est.
  material('Travertine009', 'Beige travertine', 'stone', SLAB, 1.2, 1.2, true),
  material('Granite002A', 'Grey granite', 'stone', SLAB, 1.0, 1.0, false), // est.
  material('Concrete048', 'Polished concrete', 'stone', [...SLAB, 'roomCeiling'], 2.0, 2.0, true), // est.

  material('CorrugatedSteel009', 'Corrugated steel', 'metal', ['roof', ...WALLS], 3.2, 1.6, true), // est.
  material('CorrugatedSteel005', 'Galvanised corrugated steel', 'metal', ['roof', ...WALLS], 4.2, 4.2, true), // est. 76 mm pitch
  material('Metal032', 'Grey aluminium', 'metal', ['openingFrame', 'railing'], 1.0, 1.0, false), // est.
  material('Metal009', 'Brushed stainless steel', 'metal', ['fixture', 'openingFrame', 'railing'], 1.0, 1.0, false), // est.
  material('Metal027', 'Black powder-coated steel', 'metal', [...OPENING, 'fixture', 'railing', 'column'], 1.0, 1.0, false), // est.
  material('Metal046A', 'Anthracite metal', 'metal', ['openingFrame', 'fixture', 'railing', 'column'], 1.0, 1.0, false), // est.

  material('Wood095', 'Light ash veneer', 'wood', [...JOINERY, 'roomCeiling'], 1.6, 0.8, false), // est.
  material('Wood049', 'Oak veneer', 'wood', [...JOINERY, 'roomCeiling'], 0.8, 0.8, false),
  material('Wood051', 'Espresso hardwood', 'wood', [...JOINERY, 'roomCeiling'], 0.8, 0.8, false),
  material('Planks009', 'Pine board panelling', 'wood', [...WALLS, 'roomCeiling', 'railing'], 1.5, 1.5, true), // est. 16 boards
  material('PaintedWood009C', 'Off-white painted wood', 'wood', JOINERY, 1.0, 1.0, true), // est.
  material('PaintedWood008A', 'Blue painted wood', 'wood', JOINERY, 1.0, 1.0, true), // est.

  material('Porcelain001', 'White gloss porcelain', 'ceramic', ['fixture', ...OPENING], 1.0, 1.0, false), // est.
];

export const MATERIALS_BY_ID: ReadonlyMap<string, TextureMaterial> = new Map(MATERIALS.map((m) => [m.id, m]));

/** Resolve a manifest map path against wherever the web app serves this package's `assets/`. */
export function textureUrl(base: string, mapPath: string): string {
  return `${base.replace(/\/$/, '')}/${mapPath.replace(/^assets\//, '')}`;
}

export const RECOMMENDED_CREDIT = 'Textures: ambientCG.com (Lennart Demes), CC0';
