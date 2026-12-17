// What closes the house from above, as triangles: the roof's covering, trim and gables, and the
// bands between storeys. Kept apart so the checks can be pointed at another build's geometry.
import { roofSolid, storeyBands, type House, type Triangle } from '@housecrafter/domain';

export type { Triangle };
type V3 = [number, number, number];

function boxTriangles(center: V3, size: V3): Triangle[] {
  const c = (sx: number, sy: number, sz: number): V3 => [center[0] + (sx * size[0]) / 2, center[1] + (sy * size[1]) / 2, center[2] + (sz * size[2]) / 2];
  const quad = (a: V3, b: V3, d: V3, e: V3): Triangle[] => [[a, b, d], [a, d, e]];
  return [
    ...quad(c(-1, -1, -1), c(1, -1, -1), c(1, 1, -1), c(-1, 1, -1)),
    ...quad(c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1)),
    ...quad(c(-1, -1, -1), c(-1, -1, 1), c(-1, 1, 1), c(-1, 1, -1)),
    ...quad(c(1, -1, -1), c(1, -1, 1), c(1, 1, 1), c(1, 1, -1)),
    ...quad(c(-1, 1, -1), c(1, 1, -1), c(1, 1, 1), c(-1, 1, 1)),
    ...quad(c(-1, -1, -1), c(1, -1, -1), c(1, -1, 1), c(-1, -1, 1)),
  ];
}

export function closingTriangles(house: House): Triangle[] {
  const out: Triangle[] = [];
  for (const roof of house.roofs) {
    const solid = roofSolid(house, roof);
    if (solid) out.push(...solid.covering, ...solid.trim, ...solid.gables.flatMap((g) => g.triangles));
  }
  for (const band of storeyBands(house)) out.push(...boxTriangles(band.center, band.size));
  return out;
}
