# Cartographer

The Cartographer is the map editor: a map is a stack of Plan, Drawing and Picture layers over one vector graph of walls, doors and rooms, drawn from tile packs and published to the Atlas. It also authors the tile packs themselves (the admin's library packs and a DM's own). This folder is a vertical slice (#1327): everything only the Cartographer uses lives here, and the rest of the app sees it through `public/` alone. The full design record and how each part works are in `context/features/cartographer.md`.

It is not the live encounter runner. The battle map a fight is played on is `src/lib/battlemap/`, which reads the map model from `public/lib/` and the grid from `src/lib/map/`; do not merge them.

## Folders

- `views/` holds the route views (the map list, the start page, the editor, Bring a map, the tile pack manager, and the Atlas's full-screen Edit map, `PlaceMapEditorView`); the router imports these directly.
- `components/` holds the editors' screens: the workbench, the bar, the tool rail and its options slips, the drawer and its panels (the Zoning list among them), the publish and AI-style dialogs, the site map editor the Atlas opens, and the admin's tile-pack screens (`tilePacks/`).
- `composables/` holds their state and data access: the canvas editor, painting, the plan's undo stack and palette, structure read models, publishing and export, the drawing's autosave, Bring a map, the tile packs.
- `lib/` holds the pure logic: drawing, baking and rendering a map, paint operations, the wall graph and its editing (`wallEdit/`), ground and dressing, tiles, motion, the publish plan and the rooms the walls find, the zoning brush, and export to another VTT.
- `stores/ui.ts` holds the editor's UI state (Pinia id unchanged); `test/` holds the brush fixtures the slice's tests share.
- `public/` holds the only files other code may import (below).

## Public surface

Kept small on purpose (#1327): the Atlas mounts the editor through its route view and reads the map model, never the editor's parts. Until the Atlas's site-map editing moved in, this list was forty modules long and the two features imported each other.

- `lib/`, the map model:
  - `packSchema`, `structure`, `structure.types`: the map rows' shape, and the rooms, ways and stairs a drawing finds. The Atlas's site structure read (`useSiteStructure`) reads the structure; the map row types in `src/types/` read `packSchema`'s types.
  - `publishStaleness`: how far the Atlas's published copy lags the drawing. The Atlas hands over its own regions and doors and gets back the count and the diff the publish review shows (`useSiteStructure`).
  - `lights`, `lightMask`, `drawFrame`, `doorLeaf`: the battle map's light, darkness and doors (`src/lib/battlemap/`, `BattleMapLiveLayer`), which stays its own folder.
  - `authoringPlan`, `generationBudget`, `generationLiveness`, `packCoverage`, `validatePack`: tile-pack authoring as the server runs it (`supabase/functions/tile-pack-generator/`), by relative path, so their own imports stay relative and edge-safe.
- `lib/styleFit`: fits a canvas to the shape and pixel budget an image model accepts (the AI styler's input here, and the painted finish in `src/mapwright/`).
- `lib/`, cutting a battle map out of a town (#1456 story 17), read by `src/mapwright/`:
  - `edgeRules`: what each wall type and outdoor bound stops (walk, sight, room), the one table every reader of the wall graph uses (#1465).
  - `siteCut.types`: the contract, a square as plain geometry in 5 ft cells.
  - `siteCut`: the square turned into an editable Drawing (ground regions, walls and doors, props, labels); all clipping happens here.
  - `siteCutMaterials`: which published tile set each part is painted with.
- `composables/`: `useDungeonMaps` (Dungeon Craft's map tab, the site structure read), `useOpenSiteDrawing` (the Atlas's empty map, "Draw one"), `useSiteCutMaps` (`src/mapwright/`: makes and removes the battle map of a cut square).
- `components/`: `LibraryTilePackPanel` (the admin's content tab), `MapGridLineUp` and `PictureGridFields` (the Atlas's grid line-up for a picture map).

Not in the slice:

- The grid kernel, `src/lib/map/`: cell signatures, grid edges and the edge under the pointer (`edges`, `edgeHover`, `cellSignature`), outlines and the cells inside them (`polygon`, `regionShape`), and the drawing gestures (`gestures/`). The Atlas, the slice and the battle map all stand on it, and it imports nothing but itself and `src/types/`, type imports included (`map-kernel-pure` in `.dependency-cruiser.cjs` for runtime imports, `src/lib/map/kernelBoundary.test.ts` for every import, since dependency-cruiser does not see `import type`; `cellSignature` keeps a relative import because the server's `_shared/agent/mapPlan.ts` reads it), so none of them reaches another through it. One link remains at the type level only: two of the row types it imports (`dungeonMap.types`, `mapLive.types`) name types from `public/lib/packSchema`. Until it was cut out, the site model and the map model each imported the other's grid helpers: one plan described from two folders.
- The Atlas's site model (`useSiteDoors`, `useLocationMapRegions`, `doors`, `planCanvas`, `siteReadiness` in `src/*/locations/`, read by quests, the run view and the AI table too), the picture and file helpers in `src/lib/mapImport/`, and the battle map in `src/lib/battlemap/`. The slice reads these; `src/lib/locations/` reads nothing of the slice.

## Rules

A module outside `src/cartographer/` may not import from it except `src/cartographer/public/`; `src/router/routes.ts` may also import `views/`. Inside, `lib/` and `public/lib/` sit below the slice's composables, components, views and store, and the store below composables. `npm run arch:graph` enforces both (`slice-boundary*`, `slice-lib-no-upper-layers`, `slice-stores-no-composables`), and `src/sliceBoundary.test.ts` holds test files, which dependency-cruiser skips, to the boundary. The scripts under `scripts/` are tooling and may reach further.
