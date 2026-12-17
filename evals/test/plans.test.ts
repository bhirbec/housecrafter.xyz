import { describe, expect, it } from 'vitest';
import { designWarnings, validateHouse } from '@housecrafter/domain';
import { SYSTEM } from '../../api/src/agent.ts';
import { PLANS, planText } from '../../api/src/plans.ts';
import { roofReport } from '../src/geometry.ts';
import { buildPlan } from '../src/plans.ts';

describe('the example plans in the system prompt', () => {
  for (const plan of PLANS) {
    it(`${plan.key}. ${plan.title}: builds as written and leaves no check open`, () => {
      expect(SYSTEM).toContain(planText(plan));
      const house = buildPlan(plan);
      expect(validateHouse(house)).toEqual([]);
      expect(designWarnings(house).map((w) => w.message)).toEqual([]);
      const roof = roofReport(house);
      expect({ open: roof.openSightLines, uncovered: roof.uncovered, intrusions: roof.intrusions }).toEqual({ open: 0, uncovered: 0, intrusions: 0 });
      expect(house.rooms).toHaveLength(plan.rooms.length);
    });
  }
});
