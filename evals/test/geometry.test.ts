import { describe, expect, it } from 'vitest';
import { validateHouse } from '@housecrafter/domain';
import { closingTriangles } from '../src/closing.ts';
import { FIXTURES } from '../src/fixtures.ts';
import { roofReport } from '../src/geometry.ts';

describe('roof fit on every fixture house', () => {
  for (const [name, make] of Object.entries(FIXTURES)) {
    it(`${name}: no way to see in over a wall, every room covered, nothing hanging into a room`, () => {
      const house = make();
      expect(validateHouse(house)).toEqual([]);
      const report = roofReport(house);
      expect(report.sightLines).toBeGreaterThan(10);
      expect(report.roomSamples).toBeGreaterThan(3);
      expect({ open: report.openSightLines, uncovered: report.uncovered, intrusions: report.intrusions, notes: report.notes }).toEqual({ open: 0, uncovered: 0, intrusions: 0, notes: [] });
    });
  }

  it('notices a roof lifted 0.2 m off the walls, the defect the suite was written for', () => {
    const house = FIXTURES['gable-box']!();
    const lifted = closingTriangles(house).map((t) => t.map(([x, y, z]) => [x, y + 0.2, z]) as typeof t);
    expect(roofReport(house, lifted).openSightLines).toBeGreaterThan(20);
  });

  it('notices a house without a roof', () => {
    const house = { ...FIXTURES['gable-box']!(), roofs: [] };
    const report = roofReport(house);
    expect(report.uncovered).toBe(report.roomSamples);
    expect(report.openSightLines).toBe(report.sightLines);
  });
});
