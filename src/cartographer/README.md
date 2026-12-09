# Cartographer

The Cartographer is the map editor: a map is a stack of Plan, Drawing and Picture layers over one vector graph of walls, doors and rooms, drawn from tile packs and published to the Atlas. It also authors the tile packs themselves (the admin's library packs and a DM's own). This folder is a vertical slice (#1327): everything only the Cartographer uses lives here, and the rest of the app sees it through `public/` alone. The full design record and how each part works are in `context/features/cartographer.md`.

It is not the live encounter runner. The battle map a fight is played on is `src/lib/battlemap/`, which reads the map model from `public/lib/`; do not merge them.

## Folders

- `views/` holds the route views (the map list, the start page, the editor, Bring a map, the tile pack manager); the router imports these directly.
- `components/` holds the editor's screen: the bar, the tool rail and its options slips, the drawer, the canvas and its panels.
- `composables/` holds the editor's state and data access: the canvas editor, painting, the plan's undo stack, the structure read models, the published sites.
- `lib/` holds the pure logic: drawing and rendering the map, paint operations, the wall graph's editing (`wallEdit/`), tiles, motion and light.
- `stores/ui.ts` holds the editor's UI state (Pinia id unchanged), with its tests beside it.
- `public/` holds the only files other code may import (below).

## Public surface

- `lib/`: the map model the rest of the app reads.
  - `packSchema`, `structure`, `structure.types`, `cellSignature`, `area`, `edges`, `edgeHover`, `wallGraph`, `brushWalls`, `groundRaster`, `groundRegions`, `keymap`: the Atlas's site plan, zoning, doors and region brush (`src/lib/locations/`, `src/composables/locations/`), and the `src/test/` brush helpers.
  - `lights`, `lightMask`, `drawFrame`, `doorLeaf`: the battle map's light, darkness and doors (`src/lib/battlemap/`, `BattleMapLiveLayer`).
  - `bake`, `dressing`, `drawLights`, `mapOcclusion`, `packLoader`, `stylePresets`, `styledPlay`, `tools`: the site map editor and map export (`SiteMapEditor`, `src/lib/mapImport/`).
  - `authoringPlan`, `generationBudget`, `generationLiveness`, `packCoverage`, `validatePack`, `userPack.types`: tile-pack authoring, read by the admin's library tile-pack screens, by `supabase/functions/tile-pack-generator/` and `_shared/agent/mapPlan.ts` (by relative path, so their own imports stay relative and edge-safe), and by `scripts/cartographer-pack*` and `scripts/publish-tile-pack.ts`.
- `composables/`: `useDungeonMaps` (maps, read by the Atlas, Dungeon Craft and Bring a map), `useMapPublish`, `useMapExport` (the site map editor), `useTilePacks`, `useLibraryTilePacks` (the admin's tile-pack screens).
- `components/`: `MapWorkbench`, `CartographerPublishModal`, `CartographerAiStyleModal` (the Atlas's site map editor), `MapGridLineUp`, `PictureGridFields` (the Atlas's grid line-up).

## Rules

A module outside `src/cartographer/` may not import from it except `src/cartographer/public/`; `src/router/routes.ts` may also import `views/`. Inside, `lib/` and `public/lib/` sit below the slice's composables, components, views and store, and the store below composables. `npm run arch:graph` enforces both (`slice-boundary*`, `slice-lib-no-upper-layers`, `slice-stores-no-composables`), and `src/sliceBoundary.test.ts` holds test files, which dependency-cruiser skips, to the boundary. The scripts under `scripts/` are tooling and may reach further.
