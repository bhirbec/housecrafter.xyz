import type { House, Point2 } from "@housecrafter/domain";
import { defaultSpot, refuseSpot, spotAt, type Spot } from "./placement";
import { createWalkSession, type MountWalk } from "./session";

export type PlayPhase = "place" | "walk" | "over";

/**
 * One Play of a house snapshot: place the character on the plan, then walk from there. Nothing here
 * writes to the house; `exit` ends the walk and hands back to the editor.
 */
export function createPlay(house: House, load: () => Promise<MountWalk>, onExit: () => void) {
  const session = createWalkSession(load);
  const suggested = defaultSpot(house);
  let phase: PlayPhase = "place";
  let spot: Spot | null = null;

  function exit() {
    if (phase === "over") return;
    phase = "over";
    session.stop();
    onExit();
  }

  return {
    house,
    suggested,
    get phase() {
      return phase;
    },
    get spot() {
      return spot;
    },
    get mounted() {
      return session.mounted;
    },
    /** Drops the character at `p` (the suggestion when omitted) and moves on to the walk; returns why not, or null. */
    place(p?: Point2): string | null {
      if (phase !== "place") return null;
      const at = p ? spotAt(house, p) : suggested;
      const refused = refuseSpot(house, at);
      if (refused) return refused;
      spot = at;
      phase = "walk";
      return null;
    },
    /** Mounts the first-person walk at the placed spot. */
    enter(container: HTMLElement): Promise<boolean> {
      if (phase !== "walk" || !spot) return Promise.resolve(false);
      return session.start(container, house, spot);
    },
    /** Unmounts the walk without leaving Play (the view went away). */
    stop: session.stop,
    /** Esc: leaves Play, except while the walk holds the mouse, where the browser's Esc only frees it. */
    escape(pointerLocked: boolean) {
      if (phase === "walk" && pointerLocked) return;
      exit();
    },
    exit,
  };
}

export type Play = ReturnType<typeof createPlay>;
