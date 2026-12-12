# Scriptorium

The Scriptorium is Grimoire's book editor: a document is a book of chapters, a handout is a book of one chapter on a paper, and you write on the page that prints, with a panel beside it describing what is selected. The Illuminator is the picture editor that treats the art inside them, and it opens over the book. This folder is a vertical slice (#1327), the pilot the AI table followed: a small standalone app that reads data kept elsewhere, and that the rest of the app sees through `public/` alone.

## Folders

- `components/` holds the editor, document list, handout dialogs and header, with the panel beside the page (`panel/`), the chapter list (`chapters/`), the book kit and the "/" menu list (`kit/`) and the Read as spreads notes (`inspect/`) inside.
- `composables/` holds the editor's data access and state: what is selected, pictures and their bakes, the printed book the layout reports, PDF export, embeds. Documents, chapters and handout sharing, which other features read too, are in `public/composables/`.
- `lib/` holds the pure logic: book layout, page flow, furniture, chapters, the book kit, the panel's rules, zoom, print checking, import and templates (`bookLayout/`, `chapters/`, `furniture/`, `inspect/`, `kit/`, `pageFlow/`, `panel/`).
- `tiptap/` holds the Tiptap extensions only the Scriptorium uses. Extensions shared with the rich text editor and the viewers stay in `src/lib/tiptap/`.
- `views/` holds the route views.
- `illuminator/` holds the picture editor, which opens over the book as a workbench (no route of its own): `components/` for its tools, stage and the AI actions, `lib/` for the recipe (`treatment.ts`, `applySteps.ts`), bakes, painted masks, grading, depth of field, edges, texture and vignette. Its workbench state, `useIlluminateWorkbench.ts`, sits beside `components/`.
- `data/templates/` holds the starting templates and `stores/ui.ts` the list filter state, plus the editor's Focus and zoom.
- `public/` holds the only files other code may import (below), laid out by the same layers: `components/`, `composables/`, `lib/`, `tiptap/`, `styles/` and `types.ts`.

## Public surface

- `types.ts`: the document, chapter and furniture types.
- `composables/`: `useScriptorium` (documents: the detail pages' Send to Scriptorium, quest payoffs and attachments, the canon, notice boards, presenting at the table, the world bundle), `useScriptoriumChapters`, `useStartScriptoriumDocument` (the canon's Open as book), `usePlayerHandouts` and `useHandoutShare` (the player's journal and handout view, presenting, the session's share list), `useGenerateScriptoriumDraft` and `useDescribeSurface` (the Familiar's draft and picture description cards).
- `components/`: `ScriptoriumReader`, `ScriptoriumDocumentView`, `HandoutAiLabels`, `HandoutShareControl`: a book or handout as the player and the quest runner see it. `PictureIlluminator`: the Illuminator on a stored picture of its own, outside any book (props `src`, `name`, `campaignId`; Done bakes the recipe and emits `done(url)`, a recipe with no steps emits `cancel`).
- `lib/`: `canIlluminate` (whether a picture can be opened in the Illuminator: only our own stored pictures), `entityEmbeds` and `scriptoriumImport` (Send to Scriptorium, the document import), `bookTransfer` and `campaignBundlePdf` (the campaign backup and World Bundle), `chapterPictureUrls`, `documentCardMeta`, `documentScope`, `editorConstants`, `looks`, `placedArtInFlow` (the player and quest views), `pagedStyles`, `printImages`, `inlineSameOriginAssets` (the Open Book's PDF export), `aiPicture`, `aiPictureCanvas` (the Illuminator's AI actions, shared with Refine picture in `src/ai/`) and `describeShapes`.
- `tiptap/descriptiveBlock.ts`: the shared viewer renders the block, and `src/lib/tiptap/viewerRender.test.ts` holds the two equal.
- `styles/`: the page and paper themes and the editor CSS, imported by `src/assets/main.css` and inlined into PDF exports (`fonts.css` by the Open Book's too).

## Rules

The Scriptorium reads other features' data (NPCs, monsters, items, spells, quests, the campaign) through their composables and owns nothing outside this folder except its routes (`src/router/routes.ts`) and its manual page (`src/manual/`).

A module outside `src/scriptorium/` may not import from it except `src/scriptorium/public/`; `src/router/routes.ts` may also import `views/`. `npm run arch:graph` enforces it (`slice-boundary`, `slice-boundary-between-slices`, `slice-boundary-router`), and `src/sliceBoundary.test.ts` holds test files, which dependency-cruiser skips, to the same rule. The scripts under `scripts/` are tooling and may reach further.

Layering inside the module mirrors the app: `lib/`, `illuminator/lib/` and `tiptap/` (and their `public/` counterparts) must not import this module's composables, components, views or store, nor `src/composables/` or `src/stores/`. `npm run arch:graph` enforces it.
