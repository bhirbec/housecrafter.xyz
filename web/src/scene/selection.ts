import * as THREE from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import type { SurfaceSlot } from "@housecrafter/domain";

/** An object, and the one surface of it that is picked, if any. */
export interface Mark {
  id: string;
  slot?: SurfaceSlot;
}

export interface Dress {
  selected: Mark | null;
  hovered: string | null;
  /** No tint on the selection, so a material being tried shows in its own colours; the outline stays. */
  plain?: boolean;
  selectedColor: THREE.ColorRepresentation;
  hoverColor: THREE.ColorRepresentation;
}

const meshMaterials = (o: THREE.Mesh) => (Array.isArray(o.material) ? o.material : [o.material]);

/**
 * Lights the selected object a little in the accent, its picked surface more, and the object under the pointer a
 * little in white. Materials are per object (`buildHouse`), so nothing else changes colour.
 */
export function tint(root: THREE.Object3D, dress: Dress): void {
  const selected = new THREE.Color(dress.selectedColor);
  const hovered = new THREE.Color(dress.hoverColor);
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.objectId === undefined) return;
    const id = o.userData.objectId as string;
    const mark = dress.selected?.id === id ? dress.selected : null;
    let color = new THREE.Color(0);
    if (mark && !dress.plain) color = selected.clone().multiplyScalar(!mark.slot || o.userData.slot === mark.slot ? 0.24 : 0.08);
    else if (!mark && dress.hovered === id) color = hovered.clone().multiplyScalar(0.07);
    for (const m of meshMaterials(o)) if (m instanceof THREE.MeshStandardMaterial) m.emissive.copy(color);
  });
}

/**
 * Draws the edges of object `id` in `color`: solid where they can be seen, faint through whatever hides them, so a
 * pick from the list is found even behind a wall. `resolution` is the view's size in CSS pixels, shared and kept
 * current by the view. The lines are children of the meshes, freed with them by `disposeTree`.
 */
export function outline(root: THREE.Object3D, id: string, color: THREE.ColorRepresentation, resolution: THREE.Vector2): number {
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && o.userData.objectId === id) meshes.push(o);
  });
  for (const mesh of meshes) {
    const edges = new THREE.EdgesGeometry(mesh.geometry, 25);
    const positions = edges.getAttribute("position").array as Float32Array;
    edges.dispose();
    for (const seen of [true, false]) {
      const material = new LineMaterial({ color, linewidth: seen ? 2.25 : 1.25, transparent: true, opacity: seen ? 1 : 0.3, depthTest: seen, depthWrite: false });
      material.uniforms.resolution!.value = resolution;
      const line = new LineSegments2(new LineSegmentsGeometry().setPositions(positions), material);
      line.renderOrder = seen ? 3 : 4;
      line.raycast = () => {};
      mesh.add(line);
    }
  }
  return meshes.length;
}
