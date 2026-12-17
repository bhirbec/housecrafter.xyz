// Builds the example plans the model is shown (api/src/plans.ts) through the house's own actions,
// the way the prompt tells the model to: rooms, doors by the rooms they join, windows by room,
// fixtures, a stair, the roof.
import type { House } from '@housecrafter/domain';
import type { Plan } from '../../api/src/plans.ts';
import { AppHistory, must } from './store.ts';

const DAYLIT = new Set(['living', 'kitchen', 'bedroom', 'office', 'dining']);

export function buildPlan(plan: Plan): House {
  const h = new AppHistory();
  const ids = new Map<string, string>();
  let upper: string | undefined;
  for (const room of plan.rooms) {
    if (room.storey && !upper) upper = must(h, 'add_level', {}).select![0]!;
    const [x, z, width, depth] = room.rect;
    const made = must(h, 'add_room', { name: room.name, usage: room.usage, rect: { x, z, width, depth }, ...(room.storey ? { levelId: upper } : {}) });
    ids.set(room.name, made.select![0]!);
  }
  const id = (name: string) => ids.get(name) ?? fail(`plan ${plan.key} has no room ${name}`);
  must(h, 'add_door', { between: ['outdoors', id(plan.entry)], side: 'front' });
  for (const [a, b] of plan.doors) must(h, 'add_door', { between: [id(a), id(b)] });
  for (const room of plan.rooms) {
    if (DAYLIT.has(room.usage)) must(h, 'add_window', { roomId: id(room.name) });
    if (room.usage === 'living') must(h, 'add_window', { roomId: id(room.name), width: 1.8 });
    if (room.usage === 'kitchen') for (const kind of ['countertop', 'sink']) must(h, 'add_fixture', { roomId: id(room.name), kind });
    if (room.usage === 'bathroom') {
      must(h, 'add_window', { roomId: id(room.name), width: 0.6, height: 0.6, sill: 1.4 });
      for (const kind of ['washbasin', 'wc', 'shower']) must(h, 'add_fixture', { roomId: id(room.name), kind });
    }
  }
  if (plan.stair) must(h, 'add_stair', { position: { x: plan.stair.x, z: plan.stair.z }, rotation: plan.stair.rotation });
  must(h, 'set_roof', { shape: 'gable', pitch: 35, overhang: 0.4 });
  return h.state;
}

function fail(message: string): never {
  throw new Error(message);
}
