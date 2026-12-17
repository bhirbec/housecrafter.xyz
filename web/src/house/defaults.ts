import { roomPolygon, type House, type Point2, type SurfaceSlot, type Wall } from "@housecrafter/domain";
import { startingMaterial, type MaterialCatalogue } from "./materials";

export interface MaterialInput {
  target: string;
  slot: SurfaceSlot;
  materialId: string;
}

function inside(p: Point2, poly: Point2[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) hit = !hit;
  }
  return hit;
}

/** True when the wall's `side` faces into a room on its level. */
function facesRoom(house: House, wall: Wall, side: "left" | "right"): boolean {
  const dx = wall.end.x - wall.start.x;
  const dz = wall.end.z - wall.start.z;
  const len = Math.hypot(dx, dz) || 1;
  // Left, walking start → end with Y up, is (dz, -dx).
  const s = ((side === "left" ? 1 : -1) * (wall.thickness / 2 + 0.05)) / len;
  const probe = { x: (wall.start.x + wall.end.x) / 2 + dz * s, z: (wall.start.z + wall.end.z) / 2 - dx * s };
  return house.rooms.some((r) => {
    if (r.levelId !== wall.levelId) return false;
    const poly = roomPolygon(house, r);
    return !!poly && inside(probe, poly);
  });
}

/**
 * The `apply_material` inputs that give surfaces created between `before` and `after` their starting
 * material: plaster on wall sides facing a room, brick outdoors, wood floors (tiles in a bathroom or a
 * kitchen, concrete in a garage), doors and frames, roof tiles (ballast on a flat roof), and each new
 * fixture, column, railing or chimney its own. A new room also turns its walls' inner sides that still
 * carry the façade default to plaster.
 */
export function defaultMaterials(before: House, after: House, catalogue: MaterialCatalogue): MaterialInput[] {
  const out: MaterialInput[] = [];
  const add = (target: string, slot: SurfaceSlot, current: string | undefined, surface: SurfaceSlot | "facade" = slot, kind?: string) => {
    const id = startingMaterial(surface, kind);
    if (catalogue.registry.get(id)?.allowedSlots.includes(slot) && current === undefined) out.push({ target, slot, materialId: id });
  };
  const fresh = <T extends { id: string }>(list: T[], old: T[]) => {
    const seen = new Set(old.map((o) => o.id));
    return list.filter((o) => !seen.has(o.id));
  };

  const newRooms = fresh(after.rooms, before.rooms);
  const roomWalls = new Set(newRooms.flatMap((r) => r.wallIds));
  const facade = startingMaterial("facade");
  const plaster = startingMaterial("wallLeft");
  const newWalls = new Set(fresh(after.walls, before.walls).map((w) => w.id));

  for (const wall of after.walls) {
    if (!newWalls.has(wall.id) && !roomWalls.has(wall.id)) continue;
    for (const side of ["left", "right"] as const) {
      const slot: SurfaceSlot = side === "left" ? "wallLeft" : "wallRight";
      const current = wall.materials[side];
      const indoor = facesRoom(after, wall, side);
      if (indoor && current === facade && roomWalls.has(wall.id)) out.push({ target: wall.id, slot, materialId: plaster });
      else add(wall.id, slot, current, indoor ? slot : "facade");
    }
  }
  for (const room of newRooms) {
    add(room.id, "roomFloor", room.floorMaterial, "roomFloor", room.usage);
    add(room.id, "roomCeiling", room.ceilingMaterial);
  }
  for (const roof of fresh(after.roofs, before.roofs)) add(roof.id, "roof", roof.material, "roof", roof.shape);
  for (const stair of fresh(after.stairs, before.stairs)) add(stair.id, "stair", stair.material);
  for (const f of fresh(after.fixtures, before.fixtures)) add(f.id, "fixture", f.material, "fixture", f.kind);
  for (const c of fresh(after.columns, before.columns)) add(c.id, "column", c.material);
  for (const r of fresh(after.railings, before.railings)) add(r.id, "railing", r.material, "railing", r.kind);
  for (const c of fresh(after.chimneys, before.chimneys)) add(c.id, "chimney", c.material);
  for (const o of fresh(after.openings, before.openings)) {
    add(o.id, "openingFrame", o.materials.frame);
    if (o.kind === "door") add(o.id, "doorLeaf", o.materials.leaf);
  }
  return out;
}
