// The roof as every view draws it. A roof rests on the outer top edge of the walls under it (the
// plate line) and runs on past them by its overhang, so nothing shows between wall and roof; a gable
// end is closed by the wall carried up to the slopes. On a plan made of rectangles (an L, a T) each
// wing gets its own ridge and dies into the roof it meets. No Three.js here.
import { loopPolygon, pointInPolygon } from './geometry.ts';
import { levelsByElevation } from './house.ts';
import type { House, Id, Level, Point2, Roof, Wall } from './types.ts';

type P3 = [number, number, number];
export type Triangle = [P3, P3, P3];

/** Wall carried up to the roof: a gable end's triangle, or the strip above a wall lower than the plate line. In the finish of the wall face under it. */
export interface GableEnd {
  /** The wall under it (under a gable, the longest one) and its outdoor side; absent when no wall runs there. */
  wallId?: Id;
  side?: 'left' | 'right';
  triangles: Triangle[];
}

export interface RoofSolid {
  /** The weather side, drawn in the roof's material. */
  covering: Triangle[];
  /** Soffits, fascias and the roof's underside, drawn in a plain trim finish. */
  trim: Triangle[];
  gables: GableEnd[];
}

/** An axis-aligned rectangle of the plan. */
export interface PlanRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface RoofFootprint extends PlanRect {
  /** Height of the plate line: the top of the walls under the roof. */
  base: number;
}

const DEG = Math.PI / 180;
/** Thickness of a pitched roof, measured vertically. */
export const ROOF_THICKNESS = 0.12;
const FLAT_THICKNESS = 0.15;

/** Cells of the plan between consecutive `xs` and `zs`; `on[i][j]` says the house covers the cell. */
interface Grid {
  xs: number[];
  zs: number[];
  on: boolean[][];
}

function uniq(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.filter((v, i) => i === 0 || v - sorted[i - 1]! > 1e-6);
}

function gridOf(xs: number[], zs: number[], inside: (x: number, z: number) => boolean): Grid {
  const [ux, uz] = [uniq(xs), uniq(zs)];
  const on = ux.slice(0, -1).map((x, i) => uz.slice(0, -1).map((z, j) => inside((x + ux[i + 1]!) / 2, (z + uz[j + 1]!) / 2)));
  return { xs: ux, zs: uz, on };
}

const inRects = (rects: PlanRect[], grow = 0) => (x: number, z: number) =>
  rects.some((r) => x > r.x0 - grow && x < r.x1 + grow && z > r.z0 - grow && z < r.z1 + grow);

function edges(rects: PlanRect[], grow: number): [number[], number[]] {
  return [rects.flatMap((r) => [r.x0 - grow, r.x1 + grow]), rects.flatMap((r) => [r.z0 - grow, r.z1 + grow])];
}

/** The covered cells as rectangles that do not overlap: runs along x, stacked while the same run repeats. */
function tile(grid: Grid): PlanRect[] {
  const out: PlanRect[] = [];
  let open = new Map<string, PlanRect>();
  for (let j = 0; j < grid.zs.length - 1; j++) {
    const next = new Map<string, PlanRect>();
    for (let i = 0; i < grid.xs.length - 1; i++) {
      if (!grid.on[i]![j]) continue;
      let k = i;
      while (k < grid.xs.length - 1 && grid.on[k]![j]) k++;
      const key = `${i}:${k}`;
      const rect = open.get(key) ?? { x0: grid.xs[i]!, x1: grid.xs[k]!, z0: grid.zs[j]!, z1: grid.zs[j]! };
      if (!open.has(key)) out.push(rect);
      rect.z1 = grid.zs[j + 1]!;
      next.set(key, rect);
      i = k;
    }
    open = next;
  }
  return out;
}

interface LevelPlan {
  grid: Grid;
  /** Half the thickest wall: how far the walls' outer faces stand outside the plan's lines. */
  pad: number;
  /** Height of the top of the level's walls. */
  top: number;
}

/**
 * What a level covers on the plan: its rooms when they are all drawn square to the axes (a wall
 * outside every room, a garden wall, is then not roofed), else the box around its walls.
 */
function levelPlan(house: House, level: Level): LevelPlan | null {
  const walls = house.walls.filter((w) => w.levelId === level.id);
  if (walls.length === 0) return null;
  const pad = Math.max(...walls.map((w) => w.thickness)) / 2;
  const top = level.elevation + Math.max(...walls.map((w) => w.height));
  const byId = new Map(walls.map((w) => [w.id, w]));
  const polygons: Point2[][] = [];
  for (const room of house.rooms) {
    if (room.levelId !== level.id) continue;
    const loop = room.wallIds.map((id) => byId.get(id));
    const poly = loop.every((w) => w) ? loopPolygon(loop as Wall[]) : null;
    if (poly) polygons.push(poly);
  }
  const square = polygons.length > 0 && polygons.every((poly) => poly.every((p, i) => {
    const q = poly[(i + 1) % poly.length]!;
    return Math.abs(p.x - q.x) < 1e-6 || Math.abs(p.z - q.z) < 1e-6;
  }));
  if (square) {
    const inside = (x: number, z: number) => polygons.some((poly) => pointInPolygon({ x, z }, poly));
    return { grid: gridOf(polygons.flatMap((poly) => poly.map((p) => p.x)), polygons.flatMap((poly) => poly.map((p) => p.z)), inside), pad, top };
  }
  const xs = walls.flatMap((w) => [w.start.x, w.end.x]);
  const zs = walls.flatMap((w) => [w.start.z, w.end.z]);
  // Walls all on one line still carry a roof as wide as they are thick.
  const span = (v: number[]) => (Math.max(...v) - Math.min(...v) < 1e-3 ? [Math.min(...v) - 1e-3, Math.max(...v) + 1e-3] : [Math.min(...v), Math.max(...v)]);
  return { grid: gridOf(span(xs), span(zs), () => true), pad, top };
}

/** The level a roof's geometry is taken from, with the plan it covers; null when there is nothing to roof. */
function roofPlan(house: House, roof: Pick<Roof, 'levelId'>): LevelPlan | null {
  const level = house.levels.find((l) => l.id === roof.levelId);
  if (!level) return null;
  const own = levelPlan(house, level);
  if (own) return own;
  // A saved roof on a level that has lost its walls is drawn over the whole house, at its level's ceiling.
  if (house.walls.length === 0) return null;
  const xs = house.walls.flatMap((w) => [w.start.x, w.end.x]);
  const zs = house.walls.flatMap((w) => [w.start.z, w.end.z]);
  return {
    grid: gridOf([Math.min(...xs), Math.max(...xs)], [Math.min(...zs), Math.max(...zs)], () => true),
    pad: Math.max(...house.walls.map((w) => w.thickness)) / 2,
    top: level.elevation + level.height,
  };
}

/** The rectangles the roof's level covers on the plan, and the height of its plate line. */
export function roofArea(house: House, roof: Pick<Roof, 'levelId'>): { rects: PlanRect[]; base: number } | null {
  const plan = roofPlan(house, roof);
  return plan ? { rects: tile(plan.grid), base: plan.top } : null;
}

/** The box around everything a roof covers, overhang included. */
export function roofFootprint(house: House, levelId: string, overhang: number): RoofFootprint | null {
  const plan = roofPlan(house, { levelId });
  if (!plan) return null;
  const grow = plan.pad + overhang;
  const { xs, zs } = plan.grid;
  return { x0: xs[0]! - grow, x1: xs.at(-1)! + grow, z0: zs[0]! - grow, z1: zs.at(-1)! + grow, base: plan.top };
}

interface Cells {
  i0: number;
  i1: number;
  j0: number;
  j1: number;
}

/**
 * The covered cells as wings: rectangles taken widest first (by their shorter side), so the main body
 * of the house is one wing and what sticks out of it are the others.
 */
function wingsOf(grid: Grid): Cells[] {
  const nx = grid.xs.length - 1;
  const nz = grid.zs.length - 1;
  const free = grid.on.map((column) => [...column]);
  const out: Cells[] = [];
  for (;;) {
    let best: Cells | null = null;
    let bestSide = 0;
    let bestArea = 0;
    for (let i0 = 0; i0 < nx; i0++) {
      for (let j0 = 0; j0 < nz; j0++) {
        let reach = nx;
        for (let j1 = j0 + 1; j1 <= nz && reach > i0; j1++) {
          let i = i0;
          while (i < reach && free[i]![j1 - 1]) i++;
          reach = i;
          if (reach === i0) break;
          const w = grid.xs[reach]! - grid.xs[i0]!;
          const d = grid.zs[j1]! - grid.zs[j0]!;
          const side = Math.min(w, d);
          if (side > bestSide + 1e-9 || (side > bestSide - 1e-9 && w * d > bestArea + 1e-9)) {
            best = { i0, i1: reach, j0, j1 };
            bestSide = side;
            bestArea = w * d;
          }
        }
      }
    }
    if (!best) return out;
    for (let i = best.i0; i < best.i1; i++) for (let j = best.j0; j < best.j1; j++) free[i]![j] = false;
    out.push(best);
  }
}

interface Mesh {
  covering: Triangle[];
  trim: Triangle[];
}

const minus = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crossed = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dotted = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Adds triangle a-b-c wound to face `towards`; a sliver with no area is dropped. */
function face(out: Triangle[], a: P3, b: P3, c: P3, towards: P3): void {
  const n = crossed(minus(b, a), minus(c, a));
  if (dotted(n, n) < 1e-12) return;
  out.push(dotted(n, towards) >= 0 ? [a, b, c] : [a, c, b]);
}

/** A slab `thickness` tall standing on the convex outline `under` (its underside): top to `covering`, the rest to `trim`. */
function slab(mesh: Mesh, under: P3[], thickness: number): void {
  const top = under.map(([x, y, z]): P3 => [x, y + thickness, z]);
  const n = under.length;
  const centre: P3 = [0, 1, 2].map((k) => under.reduce((sum, p) => sum + p[k]!, 0) / n) as P3;
  for (let i = 1; i < n - 1; i++) {
    face(mesh.covering, top[0]!, top[i]!, top[i + 1]!, [0, 1, 0]);
    face(mesh.trim, under[0]!, under[i]!, under[i + 1]!, [0, -1, 0]);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const out: P3 = [(under[i]![0] + under[j]![0]) / 2 - centre[0], 0, (under[i]![2] + under[j]![2]) / 2 - centre[2]];
    face(mesh.trim, under[i]!, under[j]!, top[j]!, out);
    face(mesh.trim, under[i]!, top[j]!, top[i]!, out);
  }
}

/** Slabs over the rectangles `grown`, which may overlap: the slabs do not. */
function slabs(mesh: Mesh, grown: PlanRect[], y: number, thickness: number): void {
  if (grown.length === 0) return;
  const [xs, zs] = edges(grown, 0);
  for (const r of tile(gridOf(xs, zs, inRects(grown)))) {
    slab(mesh, [[r.x0, y, r.z0], [r.x1, y, r.z0], [r.x1, y, r.z1], [r.x0, y, r.z1]], thickness);
  }
}

const grow = (r: PlanRect, by: number): PlanRect => ({ x0: r.x0 - by, x1: r.x1 + by, z0: r.z0 - by, z1: r.z1 + by });

/** One wing of a pitched roof, in its own axes: `a` runs along the ridge, `b` across it. */
interface WingFrame {
  as: number[];
  bs: number[];
  ia0: number;
  ia1: number;
  jb0: number;
  jb1: number;
  /** Whether the house covers the cell at (ia, jb); false outside the grid. */
  on(ia: number, jb: number): boolean;
  point(a: number, y: number, b: number): P3;
  /** A plan point for (a, b). */
  plan(a: number, b: number): Point2;
}

function wingFrame(grid: Grid, wing: Cells, alongX: boolean): WingFrame {
  const cell = (i: number, j: number) => grid.on[i]?.[j] === true;
  return alongX
    ? { as: grid.xs, bs: grid.zs, ia0: wing.i0, ia1: wing.i1, jb0: wing.j0, jb1: wing.j1, on: cell, point: (a, y, b) => [a, y, b], plan: (a, b) => ({ x: a, z: b }) }
    : { as: grid.zs, bs: grid.xs, ia0: wing.j0, ia1: wing.j1, jb0: wing.i0, jb1: wing.i1, on: (ia, jb) => cell(jb, ia), point: (a, y, b) => [b, y, a], plan: (a, b) => ({ x: b, z: a }) };
}

/** Whether the ridge of `wing` runs along X: the first wing's along its longer side, a later one's out from the roof it joins. */
function ridgeAlongX(grid: Grid, wing: Cells, first: boolean): boolean {
  const lenX = grid.xs[wing.i1]! - grid.xs[wing.i0]!;
  const lenZ = grid.zs[wing.j1]! - grid.zs[wing.j0]!;
  if (!first) {
    const joined = (alongX: boolean) => {
      const f = wingFrame(grid, wing, alongX);
      const end = (ia: number) => {
        for (let jb = f.jb0; jb < f.jb1; jb++) if (!f.on(ia, jb)) return false;
        return true;
      };
      return end(f.ia0 - 1) || end(f.ia1);
    };
    // A shallow bump along a wall would get a gable taller than the roof behind it: it keeps its ridge along the wall.
    const x = joined(true) && lenX >= lenZ / 2 - 1e-9;
    const z = joined(false) && lenZ >= lenX / 2 - 1e-9;
    if (x !== z) return x;
  }
  return lenX >= lenZ - 1e-9;
}

interface PitchedOptions {
  base: number;
  pad: number;
  overhang: number;
  tan: number;
  hip: boolean;
  walls: Wall[];
}

/** The slopes, eaves and gable ends of one wing. */
function pitchedWing(mesh: Mesh, gables: GableEnd[], f: WingFrame, o: PitchedOptions): void {
  const { base, pad, overhang: ov, tan } = o;
  const [a0, a1] = [f.as[f.ia0]!, f.as[f.ia1]!];
  const [b0, b1] = [f.bs[f.jb0]! - pad, f.bs[f.jb1]! + pad];
  const bc = (b0 + b1) / 2;
  const half = (b1 - b0) / 2;
  const top = base + half * tan;
  const drop = base - ov * tan;

  // What each end of the ridge does: `sign` is -1 at the low end of `a`, +1 at the high one.
  const endOf = (sign: 1 | -1) => {
    const line = sign < 0 ? a0 : a1;
    const beyond = sign < 0 ? f.ia0 - 1 : f.ia1;
    let joined = true;
    for (let jb = f.jb0; jb < f.jb1; jb++) joined &&= f.on(beyond, jb);
    if (joined) {
      // The ridge runs into the roof it meets and comes down under it, over no more of the house than there is.
      let depth = 0;
      for (let ia = beyond; depth < 2 * half; ia += sign) {
        let covered = ia >= 0 && ia < f.as.length - 1;
        for (let jb = f.jb0; covered && jb < f.jb1; jb++) covered = f.on(ia, jb);
        if (!covered) break;
        depth += f.as[ia + 1]! - f.as[ia]!;
      }
      // Level until it meets the other roof's slope, which climbs from that roof's own plate line, then down at the same pitch.
      depth = Math.min(depth + pad, 2 * half - pad);
      return { kind: 'joined' as const, edge: line + sign * depth, ridge: line + sign * Math.max(0, depth - half), plate: line };
    }
    const plate = line + sign * pad;
    if (o.hip) return { kind: 'hip' as const, edge: plate, ridge: plate - sign * Math.min(half, (a1 - a0) / 2 + pad), plate };
    return { kind: 'gable' as const, edge: plate + sign * ov, ridge: plate + sign * ov, plate };
  };
  const lo = endOf(-1);
  const hi = endOf(1);

  // The two slopes, plate line to ridge, and a sloping end where the ridge stops short of the wing's end.
  for (const b of [b0, b1]) {
    slab(mesh, [f.point(lo.edge, base, b), f.point(hi.edge, base, b), f.point(hi.ridge, top, bc), f.point(lo.ridge, top, bc)], ROOF_THICKNESS);
  }
  for (const end of [lo, hi]) {
    if (end.kind !== 'gable') slab(mesh, [f.point(end.edge, base, b0), f.point(end.edge, base, b1), f.point(end.ridge, top, bc)], ROOF_THICKNESS);
  }

  // Eaves: the slope carried down past the plate line wherever the wall under it faces outdoors.
  if (ov > 1e-6) {
    /** Where an eave starts or stops at a corner: `[at the plate line, at the eave's edge]`. */
    const corner = (line: number, sign: 1 | -1, carriesOn: boolean, turnsOut: boolean, mitred: boolean): [number, number] => {
      if (carriesOn) return turnsOut ? [line - sign * pad, line - sign * pad] : [line, line];
      const plate = line + sign * pad;
      return mitred ? [plate, plate + sign * ov] : [plate + sign * ov, plate + sign * ov];
    };
    for (const side of [-1, 1] as const) {
      const across = side < 0 ? f.jb0 - 1 : f.jb1;
      const row = side < 0 ? f.jb0 : f.jb1 - 1;
      const b = side < 0 ? b0 : b1;
      for (let ia = f.ia0; ia < f.ia1; ia++) {
        if (f.on(ia, across)) continue;
        let ib = ia;
        while (ib < f.ia1 && !f.on(ib, across)) ib++;
        const from = ia > f.ia0 ? [f.as[ia]! + pad, f.as[ia]! + pad] : corner(a0, -1, f.on(f.ia0 - 1, row), f.on(f.ia0 - 1, across), o.hip);
        const to = ib < f.ia1 ? [f.as[ib]! - pad, f.as[ib]! - pad] : corner(a1, 1, f.on(f.ia1, row), f.on(f.ia1, across), o.hip);
        if (to[0]! - from[0]! > 1e-6) {
          slab(mesh, [f.point(from[0]!, base, b), f.point(to[0]!, base, b), f.point(to[1]!, drop, b + side * ov), f.point(from[1]!, drop, b + side * ov)], ROOF_THICKNESS);
        }
        ia = ib;
      }
    }
    // A hip roof has eaves along its ends too.
    for (const [end, sign] of [[lo, -1], [hi, 1]] as const) {
      if (end.kind !== 'hip') continue;
      const across = sign < 0 ? f.ia0 - 1 : f.ia1;
      const column = sign < 0 ? f.ia0 : f.ia1 - 1;
      for (let jb = f.jb0; jb < f.jb1; jb++) {
        if (f.on(across, jb)) continue;
        let jc = jb;
        while (jc < f.jb1 && !f.on(across, jc)) jc++;
        const from = jb > f.jb0 ? [f.bs[jb]! + pad, f.bs[jb]! + pad] : corner(f.bs[f.jb0]!, -1, f.on(column, f.jb0 - 1), f.on(across, f.jb0 - 1), true);
        const to = jc < f.jb1 ? [f.bs[jc]! - pad, f.bs[jc]! - pad] : corner(f.bs[f.jb1]!, 1, f.on(column, f.jb1), f.on(across, f.jb1), true);
        if (to[0]! - from[0]! > 1e-6) {
          slab(mesh, [f.point(end.plate, base, from[0]!), f.point(end.plate, base, to[0]!), f.point(end.plate + sign * ov, drop, to[1]!), f.point(end.plate + sign * ov, drop, from[1]!)], ROOF_THICKNESS);
        }
        jb = jc;
      }
    }
  }

  // Gable ends: the end wall carried up to the slopes.
  for (const [end, sign] of [[lo, -1], [hi, 1]] as const) {
    if (end.kind !== 'gable') continue;
    const line = end.plate - sign * pad;
    const [p, q] = [f.plan(line, f.bs[f.jb0]!), f.plan(line, f.bs[f.jb1]!)];
    let under: Wall | undefined;
    let longest = 0;
    for (const w of o.walls) {
      const d = { x: q.x - p.x, z: q.z - p.z };
      const len = Math.hypot(d.x, d.z);
      const off = (r: Point2) => Math.abs((r.x - p.x) * d.z - (r.z - p.z) * d.x) / len;
      if (off(w.start) > 1e-3 || off(w.end) > 1e-3) continue;
      const t = (r: Point2) => ((r.x - p.x) * d.x + (r.z - p.z) * d.z) / len;
      const shared = Math.min(len, Math.max(t(w.start), t(w.end))) - Math.max(0, Math.min(t(w.start), t(w.end)));
      if (shared > longest) [under, longest] = [w, shared];
    }
    const thickness = under?.thickness ?? 2 * pad;
    const triangles: Triangle[] = [];
    const outward = f.point(sign, 0, 0);
    for (const [a, towards] of [[line + (sign * thickness) / 2, outward], [line - (sign * thickness) / 2, minus([0, 0, 0], outward)]] as const) {
      face(triangles, f.point(a, base, b0), f.point(a, base, b1), f.point(a, top, bc), towards);
    }
    const gable: GableEnd = { triangles };
    if (under) {
      const out = f.plan(sign, 0);
      // A wall's right side, walking start to end with Y up, is (-d.z, d.x).
      const right = -(under.end.z - under.start.z) * out.x + (under.end.x - under.start.x) * out.z > 0;
      gable.wallId = under.id;
      gable.side = right ? 'right' : 'left';
    }
    gables.push(gable);
  }
}

/**
 * The roof as the views draw it: slabs over the plan when flat, else slopes, eaves and gable ends,
 * one ridge per wing of the plan. Lower storeys that stick out from under the storey above them are
 * closed with a flat roof at the top of their own walls.
 */
export function roofSolid(house: House, roof: Roof): RoofSolid | null {
  const plan = roofPlan(house, roof);
  if (!plan) return null;
  const mesh: Mesh = { covering: [], trim: [] };
  const gables: GableEnd[] = [];
  const { grid, pad, top: base } = plan;
  const rects = tile(grid);
  if (roof.shape === 'flat') slabs(mesh, rects.map((r) => grow(r, pad + roof.overhang)), base, FLAT_THICKNESS);
  else {
    const walls = house.walls.filter((w) => w.levelId === roof.levelId);
    const options: PitchedOptions = { base, pad, overhang: roof.overhang, tan: Math.tan(roof.pitch * DEG), hip: roof.shape === 'hip', walls };
    wingsOf(grid).forEach((wing, i) => pitchedWing(mesh, gables, wingFrame(grid, wing, ridgeAlongX(grid, wing, i === 0)), options));
  }

  // A wall on the edge of the plan that stops short of the plate line is carried up to it, in its outdoor face:
  // a garage added with 3 m walls beside 2.7 m ones lifted the whole roof 0.3 m off the rest of the house.
  const covered = inRects(rects);
  const floor = base - Math.max(...house.walls.filter((w) => w.levelId === roof.levelId).map((w) => w.height), 0);
  for (const wall of house.walls) {
    const top = floor + wall.height;
    const len = Math.hypot(wall.end.x - wall.start.x, wall.end.z - wall.start.z);
    if (wall.levelId !== roof.levelId || base - top < 1e-3 || len < 1e-6) continue;
    const u = { x: (wall.end.x - wall.start.x) / len, z: (wall.end.z - wall.start.z) / len };
    const mid = { x: (wall.start.x + wall.end.x) / 2, z: (wall.start.z + wall.end.z) / 2 };
    // Right of a wall walking start to end is (-u.z, u.x).
    const probe = wall.thickness / 2 + 0.05;
    const indoors = (sign: number) => covered(mid.x - u.z * probe * sign, mid.z + u.x * probe * sign);
    if (indoors(1) === indoors(-1)) continue;
    const half = wall.thickness / 2;
    const corner = (along: number, side: number, y: number): P3 => [wall.start.x + u.x * along - u.z * half * side, y, wall.start.z + u.z * along + u.x * half * side];
    const triangles: Triangle[] = [];
    for (const side of [1, -1]) {
      const towards: P3 = [-u.z * side, 0, u.x * side];
      face(triangles, corner(0, side, top), corner(len, side, top), corner(len, side, base), towards);
      face(triangles, corner(0, side, top), corner(len, side, base), corner(0, side, base), towards);
    }
    gables.push({ wallId: wall.id, side: indoors(1) ? 'left' : 'right', triangles });
  }

  // Storeys under the roof's: what the storey above leaves open to the sky.
  const levels = levelsByElevation(house);
  const plans = levels.map((l) => (l.id === roof.levelId ? plan : levelPlan(house, l)));
  const at = levels.findIndex((l) => l.id === roof.levelId);
  let above: { rects: PlanRect[]; pad: number } = { rects, pad };
  for (let i = at - 1; i >= 0; i--) {
    const lower = plans[i];
    if (!lower) continue;
    const own = tile(lower.grid);
    const [xs, zs] = edges([...own, ...above.rects], 0);
    const under = inRects(above.rects);
    const open = tile(gridOf(xs, zs, (x, z) => inRects(own)(x, z) && !under(x, z)));
    // Out to the overhang on its free sides; against the storey above it stops at that storey's wall face.
    const out = lower.pad + roof.overhang;
    const side = (x: number, z: number) => (under(x, z) ? -above.pad : out);
    slabs(
      mesh,
      open.map((r) => {
        const [mx, mz] = [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
        return { x0: r.x0 - side(r.x0 - 1e-3, mz), x1: r.x1 + side(r.x1 + 1e-3, mz), z0: r.z0 - side(mx, r.z0 - 1e-3), z1: r.z1 + side(mx, r.z1 + 1e-3) };
      }),
      lower.top,
      FLAT_THICKNESS,
    );
    above = { rects: own, pad: lower.pad };
  }
  return { ...mesh, gables };
}

/** How high the roof's highest ridge stands above the plate line. */
export function roofRise(house: House, roof: Roof): number {
  const plan = roofPlan(house, roof);
  if (!plan || roof.shape === 'flat') return FLAT_THICKNESS;
  let rise = 0;
  wingsOf(plan.grid).forEach((wing, i) => {
    const alongX = ridgeAlongX(plan.grid, wing, i === 0);
    const span = alongX ? plan.grid.zs[wing.j1]! - plan.grid.zs[wing.j0]! : plan.grid.xs[wing.i1]! - plan.grid.xs[wing.i0]!;
    rise = Math.max(rise, (span / 2 + plan.pad) * Math.tan(roof.pitch * DEG));
  });
  return rise + ROOF_THICKNESS;
}

/** A band of floor structure closing the space between the walls of one storey and the floor of the next. */
export interface StoreyBand {
  /** The upper level, whose floor the band carries. */
  levelId: Id;
  center: P3;
  size: P3;
}

/**
 * Walls are often lower than their level is high (2.7 m under a 3 m storey): without this the storey
 * above floats over an open slit. One band per rectangle of the upper storey's plan, out to its walls' faces.
 */
export function storeyBands(house: House): StoreyBand[] {
  const levels = levelsByElevation(house);
  const out: StoreyBand[] = [];
  for (let i = 1; i < levels.length; i++) {
    const upper = levelPlan(house, levels[i]!);
    const lower = levelPlan(house, levels[i - 1]!);
    const gap = upper && lower ? levels[i]!.elevation - lower.top : 0;
    if (!upper || !lower || gap < 1e-3) continue;
    const rects = tile(upper.grid);
    const [xs, zs] = edges(rects, upper.pad);
    for (const r of tile(gridOf(xs, zs, inRects(rects, upper.pad)))) {
      out.push({ levelId: levels[i]!.id, center: [(r.x0 + r.x1) / 2, lower.top + gap / 2, (r.z0 + r.z1) / 2], size: [r.x1 - r.x0, gap, r.z1 - r.z0] });
    }
  }
  return out;
}
