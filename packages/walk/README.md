# @housecrafter/walk

First-person walk mode of a Housecrafter `House`, on [Marble3](https://marble3.dev) (Three.js + Bullet in WebAssembly). The same house the design view draws: walls with their openings, room floors, stairs, fixtures and the roof, textured with `@housecrafter/textures` maps at their real size.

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

The pure layout (`wallPieces`, `doorLayouts`, `windowLayouts`, `floorLayouts`, `startPoint`) is exported too: each wall is one run of boxes split around its openings — a gap to the door's head, a wall kept below a window's sill and above every opening — a wall shared by two rooms is built once, and a run reaches half a thickness past a corner but not into a wall that carries straight on.

## Controls

Click the view to capture the mouse, then WASD or arrows to walk, mouse to look, Space to jump, **E** to open or close the nearest door, Esc to release the mouse. On a touchscreen Marble3 shows a stick and a jump button (no on-screen E yet).

## How it is built

- Walls, window glass, fixtures, the ground (a green 400 m slab) and closed doors are static Bullet boxes. An open door's box leaves the world and its leaf turns 90° to its swing side; closing is refused while the player stands in the doorway. Door state lives only in the handle.
- Floors above the ground get a trimesh slab collider; ground-floor rooms are drawn on the ground slab. A stair is drawn as steps and collides as one ramp, because Marble3's character does not step up.
- Materials are `MeshStandardMaterial`s with colour, normal, roughness and (when shipped) AO maps, one per manifest material, repeat 1 / `tileSizeMeters` on geometry whose UVs are in metres. An unset slot uses `DEFAULT_MATERIALS`. Sky blue background, Marble3's sun and ambient plus a hemisphere light.

## Not done

- No ceilings (the roof is seen from inside); no roof collider.
- Doors snap open and shut, no animation, and an open leaf does not collide.
- A stair steeper than about 37° (Marble3's walkable limit) cannot be climbed, and upper floors have no stairwell cut-out, so an upper slab over a stair blocks it.
- Walls are straight boxes; corners overlap rather than mitre, and the overlap can show where two different wall materials meet at a corner.
- No touch control for E, no HUD prompt near a door.
