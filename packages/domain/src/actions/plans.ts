import { PLANS, PLAN_KEYS, planSteps, type PlanStep } from '../plans.ts';
import { ROOF_SHAPES } from '../types.ts';
import type { Roof } from '../types.ts';
import { S, commit, defineAction, fail, type Action, type ActionContext } from './common.ts';
import { addFixture, addStair, setRoof } from './roof-stairs-fixtures.ts';
import { addDoor, addWindow } from './openings.ts';
import { addRoom } from './rooms.ts';
import { addLevel } from './structure.ts';

const BUILDERS: Record<string, (ctx: ActionContext) => Action> = {
  add_level: addLevel,
  add_room: addRoom,
  add_door: addDoor,
  add_window: addWindow,
  add_fixture: addFixture,
  add_stair: addStair,
  set_roof: setRoof,
};

export const startFromPlan = defineAction<{ plan: string; roof?: Roof['shape']; material?: string }>({
  name: 'start_from_plan',
  description: `Lay a whole house out on an empty plot in one call: rooms, a front door, a door for every room, windows, kitchen and bathroom fixtures and a roof, all through the same edits as by hand, so everything can be changed afterwards (rooms added or deleted, doors moved, materials applied). Plans: ${PLANS.map((p) => `${p.key} (${p.title})`).join('; ')}. Refused once the plot has walls or rooms.`,
  input_schema: S.object(
    {
      plan: { type: 'string', enum: PLAN_KEYS },
      roof: { type: 'string', enum: ROOF_SHAPES, description: 'Default gable.' },
      material: { type: 'string', description: 'The roof covering, as set_roof takes it ("slate", "thatch"); the default otherwise.' },
    },
    ['plan'],
  ),
  apply(state, input, ctx) {
    const plan = PLANS.find((p) => p.key === input.plan)!;
    if (state.walls.length > 0 || state.rooms.length > 0) {
      return fail('conflict', `start_from_plan needs an empty plot, and this house has ${state.rooms.length} room(s) and ${state.walls.length} wall(s); add to it with add_room instead`, 'plan');
    }
    const shape = input.roof ?? 'gable';
    const roof: Record<string, unknown> = { shape, ...(shape === 'flat' ? {} : { pitch: 35 }), overhang: 0.4, ...(input.material ? { material: input.material } : {}) };
    let house = state;
    let upper: string | undefined;
    const steps: PlanStep[] = [...planSteps(plan), { action: 'set_roof', input: roof }];
    for (const step of steps) {
      const levelled = step.input.levelId === 'level:2' ? { ...step.input, levelId: upper } : step.input;
      const result = BUILDERS[step.action]!(ctx).run(house, levelled);
      // A covering the catalogue does not have is the caller's to correct; anything else here is a plan that no longer builds.
      if (!result.ok) return step.action === 'set_roof' ? result : fail(result.error.code, `Plan ${plan.key} could not be laid out at ${step.action}: ${result.error.message}`, 'plan');
      if (step.action === 'add_level') upper = result.select?.[0];
      house = result.state;
    }
    const rooms = house.rooms.map((r) => `${r.name} (${r.id})`).join(', ');
    const doors = house.openings.filter((o) => o.kind === 'door').length;
    const text = `Laid out plan ${plan.key}: ${rooms}; ${doors} doors, ${house.openings.length - doors} windows, ${house.fixtures.length} fixtures${house.stairs.length ? ', a stair' : ''} and a ${shape} roof`;
    return commit(state, house, [{ text, ids: house.rooms.map((r) => r.id) }], [house.rooms[0]!.id]);
  },
});
