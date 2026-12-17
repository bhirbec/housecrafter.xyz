// Questions the cases ask of a finished house, answered from the model alone.
import { wallSides, type Door, type House, type Id, type Opening, type Room, type RoomUsage, type Wall, type Window } from '@housecrafter/domain';

export const roomsOf = (house: House, usage: RoomUsage): Room[] => house.rooms.filter((r) => r.usage === usage);

export function roomNamed(house: House, name: RegExp): Room | undefined {
  return house.rooms.find((r) => name.test(r.name));
}

/** Each opening with its wall and the rooms either side of that wall (null: outdoors). */
function placed(house: House): { opening: Opening; wall: Wall; sides: [Id | null, Id | null] }[] {
  return house.openings.flatMap((opening) => {
    const wall = house.walls.find((w) => w.id === opening.wallId);
    return wall ? [{ opening, wall, sides: wallSides(house, wall) }] : [];
  });
}

export function doorsBetween(house: House, a: Room, b: Room): Door[] {
  return placed(house)
    .filter((p) => p.opening.kind === 'door' && p.sides.includes(a.id) && p.sides.includes(b.id))
    .map((p) => p.opening as Door);
}

/** Doors from outdoors into a room. */
export function entryDoors(house: House): Door[] {
  return placed(house)
    .filter((p) => p.opening.kind === 'door' && (p.sides[0] === null) !== (p.sides[1] === null))
    .map((p) => p.opening as Door);
}

/** Windows of `room` in a wall that has outdoors on its other side. */
export function windowsOf(house: House, room: Room): Window[] {
  return placed(house)
    .filter((p) => p.opening.kind === 'window' && p.sides.includes(room.id) && p.sides.includes(null))
    .map((p) => p.opening as Window);
}

/** The material of every wall face that looks outdoors (undefined: never set). */
export function facadeMaterials(house: House): (string | undefined)[] {
  return house.walls.flatMap((wall) => {
    const [left, right] = wallSides(house, wall);
    if ((left === null) === (right === null)) return [];
    return [left === null ? wall.materials.left : wall.materials.right];
  });
}

/** The material of every wall face that looks into `room`. */
export function roomWallMaterials(house: House, room: Room): (string | undefined)[] {
  return room.wallIds.flatMap((id) => {
    const wall = house.walls.find((w) => w.id === id);
    if (!wall) return [];
    const [left, right] = wallSides(house, wall);
    return [...(left === room.id ? [wall.materials.left] : []), ...(right === room.id ? [wall.materials.right] : [])];
  });
}
