import type { House } from "@housecrafter/domain";
import { defaultSpot } from "./placement";
import { createWalkSession, type MountWalk } from "./session";

export type PlayPhase = "walk" | "over";

/**
 * One Play of a house snapshot: the walk starts at `defaultSpot`, in front of the house facing it.
 * Nothing here writes to the house; `exit` ends the walk and hands back to the editor.
 */
export function createPlay(house: House, load: () => Promise<MountWalk>, onExit: () => void) {
  const session = createWalkSession(load);
  const spot = defaultSpot(house);
  let phase: PlayPhase = "walk";

  function exit() {
    if (phase === "over") return;
    phase = "over";
    session.stop();
    onExit();
  }

  return {
    house,
    spot,
    get phase() {
      return phase;
    },
    get mounted() {
      return session.mounted;
    },
    /** Mounts the first-person walk at the spot. */
    enter(container: HTMLElement): Promise<boolean> {
      if (phase !== "walk") return Promise.resolve(false);
      return session.start(container, house, spot);
    },
    /** Unmounts the walk without leaving Play (the view went away). */
    stop: session.stop,
    /** Esc: leaves Play, except while the walk holds the mouse, where the browser's Esc only frees it. */
    escape(pointerLocked: boolean) {
      if (pointerLocked) return;
      exit();
    },
    exit,
  };
}

export type Play = ReturnType<typeof createPlay>;
