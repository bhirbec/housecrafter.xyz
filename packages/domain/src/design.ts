// Design gaps of a house that is still valid: what a person or the agent should look at before
// calling it finished. Nothing here refuses an edit.
import { pointInPolygon, polygonArea, wallLength } from './geometry.ts';
import { levelsByElevation } from './house.ts';
import type { FixtureKind, House, Id, Opening, Point2, RoomUsage, Wall } from './types.ts';
import { roomPolygon } from './validate.ts';

export interface DesignWarning {
  kind:
    | 'no_entry_door'
    | 'room_without_door'
    | 'unreachable_room'
    | 'room_without_window'
    | 'room_too_small'
    | 'room_too_narrow'
    | 'room_without_fixture'
    | 'detached_room'
    | 'passage_room'
    | 'interior_window'
    | 'room_overlap'
    | 'no_roof'
    | 'fixture_room';
  message: string;
  ids: Id[];
}

const DAYLIT = new Set<RoomUsage>(['living', 'bedroom', 'kitchen', 'dining', 'office']);

/** The least floor area a room of each kind is usable at, m²: a living room 1.5 m wide passes every other check. */
const MIN_AREA: Partial<Record<RoomUsage, number>> = { living: 12, bedroom: 7, kitchen: 5, dining: 7, bathroom: 3, office: 5 };

/** The least width a room of each kind works at, m: a 1.2 m strip of 12 m² is not a bedroom. */
const MIN_WIDTH: Partial<Record<RoomUsage, number>> = { living: 3, bedroom: 2.4, kitchen: 1.8, dining: 2.4, bathroom: 1.2, office: 1.8, hall: 0.9 };

const BELONGS: Partial<Record<FixtureKind, RoomUsage>> = {
  countertop: 'kitchen',
  sink: 'kitchen',
  washbasin: 'bathroom',
  shower: 'bathroom',
  bathtub: 'bathroom',
  wc: 'bathroom',
};

/** The rooms on each side of an opening: left of its wall, then right. */
function openingSides(house: House, opening: Opening, polygons = roomPolygons(house)): [Id[], Id[]] {
  const wall = house.walls.find((w) => w.id === opening.wallId);
  if (!wall) return [[], []];
  const len = wallLength(wall) || 1;
  const u = { x: (wall.end.x - wall.start.x) / len, z: (wall.end.z - wall.start.z) / len };
  const mid = opening.offset + opening.width / 2;
  const c = { x: wall.start.x + u.x * mid, z: wall.start.z + u.z * mid };
  // Right of a wall walking start → end, Y up, is (-u.z, u.x).
  const reach = wall.thickness / 2 + 0.25;
  const at = (sign: number): Id[] => {
    const p = { x: c.x - u.z * reach * sign, z: c.z + u.x * reach * sign };
    return house.rooms.filter((r) => r.levelId === wall.levelId && polygons.get(r.id) && pointInPolygon(p, polygons.get(r.id)!)).map((r) => r.id);
  };
  return [at(-1), at(1)];
}

/**
 * The room each face of a wall looks into, left then right, or null for outdoors. Where saved rooms
 * overlap, the smallest one holding the point is the room the face is really in.
 */
export function wallSides(house: House, wall: Wall, polygons = roomPolygons(house)): [Id | null, Id | null] {
  const len = wallLength(wall) || 1;
  const u = { x: (wall.end.x - wall.start.x) / len, z: (wall.end.z - wall.start.z) / len };
  const mid = { x: (wall.start.x + wall.end.x) / 2, z: (wall.start.z + wall.end.z) / 2 };
  const reach = wall.thickness / 2 + 0.25;
  const at = (sign: number): Id | null => {
    const p = { x: mid.x - u.z * reach * sign, z: mid.z + u.x * reach * sign };
    const inside = house.rooms.filter((r) => r.levelId === wall.levelId && polygons.get(r.id) && pointInPolygon(p, polygons.get(r.id)!));
    return inside.sort((a, b) => polygonArea(polygons.get(a.id)!) - polygonArea(polygons.get(b.id)!))[0]?.id ?? null;
  };
  return [at(-1), at(1)];
}

function roomPolygons(house: House): Map<Id, Point2[]> {
  const out = new Map<Id, Point2[]>();
  for (const r of house.rooms) {
    const poly = roomPolygon(house, r);
    if (poly) out.set(r.id, poly);
  }
  return out;
}

/** Area two floor outlines share, sampled on a grid: enough to tell a real overlap from a shared wall. */
function overlapArea(a: Point2[], b: Point2[]): number {
  const lo = (k: 'x' | 'z') => Math.max(Math.min(...a.map((p) => p[k])), Math.min(...b.map((p) => p[k])));
  const hi = (k: 'x' | 'z') => Math.min(Math.max(...a.map((p) => p[k])), Math.max(...b.map((p) => p[k])));
  const [x0, x1, z0, z1] = [lo('x'), hi('x'), lo('z'), hi('z')];
  if (x1 - x0 < 0.05 || z1 - z0 < 0.05) return 0;
  const n = 24;
  let hits = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const p = { x: x0 + ((x1 - x0) * (i + 0.5)) / n, z: z0 + ((z1 - z0) * (j + 0.5)) / n };
      if (pointInPolygon(p, a) && pointInPolygon(p, b)) hits++;
    }
  }
  return ((x1 - x0) * (z1 - z0) * hits) / (n * n);
}

export function designWarnings(house: House): DesignWarning[] {
  const out: DesignWarning[] = [];
  if (house.rooms.length === 0) return out;
  const polygons = roomPolygons(house);
  const name = (id: Id) => {
    const r = house.rooms.find((x) => x.id === id);
    return r ? `${r.name} (${r.id})` : id;
  };
  const levels = levelsByElevation(house);
  const ground = levels[0]!.id;
  const outside = (levelId: Id) => `outside:${levelId}`;

  const links = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    links.set(a, (links.get(a) ?? new Set()).add(b));
    links.set(b, (links.get(b) ?? new Set()).add(a));
  };
  const doored = new Set<Id>();
  const windowed = new Set<Id>();
  let entry = false;
  for (const o of house.openings) {
    const wall = house.walls.find((w) => w.id === o.wallId);
    if (!wall) continue;
    const [left, right] = openingSides(house, o, polygons);
    if (o.kind === 'window') {
      if (left.length && right.length) {
        out.push({
          kind: 'interior_window',
          message: `Window ${o.id} on ${wall.id} is in an interior wall, between ${name(left[0]!)} and ${name(right[0]!)}; windows belong in exterior walls`,
          ids: [o.id, wall.id],
        });
      } else for (const id of [...left, ...right]) windowed.add(id);
      continue;
    }
    for (const id of [...left, ...right]) doored.add(id);
    if (wall.levelId === ground && left.length === 0 !== (right.length === 0)) entry = true;
    const a = left.length ? left : [outside(wall.levelId)];
    const b = right.length ? right : [outside(wall.levelId)];
    for (const x of a) for (const y of b) link(x, y);
  }
  const roomAt = (levelId: Id, p: Point2) =>
    house.rooms.find((r) => r.levelId === levelId && polygons.get(r.id) && pointInPolygon(p, polygons.get(r.id)!))?.id ?? outside(levelId);
  for (const s of house.stairs) {
    const r = (s.rotation * Math.PI) / 180;
    const top = { x: s.position.x + Math.sin(r) * s.run, z: s.position.z + Math.cos(r) * s.run };
    link(roomAt(s.fromLevelId, s.position), roomAt(s.toLevelId, top));
  }

  const reached = new Set<string>([outside(ground)]);
  const queue = [outside(ground)];
  while (queue.length) {
    for (const next of links.get(queue.pop()!) ?? []) {
      if (!reached.has(next)) {
        reached.add(next);
        queue.push(next);
      }
    }
  }
  if (!entry) {
    out.push({ kind: 'no_entry_door', message: 'No entry door: no door leads from outdoors into a ground-floor room', ids: [] });
  }
  // A bedroom or a bathroom is where a route ends: nobody should cross one to reach another room.
  const reachWithout = (blocked: Id): Set<string> => {
    const seen = new Set<string>([outside(ground)]);
    const todo = [outside(ground)];
    while (todo.length) {
      for (const next of links.get(todo.pop()!) ?? []) {
        if (next !== blocked && !seen.has(next)) {
          seen.add(next);
          todo.push(next);
        }
      }
    }
    return seen;
  };
  for (const through of house.rooms) {
    if (through.usage !== 'bedroom' && through.usage !== 'bathroom') continue;
    const still = reachWithout(through.id);
    for (const room of house.rooms) {
      if (room.id !== through.id && reached.has(room.id) && !still.has(room.id)) {
        out.push({
          kind: 'passage_room',
          message: `${name(room.id)} can only be reached through ${name(through.id)}; give it a door to a hall or a living room instead`,
          ids: [room.id, through.id],
        });
      }
    }
  }
  for (const room of house.rooms) {
    if (!polygons.has(room.id)) continue;
    if (!doored.has(room.id)) out.push({ kind: 'room_without_door', message: `${name(room.id)} has no door`, ids: [room.id] });
    else if (entry && !reached.has(room.id)) {
      out.push({ kind: 'unreachable_room', message: `${name(room.id)} cannot be reached from the entry door through doors`, ids: [room.id] });
    }
  }

  // Daylight for the rooms people stay in, where the room has an outside wall to put a window in.
  for (const room of house.rooms) {
    if (!DAYLIT.has(room.usage) || windowed.has(room.id) || !polygons.has(room.id)) continue;
    const outside = room.wallIds.some((id) => {
      const wall = house.walls.find((w) => w.id === id);
      return wall !== undefined && wallSides(house, wall, polygons).includes(null);
    });
    if (outside) out.push({ kind: 'room_without_window', message: `${name(room.id)} has no window in an exterior wall`, ids: [room.id] });
  }

  for (const room of house.rooms) {
    const poly = polygons.get(room.id);
    const least = MIN_AREA[room.usage];
    if (!poly || least === undefined) continue;
    const area = polygonArea(poly);
    if (area < least - 1e-6) {
      out.push({ kind: 'room_too_small', message: `${name(room.id)} is ${Number(area.toFixed(1))} m²; a ${room.usage} room needs at least ${least} m²`, ids: [room.id] });
    }
  }

  for (const room of house.rooms) {
    const poly = polygons.get(room.id);
    const least = MIN_WIDTH[room.usage];
    if (!poly || least === undefined) continue;
    const span = (k: 'x' | 'z') => Math.max(...poly.map((p) => p[k])) - Math.min(...poly.map((p) => p[k]));
    const width = Math.min(span('x'), span('z'));
    if (width < least - 1e-6) {
      out.push({ kind: 'room_too_narrow', message: `${name(room.id)} is ${Number(width.toFixed(2))} m wide; a ${room.usage} room needs at least ${least} m`, ids: [room.id] });
    }
  }

  // A kitchen is where the sink is and a bathroom where the wc is: without either it is a room with a name.
  for (const room of house.rooms) {
    if (room.usage !== 'kitchen' && room.usage !== 'bathroom') continue;
    if (!house.fixtures.some((f) => f.roomId === room.id && BELONGS[f.kind] === room.usage)) {
      const wanted = room.usage === 'kitchen' ? 'a countertop and a sink' : 'a washbasin, a wc and a shower or bathtub';
      out.push({ kind: 'room_without_fixture', message: `${name(room.id)} has no ${room.usage} fixture; give it ${wanted}`, ids: [room.id] });
    }
  }

  // A house is one building: a room that shares no wall with another cannot be walked to indoors. A garage or a shed may stand apart.
  const APART = new Set<RoomUsage>(['garage', 'storage', 'other']);
  for (const room of house.rooms) {
    if (APART.has(room.usage) || !polygons.has(room.id)) continue;
    const level = house.rooms.filter((r) => r.levelId === room.levelId);
    if (level.length > 1 && !level.some((r) => r.id !== room.id && r.wallIds.some((id) => room.wallIds.includes(id)))) {
      out.push({ kind: 'detached_room', message: `${name(room.id)} shares no wall with another room; move it against the rest of the house`, ids: [room.id] });
    }
  }

  for (let i = 0; i < house.rooms.length; i++) {
    for (let j = i + 1; j < house.rooms.length; j++) {
      const [a, b] = [house.rooms[i]!, house.rooms[j]!];
      const [pa, pb] = [polygons.get(a.id), polygons.get(b.id)];
      if (a.levelId !== b.levelId || !pa || !pb) continue;
      const area = overlapArea(pa, pb);
      if (area > 0.5) {
        out.push({ kind: 'room_overlap', message: `${name(a.id)} and ${name(b.id)} overlap by about ${Math.round(area)} m²; rooms should sit side by side`, ids: [a.id, b.id] });
      }
    }
  }

  if (house.roofs.length === 0) out.push({ kind: 'no_roof', message: 'The house has no roof', ids: [] });

  for (const f of house.fixtures) {
    const room = house.rooms.find((r) => r.id === f.roomId);
    const wanted = BELONGS[f.kind];
    if (room && wanted && room.usage !== wanted) {
      out.push({ kind: 'fixture_room', message: `The ${f.kind} ${f.id} is in ${name(room.id)}, a ${room.usage} room; it belongs in a ${wanted}`, ids: [f.id, room.id] });
    }
  }
  return out;
}
