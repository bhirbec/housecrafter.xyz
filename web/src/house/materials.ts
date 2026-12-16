import { createMaterialRegistry, type MaterialInfo, type MaterialRegistry, type SurfaceSlot } from "@housecrafter/domain";

/** What the 3D view needs to draw a material. The texture package will add maps here. */
export interface MaterialLook {
  color: string;
}

/**
 * The materials the editor offers: the contract's `MaterialInfo` list plus how to draw each one.
 * The texture package replaces `placeholderCatalogue` with its own implementation of this interface.
 */
export interface MaterialCatalogue {
  materials: readonly MaterialInfo[];
  registry: MaterialRegistry;
  look(id: string): MaterialLook | undefined;
}

const WALL: SurfaceSlot[] = ["wallLeft", "wallRight"];
const FLOOR: SurfaceSlot[] = ["roomFloor"];
const CEILING: SurfaceSlot[] = ["roomCeiling"];
const JOINERY: SurfaceSlot[] = ["openingFrame", "doorLeaf", "stair"];

// PLACEHOLDERS: flat colours standing in for real textures until packages/textures lands.
const PLACEHOLDERS: (MaterialInfo & MaterialLook)[] = [
  { id: "placeholder-white-paint", name: "White paint (placeholder)", category: "paint", allowedSlots: [...WALL, ...CEILING], color: "#f2f0eb" },
  { id: "placeholder-sage-paint", name: "Sage paint (placeholder)", category: "paint", allowedSlots: [...WALL, ...CEILING], color: "#a9b89a" },
  { id: "placeholder-red-brick", name: "Red brick (placeholder)", category: "masonry", allowedSlots: WALL, color: "#a5553f" },
  { id: "placeholder-grey-stone", name: "Grey stone (placeholder)", category: "masonry", allowedSlots: [...WALL, ...FLOOR, "stair"], color: "#8d8f91" },
  { id: "placeholder-oak", name: "Oak (placeholder)", category: "wood", allowedSlots: [...FLOOR, ...JOINERY, "fixture"], color: "#b88a57" },
  { id: "placeholder-walnut", name: "Walnut (placeholder)", category: "wood", allowedSlots: [...FLOOR, ...JOINERY, "fixture"], color: "#6b4a33" },
  { id: "placeholder-white-tile", name: "White tile (placeholder)", category: "tile", allowedSlots: [...WALL, ...FLOOR], color: "#e6e9ec" },
  { id: "placeholder-terracotta", name: "Terracotta tile (placeholder)", category: "tile", allowedSlots: [...FLOOR, "roof"], color: "#c06b45" },
  { id: "placeholder-slate", name: "Slate (placeholder)", category: "roofing", allowedSlots: ["roof"], color: "#4b5058" },
  { id: "placeholder-marble", name: "White marble (placeholder)", category: "stone", allowedSlots: [...FLOOR, "fixture"], color: "#efeeea" },
  { id: "placeholder-steel", name: "Brushed steel (placeholder)", category: "metal", allowedSlots: ["openingFrame", "fixture"], color: "#b4b9be" },
];

export const placeholderCatalogue: MaterialCatalogue = {
  materials: PLACEHOLDERS.map(({ color: _color, ...info }) => info),
  registry: createMaterialRegistry(PLACEHOLDERS),
  look: (id) => PLACEHOLDERS.find((m) => m.id === id),
};
