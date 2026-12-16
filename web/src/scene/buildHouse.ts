import * as THREE from "three";
import { roomPolygon, type House, type Opening, type Point2, type Wall } from "@housecrafter/domain";
import type { MaterialCatalogue } from "../house/materials";
import { metreUVs, surfaceMaterial } from "./surfaces";

const COLORS = {
  wall: "#efe9df",
  floor: "#c9b79c",
  roof: "#8a3b2e",
  frame: "#ffffff",
  leaf: "#9c6b3f",
  glass: "#9fd3f0",
  stair: "#b08d64",
  countertop: "#d8d4cc",
  sink: "#c7ccd1",
  washbasin: "#f5f5f5",
  shower: "#bfe3f2",
  bathtub: "#f8f8f8",
} as const;

const DEG = Math.PI / 180;
const STEP_RISE = 0.18;

/** Builds low-poly meshes for `house`; every mesh's `userData.objectId` is the domain id it draws. */
export function buildHouse(house: House, catalogue: MaterialCatalogue): THREE.Group {
  const group = new THREE.Group();
  const levels = new Map(house.levels.map((l) => [l.id, l]));
  const elevation = (levelId: string) => levels.get(levelId)?.elevation ?? 0;
  const mat = (id: string | undefined, fallback: string, extra: THREE.MeshStandardMaterialParameters = {}) =>
    surfaceMaterial(id ? catalogue.look(id) : undefined, fallback, extra);
  const box = (w: number, h: number, d: number, material: THREE.Material | THREE.Material[], id: string) => {
    const mesh = new THREE.Mesh(metreUVs(new THREE.BoxGeometry(w, h, d)), material);
    mesh.userData.objectId = id;
    return mesh;
  };

  const trims = wallTrims(house.walls);
  for (const wall of house.walls) {
    group.add(buildWall(wall, trims.get(wall.id)!, house.openings.filter((o) => o.wallId === wall.id), elevation(wall.levelId), mat, box));
  }

  for (const room of house.rooms) {
    const poly = roomPolygon(house, room);
    if (!poly) continue;
    const shape = new THREE.Shape(poly.map((p) => new THREE.Vector2(p.x, -p.z)));
    const floor = new THREE.Mesh(metreUVs(new THREE.ShapeGeometry(shape)), mat(room.floorMaterial, COLORS.floor, { side: THREE.DoubleSide }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = elevation(room.levelId) + 0.02;
    floor.userData.objectId = room.id;
    group.add(floor);
  }

  for (const roof of house.roofs) {
    const mesh = buildRoof(house, roof.levelId, roof.shape, roof.pitch, roof.overhang, mat(roof.material, COLORS.roof, { side: THREE.DoubleSide }));
    if (!mesh) continue;
    mesh.userData.objectId = roof.id;
    group.add(mesh);
  }

  for (const stair of house.stairs) {
    const rise = elevation(stair.toLevelId) - elevation(stair.fromLevelId);
    const steps = Math.max(1, Math.round(rise / STEP_RISE));
    const tread = stair.run / steps;
    const g = new THREE.Group();
    g.position.set(stair.position.x, elevation(stair.fromLevelId), stair.position.z);
    g.rotation.y = stair.rotation * DEG;
    for (let i = 0; i < steps; i++) {
      const h = (rise / steps) * (i + 1);
      const step = box(stair.width, h, tread, mat(stair.material, COLORS.stair), stair.id);
      step.position.set(0, h / 2, tread * (i + 0.5));
      g.add(step);
    }
    group.add(g);
  }

  const rooms = new Map(house.rooms.map((r) => [r.id, r]));
  for (const f of house.fixtures) {
    const room = rooms.get(f.roomId);
    const translucent = f.kind === "shower" ? { transparent: true, opacity: 0.5 } : {};
    const mesh = box(f.size.width, f.size.height, f.size.depth, mat(f.material, COLORS[f.kind], translucent), f.id);
    mesh.position.set(f.position.x, (room ? elevation(room.levelId) : 0) + f.size.height / 2, f.position.z);
    mesh.rotation.y = f.rotation * DEG;
    group.add(mesh);
  }

  return group;
}

type MatFn = (id: string | undefined, fallback: string, extra?: THREE.MeshStandardMaterialParameters) => THREE.Material;
type BoxFn = (w: number, h: number, d: number, m: THREE.Material | THREE.Material[], id: string) => THREE.Mesh;

/** A wall in its own frame (x along the wall, z towards its right side), split around its openings; its end pieces are cut to `trim`. */
function buildWall(wall: Wall, trim: WallTrim, openings: Opening[], y: number, mat: MatFn, box: BoxFn): THREE.Group {
  const dx = wall.end.x - wall.start.x;
  const dz = wall.end.z - wall.start.z;
  const length = Math.hypot(dx, dz);
  const g = new THREE.Group();
  g.position.set(wall.start.x, y, wall.start.z);
  g.rotation.y = Math.atan2(-dz, dx);

  const left = mat(wall.materials.left, COLORS.wall);
  const right = mat(wall.materials.right, COLORS.wall);
  // Face order as BoxGeometry's: +x, -x, +y, -y, +z (right side), -z (left side).
  const faces = [left, left, left, left, right, left];
  const piece = (a: number, b: number, y0: number, y1: number) => {
    const [l0, r0] = a === 0 ? trim.start : [a, a];
    const [l1, r1] = b === length ? [length - trim.end[0], length - trim.end[1]] : [b, b];
    if (Math.min(l1 - l0, r1 - r0) < 1e-3 || y1 - y0 < 1e-3) return;
    const m = new THREE.Mesh(metreUVs(prism(l0, l1, r0, r1, y0, y1, wall.thickness / 2)), faces);
    m.userData.objectId = wall.id;
    g.add(m);
  };

  let cursor = 0;
  for (const o of [...openings].sort((a, b) => a.offset - b.offset)) {
    const bottom = o.kind === "window" ? o.sill : 0;
    const top = bottom + o.height;
    piece(cursor, o.offset, 0, wall.height);
    piece(o.offset, o.offset + o.width, 0, bottom);
    piece(o.offset, o.offset + o.width, top, wall.height);
    cursor = o.offset + o.width;

    const depth = wall.thickness + 0.04;
    const bar = 0.06;
    const frame = mat(o.materials.frame, COLORS.frame);
    const cx = o.offset + o.width / 2;
    const bars: [number, number, number, number][] = [
      [o.offset + bar / 2, bottom + o.height / 2, bar, o.height],
      [o.offset + o.width - bar / 2, bottom + o.height / 2, bar, o.height],
      [cx, top - bar / 2, o.width, bar],
    ];
    if (o.kind === "window") bars.push([cx, bottom + bar / 2, o.width, bar]);
    for (const [x, by, w, h] of bars) {
      const b = box(w, h, depth, frame, o.id);
      b.position.set(x, by, 0);
      g.add(b);
    }
    const fill =
      o.kind === "door"
        ? box(o.width - 2 * bar, o.height - bar, 0.05, mat(o.materials.leaf, COLORS.leaf), o.id)
        : box(o.width - 2 * bar, o.height - 2 * bar, 0.02, mat(undefined, COLORS.glass, { transparent: true, opacity: 0.45 }), o.id);
    fill.position.set(cx, o.kind === "door" ? (o.height - bar) / 2 : bottom + o.height / 2, 0);
    g.add(fill);
  }
  piece(cursor, length, 0, wall.height);
  return g;
}

/** A wall piece whose left face (z = -half) runs from l0 to l1 and right face (z = +half) from r0 to r1, with BoxGeometry's face groups. */
function prism(l0: number, l1: number, r0: number, r1: number, y0: number, y1: number, half: number): THREE.BufferGeometry {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const [L0, L1, R0, R1] = [v(l0, 0, -half), v(l1, 0, -half), v(r0, 0, half), v(r1, 0, half)];
  const up = (p: THREE.Vector3) => p.clone().setY(y1);
  const low = (p: THREE.Vector3) => p.clone().setY(y0);
  const quads = [
    [L1, R1],
    [R0, L0],
    null,
    null,
    [R1, R0],
    [L0, L1],
  ].map((side, i) => {
    if (side) return [low(side[0]!), low(side[1]!), up(side[1]!), up(side[0]!)];
    const at = i === 2 ? up : low;
    return [at(L0), at(L1), at(R1), at(R0)];
  });
  const centre = v((l0 + l1 + r0 + r1) / 4, (y0 + y1) / 2, 0);
  const position: number[] = [];
  const geometry = new THREE.BufferGeometry();
  quads.forEach((q, i) => {
    const [a, b, c, d] = q as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    const outward = a.clone().add(c).multiplyScalar(0.5).sub(centre);
    const tris = normal.dot(outward) >= 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    geometry.addGroup(position.length / 3, 6, i);
    for (const p of tris) position.push(p.x, p.y, p.z);
  });
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** How far each wall's [left, right] faces start after its start and stop before its end; negative reaches past the end point. */
export interface WallTrim {
  start: [number, number];
  end: [number, number];
}

interface Arm {
  /** Unit direction away from the joint. */
  dir: Point2;
  thickness: number;
  /** Index of the wall in the house, for a stable choice of the wall that runs through. */
  order: number;
  /** Half of a wall the joint lies in the middle of: that wall runs through. */
  through: boolean;
}

const JOINT_EPS = 1e-3;
const cross = (a: Point2, b: Point2) => a.x * b.z - a.z * b.x;
const dot = (a: Point2, b: Point2) => a.x * b.x + a.z * b.z;
const rightOf = (d: Point2): Point2 => ({ x: -d.z, z: d.x });
const leftOf = (d: Point2): Point2 => ({ x: d.z, z: -d.x });

function segmentDistance(p: Point2, a: Point2, b: Point2): number {
  const d = { x: b.x - a.x, z: b.z - a.z };
  const t = Math.max(0, Math.min(1, dot({ x: p.x - a.x, z: p.z - a.z }, d) / dot(d, d)));
  return Math.hypot(p.x - a.x - t * d.x, p.z - a.z - t * d.z);
}

/**
 * Cuts wall ends so walls meeting at a point never share volume: their coplanar tops z-fought and an L
 * left a notch at the outer corner. Two walls are mitred; at a T or X the first straight pair runs
 * through and the others stop at its faces.
 */
export function wallTrims(walls: Wall[]): Map<string, WallTrim> {
  const out = new Map<string, WallTrim>();
  walls.forEach((wall, order) => {
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.z - wall.start.z);
    const unit = { x: (wall.end.x - wall.start.x) / length, z: (wall.end.z - wall.start.z) / length };
    const end = (p: Point2, dir: Point2): [number, number] => {
      const self: Arm = { dir, thickness: wall.thickness, order, through: false };
      const arms = jointArms(walls, wall, p);
      if (arms.length === 0 || runsThrough(self, arms)) return [0, 0];
      const cut = (m: Point2, side: 1 | -1) => {
        const next = neighbour(self, arms, m);
        const mx = side === 1 ? leftOf(next.dir) : rightOf(next.dir);
        const denom = cross(dir, next.dir);
        if (Math.abs(denom) < 1e-6) return 0;
        const r = { x: (mx.x * next.thickness - m.x * wall.thickness) / 2, z: (mx.z * next.thickness - m.z * wall.thickness) / 2 };
        const reach = 2 * Math.max(wall.thickness, next.thickness);
        return Math.max(-reach, Math.min(length / 2, cross(r, next.dir) / denom));
      };
      const onRight = cut(rightOf(dir), 1);
      const onLeft = cut(leftOf(dir), -1);
      // `rightOf(dir)` is the wall's right side at its start and its left side at its end.
      return dir === unit ? [onLeft, onRight] : [onRight, onLeft];
    };
    out.set(wall.id, { start: end(wall.start, unit), end: end(wall.end, { x: -unit.x, z: -unit.z }) });
  });
  return out;
}

/** The other walls of `wall`'s level leaving `p`; a wall `p` lies in the middle of counts as two arms. */
function jointArms(walls: Wall[], wall: Wall, p: Point2): Arm[] {
  const arms: Arm[] = [];
  walls.forEach((w, order) => {
    if (w === wall || w.levelId !== wall.levelId) return;
    const length = Math.hypot(w.end.x - w.start.x, w.end.z - w.start.z);
    if (length < JOINT_EPS) return;
    const dir = { x: (w.end.x - w.start.x) / length, z: (w.end.z - w.start.z) / length };
    const back = { x: -dir.x, z: -dir.z };
    const at = (q: Point2) => Math.hypot(q.x - p.x, q.z - p.z) < JOINT_EPS;
    if (at(w.start)) arms.push({ dir, thickness: w.thickness, order, through: false });
    else if (at(w.end)) arms.push({ dir: back, thickness: w.thickness, order, through: false });
    else if (segmentDistance(p, w.start, w.end) < JOINT_EPS) {
      arms.push({ dir, thickness: w.thickness, order, through: true }, { dir: back, thickness: w.thickness, order, through: true });
    }
  });
  return arms;
}

/** Whether `self` is half of the straight pair that runs through the joint untouched. */
function runsThrough(self: Arm, arms: Arm[]): boolean {
  if (arms.some((a) => a.through)) return false;
  const all = [self, ...arms];
  let best: [Arm, Arm] | null = null;
  for (const a of all) {
    for (const b of all) {
      if (a.order >= b.order || dot(a.dir, b.dir) > -1 + 1e-6) continue;
      if (!best || Math.min(a.order, b.order) < Math.min(best[0].order, best[1].order)) best = [a, b];
    }
  }
  return best !== null && (best[0] === self || best[1] === self);
}

/** The arm met first turning from `self` towards its side `m`. */
function neighbour(self: Arm, arms: Arm[], m: Point2): Arm {
  const turn = (a: Arm) => {
    const t = Math.atan2(dot(m, a.dir), dot(self.dir, a.dir));
    return t <= 1e-9 ? t + 2 * Math.PI : t;
  };
  return arms.reduce((best, a) => (turn(a) < turn(best) ? a : best));
}

/** A flat slab or a gable over the bounding box of the roof level's walls, ridge along the longer side. */
function buildRoof(house: House, levelId: string, shape: string, pitch: number, overhang: number, material: THREE.Material): THREE.Mesh | null {
  const level = house.levels.find((l) => l.id === levelId);
  const own = house.walls.filter((w) => w.levelId === levelId);
  const walls = own.length ? own : house.walls;
  if (!level || walls.length === 0) return null;
  const pad = Math.max(...walls.map((w) => w.thickness)) / 2 + overhang;
  const xs = walls.flatMap((w) => [w.start.x, w.end.x]);
  const zs = walls.flatMap((w) => [w.start.z, w.end.z]);
  const [x0, x1, z0, z1] = [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...zs) - pad, Math.max(...zs) + pad];
  const base = level.elevation + (own.length ? Math.max(...own.map((w) => w.height)) : level.height);

  if (shape === "flat") {
    const slab = new THREE.Mesh(metreUVs(new THREE.BoxGeometry(x1 - x0, 0.15, z1 - z0)), material);
    slab.position.set((x0 + x1) / 2, base + 0.075, (z0 + z1) / 2);
    return slab;
  }
  // a = along the ridge, b = across it.
  const alongX = x1 - x0 >= z1 - z0;
  const [a0, a1, b0, b1] = alongX ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
  const bc = (b0 + b1) / 2;
  const rise = ((b1 - b0) / 2) * Math.tan(pitch * DEG);
  const v = (a: number, y: number, b: number) => (alongX ? [a, y, b] : [b, y, a]);
  const top = base + rise;
  const tris = [
    [v(a0, base, b0), v(a1, base, b0), v(a1, top, bc)],
    [v(a0, base, b0), v(a1, top, bc), v(a0, top, bc)],
    [v(a0, base, b1), v(a1, top, bc), v(a1, base, b1)],
    [v(a0, base, b1), v(a0, top, bc), v(a1, top, bc)],
    [v(a0, base, b0), v(a0, top, bc), v(a0, base, b1)],
    [v(a1, base, b0), v(a1, base, b1), v(a1, top, bc)],
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(tris.flat(2), 3));
  geometry.computeVertexNormals();
  metreUVs(geometry);
  return new THREE.Mesh(geometry, material);
}

/** Frees every geometry and material under `root`. */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
  });
}

/** Tints every mesh drawing `id`. Materials are per mesh, so nothing else changes colour. */
export function highlight(root: THREE.Object3D, id: string | null): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const on = id !== null && o.userData.objectId === id;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m instanceof THREE.MeshStandardMaterial) m.emissive.setHex(on ? 0x2a5cff : 0x000000).multiplyScalar(on ? 0.45 : 1);
    }
  });
}
