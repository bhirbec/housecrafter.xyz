import type { Point2, Wall } from './types.ts';

/** Geometric tolerance in metres. */
export const EPS = 1e-6;

export function sub(a: Point2, b: Point2): Point2 {
  return { x: a.x - b.x, z: a.z - b.z };
}

export function dot(a: Point2, b: Point2): number {
  return a.x * b.x + a.z * b.z;
}

export function cross(a: Point2, b: Point2): number {
  return a.x * b.z - a.z * b.x;
}

export function distance(a: Point2, b: Point2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function wallLength(wall: Pick<Wall, 'start' | 'end'>): number {
  return distance(wall.start, wall.end);
}

export function samePoint(a: Point2, b: Point2): boolean {
  return distance(a, b) < 1e-4;
}

/** Key for joining wall endpoints; rounds to 0.1 mm. */
export function pointKey(p: Point2): string {
  return `${Math.round(p.x * 1e4)},${Math.round(p.z * 1e4)}`;
}

/** Position of `p` along the line a→b, in metres from a. */
export function along(a: Point2, b: Point2, p: Point2): number {
  const d = sub(b, a);
  return dot(sub(p, a), d) / Math.hypot(d.x, d.z);
}

/** True when segment c–d lies on the infinite line through a–b. */
export function collinear(a: Point2, b: Point2, c: Point2, d: Point2): boolean {
  const dir = sub(b, a);
  const len = Math.hypot(dir.x, dir.z);
  if (len < EPS) return false;
  return Math.abs(cross(dir, sub(c, a))) / len < 1e-4 && Math.abs(cross(dir, sub(d, a))) / len < 1e-4;
}

/** Length shared by two collinear segments (0 when they only touch). */
export function collinearOverlap(a: Point2, b: Point2, c: Point2, d: Point2): number {
  if (!collinear(a, b, c, d)) return 0;
  const len = distance(a, b);
  const t1 = along(a, b, c);
  const t2 = along(a, b, d);
  const lo = Math.max(0, Math.min(t1, t2));
  const hi = Math.min(len, Math.max(t1, t2));
  return Math.max(0, hi - lo);
}

export function pointSegmentDistance(p: Point2, a: Point2, b: Point2): number {
  const ab = sub(b, a);
  const lenSq = dot(ab, ab);
  const t = lenSq < EPS ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / lenSq));
  return distance(p, { x: a.x + ab.x * t, z: a.z + ab.z * t });
}

function segmentsIntersect(a: Point2, b: Point2, c: Point2, d: Point2): boolean {
  const d1 = cross(sub(b, a), sub(c, a));
  const d2 = cross(sub(b, a), sub(d, a));
  const d3 = cross(sub(d, c), sub(a, c));
  const d4 = cross(sub(d, c), sub(b, c));
  return d1 * d2 < 0 && d3 * d4 < 0;
}

export function segmentDistance(a: Point2, b: Point2, c: Point2, d: Point2): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    pointSegmentDistance(a, c, d),
    pointSegmentDistance(b, c, d),
    pointSegmentDistance(c, a, b),
    pointSegmentDistance(d, a, b),
  );
}

export function pointInPolygon(p: Point2, poly: Point2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

export function polygonArea(poly: Point2[]): number {
  let sum = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    sum += cross(poly[j]!, poly[i]!);
  }
  return Math.abs(sum) / 2;
}

/** Corners of a w×d rectangle centred on `c`, rotated by `deg` about Y (Three.js convention). */
export function rectangleCorners(c: Point2, w: number, d: number, deg: number): Point2[] {
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ].map(([x, z]) => ({ x: c.x + x! * cos + z! * sin, z: c.z - x! * sin + z! * cos }));
}

/**
 * Orders walls into one closed loop and returns its corner points,
 * or null when the walls do not form exactly one simple loop.
 */
export function loopPolygon(walls: Pick<Wall, 'start' | 'end'>[]): Point2[] | null {
  if (walls.length < 3) return null;
  const byPoint = new Map<string, number[]>();
  walls.forEach((w, i) => {
    for (const p of [w.start, w.end]) {
      const k = pointKey(p);
      byPoint.set(k, [...(byPoint.get(k) ?? []), i]);
    }
  });
  for (const list of byPoint.values()) if (list.length !== 2) return null;

  const first = walls[0]!;
  const poly: Point2[] = [first.start];
  const used = new Set<number>([0]);
  let point = first.end;
  let current = 0;
  while (pointKey(point) !== pointKey(first.start)) {
    poly.push(point);
    const next = byPoint.get(pointKey(point))!.find((i) => i !== current);
    if (next === undefined || used.has(next)) return null;
    used.add(next);
    current = next;
    const w = walls[next]!;
    point = pointKey(w.start) === pointKey(point) ? w.end : w.start;
  }
  if (used.size !== walls.length) return null;
  return polygonArea(poly) > EPS ? poly : null;
}

/** True when two convex outlines share area; touching edges do not count. */
export function convexOverlap(a: Point2[], b: Point2[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const edge = sub(poly[(i + 1) % poly.length]!, poly[i]!);
      const axis = { x: -edge.z, z: edge.x };
      const span = (pts: Point2[]) => pts.map((p) => dot(p, axis));
      const [pa, pb] = [span(a), span(b)];
      const slack = 1e-4 * Math.hypot(axis.x, axis.z);
      if (Math.max(...pa) <= Math.min(...pb) + slack || Math.max(...pb) <= Math.min(...pa) + slack) return false;
    }
  }
  return true;
}
