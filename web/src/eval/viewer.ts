// Dev-only page (eval.html, not in the production build): draws a house JSON with the editor's own
// scene builder from fixed cameras, so the evaluation suite can photograph what the editor would show.
import * as THREE from "three";
import { deserialize, type House } from "@housecrafter/domain";
import { textureCatalogue } from "../house/materials";
import { buildHouse, disposeTree } from "../scene/buildHouse";
import { frameBox } from "../scene/controls";
import { onTextureLoad } from "../scene/surfaces";

const DIRECTIONS: Record<string, [number, number, number]> = {
  iso: [0.7, 0.6, 1],
  "iso-back": [-0.8, 0.5, -1],
  front: [0, 0.15, 1],
  back: [0, 0.15, -1],
  left: [-1, 0.15, 0],
  right: [1, 0.15, 0],
  low: [1, 0.06, 0.55],
  top: [0, 1, 0.001],
};

const el = document.getElementById("view")!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
el.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
// The editor's lights (Viewport.tsx), so a shot reads like the app.
scene.add(new THREE.HemisphereLight(0xffffff, 0x445533, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(8, 14, 6);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xffffff, 0.7);
fill.position.set(-8, 10, -6);
scene.add(fill);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshLambertMaterial({ color: 0x6abf4b, depthWrite: false }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 5000);

let group: THREE.Group | null = null;
const render = () => {
  const { clientWidth: w, clientHeight: h } = el;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
};
onTextureLoad(render);

const evalView = {
  /** Draws `json` (a saved house); `plan` leaves the roof and ceilings off. Returns an error message or null. */
  show(json: string, plan = false): string | null {
    const r = deserialize(json);
    if (!r.ok) return r.error.message;
    if (group) {
      scene.remove(group);
      disposeTree(group);
    }
    group = buildHouse(r.house as House, textureCatalogue, { plan });
    scene.add(group);
    return null;
  },
  /** Frames the house from a named direction, or from `position` looking at `target`. */
  look(view: string, position?: [number, number, number], target?: [number, number, number]): void {
    if (position && target) {
      camera.position.set(...position);
      camera.lookAt(new THREE.Vector3(...target));
    } else {
      const box = group ? new THREE.Box3().setFromObject(group) : new THREE.Box3();
      const framed = frameBox(box, new THREE.Vector3(...(DIRECTIONS[view] ?? DIRECTIONS.iso!)), camera.fov, el.clientWidth / el.clientHeight);
      camera.position.copy(framed.position);
      camera.lookAt(framed.target);
    }
    render();
  },
  /** Resolves once every texture asked for so far has loaded and been drawn. */
  settled(): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        render();
        requestAnimationFrame(() => resolve());
      };
      let quiet = 0;
      const poll = () => {
        // No public "pending" count on the loading manager: two quiet polls after the last load are enough here.
        quiet = loading ? 0 : quiet + 1;
        if (quiet >= 2) done();
        else setTimeout(poll, 150);
      };
      poll();
    });
  },
};

let loading = false;
THREE.DefaultLoadingManager.onStart = () => (loading = true);
THREE.DefaultLoadingManager.onLoad = () => (loading = false);
THREE.DefaultLoadingManager.onError = () => (loading = false);

declare global {
  interface Window {
    evalView: typeof evalView;
  }
}
window.evalView = evalView;
window.addEventListener("resize", render);
render();
