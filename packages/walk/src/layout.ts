// Pure layout of the walk scene: what to build and where, with no Three.js and no physics, so it
// can be tested in Node. Lengths in metres; Y up; the plan is X/Z as in @housecrafter/domain.
import { roomPolygon, type Door, type House, type Level, type Point2, type Wall, type Window } from '@housecrafter/domain';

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

export interface DoorLayout {
  door: Door;
  levelId: string;
  frame: WallFrame;
  thickness: number;
  /** Centre of the closed leaf's box. */
  center: Vec3;
  /** Hinge point on the plan, and the leaf's opening rotation about Y relative to the wall. */
  hinge: Point2;
  /** Sign of the turn about Y that opens the leaf towards its swing side. */
  openSign: 1 | -1;
}

export interface WindowLayout {
  window: Window;
  levelId: string;
  frame: WallFrame;
  thickness: number;
  /** Centre of the glass pane. */
  center: Vec3;
}

export function wallFrame(wall: Wall, elevation: number): WallFrame {
  const dx = wall.end.x - wall.start.x;
  const dz = wall.end.z - wall.start.z;
  return {
    origin: { x: wall.start.x, y: elevation, z: wall.start.z },
    rotationY: Math.atan2(-dz, dx),
    length: Math.hypot(dx, dz),
  };
}

/** World position of the point `a` metres along the wall, `y` up and `z` towards its right side. */
export function frameToWorld(f: WallFrame, a: number, y: number, z = 0): Vec3 {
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

/** Every solid box of every wall, with gaps where doors are and a wall kept below each window's sill. */
export function wallPieces(house: House): WallPiece[] {
  const elev = elevations(house);
  const pieces: WallPiece[] = [];
  const walls = uniqueWalls(house);
  for (const wall of walls) {
    const frame = wallFrame(wall, elev.get(wall.levelId) ?? 0);
    const len = frame.length;
    const startExt = endReach(walls, wall, wall.start);
    const endExt = endReach(walls, wall, wall.end);
    const add = (part: WallPiece['part'], from: number, to: number, bottom: number, top: number) => {
      if (to - from < MIN_PIECE || top - bottom < MIN_PIECE) return;
      const c = frameToWorld(frame, (from + to) / 2, (bottom + top) / 2);
      pieces.push({ wallId: wall.id, levelId: wall.levelId, part, from, to, bottom, top, thickness: wall.thickness, center: c, rotationY: frame.rotationY });
    };
    const openings = house.openings.filter((o) => o.wallId === wall.id).sort((a, b) => a.offset - b.offset);
    let cursor = 0;
    for (const o of openings) {
      const start = Math.max(cursor, o.offset);
      const end = Math.min(len, o.offset + o.width);
      add('run', cursor === 0 ? -startExt : cursor, start, 0, wall.height);
      const bottom = o.kind === 'window' ? o.sill : 0;
      add('below', start, end, 0, bottom);
      add('above', start, end, Math.min(wall.height, bottom + o.height), wall.height);
      cursor = Math.max(cursor, end);
    }
    add('run', cursor === 0 ? -startExt : cursor, len + endExt, 0, wall.height);
  }
  return pieces;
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
 */
function endReach(walls: Wall[], wall: Wall, p: Point2): number {
  const key = pointKey(p);
  const away = (w: Wall): Dir | null => {
    const d = direction(w);
    if (pointKey(w.start) === key) return d;
    return pointKey(w.end) === key ? { x: -d.x, z: -d.z } : null;
  };
  const parallel = (a: Dir, b: Dir) => Math.abs(a.x * b.z - a.z * b.x) < 1e-6;
  const others = walls.filter((w) => w !== wall && w.levelId === wall.levelId);
  const across = others.find((w) => !away(w) && segmentDistance(p, w.start, w.end) < 1e-4);
  if (across) return -across.thickness / 2;
  const own = away(wall)!;
  const arms = others.flatMap((w) => {
    const a = away(w);
    return a ? [{ wall: w, a }] : [];
  });
  if (arms.length === 0) return wall.thickness / 2;
  if (arms.some((x) => parallel(x.a, own))) return 0;
  const through = arms.filter((x) => arms.some((y) => y !== x && parallel(x.a, y.a)));
  if (through.length) return -Math.max(...through.map((x) => x.wall.thickness)) / 2;
  // The filling wall shows its end, drawn with its left material, on the corner's outer side: prefer a wall whose left side is that one.
  const all = [{ wall, a: own }, ...arms].sort((x, y) => walls.indexOf(x.wall) - walls.indexOf(y.wall));
  const leftOutside = (x: (typeof all)[number]) => {
    if (all.length !== 2) return false;
    const b = all.find((y) => y !== x)!.a;
    const outer = x.a.x * b.z - x.a.z * b.x > 0 ? { x: x.a.z, z: -x.a.x } : { x: -x.a.z, z: x.a.x };
    const d = direction(x.wall);
    return d.z * outer.x - d.x * outer.z > 0;
  };
  const fill = all.find(leftOutside) ?? all[0]!;
  return fill.wall === wall ? Math.max(...arms.map((x) => x.wall.thickness)) / 2 : -fill.wall.thickness / 2;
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
    const frame = wallFrame(wall, elev.get(wall.levelId) ?? 0);
    const hingeAt = o.hinge === 'left' ? o.offset : o.offset + o.width;
    const h = frameToWorld(frame, hingeAt, 0);
    // The leaf turns away from the wall towards -z (left side) for `in`, +z for `out`; from a hinge at
    // the far edge the same side needs the opposite turn.
    const towardsLeft = o.swing === 'in';
    const nearHinge = o.hinge === 'left';
    out.push({
      door: o,
      levelId: wall.levelId,
      frame,
      thickness: wall.thickness,
      center: frameToWorld(frame, o.offset + o.width / 2, o.height / 2),
      hinge: { x: h.x, z: h.z },
      openSign: towardsLeft === nearHinge ? 1 : -1,
    });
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
    out.push({ window: o, levelId: wall.levelId, frame, thickness: wall.thickness, center: frameToWorld(frame, o.offset + o.width / 2, o.sill + o.height / 2) });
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

/** Footprint of the roof level's walls plus overhang, and the height the roof sits at. */
export function roofFootprint(house: House, levelId: string, overhang: number): { x0: number; x1: number; z0: number; z1: number; base: number } | null {
  const level = house.levels.find((l) => l.id === levelId);
  const own = house.walls.filter((w) => w.levelId === levelId);
  const walls = own.length ? own : house.walls;
  if (!level || walls.length === 0) return null;
  const pad = Math.max(...walls.map((w) => w.thickness)) / 2 + overhang;
  const xs = walls.flatMap((w) => [w.start.x, w.end.x]);
  const zs = walls.flatMap((w) => [w.start.z, w.end.z]);
  return {
    x0: Math.min(...xs) - pad,
    x1: Math.max(...xs) + pad,
    z0: Math.min(...zs) - pad,
    z1: Math.max(...zs) + pad,
    base: level.elevation + (own.length ? Math.max(...own.map((w) => w.height)) : level.height),
  };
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
