import { createMaterialRegistry, type MaterialInfo, type MaterialRegistry, type SurfaceSlot } from "@housecrafter/domain";
import { MATERIALS, textureUrl, type TextureMaterial } from "@housecrafter/textures";

/** Where the app serves `packages/textures/assets` (see `vite.config.ts`). */
export const TEXTURE_BASE = "/textures";

/** What the 3D view needs to draw a material: real texture maps, or a flat placeholder colour. */
export type MaterialLook =
  | { kind: "texture"; id: string; maps: { color: string; normal: string; roughness: string; ao?: string }; tileSizeMeters: { u: number; v: number } }
  | { kind: "flat"; color: string };

/** The materials the editor offers: the contract's `MaterialInfo` list plus how to draw each one. */
export interface MaterialCatalogue {
  materials: readonly MaterialInfo[];
  registry: MaterialRegistry;
  look(id: string): MaterialLook | undefined;
}

// Only for slots no texture covers; dropped as soon as the texture package covers the slot.
const PLACEHOLDERS: (MaterialInfo & { color: string })[] = [
  { id: "placeholder-white-frame", name: "White painted frame (placeholder)", category: "placeholder", allowedSlots: ["openingFrame"], color: "#f4f2ee" },
  { id: "placeholder-oak-leaf", name: "Oak door leaf (placeholder)", category: "placeholder", allowedSlots: ["doorLeaf"], color: "#9c6b3f" },
];

export function createCatalogue(textures: readonly TextureMaterial[]): MaterialCatalogue {
  const covered = new Set(textures.flatMap((m) => m.allowedSlots));
  const placeholders = PLACEHOLDERS.filter((p) => p.allowedSlots.some((s) => !covered.has(s)));
  const looks = new Map<string, MaterialLook>([
    ...textures.map((m): [string, MaterialLook] => [
      m.id,
      {
        kind: "texture",
        id: m.id,
        maps: {
          color: textureUrl(TEXTURE_BASE, m.maps.color),
          normal: textureUrl(TEXTURE_BASE, m.maps.normal),
          roughness: textureUrl(TEXTURE_BASE, m.maps.roughness),
          ...(m.maps.ao ? { ao: textureUrl(TEXTURE_BASE, m.maps.ao) } : {}),
        },
        tileSizeMeters: m.tileSizeMeters,
      },
    ]),
    ...placeholders.map((p): [string, MaterialLook] => [p.id, { kind: "flat", color: p.color }]),
  ]);
  const materials: MaterialInfo[] = [
    ...textures.map(({ id, name, category, allowedSlots }) => ({ id, name, category, allowedSlots })),
    ...placeholders.map(({ color: _color, ...info }) => info),
  ];
  return { materials, registry: createMaterialRegistry(materials), look: (id) => looks.get(id) };
}

export const textureCatalogue = createCatalogue(MATERIALS);

/** Human label of a texture category id, e.g. `woodFloor` → `Wood floor`. */
export function categoryLabel(category: string): string {
  const words = category.replace(/([A-Z])/g, " $1").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

type DefaultSurface = SurfaceSlot | "facade";

const PREFERRED: Record<DefaultSurface, string[]> = {
  roomFloor: ["WoodFloor051"],
  roomCeiling: ["PaintedPlaster017"],
  wallLeft: ["PaintedPlaster017"],
  wallRight: ["PaintedPlaster017"],
  facade: ["Bricks105"],
  roof: ["RoofingTiles014A"],
  stair: ["WoodFloor043"],
  openingFrame: ["Wood095"],
  doorLeaf: ["Wood049"],
  fixture: [],
};

/** The material a new surface starts with, if it gets one; `facade` is a wall side facing outdoors. */
export function defaultMaterial(catalogue: MaterialCatalogue, surface: DefaultSurface): string | undefined {
  const slot: SurfaceSlot = surface === "facade" ? "wallLeft" : surface;
  return PREFERRED[surface].find((id) => catalogue.registry.get(id)?.allowedSlots.includes(slot));
}
