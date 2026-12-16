import { EPS, along, cross, distance, dot, pointSegmentDistance, sub, wallLength } from './geometry.ts';
import { OPENING_MARGIN } from './house.ts';
import type { House, Id, Opening, Point2, Wall } from './types.ts';

export interface Span {
  from: number;
  to: number;
}

/** A stretch of a wall another wall joins, margin included: no opening may enter it. */
export interface WallJoint extends Span {
  wallId: Id;
  /** Where the other wall's centre line meets this one, in metres from this wall's start. */
  at: number;
}

export interface WallClearance {
  length: number;
  /** Where openings may sit, in metres from the wall's start: inside both ends, their corner and the margin. */
  span: Span;
  /** True when another wall meets that end, so the bound is a corner and not a free end. */
  corner: { start: boolean; end: boolean };
  /** Walls ending on this one or crossing it between its ends. */
  joints: WallJoint[];
}

const TOUCH = 1e-3;
// Sums like 4 - 0.1 - 0.1 carry float noise an exact bound should not show.
const tidy = (v: number) => Math.round(v * 1e6) / 1e6;

/** How far a joint with `other` eats into `wall` from the joint point: the other wall's half thickness, more at a skew. */
function reach(wall: Wall, other: Wall): number {
  const a = sub(wall.end, wall.start);
  const b = sub(other.end, other.start);
  const scale = Math.hypot(a.x, a.z) * Math.hypot(b.x, b.z);
  const sin = Math.abs(cross(a, b)) / scale;
  // A wall carrying straight on makes no corner.
  if (sin < 1e-3) return 0;
  const cos = Math.abs(dot(a, b)) / scale;
  return Math.min(wallLength(wall) / 2, (other.thickness / 2 + (wall.thickness / 2) * cos) / sin);
}

function crossing(a: Point2, b: Point2, c: Point2, d: Point2): number | null {
  const r = sub(b, a);
  const s = sub(d, c);
  const denom = cross(r, s);
  if (Math.abs(denom) < EPS) return null;
  const t = cross(sub(c, a), s) / denom;
  const u = cross(sub(c, a), r) / denom;
  return t > 0 && t < 1 && u > 0 && u < 1 ? t * Math.hypot(r.x, r.z) : null;
}

/** Where an opening may sit on `wall`, given the walls that meet it. */
export function wallClearance(house: House, wall: Wall): WallClearance {
  const length = wallLength(wall);
  let startInset = 0;
  let endInset = 0;
  const corner = { start: false, end: false };
  const joints: WallJoint[] = [];
  const meet = (other: Wall, at: number) => {
    const r = reach(wall, other);
    if (at < TOUCH) {
      startInset = Math.max(startInset, r);
      corner.start ||= r > 0;
    } else if (at > length - TOUCH) {
      endInset = Math.max(endInset, r);
      corner.end ||= r > 0;
    } else if (r > 0) {
      joints.push({ wallId: other.id, at: tidy(at), from: tidy(at - r - OPENING_MARGIN), to: tidy(at + r + OPENING_MARGIN) });
    }
  };
  for (const other of house.walls) {
    if (other.id === wall.id || other.levelId !== wall.levelId) continue;
    let touched = false;
    for (const p of [other.start, other.end]) {
      if (pointSegmentDistance(p, wall.start, wall.end) < TOUCH) {
        meet(other, along(wall.start, wall.end, p));
        touched = true;
      }
    }
    // This wall ends in the middle of the other one.
    for (const [p, at] of [[wall.start, 0], [wall.end, length]] as const) {
      if (!touched && pointSegmentDistance(p, other.start, other.end) < TOUCH) {
        meet(other, at);
        touched = true;
      }
    }
    if (!touched) {
      const at = crossing(wall.start, wall.end, other.start, other.end);
      if (at !== null) meet(other, at);
    }
  }
  return { length, span: { from: tidy(startInset + OPENING_MARGIN), to: tidy(length - endInset - OPENING_MARGIN) }, corner, joints };
}

/**
 * The offsets at which an opening `width` wide fits on `wall`, clear of its ends, joints and other
 * openings. `ignoreId` leaves one opening out: the one being moved.
 */
export function openingSlots(house: House, wall: Wall, width: number, ignoreId?: Id): Span[] {
  const { span, joints } = wallClearance(house, wall);
  const taken: Span[] = [
    ...joints,
    ...house.openings
      .filter((o) => o.wallId === wall.id && o.id !== ignoreId)
      .map((o) => ({ from: o.offset - OPENING_MARGIN, to: o.offset + o.width + OPENING_MARGIN })),
  ].sort((a, b) => a.from - b.from);
  const slots: Span[] = [];
  let cursor = span.from;
  for (const t of [...taken, { from: span.to, to: span.to }]) {
    const to = Math.min(t.from, span.to);
    if (to - cursor >= width - EPS) slots.push({ from: tidy(cursor), to: tidy(to - width) });
    cursor = Math.max(cursor, t.to);
  }
  return slots;
}

/** The fitting offset nearest to `wanted`, or null when the wall has no room for the opening. */
export function nearestOpeningOffset(house: House, wall: Wall, width: number, wanted: number, ignoreId?: Id): number | null {
  let best: number | null = null;
  for (const s of openingSlots(house, wall, width, ignoreId)) {
    const o = Math.max(s.from, Math.min(s.to, wanted));
    if (best === null || Math.abs(o - wanted) < Math.abs(best - wanted)) best = o;
  }
  return best === null ? null : Math.round(best * 1e4) / 1e4;
}

export interface PlacementIssue {
  code: 'out_of_range' | 'conflict';
  message: string;
}

const fmt = (v: number) => `${Number(v.toFixed(2))} m`;

/** Why `opening` sits too close to an end or a joint of its wall, or null; overlaps between openings are checked apart. */
export function openingClearanceIssue(house: House, opening: Opening, wall: Wall): PlacementIssue | null {
  const { span, corner, joints, length } = wallClearance(house, wall);
  const what = `${opening.kind === 'door' ? 'Door' : 'Window'} ${opening.id}`;
  const end = opening.offset + opening.width;
  if (opening.offset < span.from - EPS) {
    return {
      code: 'out_of_range',
      message: `${what} starts ${fmt(opening.offset)} from the start of wall ${wall.id}; keep ${fmt(span.from)} clear of ${corner.start ? 'the corner' : 'the wall end'}`,
    };
  }
  if (end > span.to + EPS) {
    return {
      code: 'out_of_range',
      message: `${what} ends ${fmt(length - end)} from the end of wall ${wall.id}; keep ${fmt(length - span.to)} clear of ${corner.end ? 'the corner' : 'the wall end'}`,
    };
  }
  const joint = joints.find((j) => opening.offset < j.to - EPS && j.from < end - EPS);
  if (joint) {
    return { code: 'conflict', message: `${what} would cut the joint with wall ${joint.wallId}, ${fmt(joint.at)} along wall ${wall.id}` };
  }
  return null;
}

/** Positions of an opening's ends on the plan. */
export function openingEnds(wall: Wall, opening: Pick<Opening, 'offset' | 'width'>): [Point2, Point2] {
  const len = distance(wall.start, wall.end) || 1;
  const ux = (wall.end.x - wall.start.x) / len;
  const uz = (wall.end.z - wall.start.z) / len;
  const at = (a: number) => ({ x: wall.start.x + ux * a, z: wall.start.z + uz * a });
  return [at(opening.offset), at(opening.offset + opening.width)];
}
