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
/** Distances out from the wall's face tried in turn, the first clear one kept: about 1.5–2 m out. */
const STAND_OFF = [1.75, 2, 1.5, 2.5, 3];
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

/** The box around the ground-floor walls, and their thickest half thickness. */
function groundBounds(house: House) {
  const ground = groundLevelIds(house);
  const own = house.walls.filter((w) => ground.has(w.levelId));
  const walls = own.length ? own : house.walls;
  const xs = walls.flatMap((w) => [w.start.x, w.end.x]);
  const zs = walls.flatMap((w) => [w.start.z, w.end.z]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), half: Math.max(...walls.map((w) => w.thickness)) / 2 };
}

/** The first clear spot `face` metres plus a stand-off out along `out` from `from`, or null. */
function standOff(house: House, from: Point2, out: Point2, face: number): Point2 | null {
  const at = (d: number) => ({ x: from.x + out.x * (face + d), z: from.z + out.z * (face + d) });
  const d = STAND_OFF.find((d) => !refuseSpot(house, at(d)));
  return d === undefined ? null : at(d);
}

/**
 * Where Play drops the character, the same for the same house: outside the first ground-floor door that
 * leads outdoors (a room on one side only), facing it with that door open; with no such door, in front
 * of the house (+z), facing its middle.
 */
export function defaultSpot(house: House): Spot {
  const floors = groundFloors(house);
  const indoors = (p: Point2) => floors.some((f) => inside(p, f));
  for (const d of groundDoors(house)) {
    const probe = d.wall.thickness / 2 + STAND_OFF[0]!;
    const right = indoors({ x: d.center.x + d.normal.x * probe, z: d.center.z + d.normal.z * probe });
    const left = indoors({ x: d.center.x - d.normal.x * probe, z: d.center.z - d.normal.z * probe });
    if (right === left) continue;
    const spot = standOff(house, d.center, right ? { x: -d.normal.x, z: -d.normal.z } : d.normal, d.wall.thickness / 2);
    if (spot) return { ...spot, lookAt: d.center, doorId: d.id };
  }
  const b = groundBounds(house);
  const middle = { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2 };
  const front = { x: middle.x, z: b.z1 + b.half + STAND_OFF[0]! };
  return { ...(standOff(house, { x: middle.x, z: b.z1 }, { x: 0, z: 1 }, b.half) ?? front), lookAt: middle, doorId: null };
}
