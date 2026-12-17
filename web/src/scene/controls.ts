import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export const MIN_DISTANCE = 1;
export const MAX_DISTANCE = 400;
/** Just above the horizon, so the camera never goes under the ground. */
export const MAX_POLAR = Math.PI / 2 - 0.05;

export type ViewName = "iso" | "top" | "front";

/** Unit directions from the target to the camera, in three.js axes (Y up). */
export const VIEW_DIRECTIONS: Record<ViewName, THREE.Vector3> = {
  iso: new THREE.Vector3(0.7, 0.6, 1).normalize(),
  // A hair off vertical: straight down OrbitControls has no up and spins.
  top: new THREE.Vector3(0, 1, 0.001).normalize(),
  front: new THREE.Vector3(0, 0.15, 1).normalize(),
};

/** Left drag orbits, right or Shift + left drag pans, wheel or pinch zooms toward the cursor; two fingers pan and pinch on touch. */
export function createControls(camera: THREE.PerspectiveCamera, dom: HTMLElement): OrbitControls {
  const controls = new OrbitControls(camera, dom);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.zoomToCursor = true;
  controls.screenSpacePanning = true;
  controls.minDistance = MIN_DISTANCE;
  controls.maxDistance = MAX_DISTANCE;
  controls.maxPolarAngle = MAX_POLAR;
  controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN };
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  // Panning and zooming to the cursor move the target too; keep it on or above the ground.
  controls.addEventListener("change", () => {
    if (controls.target.y < 0) {
      camera.position.y -= controls.target.y;
      controls.target.y = 0;
    }
  });
  return controls;
}

/**
 * Camera position and target that frame `box` from `direction`, for a vertical field of view `fov` (degrees) and
 * `aspect`. `free` is the share of the view's width and height that floating panels leave uncovered.
 */
export function frameBox(box: THREE.Box3, direction: THREE.Vector3, fov: number, aspect: number, free = { width: 1, height: 1 }) {
  const sphere = box.isEmpty() ? new THREE.Sphere(new THREE.Vector3(), 5) : box.getBoundingSphere(new THREE.Sphere());
  const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * Math.min(free.height, aspect * free.width));
  const radius = Math.max(sphere.radius, 2);
  const distance = THREE.MathUtils.clamp((radius / Math.sin(half)) * 1.05, MIN_DISTANCE, MAX_DISTANCE);
  const target = sphere.center.clone();
  target.y = Math.max(0, target.y);
  return { target, position: direction.clone().normalize().multiplyScalar(distance).add(target) };
}
