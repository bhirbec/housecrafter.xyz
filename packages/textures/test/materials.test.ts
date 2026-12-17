import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  createMaterialRegistry,
  FIXTURE_KINDS,
  RAILING_KINDS,
  SURFACE_SLOTS,
  checkMaterial,
  resolveMaterial,
} from '@housecrafter/domain';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MATERIALS, FACADE_MATERIAL, MATERIALS, defaultMaterial } from '../src/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const CC0 = '[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)';

describe('texture manifest', () => {
  it('ships sixty-seven materials covering the house', () => {
    expect(MATERIALS).toHaveLength(67);
    const categories = new Set(MATERIALS.map((m) => m.category));
    for (const c of ['roof', 'woodFloor', 'tile', 'carpet', 'interiorWall', 'facade']) expect(categories).toContain(c);
  });

  it('has unique ids, valid slots and every referenced map on disk', () => {
    expect(new Set(MATERIALS.map((m) => m.id)).size).toBe(MATERIALS.length);
    expect(new Set(MATERIALS.map((m) => m.name)).size).toBe(MATERIALS.length);
    for (const m of MATERIALS) {
      expect(m.allowedSlots.length).toBeGreaterThan(0);
      expect(new Set(m.allowedSlots).size, m.id).toBe(m.allowedSlots.length);
      for (const s of m.allowedSlots) expect(SURFACE_SLOTS).toContain(s);
      for (const p of Object.values(m.maps)) expect(existsSync(`${root}/${p}`), `${m.id}: ${p}`).toBe(true);
      expect(m.maps.thumb).toBe(`assets/${m.id}/thumb.jpg`);
      expect(m.tileSizeMeters.u).toBeGreaterThan(0);
      expect(m.tileSizeMeters.v).toBeGreaterThan(0);
      expect(m.credit.url).toBe(`https://ambientcg.com/a/${m.id}`);
      expect(m.credit.verified, m.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('finds a material by the words people ask for it by, and only among those that fit the surface', () => {
    const registry = createMaterialRegistry(MATERIALS);
    const named = (text: string, slot?: Parameters<typeof resolveMaterial>[2]) => {
      const found = resolveMaterial(registry, text, slot);
      return found ? [found.material.id, ...found.others.map((m) => m.id)] : [];
    };
    // Both slates are grey; the grey pantile is no slate.
    expect(named('grey slate', 'roof')).toEqual(['RoofingTiles001', 'RoofingTiles003']);
    expect(named('red brick', 'wallLeft')).toEqual(['Bricks059']);
    expect(named('pale blue', 'wallLeft')).toEqual(['Paint004']);
    expect(named('thatch', 'roof')).toEqual(['ThatchedRoof001A']);
    expect(named('oak', 'roomFloor')).toEqual(['WoodFloor043', 'WoodFloor051', 'WoodFloor066A']);
    expect(named('white render', 'wallRight')).toEqual(['Plaster002']);
    expect(named('timber cladding', 'wallLeft').sort()).toEqual(['Planks021', 'Planks028', 'WoodSiding009']);
    // Oak is no roof covering, and nothing is called marzipan.
    expect(named('oak', 'roof')).toEqual([]);
    expect(named('marzipan')).toEqual([]);
    for (const m of MATERIALS) expect(m.tags!.every((tag) => /^[a-z]+$/.test(tag)), m.id).toBe(true);
  });

  it('gives every surface slot at least one material', () => {
    for (const slot of SURFACE_SLOTS) {
      expect(MATERIALS.some((m) => m.allowedSlots.includes(slot)), slot).toBe(true);
    }
    for (const slot of ['openingFrame', 'doorLeaf', 'fixture', 'column', 'railing', 'chimney'] as const) {
      expect(MATERIALS.filter((m) => m.allowedSlots.includes(slot)).length, slot).toBeGreaterThanOrEqual(2);
    }
  });

  it('allows every default on the slot it is the default of', () => {
    const registry = createMaterialRegistry(MATERIALS);
    for (const slot of SURFACE_SLOTS) expect(checkMaterial(registry, DEFAULT_MATERIALS[slot], slot), slot).toBeNull();
    for (const slot of ['wallLeft', 'wallRight'] as const) {
      expect(checkMaterial(registry, FACADE_MATERIAL, slot), `façade on ${slot}`).toBeNull();
    }
    // `defaults.ts` keeps its per-kind table private, so walk every kind the domain knows.
    for (const kind of FIXTURE_KINDS) {
      expect(checkMaterial(registry, defaultMaterial('fixture', kind), 'fixture'), kind).toBeNull();
    }
    for (const kind of RAILING_KINDS) {
      expect(checkMaterial(registry, defaultMaterial('railing', kind), 'railing'), kind).toBeNull();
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

  it('ships a JPEG thumb under 15 KB for every material', () => {
    for (const m of MATERIALS) {
      const thumb = readFileSync(`${root}/${m.maps.thumb}`);
      expect([thumb[0], thumb[1], thumb[2]], m.id).toEqual([0xff, 0xd8, 0xff]);
      expect(thumb.length, m.id).toBeLessThan(15 * 1024);
    }
  });

  it('lists exactly the shipped materials in CREDITS.md, one row each', () => {
    const rows = readFileSync(`${root}/CREDITS.md`, 'utf8')
      .split('\n')
      .filter((line) => line.includes('| https://ambientcg.com/a/'))
      .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
    expect(rows.length).toBe(MATERIALS.length);
    const bySource = new Map(rows.map((row) => [row[2], row]));
    for (const m of MATERIALS) {
      const [name, asset, , licence, verified] = bySource.get(m.credit.url) ?? [];
      expect(name, m.id).toBe(m.name);
      // ambientCG's display name is the asset id spaced out: "Wood Floor 066 A".
      expect(asset?.replaceAll(' ', ''), m.id).toBe(m.id);
      expect(licence, m.id).toBe(CC0);
      expect(verified, m.id).toBe(m.credit.verified);
    }
  });

  it('plugs into the domain material registry', () => {
    const registry = createMaterialRegistry(MATERIALS);
    expect(checkMaterial(registry, 'RoofingTiles001', 'roof')).toBeNull();
    expect(checkMaterial(registry, 'RoofingTiles001', 'roomFloor')?.code).toBe('unsupported');
  });
});
