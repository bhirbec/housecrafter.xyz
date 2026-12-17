# @housecrafter/walk

First-person walk mode of a Housecrafter `House`, on [Marble3](https://marble3.dev) (Three.js + Bullet in WebAssembly). The same house the design view draws, built from the same solids (`@housecrafter/domain`'s `solids.ts`): walls with their openings, room floors and ceilings, stairs, fixtures, columns, railings, the roof and its chimneys, textured with `@housecrafter/textures` maps at their real size.

```sh
cd packages/walk && npm install
npm run dev          # demo of demo/sample-house.json; Vite prints the URL
npm run typecheck    # tsc --noEmit
npm test             # collider layout (Vitest, Node)
npm run smoke        # headless Chromium on the demo (once: npx playwright install chromium-headless-shell)
```

## API

```ts
import { mountWalk } from '@housecrafter/walk';

const walk = mountWalk(container, house, { textureBaseUrl: '/textures' });
// …
walk.dispose();
```

- `container` — an element with `position: relative` (or absolute); the game element fills it. Marble3 sizes its canvas to the window.
- `house` — a valid domain `House` (use `deserialize`).
- `options.textureBaseUrl` — where the textures package's `assets/` is served (`textureUrl(base, path)`); `walkSpeed` (m/s, default 3), `reach` (how far E reaches a door, default 2 m), `onDoorToggle(doorId, open)`, `spawn` (`{ position: { x, z }, lookAt?: { x, z } }`, where the feet start and what they face; default the first room's middle facing the first door) and `eyeHeight` (default 1.6 m).

The handle has `fps` and `player` (Marble3 objects), `doors` (`{ id, open, setOpen(open) }`), `toggleNearestDoor()`, `position()` (the player's feet), `teleport({ x, y?, z })`, `steer(dir | null)` (walks without pointer lock, for tests and scripted tours) and `dispose()`, which removes listeners and calls `disposeGame`.

The pure layout (`wallPieces`, `wallLeaves`, `doorLayouts`, `windowLayouts`, `floorLayouts`, `ceilingLayouts`, `fixtureLayouts`, `columnLayouts`, `railingLayouts`, `chimneyLayouts`, `startPoint`) is exported too: each wall is one run of boxes split around its openings — a gap to the door's head, a wall kept below a window's sill and above every opening — a wall shared by two rooms is built once, and a run reaches half a thickness past a corner but not into a wall that carries straight on. Each layout carries the box its object collides as.

## Controls

Click the view to capture the mouse, then WASD or arrows to walk, mouse to look, Space to jump, **E** to open or close the nearest door, Esc to release the mouse. On a touchscreen Marble3 shows a stick and a jump button (no on-screen E yet).

## How it is built

- **Walls.** Each box of a wall (`wallPieces`) is one invisible static Bullet box, and is drawn as two leaves (`wallLeaves`), each half the thickness: the left one all in the wall's left material, the right one all in its right material. So the reveals around an opening, a free wall end and the wall top show each material on its own half. At a square corner of two walls the outer leaves close the corner between them and the inner leaves stop at it, so no indoor material shows on the facade.
- **Openings** are real holes. Their frame bars, a window's pane and a door's leaf are `openingSolids(opening, wall.thickness)`: the frame is at most 0.1 m deep, so a 0.2 m wall shows 5 cm of reveal either side of it. A closed door collides as width × height × the wall's thickness; opening it takes that box out of the world and turns the leaf 90° to its swing side, and closing is refused while the player stands in the doorway. Door state lives only in the handle. A window collides as width × height × 0.02 on the wall's centre line.
- **Floors and ceilings.** Ground-floor rooms are drawn on the ground (a green 400 m slab, the one collider under them); floors above get a trimesh slab collider. Every room whose walls close has a ceiling on the same outline at the top of its lowest wall (`ceilingHeight`), with no collider. A stair is drawn as steps and collides as one ramp, because Marble3's character does not step up.
- **Roof.** `roofSolid(house, roof)`: the covering in the roof's material, its eaves and underside in a plain trim, gable ends and wall tops carried up in the material of the wall under them. `storeyBands` close the slit between a storey's walls and the floor above. No collider.
- **Fixtures, columns, railings, chimneys** are drawn part by part from `fixtureParts`, `columnParts`, `railingParts` and `chimneyParts`, and collide as one shape each: a fixture as its footprint × height, a column as size × height × size (a cylinder when round), a railing as length × height × 0.08 on its centre line. A chimney stands on the eaves of the house's first roof and has no collider.
- Marble3 gives every shape a 5 cm collision margin, so a box thinner than 10 cm (window glass, a railing) stops the player about 5 cm from its centre line rather than at its face.
- **Materials** are `MeshStandardMaterial`s with colour, normal, roughness and (when shipped) AO maps, one per manifest material, repeat 1 / `tileSizeMeters` on geometry whose UVs are in metres. An unset slot uses `defaultMaterial(slot, kind)` from `@housecrafter/textures`, as the design view does. The parts' fixed finishes (glass, metal, dark, white) are plain colours. Sky blue background, Marble3's sun and ambient plus a hemisphere light.

## Not done

- No roof or chimney collider.
- Doors snap open and shut, no animation, and an open leaf does not collide.
- A stair steeper than about 37° (Marble3's walkable limit) cannot be climbed, and upper floors have no stairwell cut-out, so an upper slab over a stair blocks it; the ceiling under it is not cut either.
- Wall joints are square-ended boxes, not mitres. A corner that is not a right angle, or where three walls meet without two of them in line, shows the whole end of the wall that fills it — its indoor leaf included — and an obtuse one leaves a wedge open on its outer side.
- An object collides as one box: nobody steps into a shower, and a jump (about 1.8 m) clears a railing or lands on a counter.
- No touch control for E, no HUD prompt near a door.
