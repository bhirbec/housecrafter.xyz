import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MAX_DISTANCE, VIEW_DIRECTIONS, frameBox } from "./controls";
import { createGrid } from "./grid";
import type { House } from "@housecrafter/domain";
import type { MaterialCatalogue } from "../house/materials";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { buildHouse, disposeTree, wallTrims } from "./buildHouse";
import { outline, tint } from "./selection";
import { twoRooms } from "../walk/testHouse";

describe("frameBox", () => {
  it("frames the box from the direction, above ground and within range", () => {
    const box = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(10, 6, 8));
    const { position, target } = frameBox(box, VIEW_DIRECTIONS.iso, 50, 1.5);
    expect(target.toArray()).toEqual([5, 3, 4]);
    expect(position.y).toBeGreaterThan(target.y);
    const distance = position.distanceTo(target);
    expect(distance).toBeGreaterThan(box.getBoundingSphere(new THREE.Sphere()).radius);
    expect(distance).toBeLessThanOrEqual(MAX_DISTANCE);
  });
});

describe("createGrid", () => {
  it("is a metre grid that follows the target and grows with distance", () => {
    const grid = createGrid();
    expect(grid.mesh.material).toMatchObject({ uniforms: { uStep: { value: 1 }, uMajorEvery: { value: 5 } } });
    grid.update(new THREE.Vector3(4, 2, -3), 100);
    expect([grid.mesh.position.x, grid.mesh.position.z]).toEqual([4, -3]);
    expect(grid.mesh.scale.x).toBe(600);
    grid.dispose();
  });
});

describe("wallTrims", () => {
  const house = twoRooms();
  const trims = wallTrims(house.walls);
  const wall = (id: string) => house.walls.find((w) => w.id === id)!;
  /** World corners of a wall's footprint at one end: [left, right]. */
  const corners = (id: string, at: "start" | "end") => {
    const w = wall(id);
    const len = Math.hypot(w.end.x - w.start.x, w.end.z - w.start.z);
    const u = { x: (w.end.x - w.start.x) / len, z: (w.end.z - w.start.z) / len };
    const [l, r] = trims.get(id)![at];
    const along = (a: number, side: number) => {
      const s = at === "start" ? a : len - a;
      return [+(w.start.x + u.x * s - u.z * side).toFixed(6), +(w.start.z + u.z * s + u.x * side).toFixed(6)];
    };
    return [along(l, -w.thickness / 2), along(r, w.thickness / 2)];
  };

  it("mitres an L corner: both walls share its outer and inner corner, with no overlap or notch", () => {
    expect(trims.get("wall_1")!.start).toEqual([-0.1, 0.1].map((v) => expect.closeTo(v)));
    const a = corners("wall_1", "start");
    const b = corners("wall_6", "end");
    expect(new Set(a.map(String))).toEqual(new Set(b.map(String)));
    expect(a).toContainEqual([-0.1, -0.1]);
    expect(a).toContainEqual([0.1, 0.1]);
  });

  it("runs a straight pair through a T and stops the stem at its face", () => {
    expect(trims.get("wall_1")!.end).toEqual([0, 0]);
    expect(trims.get("wall_2")!.start).toEqual([0, 0]);
    expect(trims.get("wall_7")!.start).toEqual([0.1, 0.1].map((v) => expect.closeTo(v)));
  });

  it("stops a wall that ends in the middle of another at that wall's face", () => {
    const stem = { ...wall("wall_7"), id: "stem", start: { x: 2, z: 0 }, end: { x: 2, z: 2 } };
    const t = wallTrims([...house.walls, stem]).get("stem")!;
    expect(t.start).toEqual([0.1, 0.1].map((v) => expect.closeTo(v)));
    expect(t.end).toEqual([0, 0]);
  });
});

describe("buildHouse", () => {
  // No look: flat materials, so nothing here loads an image.
  const catalogue = { materials: [], registry: new Map(), look: () => undefined, fallback: () => "none" } as unknown as MaterialCatalogue;
  const house: House = twoRooms({
    openings: [
      { id: "door_1", kind: "door", wallId: "wall_1", offset: 1, width: 0.9, height: 2.1, hinge: "left", swing: "in", materials: {} },
      { id: "window_1", kind: "window", wallId: "wall_2", offset: 1.4, width: 1.2, height: 1.2, sill: 0.9, materials: {} },
    ],
    roofs: [{ id: "roof_1", levelId: "level_1", shape: "hip", pitch: 30, overhang: 0.3 }],
  });
  const meshes = (root: THREE.Object3D, id: string, slot?: string) => {
    const out: THREE.Mesh[] = [];
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (o instanceof THREE.Mesh && o.userData.objectId === id && (!slot || o.userData.slot === slot)) out.push(o);
    });
    return out;
  };
  /** Boxes of a wall's leaves in the wall's own frame: x along it, z across it. */
  const localBoxes = (list: THREE.Mesh[]) => list.map((m) => new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute("position") as THREE.BufferAttribute));
  const scene = buildHouse(house, catalogue);

  it("cuts a door through both leaves of its wall, floor to head, and keeps the lintel", () => {
    for (const slot of ["wallLeft", "wallRight"]) {
      const boxes = localBoxes(meshes(scene, "wall_1", slot));
      // Nothing of the wall is left in the doorway.
      const inHole = boxes.filter((b) => b.max.x > 1 + 1e-6 && b.min.x < 1.9 - 1e-6 && b.min.y < 2.1 - 1e-6);
      expect(inHole, slot).toEqual([]);
      expect(boxes.some((b) => Math.abs(b.min.x - 1) < 1e-6 && Math.abs(b.max.x - 1.9) < 1e-6 && Math.abs(b.min.y - 2.1) < 1e-6), `${slot} lintel`).toBe(true);
      // Each leaf is half the wall: the left one from the left face to the middle, the right one from there on.
      expect(boxes.every((b) => (slot === "wallLeft" ? b.min.z >= -0.1 - 1e-6 && b.max.z <= 1e-6 : b.min.z >= -1e-6 && b.max.z <= 0.1 + 1e-6))).toBe(true);
    }
  });

  it("closes the hole with reveals: each leaf has a cut face on both jambs", () => {
    for (const slot of ["wallLeft", "wallRight"]) {
      const jambs = new Set<number>();
      for (const m of meshes(scene, "wall_1", slot)) {
        const pos = m.geometry.getAttribute("position");
        const nrm = m.geometry.getAttribute("normal");
        for (let i = 0; i < pos.count; i++) if (Math.abs(nrm.getX(i)) > 0.99 && pos.getY(i) < 2.1) jambs.add(+pos.getX(i).toFixed(3));
      }
      expect(jambs.has(1), slot).toBe(true);
      expect(jambs.has(1.9), slot).toBe(true);
    }
  });

  it("keeps wall below a window's sill and above its head, and nothing in between", () => {
    const boxes = localBoxes(meshes(scene, "wall_2", "wallLeft"));
    const over = boxes.filter((b) => b.max.x > 1.4 + 1e-6 && b.min.x < 2.6 - 1e-6);
    expect(over.map((b) => [+b.min.y.toFixed(2), +b.max.y.toFixed(2)]).sort()).toEqual([[0, 0.9], [2.1, 2.7]]);
  });

  it("draws the door ajar so the opening shows, and tags each surface with its slot", () => {
    const leaf = meshes(scene, "door_1", "doorLeaf")[0]!;
    const reach = new THREE.Box3().setFromObject(leaf);
    // wall_1 lies on z = 0: a leaf swung 75° reaches most of its 0.8 m width out of the wall.
    expect(Math.max(Math.abs(reach.min.z), Math.abs(reach.max.z))).toBeGreaterThan(0.7);
    expect(meshes(scene, "door_1", "openingFrame")).toHaveLength(3);
    expect(meshes(scene, "window_1", "openingFrame").length).toBeGreaterThanOrEqual(4);
    expect(meshes(scene, "room_1").map((m) => m.userData.slot).sort()).toEqual(["roomCeiling", "roomFloor"]);
    expect(meshes(scene, "roof_1", "roof")).toHaveLength(1);
  });

  it("leaves the roof and the ceilings out of the plan view", () => {
    const plan = buildHouse(house, catalogue, { plan: true });
    expect(meshes(plan, "roof_1")).toEqual([]);
    expect(meshes(plan, "room_1").map((m) => m.userData.slot)).toEqual(["roomFloor"]);
    expect(meshes(plan, "wall_1").length).toBe(meshes(scene, "wall_1").length);
  });
});

describe("selection", () => {
  const catalogue = { materials: [], registry: new Map(), look: () => undefined, fallback: () => "none" } as unknown as MaterialCatalogue;
  const meshesOf = (root: THREE.Object3D, id: string) => {
    const out: THREE.Mesh[] = [];
    root.traverse((o) => o instanceof THREE.Mesh && o.userData.objectId === id && out.push(o));
    return out;
  };
  const emissive = (m: THREE.Mesh) => (m.material as THREE.MeshStandardMaterial).emissive.getHex();

  it("outlines the selected object alone, and tints it, its picked surface most, without touching the others", () => {
    const scene = buildHouse(twoRooms(), catalogue);
    const resolution = new THREE.Vector2(800, 600);
    expect(outline(scene, "wall_1", 0xff7a1a, resolution)).toBe(meshesOf(scene, "wall_1").length);
    const lines: THREE.Object3D[] = [];
    scene.traverse((o) => o instanceof LineSegments2 && lines.push(o));
    // One line seen, one faint line through what hides it, per mesh of the wall.
    expect(lines).toHaveLength(2 * meshesOf(scene, "wall_1").length);
    expect(lines.every((l) => l.parent?.userData.objectId === "wall_1")).toBe(true);

    tint(scene, { selected: { id: "wall_1", slot: "wallLeft" }, hovered: "wall_2", selectedColor: 0xff7a1a, hoverColor: 0xffffff });
    const [left] = meshesOf(scene, "wall_1").filter((m) => m.userData.slot === "wallLeft");
    const [right] = meshesOf(scene, "wall_1").filter((m) => m.userData.slot === "wallRight");
    const other = meshesOf(scene, "wall_3")[0]!;
    expect(emissive(left!)).not.toBe(0);
    expect(new THREE.Color(emissive(left!)).r).toBeGreaterThan(new THREE.Color(emissive(right!)).r);
    expect(emissive(meshesOf(scene, "wall_2")[0]!)).not.toBe(0);
    expect(emissive(other)).toBe(0);

    tint(scene, { selected: { id: "wall_1" }, hovered: null, plain: true, selectedColor: 0xff7a1a, hoverColor: 0xffffff });
    expect(meshesOf(scene, "wall_1").every((m) => emissive(m) === 0)).toBe(true);
    disposeTree(scene);
  });
});
