import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as THREE from "three";
import type { ActionResult, House, Point2, SurfaceSlot } from "@housecrafter/domain";
import { Icon } from "./editor/icons";
import type { MaterialCatalogue } from "./house/materials";
import { moveOf, type Ghost, type Move } from "./house/moves";
import { buildHouse, disposeTree, type BuildOptions } from "./scene/buildHouse";
import { MAX_DISTANCE, MAX_POLAR, MIN_DISTANCE, VIEW_DIRECTIONS, type ViewName, createControls, frameBox } from "./scene/controls";
import { createGrid } from "./scene/grid";
import { type Device, type Navigation, defaultDevice, nextDevice, wheelAction } from "./scene/navigation";
import { SCENE_PALETTES, type ScenePalette } from "./scene/palette";
import { outline, tint } from "./scene/selection";
import { disposeTextures, onTextureLoad } from "./scene/surfaces";
import type { Theme } from "./theme";

const GLIDE_SECONDS = 0.35;
/** Pixels the floating top bar covers: an object under it is not in sight. */
const TOP_BAR = 56;

/** An object, and one of its surfaces when the person pointed at one. */
export interface Selection {
  id: string;
  slot?: SurfaceSlot;
}

export interface ViewportHandle {
  /** The ground point at the middle of the view, where a new object lands in sight. */
  viewCentre(): Point2;
  /** Glides object `id` into sight when it is not on screen, keeping the view's direction. */
  reveal(id: string): void;
  /** Frames object `id`, or the whole house for null. */
  frame(id: string | null): void;
  view(name: ViewName): void;
}

/** While set, a click names a wall or a room for the launcher instead of selecting. */
export interface PickRequest {
  type: "wall" | "room";
  onPick(id: string, point: Point2): void;
}

interface Props {
  /** The house to draw: the saved one, or a preview of an edit not yet applied. */
  house: House;
  catalogue: MaterialCatalogue;
  selection: Selection | null;
  onSelect(selection: Selection | null): void;
  /** Plan view: straight down, roof and ceilings off. */
  plan: boolean;
  /** No selection tint, so a material being tried shows in its own colours. */
  plain?: boolean;
  pick?: PickRequest | null;
  /** A double click on a surface asks for its material. */
  onOpenMaterial?(selection: Selection): void;
  /** What moving an object would answer, without touching the house (`store.preview`). */
  tryMove(action: string, input: unknown): ActionResult;
  /** Applies the move for good (`store.apply`). */
  commitMove(action: string, input: unknown): ActionResult;
  theme: Theme;
  /** How the wheel is read (`scene/navigation.ts`); `device` is what `auto` has sensed. */
  navigation: Navigation;
  device: Device;
  onNavigation(next: Navigation): void;
  onDevice(device: Device): void;
  /** Pixels of the view a panel covers on the right, or a sheet at the bottom: the house is framed in what is left. */
  insets?: Insets;
}

export interface Insets {
  right: number;
  bottom: number;
}

/** How to draw `house` for this selection: a room, a fixture or a stair sits under the roof, which then goes see-through. */
function drawing(house: House, open: boolean, selection: Selection | null): BuildOptions {
  const id = selection?.id;
  const indoors = id !== undefined && (house.rooms.some((o) => o.id === id) || house.fixtures.some((o) => o.id === id) || house.stairs.some((o) => o.id === id));
  return { plan: open, ghostRoof: indoors };
}

interface Stage {
  show(house: House, tone?: "selected" | "valid"): void;
  redress(): void;
  view(name: ViewName, smooth?: boolean): void;
  frame(id: string | null): void;
  reveal(id: string): void;
  showGrid(on: boolean): void;
  setPlan(on: boolean): void;
  setPalette(palette: ScenePalette): void;
  setInsets(insets: Insets): void;
  centre(): Point2;
}

interface Status {
  tone: "ok" | "bad";
  text: string;
}

/**
 * The house in 3D over a metre grid: orbit, pan and zoom with a trackpad, a mouse or touch, click an object or one of
 * its surfaces to select it, drag a selected object to move it.
 */
export const Viewport = forwardRef<ViewportHandle, Props>(function Viewport(props, ref) {
  const { house, catalogue, selection, plan, pick, plain, theme, navigation, device, insets } = props;
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const live = useRef(props);
  live.current = props;
  const [gridOn, setGridOn] = useState(true);
  const [roofOn, setRoofOn] = useState(true);
  const [status, setStatus] = useState<Status | null>(null);
  // The plan, and the 3D view with its roof lifted off, both draw the house open from above.
  const open = plan || !roofOn;
  const openRef = useRef(open);
  openRef.current = open;
  // A drag draws its own previews; the saved house is redrawn when it ends.
  const dragging = useRef(false);

  useImperativeHandle(ref, () => ({
    viewCentre: () => stage.current?.centre() ?? { x: 0, z: 0 },
    reveal: (id) => stage.current?.reveal(id),
    frame: (id) => stage.current?.frame(id),
    view: (name) => stage.current?.view(name),
  }));

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    // A phone's 3x canvas is more than twice the pixels of 2x for edges no sharper to the eye.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(renderer.domElement);
    const canvas = renderer.domElement;
    let palette = SCENE_PALETTES[live.current.theme];

    const scene = new THREE.Scene();
    const backdrop = document.createElement("canvas");
    backdrop.width = 2;
    backdrop.height = 256;
    const backdropTexture = new THREE.CanvasTexture(backdrop);
    backdropTexture.colorSpace = THREE.SRGBColorSpace;
    scene.background = backdropTexture;
    const fog = new THREE.Fog(palette.horizon, 80, 400);
    scene.fog = fog;
    const hemisphere = new THREE.HemisphereLight(0xffffff, palette.bounce, 1.6);
    scene.add(hemisphere);
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(8, 14, 6);
    scene.add(sun);
    // Walls facing away from the sun, the insides of rooms with the roof off, read as plaster instead of grey.
    const fill = new THREE.DirectionalLight(0xffffff, 0.7);
    fill.position.set(-8, 10, -6);
    scene.add(fill);

    const groundGeometry = new THREE.PlaneGeometry(4000, 4000);
    // Kept out of the depth buffer: 5 mm under the grid it lost the depth test across whole triangles (#1423).
    const groundMaterial = new THREE.MeshLambertMaterial({ color: palette.ground, depthWrite: false });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    const grid = createGrid(palette.gridMinor, palette.gridMajor);
    scene.add(grid.mesh);

    const ghostMaterial = new THREE.MeshBasicMaterial({ color: palette.refused, transparent: true, opacity: 0.45, depthWrite: false });
    const ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), ghostMaterial);
    ghost.visible = false;
    ghost.renderOrder = 2;
    scene.add(ghost);

    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 5000);
    camera.position.set(13, 7, 15);
    const controls = createControls(camera, canvas);
    controls.target.set(3, 2, 1.5);
    controls.update();

    /** The view's size in CSS pixels, shared by every selection outline's material. */
    const resolution = new THREE.Vector2(1, 1);
    let insets: Insets = { right: 0, bottom: 0 };
    // MilliSketch's way: the projection's centre moves to the middle of what the panels leave free.
    const applyInsets = () => {
      const [w, h] = [resolution.x, resolution.y];
      if (insets.right || insets.bottom) camera.setViewOffset(w, h, insets.right / 2, insets.bottom / 2, w, h);
      else camera.clearViewOffset();
      dirty = true;
    };
    const free = () => ({ width: Math.max(0.2, 1 - insets.right / resolution.x), height: Math.max(0.2, 1 - insets.bottom / resolution.y) });
    let houseGroup: THREE.Group | null = null;
    let hovered: string | null = null;
    let dirty = true;
    /** Until the camera is moved by hand, the house is framed again whenever the room the panels leave changes. */
    let pristine = true;
    let framed = false;
    const render = () => {
      const distance = camera.position.distanceTo(controls.target);
      grid.update(controls.target, distance);
      // Far enough that the house never fogs; the ground fades into the horizon instead of ending on a line.
      fog.near = distance * 2 + 40;
      fog.far = distance * 8 + 200;
      renderer.render(scene, camera);
    };
    const paint = (p: ScenePalette) => {
      const g = backdrop.getContext("2d");
      if (g) {
        const gradient = g.createLinearGradient(0, 0, 0, backdrop.height);
        gradient.addColorStop(0, p.sky);
        gradient.addColorStop(1, p.horizon);
        g.fillStyle = gradient;
        g.fillRect(0, 0, backdrop.width, backdrop.height);
        backdropTexture.needsUpdate = true;
      }
      fog.color.set(p.horizon);
      hemisphere.groundColor.set(p.bounce);
      groundMaterial.color.set(p.ground);
      grid.setColors(p.gridMinor, p.gridMajor);
      ghostMaterial.color.set(p.refused);
      dirty = true;
    };
    paint(palette);

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let glide: { from: THREE.Vector3; to: THREE.Vector3; fromTarget: THREE.Vector3; toTarget: THREE.Vector3; t: number } | null = null;
    /** Puts the camera at `position` looking at `target`, at once or in a short glide that swings round the target. */
    const moveTo = (position: THREE.Vector3, target: THREE.Vector3, smooth: boolean) => {
      pristine = pristine && !smooth;
      if (!smooth || reducedMotion) {
        glide = null;
        camera.position.copy(position);
        controls.target.copy(target);
        controls.update();
        dirty = true;
        return;
      }
      glide = { from: camera.position.clone().sub(controls.target), to: position.clone().sub(target), fromTarget: controls.target.clone(), toTarget: target.clone(), t: 0 };
    };
    controls.addEventListener("start", () => {
      glide = null;
      pristine = false;
    });

    const boxOf = (id: string) => {
      const box = new THREE.Box3();
      houseGroup?.traverse((o) => {
        if (o instanceof THREE.Mesh && o.userData.objectId === id) box.expandByObject(o);
      });
      return box;
    };
    const direction = () => (live.current.plan ? VIEW_DIRECTIONS.top.clone() : camera.position.clone().sub(controls.target).normalize());

    const s: Stage = {
      show(next, tone = "selected") {
        const { catalogue, selection } = live.current;
        const group = buildHouse(next, catalogue, drawing(next, openRef.current, selection));
        if (selection) outline(group, selection.id, tone === "valid" ? palette.valid : palette.selected, resolution);
        if (houseGroup) {
          scene.remove(houseGroup);
          disposeTree(houseGroup);
        }
        houseGroup = group;
        scene.add(group);
        s.redress();
        if (!framed && !new THREE.Box3().setFromObject(group).isEmpty()) {
          framed = true;
          if (pristine) s.view(live.current.plan ? "top" : "iso", false);
        }
      },
      redress() {
        if (!houseGroup) return;
        const { selection, plain } = live.current;
        tint(houseGroup, { selected: selection, hovered, plain, selectedColor: palette.selected, hoverColor: palette.hover });
        dirty = true;
      },
      view(name, smooth = true) {
        const box = houseGroup ? new THREE.Box3().setFromObject(houseGroup) : new THREE.Box3();
        const { position, target } = frameBox(box, VIEW_DIRECTIONS[name], camera.fov, camera.aspect, free());
        moveTo(position, target, smooth);
      },
      frame(id) {
        const box = id ? boxOf(id) : new THREE.Box3();
        if (box.isEmpty()) return s.view(live.current.plan ? "top" : "iso");
        const { position, target } = frameBox(box, direction(), camera.fov, camera.aspect, free());
        moveTo(position, target, true);
      },
      reveal(id) {
        const box = boxOf(id);
        if (box.isEmpty()) return;
        const p = box.getCenter(new THREE.Vector3()).project(camera);
        const [x, y] = [((p.x + 1) / 2) * resolution.x, ((1 - p.y) / 2) * resolution.y];
        const margin = 0.08 * Math.min(resolution.x, resolution.y);
        if (p.z < 1 && x > margin && x < resolution.x - insets.right - margin && y > margin + TOP_BAR && y < resolution.y - insets.bottom - margin) return;
        // Keeps the direction and, unless the object needs more room, the distance: the house stays in context.
        const fit = frameBox(box, direction(), camera.fov, camera.aspect, free());
        const distance = Math.max(camera.position.distanceTo(controls.target), fit.position.distanceTo(fit.target));
        moveTo(direction().multiplyScalar(distance).add(fit.target), fit.target, true);
      },
      showGrid(on) {
        grid.mesh.visible = on;
        dirty = true;
      },
      setPlan(on) {
        // A plan is read flat: a long lens stands the walls upright, and the left button pans instead of tilting the view.
        camera.fov = on ? 12 : 50;
        camera.updateProjectionMatrix();
        controls.enableRotate = !on;
        controls.mouseButtons.LEFT = on ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
        controls.touches.ONE = on ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
        s.view(on ? "top" : "iso", false);
      },
      setPalette(next) {
        palette = next;
        paint(next);
      },
      setInsets(next) {
        insets = next;
        applyInsets();
        if (pristine) s.view(live.current.plan ? "top" : "iso", false);
      },
      centre: () => ({ x: controls.target.x, z: controls.target.z }),
    };
    stage.current = s;
    onTextureLoad(() => (dirty = true));
    // OrbitControls also updates on every pointermove; drawing on "change" rendered twice per frame while dragging.
    controls.addEventListener("change", () => (dirty = true));

    const ray = new THREE.Raycaster();
    const aimAt = (x: number, y: number) => {
      const rect = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1), camera);
    };
    const aim = (e: { clientX: number; clientY: number }) => aimAt(e.clientX, e.clientY);
    const hitsAt = (x: number, y: number) => {
      aimAt(x, y);
      return houseGroup ? ray.intersectObject(houseGroup, true).filter((h) => h.object.userData.objectId) : [];
    };
    const hitUnder = (e: { clientX: number; clientY: number }) => hitsAt(e.clientX, e.clientY)[0];
    /** Where the pointer's ray meets the plane a move slides on: a wall's face, or the floor at height `y`. */
    const onPlane = (e: PointerEvent, move: Move, y: number): Point2 | null => {
      aim(e);
      const plane = move.wall
        ? new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(-move.wall.dir.z, 0, move.wall.dir.x), new THREE.Vector3(move.wall.start.x, 0, move.wall.start.z))
        : new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
      const p = ray.ray.intersectPlane(plane, new THREE.Vector3());
      return p ? { x: p.x, z: p.z } : null;
    };

    // The wheel and Safari's pinch move the camera by hand (MilliSketch's mapping); OrbitControls keeps buttons and touch.
    const spherical = new THREE.Spherical();
    const offset = new THREE.Vector3();
    /** Turns the view as a drag of `dx`, `dy` pixels would. */
    const turn = (dx: number, dy: number) => {
      if (!controls.enableRotate) return slide(dx, dy);
      const height = canvas.clientHeight || 1;
      offset.copy(camera.position).sub(controls.target);
      spherical.setFromVector3(offset);
      spherical.theta -= (2 * Math.PI * dx) / height;
      spherical.phi = THREE.MathUtils.clamp(spherical.phi - (2 * Math.PI * dy) / height, 0.01, MAX_POLAR);
      camera.position.copy(controls.target).add(offset.setFromSpherical(spherical));
      camera.lookAt(controls.target);
      controls.update();
    };
    /** Slides the view as a drag of `dx`, `dy` pixels would, the scene following the pointer. */
    const slide = (dx: number, dy: number) => {
      const distance = camera.position.distanceTo(controls.target);
      const perPixel = (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / (canvas.clientHeight || 1);
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0).multiplyScalar(-dx * perPixel);
      const move = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1).multiplyScalar(dy * perPixel).add(right);
      camera.position.add(move);
      controls.target.add(move);
      controls.update();
    };
    /** Zooms by `scale` towards the point under (x, y), in the plane of the orbit's centre: that point stays put on screen. */
    const dolly = (scale: number, x: number, y: number) => {
      const distance = camera.position.distanceTo(controls.target) || 1;
      const k = THREE.MathUtils.clamp(distance * scale, MIN_DISTANCE, MAX_DISTANCE) / distance;
      const forward = new THREE.Vector3().subVectors(controls.target, camera.position).normalize();
      const about = new THREE.Vector3();
      aimAt(x, y);
      if (!ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(forward, controls.target), about)) about.copy(controls.target);
      camera.position.sub(about).multiplyScalar(k).add(about);
      controls.target.sub(about).multiplyScalar(k).add(about);
      controls.update();
    };

    let sensed = defaultDevice(navigator.platform || navigator.userAgent);
    live.current.onDevice(sensed);
    /** Whether the Control key is down: a wheel with Ctrl set and no key down is a pinch. */
    let controlHeld = false;
    let pointerAt: { x: number; y: number } | null = null;
    let touches = 0;
    let gesture: number | null = null;
    const onWheel = (e: WheelEvent) => {
      // Never the page's scroll, its zoom or a swipe back through history.
      e.preventDefault();
      e.stopPropagation();
      if (!controls.enabled || (gesture !== null && e.ctrlKey)) return;
      const heard = nextDevice(sensed, e, controlHeld);
      if (heard !== sensed) {
        sensed = heard;
        live.current.onDevice(heard);
      }
      const { navigation: chosen, plan } = live.current;
      const action = wheelAction(e, chosen === "auto" ? sensed : chosen, { plan, controlHeld });
      glide = null;
      pristine = false;
      if (action.kind === "zoom") dolly(action.factor, e.clientX, e.clientY);
      else if (action.kind === "pan") slide(action.dx, action.dy);
      else turn(action.dx, action.dy);
    };
    // Safari reports a trackpad pinch as gesture events, not a Ctrl wheel; a touch screen's pinch is OrbitControls'.
    type Gesture = Event & { scale: number };
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gesture = 1;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const scale = (e as Gesture).scale;
      if (gesture === null || touches > 0 || !scale) return;
      const at = pointerAt ?? { x: canvas.getBoundingClientRect().left + canvas.clientWidth / 2, y: canvas.getBoundingClientRect().top + canvas.clientHeight / 2 };
      glide = null;
      pristine = false;
      dolly(gesture / scale, at.x, at.y);
      gesture = scale;
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      gesture = null;
    };
    const onControl = (e: KeyboardEvent) => {
      if (e.key === "Control") controlHeld = e.type === "keydown";
    };
    const onBlur = () => (controlHeld = false);

    // A click is a press and release that barely moved; on the selected object, more than that drags it.
    let down: { x: number; y: number } | null = null;
    let drag: { move: Move; start: Point2; y: number; active: boolean; last: { input: unknown; result: ActionResult } | null; pointer: number } | null = null;
    let clear = 0;
    const say = (next: Status | null, forMs = 0) => {
      window.clearTimeout(clear);
      setStatus(next);
      if (forMs) clear = window.setTimeout(() => setStatus(null), forMs);
    };
    const setGhost = (g: Ghost | null) => {
      ghost.visible = g !== null;
      if (g) {
        ghost.position.set(...g.center);
        ghost.scale.set(...g.size);
        ghost.rotation.y = g.rotationY;
      }
      dirty = true;
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") touches += 1;
      down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
      const { selection, house, pick } = live.current;
      if (!down || !selection || pick) return;
      const hit = hitUnder(e);
      if (hit?.object.userData.objectId !== selection.id) return;
      const move = moveOf(house, selection.id);
      const start = move && onPlane(e, move, hit.point.y);
      if (!move || !start) return;
      drag = { move, start, y: hit.point.y, active: false, last: null, pointer: e.pointerId };
      // The press is a drag of the object, not an orbit.
      controls.enabled = false;
      glide = null;
    };

    const onMove = (e: PointerEvent) => {
      if (!drag || !down || e.pointerId !== drag.pointer) return;
      if (!drag.active && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 4) return;
      const at = onPlane(e, drag.move, drag.y);
      if (!at) return;
      drag.active = true;
      dragging.current = true;
      canvas.style.cursor = "grabbing";
      const delta = { x: at.x - drag.start.x, z: at.z - drag.start.z };
      const input = drag.move.input(delta);
      const result = live.current.tryMove(drag.move.action, input);
      drag.last = { input, result };
      if (result.ok) {
        setGhost(null);
        s.show(result.state, "valid");
        say({ tone: "ok", text: "Release to place it here" });
      } else {
        // The house keeps its last valid shape; the red box shows where the refused move would go.
        setGhost(drag.move.ghost(delta));
        say({ tone: "bad", text: result.error.message });
      }
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerType === "touch") touches = Math.max(0, touches - 1);
      const press = down;
      down = null;
      if (drag) {
        const d = drag;
        drag = null;
        controls.enabled = true;
        if (d.active) {
          dragging.current = false;
          setGhost(null);
          const { commitMove, house } = live.current;
          const done = d.last?.result.ok ? commitMove(d.move.action, d.last.input) : d.last?.result;
          if (done?.ok) say(null);
          else say({ tone: "bad", text: `Not moved: ${done?.error.message ?? "nowhere to put it"}` }, 5000);
          // Back to the saved house: a refused move leaves the last preview on screen otherwise.
          s.show(done?.ok ? done.state : house);
          return;
        }
      }
      if (e.target !== canvas || !press || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4 || !houseGroup) return;
      const { pick, house, onSelect } = live.current;
      const hits = hitsAt(e.clientX, e.clientY);
      if (pick) {
        const ids = new Set((pick.type === "wall" ? house.walls : house.rooms).map((o) => o.id));
        const hit = hits.find((h) => ids.has(h.object.userData.objectId as string));
        if (hit) pick.onPick(hit.object.userData.objectId as string, { x: hit.point.x, z: hit.point.z });
        return;
      }
      const hit = hits[0];
      onSelect(hit ? { id: hit.object.userData.objectId as string, ...(hit.object.userData.slot ? { slot: hit.object.userData.slot as SurfaceSlot } : {}) } : null);
    };
    const onCancel = (e: PointerEvent) => {
      if (e.pointerType === "touch") touches = Math.max(0, touches - 1);
      if (!drag) return;
      const active = drag.active;
      drag = null;
      controls.enabled = true;
      dragging.current = false;
      setGhost(null);
      say(null);
      if (active) s.show(live.current.house);
    };
    const onDouble = (e: MouseEvent) => {
      const hit = hitUnder(e);
      const slot = hit?.object.userData.slot as SurfaceSlot | undefined;
      if (hit && slot && !live.current.pick) live.current.onOpenMaterial?.({ id: hit.object.userData.objectId as string, slot });
    };
    // Hover is looked up once a frame however often the pointer moves.
    const onHover = (e: PointerEvent) => {
      if (e.pointerType !== "touch" && !e.buttons) pointerAt = { x: e.clientX, y: e.clientY };
    };
    const onLeave = () => {
      pointerAt = null;
      if (hovered === null) return;
      hovered = null;
      s.redress();
    };
    let looked: { x: number; y: number } | null = null;
    const lookUnderPointer = () => {
      if (!pointerAt || pointerAt === looked || drag || down) return;
      looked = pointerAt;
      const { pick, house, selection } = live.current;
      const candidates = pick ? new Set((pick.type === "wall" ? house.walls : house.rooms).map((o) => o.id)) : null;
      const hit = hitsAt(pointerAt.x, pointerAt.y).find((h) => !candidates || candidates.has(h.object.userData.objectId as string));
      const id = (hit?.object.userData.objectId as string | undefined) ?? null;
      canvas.style.cursor = pick ? "crosshair" : id === null ? "" : id === selection?.id && moveOf(house, id) ? "move" : "pointer";
      if (id === hovered) return;
      hovered = id;
      s.redress();
    };

    el.addEventListener("wheel", onWheel, { capture: true, passive: false });
    el.addEventListener("gesturestart", onGestureStart, { passive: false });
    el.addEventListener("gesturechange", onGestureChange, { passive: false });
    el.addEventListener("gestureend", onGestureEnd, { passive: false });
    window.addEventListener("keydown", onControl, true);
    window.addEventListener("keyup", onControl, true);
    window.addEventListener("blur", onBlur);
    canvas.addEventListener("dblclick", onDouble);
    // Capture: the drag has to claim the press before OrbitControls starts an orbit with it.
    canvas.addEventListener("pointerdown", onDown, true);
    canvas.addEventListener("pointermove", onHover);
    canvas.addEventListener("pointerleave", onLeave);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);

    // Damping keeps the view moving after the pointer lets go, so the controls need a frame loop.
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const delta = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (glide) {
        glide.t = Math.min(1, glide.t + delta / GLIDE_SECONDS);
        const k = glide.t * glide.t * (3 - 2 * glide.t);
        const [a, b] = [glide.from.clone().normalize(), glide.to.clone().normalize()];
        const turned = new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(a, b), k);
        controls.target.lerpVectors(glide.fromTarget, glide.toTarget, k);
        camera.position.copy(a.applyQuaternion(turned).multiplyScalar(THREE.MathUtils.lerp(glide.from.length(), glide.to.length(), k)).add(controls.target));
        if (glide.t >= 1) glide = null;
        dirty = true;
      }
      controls.update();
      lookUnderPointer();
      if (dirty) {
        dirty = false;
        render();
      }
      frame = requestAnimationFrame(tick);
    });

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      if (w === 0 || h === 0) return;
      renderer.setSize(w, h);
      resolution.set(w, h);
      camera.aspect = w / h;
      applyInsets();
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(clear);
      observer.disconnect();
      el.removeEventListener("wheel", onWheel, true);
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
      el.removeEventListener("gestureend", onGestureEnd);
      window.removeEventListener("keydown", onControl, true);
      window.removeEventListener("keyup", onControl, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      controls.dispose();
      grid.dispose();
      ghost.geometry.dispose();
      ghostMaterial.dispose();
      if (houseGroup) disposeTree(houseGroup);
      onTextureLoad(() => {});
      disposeTextures();
      backdropTexture.dispose();
      stage.current = null;
      groundGeometry.dispose();
      groundMaterial.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, []);

  useEffect(() => {
    stage.current?.setPalette(SCENE_PALETTES[theme]);
  }, [theme]);

  useEffect(() => {
    stage.current?.setInsets(insets ?? { right: 0, bottom: 0 });
  }, [insets?.right, insets?.bottom]);

  useEffect(() => {
    if (!dragging.current) stage.current?.show(house);
  }, [house, catalogue, open, selection, theme]);

  useEffect(() => {
    stage.current?.redress();
  }, [plain]);

  const first = useRef(true);
  useEffect(() => {
    // The first view is the default one; after that, switching mode reframes the house for it.
    if (first.current) first.current = false;
    else stage.current?.setPlan(plan);
  }, [plan]);

  useEffect(() => {
    stage.current?.showGrid(gridOn);
  }, [gridOn]);

  return (
    <div className="viewport-wrap">
      <div ref={host} className={pick ? "viewport picking" : "viewport"} data-testid="viewport" />
      <div className="view-tools floating" role="toolbar" aria-label="View">
        <button type="button" onClick={() => stage.current?.view(plan ? "top" : "iso")} title="Frame the whole house (Home)">
          <Icon name="fit" />
          <span>Fit</span>
        </button>
        {!plan && (
          <button type="button" onClick={() => stage.current?.view("top")} title="Look straight down">
            <Icon name="view-top" />
            <span>Top</span>
          </button>
        )}
        {!plan && (
          <button type="button" onClick={() => stage.current?.view("front")} title="Look at the front">
            <Icon name="view-front" />
            <span>Front</span>
          </button>
        )}
        <span className="view-tools-sep" aria-hidden="true" />
        {!plan && (
          <button type="button" aria-pressed={roofOn} title="Show or lift off the roof and ceilings" onClick={() => setRoofOn((on) => !on)}>
            <Icon name="add-roof" />
            <span>Roof</span>
          </button>
        )}
        <button type="button" aria-pressed={gridOn} title="Show or hide the metre grid" onClick={() => setGridOn((on) => !on)}>
          <Icon name="grid" />
          <span>Grid</span>
        </button>
        <span className="view-tools-sep" aria-hidden="true" />
        <label className="nav-select" title="How a trackpad's two fingers and a mouse's wheel move the view. Auto guesses from what the wheel sends; ? lists every gesture.">
          <Icon name={navigation === "auto" ? device : navigation} />
          <select value={navigation} onChange={(e) => props.onNavigation(e.target.value as Navigation)} aria-label="Navigate with">
            <option value="auto">Auto ({device})</option>
            <option value="trackpad">Trackpad</option>
            <option value="mouse">Mouse</option>
          </select>
        </label>
      </div>
      {status && (
        <p className={`view-status ${status.tone}`} role="status">
          {status.text}
        </p>
      )}
    </div>
  );
});
