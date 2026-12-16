import {
  FIXTURE_SIZES,
  designWarnings,
  nearestOpeningOffset,
  roofFootprint,
  roomPolygon,
  type ActionResult,
  type FixtureKind,
  type House,
  type Point2,
  type RoomUsage,
  type Wall,
} from "@housecrafter/domain";

export interface AddEntry {
  id: string;
  label: string;
  /** What picking it does, in a few words. */
  hint: string;
}

export interface AddGroup {
  id: string;
  label: string;
  entries: AddEntry[];
}

/** Everything the launcher can add, by category. Each entry runs one `add_*` (or `set_roof`) action. */
export const ADD_GROUPS: AddGroup[] = [
  {
    id: "structure",
    label: "Structure",
    entries: [
      { id: "room", label: "Room", hint: "4 × 3 m, walls included" },
      { id: "wall", label: "Wall", hint: "4 m, free-standing" },
      { id: "column", label: "Column", hint: "Free-standing post" },
      { id: "level", label: "Level", hint: "A storey on top" },
    ],
  },
  {
    id: "openings",
    label: "Doors & windows",
    entries: [
      { id: "door", label: "Door", hint: "Cut into a wall" },
      { id: "window", label: "Window", hint: "Cut into a wall" },
    ],
  },
  {
    id: "roof",
    label: "Roof",
    entries: [
      { id: "roof-gable", label: "Gable roof", hint: "Two slopes" },
      { id: "roof-hip", label: "Hip roof", hint: "Four slopes" },
      { id: "roof-flat", label: "Flat roof", hint: "A slab" },
      { id: "chimney", label: "Chimney", hint: "Through the roof" },
    ],
  },
  {
    id: "stairs",
    label: "Stairs & railings",
    entries: [
      { id: "stair", label: "Stair", hint: "Up to the next level" },
      { id: "guardrail", label: "Guardrail", hint: "3 m, with balusters" },
      { id: "fence", label: "Fence", hint: "4 m, timber boards" },
    ],
  },
  {
    id: "kitchen",
    label: "Kitchen",
    entries: [
      { id: "countertop", label: "Countertop", hint: "Base unit, worktop" },
      { id: "sink", label: "Sink", hint: "Sink unit" },
      { id: "cabinet", label: "Cabinet", hint: "Tall built-in" },
    ],
  },
  {
    id: "bathroom",
    label: "Bathroom",
    entries: [
      { id: "washbasin", label: "Washbasin", hint: "On a pedestal" },
      { id: "shower", label: "Shower", hint: "Tray and glass" },
      { id: "bathtub", label: "Bathtub", hint: "1.7 m" },
      { id: "wc", label: "WC", hint: "Close-coupled" },
    ],
  },
];

export interface AddContext {
  house: House;
  /** The selected object, which decides the wall, room or level a new object goes to. */
  selectedId: string | null;
  /** The ground point at the middle of the view, so a new object lands in sight. */
  centre: Point2;
  /** `store.preview`: what an action would answer, without touching the house. */
  attempt(action: string, input: unknown): ActionResult;
}

export type AddPlan =
  | { kind: "run"; action: string; input: unknown }
  /** The entry needs a wall or a room the selection does not name: the person picks one. */
  | { kind: "pick"; type: "wall" | "room"; prompt: string }
  | { kind: "error"; message: string };

const KITCHEN = new Set(["countertop", "sink", "cabinet"]);
const FIXTURES = new Set<string>(["countertop", "sink", "cabinet", "washbasin", "shower", "bathtub", "wc"]);
const round = (v: number, step = 0.5) => Math.round(Math.round(v / step) * step * 1e4) / 1e4;

function levelOf(house: House, id: string | null): string {
  return (
    house.levels.find((l) => l.id === id)?.id ??
    house.rooms.find((r) => r.id === id)?.levelId ??
    house.walls.find((w) => w.id === id)?.levelId ??
    [...house.levels].sort((a, b) => a.elevation - b.elevation)[0]!.id
  );
}

/** The first input `attempt` accepts, else the first one, so its refusal is what the person reads. */
function firstAccepted(ctx: AddContext, action: string, inputs: unknown[], extra: (r: ActionResult & { ok: true }) => boolean = () => true): AddPlan {
  for (const input of inputs) {
    const r = ctx.attempt(action, input);
    if (r.ok && extra(r)) return { kind: "run", action, input };
  }
  return { kind: "run", action, input: inputs[0] };
}

function wallOfSelection(house: House, id: string | null): Wall | undefined {
  const wallId = house.openings.find((o) => o.id === id)?.wallId ?? id;
  return house.walls.find((w) => w.id === wallId);
}

/** A door or window on `wall`, as near as it fits to `point` (or to the wall's middle). */
export function openingOn(house: House, kind: "door" | "window", wall: Wall, point?: Point2): AddPlan {
  const width = kind === "door" ? 0.9 : 1.2;
  const len = Math.hypot(wall.end.x - wall.start.x, wall.end.z - wall.start.z);
  const along = point ? ((point.x - wall.start.x) * (wall.end.x - wall.start.x) + (point.z - wall.start.z) * (wall.end.z - wall.start.z)) / len : len / 2;
  const wanted = round(along - width / 2, 0.05);
  // No room on the wall: send what was asked, and the action says why it does not fit.
  const offset = nearestOpeningOffset(house, wall, width, wanted) ?? Math.max(0, wanted);
  return { kind: "run", action: kind === "door" ? "add_door" : "add_window", input: { wallId: wall.id, offset } };
}

/** Fixture positions with their back against each wall of `roomId`, the nearest to `near` first. */
function againstWalls(house: House, roomId: string, kind: FixtureKind, near: Point2): unknown[] {
  const room = house.rooms.find((r) => r.id === roomId);
  const poly = room && roomPolygon(house, room);
  if (!room || !poly) return [];
  const size = FIXTURE_SIZES[kind];
  const cx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
  const cz = poly.reduce((s, p) => s + p.z, 0) / poly.length;
  const out: { input: unknown; d: number }[] = [];
  for (const wallId of room.wallIds) {
    const wall = house.walls.find((w) => w.id === wallId);
    if (!wall) continue;
    const len = Math.hypot(wall.end.x - wall.start.x, wall.end.z - wall.start.z);
    const u = { x: (wall.end.x - wall.start.x) / len, z: (wall.end.z - wall.start.z) / len };
    // The wall's normal that points into the room.
    let n = { x: -u.z, z: u.x };
    const mid = { x: (wall.start.x + wall.end.x) / 2, z: (wall.start.z + wall.end.z) / 2 };
    if ((cx - mid.x) * n.x + (cz - mid.z) * n.z < 0) n = { x: -n.x, z: -n.z };
    const inset = wall.thickness / 2 + size.depth / 2 + 0.02;
    const doors = house.openings.filter((o) => o.wallId === wall.id && o.kind === "door");
    for (let a = size.width / 2 + 0.3; a <= len - size.width / 2 - 0.3 + 1e-6; a += 0.25) {
      // Not in front of a door of this wall.
      if (doors.some((o) => a + size.width / 2 > o.offset - 0.1 && a - size.width / 2 < o.offset + o.width + 0.1)) continue;
      const position = { x: round(wall.start.x + u.x * a + n.x * inset, 0.01), z: round(wall.start.z + u.z * a + n.z * inset, 0.01) };
      // Three.js turns local +z (the fixture's front) to (sin θ, cos θ): face it into the room.
      const rotation = (Math.round((Math.atan2(n.x, n.z) * 180) / Math.PI) + 360) % 360;
      out.push({ input: { roomId, kind, position, rotation }, d: Math.hypot(position.x - near.x, position.z - near.z) });
    }
  }
  return out.sort((p, q) => p.d - q.d).map((p) => p.input);
}

function roomFor(house: House, kind: string, selectedId: string | null, centre: Point2): string | undefined {
  const usage: RoomUsage = KITCHEN.has(kind) ? "kitchen" : "bathroom";
  const selected = house.rooms.find((r) => r.id === selectedId)?.id ?? house.fixtures.find((f) => f.id === selectedId)?.roomId;
  return (
    selected ??
    house.rooms.find((r) => r.usage === usage)?.id ??
    house.rooms.find((r) => (roomPolygon(house, r) ?? []).length > 0 && inPolygon(centre, roomPolygon(house, r)!))?.id ??
    house.rooms[0]?.id
  );
}

function inPolygon(p: Point2, poly: Point2[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) hit = !hit;
  }
  return hit;
}

/** A fixture of `kind` in `roomId`: against a wall where it fits, else at the room's middle so the action explains. */
export function fixtureIn(ctx: AddContext, kind: FixtureKind, roomId: string, near: Point2 = ctx.centre): AddPlan {
  const room = ctx.house.rooms.find((r) => r.id === roomId);
  const poly = (room && roomPolygon(ctx.house, room)) ?? [];
  const middle = poly.length
    ? { x: round(poly.reduce((s, p) => s + p.x, 0) / poly.length, 0.05), z: round(poly.reduce((s, p) => s + p.z, 0) / poly.length, 0.05) }
    : ctx.centre;
  return firstAccepted(ctx, "add_fixture", [...againstWalls(ctx.house, roomId, kind, near), { roomId, kind, position: middle }]);
}

/** What picking launcher entry `entryId` does with sensible defaults, in view and on the selection where it has one. */
export function planAdd(entryId: string, ctx: AddContext): AddPlan {
  const { house, selectedId } = ctx;
  const c = { x: round(ctx.centre.x), z: round(ctx.centre.z) };
  const levelId = levelOf(house, selectedId);

  if (FIXTURES.has(entryId)) {
    if (house.rooms.length === 0) return { kind: "error", message: "Add a room first: fixtures stand inside a room." };
    const roomId = roomFor(house, entryId, selectedId, ctx.centre);
    return roomId ? fixtureIn(ctx, entryId as FixtureKind, roomId) : { kind: "pick", type: "room", prompt: "Pick the room it goes in" };
  }

  switch (entryId) {
    case "room": {
      const [w, d] = [4, 3];
      const walls = house.walls.filter((x) => x.levelId === levelId);
      const rects = [{ x: c.x - w / 2, z: c.z - d / 2 }];
      if (walls.length) {
        const xs = walls.flatMap((x) => [x.start.x, x.end.x]);
        const zs = walls.flatMap((x) => [x.start.z, x.end.z]);
        const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
        // Against each side of what is built, sharing its wall; the side nearest the view first.
        const sides = [{ x: x1, z: z0 }, { x: x0, z: z1 }, { x: x0 - w, z: z0 }, { x: x0, z: z0 - d }];
        sides.sort((a, b) => Math.hypot(a.x + w / 2 - c.x, a.z + d / 2 - c.z) - Math.hypot(b.x + w / 2 - c.x, b.z + d / 2 - c.z));
        rects.push(...sides);
      }
      const before = designWarnings(house).filter((x) => x.kind === "room_overlap").length;
      const inputs = rects.map((r) => ({ levelId, name: `Room ${house.rooms.length + 1}`, usage: "other", rect: { ...r, width: w, depth: d } }));
      // A room dropped onto another is valid but useless: prefer the first spot that overlaps nothing.
      return firstAccepted(ctx, "add_room", inputs, (r) => designWarnings(r.state).filter((x) => x.kind === "room_overlap").length <= before);
    }
    case "wall":
      return firstAccepted(ctx, "add_wall", [0, 1, -1, 2, -2, 3].map((dz) => ({ levelId, start: { x: c.x - 2, z: c.z + dz }, end: { x: c.x + 2, z: c.z + dz } })));
    case "column": {
      // Out from the view's centre in rings, until it stands clear of the walls.
      const around = [[0, 0], [0.5, 0], [0, 0.5], [-0.5, 0], [0, -0.5], [0.5, 0.5], [-0.5, -0.5], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1]];
      return firstAccepted(ctx, "add_column", around.map(([dx, dz]) => ({ levelId, position: { x: c.x + dx!, z: c.z + dz! } })));
    }
    case "level":
      return { kind: "run", action: "add_level", input: {} };
    case "door":
    case "window": {
      const wall = wallOfSelection(house, selectedId);
      if (wall) return openingOn(house, entryId, wall);
      if (house.walls.length === 0) return { kind: "error", message: `Add a wall or a room first: a ${entryId} is cut into a wall.` };
      return { kind: "pick", type: "wall", prompt: `Pick the wall for the ${entryId}` };
    }
    case "roof-gable":
    case "roof-hip":
    case "roof-flat":
      return { kind: "run", action: "set_roof", input: { shape: entryId.slice(5) } };
    case "chimney": {
      const roof = house.roofs[0];
      const fp = roof && roofFootprint(house, roof.levelId, 0);
      if (!fp) return { kind: "run", action: "add_chimney", input: { position: c } };
      // A third of the way along and off the ridge, where a stack usually comes out.
      const at = (t: number, s: number) => ({ x: round(fp.x0 + (fp.x1 - fp.x0) * t, 0.1), z: round(fp.z0 + (fp.z1 - fp.z0) * s, 0.1) });
      return firstAccepted(ctx, "add_chimney", [at(0.3, 0.35), at(0.7, 0.35), at(0.5, 0.5)].map((position) => ({ position })));
    }
    case "stair":
      return { kind: "run", action: "add_stair", input: { fromLevelId: levelId, position: c } };
    case "guardrail":
    case "fence": {
      const half = entryId === "fence" ? 2 : 1.5;
      return { kind: "run", action: "add_railing", input: { levelId, kind: entryId, start: { x: c.x - half, z: c.z }, end: { x: c.x + half, z: c.z } } };
    }
  }
  return { kind: "error", message: `Nothing adds “${entryId}”.` };
}
