# @housecrafter/textures

Twenty-six house materials from [ambientCG](https://ambientcg.com) (CC0 1.0, see `CREDITS.md`): real 1K texture maps with their real-world tile size, the surface slots each may go on, and its credit.

```sh
cd packages/textures && npm install && npm test   # manifest check (Vitest)
npm run typecheck                                 # tsc --noEmit
```

## Loading in the web app

`MATERIALS` (`src/materials.ts`) is the catalogue. Each entry is a `MaterialInfo` from `@housecrafter/domain`, so it goes straight into `createMaterialRegistry(MATERIALS)`, plus:

- `maps` — `color`, `normal`, `roughness` and, for 11 of them, `ao`; paths relative to this package, `assets/<id>/<map>.jpg`, all 1024 px wide (some 1024×512).
- `tileSizeMeters: { u, v }` — what one repeat of the maps covers, u along the image width. Repeat = surface size ÷ tile size.
- `credit` — ambientCG URL, author, license. Show `RECOMMENDED_CREDIT` somewhere in the app.

Serve `assets/` as static files (for Vite, copy it into `public/textures/` or point a static route at it) and resolve paths with `textureUrl('/textures', m.maps.color)`. With Three.js:

```ts
const tex = loader.load(textureUrl('/textures', m.maps.color));
tex.colorSpace = THREE.SRGBColorSpace;            // color only; normal/roughness/ao stay linear
tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
tex.repeat.set(widthM / m.tileSizeMeters.u, heightM / m.tileSizeMeters.v);
// MeshStandardMaterial({ map, normalMap, roughnessMap, aoMap }).
```

Normals are the OpenGL variant (`NormalGL`), which Three.js expects.

## Assets

`scripts/fetch_assets.py <id> …` downloads ambientCG's 1K-JPG set and rewrites only the maps above (colour q82, normal q90, roughness/AO greyscale q80): 10.6 MB for all twenty-six. Tile sizes are ambientCG's published dimensions where it has them; the rest (commented `est.` in the manifest) were sized from brick, plank, slate and board widths in the image.

## Changes from the catalogue proposal

Each candidate's colour map was looked at before it was kept. Three were swapped:

- **Facade 021 A → Wood Siding 009.** Every ambientCG `Facade` asset is a glass office tower with windows baked in, which a house wall cannot use; cream lap siding is the house façade the set was missing.
- **Painted Plaster 010 → Painted Plaster 004.** 010 is peeling plaster over exposed brick, a ruin rather than an interior wall; 004 is a clean warm yellow paint.
- **Roofing Tiles 013 A → Roofing Tiles 014 A.** 013 A is near-uniform dark grey and reads as a flat colour from a roof's distance; 014 A is a terracotta pantile.

Bricks 113 A is cut stone rather than brick and ships as "Rough stone wall".

## Doors, frames and fixtures

Six materials were added so every surface slot has a real texture:

- **Wood 095, Wood 049, Wood 051** (light ash, oak, espresso) on `doorLeaf` and `openingFrame`: plain veneers with a fine grain that still reads on a 0.9 m leaf or a 7 cm frame.
- **Metal 032** (grey aluminium) on `openingFrame`, **Metal 009** (brushed stainless steel) on `fixture` and `openingFrame`.
- **Porcelain 001** (white gloss) on `fixture`, `doorLeaf` and `openingFrame`: the white lacquered door and frame, since ambientCG has no clean painted wood.
- **Tiles 107** (white wall tiles) is now also allowed on `fixture`, for tiled showers and splashbacks.

Every ambientCG `PaintedWood` was looked at and left out: all are weathered, stained boards. Metal 050 A (aluminium) was dropped because its colour map is near-white and reads as white plastic without a metalness map, which this manifest does not carry; Metal 032's grey reads as an aluminium frame either way.
