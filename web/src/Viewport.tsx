import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as THREE from "three";
import type { ActionResult, House, Point2, SurfaceSlot } from "@housecrafter/domain";
import type { MaterialCatalogue } from "./house/materials";
import { moveOf, type Ghost, type Move } from "./house/moves";
import { buildHouse, disposeTree, highlight, type BuildOptions } from "./scene/buildHouse";
import { VIEW_DIRECTIONS, type ViewName, createControls, frameBox } from "./scene/controls";
import { createGrid } from "./scene/grid";
import { disposeTextures, onTextureLoad } from "./scene/surfaces";

const SKY = 0x87ceeb;
const GROUND = 0x6abf4b;
const SELECTED = 0x2a5cff;
const VALID = 0x1a9f4a;
const REFUSED = 0xd92d20;

/** An object, and one of its surfaces when the person pointed at one. */
export interface Selection {
  id: string;
  slot?: SurfaceSlot;
}

export interface ViewportHandle {
  /** The ground point at the middle of the view, where a new object lands in sight. */
  viewCentre(): Point2;
  /** Frames the whole house again when object `id` is not on screen. */
  reveal(id: string): void;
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
}

/** How to draw `house` for this selection: a room, a fixture or a stair sits under the roof, which then goes see-through. */
function drawing(house: House, open: boolean, selection: Selection | null): BuildOptions {
  const id = selection?.id;
  const indoors = id !== undefined && (house.rooms.some((o) => o.id === id) || house.fixtures.some((o) => o.id === id) || house.stairs.some((o) => o.id === id));
  return { plan: open, ghostRoof: indoors };
}

interface Stage {
  render(): void;
  setHouse(group: THREE.Group): void;
  house: THREE.Group | null;
  view(name: ViewName): void;
  showGrid(on: boolean): void;
  setPlan(on: boolean): void;
  setGhost(ghost: Ghost | null): void;
  centre(): Point2;
  onScreen(id: string): boolean;
}

interface Status {
  tone: "ok" | "bad";
  text: string;
}

/** The house in 3D over a metre grid on green ground: orbit, pan and zoom, click an object or one of its surfaces to select it, drag a selected object to move it. */
export const Viewport = forwardRef<ViewportHandle, Props>(function Viewport(props, ref) {
  const { house, catalogue, selection, plan, pick, plain } = props;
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
    reveal(id) {
      const s = stage.current;
      if (s && !s.onScreen(id)) s.view(live.current.plan ? "top" : "iso");
    },
  }));

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(SKY);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445533, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(8, 14, 6);
    scene.add(sun);
    // Walls facing away from the sun, the insides of rooms with the roof off, read as plaster instead of grey.
    const fill = new THREE.DirectionalLight(0xffffff, 0.7);
    fill.position.set(-8, 10, -6);
    scene.add(fill);

    const groundGeometry = new THREE.PlaneGeometry(4000, 4000);
    // Kept out of the depth buffer: 5 mm under the grid it lost the depth test across whole triangles (#1423).
    const groundMaterial = new THREE.MeshLambertMaterial({ color: GROUND, depthWrite: false });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    const grid = createGrid();
    scene.add(grid.mesh);

    const ghostMaterial = new THREE.MeshBasicMaterial({ color: REFUSED, transparent: true, opacity: 0.45, depthWrite: false });
    const ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), ghostMaterial);
    ghost.visible = false;
    ghost.renderOrder = 2;
    scene.add(ghost);

    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 5000);
    camera.position.set(13, 7, 15);
    const controls = createControls(camera, renderer.domElement);
    controls.target.set(3, 2, 1.5);
    controls.update();

    const s: Stage = {
      house: null,
      render: () => {
        grid.update(controls.target, camera.position.distanceTo(controls.target));
        renderer.render(scene, camera);
      },
      view(name) {
        const box = s.house ? new THREE.Box3().setFromObject(s.house) : new THREE.Box3();
        const { position, target } = frameBox(box, VIEW_DIRECTIONS[name], camera.fov, camera.aspect);
        camera.position.copy(position);
        controls.target.copy(target);
        controls.update();
        s.render();
      },
      showGrid(on) {
        grid.mesh.visible = on;
        s.render();
      },
      setPlan(on) {
        // A plan is read flat: a long lens stands the walls upright, and the left button pans instead of tilting the view.
        camera.fov = on ? 12 : 50;
        camera.updateProjectionMatrix();
        controls.enableRotate = !on;
        controls.mouseButtons.LEFT = on ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
        controls.touches.ONE = on ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
        s.view(on ? "top" : "iso");
      },
      setGhost(g) {
        ghost.visible = g !== null;
        if (g) {
          ghost.position.set(...g.center);
          ghost.scale.set(...g.size);
          ghost.rotation.y = g.rotationY;
        }
      },
      setHouse(group) {
        if (s.house) {
          scene.remove(s.house);
          disposeTree(s.house);
        }
        s.house = group;
        scene.add(group);
        s.render();
      },
      centre: () => ({ x: controls.target.x, z: controls.target.z }),
      onScreen(id) {
        const box = new THREE.Box3();
        s.house?.traverse((o) => {
          if (o instanceof THREE.Mesh && o.userData.objectId === id) box.expandByObject(o);
        });
        if (box.isEmpty()) return true;
        const p = box.getCenter(new THREE.Vector3()).project(camera);
        return Math.abs(p.x) < 0.9 && Math.abs(p.y) < 0.9 && p.z < 1;
      },
    };
    stage.current = s;
    onTextureLoad(s.render);
    // OrbitControls also updates on every pointermove; drawing on "change" rendered twice per frame while dragging.
    let dirty = false;
    controls.addEventListener("change", () => (dirty = true));
    // Damping keeps the view moving after the pointer lets go, so the controls need a frame loop.
    let frame = requestAnimationFrame(function tick() {
      controls.update();
      if (dirty) {
        dirty = false;
        s.render();
      }
      frame = requestAnimationFrame(tick);
    });

    const ray = new THREE.Raycaster();
    const aim = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
    };
    const hitUnder = (e: PointerEvent) => {
      aim(e);
      return s.house ? ray.intersectObject(s.house, true).find((h) => h.object.userData.objectId) : undefined;
    };
    /** Where the pointer's ray meets the plane a move slides on: a wall's face, or the floor at height `y`. */
    const onPlane = (e: PointerEvent, move: Move, y: number): Point2 | null => {
      aim(e);
      const plane = move.wall
        ? new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(-move.wall.dir.z, 0, move.wall.dir.x), new THREE.Vector3(move.wall.start.x, 0, move.wall.start.z))
        : new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
      const p = ray.ray.intersectPlane(plane, new THREE.Vector3());
      return p ? { x: p.x, z: p.z } : null;
    };

    // A click is a press and release that barely moved; on the selected object, more than that drags it.
    let down: { x: number; y: number } | null = null;
    let drag: { move: Move; start: Point2; y: number; active: boolean; last: { input: unknown; result: ActionResult } | null; pointer: number } | null = null;
    let clear = 0;
    const say = (next: Status | null, forMs = 0) => {
      window.clearTimeout(clear);
      setStatus(next);
      if (forMs) clear = window.setTimeout(() => setStatus(null), forMs);
    };

    const onDown = (e: PointerEvent) => {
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
    };

    const onMove = (e: PointerEvent) => {
      if (!drag || !down || e.pointerId !== drag.pointer) return;
      if (!drag.active && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 4) return;
      const at = onPlane(e, drag.move, drag.y);
      if (!at) return;
      drag.active = true;
      dragging.current = true;
      const delta = { x: at.x - drag.start.x, z: at.z - drag.start.z };
      const input = drag.move.input(delta);
      const { tryMove, catalogue, selection } = live.current;
      const plan = openRef.current;
      const result = tryMove(drag.move.action, input);
      drag.last = { input, result };
      if (result.ok) {
        s.setGhost(null);
        const group = buildHouse(result.state, catalogue, drawing(result.state, plan, selection));
        highlight(group, selection, VALID);
        s.setHouse(group);
        say({ tone: "ok", text: "Release to place it here" });
      } else {
        // The house keeps its last valid shape; the red box shows where the refused move would go.
        s.setGhost(drag.move.ghost(delta));
        s.render();
        say({ tone: "bad", text: result.error.message });
      }
    };

    const onUp = (e: PointerEvent) => {
      const press = down;
      down = null;
      if (drag) {
        const d = drag;
        drag = null;
        controls.enabled = true;
        if (d.active) {
          dragging.current = false;
          s.setGhost(null);
          const { commitMove, house, catalogue, selection } = live.current;
          const plan = openRef.current;
          const done = d.last?.result.ok ? commitMove(d.move.action, d.last.input) : d.last?.result;
          if (done?.ok) say(null);
          else say({ tone: "bad", text: `Not moved: ${done?.error.message ?? "nowhere to put it"}` }, 5000);
          // Back to the saved house: a refused move leaves the last preview on screen otherwise.
          const group = buildHouse(done?.ok ? done.state : house, catalogue, drawing(house, plan, selection));
          highlight(group, selection, SELECTED);
          s.setHouse(group);
          return;
        }
      }
      if (!press || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4 || !s.house) return;
      const { pick, house, onSelect } = live.current;
      aim(e);
      const hits = ray.intersectObject(s.house, true).filter((h) => h.object.userData.objectId);
      if (pick) {
        const ids = new Set((pick.type === "wall" ? house.walls : house.rooms).map((o) => o.id));
        const hit = hits.find((h) => ids.has(h.object.userData.objectId as string));
        if (hit) pick.onPick(hit.object.userData.objectId as string, { x: hit.point.x, z: hit.point.z });
        return;
      }
      const hit = hits[0];
      onSelect(hit ? { id: hit.object.userData.objectId as string, ...(hit.object.userData.slot ? { slot: hit.object.userData.slot as SurfaceSlot } : {}) } : null);
    };
    const onCancel = () => {
      if (!drag) return;
      const active = drag.active;
      drag = null;
      controls.enabled = true;
      dragging.current = false;
      s.setGhost(null);
      say(null);
      if (active) {
        const { house, catalogue, selection } = live.current;
        const group = buildHouse(house, catalogue, drawing(house, openRef.current, selection));
        highlight(group, selection, SELECTED);
        s.setHouse(group);
      }
    };
    const onDouble = (e: MouseEvent) => {
      const hit = hitUnder(e as PointerEvent);
      const slot = hit?.object.userData.slot as SurfaceSlot | undefined;
      if (hit && slot && !live.current.pick) live.current.onOpenMaterial?.({ id: hit.object.userData.objectId as string, slot });
    };
    renderer.domElement.addEventListener("dblclick", onDouble);
    // Capture: the drag has to claim the press before OrbitControls starts an orbit with it.
    renderer.domElement.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      if (w === 0 || h === 0) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      s.render();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(clear);
      observer.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      controls.dispose();
      grid.dispose();
      ghost.geometry.dispose();
      ghostMaterial.dispose();
      if (s.house) disposeTree(s.house);
      onTextureLoad(() => {});
      disposeTextures();
      stage.current = null;
      groundGeometry.dispose();
      groundMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  useEffect(() => {
    const s = stage.current;
    if (!s || dragging.current) return;
    const group = buildHouse(house, catalogue, drawing(house, open, selection));
    highlight(group, plain ? null : selection, SELECTED);
    s.setHouse(group);
  }, [house, catalogue, open, selection, plain]);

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
      <div className="view-tools" role="group" aria-label="View">
        <button onClick={() => stage.current?.view(plan ? "top" : "iso")} title="Frame the whole house">Fit</button>
        {!plan && <button onClick={() => stage.current?.view("top")}>Top</button>}
        {!plan && <button onClick={() => stage.current?.view("front")}>Front</button>}
        {!plan && (
          <button aria-pressed={roofOn} title="Show or lift off the roof and ceilings" onClick={() => setRoofOn((on) => !on)}>
            Roof
          </button>
        )}
        <button aria-pressed={gridOn} onClick={() => setGridOn((on) => !on)}>Grid</button>
      </div>
      {status && (
        <p className={`view-status ${status.tone}`} role="status">
          {status.text}
        </p>
      )}
    </div>
  );
});
