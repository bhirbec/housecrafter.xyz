// How rooms, walls and the outdoors sit against each other: what "the door between the kitchen and
// the hall" and "a window at the front of the bedroom" are looked up with.
import { wallLength } from './geometry.ts';
import { wallSides } from './design.ts';
import type { House, Id, Room, Wall } from './types.ts';

/** A side of the house on the plan: its front is +Z, its right +X. */
export const COMPASS = ['front', 'back', 'left', 'right'] as const;
export type Compass = (typeof COMPASS)[number];

/** How `between` and the house list write the outside of the house. */
export const OUTDOORS = 'outdoors';

/** Which way the `side` face of `wall` looks. */
export function faceDirection(wall: Pick<Wall, 'start' | 'end'>, side: 'left' | 'right'): Compass {
  const sign = side === 'right' ? 1 : -1;
  // Right of a wall walking start to end, Y up, is (-d.z, d.x).
  const n = { x: -(wall.end.z - wall.start.z) * sign, z: (wall.end.x - wall.start.x) * sign };
  if (Math.abs(n.z) >= Math.abs(n.x)) return n.z > 0 ? 'front' : 'back';
  return n.x > 0 ? 'right' : 'left';
}

export interface Boundary {
  wall: Wall;
  /** What the wall's left and right faces look onto: a room id, or null for outdoors. */
  sides: [Id | null, Id | null];
}

/** Every wall with a room on at least one side, and what is on each side of it. */
export function boundaries(house: House): Boundary[] {
  return house.walls.map((wall) => ({ wall, sides: wallSides(house, wall) })).filter((b) => b.sides[0] !== null || b.sides[1] !== null);
}

/** The walls that separate `a` from `b` (null: outdoors), longest first; with `facing`, only those whose face on `b`'s side looks that way. */
export function wallsBetween(house: House, a: Id | null, b: Id | null, facing?: Compass): Wall[] {
  return boundaries(house)
    .filter(({ wall, sides: [left, right] }) => {
      if (!((left === a && right === b) || (left === b && right === a)) || a === b) return false;
      return !facing || faceDirection(wall, right === b ? 'right' : 'left') === facing;
    })
    .map((x) => x.wall)
    .sort((p, q) => wallLength(q) - wallLength(p));
}

export const roomLabel = (room: Room) => `${room.name} (${room.id})`;

/**
 * The room an id or a name stands for. Models and people say "the kitchen" as readily as "room_2":
 * a name is taken when exactly one room has it, whatever its case; otherwise the answer says which
 * rooms there are.
 */
export function findRoom(house: House, idOrName: string): Room | { error: string } {
  const byId = house.rooms.find((r) => r.id === idOrName);
  if (byId) return byId;
  const wanted = idOrName.trim().toLowerCase();
  const named = house.rooms.filter((r) => r.name.trim().toLowerCase() === wanted);
  if (named.length === 1) return named[0]!;
  const rooms = house.rooms.map(roomLabel).join(', ') || 'none yet';
  return { error: named.length > 1 ? `${named.length} rooms are called ${idOrName}: use an id (${named.map((r) => r.id).join(', ')})` : `No room ${idOrName}; the rooms are ${rooms}` };
}

/** What an opening's wall separates, as the house list names things: "Kitchen (room_2) and outdoors". */
export function joins(house: House, wall: Wall): string {
  return wallSides(house, wall)
    .map((id) => {
      const room = house.rooms.find((r) => r.id === id);
      return room ? roomLabel(room) : OUTDOORS;
    })
    .join(' and ');
}

/** What `room` touches, as the house list names things: other rooms as "Name (id)", and "outdoors". */
export function touching(house: House, room: Room): string[] {
  const seen = new Set<Id | null>();
  for (const { sides } of boundaries(house)) {
    if (sides[0] === room.id) seen.add(sides[1]);
    if (sides[1] === room.id) seen.add(sides[0]);
  }
  seen.delete(room.id);
  return [...seen].map((id) => {
    const other = house.rooms.find((r) => r.id === id);
    return other ? roomLabel(other) : OUTDOORS;
  });
}
