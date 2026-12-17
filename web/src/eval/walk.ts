// Dev-only page (eval-walk.html, not in the production build): starts the app's own Play on a house
// JSON, so the evaluation suite can walk a generated house the way a person would. The walk's handle
// is `window.housecrafterWalk`, which the Play session sets in development builds.
import { deserialize } from "@housecrafter/domain";
import { createPlay } from "../walk/play";
import type { MountWalk } from "../walk/session";

const evalWalk = {
  /** Enters Play on `json`; answers where the character was dropped, or why the house could not be read. */
  async start(json: string): Promise<{ spot?: { x: number; z: number; doorId: string | null }; error?: string }> {
    const parsed = deserialize(json);
    if (!parsed.ok) return { error: parsed.error.message };
    const play = createPlay(parsed.house, () => import("@housecrafter/walk").then((m) => m.mountWalk as unknown as MountWalk), () => {});
    await play.enter(document.getElementById("walk")!);
    return { spot: { x: play.spot.x, z: play.spot.z, doorId: play.spot.doorId } };
  },
};

declare global {
  interface Window {
    evalWalk: typeof evalWalk;
  }
}
window.evalWalk = evalWalk;
