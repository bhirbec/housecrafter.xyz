import * as THREE from "three";
import {
  DESIGN_DOOR_ANGLE,
  ceilingHeight,
  chimneyParts,
  columnParts,
  fixtureParts,
  openingSolids,
  railingParts,
  roofFootprint,
  roofSolid,
  roomPolygon,
  storeyBands,
  type Finish,
  type House,
  type Opening,
  type Part,
  type Point2,
  type SurfaceSlot,
  type Triangle,
  type Wall,
} from "@housecrafter/domain";
import type { MaterialCatalogue } from "../house/materials";
import { metreUVs, surfaceMaterial } from "./surfaces";

const DEG = Math.PI / 180;
const STEP_RISE = 0.18;
// Shown only until a texture has loaded.
const LOADING = "#d9d4cb";

const FINISHES: Record<Exclude<Finish, "body" | "frame" | "leaf">, THREE.MeshStandardMaterialParameters> = {
  glass: { color: "#9fd3f0", transparent: true, opacity: 0.35, roughness: 0.05 },
  metal: { color: "#b8bcc2", metalness: 0.6, roughness: 0.35 },
  dark: { color: "#3a3a3c", roughness: 0.8 },
  white: { color: "#f3f1ec", roughness: 0.6 },
};

export interface BuildOptions {
  /** Plan view: no roof, chimney or ceiling, so the rooms show from above. */
  plan?: boolean;
  /** Draws the roof see-through, so what is selected under it shows. */
  ghostRoof?: boolean;
}

type MatFn = (slot: SurfaceSlot, id: string | undefined, kind?: string, extra?: THREE.MeshStandardMaterialParameters) => THREE.Material;

/** What a mesh draws: the domain object, and the surface slot its material comes from when it has one. */
function tag<T extends THREE.Object3D>(o: T, id: string, slot?: SurfaceSlot): T {
  o.userData.objectId = id;
  if (slot) o.userData.slot = slot;
  return o;
}

function partMesh(p: Part, material: THREE.Material): THREE.Mesh {
  let geometry: THREE.BufferGeometry;
  if (p.shape === "box") geometry = metreUVs(new THREE.BoxGeometry(...p.size));
  else {
    geometry = new THREE.CylinderGeometry(p.size[0] / 2, p.size[0] / 2, p.size[1], 20);
    // Its side UVs run 0–1 around and up: put them in metres like every other surface.
    const uv = geometry.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * p.size[0], uv.getY(i) * p.size[1]);
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...p.position);
  return mesh;
}

/** Builds low-poly meshes for `house`; every mesh's `userData.objectId` is the domain id it draws, `userData.slot` its surface. */
export function buildHouse(house: House, catalogue: MaterialCatalogue, options: BuildOptions = {}): THREE.Group {
  const group = new THREE.Group();
  const levels = new Map(house.levels.map((l) => [l.id, l]));
  const elevation = (levelId: string) => levels.get(levelId)?.elevation ?? 0;
  const mat: MatFn = (slot, id, kind, extra = {}) => surfaceMaterial(catalogue.look(id ?? catalogue.fallback(slot, kind)), LOADING, extra);
  const finish = (f: keyof typeof FINISHES) => new THREE.MeshStandardMaterial(FINISHES[f]);
  /** Meshes of `parts` in a frame at `origin` turned `rotationY`, `body` parts drawn with `body` and tagged with its slot. */
  const solid = (parts: Part[], origin: THREE.Vector3, rotationY: number, id: string, slot: SurfaceSlot, body: THREE.Material) => {
    const g = new THREE.Group();
    g.position.copy(origin);
    g.rotation.y = rotationY;
    for (const p of parts) {
      const own = p.finish === "body";
      g.add(tag(partMesh(p, own ? body : finish(p.finish as keyof typeof FINISHES)), id, own ? slot : undefined));
    }
    group.add(g);
  };

  const trims = wallTrims(house.walls);
  for (const wall of house.walls) {
    group.add(buildWall(wall, trims.get(wall.id)!, house.openings.filter((o) => o.wallId === wall.id), elevation(wall.levelId), mat, finish));
  }

  // Saved rooms can overlap: the smaller one's floor lies 1 cm above, so two floors never share a plane. From the plan view's 80 m the depth buffer resolves about 4 mm.
  const outlines = house.rooms.flatMap((room) => {
    const poly = roomPolygon(house, room);
    return poly ? [{ room, poly, area: Math.abs(THREE.ShapeUtils.area(poly.map((p) => new THREE.Vector2(p.x, p.z)))) }] : [];
  });
  outlines.sort((a, b) => b.area - a.area);
  for (const [layer, { room, poly }] of outlines.entries()) {
    const shape = new THREE.Shape(poly.map((p) => new THREE.Vector2(p.x, -p.z)));
    const floor = new THREE.Mesh(metreUVs(new THREE.ShapeGeometry(shape)), mat("roomFloor", room.floorMaterial, undefined, { side: THREE.DoubleSide }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = elevation(room.levelId) + 0.02 + layer * 0.01;
    group.add(tag(floor, room.id, "roomFloor"));
    if (options.plan) continue;
    // Drawn from below only, so looking down into a house without its roof still shows the rooms.
    const ceiling = new THREE.Mesh(metreUVs(new THREE.ShapeGeometry(shape)), mat("roomCeiling", room.ceilingMaterial, undefined, { side: THREE.BackSide }));
    ceiling.rotation.x = -Math.PI / 2;
    ceiling.position.y = elevation(room.levelId) + ceilingHeight(house, room) - 0.01;
    group.add(tag(ceiling, room.id, "roomCeiling"));
  }

  const roof = house.roofs[0];
  const meshOf = (triangles: Triangle[], material: THREE.Material) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(triangles.flat(2), 3));
    geometry.computeVertexNormals();
    return new THREE.Mesh(metreUVs(geometry), material);
  };
  for (const r of options.plan ? [] : house.roofs) {
    const s = roofSolid(house, r);
    if (!s) continue;
    const ghost = options.ghostRoof ? { transparent: true, opacity: 0.18, depthWrite: false } : {};
    group.add(tag(meshOf(s.covering, mat("roof", r.material, undefined, { side: THREE.DoubleSide, ...ghost })), r.id, "roof"));
    group.add(tag(meshOf(s.trim, new THREE.MeshStandardMaterial({ ...FINISHES.white, side: THREE.DoubleSide, ...ghost })), r.id));
    // A gable is the wall under it carried up: it takes that wall face's material and selects it.
    for (const g of s.gables) {
      const wall = house.walls.find((w) => w.id === g.wallId);
      const slot = g.side === "left" ? "wallLeft" : "wallRight";
      const material = mat(slot, wall?.materials[g.side ?? "right"], undefined, { side: THREE.DoubleSide });
      if (!wall) {
        group.add(tag(meshOf(g.triangles, material), r.id));
        continue;
      }
      // Drawn in the wall's own frame, as the wall is, so its brick courses carry on up the gable.
      const frame = new THREE.Group();
      frame.position.set(wall.start.x, elevation(wall.levelId), wall.start.z);
      frame.rotation.y = Math.atan2(-(wall.end.z - wall.start.z), wall.end.x - wall.start.x);
      frame.updateMatrix();
      const inverse = frame.matrix.clone().invert();
      const local = g.triangles.map((t) => t.map((p) => new THREE.Vector3(...p).applyMatrix4(inverse).toArray()) as Triangle);
      frame.add(tag(meshOf(local, material), wall.id, slot));
      group.add(frame);
    }
  }
  if (!options.plan) {
    for (const band of storeyBands(house)) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...band.size), finish("white"));
      mesh.position.set(...band.center);
      group.add(tag(mesh, band.levelId));
    }
  }
  const eaves = roof && !options.plan ? roofFootprint(house, roof.levelId, roof.overhang) : null;
  if (eaves) {
    for (const c of house.chimneys) {
      solid(chimneyParts(c), new THREE.Vector3(c.position.x, eaves.base, c.position.z), 0, c.id, "chimney", mat("chimney", c.material));
    }
  }

  for (const stair of house.stairs) {
    const rise = elevation(stair.toLevelId) - elevation(stair.fromLevelId);
    const steps = Math.max(1, Math.round(rise / STEP_RISE));
    const tread = stair.run / steps;
    const g = new THREE.Group();
    g.position.set(stair.position.x, elevation(stair.fromLevelId), stair.position.z);
    g.rotation.y = stair.rotation * DEG;
    const material = mat("stair", stair.material);
    for (let i = 0; i < steps; i++) {
      const h = (rise / steps) * (i + 1);
      const step = new THREE.Mesh(metreUVs(new THREE.BoxGeometry(stair.width, h, tread)), material);
      step.position.set(0, h / 2, tread * (i + 0.5));
      g.add(tag(step, stair.id, "stair"));
    }
    group.add(g);
  }

  const rooms = new Map(house.rooms.map((r) => [r.id, r]));
  for (const f of house.fixtures) {
    const room = rooms.get(f.roomId);
    const origin = new THREE.Vector3(f.position.x, room ? elevation(room.levelId) : 0, f.position.z);
    solid(fixtureParts(f), origin, f.rotation * DEG, f.id, "fixture", mat("fixture", f.material, f.kind));
  }
  for (const c of house.columns) {
    solid(columnParts(c), new THREE.Vector3(c.position.x, elevation(c.levelId), c.position.z), 0, c.id, "column", mat("column", c.material));
  }
  for (const r of house.railings) {
    const origin = new THREE.Vector3(r.start.x, elevation(r.levelId), r.start.z);
    solid(railingParts(r), origin, Math.atan2(-(r.end.z - r.start.z), r.end.x - r.start.x), r.id, "railing", mat("railing", r.material, r.kind));
  }

  return group;
}

/**
 * A wall in its own frame (x along the wall, z towards its right side), cut around its openings. Each
 * piece is two leaves, the left one in the left material and the right one in the right material, so
 * the reveals of an opening, the wall ends and its top show each side's own finish. End pieces are cut to `trim`.
 */
function buildWall(wall: Wall, trim: WallTrim, openings: Opening[], y: number, mat: MatFn, finish: (f: keyof typeof FINISHES) => THREE.Material): THREE.Group {
  const dx = wall.end.x - wall.start.x;
  const dz = wall.end.z - wall.start.z;
  const length = Math.hypot(dx, dz);
  const half = wall.thickness / 2;
  const g = new THREE.Group();
  g.position.set(wall.start.x, y, wall.start.z);
  g.rotation.y = Math.atan2(-dz, dx);

  const left = mat("wallLeft", wall.materials.left);
  const right = mat("wallRight", wall.materials.right);
  const piece = (a: number, b: number, y0: number, y1: number) => {
    const [l0, r0] = a === 0 ? trim.start : [a, a];
    const [l1, r1] = b === length ? [length - trim.end[0], length - trim.end[1]] : [b, b];
    if (Math.min(l1 - l0, r1 - r0) < 1e-3 || y1 - y0 < 1e-3) return;
    // The cut between the leaves follows the mitre: halfway between the two faces.
    const [m0, m1] = [(l0 + r0) / 2, (l1 + r1) / 2];
    g.add(tag(new THREE.Mesh(metreUVs(prism(l0, l1, m0, m1, y0, y1, -half, 0, "right")), left), wall.id, "wallLeft"));
    g.add(tag(new THREE.Mesh(metreUVs(prism(m0, m1, r0, r1, y0, y1, 0, half, "left")), right), wall.id, "wallRight"));
  };

  let cursor = 0;
  for (const o of [...openings].sort((a, b) => a.offset - b.offset)) {
    const bottom = o.kind === "window" ? o.sill : 0;
    piece(cursor, o.offset, 0, wall.height);
    piece(o.offset, o.offset + o.width, 0, bottom);
    piece(o.offset, o.offset + o.width, bottom + o.height, wall.height);
    cursor = o.offset + o.width;

    const solids = openingSolids(o, wall.thickness);
    const frame = mat("openingFrame", o.materials.frame);
    for (const p of solids.parts) {
      const framed = p.finish === "frame";
      g.add(tag(partMesh(p, framed ? frame : finish("glass")), o.id, framed ? "openingFrame" : undefined));
    }
    if (solids.leaf && o.kind === "door") {
      const { size, hinge, dir, openSign } = solids.leaf;
      // Drawn ajar: a closed leaf filling its frame reads as a panel painted on the wall.
      const pivot = new THREE.Group();
      pivot.position.set(hinge.x, 0, hinge.z);
      pivot.rotation.y = openSign * DESIGN_DOOR_ANGLE * DEG;
      const leaf = new THREE.Mesh(metreUVs(new THREE.BoxGeometry(...size)), mat("doorLeaf", o.materials.leaf));
      leaf.position.set((dir * size[0]) / 2, size[1] / 2, 0);
      pivot.add(tag(leaf, o.id, "doorLeaf"));
      g.add(pivot);
    }
  }
  piece(cursor, length, 0, wall.height);
  return g;
}

/**
 * A wall leaf between z = zl, where it runs from l0 to l1, and z = zr, where it runs from r0 to r1.
 * `omit` leaves out the face the other leaf of the wall covers.
 */
function prism(l0: number, l1: number, r0: number, r1: number, y0: number, y1: number, zl: number, zr: number, omit: "left" | "right"): THREE.BufferGeometry {
  const v = (x: number, z: number) => new THREE.Vector3(x, 0, z);
  const [L0, L1, R0, R1] = [v(l0, zl), v(l1, zl), v(r0, zr), v(r1, zr)];
  const up = (p: THREE.Vector3) => p.clone().setY(y1);
  const low = (p: THREE.Vector3) => p.clone().setY(y0);
  const side = (a: THREE.Vector3, b: THREE.Vector3) => [low(a), low(b), up(b), up(a)];
  const quads = [side(L1, R1), side(R0, L0), [up(L0), up(L1), up(R1), up(R0)], [low(L0), low(L1), low(R1), low(R0)]];
  if (omit !== "right") quads.push(side(R1, R0));
  if (omit !== "left") quads.push(side(L0, L1));
  const centre = new THREE.Vector3((l0 + l1 + r0 + r1) / 4, (y0 + y1) / 2, (zl + zr) / 2);
  const position: number[] = [];
  for (const [a, b, c, d] of quads as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3][]) {
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    const outward = a.clone().add(c).multiplyScalar(0.5).sub(centre);
    for (const p of normal.dot(outward) >= 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]) position.push(p.x, p.y, p.z);
  }
  const geometry = new THREE.BufferGeometry();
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

/** Frees every geometry and material under `root`. */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
  });
}


export interface Highlight {
  id: string;
  /** One surface of the object; without it the whole object lights up. */
  slot?: SurfaceSlot;
}

/** Tints the meshes drawing `target`, its picked surface strongest. Materials are per mesh, so nothing else changes colour. */
export function highlight(root: THREE.Object3D, target: Highlight | null, tone = 0x2a5cff): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const on = target !== null && o.userData.objectId === target.id;
    const strength = !on ? 0 : !target.slot || o.userData.slot === target.slot ? 0.45 : 0.1;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m instanceof THREE.MeshStandardMaterial) m.emissive.setHex(strength ? tone : 0x000000).multiplyScalar(strength || 1);
    }
  });
}
