import { roomPolygon, type House, type Point2, type Wall } from "@housecrafter/domain";

/** Where Play drops the character: its feet on the ground floor, the point it faces, and the door to open for it. */
export interface Spot {
  x: number;
  z: number;
  lookAt: Point2;
  doorId: string | null;
}

// The walk's capsule radius (packages/walk/src/mount.ts): a spot closer than this to a solid is inside it.
const BODY_RADIUS = 0.3;
const OUTSIDE_DOOR = 1.5;
const DEG = Math.PI / 180;

function groundLevelIds(house: House): Set<string> {
  const lowest = Math.min(...house.levels.map((l) => l.elevation));
  return new Set(house.levels.filter((l) => l.elevation === lowest).map((l) => l.id));
}

function distanceToSegment(p: Point2, a: Point2, b: Point2): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}

/** `p` in the frame of a box turned `degrees` about Y around `origin` (Three.js turn, as the walk builds it). */
function toLocal(p: Point2, origin: Point2, degrees: number): Point2 {
  const r = degrees * DEG;
  const dx = p.x - origin.x;
  const dz = p.z - origin.z;
  return { x: dx * Math.cos(r) - dz * Math.sin(r), z: dx * Math.sin(r) + dz * Math.cos(r) };
}

/** Why the character cannot stand at `p`, or null when it can. */
export function refuseSpot(house: House, p: Point2): string | null {
  const ground = groundLevelIds(house);
  if (house.walls.some((w) => ground.has(w.levelId) && distanceToSegment(p, w.start, w.end) < w.thickness / 2 + BODY_RADIUS)) {
    return "Too close to a wall";
  }
  const groundRooms = new Set(house.rooms.filter((r) => ground.has(r.levelId)).map((r) => r.id));
  for (const f of house.fixtures) {
    if (!groundRooms.has(f.roomId)) continue;
    const l = toLocal(p, f.position, f.rotation);
    if (Math.abs(l.x) < f.size.width / 2 + BODY_RADIUS && Math.abs(l.z) < f.size.depth / 2 + BODY_RADIUS) return `Inside the ${f.kind}`;
  }
  for (const s of house.stairs) {
    if (!ground.has(s.fromLevelId)) continue;
    const l = toLocal(p, s.position, s.rotation);
    if (Math.abs(l.x) < s.width / 2 + BODY_RADIUS && l.z > -BODY_RADIUS && l.z < s.run + BODY_RADIUS) return "On the stairs";
  }
  return null;
}

interface DoorPlan {
  id: string;
  center: Point2;
  /** Unit normal towards the wall's right side. */
  normal: Point2;
  wall: Wall;
}

function groundDoors(house: House): DoorPlan[] {
  const ground = groundLevelIds(house);
  const walls = new Map(house.walls.map((w) => [w.id, w]));
  const out: DoorPlan[] = [];
  for (const o of house.openings) {
    const wall = walls.get(o.wallId);
    if (o.kind !== "door" || !wall || !ground.has(wall.levelId)) continue;
    const dx = wall.end.x - wall.start.x;
    const dz = wall.end.z - wall.start.z;
    const len = Math.hypot(dx, dz);
    const along = o.offset + o.width / 2;
    out.push({ id: o.id, wall, center: { x: wall.start.x + (dx / len) * along, z: wall.start.z + (dz / len) * along }, normal: { x: -dz / len, z: dx / len } });
  }
  return out;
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

function groundFloors(house: House): Point2[][] {
  const ground = groundLevelIds(house);
  return house.rooms.filter((r) => ground.has(r.levelId)).flatMap((r) => {
    const poly = roomPolygon(house, r);
    return poly ? [poly] : [];
  });
}

/** The plan's middle: the box around the walls. */
function middle(house: House): Point2 {
  const xs = house.walls.flatMap((w) => [w.start.x, w.end.x]);
  const zs = house.walls.flatMap((w) => [w.start.z, w.end.z]);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
}

/**
 * The suggested drop: 1.5 m outside the first ground-floor door that leads outdoors (a room on one
 * side only), facing it; with no such door, in front of the house facing its middle.
 */
export function defaultSpot(house: House): Spot {
  const floors = groundFloors(house);
  const indoors = (p: Point2) => floors.some((f) => inside(p, f));
  for (const d of groundDoors(house)) {
    const out = d.wall.thickness / 2 + OUTSIDE_DOOR;
    const right = { x: d.center.x + d.normal.x * out, z: d.center.z + d.normal.z * out };
    const left = { x: d.center.x - d.normal.x * out, z: d.center.z - d.normal.z * out };
    const outside = indoors(right) === indoors(left) ? null : indoors(right) ? left : right;
    if (outside && !refuseSpot(house, outside)) return { ...outside, lookAt: d.center, doorId: d.id };
  }
  const c = middle(house);
  const front = Math.max(...house.walls.flatMap((w) => [w.start.z, w.end.z])) + 2;
  return { x: c.x, z: front, lookAt: c, doorId: null };
}

/** A spot the user picked: it faces the nearest ground-floor door, which opens for it, else the plan's middle. */
export function spotAt(house: House, p: Point2): Spot {
  let best: DoorPlan | null = null;
  for (const d of groundDoors(house)) {
    if (!best || Math.hypot(d.center.x - p.x, d.center.z - p.z) < Math.hypot(best.center.x - p.x, best.center.z - p.z)) best = d;
  }
  return best ? { x: p.x, z: p.z, lookAt: best.center, doorId: best.id } : { x: p.x, z: p.z, lookAt: middle(house), doorId: null };
}

/** The plan area shown for placement: everything in the house plus `margin` metres, as an SVG viewBox. */
export function planBounds(house: House, margin = 4): { x: number; z: number; width: number; depth: number } {
  const pts: Point2[] = [
    ...house.walls.flatMap((w) => [w.start, w.end]),
    ...house.fixtures.map((f) => f.position),
    ...house.stairs.map((s) => s.position),
  ];
  const x0 = Math.min(...pts.map((p) => p.x)) - margin;
  const z0 = Math.min(...pts.map((p) => p.z)) - margin;
  return { x: x0, z: z0, width: Math.max(...pts.map((p) => p.x)) + margin - x0, depth: Math.max(...pts.map((p) => p.z)) + margin - z0 };
}
