import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { House } from "@housecrafter/domain";
import type { MaterialCatalogue } from "./house/materials";
import { buildHouse, disposeTree, highlight } from "./scene/buildHouse";
import { VIEW_DIRECTIONS, type ViewName, createControls, frameBox } from "./scene/controls";
import { createGrid } from "./scene/grid";
import { disposeTextures, onTextureLoad } from "./scene/surfaces";

const SKY = 0x87ceeb;
const GROUND = 0x6abf4b;

interface Stage {
  render(): void;
  setHouse(group: THREE.Group): void;
  house: THREE.Group | null;
  view(name: ViewName): void;
  showGrid(on: boolean): void;
}

interface Props {
  house: House;
  catalogue: MaterialCatalogue;
  selectedId: string | null;
  onSelect(id: string | null): void;
}

/** The house in 3D over a metre grid on green ground; orbit, pan and zoom as in MilliSketch, click an object to select it. */
export function Viewport({ house, catalogue, selectedId, onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const [gridOn, setGridOn] = useState(true);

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

    const groundGeometry = new THREE.PlaneGeometry(4000, 4000);
    // Kept out of the depth buffer: 5 mm under the grid it lost the depth test across whole triangles (#1423).
    const groundMaterial = new THREE.MeshLambertMaterial({ color: GROUND, depthWrite: false });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    const grid = createGrid();
    scene.add(grid.mesh);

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
      setHouse(group) {
        if (s.house) {
          scene.remove(s.house);
          disposeTree(s.house);
        }
        s.house = group;
        scene.add(group);
        s.render();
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

    // A click is a press and release that barely moved; anything longer is an orbit drag.
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null);
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || !s.house) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObject(s.house, true).find((h) => h.object.userData.objectId);
      onSelectRef.current(hit ? (hit.object.userData.objectId as string) : null);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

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
      observer.disconnect();
      controls.dispose();
      grid.dispose();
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
    stage.current?.setHouse(buildHouse(house, catalogue));
  }, [house, catalogue]);

  useEffect(() => {
    const s = stage.current;
    if (!s?.house) return;
    highlight(s.house, selectedId);
    s.render();
  }, [house, selectedId]);

  useEffect(() => {
    stage.current?.showGrid(gridOn);
  }, [gridOn]);

  return (
    <div className="viewport-wrap">
      <div ref={host} className="viewport" data-testid="viewport" />
      <div className="view-tools" role="group" aria-label="View">
        <button onClick={() => stage.current?.view("iso")} title="Frame the whole house">Fit</button>
        <button onClick={() => stage.current?.view("top")}>Top</button>
        <button onClick={() => stage.current?.view("front")}>Front</button>
        <button aria-pressed={gridOn} onClick={() => setGridOn((on) => !on)}>Grid</button>
      </div>
    </div>
  );
}
