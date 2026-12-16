// The solids each object is built from, in the object's own frame. The design view, the walk and
// its colliders all build from these, so an object has one shape everywhere. No Three.js here.
import { wallLength } from './geometry.ts';
import type { Chimney, Column, Door, Fixture, House, Opening, Railing, Roof, Room } from './types.ts';

/** `body`, `frame` and `leaf` take the object's material for that surface; the others are fixed finishes. */
export type Finish = 'body' | 'frame' | 'leaf' | 'glass' | 'metal' | 'dark' | 'white';

export interface Part {
  shape: 'box' | 'cylinder';
  /** Box: extents along x, y, z. Cylinder, axis up: diameter, height, diameter. */
  size: [number, number, number];
  /** Centre, in the object's frame (y up). */
  position: [number, number, number];
  finish: Finish;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, finish: Finish = 'body'): Part => ({
  shape: 'box',
  size: [w, h, d],
  position: [x, y, z],
  finish,
});
const rod = (diameter: number, h: number, x: number, y: number, z: number, finish: Finish = 'metal'): Part => ({
  shape: 'cylinder',
  size: [diameter, h, diameter],
  position: [x, y, z],
  finish,
});

/**
 * A fixture in its frame: origin at the footprint's centre on the floor, x along its width, +z its
 * front (where a person stands), so its back goes against a wall.
 */
export function fixtureParts(f: Pick<Fixture, 'kind' | 'size'>): Part[] {
  // At the smallest sizes a detail can come out with no height left: it is dropped rather than drawn inside out.
  return fixtureSolids(f).filter((p) => p.size.every((v) => v > 1e-6));
}

function fixtureSolids(f: Pick<Fixture, 'kind' | 'size'>): Part[] {
  const { width: W, depth: D, height: H } = f.size;
  const plinth = box(W, 0.1, D - 0.06, 0, 0.05, -0.03, 'dark');
  const worktop = [plinth, box(W, H - 0.14, D - 0.02, 0, 0.1 + (H - 0.14) / 2, -0.01, 'white'), box(W, 0.04, D, 0, H - 0.02, 0)];
  switch (f.kind) {
    case 'countertop':
      return worktop;
    case 'sink':
      return [
        ...worktop,
        box(W * 0.62, 0.012, D * 0.56, 0, H + 0.006, 0.03, 'metal'),
        rod(0.03, 0.22, 0, H + 0.11, -D * 0.36),
        box(0.03, 0.03, 0.14, 0, H + 0.2, -D * 0.36 + 0.07, 'metal'),
      ];
    case 'cabinet':
      return [
        plinth,
        box(W, H - 0.1, D, 0, 0.1 + (H - 0.1) / 2, 0),
        box(0.012, H - 0.2, 0.006, 0, 0.1 + (H - 0.1) / 2, D / 2 + 0.003, 'dark'),
        box(0.02, Math.min(0.25, H * 0.3), 0.02, -0.05, H * 0.5, D / 2 + 0.012, 'metal'),
        box(0.02, Math.min(0.25, H * 0.3), 0.02, 0.05, H * 0.5, D / 2 + 0.012, 'metal'),
      ];
    case 'washbasin':
      return [
        box(0.2, H - 0.16, 0.2, 0, (H - 0.16) / 2, -D / 2 + 0.14),
        box(W, 0.16, D, 0, H - 0.08, 0),
        box(W - 0.14, 0.012, D - 0.16, 0, H + 0.006, 0.03, 'metal'),
        rod(0.03, 0.14, 0, H + 0.07, -D / 2 + 0.06),
      ];
    case 'shower':
      return [
        box(W, 0.08, D, 0, 0.04, 0),
        box(W, H - 0.08, 0.012, 0, 0.08 + (H - 0.08) / 2, D / 2 - 0.006, 'glass'),
        box(0.012, H - 0.08, D, W / 2 - 0.006, 0.08 + (H - 0.08) / 2, 0, 'glass'),
        rod(0.025, H - 0.3, -W / 2 + 0.08, 0.08 + (H - 0.3) / 2, -D / 2 + 0.05),
        rod(0.2, 0.02, -W / 2 + 0.2, H - 0.21, -D / 2 + 0.16),
      ];
    case 'bathtub': {
      const t = 0.07;
      const rim = H - 0.12;
      return [
        box(W, 0.12, D, 0, 0.06, 0),
        box(W, rim, t, 0, 0.12 + rim / 2, D / 2 - t / 2),
        box(W, rim, t, 0, 0.12 + rim / 2, -D / 2 + t / 2),
        box(t, rim, D - 2 * t, W / 2 - t / 2, 0.12 + rim / 2, 0),
        box(t, rim, D - 2 * t, -W / 2 + t / 2, 0.12 + rim / 2, 0),
        rod(0.03, 0.16, -W / 2 + 0.035, H + 0.08, 0),
      ];
    }
    case 'wc': {
      const tank = Math.min(0.2, D * 0.3);
      return [
        box(W * 0.95, H * 0.5, tank, 0, H * 0.75, -D / 2 + tank / 2),
        box(W * 0.85, H * 0.5, D - tank, 0, H * 0.25, tank / 2),
        box(W * 0.9, 0.03, D - tank - 0.02, 0, H * 0.5 + 0.015, tank / 2, 'white'),
        rod(0.05, 0.01, 0, H + 0.005, -D / 2 + tank / 2),
      ];
    }
  }
}

/** A column in its frame: origin at its centre on the level's floor. */
export function columnParts(c: Pick<Column, 'shape' | 'size' | 'height'>): Part[] {
  const cap = c.size + 0.06;
  const shaft = c.shape === 'round' ? rod(c.size, c.height - 0.16, 0, c.height / 2, 0, 'body') : box(c.size, c.height - 0.16, c.size, 0, c.height / 2, 0);
  return [box(cap, 0.08, cap, 0, 0.04, 0), shaft, box(cap, 0.08, cap, 0, c.height - 0.04, 0)];
}

/** A railing in its frame: origin at its start on the level's floor, x along it. */
export function railingParts(r: Pick<Railing, 'kind' | 'start' | 'end' | 'height'>): Part[] {
  const L = wallLength(r);
  const H = r.height;
  const posts = Math.max(2, Math.ceil(L / 1.5) + 1);
  const parts: Part[] = [];
  for (let i = 0; i < posts; i++) parts.push(box(0.07, H, 0.07, 0.035 + ((L - 0.07) * i) / (posts - 1), H / 2, 0));
  if (r.kind === 'fence') {
    const boards = Math.max(2, Math.round(H / 0.3));
    for (let i = 0; i < boards; i++) parts.push(box(L, 0.12, 0.025, L / 2, (H * (i + 0.6)) / boards, 0.03));
    return parts;
  }
  parts.push(box(L, 0.05, 0.08, L / 2, H - 0.025, 0), box(L, 0.04, 0.04, L / 2, 0.1, 0));
  // A long run keeps its mesh count bounded; a short one keeps a 12 cm gap, too narrow to pass a head through.
  const gap = Math.max(0.12, L / 80);
  const count = Math.floor(L / gap) - 1;
  for (let i = 1; i <= count; i++) parts.push(box(0.02, H - 0.17, 0.02, (L * i) / (count + 1), 0.12 + (H - 0.17) / 2, 0));
  return parts;
}

/** A chimney in its frame: origin at its centre, at the top of the walls under the roof. */
export function chimneyParts(c: Pick<Chimney, 'width' | 'depth' | 'height'>): Part[] {
  return [
    box(c.width, c.height, c.depth, 0, c.height / 2, 0),
    box(c.width + 0.1, 0.06, c.depth + 0.1, 0, c.height + 0.03, 0, 'dark'),
    rod(Math.min(c.width, c.depth) * 0.45, 0.25, 0, c.height + 0.185, 0, 'dark'),
  ];
}

export const FRAME_WIDTH = 0.05;
/** A frame is at most this deep, so a thicker wall shows its reveals either side of it. */
export const FRAME_DEPTH = 0.1;
/** How far the design view draws a door open, so the opening reads as a hole and not a panel. */
export const DESIGN_DOOR_ANGLE = 75;

export interface LeafSolid {
  size: [number, number, number];
  /** The hinge, in the wall's frame. */
  hinge: { x: number; z: number };
  /** The closed leaf runs from the hinge towards +x (1) or -x (-1). */
  dir: 1 | -1;
  /** Sign of the turn about Y (Three.js) that opens the leaf to its swing side. */
  openSign: 1 | -1;
}

export interface OpeningSolids {
  /** Frame bars, and the pane of a window, in the wall's frame: origin at its start on the floor, x along it, z to its right. */
  parts: Part[];
  leaf?: LeafSolid;
}

export function openingSolids(o: Opening, wallThickness: number): OpeningSolids {
  const F = FRAME_WIDTH;
  const depth = Math.min(wallThickness, FRAME_DEPTH);
  const bottom = o.kind === 'window' ? o.sill : 0;
  const cx = o.offset + o.width / 2;
  const parts: Part[] = [
    box(F, o.height, depth, o.offset + F / 2, bottom + o.height / 2, 0, 'frame'),
    box(F, o.height, depth, o.offset + o.width - F / 2, bottom + o.height / 2, 0, 'frame'),
    box(o.width - 2 * F, F, depth, cx, bottom + o.height - F / 2, 0, 'frame'),
  ];
  if (o.kind === 'window') {
    parts.push(box(o.width - 2 * F, F, depth, cx, bottom + F / 2, 0, 'frame'));
    if (o.width >= 1) parts.push(box(0.04, o.height - 2 * F, depth * 0.7, cx, bottom + o.height / 2, 0, 'frame'));
    parts.push(box(o.width - 2 * F, o.height - 2 * F, 0.012, cx, bottom + o.height / 2, 0, 'glass'));
    return { parts };
  }
  return { parts, leaf: doorLeaf(o) };
}

function doorLeaf(o: Door): LeafSolid {
  const near = o.hinge === 'left';
  return {
    size: [o.width - 2 * FRAME_WIDTH, o.height - FRAME_WIDTH, 0.04],
    hinge: { x: near ? o.offset + FRAME_WIDTH : o.offset + o.width - FRAME_WIDTH, z: 0 },
    dir: near ? 1 : -1,
    // `in` opens towards the wall's left side (-z); from the far hinge that is the opposite turn.
    openSign: (o.swing === 'in') === near ? 1 : -1,
  };
}

export interface RoofFootprint {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Height of the eaves: the top of the walls under the roof. */
  base: number;
}

/** The box a roof covers: the outer faces of the walls under it, plus the overhang. */
export function roofFootprint(house: House, levelId: string, overhang: number): RoofFootprint | null {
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

type P3 = [number, number, number];

export type RoofSolid =
  | { shape: 'flat'; center: P3; size: P3 }
  /** World-space triangles; drawn double-sided, so their winding carries no meaning. */
  | { shape: 'pitched'; triangles: [P3, P3, P3][] };

const DEG = Math.PI / 180;

/** The roof as the views draw it: a slab, or the slopes of a gable or hip over the footprint, ridge along its longer side. */
export function roofSolid(house: House, roof: Roof): RoofSolid | null {
  const fp = roofFootprint(house, roof.levelId, roof.overhang);
  if (!fp) return null;
  const { x0, x1, z0, z1, base } = fp;
  if (roof.shape === 'flat') return { shape: 'flat', center: [(x0 + x1) / 2, base + 0.075, (z0 + z1) / 2], size: [x1 - x0, 0.15, z1 - z0] };
  // a runs along the ridge, b across it.
  const alongX = x1 - x0 >= z1 - z0;
  const [a0, a1, b0, b1] = alongX ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
  const bc = (b0 + b1) / 2;
  const half = (b1 - b0) / 2;
  const top = base + half * Math.tan(roof.pitch * DEG);
  const v = (a: number, y: number, b: number): P3 => (alongX ? [a, y, b] : [b, y, a]);
  // A hip roof's ends slope at the same pitch, so its ridge stops half a span short of each end.
  const inset = roof.shape === 'hip' ? Math.min(half, (a1 - a0) / 2) : 0;
  const [r0, r1] = [a0 + inset, a1 - inset];
  return {
    shape: 'pitched',
    triangles: [
      [v(a0, base, b0), v(a1, base, b0), v(r1, top, bc)],
      [v(a0, base, b0), v(r1, top, bc), v(r0, top, bc)],
      [v(a0, base, b1), v(r1, top, bc), v(a1, base, b1)],
      [v(a0, base, b1), v(r0, top, bc), v(r1, top, bc)],
      [v(a0, base, b0), v(r0, top, bc), v(a0, base, b1)],
      [v(a1, base, b0), v(a1, base, b1), v(r1, top, bc)],
    ],
  };
}

/** How high the ridge stands above the eaves. */
export function roofRise(house: House, roof: Roof): number {
  const fp = roofFootprint(house, roof.levelId, roof.overhang);
  if (!fp || roof.shape === 'flat') return 0.15;
  return (Math.min(fp.x1 - fp.x0, fp.z1 - fp.z0) / 2) * Math.tan(roof.pitch * DEG);
}

/** Where a room's ceiling hangs above its floor: the top of its lowest wall. */
export function ceilingHeight(house: House, room: Room): number {
  const heights = room.wallIds.flatMap((id) => house.walls.find((w) => w.id === id)?.height ?? []);
  return heights.length ? Math.min(...heights) : (house.levels.find((l) => l.id === room.levelId)?.height ?? 2.7);
}
