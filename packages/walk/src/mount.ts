import * as THREE from 'three';
import { FPS, PhysicEntity, StaticMesh, defaultLights, disposeGame } from 'marble3';
import { Player, type PlayerInput } from 'marble3/player';
import * as bullet from 'marble3/bullet';
import { chimneyParts, columnParts, fixtureParts, railingParts, roofSolid, storeyBands, type Finish, type House, type Part, type Triangle } from '@housecrafter/domain';
import { defaultMaterial } from '@housecrafter/textures';
import {
  ceilingLayouts,
  chimneyLayouts,
  columnLayouts,
  doorLayouts,
  fixtureLayouts,
  floorLayouts,
  frameToWorld,
  railingLayouts,
  startPoint,
  wallFrame,
  wallLeaves,
  wallPieces,
  windowLayouts,
  type BoxCollider,
  type DoorLayout,
  type SolidPlacement,
  type Vec3,
} from './layout.ts';
import { MaterialLibrary, metreBox, metreCylinder, planarMetreUVs } from './materials.ts';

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

function cylinderShape(diameter: number, height: number): bullet.btCylinderShape {
  const half = new bullet.btVector3(diameter / 2, height / 2, diameter / 2);
  const shape = new bullet.btCylinderShape(half);
  bullet.destroy(half);
  return shape;
}

/** An invisible static box collider: what the player sees is drawn apart, often as several meshes for one box. */
function staticBox(size: { w: number; h: number; d: number }, position: Vec3, quaternion: THREE.Quaternion): PhysicEntity {
  return new PhysicEntity({ mass: 0, shape: boxShape(size.w, size.h, size.d), position, quaternion });
}

/** The invisible static body of a layout's collider: its box, or `shape` in the same place. */
function staticBody(c: BoxCollider, shape: bullet.btCollisionShape = boxShape(c.size.w, c.size.h, c.size.d)): PhysicEntity {
  return new PhysicEntity({ mass: 0, shape, position: c.center, quaternion: quatY(c.rotationY) });
}

function place<T extends THREE.Object3D>(object: T, at: Vec3, rotationY = 0): T {
  object.position.set(at.x, at.y, at.z);
  object.rotation.y = rotationY;
  return object;
}

/** One mesh per part, in a group to place at the frame the parts are given in. */
function partsGroup(parts: Part[], material: (finish: Finish) => THREE.Material): THREE.Group {
  const group = new THREE.Group();
  for (const p of parts) {
    const [w, h, d] = p.size;
    // An object at its smallest leaves some parts no size: a 0.2 m shower's riser is 0.3 m shorter than it.
    if (Math.min(w, h, d) <= 0) continue;
    const mesh = new THREE.Mesh(p.shape === 'box' ? metreBox(w, h, d) : metreCylinder(w, h), material(p.finish));
    mesh.position.set(...p.position);
    // A pane that cast a shadow would put the room behind it in the dark.
    mesh.castShadow = p.finish !== 'glass';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** One mesh over `triangles`, its UVs in metres. */
function trianglesMesh(triangles: Triangle[], material: THREE.Material): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(triangles.flat(2), 3));
  geometry.computeVertexNormals();
  planarMetreUVs(geometry);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function scriptedInput(dir: THREE.Vector3): PlayerInput {
  return { enabled: true, isLocked: () => true, lock() {}, update() {}, wantsJump: () => false, direction: () => dir.clone(), dispose() {} };
}

/**
 * Mounts a first-person walk through `house` in `container`: walls with their openings, floors and
 * ceilings, stairs, fixtures, columns, railings, the roof and its chimneys, textured with the
 * manifest's maps, and doors that E opens and closes. Call `dispose()` when unmounting.
 */
export function mountWalk(container: HTMLElement, house: House, options: WalkOptions): WalkHandle {
  // A house that never went through `deserialize` may lack the lists added after the first saves.
  house = { ...house, columns: house.columns ?? [], railings: house.railings ?? [], chimneys: house.chimneys ?? [] };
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

  fps.add(new PhysicEntity({
    mass: 0,
    shape: boxShape(400, 0.2, 400),
    position: { x: start.x, y: -0.1, z: start.z },
    geometry: new THREE.BoxGeometry(400, 0.2, 400),
    material: lib.plain({ color: GRASS, roughness: 1 }),
  }));

  // Finishes that look the same on every object; any other finish is the object's own material.
  const fixed: Partial<Record<Finish, THREE.Material>> = {
    glass: lib.plain({ color: 0x9fd3f0, transparent: true, opacity: 0.35, roughness: 0.05 }),
    metal: lib.plain({ color: 0xd0d4d8, metalness: 0.6, roughness: 0.35 }),
    dark: lib.plain({ color: 0x3a3a3c }),
    white: lib.plain({ color: 0xf3f1ec }),
  };
  const drawParts = (parts: Part[], surface: THREE.Material, origin: Vec3, rotationY: number) =>
    addVisual(place(partsGroup(parts, (finish) => fixed[finish] ?? surface), origin, rotationY));

  for (const p of wallPieces(house)) fps.add(staticBox({ w: p.to - p.from, h: p.top - p.bottom, d: p.thickness }, p.center, quatY(p.rotationY)));

  const wallsById = new Map(house.walls.map((w) => [w.id, w]));
  for (const leaf of wallLeaves(house)) {
    const { materials } = wallsById.get(leaf.wallId)!;
    const material = leaf.side === 'left' ? lib.get(materials.left, defaultMaterial('wallLeft')) : lib.get(materials.right, defaultMaterial('wallRight'));
    const mesh = new THREE.Mesh(metreBox(leaf.to - leaf.from, leaf.top - leaf.bottom, leaf.thickness, leaf.from, leaf.bottom), material);
    mesh.castShadow = mesh.receiveShadow = true;
    addVisual(place(mesh, leaf.center, leaf.rotationY));
  }

  for (const win of windowLayouts(house)) {
    drawParts(win.parts, lib.get(win.window.materials.frame, defaultMaterial('openingFrame')), win.frame.origin, win.frame.rotationY);
    fps.add(staticBody(win.collider));
  }

  const doors = doorLayouts(house).map((d) => buildDoor(d));

  function buildDoor(d: DoorLayout) {
    const o = d.door;
    drawParts(d.parts, lib.get(o.materials.frame, defaultMaterial('openingFrame')), d.frame.origin, d.frame.rotationY);
    const collider = staticBody(d.collider);
    fps.add(collider);
    const [width, height, depth] = d.leaf.size;
    const pivot = place(new THREE.Group(), frameToWorld(d.frame, d.leaf.hinge.x, 0, d.leaf.hinge.z));
    const leaf = new THREE.Mesh(metreBox(width, height, depth), lib.get(o.materials.leaf, defaultMaterial('doorLeaf')));
    leaf.castShadow = leaf.receiveShadow = true;
    leaf.position.set((d.leaf.dir * width) / 2, height / 2, 0);
    pivot.add(leaf);
    addVisual(pivot);
    let open = false;
    const turn = () => (pivot.rotation.y = d.frame.rotationY + (open ? (d.leaf.openSign * Math.PI) / 2 : 0));
    turn();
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
        turn();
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

  // Saved rooms can overlap: the smaller one's floor lies a hair above, so two floors never share a plane and flicker.
  const area = (poly: { x: number; z: number }[]) => Math.abs(poly.reduce((sum, p, i) => sum + p.x * poly[(i + 1) % poly.length]!.z - poly[(i + 1) % poly.length]!.x * p.z, 0)) / 2;
  const floors = floorLayouts(house).sort((a, b) => area(b.polygon) - area(a.polygon));
  for (const [layer, f] of floors.entries()) {
    const shape = new THREE.Shape(f.polygon.map((p) => new THREE.Vector2(p.x, -p.z)));
    const floor = new THREE.Mesh(new THREE.ShapeGeometry(shape), lib.get(f.material, defaultMaterial('roomFloor')));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = f.elevation + 0.005 + layer * 0.003;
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

  for (const c of ceilingLayouts(house)) {
    const ceiling = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(c.polygon.map((p) => new THREE.Vector2(p.x, p.z)))), lib.get(c.material, defaultMaterial('roomCeiling')));
    // Turned to face down, and hung just under the wall tops: a flat roof's underside is at their height.
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = c.y - 0.005;
    ceiling.castShadow = ceiling.receiveShadow = true;
    addVisual(ceiling);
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
    const material = lib.get(s.material, defaultMaterial('stair'));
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

  const buildSolid = <T>(l: SolidPlacement<T>, parts: Part[], surface: THREE.Material, shape?: bullet.btCollisionShape) => {
    drawParts(parts, surface, l.origin, l.rotationY);
    fps.add(staticBody(l.collider, shape));
  };
  for (const l of fixtureLayouts(house)) buildSolid(l, fixtureParts(l.object), lib.get(l.object.material, defaultMaterial('fixture', l.object.kind)));
  for (const l of columnLayouts(house)) {
    const c = l.object;
    buildSolid(l, columnParts(c), lib.get(c.material, defaultMaterial('column')), c.shape === 'round' ? cylinderShape(c.size, c.height) : undefined);
  }
  for (const l of railingLayouts(house)) buildSolid(l, railingParts(l.object), lib.get(l.object.material, defaultMaterial('railing', l.object.kind)));
  for (const l of chimneyLayouts(house)) drawParts(chimneyParts(l.object), lib.get(l.object.material, defaultMaterial('chimney')), l.origin, l.rotationY);

  const trim = lib.plain({ color: 0xf3f1ec, side: THREE.DoubleSide });
  for (const roof of house.roofs) {
    const solid = roofSolid(house, roof);
    if (!solid) continue;
    addVisual(trianglesMesh(solid.covering, lib.get(roof.material, defaultMaterial('roof'))));
    addVisual(trianglesMesh(solid.trim, trim));
    for (const gable of solid.gables) {
      const wall = wallsById.get(gable.wallId ?? '');
      const side = gable.side ?? 'right';
      const mesh = trianglesMesh(gable.triangles, lib.get(wall?.materials[side], defaultMaterial(side === 'left' ? 'wallLeft' : 'wallRight')));
      if (wall) {
        // The wall's own UVs: metres along it from its start (mirrored on its left face) and up from its floor, so courses carry on.
        const frame = wallFrame(wall, elevation.get(wall.levelId) ?? 0);
        const inverse = place(new THREE.Object3D(), frame.origin, frame.rotationY);
        inverse.updateMatrix();
        inverse.matrix.invert();
        const position = mesh.geometry.attributes.position as THREE.BufferAttribute;
        const uv = mesh.geometry.attributes.uv as THREE.BufferAttribute;
        const p = new THREE.Vector3();
        for (let i = 0; i < position.count; i++) {
          p.fromBufferAttribute(position, i).applyMatrix4(inverse.matrix);
          uv.setXY(i, side === 'right' ? p.x : -p.x, p.y);
        }
      }
      addVisual(mesh);
    }
  }
  for (const band of storeyBands(house)) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...band.size), trim);
    mesh.position.set(...band.center);
    addVisual(mesh);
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
