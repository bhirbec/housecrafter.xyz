import { RAILING_KINDS, ROOF_SHAPES, ROOM_USAGES, roomPolygon, type House, type Point2, type SurfaceSlot, type Wall } from "@housecrafter/domain";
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

export const GROUPS = ["Levels", "Rooms", "Walls", "Doors & windows", "Roof", "Stairs & railings", "Fixtures", "Columns"] as const;

const FIXTURE_NAMES: Record<string, string> = { wc: "WC" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const metres = (v: number) => `${Number(v.toFixed(2))} m`;
const length = (a: Point2, b: Point2) => Math.hypot(b.x - a.x, b.z - a.z);
export const fixtureName = (kind: string) => FIXTURE_NAMES[kind] ?? cap(kind);

export function listObjects(house: House): ObjectEntry[] {
  const level = (id: string) => house.levels.find((l) => l.id === id)?.name ?? id;
  return [
    ...house.levels.map((l) => ({ id: l.id, group: "Levels", label: `${l.name} · ${metres(l.elevation)}` })),
    ...house.rooms.map((r) => ({ id: r.id, group: "Rooms", label: `${r.name} · ${r.usage}` })),
    ...house.walls.map((w) => ({ id: w.id, group: "Walls", label: `${w.id} · ${metres(length(w.start, w.end))} · ${level(w.levelId)}` })),
    ...house.openings.map((o) => ({ id: o.id, group: "Doors & windows", label: `${cap(o.kind)} ${o.id} · ${o.wallId}` })),
    ...house.roofs.map((r) => ({ id: r.id, group: "Roof", label: `${cap(r.shape)} roof` })),
    ...house.chimneys.map((c) => ({ id: c.id, group: "Roof", label: `Chimney ${c.id}` })),
    ...house.stairs.map((s) => ({ id: s.id, group: "Stairs & railings", label: `Stair ${s.id} · ${level(s.fromLevelId)} → ${level(s.toLevelId)}` })),
    ...house.railings.map((r) => ({ id: r.id, group: "Stairs & railings", label: `${cap(r.kind)} ${r.id} · ${metres(length(r.start, r.end))}` })),
    ...house.fixtures.map((f) => ({ id: f.id, group: "Fixtures", label: `${fixtureName(f.kind)} ${f.id}` })),
    ...house.columns.map((c) => ({ id: c.id, group: "Columns", label: `${cap(c.shape)} column ${c.id}` })),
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

function inside(p: Point2, poly: Point2[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) hit = !hit;
  }
  return hit;
}

function area(poly: Point2[]): number {
  let sum = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) sum += poly[j]!.x * poly[i]!.z - poly[j]!.z * poly[i]!.x;
  return Math.abs(sum) / 2;
}

/** What each face of a wall looks onto: the room it faces, or outdoors. */
export function wallFaceLabels(house: House, wall: Wall): { left: string; right: string } {
  const len = length(wall.start, wall.end) || 1;
  const [dx, dz] = [(wall.end.x - wall.start.x) / len, (wall.end.z - wall.start.z) / len];
  const mid = { x: (wall.start.x + wall.end.x) / 2, z: (wall.start.z + wall.end.z) / 2 };
  const reach = wall.thickness / 2 + 0.25;
  const faces = (sign: number) => {
    // Left, walking start → end with Y up, is (dz, -dx).
    const probe = { x: mid.x + dz * reach * sign, z: mid.z - dx * reach * sign };
    // Where saved rooms overlap, the smallest one is the room the face is really in.
    const rooms = house.rooms
      .filter((r) => r.levelId === wall.levelId)
      .flatMap((r) => {
        const poly = roomPolygon(house, r);
        return poly && inside(probe, poly) ? [{ name: r.name, size: area(poly) }] : [];
      });
    return rooms.length ? rooms.sort((a, b) => a.size - b.size)[0]!.name : null;
  };
  const [l, r] = [faces(1), faces(-1)];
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
    const faces = wallFaceLabels(house, wall);
    return {
      title: `Wall ${wall.id}`,
      fields: [num("start.x", "Start x (m)"), num("start.z", "Start z (m)"), num("end.x", "End x (m)"), num("end.z", "End z (m)"), num("thickness", "Thickness (m)"), num("height", "Height (m)")],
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
        num("offset", "From wall start (m)"),
        num("width", "Width (m)"),
        num("height", "Height (m)"),
        ...(door ? [select("hinge", "Hinge", ["left", "right"]), select("swing", "Opens", ["in", "out"], ["to the wall’s left", "to the wall’s right"])] : [num("sill", "Sill height (m)")]),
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
      fields: [select("shape", "Shape", ROOF_SHAPES, ["Flat", "Gable", "Hip"]), num("pitch", "Pitch (°)"), num("overhang", "Overhang (m)")],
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
      fields: [num("position.x", "x (m)"), num("position.z", "z (m)"), num("rotation", "Rotation (°)"), num("width", "Width (m)"), num("run", "Run (m)")],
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
        num("position.x", "x (m)"),
        num("position.z", "z (m)"),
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
      slots: [{ slot: "fixture", label: fixture.kind === "countertop" || fixture.kind === "sink" ? "Worktop" : "Finish", current: fixture.material, kind: fixture.kind }],
    };
  }
  const column = house.columns.find((o) => o.id === id);
  if (column) {
    return {
      title: `Column ${column.id}`,
      fields: [num("position.x", "x (m)"), num("position.z", "z (m)"), select("shape", "Shape", ["square", "round"], ["Square", "Round"]), num("size", "Size (m)"), num("height", "Height (m)")],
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
      fields: [select("kind", "Kind", RAILING_KINDS, ["Guardrail", "Fence"]), num("start.x", "Start x (m)"), num("start.z", "Start z (m)"), num("end.x", "End x (m)"), num("end.z", "End z (m)"), num("height", "Height (m)")],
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
      fields: [num("position.x", "x (m)"), num("position.z", "z (m)"), num("width", "Width (m)"), num("depth", "Depth (m)"), num("height", "Height above walls (m)")],
      initial: { "position.x": chimney.position.x, "position.z": chimney.position.z, width: chimney.width, depth: chimney.depth, height: chimney.height },
      action: "update_chimney",
      input: (v) => ({ id, ...v, ...merged(v, "position", chimney.position) }),
      remove: ["delete_chimney", { id }],
      slots: [{ slot: "chimney", label: "Stack", current: chimney.material }],
    };
  }
  return null;
}
