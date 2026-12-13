# Illuminator

The Illuminator is Grimoire's picture editor. A picture carries a recipe (a versioned list of steps: AI result, crop, grade, depth of field, vignette, texture, edges, paper wash, paint and mask) and the baked image is a cache made from it. The Illuminator edits that recipe, renders it live, and bakes it to a stored picture. It opens over a Scriptorium book (the live recipe of a picture in the text or on the page), on a stored picture of its own through `PictureIlluminator` (it bakes on Done), on any record's picture (`EntityImageBlock`), and on a page of its own at `/illuminator`. This folder is a vertical slice (#1435, #1327): the rest of the app sees it through `public/` alone.

## Folders

- `components/` holds the workbench's parts: the tool rail, the stage, one panel per picture tool (crop, edges, grade, vignette, texture, wash, focus), the export menu and the AI actions section.
- `composables/` holds the AI action (`useIlluminatePicture`). The workbench's state, `useIlluminateWorkbench.ts` and `useWorkbenchPaint.ts`, sits at the top of the folder beside `toolKeys.ts`.
- `lib/` holds the pure recipe machinery: colour grading, depth of field, edge treatment and torn paper, texture, vignette, paper wash, the bake job and its Worker (`bake.ts`, `bakeWorker.ts`, `renderBake.ts`), the recipe's edit helpers (`recipeEdits.ts`, `washEdits.ts`) and paint chunk geometry.
- `paint/` holds the paint engine (`engine/`, tiles, strokes, brushes), the session with its layers and undo (`session/`), brush import, the compositor (`render/`) and the paint panels (`components/`).
- `views/` holds `IlluminatorView.vue`, the `/illuminator` page (the router imports it): upload a picture or choose one of yours, edit it in `PictureIlluminator`, and the baked result is already in your pictures.
- `public/` holds the only files other code may import (below).

## Public surface

- `lib/treatment.ts`: the recipe format (`IlluminateSettings`, the steps, `parseSettings`, `hasSteps`, `aiStepOf`, `hashSettings`). Read by the Scriptorium's picture editing, bakes, previews, panel, furniture, print and page painting.
- `lib/bakeLimits.ts`: `MAX_BAKE_EDGE`, the long edge a bake is capped at. A blank sheet's presets in the Scriptorium (`newSheet.ts`) are held to it.
- `lib/applySteps.ts`, `lib/crop.ts`: run a recipe on a canvas and the cropped size and base draw. The Scriptorium's print code lays out cropped pictures with them (`printImages.ts`).
- `lib/renderPreview.ts`: the live preview the book's pictures show (`usePicturePreviews`).
- `lib/bakeUpload.ts`: bake a recipe and upload it (`usePictureBakes`).
- `lib/ownedPictures.ts`, `lib/sweep.ts`: which stored pictures the Illuminator made, and the sweep that releases the ones a book drops (the book editor, picture editing and bakes, book settings, furniture URLs).
- `lib/paintQuota.ts`: the painting-canvas limit message and check (the panel, new sheet dialog, quota refresh).
- `lib/canIlluminate.ts`: whether a picture can be opened in the Illuminator (only our own stored pictures). Read by the Scriptorium's picture editing.
- `types.ts`: `WorkbenchTool` and `PictureTool`. Read by the picture chips, the panel and picture editing.
- `components/IlluminatorWorkbench.vue`: the full-screen workbench the book opens over the page and `PictureIlluminator` wraps.
- `components/PictureIlluminator.vue`: the Illuminator on a stored picture outside any book (props `src`, `name`, `campaignId`; Done bakes the recipe and emits `done(url)`, a recipe with no steps emits `cancel`). Its consumers are `src/components/common/entity/EntityImageBlock.vue` (the Illuminate button on every entity editor's picture, except canonical library art in `srd/`, since a bake is stored under the editor's own id; Done writes the new URL through `update:modelValue`) and `views/IlluminatorView.vue`.
- `components/RecipeQuickEdits.vue`: the quick edits (edges, colour, vignette, paper wash) as controls over a recipe (props `settings`, emit `change`). The Scriptorium's panel section wraps it with its shell, "More tools" and Reset.

## Rules

The Illuminator reads the campaign and storage through shared composables and owns nothing outside this folder. It never imports the Scriptorium. A module outside `src/illuminator/` may not import from it except `src/illuminator/public/`; the router may also import `views/` once the folder has any. `npm run arch:graph` enforces it (`slice-boundary`, `slice-boundary-between-slices`, `slice-boundary-router`) and `src/sliceBoundary.test.ts` holds test files to the same rule.

Layering inside the slice: `lib/` and `public/lib/`, and the paint engine, brushes, compositor, session, import and assets folders, must not import the slice's composables, components or views, nor `src/composables/` or `src/stores/` (`illuminator-lib-no-upper-layers`).

The bake runs in a Web Worker: `lib/bake.ts` starts `lib/bakeWorker.ts` by a relative `new URL`, so those two stay side by side.
