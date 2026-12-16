# Dungeon Craft: Traps, Puzzles, Roll/Loot Tables & Dungeon Features

## Overview

Dungeon Craft is a three-tab hub at `/dungeon-craft` (description "Traps, puzzles and dungeon features") for dungeon and encounter prep. Until #1437 n3 it had seven tabs; **Roll Tables**, **Loot Tables**, **Notice Boards** and **Cartographer** moved out (see "Where the other tabs went" below). The tabs are:

| Tab label   | Route prefix        | Purpose                                                      |
| ----------- | ------------------- | ------------------------------------------------------------ |
| Features    | `/dungeon-features` | Secret doors, hidden passages, treasure caches, moving walls |
| Traproom    | `/traps`            | Mechanical, magical, hybrid and environmental traps          |
| Enigmarium  | `/puzzles`          | Puzzle rooms with tiered hints and player-share              |

Every tab has a **text search** field and at least one **type/filter** selector. All three tabs (Features, Traps, Puzzles) open on the **Dungeon Craft library** as well as the DM's own entries (see below). The Puzzles tab adds a **Generate** button that opens an AI-assisted puzzle generator panel.

---

## The Dungeon Craft library (#1060)

Until 14 Oct 2026 Dungeon Craft was the one prep area with nothing shared to offer. The tabs opened empty until a DM pressed **Populate Examples**, which copied hard-coded templates (`src/data/*Templates.ts`) into that DM's own rows: a private copy with no art, which no later fix to a template could reach. The library replaced it; the button, the `usePopulate*` composables and the template files are gone.

**Tables.** `library_traps`, `library_dungeon_features`, `library_puzzles`, `library_roll_tables` (migration `20261014070034`; rows in `20261014070420`). Each mirrors the content columns of its owned table, column for column and type for type, so a copy is a straight copy. Text slug ids (`grimoire_hidden_pit`), select for everyone, writes admin-only. No `ruleset`: a trap's DCs and damage read the same in both editions. Text fields hold plain strings, which `RichTextViewer` renders as it does Tiptap JSON. The first set: 30 traps, 30 features, 12 puzzles and two roll tables. That is every former template, two generic traps from the maintainer's own prep, and new entries written for the library. Roll tables are personal, so there are only two examples.

**Sources, opt-in per book.** All four kinds carry a `source` (`content_sources.key`); Grimoire's is `grimoire-dungeon-craft` ("Grimoire Dungeon Craft"). A DM adds a source through the book icon in the Dungeon Craft header, exactly as in the Bestiary: `get_library_dungeon_craft_sources()` (migration `20261014080727`) lists every source holding any trap, feature, puzzle or roll table with its count, and enabling one writes `campaign_enabled_sources` (a table-less user's `user_enabled_sources`). A source is enabled as a book, all four kinds at once, and starts off. The first migration made Grimoire's source always on, on the reasoning that it was the only one; the maintainer reversed that the same day: every other library is something a DM chooses to add, and once a second source holds traps or puzzles a DM must be able to take one book and not another. Enablement governs what the lists and pickers **offer**; a room, encounter, door or map cell that already cites a library row keeps resolving it after the book is switched off (the #954 rule).

**Traps and features are referenced, puzzles and roll tables are copied.** This is the #954 model for traps and features. Placing a library trap in a room, adding it to an encounter, citing a library feature on a door or as a puzzle's anchor, or drawing either on a map cell stores the library id. Each referrer has a **separate library column with a real foreign key** (`on delete restrict`, as `loot_placements.library_item_id`), not a widened mixed-shape id, so the uuid half keeps its own foreign key and cascade:

- `location_placements.library_trap_id` / `library_dungeon_feature_id`, two more arms of the exclusive arc (`num_nonnulls(...) = 1`), with the same per-kind partial uniques;
- `encounters.library_trap_ids text[]` beside `trap_ids uuid[]`. They are kept apart because ownership transfer rewrites `trap_ids` by uuid, and a library id never needs rewriting. An array cannot carry a foreign key, so a trigger (`private.guard_encounter_library_traps`) rejects an unknown slug on write and `supabase/checks/content_integrity.sql` catches one stranded afterwards;
- `location_doors.library_dungeon_feature_id` and `puzzle_rooms.library_dungeon_feature_id`, each "at most one of the two" with the uuid column;
- map cell metadata (`trap_id` / `feature_id`, jsonb) and a zone's `zone_payload.trap_id` hold either shape; publish routes a slug to the library column.

A puzzle is an instance (its own room, shared hints, player visibility) and a roll table is wired to a campaign's encounters, so a library puzzle or roll table is never referenced. **Use in campaign** copies it into the DM's own table, scoped to the active campaign, and opens the copy.

**Client.** `src/lib/dungeon-features/library.ts` holds the rules: `isLibraryId` (a library id is never a uuid), `placementColumnFor` / `placementTargetId`, `splitTrapRefs` / `encounterTrapRefs`, `featureRefColumns` / `featureRefOf`. Two hooks per kind, because offering and resolving are different reads. `useTrapIndex` / `useDungeonFeatureIndex` return the **pick list** (`data`): the enabled sources' library rows shadowed by own rows of the same name. `useTrapResolver` / `useDungeonFeatureResolver` **resolve stored ids** (`byId`): the own rows plus only the library rows the caller cites (it passes their ids, e.g. an encounter's `library_trap_ids`), whatever is enabled and unshadowed, so an encounter that cites the library Hidden Pit keeps meaning it when the DM also owns a Hidden Pit. A screen that only shows names reads the resolver alone; until #1138 every such screen also fetched the pick list and the whole library, which is what put the Encounters list over its request budget. The copy mappings (Customize, Use in campaign) are pure functions in `src/lib/dungeon-features/libraryCopy.ts`.

**Shadowing by name, on purpose.** An own row hides the library row of the same kind whose name matches (trimmed, case-insensitive). This is deliberately not `mergeLibraryWithCustom`, whose rule is that homebrew never shadows. Here every pre-library "Populate Examples" copy and every Customize copy carries the library's name, and a DM must see one Hidden Pit, theirs. The pre-library copies were left in their owners' accounts untouched; they shadow the library row of the same name until the DM deletes them.

**Read-only, then Customize.** A library trap or feature opens at its own route (`/traps/grimoire_hidden_pit`) in the same sheet, read-only, with Customize, which copies it into the DM's own table in the active campaign and opens the copy, as monsters do. A library row has no `DmNoteBox`: DM notes belong to an own row. Its `notes` are the library's authoring guidance, shown read-only. The "Placed In" panel works on a library row and lists the DM's own placements of it: placements are owner-scoped, so each DM sees only their own.

**Art.** Canonical, under `srd/` of `trap-images`, `dungeon-feature-images` and `puzzle-images` (admin write, signed-in read; the R2 allow list in `supabase/functions/_shared/storage-policy.ts` says the same). The library art tool's `trap` / `dungeon_feature` / `puzzle` kinds write library rows. `npm run library:move-art` moves a library picture that still sits in a user folder to `srd/` and repoints the row. The three original puzzle pictures are bundled art (`app-art/assets/puzzles/*`, `public/assets/puzzles/`), which is canonical as it is. The pre-library copies still point at those files, which is why they stay.

---

## Anchoring material to a place

Until [#788](https://github.com/irongollem/grimoire/issues/788) only puzzles could say where they were (`puzzle_rooms.location_id`, migration `20260720000002`). Traps, features, roll tables and loot tables carried no location at all — a trap reached play solely through `encounters.trap_ids`, which meant it needed a *fight* to exist, so a corridor could not have one.

**`location_placements`** (migration `20260904054806`) fixes that, and is a **join table rather than a `location_id` column on each entry**. The reason is in the data: `encounters.trap_ids` is a `uuid[]`, so traps were already reusable across encounters, and `dungeon_features` is a user-scoped catalogue of reusable fixtures — the same one secret door template can be dropped into several rooms. A column would force one placement per template and quietly turn a reusable thing single-use. Placing a catalogue entry somewhere is a many-to-many fact and needs a row.

It is deliberately **not** a polymorphic `(kind, ref_id)` pair. That is the shape of `quest_beat_attachments`, whose text `ref_id` cannot carry a foreign key and therefore needs a trigger to validate what the database should have been enforcing — and which epic [#780](https://github.com/irongollem/grimoire/issues/780) is removing. Here each kind has a real column with a real FK and a real cascade, and a check constrains a row to exactly one of them (an *exclusive arc*). Adding a fifth kind later is a nullable column plus one name in the check.

- `num_nonnulls(trap_id, dungeon_feature_id, roll_table_id, loot_table_id) = 1`.
- **Per-kind partial uniques** on `(location_id, <kind>_id)`: the same entry twice in one room is a mistake every time, the same entry in two rooms is the point. A single composite unique would permit the first, because NULLs are distinct.
- **No `campaign_id`.** `locations` already owns which campaign a place is in, and a second copy is the duplication #780 exists to remove; the insert policy joins for it. The other three policies are owner-scoped, exactly as `puzzle_rooms`' are.
- `note` is what the entry is doing *here* — "pressure plate, triggers the portcullis at the far end". The catalogue entry says what the trap *is*.
- Puzzles keep their existing `location_id` column and are **not** part of this table. A puzzle is an instance, not a template.

Cover: `supabase/tests/location_placements.test.sql`.

**The reverse direction** (`EntityPlacements.vue`, `useEntityPlacements`, [#802](https://github.com/irongollem/grimoire/issues/802)). #788 built placement from the *location* only, so from a trap's own page there was no sign it was placed anywhere. A "Placed In" panel now sits on the trap and feature sheets and the roll- and loot-table detail views: every location the entity sits in, its placement note, inline remove, and a location picker so a DM authoring a trap can drop it into a room without navigating there first.

Both directions invalidate each other's query key — a placement made from either side shows up on the other without a reload.

**"Placed in" on the grid card itself** (#868, S8, frame 11). The per-entity "Placed In" panel above needs the DM to already be on a trap's own page; the Traps, Features and Puzzles tabs in the Dungeon Craft hub now carry a one-line summary — `<site> · <room> [cell x,y]` — directly on each grid card, via `usePlacedInRooms`/`resolvePlacedInRooms` (`src/lib/dungeon-features/placedIn.ts`) and the shared `PlacedInLine.vue`. It is a genuinely different query shape from the panel above, not a duplicate: the panel resolves one entity's placements, this resolves every visible card's placements in a single `.in()` query (`useEntityPlacementsFor` in `useLocationPlacements.ts`) rather than mounting one query per card in a `v-for`. `location_placements.source_cell_key` (migration `20260908215643`) is what lets the line say *which square*, not only which room: it is set when a placement was drawn on the site's plan through the Cartographer/Publish path, and left null when the placement was added by hand from the room sheet — in which case the line names only the room, never a cell. Puzzles key this composable on their *host feature's* id rather than their own, because a puzzle has no `location_placements` row of its own, and layer `directRoomPlacement()` (also in `placedIn.ts`) on top locally for a puzzle anchored straight to a room with no cell of its own.

Both the per-entity panel and the grid-card line invalidate the same two broad query-key prefixes on every mutation — `[..., "site"]` and `[..., "entity", <kind>]` (`invalidateBroadPlacementQueries` in `useLocationPlacements.ts`) — alongside the narrower single-location/single-entity keys the five placement mutations already invalidated. TanStack matches a partial key as a prefix, so one invalidation reaches every mounted grid and every batched site view without either mutation needing to know which grids or id sets happen to be on screen. A placement made through the Cartographer's publish, a room sheet, or a trap's own "Placed In" panel therefore shows up in the grid line without a reload.

**Puzzles are not part of this and must not be moved into it.** `puzzle_rooms` keeps its own `location_id` / `dungeon_feature_id` columns, surfaced as navigable links in `PuzzleDetailView` since `01f6ed72`. A puzzle is an *instance*, not a reusable template placed in several rooms, so the join table is the wrong shape for it.

**What co-DMs actually get, stated plainly.** `location_placements` and `locations` are both owner-scoped on SELECT, and the insert policy requires the placed entity to be the caller's own. Follow that through and a cross-DM placement cannot exist at all: DM B cannot place DM A's trap (the entity check refuses it), and DM A cannot place their own trap into DM B's room (B's room is invisible to A's picker). So the reverse panel is not hiding real rows — there are none to hide.

What it does mean is that in a co-DM campaign this whole mechanism behaves as **per-DM private prep layered over a nominally shared world**. Two DMs prepping the same dungeon each see only their own placements of their own catalogue entries, never a merged view. That is inherited from the same "authored possessions are owner-scoped" decision as `traps` and `puzzle_rooms`, and it is deliberate — but it is the kind of thing that would surprise a co-DM pair expecting one shared prep space, so it is written down rather than discovered.

---

## Dungeon Features (Secret Doors, Hazards, Enigmas)

### What they are

Dungeon Features model static environmental elements that players may discover or deal with: secret doors, hidden passages, treasure chests, hidden caches, concealed alcoves and moving walls, and ordinary doors, locks and objects with the book's object stats.

### Feature types

`Secret Door`, `Hidden Passage`, `Treasure Chest`, `Hidden Cache`, `Concealed Alcove`, `Moving Wall`, `Door`, `Lock`, `Object`, `Other`

Each type renders with a distinct colour badge on the card thumbnail. `feature_type` has no check constraint; `DUNGEON_FEATURE_TYPES` is the list.

### Object stats (a door, a lock, a cart)

Until 30 Oct 2026 every type was a concealment and a feature only said how it is *found*. A DM who generated a cart got "Other" with nowhere to put the numbers the table needs. Migration `20261030214202` gave both `dungeon_features` and `library_dungeon_features` the Dungeon Master's Guide object block, all nullable (a hidden passage is not an object):

- `object_material` (cloth, crystal, wood, stone, iron, mithral, adamantine) and `object_size` (tiny to large) are what the book's AC and hit points follow. `src/rules/objects.ts` holds the table, the same in both editions. Bigger than Large is several sections, not a size.
- `object_ac` and `object_hp` are stored, not derived, so a reinforced door can be sturdier than the book's row. Picking a material in the editor (`withObjectMaterial`, `src/lib/dungeon-features/objectStats.ts`) sets the AC to that material's while the AC is empty or still the previous material's book value, and keeps an AC the DM typed; "Not an object" clears every object stat, since any one left behind still draws the Object block. It runs on the pick only, never when a saved feature loads. The AI parser fills a missing AC from a named material too.
- `damage_threshold`, `break_dc` (Strength check to force or break) and `lock_dc` (pick with thieves' tools).
- Immunity to poison and psychic damage is a rule every object has (`OBJECT_DAMAGE_IMMUNITIES`), shown on the sheet, never a column.

The library holds the ordinary objects too (migration `20261030231807`): six doors (wooden, iron-bound, iron, stone, barred, a portcullis), two locks, an iron strongbox, a cart, a barrel, a crate and a chandelier, and the three plain chests already there gained their stats. Migration `20261031210848` gave stats to the fourteen older entries a party could break by brute force (the secret doors as their section of wall, the statue, the altar, the bookshelf, the grate, the mirror) and left the ones with nothing to break (the illusion, the waterfall, the mimic, open crawlways, tipping floors) without; the generator prompt says the same. Their AC and hit points are the book's, and `dungeon_craft_library.test.sql` fails if a library row's AC is not its material's or its hit points are not one of its size's two; the break and lock DCs are an app convention on the DMG's typical-DC ladder. Their pictures come through the library art queue like the rest.

A door on a site plan may cite a `Door` or `Lock` feature as well as the three connection types, and `DoorFeatureCard` prints its object line. `preparedMarks`' secret set stays the three concealments: an ordinary door is not a secret. `dungeon_craft_library.test.sql` fails if the library table misses a content column of the owned one, because Customize copies by spreading every column.

### Where the other tabs went (#1437 n3)

| Was | Now |
| --- | --- |
| Roll Tables tab | Its own Library item at `/roll-tables` (sidebar Library group, between Item Vault and Character Codex), detail at `/roll-tables/:id`. Library books picker, Generate, New Roll Table, layout toggle. The Dungeon Craft library books still carry library roll tables. UI state in `stores/ui/rollTables.ts`. |
| Loot Tables tab | A tab of the Item Vault, **Items \| Loot tables**, by route: Items is `/vault`, Loot tables is `/loot-tables` (`LootTablesView`, a neutral page in every game system; `/vault?tab=loot-tables` does not exist). Where the system has no Item Vault (Generic) the page is titled "Loot tables" with no tab strip and is its own Library row (`tabOf`, see index.md Navigation). Generate, New Loot Table. Detail routes `/loot-tables/new` and `/loot-tables/:id` are unchanged; chat and place drops are unchanged. |
| Notice Boards tab | A tab of the Atlas, **Places \| Notice boards**, `/locations?tab=notice-boards`. A place's page has a "Notice boards here" line with "+ New notice board here" (`/notice-boards/new?at=<id>` creates a board already placed there). |
| Cartographer tab | Gone. Cartographer stays under Make only; a place's site map still opens it. |

Old `/dungeon-craft?tab=roll-tables|loot-tables|notice-boards|cartographer` URLs redirect to the new homes. The sections below still describe each entity; read their "tab" wording as the new home above.

### How DMs use them

- Browse the list at `/dungeon-craft` (Features tab), filtered by type and/or keyword.
- Tap any card to open the detail view (`/dungeon-features/:id`), which shows a read-only **sheet** by default; click Edit to switch to the editor.
- New features are created at `/dungeon-features/new`.
- Editing an existing feature saves itself (`useAutosave` + `AutosaveStatus`), so there is no Save: Done flushes and returns to the sheet. Create is the one explicit save and returns to `/dungeon-craft` (Features tab), as does delete.

### Trigger / Mechanism

Each feature optionally records how it is activated. Supported trigger types:
`Lever`, `Pressure Plate`, `Bookshelf`, `Candlestick`, `Keyword`, `Puzzle`, `Key`, `Button / Knob`, `Magic Sensor`, `Combination`, `None`, `Other`

A free-text **Trigger Description** field elaborates (e.g. "The worn bookshelf swings open when the red tome is removed").

### Discovery DCs

Three DC fields cover the main discovery scenarios:

- **Perception DC** — passive or active Perception to notice the feature
- **Investigation DC** — active Investigation to understand the mechanism or find hidden compartments
- **Arcana DC** — for magically concealed features

The sheet displays whichever DCs are populated in large numerals.

### Contents / What's Inside

A rich-text field describing what the feature guards — gold, relics, a hidden stairway. Rendered in view mode with the full RichTextViewer.

### Campaign scope

Dungeon features gained a nullable `campaign_id` (#800) — the same null-is-global rule as monsters, traps, puzzles and dungeon maps (#597, #789): unset is available in every campaign, a set value only while that campaign is active. The `CampaignScopeField` control in the Identity card sets it directly; new features default to the active campaign. Existing rows were deliberately not backfilled, for the same reason as traps and puzzles — a feature's original campaign can't be recovered from the data, and a wrong guess is worse than leaving it visible everywhere until the DM re-scopes it by hand.

A puzzle's `dungeon_feature_id` anchor resolves against the unscoped feature list (`useDungeonFeatures(() => ({ includeAllScopes: true }))` in `PuzzleDetailView`), so a feature doesn't drop its anchor badge after a later re-scope — same pattern as an encounter's `trap_ids`. The combobox that *sets* the anchor uses a second, scoped call instead, so it only offers this campaign's own features. `LocationPlacements`' "Add" picker also calls the scoped default, but names for already-placed rows resolve through `location_placements`' own embedded join rather than this composable, so they are unaffected by scope either way.

### A door citing a feature

A "Secret Door" feature and a door drawn with `is_secret` used to be the same fact recorded in two catalogues, with the perception DC retyped as prose into the door's `lock_note`. `location_doors.dungeon_feature_id` (migration `20260908215641`, #868) closes that: a door may cite the Secret Door, Hidden Passage or Moving Wall feature that conceals or opens it, and `DoorFeatureCard.vue` reads that feature's own `perception_dc` / `investigation_dc` / `arcana_dc` / `trigger_type` from where it was authored instead of a second, driftable copy.

This is a **link, not a merge**. Merging would have meant folding `dungeon_features` into `location_doors` — but only three of the seven feature types (Secret Door, Hidden Passage, Moving Wall) are connections at all; a Treasure Chest, Hidden Cache or Concealed Alcove has nothing to do with a way between two rooms, so collapsing the two tables would be right for three of seven types and wrong for the other four. The nullable FK keeps them as two independent rows with one honest relationship instead: a door may cite a feature, a feature never requires a door, the feature still lists on the Features tab with its own DCs and trigger, and the door still lists on its room's Ways Out panel with its own `label` / `is_one_way` / `starts_locked`. `on delete set null`, never cascade — deleting the catalogue fixture must not delete the connection in someone's dungeon.

The `guard_location_door_endpoints` trigger enforces that a cited feature is the door author's own: the RLS insert policy on `location_doors` only checks the door's originating location, and a feature id supplied on the row is otherwise a free uuid a DM could point at someone else's feature.

This is the same column documented from the Atlas / door-editing side in world-building.md; this section covers it from Dungeon Craft's own feature-authoring perspective.

---

### AI Dungeon Feature Generator (#910)

**Entry point:** the Dungeon Craft page's Features tab "Generate" action (`DungeonCraftView.vue`) opens the `dungeon_feature` card in the Familiar (`useOpenGenerator`, the entry in `askGenerators/craft.ts`, run by `dungeonFeatureAskAdapter.ts`); there is no panel (#1270). Optional constraints: feature type and trigger, both searchable lists on the card (`ASK_LISTS`), and the illustration toggle, on when the button opens the card. Singleton state and the AI badge entry live in `src/ai/useDungeonFeatureGeneration.ts` (label "Feature", route `/dungeon-features/:id`).

**Grounding:** one `generate-entity-text` call with `generator: "feature"`, carrying the campaign setting prompt and the table's ruleset. The system prompt row is `feature` in `ai_system_prompts`. There is no retrieval step; the feature stands alone, so the setting text is all the grounding it needs.

**Validation:** `normalizeDungeonFeature` in `src/lib/dungeon-features/featureAi.ts` launders the model's JSON. An unknown feature type falls back to "Other", an unknown trigger, glyph, material or size becomes null (the parser reads the book's other names for a material, so "steel" is iron), the five DCs are clamped to 5-30 (null stays null, since a DC of "does not apply" is meaningful), object AC, HP and threshold are clamped to what the table accepts with anything below 1 read as unset, a named material with no AC takes the book's AC, tags are lowercased, de-duplicated and capped at eight. No usable name is a failed generation, not a blank row.

**Writes:** the adapter creates the `dungeon_features` row directly (`useCreateDungeonFeature`), scoped to the active campaign (the editor's Scope control can widen it later). Prose fields (description, contents, notes) go through `toTiptapJson`. `ai_provenance` is stored on the row as the server returned it, and the editor flips `edited` through `markEdited()` the first time the DM saves over it. The illustration is a second step (`generateImage` with purpose `dungeon_feature`, text-only, so the likeness gate does not apply), logged to the Gallery via `logImageGeneration` with `targetColumn: "image_url"`. Image failure is non-fatal: the feature still lands without art. Ledger reason `feature_generation` (credit row "Dungeon Feature Generation", 1 credit); the image charges separately as an image. The result card offers "Open feature" (`/dungeon-features/:id`).

**Image bucket decision:** a feature's art has its own bucket, `dungeon-feature-images` (#978), each user's folder, plus `srd/` for the library's canonical art since #1060; the editor and both generators (`useImageGeneration`, `generate-chronicle-image`) write there, older art stays in `asset-images`, and a delete finds the bucket from the URL. Before #978 the feature editor's `EntityImageBlock` named `bucket="asset-images"`. Its uploads already landed there, but through a silent fallback in `resolveBucketKey` (`src/composables/useImageUpload.ts`): the editor named a bucket that is not in the registry, and the helper quietly mapped any unknown id to `assetImages`. The fallback is gone. `useImageUpload` takes a `BucketId`, so a wrong id fails the build, and `resolveBucketKey` throws on an id it cannot find. The same removal exposed the faction editor passing a key (`factionImages`) where an id belongs; that now passes the real id `faction-images`. Do not reintroduce a default bucket.

## Traps

### What they are

Traps are dangerous mechanisms placed in dungeons. They carry full D&D 5e combat-adjacent mechanics: CR, XP, attack/save, damage dice, and structural stats.

### Trap types

`Mechanical`, `Magical`, `Hybrid`, `Environmental`

### How DMs use them

- Browse the Traproom tab (filtered by type and/or keyword) — search and type filter live in `useTrapsUiStore` (`trapsSearch`/`trapsFilterType`, Filter State Pattern), so they survive navigating into a trap and back; a **Clear** button appears once `trapsHasActiveFilters` is true, same pattern as the Loot Tables tab. The list is also implicitly scoped by campaign — general traps plus the active campaign's own, same as the Bestiary (`combat-encounters.md`) — with no "show all campaigns" override.
- Tap any card to open `/traps/:id`.
- The detail view renders a **TrapSheet** in view mode and a **TrapEditor** in edit mode (`?edit=true`).
- New traps open at `/traps/new`.
- After save or delete the DM is returned to `/dungeon-craft?tab=traps`.

### Mechanics fields

| Field                 | Notes                                                                           |
| --------------------- | ------------------------------------------------------------------------------- |
| **Type**              | Mechanical / Magical / Hybrid / Environmental                                   |
| **CR**                | Full CR list (0 through 30 + fractions); XP shown automatically                 |
| **Trigger**           | Tripwire, Pressure Plate, Proximity, Visual, Sound, Magic Sensor, Manual, Other |
| **Detection DC**      | Perception or Investigation to spot                                             |
| **Disarm DC**         | Thieves' Tools or other check to disable                                        |
| **Reset**             | None / Automatic / Manual                                                       |
| **Trap HP**           | Hit points (if the trap can be destroyed)                                       |
| **Trap AC**           | Armour class                                                                    |
| **Damage Immunities** | TagInput with damage-type suggestions; defaults: poison, psychic                |
| **Scope**             | `CampaignScopeField` — General (all campaigns) vs. the active campaign; new traps default to the active campaign |

### Effect fields

| Field                  | Notes                                                                         |
| ---------------------- | ----------------------------------------------------------------------------- |
| **Effect Description** | Free text — "fires a poisoned dart at the nearest creature"                   |
| **Attack Bonus**       | If the trap makes an attack roll                                              |
| **Save Type**          | STR / DEX / CON / INT / WIS / CHA                                             |
| **Save DC**            | Saving throw difficulty                                                       |
| **Damage entries**     | Multiple dice+type pairs (e.g. 2d6 piercing + 1d8 poison); uses DiceExprInput |

### CR Advisor

The trap editor includes a **CR Advisor** modal triggered by a "Suggest" button next to the CR field. The DM answers five questions:

1. **Primary Effect** — Damage / Condition / Terrain / Alarm / Death
2. **Damage Dice** (if "Damage" selected)
3. **Area of Effect** — Single target / Small area (≤3) / Large area (4+)
4. **DC Difficulty** — Low (≤12) / Moderate (13–16) / High (17–20) / Extreme (21+)
5. **Secondary Effect** — None / Minor condition / Major condition / Ongoing damage / Barrier+split

The advisor computes a **Suggested CR** with range and a bullet list of contributing factors, plus five reference benchmarks. The DM can accept with "Use CR X" which writes the value into the form.

### Campaign scope

Traps gained a nullable `campaign_id` alongside monsters (#597, migration `20260809000003`) — the same null-is-global rule as the Bestiary (`combat-encounters.md`): unset is available in every campaign, a set value only while that campaign is active. The `CampaignScopeField` control in the Identity card sets it directly; new traps default to the active campaign, and a trap created via the AI generator (the `trap` card in the Familiar) is scoped the same way. The card (`askGenerators/craft.ts`, run by `trapAskAdapter.ts`, #1270) holds Type (chips), Challenge rating (a list), the illustration toggle (on when the button opens it) and, only while the illustration is on, **The party in the picture**: it sends the campaign's group portrait as the picture's reference and still goes through the likeness notice (`useTrapGeneration` asks before it spends anything; declining makes nothing and says so). The switch is not shown for a campaign with no group portrait or image provider (`available: "group_portrait"`, `askAvailable.ts`), and the adapter reads a request for it as not asked. Existing rows were deliberately not backfilled, for the same reason as monsters — a trap's original campaign can't be recovered from the data, and a wrong guess (hiding it from the campaign it was actually written for) is worse than leaving it visible everywhere until the DM re-scopes it by hand. An encounter's traps (`trap_ids` plus `library_trap_ids`) resolve against the unscoped trap list, so a trap doesn't drop out of an encounter that already references it after a later re-scope — see combat-encounters.md's Traps section.

---

## Puzzles

### DM View

#### What they are

Puzzles model puzzle rooms — set pieces where players must solve something before progressing. Each puzzle has a complete DM-only record and a separately controlled player-facing layer.

#### Puzzle types and difficulty

Types: `Logic`, `Physical`, `Arcane`, `Social`, `Environmental`
Difficulties: `Trivial`, `Easy`, `Medium`, `Hard`, `Deadly`

Both are colour-coded; the card thumbnail shows the type badge top-left and the difficulty badge bottom-right.

#### Creating and editing puzzles

- Browse the Enigmarium tab (filterable by type, difficulty, and keyword) — search, type filter and difficulty filter live in `usePuzzlesUiStore` (`puzzlesSearch`/`puzzlesFilterType`/`puzzlesFilterDifficulty`, Filter State Pattern), so they survive navigating into a puzzle and back; a **Clear** button appears once `puzzlesHasActiveFilters` is true, same pattern as the Loot Tables tab. The list is also implicitly scoped by campaign — general puzzles plus the active campaign's own, same as the Bestiary and Traproom — with no "show all campaigns" override.
- Tap any card to open `/puzzles/:id`.
- The detail view has an inline **view/edit toggle** — existing puzzles open in view mode.
- New puzzles open at `/puzzles/new`.
- After create the DM is returned to `/dungeon-craft?tab=puzzles`. After save the view switches back to view mode.

#### DM-side fields

| Section          | Fields                                                                         |
| ---------------- | ------------------------------------------------------------------------------ |
| **Identity**     | Name, puzzle_type, difficulty, tags, Scope (`CampaignScopeField`), optional image (square, with focal point) |
| **Setup**        | Rich-text description — what players see/experience when they enter            |
| **Skill Checks** | Multiple skill+DC pairs (any of 15 standard skills)                            |
| **Hints**        | Ordered list of rich-text hints; hints can be reordered with up/down buttons   |
| **Solution**     | Rich-text, DM eyes only; collapsible "Reveal/Hide" toggle in view mode         |
| **Outcomes**     | Separate success and failure/consequence rich-text blocks                      |

#### AI-Assisted Puzzle Generator

The "Generate" button opens the `puzzle` card in the Familiar (#1270; no panel) with:

- **What to make** — free-text prompt for the AI
- **Type** and **Difficulty** — chips, both optional
- **Room illustration** toggle, on when the button opens the card (when the campaign is at Everything)

The generator produces a complete puzzle pre-filled into the editor. The text call goes through the `generate-entity-text` edge function (generator `puzzle`, charged as `puzzle_generation`), like every other entity generator.

#### Reveal (DM view)

A puzzle names its audience in `audience` / `audience_members` (nobody, the party or named members), so a DM can hand the riddle to the character standing in front of it.

In view mode the header carries `PuzzleRevealControl`:

1. **Who** — party members, as everywhere else in the app. Writing an audience also assigns `campaign_id` to the active campaign, but only if the puzzle isn't already scoped — see Campaign scope below.
2. **What** — which hints the party has been given, stored in `shared_hints[]`. The hint ladder is the puzzle's reveal ladder, so it sits with the audience decision. The hints list further down the page keeps its own per-hint toggle, because that is where the DM is reading the hint text; both write the same column through the same mutation.

Hiding from everyone clears the revealed hints — the next group should start from the top — but leaves `campaign_id` untouched.

**Read-Aloud** is no longer part of the share panel. It is prose the DM writes, not a switch they flip, so it lives in the page body with the puzzle's other text, saved on blur.

A puzzle is shared exactly when its audience is not empty; the player projection gates on the audience (`private.is_puzzle_player_visible`), and nothing else records it.

#### Campaign scope

`puzzle_rooms` already had `campaign_id`; #597 is what made it actually drive DM-side visibility, not just player sharing (migration `20260809000003`). It carries one meaning, not two: which campaign the puzzle belongs to. The Identity card's Scope control (`CampaignScopeField`) sets it directly — general vs. the active campaign, defaulting new puzzles to the active one, and a puzzle created via the AI generator (the `puzzle` card in the Familiar) is scoped the same way — and sharing sets it too, but only as a fallback when it isn't already set, so the Scope control's own choice always wins over the sharing auto-assign. A shared puzzle is therefore always a scoped puzzle, and it stops appearing in the DM's other campaigns' Enigmarium lists. Existing rows were deliberately not backfilled, for the same reason as monsters and traps — a puzzle's original campaign can't be recovered from the data, and a wrong guess is worse than leaving it visible everywhere until the DM re-scopes it.

---

### Player View

Players access shared puzzles at `/play/puzzles` (list) and `/play/puzzles/:id` (detail). These routes live in the player portal (`/play/*`) and only show puzzles whose audience admits the reader's character (`private.in_audience`), in their active campaign — enforced by `private.is_puzzle_player_visible` inside the `get_player_visible_puzzles` projection, not client-side.

#### Player puzzle list (`/play/puzzles`)

A grid of puzzle cards showing name, type badge, difficulty badge, and a count of how many hints are currently available ("N hints available"). Only puzzles shared by the DM appear.

#### Player puzzle detail (`/play/puzzles/:id`)

The player view is **read-only** and shows only what the DM has explicitly exposed:

| Section                          | Visibility                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| Name, type, difficulty           | Always shown                                                                          |
| Skill checks (skill + DC)        | Always shown                                                                          |
| **Read-Aloud text**              | Shown in a highlighted "READ ALOUD" block if set                                      |
| **The Room** (Setup/description) | Shown if the DM has a description                                                     |
| **Hints**                        | Only hints whose `order` is in `shared_hints[]` are shown; numbered in the DM's order |
| Solution                         | Never shown to players                                                                |
| Outcomes                         | Never shown to players                                                                |
| DM notes (`DmNoteBox`, not a form field) | Never shown to players; see [dm-notes.md](dm-notes.md)                  |

If no hints have been revealed a message reads "No hints revealed yet."

#### Realtime sync

The shared campaign realtime registry listens for `puzzle_rooms` changes. Because player puzzle queries are SECURITY DEFINER projections that redact solutions, outcomes, notes, and unrevealed hints, puzzle events deliberately invalidate that projection instead of copying a raw database payload into it. Players see changes promptly without a second bespoke channel or a manual refresh.

---

## Roll Tables

*Epic #1449 (15 Dec 2026) redesigned tables as generators; the decisions are in [ask-grimoire.md](ask-grimoire.md#design-record-grimoire-works-without-ai). Until then a table was one die with ranges and nothing else.*

### What they are

Roll tables are random-result tables: wandering monsters, random events, names, and similar "what happens next?" mechanics. A table is rolled in one of two ways, chosen per table:

- **Die ranges**: a die (`roll_tables.dice`), each entry covering an inclusive range of it.
- **Weights**: no die (`dice` is null), each entry holding a `weight` (its share). The most a table adds up to is 9999.

### How DMs use them

Roll Tables live on their own page (`/roll-tables`; until #1437 n3 they were fully inline in the Dungeon Craft hub with no route of their own). A table opens as its own page at `/roll-tables/:id`; the "New Roll Table" button opens the editor there. Each card and row also has **Roll** (`RollTablesList`), a sibling of the card's link rather than inside it, which opens the table's card in the Familiar without opening its page (not offered on a row that a click is currently selecting).

**Players can roll this** (#1449 round 6, `roll_tables.players_can_roll`, under Scope in the editor) shares a table with its campaign's players. Only a campaign's table can be shared: under General the box is replaced by a line saying to copy the table into a campaign, a check constraint refuses the flag on a General row, and a shared table that becomes General (its campaign deleted, or its scope changed) is unshared by a trigger. On a culture the box reads "Players can build names from this". Players never read `roll_tables`: the definer RPC `get_player_roll_tables(campaign)` returns the shared tables' name, die, name patterns and, per entry, only `id`, `min`, `max`, `label`, `weight`, `roll_twice`, `slot`, `concept`. Notes, description, tags, linked encounters and linked records never leave the DM. A policy could not do this, because RLS is per row. A table named inside an entry that is not itself shared is replaced by "(ask your DM)" in the answer, so neither its entries nor its id reach a player; the editor names such tables under the checkbox (`lib/rollTables/sharing.ts`). Library tables named inside entries roll as usual, since every account may read the library. A library table cannot be shared as such: **Use in campaign** copies it, and the copy can be shared. Copy to campaign always starts unshared. `useCampaignRollTables` gives a DM their rows and a player the shared ones; the doorbell's `roll_tables` signal refreshes both.

The editor's **Rolled as** control (*Die ranges* / *Weights*) switches a table over and keeps every entry: a range's width becomes its weight, and weights become ranges on the smallest die that holds them (d100 at most, shared out in proportion). The die picker is shown only for ranges. A new table starts as ranges on a d8.

### Die types

`1d4`, `1d6`, `1d8`, `1d10`, `1d12`, `1d20`, `1d100`

### Entry structure

Each entry has:

- **Range** (min and max, inclusive, within 1–die_max) on a die table, or **Weight** (a whole number of 1 or more) on a weighted one
- **Label**: required display text shown when the result is rolled. It may name other tables (below)
- **Roll twice more and keep both** (`roll_twice`, absent when off): this result throws the same table twice more, leaving such entries out, and joins the two
- **Thing and blurb**: see "Table questions" below
- **Linked encounter**: optional FK into Encounters; displayed as "Open encounter →" in results
- **Notes**: optional free-text DM note shown alongside the rolled entry

The editor validates in real time: overlapping ranges, out-of-bounds values and bad weights block saving and rolling. Sparse coverage (e.g. only rolls 1–3 on a 1d6) is intentional and allowed ("no encounter" on high rolls).

### A table inside an entry

A label holds the token `{{table:<id>}}`, an own table's uuid or a library table's id; rolling the entry rolls that table in place. In the editor, `@` in the label offers the campaign's and the switched-on books' tables, and each token is drawn as an `@Name` chip (`TableTextField`, DOM helpers in `src/lib/rollTables/tableField.ts`); a table that is gone reads "@missing table". The read-only view and the library sheet (`RollTableEntryList`) show the same chips.

The engine follows tokens at most 5 tables below the one rolled, and refuses a table that is already being rolled, so neither a table naming itself nor a cycle through others can loop. The editor also refuses to save an entry that names its own table, and says so under the row.

### Rolling

The rules are in `src/lib/rollTables/` (`engine.ts`, `weights.ts`, `refs.ts`), pure and shared with the edge functions. A roll is seeded, so a seed reads the same everywhere, and it returns a **trace**: the outer roll with each nested roll under it (`RollTrace`).

A panel on the right side of the detail shows:

- A **Roll** button ("Roll 1d8", or "Roll" for a weighted table) and, once the table is saved, **Roll in the Familiar**
- The raw rolled value in large text
- The result, any linked encounter link, per-entry notes, and the trace
- "No entry covers this result" if the roll falls in a gap
- A footer: the entry count with the die range, or "Total weight N · M entries · no die"

A library table rolls where it is, without being copied: its sheet has **Roll in the Familiar**, and the list's **Roll** works on it too. Both, like every Familiar roll, are offered only where the Familiar can open (a campaign is active).

### Campaign scoping

Roll tables are stored with an optional `campaign_id`. Tables belonging to the active campaign, plus global tables (campaign_id = null), are shown together, with the library's roll tables beside them. Use in campaign copies a library table into the active campaign, minting each entry's id.

The inline editor (`RollTableDetailView`) carries a `CampaignScopeField` (#596) alongside Tags — before this it had no scope control at all, and a new table's `campaign_id` was hardcoded to `null`. A new table now defaults to the active campaign instead; editing an existing one, including an already-global one, keeps whatever scope it already has. The AI generator (the `roll_table` card, below) already stamped the active campaign and is unaffected.

### AI-Assisted Roll Table Generator

The "Generate" button on the Roll Tables page opens the `roll_table` card in the Familiar (#1270; no panel), driven by `useRollTableGeneration.ts` (text-only generator, registered with the AI badge) through `rollTableAskAdapter.ts`. The DM provides:

- **What to make** — a one-line prompt (e.g. "forest road at night, bandits active in the region, levels 3–5"), 500 characters
- **Die** — chips: d6 / d8 / d10 / d12 / d20, the d8 chosen when the card opens

The AI returns a full table (name, CR-tier tags, one-line description, and entries whose inclusive ranges cover 1–N with no gaps and no overlaps), aiming for tonal variety (combat / environmental / social / weird). Output is grounded in the active setting via `buildCampaignContext`, so a Barovia table differs from a Chult one. Ranges are validated client-side before create — `useRollTableGeneration` is the single validation point for both generation paths below; invalid output prompts a regenerate rather than saving a broken table. The pane previews the table's rows (`AskPreviewShown`: the numbers each row covers, its text and notes), then **Create** persists it (campaign-scoped) and the result card offers "Open roll table". The generation is charged when the gilt button is pressed and Create costs nothing; **Again** names its price. Encounter linking is left to the DM to wire up manually afterward.

**Retrieval grounding (#600).** Generation runs server-side (`supabase/functions/generate-roll-table/index.ts`) on platform credits. The server embeds the concept and injects the same `---BEGIN CAMPAIGN ENTITIES---` block as the quest generator, via the shared `_shared/campaignEntityRetrieval.ts` module — the full mechanism (side tables, embed formats, scope predicate, fallback) is documented in world-building.md's "Retrieval grounding" section. The response carries `npcs`/`locations`/`factions` name arrays; `resolveGeneratedEntities` (`src/ai/`) maps them to chips (`GeneratedEntityChips`, shared with the quest panel) shown under the previewed table — The old panel drew them as chips (`GeneratedEntityChips`) under the previewed table; the Familiar's preview does not, because they were display-only for roll tables (`RollTableEntry` links only `encounter_id`, so nothing was ever persisted from them).

**Name repair (#1061).** After the model answers, a name in the table's `npcs`, `locations` or `factions` array that is not exactly one of the entities the prompt offered (of the same kind) is put to a small judgment model (TypeSafe's Jev, `supabase/functions/_shared/nameRepair.ts`) as a pick-one over the closest offered names plus "none of these", and is rewritten to the offered entity's exact name when the pick has at least 0.7 probability. Entry labels and notes are untouched. It runs only when a `typesafe` platform key exists, costs the user nothing, and is recorded once per generation as a delta-0 `entity_judgment` row. It never invents a record: it only maps a near miss onto a name the prompt offered, and any failure, cap or timeout leaves the name as the model wrote it.

The system prompt is stored in `ai_system_prompts` (`generator_type = 'roll_table'`); the credit cost is `roll_table_generation` in `ai_generation_credit_costs`. Both seeded in migration `20260623000003_roll_table_ai_generation.sql`.

### Name cultures (#1449)

A **culture** is a roll table with `name_patterns` set (null on an ordinary table), on `roll_tables` and `library_roll_tables` alike (migration `20261216095330`). `name_patterns` lists the shapes it builds, from the fixed vocabulary `family`, `given_short`, `given_compound`, `given_family`, `compound_given_family`, `compound_given_house` (a CHECK holds it to that list, at least one, and `dice` null: a culture is rolled by weights, parts drawn by slot, never by a die). Its entries carry `slot` (`start` or `end`) and `concept` beside `label` (the part's text, lower case) and `weight`; a part in both lists is two entries. A place, a faction or a species points at a culture by `name_culture_id` (text on `locations`, `factions`, `species`, `library_species`): a uuid names the campaign's own roll table, anything else a `library_roll_tables` id, the same convention as `{{table:<id>}}`. No FK can hold the two kinds, so `supabase/checks/content_integrity.sql` does. Copy to campaign follows a pinned table to its copy, keeps one the target can see and otherwise clears the pin and reports "Name culture"; a backup restore follows it to the restored table; a world bundle, which carries no roll tables, keeps a library pin and clears a uuid one (`src/lib/campaign/nameCulturePin.ts`).

**The library book `grimoire-names`** ("Grimoire Names", eleven cultures: ids `grimoire_names_<file stem>`, hyphens as underscores) is opt-in per campaign like the other Grimoire books and is not in `enable_default_sources`. The maintainer keeps editing its drafts (one markdown file per culture, outside the repo, in `grimoire-designs/analog-generators/content/names/`), so the content migration is generated, never hand-written:

```bash
node scripts/names/build-migration.mjs            # Mode 1: rewrites supabase/migrations/*_name_cultures_content.sql in place (while it is unpushed)
node scripts/names/build-migration.mjs --new      # Mode 2 (after that migration has shipped): a fresh migration via `supabase migration new`; prints its path
node scripts/names/build-migration.mjs --stdout   # print the SQL
```

Add a directory as the first argument to read other drafts. The SQL is the same either way: the book row and each culture upserted by an id from the file name (editing the parts never changes it), the library species that use a culture set, and any `grimoire-names` row whose file is gone deleted (first clearing every pin on it, on `library_species`, `species`, `locations` and `factions`, and turning a `{{table:<id>}}` token to it in a campaign table's entries into "(missing table)", the engine's own wording). An `Examples:` line in a draft is for readers only and is not loaded: the Invented engine trains on a culture's parts plus names built from them (and on the campaign's own names when it learns from the world). Half-elf and half-orc use the human grid; a DM pins a culture on the place, faction or species for a mixed heritage. The demo copy (`private.copy_demo_template`) refuses a template whose place, faction or species pins a uuid roll table the template does not carry. Same drafts, byte-identical SQL. It stops with `file:line: message` on a part with no concept, a duplicate in a list, an unknown pattern, a missing section or a pattern whose list is empty. Apply locally with `docker exec -i supabase_db_grimoire psql -U postgres -v ON_ERROR_STOP=1 -1 < <file>`; migrations auto-apply from CI on push. The shared frame (book row, stable ids, upsert and prune, writing, escaping) is `scripts/content-books/frame.mjs`; `scripts/names/` holds only the names format. `scripts/names/drafts.test.ts` parses the real drafts when the directory exists (it skips, saying so, in CI).

**The library book `grimoire-tables`** ("Grimoire Tables", 23 ordinary roll tables: ids `grimoire_tables_<file stem>`, hyphens as underscores, the ids `src/lib/rollTables/tablesBook.ts` names) is opt-in per campaign like `grimoire-names` and not in `enable_default_sources`; the composite generators (NPC, Trinket, Rumour, later Tavern, Shop, Wilderness) roll these, never a DM's copy. The drafts are one markdown file per table in `grimoire-designs/analog-generators/content/tables/`, loaded by `scripts/tables/build-migration.mjs` through the same frame (Mode 1, `--new`, `--stdout`; see `scripts/tables/README.md`): exactly a standard die's worth of entries makes a die table, any other count a weighted one. An entry may carry one creature mark, `[[Name]]` / `[[Name|shown text]]`, which the builder turns into the entry's `ref` (`{kind: "monster", id}`) through `scripts/tables/creatureLinks.mjs`; `content_integrity.sql` fails a deploy whose library table names a monster the library lacks. The five `weather-*` tables are flavour to roll, not the weather engine (#1086).

**Editing a culture (frame 12 of the analog-generators board).** `RollTableDetailView` reads `name_patterns != null` as "this is a culture" and swaps the entry list for `CultureEditor.vue` (`CulturePartsColumn.vue` per column; rules in `src/lib/dungeon-features/cultureEditor.ts`): a **Patterns** row of toggle chips (the last one on cannot be turned off, and says so), a **Starts** and an **Ends** column (from `md`, stacked on a phone) whose parts are an input for the text and one for the concept, a **Defaults** card (the biome and era cells of `HUMAN_GRID` that name this culture; shown only for a library culture, since a DM's copy has a uuid no cell names). A part without a concept shows an inline error under its row and blocks Save with the same words; parts are saved trimmed, as typed, weight 1, and never go through range validation. The page is titled "<Name> · name parts". The die, ranges, weights, roll-twice, links and notes controls are not offered on a culture (they mean nothing for a part); Roll, Roll in the Familiar and Send to the table are not offered on a culture (a part is not rolled and the players cannot be asked to pick from parts): the panel has one **Build names** button (needs the culture saved) that opens the Familiar on a Name card with this culture picked (`useAskUiStore().openNames(id)`; a library culture's sheet has the same button). A culture is also left out of every list that offers tables to roll, place or link: the `{{table:}}` picker, the Atlas's Prepared Here picker, a road's table, the dashboard card's table, and the placed-table reads (`withoutCultures` in `lib/dungeon-features/cultureEditor.ts`). The species editor's **Names** field (`NameCulturePicker`, "Automatic (by species, biome and era)" when empty) writes `species.name_culture_id`. Whether a table is a culture is fixed when it is made: **Kind: Rolled table / Name culture** appears on the new-table form only (a culture starts with `family` and `given_short`, no die), and a saved table is never converted either way. `LibraryRollTableSheet` shows a library culture with the same component read only; "Use in campaign" copies it (slots, concepts and patterns kept) and lands in the editor. The list's cards badge a culture "Names" instead of "weighted".

### Table questions: sending a table to the players (#1212)

A roll table is a list of options, so it has a second use: the DM sends it to the table as a **question**. The maintainer found the need choosing pets with two child players (16 Nov 2026): the only way to let them choose was a hand-made page with every pet's picture, a short read-aloud line and a Pick button. It worked because the children could see the options.

**Three modes** (decision 1):

- **Each picks their own** (`pick`): every player chooses for their own character. The DM sets whether a pick is exclusive ("only one of each at this table"), and whether it is a **gift** ("what they pick is theirs", below).
- **The table votes** (`vote`): the DM watches the tally and closes it when they choose; the result is the DM's call (`outcome_option_id`, or none), never an engine's.
- **Each rolls** (`roll`): a player rolls the table from their own screen. The server rolls.

**A question is one roll on a plain list** (#1449, `questionEntries` in `src/lib/tableQuestions/options.ts`). A weighted table, one with "roll twice" entries, or a die table with a line whose nested roll came to nothing, is sent through `questionShape`: cumulative shares as ranges, the die being the total, and "roll twice" entries not among the options. Tables named inside entries are rolled once, as the question is sent, so players read plain words.

**A vote is hidden while it is open** (decision 2), so nobody copies the first answer; the DM may switch one to open, also while it runs. **Session scheduling stays its own thing** (decision 3): a planned session (`campaign_sessions` with a `scheduled_on`, since #1437 `session_proposals` is gone) collects availability, which is a vote too, but it is not folded in.

**Entries can be things.** An entry may carry `ref` (`{kind: "monster" | "item" | "npc", id}`; a monster or item id is a campaign uuid or a library text id, the #597 split) and a `blurb`, one or two sentences the players read under the picture. `notes` stays DM-only. The editor resolves pictures through `useEntryPictures`. Library ids in `ref` are checked by `supabase/checks/content_integrity.sql`.

**Schema** (`20261116200111_table_questions.sql`):

- `table_questions`: campaign, the DM (`user_id`), `roll_table_id` (set null when the table goes), `prompt`, `mode`, `dice` (a roll only), `exclusive` (a pick only), `hidden` (a vote only), `gift` (a pick only), `options`, `closed_at`, `outcome_option_id` (a closed vote only). Check constraints hold each pairing. **`options` is a snapshot** of the entries at send time (`buildQuestionOptions`, `src/lib/tableQuestions/options.ts`: label, blurb, picture, a monster or item `ref`, range), because players never read `roll_tables` (DM-only, and entries carry notes). An NPC ref goes into the snapshot only for a gift, where the NPC joins the party; elsewhere its id has no use to a player, and a disguised NPC's would say more than its picture. Mode, dice, gift and options are fixed once sent; a different list is a new question.
- `table_question_answers`: one per member per question (`unique (question_id, user_id)`), with the character (`party_member_id`), `option_id`, `rolled`, and what a gift gave (`companion_id`, `inventory_item_id`), which only the guard writes. The guard trigger `private.guard_table_question_answer` copies the question's campaign, refuses a closed question, refuses a character the member does not play, rolls a roll question with `random()` whatever the client sent (and keeps it: a player can neither change nor withdraw a roll; a reroll is the DM deleting the answer), and holds an exclusive pick under an advisory lock so two players tapping the same picture cannot both have it. After a question closes a player changes nothing.
- **RLS.** Members read questions; only the DM writes them. A player reads their own answer, the DM reads every answer, and the others' answers are readable through `private.can_see_table_answers` only when the question is not a hidden vote still open. The hidden vote is held by the policy, not the screen; `supabase/tests/table_questions.test.sql` proves it as the wrong member. `hidden` is a vote's setting so that every pick answer stays readable, which is what lets the exclusivity guard run as the player. Nothing in the feature is `SECURITY DEFINER`.
- **Live.** Both tables ring the doorbell; `SIGNAL_KEYS` maps both to `TABLE_QUESTIONS_KEY` (`"table-questions"`), the root of every read in `src/composables/tableQuestions/`. Play state: neither is copied into a demo campaign.

**Where it shows.**

- **The editor.** Each entry row (`RollTableEntryRow`) carries `EntryRefPicker` (Nothing / Creature / Item / NPC, then a searchable picker; an index loads only for the kind chosen) with the thing's thumbnail, and the blurb. Picking a thing fills an empty label with its name and never overwrites a typed one (`labelAfterRefPick`). View mode shows the thumbnail beside the label and the blurb under it.
- **Sending.** *Send to the table* on the table's page, and *Ask the table* on the dashboard's roll-table card (the surface the DM keeps above the fold during a session), open `SendTableQuestionDialog`: the prompt (prefilled with the table's name), the mode, and one switch per mode (a pick's *Only one of each*, a vote's *Hide votes until I close it*, on by default). `buildSendPayload` drops a switch left on from another mode, which the database would refuse.
- **Watching.** `TableQuestionPanel` is the DM's dense view of one question: per option, who chose it (the character, else the member), the count, a reset per answer (a roll's asks first, since resetting is how a player rolls again), Close (a vote asks which option the table goes with, or none), Reopen and Delete; a vote still open can be switched between hidden and open. The table's page lists every question sent from it under *Sent to the table*; the dashboard card lists the open ones, loading the list only once its table has an open question and the send dialog only when the DM asks, so neither is a file on every dashboard's first load.
- **Answering.** On the player's Hearth (see `player-hearth.md`, "Your DM asks…").
- **Gifts** (story 7, the maintainer, 16 Nov 2026: "a giant offers you a hand full of trinkets, pick one"). A pick the DM sends with *What they pick is theirs* (`gift`; off by default, because a question about items is not always a gift of one, and offered only when some entry names a thing) grants what is picked **in the same insert as the answer**, in `private.guard_table_question_answer`, so a pick and its reward never drift: an item lands in the character's pack (`party_inventory`, one, in the backpack, by `item_id` or `library_item_id`), a creature joins their companions as a pet and an NPC as an ally (an NPC is "just another companion"), with the option's picture and placeholder stats the DM tunes, never combat-ready. A plain-text option gives nothing. The guard runs as the player, so the pack and companion policies hold as for a hand edit; a gift needs a character, and one per member is granted, judged under a lock before granting: an upsert fires the guard's BEFORE INSERT on the proposed row before it finds the conflict, so without that check a replayed upsert granted again each time (found in the pre-push audit). **A gift is final**: the player confirms once ("Take Cat?") and cannot swap or withdraw it. **The DM's reset takes it back** (`private.take_back_table_gift`, after the delete, so the rows' own `on delete set null` never touches the answer mid-delete), and the player may choose again; deleting the whole question takes nothing back, the party keeps what it was given. The pack's disclosure guard (#964) admits a campaign item a gift question offers when the item is the asking DM's own, the same way it admits one a chat drop offered (`private.item_shown_to_campaign`). The player sees what it gave under the cards (`giftReceived`: "… is in Chicory's pack", "… joins Chicory's company", with a link). This replaced a client-side *Make it {character}'s pet* button that followed any creature pick.

---

## Loot Tables

### What they are

Loot tables define probabilistic hoards — each entry has its own independent drop chance. Rolling a loot table checks each entry's chance separately; a 100 GP bag and a rare sword can both appear (or not) in a single roll.

### Route

`/loot-tables/new` and `/loot-tables/:id`; the list is `/loot-tables` (the Item Vault's Loot tables tab where the Vault is offered). A loot table opens as its own page, as a roll table now does.

### Campaign scoping

Loot tables are stored with an optional `campaign_id`; `useLootTables()` shows tables belonging to the active campaign plus global tables (`campaign_id = null`) together, same as Roll Tables above. The editor (`LootTableDetailView`) carries a `CampaignScopeField` (#596) alongside Tags — before this it had no scope control at all, and a new table's `campaign_id` was hardcoded to `null`. A new table now defaults to the active campaign instead; editing an existing one, including an already-global one, keeps whatever scope it already has.

**Copying to another campaign (#598).** Re-scoping *moves* the row; copying makes a second, independent one in a campaign the account DMs, reachable from the Select surface's bar and from the detail editor's own actions. The rules — which cross-entity references travel, which are dropped and named, which are reported rather than dropped, and why the copy neither suffixes its name nor navigates afterwards — are written once in `items-spells-crafting.md` ("Copying to another campaign"). All four Dungeon Craft tabs share one implementation of it, in `DungeonCraftEntityGrid` — the tabs pass only their table and their noun. The per-type specifics: a loot entry whose item the target cannot see is removed whole (an item entry with no `item_id` fails `validateEntries`), a roll-table entry keeps its label and loses only its `encounter_id`, a puzzle's `location_id`, `dungeon_feature_id` and audience (back to `nobody`) all clear (party members are never members of another campaign), and `puzzle_rooms` is one of only two of the eight tables carrying `enforce_quota`, so it is the only tab that ever needs a paywall.

**Moving to another campaign** shares the same one-implementation shape: `DungeonCraftEntityGrid`'s move handler now calls `useMoveToCampaignFlow` (see "Re-scoping in bulk" in `items-spells-crafting.md`), which fixed a latent bug — the grid used to report "Moved N entries." unconditionally, even when the destination was "all campaigns" rather than a named one, because it never branched on the campaign id the way the other four bulk-move surfaces did.

### Entry types

Loot tables support three kinds of entry in any mix:

**Item** — a specific item from the Item Vault.

- `item_id` (required): EntityCombobox picker against all Vault items
- `drop_chance` (1–100%): chance this item appears
- Quantity: either a dice expression (`2d4`, `1d6+1`) or a fixed integer

**Currency** — a fixed coin pool.

- Optional `currency_label` for the chat display (e.g. "Belt pouch")
- One amount per coin of the campaign's currency (`coins`, see items-spells-crafting.md → Currency)
- `drop_chance` (1–100%)

**Random** — picks a random item from the Vault matching filters.

- `rarity` (required): Common / Uncommon / Rare / Very Rare / Legendary / etc.
- Optional `item_type_filter`: narrows the pool by item type (potion, weapon, etc.)
- Quantity: dice expression or fixed
- `drop_chance` (1–100%)
- The editor shows a live "N matching items in vault" count as the filters are set

### CR Tier

Tables carry an optional CR tier for filtering: `Any`, `CR 0–4`, `CR 5–10`, `CR 11–16`, `CR 17+`. It does not affect roll logic, but it IS the constraint band for the AI generator below — `LOOT_TIER_RARITIES` (`lootTable.types.ts`) maps each tier to the rarities retrieval is allowed to offer.

### AI loot generator (#602)

**Card:** the `loot_table` card in the Familiar (#1270; no panel), opened from the Item Vault Loot tables tab's **Generate** action and run by `lootTableAskAdapter.ts`. Inputs: concept (500 chars), tier (chips, CR 5–10 chosen when the card opens), and a "Skip items that need attunement" toggle. The pane previews every entry with its chance and names what the Vault lacks in a note, and **Create** writes what resolved. Gated on the campaign being at Everything (`ai_level`) and on credits, like every other generator — not plan-gated (24 Sep 2026 policy).

**Server-path only.** `supabase/functions/generate-loot/index.ts`. Its whole value is a candidate block built from vectors only the service-role client can read.

**Name repair (#1061).** After the model answers, each `item` entry's `item_name` that is not exactly one of the items the prompt offered ("Potion of Healing (greater)") is put to a small judgment model (TypeSafe's Jev, `supabase/functions/_shared/nameRepair.ts`) as a pick-one over the closest offered names plus "none of these", and is rewritten to the offered item's exact name when the pick has at least 0.7 probability, so the client's exact-name resolver finds it. It runs only when a `typesafe` platform key exists, costs the user nothing, and is recorded once per generation as a delta-0 `entity_judgment` row. It never invents a row: it only maps a near miss onto a name the prompt offered, and any failure, cap or timeout leaves the name as the model wrote it.

**Retrieval grounding — the first generator with a constraint band.** The mechanism is the #595/#600 shape (read combat-encounters.md's "Monster retrieval" for the full rationale), with one structural addition documented here because no other generator has needed it:

- **Corpora**: two, like monsters — `item_embeddings` (uuid) and `library_item_embeddings` (text id), migration `20260805000005`. Embed format is `buildItemEmbedText` in `_shared/entityEmbedText.ts` (name, rarity/type/subtype, attunement clause, cost, tags, description at 500 chars). The attunement clause carries the requirement **text**, not just the boolean, and that is load-bearing: all 16 library items attuned "by a Druid" mention druids nowhere else — not in the name, description or tags — so embedding the boolean alone makes "a hoard of druidic items" unanswerable. Two shapes exist in the data (677 of 685 rows are full sentences, 8 custom rows are fragments like "Druid or Ranger"); the builder detects the prefix rather than blindly concatenating — deliberately ONE format for both corpora so a homebrew sword and a library sword rank against the same query on the same terms. `dm_notes` is excluded on purpose: `library_items` has no such column, and including it would make a custom item's vector drift from its shared twin's for reasons unrelated to what the item is.
- **The band**: "loot for a level 7 party" is a *constraint* query wearing a semantic query's clothes — cosine similarity ranks a Vorpal Sword top for "impressive treasure", and a model handed that candidate uses it. So `match_custom_items`/`match_library_items` take `p_rarities` + `p_exclude_attunement` and apply them in the `WHERE` **before** ranking, exactly like the enabled-sources gate; retrieval then ranks thematically *inside* the band. The rarities are derived server-side from `cr_tier` (`RARITIES_BY_TIER` in the edge function, mirrored for display only by `LOOT_TIER_RARITIES`) — never taken from the request, or the gate would be caller-controlled. The unembedded-append path in `_shared/itemRetrieval.ts` re-applies the same predicates, or it would be a hole straight through the gate.
- **Sources gate**: the library RPC filters on `source_document_key` (not `source`) because that is what the item index (`useItemIndex`) and `browse_items` filter on — the two must agree or the generator offers books the Vault itself doesn't show. `'grimoire-bundled'` is always included, matching that query's `.in()` list exactly.
- **Offer**: `item|Name|rarity|type` lines in a `---BEGIN VAULT ITEMS---` block, custom rows first so a DM's own copy wins a name collision with a library row.
- **Fallback**: identical contract to the other generators — any retrieval failure drops the block and generates ungrounded. The response carries `grounded: boolean` so the preview's note can explain unresolved names as "ran without your Vault" rather than letting them read as a resolution bug.

**Resolution guard** (`src/ai/resolveGeneratedLoot.ts` + tests): the model returns item *names*; every entry is resolved against the merged item index (`useItemIndex`: the DM's own items plus the enabled library books). A resolved item entry stores the item's id as-is in `LootEntry.item_id` (jsonb, so a vault uuid or a library text id), exactly like the manual picker; nothing is cloned (#954). Unresolved names are surfaced struck-through with a reason and left out of the created table: never dropped silently, never written as stub item rows (#337). Duplicate item entries are surfaced rather than merged. Malformed-but-recoverable values are repaired, not rejected (drop chance clamped to 1–100, dice wins over `fixed_qty`, unknown `item_type_filter` dropped while the entry survives) — entry validation itself stays in `validateEntries`, the single client-side validation point.

**Embed-on-write**: `queueItemEmbedding` (`useItems.ts`) fires `embed-content` (`mode: "single"`, entity `item`) after create/update, after the downtime seed-reward mint, after a Customize clone of a library item (`useCustomizeLibraryItem`, the one remaining copy path), and after the starter-recipe import mints the gear its outputs need (`useCrafting.ts` — a bulk insert that bypasses `useCreateItem`, so the hook has to be called at the insert; the burst stays small because only names that resolve to neither the vault nor `library_items` are minted at all). The Customize clone is embedded despite being byte-identical to its already-embedded library twin, because the twin is only retrievable while its source stays enabled — without it, an item visible in the Vault would be invisible to loot retrieval. A vault item written over the **MCP server** is embedded too, by `queueEmbedding()` in `_shared/mcp/tools.ts`, driven by each entity's `embedOnWrite` in the MCP registry — see combat-encounters.md for why that one is awaited rather than fire-and-forget. `library_item` is **batch-only** (`supportsSingle: false`): shared content has no `user_id` to authorize a single-mode call against, and it only changes on an admin import.

Every one of those is a hand-placed call, and that is the standing fragility: the hook lives in the write paths rather than in the table, so a *new* way to mint an item starts life unembedded and **nothing fails** — the row saves, the Vault shows it, and only the generator quietly doesn't know about it. #841 is the one hole left open: `transfer_campaign_ownership` clones items and NPCs in SQL, where no client hook can reach. It is closed without a hook at the insert: the next time the new DM opens the campaign, background indexing (below) finds the clones and embeds them. Until 9 Oct 2026 this was an offer the DM had to accept (a handed-over campaign is not settled content, so the corpus decision was left to them); the maintainer retired the offer because search by meaning serves every DM, embedding costs them nothing, and "indexing" is vocabulary no DM should need.

**Background indexing also covers out-of-date vectors (#848).** A row that already had a vector keeps it when an embed fails, when an embed-text builder changes, or when the platform switches model. It is then not unembedded but wrong, and an anti-join against the embedding tables cannot see it. So the audit is not SQL: `mode: "audit"` in `embed-content` (npcs, factions, locations, notes, items, quests) and `embed-monsters` (custom monsters, excluding Open5e imports, whose vectors nothing reads) rebuilds each of the campaign's rows with the same builder, hashes it and returns `{ kinds: [{ kind, missing, outdated }] }` through `isEmbeddingStale`. It is DM-gated (`isCampaignDm`; an unknown campaign answers the same 403) and lists only the caller's own rows, because `many` mode, which repairs them, accepts nothing else. It makes no provider call, so it is neither rate limited nor ledgered. `get_unembedded_content_counts` was dropped (`20261008180215`). The client is `useBackgroundIndexing` (`src/composables/ai/`), called once from `DefaultLayout` while the user is the campaign's DM: once per campaign per session, after first paint (each audit rebuilds every row's text, so it stays off the boot path), it audits and embeds what is missing or outdated in `many` batches, one request at a time. There is no UI. A backlog the daily allowance stops is carried by the next session, and search falls back to keywords meanwhile. Failures go to Sentry and nowhere else. Why this shape and not a retry on save: Sentry recorded no loud embed-on-write failure from 7 Sep to 8 Oct 2026, so what is left to catch is drift with no error, and only a hash comparison sees that.

**Storage**: measured before building, per #599's multiplier — `library_monster_embeddings` is 52 MB across 3,541 rows (~15 KB/row incl. HNSW), so 1,717 library items + 2,015 items ≈ 56 MB on a 211 MB database. Both targets are in `useEmbeddingBackfill`'s `EMBED_TARGETS`, and **the backfill was not run at deploy time** — so for a month this generator ran ungrounded on every vault in the app and nothing said so. Measured 6 Sep 2026: 3 of 2,018 `items` and 0 of 1,717 `library_items` had vectors, against 100% for all six other corpora. #838 ran it: both are at 100% now (39 batch calls, 318,796 input tokens, ~$0.006 of `text-embedding-3-small`, 0 credits charged — `entity_embedding` is a recorded free generation).

The failure was silent by construction, and that is the part to carry forward. A corpus with no vectors is not an error state: `match_*` simply returns nothing, the candidate block is dropped, `grounded: false` comes back, and the generator produces perfectly plausible loot that just never mentions anything the DM owns. **After any deploy that adds an embedded corpus, check coverage rather than trusting that the button was pressed** — the query is one `count(*)` per side table against its source, and it is the only thing that can tell you.

The system prompt is `ai_system_prompts.generator_type = 'loot'`; the credit cost is `loot_generation` (1 credit); `loot_tables.ai_provenance` was added by the same migration (the table was not in EPIC #611's original 13 because no loot generator existed then).

### Monster linking

A table can be associated with one or more monsters (`monster_ids[]`). This populates the "Linked Monsters" section visible from both the table detail and monster detail pages. Naming an already-linked monster resolves by id (`useMonstersByIds`, which applies no campaign scoping), so a monster the DM later scopes to a different campaign (#597, combat-encounters.md) still shows its real name here instead of a raw uuid; the picker used to add a new link reads the slim `useMonsterIndex`, which offers only the active campaign's own monsters plus the library.

### Live roll panel

The right sidebar has a **Roll** button that evaluates every entry independently against its drop chance, rolls quantities, and resolves random picks from the Vault. The result lists each drop as `N× Item Name` or a formatted coin amount. An "expected hit rate" percentage (average of all drop chances) is shown as a summary.

### Drop-in-chat

The **"Drop chest in chat"** button opens a dialog that:

1. Re-rolls the table to produce a live preview of what drops.
2. Lets the DM set a **Claims** value (fixed number or dice expression, e.g. `1d4`) — this caps how many items players can claim before the chest closes.
3. Optionally uploads a **chest art image**.
4. Shows a preview list of claimable atoms (each unit of each item is a separate claimable atom; currency pools are a single atom).
5. Confirms the effective claim count (= min(rolled claims, total atoms)).

Clicking **Drop chest** sends a `loot_chest` message to campaign chat via `sendLootChest()` from `useCampaignMessages`. Players see the chest in chat and claim items one at a time.

### Validation

The editor blocks saving when any entry has a drop_chance outside 1–100, an Item entry without an item_id, or a Random entry without a rarity selected.

---

## Notice Boards (#1064)

### What they are

A tavern notice board the DM builds and pins quests to: hand-written notes, wanted posters, pictures and sealed letters, each hung a little askew under a tack. Players read what is pinned and, while the DM presents the board, take a notice. "Notice Board" is the name everywhere; "Quest Board" is the DM's `/quests` kanban and is a different thing.

Unlike the rest of Dungeon Craft, a board always belongs to one campaign (`campaign_id` is required): it reveals that campaign's quests and shares that campaign's handouts. It shows no library source, so the tab has no sources picker. There is no manual page of its own yet; the tab's help link opens the Dungeon Craft overview.

### DM view

- **List** (`DungeonCraftNoticeBoardsTab`): each board is a card with a small live preview of its up and taken pins (drafts are left out), its name, how many notices are up, and a chip, "Shown to players" or "Presenting". Search is kept in `useDungeonFeaturesUiStore` (`noticeBoardsSearch`) with a Clear button. The empty state says what a board is. **New Notice Board** opens `/notice-boards/new`.
- **New** (`NoticeBoardNewView`): a name and a surface, each shown as a swatch of the real texture: "Tavern cork, oak frame" or "Frontier planks, pine frame". Create is the one explicit save and returns to the list.
- **Editor** (`NoticeBoardDetailView`, `/notice-boards/:id`): saves itself, so there is no Save. Done leaves for the list; Delete asks first and returns to the list. The board is large and editable: drag a pin to move it (written optimistically as a fraction of the board), tap one to select it, tap a taken stub to see who took it. At 390px the board pans and the side panel stacks beneath it.
- **Scatter** (`NoticeBoardControls`): **Add scatter** strews leftover tacks, nails and torn scraps over the empty parts of the board, so it looks used rather than freshly hung; **Scatter again** re-rolls it and **Clear scatter** removes it. A board nobody presses it on stays clean. It is worked out from the up and taken pins at the moment of pressing (`scatterBoard`, `src/lib/noticeBoard/scatter.ts`): the board's share of empty cells sets the count, up to 18 on an empty board and none on a full one, with pieces kept apart and clear of the frame. It is stored on the board (`scatter`, `20261016174906`) rather than derived, so dragging a pin later never reshuffles it and every screen shows the same board during Present now. It is drawn behind the pins by `NoticeBoardScatter`, hidden from assistive tech and never in the way of a tap.

### Pins

A pin has a style (note, wanted poster, sealed letter, picture), a headline, a body (plain multi-line text, set in the hand on the face), a reward (posters), a seal (letters: red tower or black stag), a size, a picture, and optionally a quest and a handout it offers. Its angle and tack colour are seeded from its id; the DM does not set them.

- **Draft first.** **Add to the board** creates the pin as a draft at the emptiest free spot and selects it. A draft never reaches the board view, so players cannot see a half-written notice and the DM does not arrange one that is not up. **Put it up** (needs a headline, text or picture) hangs it; **Take down** returns it to drafts.
- **The pin list** groups pins as On the board (in reading order, with move earlier or later, which trades two pins' `sort_order`, or renumbers the up pins from zero when ties would swallow the move), Drafts, and Taken (who, which session, **Pin back up**). Reading order is one rule, `inReadingOrder` (`src/lib/noticeBoard/readingOrder.ts`), which `get_player_notice_boards` repeats: what is up in the DM's order, then the taken stubs. The DM orders only what is up, so a stub never lands between two notices the DM arranged (`20261016002013`).
- **The pin editor** autosaves its face, offers and size, with a live preview of the face as a reader sees it. A wanted poster can take its name and portrait from an NPC or monster ("From an NPC or monster" copies the name into the headline and the portrait into the picture). **Offers** takes a quest and a handout from the board's own campaign only, never an account-wide handout or a campaign-less quest: the take reveals and shares within the campaign, so those would be offered and never given. The pin refuses them in the database too (`notice_pin_offers_this_campaign`, `20261016002013`). Taking the notice reveals the quest to the whole party and shares the handout with them. A taken notice keeps what it offered (a trigger refuses the change), so its Offers read-only until it is pinned back up. A change of size or kind that would hang the paper over the board's edge nudges it back on in the same save (`keepOnBoard`, the drag's clamp).
- **Pin back up** undoes a take. As with unsharing a handout, it never un-reveals anything.

### Showing and presenting

**Hidden from players / Shown to players** reveals the board for reading in the portal. **Present to the table** (the one presenting action every kind of thing has, #1299; disabled until the board is shown) opens the board on the screens of the players who have it until you press **Stop**. What is presented is the campaign's one entry (`campaigns.presented_notice_board_id`), so presenting anything else takes the board down, and hiding a board stops presenting it. A card on a phone stays until its player closes it.

### The take rule

A player can take a notice only while its board is presented (`campaigns.presented_notice_board_id`), and only a notice that offers something. The take happens in one transaction: the quest becomes visible to the party and moves undiscovered to active the same way `unlock_quest` does it, the handout is shared through `share_handout`, the pin is marked taken by that character in the current session, and a line goes to campaign chat. Two players tapping at once resolve to one take; the second sees who got there first and the handout opens for them anyway. A taken pin leaves a stub (its tack and a torn corner) until the DM pins it back up.

### Placement

A board can hang at a place (`<EntityPlacements kind="notice_board" />`, "Hangs at" in the editor), so it shows on that tavern in the Atlas, the site's Run surface and the player's view of the place.

## Key Capabilities / USPs

- **Unified prep hub** — five distinct dungeon-prep tools under one tabbed route rather than scattered nav items.
- **A Dungeon Craft library** of traps, features, puzzles and roll tables, authored by Grimoire, with art. A DM places library traps and features directly, and can Customize them or Use a puzzle or table in a campaign.
- **CR Advisor for traps** — interactive calculator that derives a suggested CR from effect type, area, DC tier, secondary effect, and reset mechanics; cites specific D&D 5e benchmark traps.
- **Tiered hint reveal for puzzles** — DMs gate player access per hint rather than all-or-nothing; players receive realtime push updates as hints are unlocked mid-session.
- **Read-Aloud text** — DMs write a short scripted narration block that players see in their portal exactly as written, framed distinctly.
- **AI puzzle generator** — generates complete puzzle definitions (all fields, including hints and solution) from a free-text concept prompt.
- **Vault-grounded loot generator** — the hoard is built from items the DM actually owns or has enabled, filtered to the requested tier before the model ever sees a candidate; every entry resolves to a real item rather than a name the app has to invent a row for.
- **Roll panel on both table types** — DMs roll live during play directly from the detail view without switching context.
- **Drop chest in chat** — loot tables integrate with campaign chat: one button rolls the table, builds claimable atoms, and posts an interactive chest message that players can pick items from in real time.
- **Random loot entries** — loot tables can include "pick N random items of rarity X" entries that draw from the live Vault, so adding new items to the Vault automatically expands future hoards.
- **Monster linking on loot tables** — loot tables can be associated with specific monsters; the monster's detail page surfaces which hoards it drops.

---

## Data Fields

### DungeonFeature (`dungeon_features` table)

| Field                  | Type                        | Notes                                                                                                                               |
| ---------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `name`                 | string                      | Required                                                                                                                            |
| `campaign_id`          | uuid\|null                  | NULL = every campaign, set = only that campaign; never backfilled (#800)                                                            |
| `feature_type`         | DungeonFeatureType          | Secret Door / Hidden Passage / Treasure Chest / Hidden Cache / Concealed Alcove / Moving Wall / Door / Lock / Object / Other        |
| `perception_dc`        | number\|null                |                                                                                                                                     |
| `investigation_dc`     | number\|null                |                                                                                                                                     |
| `arcana_dc`            | number\|null                |                                                                                                                                     |
| `trigger_type`         | DungeonFeatureTrigger\|null | Lever / Pressure Plate / Bookshelf / Candlestick / Keyword / Puzzle / Key / Button/Knob / Magic Sensor / Combination / None / Other |
| `trigger_description`  | string\|null                |                                                                                                                                     |
| `object_material`, `object_size` | text\|null       | DMG object material and size; see "Object stats"                                                                                    |
| `object_ac`, `object_hp`, `damage_threshold` | number\|null | Object AC 1-30, hit points, optional threshold                                                                             |
| `break_dc`, `lock_dc`  | number\|null                | Strength DC to force or break; DC to pick the lock with thieves' tools                                                              |
| `contents_description` | Tiptap JSON\|null           | Rich text                                                                                                                           |
| `description`          | Tiptap JSON\|null           | Rich text (flavour)                                                                                                                 |
| `image_url`            | string\|null                |                                                                                                                                     |
| `image_focal_point`    | {x,y}\|null                 |                                                                                                                                     |
| `tags`                 | string[]                    |                                                                                                                                     |
| `notes`                | Tiptap JSON\|null           | DM-only                                                                                                                             |

### Trap (`traps` table)

| Field                | Type                               | Notes                                         |
| -------------------- | ---------------------------------- | --------------------------------------------- |
| `name`               | string                             | Required                                      |
| `campaign_id`        | uuid\|null                         | NULL = every campaign, set = only that campaign; never backfilled (#597) |
| `trap_type`          | TrapType                           | Mechanical / Magical / Hybrid / Environmental |
| `cr`                 | string\|null                       | 0–30 incl. fractions                          |
| `trigger_type`       | TrapTrigger\|null                  |                                               |
| `detection_dc`       | number\|null                       |                                               |
| `disarm_dc`          | number\|null                       |                                               |
| `effect_description` | string\|null                       |                                               |
| `attack_bonus`       | number\|null                       |                                               |
| `save_type`          | STR\|DEX\|CON\|INT\|WIS\|CHA\|null |                                               |
| `save_dc`            | number\|null                       |                                               |
| `damage_entries`     | DamageEntry[]                      | Array of {dice, type}                         |
| `reset_type`         | None\|Automatic\|Manual            |                                               |
| `trap_hp`            | number\|null                       |                                               |
| `trap_ac`            | number\|null                       |                                               |
| `damage_immunities`  | string[]                           | Default: ["poison","psychic"]                 |
| `description`        | Tiptap JSON\|null                  | Rich text (flavour)                           |
| `image_url`          | string\|null                       |                                               |
| `image_focal_point`  | {x,y}\|null                        |                                               |
| `tags`               | string[]                           |                                               |
| `notes`              | Tiptap JSON\|null                  | DM-only                                       |

### PuzzleRoom (`puzzle_rooms` table)

| Field                 | Type               | Notes                                                                                    |
| --------------------- | ------------------ | ---------------------------------------------------------------------------------------- |
| `name`                | string             | Required                                                                                 |
| `puzzle_type`         | PuzzleType         | Logic / Physical / Arcane / Social / Environmental                                       |
| `difficulty`          | PuzzleDifficulty   | Trivial / Easy / Medium / Hard / Deadly                                                  |
| `description`         | Tiptap JSON\|null  | "What the players see"                                                                   |
| `solution`            | Tiptap JSON\|null  | DM eyes only                                                                             |
| `hints`               | PuzzleHint[]       | {order: number, text: Tiptap JSON}                                                       |
| `skill_checks`        | PuzzleSkillCheck[] | {skill: string, dc: number}                                                              |
| `success_outcome`     | Tiptap JSON\|null  |                                                                                          |
| `failure_consequence` | Tiptap JSON\|null  |                                                                                          |
| `campaign_id`         | string\|null       | NULL = every campaign, set = only that campaign; Scope control or sharing sets it (#597) |
| `audience`, `audience_members` | `nobody` \| `party` \| `members`, uuid[] | Who the puzzle is revealed to; members only for `members` (#1292 PR 6c; `player_visible_to` until then) |
| `shared_hints`        | number[]           | Orders of revealed hints                                                                 |
| `read_aloud`          | string\|null       | Scripted narration for players                                                           |
| `image_url`           | string\|null       |                                                                                          |
| `image_focal_point`   | {x,y}\|null        |                                                                                          |
| `tags`                | string[]           |                                                                                          |
| `notes`               | Tiptap JSON\|null  | DM-only                                                                                  |
| `location_id`         | string\|null       | Host location anchor (#168); nav-link pill in view mode; nulled in the player projection |
| `dungeon_feature_id`  | string\|null       | Host dungeon feature anchor (#168); same treatment                                       |

### RollTable (`roll_tables` table)

| Field         | Type             | Notes                                        |
| ------------- | ---------------- | -------------------------------------------- |
| `name`        | string           | Required                                     |
| `dice`        | RollTableDie     | 1d4 / 1d6 / 1d8 / 1d10 / 1d12 / 1d20 / 1d100 |
| `description` | string\|null     |                                              |
| `entries`     | RollTableEntry[] | {id, min, max, label, encounter_id?, notes?, ref?, blurb?} (#1212) |
| `campaign_id` | string\|null     | Global if null                               |
| `tags`        | string[]         |                                              |
| `notes`       | string\|null     | DM-only                                      |

### LootTable (`loot_tables` table)

| Field         | Type         | Notes                          |
| ------------- | ------------ | ------------------------------ |
| `name`        | string       | Required                       |
| `cr_tier`     | LootCrTier   | any / 0-4 / 5-10 / 11-16 / 17+ |
| `description` | string\|null |                                |
| `entries`     | LootEntry[]  | See entry types above          |
| `monster_ids` | string[]     | FK refs to monsters            |
| `campaign_id` | string\|null | Global if null                 |
| `tags`        | string[]     |                                |
| `notes`       | string\|null | DM-only                        |
| `ai_provenance` | jsonb\|null | Set by the AI loot generator (#602); null on hand-authored tables |

### NoticeBoard (`notice_boards` table)

| Field          | Type           | Notes                                                        |
| -------------- | -------------- | ------------------------------------------------------------ |
| `name`         | string         | Required                                                     |
| `surface`      | cork\|planks   | Cork hangs in an oak frame, planks in a pine one             |
| `campaign_id`  | string         | Required: a board is never account-wide                      |
| `is_revealed`  | boolean        | Readable by players in the portal                            |
| `scatter`      | jsonb          | `[{art, x, y, r, tack}]`, the decoration behind the pins; `[]` until the DM adds it (at most 60) |

### NoticeBoardPin (`notice_board_pins` table)

| Field                  | Type           | Notes                                                    |
| ---------------------- | -------------- | -------------------------------------------------------- |
| `board_id`             | string         | FK to the board                                          |
| `style`                | note\|poster\|letter\|image |                                       |
| `headline`             | string\|null   | A poster's subject, a letter's addressee, a note's first line |
| `body`                 | string\|null   | The hand-written text                                    |
| `reward`               | string\|null   | A poster's bounty                                        |
| `image_url`            | string\|null   | A pinned picture or a poster's portrait                  |
| `seal`                 | red\|black\|null | Letters only                                          |
| `size`                 | sm\|md\|lg     |                                                          |
| `x`, `y`               | number         | Top-left corner as a fraction (0 to 1) of the 3:2 board  |
| `sort_order`           | number         | Reading order                                            |
| `status`               | draft\|up\|taken | Drafts are off the board                              |
| `quest_id`, `handout_id` | string\|null | What taking the notice reveals and shares; same campaign |
| `taken_by`, `taken_at`, `taken_session_number` | | Set together by the take, cleared together by Pin back up |
