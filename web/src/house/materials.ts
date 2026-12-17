import { createMaterialRegistry, type MaterialInfo, type MaterialRegistry, type SurfaceSlot } from "@housecrafter/domain";
import { FACADE_MATERIAL, MATERIALS, defaultMaterial as slotDefault, textureUrl, type TextureMaterial } from "@housecrafter/textures";

/** Where the app serves `packages/textures/assets` (see `vite.config.ts`). */
export const TEXTURE_BASE = "/textures";

/** What the 3D view needs to draw a material: its texture maps and the real size one repeat covers. */
export interface MaterialLook {
  kind: "texture";
  id: string;
  maps: { color: string; normal: string; roughness: string; ao?: string };
  tileSizeMeters: { u: number; v: number };
}

/** A material as the picker shows it. */
export interface MaterialEntry extends MaterialInfo {
  /** Small square preview of the colour map. */
  thumb: string;
  tileSizeMeters: { u: number; v: number };
}

/** The materials the editor offers: the contract's `MaterialInfo` list plus how to draw each one. */
export interface MaterialCatalogue {
  materials: readonly MaterialEntry[];
  registry: MaterialRegistry;
  look(id: string): MaterialLook | undefined;
  /** The material an unset `slot` is drawn with; `kind` is the fixture's or railing's kind, a room's usage or a roof's shape. */
  fallback(slot: SurfaceSlot, kind?: string): string;
}

export function createCatalogue(textures: readonly TextureMaterial[]): MaterialCatalogue {
  const url = (path: string) => textureUrl(TEXTURE_BASE, path);
  const looks = new Map<string, MaterialLook>(
    textures.map((m) => [
      m.id,
      {
        kind: "texture",
        id: m.id,
        maps: { color: url(m.maps.color), normal: url(m.maps.normal), roughness: url(m.maps.roughness), ...(m.maps.ao ? { ao: url(m.maps.ao) } : {}) },
        tileSizeMeters: m.tileSizeMeters,
      },
    ]),
  );
  const materials = textures.map(({ id, name, category, allowedSlots, tags, tileSizeMeters, maps }) => ({
    id,
    name,
    category,
    allowedSlots,
    tags,
    tileSizeMeters,
    thumb: url(maps.thumb),
  }));
  return { materials, registry: createMaterialRegistry(materials), look: (id) => looks.get(id), fallback: slotDefault };
}

export const textureCatalogue = createCatalogue(MATERIALS);

const CATEGORY_LABELS: Record<string, string> = {
  roof: "Roofing",
  woodFloor: "Wood floors",
  tile: "Tiles",
  carpet: "Carpet",
  interiorWall: "Plaster & paint",
  facade: "Brick & façade",
  stone: "Stone & concrete",
  metal: "Metal",
  wood: "Wood",
  ceramic: "Ceramic",
};

/** Human label of a texture category id, e.g. `woodFloor` → `Wood floors`. */
export function categoryLabel(category: string): string {
  const known = CATEGORY_LABELS[category];
  if (known) return known;
  const words = category.replace(/([A-Z])/g, " $1").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The material a new surface starts with; `facade` is a wall side facing outdoors. */
export function startingMaterial(surface: SurfaceSlot | "facade", kind?: string): string {
  return surface === "facade" ? FACADE_MATERIAL : slotDefault(surface, kind);
}
