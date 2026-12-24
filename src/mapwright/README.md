# Mapwright

The procedural town and land maker (epic #1456, design 12; the record is in
[cartographer.md](../../context/features/cartographer.md#design-record-mapwright)). A second map maker beside the
Cartographer, not a mode of it. So far this slice is the kernel, the town generator, the land generator, the ink renderer, and the Roll a map screen (with its brush, locks, child-place pins, drawing and, on a town, the battle-map cut) that keeps a town's or a land's map on
its place (what Keep writes is in [world-building.md](../../context/features/world-building.md), "Roll a map").
`public/placeRecipe.ts` is the stored shape (`locations.map_recipe`) and its parser, which rebuilds the recipe field by
field: a new field on `TownRecipe` must be read there or a reopened map loses it.
A place holds a town or a land (`MapRecipe`, told apart by `maker`; `generatorFor` says which a place's tier gets).
Outside the screens of one maker, read it with `parseMapRecipe` and `recipePins`, never the town's parser alone.

`public/types.ts` holds the stored and shared shapes (seed, points, views, strokes, pins, growth time) and
`public/town.ts` the town recipe and model. Outside the slice, the Atlas and campaign import use `public/placeRecipe.ts`, and the Atlas `public/usePlaceMap.ts` and
`public/window.ts`. `public/landmarkSpots.ts` is read by the Atlas's Place all (`AtlasTable.vue`): the landmarks a rolled town names, as picture fractions, so a place with the same name is put on its building; it asks the ink worker's `"landmarks"` output, and a map that is not a rolled town gives none.

## Windows (decision 7)

A child of a land (a region) or a district of a town can store only where it looks:
`map_recipe = { maker: "window", window: { cx, cy, width } }`, in the ancestor's metres. The ancestor is the nearest
one with a rolled and kept map that the same maker draws (`public/window.ts`, `windowHost`); nothing else is stored,
and the database clears a window when its place is moved. A window has no picture of its own: each DM's device draws it
(`public/windowPicture.ts`, cached by what it is drawn from). Its plate says what it is ("District of Ashby"), not
what its ancestor is. A first drawing needs the whole ancestor town, grown (about 2 s for any population) unless this
device has it ("Towns kept on this device", below), so the picture is
also kept on the device (`lib/place/pictureStore.ts`): a reload reads it back; a new build draws afresh, and
signing out drops them all (`public/forgetPictures.ts`, called by `src/forgetAccount.ts`).

**What players see of a window** (story 13). Players never get a recipe, so a shared window is **published**: a DM
device draws it again for players (`public/windowShare.ts`: the plate says only its kind, and no place beneath the
ancestor is lettered, nor the ancestor's own name), uploads it, and writes `shared: { url, host, window, name,
sentence, scale, printed }` into the window's own recipe. `private.shared_window` hands it to players as `map_url`,
with the ancestor's pins inside the frame (`private.window_pins`, the SQL twin of `windowPins`), only while `host` is
still the file name of the ancestor's picture and `window` the frame. So a kept ancestor, a moved window and an end to
sharing take it away at that commit, with no DM device open; the released book is a snapshot, as for every map.
`public/useWindowSharing.ts`, mounted by the DM's Atlas, draws whatever is missing or no longer current
(`isCurrent`), one window at a time, and publishes each state once per session. A draw cancelled by an unshare or a
move does not count; a failure, or a second write that matched no row, waits for the next Atlas visit, sharing again
or coming back online, with one toast. A queued publish stops at sign-out or an account change. A window with a
picture of its own (`map_url`) is not published: players get that picture, its scale and its pins. Numbers too large
or too near zero in a hand-written row show nothing, or skip the pin (`private.bounded_number`). Until a DM device has the Atlas open, players
see the nearest shared map above, or none. A renamed window, a changed unit, or a new place whose name the picture
letters leaves the old picture up until then. A window shared before this existed is published the same way.
The Table screen draws the players' variant itself (`usePlaceMap(place, { audience: "players" })`).

**`public/usePlaceMap.ts` is how a surface reads a place's map.** `usePlaceMap(place)` gives `{ picture, pins, scale }`
and `shown` (the place with `map_url`, `map_pins` and `map_scale` as they are shown) for any place, window or not, and
`writePins`, which writes a window's pins to the ancestor. An Atlas surface takes these and never the columns for
display; writes of a picture still go to the place itself, and a picture of its own replaces the window.
`useWindowHost` says whether a place can be a window, `peekWindow` draws a child window ahead of a zoom into it.

Roll a map on a window opens the ancestor framed on it (`composables/useInkPreview.ts`, `Lens`): marks are kept on
the ancestor, and `?own=1` rolls a map for the place itself instead.

**The handoff, land to town.** A town under a rolled land starts from it: `lib/land/handoff.ts` reads the spot (an
ink worker job, `output: "handoff"`), `lib/place/handoff.ts` puts it in the recipe as `town.site` / `town.land` (the
snapshot at the last Keep) or honours `handoff: "loose"`, and `composables/useTownHandoff.ts` reads it for "Roll a
map" only. Nothing that draws a kept town looks at the land.
A river the land names keeps that name in the town, and where one joins another `lib/ink/confluence.ts` keeps each out of the other's water.

## The paint finish (M3d)

The one thing here that costs credits: an image model paints a kept map through the Cartographer's styler (`style-map`, `subject: "town" | "land"`). Only the picture changes; the recipe, pins and scale stay the plan's.

- `lib/ink` draws two extra PNG plates (`plate: "bare" | "lettering"` on a render job) on layers of their own, so the screen's cached layers are untouched and a drawn map is byte-identical.
- `lib/paint/` fits the bare plate to the provider (`cartographer/public/lib/styleFit`), cuts the answer back to the sheet, lights the painting under the names (`lib/ink/paintedNames.ts` says which get a patch and which are small), lays the lettering over it and keeps the generated-by-AI mark (the canvas drops XMP, so it is written again with `edited: true`).
- `composables/usePaintMap.ts` holds every paid painting until one is accepted or all are left; a failed accept or retry never loses them. It reads the row before each paid call, and a painting the place can no longer take is saved as a file.
- `public/painting.ts`: `planKey` decides whether a painting still shows its plan, lettering (units, title) included. Every recipe field is listed there as part of the plan or not, so a new field fails the typecheck until someone says which.
- `useKeepMap` never drops a painting without asking (`KeepRequest.painted`).

## Watching a town grow

On a first open and a reroll the screen sketches the town while the worker makes it: the land, the great roads, the
lanes, a village's houses, the town's. `lib/town/growth.ts` is told by the generator as each is made (a side
channel: the model is the same with or without it), the worker posts it, and `lib/ink/sketch.ts` draws it on the
page in a few milliseconds, so growth never waits for drawing. The stages follow the order the town is made, not its
population: a house has no date until nearly the end. A window, a redraw of a town already held or read from the
device, and a land do not
play it.

## Towns kept on this device

A grown town is kept on the device (`lib/place/townStore.ts`), so reopening it, or drawing a window on it, reads it
back (about 0.1 s) and does not grow it again. The ink worker reads and writes it, so the model never crosses threads,
and stores it after the picture's reply has gone out. It is kept by what it grows from, keys sorted so that the recipe the database gives back is the same one (the recipe without
population, cut pins and the town's name, which only its title label carries: `relabelTown` in `lib/town/names.ts`)
and by build, so two districts and their town are one model. At most `KEPT_TOWNS` (6) are held, gzipped, oldest
first out. It follows the picture store's rules: never the record, nothing kept in a development build, a store that
fails only costs the growing, and `forgetKeptPictures` drops the towns at sign-out (a sign-out count in its own cache
stops a town grown across one from being kept). A reopen from the device does not play the growth.

## Space and detail

- Metres from the recipe's own origin (the sheet's centre), x east, y south, for town and land alike. A child
  place's window is a `View` (centre and width) in the ancestor's coordinates.
- Level of detail is an integer `lod`: a sample every 2^lod m, on nodes at multiples of that from the origin
  (`lib/lattice.ts`). Noise is built like midpoint displacement (`lib/noise.ts`): octave j gives the nodes new at
  level j a value of their own and adds exactly 0 on the coarser level's nodes, so a level's nodes keep their
  value at every finer level. Between those nodes a coarse level is off by at most `Terrain.residual(lod)`.
- A view never enters a computation that makes structure.

## Tests

- `*.deep.test.ts` grows whole towns and lands: minutes of work, so `npm test` and CI skip it.
- Any change under `src/mapwright` runs `npm run test:maps` before it is pushed.

## What must stay true

- **Randomness is keyed by (seed, stage, x, y, extra)** (`lib/hash.ts`), never drawn in sequence. Renaming a
  stage redraws every map.
- **Precedence is brush, pins, sliders, seed** (`lib/terrain.ts`), so everything the seed proposes is worked out
  *before* the pins and strokes run. A generator that proposes more (climate, a continent's outline, a valley)
  passes `compileTerrain(spec, propose)`, and features it proposes as strokes (a town's river) go in
  `spec.proposed`. Added on top of `Terrain.at()` it would outrank the brush.
- **A proposal may be any function of one point**: of a finished noise sum, min, max, lerp, a remap, a ridge.
  Never of neighbouring samples, and never a domain warp or a per-octave fold, which move an octave's zeros off
  the nodes.
- **Same bits on every machine.** `lib/` and `public/` use `+ - * /`, `Math.sqrt` (every engine rounds it
  exactly), the rounding and integer functions, `lib/trig.ts` for angles and `lib/transcendental.ts` for exp, ln,
  pow and hypot. No other transcendental, `**`, `Math.random`, clock or locale. `lib/determinism.test.ts` scans for them and pins the output.

## Using it

- A `Stroke` is one brush shape of several pen paths: the union for an area, one run after another for a river.
  A later mark wins, in the ground and in the courses alike.
- `compileTerrain(spec, propose?)` gives point samples and windows. River strokes come back as `courses`, in
  pieces where a higher-ranking mark painted over them.
- `findPath` routes over a `CostField` on the whole lattice; `within` is the sheet and is required.
- `terrainCost(terrain, spec, lod)` is the cost as data: slope, water (rivers are seen even when narrower than a
  step), ground kinds, and overlay lines that make a road cheaper or a wall impassable. A generator wraps it for
  its own rules.
- `flood(request)` spreads from many seeds over a finite lattice: drainage and flow, or realm borders.
- `createKernelClient()` runs window and path jobs in a worker. A proposal is a function and cannot cross, so a
  generator that has one runs its own job. There is no cancel; drop a stale reply.

## The town generator (`lib/town/`)

`generateTown(recipe)` (`generate.ts`) returns the whole history of a town as plain data; `view.ts` cuts the
moment a population shows (`townAt`, `sheetFor`, `roadRunsAt`). About 3 s and 14 MB of JSON for a fully grown
city of 50,000 souls (about 7,600 dwellings; measured in node, 15 recipes), before: 1 s and 7 MB at 20,000 souls.
Every length in the model is rounded to a centimetre (`generate.ts`, a pass over the finished model that spares
dates, angles, and any number the DM put there in a pin or a lock); nothing of it is stored.

- **It never reads `recipe.population`.** So growing cannot move anything.
- **Two clocks.** Stages work in raw time, which is spatial (when the town's edge gets there). `clock.ts` turns it
  into `born` once, by ranking the houses: `born` is the same population for every town, 20,000 souls at 1 and 50,000
  at `MAX_BORN` (1.3, `params.ts`); anything later than that is `NEVER`, and nothing compares a date against a bare 1.
- **Roads carry their dates per vertex** (`since`). The great roads climb to avenue; every other road gets at most
  one class more than it was laid with. An upgrade changes the class, never the line (the maintainer, 16 Dec 2026).
- **Locks are laid over the finished town** (`locks.ts`, `lockBlock`, `layLocks`). A lock holds everything inside its
  ring: blocks, lots, houses, road stretches, landmarks, squares and trees. The town grows exactly as if there were no
  locks and the locks are laid on afterwards, so a lock taken from a model gives that model back (`lockedTown.test.ts`
  compares the whole model) and nothing outside it moves. Walls, water and landmarks keep out of locked things.
  A lock also holds the label texts of what it holds (`names`, by label id: its landmarks, squares and every street
  way with a stretch in the ring; applied over generated text and under the DM's `recipe.names`, and a generated way
  never takes a stem a lock introduced) and the wall pieces in or cut by its ring (`walls`, clipped at the ring with
  their gates and towers; a wall of another kind or date, or of a ring the town lacks, stands as a wall of its own).
  A generated landmark or square the lock does not hold is dropped from inside the ring.
- **Wall rings** (`WALL_RINGS`): as many as growth earns, each its own era, earlier rings kept as inner walls. A ring
  is a palisade below town size and stone from there. A gate pin bends the ring through it, or says `gate-unmet`.
- A pin beside a great road bends it round the pin's ground; only when that fails is the road routed afresh.
- `generateTown` is pure and JSON both ways; the screen runs it inside the ink worker (`lib/ink/inkJobs.ts`), which keeps
  the model while only the population changes.

## The brush

`composables/useMapBrush.ts` holds the gesture rules and `lib/brush/` the pure parts (screen point to metres, what an
edit does to the recipe's strokes and, on a town, its `scars`). `components/MapBrushLayer.vue` is the pane over the canvas and
`components/MapBrushBar.vue` the toolbar and its keys (`[` `]`, Ctrl/Cmd+Z, Delete, Escape, through `useHotkeys`).
An edit goes into the recipe being tried and the town is redrawn; nothing is stored until Keep, and Undo is the
screen session's own.
While the brush is out the sheet keeps its framing (`useTownPreview`), or a river that re-sites the town would move the
map under the pointer. Putting the brush away frames on the town again, which can leave far paint off the sheet.

A cliff's high ground is on the left of the way it was drawn (`lib/strokes.ts`). A river is turned to run downhill
by `lib/terrain.ts` whichever way it was drawn; the recipe keeps it as drawn.

A town of hills or mountains also has cliffs nobody painted (`lib/town/crags.ts`, "crags"): derived from the heights,
carried on the model and never in the recipe. Routing, the keep and the ink treat them as brushed cliffs. Its roads pay
for steep grades (`lib/town/routes.ts`) and `lib/ink/inkClimbs.ts` draws their treads and retaining walls.

A town with the sea or a handed lake within reach builds its docks there (`lib/town/harbour.ts`): landing, quay, then a
mole, as it grows. No stage of it is drawn before a house stands within 150 m, a landing only on the market's side of the river; a shore the town never builds beside gets no port, and the town is grown with its docks on the river. The roll screen's starting points (`lib/place/startingPoints.ts`) only write `land` and `site.rivers`.

## Locks and places on the screen

`composables/useMapLocks.ts` and `composables/usePlacePins.ts` hold the gesture rules; `components/MapMarksLayer.vue`
is their pane over the canvas, `MapToolBar.vue` picks one of Paint, Lock, Places, Draw and Cut (a land has Paint, Lock and Places). On a town, a lock is a ring the DM draws
(`lib/lock/lockRing.ts` hands it to `lockBlock` as a block's ring) and is taken by the drawing worker, which holds the
model (an ink job with `output: "lock"`). Two locks may not overlap, and one the column cannot store is refused. A land's lock holds a stretch of border instead ("Borders with a history", below); `useMapLocks` is generic over the ring (`RingLock`) and each maker passes its own take, ring rule (`TOWN_RING`, `LAND_RING`) and words (`MapLockBar`, `LockCopy`).
A pin always stands for a child place (`lib/place/pins.ts`; the places a land invented are never pins, they are `LandEdit`s, below): placed or moved here it is a `TownRecipe.pins` entry of
kind `place`, in metres, and Keep writes it to `map_pins` as a fraction of the new sheet; a new pin is hidden from
players unless the whole party may see its place. A pin the Atlas put on the picture is carried as before until the DM
moves it here. A pin dragged or removed in the Atlas is followed when the map is reopened (`reconciledPins`), read
through the recipe's `keptView`, never through today's framing: the recipe's metres are the truth. Neither locks nor
pins are drawn into the kept picture. On screen a pin's name is lettered at the sheet's scale (never under 9 px) and
moved until it covers no dot and no other name (`lib/place/pinLabels.ts`). A lock is only taken while the picture on screen is the current recipe's.

**Make this a place** (#1456, decision 8). With Places on and no place chosen, a tap asks the drawing worker what stands
there (an ink job with `output: "hit"`, `lib/ink/townHit.ts`); `components/MapMakePlace.vue` fills it in and
`usePlacePins` holds it as a draft, in the same Undo history as the pins. `lib/place/madePlace.ts` has the rules (the
parent, the rolled name, what Keep creates) and `useKeepMap` creates the places before it writes the map that pins
them. A made landmark is a recipe pin of its kind, and `lib/ink/unnamedPlaces.ts` leaves its name off the sheet: the
kept picture is what players see. A made house is a recipe pin of kind `house` carrying its building
(`public/pinHouse.ts`, filled in by `lib/ink/townHit.ts`), so it stands through a Reroll and every slider; that pin is
never dragged, a tap on a held house chooses its place, and `pinNote` words why the town left one out.

**No child place is lettered** (#1460). The screens pass the names of the map's child places, pinned or not, revealed
or not, to every drawing (`InkOptions.unlettered`, matched by `public/nameKey.ts`): the kept picture, a town's battle-map
cut, and a land's names too. Keep records what the picture did letter (`printed` on the recipe), so the Atlas can tell
the DM that a place the party has not been shown is named on a picture kept earlier (`public/printedNames.ts`,
`components/locations/map/MapPinNote.vue`). A town kept before the record is laid out again in the worker (output
`"names"`); a land kept before it cannot be checked. A window as the DM sees it letters everything; the players' picture of it letters no place beneath the ancestor ("What players see of a window").

**Cut a battle map** (#1456 story 17). `composables/useMapCut.ts` holds the frame's gestures, `components/MapCutLayer.vue`
draws it and `components/MapCutBar.vue` is its card. `composables/useCutSession.ts` is the screen's side: the parent
(by the frame's centre), the rolled name (`lib/cut/cutNames.ts`), the close-up's bitmap (it owns and closes it) and the
cuts waiting for Keep, which are made places with `cut: { squares, mapId, rooms }` and a recipe pin of kind `cut` (never
dragged, and left out of what grows the town). `lib/cut/cutTown.ts` turns the square into a `SiteCut` (ink jobs with
`output: "cut"`), and `useKeepMap` takes every cut before it uploads, then writes each battle map before its place.
Only the buildings the DM picks become rooms (`components/MapCutPick.vue`, between "Cut it" and the cut; landmarks numbered first, a ruin with walls on the cut pickable (`ruined`: it draws no floor, its room is the footprint); none picked by
default). Their place and region ids are minted with the cut (`CutRoom`), so a Keep tried again rewrites; after the
cut's place, `useKeepMap` writes each room as a child place and a bound `space` region over the found room that is that
building (`cutRoomShapes`). The drawing is marked `layers.roomsOnAsk`, so publishing it creates no room. A battle map letters only the landmarks, where the name fits its square legibly (measured, `src/cartographer/lib/annotationFit.ts`). A ruined house comes across as broken walls with no door and a fallen wall tower does not come across.

## Drawing by hand

`composables/useMapDraw.ts` holds the gestures for the DM's own roads, walls, bridges and districts (`TownRecipe.drawn`,
contract in `public/types.ts`, limits in `public/drawnLimits.ts`); `lib/draw/drawnEdit.ts` holds what may be made
(a bridge stands on dry land at both ends and goes over water, which the render answer carries as `water`).
The panel has two modes, as the brush does: New shape draws (a road or bridge starting or ending on a road joins it),
Select picks, moves and deletes. A bridge is checked against every new picture's water; one the water has left is
marked and kept for the DM to move or delete. `components/MapDrawLayer.vue` lays the drawing over the canvas in the
map's hand. The generator reads `drawn` and draws it into the picture, so the overlay shows only while Draw is out,
save a stranded bridge, which always shows.

## The land generator (`lib/land/`)

`generateLand(recipe)` (`generate.ts`) returns a `LandModel` (`public/land.ts`): a `LandGrid` over the whole sheet at lod 11 (height, ridge, warmth, wetness, biome, cover, shore, realm, edge), coast, soundings, rivers and brooks, lakes, named features, settlements, roads, borders, realms, passes and ruins, and a `history` of the borders when `contested` is above 0. Typed arrays, so structured-clone safe but not JSON. About 500 ms in node for seed 7 (19 Dec 2026); `lod` one coarser, for a drag, about 80 ms. Stages, in order: `landGround` and `groundOf` (the seed's continent as one proposal to `compileTerrain`, so the brush outranks it), `breakStraights`, `breach` (which drains), `riversOf` and `lakesOf`, `coastOf`/`shoalsOf`, `featuresOf`, pins, passes, `settle`, `roads`, `realms`, and then, when `contested` is above 0 and the grid is the base one (never a draft), `cellsOf`, `heldBy` and `historyOf`.

- **It never reads `recipe.growth`.** `landAt(model, growth)` (`eras.ts`) chooses what exists by then; coast, rivers and the grid never change.
- **Climate is generated**: warmth and wetness (`climate.ts`) colour the ground (`biomeOf`) and decide woods, firs and jungle; a `desert` or `ice` stroke overrides them.
- **A pin is placed first** and generated sites keep clear of it; a pin on water is nudged to land within four nodes, else kept where it was put and marked `isolated`. A `ruin` is never a settlement.
- **The region** is `landDetail(model, recipe, view)`: hamlets, tracks, fields and finer brooks from one continuous rule of the view's width. It refines the grid with `groundOf` at a finer lod. The thresholds are in `detailParams.ts`.
- **Every view shapes the base's lines** (`lib/land/regionShape.ts`): rounded corners, angled confluences and one position-keyed warp for rivers, lakes, roads, borders and the coast, so they stay joined. `regionModel(model)` is the land as drawn, read by the sheet, `landDetail` and the town handoff; the whole land's coast and fill come off `lib/land/drawnGrid.ts`. Read or draw a line through these, never off the base model, or it drifts from the rest. Lines reach the pen thinned (`lib/ink/land/penSpacing.ts`); a column parallel to a line's points (a river's `flow`, a road's `since`) is thinned with it.
- **Names** (`names.ts`) are keyed by lattice position and unique per kind.
- The land's drawing is `lib/ink/land/` (`buildLandScene`, same `InkScene` as a town's); the worker runs it as a `LandRenderJob` (`lib/ink/land/landJobs.ts`), the bench is `/dev/mapwright?maker=land` (params in `views/devQuery.ts`: `maker`, `landmass`, `broken`, `settled`, `rugged`, `wet`, `wooded`, `realms`, `decline`, `cause`, `climate`, `contested`, `growth`, `zoning`, `strokes`, `pins`, `view`). `public/landRecipe.ts` reads a stored land.
- **Water.** Only water joined to the sheet's rim is sea (`ocean.ts`). The drainage (`rivers.ts`, a four-way flood) keeps a lake (`lakes.ts`) only for a bowl deep and broad enough, within a share of the land, or one holding standing water; `breach.ts` cuts every other bowl's way out into the heights. A bowl over `LAKE_HUGE` is a terminal lake of its lowest nodes. Lakes have island rings, and large ones a name. Every stream ends at the sea, in a lake or on another stream. A river through lakes is one river to its name and its lettering (`stems.ts`). Settlements, roads and realms treat lakes as water (`lakesAsWater`); the sea's coast and ground wash are not drawn inside one.
- **Known limits.** A region brook near a cliff mouth can read as climbing; a coast can still run near a straight line for about 31 km; lakes are more numerous than frame 07 draws (about 20 to 35 a land, 2.5 to 3.5% of it); brooks in a region are the base lattice's tributaries, not a finer drainage; a realm's name can be set smaller than its neighbours' to clear the mountains; villages are named only from about a 450 km view and nearer; mountains in a region window read dense.

**Dials and edits (M2b, 21 Dec 2026; epic #1456).**

- **The recipe** (`LandRecipe`, `public/land.ts`) has `settled`, `rugged`, `wet`, `wooded` (0 to 1, default 0.5 each), `realms` (integer 1 to 5, default `DEFAULT_REALMS` 3), `edits` (`LandEdit[]`, default `[]`), `contested` (0 to 1, default `DEFAULT_CONTESTED` 0; a new land starts at `NEW_LAND_CONTESTED` 0.5) and `holds` (`LandHold[]`, default `[]`). A stored recipe lacking any of them rolls exactly the land it rolled before: every default makes the generator's numbers identical (`determinism.deep.test.ts` pins `PINNED_LAND_7`/`_11` at default). `LandMapRecipe` (`public/landRecipe.ts`) also has `decline` (default `none`) and `declineCause?`, ink only like the town's and never in the model (`DECLINE_CAUSES` is `frost`, `fire` or `flood`; a land has no painted scars).
- **`dialsOf(recipe)`** (`lib/land/params.ts`) is the one resolver: `{ people, ridge, rain, lakes, woodShift, realms, contest }`. Each factor is written `1 + (v - 0.5) * k` (or a shift `(v - 0.5) * k`), so at the middle it is exactly 1 or 0 and the land is bit-identical; never a lerp that ends at the default. `people` is `1 - (1 - 2s) * 0.85` below the middle and `1 + (2s - 1)` above; `ridge` and `rain` k 1.6, `lakes` k 1.8, `woodShift` k 0.24. `NEUTRAL_DIALS` is the default's.
- **Settled** scales the counts (`countOf` in `settle.ts` rounds `count * scale * people`; a tier's `apart` is divided by the square root of people; the capital stays one; hamlets in `detailHamlets` scale too). Below the default `sites.ts` also takes `SPARSE_COST * SPARSE[biome] * (1 - people)` off a site's score: the cost applies only below the default (exactly zero at it), so grass and river valleys stay dense and ice, sand, tundra and taiga empty first; Settled scales the density the sites already score and never flattens it.
- **Children first.** Pins that stand for a place of the campaign (`locationId`, tier 1) and city pins come off the invented count of their tier (towns, then villages), never below 0 (`Standing` in `settle.ts`).
- **Rugged** multiplies the mountains (`ground.ts`: power * inland * strength * ridge), so the coast does not move. **Wet** multiplies the rain `drain` gathers (`rainOf` in `rivers.ts`; breach and `detailBrooks` pass the same) and `LAKE_SHARE`; climate wetness is untouched, so biomes do not move. **Wooded** shifts the wetness a wood needs (`biome.ts`).
- **Realms is a ceiling, for cities only** (`seatsOf(settlements, dials)` in `realms.ts`). Seats are the capitals (capped at the ceiling; more pinned capitals than that no longer all hold a realm), then the farthest cities; with no capital the highest city seats. No city, no realm. Realms run after roads, so only realms, borders and `settlement.realm` change. The panel has five realm tones (`landGroundWash.ts`; the first four are as they were) and a sixth, slate blue, for a realm that is gone.
- **Edits** (`LandEdit { of, gone?, name?, tier?, at? }`; `lib/land/edits.ts`, `applyEdits`, run in `generate.ts` between `settle` and the roads and realms). `of` is a generated id: `s-<ix>-<iy>` settlement, `p-` pass, `r-` ruin (the lattice node). Why not pins (decision 7, 21 Dec 2026): a pin stands for a child place and outranks the generator; an invented place is the generator's, so a separate list that patches it keeps the two apart and lets `settle` stay ignorant of it. `settle` is never told of edits, so the selection, and every id, is what it is with none. `gone` removes the thing, matched by id or by the same kind within one lattice node (a slider shifts a site by a node and it must not regrow beside the hole); a pin's own mark stays. `name`, `tier` and `at` patch it (id, born and site kept); an `of` not generated this roll is appended from the snapshot, so edits survive a reroll of the seed. A moved or appended place on water is nudged with `nearestLand`; with none in reach a moved place stays where it stood and an appended one is left out of the model (kept in the recipe). A tier 3 an edit brought while another capital stands is demoted to 2 in the model. Passes and ruins get ids on demand (`passId`, `ruinId`); only an edited one carries `of`, so an unedited land's digests do not move. `roads` and pass reach get the edited passes. `parseLandEdits` (`public/landRecipe.ts`) bounds the list (500 entries, first per `of`, `gone` strips the rest, name 1 to 80 characters, tier 0 to 3 for settlements). `inventedMarks(model)` lists what the Places tool may touch. **Reroll** drops `gone` edits (on a new seed an id names another place) and every hold, and keeps the rest (`useLandPreview.reroll`).
- **Places tool on a land** (`usePlacePins` with `marks`, `edits`, `commitEdits`; `MapMarksLayer`, `MapPlacesBar`): invented places are hollow rings (a pin is a filled dot), chosen, dragged, renamed in the name box and taken off with **Take off**, in the same Undo history as the pins. They are absent in a draft, and the edit is a `LandEdit`, never a pin.
- **Decline in ink** (`lib/ink/land/landSettlements.ts`): `falls(decline, id, resistance)` from `lib/ink/decline.ts`, by id hash, never seed order. The capital and realm seats resist 1, cities 0.6, the rest 0; a share of the ordinary settlements falls (waning 20%, ruined 62%, abandoned 92%). A fallen one is drawn with the ruin glyph and an italic label, never moved into `model.ruins`; Frost adds snow (`declineFrost.ts` `driftDiscs`, the mood's snow pigment). Fire and flood pick by place instead (`landHarm.ts`, drawn by `landHarmDraw.ts`): burned woods, fields and villages; broad water over low valleys and coastal plains with woods and drowned fields standing in it, seats never. `LandInkOptions` carries `decline` and `cause`.
- **Panel order** (`LandMapPanel.vue`): Land mass, Settled, year, Decline and Cause (`DeclineRows.vue`, shared with the town's `MapYearControls`), Terrain (an `AccordionSection`, shut unless one of its four is off default: Broken up, Rugged, Wet, Wooded), Look, Realms (the count), Contested (`Quiet borders` to `Fought over`) and Borders (the zoning drawing row), Units.

**Borders with a history (M3c, 22 Dec 2026; epic #1456).**

- **Today is the end of the story.** Today's realms, names and border lines are the same at every `contested`; the history is how they came to lie there, and the Year slider only picks a moment of it. Nothing of it is stored: it is built with the land from the recipe. At 0 there is no `history`.
- **Cells** (`cells.ts`): the land round each realm seat and each further settlement a march apart (`CELL_APART`, at most `MAX_CELLS`), by one more flood with the realm flood's costs (`stepCost`), held inside today's borders, so a cell's edge follows ridges and rivers and none straddles a border of today.
- **The story** (`story.ts`, `storyOf`) is written backwards over the cells: each cell's last holder is its realm of today. Realms start as the land round their seat and take a ring of cells at a time, so land between them is unclaimed. A land has at most one split and at most one fall (the fallen realm has its own name and tone), and up to six takes and disputes, more the higher `contested` is, ranked toward fronts with a river or a pass (mountains count against). Changes fall on a 32nd of the years (`tick`), so no state is a blink. A realm is never cut: each state is checked over the cell graph (`inOnePiece`) and a split, fall or take that fails is passed over. A cell is one body (`cells.ts` `gather`), and cells are neighbours only where their bodies touch. A strip (`LandStrip`) is hatched from shortly before a take until a while after, and a dispute's stays to today. All randomness is keyed by lattice position.
- **Forts** (`forts.ts`) stand on the line fought over, by a road, pass or crossing where there is one; they are named (`fortName`), never move, and the one on a fallen realm's front later falls to ruin. Nothing is routed to them.
- **The model** (`history.ts`, `LandHistory`): `moments` and one `owners` row per moment, the strips, forts, events and every realm that ever was (`LandRealmSpan`). `model.borders` holds today's lines first, with the same ids and points as without a history, then the earlier ones, each with `born` and `until`.
- **Read a realm through `realmEra(model, growth)`** (`eras.ts`), never `grid.realm`, `grid.edge` or `model.realms` for a year: it gives that year's holder per node, edge, realms and tone, and at the last moment the model's own arrays (the last few states are kept). `landAt` gives the borders standing that year and each settlement the realm holding it then.
- **Holds** (`holds.ts`, `LandHold { id, ring }`, at most `MAX_HOLDS` 24, parsed in `public/landRecipe.ts`). A ring catches today's border within `HOLD_SLOP` (3 km) of it (one that catches none after a slider is kept, and `MapLockBar` says so from the empty `held` lines), and holds the whole stretch between the two cells of each segment caught: that line never moves and is never disputed. The Lock takes one through an ink job with `output: "hold"`, which only says whether a border runs through the ring; a render answers `held`, the stretches as drawn, which `MapMarksLayer` shows while the Lock is in hand. Sliders keep holds, Reroll drops them, and there is Undo and no Redo, as with every Mapwright tool.
- **Ink** (`lib/ink/land/landHistory.ts`): the hatch is pen strokes along the contour in a strip by the fought line, never a fill; names are lettered first and `placeForts` fits the forts round them (a fort's name gives way, then its mark shifts or is left out), the strokes keep off the letters, forts fall with the land's decline, and a year with other holders (`looksBack`) draws borders, colour and realm names stronger; zoning `off` shows neither. A frontier with unclaimed land is the dotted line alone, fainter, with no band.

## Not here yet

A mountain channel.

## Drawing

The ink renderer (`lib/ink/`) turns a town at a moment into a display list and plays it on a canvas;
`public/ink.ts` holds what a caller may choose (hand, paint, culture, mood, units, pins). The mood is `light` (day, dusk, night), `season` and `water` (water, ice,
lava), stored on the recipe beside hand and paint; it changes the drawing, never the map, and a recipe without one draws
as day, summer, water, exactly as before (`lib/ink/moods.ts` is the one place a colour a mood changes comes from;
`inkLights.ts` lights the windows and lamps).
The builders' culture (`CULTURES`: human, dwarven, elven, halfling) is a fourth recipe field beside them: it changes the lettering faces, the frame, compass and scale bar (`furnitureCulture*.ts`) and the buildings (`cultureBuildings.ts`, `cultureStanding.ts`, `cultureYard.ts`), never the layout yet (`GENERATOR_CULTURE_HOOK` names where the generator will read it). A recipe without one is human and draws exactly as before (pinned by digests). These are builders, not game species: no link to library species.
The year on the map (`lib/townYears.ts`, `components/MapYearControls.vue`) is a way of looking, not a second town (in a calendar with less than 100 years behind today both makers say "years ago", `youngCalendar`): `momentAt` gives the population and decline of a year, `useTownPreview.look` draws it on screen only, and Keep, Lock and Places always read today. Only `founded`, `growth` and `declineSince` are stored. Both makers share the slider (`components/YearSlider.vue`), the tool in hand and the year looked at (`composables/useRollTools.ts`) and what `RollShell` is told (`useRollSession`'s `frame`).

The decline (`DECLINES`: none, waning, ruined, abandoned) is a fifth: `lib/ink/decline.ts` is the one place that says what has fallen (`falls`, a hash of the thing's id or place and never the recipe's seed; `landmarkFalls` for the last to go; `towerFalls`, one decision per tower read by every hand; the souls left after decline are `soulsSaid` in `lib/townYears.ts`, read by the title plate and the Year readout; and the shares, resistances, road fade and holds that go with them), and `declineBuildings.ts` and `declineLand.ts` draw the shells, the broken walls, bridges and roads and the overgrowth. `none` is the drawing before decline existed, pinned by digests. `GENERATOR_DECLINE_HOOK` marks where the generator will later choose what falls first; the dev queries are `decline` and `cause`.

A decline has a **cause** (story 16, 18 Dec 2026): `declineCause?: DeclineCause` on the town recipe (`TownMapRecipe`; `DECLINE_CAUSES = ["frost", "fire", "flood"]` in `public/ink.ts`). Absent is no cause, and the drawing is the plain decline op for op. The parser keeps a known value and leaves the field out otherwise; only waning, ruined and abandoned take a cause, and a recipe with decline `none` keeps the field and draws nothing from it. The Year control and Since year carry it: `momentAt(year, line, peak, decline, cause)` returns the cause only from the year the decline began, so looking back to before the cold shows the town whole. The screen's Cause control writes `declineCause` through the recipe; the preview reads `of.declineCause` for today and `then.cause` for a year looked at (`useTownPreview`). Ink takes it as `InkOptions.cause`, and every layer asks `causeOf`/`fallsAt` in `lib/ink/decline.ts`, never the recipe. Frost weights which things fall by their reach from the town's heart (the keep, else the middle of the houses; `lib/ink/declineCore.ts`), so the outskirts empty first and the core huddles, deterministic per id and about the same share town-wide as the plain step; the title plate string is `lib/ink/plateLine.ts`. Frost draws snow where the plain decline draws green (`lib/ink/declineFrost.ts`: shells and roofs under caps and drifts, fallow fields under snow, scrub as hummocks, trees frosted, faded roads drifted over; walls, bridges, fields, scrub and roads weigh by reach too) and freezes all open water (`lib/ink/frostWater.ts`: waning leaves dark leads, ruined and abandoned freeze solid). Winter plus frost lies deeper than either; landmarks and towers stay plain and fall last.

**Fire and flood** (M3b) pick by place, not by weighting the hash. `lib/ink/harm.ts` (`harmOf`) builds `Harm` from the whole model at the year shown, never the culled town, and only when the cause is fire or flood or a scar is painted, so every other drawing is op for op as before. `harmFire.ts` is a cheapest-first spread over the height lattice from a seat picked by a fixed seed (houses carry it; water, avenues, market squares and stone walls slow it; a painted burn adds to it and never moves it); `harmFlood.ts` is the rise each place needs above its bank (hollows where no water is near); `harmGrid.ts` is the shared lattice and rings; `harmScars.ts` finds the nearest paint. `hurtOf` (`decline.ts`) says what became of a house (burned, scorched, drowned, awash); the share hurt matches the plain step's, and `rest` fells what is left elsewhere. The marks are `declineFire.ts`, `declineAsh.ts`, `declineSmoke.ts` and `declineFlood.ts`. **Painted scars** (`recipe.scars`, `TOWN_SCARS`) are read only by ink: every job's recipe is `recipe.town`, so the generator, `modelKey`, locks and hits cannot see them. `lib/brush/scars.ts` joins and splits the brush's one list.

**Known limits (accepted).** An elven town costs about 11% more ink time than a human one at 50,000 souls (surveyor); at 20,000 souls a culture can still lose one or two districts a human map keeps (seed 11), because the seven-district cap picks a different seven; and the monk's elevation draws a fallen tower as a gap, not a stump.

**The bench** is `/dev/mapwright` (dev and preview builds, no sign-in). Every control is a query parameter, so an
address is a picture: `seed`, `pop`, `order` (`auto` or 0 to 1), `sprawl`, `fort`, `green`, `hand`, `paint`, `culture`, `decline`,
`light`, `season`, `water`, `units`, `ratio`, `labels=0`, `furniture=0`, `bare=1` (the map alone) and `grid=hands|sizes` (a contact sheet).
Only what differs from the default is written back (`views/devQuery.ts`). `view=cx,cy,width` (metres)
frames a part of the map instead of the generator's own sheet.

For a headless browser: each canvas has `data-ready="true"` once drawn and `data-render` counts finished
drawings; `window.__mapwright` offers `ready()`, `png(ratio?)` (a data URL), `timings` (milliseconds per phase)
and `result` (the last answer).

**Rules the drawing keeps.** `buildScene` is pure; `renderScene` plays it, in a worker on an `OffscreenCanvas`.
A hand never changes the map, a paint never changes linework, a mood never changes either, placed labels never overlap. Weights are in sheet
units (1600 across), not metres. Avenue and street names are lettered along their curve (on the road when it is wide enough for the letters, tracked out along a long stretch), lane and track names straight, and a name that will not fit is dropped, never squashed. What appears at which zoom is decided by `labels.ts` (`streetRules`) and
`monkSelect.ts` (`monkLevel`). Monk draws elder houses only in a big town (`monkSelect.ts`) and washes
the plan of the rest, every house in view being either standing or washed. How thin the elders stand follows the
number of houses the town holds at t (`dwellingBorn`), never the view width, in fine nested steps, so a slider that
grows the town only ever drops a house, a few at a time, and never brings one back. Where an elder does not fit between
its streets (the walled core), the next oldest house close by that does stands in, drawn smaller if need be. Furniture is procedural stand-in art behind `furniture.ts`, for the hand-drawn glyphs to
replace. Nothing narrows a wall to a population: `Wall.kind` decides palisade or stone.

**Scale decides the weight, never the population.** The sheet scale (`sheet.k`, units per metre) is what a rule keys
on, so the same drawing follows whatever framing `sheetFor` chose. `cityness(k)` (`lib/ink/hands.ts`) is 1 at
a city's height and 0 from village height: roofs, walls and streets are weighted by it.
Roofs may swell a sixth at most, or they grow over the street fills and a 50,000 city turns to noise.
Monk stands fewer, larger houses per block and keeps them off streets, avenues and every wall ring. Woods are
massed crowns (`inkWoods.ts`) for every hand, one stamp for the lone and orchard trees (`inkTrees.ts`).

**Time**, one sheet in a browser on the maintainer's laptop (17 Dec 2026), seed 7, watercolour. Generating the
model takes 2.7 to 2.9 s at 20,000 and 50,000 souls. Drawing on top at pixel ratio 1: 0.5 s at 20,000 and 0.85 to
1.25 s at 50,000 (Monk the quickest, Surveyor the slowest); at ratio 2: 0.9 to 1.05 s and 1.5 to 1.75 s, the extra
being lettering. The whole page, model and drawing, is 3.1 to 4.5 s.
`scripts/mapwright-time.ts` times the generator alone and prints a digest of each model, so a speed change shows that
no map moved. On 22 Dec 2026 a round of cheap wins took 5 to 7% off it. With the town kept on the device (production
build, same laptop), a district window's first draw went from 2.6 s to 0.9 s and a reopen of the roll screen from
2.4 s to 0.85 s; the stored town is 4.2 MB.
