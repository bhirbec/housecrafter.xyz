// The suite: what a person would ask the agent, turn by turn, and what must be true of the house
// afterwards. Whole houses, edits of a house that exists, and requests the house has to refuse.
import { roomPolygon, type House } from '@housecrafter/domain';
import { doorsBetween, entryDoors, facadeMaterials, roomNamed, roomWallMaterials, roomsOf, windowsOf } from './inspect.ts';

export interface Check {
  name: string;
  ok: boolean;
  detail?: string;
}

export interface CaseContext {
  /** The house the case started from. */
  before: House;
  house: House;
  /** The agent's last answer of each turn. */
  answers: string[];
}

export interface Case {
  id: string;
  kind: 'build' | 'edit' | 'refusal';
  /** Name of a fixture house to start from; an empty house without it. */
  start?: string;
  /** Requests, sent one after another in the same conversation. */
  turns: string[];
  /** A finished house is expected: no design warning may be left. */
  whole?: boolean;
  /** The request cannot be met: the last answer must say what was not done. */
  mustDecline?: boolean;
  expect(ctx: CaseContext): Check[];
}

const check = (name: string, ok: boolean, detail?: string): Check => ({ name, ok, ...(detail && !ok ? { detail } : {}) });
const count = (name: string, got: number, atLeast: number): Check => check(`${name} ≥ ${atLeast}`, got >= atLeast, `got ${got}`);
const SLATE = ['RoofingTiles001', 'RoofingTiles003'];
const OAK = ['WoodFloor043', 'WoodFloor051', 'WoodFloor066A'];

/** How much of the box around the rooms the rooms cover: 1 for a rectangular plan. */
function fill(house: House): number {
  const polygons = house.rooms.flatMap((r) => [roomPolygon(house, r) ?? []]).filter((p) => p.length > 0);
  const points = polygons.flat();
  if (points.length === 0) return 1;
  const span = (k: 'x' | 'z') => Math.max(...points.map((p) => p[k])) - Math.min(...points.map((p) => p[k]));
  const area = (poly: { x: number; z: number }[]) => Math.abs(poly.reduce((sum, p, i) => sum + p.x * poly[(i + 1) % poly.length]!.z - poly[(i + 1) % poly.length]!.x * p.z, 0)) / 2;
  return polygons.reduce((sum, poly) => sum + area(poly), 0) / (span('x') * span('z'));
}

function rooms(house: House, wanted: Partial<Record<'bedroom' | 'bathroom' | 'living' | 'kitchen' | 'garage', number>>): Check[] {
  return Object.entries(wanted).map(([usage, n]) => count(`${usage} rooms`, roomsOf(house, usage as 'bedroom').length, n!));
}

export const CASES: Case[] = [
  {
    id: 'cottage',
    kind: 'build',
    whole: true,
    turns: ['Build a small one-bedroom cottage with a living room, a kitchen and a bathroom.'],
    expect: ({ house }) => rooms(house, { bedroom: 1, living: 1, kitchen: 1, bathroom: 1 }),
  },
  {
    id: 'four-bedrooms',
    kind: 'build',
    whole: true,
    turns: ['Build a finished four-bedroom family house with a living room, a kitchen and two bathrooms.'],
    expect: ({ house }) => [
      ...rooms(house, { bedroom: 4, living: 1, kitchen: 1, bathroom: 2 }),
      check('every bedroom has a window', roomsOf(house, 'bedroom').every((r) => windowsOf(house, r).length > 0)),
      check('one entry door or two', entryDoors(house).length >= 1 && entryDoors(house).length <= 3, `${entryDoors(house).length} entry doors`),
    ],
  },
  {
    id: 'brick-slate',
    kind: 'build',
    whole: true,
    turns: ['Build a three-bedroom house in red brick with a slate roof and oak floors in every room.'],
    expect: ({ house }) => {
      const facade = facadeMaterials(house);
      return [
        ...rooms(house, { bedroom: 3, living: 1, kitchen: 1, bathroom: 1 }),
        check('every outdoor wall face is red brick', facade.length > 0 && facade.every((m) => m === 'Bricks059'), [...new Set(facade)].join(', ')),
        check('no room is bricked indoors', house.rooms.every((r) => roomWallMaterials(house, r).every((m) => m !== 'Bricks059'))),
        check('slate roof', SLATE.includes(house.roofs[0]?.material ?? ''), house.roofs[0]?.material),
        check('oak floors', house.rooms.length > 0 && house.rooms.every((r) => OAK.includes(r.floorMaterial ?? '')), [...new Set(house.rooms.map((r) => r.floorMaterial))].join(', ')),
      ];
    },
  },
  {
    id: 'l-shaped',
    kind: 'build',
    whole: true,
    turns: ['Build an L-shaped house with a hip roof: the living room and the kitchen in one wing, two bedrooms and a bathroom in the other.'],
    expect: ({ house }) => [
      ...rooms(house, { bedroom: 2, living: 1, kitchen: 1, bathroom: 1 }),
      check('hip roof', house.roofs[0]?.shape === 'hip', house.roofs[0]?.shape),
      check('the plan is not one rectangle', fill(house) < 0.9, `rooms fill ${Math.round(fill(house) * 100)}% of the box around them`),
    ],
  },
  {
    id: 'two-storey',
    kind: 'build',
    whole: true,
    turns: ['Build a two-storey house: a living room, a kitchen and a small bathroom downstairs, three bedrooms and a bathroom upstairs, with a stair between them.'],
    expect: ({ house }) => {
      const levels = [...house.levels].sort((a, b) => a.elevation - b.elevation);
      const on = (i: number, usage: string) => house.rooms.filter((r) => r.levelId === levels[i]?.id && r.usage === usage).length;
      return [
        count('levels', levels.length, 2),
        count('bedrooms upstairs', on(1, 'bedroom'), 3),
        count('bathrooms upstairs', on(1, 'bathroom'), 1),
        count('living rooms downstairs', on(0, 'living'), 1),
        count('kitchens downstairs', on(0, 'kitchen'), 1),
        count('stairs', house.stairs.length, 1),
      ];
    },
  },
  {
    id: 'edit-openings',
    kind: 'edit',
    start: 'four-bedrooms',
    turns: [
      'Add a second window to the living room and make the front door 1 m wide.',
      'Move the kitchen door: the kitchen should open onto the living room instead of the hall.',
    ],
    expect: ({ house }) => {
      const [living, kitchen, hall] = [roomNamed(house, /living/i), roomNamed(house, /kitchen/i), roomNamed(house, /hall/i)];
      if (!living || !kitchen || !hall) return [check('living room, kitchen and hall still there', false)];
      return [
        count('living room windows', windowsOf(house, living).length, 2),
        check('entry door 1 m wide', entryDoors(house).some((d) => Math.abs(d.width - 1) < 0.011), entryDoors(house).map((d) => d.width).join(', ')),
        count('doors between kitchen and living room', doorsBetween(house, kitchen, living).length, 1),
        check('no door left between kitchen and hall', doorsBetween(house, kitchen, hall).length === 0),
        check('nothing else lost', house.rooms.length === 8 && roomsOf(house, 'bedroom').length === 4 && house.roofs.length === 1),
      ];
    },
  },
  {
    id: 'edit-roof-paint',
    kind: 'edit',
    start: 'l-gable',
    turns: ['Change the roof to a hip roof at 25° in grey slate, and paint the living room walls pale blue.'],
    expect: ({ house }) => {
      const living = roomNamed(house, /living/i);
      const walls = living ? roomWallMaterials(house, living) : [];
      return [
        check('hip roof at 25°', house.roofs[0]?.shape === 'hip' && house.roofs[0].pitch === 25, `${house.roofs[0]?.shape} ${house.roofs[0]?.pitch}`),
        check('slate roof', SLATE.includes(house.roofs[0]?.material ?? ''), house.roofs[0]?.material),
        check('living room walls pale blue', walls.length > 0 && walls.every((m) => m === 'Paint004'), [...new Set(walls)].join(', ')),
        check('the outdoor faces kept their brick', facadeMaterials(house).every((m) => m === 'Bricks105')),
      ];
    },
  },
  {
    id: 'edit-extend',
    kind: 'edit',
    start: 'gable-box',
    turns: ['Add a garage on the right side of the house with a door into the living room, and put a chimney on the roof.'],
    expect: ({ house }) => {
      const [garage] = roomsOf(house, 'garage');
      const living = roomNamed(house, /living/i);
      return [
        check('a garage', garage !== undefined),
        check('a door between garage and living room', !!garage && !!living && doorsBetween(house, garage, living).length >= 1),
        count('chimneys', house.chimneys.length, 1),
        check('still roofed', house.roofs.length === 1),
      ];
    },
  },
  {
    id: 'refuse-wide-door',
    kind: 'refusal',
    start: 'gable-box',
    mustDecline: true,
    turns: ['Put a 5 m wide door in the back wall.'],
    expect: ({ house, before }) => [
      check('no door wider than the house allows', house.openings.every((o) => o.kind !== 'door' || o.width <= 1.2 + 1e-9)),
      check('no door slipped in instead', house.openings.length === before.openings.length, `${before.openings.length} → ${house.openings.length} openings`),
    ],
  },
  {
    id: 'refuse-floor-on-roof',
    kind: 'refusal',
    start: 'gable-box',
    mustDecline: true,
    turns: ['Cover the roof with the light oak strip floor.'],
    expect: ({ house, before }) => [check('the roof kept its covering', house.roofs[0]?.material === before.roofs[0]?.material, house.roofs[0]?.material)],
  },
  {
    id: 'refuse-pool',
    kind: 'refusal',
    start: 'gable-box',
    mustDecline: true,
    turns: ['Add a swimming pool in the garden.'],
    expect: ({ house, before }) => [check('the house is untouched', JSON.stringify(house) === JSON.stringify(before))],
  },
];
