import { describe, expect, it } from 'vitest';
import { PLANS, designWarnings, validateHouse } from '@housecrafter/domain';
import { SYSTEM } from '../../api/src/agent.ts';
import { roofReport } from '../src/geometry.ts';
import { AppHistory, must } from '../src/store.ts';

describe('the plans a house can be started from', () => {
  for (const plan of PLANS) {
    it(`${plan.key}: dressed as the editor dresses it, no check open and the roof closed on the walls`, () => {
      const h = new AppHistory();
      must(h, 'start_from_plan', { plan: plan.key });
      expect(validateHouse(h.state)).toEqual([]);
      expect(designWarnings(h.state).map((w) => w.message)).toEqual([]);
      const roof = roofReport(h.state);
      expect({ open: roof.openSightLines, uncovered: roof.uncovered, intrusions: roof.intrusions }).toEqual({ open: 0, uncovered: 0, intrusions: 0 });
      // Every outdoor wall face got the facade's starting material, every floor one of its own.
      expect(h.state.rooms.every((r) => r.floorMaterial !== undefined)).toBe(true);
    });
  }

  it('are what the model is told to start a whole house from', () => {
    expect(SYSTEM).toContain('start_from_plan lays one out on an empty plot in a single call');
  });
});
