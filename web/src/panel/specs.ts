import { FIXTURE_KINDS, ROOM_USAGES, roomPolygon, type House, type SurfaceSlot } from "@housecrafter/domain";
import type { Field } from "./ActionForm";

type Values = Record<string, unknown>;
type Initial = Record<string, unknown>;

const num = (key: string, label: string): Field => ({ key, label, kind: "number" });
const text = (key: string, label: string): Field => ({ key, label, kind: "text" });
const select = (key: string, label: string, values: readonly string[], labels?: string[]): Field => ({
  key,
  label,
  kind: "select",
  options: values.map((value, i) => ({ value, label: labels?.[i] ?? value })),
});

export interface ObjectEntry {
  id: string;
  group: string;
  label: string;
}

export const GROUPS = ["Levels", "Walls", "Rooms", "Doors & windows", "Roofs", "Stairs", "Fixtures"] as const;

export function listObjects(house: House): ObjectEntry[] {
  const level = (id: string) => house.levels.find((l) => l.id === id)?.name ?? id;
  return [
    ...house.levels.map((l) => ({ id: l.id, group: "Levels", label: `${l.name} (${l.elevation} m)` })),
    ...house.walls.map((w) => ({ id: w.id, group: "Walls", label: `${w.id} · ${level(w.levelId)}` })),
    ...house.rooms.map((r) => ({ id: r.id, group: "Rooms", label: `${r.name} · ${r.usage}` })),
    ...house.openings.map((o) => ({ id: o.id, group: "Doors & windows", label: `${o.kind} ${o.id} on ${o.wallId}` })),
    ...house.roofs.map((r) => ({ id: r.id, group: "Roofs", label: `${r.shape} roof ${r.id}` })),
    ...house.stairs.map((s) => ({ id: s.id, group: "Stairs", label: `${s.id} · ${level(s.fromLevelId)} → ${level(s.toLevelId)}` })),
    ...house.fixtures.map((f) => ({ id: f.id, group: "Fixtures", label: `${f.kind} ${f.id}` })),
  ];
}

export interface EditSpec {
  title: string;
  fields: Field[];
  initial: Initial;
  action: string;
  input(v: Values): Values;
  remove: [string, Values];
  slots: { slot: SurfaceSlot; label: string; current: string | undefined }[];
}

const merged = (v: Values, key: string, current: object) => (v[key] ? { [key]: { ...current, ...(v[key] as object) } } : {});

/** The editable fields, update action, delete action and material slots of object `id`. */
export function editSpec(house: House, id: string): EditSpec | null {
  const level = house.levels.find((o) => o.id === id);
  if (level) {
    return {
      title: `Level ${level.name}`,
      fields: [text("name", "Name"), num("elevation", "Elevation (m)"), num("height", "Height (m)")],
      initial: { ...level },
      action: "update_level",
      input: (v) => ({ id, ...v }),
      remove: ["delete_level", { id }],
      slots: [],
    };
  }
  const wall = house.walls.find((o) => o.id === id);
  if (wall) {
    return {
      title: `Wall ${wall.id}`,
      fields: [num("start.x", "Start x"), num("start.z", "Start z"), num("end.x", "End x"), num("end.z", "End z"), num("thickness", "Thickness (m)"), num("height", "Height (m)")],
      initial: { "start.x": wall.start.x, "start.z": wall.start.z, "end.x": wall.end.x, "end.z": wall.end.z, thickness: wall.thickness, height: wall.height },
      action: "update_wall",
      input: (v) => ({ id, ...v, ...merged(v, "start", wall.start), ...merged(v, "end", wall.end) }),
      remove: ["delete_wall", { id }],
      slots: [
        { slot: "wallLeft", label: "Left side", current: wall.materials.left },
        { slot: "wallRight", label: "Right side", current: wall.materials.right },
      ],
    };
  }
  const room = house.rooms.find((o) => o.id === id);
  if (room) {
    return {
      title: `Room ${room.name}`,
      fields: [text("name", "Name"), select("usage", "Usage", ROOM_USAGES)],
      initial: { name: room.name, usage: room.usage },
      action: "update_room",
      input: (v) => ({ id, ...v }),
      remove: ["delete_room", { id }],
      slots: [
        { slot: "roomFloor", label: "Floor", current: room.floorMaterial },
        { slot: "roomCeiling", label: "Ceiling", current: room.ceilingMaterial },
      ],
    };
  }
  const opening = house.openings.find((o) => o.id === id);
  if (opening) {
    const door = opening.kind === "door";
    return {
      title: `${door ? "Door" : "Window"} ${opening.id}`,
      fields: [
        num("offset", "Offset along wall (m)"),
        num("width", "Width (m)"),
        num("height", "Height (m)"),
        ...(door ? [select("hinge", "Hinge", ["left", "right"]), select("swing", "Swing", ["in", "out"])] : [num("sill", "Sill (m)")]),
      ],
      initial: { ...opening },
      action: "update_opening",
      input: (v) => ({ id, ...v }),
      remove: ["delete_opening", { id }],
      slots: [
        { slot: "openingFrame", label: "Frame", current: opening.materials.frame },
        ...(opening.kind === "door" ? [{ slot: "doorLeaf" as const, label: "Leaf", current: opening.materials.leaf }] : []),
      ],
    };
  }
  const roof = house.roofs.find((o) => o.id === id);
  if (roof) {
    return {
      title: `Roof ${roof.id}`,
      fields: [select("shape", "Shape", ["gable", "flat"]), num("pitch", "Pitch (°)"), num("overhang", "Overhang (m)")],
      initial: { ...roof },
      action: "update_roof",
      input: (v) => ({ id, ...v }),
      remove: ["remove_roof", { id }],
      slots: [{ slot: "roof", label: "Roof", current: roof.material }],
    };
  }
  const stair = house.stairs.find((o) => o.id === id);
  if (stair) {
    return {
      title: `Stair ${stair.id}`,
      fields: [num("position.x", "x"), num("position.z", "z"), num("rotation", "Rotation (°)"), num("width", "Width (m)"), num("run", "Run (m)")],
      initial: { "position.x": stair.position.x, "position.z": stair.position.z, rotation: stair.rotation, width: stair.width, run: stair.run },
      action: "update_stair",
      input: (v) => ({ id, ...v, ...merged(v, "position", stair.position) }),
      remove: ["delete_stair", { id }],
      slots: [{ slot: "stair", label: "Stair", current: stair.material }],
    };
  }
  const fixture = house.fixtures.find((o) => o.id === id);
  if (fixture) {
    return {
      title: `${fixture.kind} ${fixture.id}`,
      fields: [
        num("position.x", "x"),
        num("position.z", "z"),
        num("rotation", "Rotation (°)"),
        num("size.width", "Width (m)"),
        num("size.depth", "Depth (m)"),
        num("size.height", "Height (m)"),
      ],
      initial: {
        "position.x": fixture.position.x,
        "position.z": fixture.position.z,
        rotation: fixture.rotation,
        "size.width": fixture.size.width,
        "size.depth": fixture.size.depth,
        "size.height": fixture.size.height,
      },
      action: "update_fixture",
      input: (v) => ({ id, ...v, ...merged(v, "position", fixture.position), ...merged(v, "size", fixture.size) }),
      remove: ["delete_fixture", { id }],
      slots: [{ slot: "fixture", label: "Surface", current: fixture.material }],
    };
  }
  return null;
}

export interface CreateSpec {
  label: string;
  action: string;
  fields: Field[];
  initial: Initial;
  input?(v: Values): Values;
}

/** The add forms, with defaults taken from the house and the current selection. */
export function createSpecs(house: House, selectedId: string | null): CreateSpec[] {
  const levelIds = house.levels.map((l) => l.id);
  const levelNames = house.levels.map((l) => l.name);
  const selectedLevel =
    house.levels.find((l) => l.id === selectedId)?.id ??
    house.rooms.find((r) => r.id === selectedId)?.levelId ??
    house.walls.find((w) => w.id === selectedId)?.levelId ??
    levelIds[0];
  const wallIds = house.walls.map((w) => w.id);
  const wall = house.walls.find((w) => w.id === selectedId)?.id ?? wallIds[0];
  const roomIds = house.rooms.map((r) => r.id);
  const room = house.rooms.find((r) => r.id === selectedId) ?? house.rooms[0];
  const centre = room ? centroid(roomPolygon(house, room)) : { x: 0, z: 0 };
  const specs: CreateSpec[] = [
    { label: "Level", action: "add_level", fields: [text("name", "Name"), num("height", "Height (m)")], initial: { name: `Level ${house.levels.length + 1}`, height: 3 } },
    {
      label: "Room (rectangle)",
      action: "add_room",
      fields: [
        select("levelId", "Level", levelIds, levelNames),
        text("name", "Name"),
        select("usage", "Usage", ROOM_USAGES),
        num("rect.x", "x"),
        num("rect.z", "z"),
        num("rect.width", "Width (m)"),
        num("rect.depth", "Depth (m)"),
      ],
      initial: { levelId: selectedLevel, name: `Room ${house.rooms.length + 1}`, usage: "living", "rect.x": 0, "rect.z": 0, "rect.width": 4, "rect.depth": 3 },
    },
    {
      label: "Wall",
      action: "add_wall",
      fields: [select("levelId", "Level", levelIds, levelNames), num("start.x", "Start x"), num("start.z", "Start z"), num("end.x", "End x"), num("end.z", "End z")],
      initial: { levelId: selectedLevel, "start.x": 0, "start.z": -2, "end.x": 4, "end.z": -2 },
    },
    {
      label: "Door",
      action: "add_door",
      fields: [select("wallId", "Wall", wallIds), num("offset", "Offset (m)"), num("width", "Width (m)"), num("height", "Height (m)")],
      initial: { wallId: wall, offset: 0.5, width: 0.9, height: 2.1 },
    },
    {
      label: "Window",
      action: "add_window",
      fields: [select("wallId", "Wall", wallIds), num("offset", "Offset (m)"), num("width", "Width (m)"), num("height", "Height (m)"), num("sill", "Sill (m)")],
      initial: { wallId: wall, offset: 1, width: 1.2, height: 1.2, sill: 0.9 },
    },
    {
      label: "Roof",
      action: "set_roof",
      fields: [select("shape", "Shape", ["gable", "flat"]), num("overhang", "Overhang (m)")],
      initial: { shape: "gable", overhang: 0.3 },
    },
    {
      label: "Stair",
      action: "add_stair",
      fields: [select("fromLevelId", "From level", levelIds, levelNames), num("position.x", "x"), num("position.z", "z"), num("rotation", "Rotation (°)"), num("width", "Width (m)"), num("run", "Run (m)")],
      initial: { fromLevelId: levelIds[0], "position.x": centre.x, "position.z": centre.z - 1.5, rotation: 0, width: 0.9, run: 3 },
    },
    {
      label: "Fixture",
      action: "add_fixture",
      fields: [select("roomId", "Room", roomIds), select("kind", "Kind", FIXTURE_KINDS), num("position.x", "x"), num("position.z", "z"), num("rotation", "Rotation (°)")],
      initial: { roomId: room?.id, kind: "countertop", "position.x": centre.x, "position.z": centre.z, rotation: 0 },
    },
  ];
  return specs;
}

function centroid(poly: { x: number; z: number }[] | null) {
  if (!poly?.length) return { x: 0, z: 0 };
  const r = (n: number) => Math.round(n * 100) / 100;
  return { x: r(poly.reduce((s, p) => s + p.x, 0) / poly.length), z: r(poly.reduce((s, p) => s + p.z, 0) / poly.length) };
}
