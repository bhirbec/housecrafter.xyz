import { useEffect, useReducer, useRef, useState } from "react";
import { roomPolygon, type House, type Point2 } from "@housecrafter/domain";
import { planBounds, refuseSpot, spotAt } from "./placement";
import { createPlay, type Play } from "./play";
import type { MountWalk } from "./session";

// Marble3 and its Bullet WebAssembly load only when someone walks.
const loadMountWalk = (): Promise<MountWalk> => import("@housecrafter/walk").then((m) => m.mountWalk);

const touch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

/** Play on a snapshot of `house`: drop the character on the plan, then walk in first person; Esc or Exit calls `onExit`. */
export function PlayView({ house, onExit, load = loadMountWalk }: { house: House; onExit(): void; load?: () => Promise<MountWalk> }) {
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const [play] = useState(() => createPlay(house, load, () => onExitRef.current()));
  const [, refresh] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") play.escape(Boolean(document.pointerLockElement));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [play]);

  if (play.phase === "place") return <PlacePlan play={play} onPlaced={refresh} />;
  if (play.phase === "walk") return <WalkView play={play} />;
  return null;
}

function PlacePlan({ play, onPlaced }: { play: Play; onPlaced(): void }) {
  const { house, suggested } = play;
  const svg = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<Point2 | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const b = planBounds(house);
  const lowest = Math.min(...house.levels.map((l) => l.elevation));
  const ground = new Set(house.levels.filter((l) => l.elevation === lowest).map((l) => l.id));
  const walls = house.walls.filter((w) => ground.has(w.levelId));
  const wallById = new Map(walls.map((w) => [w.id, w]));
  const stroke = Math.max(b.width, b.depth) / 400;

  const toPlan = (e: React.PointerEvent | React.MouseEvent): Point2 | null => {
    const m = svg.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, z: p.y };
  };
  const place = (p?: Point2) => {
    const refused = play.place(p);
    if (refused) setMessage(refused);
    else onPlaced();
  };
  const hoverRefused = hover ? refuseSpot(house, hover) : null;

  return (
    <div className="play-place" data-testid="play-place">
      <div className="play-bar">
        <span>Click the plan to drop your character, or start at the suggested spot by the front door.</span>
        <button className="primary" onClick={() => place()}>Start at the door</button>
        <button onClick={() => play.exit()}>Exit</button>
      </div>
      <svg
        ref={svg}
        className="play-plan"
        viewBox={`${b.x} ${b.z} ${b.width} ${b.depth}`}
        onPointerMove={(e) => setHover(toPlan(e))}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          const p = toPlan(e);
          if (p) place(p);
        }}
      >
        <rect x={b.x} y={b.z} width={b.width} height={b.depth} fill="#6abf4b" />
        {house.rooms
          .filter((r) => ground.has(r.levelId))
          .map((r) => {
            const poly = roomPolygon(house, r);
            return poly && <polygon key={r.id} points={poly.map((p) => `${p.x},${p.z}`).join(" ")} fill="#efe6d2" />;
          })}
        {walls.map((w) => (
          <line key={w.id} x1={w.start.x} y1={w.start.z} x2={w.end.x} y2={w.end.z} stroke="#4a3b2e" strokeWidth={w.thickness} strokeLinecap="square" />
        ))}
        {house.openings.map((o) => {
          const w = wallById.get(o.wallId);
          if (!w) return null;
          const len = Math.hypot(w.end.x - w.start.x, w.end.z - w.start.z);
          const at = (a: number) => ({ x: w.start.x + ((w.end.x - w.start.x) * a) / len, z: w.start.z + ((w.end.z - w.start.z) * a) / len });
          const [a, c] = [at(o.offset), at(o.offset + o.width)];
          return <line key={o.id} x1={a.x} y1={a.z} x2={c.x} y2={c.z} stroke={o.kind === "door" ? "#d9a35b" : "#9fd3f0"} strokeWidth={w.thickness} />;
        })}
        {house.stairs
          .filter((s) => ground.has(s.fromLevelId))
          .map((s) => (
            <rect key={s.id} transform={`translate(${s.position.x} ${s.position.z}) rotate(${-s.rotation})`} x={-s.width / 2} y={0} width={s.width} height={s.run} fill="#c8b49a" stroke="#4a3b2e" strokeWidth={stroke} />
          ))}
        {house.fixtures.map((f) => (
          <rect key={f.id} transform={`translate(${f.position.x} ${f.position.z}) rotate(${-f.rotation})`} x={-f.size.width / 2} y={-f.size.depth / 2} width={f.size.width} height={f.size.depth} fill="#d7dde3" stroke="#4a3b2e" strokeWidth={stroke} />
        ))}
        <Marker at={suggested} facing={suggested.lookAt} className="play-marker suggested" />
        {hover && <Marker at={hover} facing={spotAt(house, hover).lookAt} className={hoverRefused ? "play-marker refused" : "play-marker ghost"} />}
      </svg>
      {(hoverRefused ?? message) && <p className="play-message" role="alert">{hoverRefused ?? message}</p>}
    </div>
  );
}

/** A character seen from above: its 0.3 m body and an arrow the way it faces. */
function Marker({ at, facing, className }: { at: Point2; facing: Point2; className: string }) {
  const len = Math.hypot(facing.x - at.x, facing.z - at.z) || 1;
  const tip = { x: at.x + ((facing.x - at.x) / len) * 0.8, z: at.z + ((facing.z - at.z) / len) * 0.8 };
  return (
    <g className={className} pointerEvents="none">
      <circle cx={at.x} cy={at.z} r={0.3} />
      <line x1={at.x} y1={at.z} x2={tip.x} y2={tip.z} />
    </g>
  );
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
