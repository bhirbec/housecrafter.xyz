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

Each action is `{ name, description, input_schema, run(state, input) }`; `input_schema` is a JSON Schema object usable as an agent tool definition. `run` checks the input against that schema, builds a new state and accepts it only if `validateHouse` finds no new problem — so every invariant lives in `src/validate.ts`, and a failure returns the state untouched. Read actions (`get_house`, `list_objects`, `list_materials`, `validate_house`) return their answer in `data`; `validate_house` gives `issues` (broken invariants) and `warnings` (`designWarnings`: no entry door, a room without a door or reached only through a bedroom, no window, too small or too narrow for its use, a kitchen or bathroom without its fixtures, a room standing apart from the rest, overlapping rooms, no roof, a fixture in the wrong room).

- `start_from_plan` lays a whole house out on an empty plot in one edit: one of the plans in `src/plans.ts` (one to four bedrooms, an L, two storeys), built through `add_room`, `add_door`, `add_window`, `add_fixture`, `add_stair` and `set_roof`, so everything it makes is edited like anything else. A test holds every plan to no issue and no warning.
- `add_room` takes `wallIds` or `rect`. A rectangle reuses walls already on its sides, splitting a longer collinear wall where it sticks out, so a wall between two rooms is one object. `delete_room` with `walls: 'remove'` also takes away the walls no other room uses, with their openings.
- Rooms are named by id or by name wherever a room is asked for (`findRoom`); a name two rooms share is refused with their ids. `src/relations.ts` says what a wall separates (`boundaries`, `wallsBetween`, `touching`, `joins`) and which side of the house an outdoor face looks to (`faceDirection`: front is +Z, back -Z, left -X, right +X).
- `update_wall` drags walls joined at a moved end along with it, so rooms stay closed. When a wall's start slides along its own line its openings stay where they stand, and the edit is refused when one would no longer fit.
- An opening keeps 0.1 m of wall (`OPENING_MARGIN`) between itself and a corner, a wall joining its wall, a free end and other openings (`src/openings.ts`: `wallClearance`, `openingSlots`, `nearestOpeningOffset`). `add_door` and `add_window` without `offset` take the fitting place nearest the wall's middle; `add_fixture` without `position` stands the fixture against a free stretch of the room's walls, clear of doorways. Fixtures may not overlap.
- `add_door` takes `between` instead of `wallId`: two rooms, or a room and `"outdoors"` with an optional `side`; the house finds the shared wall, centres the door, and when none has room says how wide a door would fit or what the room does touch. `add_window` takes `roomId` (and `side`) the same way, an outdoor wall without a window first. `update_opening` moves a door with `between` and any opening with `wallId`, centred where it lands. Results and `delete_opening` say which two places the opening joined.
- `add_column`, `add_railing`, `add_chimney` and their `update_*`/`delete_*`: a column stands clear of walls, a chimney inside the walls under a roof (`remove_roof` takes the chimneys with it).
- `src/solids.ts` gives the boxes and cylinders each object is built from (`fixtureParts`, `columnParts`, `railingParts`, `chimneyParts`, `openingSolids`): the design view, the walk and its colliders all draw from them.
- `src/roof.ts` gives the roof both views draw (`roofSolid`): its underside rests on the outer top edge of the walls (the plate line) and runs on down by the overhang, so no gap shows between wall and roof; gable ends are the end wall carried up, in that wall's outdoor face; a wall lower than the others is carried up to the plate line. On a plan made of rectangles (an L, a T) each wing gets its own ridge, and a lower storey the upper one does not cover gets a flat roof of its own. `storeyBands` close the space between walls lower than their storey and the floor above. A chimney must stand over the rooms, not just inside the box around them.
- A roof sits on the highest level that has at least one wall (`roofLevel`), never on an empty level above it. `set_roof` and `update_roof` put it there and are refused with `conflict` while the house has no walls; `validateHouse` reports a roof on a level without walls or below a level with walls, so walls go up above a roof only once it is removed.
- `apply_material(target, slot, materialId)` checks the material against the catalogue passed to `createActions`; `materialId: null` clears a slot. `SurfaceSlot` adds `stair`, `fixture`, `column`, `railing` and `chimney` to the PRD's list; a refusal says in words which surfaces the material fits. `apply_material_to_group` dresses every surface of a kind at once (`facade`, `room_walls`, `floors`, `ceilings`, `roof`, door leaves and frames, window frames), optionally of one room. A material is taken by id, by name or by the words it is asked for by (`resolveMaterial`: "grey slate" fits both slates through their tags); when several fit, the edit says which others matched. `set_roof` and `update_roof` take a `material` the same way. `list_materials` searches by words within a slot or group and, when nothing found fits, says so in a `note` with what does.

`History` gives undo/redo over the immutable states; `history.group(fn)` (or `beginGroup`/`endGroup`) makes one agent turn a single undo step, and groups nest. `serialize`/`deserialize` give the save format; `deserialize` refuses another `schemaVersion` or an invalid house, fills the lists an older save does not have, and lets through what only a rule newer than the save objects to (`Issue.rule`), which the next edit of that object must then respect.
