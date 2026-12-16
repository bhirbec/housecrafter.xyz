import { roofFootprint, roomPolygon, type House, type Point2 } from "@housecrafter/domain";

/** A box standing where a move would put the object, for showing a position the house refuses. */
export interface Ghost {
  center: [number, number, number];
  size: [number, number, number];
  rotationY: number;
}

/** How dragging an object in the view becomes one domain action. */
export interface Move {
  action: string;
  /** The action input that moves the object by `delta` on the plan. */
  input(delta: Point2): Record<string, unknown>;
  ghost(delta: Point2): Ghost;
  /** The wall whose face the pointer slides along; other objects slide over the floor. */
  wall?: { start: Point2; dir: Point2 };
}

const DEG = Math.PI / 180;
// Rounded again: 6 × 0.05 is 0.30000000000000004.
const snap = (v: number, step = 0.05) => Math.round(Math.round(v / step) * step * 1e4) / 1e4;
const shifted = (p: Point2, d: Point2): Point2 => ({ x: snap(p.x + d.x), z: snap(p.z + d.z) });

function inside(p: Point2, poly: Point2[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) hit = !hit;
  }
  return hit;
}

/** The move a drag of object `id` makes, or null for what cannot be dragged (levels, rooms, roofs). */
export function moveOf(house: House, id: string): Move | null {
  const elevation = (levelId: string | undefined) => house.levels.find((l) => l.id === levelId)?.elevation ?? 0;
  const frame = (start: Point2, end: Point2) => {
    const len = Math.hypot(end.x - start.x, end.z - start.z) || 1;
    const dir = { x: (end.x - start.x) / len, z: (end.z - start.z) / len };
    return { len, dir, rotationY: Math.atan2(-dir.z, dir.x) };
  };

  const opening = house.openings.find((o) => o.id === id);
  const host = opening && house.walls.find((w) => w.id === opening.wallId);
  if (opening && host) {
    const { len, dir, rotationY } = frame(host.start, host.end);
    // Held on the wall: past its ends the action would only say the number is out of range, not which corner is in the way.
    const offset = (d: Point2) => Math.max(0, Math.min(snap(len - opening.width), snap(opening.offset + d.x * dir.x + d.z * dir.z)));
    const bottom = opening.kind === "window" ? opening.sill : 0;
    return {
      action: "update_opening",
      wall: { start: host.start, dir },
      input: (d) => ({ id, offset: offset(d) }),
      ghost: (d) => {
        const a = offset(d) + opening.width / 2;
        return {
          center: [host.start.x + dir.x * a, elevation(host.levelId) + bottom + opening.height / 2, host.start.z + dir.z * a],
          size: [opening.width, opening.height, host.thickness + 0.08],
          rotationY,
        };
      },
    };
  }

  const fixture = house.fixtures.find((f) => f.id === id);
  if (fixture) {
    const home = house.rooms.find((r) => r.id === fixture.roomId);
    const y = elevation(home?.levelId);
    return {
      action: "update_fixture",
      input: (d) => {
        const position = shifted(fixture.position, d);
        // Dragged over another room of the level, the fixture moves into it.
        const over = house.rooms.find((r) => r.levelId === home?.levelId && inside(position, roomPolygon(house, r) ?? []));
        return { id, position, ...(over && over.id !== fixture.roomId ? { roomId: over.id } : {}) };
      },
      ghost: (d) => {
        const p = shifted(fixture.position, d);
        return { center: [p.x, y + fixture.size.height / 2, p.z], size: [fixture.size.width, fixture.size.height, fixture.size.depth], rotationY: fixture.rotation * DEG };
      },
    };
  }

  const stair = house.stairs.find((s) => s.id === id);
  if (stair) {
    const y = elevation(stair.fromLevelId);
    const rise = elevation(stair.toLevelId) - y;
    const r = stair.rotation * DEG;
    return {
      action: "update_stair",
      input: (d) => ({ id, position: shifted(stair.position, d) }),
      ghost: (d) => {
        const p = shifted(stair.position, d);
        return { center: [p.x + (Math.sin(r) * stair.run) / 2, y + rise / 2, p.z + (Math.cos(r) * stair.run) / 2], size: [stair.width, rise, stair.run], rotationY: r };
      },
    };
  }

  const column = house.columns.find((c) => c.id === id);
  if (column) {
    return {
      action: "update_column",
      input: (d) => ({ id, position: shifted(column.position, d) }),
      ghost: (d) => {
        const p = shifted(column.position, d);
        return { center: [p.x, elevation(column.levelId) + column.height / 2, p.z], size: [column.size, column.height, column.size], rotationY: 0 };
      },
    };
  }

  const chimney = house.chimneys.find((c) => c.id === id);
  if (chimney) {
    const roof = house.roofs[0];
    const base = (roof && roofFootprint(house, roof.levelId, roof.overhang)?.base) ?? 0;
    return {
      action: "update_chimney",
      input: (d) => ({ id, position: shifted(chimney.position, d) }),
      ghost: (d) => {
        const p = shifted(chimney.position, d);
        return { center: [p.x, base + chimney.height / 2, p.z], size: [chimney.width, chimney.height, chimney.depth], rotationY: 0 };
      },
    };
  }

  const railing = house.railings.find((r) => r.id === id);
  if (railing) {
    const { len, rotationY } = frame(railing.start, railing.end);
    const step = (d: Point2): Point2 => ({ x: snap(d.x), z: snap(d.z) });
    return {
      action: "update_railing",
      input: (d) => {
        const s = step(d);
        return { id, start: { x: railing.start.x + s.x, z: railing.start.z + s.z }, end: { x: railing.end.x + s.x, z: railing.end.z + s.z } };
      },
      ghost: (d) => {
        const s = step(d);
        return {
          center: [(railing.start.x + railing.end.x) / 2 + s.x, elevation(railing.levelId) + railing.height / 2, (railing.start.z + railing.end.z) / 2 + s.z],
          size: [len, railing.height, 0.1],
          rotationY,
        };
      },
    };
  }

  const wall = house.walls.find((w) => w.id === id);
  if (wall) {
    const { len, dir, rotationY } = frame(wall.start, wall.end);
    // A wall slides square to itself; the walls joined at its ends stretch with it.
    const normal = { x: -dir.z, z: dir.x };
    const slide = (d: Point2) => snap(d.x * normal.x + d.z * normal.z, 0.1);
    const at = (p: Point2, n: number): Point2 => ({ x: snap(p.x + normal.x * n, 0.01), z: snap(p.z + normal.z * n, 0.01) });
    return {
      action: "update_wall",
      input: (d) => ({ id, start: at(wall.start, slide(d)), end: at(wall.end, slide(d)) }),
      ghost: (d) => {
        const n = slide(d);
        return {
          center: [(wall.start.x + wall.end.x) / 2 + normal.x * n, elevation(wall.levelId) + wall.height / 2, (wall.start.z + wall.end.z) / 2 + normal.z * n],
          size: [len, wall.height, wall.thickness],
          rotationY,
        };
      },
    };
  }
  return null;
}
