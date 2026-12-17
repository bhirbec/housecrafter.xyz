# @housecrafter/textures

Sixty-seven house materials from [ambientCG](https://ambientcg.com) (CC0 1.0, see `CREDITS.md`): real 1K texture maps and a picker thumbnail, with their real-world tile size, the surface slots each may go on, and its credit.

```sh
cd packages/textures && npm install && npm test   # manifest check (Vitest)
npm run typecheck                                 # tsc --noEmit
```

## Loading in the web app

`MATERIALS` (`src/materials.ts`) is the catalogue. Each entry is a `MaterialInfo` from `@housecrafter/domain`, so it goes straight into `createMaterialRegistry(MATERIALS)`, plus:

- `maps` — `color`, `normal`, `roughness` and, for 31 of them, `ao`; paths relative to this package, `assets/<id>/<map>.jpg`, all 1024 px wide (some 1024×512). `thumb` is the centre square of the colour map at 160 px, under 15 KB (tested): show it in pickers and lists so they never load a 1K map.
- `tileSizeMeters: { u, v }` — what one repeat of the maps covers, u along the image width. Repeat = surface size ÷ tile size.
- `tags` — words the material is also asked for by (colour, what it is made of, other names), so `resolveMaterial` in the domain finds "grey slate" or "timber cladding".
- `credit` — ambientCG URL, author, license and `verified`, the ISO date the asset was last looked up through ambientCG's API (how is in `CREDITS.md`). Show `RECOMMENDED_CREDIT` somewhere in the app.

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

`uv run scripts/fetch_assets.py <id> …` downloads ambientCG's 1K-JPG set in memory, rewrites only the maps above (colour q82, normal q90, roughness/AO greyscale q80) and writes the thumb (q80); `uv run scripts/fetch_assets.py --thumbs` rewrites every thumb from the colour maps on disk, without the network. 33 MB for all sixty-seven (`du -sh assets` says 33M), under 1.5 MB per material (tested). Tile sizes are ambientCG's published dimensions where it has them; the rest (commented `est.` in the manifest) were sized from brick, plank, slate and board widths in the image.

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

## Second batch

Sixteen more, each colour map looked at first:

- **Façades:** Plaster 002 (white render), Bricks 084 (sandstone rubble), Bricks 060 (white painted brick), Bricks 066 (grey stone blocks).
- **Roofs:** Roofing Tiles 003 (rectangular slate); Corrugated Steel 005 (galvanised) also on walls.
- **Floors and wet rooms:** Tiles 136 A (offset kitchen tiles, walls and fixtures), Tiles 071 (hexagon mosaic), Tiles 138 (black slate), Tiles 139 (limestone), Concrete 048 (polished concrete), Wood Floor 066 A (light laminate).
- **Doors and frames:** Painted Wood 009 C (off-white) and 008 A (blue) on `doorLeaf` and `openingFrame`, the cleanest painted woods ambientCG has; Metal 027 (black powder coat) and Metal 046 A (anthracite) on `openingFrame` and `fixture`.

Left out: Wood Siding 011 (cedar shingles) ships no roughness map, and every other ambientCG siding is mossy; ambientCG has no fibre-cement siding. Metal 030 was swapped for Metal 046 A because its colour map is a near-uniform gradient.

## Third batch

Fourteen more, each looked up through ambientCG's API and its colour map looked at first:

- **Façades:** Bricks 059 (red brick) and Bricks 058 (charcoal brick), the colourways of the white painted brick already shipped.
- **Interior walls:** Painted Plaster 001 (red), Paint 004 (pale blue), Wallpaper 001 A (white woodchip; ambientCG's wallpapers are all woodchip) and Planks 009 (pine board panelling, also on ceilings).
- **Floors:** Tiles 027 (terracotta), Fabric 022 (navy cord carpet), Wood Floor 034 (herringbone), Travertine 009.
- **Roofs:** Roofing Tiles 015 A (grey pantile) and Gravel 035 (ballast for flat roofs, `roof` only).
- **Worktops:** Marble 016 (black) and Granite 002 A (grey), also on floors, walls, stairs and columns.

Left out:

- **Bricks 106 A to 112 A** are cut sandstone blocks like Bricks 113 A, not red brick.
- **Painted Plaster 006, 010, 015 and 016** are peeling or broken plaster, two of them over exposed brick; **002, 003 and 005** are a clean colour under white chips and patches. Paint 004 is the clean coloured wall instead.
- **Carpet 012** (navy pile) and **Tiles 131** (geometric encaustic floor) looked right but weigh 1.5 MB and 1.2 MB; Fabric 022 is the navy carpet at half the size.
- **Sheet Metal 001 to 004** are perforated sheets with an opacity map, and no search of ambientCG (seam, standing, metal roof, roofing, ribbed, zinc) finds a standing-seam roof.
- **Roofing Tiles 013 A** stays out for the reason above; 015 A is a lighter grey whose tiles differ from one another.

## Columns, railings and chimneys

The slots of the newer object kinds go to the materials those objects are built from:

- `column` — concrete, stone slabs, every brick, stone and render façade, plaster and paint, wood veneers, painted wood, black and anthracite steel.
- `railing` — the four plain metals, the wood veneers and the painted woods (the timber fence).
- `chimney` — every brick and stone façade, the white render and the off-white plaster.
- `fixture` also takes the wood veneers and painted woods (built-in cabinets) and every stone slab, terrazzo and polished concrete (worktops).
- `roomCeiling` also takes polished concrete, the wood veneers and the pine boards.

`src/defaults.ts` names what an unset slot is drawn with; the test checks each default is allowed on its slot.

## Fourth batch

Eleven more, chosen for what houses were missing rather than for count, each looked up through ambientCG's API and its colour map looked at first:

- **Facades:** Planks 028 (red painted board cladding), Planks 021 (pine board cladding), Wood Siding 013 (weathered cedar shingles, also on roofs) and Concrete 034 (fair-faced concrete).
- **Roof:** Thatched Roof 001 A (thatch).
- **Floors and wet rooms:** Wood Floor 041 (dark rustic planks), Wood Floor 052 (chevron parquet), Tiles 101 (blue and white patterned), Tiles 108 (black square) and Tiles 133 A (pale aqua mosaic).
- **Walls:** Paint 005 (midnight blue).

New rooms start with a floor for their use: tiles in a bathroom and a kitchen, concrete in a garage; a flat roof starts with gravel. Left out: Sheet Metal 001–004 (speckled paint, not cladding), Roofing Tiles 007–010 (moss streaks), every other Wood Siding (dark and mossy at house scale) and Painted Plaster 007–018 (peeling).

