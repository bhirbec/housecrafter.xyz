import { RAILING_KINDS, ROOF_SHAPES, ROOM_USAGES, wallSides, type House, type Point2, type SurfaceSlot, type Wall } from "@housecrafter/domain";
import type { Field } from "./ActionForm";

type Values = Record<string, unknown>;
type Initial = Record<string, unknown>;

const num = (key: string, label: string, unit = "m"): Field => ({ key, label, kind: "number", unit });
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
  /** Name and detail in one line, for a select. */
  label: string;
  name: string;
  meta: string;
  icon: string;
}

export const GROUPS = ["Levels", "Rooms", "Walls", "Doors & windows", "Roof", "Stairs & railings", "Fixtures", "Columns"] as const;

const FIXTURE_NAMES: Record<string, string> = { wc: "WC" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const metres = (v: number) => `${Number(v.toFixed(2))} m`;
const length = (a: Point2, b: Point2) => Math.hypot(b.x - a.x, b.z - a.z);
export const fixtureName = (kind: string) => FIXTURE_NAMES[kind] ?? cap(kind);

const KITCHEN = new Set(["countertop", "sink", "cabinet"]);

export function listObjects(house: House): ObjectEntry[] {
  const level = (id: string) => house.levels.find((l) => l.id === id)?.name ?? id;
  const entry = (id: string, group: string, icon: string, name: string, meta: string): ObjectEntry => ({ id, group, icon, name, meta, label: `${name} · ${meta}` });
  return [
    ...house.levels.map((l) => entry(l.id, "Levels", "level", l.name, metres(l.elevation))),
    ...house.rooms.map((r) => entry(r.id, "Rooms", "room", r.name, r.usage)),
    ...house.walls.map((w) => entry(w.id, "Walls", "wall", w.id, `${metres(length(w.start, w.end))} · ${level(w.levelId)}`)),
    ...house.openings.map((o) => entry(o.id, "Doors & windows", o.kind, `${cap(o.kind)} ${o.id}`, `${metres(o.width)} · ${o.wallId}`)),
    ...house.roofs.map((r) => entry(r.id, "Roof", "add-roof", `${cap(r.shape)} roof`, `${r.pitch}°`)),
    ...house.chimneys.map((c) => entry(c.id, "Roof", "add-roof", `Chimney ${c.id}`, `${metres(c.width)} × ${metres(c.depth)}`)),
    ...house.stairs.map((s) => entry(s.id, "Stairs & railings", "add-stairs", `Stair ${s.id}`, `${level(s.fromLevelId)} → ${level(s.toLevelId)}`)),
    ...house.railings.map((r) => entry(r.id, "Stairs & railings", "railing", `${cap(r.kind)} ${r.id}`, metres(length(r.start, r.end)))),
    ...house.fixtures.map((f) => entry(f.id, "Fixtures", KITCHEN.has(f.kind) ? "add-kitchen" : "add-bathroom", `${fixtureName(f.kind)} ${f.id}`, house.rooms.find((r) => r.id === f.roomId)?.name ?? "")),
    ...house.columns.map((c) => entry(c.id, "Columns", "column", `${cap(c.shape)} column ${c.id}`, metres(c.height))),
  ];
}

export interface SurfaceSpec {
  slot: SurfaceSlot;
  label: string;
  current: string | undefined;
  /** The fixture's or railing's kind, where the default material depends on it. */
  kind?: string;
}

export interface EditSpec {
  title: string;
  fields: Field[];
  initial: Initial;
  action: string;
  input(v: Values): Values;
  remove: [string, Values];
  slots: SurfaceSpec[];
}

const merged = (v: Values, key: string, current: object) => (v[key] ? { [key]: { ...current, ...(v[key] as object) } } : {});

/** What each face of a wall looks onto: the room it faces, or outdoors. */
export function wallFaceLabels(house: House, wall: Wall): { left: string; right: string } {
  const [l, r] = wallSides(house, wall).map((id) => house.rooms.find((room) => room.id === id)?.name ?? null);
  if (l && r) return { left: `${l} side`, right: `${r} side` };
  if (!l && !r) return { left: "Left face", right: "Right face" };
  return { left: l ? `Inside face · ${l}` : "Outside face", right: r ? `Inside face · ${r}` : "Outside face" };
}

/** The editable fields, update action, delete action and material surfaces of object `id`. */
export function editSpec(house: House, id: string): EditSpec | null {
  const level = house.levels.find((o) => o.id === id);
  if (level) {
    return {
      title: `Level · ${level.name}`,
      fields: [text("name", "Name"), num("elevation", "Elevation"), num("height", "Height")],
      initial: { ...level },
      action: "update_level",
      input: (v) => ({ id, ...v }),
      remove: ["delete_level", { id }],
      slots: [],
    };
  }
  const wall = house.walls.find((o) => o.id === id);
  if (wall) {
    const faces = wallFaceLabels(house, wall);
    return {
      title: `Wall ${wall.id}`,
      fields: [num("start.x", "Start x"), num("start.z", "Start z"), num("end.x", "End x"), num("end.z", "End z"), num("thickness", "Thickness"), num("height", "Height")],
      initial: { "start.x": wall.start.x, "start.z": wall.start.z, "end.x": wall.end.x, "end.z": wall.end.z, thickness: wall.thickness, height: wall.height },
      action: "update_wall",
      input: (v) => ({ id, ...v, ...merged(v, "start", wall.start), ...merged(v, "end", wall.end) }),
      remove: ["delete_wall", { id }],
      slots: [
        { slot: "wallLeft", label: faces.left, current: wall.materials.left },
        { slot: "wallRight", label: faces.right, current: wall.materials.right },
      ],
    };
  }
  const room = house.rooms.find((o) => o.id === id);
  if (room) {
    return {
      title: `Room · ${room.name}`,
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
      title: `${door ? "Door" : "Window"} ${opening.id} · ${opening.wallId}`,
      fields: [
        num("offset", "From wall start"),
        num("width", "Width"),
        num("height", "Height"),
        ...(door ? [select("hinge", "Hinge", ["left", "right"]), select("swing", "Opens", ["in", "out"], ["to the wall’s left", "to the wall’s right"])] : [num("sill", "Sill height")]),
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
      title: `${cap(roof.shape)} roof`,
      fields: [select("shape", "Shape", ROOF_SHAPES, ["Flat", "Gable", "Hip"]), num("pitch", "Pitch", "°"), num("overhang", "Overhang")],
      initial: { ...roof },
      action: "update_roof",
      input: (v) => ({ id, ...v }),
      remove: ["remove_roof", { id }],
      slots: [{ slot: "roof", label: "Roof covering", current: roof.material }],
    };
  }
  const stair = house.stairs.find((o) => o.id === id);
  if (stair) {
    return {
      title: `Stair ${stair.id}`,
      fields: [num("position.x", "x"), num("position.z", "z"), num("rotation", "Rotation", "°"), num("width", "Width"), num("run", "Run")],
      initial: { "position.x": stair.position.x, "position.z": stair.position.z, rotation: stair.rotation, width: stair.width, run: stair.run },
      action: "update_stair",
      input: (v) => ({ id, ...v, ...merged(v, "position", stair.position) }),
      remove: ["delete_stair", { id }],
      slots: [{ slot: "stair", label: "Treads", current: stair.material }],
    };
  }
  const fixture = house.fixtures.find((o) => o.id === id);
  if (fixture) {
    return {
      title: `${fixtureName(fixture.kind)} ${fixture.id}`,
      fields: [
        num("position.x", "x"),
        num("position.z", "z"),
        num("rotation", "Rotation", "°"),
        num("size.width", "Width"),
        num("size.depth", "Depth"),
        num("size.height", "Height"),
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
      slots: [{ slot: "fixture", label: fixture.kind === "countertop" || fixture.kind === "sink" ? "Worktop" : "Finish", current: fixture.material, kind: fixture.kind }],
    };
  }
  const column = house.columns.find((o) => o.id === id);
  if (column) {
    return {
      title: `Column ${column.id}`,
      fields: [num("position.x", "x"), num("position.z", "z"), select("shape", "Shape", ["square", "round"], ["Square", "Round"]), num("size", "Size"), num("height", "Height")],
      initial: { "position.x": column.position.x, "position.z": column.position.z, shape: column.shape, size: column.size, height: column.height },
      action: "update_column",
      input: (v) => ({ id, ...v, ...merged(v, "position", column.position) }),
      remove: ["delete_column", { id }],
      slots: [{ slot: "column", label: "Finish", current: column.material }],
    };
  }
  const railing = house.railings.find((o) => o.id === id);
  if (railing) {
    return {
      title: `${cap(railing.kind)} ${railing.id}`,
      fields: [select("kind", "Kind", RAILING_KINDS, ["Guardrail", "Fence"]), num("start.x", "Start x"), num("start.z", "Start z"), num("end.x", "End x"), num("end.z", "End z"), num("height", "Height")],
      initial: { kind: railing.kind, "start.x": railing.start.x, "start.z": railing.start.z, "end.x": railing.end.x, "end.z": railing.end.z, height: railing.height },
      action: "update_railing",
      input: (v) => ({ id, ...v, ...merged(v, "start", railing.start), ...merged(v, "end", railing.end) }),
      remove: ["delete_railing", { id }],
      slots: [{ slot: "railing", label: "Finish", current: railing.material, kind: railing.kind }],
    };
  }
  const chimney = house.chimneys.find((o) => o.id === id);
  if (chimney) {
    return {
      title: `Chimney ${chimney.id}`,
      fields: [num("position.x", "x"), num("position.z", "z"), num("width", "Width"), num("depth", "Depth"), num("height", "Above walls")],
      initial: { "position.x": chimney.position.x, "position.z": chimney.position.z, width: chimney.width, depth: chimney.depth, height: chimney.height },
      action: "update_chimney",
      input: (v) => ({ id, ...v, ...merged(v, "position", chimney.position) }),
      remove: ["delete_chimney", { id }],
      slots: [{ slot: "chimney", label: "Stack", current: chimney.material }],
    };
  }
  return null;
}
