import type { House } from "@housecrafter/domain";
import { TEXTURE_BASE } from "../house/materials";
import type { Spot } from "./placement";

/** What the app uses of `@housecrafter/walk`'s handle. */
export interface WalkMount {
  dispose(): void;
  doors: { id: string; setOpen(open: boolean): boolean }[];
  fps: { renderer: { forceContextLoss(): void; domElement: { remove(): void } } };
}

export interface MountOptions {
  textureBaseUrl: string;
  spawn?: { position: { x: number; z: number }; lookAt: { x: number; z: number } };
}

export type MountWalk = (container: HTMLElement, house: House, options: MountOptions) => WalkMount;

/** Walk mode needs walls to collide with and a floor plan to spawn in. */
export function canWalk(house: House): boolean {
  return house.walls.length > 0;
}

export const WALK_DISABLED_HINT = "Add a wall to walk through the house";

/**
 * At most one walk mounted at a time. `start` loads the package, then mounts unless `stop` came
 * first; `stop` disposes the game and drops its WebGL context, which `renderer.dispose()` keeps
 * until garbage collection (browsers refuse new contexts past about 16).
 */
export function createWalkSession(load: () => Promise<MountWalk>) {
  let run = 0;
  let walk: WalkMount | null = null;

  function stop() {
    run++;
    const w = walk;
    walk = null;
    if (!w) return;
    w.dispose();
    w.fps.renderer.forceContextLoss();
    // DevTools keeps the canvas while its WebGL warnings sit in the console; detached, it no longer holds the game.
    w.fps.renderer.domElement.remove();
  }

  /** Mounts the walk; at `spot` with its door open when given. */
  async function start(container: HTMLElement, house: House, spot?: Spot): Promise<boolean> {
    stop();
    const mine = run;
    const mount = await load();
    if (mine !== run) return false;
    const options: MountOptions = { textureBaseUrl: TEXTURE_BASE };
    if (spot) options.spawn = { position: { x: spot.x, z: spot.z }, lookAt: spot.lookAt };
    walk = mount(container, house, options);
    if (spot?.doorId) walk.doors.find((d) => d.id === spot.doorId)?.setOpen(true);
    // Development builds only: lets a browser check steer the walk without pointer lock, which automation cannot take.
    if (import.meta.env.DEV && typeof window !== "undefined") (window as unknown as { housecrafterWalk?: WalkMount }).housecrafterWalk = walk;
    return true;
  }

  return {
    start,
    stop,
    get mounted() {
      return walk !== null;
    },
  };
}
