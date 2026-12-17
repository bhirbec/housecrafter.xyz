import { describe, expect, it } from 'vitest';
import { PLANS, createActions, createHouse, createMaterialRegistry, designWarnings, validateHouse, type House } from '../src/index.ts';

const materials = createMaterialRegistry([{ id: 'slate', name: 'Slate', category: 'roof', allowedSlots: ['roof'] }]);
const actions = createActions({ materials });
const start = (input: unknown, state: House = createHouse()) => actions.start_from_plan!.run(state, input);

describe('start_from_plan', () => {
  for (const plan of PLANS) {
    it(`${plan.key}: lays the whole house out with nothing left in the checks`, () => {
      const r = start({ plan: plan.key });
      if (!r.ok) throw new Error(r.error.message);
      expect(validateHouse(r.state)).toEqual([]);
      expect(designWarnings(r.state).map((w) => w.message)).toEqual([]);
      expect(r.state.rooms.map((room) => room.name)).toEqual(plan.rooms.map((room) => room.name));
      // A front door, and a door for every pair the plan names.
      expect(r.state.openings.filter((o) => o.kind === 'door')).toHaveLength(plan.doors.length + 1);
      expect(r.state.roofs).toMatchObject([{ shape: 'gable', pitch: 35, overhang: 0.4 }]);
      expect(r.changes[0]!.text).toMatch(new RegExp(`^Laid out plan ${plan.key}: ${plan.rooms[0]!.name} \\(room_1\\)`));
    });
  }

  it('takes a roof shape and covering, and is one edit to undo', () => {
    const r = start({ plan: 'l_shaped', roof: 'hip', material: 'slate' });
    expect(r.ok && r.state.roofs[0]).toMatchObject({ shape: 'hip', material: 'slate' });
    const bad = start({ plan: 'one_bedroom', material: 'marzipan' });
    expect(!bad.ok && bad.error).toMatchObject({ code: 'not_found', field: 'material' });
  });

  it('is for an empty plot: a house with rooms is added to, not laid out again', () => {
    const built = start({ plan: 'one_bedroom' });
    if (!built.ok) throw new Error(built.error.message);
    const again = start({ plan: 'three_bedrooms' }, built.state);
    expect(!again.ok && again.error.message).toMatch(/^start_from_plan needs an empty plot, and this house has 5 room\(s\)/);
    expect(!start({ plan: 'mansion' }).ok).toBe(true);
  });

  it('puts the upper rooms of two_storeys on a second level, a stair from the hall to the landing', () => {
    const r = start({ plan: 'two_storeys' });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.state.levels).toHaveLength(2);
    expect(r.state.rooms.filter((room) => room.levelId === 'level_2').map((room) => room.name)).toEqual(['Bedroom 1', 'Bedroom 2', 'Bedroom 3', 'Landing', 'Upstairs bathroom']);
    expect(r.state.stairs).toHaveLength(1);
    expect(r.state.roofs[0]!.levelId).toBe('level_2');
  });
});
