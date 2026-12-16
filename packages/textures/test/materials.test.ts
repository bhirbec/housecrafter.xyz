import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createMaterialRegistry, SURFACE_SLOTS, checkMaterial } from '@housecrafter/domain';
import { describe, expect, it } from 'vitest';
import { MATERIALS } from '../src/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

describe('texture manifest', () => {
  it('ships about forty materials covering the house', () => {
    expect(MATERIALS.length).toBeGreaterThanOrEqual(40);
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

  it('ships no asset folder or map the manifest does not use', () => {
    expect(readdirSync(`${root}/assets`).sort()).toEqual(MATERIALS.map((m) => m.id).sort());
    for (const m of MATERIALS) {
      const onDisk = readdirSync(`${root}/assets/${m.id}`).sort();
      expect(onDisk, m.id).toEqual(Object.values(m.maps).map((p) => p.split('/').pop()).sort());
    }
  });

  it('keeps each material under 1.5 MB of maps', () => {
    for (const m of MATERIALS) {
      const bytes = Object.values(m.maps).reduce((sum, p) => sum + statSync(`${root}/${p}`).size, 0);
      expect(bytes, m.id).toBeLessThan(1.5 * 1024 * 1024);
    }
  });

  it('credits every material in CREDITS.md', () => {
    const credits = readFileSync(`${root}/CREDITS.md`, 'utf8');
    for (const m of MATERIALS) expect(credits, m.id).toContain(`| ${m.credit.url} | CC0 1.0 |`);
    expect(credits.match(/\| https:\/\/ambientcg\.com\/a\//g)?.length).toBe(MATERIALS.length);
  });

  it('plugs into the domain material registry', () => {
    const registry = createMaterialRegistry(MATERIALS);
    expect(checkMaterial(registry, 'RoofingTiles001', 'roof')).toBeNull();
    expect(checkMaterial(registry, 'RoofingTiles001', 'roomFloor')?.code).toBe('unsupported');
  });
});
