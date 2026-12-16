import * as THREE from 'three';
import { FPS, PhysicEntity, StaticMesh, defaultLights, disposeGame } from 'marble3';
import { Player, type PlayerInput } from 'marble3/player';
import * as bullet from 'marble3/bullet';
import type { House } from '@housecrafter/domain';
import {
  doorLayouts,
  floorLayouts,
  frameToWorld,
  roofFootprint,
  startPoint,
  wallPieces,
  windowLayouts,
  type DoorLayout,
  type Vec3,
} from './layout.ts';
import { DEFAULT_MATERIALS, MaterialLibrary, metreBox, planarMetreUVs } from './materials.ts';

export interface WalkOptions {
  /** URL the textures package's `assets/` directory is served at, e.g. `/textures`. */
  textureBaseUrl: string;
  /** Metres per second. Default 3. */
  walkSpeed?: number;
  /** How far from a door's centre E still reaches it, in metres. Default 2. */
  reach?: number;
  /** Called after a door opens or closes. */
  onDoorToggle?: (doorId: string, open: boolean) => void;
  /** Where the player's feet start on the ground floor and the point they face. Default: `startPoint`, facing the first door. */
  spawn?: { position: { x: number; z: number }; lookAt?: { x: number; z: number } };
  /** Eye height above the feet, in metres. Default 1.6. */
  eyeHeight?: number;
}

export interface WalkDoor {
  id: string;
  readonly open: boolean;
  /** Opens or closes the door; closing is refused (returns false) while the player stands in the doorway. */
  setOpen(open: boolean): boolean;
}

export interface WalkHandle {
  fps: FPS;
  player: Player;
  doors: WalkDoor[];
  /** Toggles the door nearest the player within reach; returns its id, or null when none is. */
  toggleNearestDoor(): string | null;
  /** Puts the player's feet at `p` (y defaults to the ground floor). */
  teleport(p: { x: number; y?: number; z: number }): void;
  /** Walks the player along `dir` without pointer lock (for tests and tours); `null` hands control back to the keyboard. */
  steer(dir: { x: number; z: number } | null): void;
  /** The player's feet. */
  position(): Vec3;
  dispose(): void;
}

const PLAYER_RADIUS = 0.3;
const EYE_HEIGHT = 1.6;
// Capsule centre above the feet in marble3's Player: half its 1.0 cylinder plus the radius.
const FEET_TO_CENTRE = 0.5 + PLAYER_RADIUS;
const SKY = 0x87ceeb;
const GRASS = 0x5f9e45;
const STEP_RISE = 0.18;
const FRAME_BAR = 0.06;
const DEG = Math.PI / 180;

function quatY(rotationY: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotationY);
}

function boxShape(w: number, h: number, d: number): bullet.btBoxShape {
  const half = new bullet.btVector3(w / 2, h / 2, d / 2);
  const shape = new bullet.btBoxShape(half);
  bullet.destroy(half);
  return shape;
}

/** A static box collider, drawn with `geometry` and `material` when given. */
function staticBox(
  size: { w: number; h: number; d: number },
  position: Vec3,
  quaternion: THREE.Quaternion,
  look?: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] },
): PhysicEntity {
  const e = new PhysicEntity({ mass: 0, shape: boxShape(size.w, size.h, size.d), position, quaternion, ...(look ? { geometry: look.geometry } : {}) });
  if (look) {
    const mesh = e.three.children[0] as THREE.Mesh;
    mesh.material = look.material; // PhysicEntity takes one material; walls need one per side
  }
  return e;
}

function scriptedInput(dir: THREE.Vector3): PlayerInput {
  return { enabled: true, isLocked: () => true, lock() {}, update() {}, wantsJump: () => false, direction: () => dir.clone(), dispose() {} };
}

/**
 * Mounts a first-person walk through `house` in `container`: walls with their openings, floors,
 * stairs, fixtures and the roof, textured with the manifest's maps, and doors that E opens and
 * closes. Call `dispose()` when unmounting.
 */
export function mountWalk(container: HTMLElement, house: House, options: WalkOptions): WalkHandle {
  const fps = new FPS(); // before any texture load, so its loading screen counts them
  const lib = new MaterialLibrary(options.textureBaseUrl);
  const own: THREE.Object3D[] = [];
  const addVisual = (o: THREE.Object3D) => {
    fps.scene.add(o);
    own.push(o);
  };
  const elevation = new Map(house.levels.map((l) => [l.id, l.elevation]));

  fps.renderer.setClearColor(SKY);
  fps.scene.background = new THREE.Color(SKY);
  const start = options.spawn ? { x: options.spawn.position.x, y: 0, z: options.spawn.position.z } : startPoint(house);
  fps.scene.add(defaultLights({ shadowExtent: 30, shadowCenter: new THREE.Vector3(start.x, 0, start.z) }));
  // Under the roof the sun is shadowed and the default ambient alone left white plaster grey.
  fps.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7d68, 1.2));

  fps.add(staticBox({ w: 400, h: 0.2, d: 400 }, { x: start.x, y: -0.1, z: start.z }, new THREE.Quaternion(), {
    geometry: new THREE.BoxGeometry(400, 0.2, 400),
    material: lib.plain({ color: GRASS, roughness: 1 }),
  }));

  const wallsById = new Map(house.walls.map((w) => [w.id, w]));
  for (const p of wallPieces(house)) {
    const wall = wallsById.get(p.wallId)!;
    const left = lib.get(wall.materials.left, DEFAULT_MATERIALS.wall);
    const right = lib.get(wall.materials.right, DEFAULT_MATERIALS.wall);
    const length = p.to - p.from;
    fps.add(staticBox({ w: length, h: p.top - p.bottom, d: p.thickness }, p.center, quatY(p.rotationY), {
      geometry: metreBox(length, p.top - p.bottom, p.thickness, p.from, p.bottom),
      // BoxGeometry face order: +x, -x, +y, -y, +z (the wall's right side), -z (its left side).
      material: [left, left, left, left, right, left],
    }));
  }

  for (const win of windowLayouts(house)) {
    const o = win.window;
    const frame = lib.get(o.materials.frame, DEFAULT_MATERIALS.frame);
    addVisual(openingFrame(win.frame, o.offset, o.width, o.sill, o.height, win.thickness, frame, true));
    const glass = lib.plain({ color: 0x9fd3f0, transparent: true, opacity: 0.35, roughness: 0.05 });
    fps.add(staticBox({ w: o.width, h: o.height, d: 0.02 }, win.center, quatY(win.frame.rotationY), {
      geometry: new THREE.BoxGeometry(o.width - 2 * FRAME_BAR, o.height - 2 * FRAME_BAR, 0.02),
      material: glass,
    }));
  }

  const doors = doorLayouts(house).map((d) => buildDoor(d));

  function buildDoor(d: DoorLayout) {
    const o = d.door;
    addVisual(openingFrame(d.frame, o.offset, o.width, 0, o.height, d.thickness, lib.get(o.materials.frame, DEFAULT_MATERIALS.frame), false));
    const collider = staticBox({ w: o.width, h: o.height, d: d.thickness }, d.center, quatY(d.frame.rotationY));
    fps.add(collider);
    const leafWidth = o.width - 2 * FRAME_BAR;
    const pivot = new THREE.Group();
    const hingeInset = o.hinge === 'left' ? FRAME_BAR : -FRAME_BAR;
    const h = frameToWorld(d.frame, (o.hinge === 'left' ? o.offset : o.offset + o.width) + hingeInset, 0);
    pivot.position.set(h.x, h.y, h.z);
    const leaf = new THREE.Mesh(metreBox(leafWidth, o.height - FRAME_BAR, 0.04), lib.get(o.materials.leaf, DEFAULT_MATERIALS.leaf));
    leaf.castShadow = leaf.receiveShadow = true;
    leaf.position.set(((o.hinge === 'left' ? 1 : -1) * leafWidth) / 2, (o.height - FRAME_BAR) / 2, 0);
    pivot.add(leaf);
    addVisual(pivot);
    let open = false;
    const place = () => (pivot.rotation.y = d.frame.rotationY + (open ? (d.openSign * Math.PI) / 2 : 0));
    place();
    const door: WalkDoor & { layout: DoorLayout; restore(): void } = {
      id: o.id,
      layout: d,
      get open() {
        return open;
      },
      setOpen(next: boolean) {
        if (next === open) return true;
        if (!next && inDoorway(d)) return false;
        open = next;
        if (open) collider.unregisterPhysics(fps.world);
        else collider.registerPhysics(fps.world);
        place();
        options.onDoorToggle?.(o.id, open);
        return true;
      },
      // FPS.dispose() takes every body out of the world, so put the open doors' bodies back first.
      restore() {
        if (open) collider.registerPhysics(fps.world);
        open = false;
      },
    };
    return door;
  }

  for (const f of floorLayouts(house)) {
    const shape = new THREE.Shape(f.polygon.map((p) => new THREE.Vector2(p.x, -p.z)));
    const floor = new THREE.Mesh(new THREE.ShapeGeometry(shape), lib.get(f.material, DEFAULT_MATERIALS.floor));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = f.elevation + 0.005;
    floor.receiveShadow = true;
    addVisual(floor);
    if (f.elevation > 0.01) {
      // An upper floor needs its own collider; the ground plane carries the ground floor.
      const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false }));
      slab.rotation.x = -Math.PI / 2;
      slab.position.y = f.elevation - 0.2;
      fps.add(new StaticMesh(slab, new THREE.Group()));
    }
  }

  for (const s of house.stairs) buildStair(s);

  function buildStair(s: House['stairs'][number]) {
    const y0 = elevation.get(s.fromLevelId) ?? 0;
    const rise = (elevation.get(s.toLevelId) ?? y0) - y0;
    const steps = Math.max(1, Math.round(rise / STEP_RISE));
    const tread = s.run / steps;
    const rotY = s.rotation * DEG;
    const g = new THREE.Group();
    g.position.set(s.position.x, y0, s.position.z);
    g.rotation.y = rotY;
    const material = lib.get(s.material, DEFAULT_MATERIALS.stair);
    for (let i = 0; i < steps; i++) {
      const h = (rise / steps) * (i + 1);
      const step = new THREE.Mesh(metreBox(s.width, h, tread), material);
      step.position.set(0, h / 2, tread * (i + 0.5));
      step.castShadow = step.receiveShadow = true;
      g.add(step);
    }
    addVisual(g);
    // marble3's character does not step up, so the flight collides as one ramp along its nosings.
    const slope = Math.atan2(rise, s.run);
    const length = Math.hypot(rise, s.run);
    const q = quatY(rotY).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -slope));
    const local = new THREE.Vector3(0, rise / 2 - 0.05 * Math.cos(slope), s.run / 2 + 0.05 * Math.sin(slope)).applyQuaternion(quatY(rotY));
    fps.add(staticBox({ w: s.width, h: 0.1, d: length }, { x: s.position.x + local.x, y: y0 + local.y, z: s.position.z + local.z }, q));
  }

  const rooms = new Map(house.rooms.map((r) => [r.id, r]));
  for (const f of house.fixtures) {
    const room = rooms.get(f.roomId);
    const y = room ? (elevation.get(room.levelId) ?? 0) : 0;
    fps.add(staticBox({ w: f.size.width, h: f.size.height, d: f.size.depth }, { x: f.position.x, y: y + f.size.height / 2, z: f.position.z }, quatY(f.rotation * DEG), {
      geometry: metreBox(f.size.width, f.size.height, f.size.depth),
      material: lib.get(f.material, DEFAULT_MATERIALS.fixture),
    }));
  }

  for (const roof of house.roofs) {
    const mesh = buildRoof(house, roof, lib.get(roof.material, DEFAULT_MATERIALS.roof));
    if (mesh) addVisual(mesh);
  }

  // The player.
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 1000);
  const player = new Player({ camera, radius: PLAYER_RADIUS, walkSpeed: options.walkSpeed ?? 3, position: { x: start.x, y: start.y + FEET_TO_CENTRE + 0.05, z: start.z } });
  const eye = options.eyeHeight ?? EYE_HEIGHT;
  // Marble3 rides the camera 2 m above the feet and has no option for it; its update reads this field.
  (player as unknown as { eyeOffset: number }).eyeOffset = eye - FEET_TO_CENTRE;
  // Its red debug capsule reaches 1.6 m, into a lower eye's view.
  player.three.visible = false;
  const facing = options.spawn ? options.spawn.lookAt : doors[0]?.layout.center;
  camera.position.set(start.x, start.y + eye, start.z);
  if (facing) camera.lookAt(facing.x, start.y + eye, facing.z);
  fps.add(player);
  const keyboard = player.inputController;

  function inDoorway(d: DoorLayout): boolean {
    const p = player.three.position;
    const local = new THREE.Vector3(p.x - d.center.x, 0, p.z - d.center.z).applyQuaternion(quatY(-d.frame.rotationY));
    return Math.abs(local.x) < d.door.width / 2 + PLAYER_RADIUS && Math.abs(local.z) < d.thickness / 2 + PLAYER_RADIUS + 0.05;
  }

  const reach = options.reach ?? 2;
  function toggleNearestDoor(): string | null {
    const p = player.three.position;
    let best: (typeof doors)[number] | undefined;
    let bestDist = reach;
    for (const door of doors) {
      const c = door.layout.center;
      const dist = Math.hypot(c.x - p.x, c.z - p.z);
      if (dist <= bestDist && Math.abs(p.y - c.y) < 2) [best, bestDist] = [door, dist];
    }
    if (!best) return null;
    best.setOpen(!best.open);
    return best.id;
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'KeyE' && !e.repeat) toggleNearestDoor();
  };
  document.addEventListener('keydown', onKey);

  const el = fps.start(player);
  const hint = document.createElement('div');
  hint.textContent = 'Click to walk · WASD / arrows move · mouse looks · E opens and closes doors · Esc frees the mouse';
  Object.assign(hint.style, { position: 'absolute', left: '50%', bottom: '16px', transform: 'translateX(-50%)', padding: '6px 12px', borderRadius: '6px', background: 'rgba(0,0,0,0.55)', color: '#fff', font: '13px system-ui, sans-serif', pointerEvents: 'none', zIndex: '10' });
  el.appendChild(hint);
  const onClick = () => player.inputController.lock();
  el.addEventListener('click', onClick);
  container.appendChild(el);

  let disposed = false;
  return {
    fps,
    player,
    doors,
    toggleNearestDoor,
    teleport(p) {
      player.position = new THREE.Vector3(p.x, (p.y ?? 0) + FEET_TO_CENTRE + 0.05, p.z);
      player.controller.reset();
    },
    steer(dir) {
      player.inputController = dir ? scriptedInput(new THREE.Vector3(dir.x, 0, dir.z)) : keyboard;
    },
    position() {
      const p = player.three.position;
      return { x: p.x, y: p.y - FEET_TO_CENTRE, z: p.z };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      document.removeEventListener('keydown', onKey);
      el.removeEventListener('click', onClick);
      player.inputController = keyboard; // Player.dispose() releases the keyboard's listeners
      for (const d of doors) d.restore();
      disposeGame(el);
      for (const o of own) {
        o.removeFromParent();
        o.traverse((m) => {
          if (m instanceof THREE.Mesh) m.geometry.dispose();
        });
      }
      lib.dispose();
      el.remove();
    },
  };
}

/** The visible frame bars around an opening, in the wall's frame; a window gets a bottom bar too. */
function openingFrame(frame: ReturnType<typeof doorLayouts>[number]['frame'], offset: number, width: number, bottom: number, height: number, thickness: number, material: THREE.Material, sill: boolean): THREE.Group {
  const g = new THREE.Group();
  g.position.set(frame.origin.x, frame.origin.y, frame.origin.z);
  g.rotation.y = frame.rotationY;
  const depth = thickness + 0.04;
  const top = bottom + height;
  const bars: [number, number, number, number][] = [
    [offset + FRAME_BAR / 2, bottom + height / 2, FRAME_BAR, height],
    [offset + width - FRAME_BAR / 2, bottom + height / 2, FRAME_BAR, height],
    [offset + width / 2, top - FRAME_BAR / 2, width, FRAME_BAR],
  ];
  if (sill) bars.push([offset + width / 2, bottom + FRAME_BAR / 2, width, FRAME_BAR]);
  for (const [x, y, w, h] of bars) {
    const bar = new THREE.Mesh(metreBox(w, h, depth), material);
    bar.position.set(x, y, 0);
    bar.castShadow = true;
    g.add(bar);
  }
  return g;
}

/** A flat slab or a gable over the roof level's walls, ridge along the longer side, as the design view draws it. */
function buildRoof(house: House, roof: House['roofs'][number], material: THREE.Material): THREE.Mesh | null {
  const fp = roofFootprint(house, roof.levelId, roof.overhang);
  if (!fp) return null;
  const { x0, x1, z0, z1, base } = fp;
  if (roof.shape === 'flat') {
    const slab = new THREE.Mesh(metreBox(x1 - x0, 0.15, z1 - z0), material);
    slab.position.set((x0 + x1) / 2, base + 0.075, (z0 + z1) / 2);
    slab.castShadow = true;
    return slab;
  }
  const alongX = x1 - x0 >= z1 - z0;
  const [a0, a1, b0, b1] = alongX ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
  const bc = (b0 + b1) / 2;
  const top = base + ((b1 - b0) / 2) * Math.tan(roof.pitch * DEG);
  const v = (a: number, y: number, b: number) => (alongX ? [a, y, b] : [b, y, a]);
  const tris = [
    [v(a0, base, b0), v(a1, base, b0), v(a1, top, bc)],
    [v(a0, base, b0), v(a1, top, bc), v(a0, top, bc)],
    [v(a0, base, b1), v(a1, top, bc), v(a1, base, b1)],
    [v(a0, base, b1), v(a0, top, bc), v(a1, top, bc)],
    [v(a0, base, b0), v(a0, top, bc), v(a0, base, b1)],
    [v(a1, base, b0), v(a1, base, b1), v(a1, top, bc)],
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(2), 3));
  geometry.computeVertexNormals();
  planarMetreUVs(geometry);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  return mesh;
}
