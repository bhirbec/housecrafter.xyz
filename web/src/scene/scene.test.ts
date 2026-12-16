import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MAX_DISTANCE, VIEW_DIRECTIONS, frameBox } from "./controls";
import { createGrid } from "./grid";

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
