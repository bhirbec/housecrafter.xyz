import {
  EPS,
  collinearOverlap,
  convexOverlap,
  loopPolygon,
  pointInPolygon,
  pointSegmentDistance,
  rectangleCorners,
  segmentDistance,
  wallLength,
} from './geometry.ts';
import { LIMITS, OPENING_MARGIN, allObjects, levelsByElevation, roofLevel } from './house.ts';
import { openingClearanceIssue } from './openings.ts';
import { roofArea } from './roof.ts';
import type { ErrorCode, House, Id, Point2, Room, Wall } from './types.ts';

export interface Issue {
  code: ErrorCode;
  message: string;
  ids: Id[];
  field?: string;
  /** Names a rule added after houses were already being saved: edits must respect it, loading a saved house does not. */
  rule?: 'opening-clearance' | 'fixture-overlap' | 'chimney-over-house';
}

type Range = { min: number; max: number };

function within(v: number, r: Range): boolean {
  return Number.isFinite(v) && v >= r.min - EPS && v <= r.max + EPS;
}

function fmt(v: number): string {
  return `${Number(v.toFixed(3))} m`;
}

/** The room's floor outline (wall centre lines), or null when its walls do not close. */
export function roomPolygon(house: House, room: Room): Point2[] | null {
  const walls = room.wallIds.map((id) => house.walls.find((w) => w.id === id));
  if (walls.some((w) => !w)) return null;
  return loopPolygon(walls as Wall[]);
}

/** Every broken invariant of the house; an empty list means the house is valid. */
export function validateHouse(house: House): Issue[] {
  const issues: Issue[] = [];
  const add = (code: ErrorCode, message: string, ids: Id[], field?: string, rule?: Issue['rule']) =>
    issues.push({ code, message, ids, ...(field ? { field } : {}), ...(rule ? { rule } : {}) });

  if (house.schemaVersion !== 1) add('unsupported', `Unknown schemaVersion ${house.schemaVersion}`, []);

  const seen = new Set<Id>();
  for (const { id } of allObjects(house)) {
    if (seen.has(id)) add('conflict', `Id ${id} is used twice`, [id], 'id');
    seen.add(id);
  }

  const levels = new Map(house.levels.map((l) => [l.id, l]));
  const walls = new Map(house.walls.map((w) => [w.id, w]));
  const rooms = new Map(house.rooms.map((r) => [r.id, r]));

  // Levels
  if (house.levels.length === 0) add('conflict', 'A house needs at least one level', []);
  for (const l of house.levels) {
    if (!within(l.height, LIMITS.levelHeight)) {
      add('out_of_range', `Level ${l.id} height must be ${LIMITS.levelHeight.min}–${LIMITS.levelHeight.max} m`, [l.id], 'height');
    }
  }
  const ordered = levelsByElevation(house);
  for (let i = 1; i < ordered.length; i++) {
    const below = ordered[i - 1]!;
    const above = ordered[i]!;
    if (below.elevation + below.height > above.elevation + EPS) {
      add('conflict', `Levels ${below.id} and ${above.id} overlap vertically`, [below.id, above.id], 'elevation');
    }
  }

  // Walls
  for (const w of house.walls) {
    const level = levels.get(w.levelId);
    if (!level) {
      add('not_found', `Wall ${w.id} is on unknown level ${w.levelId}`, [w.id], 'levelId');
      continue;
    }
    if (wallLength(w) < 0.01) add('invalid_input', `Wall ${w.id} has no length`, [w.id], 'end');
    if (!within(w.thickness, LIMITS.wallThickness)) {
      add('out_of_range', `Wall thickness must be ${LIMITS.wallThickness.min}–${LIMITS.wallThickness.max} m`, [w.id], 'thickness');
    }
    if (!within(w.height, LIMITS.wallHeight)) {
      add('out_of_range', `Wall height must be ${LIMITS.wallHeight.min}–${LIMITS.wallHeight.max} m`, [w.id], 'height');
    } else if (w.height > level.height + EPS) {
      add('out_of_range', `Wall ${w.id} is taller than level ${level.id} (${fmt(level.height)})`, [w.id], 'height');
    }
  }
  for (let i = 0; i < house.walls.length; i++) {
    for (let j = i + 1; j < house.walls.length; j++) {
      const a = house.walls[i]!;
      const b = house.walls[j]!;
      if (a.levelId === b.levelId && collinearOverlap(a.start, a.end, b.start, b.end) > 1e-3) {
        add('conflict', `Walls ${a.id} and ${b.id} overlap`, [a.id, b.id]);
      }
    }
  }

  // Rooms
  const wallUse = new Map<Id, Id[]>();
  for (const r of house.rooms) {
    if (!levels.has(r.levelId)) add('not_found', `Room ${r.id} is on unknown level ${r.levelId}`, [r.id], 'levelId');
    if (new Set(r.wallIds).size !== r.wallIds.length) add('invalid_input', `Room ${r.id} lists a wall twice`, [r.id], 'wallIds');
    for (const id of r.wallIds) {
      const w = walls.get(id);
      if (!w) add('not_found', `Room ${r.id} uses unknown wall ${id}`, [r.id, id], 'wallIds');
      else if (w.levelId !== r.levelId) add('conflict', `Wall ${id} is not on room ${r.id}'s level`, [r.id, id], 'wallIds');
      wallUse.set(id, [...(wallUse.get(id) ?? []), r.id]);
    }
    if (!roomPolygon(house, r)) add('conflict', `Walls of room ${r.id} do not form one closed loop`, [r.id], 'wallIds');
  }
  for (const [wallId, roomIds] of wallUse) {
    if (roomIds.length > 2) add('conflict', `Wall ${wallId} belongs to more than two rooms`, [wallId, ...roomIds]);
  }

  // Openings
  for (const o of house.openings) {
    const w = walls.get(o.wallId);
    if (!w) {
      add('not_found', `Opening ${o.id} is on unknown wall ${o.wallId}`, [o.id], 'wallId');
      continue;
    }
    const len = wallLength(w);
    if (o.kind === 'door') {
      if (!within(o.width, LIMITS.doorWidth)) {
        add('out_of_range', `Door width must be ${LIMITS.doorWidth.min}–${LIMITS.doorWidth.max} m`, [o.id], 'width');
      }
      if (!within(o.height, LIMITS.doorHeight)) {
        add('out_of_range', `Door height must be ${LIMITS.doorHeight.min}–${LIMITS.doorHeight.max} m`, [o.id], 'height');
      }
      if (o.height > w.height + EPS) add('out_of_range', `Door ${o.id} is taller than wall ${w.id}`, [o.id], 'height');
    } else {
      if (!within(o.width, LIMITS.windowWidth)) {
        add('out_of_range', `Window width must be ${LIMITS.windowWidth.min}–${LIMITS.windowWidth.max} m`, [o.id], 'width');
      }
      if (!within(o.height, LIMITS.windowHeight)) {
        add('out_of_range', `Window height must be ${LIMITS.windowHeight.min}–${LIMITS.windowHeight.max} m`, [o.id], 'height');
      }
      if (o.sill < -EPS) add('out_of_range', `Window ${o.id} sill must be at least 0`, [o.id], 'sill');
      if (o.sill + o.height > w.height + EPS) {
        add('out_of_range', `Window ${o.id} top (${fmt(o.sill + o.height)}) is above wall ${w.id} (${fmt(w.height)})`, [o.id], 'height');
      }
    }
    if (o.offset < -EPS || o.offset + o.width > len + EPS) {
      add('out_of_range', `Opening ${o.id} spans ${fmt(o.offset)}–${fmt(o.offset + o.width)} but wall ${w.id} is ${fmt(len)} long`, [o.id], 'offset');
      continue;
    }
    const tight = openingClearanceIssue(house, o, w);
    if (tight) add(tight.code, tight.message, [o.id, w.id], 'offset', 'opening-clearance');
  }
  for (let i = 0; i < house.openings.length; i++) {
    for (let j = i + 1; j < house.openings.length; j++) {
      const a = house.openings[i]!;
      const b = house.openings[j]!;
      if (a.wallId !== b.wallId) continue;
      const gap = Math.max(a.offset, b.offset) - Math.min(a.offset + a.width, b.offset + b.width);
      if (gap < -EPS) add('conflict', `Openings ${a.id} and ${b.id} overlap on wall ${a.wallId}`, [a.id, b.id], 'offset');
      else if (gap < OPENING_MARGIN - EPS) {
        add('conflict', `Openings ${a.id} and ${b.id} need ${fmt(OPENING_MARGIN)} of wall between them on ${a.wallId}`, [a.id, b.id], 'offset', 'opening-clearance');
      }
    }
  }

  // Roofs
  const seat = roofLevel(house);
  const roofLevels = new Set<Id>();
  for (const r of house.roofs) {
    if (!levels.has(r.levelId)) add('not_found', `Roof ${r.id} is on unknown level ${r.levelId}`, [r.id], 'levelId');
    else if (!seat) add('conflict', `Roof ${r.id} has no walls to sit on; the house has no walls`, [r.id], 'levelId');
    else if (!house.walls.some((w) => w.levelId === r.levelId)) {
      add('conflict', `Roof ${r.id} sits on ${r.levelId}, which has no walls; it belongs on ${seat.id}`, [r.id], 'levelId');
    } else if (r.levelId !== seat.id) {
      add('conflict', `Roof ${r.id} sits on ${r.levelId} but ${seat.id} above it has walls; remove the roof before building above it`, [r.id], 'levelId');
    }
    if (roofLevels.has(r.levelId)) add('conflict', `Level ${r.levelId} has more than one roof`, [r.id], 'levelId');
    roofLevels.add(r.levelId);
    if (r.shape === 'flat' && Math.abs(r.pitch) > EPS) add('out_of_range', 'A flat roof has pitch 0', [r.id], 'pitch');
    if (r.shape !== 'flat' && !within(r.pitch, LIMITS.gablePitch)) {
      add('out_of_range', `A ${r.shape} roof's pitch must be ${LIMITS.gablePitch.min}–${LIMITS.gablePitch.max}°`, [r.id], 'pitch');
    }
    if (!within(r.overhang, LIMITS.roofOverhang)) {
      add('out_of_range', `Roof overhang must be ${LIMITS.roofOverhang.min}–${LIMITS.roofOverhang.max} m`, [r.id], 'overhang');
    }
  }

  // Stairs
  for (const s of house.stairs) {
    const i = ordered.findIndex((l) => l.id === s.fromLevelId);
    if (i < 0 || !levels.has(s.toLevelId)) {
      add('not_found', `Stair ${s.id} joins unknown levels`, [s.id], 'fromLevelId');
    } else if (ordered[i + 1]?.id !== s.toLevelId) {
      add('conflict', `Stair ${s.id} must join ${s.fromLevelId} to the level directly above it`, [s.id], 'toLevelId');
    }
    if (!within(s.width, LIMITS.stairWidth)) {
      add('out_of_range', `Stair width must be ${LIMITS.stairWidth.min}–${LIMITS.stairWidth.max} m`, [s.id], 'width');
    }
    if (!within(s.run, LIMITS.stairRun)) {
      add('out_of_range', `Stair run must be ${LIMITS.stairRun.min}–${LIMITS.stairRun.max} m`, [s.id], 'run');
    }
  }

  // Fixtures
  for (const f of house.fixtures) {
    const room = rooms.get(f.roomId);
    if (!room) {
      add('not_found', `Fixture ${f.id} is in unknown room ${f.roomId}`, [f.id], 'roomId');
      continue;
    }
    for (const key of ['width', 'depth', 'height'] as const) {
      if (!within(f.size[key], LIMITS.fixtureSize)) {
        add('out_of_range', `Fixture ${key} must be ${LIMITS.fixtureSize.min}–${LIMITS.fixtureSize.max} m`, [f.id], `size.${key}`);
      }
    }
    const poly = roomPolygon(house, room);
    if (!poly) continue;
    const corners = rectangleCorners(f.position, f.size.width, f.size.depth, f.rotation);
    if (!corners.every((c) => pointInPolygon(c, poly))) {
      add('out_of_range', `Fixture ${f.id} is not inside room ${room.id}`, [f.id], 'position');
      continue;
    }
    const hit = house.walls.find(
      (w) =>
        w.levelId === room.levelId &&
        corners.some((c, i) => segmentDistance(c, corners[(i + 1) % 4]!, w.start, w.end) < w.thickness / 2 - 1e-4),
    );
    if (hit) add('conflict', `Fixture ${f.id} goes through wall ${hit.id}`, [f.id, hit.id], 'position');
  }
  for (let i = 0; i < house.fixtures.length; i++) {
    for (let j = i + 1; j < house.fixtures.length; j++) {
      const [a, b] = [house.fixtures[i]!, house.fixtures[j]!];
      if (rooms.get(a.roomId)?.levelId !== rooms.get(b.roomId)?.levelId) continue;
      const outline = (f: typeof a) => rectangleCorners(f.position, f.size.width, f.size.depth, f.rotation);
      if (convexOverlap(outline(a), outline(b))) {
        add('conflict', `The ${a.kind} ${a.id} and the ${b.kind} ${b.id} overlap`, [a.id, b.id], 'position', 'fixture-overlap');
      }
    }
  }

  // Columns
  for (const c of house.columns) {
    const level = levels.get(c.levelId);
    if (!level) {
      add('not_found', `Column ${c.id} is on unknown level ${c.levelId}`, [c.id], 'levelId');
      continue;
    }
    if (!within(c.size, LIMITS.columnSize)) {
      add('out_of_range', `Column size must be ${LIMITS.columnSize.min}–${LIMITS.columnSize.max} m`, [c.id], 'size');
    }
    if (!within(c.height, LIMITS.columnHeight)) {
      add('out_of_range', `Column height must be ${LIMITS.columnHeight.min}–${LIMITS.columnHeight.max} m`, [c.id], 'height');
    } else if (c.height > level.height + EPS) {
      add('out_of_range', `Column ${c.id} is taller than level ${level.id} (${fmt(level.height)})`, [c.id], 'height');
    }
    const inWall = house.walls.find(
      (w) => w.levelId === c.levelId && pointSegmentDistance(c.position, w.start, w.end) < (w.thickness + c.size) / 2 - 1e-4,
    );
    if (inWall) add('conflict', `Column ${c.id} stands in wall ${inWall.id}`, [c.id, inWall.id], 'position');
  }

  // Railings
  for (const r of house.railings) {
    if (!levels.has(r.levelId)) add('not_found', `Railing ${r.id} is on unknown level ${r.levelId}`, [r.id], 'levelId');
    if (!within(wallLength(r), LIMITS.railingLength)) {
      add('out_of_range', `A ${r.kind} must be ${LIMITS.railingLength.min}–${LIMITS.railingLength.max} m long`, [r.id], 'end');
    }
    if (!within(r.height, LIMITS.railingHeight)) {
      add('out_of_range', `Railing height must be ${LIMITS.railingHeight.min}–${LIMITS.railingHeight.max} m`, [r.id], 'height');
    }
  }

  // Chimneys
  const roof = house.roofs[0];
  const area = roof ? roofArea(house, roof) : null;
  for (const c of house.chimneys) {
    for (const key of ['width', 'depth'] as const) {
      if (!within(c[key], LIMITS.chimneySize)) {
        add('out_of_range', `Chimney ${key} must be ${LIMITS.chimneySize.min}–${LIMITS.chimneySize.max} m`, [c.id], key);
      }
    }
    if (!within(c.height, LIMITS.chimneyHeight)) {
      add('out_of_range', `Chimney height must be ${LIMITS.chimneyHeight.min}–${LIMITS.chimneyHeight.max} m`, [c.id], 'height');
    }
    if (!area) {
      add('conflict', `Chimney ${c.id} needs a roof to stand on; set a roof first`, [c.id], 'position');
      continue;
    }
    const { rects } = area;
    const [x0, x1, z0, z1] = [Math.min(...rects.map((r) => r.x0)), Math.max(...rects.map((r) => r.x1)), Math.min(...rects.map((r) => r.z0)), Math.max(...rects.map((r) => r.z1))];
    const over = (x: number, z: number) => rects.some((r) => x > r.x0 - EPS && x < r.x1 + EPS && z > r.z0 - EPS && z < r.z1 + EPS);
    const [dx, dz] = [c.width / 2, c.depth / 2];
    if (c.position.x - dx < x0 - EPS || c.position.x + dx > x1 + EPS || c.position.z - dz < z0 - EPS || c.position.z + dz > z1 + EPS) {
      add('out_of_range', `Chimney ${c.id} is outside the roof's footprint (x ${fmt(x0)}–${fmt(x1)}, z ${fmt(z0)}–${fmt(z1)})`, [c.id], 'position');
    } else if (![[-dx, -dz], [dx, -dz], [dx, dz], [-dx, dz], [0, 0]].every(([ox, oz]) => over(c.position.x + ox!, c.position.z + oz!))) {
      // The box around an L-shaped house holds ground the house does not cover.
      add('out_of_range', `Chimney ${c.id} does not stand over the house; move it over a room`, [c.id], 'position', 'chimney-over-house');
    }
  }

  return issues;
}
