import type { House, Wall } from "@housecrafter/domain";

const wall = (id: string, x0: number, z0: number, x1: number, z1: number, thickness = 0.2): Wall => ({
  id,
  levelId: "level_1",
  start: { x: x0, z: z0 },
  end: { x: x1, z: z1 },
  thickness,
  height: 2.7,
  materials: {},
});

/** Two 4 × 4 m rooms side by side (x 0–8, z 0–4) with an inner door, plus `extra` merged in. */
export function twoRooms(extra: Partial<House> = {}): House {
  return {
    schemaVersion: 1,
    levels: [{ id: "level_1", name: "Ground floor", elevation: 0, height: 3 }],
    walls: [
      wall("wall_1", 0, 0, 4, 0),
      wall("wall_2", 4, 0, 8, 0),
      wall("wall_3", 8, 0, 8, 4),
      wall("wall_4", 8, 4, 4, 4),
      wall("wall_5", 4, 4, 0, 4),
      wall("wall_6", 0, 4, 0, 0),
      wall("wall_7", 4, 0, 4, 4, 0.12),
    ],
    rooms: [
      { id: "room_1", levelId: "level_1", name: "Living room", usage: "living", wallIds: ["wall_1", "wall_7", "wall_5", "wall_6"] },
      { id: "room_2", levelId: "level_1", name: "Kitchen", usage: "kitchen", wallIds: ["wall_2", "wall_3", "wall_4", "wall_7"] },
    ],
    openings: [{ id: "inner_door", kind: "door", wallId: "wall_7", offset: 1.5, width: 0.9, height: 2.1, hinge: "left", swing: "in", materials: {} }],
    roofs: [],
    stairs: [],
    fixtures: [],
    columns: [],
    railings: [],
    chimneys: [],
    ...extra,
  } as House;
}

/** `twoRooms` with a front door in the living room's +z wall (centre x 2.05) and a countertop turned 90° in the kitchen. */
export function frontDoorHouse(): House {
  const h = twoRooms();
  return {
    ...h,
    openings: [...h.openings, { id: "front_door", kind: "door", wallId: "wall_5", offset: 1.5, width: 0.9, height: 2.1, hinge: "left", swing: "in", materials: {} }],
    fixtures: [{ id: "fixture_1", roomId: "room_2", kind: "countertop", position: { x: 6, z: 2.5 }, rotation: 90, size: { width: 2, depth: 0.6, height: 0.9 } }],
    stairs: [{ id: "stair_1", fromLevelId: "level_1", toLevelId: "level_1", position: { x: 1, z: 0.5 }, rotation: 0, width: 1, run: 2 }],
  } as House;
}
