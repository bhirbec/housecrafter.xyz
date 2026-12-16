import { useEffect, useRef, useState } from "react";
import type { House } from "@housecrafter/domain";
import { createPlay, type Play } from "./play";
import type { MountWalk } from "./session";

// Marble3 and its Bullet WebAssembly load only when someone walks.
const loadMountWalk = (): Promise<MountWalk> => import("@housecrafter/walk").then((m) => m.mountWalk);

const touch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

/** Play on a snapshot of `house`: walk in first person from in front of the house; Esc or Exit calls `onExit`. */
export function PlayView({ house, onExit, load = loadMountWalk }: { house: House; onExit(): void; load?: () => Promise<MountWalk> }) {
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const [play] = useState(() => createPlay(house, load, () => onExitRef.current()));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") play.escape(Boolean(document.pointerLockElement));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [play]);

  return play.phase === "walk" ? <WalkView play={play} /> : null;
}

function WalkView({ play }: { play: Play }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    play.enter(host.current!).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    return play.stop;
  }, [play]);

  return (
    <div ref={host} className="walk" data-testid="walk">
      <div className="play-bar walk-bar">
        <span>{touch ? "Left stick walks, drag to look · Exit returns to the editor" : "Esc twice or Exit returns to the editor"}</span>
        <button onClick={() => play.exit()}>Exit</button>
      </div>
      {error && <p className="walk-error">Walk mode failed to start: {error}</p>}
    </div>
  );
}
