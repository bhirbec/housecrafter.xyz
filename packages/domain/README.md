# @housecrafter/domain

The house model and the one set of actions that both the CAD panel and the AI agent call. Pure TypeScript: no DOM, no Three.js, no network, no storage.

```sh
cd packages/domain && npm install && npm test   # Vitest
npm run typecheck                               # tsc --noEmit
```

## Model

Metres and degrees; Y up, floor plan on X/Z; ids like `wall_1`. `House { schemaVersion: 1, levels, walls, rooms, openings, roofs, stairs, fixtures, columns, railings, chimneys }`, objects referring to each other by id. Roofs are flat, gable or hip; fixtures are countertop, sink, cabinet, washbasin, shower, bathtub and wc; railings are guardrails or fences. Types are in `src/types.ts`, bounds in `LIMITS` (`src/house.ts`).

## Actions

```ts
import { createActions, createHouse, createMaterialRegistry, History } from '@housecrafter/domain';

const actions = createActions({ materials: createMaterialRegistry(catalogue) });
const r = actions.add_room.run(createHouse(), { name: 'Kitchen', usage: 'kitchen', rect: { x: 0, z: 0, width: 4, depth: 3 } });
// r = { ok: true, state, changes: [{ text, ids }], select } | { ok: false, error: { code, message, field? } }
```

Each action is `{ name, description, input_schema, run(state, input) }`; `input_schema` is a JSON Schema object usable as an agent tool definition. `run` checks the input against that schema, builds a new state and accepts it only if `validateHouse` finds no new problem — so every invariant lives in `src/validate.ts`, and a failure returns the state untouched. Read actions (`get_house`, `list_objects`, `list_materials`, `validate_house`) return their answer in `data`; `validate_house` gives `issues` (broken invariants) and `warnings` (`designWarnings`: no entry door, a room without a door or reached only through a bedroom, no window, too small, overlapping rooms, no roof, a fixture in the wrong room).

- `add_room` takes `wallIds` or `rect`. A rectangle reuses walls already on its sides, splitting a longer collinear wall where it sticks out, so a wall between two rooms is one object.
- `update_wall` drags walls joined at a moved end along with it, so rooms stay closed. When a wall's start slides along its own line its openings stay where they stand, and the edit is refused when one would no longer fit.
- An opening keeps 0.1 m of wall (`OPENING_MARGIN`) between itself and a corner, a wall joining its wall, a free end and other openings (`src/openings.ts`: `wallClearance`, `openingSlots`, `nearestOpeningOffset`). `add_door` and `add_window` without `offset` take the fitting place nearest the wall's middle; `add_fixture` without `position` stands the fixture against a free stretch of the room's walls, clear of doorways. Fixtures may not overlap.
- `add_column`, `add_railing`, `add_chimney` and their `update_*`/`delete_*`: a column stands clear of walls, a chimney inside the walls under a roof (`remove_roof` takes the chimneys with it).
- `src/solids.ts` gives the boxes and cylinders each object is built from (`fixtureParts`, `columnParts`, `railingParts`, `chimneyParts`, `openingSolids`, `roofSolid`): the design view, the walk and its colliders all draw from them.
- A roof sits on the highest level that has at least one wall (`roofLevel`), never on an empty level above it. `set_roof` and `update_roof` put it there and are refused with `conflict` while the house has no walls; `validateHouse` reports a roof on a level without walls or below a level with walls, so walls go up above a roof only once it is removed.
- `apply_material(target, slot, materialId)` checks the material against the catalogue passed to `createActions`; `materialId: null` clears a slot. `SurfaceSlot` adds `stair`, `fixture`, `column`, `railing` and `chimney` to the PRD's list; a refusal says in words which surfaces the material fits.

`History` gives undo/redo over the immutable states; `history.group(fn)` (or `beginGroup`/`endGroup`) makes one agent turn a single undo step, and groups nest. `serialize`/`deserialize` give the save format; `deserialize` refuses another `schemaVersion` or an invalid house, fills the lists an older save does not have, and lets through what only a rule newer than the save objects to (`Issue.rule`), which the next edit of that object must then respect.
