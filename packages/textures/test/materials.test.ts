import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createMaterialRegistry, SURFACE_SLOTS, checkMaterial } from '@housecrafter/domain';
import { describe, expect, it } from 'vitest';
import { MATERIALS } from '../src/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

describe('texture manifest', () => {
  it('ships about twenty materials covering the house', () => {
    expect(MATERIALS.length).toBeGreaterThanOrEqual(18);
    const categories = new Set(MATERIALS.map((m) => m.category));
    for (const c of ['roof', 'woodFloor', 'tile', 'carpet', 'interiorWall', 'facade']) expect(categories).toContain(c);
  });

  it('has unique ids, valid slots and every referenced map on disk', () => {
    expect(new Set(MATERIALS.map((m) => m.id)).size).toBe(MATERIALS.length);
    for (const m of MATERIALS) {
      expect(m.allowedSlots.length).toBeGreaterThan(0);
      for (const s of m.allowedSlots) expect(SURFACE_SLOTS).toContain(s);
      for (const p of Object.values(m.maps)) expect(existsSync(`${root}/${p}`), `${m.id}: ${p}`).toBe(true);
      expect(m.tileSizeMeters.u).toBeGreaterThan(0);
      expect(m.tileSizeMeters.v).toBeGreaterThan(0);
      expect(m.credit.url).toBe(`https://ambientcg.com/a/${m.id}`);
    }
  });

  it('gives every surface slot at least one material', () => {
    for (const slot of SURFACE_SLOTS) {
      expect(MATERIALS.some((m) => m.allowedSlots.includes(slot)), slot).toBe(true);
    }
    for (const slot of ['openingFrame', 'doorLeaf', 'fixture'] as const) {
      expect(MATERIALS.filter((m) => m.allowedSlots.includes(slot)).length, slot).toBeGreaterThanOrEqual(2);
    }
  });

  it('ships no asset folder the manifest does not use', () => {
    expect(readdirSync(`${root}/assets`).sort()).toEqual(MATERIALS.map((m) => m.id).sort());
  });

  it('plugs into the domain material registry', () => {
    const registry = createMaterialRegistry(MATERIALS);
    expect(checkMaterial(registry, 'RoofingTiles001', 'roof')).toBeNull();
    expect(checkMaterial(registry, 'RoofingTiles001', 'roomFloor')?.code).toBe('unsupported');
  });
});
