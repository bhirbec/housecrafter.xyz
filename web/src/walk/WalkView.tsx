import { useEffect, useRef, useState } from "react";
import type { House } from "@housecrafter/domain";
import { createWalkSession, type MountWalk } from "./session";

// Marble3 and its Bullet WebAssembly load only when someone walks.
const loadMountWalk = (): Promise<MountWalk> => import("@housecrafter/walk").then((m) => m.mountWalk);

const touch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

/** First-person walk through a snapshot of `house`, full window; Esc with the mouse free calls `onExit`. */
export function WalkView({ house, onExit }: { house: House; onExit(): void }) {
  const host = useRef<HTMLDivElement>(null);
  const [snapshot] = useState(house);
  const [error, setError] = useState<string | null>(null);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;

  useEffect(() => {
    const session = createWalkSession(loadMountWalk);
    session.start(host.current!, snapshot).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    // The first Esc only frees a captured mouse; the browser handles that one.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.pointerLockElement) onExitRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      session.stop();
    };
  }, [snapshot]);

  return (
    <div ref={host} className="walk" data-testid="walk">
      <p className="walk-hint">
        {touch ? "Left stick walks, drag to look · Design returns to the editor" : "Esc with the mouse free returns to Design"}
      </p>
      {error && <p className="walk-error">Walk mode failed to start: {error}</p>}
    </div>
  );
}
