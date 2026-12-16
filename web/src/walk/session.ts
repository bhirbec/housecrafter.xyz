import type { House } from "@housecrafter/domain";
import { TEXTURE_BASE } from "../house/materials";

/** What the app uses of `@housecrafter/walk`'s handle. */
export interface WalkMount {
  dispose(): void;
  fps: { renderer: { forceContextLoss(): void; domElement: { remove(): void } } };
}

export type MountWalk = (container: HTMLElement, house: House, options: { textureBaseUrl: string }) => WalkMount;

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

  async function start(container: HTMLElement, house: House): Promise<boolean> {
    stop();
    const mine = run;
    const mount = await load();
    if (mine !== run) return false;
    walk = mount(container, house, { textureBaseUrl: TEXTURE_BASE });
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
