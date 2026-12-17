// Plans a house can be started from: each one laid out by hand, built through the same actions as
// everything else, and held by the tests to leave no check open. The front of the house is +z.
import type { RoomUsage } from './types.ts';

export interface PlanRoom {
  name: string;
  usage: RoomUsage;
  /** x, z, width, depth in metres. */
  rect: [number, number, number, number];
  /** 2 for a room of the upper storey. */
  storey?: 2;
}

export interface Plan {
  key: string;
  /** What the plan is, for a person choosing one: "three bedrooms, one bathroom, 12 × 9.5 m". */
  title: string;
  rooms: PlanRoom[];
  /** The room the front door opens into. */
  entry: string;
  /** Pairs of rooms joined by a door. */
  doors: [string, string][];
  /** Where a stair starts on the ground floor, and its turn in degrees (90 climbs along +x). */
  stair?: { x: number; z: number; rotation: number };
}

const bedroom = (name: string, ...rect: PlanRoom['rect']): PlanRoom => ({ name, usage: 'bedroom', rect });
const bathroom = (name: string, ...rect: PlanRoom['rect']): PlanRoom => ({ name, usage: 'bathroom', rect });
const hall = (name: string, ...rect: PlanRoom['rect']): PlanRoom => ({ name, usage: 'hall', rect });
const living = (...rect: PlanRoom['rect']): PlanRoom => ({ name: 'Living room', usage: 'living', rect });
const kitchen = (...rect: PlanRoom['rect']): PlanRoom => ({ name: 'Kitchen', usage: 'kitchen', rect });
const upstairs = (room: PlanRoom): PlanRoom => ({ ...room, storey: 2 });

export const PLANS: readonly Plan[] = [
  {
    key: 'one_bedroom',
    title: 'one bedroom, 8 × 7 m: living room and kitchen at the front, bedroom and bathroom behind',
    rooms: [living(0, 3, 5.5, 4), kitchen(5.5, 3, 2.5, 4), bedroom('Bedroom', 0, 0, 4, 3), hall('Hall', 4, 0, 1.5, 3), bathroom('Bathroom', 5.5, 0, 2.5, 3)],
    entry: 'Living room',
    doors: [['Living room', 'Kitchen'], ['Living room', 'Hall'], ['Hall', 'Bedroom'], ['Hall', 'Bathroom']],
  },
  {
    key: 'two_bedrooms',
    title: 'two bedrooms, one bathroom, 9.5 × 9.5 m: entry hall between living room and kitchen, bedrooms off a corridor at the back',
    rooms: [
      bedroom('Bedroom 1', 0, 0, 3.5, 4),
      bathroom('Bathroom', 3.5, 0, 2.5, 4),
      bedroom('Bedroom 2', 6, 0, 3.5, 4),
      hall('Corridor', 0, 4, 9.5, 1.2),
      living(0, 5.2, 4.5, 4.3),
      hall('Entry hall', 4.5, 5.2, 1.6, 4.3),
      kitchen(6.1, 5.2, 3.4, 4.3),
    ],
    entry: 'Entry hall',
    doors: [['Entry hall', 'Living room'], ['Entry hall', 'Kitchen'], ['Entry hall', 'Corridor'], ['Corridor', 'Bedroom 1'], ['Corridor', 'Bathroom'], ['Corridor', 'Bedroom 2']],
  },
  {
    key: 'three_bedrooms',
    title: 'three bedrooms, one bathroom, 12 × 9.5 m: entry hall between living room and kitchen, bedrooms off a corridor at the back',
    rooms: [
      bedroom('Bedroom 1', 0, 0, 3.5, 4),
      bedroom('Bedroom 2', 3.5, 0, 3.5, 4),
      bathroom('Bathroom', 7, 0, 2, 4),
      bedroom('Bedroom 3', 9, 0, 3, 4),
      hall('Corridor', 0, 4, 12, 1.2),
      living(0, 5.2, 5, 4.3),
      hall('Entry hall', 5, 5.2, 1.6, 4.3),
      kitchen(6.6, 5.2, 5.4, 4.3),
    ],
    entry: 'Entry hall',
    doors: [
      ['Entry hall', 'Living room'], ['Entry hall', 'Kitchen'], ['Entry hall', 'Corridor'],
      ['Corridor', 'Bedroom 1'], ['Corridor', 'Bedroom 2'], ['Corridor', 'Bathroom'], ['Corridor', 'Bedroom 3'],
    ],
  },
  {
    key: 'four_bedrooms',
    title: 'four bedrooms, two bathrooms, 15 × 9.7 m: as three_bedrooms, with a fourth bedroom at the front',
    rooms: [
      bedroom('Bedroom 1', 0, 0, 3.5, 4),
      bedroom('Bedroom 2', 3.5, 0, 3.5, 4),
      bathroom('Bathroom 1', 7, 0, 2.5, 4),
      bedroom('Bedroom 3', 9.5, 0, 3.5, 4),
      bathroom('Bathroom 2', 13, 0, 2, 4),
      hall('Corridor', 0, 4, 15, 1.2),
      living(0, 5.2, 5.5, 4.5),
      hall('Entry hall', 5.5, 5.2, 1.6, 4.5),
      kitchen(7.1, 5.2, 4, 4.5),
      bedroom('Bedroom 4', 11.1, 5.2, 3.9, 4.5),
    ],
    entry: 'Entry hall',
    doors: [
      ['Entry hall', 'Living room'], ['Entry hall', 'Kitchen'], ['Entry hall', 'Corridor'], ['Corridor', 'Bedroom 1'], ['Corridor', 'Bedroom 2'],
      ['Corridor', 'Bathroom 1'], ['Corridor', 'Bedroom 3'], ['Corridor', 'Bathroom 2'], ['Corridor', 'Bedroom 4'],
    ],
  },
  {
    key: 'l_shaped',
    title: 'L-shaped, two bedrooms, one bathroom, 11 × 12 m: living room and kitchen in the front wing, bedrooms and bathroom in the wing behind, off one long hall',
    rooms: [living(0, 7.5, 5.5, 4.5), kitchen(5.5, 7.5, 4, 4.5), hall('Hall', 9.5, 0, 1.5, 12), bedroom('Bedroom 1', 5.5, 4.75, 4, 2.75), bedroom('Bedroom 2', 5.5, 2, 4, 2.75), bathroom('Bathroom', 5.5, 0, 4, 2)],
    entry: 'Hall',
    doors: [['Hall', 'Kitchen'], ['Kitchen', 'Living room'], ['Hall', 'Bedroom 1'], ['Hall', 'Bedroom 2'], ['Hall', 'Bathroom']],
  },
  {
    key: 'two_storeys',
    title: 'two storeys, three bedrooms, two bathrooms, 9 × 7.5 m: living room, kitchen, hall and bathroom downstairs; bedrooms, landing and bathroom upstairs',
    rooms: [
      living(0, 3, 5, 4.5),
      kitchen(5, 3, 4, 4.5),
      hall('Hall', 0, 0, 6.5, 3),
      bathroom('Bathroom', 6.5, 0, 2.5, 3),
      upstairs(bedroom('Bedroom 1', 0, 3, 3, 4.5)),
      upstairs(bedroom('Bedroom 2', 3, 3, 2.6, 4.5)),
      upstairs(bedroom('Bedroom 3', 5.6, 3, 3.4, 4.5)),
      upstairs(hall('Landing', 0, 0, 7, 3)),
      upstairs(bathroom('Upstairs bathroom', 7, 0, 2, 3)),
    ],
    entry: 'Living room',
    doors: [
      ['Living room', 'Hall'], ['Hall', 'Kitchen'], ['Hall', 'Bathroom'],
      ['Landing', 'Bedroom 1'], ['Landing', 'Bedroom 2'], ['Landing', 'Bedroom 3'], ['Landing', 'Upstairs bathroom'],
    ],
    stair: { x: 1.2, z: 1.5, rotation: 90 },
  },
];

export const PLAN_KEYS = PLANS.map((p) => p.key);

/** One edit of the sequence that builds a plan; a room is named here and looked up by name once it exists. */
export interface PlanStep {
  action: string;
  input: Record<string, unknown>;
}

const DAYLIT = new Set<RoomUsage>(['living', 'kitchen', 'bedroom', 'office', 'dining']);

/**
 * The edits that build `plan` on an empty plot, in order: rooms (an upper storey after `add_level`,
 * whose id replaces "level:2"), the front door, the inside doors, windows, fixtures, the stair.
 * The roof is the caller's, so it can be given its shape and covering.
 */
export function planSteps(plan: Plan): PlanStep[] {
  const steps: PlanStep[] = [];
  let upper = false;
  for (const room of plan.rooms) {
    if (room.storey && !upper) {
      steps.push({ action: 'add_level', input: { name: 'First floor' } });
      upper = true;
    }
    const [x, z, width, depth] = room.rect;
    steps.push({ action: 'add_room', input: { name: room.name, usage: room.usage, rect: { x, z, width, depth }, ...(room.storey ? { levelId: 'level:2' } : {}) } });
  }
  steps.push({ action: 'add_door', input: { between: ['outdoors', plan.entry], side: 'front' } });
  for (const [a, b] of plan.doors) steps.push({ action: 'add_door', input: { between: [a, b] } });
  for (const room of plan.rooms) {
    // 1.6 m: the widest that still fits beside the front door on the 5 m front of the two-storey plan's living room.
    if (room.usage === 'living') steps.push({ action: 'add_window', input: { roomId: room.name, side: 'front', width: 1.6 } }, { action: 'add_window', input: { roomId: room.name, width: 1.4 } });
    else if (DAYLIT.has(room.usage)) steps.push({ action: 'add_window', input: { roomId: room.name, width: 1.3 } });
    if (room.usage === 'kitchen') for (const kind of ['countertop', 'sink']) steps.push({ action: 'add_fixture', input: { roomId: room.name, kind } });
    if (room.usage === 'bathroom') {
      steps.push({ action: 'add_window', input: { roomId: room.name, width: 0.6, height: 0.6, sill: 1.4 } });
      for (const kind of ['washbasin', 'wc', 'shower']) steps.push({ action: 'add_fixture', input: { roomId: room.name, kind } });
    }
  }
  if (plan.stair) steps.push({ action: 'add_stair', input: { position: { x: plan.stair.x, z: plan.stair.z }, rotation: plan.stair.rotation } });
  return steps;
}
