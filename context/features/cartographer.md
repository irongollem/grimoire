# Cartographer — Tile-Based Battle Map Builder

> **Status:** M1–M8 implemented. M7 was resumed after #772 established a reliable schema-derived generation and QA contract. The spec below is the source of truth for design intent. The "As-built" appendix at the bottom records actual file paths per milestone.

## Overview

Cartographer is a tile-based battle map editor for DnD encounters. The DM paints maps on an infinite grid using brushes loaded from versioned **tile packs**. Output is a single baked image suitable for VTT import or table-screen display, with the underlying map data preserved as structured cell records so a future in-app VTT can consume it directly.

It is a **publishing tool**: it produces artifacts that are consumed elsewhere (Atlas locations, exported images). The underlying source maps are user-scoped private documents. Published maps land in [Atlas locations](world-building.md) via the existing `locations.map_url` field.

### Two entry points

Cartographer is reachable from the Make group in the nav (and, since the #1437 fix round, from the phone's More sheet and Look up: it is no longer `desktopOnly`, and opens the maps list, which with the editor already works on a phone), and a place's site map opens it. Until #1437 n3 it was also a tab of Dungeon Craft; that tab is gone and `/dungeon-craft?tab=cartographer` redirects to `/cartographer`:

| Entry point       | Where in nav                | Mental framing                                                      |
| ----------------- | --------------------------- | ------------------------------------------------------------------- |
| Publishing Tools  | Make group in sidebar | "I'm making a printable/exportable artifact"                        |

Routes (all):

- `/cartographer` — list of source maps (`dungeon_maps`)
- `/cartographer/new` — new map, opens the editor
- `/cartographer/:id` — editor for an existing map
- `/dungeon-craft?tab=cartographer` — redirects to `/cartographer` (the DC hub tab was removed in #1437 n3)

After save/delete, navigate to `/cartographer` (per the post-mutation rule in CLAUDE.md).

---

## Architecture Decisions (with reasoning)

These decisions are locked. The reasoning is preserved here so future agents understand the trade-offs without relitigating them.

### Rendering: Canvas 2D, multi-layer composite

**Chosen:** stacked offscreen `<canvas>` elements (floor / wall / object / annotation) composited each frame to a visible canvas. Dirty-rect redraws per stroke.

**Rejected:**

- **DOM (divs)** — 2500+ reactive nodes thrash on hover/drag; html2canvas export is unreliable.
- **WebGL / Pixi.js** — overkill for static tile painting. Kept as a future escape hatch if perf on huge maps demands it.
- **WebAssembly** — painting is GPU/draw-bound, not CPU-bound. WASM adds complexity with no win. Reserve for future pathfinding / fog-of-war / line-of-sight calc.

### Storage: two buckets, because shared and private are different access models

**Chosen:**

- **A DM's own packs** live in the private bucket `tile-packs/` under `<user_id>/<pack_id>/v<version>/`. Owners and members of campaigns the pack is shared into receive signed URLs.
- **Shared packs** live in the public, CDN-fronted bucket `library-tile-packs/` under `<library_tile_packs row uuid>/v<version>/`, and their rows live in `library_tile_packs` (#889). A map render pulls 20–60 tiles at once, so signing each one is the wrong shape for content meant to reach everybody.
- `public/cartographer/` is now **source material only** — the twelve manifests the seed script reads. Nothing in the app loads from it at runtime.

**Rejected:**

- One bucket for both. `tile-packs` is private and holds users' own packs; flipping it public to serve shared content would expose every one of them, and a single prefix bug in a mixed bucket is a data exposure rather than a display glitch.
- A hardcoded pack list. `BUNDLED_PACKS` in `MapWorkbench.vue` was exactly that until #889 S6 deleted it. A constant shadowing the table is the legacy path CLAUDE.md's rule 1 forbids, and it meant adding a pack needed a deploy.
- Keying shared objects by the pack's slug. Every registry bucket's bytes are read back through the CDN Worker, which consults neither storage RLS nor the bucket's `public` flag — so bytes are world-readable by URL and confidentiality comes from the path being unguessable. A library pack is authored in the open, tiles landing weeks before publication, so a name-derived path would put an unannounced pack one guess away. The row's uuid costs nothing and survives a rename.
- Public object URLs for _private_ packs — a guessable URL must not bypass ownership or campaign membership.

### The library lane (#889)

An app admin authors a shared pack from Admin → Content, through the same generation engine a Pro DM uses. A run carries exactly one of `tile_pack_id` or `library_tile_pack_id`; the library lane has no campaign, no Pro check and no credit charge, and is gated on `private.is_app_admin()`. The engine resolves a `PackTarget` (bucket, table, prefix, row id) from the run row's own foreign keys — never from anything the caller sends — which is what keeps the two lanes from bleeding into each other.

**Generation is free but accounted.** No credits are reserved or spent, yet every call still goes through `recordFreeGeneration`, so the real provider cost stays visible to cost reporting and `get_credit_calibration_hints`. Free to the admin is not free to us, and a cost nobody can see is one the calibration hints will quietly recommend cutting.

**Publishing is a server-validated transition, not a column write.** `publish_library_pack` refuses an incomplete pack: RLS cannot make that check, and a published pack with missing slots breaks the Cartographer for every DM who picks it. So `library_tile_packs.status` is a _publication_ gate — `draft`/`published`/`archived` — and never carries the user lane's `ready`/`failed`. A published pack cannot be deleted either; its `PackRef` is referenced by maps in every DM's campaign, so unpublishing is the retirement path.

**That gate asks about bytes, and until #900 it asked about declarations — which is not the same question.** It originally ran `validatePack`, which reports a slot present the moment the manifest names it with a URL; whether anything was ever stored at that URL never enters into it. The ten packs migrated by #889 S7 declare their full slot lists and hold no images at all, so `validatePack(...).valid` was `true` for every one of them and all twelve went out `published`. Measured against production on 21 Sep 2026, five DMs in six were being offered packs that drew nothing but procedural placeholders.

The gate is now `hasCompleteArt` (`src/cartographer/public/lib/packCoverage.ts`): every _required_ slot must carry a positive `byteSize`. `validatePack` is still called and its findings still ride along with a refusal — a duplicate slot or a non-WebP url is the likeliest reason a slot the admin thinks they filled is not being counted — but its boolean is no longer the gate. Migration `20260921000230` returned the ten artless packs to `draft`; `wood-interior` keeps its publication, being incomplete against its own declaration rather than empty.

**`packCoverage.ts` is the single answer to "what does this pack actually have".** It is read by the publish gate, by `generate_library_pack`'s slot selection and by all three admin components. Two notions of missing coexist deliberately: _undeclared_ (the manifest omits the slot — what `validatePack` and `createGenerationPlan`'s default `missingSlots()` see) and _undrawn_ (declared, no bytes — what everything in the admin lane means). Confusing them is what shipped the empty packs.

### One drawing module (#1065)

`src/cartographer/lib/drawMap.ts` is the one implementation of what a map looks like: floor and terrain, rock, walls, doors, joints, bounds, stamped objects, Dressing, glyphs and the render-time shadows. The live editor (`renderMap.ts`) and the offline bake (`bake.ts`) both call it. They used to carry a copy each and the copies had drifted: the bake had no fallback runtime and never drew rounded corners. A change to how a map looks is made once, in `drawMap.ts`, and reaches the editor and the published picture together.

**Two passes, two published images (#1073).** The battle map lays its grid between the floor and what stands on it ("props, trees, walls are ON the grid, the floor is UNDER it"), so `DrawMapInput.pass` splits the draw. `ground` draws the ground, cliff edges, `afterGround`, stairs down, the shadow layer, flat objects, flat dressing, lights, and then the rock. `standing` draws standing objects and dressing, stairs up, fences, hedges and pier sides, edges (walls, doorways, leaves, grates, sluices, decals), joints, `afterDressing` and glyphs, and nothing else. Absent or `all` is the whole map in the original order (rock after the stairs up, before the edges), which the live editor, the PNG download and the AI styler input still use. Rock belongs to the ground pass because it is the outer mass: the Water set's open sea is solid rock and its live glints are drawn under the grid. Publish bakes both in one `bakeMaps` call (`{ transparent: true, pass }` each), which share one size, origin and padding so one `map_layer_calibration` fits both, uploads them to the same bucket (the standing file named `<uuid>-stand.webp`) and writes `locations.map_layer_url` (ground) and `locations.map_layer_stand_url` (standing, null for a site published before the split, whose one picture is all ground). Map annotations (labels) are drawn by the standing bake only. Clearing the Drawing clears both columns. The uploads run together; a failed one releases those that landed (`releaseStoredUrl`, which the server refuses for a file a row names), and the images a Drawing write replaces are released by the server once no row (a campaign copy included) names them (#1422).

What stays with the callers is everything that is not pack content: the background fill, annotations and every editor-only overlay (grid, hover, previews, selection). Two hooks, `afterGround` and `afterDressing`, let the editor slot its grid and its derived-space outlines into the stack without `drawMap.ts` knowing about either. Like `renderMap.ts` it takes plain values only and must not import `vue`. The runtime lookup differs on purpose: the live editor falls back to the active pack for an unknown pack id, the bake does not, because a bake must not draw a map in a pack it was not painted with.

### Publishing art made outside the app (#891)

Since 14 Oct 2026 the library packs are painted outside the app, by an image agent on a subscription rather than the admin lane's API key, as edits of the base set (`src/assets/tile-base/`). `npm run tile-pack:publish -- --pack <id> --dir <folder>` puts one pack's finished art in: a folder of 128×128 WebP tiles at the paths a manifest names, the rotated slots included. It rebuilds the manifest at the current schema from the folder alone (a repaint replaces every slot, so two lanes' walls never mix in one pack), marks each tile with its AI provenance, uploads to R2 at `library-tile-packs/<row id>/v<n>/…` (on a local stack, to its own storage bucket of that name, never R2, whose keys in `.env.local` are the real ones), and writes the manifest last so it never names bytes that are not there yet. Dry run by default; `--write`, plus `--yes-production` off loopback.

**The row stays a draft.** Review it in Admin → Content and press Publish, which runs `hasCompleteArt`; `--publish` does the same from the script. A published version is never repainted in place: `--version <latest + 1>` drafts a new row beside it, which is how a repaint is compared with the art it would replace.

**`seed-library-tile-packs` must not be used for this.** It re-reads all twelve packs from `public/cartographer/` and keeps `byteSize` only for slots with a file on disk, so one run would erase every tile the admin lane ever made.

**The art is a sprite sheet cut afterwards (#1065).** A set is painted as a few sheets (one seamless floor, a structure sheet, scatter and glyphs) so it reads as one place, then cut into the 128×128 tiles. The manifest fields no tile can carry come from an optional `pack.json` beside the tiles (`SIDECAR_FILE`, parsed by `parsePackSidecar` in `scripts/lib/tile-pack-publish.ts`): `continuous` (category to period, a positive integer), `labels` (category to non-empty names) and `doorLeaf` (`hingeX` and `hingeY` from 0 to 1, `openDegrees` from 1 to 180). Every problem in the file is reported, not just the first, and nothing invalid is applied. It may also carry `palette` (category to `[r, g, b]`), the placeholder colours; a set that is new has no older row to keep them from. A set with no row at all is added with `--create --name "<Name>" --description "<text>"`: a draft version 1 with the newest published set's source and licence. The `town` (cobble and the four bound strips), `harbour` (deck planks, quay walls) and `earth` (the packed dirt of an unpaved lane; a pack has one floor, so it is a set of its own, with the town set's walls and doors to be complete) sets were first painted this way (#1465). The sidecar is the only source of these fields: `buildManifest` never inherits them from the older published version, for the same reason it never inherits slots. Without a `pack.json` the pack has none of them.

Rounded wall joints (`wallRoundJoint`) no longer exist: #1063 removed the category, its art slots and the renderer path. A rounded room now comes from the vector Brush, and Shift+click brush lines give a rectangular room corners rounded at the brush radius.

### Editing a library pack (#900)

Each row in Admin → Content opens an editor: the pack's name, description, licence, attribution source and sort order, a coverage bar, a slot grid, and a button that generates whatever is still blank.

**The description is the art bible, which is why editing it matters.** `createGenerationPlan` feeds it straight to the image model, and `update_library_pack` patches `manifest.name`/`manifest.description` alongside the columns so the two cannot drift — a rename that left the manifest stale would brief the next run from text the admin had already changed. `stone-dungeon` was carrying "Tiles in this pack are placeholder-generated until the AI generation pipeline ships M1 assets" as its brief, which is exactly what an unreachable field decays into.

**Generation against an existing pack fills gaps in place.** `generate_library_pack` keeps the pack's `pack_id`, `pack_version` and manifest, and plans jobs only for undrawn slots: `undrawnSlotIds`, optionally narrowed to the required floor, since a migrated pack declares ~53 slots of which 19 are load-bearing and each costs real provider spend. The planner always supported this (`createGenerationPlan`'s `selectedSlotIds`); what was missing was an action that targeted a row instead of creating one.

**The proof phase is conditional, and this is the subtle part.** `PROOF_SLOTS` is `floor:0`, `wallSegmentH:0`, `solidBlock:0`. A gap-filling run on a pack that already has those three plans none of them, and a run left in `proof_pending` with zero proof jobs can never reach `awaiting_approval` — that transition fires in `completeSlot` only when a proof job completes — so it would hang unadvanceable. Such a run opens directly in `generating` (`initialGenerationStatus`). `styleReferences` then falls back to downloading the pack's own existing proof-slot tiles, so the new art is briefed by the pack it is joining rather than by nothing.

**Uploading a tile is an edge action, not a client storage write.** `library-tile-packs` is declared `clientWrites: false, adminPrefixes: []` in `_shared/storage-policy.ts` and carries a select policy only — no browser holds a write path to this bucket, admin or otherwise. `upload_library_tile` is `completeSlot` minus the generation half: validate 128×128 WebP, upload at `${prefix}/${slotRelativePath(slot)}`, patch the manifest slot's `byteSize`. It deliberately does **not** write `ai_provenance`: `completeSlot` sets it on every normalize because everything that path writes is model output, and claiming provenance for a human-drawn tile would be a false Art 50 attestation, not a completeness fix. A pack keeps whatever provenance its generated tiles earned.

One consequence worth knowing when replacing a tile: the bytes land at the _same_ CDN path, because the path is derived from the slot's identity and not its contents. The slot grid stamps a cache-busting query on anything it uploads in-session; `byteSize` alone would not do, since two different 128×128 WebPs can encode to the same length.

**Ten of the twelve migrated packs shipped no art, and that was the pre-existing state, faithfully carried over.** Only `wood-interior` (24 tiles) and `celestial-observatory` (29) have real WebPs; the rest declare their full slot list and rely on `packLoader.ts` drawing procedural placeholder tiles from the manifest's `palette`. Filling them in is what the admin lane is _for_, one pack at a time, with no code change — and since #900 they are `draft`, so the picker stops offering them until they have art. The 53 tiles that do exist were produced before the generator learned to mark its output, so `scripts/seed-library-tile-packs.ts` embeds the XMP provenance packet as it uploads them (EPIC #611); `wood-interior` records `provider`/`model` as `unknown` because no record of how it was made survives, and the Art 50 obligation is to disclose _that_ an image is AI-generated, not to invent a model id.

The project is on **Supabase Pro tier** (250 GB egress/mo); tile-pack bandwidth is a non-issue.

### Asset format: WebP only

Project-wide policy. The pack loader **rejects any non-`.webp` asset**. Exports bake to WebP. The "Download PNG to your disk" button performs **client-side** canvas rasterisation — PNG never touches storage. Atlas uploads cap at 5 MB after WebP encoding; the bake retries once at lower quality, then at fewer pixels per cell, before erroring (see Bake to WebP).

### Rendering data: sparse cells with per-cell pack reference

**Chosen:** each painted cell stores its own pack reference, not just the map. Brushes carry their pack; switching themes mid-map changes future strokes only.

**Why per-cell pack?** This lets a single map mix themes cleanly (e.g. a dwarven hall opening into a natural cave). Each pack stays internally consistent — no muddy blending between zones. Each cell renders its variant from its own pack, regardless of what packs neighbouring cells use.

### Wall model: edge-based walls + optional cell-based solid blocks

**Chosen:** walls are stored on **cell edges**, not in cells. Walls live in one segment graph, `layers.walls` (#1125 decision 5): a wall on a grid line is keyed by its lattice edge key, `"x,y:N"` for the top of cell (x,y) and `"x,y:W"` for its left, so a lattice edge is stored once; an angled wall is keyed by a uuid and carries its own endpoints `a` and `b`. A segment with `visible: false` blocks sight and light but is not drawn (an imported wall over a picture that already shows it). Placed lights are `layers.lights`, keyed by uuid (migration 20261103093424). A separate **`solidBlock`** layer lets the DM place full-cell thick walls (5 ft of dressed stone, sand-filled battlement, mountain rock) when wall thickness is itself part of the dungeon's mass.

**Four of the edge types are outdoor bounds (#1465): `fence`, `hedge`, `cliff`, `pier`.** They live in the same graph, so Select, node editing and reshaping work on them, but none of them closes a found room (`roomWalls`, `public/lib/edgeRules.ts`). See [Outdoor bounds and names along a line](#outdoor-bounds-and-names-along-a-line-1465).

**Why both?**

- **Edge walls** keep playable floor space intact — a "10×10 room" _is_ 10×10 walkable squares, with walls on the perimeter edges. Matches DnD 5e grid semantics and how Foundry/Roll20/Dungeondraft model walls.
- **Solid blocks** preserve builder agency over wall thickness. A curtain divider and a sand-filled battlement should not be forced into the same visual mass; the builder picks. Solid blocks also model castle keeps, mountain passes, narrow corridors carved through rock — anywhere the wall has volume.

**Rejected:**

- Wall-as-cell exclusively — silently steals 25–40% of grid area to walls, doesn't VTT-round-trip cleanly.
- Edge-walls only — forces all walls to be thin; loses the dungeoneering aesthetic of thick masonry.

### Picture maps: tracing what the picture shows (#1197, canvas *Picture Maps*, 15 Nov 2026)

The canvas is claude.ai artifact `39kdbK11zv1jEXopuXHTRE`, frames `01 Delta` to `07 Find walls in the picture`, approved by the maintainer on 15 Nov 2026 ("the rough details are good, the fine details ill probably only find when im working on it"). Its one idea: on a map that is mostly a picture the DM draws what the picture already shows, walls, then rooms, then doors, and lines follow the picture, so nothing becomes a staircase of squares and nothing asks for tiles.

- **Trace the walls (frame 02).** Once the grid is lined up, the Base image slip offers **Trace the walls**, which opens Drawing on the Angled wall tool. On a map with a picture and no tiles, new walls start **Hidden** (`initialWallVisible`); the DM's own choice is never overwritten. An Angled wall run snaps to the end of any wall (`snapRunPoint` in `wallPick.ts`, reach 0.25 squares), and a gilt ring on its first point marks the click that closes the ring. A run needs three points before it can close, or it would lay a wall back over itself.
- **Freehand (frame 03).** A fifth Walls tool, key `P` (the canvas says G, which is the grid toggle). One drag is fitted to a few smooth nodes with the round brush's own fit (`runToWalls` / `outlineToWalls`), and its ends weld to a wall end or to its own start. Alt skips the welding.
- **Assign (frame 04).** Hovering lights the area a click would assign, painted floor or ring of walls, in the unbound amber (`wallFaces` caches the rings per `layers.walls`). With the Room kind an area that is already a room does not light, since the click would only select it. The zones list counts the rings that are not rooms yet.
- **Lasso and the zone brush (frame 05).** Lasso is a fourth way to trace a zone: one drag, closed and smoothed, stored as the zone's ring. The Zoning brush stamps round discs and unions them with the zone's shape (`zoneBrush.ts`); Alt carves, and `[` / `]` size it as they size the Drawing's brush. A zone holds one ring, so a stroke that leaves one piece is stored as that ring, and one that leaves several (a carve through the middle, a dab away from the zone, a zone with a hole) is stored as its squares with every piece kept: keeping only the largest deleted the rest of the zone far from where the DM painted (review of PR #1199). A stroke builds on the shape the palette last wrote (`regionStateNow`), not on the query row, so two quick strokes add up. Erase carves a ring-shaped zone instead of leaving its old outline behind. Squares stay underneath for fog, footprints and rules.
- **A door on any wall (frame 06, closes #1196).** The Zoning Door tool lights a door-wide stretch (5 ft or 10 ft) of whatever wall is under the pointer and a click cuts the door there (`doorCut.ts`): in the Drawing and as a way out, one undo step on the Plan's stack. That undo puts back only the walls the door changed (`editDrawing`), because the DM may have drawn since. The stretch is measured along the wall's drawn line (`wallStretch`), so a door on a curve is a full door wide and not one sampled piece of the curve. The Drawing's own undo and redo restore whole snapshots, so `editDrawing` notes each wall edit it makes and a restored snapshot has the later ones laid back over it: a Zoning door's wall never goes missing under its way out. A wall on a grid line is always its one 5 ft edge. The slip names the rooms the door would join before the click; with none it asks. A short drag where no wall is drawn places a free-standing hidden door, marked `freeStanding` on its wall: Alt-click deletes a free-standing door and turns a cut one back into wall, and only the mark can tell them apart (a free door may end on a wall's end; a cut door may be the whole of its wall). Click cycles and Alt-click removes every door, and the Drawing's door follows.
- **Find walls in the picture (frame 07).** `pictureTrace.ts` floods the page (the even ground round the drawing) in from the picture's edge, weighing hue above brightness so dark timber is told from a grey page, and proposes the outline of what is left as rings. Tried on seven painted building maps it found every outer wall in a few milliseconds. No model is called, so it costs nothing. It does not find walls between rooms, and a picture that fills its page edge to edge gives nothing; it has not been tried on caves or hand-painted maps. Proposals are dotted rings: a click drops or keeps one, and Keep writes them as ordinary hidden walls with nodes, one undo step. The picture is read from a second, `crossOrigin` copy at 8 pixels a square.

**A room with no wall follows the painted floor (14 Nov 2026).** Where floor meets nothing and no wall stands, a found room closes along the outline of the painted floor shape, not along the edges of its squares (`roomOutline.ts`; the maintainer: "even hand drawn maps convert the paint strokes into squares"). Only the outside of the painted floor counts: a shoreline between two materials has floor on both sides and still never divides a room, and a solid block's sides bound the floor it stands on. Shapes that do not touch are separate rooms even where their squares are neighbours. The squares underneath are unchanged, so a room's cells and signature do not move; only its `vertices` do. A found room is also drawn along its outline before it has a row (`foundRegionOf`).

**Floor follows its editable material vector.** The region source and shared clipped painter are described under "Editable material regions" below. Physical walls may follow a region boundary, but an unwalled material boundary remains editable and does not split rooms or block sight.

Doors live on edges (replacing the wall segment on that edge), exactly as in reality. Crossing a door = crossing an edge, not entering a cell. Grates and sluices (#1065) are edge segments too: they cut the space flood fill like walls and are not ways, so a canal passing through a grate does not join two rooms.

### Infinite canvas with crop-on-export

**Chosen:** no fixed map dimensions. Pan/zoom; sparse storage; export computes the bounding box of painted cells and pads with N cells of black before rasterising.

**Why?** It removes the "what size map should I create?" friction at start. Painting starts at origin and grows. Hard safety cap at 500×500 painted extent (≈70 MB raw PNG at 128 px tiles — past that browser memory dies). Soft warning at 200×200.

### Data preserved for future VTT

**Chosen:** even though the current focus is _image creation_, map data is stored as structured cell records. Each cell can carry first-class links to Grimoire entities (traps, encounters, features, notes, NPC spawns). This is the **USP** vs. Dungeondraft / Inkarnate — those export images; Cartographer exports images **and** keeps the navigable data behind them.

---

### Dressing: a prop library beside the packs, not inside them (#1062)

**Chosen:** generic props (tables, beds, coffins, campfires, 62 of them to start) live in their own shared library, `library_dressing`, with art in `dressing-images/srd/`. A DM places them on any map whatever pack painted it: a table is a table on marble, sand or lava rock. The packs keep their six themed object categories (a lava brazier, a marble statue); a pack chest and a Dressing chest on the same map is fine.

- **Opt-in per source, like every library.** `grimoire-dressing` is a `content_sources` row a DM switches on through the Enable button in the Place catalogue (or the book icon at its foot), and it starts off. Enablement decides what the picker offers, never whether a placed prop draws (the #954 rule): the renderer reads every `library_dressing` row.
- **Its own layer, not the object grid.** `layers.object` is keyed by one cell, so a stamp cannot span cells or overlap. `layers.dressing` is a record of placement uuid to `{ prop_id, x, y, rotation, z }`: a footprint of up to 4x4 cells, any angle, and `z` for stacking, because jsonb does not keep object key order and insertion order would not survive a reload.
- **The battle map gets Dressing through the bake.** The runner draws `locations.map_layer_url`, the image Publish bakes, and nothing under `src/lib/battlemap/` reads `dungeon_maps.layers`. A prop appears in play after a re-publish, with no runner change. Hiding or revealing single props in play is not built.
- **Library only in v1.** No DM-uploaded props and no per-user art overrides, so no campaign-scoped Dressing row exists. Both have precedents if they are ever wanted (`user_tile_packs`, `library_art_overrides`).

**Rejected:** adding the props as a seventh category to every pack, which would mean twelve copies of every table and a map whose furniture changes when its floor does.

## Tile Pack System

A tile pack is a versioned bundle of WebP assets keyed against a strongly-typed schema. The schema is the source of truth for what every pack must contain.

### Schema (`src/cartographer/public/lib/packSchema.ts`)

The schema is at **version 5**. Three kinds of category exist: `random` (interchangeable variants, a min and a max), `directional` (a fixed set of sides, optionally `variantsPerSide`) and `optional` (zero up to a max). The table below is generated from `TILE_PACK_SCHEMA`; the code is the source of truth, so re-read `packSchema.ts` rather than trusting this copy after a bump.

| Category                                                                                      | Required | Shape                                                                   |
| --------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------- |
| `floor`                                                                                       | required | 8 to 64 variants (64 so a continuous floor can be cut 8×8)              |
| `wallSegmentH`                                                                                | required | 2 to 6 variants                                                         |
| `wallSegmentV`                                                                                | required | 2 to 6 variants (rotation-derived from H)                               |
| `wallJoint`                                                                                   | optional | directional: L_NE, L_SE, L_SW, L_NW, T_N, T_E, T_S, T_W, CROSS          |
| `doorwayH`                                                                                    | required | 1 to 3 variants: the opening and its frame, in the wall band            |
| `doorwayV`                                                                                    | required | 1 to 3 variants (rotation-derived from `doorwayH`)                      |
| `doorLeaf`                                                                                    | required | 1 to 3 variants: the door alone, never squashed                         |
| `solidBlock`                                                                                  | required | 4 to 12 variants                                                        |
| `stairsUp`, `stairsDown`                                                                      | optional | directional: N, E, S, W                                                 |
| `curbH`, `curbV`                                                                              | optional | 0 to 6 variants: a low ledge on an edge between terrain and floor       |
| `curbPost`                                                                                    | optional | 0 to 2 variants: where a curb meets a wall or turns                     |
| `boundFence`, `boundHedge`, `boundCliff`, `boundPier`                                         | optional | 0 to 4 variants each: one horizontal strip per kind, turned to any angle (schema 5) |
| `terrainWater`                                                                                | optional | 0 to 64 variants: a continuous texture (water, sludge, lava, a stream)  |
| `edgeGrateH`, `edgeGrateV`                                                                    | optional | 0 to 3 variants each: bars across an opening in a wall                  |
| `edgeSluiceH`, `edgeSluiceV`                                                                  | optional | 0 to 3 variants each: a gate in a wall                                  |
| `wallDecal`                                                                                   | optional | 0 to 8 variants: a pipe mouth, a rat hole, a carving, drawn over a wall |
| `rubble`, `debris`                                                                            | optional | 0 to 4 variants each                                                    |
| `objectChest`, `objectBarrel`, `objectTable`, `objectStatue`, `objectPillar`, `objectBrazier` | optional | 0 to 4 variants each                                                    |
| `hazard*` (twelve, `hazardGeneric` included)                                                  | optional | 0 to 4 variants each; see Schema v3                                     |
| `feature*` (eleven, `featureGeneric` included)                                                | optional | 0 to 4 variants each; see Schema v3                                     |

The required set is floor 8, wall H 2 and V 2, doorway H 1 and V 1, door leaf 1 and solid block 4: **19 slots**, of which three are rotations of another (`wallSegmentV` ×2 and `doorwayV`), so **16 renders** are drawn by hand or by the generator. `REQUIRED_CATEGORIES` is derived from the table, never listed.

```ts
export interface TilePackManifest {
  pack_id: string; // e.g. "stone-dungeon"
  name: string;
  description: string;
  pack_version: number; // bumped per pack release
  schema_version: number; // matches TILE_PACK_SCHEMA.version at author time
  base_tile_size: 128; // source resolution; always 128
  assets: Partial<Record<PackCategory, AssetSlot[]>>;
  palette?: Partial<Record<PackCategory, [number, number, number]>>; // placeholder colours
  continuous?: Partial<Record<PackCategory, number>>; // schema 4: a texture's period, in cells
  labels?: Partial<Record<PackCategory, string[]>>; // schema 4: a name per variant
  doorLeaf?: { hingeX: number; hingeY: number; openDegrees: number }; // schema 4
}

export interface AssetSlot {
  side?: string; // for directional categories
  variant: number; // 0-indexed
  url: string; // relative to pack root or full URL
  byteSize?: number; // for budget warnings
  rev?: number; // ms epoch of the last write; the CDN cache key (see AssetSlot.rev)
}
```

**The three schema 4 manifest fields** are carried through every writer (`upsertManifestSlot`, the edge function's `completeSlot` and `completeRotation`, `buildManifest`):

- `continuous` is the texture's period in cells. Its variants are the cells of one seamless texture in row-major order, and the renderer picks by position, not by hash: `floor`, `solidBlock` and `terrainWater` take `(x mod n) + n·(y mod n)`; `wallSegmentH` and `curbH` take `x mod n`; `wallSegmentV` and `curbV` take `y mod n` (they are the H tiles turned, so they continue along y and share the H period). A category without a period, and a pack that declares fewer pieces than the position needs, keep the stored hash variant. Only a wall's pieces continue along it: a doorway, grate or sluice is one fitting and keeps its stored variant.
- `labels` is a display name per variant, so a forest's `objectPillar` reads "Old tree" in the stamp picker and a sewer's decals read "Outflow pipe" and "Rat hole".
- `doorLeaf` says where the hinge sits in the leaf tile (fractions of the tile) and how far an open door swings. Absent, the renderer uses `DEFAULT_DOOR_LEAF` (hinge at 0.25, 0.5; 80 degrees), which suits a leaf drawn exactly where it sits in a `doorwayH` opening (the opening spans x 0.25 to 0.75 of the tile).

`palette` is the per-category RGB base colour for procedural placeholders and for colour-aware prompts. `rev` on a slot is stamped whenever its bytes are written, because a replaced tile lands at the same path and the CDN serves objects `immutable` for a month; readers append it as a query parameter.

### Validator (`src/cartographer/public/lib/validatePack.ts`)

```ts
validatePack(manifest: TilePackManifest): {
  valid: boolean
  missing: { category: PackCategory; side?: string; variant?: number }[]
  extras: string[]
  warnings: string[]   // oversize, wrong dimensions, suspect format
}
```

A manifest whose `schema_version` is newer than the app's gets a warning; an older one is silent (see Schema v4 for why that no longer means "compatible"). Validation runs at:

1. Pack load (rejects invalid packs with a toast: "Stone Dungeon is missing 4 required tiles — pack not loaded").
2. Pack authoring tooling (CLI / future AI generator) iterates `missing` slots to generate exactly what's needed.

### Naming & layout

Pack files live in storage at `tile-packs/<pack_id>/v<pack_version>/<category>/<side?>/<variant>.webp`.

Example:

```text
tile-packs/stone-dungeon/v1/floor/0.webp
tile-packs/stone-dungeon/v1/floor/1.webp
tile-packs/stone-dungeon/v1/wallSegmentH/0.webp
tile-packs/stone-dungeon/v1/wallSegmentH/1.webp
tile-packs/stone-dungeon/v1/wallSegmentV/0.webp
tile-packs/stone-dungeon/v1/doorwayH/0.webp
tile-packs/stone-dungeon/v1/doorLeaf/0.webp
tile-packs/stone-dungeon/v1/solidBlock/0.webp
```

Directional categories (`wallJoint`, `stairsUp`, `stairsDown`) keep the `<side>/` subfolder; random categories store variants directly under the category folder.

The starter Stone pack mirrors this under `public/cartographer/stone-dungeon/v1/`.

### Maintainer tile-pack authoring (`#772`)

The maintainer pipeline is a schema consumer, not another pack schema. Its entry point is:

```bash
npm run cartographer:pack -- <command>
```

`init` creates a resumable workspace from the current `TILE_PACK_SCHEMA` and the missing slots reported by `validatePack()`. The minimum loop is:

```bash
npm run cartographer:pack -- init \
  --id celestial-observatory \
  --name "Celestial Observatory" \
  --theme "Midnight-blue stone, aged brass constellations, and cold starlight" \
  --material-note "aged brass constellation inlay" \
  --palette-note "midnight blue and cold starlight"

npm run cartographer:pack -- status --workspace art-src/cartographer/celestial-observatory/v1
npm run cartographer:pack -- import --workspace art-src/cartographer/celestial-observatory/v1 \
  --slot floor:0 --source /path/to/accepted-image.png \
  --provider openai --model gpt-image-2.6-sunburst --quality low
npm run cartographer:pack -- qa --workspace art-src/cartographer/celestial-observatory/v1
```

The workspace contains an editable `art-bible.json`, `generation-plan.json`, code-generated geometry templates, one prompt per slot, accepted high-resolution sources, retry history, and QA output. `art-src/` is deliberately outside the deployed bundle and ignored by default; archive or force-add a completed workspace when its high-resolution source provenance must travel with a release. Only normalized 128×128 WebPs and `manifest.json` are written under `public/cartographer/<pack-id>/v<version>/`.

The compiled art bible follows this precedence:

1. mechanical category and tile geometry;
2. explicit pack-local theme;
3. campaign-consistency mode (`adaptive`, `match-campaign`, or `independent`);
4. compatible campaign medium, motifs, and tone;
5. biome/environment defaults only in `match-campaign` mode;
6. per-slot variation.

Raw campaign context is provenance only. It is never appended wholesale to every prompt, so a tropical pack in a winter campaign does not silently acquire snow. Editing the art bible and rerunning `plan` recompiles prompt/mechanics fields while retaining each job's accepted paths, status, and attempt history.

Each generation job is self-contained and provider-neutral: slot identity, canvas and footprint, alpha/tileable-edge contract, final prompt, references, canonical paths, status, and attempts are data. The authoring block declares `interactive-imagegen` as the default, `requires_openai_api_key: false`, and `performs_metered_api_calls: false`. Maintainers invoke built-in Codex/ChatGPT `$imagegen` and import chosen files. The execution block records `gpt-image-2` at `low` quality as the production hint, declares a QA-passed candidate final, and makes any quality escalation an explicit manual exception. These are executor hints, not additions to the tile-pack schema, so #384 can later consume the same logical jobs through a server-side provider.

An import may record provider, model, quality, provider request id, duration, token usage, and estimated cost on its accepted attempt. Interactive imports can omit unknown fields; an automated #384 executor should populate everything its provider reports. Rebuilding a plan preserves this provenance with the retry history.

`import` rejects undecodable, undersized, or extreme-aspect-ratio sources, retains the accepted high-resolution file, then deterministically crops/fits, reconstructs required alpha, resizes, converts, writes the canonical WebP, and updates the draft/runtime manifests. `reject` records a reason without disturbing other slots; `plan --slot <category:side?:variant>` adds or refreshes an individual schema slot.

`validate` checks schema completeness plus deployed file existence, format, exact dimensions, alpha, and that the `doorwayH`/`doorwayV` opening is transparently clear (the leaf, not the doorway, is what closes it). It also fails on any `validatePack` warning (duplicate slot claim, non-WebP asset, a category over its schema max) and on a floor or solidBlock whose opposite edges differ by more than `MAX_EDGE_DELTA` (40), set at roughly twice the worst of the twelve accepted `celestial-observatory/v1` tiles. `qa` additionally produces:

- a labelled contact sheet;
- repeated floor seam strips;
- a seeded 20×20 floor field with no immediate orthogonal repeats when alternatives exist;
- wall, doorway and door-leaf alignment (the leaf is checked along the horizontal band);
- a procedurally assembled sample map;
- a machine-readable validation report.

The checked vertical slice is `celestial-observatory/v1`: all schema-required slots (20 at schema 1 to 3, 19 since the door tiles became a doorway and a leaf) plus directional staircase and cross-junction proofs. It demonstrates a non-standard theme with real interactively generated artwork; optional prop categories remain intentionally ungenerated.

This tooling is maintainer-only. It does not implement #384's customer UI, uploads/storage, RLS, campaign sharing, PRO gates, credit reservations, cancellation/refunds, or direct Images API execution.

#### Feasibility result for a future asynchronous generator

The #772 vertical slice supports a qualified **yes**: a user can eventually choose a theme and receive a complete generated pack asynchronously, provided "complete" means mechanically valid and review-ready—not guaranteed artistically perfect in one model pass.

The experiment established a useful boundary:

- Code can guarantee schema coverage, slot identity, paths, dimensions, WebP encoding, alpha masks, doorway openings, stable variation selection, retry isolation, and reproducible QA.
- Image generation can produce a coherent non-standard visual family and genuinely distinct variants when every job shares an approved art bible and representative visual references.
- Image generation does not reliably guarantee exact geometry, transparency, seamlessness, orientation, or absence of white/checkerboard residue. Those failures occurred even with explicit prompts and templates; deterministic normalization and QA caught or repaired them.
- Global quality cannot be judged slot-by-slot. Contact sheets, tiled fields, seams, and assembled-map previews are necessary to expose repetition and cross-category drift.

A production implementation in #384 should therefore be a durable staged job, not one large prompt or a blind batch:

1. compile an editable art bible and explicit consistency mode;
2. generate a small floor/wall/block/object style proof and get approval;
3. fan out schema-derived slot jobs with those approved images as references;
4. normalize and run hard mechanical gates per candidate;
5. score geometry, distinctness, seams, and family coherence, retrying only failed slots within a bounded attempt/cost policy;
6. assemble global QA sheets and retry the weakest outliers;
7. publish only after hard validation passes, while presenting the result as review-ready and allowing individual user replacement/regeneration.

Use `gpt-image-2.6-sunburst` low for every normal production candidate: tiles come out much better on sunburst than on flare, and gpt-image-2 is no longer served. The edge generator reads `provider_config.tile_pack_model` (Admin → Providers → Map tiles model), falling back to `image_model`. A bounded
`gpt-image-1-mini` low-quality experiment (run when rounded joints still existed,
since removed by #1063) found the cheaper model promising for
a full-cell floor after 128×128 reduction, but unreliable for open-door alpha
and rounded-corner coverage even with geometry and style references. At the
time of the experiment, a matched two-prompt comparison put Image 2 at roughly
30% above mini after estimated text input. Image 2 produced a usable normalized
open door where mini collapsed to black and improved rounded-mask IoU from
`0.537` to `0.638`. More importantly, the Image 2 low results were already good
enough at the runtime tile size: passing normalization and QA makes them final,
not drafts awaiting an automatic medium/high upgrade.

Retry failed slots at low quality within the bounded attempt policy. Medium or
high quality is a manual escape hatch for a persistent artistic failure, not a
routine pipeline stage. This avoids paying twice for every successful tile and
keeps one predictable baseline across simple floors, transparent doors,
stairs, and other complex slots. Keep the routing policy out of the
tile-pack schema and record provider/model/quality on each attempt.

The generation plan in this ticket is the provider-neutral input to that flow. #384 must add durable queues, provider request ids, cancellation, storage/RLS, credit reservation/finalization/refunds, progress UI, and recovery for interrupted jobs. It should not promise "perfected" output: the defensible product promise is a **complete, validated, coherently generated tileset with bounded automated refinement and user-controlled final review**.

**Schema 4 tooling.** The plan lists 16 renders for the 19 required slots; `ROTATION_DERIVED` in `authoringPlan.ts` names the three rotations, and `slotMechanics` there is also what `qa.ts` asks which categories are transparent outside their footprint, so a new transparent category (a curb, a grate, a decal) is checked without anyone listing it. The base shapes in `src/assets/tile-base/` hold the new categories (`doorwayH/V`, `doorLeaf`, `curbH/V`, `edgeGrateH/V`, `edgeSluiceH/V`); `_defs.md` describes them. `placeholderTile.ts` draws a procedural stand-in for each, so a pack missing an optional slot still draws.

### Pack versioning

Every map cell stores `pack_id` **and** `pack_version`, but only the id picks the art. The editor and the bake load one runtime per pack id, the library pack's **published** version (`useLibraryTilePacks().publishedPacks`, `MapWorkbench.vue` keys `loadedRuntimes` by pack id, `renderMap`/`drawMap` look a ref up with `runtimes.get(pack_id)`), so publishing a new version of a pack and archiving the old one moves every map drawn with it at once. Variants are kept by number; a variant the new version does not have borrows another drawn variant of the same category and side (`standInVariant` in `packLoader.ts`), and only a category with no art at all draws a placeholder. The stored `pack_version` is a record of what the cell was painted with, not a lock.

An **Update Tileset** button that walked cells onto a newer version was planned here and never built; per-id resolution made it unnecessary. To see a repaint on existing maps, publish the new version in Admin and archive the old one.

---

## Map Data Model

### `dungeon_maps` table

```sql
create table dungeon_maps (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null,
  description text,
  layers      jsonb not null default '{"floor":{},"solidBlock":{},"object":{},"annotation":{},"dressing":{}}'::jsonb,  -- dressing since #1062
  metadata    jsonb not null default '{}'::jsonb,   -- per-cell entity links (see below)
  default_pack_id text,                              -- last-used pack, for UI restore
  tags        text[] not null default '{}',
  notes       jsonb,                                 -- DM-only Tiptap
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table dungeon_maps enable row level security;

create policy "dungeon_maps_select" on dungeon_maps for select using (auth.uid() = user_id);
create policy "dungeon_maps_insert" on dungeon_maps for insert with check (auth.uid() = user_id);
create policy "dungeon_maps_update" on dungeon_maps for update using (auth.uid() = user_id);
create policy "dungeon_maps_delete" on dungeon_maps for delete using (auth.uid() = user_id);

create trigger dungeon_maps_updated_at
  before update on dungeon_maps
  for each row execute procedure update_updated_at();
```

Maps are **user-scoped** (not campaign-scoped) — they are private DM artifacts, reusable across campaigns.

### TypeScript types (`src/types/dungeonMap.types.ts`)

```ts
export type CellKey = `${number},${number}`; // "x,y" — e.g. "12,7" or "-3,5"

// A pack-attributed tile reference used wherever a cell or edge picks artwork.
export interface PackRef {
  pack_id: string;
  pack_version: number;
  variant: number;
  rotation?: number; // degrees about the cell centre; only the object layer uses it
}

// An edge segment (wall, door, grate, sluice or bound) owned by a cell on its N or W side
// (south/east edges are owned by the cell to the north/west — "NW ownership").
export interface EdgeSeg extends PackRef {
  type: "wall" | "doorClosed" | "doorOpen" | "grate" | "sluice" | "fence" | "hedge" | "cliff" | "pier";
  decal?: number; // a `wallDecal` variant; on type 'wall' only (#1065)
  flip?: true; // cliff and pier only: the drop or water is on the left of a→b instead of the right (#1465)
}

// Floor layer: a cell carries a floor tile. Walls are not stored on cells any more.
export interface FloorCell {
  floor?: PackRef; // the floor tile under foot
}

// A wall, door, grate, sluice or bound as a segment in `layers.walls`. Lattice edges are keyed "x,y:N" / "x,y:W"
// (the top / left of cell x,y); angled walls by uuid. `a` and `b` are always stored. #1125 decision 5.
export interface WallEdge extends EdgeSeg {
  a: [number, number];
  b: [number, number];
  visible?: boolean; // false: blocks sight and light, is not drawn
}

// A light the DM placed, at a point in cell units; `layers.lights`, keyed by uuid.
export interface PlacedLight { x: number; y: number; light: TileLight }

// SolidBlock layer: full-cell thick walls (sand-filled battlement, mountain rock).
// One entry = one cell of solid mass. Coexists with edge walls — DM picks the tool.
export type SolidCell = PackRef;

// Object layer: chests, statues, braziers, decorative overlays.
export interface ObjectCell extends PackRef {
  category: "rubble" | "debris" | "stairsUp" | "stairsDown" | string;
  side?: string; // for directional object categories
}

export interface AnnotationCell {
  text?: string; // e.g. "Throne Room"
  icon?: string; // e.g. "skull" / "treasure"
  color?: string; // hex
}

export interface DungeonMap {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  layers: {
    ground: Record<string, GroundRegion>; // editable vector source; cells below are projections
    floor: Record<CellKey, FloorCell>;
    solidBlock: Record<CellKey, SolidCell>;
    terrain: Record<CellKey, TerrainCell>; // = PackRef, the pack's `terrainWater` (#1065)
    object: Record<CellKey, ObjectCell>;
    annotation: Record<CellKey, AnnotationCell>;
    dressing: Record<string, DressingPlacement>; // keyed by placement uuid (#1062)
    walls: Record<string, WallEdge>; // physical walls, independent of material-only boundaries
    lights: Record<string, PlacedLight>;
  };
  metadata: Record<CellKey, CellMetadata>; // entity links (see below)
  default_pack_id: string | null;
  tags: string[];
  notes: TiptapDoc | null;
  created_at: string;
  updated_at: string;
}

// One Dressing prop on the map (#1062). Not cell-keyed: a prop spans cells and overlaps others.
export interface DressingPlacement {
  prop_id: string; // library_dressing.id
  x: number; // anchor cell: top-left of the footprint as turned to the nearest quarter
  y: number;
  rotation: number; // degrees 0-359, clockwise about that footprint's centre
  z: number; // stacking order, higher on top (jsonb loses key order)
}

export interface CellMetadata {
  // First-class Grimoire entity links — the USP
  trap_id?: string;
  feature_id?: string;
  encounter_id?: string;
  note_id?: string;
  npc_spawn_ids?: string[];
  monster_spawn_ids?: string[];
}
```

**The map data keeps `doorClosed` and `doorOpen` (#1065).** That is the drawn state of a door edge and it already feeds publish (`DOOR_EDGE_KIND`); only how it is drawn changed, from two tiles to a doorway plus a swung leaf.

**A layer added later reads as empty on older maps.** `dungeon_maps.layers` has no shape constraint and old rows were not backfilled when `dressing` arrived: a backfill writes `layers`, which bumps every map's `rev` and marks every published site "behind" for a change that draws nothing. Instead every read goes through `withLayerDefaults()` (`useDungeonMaps.ts`'s `readDungeonMap`, and `cloneLayers` in `MapWorkbench.vue`), and the column default carries every key for new maps except `labels` (#1465), which only `withLayerDefaults()` supplies. A prop's `prop_id` is a text reference inside a document, so `supabase/checks/content_integrity.sql` checks it against `library_dressing`.

### Editable material regions (Map Table follow-up, 1 November 2026)

The material boundary exists independently of a physical wall. The maintainer's oasis example defines the behaviour: paint desert, then a water shape above it; the shoreline stays smooth and editable, carries no drawn stroke or blocker by default, and moving or cutting the water reveals the desert underneath. This supersedes the wall-only round brush and decision 5's use of cells as the material source. Squares remain the gameplay projection for rooms, fog and footprints.

`layers.ground` stores stable region identities with a name, material, floor/water category, stacking order, a virtual boundary graph (closed loops, including holes), saved tile variation, and optional physical wall attachments. The virtual graph reuses the wall geometry and node controls, but never enters sight, light, movement or room discovery. `groundRegions.ts` owns source edits and the floor/terrain projection; `groundRaster.ts` performs transient boolean operations. Boundary nodes are the source, not a stored raster mask. The shared painter in `clipFloor.ts` clips tiled textures to the exact sampled curves in stack order for both the editor and bake.

The brush target is explicit: **New shape** makes an independent region with the active material, while **Extend selected** unions into the named selected region and retains that region's material. Neither overlap, stroke origin nor changing the active tile set guesses a different target. Alt cuts the selected shape. Regions remain independent so editing an overpaint never destroys the underpaint. Fill, rectangle, room, line and one-tile painting use the same source model; a filled shape is one region, not one region per square.

The brush defaults to **Walls: None**. B from another tool selects Brush; B while Brush is already active toggles boundary walls. **Visible** creates drawn blocking walls; **Hidden** creates blocking walls without the painted wall; **None** has no physical wall at all. An unrelated stroke never regenerates existing walls, removes a door, or changes another wall's material. Selecting a material region exposes its boundary nodes regardless of wall mode. The focused node stays yellow and enlarged after release and hover departure.

While dragging, the editor appends new discs to one translucent footprint and leaves the source untouched. A 150 ms pause fits the true preview without committing; resumed movement returns to the footprint. Release commits or reuses that fit as one undo step. The source and chosen target/material/wall mode are captured at pointer-down. `[` / `]` resize (0.5 to 6 cells, default 1.5), and Shift retains straight strokes.

Cell-only saved drawings convert once on read into material regions, grouping contiguous tiles by material while retaining their individual variants. Owner reads write the converted source back so its identities survive reload; another account's read never writes it. New row defaults include `ground` in migration `20261103093431_editable_material_regions.sql`.

Animated water carries the same vector outline in `MapLiveGroup.clip`, offset into image cells, with higher material shapes as covers. `groundMotionClip.ts` applies even-odd shoreline/hole clipping before animation, so the live map cannot shimmer across a shore or through land painted above it. Grid-based outer-mass motion keeps its square coverage.

**Old brushed maps convert on first read.** `layers.area` (a coverage mask per square, 8 x 8 sub-cells) is gone from `DungeonMapLayers`; `withLayerDefaults()` drops the key. `readDungeonMap` in `useDungeonMaps.ts` runs every row through `readLayers` (`areaToWalls.ts`): each stroked stretch of a brushed outline becomes smooth angled walls (stretches against plain floor were never walls and stay unwalled), squares covered at their middle become floor, `area` is dropped. The queryFn also writes the converted layers back once for rows the signed-in account owns, so the new wall ids are stable (a read that never saved would mint fresh ids each time); another account's row is converted in memory only. `src/cartographer/lib/area.ts` is kept only to read the old masks (`decodeMask`, the outline trace `areaOutline`); nothing writes them. The server default of `dungeon_maps.layers` no longer carries `area`.

### Movement / sight blocking — derived, not stored

What a segment does is derived at query time from its type, never stored. `EDGE_RULES` (`public/lib/edgeRules.ts`) is the one table:

| Type | Stops a walk | Stops sight and light | Closes a found room |
| ---- | ------------ | --------------------- | ------------------- |
| wall, sluice | yes | yes | yes |
| grate | no | no | yes |
| fence, cliff | yes | no | no |
| hedge | yes | yes | no |
| pier | no | no | no |

Doors are apart: they block while shut. `MapLive` (still `version` 3) holds what stops sight in `walls` and what only stops a walk in `barriers`; a snapshot without `barriers` has none. `occludersOf` (`lib/battlemap/occlusion.ts`) gives `segments` (sight and light) and `blocking` (segments plus barriers, what a step tests), with the DM's door overrides laid over the drawn doors. A step is refused when its line meets a blocking segment or enters a solid cell (`src/rules/fight/terrain/reach.ts`, `stepCost` in `lib/battlemap/movement.ts`). Sight follows `segments` (`clearLine`, `src/rules/fight/terrain/sight.ts`).

**Who is actually stopped.** The fight engine's reach and AI-run fights, and a player's token in Explore and the solo fight on the AI table. On the battle map of a fight a person runs, a player's own move goes round what is in the way and can still be sent straight there (#1479, player-portal.md). A move the DM makes is straight and is not checked against any wall or bound.

### Edge ownership rule (canonical)

To avoid storing the same wall twice:

- A lattice edge is keyed by the cell that owns its **north** or **west** side: `"x,y:N"` and `"x,y:W"` in `layers.walls`.
- The south edge of cell `(x, y)` = the north edge of cell `(x, y+1)` → key `"x,(y+1):N"`.
- The east edge of cell `(x, y)` = the west edge of cell `(x+1, y)` → key `"(x+1),y:W"`.

The editor exposes "all four edges" as if they were equal; under the hood, write operations resolve to the canonical owner. Read operations follow the same lookup.

### Sparse storage rationale

Cells are a `Record<CellKey, LayerCell>` rather than a dense 2D array because:

1. Infinite canvas — there is no fixed `width × height`.
2. Most maps are not fully painted — sparse is cheaper.
3. Cell coordinates can be negative (origin = (0,0); the user can paint in any direction).

On load, the renderer builds a viewport-bounded dense buffer for fast drawing; storage stays sparse.

### Stale cell handling

A cell whose `pack_id` is no longer available (pack deleted, never loaded) renders a placeholder tile (purple/black checker) and is flagged in the editor's status bar. Never crashes the editor.

---

## Campaign scope (#789)

`dungeon_maps` carries a nullable `campaign_id` with the dual-state semantics `monsters`, `traps` and `puzzles` already use since #597: **NULL means available in every campaign**, set means visible only when that campaign is active. The DM picks per map, via the shared `CampaignScopeField` in the bar's settings popover: the same control `TrapEditor` uses, not a second one. The list filters through `allowedCampaignScoped`, exactly as `useMonsters` and `useTraps` do.

**Existing maps were not backfilled and must stay null.** Every map drawn before this existed was drawn without the choice available, so assigning one would invent an intent its author never expressed.

Three things that are easy to get wrong here, all of which cost something real:

- **The FK is `NO ACTION`, deliberately.** `CASCADE` destroys a map the DM spent an evening drawing as a side effect of deleting the campaign it happened to be scoped to; `SET NULL` silently promotes campaign-exclusive work to universal. So the app asks, and `NO ACTION` is what guarantees it asked — any delete path skipping `delete_campaign_with_homebrew` fails loudly instead of quietly picking one of the two wrong answers.
- **That guarantee only holds while the counting layer knows the same table set as the function.** `campaignHomebrewDisposition.ts` must list `maps`, or a campaign whose only scoped content is maps reports "no homebrew", the picker never appears, and `DangerZoneTab` sends its default — which is `delete`. The FK cannot save that case, because the function _does_ delete the rows.
- **The query key is the table name verbatim** (`dungeon_maps`, not `dungeon-maps`). `useDeleteCampaign` invalidates generically over `Object.values(HOMEBREW_TABLES)`, so a hyphenated key invalidates a cache nothing reads and the map list goes stale after any disposition.

**Transfer is a separate flow and deliberately excludes maps.** `TransferOwnershipPanel` hand-picks monsters and traps for its "what moves with the campaign" summary; its copy states that Cartographer maps stay with the outgoing DM. Adding `maps` to `HOMEBREW_TABLES` does not change that, and should not. Note the consequence tracked in #801: a scoped map whose campaign is transferred keeps pointing at a campaign its owner no longer owns.

Cover: `supabase/tests/dungeon_maps_campaign_scope.test.sql`, which is also the repo's first regression test for `20260809000004`'s owner confinement.

## Editor UX (`src/cartographer/components/MapWorkbench.vue` + `CartographerEditorView.vue`)

**The editor is a component, not a route (epic [#884](https://github.com/irongollem/grimoire/issues/884), wave 2).** It was a ~1,490-line view, which meant the only way to draw was to leave wherever you were and come back ("moving back and forth is unnecessary extra steps"). It now splits three ways: `MapWorkbench.vue` is the embeddable editor (bar, rail, canvas, options slip, drawer, pack loading, the site-reference ghost) and reads no route at all; `useMapCanvasEditor.ts` is its interaction and render engine (viewport, pointer, undo/redo, every per-tool paint operation, the render loop): one cohesive canvas engine, deliberately not split further; and `CartographerEditorView.vue` is a thin host holding the route, the `dungeon_maps` row, the autosave, Delete, the Publish modal and the AI-style flow. Since #1125 it has no view mode and no Save, Cancel, Edit or Done: `/cartographer/:id` and `/cartographer/new` are always the full-screen editor, saving as they go (`useDrawingAutosave`; the first edit of a new map creates the row and `router.replace`s to its id), with style, publish, PNG and delete in the workbench's Map menu. Leaving flushes a pending save; `useUnsavedGuard` speaks only if that save failed.

The host pulls state through `defineExpose` getters rather than two-way binding, and the workbench emits only `update:dirty`: painting mutates `layers`/`metadata` on nearly every pointer move, so a continuous emit surface would deep-clone per frame. The host takes a snapshot at the moments it needs one, the autosave, Publish, AI Style, the PNG bake, the same "closures called on demand" shape `useMapExport`/`useMapPublish` already use.

An optional `site` prop (a `MapStackSource`, see world-building.md's map stack) draws that site's **Picture** as a toggleable reference ghost beneath the canvas, in the cell space the two already share through `grid_calibration`, which is how "paint extra rooms onto a book map" works without any data conversion. `/cartographer/:id` passes no `site`.

**The tool runs for a site too, and the Plan is one of its layers (epic #884, wave 4; full screen since #1125).** With a `site` prop the workbench shows the **Base image / Drawing / Zoning** tabs (`CartographerLayerTabs.vue`; the code names stay picture, drawing, plan), and the site's full-screen map editor (`SiteMapEditor`, route `/locations/:id/map`, #1125) mounts it, so a DM shapes a site from the Atlas without going through `/cartographer`. (#884 first mounted it inside the Atlas's Build mode; Build is retired.) `?publishTo=` is gone with that round trip; the Map menu's Review opens the publish plan in place.

- **Zoning's rail and options** (`CartographerPlanOptions.vue`, the rail built in `MapWorkbench.vue`, `usePlanPalette.ts`, `usePlanCanvasTools.ts`) writes `location_map_regions` and `location_doors` through the Atlas's own composables. Map Table frames 18-19 made Space and Zone one tool: the rail is **Zone (Z)**, **Door (D)**, **Fill (F)**, **Erase (E)**, each showing its key (`PLAN_TOOLS` carries the letters; `resolveKeyAction` in `keymap.ts` answers them on the Zoning tab only (`layer` and `zoningTools` in its context, a `selectZoningTool` action handled in `useMapCanvasEditor.ts`), because D, F and E are Drawing shortcuts too; on Zoning and the Base image tab the Drawing's own letters pick nothing, so the editor has one key path and no second listener). The slip holds the kind chips (Room, Terrain, Hazard, Light, Trigger, Entrance, Marker; `ZoningKind` in `usePlanPalette.ts`) and "Trace with Brush / Pen / Shape". A **Room** is `region_role: 'space'`; every other kind is `region_role: 'zone'` + `zone_kind`. **Door** snaps to a cell edge and derives its endpoints from the rooms either side, and **Fill** pours the chosen kind over a painted floor region of the _Drawing_ (a Room fill is the walls' own room, `derived_from: 'floodfill'`; any other kind is the DM's ink): the one gesture that pays for both layers living in one tool.
- **The editor opens on the layer the DM came to use (issue #878, item 3).** A site whose stack already has a Drawing or a Picture (`hasAnyMapLayer`, `mapStack.ts`) starts `MapWorkbench` on Zoning; a site with nothing drawn yet starts on Drawing, since there's no image to trace over. Read once at setup, not watched, once the DM switches layers by hand, that choice stands for the rest of the session. The standalone `/cartographer/:id` route (no `site` prop) always starts on Drawing. Before this, the site editor opened on Drawing unconditionally, which was half of why a DM who traced rooms could not find Pen or Shape at all (the other half was the switcher itself, next bullet).
- **The "Trace with" switcher (Brush/Pen/Shape) is reachable at every width.** It used to be `hidden lg:block`: Pen and the Circle/Octagon/Hex template shapes were real and working, but below Tailwind's `lg` breakpoint (1024px) there was no control to reach them at all. The Door/Fill hint text is in the options slip at every width too, and the plan tools are the rail's icons (with tooltips and accessible names) at every width.
- **A site with no drawing is fully editable**: the Plan is drawn on the tile grid, not on the Drawing's pixels, so `map: null` traces exactly as well. A scan or a blank grid is a first-class site.
- **The Drawing autosaves** (`useSiteDrawingEditor.ts`) 1.5s after an edit, creating the `dungeon_maps` row and linking `source_map_id` on the first stroke. There is no Save button in the site editor, and since #1125 none on `/cartographer/:id` either; the bar says "Saving…", "Unsaved changes" or "Saved".
- **Undo covers both layers** (`usePlanUndoStack.ts`): Drawing edits through the existing command stack, Plan edits as a session stack of inverse mutations, Ctrl+Z routed by the active layer. A tool where undo works on one layer and silently not the other is a trap, and that is the real cost of merging the two.
- **Binding stays a list action.** The tool draws shapes; naming one "the Reliquary" and binding it to a place happen in `ZoningList`, one row per room or zone.
- **Found rooms are in the list before they are rows** (Map Table frame 19). `deriveSpaces` (from the Drawing's layers) feeds `zoningList` (`src/cartographer/lib/foundRooms.ts`), so every room the walls make is listed, marked "found", with no publish and no write. A found room becomes a row only when the DM acts on it: a rename, a bind or a reshape writes it stamped `derived_from: 'dm'` (`materializeFound(space, siteId, edit)`; on an existing found row the same update carries `derived_from: 'dm'` via `dmEdit`, or Find again would redraw a room the DM touched), and a click on it on the canvas writes it untouched (`floodfill`) and makes it the room being traced (`usePlanPalette.selectRegion`; the canvas gets unwritten rooms as synthetic `found:<key>` rows from `foundRegions`). **Find again** (`findAgainNow`) sends only `floodfill` rows whose walls moved. The list is `src/cartographer/components/ZoningList.vue` (state words from `cartographer/lib/zoningRows.ts`; the per-kind mechanics are `ZoneDetailsEditor.vue`); it replaced the old Spaces and Zones lists and the Drawing's own "Spaces on this map" drawer, so exactly one rooms list exists.
- **The Picture is not a paintable layer** — it is a reference ghost under the Drawing and Zoning tabs (always shown there; the Map menu's "Show picture underneath" is gone). You do not paint a photograph, and its upload/replace/line-up actions already live in the Picture layer's own palette (`CartographerPictureOptions`); a second copy inside the tool is what the extraction rule exists to prevent. This narrows the epic's decision-3 table on purpose.
- **The Cartographer's own zone layer is retired.** A zone is a Plan region with `region_role: 'zone'`, authored once. Gone with it: the Zone tool, `ZoneCell`/`layers.zone`, `deriveZones`, the zone rows of the publish plan and its render pass. Production carried one drawing and zero zone paint when this shipped, so nothing needed migrating.
- **One gesture set** (`src/lib/map/gestures/`, decision 6): brush (the Atlas's direction-locked stroke), rectangle, line, fill, pen, template, round brush, eraser: each pure and tested, each with one implementation. Two paint systems for the same motions is what merging them fixed. Two deliberate exceptions are documented in the modules: the Cartographer's template fill is not routed through the Atlas's ring path (their painted cells differ by ~10% for a circle, and behaviour had to stay identical), and the stamp and eraser tools keep their own continuous paint because a stamp's rotation can change mid-stroke and the eraser mixes cell and edge targets.

**Tabs, the Grid switch and the keys (Map Table frames 18 and 19).** The editor has three tabs, **Base image, Drawing, Zoning** (`CartographerLayerTabs.vue`), and keys `1`, `2`, `3` switch them (`keymap.ts` `selectLayer`, only where `hasLayerTabs`, ignored in text fields and with Ctrl/Meta/Alt). Fog and tokens are play-only and have no tab. Only the active tab's tools are in the rail, and the layers below it show dimmed: the base image at 0.45 and, on Zoning, a scrim over the Drawing. The address spells the tabs `?layer=base|drawing|zoning` (`MapEditorLayer` in `placeRoute.ts`; `editorLayerOf` in the slice's `keymap.ts` turns one into the workbench's code name, and the old `plan`/`picture` values are gone, falling back like any unknown value). **Grid** (`CartographerGridControl.vue`, slot `grid` of the bar) is a pressed-state button with key `G` and a caret popover: Lines Faint / Clear / Bold, the square's size on the base image ("5 ft · 64 px on the picture", only once it has a grid) and **Line up with the base image**. Shown/hidden and strength live in `useCartographerUiStore` (`gridShown`, `gridStrength`, `gridAlpha`; per device) and reach `renderMap` as `gridAlpha` (null draws no lines), so they apply on every tab. No hex option: hex grids are a separate epic. A base image with no grid yet is drawn under Drawing and Zoning on a guessed grid (`guessedCalibration`, 30 squares across) with a **Grid not lined up** chip whose click goes to Base image and starts the line-up. The first time Drawing or Zoning is entered in a session the view fits the whole map (`useFitMapOnFirstEntry`: the base image's cells joined with the painted ones; a tab counts as entered only once a fit happened, so one opened before the image loads fits when it can). The bar's finish button reads **Ready to play**.

**The Picture layer, Start a map and Bring a map (epic #1125, canvas frames 05 to 07).** The workbench's tabs read **Base image / Drawing / Zoning** when a `site` is given. The Picture layer (`CartographerPictureOptions.vue` over `MapPictureControls.vue`; its state in `useWorkbenchPicture.ts`, its stage `WorkbenchPictureStage.vue`) offers Upload or Replace, **Line up the grid on the map** (`MapGridLineUp.vue` + `PictureGridFields.vue`: drag the amber grid, arrow keys nudge a pixel, type the squares across, or draw a box over one square), Remove, and the battle-map flag, whose meaning is now only "keep this out of the Atlas's geography zoom" (any place with a grid can be played). A picture without a grid is shown fitted to the canvas; once it has one the canvas draws it in that grid (`useReferencePicture`), full strength on this layer and at 0.45 under the others. Writes go through `usePlacePicture` (the place's Picture: upload, remove, grid, flag). `/cartographer/new` (`CartographerStartView`) asks where the map comes from: **Bring a map**, **Draw it** (size in squares and a tile set; the editor opens zoomed to that frame) or **Map a place**. A chosen or dropped file waits in `useMapImportStore` and `/cartographer/bring` (`CartographerBringView`) lays the grid on it, names it and says where it lives; **Add map** (`useBringMap`) then opens the editor on the Picture layer. Formats are PNG, JPEG, WebP, GIF, WebM, MP4 and Universal VTT. Moving maps stay in the browser's OPFS with only a still on R2; a Universal VTT file becomes the Picture, a locked grid and a Drawing of invisible walls, doors and lights (no tile set needed) plus the v3 `map_live` snapshot; **Export for another VTT** in the Map menu writes a `.dd2vtt`. The logic is in `src/lib/mapImport/`; world-building.md "Start a map and Bring a map" has the decisions.

**`/cartographer/new` creates its row on the first edit and stays on the map (#1125).** The standalone editor has no Save button and no list redirect: the first edit creates the `dungeon_maps` row, then `router.replace` swaps `/cartographer/new` for `/cartographer/:id` and the DM keeps drawing. This is the sanctioned case of "an autosaving editor has no save to navigate after" (CLAUDE.md, Post-Mutation Navigation), where the status line is the success feedback. Do not "fix" it into a redirect to the list.

### Layout: the map is the table, the tools sit on its edge (17 Oct 2026)

The maintainer's words: "When building a map, you want to maximise the amount of map shown at a time, as that's our focus; now things like the tileset, map name etc. take way too much visual screenspace." The old layout spent a 11rem toolbox column and two 14rem inspector columns on controls, and a page header over the lot. The canvas was 566 px wide at 1280x720; it is now 1206 px wide and 646 px tall (1366x826 at 1440x900, from 726x832).

```text
+--------------------------------------------------------------+
| bar (3rem): back, name | tabs, Grid | light |     |
|   Spaces | settings | undo redo        save state, Map menu, Ready |
+----+---------------------------------------------------------+
| r  |  [options slip: tool name + its options]    [drawer]    |
| a  |                                             Spaces /    |
| i  |          Canvas (fills the rest)            Dressing /  |
| l  |                                             Plan lists  |
+----+---------------------------------------------------------+
|                status bar (cursor, zoom, cells)              |
+--------------------------------------------------------------+
```

- **Focus while building.** Every editor route takes the screen (#1125): `/cartographer/:id`, `/cartographer/new` and `/locations/:id/map` set `useAppUiStore().editorFocus` while mounted (and clear it on unmount), `DefaultLayout` reads it and hides `AppSidebar`, `AppTopBar` and `DmBottomNav`, and the workbench fills `h-dvh`. There is no view mode with a page header and a 60vh canvas any more, and nothing embeds the workbench in the Atlas.
- **The tile sets** are two overlapping swatch squares at the foot of the tool rail (`CartographerToolRail.vue`, Drawing layer only): the active set on top, a second set behind, each one floor tile (`CartographerPackSwatch.vue`), no name shown. A click opens `CartographerTileSetList.vue` (a grid, name of the hovered square, "N slot(s) missing" and "future strokes only" notes) beside the rail; **X** (`keymap.ts` `swapTileSets`, labelled in the pair's top-right corner like every tool) swaps them; Wrap moved to **J** for it, and Place lost its G alias to the grid. The second set is per map in `useCartographerUiStore().secondPackByMap` (no column).
- **The bar** (`CartographerBar.vue`, 3rem). Host slots `bar-start` (scoped: `mapName`, `setName`) and `bar-end`; the workbench puts the **tabs** after `bar-start` and the **Grid** control after them (slots `layer` and `grid`), because the layer is its state. Between them, what the workbench owns: **Light** (Day / Dim / Dark), **Spaces N** (toggles the drawer), **settings** (a popover with the campaign scope), undo and redo, and the host's `saveState` text. The standalone host fills `bar-start` with a back link and the map's name as a line field; the site editor fills `bar-start` with a `‹ <Place name>` back link (to the place in the Atlas), the drawing's name and its level picker, and `bar-end` with a Picture drawer toggle. Both pass `menuActions` and show "Saving…", "Unsaved changes" or "Saved" (they autosave). A rename marks the map dirty.
- **The rail** (`CartographerToolRail.vue`) sits **beside** the canvas, not over it: 3rem is a small price for a map no tool ever covers, and it keeps the status bar clear. Icon-only `AppButton`s with an accessible name and a tooltip "Name (key)", the active tool marked, clusters separated by a rule. Below `lg` it lies down as a toolbar along the bottom and the slip spans the top. The Plan layer gets the same rail.
- **The options slip** (`CartographerToolOptions.vue`, `CartographerPlanOptions.vue`, framed by `CartographerOptionsSlip.vue`, a `data-slip`) at the canvas's top left: the active tool's name (" · erase" while Alt is held over a tool that has an inverse; on the Plan, "Space · Pen") and its options inline: brush size, wall kind and decals, room shape, object category and rotation, the Label text, the Link pickers, Select's one-line cell summary (expandable), and for every other tool a one-line hint. It replaced the inspector and the tool pill; there is no inspector any more.
- **The drawer** (`CartographerDrawer.vue`): one `data-slip` panel, 18rem wide, over the canvas's right edge, never shrinking the canvas; opens through `railTransition` in `src/lib/motion.ts` (still for reduced motion). Contents: **Place** (the picture catalogue; opens with the Place tool, goes with it), and on Zoning the one **Zones on this map** list, which opens with the tab (the Zoning slip's "Show zones list" brings it back once closed). Below `lg` it is a `MobileSheet`.
- **Popovers render at page level.** The Dressing sources picker (`SourcesPickerPanel`'s popover variant, still reachable from the foot of the Place catalogue) was `absolute z-50` inside an inspector card, and Vellum gives a card `isolation: isolate`, so the next card painted over it. It, and the bar's menus (`CartographerPopover.vue`), now `Teleport` to the body with `position: fixed` through `useAnchoredPopover`, keeping `data-slip`.

### Toolbox (the rail)

The hotkeys are the `shortcut` values of `TOOLS` in `src/cartographer/components/MapWorkbench.vue`; that array is the source of truth for which tools exist and for the rail's clusters. Tool ids did not change, only labels: "Floor brush" is **Tiles**, "Solid block" is **Rock**, "Annotate" is **Label**, "Link entity" is **Link**, "Room template" is **Room**, "Wrap walls" is **Wrap** ("We now have two tools we call brush").

| Cluster | Tool      | Hotkey                  | Layer            | Notes                                                                                                                                                                                                                                                     |
| ------- | --------- | ----------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Look    | Select    | `V` (Esc returns to it) | none             | The default tool on open. Illustrator's Direct Selection: click picks one thing (a prop, a light, one wall segment, else the cell for the slip's read-only summary), Alt+click picks a whole wall, Shift+click adds or removes, and a drag on empty ground draws a box that picks what is inside (`useSelectTool.ts`). The map no longer pans on a Select drag: Space+drag, the middle button, the wheel and Pan do. |
| Look    | Pan       | `H`                     | none             | Drag to move the map. Space+drag or the middle button pans with any tool, on either layer; Shift never pans. Space and the zoom keys act only while the pointer is over the map or focus is inside the workbench, so the Atlas page around it keeps them. |
| Floor   | Brush     | `B`                     | floor            | Paints a round room: its own smooth wall run and floor, not cell by cell (see "The round brush makes walls"). Alt carves. Shift+click draws a straight stroke from where the last one ended; Shift+drag snaps to 45°.                                                                                                 |
| Floor   | Tiles     | `I`                     | floor            | Paints floor cells with a random variant. Shift+click draws a straight run from the last painted cell; Shift+drag snaps to 45°.                                                                                                                           |
| Floor   | Rectangle | `R`                     | floor            | Drag to fill a rect with floor. Shift = square. The options slip has a Walls toggle (on by default) that wraps the perimeter in walls.                                                                                                                    |
| Floor   | Line      | `L`                     | floor            | Drag to draw a single-tile-wide line of floor. Shift = 45° steps.                                                                                                                                                                                         |
| Floor   | Room      | `M`                     | floor            | Stamps a whole room shape (circle, octagon, hex).                                                                                                                                                                                                         |
| Floor   | Fill      | `F`                     | floor            | Flood-fill contiguous floor cells.                                                                                                                                                                                                                        |
| Floor   | Water     | `A`                     | terrain          | Paints terrain (the pack's `terrainWater`) with the floor brush's shapes; see "Terrain and curbs". Shift behaves as on Tiles.                                                                                                                             |
| Floor   | Rock      | `S`                     | solidBlock       | Full-cell thick walls (battlement, mountain rock). Shift behaves as on Tiles.                                                                                                                                                                             |
| Walls   | Wall      | `W`                     | floor.edges      | Edge-hover targeting; the options slip picks Wall, Grate, Sluice or Decal ("Wall kinds and decals"), or in a second row Fence, Hedge, Cliff or Pier edge. Shift+click runs a straight wall from the last one; Shift+drag stays on one grid line.                                                               |
| Walls   | Door      | `D`                     | floor.edges      | Replaces wall on an edge; toggles open/closed.                                                                                                                                                                                                            |
| Walls   | Wrap      | `J`                     | floor.edges      | One-shot: walls every floor-region edge facing void.                                                                                                                                                                                                      |
| Walls   | Angled wall | `N`                   | floor.edges      | Click point to point for a wall at any angle; Enter or a double-click ends the run, Esc drops it. Points snap to corners and half squares, Alt places them freely. Never becomes steps: each stretch is one segment (`useAngledWallTool.ts`). |
| Things  | Place     | `O` or `G`              | object, dressing | One tool for the set's objects (chests, statues, braziers, stairs, rubble, debris) and the Dressing books' props (#1062); see "Place tool" below.                                                                                                         |
| Notes   | Label     | `T`                     | annotation       | Text labels; also what names a found room.                                                                                                                                                                                                                     |
| Notes   | Link      | `K`                     | metadata         | Attach a trap / encounter / feature / note to a cell.                                                                                                                                                                                                     |
| Eraser  | Eraser    | `E`                     | active           | Removes from the active layer / edge.                                                                                                                                                                                                                     |

#### Place tool (#1073 story 11, merging the Object stamp and Dressing)

The maintainer, 17 Oct 2026: "We have a dressing tool which doesn't seem to do anything and an object stamp that only seems to stamp chests (where's the picker?)". Both are now **Place** (`O`; `G` still selects it, through the `aliases` field of the tool definition and `resolveKeyAction`), with one picture catalogue. There is no `stamp` or `dressing` tool id any more.

**What it holds.** `PlaceItem` (`tools.ts`): an object (`category` plus `variant`, a number or `"any"`), a prop (`propId`), or `null` for nothing in hand. The default on first use is the first object type with Any. `placeItem` and the shared `placeRotation` live in `MapWorkbench`; the editor reads them as refs (`useMapCanvasEditor`'s `placeItem`, `placeRotation`).

**The catalogue** (`CartographerPlaceCatalog.vue`, in the drawer, opened with the tool). One search box over all of it (names, variant labels, tags, book titles). Then, top to bottom: **Recent** (the last 8 picks this session, in memory in `MapWorkbench`; hidden while searching), **the active set** (its name; a kind with one picture, or none yet, is a single captioned tile in one shared flowing grid, since Any and the only variant are the same thing; a kind with two or more gets a row headed by the schema's name, with an **Any** tile, the first picture faded under a shuffle mark, then one tile per variant named by `variantLabel`; pictures are drawn from the pack runtime by `PackTileThumb.vue`, a placeholder drawn dimmed), **each Dressing book that is switched on** (titled through `useSourceTitles().labelFor`, props grouped by kind, `image_url` or a footprint box), and **More books**: every book the campaign has not switched on, with its prop count, a strip of up to four of its pictures and an **Enable** button that makes the same write the sources picker makes (`useEnableSource`, or `useEnableUserSource` outside a campaign) so the book's props appear without leaving the map. The catalogue no longer depends on the picker to show what exists; the picker stays at its foot for switching books off. Tiles are 3.5rem squares (`CartographerPlaceTile.vue`, an `AppButton`), the armed one ringed in the accent, `aria-pressed` and an accessible name on each.

**The slip** (`CartographerToolOptions.vue`, Place section): the item in hand (small picture and name, `PlaceItemThumb.vue`), the rotation row, and a Catalogue button while the drawer is closed. With a placed prop selected it shows that prop's name, rotation and Delete instead.

**Pick, then place.** Picking an object or prop arms it. An object is stamped as chosen: a numbered variant exactly, `"any"` by position as the stamp always did (`pickObjectVariant`), and a variant the active set does not have falls back to mixing. Click or drag paints objects; a prop shows a translucent ghost and a click places it with its top-left at the hovered cell and selects it. Esc puts whatever is in hand down (a second Esc returns to Select). Q/E turn the selected prop, or else the item in hand, 90 degrees; `[`/`]` one degree; turning a selected prop also sets the rotation of the next one.

**Select picks anything placed (#1125 follow-up, 31 Oct 2026; Illustrator's rules from 2 Nov 2026, see "Wall nodes").** A prop clipping a wall could not be clicked with Select, only with Place and nothing armed. A Select press now tries, topmost first, a prop (`useDressingTool.grabAt`: select and drag, whatever Place has armed), a light (`useLightTool.grabAt`, markers visible under Select too), a wall (`wallNodes.select`, on release: its whole run, with nodes; see "Wall nodes" below), else the cell. One thing is picked at a time (`clearPicks` in `useMapCanvasEditor.ts`). The options slip reuses the existing branches rather than copying them: a prop shows Place's name, rotation and Delete, a light the Light tool's controls, a wall run `CartographerWallRunSlip` ("Wall run · 4 bones · 4 nodes · 1 door" and Delete), a cell today's Details. Q/E and `[`/`]` turn a prop picked under Select (`selectedPropInSelect` in `keymap.ts`), Delete removes whatever is picked, Esc puts the pick down before it means "back to Select". A light picked in the Light tool stays picked on switching to Select; a prop does too, but only between Place and Select.

**Nothing in hand.** A click selects the topmost prop under the pointer (by `z`, through its rotated footprint) and a drag moves it a whole cell at a time; Delete or Backspace removes it. With an object in hand a click stamps instead, so put it down (Esc) to move props.

**Erase.** Right-click, or Alt+click, removes the topmost prop under the pointer, else the object in the cell. The Eraser tool takes a prop before an object, because props draw above objects.

The prop gestures live in `useDressingTool.ts`, wired from `useMapCanvasEditor.ts`. Each place, drag, turn and delete is one undo step.

- **Turning keeps the grid.** A prop turns about the centre of its footprint as turned to the nearest quarter, with the anchor at that footprint's top-left (`dressingCentre`). The epic's draft said "about the footprint's centre", which leaves a 2x1 table half a cell off the grid after a quarter turn, because its centre sits on a cell edge one way and mid-cell the other. The price is that a free angle turns about its nearest quarter's centre, so a non-square prop turned past 45 degrees steps half a cell to where it will sit at 90; no single centre puts both quarters on the grid. A square prop never moves.

#### UX notes for edge-based tools

- **Wall targeting**: when the cursor is within 25% of a cell edge, that edge highlights as a thick coloured strip. Click places a wall on it. Drag along multiple edges to lay a continuous run; a drag locks to one direction. `Shift`+click runs a straight wall from the last wall point to the grid vertex nearest the pointer, along whichever axis is longer, as one undo step; `Shift` while dragging also keeps the stroke on the row or column it began on. A Shift+click and the drag that follows it are one stroke and one undo step. On the cell tools and the Brush, Shift+drag fixes its 45° ray once the pointer has moved off the start and holds it until Shift is let go. To wall in a whole room use Wrap (`J`) or the Rectangle's Walls toggle.
- **Door tool**: hovers the same way as the wall brush. Click on a wall edge converts it to `doorClosed`. Click an existing door toggles `doorClosed` ↔ `doorOpen`, which swings the leaf (see Wall Rendering). Right-click removes the door, leaving the wall. The tool did not change with schema 4.
- **Rock vs. Wall**: these are two different tools by design. Wall gives you a thin wall on an edge (a curtain, a partition, a worked-stone room boundary). Rock gives you a thick wall in a cell (a sand-filled battlement, mountain rock, a 5 ft slab of masonry). The DM picks based on the dungeon's mass.
- **Rectangle**: fills the area with floor _and_, with the options slip's Walls toggle on (the default, state `rectWalls` in `MapWorkbench.vue`), wraps the perimeter in walls — the most common "make a room" gesture. Shift makes the drag a square (`squareCorner`).
- **Shift draws straight** (#1096): the draw modifier, as in Photoshop and Figma. It lives in `useStraightStrokes.ts`, which remembers where each family of tool last ended: the Brush (fractional cells), the cell painters Tiles, Water and Rock (whole cells) and the Wall (a grid vertex). Shift+click joins to that point, so clicking a room's corners in turn draws its walls; Shift while dragging snaps to 45° (`snapToAngle`, `snapCellToAngle`) from where the stroke began, or from the joined point. The remembered point is forgotten when the tool changes, when a map is loaded, and on Escape; undo and redo keep it. Alt still inverts each of them, so Alt+Shift erases a straight cut. The Line tool snaps its end to 45° the same way.
- **Alt inverts a painting tool**: the same modifier idea the Plan's Door tool already used for Alt+click-to-delete (`usePlanCanvasTools.ts`). Holding Alt while a Drawing tool would paint erases what it paints instead, as one undoable stroke: floor → `eraseCell`, brush → `applyBrushStroke` with `erase`, solid → `eraseSolidAt`, Place → `eraseObjectAt`, wall → `eraseWallAtCellEdge`, door → `removeDoorAtEdge` (same function RMB already used), rect/line/template → erase the cells the shape covers. Select/Pan/Fill/Wrap/Label/Link/Eraser/Space have no inverse and ignore Alt. Alt is a separate, additive modifier, never a pan trigger (see "Canvas behaviour" for what pans). The options slip's title appends " · erase" while Alt is held over an invertible tool; Alt state is tracked at the window level (`altHeld` in `useMapCanvasEditor.ts`) so the slip reacts even with the pointer sitting still, cleared on blur so alt-tabbing away never leaves it stuck.

### Structure tool group (#868; the Space tool retired with Map Table frames 18-19)

Link (`k`, `metadata`) annotates what the drawing **means** rather than adding pixels: same trap/feature/encounter/note pickers as before, in the options slip. There is no Space tool: rooms live on the Zoning tab (one **Zone** tool, one list of found rooms), so the Drawing has nothing to select a derived room for, and `useCartographerStructureTools.ts` and the editor's `selectSpaceAt` / `renameSpace` / `spaceRows` went with it. `structure.ts` still derives the rooms, ways and stairs that Publish and the Ready check read.


#### Deriving structure from a drawing (`src/cartographer/public/lib/structure.ts`, `structure.types.ts`, `cellSignature.ts`)

`deriveStructure(map)` is the one function everything downstream of the Cartographer reads through — the published Atlas never reads a raw `DungeonMap` layer set directly. It returns a `DerivedStructure`: `spaces`, `ways`, `stairs`, `links` (zones were dropped from this return by #884 — see above).

- **Spaces** — a flood fill over open floor cells (a floor tile, not a `solidBlock`), but **not** `floodFill.ts`'s fill: this one is edge-aware. It cuts at _every_ edge segment — wall, closed door, **and open door/arch** — because a door has to be able to sit "between two regions" at all. An open arch still cuts the fill and becomes a `kind: "arch"` way out; the two rooms it joins stay two regions exactly as a closed door would. A space's `name` comes from the first annotation text found on any of its cells, in canonical (y-then-x) order — the same scan order the rename UI targets, so renaming a space always edits the cell its name already came from rather than adding a second annotation.
- **Ways** — a `doorClosed`/`doorOpen` edge with open floor and two _different_ derived spaces on either side. `doorClosed` → `kind: "door"`, `doorOpen` → `kind: "arch"`. A door edge whose two sides land in the same space (another route already joins them) is internal, not a way out, and is skipped.
- **Stairs** — `stairsUp`/`stairsDown` object-layer cells. A stair's far end is **never guessed**: `spaceKey` is the space containing the cell (or `null` if no space claims it), but there is no attempt to infer which room/level it leads to — that stays `unresolved-stair` in the publish plan until the DM picks a target in the review modal.
- **Links** — every cell whose `CellMetadata` is non-empty, each tagged with the space (if any) containing it.

**Cell signatures** (`cellSignature.ts`) give a space a stable identity across publishes: a 64-bit FNV-1a hash over the sorted, deduplicated cell-key list (`canonicalCells`), prefixed with the cell count. Deliberately not cryptographic — it only has to agree when two derivations cover the same cells and disagree when one cell moves, cheaply enough to recompute on every keystroke for the status bar.

`useCartographerStructure.ts` is the reactive seam: it holds the live `structure` computed (which also feeds Zoning's found rooms, see "Found rooms are in the list before they are rows"), and `changedSinceLastPublish`: a `structureDelta()` between the map's last-loaded/last-saved structure and the live one, driving the status bar's "**N regions changed since last publish**" caution (amber, right-aligned in the status bar, only shown once the map has been published at least once). The Spaces drawer that used to render the space list, the room inspector and a "Published to" list is gone: Zoning's list is the one rooms list.

`dungeon_maps.rev` (migration `20260908215643_the_publish_remembers_what_it_wrote.sql`) is an integer counter bumped by the `dungeon_maps_bump_rev` trigger (`bump_dungeon_map_rev()`) whenever `layers` or `metadata` change — renaming or retagging a map leaves it alone. `locations.map_published_rev` records which `rev` a site's last publish carried; null means never published. The gap between them is what "N behind" and the status bar caution both read.

### Wall nodes (Map Table frame 17)

Select on a wall picks **one segment** (a run: the straight or curved chain between two nodes), **Alt**+click the whole connected wall, **Shift**+click adds or removes one, and a box picks the run ends inside it and the segments between them (Illustrator's Direct Selection, the maintainer's ask of 2 Nov 2026). What is picked is `{ runs, nodes }` (run ids plus node ids; a segment's ends are always picked), not a connected component, so two shift-picked sides of a room do not drag the other two in. A handle shows on each picked node. Dragging a picked node moves it alone, unless Shift or a box built the pick, then every picked node moves by the same offset; pressing a picked bone's middle bends it when it is the only segment picked, and carries the whole pick otherwise. A click that never moves narrows a multi-selection to the piece under it, Shift takes it out, Alt picks the whole wall. The controller is `useWallNodeEdit.ts` over the pure geometry in `src/cartographer/wallEdit/` (graph, edit, snap, rooms); `drawWallNodes.ts` paints the handles through `EditorMarks.wallNodes`; the focused node stays yellow and enlarged after release and after the hover leaves, whether it is smooth or a corner. `useMapCanvasEditor.ts` only routes to `useSelectTool.ts`, which tries a prop, a light, a wall piece, then starts a box (a click that never leaves the slop selects the cell). A pick of more than one kind, or of several props or lights, lives in the tool (`multiProps`, `multiLights`, the wall controller's own pick); a lone prop or light stays in its own tool so the Place and Light slips work. Dragging a mixed pick moves walls (`moveNodes`), props (whole cells) and lights together, and the editor's wall commit is held (`holdUndo`) so the gesture files one undo step; Delete on a mixed pick does likewise. Double-click on a wall adds a node, double-click on a node switches it between smooth and corner (see "Curved walls" below), Delete removes the focused node (its two bones become one wall) or bone, Esc lets go of a drag and then of the run. Each gesture is one `pushCommand` step covering walls and floor (`applyWallCommit`); the drag renders from `wallNodes.preview` through `shownLayers`, and the floor follows on release (squares whose middle falls inside a closed outline become floor, squares left outside lose it). A lattice wall split at a half-cell node becomes angled halves; when the bone ends on grid points again (a node removed, a bone slid back, `removeNode` coalescing the halves first) `lay` writes lattice keys, so tile art returns. The slip is `CartographerWallRunSlip.vue`.

#### Curved walls (smooth and corner nodes)

A curved wall is a smooth run of nodes, not Bezier handles. A node is **smooth** (the wall curves through it) or a **corner** (a sharp angle); walls drawn with the Angled wall tool have corner nodes, and double-clicking a node switches it (`toggleSmooth` in `wallEdit/edit.ts`, one undo step, round handle for smooth and square for corner in `drawWallNodes.ts`). The state lives on the walls themselves, as optional per-end flags on an angled `WallEdge` (`smoothA`, `smoothB`), so it travels through every edit with no record of its own: `lay` re-writes a run with the flags of its two ends (`Run.smoothEnds`), `splitAt` on a smooth stretch makes the new node smooth and puts it on the drawn curve, `removeNode` keeps the far ends' flags. A node is smooth only where exactly two angled walls meet and both flag that end; a junction of three or more, a door end, a dead end and a grid (lattice) wall end are corners whatever the flags say (`smoothNodeIds` in `wallGeometry.ts`), and a lattice wall never carries flags. A stretch with a flagged end stays an angled wall even when it lies on a grid line (laying it as lattice units would drop the flag and quietly turn the node into a corner). A smooth node always ends a run in the wall graph, even between two collinear walls.

`wallGeometry.ts` is the one geometry every reader uses: a chain of smooth nodes is sampled as a centripetal Catmull-Rom spline through its nodes (closed when every node is smooth, a round room; an open chain reflects its end so it leaves a corner along its chord), cached per `layers.walls` and re-checked against the walls it was made from because some tools add a wall to the record in place. Each straight piece keeps its wall's id plus a sub-index (`<uuid>#<n>`; `wallIdOfPiece` resolves it; a wall of one piece keeps the plain id, and a door is always one piece). Sight and light (`collectOcclusion`, hence the live snapshot's `walls`; `MapLive` v3 keeps its shape, the pieces are just more segments), room faces (`roomOutline.ts`, so the floor clip in `clipFloor.ts` stops at the curve), floor change when a wall is edited (`wallsAsPieces`), node hit-testing (`runAt` follows `Run.path`), the Wall tool's pick (`wallPick.ts`) and the selected-wall highlight all read the pieces. Do not read `wallSegment()` or the raw `a`/`b` of an angled wall for any of these: it is the chord, and a ray, a click or a fill that uses it leaks through the bulge.

**Every angled wall is textured** (`drawAngledWalls.ts` through `wallRibbon.ts`): the pack's `wallSegmentH` art is bent along the wall's line, one slice per piece, the source offset running on from piece to piece and from wall to wall along a chain of smooth nodes. The ribbon reaches half a band past a wall that ends at a corner, so walls meeting there cover each other's wedge. The ribbon sits in the `raised` shadow silhouette. A pack without wall art draws a band in its wall tone; a grate a thinner band; a door keeps its posts and leaf. Grid walls keep their tile art exactly as before.

Known limit: wall crossings are found on the chords (`planarize`), so a smooth stretch bowing across another wall is not split where the drawn curve meets it.

### Motion (Map Table frames 16-17)

Water, swaying props and firelight play in the editor exactly as on the battle map. `CartographerMotionLayer.vue` lays the same stack as `BattleMapStack.vue`: ground canvas, live ground layer (water), the editor's standing canvas (in its slot), live top layer (sway, firelight). While motion plays, `renderMap` is called twice, `pass: "ground"` (background, base image, ground, grid) then `pass: "standing"` (transparent: what stands), and a third canvas above the whole motion layer, `pass: "aids"` (transparent: every editing aid, and the Plan overlay), so an aid is never dimmed by the animated darkness veil that lies between them; ground and standing are drawn with `omitLive: true` so a swaying prop or door leaf is drawn by the live layer only. Paused (the Motion button, remembered per device in `useCartographerUiStore`; reduced motion forces it; the Base image tab never plays), it is the single canvas it always was. The snapshot is `buildMapLive({ layers, darkness })`, the publish builder, rebuilt by `createSnapshotScheduler` (`motionSnapshot.ts`): at once for a finished edit (so a moved swaying prop never vanishes), on a 250 ms throttle while `gestureBusy` (a drag or held stroke) is true, and a final rebuild on release.

### Tool options and the drawers (replacing the inspector)

There is no inspector. What it held now lives in three places:

- **Map-wide, set once** (name, scope, light, tile set): the bar. See "Layout" above.
- **The active tool's options**: the options slip. Brush size (`[` `]` resize), wall kind and decals, the Place item in hand and its rotation, the Room shape, the Label text, the Link pickers, and a one-line hint for every tool with nothing to set.
- **Lists that hold a picture's worth of detail**: the drawer. The Place catalogue (see "Place tool" above): search, recent, the set's objects and the Dressing books as pictures, and the books on offer with Enable. The rotation row is `RotationControl.vue`, in the Place slip.
- **Select section** (in the slip): with a cell selected, a read-only summary computed in `MapWorkbench.vue` and handed down as plain props (the same "MapWorkbench computes, the options render" shape as `annotationText`/`linkedNoteId`): one line ("Cell 4, 7: floor, 2 edges, 1 link"), and a Details toggle for coordinates, floor (yes/no), rock (yes/no), each present edge with its kind (wall/closed door/open door; N/W read straight off the cell, E/S off the neighbour's W/N per the NW-ownership rule), the object category if any, the label text if any, and linked note/encounter/trap/feature names. With nothing selected: "Click a cell to see what is in it. Drag to move the map."

### Canvas behaviour

- **Pan**: Space+drag or the middle button pans with any tool (Space acts as a temporary Hand); the Hand tool (`H`) and Select drag pan; the right button pans where the tool does not use it itself; two fingers pan on a touch screen. Shift never pans, on the Drawing or the Plan.
- **Scroll and zoom**: the plain wheel or a two-finger trackpad swipe scrolls the canvas; Shift+wheel scrolls sideways. Ctrl/Cmd+wheel, Alt+wheel and a trackpad pinch zoom at the cursor, in proportion to the wheel delta so a pinch stays smooth; 25% to 400%. Keys: Ctrl/Cmd `+` and `-` zoom, Ctrl/Cmd+`0` fits the map, Ctrl/Cmd+`1` shows 100% (Photoshop); Shift+`1` fits and Shift+`0` shows 100% (Figma); `C` centres. The wheel decision is `src/lib/canvasControls/wheel.ts` and the zoom-key decision `src/lib/canvasControls/zoomKeys.ts` (shared with the other design canvases), the Cartographer's own keys are `src/cartographer/lib/keymap.ts`, and `src/cartographer/composables/useCanvasNavigation.ts` applies them.
- **Canvas controls follow Photoshop and Figma** (#1096), and where the two differ both are accepted. That is why Select is `V`, the Hand `H`, the Brush `B`, and Shift draws rather than pans. The Atlas region pen and the battle map keep their own controls.
- **Grid**: drawn procedurally per frame; only lines crossing the viewport are drawn (~50 lines max).
- **Panning and zooming stay cheap (2 Nov 2026).** The soft layers, the blurred shadows and the masked light glow, are built once over the whole drawing (`drawnExtent`: floor, walls and props, plus a cell of margin) at a power-of-two scale of at most 64 px a cell (`layerScale`, coarser for a drawing over 4,096 px), and drawn scaled and smoothed. A pan only moves them, and a zoom rebuilds them only when it crosses an octave. They used to be built over the window at full resolution with the pan in their cache key, so every step of a drag re-blurred the map (about 30 ms at 128 px a cell, on top of the live layer's own cost). The moving layers have the same rule: see Motion below.
- **Hover preview**: shows the tile that would be placed if clicked (semi-transparent).
- **Stroke** = mousedown → drag → mouseup; recorded as a single undo unit.

### Undo/redo (command pattern)

Every mutation is a `Command` with `apply()` and `revert()`. Commands stacked in two arrays; `Ctrl+Z` / `Ctrl+Shift+Z` walk the stacks. Stroke = compound command (one undo per stroke, not per cell).

### Filter state

Map list filters (search by name, tag, pack) → `useCartographerUiStore`, with `hasActiveFilters` + `resetCartographerFilters()` per the CLAUDE.md rule.

---

## Wall Rendering (no bitmask auto-tiler in M1)

Edge-based walls eliminate the 8-neighbour bitmask problem entirely. A wall is a straight segment of one of two orientations (horizontal or vertical), so there is no "which variant fits this corner?" calculation. The renderer picks a variant from the pack's `wallSegmentH` or `wallSegmentV` slot: by position when the manifest declares the category `continuous` (so a run of wall reads as one texture), otherwise by the stored hash variant, `hash(map_id, edgeKey) % variantCount`. All of it is `drawEdgeSeg` in `drawMap.ts`; an edge seg picks its category from its type and axis (`EDGE_CATEGORY`).

### Doors, grates and sluices

A door is two pieces, not four tiles (#1065 decision 2). The doorway tile (`doorwayH`) is the opening and its frame in the wall band, squashed onto the band like a wall. The leaf (`doorLeaf`) is the door alone, never squashed, drawn over the doorway. A `doorClosed` edge draws the leaf as it sits in the opening; a `doorOpen` edge draws the same tile turned on its hinge by the manifest's `doorLeaf.openDegrees` about `(hingeX, hingeY)`, the canvas rotation being clockwise, which swings an N edge's leaf into the cell south of it. Closed is 0 degrees. A vertical door is the horizontal construction turned a quarter clockwise about the edge tile's centre, as its `doorwayV` art is. The leaf follows the edge's drawn state only: nothing draws door state live from the `door_id` facts in play (#868), because the battle map is the baked image.

A grate (`edgeGrateH/V`) is bars across an opening in a wall, a sluice (`edgeSluiceH/V`) a gate in one; a canal passes through the first and out of the second. Both are drawn in place of the wall segment on their edge, are not squashed, and are not ways in the derived structure.

### Decals

A `decal` on a wall edge is a `wallDecal` variant drawn over the ordinary wall segment: a pipe mouth, a rat hole, a carving. On a vertical wall it is turned like the leaf. Only a plain wall can carry one.

### Where corners come from

Where two perpendicular wall edges meet at a grid intersection, the segments simply abut. Each segment's art is designed to terminate cleanly at the cell boundary, so two meeting walls visually form an L-corner without any special corner asset. T-junctions and crosses work the same way (three or four segments meeting at an intersection).

For higher visual quality, packs may _optionally_ ship `wallJoint` art (L corners × 4, T-junctions × 4, cross). The renderer detects the 4-cell intersection state and overlays a joint tile when:

1. The pack has a matching joint variant, AND
2. Two or more wall segments meet at the intersection.

Joint detection at intersection `(x, y)` (the corner between cells `(x-1, y-1)`, `(x, y-1)`, `(x-1, y)`, `(x, y)`):

| Walls present at intersection | Result                   | Asset                   |
| ----------------------------- | ------------------------ | ----------------------- |
| 2 perpendicular               | L-corner                 | `wallJoint/L_<corner>`  |
| 3                             | T-junction               | `wallJoint/T_<missing>` |
| 4                             | Cross                    | `wallJoint/CROSS`       |
| 0, 1, or 2 collinear          | Nothing — segments alone | —                       |

Joints are deferred to M2. M1 ships without them and lets segments abut.

### Cross-pack connection

When two walls of different packs meet at an intersection, each segment renders its own pack's art. The seam is visually distinct (that is desirable — it marks zone transitions). Optional joints, when present, are drawn in the pack of whichever wall arrived at the intersection first (deterministic by edge key).

### SolidBlock layer

Cell-based thick walls (`solidBlock` layer) **do** benefit from the classic 8-neighbour bitmask — a contiguous mass of solid stone should have an outer edge that looks like a wall and an interior that looks like quarried rock. **This is deferred to M2**; M1 renders `solidBlock` cells as flat textured squares (random variant from the pack). When the bitmask renderer lands in M2, packs can optionally ship `solidBlock_*` edge variants; falling back to the flat tile remains valid.

### Terrain and curbs (#1065)

`layers.terrain` is a per-cell ground material (`TerrainCell`, a `PackRef` to the pack's `terrainWater`: water, sludge, lava, a stream). **A terrain cell draws its texture instead of the floor tile in that cell.** It is still open floor for everything else: the space flood fill, publish and the walls all key on floor cells, so painting terrain on a cell with no floor gives that cell a floor too (`paintTerrainAt` with `floorVariant`). Erasing terrain keeps the floor; erasing the cell takes its terrain with it, so water is never left over a floor that is gone.

The **Water tool** (`H`) paints and erases terrain with the Tiles tool's shapes. Alt erases the water and keeps the floor. The options slip's hint says the same.

**Nothing draws a curb** since the editable material regions (`clipFloor.ts`). The `curbH`, `curbV` and `curbPost` categories stay in the pack schema and its authoring plan. A quay's or pier's side is a `pier` bound.

### Shadows (#1065)

Shadows are drawn by the app at render time from the silhouettes of what stands up, not painted into the art. The light is top-left, so a shadow falls down and to the right. Everything is a fraction of `tilePx` (`SHADOW` in `drawMap.ts`), so the look holds at any zoom and in the 128 px bake.

| Class    | What is in it                                                  | Occlusion | Cast                                    |
| -------- | -------------------------------------------------------------- | --------- | --------------------------------------- |
| raised   | solid rock, wall edges, joints                                 | yes       | long (0.11 across, 0.14 down of a tile) |
| standing | `object*` stamps, standing Dressing props, fences and hedges   | yes       | short, a third of raised                |
| flat     | rubble, debris, hazard and feature glyphs, flat Dressing props | yes       | none                                    |

**Occlusion** is the tight dark contact line where a thing meets the floor (no offset, a blur of about 4 px at 128 px per cell). **Cast** is the offset, softer shadow. Flat things get occlusion only because an offset shadow makes a flat thing look lifted off the floor (`isFlatCategory`: `rubble`, `debris`, `hazard*`, `feature*`; a Dressing prop is flat when its `library_dressing.flat` is true). Two stairs break the pattern on purpose: **a stair up** rises to the walls' height, so it is drawn above both shadow passes; **a stair down** is a hollow, drawn before the shadows, whose top and left inner edges darken (`SHADOW.hollow`); the fade is laid only over the stair's own pixels (drawn into a cell canvas and faded `source-atop`), so a stair painted with a ragged natural outline keeps its shape, and without canvases the stair draws without it. Flat things are drawn above the shadow layer, not under it: the layer holds their own occlusion, a blurred copy of their whole silhouette, which drawn over them greys them out instead of rimming them. The cost is that a wall's cast shadow does not fall across a heap of rubble.

The shadow layer is one offscreen canvas, transparent except for the shadows, built by `renderShadowLayer` and laid over the ground. **The live editor caches it** (`cachedShadowLayer` in `renderMap.ts`), keyed on the `layers` object and `layersRevision`, the Dressing catalogue, the runtimes (art arrival), the pack ids, `tilePx` (zoom) and the cell window, **and never on hover**, so moving the mouse never re-blurs the map. `layersRevision` is what the editor bumps on an edit; a scene without one rebuilds every frame. Canvas features are detected: where there is no offscreen canvas (the node tests, an old browser) `makeCanvas` is absent and the map draws without shadows rather than failing.

### Wall kinds and decals (#1065)

The Wall tool (`W`) has a **kind** in the options slip (`WALL_KINDS` in `wallKinds.ts`): **Wall**, **Grate**, **Sluice** and **Decal**.

- The bounds (`BOUND_KIND_OPTIONS`) paint an edge the same way, in the second row.
- Wall, Grate and Sluice paint an edge (`paintWallAtCellEdge` with a `PaintedWallKind`), reading their art from `wallKindCategory` (`wallSegmentH/V`, `edgeGrateH/V`, `edgeSluiceH/V`). A door is never overwritten. A plain wall only restyles a wall of another pack; a grate or sluice replaces a wall of any pack, or the other opening, but not a copy of itself from the same pack.
- Decal does not create an edge. It lists the pack's `wallDecal` variants by their `labels` (or "Decal n" without one, `decalLabel`) and sets the chosen one on an existing wall edge (`setDecalAtEdge`). Alt removes it. On anything that is not a plain wall it does nothing. A pack with no decals says so.

The Select summary names a decorated wall "Wall (decal)", and a grate or sluice by its kind.

### Stamps (#1065)

`stampCategories.ts` owns what the Place tool (`O`) can stamp as an object: the six `object*` categories plus `stairsUp`, `stairsDown`, `rubble` and `debris` (`STAMP_CATEGORIES`). The stairs and the two litter categories existed in the schema and the renderer, but no UI could place them before schema 4. The catalogue shows the pack's own name for a stamp (`stampLabel`: the first of `labels[category]`, else the schema's plain name with `object` dropped), so a forest reads "Old tree"; each variant is named by `variantLabel` (the pack's label for it, else `<Type> n`). **Stairs pick their side from the stamp's rotation** (`stairSide`: 0 degrees north, 90 east, 180 south, 270 west, unturned is north), and draw the art for that side; they never found their art before.

### When rendering recomputes

The renderer maintains a dirty set of `(layer, key)` entries. Recompute fires on:

- Edge wall paint / erase / door toggle / decal / terrain paint.
- Rock paint / erase.
- A pack's runtime changing (a new version published and loaded): everything drawn with that pack.

Floor and object layers do simple random-variant lookup keyed by `hash(map_id, x, y) % variantCount`, unless the manifest declares the category `continuous`, in which case the position picks the variant (see Schema); no recomputation needed.

### Lights

Things that give light lay a soft additive glow of their colour on what is around them (`paintLights` in `drawLights.ts`; the arithmetic is in `lights.ts`). A glow stops at walls (see below). A light is `TileLight`, in the terms of the 5e rules (the same in 2014 and 2024): `{ color: "#rrggbb", bright: feet, dim: feet, intensity?: 0 < i <= 1 }`, bright light in a radius of `bright` feet and dim light for an additional `dim` feet, each 0..60 and not both 0 (a torch is 20 and 20, a candle 5 and 5, a lamp 15 and 30, a hooded lantern 30 and 30). What the rules give no light for takes the nearest listed source (a brazier or a campfire as a torch), and glowing fungi and crystals are dim light only. Feet become cells at `FEET_PER_CELL` (5); the default intensity is `DEFAULT_LIGHT_INTENSITY` (0.35). Bright and dim are kept apart rather than folded into one radius because the next steps (a map's darkness, darkvision, light-blocking walls) are judged in exactly those terms.

Sources are gathered per frame from three places, each from the window expanded by `MAX_LIGHT_RANGE` cells (120 feet, the longest reach) so a lantern just off screen still lights the edge:

- **Object cells**: the pack manifest's `lights[category][variant]` (schema 4, optional like `labels`, a `null` entry means no light), at the cell centre.
- **Wall decals**: `lights.wallDecal[decal]` of the pack the edge seg names, at the edge's midpoint. With floor (or water) on only one side of the wall, the light stands 0.05 cell off the wall on that side (`facingOffset`), so it lights the room it faces and not the void or the room behind; with floor on both sides or neither it stays on the line and shines on both faces (`nudgedOrigins`).
- **Dressing**: `library_dressing.light` (jsonb, null for none) via `DressingProp.light`, at the footprint centre.

Each light is one radial gradient over its bounding square, laid with `globalCompositeOperation = "screen"`: the glow is strongest at the flame and falls fast: 55% of its intensity a quarter of the way to the bright edge, 22% at the bright edge, then fading through the dim ring to nothing (`LIGHT_FALLOFF`); a dim-only light starts at half intensity and fades the whole way. The rules' radii decide the reach, not a flat wash of colour across it: painted at full strength over a torch's 20 feet, three torches turned a whole room green. Making the unlit dark is the darkness layer's job (#1073). Screen mixes and brightens neighbouring glows where they overlap without clipping to flat colour; additive `lighter`, tried first, flooded whole rooms once several lights met. The pass sits after flat objects and flat Dressing and before standing ones, so the glow lands on the floor, the shadows and flat things while standing things and walls draw over it. The glow is masked to what each light can see (#1073 story 6). `renderLightLayer` (`drawLights.ts`) builds one window-sized canvas, like the shadow layer: for each light it samples the light's bounding square at four samples per cell (`lightMask` in `lightMask.ts`, pure), marking a sample visible when `clearLine` from one of the light's `nudgedOrigins` to the sample centre is clear and the sample is inside the reach, writes that as alpha into a small canvas, draws the gradient into a light-sized canvas, `destination-in`s the mask scaled up with smoothing, and lays the result on the layer with `screen`. `drawMapContent` then lays the layer on the map with `screen`. The occluders come from the frame's own layers in map cells (origin 0, `collectOcclusion` in `mapOcclusion.ts`, the one implementation the snapshot and the editor's veil use too), built once per layer rather than per light. The glow lands only on painted ground: a sample counts only where its cell has a floor tile, water or solid rock, so light never fills beside empty space (the walls themselves, curved ones included, are occluders); the ground test (`groundTest` in `drawLights.ts`) is built with the occluders and held by the same cache, and every light is masked. Without `makeCanvas` (node tests, no OffscreenCanvas) the gradients are drawn straight onto the map, unmasked, the same way shadows degrade. Cost: masking 30 lights on a 60 by 60 map with walls takes about 12 ms at an 8-cell reach and about 56 ms at the longest 24-cell reach. The editor caches at two levels. The masks are in cell units over each light's whole square and do not depend on pan or zoom, so `lightMasksFor` in `renderMap.ts` holds one `LightMaskCache` (the occluders plus a mask per light, keyed on its x, y and reach) per edit revision: a pan recomputes none of them and only re-composites gradients through them, an edit rebuilds them. The composited layer is cached like the shadows (`cachedLayer`, against revision, dressing, loaded packs, zoom and window), so hovering and selecting rebuild nothing either. The bake passes no cache, so it computes every mask once through the same `renderLightLayer`. The colours for library content are read from the art by the art pipeline, and pack authors declare them in the `pack.json` sidecar (`lights`, validated by `parsePackSidecar` to the same rule as the database check).

**Draw order** (`drawMapContent`): floor and terrain, cliff edges, `afterGround` (the live grid), stairs down, the shadow layer, flat objects and flat Dressing, the lights, standing objects, standing Dressing, stairs up, solid rock, fences, hedges and pier sides, edge segs (walls, doorways, leaves, grates, sluices, decals), corner joints, `afterDressing`, then glyphs. Annotations are the caller's.

### Outdoor bounds and names along a line (#1465)

**Bounds** are painted by `drawBounds.ts`: the pack's `bound*` strip bent along the line (`wallRibbon.ts`, rows per kind in `BOUND_BANDS`), on a grid line or off it. A pack without the art draws its wall strip, thinner for a fence and a pier. Painting takes the art from a published set that has it (the `town` or `harbour` set), else the brush's. A cliff's drop and a pier's water lie on the right of the direction it was drawn; **Flip side** in the Select slip swaps the picked segments (`boundEdit.ts`). A cliff is in the ground picture of a two-pass publish; fences, hedges and pier sides are in the standing one. Fill stops at any bound, a pier side included. The `.dd2vtt` export writes hedges only, because the format has no wall that stops a walk and not sight.

**Names along a line** are `layers.labels` (uuid to `{ text, path, size, players }`), edited with the Label tool's **Along a line** (`useLineLabelTool.ts`) and lettered by `lib/lineLabel.ts`. They never name a room. **Players see this** is per label and takes effect at the next publish: the bake letters only `players === true`, a hidden name does not count towards the picture's extent, and `map_live` carries no names. The editor shows a hidden name faint over a dashed line. A name drawn by hand starts shown (the last choice is kept); a street name a town cut brings starts hidden. A name too long for its line is lettered at the smallest size past its ends. The published picture never cuts a name off: `layoutLineLabel` takes the picture's rectangle, slides the run along its own line (then shrinks it to the smallest size) until every letter is inside, and leaves the name out when no place holds it; a town cut leaves such a street name out altogether. A DM does not see hidden names on the Play screen.

### Live snapshot (#1073)

Publish writes `locations.map_live` (`MapLive`, `src/types/mapLive.types.ts`) in the same update as `map_layer_url`, `map_layer_calibration` and `source_map_id`, built by `buildMapLive` (`src/cartographer/lib/mapLive.ts`). It is written at publish, beside the Drawing, because players cannot read `dungeon_maps` (owner and campaign DMs only), while `get_player_visible_locations` already hands them the location under the `is_map_shared` gate (and, for a place outside their audience, only while a fight is live on it). The battle map's live layer reads it; later stories (darkness, vision) reuse the same snapshot and canvas. It carries `version: MAP_LIVE_VERSION`, 3 since walls and doors are segments between two points (2 added the door leaf); the battle map reads only the current version, so a site whose snapshot is older is published again to come alive. Every publish counts its picture as a write ("Publish 1 change" when only the picture and the snapshot change, as for a new light level or an older snapshot), so such a re-publish is never stuck on a disabled "Publish 0 changes".

It holds `groups` (cell sets with the motion overlays that animate them) and `lights` (every source `gatherLightSources` finds over the whole map, in cells with the Drawing's lighting fields). Every cell key is an **image cell**: the Drawing's own cell space, where cell (0,0) is the image's top-left, the space the fog mask and tokens use. A map cell `(mx, my)` is image cell `(mx - originCellX, my - originCellY)`, with the origin from `computeBakedDimensions`, the same numbers stored as `origin_cell_x/y`. A `water` group is a pack's painted `terrain` cells and is kept even with no overlays; an `outer` group is a pack's `solidBlock` cells and exists only when the pack has overlays for it.

A pack declares its motion in the `pack.json` sidecar: `motion: { terrainWater?: MotionOverlay[], solidBlock?: MotionOverlay[] }`. `terrainWater` overlays animate the set's painted water, `solidBlock` overlays the set's outer mass (the Water set's open sea). An overlay is a seamless transparent WebP under `motion/` in the pack folder (`url: "motion/foam.webp"`), tiled every `cells` cells, drifting `drift` cells per second, at base `alpha` with an optional `breathe`. The publish script validates the sidecar, uploads the files beside the tiles (they are not slots) and refuses an overlay whose file is missing. The loaders (`loadLibraryPack`, `loadUserPack`) resolve the urls to absolute where they resolve slot urls, so a snapshot carries absolute urls. A site republished without motion, or never republished, has `map_live` null or empty and the battle map simply shows the baked picture.

**What flickers, pulses and sways.** Three more things move in the live battle map, all subtle on purpose ("just enough to feel alive"); published pictures stay still, and the whole layer is off when the OS asks for reduced motion.

- **Every light moves (2 Nov 2026).** The first cut animated only fires and by 5% of reach, which, at the default 0.35 intensity, was both too small to see and (in the editor, which has no ground picture to clip to) never drawn at all. Now `lightMotion` gives every light a kind: declared `flicker` or `pulse`, else flame-coloured (hue 5 to 55 degrees, `isFireColor`) flickers, anything else pulses. A flicker swells the reach by up to `FLICKER_REACH` (15%) on `flameNoise`; a pulse breathes `PULSE_REACH` (10%) over `PULSE_PERIOD_S` (3 s), each light at its own phase. The extra glow's alpha is `intensity * amount * LIGHT_BOOST_GAIN * lightBoost(t)`. The line-of-sight mask is built with room for the largest swell. The Light tool's Flicker/Pulse control writes one field and clears the other. `TileLight` (pack `lights`, and `library_dressing.light`) may carry `flicker` or `pulse`, a fraction above 0 up to 1 by which the glow brightens above its steady baked level, never both. `flicker` is a fire (several fast incommensurate sines), `pulse` a breathing glow (one slow sine). The baked ground picture always holds the steady glow; the live layer adds an extra radial glow on top (`lightStops` over `lightReachCells`, `screen`), composed for every light at `BOOST_PX_PER_CELL` (12 px a cell, at most 2,048 px across) in image-cell space and laid onto the layer in one smoothed draw (at 128 px a cell, composing each fire at full size, three draws a light, held the editor and the battle map to a handful of frames a second), masked as the baked glow is: to its line of sight (`boostMask` in `liveLayer.ts`, the same `lightMask` over the snapshot's occluders, once per light per snapshot) and, on the battle map, to the ground picture's painted part (the editor has none to give, so it clips to line of sight only). What the eye reads as the circle of light is the edge of the darkness veil, so the same reach drives the veil too (`veilBreath.ts`, see combat-encounters.md): in the editor, while Motion plays, the standing canvas leaves its veil out (`omitLive`) and `CartographerMotionLayer` lays a `BattleMapVeil` over it, covering the painted cells (`paintedExtent`, the box the still veil covers, so a dark map looks the same with Motion on or off), under the aids canvas. The snapshot is rebuilt when a pack loads into the runtime Map (its size is watched; a Map's identity does not change as packs load), or the lights of a pack that arrived after the first build would be missing and most fires would light nothing. Reduced motion runs no loop. Each snapshot light copies `flicker`/`pulse` only when set and carries a `phase` from its position, so neighbouring fires never move in lockstep.
- **Standing things sway.** A pack declares `sway: { [category]: (SwayMotion | null)[] }` in the sidecar, indexed by variant like `lights` (only the standing object categories may; the publisher refuses a floor, flat category or stairs), and a Dressing row carries `library_dressing.sway` (`{ amount }` degrees up to 8, `{ speed }` rad/s up to 4, null for still). The snapshot's `sprites` list the swaying things in image cells: the url of their art, centre, drawn size, rotation and `sway` with a position `phase`. Standing objects come first (row-major), then Dressing by z, the order the bake stacks them. The live layer's top stratum draws each rotated about its centre by `rotation + swayAngle(t)` (a slow sine plus a smaller faster harmonic that never exceeds `amount`).
- **One predicate, two readers.** `src/cartographer/lib/sway.ts` (`objectSway`, `dressingSway`) decides what sways: a standing object whose manifest sway is set AND whose sideless asset slot has a url (a variant drawn from a stand-in tile cannot be redrawn by the live layer), or a non-flat Dressing prop with a sway and painted art. Both `drawMapContent` (`omitLive`) and `buildMapLive` call it, so the bake leaves out exactly what the snapshot animates and nothing is drawn twice or not at all. Door leaves follow the same rule through `doorLeafArt` (`src/cartographer/public/lib/doorLeaf.ts`): a door's leaf is live when its pack's urls last (`TilePackRuntime.lastingUrls`, false for a DM's own pack, whose one-hour signed urls a snapshot cannot keep) and a sideless `doorLeaf` slot of its variant has a url; the snapshot's `doors` then carry `leaf: { url, hingeX, hingeY, openDegrees }` and the stand-live bake leaves that leaf out (the doorway band tile stays), so the battle map can draw each door at the state the DM sets in play (see combat-encounters.md). The leaf is painted by `paintDoorLeaf`, shared by the bake and the live layer, so a live leaf lands on the bake's pixels.

**The third image.** When the snapshot has sprites or a door with a live leaf, Publish bakes a third picture, `{ transparent: true, pass: "standing", omitLive: true }`, uploads it as `<user>/<uuid>-stand-live.webp` and writes `locations.map_layer_stand_live_url` (null when nothing sways and no door leaf is live; `get_player_visible_locations` returns it under the same `is_map_shared` gate). It exists because the live layer draws the swaying props and the live door leaves itself: a still copy in the standing image would show under the moving prop, or as a shut door under an opened one. The full `map_layer_stand_url` stays for every other surface (the Atlas map stack, the zoom, a reduced-motion battle map), and only the battle map's stack swaps to the stand-live image, and only while its top layer animates and has loaded every sprite and the stand-live picture itself, so the swap never blanks the walls while it decodes. The top layer draws the props only from that moment on, so they never show twice (see combat-encounters.md). The shadow layer is untouched: a swaying prop and a door leaf keep their still shadow on the floor. The ground pass and the lights are untouched too.

**Durable urls only.** A snapshot's sprite urls and a pack's motion urls are published into a row players read months later. Library packs and the Dressing library serve their art from public CDN urls that last; a DM's own pack serves its art through one-hour signed urls from a private bucket, which a snapshot cannot keep and players cannot read. So `loadUserPack` drops `motion` and `sway` from the manifest it loads: live motion comes from library packs and library Dressing only.

**Darkness (#1073 story 3).** A map has one ambient light level, `dungeon_maps.darkness` (`DarknessLevel` in `src/types/dungeonMap.types.ts`: `daylight` is bright light everywhere, `dim` is dim light everywhere as at twilight, `dark` is darkness wherever no light reaches). The DM sets it in the editor's bar under **Light** (a `SegmentedControl`, Day / Dim / Dark), in the standalone editor and in a site's Build state alike. It is workbench state like the name: `getDarkness()`, an unsaved change, restored by `resetEdits`, and written by both save paths. The editor previews it: `renderMap` lays the DM's veil over the painted area after the drawn content and before annotations, link dots and selection chrome, through `paintLitVeil` (`src/lib/battlemap/darkness.ts`), the same function the battle map uses. The veil is translucent (dim 0.3, dark 0.6) because the DM must still see the map; it shows what players cannot see. A saved change bumps `dungeon_maps.rev`, so a published site reads as stale until it is published again. The level reaches play only through Publish: `buildMapLive` copies it into `MapLive.darkness`, and the battle map draws its veil from the snapshot. On the battle map a player sees through their own token instead of this veil (`paintPlayerVeil`, see combat-encounters.md); the editor and the DM keep the translucent one.

**Lights carve the veil (#1073 story 4).** The veil's strength follows the light level at each point (`src/lib/battlemap/illumination.ts`, pure), by the 5e rules, the same in 2014 and 2024: bright light clears the veil, a light's dim ring halves it, and beyond the ring the map's ambient level stands (daylight 1, dim 0.5, dark 0). Light does not add up: the brightest source at a point decides, so two overlapping dim rings are still dim, and a dim ambient map is never darker than dim. `illuminationGrid` samples that level at four points per cell over a window of cells (each source visits only the samples inside its own reach, so a 60 by 60 map with 30 lights takes a few milliseconds), each ring edge softened over a third of a cell with a smoothstep so there is no hard pixel edge, and `veilAlpha` turns a level into alpha (`DM_VEIL.dark * (1 - level)`, which is exactly `DM_VEIL.dim` for ambient dim). `paintLitVeil` writes the grid into a small image and draws it scaled with smoothing. The editor takes its sources from `gatherLightSources(layers, runtime, dressing, null)` over the painted extent and caches the grid like the shadow layer, against the edit revision, the dressing catalogue, the loaded packs and the level, so panning, zooming and hovering do not rebuild it. **Walls stop the light and the sight (#1073 story 6).** `src/lib/battlemap/occlusion.ts` (pure) decides what blocks: walls, closed doors, sluices (a solid gate) and solid rock (`layers.solidBlock`); open doors and grates (bars you can see through) do not. `clearLine` walks the cells a segment crosses and is false when it crosses a blocking edge or enters a solid cell other than its start; a segment through a grid corner is blocked if either way round the corner is, so light does not leak where two walls meet. A light reaches a sample only with a clear line from one of its `nudgedOrigins`: a light on a wall fitting's edge (a wall decal's light sits on its edge's midpoint) shines from a hair off each face, so it lights the room it hangs in and not the one behind. The snapshot carries `walls` (edge keys `"x,y:N"` / `"x,y:W"`, image cells, walls and sluices), `doors` (`{ edge, open, leaf }`, the drawn state, kept apart so the fight can override `open`: `encounter_state.door_states`, see combat-encounters.md) and `solid` (cell keys), built by `collectOcclusion` in `mapLive.ts`; the editor's preview builds the same lists from the map's own layers (origin 0) inside its illumination cache. Players' sight follows the same rule (see combat-encounters.md). The glow baked into the picture follows the same rule (next paragraph).

---

## Atlas Integration

Cartographer is the authoring side; [Atlas](world-building.md) is where baked maps are published into the campaign.

### Publish to Atlas flow (#868 — replaced "Save to Atlas")

**"It is a diff, not an import."** Save to Atlas baked a picture and overwrote `map_url` — a one-way breadcrumb with no idea whether the Atlas's rooms, doors and placements still matched the drawing. Publish to Atlas (`useMapPublish.ts`, `src/cartographer/lib/publish.ts`'s `planPublish`, `CartographerPublishModal.vue`) bakes the picture **and** reconciles the structure behind it in the same action: spaces matched by cell signature, ways out matched by edge key, placements matched by cell. Nothing a DM touched by hand is silently overwritten, and nothing is ever deleted.

1. Cartographer Editor → **Publish to Atlas** button, or arriving via `?publishTo=<siteId>` (the Atlas place pane's **Re-publish** / **Preview** buttons, and `SiteLevelReusePanel`'s "draw a level" flow, all open a map with this query param; `useMapPublish` consumes it once, preselects the target site, opens the modal, and strips the param back out of the URL so a later remount doesn't reopen it).
2. The modal (frame 05 of `atlas/Sites & Cartographer.html`) shows a site picker (defaults to the first place this map already publishes to, if any) and, once a site is picked, the **plan**: `PublishPlanPreview.vue` (the picture — a rendering of the plan) and `PublishPlanRows.vue` (the words — every space/way/placement row and what will happen to it), computed live by `planPublish()` off the map's derived structure and the site's current rooms/regions/doors/placements. Zones are not part of this plan (#884 S11) — a zone is now a Plan region authored directly in the Atlas, never derived from the Drawing, so `PublishPlanPreview.vue` deliberately excludes them.
3. **Publish** applies the plan. Nothing here is optimistic — `publish()` in `useMapPublish.ts` runs the writes in this order:
   a. Bake the drawing (`bakeMap`, see Export Pipeline below) as transparent images, upload them, write `locations.map_layer_url` (with the standing halves), `map_live` and `source_map_id`, then `map_layer_calibration` computed straight from the bake's padding (`cells_per_image_width`, `origin_cell_x/y`). Publish never writes the Picture (`map_url`, `grid_calibration`). The bake's box counts walls and lights as well as floor, and on a site with a lined-up Picture it also covers the Picture's whole box (epic #1197): the Drawing layer's image is the frame the grid, fog and tokens play in, so a drawing of a few hidden walls over a picture must not shrink that frame to itself — so the Atlas's cells are the drawing's cells, not a separately-eyeballed calibration — then `locations.map_published_rev = dungeon_maps.rev` (the DM is publishing whatever rev is on the canvas right now, including unsaved edits — `map()` merges in-progress layers the same way `useMapExport`'s `buildMap` does).
   b. **Spaces** — create a room + bind a fresh region for every unmatched derived space (except on a drawing marked `layers.roomsOnAsk`, a battle map cut from a town: see the last paragraph of this list); reshape (`cells`/`cell_signature`) an existing bound region whose signature changed; leave alone (nothing written) a region matched by signature (`skip`) or one the DM hand-edited (`held`, `derived_from === "dm"`); a bound region with no derived space any more is **orphaned** — its `cells`/`cell_signature` are cleared, the room it names is left untouched. Never a delete.
   c. **Ways** — every door wall is a way, on a grid line or not (#1197): an angled door is keyed by its wall's uuid and written with its line (`segment`). Between two rooms found from painted floor it joins those; where neither side has painted floor (a picture with only walls drawn over it) the site's own bound rooms either side of the line decide, a door with one room is written one-sided, and one with none is listed as "No room beside this door yet" and writes nothing. A room the DM made by hand (no `cell_signature`) is never orphaned by a publish: only a room the drawing once made can be lost by the drawing. Doors/arches created for new edge keys; an existing door matched by `edge_key` (named `source_edge_key` until epic #884) gets its `door_kind` updated **only** if the DM has set nothing else on it (`starts_locked`, `is_secret`, `lock_note`, a `label`) — any of those makes the door `held`, kind included, because a door carrying DM authoring is the DM's to keep. Since #884 a door whose `derived_from` is `'dm'` is held outright, however bare it looks: the DM drew it on the plan themselves. A newly-resolved stair becomes a one-time `door_kind: "stair"` door with no `edge_key` (stairs are never re-matched on a later publish — they carry no edge). Held, skipped and still-unresolved-stair rows write nothing.
   d. **Placements** — a trap/feature link with no matching placement anywhere in the site becomes a new placement; an existing placement whose `source_cell_key` now falls in a different room is **re-anchored** (`location_id` + `source_cell_key` updated to the room that now holds its cell); a placement whose cell falls in no room at all becomes `lost-room` (kept, room-level, cell key preserved — never deleted; one the site itself holds is simply kept, and the site's own placements are read back so it is not prepared again); encounter/note links write nothing (`kind: "note"` — encounters and notes carry their own location column, so the review lists them without a write).
   Each kind is written in one request for its inserts and one for its updates: the updates go through `update_location_map_regions`, `update_location_doors` and `update_location_placements` (migration `20261008200423`), which apply each row's own columns in one transaction, so a row that is missing or not the DM's refuses the whole set instead of leaving part of it written.
**Rooms only on ask (`layers.roomsOnAsk`, maintainer 20 Dec 2026).** A battle map cut from a town publishes as one place: `planPublish` creates no room, a way with one roomed end is a door from that room leading nowhere, a way with none writes nothing (and is not listed), a stair with no room to start from is left out, a trap or feature outside every room sits on the site, and staleness counts no new rooms and only the doors the plan would create. On such a map a door from a room with nothing beyond it (the street, or a building nobody picked) **leads out** into the cut's own place (#1468): `location_doors.leads_out` with no far end, never the place copied into `to_location_id`, so it follows a moved room and `guard_location_door_endpoints` still joins only spaces that share a parent. Rows from before stay "leads nowhere yet" until the DM turns them outward in Ways out. Its rooms are the buildings the DM picked at the cut, and any place bound on the Zoning tab. Every other drawing behaves as above.

4. Space matching (`matchSpace` in `publish.ts`) tries, **in order**: (1) identical `cell_signature` — a plain re-publish of the same cells; (2) best Jaccard overlap ≥ 0.5 among bound-space candidates — the room moved or resized; (3) an exact name match between the space's annotation and the bound room's name — shape changed enough to lose overlap, but the DM's label survived. First match wins; ties are broken by best overlap score.

### Dressing reaches the battle map by re-publishing (#1062)

The runner draws the baked `map_layer_url`, never `dungeon_maps.layers`, so a prop placed or moved shows in play after the next Publish. Placing one changes `layers`, which bumps `rev`, so the status bar and the Structure panel already say the site is behind. Props are not structure: `deriveStructure` ignores them, so they never create, reshape or block a room.

### Reverse navigation

On a location detail page, if `source_map_id` is set, show an **Edit map in Cartographer** link that opens `/cartographer/:id`.

---

## Export Pipeline

### Bake to WebP (used by Publish to Atlas)

`bakeMaps` (and `bakeMap`, one image of it) in `src/cartographer/lib/bake.ts` draws the painted extent plus 3 cells of padding on an `OffscreenCanvas` and encodes it as WebP.

**Pixels per cell (M2i).** 128, unless the map would not fit: `bakePxPerCell` drops to the largest multiple of 8 that keeps the canvas within 4096 x 4096 pixels (iOS Safari's limit, applied on every device because maps are read on phones; 1,024 padded cells at 128, so a square drawing up to 26 cells a side) and within WebP's 16,383 px edge. A file still over 5 MB after the quality retry steps the whole set down by 8 and bakes again, so the images of one publish always share a size. The calibration is in cells, so nothing downstream reads the pixels per cell. The PNG download, the `.dd2vtt` export and the AI styler input follow the same pixel limit. **Decided by the maintainer's manager, 20 Dec 2026: one budget on every device, so do not go back to a fixed 128.** A drawing over 26 x 26 cells that published at 128 from a desktop now publishes coarser, because a picture a player's iPad cannot hold is a bug; a picture already published stays as it is until it is published again.

Since #1062 the real bake (`src/cartographer/lib/bake.ts`) also draws the Dressing layer, after objects and before glyphs, from a `DressingCatalog` every caller passes beside `runtimes` (`MapWorkbench`'s `getDressingCatalog()`). Its extent counts every cell a prop's rotated footprint reaches, not just the anchor, through the one `paintedExtent()` that both `computeBakedDimensions` and the raster use. A prop whose art has not loaded bakes as its footprint-shaped placeholder rather than vanishing. The AI styler input is built by the same bake, so Dressing reaches it too.

If the result exceeds 5 MB:

1. Retry once at quality 0.75.
2. If still too large, bake the whole set again at 8 px a cell fewer. Only a map over 5 MB even at 8 px a cell is refused.

### Brand frame

Bottom-right corner watermark: small "Dungeon Grimoire" wordmark + URL. Off by default; toggle in export options. Reserved area: 240×60 px.

### Download PNG to disk

Separate button. Reuses `bakeMap()` but encodes via `canvas.toBlob('image/png')`. File triggers a browser download — never uploaded.

### VTT-friendly export

Toggle in export options: **strip brand frame**, **no padding** (cells flush to image edge), **fixed 70 px/cell** (Foundry/Roll20 default) or **128 px/cell** (high-res). Same bake function with different option set. Hidden names along a line are in neither a picture download nor a `.dd2vtt`.

---

## Cell Metadata & Entity Links

Cells can link to first-class Grimoire entities through `DungeonMap.metadata[cellKey]`. This is the data side of Cartographer's USP.

### Link types

| Field               | Target table       | UI affordance                                       |
| ------------------- | ------------------ | --------------------------------------------------- |
| `trap_id`           | `traps`            | Object layer shows a trap icon; click jumps to trap |
| `feature_id`        | `dungeon_features` | Object layer shows a feature icon                   |
| `encounter_id`      | `encounters`       | Cell tinted red; "Trigger encounter on entry"       |
| `note_id`           | `notes`            | Object layer shows a note icon                      |
| `npc_spawn_ids`     | `npcs[]`           | NPC tokens placed in the cell                       |
| `monster_spawn_ids` | `monsters[]`       | Monster tokens placed in the cell                   |

### Link picker UX

**Link** tool → click a cell → the options slip shows all link slots → each slot has an EntityCombobox against the appropriate table → save commits to `map.metadata[cellKey]`.

### Future VTT consumption

When/if the in-app VTT ships, it consumes the same `DungeonMap` data:

- `metadata[cellKey].trap_id` → triggers trap when a token enters.
- `metadata[cellKey].encounter_id` → kicks off Encounter Runner.
- Derived `blocks_movement` / `blocks_sight` → drives fog-of-war + pathfinding.

For now (image-creation focus) these links are informational — they help the DM remember what's where, surface a sidebar list of "this map's contents", and pre-bind a future VTT.

---

## Phased Roadmap

Each milestone is shippable on its own.

### M1 — Skeleton (foundations) ✅ shipped

- DB: `dungeon_maps` table + `locations.source_map_id` column. Single migration via `/new-migration`.
- Tile pack schema + validator in code (`src/cartographer/`).
- Starter Stone Dungeon pack bundled in `public/cartographer/stone-dungeon/v1/`.
- Cartographer view shell: list + editor + canvas.
- Floor brush only, single pack.
- Save/load. Per-cell hash-based variant randomness.
- New tab in Dungeon Craft hub; **NOT** yet in Publishing nav (deferred to M5).

Done = paint floor, save, reload, see the same floor.

### M2 — Walls and primary tools ✅ shipped

- Edge-based wall brush (hover-edge targeting, drag-along-edges; the original Shift+click full-cell wrap was dropped by #1096 in favour of straight wall runs, with Wrap covering rooms).
- Door tool (closed/open toggle on edges).
- Solid block tool (`solidBlock` layer; flat textured cells in M2, edge-detection bitmask deferred to M3+).
- Eraser, rectangle tool, line tool, fill bucket.
- Undo/redo stack.
- **Wrap with walls** action.
- Optional `wallJoint` rendering when packs provide it.

Done = a 30×30 dungeon with rooms and corridors can be built in <2 minutes.

### M3 — Multi-pack & storage migration ✅ shipped

- Tile pack loader fetches from Supabase Storage bucket `tile-packs/`.
- IndexedDB cache for loaded packs.
- Second pack: **Sandstone Tomb**.
- Per-brush pack switching; cross-pack auto-tile connection.

Done = paint with two packs on one map. (A planned Update Tileset button for pack-version migration was dropped: maps resolve a pack by id to its published version, see Pack versioning.)

### M4 — Object layer & entity links ✅ shipped

- Object stamps (chests, statues, braziers, etc. — bundled with each pack).
- Annotation layer (text + icons).
- Per-cell rotation.
- Pan/zoom polish; minimap.
- Entity link picker (trap / feature / encounter / note / NPC / monster).
- Cell metadata persistence.
- Sidebar list of "this map's contents" (all linked entities).

Done = maps feel like real prepped dungeons, not just floors and walls.

### M5 — Export & Atlas integration ✅ shipped

- `bakeMap()` pipeline.
- WebP export with size cap + quality retry.
- Save to Atlas flow (location picker, `source_map_id` link, re-export prompt). **Superseded by Publish to Atlas — see M9 and the "Atlas Integration" section above.** `bakeMap()` and `source_map_id` survive; the picker-and-overwrite flow around them does not.
- **Edit in Cartographer** link from location detail.
- VTT-friendly export options.
- "Download PNG to disk" client-side button.
- Cartographer added to Publishing Tools nav group.

Done = maps leave the app; Atlas locations carry maps that round-trip.

### M6 — Curves & advanced brushes ✅ shipped

> **Source:** GitHub issue #383

Adds organic and curved shapes beyond the rectilinear M1–M5 toolkit. Pack schema bumped to **v2**. The optional `wallRoundJoint` category it added was removed again by #1063 (see "Schema v2" below).

#### Tools (as built)

| Tool           | Hotkey        | Behaviour                                                                                                                                   |
| -------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Room           | `m`           | Click center, drag to size. Three shapes: **Circle**, **Octagon**, **Hex**. Fills floor + auto-wraps walls around the perimeter.            |
| Brush          | `b`           | Drag to paint a round brushed area (see Brushed areas). Replaced the noise-driven cave brush.                                               |
| Stamp rotation | Q/E + `[`/`]` | Existing 90° rotation, now joined by `[` / `]` for ±1° fine rotation. `PackRef.rotation` widened from a literal union to arbitrary degrees. |

#### Schema v2

Schema v2 added the optional directional `wallRoundJoint` category (quarter-circle corner tiles at L-corners). It never produced a good rounded room: the carve lands on the outside of a corner, so a rectangular room drew each corner as a square block. #1063 removed the category, its slots, its placeholder and its renderer path. Rounded rooms come from the vector Brush, and Shift+click brush lines (#1096) give a rectangular room corners rounded at the brush radius.

#### Geometry — `src/cartographer/geometry.ts`

Pure functions, fully unit-tested:

- `cellsInCircle(cx, cy, r)` — Euclidean distance fill.
- `cellsInOctagon(cx, cy, r)` — bounding square with diagonal corners clipped at ~30% of r.
- `cellsInHex(cx, cy, r)` — pointy-top hex on a square grid; row width narrows by 1 every 2 rows from the equator.
- `cellsForTemplate(cx, cy, r, shape)` — dispatcher.

#### Files added/modified in M6

- `src/cartographer/geometry.ts`: a pure-functions module (room shapes; the noise cave brush it once held was replaced by the round Brush).
- `src/cartographer/geometry.test.ts` — 13 unit tests.
- `src/cartographer/public/lib/packSchema.ts` — `TILE_PACK_SCHEMA.version` bumped to 2.
- `src/types/dungeonMap.types.ts` — `PackRef.rotation` widened from `0 | 90 | 180 | 270` to `number`.
- `src/lib/icons.ts` — `IconRoomTemplate` (Hexagon) + `IconCave` (Cloud).
- `public/cartographer/stone-dungeon/v1/manifest.json` — `schema_version` bumped to 2.
- `src/cartographer/views/CartographerEditorView.vue` — two new tools wired into TOOLS, pointer handlers, inspector panels; fine-rotation `[` / `]` hotkeys.

### Schema v4: a set builds a whole map ([#1065](https://github.com/irongollem/grimoire/issues/1065))

The library repaint (#891) delivers each set as sprite sheets cut into tiles, and a set is meant to build a whole map from itself alone: its own water, crossings and scatter. Schema 4 is what lets the Cartographer draw that. It added the optional categories `curbH/V`, `curbPost`, `terrainWater`, `edgeGrateH/V`, `edgeSluiceH/V` and `wallDecal`, raised `floor` to 64 variants, and gave manifests `continuous`, `labels` and `doorLeaf`. Maps gained `layers.terrain`, the edge types `grate` and `sluice`, and `EdgeSeg.decal`.

**It is the first non-additive bump.** `doorClosedH/V` and `doorOpenH/V` are gone, replaced by `doorwayH/V` and `doorLeaf`, with no alias and no upgrade shim (CLAUDE.md rule 1). A schema 3 manifest therefore loads with its four door slots as extras and draws placeholder doors until the pack is repainted; the required set changed with it (19 slots, 16 renders). Production had no custom user packs and 8 maps, so the migration is that every library pack is repainted at schema 4 (#891) and its new version published in Admin; maps follow at once, because a map resolves a pack by id to its published version (see Pack versioning). Placeholder doors are the visible symptom of a pack whose published version is still older than schema 4.

**This ends the "older packs are silent" assumption.** The Schema v3 note below is true of that bump: it added only optional categories, so an older pack was still complete and warning would have been noise. `validatePack` still warns only when a pack is _newer_ than the runtime, but a silent older pack is no longer a compatible one. Its required set can be missing the new required categories, which the required-category check reports as missing slots. The warning rule has not changed; what changed is that "older is fine" stopped being a guarantee, so do not infer it from the silence.

**Custom uploads.** `register_upload` in the tile-pack edge function demanded `schema_version === 2` until #1065, which means no custom pack could have been uploaded since schema 3. It now takes `UPLOAD_SCHEMA_VERSIONS` (4 and 5; 5 only added optional categories), the list the browser checks too, never a literal.

### Schema v3 — a hazard says how it looks ([#804](https://github.com/irongollem/grimoire/issues/804))

23 new **optional** categories: eleven `hazard*` plus `hazardGeneric`, ten
`feature*` plus `featureGeneric`. Optional throughout, so every v2 pack stays
valid and simply falls back.

**A trap does not point at a pack asset.** `traps.hazard_glyph` and
`dungeon_features.feature_glyph` say what the thing _is_ — pit, pressure plate,
falling block — and the renderer decides how to draw that under whichever pack
is loaded, the same separation `location_type` → colour uses. Pointing a content
row at a pack category would make the trap undrawable the moment a DM loads a
pack lacking that art. Both columns are `text` + CHECK rather than a Postgres
enum, because the list grows as packs gain art and `alter type … add value`
cannot run in a transaction block alongside other statements.

**The glyph resolves live**, never persisted onto the map: editing a trap's
glyph updates every map it appears on. Same rule as the colour ramp.

**The two `*Generic` categories are load-bearing.** A null glyph is a legitimate
state — most content has no honest match in a deliberately short list — and must
still draw something rather than leaving an empty cell.

**The placeholder matters more than the art here.** Most packs will have no
hazard tiles for a long time, so the procedural placeholder is what a DM
actually sees, and a pit must be distinguishable from a boulder _as a
placeholder_. `hazardPlaceholders.ts` and `featurePlaceholders.ts` give each
glyph its own silhouette, and their tests assert the drawing trace is unique
across categories even under an identical colour — shape-only distinctness,
which is the property that was asked for.

**The version warning changed with this bump.** `validatePack` now warns only
when a pack is _newer_ than the runtime. A pack older than the runtime is
silent: up to this bump every change had added only optional categories, and
the required-category check already catches a genuinely incomplete pack.
Without this, v3 would have made every existing v2 pack start warning, which
trains a reader to ignore warnings. Schema 4 removed the premise that older is
always compatible (see Schema v4), though not the rule.

**The link tool reaches traps and features now.** `CellMetadata` has carried
`trap_id` and `feature_id` since the Cartographer shipped, but the inspector
only ever wired `note_id` and `encounter_id` — so the glyph renderer had no way
to be reached by clicking. Both pickers now exist beside the other two.

**Puzzles need no third path.** `puzzle_rooms` carries `location_id` and
`dungeon_feature_id`: a puzzle on a feature draws as that feature's glyph, and
one on a location is the room itself, which has no cell to mark.

#### Open items

- Real bundled WebP art for the remaining placeholder slots on Stone Dungeon and other packs. M7 now provides the production generation and QA loop; regenerating the fundamental bundled catalogue is a separate content-production pass after the customer workflow is proven.
- Other bundled packs still ship `schema_version: 1`. Their door slots are the removed schema 3 names, so they draw placeholder doors until repainted at schema 4 (#891).

### M7 — Community / custom packs (PRO) — ✅ shipped

> **Source:** GitHub issue #384. Implemented after #772 replaced the unreliable one-pass assumptions with a tested generation-plan, normalization, retry, and QA foundation.

- User-uploaded packs (private bucket, validated against schema).
- Pack sharing within a campaign (DM uploads → campaign members see it).
- AI pack generator (PRO, expensive): given a theme name + description, iterates schema slots and generates missing assets.
- Marketplace TBD.

Done = users own their aesthetic.

#### As-built upload and sharing

- `/cartographer/packs` accepts either a zip or a selected folder.
- The browser requires `manifest.json`, a schema version in `UPLOAD_SCHEMA_VERSIONS` (it demanded 2 until #1065, so no custom pack could be registered after schema 3), complete required slots, canonical WebP-only assets, and exact 128×128 decoded dimensions before any upload begins. Missing slots are displayed with `formatMissingForDisplay()`.
- The server re-runs authoritative manifest validation and Pro enforcement before registering a pack. Storage writes remain owner-prefixed and RLS-protected.
- `user_tile_packs` is the registry. `campaign_tile_packs` shares a pack read-only with campaign members; only the owning DM can toggle sharing.
- The bucket is private. Ownership/campaign membership is checked before signed URLs are issued. A non-Pro member can consume a shared pack but cannot upload, generate, or share one.
- Owners can delete packs after cancelling active work; deletion recursively purges raw candidates, normalized assets, manifests, shares, and durable run records, including after a Pro downgrade.
- Custom `pack_id`s are globally namespaced (`custom-<slug>-<owner-prefix>`) because map cells store `pack_id + pack_version`, not an owner id. This preserves the existing map and tile-pack schemas.

#### As-built production generator

The old M7 assumptions—32 hard-coded outputs, prompts that ask the model for final 128×128 files, and a single blind batch—are obsolete. Production consumes the #772 `GenerationPlan` directly:

1. create the current draft manifest and schema-derived required jobs;
2. generate `floor:0`, `wallSegmentH:0`, and `solidBlock:0` as production candidates and pause for visual approval;
3. after approval, fan out the remaining jobs one at a time, reusing accepted proof images as style references;
4. call `gpt-image-2.6-sunburst` at low quality and 1024×1024, requesting transparent output for footprint-constrained slots;
5. deterministically strip boundary-connected white, impose edge/door alpha geometry, resize, and encode an exact 128×128 WebP in the browser;
6. retain raw and normalized assets in private Storage, update attempt provenance, and re-run `validatePack()` before marking the pack ready;
7. load ready packs into the ordinary Cartographer picker through signed URLs.

Runs and per-slot jobs are durable database rows. Reloading the page resumes from the next pending slot. Failed slots retry independently. Rejecting a style proof removes its normalized manifest slot and regenerates only that candidate. Cancellation marks pending work cancelled and prevents another provider call. An in-flight call is charged only if its result completed and was retained; failed or unretained calls release their credit reservation.

**Pricing: 12 credits per tile, covering up to four attempts** (one plus three retries) — `tile_pack_generation` in `ai_generation_credit_costs`, capped by `src/cartographer/public/lib/generationBudget.ts` and enforced in `tile-pack-generator` at both `generate` and the two retry actions. A 20-slot required pack is 240 credits regardless of how many retries are used.

Retries are inside the price rather than metered because a DM cannot judge a tile until they see it, and charging for that judgement makes them keep work they do not want. The cap is what makes that affordable: worst case is four calls per slot, and 12 credits clears that on the thinnest credit pack we sell (+99%, the binding case). Migration `20260826213049` carries the derivation.

**Style references are sent at 256×256, and the price depends on it.** Production `gpt-image-2` rows measure ~1500 image-input tokens per 1024×1024 reference at $8/1M, so the three references attached to every pack-phase call cost ~$0.030 — five times the 196-token tile they help produce, and more than the whole price covers. At 256px they are ~$0.002 (`20260826215832`); the reduction is built in the browser during proof normalization, because the edge runtime has no image library and every edge dependency resolves over the network at deploy time. Raising that resolution multiplies input cost by 16 and the price stops covering its own retries.

Cost is measured rather than assumed from here: every generation records model, quality, size and all three token counts, **retries included** — a free retry writes a delta-0 ledger row via `recordFreeGeneration` rather than nothing, which `recordGeneration` would have done at cost 0. `ai_generation_costs` prices each attempt and `get_credit_calibration_hints` reads it back at 20 samples.

The user-facing promise remains **complete, validated, and coherently generated with bounded refinement and final review**, not mathematically perfect seams from a single pass.

### M8 — AI Map Styler ✅ shipped

> **Source:** GitHub issue #386

A credit-gated "✦ AI Style" button in the view-mode export bar. The DM bakes a clean tile map and passes it through an img2img pipeline (`/v1/images/edits`, `gpt-image-1`) to apply a cohesive artistic style without touching the underlying cell data.

**Gating:** credit-charged (not PRO-gated — credits are already paid for).

#### UX flow (as built)

1. View mode header → **✦ AI Style** button.
2. **Style Picker** modal opens:
   - 6 preset swatches (icon + label + description):
     - `playable` — Modern illustrated, warm lighting, fully readable (default)
     - `explorer` — Hand-drawn parchment field sketch, cartographic imperfections
     - `isometric` — 3D axonometric cutaway, may reinterpret layout spatially
     - `tactical` — VTT-ready battle grid, bold zone outlines
     - `tome` — Medieval illuminated manuscript, gilded borders
     - `woodcut` — Bold 15th century woodcut, cross-hatching
   - Optional freeform suffix textarea (max 300 chars)
3. **Generate** → spinner inline in modal while edge function runs.
4. **Result preview** modal with four actions:
   - **Save to Atlas**: inline location combobox + upload to `locationImages` bucket. This is deliberately still the old, simpler shape (bake → upload → overwrite `map_url`, `source_map_id` untouched) and was **not** folded into #868's Publish to Atlas review: a styled image is a picture with nothing behind it to reconcile, no derived structure, no rooms/doors/placements, so there is no plan to show. See `useMapExport.ts`'s header comment. The site map editor's own entry point (below) replaces the combobox with a fixed target and a different, atomic save; the free-pick flow here is otherwise unchanged.
   - **↓ Download** — client-side WebP download
   - **Retry** — re-runs with same settings
   - **Back** — returns to Style Picker

A site map's output includes a `dungeongrimoire.com` watermark via a fixed prompt suffix. A rolled town or land painted through the same function (below) asks for none.

**Neither modal dismisses on a backdrop click**, and Escape on the result asks
first. The styled map is a blob URL held in `useMapExport` and nothing reopens
that panel — only a fresh generation sets `showResult` — so closing it is the
end of a paid render, and it was never uploaded anywhere to recover it from. A
stray click beside the panel used to do that silently. The rule is general (see
`AppModal`'s `backdropDismiss` docstring) and pinned by
`src/components/common/overlays/appModalPaidBackdrop.test.ts`, which fails if any modal
that prices, shows or runs a generation ships without the prop.

#### The site map editor's second entry point (site map workbench)

The Map menu's Style entry (`CartographerMapMenu.vue`, in the site editor `SiteMapEditor.vue`) offers **Style with AI** whenever a site has a Drawing, the same `CartographerAiStyleModal`, opened with the save target fixed to the site being edited rather than picked. Two things differ from the standalone flow above, both driven by an optional `site` option on `useMapExport`:

- **Input.** Both entry points fit their render to the campaign's resolved provider before sending: `fitStyleInputCanvas` (`src/cartographer/public/lib/styleFit.ts`), given a `provider: "openai" | "gemini"` the client resolves the way `style-map` will (`useCampaignProviders().imageProvider`, which runs the server's own `chooseImageProvider` from `_shared/providerChoice.ts`: the DM's Quick/Detailed pick, moved to an offered provider when the admin has switched the pick off). Until provider_config loads it is null, the price is null too (the modal's `requireCredits` refuses it), and `onGenerateStyle` will not bake: an input fitted to a guessed provider is one `style-map` would answer with a 400. **"openai"** is flexible: the styler renders on its own model setting, `provider_config.map_style_model` (Admin → Providers → Map styler model; `gpt-image-2.6-sunburst` in production (2.5 before 16 Nov 2026), because flare treated the input as a loose sketch; empty falls back to `image_model`), and every `gpt-image-2.5-*` model accepts any size that's a multiple of 16 per edge, an aspect ratio between 1:3 and 3:1, and a total of 655,360–8,294,400 px, `padToStyleAspect` pads into that window and `chooseStyleImageSize` spends the full 2560×1440 pixel budget at the map's own clamped aspect (sites are increasingly played fullscreen on a TV built into the table, so resolution is worth spending in full). The charge is by area like every image generator: `style-map` prices a render at `styleChargeSize` (`_shared/imageSize.ts`), which is the budget's 2560x1440 for any input within it, so the price the modal shows before generating (`costOf("map_style_generation", { size: STYLE_CHARGE_SIZE })`) is the charge; a larger upload pays for its own area. Until 8 Nov 2026 the charge was flat at one 1024-square's price for 3.5 times the pixels, which sold styling at about cost. **"gemini"** accepts only ten fixed aspect ratios instead (`@edge-shared/geminiAspect.ts`'s `GEMINI_ASPECT_RATIOS`), so its input pads to the _exact_ nearest one (`nearestGeminiAspect`) rather than clamping into a range, then is still sized by the same pixel budget. The client always treats a plain `"openai"` campaign as flexible since it can't see which model the admin actually configured; `style-map` re-validates by the resolved _model_ (only `gpt-image-2.5-*` and `gpt-image-2.6-*` accept a flexible size), so an admin who points plain "openai" at an older model gets a clear 400 before any charge rather than a mismatched request reaching the provider. In Build, `bakeAiStyleInput` (`src/cartographer/lib/aiStyleInput.ts`) composites what the DM actually sees before fitting: the site's Picture underneath, placed by `placePicture` at the position `MapStackImage.vue` already draws it, with a _transparent_ live bake of the Drawing (`bakeMap` with `transparent: true`) on top. The Plan and the runtime-only layers (tokens, fog) never go into this image. Falls back to `bakeMapForAI`'s plain Drawing-only bake (also fitted) when there is no Picture yet, or it has no calibration to place it by. `liveDrawingCalibration()` computes the calibration the Drawing's _current_ bake would carry if published right now, so the Picture is placed correctly mid-edit and its `origin_cell_x/y` survive into the fitted calibration below. `style-map/index.ts` derives the size it requests from the uploaded image's own PNG header (`_shared/imageSize.ts`'s `readPngDimensions`), never a client field, and re-validates before the rate limit and credit reservation: `isValidGeminiAspectRatio` for Gemini, a `gpt-image-2.5-*` / `gpt-image-2.6-*` model check (`_shared/platformModels.ts`'s `isFlexibleOpenAiModel`) followed by `isValidStyleImageSize` for OpenAI. Gemini's actual output resolution stays the admin's `imageSize` quality knob regardless of what was sent.
- **Cost.** `styleCost` reads the same `imageProviderKey` the sizing above resolves, so a campaign whose `image_provider` is Gemini (multiplier 0.5 in production) sees Gemini's price, not OpenAI's.
- **Output.** Saving calls `useSaveStyledSitePicture` (`useSaveStyledSitePicture.ts`) instead of `useUpdateLocationPicture`. The render replaces the Picture ("bubbles down", #884 decision 1) and the tile Drawing is set aside, but what the tiles did keeps playing (maintainer, 8 Nov 2026: "the concept of a wall, for LoS blocking and light etc. should remain, just not the visual nature of them"). So the save first creates a new walls-only `dungeon_maps` row, "<site name> walls" (`src/cartographer/lib/styledPlay.ts`: every wall, sluice and door of the source with `visible: false` under the same keys and with doors keeping their type and open state, plus its placed lights; no floor, objects, dressing or annotations; same cells, pack, `darkness` and campaign as the source), then updates the place, both in one database call, `save_styled_site_picture` (`20261109181107`, #1169, `SECURITY INVOKER`, so the client's own RLS decides both writes): `map_url` = the styled render, `grid_calibration` = a best-guess derived from the padding geometry (below), `source_map_id` = the walls row and `map_published_rev` = its rev, `map_live` = `buildMapLive` of the SOURCE Drawing with `sprites: []` and every door `leaf: null` (`snapshotOverPainting`, so no tile art is redrawn over the painting; water groups, light flicker and pulse, walls, doors, rock and darkness stay), and `map_layer_url`, `map_layer_stand_url`, `map_layer_stand_live_url` and `map_layer_calibration` all `null` (no bake: the painting is the only image). If either write fails, neither happens: two requests used to leave a walls map linked to nothing when the second failed, and saving again made another. Each render carries one request key (`metadata.styled_save_request` on the map it makes; a key, not a unique column, because the demo copy and dev:campaigns copy map rows whole), so a retry of a save that committed but lost its answer reuses its map. `save_styled_site_picture.test.sql` holds all three. The snapshot's image cells are map cells minus the Drawing's `origin_cell_x/y`, which the styled calibration carries, and the play surface places image cell `i` at `origin_x_pct + i * cell` (`cellRectInImageFractions`), so a wall lands on its map cell's rect on the painting (`styledPlay.test.ts`). The tile Drawing's own `dungeon_maps` row survives untouched as an ordinary, standalone map in the Cartographer, so the DM can reopen it, draw corrections over the new Picture and style again. Limit: the walls row holds only walls, doors and placed lights, so lights that come from tile objects or dressing (torches, braziers) and solid rock live in the snapshot only; a later Publish of the walls row rebuilds the snapshot from it alone.

**`grid_calibration` is derived, not skipped, and fitting to a known shape per provider is what makes that safe.** Whichever pad function applies (`padToStyleAspect` for OpenAI, or `padToAspect` given `nearestGeminiAspect`'s exact ratio for Gemini), the render is padded, never cropped, at the _same_ pixel scale — no rescale, only a border on whichever axis is short — then `chooseStyleImageSize` decides the actual send resolution for either. The pad step's geometry carries `cellsPerImageWidth` (grows by exactly the ratio the padding step grew the canvas by — a later resize to the send resolution can't change this, since it's a ratio a uniform-per-axis resize leaves unchanged) and `originXPct`/`originYPct` (where the un-padded content used to start). Since `style-map` derives the size it requests from this same sent image's own header — and for Gemini, that header's aspect is already exactly one of the ten ratios the model can render, so its own re-bucketing (`sizeToAspect`) picks the identical bucket back — the request always matches what was sent, so the geometry computed _before_ sending is exactly as valid against whatever comes back, with nothing to measure to calibrate from. `styledPictureCalibration()` (`aiStyleInput.ts`) builds the calibration from that geometry plus `liveDrawingCalibration`'s `origin_cell_x/y` (padding shifts _where_ image cell (0,0) sits, never _which map cell_ it is), and a `grid_opacity` of `DEFAULT_GRID_OPACITY`. This is a first guess, not a guarantee: the model can still shrink or grow the grid a little in its own render — `useMapExport.ts`'s `warnIfStyleResultSizeDrifted` decodes the actual returned image and logs a console warning if its dimensions differ from the request by more than a couple of pixels, purely as a debugging signal. The fix either way is "Calibrate stays the safety net" below.

**Line up the grid stays the safety net, and opens from the guess (#1125).** The Picture layer's **Line up the grid** (`MapPictureControls.vue`, then `MapGridLineUp.vue`) is offered whenever the site has a Picture, whatever wrote its calibration, so a flattened Picture is corrected exactly like a DM-measured scan. `useWorkbenchPicture`'s `startLineUp` seeds the draft grid from the calibration already on the location rather than a default, so the DM's first drag starts from the AI's guess and corrects it; nothing is written until **Done** (`usePlacePicture.setCalibration`).

**Lining the grid up again moves the grid over the image, never the Plan under it.** `location_map_regions.cells` (`useLocationMapRegions.ts`'s `useUpdateLocationMapRegion`, and its create sibling) is a jsonb array of abstract `CellKey` integers with no `grid_calibration` reference anywhere in that file — a region's cells never change when a calibration does. What changes is `mapStack.ts`'s `frameCalibration` (`primary.calibration`, and `primary` is the Picture once the Drawing is unlinked), which is what `cellRectInImageFractions` (`gridCalibration.ts`) reads to decide _where on the image_ a given, unchanged cell key draws — so lining up genuinely repositions the grid over the picture, and every trace/door/placement keyed by cell number stays exactly where it was. `usePlacePicture.setCalibration` touches only the `locations.grid_calibration` column — no region, door or `dungeon_maps` row is written by a calibration save, so a correction drawing in progress is untouched by it too.

**The next "Start drawing" lines up with the calibrated Picture, verified by reading the code rather than assumed.** The site is now linked to the walls-only drawing the styled save made, so "Start drawing" reopens that one (`useOpenSiteDrawing.ts` only creates a new empty row when none is linked); it holds the walls and lights and nothing else, and the tile Drawing set aside is reopened from the Cartographer's list. `MapWorkbench.vue`'s reference-ghost layer (`buildReferenceImage`, its own "Reference layer" section) draws the site's Picture beneath the canvas keyed _only_ on `site.grid_calibration` and the Picture's own natural size, never on `source_map_id`, `map_layer_url/calibration`, or anything about a specific prior Drawing. So the calibration this save just wrote already lines up any Drawing linked to the site afterward, fresh or not, as an aligned reference underneath, and corrections drawn there land in the same absolute cell space the styled render occupied. The loop (style, draw corrections aligned to the ghost, style again, line the grid up again if it drifted) is usable immediately; **Line up the grid** is a correction available at any point in it, not a required step before it starts.

**A styled Picture can still end up invisible under its own Drawing, in the ordinary (not-yet-flattened) stack — reported rather than changed.** `buildMapStack()` always picks `primary = drawing ?? picture` (`mapStack.ts`), and `MapStackImage.vue`'s `showsUnderlyingPicture` only lets the Picture show through where the _primary_ Drawing is transparent. The Drawing's transparent bake (`{ transparent: true }`) only skips the initial opaque ground fill in `renderToCanvas` — every painted floor, wall, solid-block, object and annotation tile still draws its own opaque pixels regardless of that flag. So on a site whose Drawing already covers most of its extent, a styled Picture saved _without_ going through the flatten above (there is no such path left in this codebase, but the display mechanics are the same fact this section is recording) would only show in the bake's padding margin and any unpainted interior cells — everywhere there is real floor/wall/object art, the Drawing keeps covering it. This is exactly why the flatten unlinks the Drawing rather than leaving both layers in place: without it, "Style with AI" would appear to do nothing.

**Confirmation before generating, not after.** `CartographerAiStyleModal`'s Generate button asks a plain-language question first, only when `fixedTargetLabel` is set: _"The styled map replaces this site's picture. Your tile drawing is set aside, it stays in the Cartographer, so you can draw fixes on top and style again. Walls, doors and lights keep working at the table, unseen under the painting. Check that the grid still lines up; the AI can drift a little, and Line up the grid fixes it."_ This runs before credits are spent, not as a surprise on the later Save click.

#### Prompt composition

```ts
// Edge function builds: name + description + presetPrompt + userSuffix + watermark
[mapName, mapDescription, presetPrompt, suffix, watermark]
  .filter(Boolean)
  .join(", ");
```

`DungeonMap` has no `theme` field — `name` + `description` are used instead.

#### Files (as built)

- `src/cartographer/lib/stylePresets.ts` — `StylePreset` interface + `CARTOGRAPHER_STYLE_PRESETS` array
- `src/cartographer/public/lib/styleFit.ts`: `fitStyleInputCanvas()` takes a `provider: "openai" | "gemini"` (default `"openai"`) that picks which pad function applies, and optionally the pad colour and pixel budget; `padToAspect()` (general), `padToStyleAspect()` (clamped to OpenAI's 1:3..3:1) and `chooseStyleImageSize()` (the 2560×1440 budget, rounded down to multiples of 16) are the independently-tested pure pieces. It is public because Mapwright's paint finish fits its sheet with it; `bake.ts`'s `bakeMapForAI()` and `aiStyleInput.ts` use it too
- `src/cartographer/lib/aiStyleInput.ts`: `liveDrawingCalibration()` (the Drawing's would-be publish calibration, pure), `bakeAiStyleInput()` (the site editor's Picture+Drawing composite, fitted, or the plain fallback), `styledPictureCalibration()` (pure: fitting geometry + `liveDrawingCalibration`'s cell coordinates → a `GridCalibration`)
- `supabase/functions/_shared/imageSize.ts` — `readPngDimensions()` (reads width/height straight out of a PNG's IHDR chunk) and `isValidStyleImageSize()` (flexible OpenAI's multiple-of-16/aspect/edge/total-pixel rules), both pure and tested
- `supabase/functions/_shared/geminiAspect.ts` — `GEMINI_ASPECT_RATIOS`, `nearestGeminiAspect()` and `isValidGeminiAspectRatio()`, genuinely shared (not duplicated) between the edge function and the client via the `@edge-shared` alias — the same pattern `provenance/mark.ts` already uses across that boundary — so both sides agree on Gemini's buckets by construction rather than by a mirror test
- `supabase/functions/_shared/platformModels.ts` — `isFlexibleOpenAiModel()` (a `gpt-image-2.5-*` / `gpt-image-2.6-*` prefix check), server-only: the client always sends a flexible-fitted image for "openai" regardless, since it can't see which model the admin has actually configured
- `supabase/functions/_shared/imageGen.ts` — `sizeToAspect()` (exported for its own tests) now delegates to `geminiAspect.ts`'s nearest-match instead of three crude thresholds; `ImageProviderKey`/`resolveImageProvider()` are `"openai" | "gemini"` only — the `"openai-mini"` provider (`gpt-image-1-mini`) was removed end to end (no production campaign ever used it, never billed) rather than extended for the fixed-size case
- `src/cartographer/composables/useMapExport.ts` — `imageProviderKey`, resolved from the campaign's `image_provider`, drives the bake calls' `provider` argument, and `styleCost`'s multiplier lookup — both previously hardcoded to OpenAI
- `src/ai/useImageGeneration.ts` — the unused `map_style` `ImagePurpose` removed (no caller ever requested it; the actual map styler runs through `useMapExport.ts`/`style-map` entirely, never this generic pipeline); the same cleanup has also since landed in `generate-chronicle-image/index.ts` and `_shared/imageJob.ts`
- `supabase/functions/_shared/mapStylePrompt.ts`: the prompt. A request with `subject: "town" | "land"` (a rolled map, #1456) takes a different one: the ground stays where it is drawn, no lettering or watermark, hand painted and never schematic, and one of `MAP_PAINT_LOOKS` (Painted, Watercolour, Old chart)
- `supabase/functions/style-map/index.ts` — edge function: auth, key resolution, credit check, derives + validates the request size from the uploaded image against the resolved provider/model's own rules (before the rate limit and credit reservation, so a rejected upload never holds a reservation), OpenAI/Gemini image call, usage recording with the real size
- `src/cartographer/views/CartographerEditorView.vue` — Style Picker modal, Result modal, `onGenerateStyle`, `onRetryStyle`, `onDownloadStyled`, `onSaveStyledToAtlas` (standalone flow — the save target picker is unchanged, but its input is now fitted to the model's window and its save now writes a derived calibration too)
- `src/cartographer/components/CartographerMapMenu.vue` — the Map menu's **Style it with AI…** entry
- `src/cartographer/components/SiteMapEditor.vue` — the second `useMapExport` instance, wired with `site`, and its own `CartographerAiStyleModal`
- `src/cartographer/components/CartographerAiStyleModal.vue` — `fixedTargetLabel` prop: replaces the combobox, changes the Save button's label/guard, and gates Generate behind the plain-language confirm above
- `src/cartographer/composables/useSaveStyledSitePicture.ts` — `useSaveStyledSitePicture()` (the flatten mutation: one `save_styled_site_picture` call with a key per render, taking a `calibration`); `src/composables/locations/useLocations.ts` — `useUpdateLocationPicture()` (now takes an optional `calibration`, omitted by every caller except this flow)
- `src/manual/cartographer-overview.md` — DM guide: tools, layers, view/edit mode
- `src/manual/cartographer-export.md`, `src/manual/worldbuilding-sites.md`, DM-facing coverage of the site editor's entry point, the Drawing being set aside, the draw-fixes-and-style-again loop, and the check-and-Calibrate step

#### Implementation notes

- Logic lives in `src/cartographer/composables/useMapExport.ts` (extracted from the view 29 Aug 2026, pre-dating #868). #868 narrowed its scope rather than removing it: the composable's header now notes it "no longer bakes a plain WebP for a location's `map_url`" for the main drawing — that path moved to `useMapPublish.ts` — and only the AI-styled result still saves the old direct way, per the M8 bullet above. The composable's own header now also carries the fixed-target/composite-input/sizing write-up in full, since that's where a reader modifying this flow will already be standing.
- Input: PNG from `bakeMapForAI()` (fitted to the resolved provider/model's shape) on the standalone page; `bakeAiStyleInput()`'s Picture+Drawing composite (same fitting) in the site map editor. Both return `{ blob, geometry, size }`, `size` is what was actually requested, used only to log a drift warning against the returned image, never to recompute the calibration.
- Output: image blob from the resolved provider — object URL for preview, uploadable to `locationImages` bucket. A `grid_calibration` derived from the geometry above travels with it into whichever save mutation runs.
- Credit type: `map_style_generation` — defaults to 1 credit if no admin entry exists, and stays flat regardless of the render's actual pixel size.
- No new DB columns needed, the site editor's flatten, and the standalone save's calibration write, both use columns that already exist.
- Gemini's `sizeToAspect` (`supabase/functions/_shared/imageGen.ts`) picks the nearest of the ten aspect ratios Gemini's image models actually support (`1:1, 3:2, 2:3, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9`, verified against Google's Gemini API docs), by log-space distance — a map's own aspect can land anywhere in that range, not just at a fixed square.

### M9 — Structure & Publish to Atlas (#868) ✅ shipped

> **Source:** GitHub issue #868, spec `atlas/Sites & Cartographer.html` on Claude Design. Three waves, one epic, on main as `f570b4a3` (schema + derivation + Structure tools), `d367a9c7` (Publish to Atlas + the Atlas place pane) and `546b10f4` (the site runner + battle map at cell scale — see `world-building.md` and `combat-encounters.md` for those halves).

Replaces M5's Save to Atlas outright — see the "Atlas Integration" section above for the full write-order and matching-rule description, and "Structure tool group" above for the Space tool and the derivation module. **The Space/Zone pair described below was narrowed to Space alone by epic #884 (wave 4, 14–15 Sep 2026)** — zoning moved to the Atlas Plan, authored directly as a `region_role: "zone"` region rather than derived from the Drawing. Summary (as originally shipped):

- The Cartographer derived _structure_ (spaces, ways out, stairs, zones, links) from the drawing, live, via `deriveStructure()` — never stored separately, always recomputed off `layers`/`metadata`. Zones were dropped from that return by #884; the function now returns `spaces`, `ways`, `stairs`, `links`.
- Two new tools (`space` hotkey `p`, `zone` hotkey `z`) and `link` moved into the same "structure" tool group. The Zone tool no longer exists — see above.
- Publish to Atlas replaces the location-picker-and-overwrite flow with a review modal that bakes the picture and reconciles rooms, bound regions, ways out and placements against it — matched by cell signature / edge key / cell, never blindly overwritten, and never deleting what it can't match (orphaned instead).
- `dungeon_maps.rev` (bumped by trigger on any `layers`/`metadata` change) and `locations.map_published_rev` (which rev a site last received) replace a bare `updated_at` timestamp as "is this place stale" — surfaced as "N regions changed since last publish" in the editor's status bar and "N behind" in the Structure panel's Published-to list.
- `?publishTo=<siteId>` opens the publish modal preselected — used by the Atlas place pane's Re-publish/Preview buttons and by drawing a new level from `SiteLevelReusePanel`.

Done = a DM can redraw a dungeon, publish again, and trust that hand-named rooms, hand-set door locks and secrets, and everything they've prepped survive the re-publish untouched.

#### As-built files (#868, Cartographer-side)

| Path                                                                                                                                                                             | Purpose                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| [src/cartographer/public/lib/structure.ts](../../src/cartographer/public/lib/structure.ts)                                                                                                             | `deriveSpaces`/`deriveWays`/`deriveStairs`/`deriveLinks`/`deriveStructure`, `structureDelta` (`deriveZones` shipped here and was removed by #884) |
| [src/cartographer/public/lib/structure.types.ts](../../src/cartographer/public/lib/structure.types.ts)                                                                                                 | `DerivedSpace`/`DerivedWay`/`DerivedStair`/`DerivedLink`/`DerivedStructure` contract (`DerivedZone` shipped here and was removed by #884)         |
| [src/lib/map/cellSignature.ts](../../src/lib/map/cellSignature.ts)                                                                                                     | `canonicalCells`, `cellSignature` (64-bit FNV-1a)                                                                                                 |
| [src/cartographer/lib/publish.ts](../../src/cartographer/lib/publish.ts)                                                                                                               | `planPublish` — the reconciliation planner (matching, held/orphan/reanchor rules)                                                                 |
| [src/cartographer/lib/publish.test.ts](../../src/cartographer/lib/publish.test.ts)                                                                                                     | 611-line TDD suite for the planner                                                                                                                |
| [src/cartographer/composables/useMapPublish.ts](../../src/cartographer/composables/useMapPublish.ts)                                                                             | Reactive publish state + `publish()` write path                                                                                                   |
| [src/cartographer/composables/usePublishedSites.ts](../../src/cartographer/composables/usePublishedSites.ts)                                                                     | Which Atlas locations a map backs (`source_map_id` reverse lookup)                                                                                |
| [src/cartographer/composables/useCartographerStructure.ts](../../src/cartographer/composables/useCartographerStructure.ts)                                                       | Live structure, Structure-panel read models                                                                                                       |
| [src/composables/locations/useSitePlacements.ts](../../src/composables/locations/useSitePlacements.ts)                                                                           | Every trap/feature placement across a site's spaces, one query                                                                                    |
| [src/cartographer/components/CartographerBar.vue](../../src/cartographer/components/CartographerBar.vue)                                                                         | The 3rem bar: tile set, light, Spaces, settings, undo/redo, save state, host slots                                                                |
| [src/cartographer/components/CartographerToolRail.vue](../../src/cartographer/components/CartographerToolRail.vue)                                                               | The icon rail, Drawing and Plan                                                                                                                   |
| [src/cartographer/components/CartographerToolOptions.vue](../../src/cartographer/components/CartographerToolOptions.vue)                                                         | The active tool's options slip (the inspector's per-tool sections)                                                                                |
| [src/cartographer/components/CartographerPlanOptions.vue](../../src/cartographer/components/CartographerPlanOptions.vue)                                                         | The Plan layer's options slip                                                                                                                     |
| [src/cartographer/components/CartographerOptionsSlip.vue](../../src/cartographer/components/CartographerOptionsSlip.vue)                                                         | The slip frame both options components share                                                                                                      |
| [src/cartographer/components/CartographerDrawer.vue](../../src/cartographer/components/CartographerDrawer.vue)                                                                   | The right drawer (a `MobileSheet` below `lg`)                                                                                                     |
| [src/cartographer/components/CartographerPopover.vue](../../src/cartographer/components/CartographerPopover.vue)                                                                 | The body-level popover the bar's menus use                                                                                                        |
| [src/cartographer/components/CartographerPublishModal.vue](../../src/cartographer/components/CartographerPublishModal.vue)                                                       | The Publish to Atlas review modal shell                                                                                                           |
| [src/cartographer/components/PublishPlanPreview.vue](../../src/cartographer/components/PublishPlanPreview.vue)                                                                   | The plan rendered as a picture                                                                                                                    |
| [src/cartographer/components/PublishPlanRows.vue](../../src/cartographer/components/PublishPlanRows.vue)                                                                         | The plan rendered as rows, grouped by change kind                                                                                                 |
| [supabase/migrations/20260908215640_a_region_has_a_role.sql](../../supabase/migrations/20260908215640_a_region_has_a_role.sql)                                                   | `location_map_regions.region_role`, `zone_kind`, `zone_payload`, `derived_from`, `cell_signature`, pen `vertices`                                 |
| [supabase/migrations/20260908215641_a_way_out_has_a_kind_and_may_join_two_spaces.sql](../../supabase/migrations/20260908215641_a_way_out_has_a_kind_and_may_join_two_spaces.sql) | `location_doors.door_kind`, `source_edge_key` (now `edge_key`, #884), `dungeon_feature_id`                                                        |
| [supabase/migrations/20260908215643_the_publish_remembers_what_it_wrote.sql](../../supabase/migrations/20260908215643_the_publish_remembers_what_it_wrote.sql)                   | `dungeon_maps.rev` + trigger, `locations.map_published_rev`, `location_placements.source_cell_key`                                                |

**Deleted:** `CartographerSaveAtlasModal.vue` (the old location-picker modal) — no legacy path kept.

### M10: Dressing (#1062) ✅ shipped

A shared library of top-down props a DM places on any map, whatever pack it uses. Decisions in "Dressing: a prop library beside the packs" above; the tool under "Place tool".

#### As-built files

| Path                                                                                                                                     | Purpose                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [supabase/migrations/20261014102253_dressing_library.sql](../../supabase/migrations/20261014102253_dressing_library.sql)                 | `library_dressing`, the `grimoire-dressing` source, `get_library_dressing_sources()`, `dressing_images_srd_*` storage policies, the `layers` column default |
| [supabase/migrations/20261014102255_dressing_library_content.sql](../../supabase/migrations/20261014102255_dressing_library_content.sql) | The first catalog: 62 props, no art yet                                                                                                                     |
| [supabase/tests/dressing_library.test.sql](../../supabase/tests/dressing_library.test.sql)                                               | Read for all, admin writes, footprint and group checks, the book listing, the layer default                                                                 |
| [src/cartographer/lib/dressing.types.ts](../../src/cartographer/lib/dressing.types.ts)                                                                         | `LibraryDressing`, `DRESSING_GROUPS`                                                                                                                        |
| [src/cartographer/lib/dressing.ts](../../src/cartographer/lib/dressing.ts)                                                                       | Footprints, rotated bounds, hit testing by `z`, drawing and the placeholder (no vue)                                                                        |
| [src/cartographer/lib/dressingImages.ts](../../src/cartographer/lib/dressingImages.ts)                                                           | The pack-independent image loader, cached by url, and the catalog builder                                                                                   |
| [src/cartographer/lib/paintOps.ts](../../src/cartographer/lib/paintOps.ts)                                                                       | `placeDressing` / `moveDressing` / `rotateDressing` / `removeDressing`                                                                                      |
| [src/cartographer/composables/useLibraryDressing.ts](../../src/cartographer/composables/useLibraryDressing.ts)                           | The offered props (enabled books), every prop (resolution), and the live catalog                                                                            |
| [src/cartographer/composables/useDressingTool.ts](../../src/cartographer/composables/useDressingTool.ts)                                 | Place, select, drag, turn, delete, erase, ghost                                                                                                             |
| [src/cartographer/components/CartographerPlaceCatalog.vue](../../src/cartographer/components/CartographerPlaceCatalog.vue)               | The Place drawer's content (with `CartographerPlaceTile`, `PackTileThumb`, `PlaceItemThumb`)                                                                |
| [src/cartographer/components/RotationControl.vue](../../src/cartographer/components/RotationControl.vue)                                 | The rotate row, shared by the Place slip                                                                                                                    |

The art is made outside the app and published with `scripts/generate-library-art.ts`, kind `dressing`: transparent WebP at 256 px per cell (a 2x1 table is 512x256), seen from directly above, no cast shadow past the footprint, neutral enough to sit on any pack. Publish refuses a picture whose size does not match its row's footprint, and makes no focal guess (a prop is never cropped). The bucket joined every registry: `buckets.ts`, `STORAGE_WRITE_POLICY`, `dev-buckets.data.ts`, `IMAGE_COLUMNS`, `LIBRARY_TABLES`, `move-library-art-to-srd.ts` and the R2 checklist in `infra/README.md`.

### Future (post-M7)

- Player view of maps (`/play/maps/:id`) — gated by `is_shared`.
- Fog-of-war mask layer.
- Live token positions on maps (the in-app VTT).
- Multi-DM collaborative editing.

---

## Starter Pack: Stone Dungeon (M1 asset list)

This is the asset list as first handed to AI generation for the starter pack (door rows brought to schema 4). All files are **128×128 WebP**, seamless tileable, generated with prompts including "top-down view, perpendicular grid alignment, seamless edges, no shadows beyond cell bounds". Place under `public/cartographer/stone-dungeon/v1/`.

| Path                              | Count  | Notes                                                          |
| --------------------------------- | ------ | -------------------------------------------------------------- |
| `floor/0.webp` … `floor/9.webp`   | 10     | Random variants; subtle wear; mostly stone blocks.             |
| `wallSegmentH/0.webp` … `3.webp`  | 4      | Wall on a horizontal cell edge (see design notes below).       |
| `wallSegmentV/0.webp` … `3.webp`  | 4      | Wall on a vertical cell edge (see design notes below).         |
| `doorwayH/0.webp`                 | 1      | The opening and its frame, in the horizontal wall band.        |
| `doorwayV/0.webp`                 | 1      | The same for a vertical wall (rotation of `doorwayH`).         |
| `doorLeaf/0.webp`                 | 1      | The door alone; the renderer swings it on its hinge.           |
| `solidBlock/0.webp` … `5.webp`    | 6      | Full-cell thick walls — dressed stone block, sand-filled mass. |
| `rubble/0.webp` … `rubble/3.webp` | 4      | Decorative debris; partial-cell coverage with alpha.           |
| **Total**                         | **31** | Optional categories deferred to v2 (see below).                |

**Wall segment design notes:**

- `wallSegmentH` is painted in a **centered ~18% horizontal band** (approximately y=53…75), designed to terminate cleanly at the left and right edges so two H segments along the same row abut seamlessly.
- `wallSegmentV` is painted in a **centered ~18% vertical band** (approximately x=53…75), terminating cleanly at top and bottom edges.
- Both must render correctly when overlaid on any floor tile — the rest of the 128×128 area is transparent.
- Optional categories deferred to v2: `wallJoint` (corner art), `stairsUp`, `stairsDown`, `debris`.

Plus `manifest.json` describing the pack (the `TilePackManifest` serialised).

### Generation prompt template (per category)

Historical prompt example (the #772 compiler now produces the authoritative per-slot prompt):

> _"Top-down view of a stone dungeon floor tile, seamless tileable on all four edges, perpendicular grid alignment, no light source bias, subtle wear and cracks, dark grey weathered flagstones, no characters, no text, no shadows extending past the tile bounds. Preserve clear shapes when reduced to 128×128. Variant 3 — vary crack patterns from previous variants."_

The shared style guide:

- View: **top-down (orthographic)**, not isometric.
- Lighting: even, no directional bias.
- Edges: **seamless** for floor; **clean perpendicular cuts** for walls.
- Style: matches Dungeon Grimoire's **2024 OneDnD aesthetic** (clean, modern — not crusty parchment).
- Generation candidate: 1024×1024 WebP from `gpt-image-2.6-sunburst` low.
- Runtime format: deterministic 128×128 WebP normalization; transparent-footprint categories receive mechanical alpha masks.

---

## Open Questions (for future agents / sessions)

1. **Light layer** — should v2 include a "light" sub-layer (torches, glow effects) that bakes into the export? Probably yes for atmospheric maps.
2. **Multi-floor dungeons** — one map per floor, or layers within a single map? Lean: one map per floor, linked via `parent_map_id`.
3. **Hex grid support** — square grid only for M1–M7. Hex is a separate axis; defer.
4. **AI-assisted layout** — "generate a 4-room dungeon" prompt that produces a starting cell state. Possibly M7+.
5. **Token placement for VTT** — `npc_spawn_ids` / `monster_spawn_ids` are storage-level only in M4; the actual token render on the map is a future-VTT concern.

---

## Quick Reference

- **Source maps** live in `dungeon_maps` (user-scoped, private). Edited in Cartographer.
- **Baked maps** live as WebP images in Storage, referenced by `locations.map_url`. Published from Cartographer via **Publish to Atlas** (#868), which reconciles the site's rooms/doors/placements against the drawing's derived structure in the same action, never just overwrites the picture.
- **Tile packs** are versioned, schema-validated, WebP-only. Starter pack bundled; others from Storage.
- **Cells** carry per-cell pack references so a single map can mix themes cleanly (per-brush theme switching).
- **Walls** are **edge-based** by default (stored in `layers.walls`: lattice edges as `"x,y:N"` / `"x,y:W"` with NW ownership, angled walls by uuid). The `solidBlock` layer carries **cell-based** thick walls for masonry mass.
- **Doors** are edge state: they replace a wall segment on an edge, drawn as a doorway tile plus a leaf swung on its hinge (closed 0°, open `openDegrees`). Grates and sluices are edge state too.
- **Terrain** (`layers.terrain`) is drawn instead of the floor in its cell; nothing draws a curb; shadows are drawn at render time by `drawMap.ts`, which the editor and the bake share.
- **No bitmask auto-tiler in M1** — wall segments are straight and abut at intersections; optional `wallJoint` corner art layers in M2 if packs provide it.
- **Movement / sight blocking** is derived per-segment from `layers.walls` / `solidBlock`, never stored.
- **Infinite canvas** with crop-on-export and 3-cell black padding.
- **Entity links** per cell preserve data for a future in-app VTT.
- **Two entry points**: Dungeon Craft tab and Publishing Tools nav group (same view).

---

## As-built (M1 + M2)

This appendix tracks where the implementation actually lives so future agents don't have to grep.

### Files created in M1

| Path                                                                                                                                       | Purpose                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| [supabase/migrations/20260511000005_dungeon_maps_cartographer.sql](../../supabase/migrations/20260511000005_dungeon_maps_cartographer.sql) | `dungeon_maps` table + `locations.source_map_id` FK                                            |
| [src/types/dungeonMap.types.ts](../../src/types/dungeonMap.types.ts)                                                                       | `DungeonMap`, `FloorCell`, `SolidCell`, `EdgeSeg`, `CellKey` helpers                           |
| [src/cartographer/public/lib/packSchema.ts](../../src/cartographer/public/lib/packSchema.ts)                                                                     | `TILE_PACK_SCHEMA`, `PackCategory`, `TilePackManifest`, `REQUIRED_CATEGORIES`                  |
| [src/cartographer/public/lib/validatePack.ts](../../src/cartographer/public/lib/validatePack.ts)                                                                 | `validatePack()` → `{ valid, missing, extras, warnings }`                                      |
| [src/cartographer/lib/placeholderTile.ts](../../src/cartographer/lib/placeholderTile.ts)                                                           | Procedural placeholder tiles (used when WebP asset missing or load fails)                      |
| [src/cartographer/lib/packLoader.ts](../../src/cartographer/lib/packLoader.ts)                                                                     | `loadPack(manifestUrl)` → `TilePackRuntime` with `getTile(category, variant, side?)`           |
| [public/cartographer/stone-dungeon/v1/manifest.json](../../public/cartographer/stone-dungeon/v1/manifest.json)                             | Starter pack manifest (declares full M1+M2 slot list)                                          |
| [public/cartographer/stone-dungeon/v1/README.md](../../public/cartographer/stone-dungeon/v1/README.md)                                     | Asset list + generation guidelines for the AI pipeline                                         |
| [src/cartographer/public/composables/useDungeonMaps.ts](../../src/cartographer/public/composables/useDungeonMaps.ts)                                     | `useDungeonMaps`, `useDungeonMap`, `useCreate/Update/DeleteDungeonMap`                         |
| [src/cartographer/views/CartographerListView.vue](../../src/cartographer/views/CartographerListView.vue)                                   | `/cartographer` list view with filter state                                                    |
| [src/cartographer/views/CartographerEditorView.vue](../../src/cartographer/views/CartographerEditorView.vue)                               | `/cartographer/new` + `/cartographer/:id` editor (bar + rail + canvas + options slip + drawer) |

### Files modified in M1

- [src/lib/icons.ts](../../src/lib/icons.ts) — added `IconBrush`, `IconEraser`, `IconHand`, `IconWall`, `IconDoor`, `IconCube`.
- [src/router/routes.ts](../../src/router/routes.ts) — added three Cartographer routes.
- [src/cartographer/stores/ui.ts](../../src/cartographer/stores/ui.ts) — added `cartographerSearch`, `cartographerFilterPack`, `cartographerHasActiveFilters`, `resetCartographerFilters`.
- [src/views/dungeon-features/DungeonCraftView.vue](../../src/views/dungeon-features/DungeonCraftView.vue) — added the **Cartographer** tab (6th) with embedded map list.

### Placeholder-asset behaviour

The bundled Stone Dungeon pack ships a complete manifest but **no actual WebP files yet** — they're queued for the AI generation pipeline. The pack loader handles this gracefully:

1. `validatePack(manifest)` reports the manifest as valid (URLs are declared correctly).
2. `loadPack()` attempts to fetch each declared asset.
3. Any asset that 404s falls back to a **procedural placeholder tile** generated in [src/cartographer/lib/placeholderTile.ts](../../src/cartographer/lib/placeholderTile.ts).
4. Each placeholder's colour is derived from `hash(pack_id, category, side?, variant)` so variants stay stable across reloads.

When real WebP assets land at `public/cartographer/stone-dungeon/v1/floor/0.webp` etc., they replace the placeholders automatically — **no code change required**.

The editor displays an "N slot(s) missing. Using placeholders." warning in the tile set menu when the validator finds slots without art.

### Migration apply

The migration file is in place but **not yet applied to the remote Supabase project**. Run `supabase db push` from the project root when ready.

### M1 acceptance status

- [x] DB migration written (`dungeon_maps` + `locations.source_map_id`).
- [x] Tile pack schema + validator + loader in `src/cartographer/`.
- [x] Starter Stone pack manifest in `public/cartographer/stone-dungeon/v1/`.
- [x] List + editor views with floor brush, pan, zoom, per-cell hash variant.
- [x] Save/load via TanStack Query composable.
- [x] DC hub tab integration (6th tab).
- [x] Filter state in `useCartographerUiStore`.
- [x] Stale `pack_id` placeholder rendering.
- [ ] **Pending user action**: run `supabase db push` to apply migration.
- [ ] **Pending external work**: real WebP assets in the AI-gen pipeline.

### M2 acceptance status

- [x] Wall brush (W) — edge-hover targeting, drag runs, direction-lock, NW ownership.
- [x] Shift+click wall brush — runs a straight wall from the last wall point (#1096; it first wrapped all 4 edges of the clicked cell).
- [x] Door tool (D) — click edge: place doorClosed; click doorClosed → doorOpen; click doorOpen → doorClosed; RMB → revert to wall.
- [x] Rock tool (S, then called Solid block): paints `solidBlock` layer; flat-render in M2 (bitmask deferred to M3+).
- [x] Rectangle tool (R) — drag fills rect with floor and, with the Walls toggle on (the default), wraps the perimeter walls; Shift+drag makes a square.
- [x] Line tool (L) — Bresenham floor line between two cells.
- [x] Fill bucket (F) — floods from cursor through non-solidBlock cells planting floor (2 000-cell cap).
- [x] Wrap (X, then called Wrap walls): floods the connected floor region and places walls on every boundary edge facing void.
- [x] Undo/redo — CommandStack (100-step cap); Ctrl+Z / Ctrl+Shift+Z; undo/redo buttons in status bar. Each stroke or one-shot action is one undo unit.
- [x] Corner joints — programmatic filled-square fallback at H+V intersections; routes to `wallJoint` pack art when available (classifyJoint: L_NE/SE/SW/NW, T_N/E/S/W, CROSS).
- [x] SolidBlock rendering — full-cell tile above floor, below edge walls.
- [x] Door rendering: type-aware on `layers.walls` segments: a `doorwayH/V` tile plus a `doorLeaf` (closed, or swung open on its hinge).
- [x] Zoom 5%–400%; center map (C); undo/redo indicators in status bar.

### New files added in M2

| Path                                                                                 | Purpose                                                                            |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| [src/lib/map/edges.ts](../../src/lib/map/edges.ts)                         | `canonicaliseEdge` — NW ownership rule                                             |
| [src/lib/map/edges.test.ts](../../src/lib/map/edges.test.ts)               | TDD: NW ownership + edge helpers                                                   |
| [src/lib/map/edgeHover.ts](../../src/lib/map/edgeHover.ts)                 | `detectHoveredEdge` — pointer → edge snap                                          |
| [src/lib/map/edgeHover.test.ts](../../src/lib/map/edgeHover.test.ts)       | TDD: edge-hover threshold maths                                                    |
| [src/cartographer/lib/commandStack.ts](../../src/cartographer/lib/commandStack.ts)           | `CommandStack` + `CompoundCommand`                                                 |
| [src/cartographer/lib/commandStack.test.ts](../../src/cartographer/lib/commandStack.test.ts) | TDD: undo/redo stack                                                               |
| [src/cartographer/lib/floodFill.ts](../../src/cartographer/lib/floodFill.ts)                 | `floodFill` + `boundaryEdges`                                                      |
| [src/cartographer/lib/floodFill.test.ts](../../src/cartographer/lib/floodFill.test.ts)       | TDD: flood-fill + boundary-edge                                                    |
| [vitest.config.ts](../../vitest.config.ts)                                           | Vitest config: happy-dom for component/view/composable tests, plain Node elsewhere |

### Wood Interior pack (post-M2)

A second bundled pack, `wood-interior`, ships alongside `stone-dungeon`. Real WebP assets present for floor (variants 0–9), wallSegmentH/V (0–3), wallJoint (generic `0.webp` — no directional variants), solidBlock (0–4), rubble (0–3). Door assets not yet available; manifest entries exist for fallback-to-procedural. Pack path: `public/cartographer/wood-interior/v1/`.

**Multi-pack bug fixes landed alongside this pack:**

- `paintCell` guard now checks `pack_id` _and_ `variant` — previously skipped overpainting when variant number matched even across packs.
- `paintWallAtCellEdge` guard now allows overpainting if the existing wall belongs to a _different_ pack (allows restyling a dungeon).
- Corner joint `thickness` corrected to `tilePx * (35/128)` to match extracted art strip width (was `0.18 × tilePx`).
- Corner joint pack detection now checks all four adjacent walls instead of just the SE pair, so corners don't flicker to `currentPackId` when the active pack changes.
- `wallJoint` generic tile lookup: renderer tries directional side-keyed tile first, then generic variant-0 (no side field), then procedural square. Packs only need `"wallJoint": [{ "variant": 0 }]` for uniform corners.

### M4 acceptance status

- [x] 6 optional object categories added to pack schema: `objectChest`, `objectBarrel`, `objectTable`, `objectStatue`, `objectPillar`, `objectBrazier`.
- [x] Procedural placeholder tiles for each object type (distinct recognisable shapes, transparent background).
- [x] Object stamp tool (O), now the objects half of Place (#1073): click to place, RMB to erase; drag paints; eraser removes object layer first.
- [x] Per-object rotation: Q/E keyboard shortcuts + rotation buttons in the options slip (0°/90°/180°/270°). Stored as `PackRef.rotation`.
- [x] Label tool (T, then called Annotate): click a cell to select it; the options slip shows the text input; label rendered on canvas centered in cell with drop-shadow.
- [x] Link tool (K, then called Link entity): click a cell to select it; the options slip shows Note + Encounter pickers (EntityCombobox); blue dot rendered on linked cells.
- [x] `metadata` ref persists entity links separately from `layers`; included in undo/redo snapshot and save payload.
- [x] Eraser priority: object → annotation (inline erase on keydown) → solidBlock → floor/edge.

### New files added in M4

| Path                                             | Purpose |
| ------------------------------------------------ | ------- |
| _(no new files — all changes in existing files)_ |         |

### Modified in M4

- [src/cartographer/public/lib/packSchema.ts](../../src/cartographer/public/lib/packSchema.ts) — 6 object categories + `OBJECT_CATEGORIES` + `ObjectCategory` type.
- [src/cartographer/lib/placeholderTile.ts](../../src/cartographer/lib/placeholderTile.ts) — procedural object placeholder renderer per category.
- [src/lib/icons.ts](../../src/lib/icons.ts) — `IconObjectStamp`, `IconAnnotate`, `IconEntityLink`.
- [src/cartographer/views/CartographerEditorView.vue](../../src/cartographer/views/CartographerEditorView.vue) — all M4 tool + rendering + inspector changes.

### Known M4 deferrals (deliberate)

- Minimap — deferred.
- Per-cell rotation for floors/walls — deferred (only object stamps rotate in M4).
- Sidebar list of all map contents — deferred to M5.
- npc_spawn_ids / monster_spawn_ids links — only note + encounter links in M4.

### M5 acceptance status

> **Historical record of what M5 shipped.** The "Save to Atlas" button, its modal and `CartographerSaveAtlasModal.vue` were deleted outright by #868 (d367a9c7) and replaced by Publish to Atlas — see "Atlas Integration" and M9 above. `bakeMap()`, `source_map_id`, the "↓ PNG" button and the Publish nav placement all survive unchanged; the checklist below is left as the M5-era record, not current behaviour.

- [x] `src/cartographer/lib/bake.ts` — `bakeMap()` (WebP, 5 MB cap + quality retry) + `bakeMapAsPng()` (PNG, client download).
- [x] "↓ PNG" button in PageHeader actions — downloads full-res PNG to disk without uploading.
- [x] "Save to Atlas" button — opens modal with location picker (EntityCombobox against all locations).
- [x] Save to Atlas flow: bakes map → uploads WebP to `location-images` bucket → updates `locations.map_url` + `source_map_id` via `useUpdateLocationMapUrl`.
- [x] "Edit in Cartographer" link in LocationEditor map section when `source_map_id` is set.
- [x] `source_map_id` added to `Location` TS type.
- [x] `useUpdateLocationMapUrl()` mutation in `useLocations.ts`.
- [x] Cartographer added to Publishing Tools ("Publish") nav group.
- [x] Re-export: subsequent "Save to Atlas" overwrites `locations.map_url` + `source_map_id` for the chosen location.

### New files added in M5

| Path                                                       | Purpose                                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------ |
| [src/cartographer/lib/bake.ts](../../src/cartographer/lib/bake.ts) | `bakeMap()` + `bakeMapAsPng()` — offline OffscreenCanvas composite |

### Modified in M5

- [src/types/location.types.ts](../../src/types/location.types.ts) — `source_map_id: string | null` added to `Location`.
- [src/composables/locations/useLocations.ts](../../src/composables/locations/useLocations.ts) — `useUpdateLocationMapUrl()` mutation.
- [src/lib/nav.ts](../../src/lib/nav.ts) — Cartographer entry in Publish nav group.
- [src/cartographer/views/CartographerEditorView.vue](../../src/cartographer/views/CartographerEditorView.vue) — Save to Atlas button + modal + Download PNG button + bake/upload logic.
- [src/components/locations/place/LocationEditor.vue](../../src/components/locations/place/LocationEditor.vue) — "Edit in Cartographer" link when `source_map_id` is set.

### Known M5 deferrals (deliberate)

- VTT-friendly export options (strip brand frame, no padding, 70 px/cell) — deferred; `bakeMap()` takes `BakeOptions` for easy extension.
- Brand frame watermark — deferred.
- Re-export conflict prompt (different `source_map_id`) — silently overwrites; improve UX in a follow-up.
- Sidebar list of map contents — deferred.

### Known M2 deferrals (deliberate)

- SolidBlock bitmask auto-tiler — deferred to M3+ (flat texture only in M2).
- `wallJoint` pack art — fallback is programmatic fill; joint tiles render when pack ships them.
- Object layer, annotation layer, entity links — M4.
- Export, Atlas integration, Publishing Tools nav entry — M5 ✓

## Ready for the table (#1125, frame 08, decision 16)

The site editor's Ready button dims the map and slides in `ReadyCheckSheet` (`src/components/locations/map/`). It names what the table will meet and stops nothing: Drawing (only where the place has one: never published, changed since, or published as it is), Grid, Walls, Doors, Light, Fog at first and Rooms, each a green check, an amber alert or a neutral dash, with a fix beside every row that has one. The rows are derived in `src/lib/locations/playReadiness.ts`, which reuses `siteReadiness` for the grid and the unbound spaces. Walls and lights are read from the published snapshot (`locations.map_live`); a drawing never published says its walls are read when it is. Fixes act on the open editor, most through the workbench's exposed methods: Publish opens the publish review, Line up the grid starts the Base image line-up, Place it arms the Zoning door tool for that listed door (the next edge clicked takes it, keeping its two ends, instead of making a new door), Link opens the Plan layer's space list, and Light is changed on the sheet itself with the same three levels as the Map menu. Fog at first is read-only: it is how a fight seeds its fog. Under the rows, Play it offers three radio cards: Fight here (a staged unfinished encounter at the site or its rooms, or a new one linked to the site), Explore (`/locations/:id/explore`) and Just show it (`/locations/:id/table`); the oxblood primary follows the choice.

## Opened from Ask Grimoire (#1270)

The map styler is one of the four tools that keep their own screen (it works on a map that is open). Ask opens the map's editor at `/locations/:id/map` with the styler's picker open, the DM's words in the direction box and the preset the request named already chosen (`preset`: one of the six in `stylePresets.ts`; a name that is no preset is ignored and the picker stays on Playable). The render is the DM's own press on Generate.

## Design record: the site

*These records were the numbered design list in `CLAUDE.md` ("The Design Is The Spec"). The numbers are kept because the records cite each other. `CLAUDE.md` keeps the one-line table that points here.*

**Design 3.** **The site** is **`atlas/Sites & Cartographer.html`** in the same project (with `sites.css`, `sa-plan.js`, `sa-icons.js`), sixteen frames: `01 Delta` `02 Atlas place pane` `03 Floor plan` `04 Cartographer` `05 Publish review` `06 Levels` `07 Zones` `08 Run` `09 Data model` `10 Dungeon Craft` `11 Craft both ways` `12 Tracing` `13 Battle map` `14 Room audio` `15 Quest and site` `16 Fog and player view`. Its first frame says what changed in one line: the Cartographer threw its structure away at bake time, so the DM redrew by hand in the Atlas what the editor already knew. Epic #868 implemented it in full on 9 Sep 2026 in four waves; its body holds the decisions the sheet left to the implementation (door play state as `door_id` facts in the state log, `dungeon_maps.rev`, a `zone` layer inside `layers` jsonb, an arch cutting the fill like a door). One frame-15 line — "Cleared can satisfy an objective" — was split out as #869 because the consequence engine keys every firing on a beat transition, and closed the same day the way `assert_quest_objective_status` already worked: an `assert` transition per (state event, quest). The maintainer's framing while it was built: "a room or other subpart from a site is a zoomed in beat", which is why the run surface reuses the beat's read-aloud and payoff pieces rather than inventing room equivalents.

## Design record: the site workbench

**Design 4.** **The site workbench** is epic #884 (14 Sep 2026), a decision record rather than a sheet, and it overrides frames 02/03 of the third design where they disagree. Three decisions: a site's map is a **stack of three layers** — Plan (regions, doors, placements), Drawing (`dungeon_maps` via `source_map_id`, displayed as a transparent bake in `map_layer_url`) and Picture (`map_url`: a scan, or the AI styler's render of the Drawing, which *bubbles down* to this layer) — each independently empty, bound by one grid; a site has **Browse and Build** states (`?build=true`), Run being a layout that gates nothing of its own, and the structural panels' add rows, handles and Trace/Bind show in Build only (this reverses #783's "always-editable"); and the **Cartographer editor runs in place** inside Build's map area as well as at `/cartographer` (this reverses #807's "no live canvas in the Atlas" for editing, not for display). Publish writes `map_layer_url`, never `map_url`. Read the epic body before touching any of it.

## Design record: editable map materials

**Design 8.** **Editable map materials** are the maintainer's approved Map Table follow-up of 1 Nov 2026, recorded above under [Editable material regions](#editable-material-regions-map-table-follow-up-1-november-2026). They override the Map Table's decision 5 (epic #1125) use of floor cells as the material source: each patch has an editable vector boundary independent of physical walls, with floor/terrain cells derived for gameplay. Painting an oasis over desert creates a separate unwalled shape; changing its boundary reveals the desert beneath. The brush explicitly chooses **New shape** or **Extend selected** and names the selected target. Floor-only is the default; B selects Brush from another tool and toggles walls when Brush is already active. A material boundary with no wall never blocks, while a hidden physical wall still does. Preserve the cheap moving footprint and fit only on pause/release.

## Design record: Mapwright

**Design 12.** **Mapwright** (a working name) is the canvas *Mapwright*, artifact `VbVzQxg2UcpywXRCC93fnA` (<https://claude.ai/artifact/VbVzQxg2UcpywXRCC93fnA>), ten frames: `01 Hamlet` `02 Village` `03 Town` `04 City` `05 Generate a map` `06 Four hands` `07 The land` `08 A region` `09 The land, earlier` `10 Climates`. Epic #1456 holds the decisions and the stories; the maintainer approved the look on 16 Dec 2026. **The kernel, the town generator, the land generator and the ink renderer are built** (`src/mapwright/`, see its README; `/dev/mapwright` draws it), as are the Roll a map screen and the recipe column (world-building.md, "Roll a map"; 17 Dec 2026) and, on that screen, the town brush, locks and pins of child places (src/mapwright/README.md). The renderer's town and city ink follows the sheet scale, never the population (`cityness` in `lib/ink/hands.ts`). The canvas runs two generator slices of its own (`project/mapwright.js` for a town, `project/mapwright-land.js` for a land), which are the reference for the look and the behaviour, not code to ship as it stands.

It is a second map maker beside the Cartographer, not a mode of it. The Cartographer draws a site on a grid of tiles; Mapwright generates a settlement or a land as a vector plan and publishes it to the place's Picture (`map_url`), with `map_pins` and a `map_scale` it writes itself. The place's rung on the Atlas ladder (`src/lib/locations/tiers.ts`) picks the maker: `cosmic` and `land` open the land generator, `settlement` and `district` the town generator, `site` and `interior` keep the Cartographer. It is a default, never a fence.

The decisions a later story must not re-derive:

- **Generated once, fully grown.** Every road, building, settlement and border carries the time it came to be, and the main slider (population for a town, the year for a land) only chooses how much of that history is drawn. So nothing moves when a town grows, an earlier wall survives inside a later one, and a place can be shown in any of its Atlas eras. Coast, rivers and mountains never move.
- **Randomness is keyed by position**, never by a running counter, so one change to the inputs does not reshuffle the rest of the map.
- **The DM's marks outrank the generator**: brush, then pins, then sliders, then the seed. A pinned landmark stays where it was put whatever the sliders do; a brushed river is a river the town is then built around.
- **The recipe is the record** (seed, sliders, strokes, pins, locks, hand, paint, mood, climate), stored once on the place it describes. Nothing derived is stored; the published picture is a snapshot.
- **No AI in the core.** Generating, pinning, brushing, publishing and printing cost no credits. The AI finish is the existing styler (M8) pointed at a new input, and replaces only the picture. It keeps the recipe by sending it in the same write, stamped with the new file (`stampRecipe`): a write that brings the unchanged recipe, or none, drops it (`locations_drop_stale_map_recipe`), and that goes for a move of the file to another address too.
  - **Built (M3d, 23 Dec 2026).** On Roll a map, under the Look controls, a kept map offers **Paint this map** with its price; a painting is never made from what is only on screen. The sheet goes to `style-map` as a *bare* plate (no names, title, frame, scale bar, compass, pins or grain) and the *lettering* plate is drawn back over the answer in code, so names stay exact; the answer is cut back to the sheet by fractions, so pins and scale hold whatever size the model returns (`lib/paint/`, `composables/usePaintMap.ts`). A painting has no pale paper under its names, so they are lettered in three steps (#1477, 24 Dec 2026; the maintainer: the cream patches under every name were "a bit much", and "also patches on some big names is fine but not all, visual hierarchy"). A few keep a soft paper patch, close to the letters: on a land the capital, then the realms, then the cities, at most eight; in a town the four most important landmarks, never the long slanted districts. Every other name is full ink (pale inks deepened on light paper, reds left red) over a soft, lightened blur of the painting itself, shown only round its letters (`lib/ink/paintedNames.ts`, `lib/paint/fit.ts`; no `ctx.filter`, which WebKit lacks). The third step is the small names, which the DM may leave off: **Village names** (villages, hamlets, watch towers) or **Street names**, on by default, asked with the look and words for each try. The other names stay where they are. `printed` lists only what is lettered, so a name left off counts as unprinted on the Atlas. The names left off are kept as `painted.left`: the lettering of a kept painting is never drawn again, but Keep compares the drawn map's names with the painting's and has to set these aside. Paintings made before this keep their lettering. The drawn map is unchanged. The DM checks it at full size with the pins over it, Painted or Drawn, and it is written only on **Use this painting**; leaving a paid result asks first. The row is read right before every paid call, so a place that changed elsewhere refuses without a charge. Accept goes over a later row that still draws the same sheet in the same frame; otherwise the painting can be saved as a file. **Try again** asks for the look and words again under the painting (`PaintChoices`, the same fields as the first try) and keeps the earlier paintings to choose from, named by look when they differ. The recipe keeps `painted: { plan, look, left? }`, where `plan` is a hash of everything that changes the drawn sheet, its lettering included: the units of the scale bar and the title count (`public/painting.ts`); the year looked at and which place a pin stands for do not, whether a pin stands for one does. A plan that differs, or a place beneath now called by a printed name (it would be left off a redraw), reads as "The painting is older than the map's plan" on the roll screen and in the Atlas's Map menu. Keep with a painting in place keeps it silently when the plan and the printed names are the same, asks (keep it, or use the drawn map) when they changed, and offers only the drawn map when the frame moved, since the pins could not sit on the old picture. Replacing or removing the picture says the painting goes too. **Back to the drawn map** is free. No migration: the recipe holds it. Ask Grimoire's map-style card opens this for a rolled place. Windows on a painted map are still drawn from the recipe.
- **Two hands to pick, one kept for 3D** (the maintainer, 19 Dec 2026): a map looks hand drawn and true to nature, never schematic, so a DM picks only Quill or Monk and Quill is the default. Surveyor stays in the renderer as the template the 3D view (#1462) swaps a town to; a recipe never holds it, and one saved in it reads as Quill (`PICKED_HANDS`, `DEFAULT_HAND` in `public/ink.ts`). Do not delete it as unused or offer it again. The canvas (frame 06) drew three: Surveyor (clean, from above), Quill (rough, from above) and Monk (the quill, with houses, towers, trees and mountains drawn standing up). A hand changes the drawing and never the map. A fourth hand tried on the canvas, Scribe, was dropped; frames 01 to 05 are still drawn in it because walls, keeps and the city size are not yet drawn in Quill or Monk.
- **Paint is a finish separate from the hand**: Watercolour (pigment that pools and thins, blooms, a darker rim where a wash stops, granulation), Flat or Ink only, on towns and lands alike, all procedural.
- **A child place is a window on its ancestor's map; between generators it is a handoff** (the maintainer, 16 Dec 2026, from the Atlas's own zoom into a child place). Within one generator (land to region to smaller region, town to district) the child stores only a view, a centre and a width in the ancestor's coordinates: no recipe, no picture, no copied pins (it shows the ancestor's pins that fall inside the window), and a stroke brushed while zoomed in lands on the ancestor's recipe. So a region is the same land seen closer, where villages, tracks, brooks and tilled fields appear. From land to town it is a handoff: the town is a different generator with its own recipe, started from what the land knows at that spot (its river, the roads in, the coast). A place can always opt out with a map of its own. The canvas shows the window (frame 08) but not the handoff: Harmere on frame 08 and Harmere on frames 01 to 05 share a name and a river name only.
- **A window is built (story 11, first half).** It is `map_recipe = { maker: "window", window }`, drawn on the DM's device (and kept there, never in the database, so a reload does not redraw it) and read through `usePlaceMap` (`src/mapwright/README.md`, "Windows"). Players get no recipe, so a shared window has a **published picture of its own** (story 13, 22 Dec 2026): a DM device draws the framed part with no child place's name on it and a plate that says only its kind, and the player reads hand it out while it still is a picture of that window on the ancestor's map as kept (`src/mapwright/README.md`, "What players see of a window"). A crop of the ancestor's picture was rejected: it would send that picture's address.
- **Detail comes from position at every zoom.** The kernel must refine the ground inside a window without moving what the coarser level drew, and what appears at each zoom is a continuous rule, so the Atlas transition lands on exactly what the child shows. The canvas slice stops at about 1.25 miles a cell.
- **Climate is generated, not a filter** (frames 07 to 10): warmth and wetness colour the ground and also decide forests, firs, dunes, how much the rivers carry and where nobody settles. Realm zoning is one setting: Edges, Filled, Lines or Off.

More decisions by the maintainer on 16 Dec 2026, settled while the kernel and the town generator were built:

- **A road that is travelled a lot is upgraded, but never straightened.** The main roads (gate to market) climb as the town grows, trail to lane to street to avenue as frames 02 to 04 draw them, because there is an economic reason not to keep a busy road dirt; every other road is promoted one step at most. An upgrade changes the class (surface, width, drawing), never the route: a city that grew from a hamlet keeps curvy roads in its centre, because there is no room for straight ones.
- **Saved maps are redrawn when the generator's maths change; the maths are not versioned.** A map has a timeline, and what a DM likes is held by pins and locks, so pins and locks must keep their content exactly whatever the seed-driven rest does. The published picture is a snapshot and stays until republished. Pinned checksums in the kernel's tests make every change to the maths deliberate.
- **A fortified village gets a palisade, a town a stone wall.** Fortification at its extreme walls any settlement, because a fortified frontier village is real, but below town size the wall is timber and a ditch, drawn lighter than stone; stone walls, towers and gatehouses start at town size.
- **Rough land holds fewer** (measured 17 Dec 2026 over four seeds: mountains 22-25k, hills 42-50k, coast 35-50k, wetland 22-47k). The Population slider still reaches 50,000; when the drawing stands short of it the screen says what the ground holds, and the sheet's title counts the souls that stand. A place's terrain sets `TownRecipe.land` once, in `startingRecipe` (mountains, hills, coast, wetland); a town under a rolled land takes the land map's ground instead (the handoff, below).
- **A city grows to 50,000 souls**, room for a capital. The canvas stopped near 7,000; the population clock and the sheet size run to 50,000.
- **A big city has as many walls as its growth earns, not two.** Each time the town outgrows its wall (and Fortification calls for one) a new ring goes up round the suburbs, and every earlier ring stays inside as an inner wall (decision 4), so a great city reads as old town, inner city and outer city, each walled in its own era.
- **A city is framed on its built area** (17 Dec 2026, after the first renderer round): at town and city size the sheet is filled by the walled and built town, with a modest margin of countryside, and the outskirts run off the sheet, as frames 03 and 04 do. Hamlets and villages keep the wider frame; between 1,000 and 2,000 souls the frame closes in by degrees (`sheetFor`, `lib/town/view.ts`), so it never jumps, to the box of the non-farm lots plus the outermost wall standing, 6% of margin each side. A grown city earns its third stone wall ring from fortification 0.4 (`Tuning.wallBorn`), so a default 50,000 city has three; a fourth would stand outside every house, so there is none. City scale has its own heavier ink (roofs, walls, towers), so a city reads dense and dark in every hand rather than as specks among fields.
- **The drawing style is approved as built** (17 Dec 2026), in all three hands. The same day the maintainer chose four rules for the layout: suburbs cluster along the roads out and round small centres, never as scattered single houses; the outer wall follows what is built instead of enclosing empty fields; block and house size vary by ward, with open spots, and streets bend where Order is low; a village lines its lane, gardens behind.
- **On screen it is "Roll a map" with the die, never "Generate" with the sparkle** (17 Dec 2026). Everywhere else in the app those two mean AI that costs credits, and the maintainer does not want careful users to stay away from a free feature. "Roll" is the free word of design 11 ([ask-grimoire.md](ask-grimoire.md#design-record-grimoire-works-without-ai)). Only the AI finish (story 12) carries the sparkle and its price.
- **A player's map never names a place the DM has not revealed** (17 Dec 2026). Built by leaving every child place's name off what players see, revealed or not (#1460 for a kept picture, story 13 for a window's); a revealed place is named by its pin. An uploaded picture cannot be cleaned: its printed names show.
- **The brush is free, nature still applies.** A DM may draw a river any way they like; the app then turns it to run downhill (the lower end is the mouth), and the other natural rules (rivers to the sea, climate, settlements where they make sense) work on what was drawn.
- **The town brush** (`Paint` on Roll a map) has eight kinds: Lake, River, High ground, Cliff, Forest and Nothing here (the stored kinds `water`, `river`, `high`, `cliff`, `forest`, `clear`, in `town.strokes`), and Burned and Flooded (`burned`, `flooded`, in the recipe's `scars`; M3b). The last two are ink only: they are never terrain, so the generator and the grown town's key cannot see them and they draw at the speed of a redraw, with the decline at None too. It has the Cartographer's gestures: New shape or Extend selected, a footprint that follows the pointer and is fitted on a pause, a tap to select a stroke, Undo and Delete. A river or a cliff is a line, so a tap makes neither.
- **A cliff's direction says which side is high: the ground to the left of the way it was drawn.** Its radius is how far the high ground runs back, and the face takes no houses, fields or trees. The brush marks the low side with hachures as it is drawn.
- **A lock is a ring the DM draws** (`Lock` on Roll a map; this is the town's, and a land's holds a stretch of border, M3c below), with the brush's gestures: drag to draw, pause to fit, tap to select, Unlock and Undo. Everything inside holds (streets, houses, landmarks, walls, trees, names) through Reroll, sliders and paint. Two locks may not overlap.
- **A pin on Roll a map always stands for a place inside this one** (`Places`): a child, or a district's child (a place made inside a district). The screen offers those and writes no other kind of pin. Tapping a building or landmark that a pin already stands on chooses that place instead of making a second one. A kept map's `map_pins` show them; the recipe holds the ones placed or moved there, in metres.

Taken into the epic by the maintainer on 18 Dec 2026, after comparing Mapwright with Town & Terrain (townandterrain.com, a free browser map maker launched 16 Dec 2026; the comparison is a comment on #1456). Much of it has been built since; each item says what is. What an item does not mark as built, or calls still to come, is not built:

- **Relief and harbours in a town.** `TownRecipe.land` sets hills, mountains, wet ground and a sea side; slopes are hachured and take no houses past `STEEP`. **Built (19 Dec 2026, hills and mountains only; lowland draws as before):** crags, cliffs nobody painted, derived from height and never stored (`lib/town/crags.ts`: the top edge of ground steeper than 0.43 read over 48 m, 70 m or longer, clear of water and brushed cliffs), which behave as brushed cliffs do (faces take nothing, roads cross by stairs, the keep prefers a crest). Mountains have them; hills almost never reach the threshold. Roads pay the square of any grade over 0.1, so they climb a slope aslant in short legs (not long hairpins, which the lattice search has no turn cost to make), and are drawn with treads past 0.2 along and a retaining wall past 0.2 across (`lib/ink/inkClimbs.ts`). There the outer wall ring also stands at least 70 m off the ring inside it (`RING_APART`, `lib/town/walls.ts`), or lobes of town along hill roads would leave the two running side by side. **Built (19 Dec 2026): harbours, lakes and starting points.** A town whose own sea or lake shore is within 900 m of the market takes its docks there instead of on the river, across a river too (`lib/town/harbour.ts`; the same `docks` landmark, not a second system): a landing with boats drawn up (only on the market's side of the river and once a house stands within 150 m of it, `peopled` in `lib/town/generate.ts`; otherwise the harbour begins at the quay), from 1,000 souls a quay with a pier and warehouses, from 5,000 a mole and more piers (never on a small lake). `land.sea.lake` (`small` or `great`, set by the land handoff from the lake's size) makes that water a lake: a small one lies whole on the sheet, and both are lettered and drawn as a lake, with reeds (`lib/ink/inkWater.ts`). The roll screen's **Start from** (River crossing, Harbour town, Hill fort, Mountain pass; `lib/place/startingPoints.ts`) writes the recipe's `land` and rivers once and stores nothing of its own; it is hidden while a town follows the land above it. Painted water and seed meres make no port. Still to come: long hairpin switchbacks; rock drawn on steep ground that is no crag; and terrain presets (coast, bay, peninsula, island, valley, highlands, volcano and so on) as preset brush strokes written into the recipe, on the town and the land alike.
- **Mood is a finish, like paint (built, R6a).** A `mood` field beside `paint` on the recipe, applied when drawing and never changing the map: the light (day, dusk, night with lit windows and lamps; night turns the paper dark and the ink pale in all three hands and paints), the season (spring, summer, autumn, winter: fresh greens and blossom in spring; snow on roofs and ground, frozen banks on a river or lake that stays water, bare trees, autumn colours) and what the water is (water, ice, lava; ice stays crossable, lava glows). A recipe without a mood is day, summer, water and draws as before. Still to come: dawn, acid and magic water, and following the campaign calendar.
- **Make this a place, built (decision 8; story 9; the maintainer approved the frame as drawn, 18 Dec 2026).** With the Places tool and no place chosen, a tap on a building or landmark opens a card: a close-up, a name (a landmark's printed name, else rolled, with a die), a kind (building, tavern, inn, store, dungeon, wilds) and an optional **Stands since** (`era_start`). It goes inside the town, or inside a district when the spot is in a drawn district ring that holds the pin of exactly one child district (never matched by name). It is a draft until **Keep this map**, which creates the place and then writes its pin, hidden from players; a Keep that fails deletes what it created, unless the map may already have landed. A made landmark is a recipe pin of its own kind, so the town holds it, and its name is no longer lettered on the sheet (the pin carries it), so a player's picture never names a place they have not been shown. A made house is a recipe pin of kind `house` that carries the building (`pinHouse`), so it stands again after Reroll and under every slider; its pin is not dragged, taking it off releases the house, and the Places bar says when the town had to leave it out (water, a lock, or something else on the spot). A landmark pin carries the way the landmark faced.
- **The year on the map (decision 5), built (frame layout A, chosen 18 Dec 2026).** Two linked controls. **Population** is today's size. **Year** only looks back: it draws the same town at an earlier population (the model already holds the whole history, so `lib/town` is unchanged), framed on itself, and says that year's souls with a Back to today button. The year looked at is never stored, Keep, Lock and Places read today, and any change to the town or picking up a tool returns there. The slider stops at **Founded**: the DM's year, else the place's `era_start`, else proposed from size (hamlet 40, village 90, town 200, city 400 years before the campaign's `current_year`). **Grew** is Steadily, Early or Late, from 60 souls at founding. The recipe holds `founded`, `growth` and `declineSince`, each absent until set (`lib/townYears.ts`). **Decline** sits under Year with **Since year** (else twenty years back): before it the town is drawn whole, and growth stops there. The Year readout and the title plate count souls through one function, `soulsSaid`, fewer the further the place has fallen; a ruined or abandoned plate says what stands and prints no number. The year controls show only where the campaign's current year is known. A proposal never goes before year 1 (it says "The calendar's first year") unless the campaign is already dated before it. **A calendar too young to hold a history does not hide it** (22 Dec 2026, M3c fix round): with no start year of the place's own and no typed Founded, a calendar with less than 100 years behind today (`youngCalendar`, `lib/townYears.ts`) runs the slider over the town's own proposed age (a land's thousand years) in "years ago" and "Today", never a zero or negative year; the Founded and Since year boxes stay empty until typed. Nothing stored or drawn for today changes.
- **A town can decline.** Past its peak, buildings lose their roofs, then their walls, then go under green, which of them fall is a hash of the thing's own id or place, never the recipe's seed, so rerolling a map with houses locked leaves those houses standing or fallen as they were. The recipe stores the step and, with the year control, a **Since year**. A burned or flooded quarter can also be painted by hand (the Burned and Flooded brushes, M3b). With Atlas eras this gives one place before and after a war. **Built (R6d, #1456): the drawing half, as steps rather than a slider.** `decline` is none (default; an old recipe draws exactly as before), waning (some roofs patched or gone, gardens to scrub, about half the lit windows), ruined (many roofless shells, broken wall runs, broken bridges, rubble, overgrowth) or abandoned (mostly shells and foundations, roads fading into grass, trees inside the walls), on the recipe and in the roll screen under Year. One deterministic choice per id (`lib/ink/decline.ts`, `falls`; the shares, each kind's resistance, the road fade and the tower decision `towerFalls` are all in that file) is the only place that says what has fallen, so every layer agrees: a tower that is a stump in the plan hands is a gap with rubble in the monk, and the keep's curtain towers stand in every hand. Landmarks fall last (`landmarkFalls`: waning never, ruined about a quarter (0.62 of ordinary things, of which a resistance of 0.6 lets 40% through), abandoned about 69% (0.92 times 0.75)) and keep their silhouette; a fallen landmark lights no window and a standing one dims like the houses (`landmarkLit`). The title plate says what stands: waning "Town · about N souls" (the souls left), ruined "Ruins of a town", abandoned "Abandoned town" (village or city by size); lettering and culture are unchanged. `GENERATOR_DECLINE_HOOK` in that file marks where the generator will later decide which buildings fall first (outer ring and poor wards before the market). Not yet: the monk's elevation draws fallen towers as gaps, not stumps. **A decline has a cause (story 16, 18 Dec 2026; the maintainer: "population is dying from frost").** `declineCause` (frost, fire or flood) on the town recipe, absent is the plain decline, only waning, ruined and abandoned take one. Frost buries what has emptied under snow and ice, freezes the river and harbour, empties the outskirts first while the core huddles round the keep (weighted by distance from the keep, deterministic per id), and the plate reads "Town in the grip of frost · about N souls" (ruined "Ruins of a town in the frost", abandoned "Town abandoned to the frost"). It works with the Year control and Since year, and winter plus frost lies deeper than winter alone. A declining place may also say why: a **Cause** choice under Decline on the Roll screen (None by default; Frost, Fire or Flood), shown only while the place wanes, is ruined or abandoned, and stored as `declineCause`. **Fire and flood (M3b, built).** Each cause shows in what fell and where, not as a tint. Fire spreads from a seat through tightly packed houses and across lanes; the river, avenues, the market square and stone walls slow it rather than stop it, and at ruined it gets past some. Its seat is picked by place (never by the recipe's seed). A painted burn only adds to it: it never moves the seat and painted houses are not counted against the step's share, so nothing burned or fallen before a dab is spared by it. A few houses are spared, stone landmarks and keeps stand gutted. Flood rises from the water over the lowest ground first, capped so it never climbs a hill; a town with no water pools in its hollows. What a flood or a fire does not reach falls evenly by what is left of the step's share. One answer, `Harm` (`lib/ink/harm.ts`), is asked by every layer; a land has its own (`lib/ink/land/landHarm.ts`), by cause only, with no brush. A land's flood takes 11, 25 and 40% of its ground by rise at the three steps, with a surge off the sea so coastal plains go under, and woods (`drawSunkWoods`) and drowned fields stand in it; its plate names frost, fire and flood. Painted strokes of one kind are searched through one tree of short pieces (`lib/ink/harmScars.ts`), so the most a recipe may hold still draws in about a second.
- **A battle map can be cut from a town (story 17, built).** The DM picks a square and the town hands it to the Cartographer as a site, with what the town knows there (streets, building outlines, the river). This replaces "turning a building into a battle map" in the epic's list of what is out. **Battle map** (the **Cut** tool on the town's roll screen; a land has none) frames a square of 12 to 80 five-foot squares (24 by default), shows it close up with its grid, and asks for a name (rolled from the landmark or street there, with a die) and a kind. **Cut it** then asks which buildings need a room of their own (picked on the close-up or in a numbered list, none by default; the maintainer, 20 Dec 2026: "only relevant for the buildings that are actually having some interaction designed in it"), and only submitting that makes the cut. The cut is a made place (`MadePlace.cut`), a draft under **Waiting for Keep**, inside the town or the district at the frame's centre by the same pin rule as any made place, with a recipe pin of kind `cut` that is never dragged and neither grows nor widens the town. The frame is kept only there: centre and side in squares. **Keep this map** asks the drawing worker for the ground of every cut (`lib/cut/cutTown.ts`) before anything is uploaded or written, then writes each cut's `dungeon_maps` row (`useSiteCutMaps`, under an id minted when the cut was made, so a retried Keep rewrites it) before the place that names it in `source_map_id`, then the town. Each picked building becomes a child place of the cut's place with a bound `space` region over it (`cutRoomShapes`), under ids minted with the cut so a retried Keep rewrites them; the drawing is marked `roomsOnAsk`, so no other building ever becomes a room by publishing. It is asked at the cut, not in the Atlas, because that is where the DM is looking at the buildings with a purpose in mind; a later one is bound on the Zoning tab. A Keep that fails deletes the places and then their maps, unless the town may already have landed. Keep does not publish the drawing: the DM does that from the new place. Yards cross as fences or hedges with a gap for the gate, the outskirts' hedges and the cliffs as bounds, jetties as planked piers with edges on their water sides, quays and moles as paving, and streets as names along their centrelines, hidden from players until the DM shows them (#1465). The cut leaves out boats, mill wheels, mounds, graves, field strips, gatehouses, roofs, the names of squares, waters and districts, a gate in a yard's fence (it is a gap), and what only the drawing does to a town (culture, and a decline's look). A bridge is its street's paving over the water with a pier edge down each side, its ends open: the town does not know what a bridge is made of, and a pier edge stops nothing. Lanes are paved with the `earth` set's packed dirt and streets with the `town` set's cobbles. What has fallen does cross: a ruined house comes across as broken walls with no door and a fallen wall tower not at all. Only landmarks are lettered, where the name fits its square legibly (measured, `src/cartographer/lib/annotationFit.ts`; there is no letter-count rule). A keep's walled ward is entered by a 10 ft arch in the middle of the side nearest a road.
- **The builders' culture is a recipe field, separate from the hand.** It shapes what is built (building forms, roof shapes, street patterns, wall materials, field patterns such as rice paddies, the set of landmarks), and the lettering, frame, compass and scale bar come with it: a DM picks a culture, not a font (the maintainer chose this over a font picker per hand). A Norse town can still be drawn by the Monk. **Built (R6b, #1456): the drawing half.** `culture` is human (default; an old recipe draws exactly as before), dwarven, elven or halfling, on the recipe (`parsePlaceRecipe`, bounded, default human) and in the roll screen's Look group. Per culture: a lettering face set per hand (Cinzel, Cormorant Garamond, Alegreya, from already-installed fontsource packages), a frame, compass and scale bar drawn from strokes, and building forms in ink (dwarven squared stone, flat or stepped roofs; elven leaf roofs and more crowns; halfling small round roofs and gardens), all in the same display-list model. **R6c polish:** a culture's frame is a band about 12.5 units deep from 5.5 in at the sheet's edge (the human double rule is 4.5 deep from 9), tinted and heavier so it still reads at a phone's width (ratio 0.25); `FRAME_INSET` and `FRAME_STRIP` (22) in `furnitureCultureFrames.ts`. A culture's names are never dropped for the culture: `placeLabels` lays every name at the hand's size first, then a culture's name that found no room (`Candidate.shrinks`, `place.wider`) gets a second try, set 8, 16 or 24 percent smaller and searching further; a district's search rows step by the human hand's district size (`districtStep`), not the culture face's. Human labels are unchanged. At 20,000 souls a culture can still swap which seven districts earn a name, since the share is fixed. Still to come in round 2: the street patterns, wall materials, fields and landmark set; `GENERATOR_CULTURE_HOOK` in `lib/ink/cultureBuildings.ts` marks where the generator will read `culture`.
- **The DM can draw by hand what the generator lays out** (built as the **Draw** tool for roads, walls, bridges and named districts; not the walls' ring count, gates and towers, nor a bridge's type, and a drawn district is not itself made an Atlas place): a road in any of the road classes, which the town then grows along (a constraint with the river brush's precedence); the walls' ring count, gates and towers; a bridge's type by a pin; a district painted and named, which is also an Atlas place.
- **Big street names follow the street (built, R6a)**, as river names already do; lanes and trails keep short straight names, and a curved name that does not fit is dropped.

Set aside for a separate issue, not yet wanted: an isometric view, animated maps, and very large exports.

In the built town generator, on top of the above:

- **The sheet and the largest town:** the generator works on a square 5 km a side (`TOWN_HALF` 2,500 m) whatever the sliders say, and `sheetFor` frames the part in use. Fully grown is up to 50,000 souls (about 7,600 dwellings; D17, 17 Dec 2026): the born clock keeps its meaning up to 20,000 (born 1) and runs on to `MAX_BORN` 1.3 at 50,000, and the raw-time-to-metres table was extended past raw 1 (1 is 790 m as before, 1.3 is 1.5 km, where the outermost wall ring stands, a little over half the sheet's half-width). Streets spawn to raw 1.23 and houses to 1.24, so a seed on hard lowland (a wide river, woods) still reaches about 46,000 (rough `land` holds fewer, see above) and most reach the full 50,000. Before D17 the rows read 1.2 is 990 m and 3 is 2.4 km, the sheet was 2.84 km and the town stopped at 20,000 (about 3,000 dwellings). The finished model rounds every length to a centimetre.
- **A village is a cluster round its green** (18 Dec 2026): in a village every great road is a lane, and the side streets inside the village's ground fill with them, so it grows inward round a small irregular green rather than out along the roads. The keep, the market hall, the guildhall, the quays and the market square wait for about a thousand souls; their ground is reserved from the start, so nothing moves when they come.

In the built land generator (R7a, 18 Dec 2026, story 10; the screen to roll one is `views/LandMapView.vue`, world-building.md, "Roll a map"):

- **Where it lives.** `src/mapwright/lib/land/` makes the model (`generateLand(recipe)`), `lib/ink/land/` draws it (`buildLandScene`), `public/land.ts` is the contract (`LandRecipe`, `LandModel`, `LandGrid`, `LandDetail`) and `public/landRecipe.ts` reads a stored land (`parseLandMapRecipe`, `maker: "land"`, bounded field by field, wider coordinates than a town's). The worker takes a `LandRenderJob` (`kind: "render-land"`) beside the town's, and `/dev/mapwright?maker=land` is the bench. A stored land is `{ maker, hand, paint, mood, culture, zoning, decline, declineCause?, land }`; `MapRecipe` (`public/placeRecipe.ts`) is either that or a town's.
- **The recipe.** `landmass` and `broken` are the first two sliders (how much of the sheet is land, and how fragmented; since M2b also `settled`, `rugged`, `wet`, `wooded` and `realms`, below), `climate` is `{ north, south }` warmth (0 ice, 1 tropics; the canvas's four presets are `LAND_CLIMATES`), `growth` is the year (0..1) and never reaches the terrain, `strokes` are the land brush (sea, land, range, forest, desert, ice) and `pins` are capital, city, pass, ruin and place. A stored land also holds `settled`, `rugged`, `wet`, `wooded`, `realms` and `edits` (M2b, below), and `contested` and `holds` (M3c, below). Zoning (`edges`, `filled`, `lines`, `off`) is a way to draw, kept on the stored map beside hand and paint, never in the model.
- **The sheet** is 640 km by 452 km (`LAND_SHEET`) whatever the sliders say; the base lattice is a node every 2,048 m (lod 11), and a region is the same fields at a finer lod (`landGround`/`groundOf`), so nothing coarser moves. The continent is an organic outline (a superellipse whose reach wanders with noise of position, read at a bent copy of the position, and sunk towards the rim by a slope), so the coast is not cut along the rim (stretches near a straight line still run 41 to 64 km on seeds 1 to 20, 42 and 100), and the sea keeps at least about 6% of the sheet on every side unless the DM brushes land there.
- **Everything is a pointwise function of position**, so the brush outranks the seed: the continent, ridges, warmth and wetness come from one proposal given to `compileTerrain`, with no domain warp. Biomes (ice, tundra, taiga, grass, steppe, sand, savanna, jungle) come from warmth and wetness (`biomeOf`), and cover (wood, fir, jungle) from the same two numbers.
- **Rivers and lakes** come from one priority flood (`drain`), four ways so a river never squeezes uphill between two nodes. Only water joined to the sheet's rim is sea. A bowl is a lake when it is deep and broad (`LAKE_SPILL` 80 m, `LAKE_AREA` 60 km²) and the lakes' budget lasts (`LAKE_SHARE`), or when it holds standing water; every other bowl is breached into the heights themselves (`breach.ts`), so the ground drains as drawn. A bowl over `LAKE_HUGE` is a terminal lake of its lowest nodes, each a different share of that size. Lakes keep their islands, and a large one has a name. Every stream ends at the sea, in a lake or on another stream. A river cut by lakes keeps one name, lettered along its whole course (`stems.ts`). The drawn course cuts the staircase corners a four-way flow leaves (`slanted`). Brooks are the same drainage at a lower flow threshold and show only when zoomed in; the finer brooks of a region (`LandDetail.brooks`) are the base lattice's tributaries below the base's own threshold, not a finer drainage.
- **Coast, realm names, drafts.** A stretch of coast that stays within 3 km of a straight line for over 25 km is bent with noise there only (`straight.ts`; a painted coast is left alone). A realm's name takes the place that crosses the fewest mountain and hill stamps: searched further off, set in two lines, then smaller. While a slider moves, a land not yet made is generated on a grid twice as coarse, drawn without lettering at fewer pixels (`landJobs.ts`).
- **Settlements** are placed by site (mouth, crossing, harbour, pass, river, coast) in tiers (capital, city, town, village) with counts that scale with the land's area; a pin is placed first and outranks the generator (and, since M2b, a pin that stands for a place of the campaign comes off the invented count). Roads are `findPath` over a cost field that reuses existing roads, one `LandRoad` per run of new road, by class (track, road, highway) that climbs with the year (`since`) and never changes the route. Harbours and mouths stand only on the ocean (`oceanOf`: water joined to the sheet's rim), never on a lake; the deepest passes get a fort or market town (`site: "pass"`); a loop road is graded by its ends' tiers (capital with capital a highway, city with city a road, the rest tracks). Realms are a flood from up to `realms` seats (a ceiling, default 3, at most 5, cities only; see M2b below); no realm or border exists before year 0.42 (`REALMS_FROM`; frame 09 has no border yet), and with `contested` above 0 they grow from there instead of appearing whole (M3c, below); borders are relaxed and smoothed.
- **The year** is `landAt(model, growth)`: settlements and roads (at their class by vertex) born by then, the borders standing that year and the realms holding anything (`realmEra`, M3c below). A settlement draws at the tier the year has grown it to.
- **The region** (`landDetail(model, recipe, view)`) is one continuous rule of the view's width, never a second generation: hamlets decided per 3 km cell by a position hash against a density that only grows as the view narrows, tracks, tilled fields and the finer brooks. **Courses and coast are shaped, not regenerated, the same way in every view** (`lib/land/regionShape.ts`; until 20 Dec 2026 only a region was shaped and the whole-land sheet drew the lattice's metro lines): each base line is cut every 200 m, its corners rounded, a tributary's last reach turned to meet its river at 35 degrees, and every river, lake shore, road, border and sounding laid through one warp keyed by the seed and by position (octaves of 16 km, 8 km, 4 km, 2 km and 500 m), which dies out within 1.8 km of a settlement (4 km for the two broad ones). A region window's coast is cut from heights held to the same warp over a smooth (Catmull-Rom) reading of the base, so ground, coast and courses move together, a mouth meets the shore and a river meets its lake. The whole land's coast and sea fill are read off `drawnGrid` (`lib/land/drawnGrid.ts`), the base grid seen through the same warp less the octaves its 2 km nodes cannot hold, so the ink line cannot stray from the fill. A lake bed below the sea, with the ground that joins it short of the sea itself, is held on land, so a lake draws only its own shore. A course is made from the whole line, never from a window, so a pan cannot move it. The pen is given each line thinned to 1.4 sheet units (`lib/ink/land/penSpacing.ts`): it jitters every vertex, so 200 m points furred the whole sheet's shores. The handoff to a town reads the shaped lines and grid, so a town takes the river the sheet shows. A hamlet's name is keyed by its 3 km cell and the seed alone (`detailNames.ts`), so it is unique in any window and does not change on a pan. Frame 08 is 169 km wide: `DETAIL_WIDTH` is 176 km and `FRAME_WIDTH` 169 km, where hamlets (named up to that width, at most 16), tracks and fields are at full ink. Thresholds are the `DETAIL_WIDTH`, `HAMLET_FULL`, `FIELDS_WIDTH`, `FIELDS_FULL`, `BROOKS_WIDTH` and `BROOKS_FULL` constants in `lib/land/detailParams.ts`.
- **Ink**: the ground is one raster from the grid (biome blend, rock by ridge, watercolour pooling), mountains, woods and dunes are stamps keyed by absolute position (zooming in adds, never moves): ranges are dense overlapping peaks, biggest along the ridge, with foothills, and trees clear round a region's hamlets and fields. Roads, settlements (a village is a small ink house, named from the whole-land view by priority and room) and a region's hamlets and fields follow, then lettering (settlement names by tier, realm names unless zoning is off, seas, ranges, woods, rivers, hamlets) with halos, kept clear of symbols and the furniture; a sea name sits wholly on ocean, range names keep 24 units apart, and a name with no room is dropped. A stored land's strokes are bounded by cost (`LAND_STROKE_COST_BUDGET`, points times the square of the radius in km), not only by count. Hand, paint, mood and culture apply as on a town; a land's title and scale bar are in miles or kilometres.
- **Measured** (19 Dec 2026, the maintainer's laptop, seed 7): `generateLand` about 450 to 550 ms in node; a drag step in the browser is about 190 to 240 ms where the land changes (the first after a load is the slowest) and about 120 ms on the year slider, against 700 and 250 ms before the drafts. `landDetail` took 150, 260, 140 and 50 ms for windows of 169, 100, 60 and 30 km (18 Dec 2026).
- **The wait shows the town growing** (the maintainer, 19 Dec 2026). On a first open and a reroll the roll screen sketches the town as the worker makes it (land, great roads, lanes, village, town) before the finished drawing replaces it; an old map stays up until the first sketch arrives. Sketches are flat shapes with no lettering, drawn on the page, and change nothing that is generated. The order is the generator's, since houses are only dated near the end. Towns only: a land is made by another pipeline.
- **The handoff is built** (story 11, second half; the maintainer's ruling, 19 Dec 2026). "Roll a map" on a town whose nearest rolled ancestor is a land reads, at the town's pin on that map (else the land settlement of its name, else nothing), the rivers, the roads built by the year shown, the sea or lake shore and the ground (`mapwright/lib/land/handoff.ts`). The town's recipe holds that as `town.site` and `town.land`, a snapshot of the land at the last Keep, so a kept town and its windows never change by being looked at; opening the roll screen reads the land again and says when it changed. A first roll also takes its seed (from the land's seed and the place) and greenery from the land. The DM's brush, pins, sliders and seed win, a painted main river replaces the land's, and "Cut loose" stores `handoff: "loose"` (with "Follow … again" back). A road's class is not carried: the highway only names the High Street. Every river the land hands over is lettered by the land's name for it (matched by where its course comes onto the sheet; `town/names.ts`), and a tributary ends on the main river's own line, with neither river's banks, rim or marks drawn across the mouth (`lib/ink/confluence.ts`).
- **M2b: dials, children first, edits and decline (the maintainer, 21 Dec 2026; epic #1456).** The land gets `settled`, `rugged`, `wet` and `wooded` (0 to 1, default 0.5), `realms` (1 to 5, default 3) and `edits` (`LandEdit[]`); `decline` and `declineCause` sit on the stored land beside zoning and are ink only. **Every new number has a default that makes today's land byte-identical, so a recipe without the field rolls the same land** (`PINNED_LAND_7`/`_11` stay green). One resolver, `dialsOf` (`lib/land/params.ts`), writes each factor `1 + (v - 0.5) * k` so the middle is exactly 1 or 0 (the exactness rule; never a lerp that ends at the default). *Settled* scales the counts; below the default a biome's sparseness (`SPARSE`) also lowers a site's score, so ice, sand, tundra and taiga empty first and grass and river valleys stay dense. *Rugged* scales the mountains (the coast does not move), *Wet* the rain the drainage gathers and the lake share (climate wetness is untouched, so biomes stay), *Wooded* the wetness a wood needs. **Children first:** pins for a place of the campaign and city pins come off the invented count, towns first, then villages. **Realms is a ceiling, cities only:** no city, no realm; more pinned capitals than the ceiling no longer all seat a realm (`seatsOf`); a fifth realm tone was added. **Decision 7 (21 Dec 2026), edits are a separate list, not pins** (the advisor's choice over pin overrides): a pin stands for a child place and outranks the generator, so editing the generator's own places through pins would blur whose they are and force `settle` to know about them. `LandEdit { of, gone?, name?, tier?, at? }` is keyed by generated id (`s-`, `p-`, `r-<ix>-<iy>`) and applied after `settle` (never told, so ids stay stable); `gone` matches within one lattice node; edits are snapshots, so they survive a reroll, which drops `gone` (the id would name another place); a moved place on water is nudged to land; an `of` not generated is appended; a held tier 3 beside an existing capital is demoted to 2. The Places tool edits them (hollow ring marks, name box, **Take off**, one Undo shared with the pins, absent in a draft). **Land decline** (ink only): a settlement falls by an id hash, capital and realm seats resisting 1, cities 0.6, and 20, 62 and 92% of ordinary settlements for waning, ruined and abandoned; a fallen one gets the ruin glyph and an italic label, frost adds snow, and none moves into `model.ruins`. The panel groups Terrain (shut unless off default) and splits **Realms** (how many) from **Borders** (how drawn, the old zoning row). The bench takes `settled`, `rugged`, `wet`, `wooded`, `realms`, `decline` and `cause`.
- **M3c: borders with a history (22 Dec 2026; epic #1456).** The maintainer, 19 Dec 2026: "Borders with a history: computed once and replayed by the Year slider, realms grow, win or lose a province along a contested river or pass, and one may fall or split; a disputed strip is hatched, with a border fort where it changed hands; a pinned border holds." A **Contested** dial (Quiet borders to Fought over) sits between Realms and Borders; a recipe without it reads 0, which is no history and the land as before, and a new land starts at the middle. **Today is the end of the story:** borders, realms and names are the same at every dial setting, the history is written backwards from them over cells cut from today's realms (`lib/land/cells.ts`, `story.ts`), it is built with the land and stored nowhere, and the Year slider only picks a moment. Above 0 realms start small round their seat with unclaimed land between (a fainter dotted frontier with no red band); a realm may split or fall, and a gone one has its own name and a sixth tone. Takes and disputes are ranked toward rivers and passes. Every change falls on a 32nd of the years, so no state is a blink, and a split, fall or take that would leave a realm in pieces (beyond what today's shape or the sea make) is passed over for the next (22 Dec 2026). The disputed or lately taken strip is hatched in pen strokes, with a named fort where it changed hands, which can fall to ruin; names are placed before forts (a fort's name gives way, then its tower moves or is left out), the hatch keeps off letters, and borders, colour and realm names are drawn stronger in a year with other holders; zoning Off shows neither, and otherwise the kept picture players see carries them. **A held border** is the land's **Lock**: a ring round a stretch holds the whole of it between two marches in every year (`holds` in the recipe, `lib/land/holds.ts`); Reroll drops holds, sliders keep them, Undo only; a ring a slider has moved the border out of is kept, and the Lock says it holds nothing. Read a realm at a year through `realmEra`, never the grid (src/mapwright/README.md, "Borders with a history").
- **Not yet:** the AI finish, a finer drainage for a region (its brooks are the base lattice's), and hand-drawn mountain art (the stamps are procedural stand-ins).

Known limits of the canvas slices, so they are not mistaken for decisions: one fixed sheet size, which caps the "city" near 7,000 souls; roads that hug rivers closely; no brushing or pinning on the land (the built generator has both); no deserts or ice brushed by hand; compass, trees and the title plate are stand-ins for hand-drawn art from the `/glyph` pipeline.

## Design record: the Atlas is the map

> **Design record: the Atlas is the map (17 Dec 2026).** The Atlas is one full-bleed map with two floating cards: the places and the details of one place. A place opens straight on its map; the Overview and Map tabs are gone (**this reverses #1125 decision 1**). A place without its own map shows the nearest map above it with its pin lit, or offers to put it there when it has no pin; with no map above either, a stand-in world is shown with Roll a map, Upload and Draw beside it, so the screen is never empty. The resolver is: own map, else the nearest map above with the pin lit, else the stand-in. Players get the same screen, read only, showing only what is revealed to them. The place's picture (its arms, sign or front door) stays as a square in the details card: identity, never a map, and neither stands in for the other. Nothing is removed from the Atlas without the maintainer saying so.

Epic #1460. The boards are in `grimoire-designs/atlas-map-first/` (its README lists the frames and the confirmed removals). Built so far: the DM's screen (stage A1, [world-building.md](world-building.md#dm-view)), and the putting of places on it (stage A2: the "not on the map" tray and **Place all** with ghost pins that write nothing until Accept, pinning a place as it is created, the party's flag, a route line with its distance chip, a map icon in the tree, and notice boards captioned with their place; also in world-building.md#dm-view), and rooms and the phone (stage A3: a room opens on its site's plan with the room lit, and below `lg` the details are a bottom sheet over the map; also there). Place all puts a place on the drawn landmark of its name (a landmark's label is tied to it by `Label.ref`; houses carry no names, so they cannot match). The players' screen described above is not built yet; players still have their own Atlas.
