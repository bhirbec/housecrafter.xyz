// Pure layout of the walk scene: what to build and where, with no Three.js and no physics, so it
// can be tested in Node. Lengths in metres; Y up; the plan is X/Z as in @housecrafter/domain.
import {
  ceilingHeight,
  openingSolids,
  roofFootprint,
  roomPolygon,
  type Chimney,
  type Column,
  type Door,
  type Fixture,
  type House,
  type LeafSolid,
  type Level,
  type Opening,
  type Part,
  type Point2,
  type Railing,
  type Wall,
  type Window,
} from '@housecrafter/domain';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A wall's frame: origin at its start on the level's floor, x along the wall, z towards its right side. */
export interface WallFrame {
  origin: Vec3;
  /** Rotation about Y that turns the frame's +x onto the wall's direction (Three.js convention). */
  rotationY: number;
  length: number;
}

/** A static box the player collides with: `w` along its own x, `d` along its z, turned `rotationY` about Y at `center`. */
export interface BoxCollider {
  size: { w: number; h: number; d: number };
  center: Vec3;
  rotationY: number;
}

/** One solid box of a wall: a full-height run between openings, or the part below a window or above an opening. */
export interface WallPiece {
  wallId: string;
  levelId: string;
  part: 'run' | 'below' | 'above';
  /** Along the wall, from its start; runs at the wall's ends reach past it or stop short so joints close without overlapping (`endReach`). */
  from: number;
  to: number;
  /** Above the level's floor. */
  bottom: number;
  top: number;
  thickness: number;
  center: Vec3;
  rotationY: number;
}

/**
 * Half of a wall's thickness over one of its boxes, drawn in that side's material: the left leaf lies
 * between z = -t/2 and 0 in the wall's frame, the right one between 0 and +t/2, so a reveal, a wall end
 * and a wall top each show both materials, split on the centre line.
 */
export interface WallLeaf extends WallPiece {
  side: 'left' | 'right';
  /** Centre across the wall, in its frame. */
  z: number;
}

export interface DoorLayout {
  door: Door;
  levelId: string;
  frame: WallFrame;
  thickness: number;
  /** Centre of the doorway. */
  center: Vec3;
  /** The frame bars, in the wall's frame. */
  parts: Part[];
  /** The leaf and its hinge, in the wall's frame. */
  leaf: LeafSolid;
  /** The closed door: the whole opening, as deep as the wall. */
  collider: BoxCollider;
}

export interface WindowLayout {
  window: Window;
  levelId: string;
  frame: WallFrame;
  thickness: number;
  /** Centre of the glass pane. */
  center: Vec3;
  /** The frame bars and the pane, in the wall's frame. */
  parts: Part[];
  /** The glass: the whole opening, on the wall's centre line. */
  collider: BoxCollider;
}

/** How deep a window collides: its pane, so the reveals either side of it stay free. */
export const GLASS_COLLIDER_DEPTH = 0.02;
/** How deep a railing collides: the width of its top rail. */
export const RAILING_COLLIDER_DEPTH = 0.08;

const DEG = Math.PI / 180;

export function wallFrame(wall: Pick<Wall, 'start' | 'end'>, elevation: number): WallFrame {
  const dx = wall.end.x - wall.start.x;
  const dz = wall.end.z - wall.start.z;
  return {
    origin: { x: wall.start.x, y: elevation, z: wall.start.z },
    rotationY: Math.atan2(-dz, dx),
    length: Math.hypot(dx, dz),
  };
}

/** World position of the point `a` metres along the wall, `y` up and `z` towards its right side. */
export function frameToWorld(f: Pick<WallFrame, 'origin' | 'rotationY'>, a: number, y: number, z = 0): Vec3 {
  const cos = Math.cos(f.rotationY);
  const sin = Math.sin(f.rotationY);
  return { x: f.origin.x + a * cos + z * sin, y: f.origin.y + y, z: f.origin.z - a * sin + z * cos };
}

function elevations(house: House): Map<string, number> {
  return new Map(house.levels.map((l: Level) => [l.id, l.elevation]));
}

/** Walls with an identical twin (same level, same ends either way round) dropped, so a shared wall is built once. */
export function uniqueWalls(house: House): Wall[] {
  const seen = new Set<string>();
  return house.walls.filter((w) => {
    const [a, b] = [pointKey(w.start), pointKey(w.end)].sort();
    const key = `${w.levelId}|${a}|${b}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const MIN_PIECE = 1e-3;

/** Where a wall's collider and each of its leaves stop at one of its ends: metres past the end point, negative when short of it. */
interface EndReach {
  piece: number;
  left: number;
  right: number;
}

interface WallPlan {
  wall: Wall;
  frame: WallFrame;
  openings: Opening[];
  start: EndReach;
  end: EndReach;
}

function wallPlans(house: House): WallPlan[] {
  const elev = elevations(house);
  const walls = uniqueWalls(house);
  return walls.map((wall) => ({
    wall,
    frame: wallFrame(wall, elev.get(wall.levelId) ?? 0),
    openings: house.openings.filter((o) => o.wallId === wall.id).sort((a, b) => a.offset - b.offset),
    start: endReach(walls, wall, wall.start),
    end: endReach(walls, wall, wall.end),
  }));
}

/** The wall split around its openings into boxes `thickness` deep, centred `z` across it, its ends at the reach of `side`. */
function wallBoxes(plan: WallPlan, side: keyof EndReach, z: number, thickness: number): WallPiece[] {
  const { wall, frame } = plan;
  const len = frame.length;
  const startExt = plan.start[side];
  const boxes: WallPiece[] = [];
  const add = (part: WallPiece['part'], from: number, to: number, bottom: number, top: number) => {
    if (to - from < MIN_PIECE || top - bottom < MIN_PIECE) return;
    const center = frameToWorld(frame, (from + to) / 2, (bottom + top) / 2, z);
    boxes.push({ wallId: wall.id, levelId: wall.levelId, part, from, to, bottom, top, thickness, center, rotationY: frame.rotationY });
  };
  let cursor = 0;
  for (const o of plan.openings) {
    const start = Math.max(cursor, o.offset);
    const end = Math.min(len, o.offset + o.width);
    add('run', cursor === 0 ? -startExt : cursor, start, 0, wall.height);
    const bottom = o.kind === 'window' ? o.sill : 0;
    add('below', start, end, 0, bottom);
    add('above', start, end, Math.min(wall.height, bottom + o.height), wall.height);
    cursor = Math.max(cursor, end);
  }
  add('run', cursor === 0 ? -startExt : cursor, len + plan.end[side], 0, wall.height);
  return boxes;
}

/** Every solid box of every wall, with gaps where doors are and a wall kept below each window's sill: the wall colliders. */
export function wallPieces(house: House): WallPiece[] {
  return wallPlans(house).flatMap((plan) => wallBoxes(plan, 'piece', 0, plan.wall.thickness));
}

/** The same boxes as drawn: two leaves each, with the same gaps at the openings. */
export function wallLeaves(house: House): WallLeaf[] {
  return wallPlans(house).flatMap((plan) => {
    const half = plan.wall.thickness / 2;
    return (['left', 'right'] as const).flatMap((side) => {
      const z = side === 'left' ? -half / 2 : half / 2;
      return wallBoxes(plan, side, z, half).map((box) => ({ ...box, side, z }));
    });
  });
}

type Dir = { x: number; z: number };

const direction = (w: Wall): Dir => {
  const len = Math.hypot(w.end.x - w.start.x, w.end.z - w.start.z);
  return { x: (w.end.x - w.start.x) / len, z: (w.end.z - w.start.z) / len };
};

/**
 * How far a wall's end reaches past its end point `p` (negative: stops short of it), so walls meeting
 * there fill the joint without sharing volume: overlapping boxes' coplanar faces z-fought. A free end
 * reaches half its thickness; a wall carrying straight on, or passing through `p`, stays whole and the
 * others stop at its face; at an L one wall fills the corner and the other stops at it.
 *
 * Leaves follow their wall except at a square L, where the inner half of the filling wall's end would
 * show its indoor material on the facade: there the two outer leaves close the corner between them.
 */
function endReach(walls: Wall[], wall: Wall, p: Point2): EndReach {
  const whole = (reach: number): EndReach => ({ piece: reach, left: reach, right: reach });
  const key = pointKey(p);
  const away = (w: Wall): Dir | null => {
    const d = direction(w);
    if (pointKey(w.start) === key) return d;
    return pointKey(w.end) === key ? { x: -d.x, z: -d.z } : null;
  };
  const parallel = (a: Dir, b: Dir) => Math.abs(a.x * b.z - a.z * b.x) < 1e-6;
  const others = walls.filter((w) => w !== wall && w.levelId === wall.levelId);
  const across = others.find((w) => !away(w) && segmentDistance(p, w.start, w.end) < 1e-4);
  if (across) return whole(-across.thickness / 2);
  const own = away(wall)!;
  const arms = others.flatMap((w) => {
    const a = away(w);
    return a ? [{ wall: w, a }] : [];
  });
  if (arms.length === 0) return whole(wall.thickness / 2);
  if (arms.some((x) => parallel(x.a, own))) return whole(0);
  const through = arms.filter((x) => arms.some((y) => y !== x && parallel(x.a, y.a)));
  if (through.length) return whole(-Math.max(...through.map((x) => x.wall.thickness)) / 2);
  const order = (w: Wall) => walls.indexOf(w);
  const fill = arms.reduce((first, x) => (order(x.wall) < order(first) ? x.wall : first), wall);
  const piece = fill === wall ? Math.max(...arms.map((x) => x.wall.thickness)) / 2 : -fill.thickness / 2;
  const other = arms[0]!.a;
  if (arms.length > 1 || Math.abs(own.x * other.x + own.z * other.z) > 1e-6) return whole(piece);
  const [outer, inner] = fill === wall ? [piece, 0] : [0, piece];
  // The corner's inner side is the one the other wall leaves on; this wall's right is (-d.z, d.x).
  const d = direction(wall);
  return d.x * other.z - d.z * other.x > 0 ? { piece, left: outer, right: inner } : { piece, left: inner, right: outer };
}

function segmentDistance(p: Point2, a: Point2, b: Point2): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
}

export function doorLayouts(house: House): DoorLayout[] {
  const elev = elevations(house);
  const walls = new Map(house.walls.map((w) => [w.id, w]));
  const out: DoorLayout[] = [];
  for (const o of house.openings) {
    const wall = walls.get(o.wallId);
    if (o.kind !== 'door' || !wall) continue;
    const { parts, leaf } = openingSolids(o, wall.thickness);
    if (!leaf) continue;
    const frame = wallFrame(wall, elev.get(wall.levelId) ?? 0);
    const center = frameToWorld(frame, o.offset + o.width / 2, o.height / 2);
    const collider = { size: { w: o.width, h: o.height, d: wall.thickness }, center, rotationY: frame.rotationY };
    out.push({ door: o, levelId: wall.levelId, frame, thickness: wall.thickness, center, parts, leaf, collider });
  }
  return out;
}

export function windowLayouts(house: House): WindowLayout[] {
  const elev = elevations(house);
  const walls = new Map(house.walls.map((w) => [w.id, w]));
  const out: WindowLayout[] = [];
  for (const o of house.openings) {
    const wall = walls.get(o.wallId);
    if (o.kind !== 'window' || !wall) continue;
    const frame = wallFrame(wall, elev.get(wall.levelId) ?? 0);
    const center = frameToWorld(frame, o.offset + o.width / 2, o.sill + o.height / 2);
    const collider = { size: { w: o.width, h: o.height, d: GLASS_COLLIDER_DEPTH }, center, rotationY: frame.rotationY };
    out.push({ window: o, levelId: wall.levelId, frame, thickness: wall.thickness, center, parts: openingSolids(o, wall.thickness).parts, collider });
  }
  return out;
}

export interface FloorLayout {
  roomId: string;
  levelId: string;
  elevation: number;
  polygon: Point2[];
  material?: string;
}

export function floorLayouts(house: House): FloorLayout[] {
  const elev = elevations(house);
  const out: FloorLayout[] = [];
  for (const room of house.rooms) {
    const polygon = roomPolygon(house, room);
    if (polygon) out.push({ roomId: room.id, levelId: room.levelId, elevation: elev.get(room.levelId) ?? 0, polygon, material: room.floorMaterial });
  }
  return out;
}

export interface CeilingLayout {
  roomId: string;
  levelId: string;
  /** Height of the ceiling: the top of the room's lowest wall. */
  y: number;
  polygon: Point2[];
  material?: string;
}

/** A ceiling over every room whose walls close, on the floor's outline. */
export function ceilingLayouts(house: House): CeilingLayout[] {
  const rooms = new Map(house.rooms.map((r) => [r.id, r]));
  return floorLayouts(house).map((f) => {
    const room = rooms.get(f.roomId)!;
    return { roomId: f.roomId, levelId: f.levelId, y: f.elevation + ceilingHeight(house, room), polygon: f.polygon, material: room.ceilingMaterial };
  });
}

/** Where an object's parts go: the origin and turn about Y of the frame its solids are given in. */
export interface Placement<T> {
  object: T;
  origin: Vec3;
  rotationY: number;
}

/** A placed object the player cannot walk through, as one box however many parts it is drawn with. */
export interface SolidPlacement<T> extends Placement<T> {
  collider: BoxCollider;
}

/** An object standing on `origin`, colliding as a `w` × `h` × `d` box centred `along` metres along its x. */
function standing<T>(object: T, origin: Vec3, rotationY: number, w: number, h: number, d: number, along = 0): SolidPlacement<T> {
  return { object, origin, rotationY, collider: { size: { w, h, d }, center: frameToWorld({ origin, rotationY }, along, h / 2), rotationY } };
}

/** Fixtures on their room's floor, each colliding as its footprint × height. */
export function fixtureLayouts(house: House): SolidPlacement<Fixture>[] {
  const elev = elevations(house);
  const rooms = new Map(house.rooms.map((r) => [r.id, r]));
  return house.fixtures.map((f) => {
    const room = rooms.get(f.roomId);
    const y = room ? (elev.get(room.levelId) ?? 0) : 0;
    return standing(f, { x: f.position.x, y, z: f.position.z }, f.rotation * DEG, f.size.width, f.size.height, f.size.depth);
  });
}

/** Columns on their level's floor, each colliding as size × height × size. */
export function columnLayouts(house: House): SolidPlacement<Column>[] {
  const elev = elevations(house);
  return house.columns.map((c) => standing(c, { x: c.position.x, y: elev.get(c.levelId) ?? 0, z: c.position.z }, 0, c.size, c.height, c.size));
}

/** Railings in a frame like a wall's, each colliding as length × height × `RAILING_COLLIDER_DEPTH` on its centre line. */
export function railingLayouts(house: House): SolidPlacement<Railing>[] {
  const elev = elevations(house);
  return house.railings.map((r) => {
    const frame = wallFrame(r, elev.get(r.levelId) ?? 0);
    return standing(r, frame.origin, frame.rotationY, frame.length, r.height, RAILING_COLLIDER_DEPTH, frame.length / 2);
  });
}

/** Chimneys at the eaves of the house's first roof; none without a roof. Nobody walks up there, so they have no collider. */
export function chimneyLayouts(house: House): Placement<Chimney>[] {
  const roof = house.roofs[0];
  const base = roof && roofFootprint(house, roof.levelId, roof.overhang)?.base;
  if (base === undefined) return [];
  return house.chimneys.map((c) => ({ object: c, origin: { x: c.position.x, y: base, z: c.position.z }, rotationY: 0 }));
}

/** Where the player's feet start: the middle of the lowest level's first room, else in front of the first door, else the origin. */
export function startPoint(house: House): Vec3 {
  const floors = floorLayouts(house).sort((a, b) => a.elevation - b.elevation);
  for (const f of floors) {
    const n = f.polygon.length;
    const c = { x: f.polygon.reduce((s, p) => s + p.x, 0) / n, z: f.polygon.reduce((s, p) => s + p.z, 0) / n };
    if (pointInPolygon(c, f.polygon)) return { x: c.x, y: f.elevation, z: c.z };
  }
  const door = doorLayouts(house)[0];
  if (door) return frameToWorld(door.frame, door.door.offset + door.door.width / 2, 0, door.thickness / 2 + 0.8);
  return { x: 0, y: 0, z: 0 };
}

// @housecrafter/domain exports neither helper from its entry point.
function pointKey(p: Point2): string {
  return `${Math.round(p.x * 1e4)},${Math.round(p.z * 1e4)}`;
}

function pointInPolygon(p: Point2, poly: Point2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
