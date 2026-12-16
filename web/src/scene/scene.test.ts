import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MAX_DISTANCE, VIEW_DIRECTIONS, frameBox } from "./controls";
import { createGrid } from "./grid";
import { wallTrims } from "./buildHouse";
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
