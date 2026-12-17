// Sampled checks of how the roof meets the house, run on the triangles the views draw. They answer
// what a person orbiting the house sees: can you look in over a wall, is a room open to the sky,
// does the roof hang into a room.
import { roomPolygon, wallSides, type House, type Wall } from '@housecrafter/domain';
import { closingTriangles, type Triangle } from './closing.ts';

type V3 = [number, number, number];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Distance along the ray origin + t·dir to `tri`, or null (Möller–Trumbore). */
function hit(origin: V3, dir: V3, tri: Triangle): number | null {
  const e1 = sub(tri[1], tri[0]);
  const e2 = sub(tri[2], tri[0]);
  const p = cross(dir, e2);
  const det = dot(e1, p);
  if (Math.abs(det) < 1e-12) return null;
  const s = sub(origin, tri[0]);
  const u = dot(s, p) / det;
  if (u < -1e-9 || u > 1 + 1e-9) return null;
  const q = cross(s, e1);
  const v = dot(dir, q) / det;
  if (v < -1e-9 || u + v > 1 + 1e-9) return null;
  const t = dot(e2, q) / det;
  return t > 1e-9 ? t : null;
}

export interface RoofReport {
  /** Sight lines tried from outside and below, just over the top of an exterior wall. */
  sightLines: number;
  /** Those that reach the inside of the house: a gap between a wall and what stands on it. */
  openSightLines: number;
  /** Points inside rooms tried for something overhead. */
  roomSamples: number;
  /** Those open to the sky. */
  uncovered: number;
  /** Those with a piece of roof hanging below the room's wall tops. */
  intrusions: number;
  /** The worst offenders, for a person to look at. */
  notes: string[];
}

/**
 * Checks `triangles` (default: what the views draw) against the house:
 * - from 1.5 m out and 1 m down, a sight line through a point 2 cm above each exterior wall's outer
 *   top edge must be stopped at or before that point, else you see in over the wall;
 * - every room has something over it: the roof, or a room of the storey above;
 * - nothing of the roof hangs lower than a room's wall tops inside the room.
 */
export function roofReport(house: House, triangles: Triangle[] = closingTriangles(house)): RoofReport {
  const report: RoofReport = { sightLines: 0, openSightLines: 0, roomSamples: 0, uncovered: 0, intrusions: 0, notes: [] };
  const note = (text: string) => {
    if (report.notes.length < 8) report.notes.push(text);
  };
  const elevation = new Map(house.levels.map((l) => [l.id, l.elevation]));
  const levels = [...house.levels].sort((a, b) => a.elevation - b.elevation);

  for (const wall of house.walls) {
    const [left, right] = wallSides(house, wall);
    if ((left === null) === (right === null)) continue;
    const len = Math.hypot(wall.end.x - wall.start.x, wall.end.z - wall.start.z);
    if (len < 1) continue;
    const u = { x: (wall.end.x - wall.start.x) / len, z: (wall.end.z - wall.start.z) / len };
    // Right of a wall walking start to end is (-u.z, u.x); outdoors is the side with no room.
    const sign = right === null ? 1 : -1;
    const out = { x: -u.z * sign, z: u.x * sign };
    const top = (elevation.get(wall.levelId) ?? 0) + wall.height;
    const steps = Math.max(1, Math.round((len - 0.8) / 0.5));
    for (let i = 0; i <= steps; i++) {
      const a = 0.4 + ((len - 0.8) * i) / steps;
      const edge: V3 = [wall.start.x + u.x * a + (out.x * wall.thickness) / 2, top + 0.02, wall.start.z + u.z * a + (out.z * wall.thickness) / 2];
      const eye: V3 = [edge[0] + out.x * 1.5, edge[1] - 1, edge[2] + out.z * 1.5];
      const dir = sub(edge, eye);
      report.sightLines++;
      // t = 1 is the point over the wall's edge; a gable standing on that edge stops the line exactly there.
      const stopped = triangles.some((tri) => {
        const t = hit(eye, dir, tri);
        return t !== null && t <= 1 + 1e-6;
      });
      if (!stopped) {
        report.openSightLines++;
        note(`open over ${wall.id} at ${a.toFixed(1)} m`);
      }
    }
  }

  for (const room of house.rooms) {
    const poly = roomPolygon(house, room);
    if (!poly) continue;
    const walls = room.wallIds.map((id) => house.walls.find((w) => w.id === id)).filter((w): w is Wall => w !== undefined);
    if (walls.length === 0) continue;
    const floor = elevation.get(room.levelId) ?? 0;
    const top = floor + Math.min(...walls.map((w) => w.height));
    const upper = levels[levels.findIndex((l) => l.id === room.levelId) + 1];
    const [x0, x1] = [Math.min(...poly.map((p) => p.x)), Math.max(...poly.map((p) => p.x))];
    const [z0, z1] = [Math.min(...poly.map((p) => p.z)), Math.max(...poly.map((p) => p.z))];
    const n = (span: number) => Math.max(2, Math.min(8, Math.round(span / 0.75)));
    for (let i = 0; i < n(x1 - x0); i++) {
      for (let j = 0; j < n(z1 - z0); j++) {
        // Kept 0.35 m clear of the walls, whose own thickness is not the room.
        const p = { x: x0 + 0.35 + ((x1 - x0 - 0.7) * i) / (n(x1 - x0) - 1), z: z0 + 0.35 + ((z1 - z0 - 0.7) * j) / (n(z1 - z0) - 1) };
        if (!inside(p, poly)) continue;
        report.roomSamples++;
        const up = triangles.some((tri) => hit([p.x, top - 0.02, p.z], [0, 1, 0], tri) !== null);
        const roomAbove = house.rooms.some((r) => r.levelId === upper?.id && inside(p, roomPolygon(house, r) ?? []));
        if (!up && !roomAbove) {
          report.uncovered++;
          note(`${room.id} open to the sky at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
        }
        const low = triangles.some((tri) => {
          const t = hit([p.x, floor + 0.05, p.z], [0, 1, 0], tri);
          return t !== null && t < top - 0.03 - floor - 0.05;
        });
        if (low) {
          report.intrusions++;
          note(`roof hangs into ${room.id} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
        }
      }
    }
  }
  return report;
}

function inside(p: { x: number; z: number }, poly: { x: number; z: number }[]): boolean {
  let hitCount = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) hitCount = !hitCount;
  }
  return hitCount;
}
