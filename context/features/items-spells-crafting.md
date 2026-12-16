# Items, Spells & Workshop (Crafting)

## Overview

Three interconnected feature groups let the DM build a campaign-specific item and spell compendium, define crafting recipes, and surface the right subset to each player. Items feed the inventory system, spells feed the per-character spellbook, and crafting recipes consume items and produce items.

Routes:

- `/vault` — Item Vault list
- `/vault/:id` — Item detail / editor
- `/vault/new` — New item
- `/spells` — Spellbook list
- `/spells/:id` — a modal over the Spellbook on tablet and up, a full-screen takeover on phones; `?edit=true` is the full editor at every width
- `/spells/new` — New spell (flat, the full editor at every width)
- `/crafting` — Workshop (recipe list)
- `/crafting/:id` — Recipe detail / editor
- `/crafting/new` — New recipe
- `/play/inventory` — Player Inventory (player portal)
- `/play/crafting` — Player Crafting (player portal)
- `/play/spells` — Player Spells (player portal)

---

## Item Vault

### DM View (`/vault`)

The Vault is the DM's master catalog of all equipment and magic items available in the campaign.

**List view** — filterable by:

- Free-text name search
- Item type (weapon, armor, shield, ring, wand, staff, scroll, potion, gear, ammunition, art object, other)
- Rarity (mundane, common, uncommon, rare, very rare, legendary)
- Source (dynamically populated from items in the DB)
- Scope: "Usable here" (default), "This campaign", "General", "Library", "Other campaigns". Classification is `itemScopeOf()` (`src/lib/items/itemScope.ts`): a non-UUID id is always `library` regardless of its stamped `campaign_id` (`normalizeLibraryItem` stamps `campaign_id: null`, the same value a real `general` row carries, so id shape, not scope, tells them apart); a UUID row is `general` (`campaign_id IS NULL`), `campaign` (`campaign_id` = active), or `other_campaign`. "Usable here" is this campaign, general and library items; other campaigns' rows are only fetched (the `scope` filter of `browse_items`) when "Other campaigns" is chosen, so a busy multi-campaign account's list is not drowned in unrelated homebrew. This replaced a separate "Show items from all campaigns" checkbox (26 Sep 2026): a dropdown and a checkbox for one question.

Each card is the shared `EntityGridCard`. (In low art the card is art-free: it draws the name itself, the rarity hangs in a bookmark tab and attunement is a line; see `low-art.md`.) The item card is deliberately the leanest of the entity cards: the name rides the artwork through the `#image-footer` slot (a gradient strip along the bottom, added for this), and `#body` carries only a quick stat line — damage / AC / charges — and up to four tags. An item has far less to say at a glance than an NPC or a monster, and filling the body to match them would be padding. Rarity goes through the card's own `badgeText`/`badgeClass`, so it wears the same treatment as a monster's CR; `#actions-start` holds either the hover-revealed **Edit** button (owned rows) or a **Reference** chip (shared rows, read-only — they link through to the detail view's Clone action).

**Shared SRD items (#303)** — the per-user "Import SRD Items" button is retired. SRD items live in the shared `library_items` table (public read, admin write; seeded by `npm run seed-library-items` from Open5e v2 weapons/armor/magic items plus the built-in local datasets `data/gear.ts`/`provisions.ts`/`services.ts`/`ammunition.ts`, which are stamped edition-neutral so 2024 campaigns get mundane gear too, except an entry the SRD covers in one edition, which names the other; see #957 below). `browse_items` (the Vault page, one server page at a time through `useItemBrowse`) and the slim `useItemIndex` (pickers) merge shared rows (slug ids, `user_id: ""`) with the user's own; a per-user row shadows its shared counterpart by source identity — or by lowercase name for pre-versioning imports — so legacy vaults look unchanged. Shared rows are read-only in the vault ("Clone to customize" in the detail view, `useCustomizeLibraryItem`, the only path that copies one), but read-only is about editing: the detail view offers the same "Give to…" menu beside it, which gives the library row itself, no clone needed (until 11 Dec 2026 it was hidden there, so an iron ingot could not be dropped to chat). Every picker stores a *reference* to a picked shared row (#954): stores, inventories, recipes, loot placements, beat attachments, loot tables, encounter loot, downtime deck backs and chat drops/vendor offers each hold the library id (`library_item_id`, a text column, or a text/jsonb id field), never a clone. A stored reference resolves even after the campaign disables that book (`useResolvedItem`, `useStoredItemRefs`); only pickers respect enabled sources. Per-campaign gating rides `campaign_enabled_sources` (the Vault has the same Sources panel as Monsters/Spells, backed by `get_library_item_sources`; grimoire-bundled rows are always available).

**Where an item is worn is its `worn_slot` column (#1305), and base gear carries a weight (#973).** Open5e files every worn wondrous item as "Wondrous Item" with no tags, so no cloak, boots, belt or amulet ever fitted a paper-doll slot. `items.worn_slot` and `library_items.worn_slot` (one of head, neck, shoulders, hands, waist, feet, clothes; null when not worn there) say it as a fact; until migration `20261202090531` it was a slot-id tag, a slot word in the tags or subtype, or a word in the name, worked out on every read. `useInventorySlots` asks `itemFitsSlot` (`src/lib/inventory/wornSlot.ts`), which reads only `worn_slot` for the seven slots; rings and body armour go by `item_type`. Words are read once, by `deriveWornSlot` in that module, where an item is created from text: the Open5e magic-item mapper, an AI-generated item (`generatedItemPayload`), and the seed script. The item editor's **Worn on** select writes the column; for a new item it starts from `deriveWornSlot` as a visible suggestion until the DM chooses. An old bundle's slot-id tag becomes `worn_slot` on import (`upgradeItemWornSlot`, `legacyItems.ts`). The doll's empty slot always opens its picker, which names what goes there when the pack has nothing that fits. Open5e v2 also carries no weight for weapons and armour, so `baseGear.ts` holds the PHB table (identical in both editions but for the 2024 warhammer; prices too, since #1359) and fills null weights in the importer and, by the same migration, in existing rows.

**Open5e import layer (#554)** — every v2 fetch across items/spells/monsters/etc. goes through shared helpers in `src/lib/library/open5eApi.ts`: `rulesetForDocument()` maps a document's gamesystem to `2014`/`2024`/`null`, `fetchSupported5eDocumentKeys()` lists every 5e-gamesystem document (excluding non-5e gamesystems like a5e), and `fetchAllFromDocuments()` scopes a list fetch to those keys via `document__key__in`. Plain `document__key` is silently ignored on `/v2/items`, `/v2/weapons`, and `/v2/magicitems` — those endpoints otherwise return the full unfiltered cross-publisher set with no error — so `document__key__in` is the only filter used against any v2 endpoint, with a stray-document assertion (`fetchAllFromDocuments` throws if a returned record's document key isn't in the requested set) guarding against that failure mode recurring.

**AI Generator** — "Generate" opens the item's card in the Familiar (`useOpenGenerator().open("item")`, #1270): the concept with `@` items, type and rarity (all seven, with "mundane") as lists, a curse switch, ties and the picture (on, as the old panel had it). Also stamps the active campaign onto the generated item (#596) — this path built its own insert payload rather than going through `ItemDetail`'s form, so it had kept minting general items after #597 flipped the manual editor's default.

**Item Detail editor** (`/vault/:id?edit=true`) — a two-column form:

- **Portrait upload** — tabbed "Identified / Mundane" views; each has an independent image with focal-point control. The mundane image is shown to players before identification; the identified image is shown after.
- **Tags** — free-form tag array via `TagInput`.
- **Name, Type, Subtype, Rarity** — type drives which conditional panels appear below.
- **Weight + Cost** — weight uses `WeightInput` (supports lb/kg). Cost is a freeform string (e.g. "50 gp"). A rarity-based price hint is shown as a hint below the cost field for magic items.
- **Weapon section** (appears for weapon types) — damage rolls (multi-roll via `DamageRollsInput`), versatile damage (dice expression), range (e.g. "80/320 ft."), weapon properties checkboxes (finesse, light, thrown, two-handed, reach, heavy, loading, silvered, adamantine, etc.), and (2024 campaigns only, #557) a **Mastery** dropdown — one of the eight 2024 PHB mastery properties (Cleave, Graze, Nick, Push, Sap, Slow, Topple, Vex), stored in `items.mastery`. Definitions (label + full rules text, SRD 5.2, CC-BY-4.0) live in `src/data/weaponMastery.ts`; on import, mastery is extracted from the Open5e v2 `properties[]` array (`property.type === "Mastery"`). Shown on item views (`ItemSheet`, `ItemStatBlock`) only in 2024 campaigns.
- **Armor section** (appears for armor types) — Armor Class text field (supports formulas like "13 + DEX modifier (max 2)").
- **Magic Properties** (non-mundane items only) — "Requires Attunement" toggle + optional attunement-by text.
- **Charges / Quantity** — max charges, recharge roll (dice expression), recharge trigger (dawn/short rest/long rest). For ammunition items the section relabels to "Quantity / Count". Also: "Arcane Focus" and "Container" checkboxes.
- **Bundle Contents** (pack items) — ordered list of sub-items with quantities; when a pack is added to a player's inventory it auto-expands into individual rows inside a container.
- **Linked Spells** (non-mundane items only) — search and multi-select spells from the Spellbook to associate with this item (e.g. a staff that can cast specific spells).
- **Mundane Description** (non-mundane items only) — rich text field shown to players before identification.
- **Description** — rich text full item description shown after identification.
- **Written Contents** (`ItemWrittenContentsCard`) — optional in-world text the item itself carries (a ledger's pages, a contract's clauses, a scroll's text), distinct from Description, which is meta text *about* the item. The card is folded closed behind a "HAS WRITING" toggle (the Curse card's pattern): non-null content is a real signal (feather badge, tome tab in player journals), so the editor only opens once the DM declares the item carries writing. Inside the fold sit the editor, a caption stating what players will see, the "PLAYER WRITABLE" checkbox (campaign members may append their own writing at the table), and — on existing items — the entries journal itself (`ItemDocumentSection` with `hideContent`, since the content already sits above it in an editable box), so the DM can read, add and moderate entries without switching to the view sheet. Entries mutate immediately; they are not part of the form's Save. The parent `ItemDetail` keeps persistence: it derives `effectiveContent` from the card's models and writes NULL/false when the fold is closed. See "Document Items" below.
- **DM notes** — not a field on the editor any more. Your own items carry the always-open, autosaving `DmNoteBox` on the item page (column `items.dm_notes`), **never shown to players**, for GM-side asides, structural beats and foreshadowing; also in the docked scratchpad. Library items have none. See [dm-notes.md](dm-notes.md).
- **Curse** (non-mundane items only) — toggle + rich text curse description. The hint reminds the DM to reveal the curse via the party inventory panel once triggered.
- **Scope** — two-button toggle: "General — all campaigns" (`campaign_id IS NULL`) vs "Campaign — *active campaign name*" (`campaign_id = active`). New items default to the active campaign; SRD imports stay general. The Vault list and every downstream picker (`useItemIndex`: chat search, store inventory, crafting recipes, NPC inventory, encounters, loot tables, quests, party inventory) filter by this scope; a stored item id resolves through `useItemsByIds`, which does not.
- **Source** — freeform text for custom items; read-only link for Open5e imports.

**Re-scoping in bulk (#875).** The single-row control above cannot sort a
backlog, so every list that owns re-scopable content — the Vault, the
Spellbook, the Bestiary, Species, and all four Dungeon Craft tabs — carries a
**Select** action that turns the grid into a selection surface:
`BulkSelectableCard` puts a checkbox in whichever corner that list's card
leaves free, `BulkScopeBar` docks above the grid, and `useBulkCampaignScope`
issues one `update({campaign_id}).in("id", …)` per 200 ids. Three rules the
implementation turns on, each with a reason worth keeping:

- **The bar offers exactly the two scopes `CampaignScopeField` offers** — the
  active campaign, or every campaign — and no campaign picker, so the bulk and
  single-row controls can never come to mean different things. Filing into
  another campaign means switching to it, as it already did for one row.
- **"Select all shown" means every row passing the current filters**, not the
  48 the virtualiser has painted, and never a shared-library row (`isUuid` for
  items and species, `isSharedContent` for spells, `is_shared` for monsters).
  Where a list holds *only* library rows the bar says so rather than offering
  moves that cannot apply.
- **The selection is pruned to what is still shown, at move time.** Without
  that, selecting forty rows and then editing the search box left the batched
  write pointing at rows the DM could no longer see — the one way this feature
  could have silently re-scoped something nobody chose.

`src/composables/campaign/useMoveToCampaignFlow.ts` is the one place the
prune/mutate/toast/stop sequence above lives — all five surfaces (Vault,
Spellbook, Bestiary, Species, and `DungeonCraftEntityGrid` for all four
Dungeon Craft tabs) call it rather than hand-rolling their own block. The
toast wording is canonical from there: `Moved 3 items to Curse of Strahd.` /
`3 items are now available in all campaigns.` (singular: `1 item is now
available in all campaigns.`). Before this consolidation the five had drifted
three ways on punctuation and phrasing, and `DungeonCraftEntityGrid` never
branched on the destination at all — it always reported "Moved N entries.",
even when the destination was "all campaigns."

**Copying to another campaign (#598) — the canonical description; the other
feature docs point here.** Re-scoping *moves* a row: one row, somewhere else.
The other half of the need is a second, independent row the DM can then let
diverge — the whimsical campaign's Ashen Warden gets a silly hat and the
serious one does not. That is a different feature from the global flag, which
shares one row so an edit for one table changes it at the other.

The mechanism is `src/lib/campaign/copyToCampaign.ts` (pure planner),
`src/composables/campaign/useCopyToCampaign.ts` (reads, plans, inserts) and
`CopyToCampaignDialog.vue`, over the same eight tables `BulkScopeTable` already
names. **No migration backs it**: every one of those tables' INSERT policy is
already `auth.uid() = user_id AND (campaign_id IS NULL OR
private.is_campaign_dm(campaign_id))`, so inserting into another campaign the
account DMs has always been permitted. It reaches the DM two ways — the Select
surface's bar (so a shelf of homebrew travels in one action) and a
"Copy to campaign…" action on each detail editor.

**The audience never travels (#1292 PR 6b).** A copied NPC, faction, faction membership or world link arrives with
`audience: 'nobody', audience_members: []`: the source's `party` is the source campaign's party, not the target's, and a
member list names characters the target does not have. (A copied puzzle clears its audience to `nobody` for the same
reason.) It is cleared silently and never appears in the drop report.

Seven decisions worth keeping:

- **The target picker exists here and deliberately does not on the Move
  buttons.** The no-picker rule above keeps the bulk and single-row *scope*
  controls from diverging; both answer "where does this row live", and
  `CampaignScopeField` can only say "here" or "everywhere". A copy answers a
  different question — it creates a row where the original is not — so there is
  no single-row control for it to diverge from, and the active campaign is
  precisely the one destination a copy never wants. The picker therefore
  excludes every scope the selection already occupies.
- **The excluded scopes come from the selected rows themselves, not a
  caller-supplied campaign id (#875).** Every caller used to pass one
  `sourceCampaignId` — always the active campaign — but a bulk selection
  routinely mixes general rows (`campaign_id: null`) with campaign rows, and
  with ItemsView's "show all scopes" toggle, rows from other campaigns too. A
  caller-supplied scope could offer "All campaigns (general)" while a
  selected row was already general, or offer a selected row's own campaign as
  a target — both the exact same-scope duplicate the "no dangling reference"
  rule above says cannot happen. So the dialog fetches the source rows itself
  on open (`loadCopySources`) and excludes the union of every row's own
  `campaign_id`: a mixed selection (one general row, one from Curse of
  Strahd) excludes both "general" and Curse of Strahd, leaving every other
  campaign as a valid target. The same load also lets the target picker
  re-plan synchronously (`planCopyFor`, pure) each time the DM tries a
  different target, instead of re-fetching per pick.
- **A reference is dropped only when it would actually dangle.** The ticket
  said to drop cross-entity references; the rule that ships is narrower. A
  referenced row travels when the target can see it — `campaign_id IS NULL`
  (general, visible everywhere) or equal to the target. Only a row scoped to
  some *other* campaign is dropped, and the DM is told which by name **before**
  confirming, never after. Measured against production the day it was built,
  nothing would be dropped at all: 5 items carry `spell_ids`, 4 species carry
  species spells, and zero spells are campaign-scoped. So the report renders
  only when it has something to say — an empty "nothing will be dropped" panel
  on every copy would be ceremony.
- **Two references cannot be nulled, and are removed instead.** A loot entry
  without `item_id` fails `validateEntries`, so a dangling item entry goes
  whole. A species grant is the sharper case: a spell a trait gives
  (`mechanics.grants.spells`, copied with the species' trait rows) is removed
  from the list whole, because an entry with no `spell_id` names nothing, and
  the text beside it would not say what is gone. A `RollTableEntry` keeps its `label` without its
  encounter, so there only the link clears. The test: when a field's absence
  already means something else, the entry goes rather than the field.
- **Shared-library content is reported, never dropped.** A library row belongs
  to no campaign and cannot dangle — but a campaign sees a library source only
  once it is in `campaign_enabled_sources`, so a species copied into a campaign
  that has not enabled, say, Tome of Heroes arrives granting a spell it cannot
  look up. That gets its own panel, toned as a note rather than a loss, because
  the fix is one toggle in the target campaign and losing the grant would be
  worse. Only a species trait's `mechanics.grants.spells[].spell_id` can hold a
  library slug among the eight; `items.spell_ids` and `loot_tables.monster_ids` are `uuid[]` and
  cannot. The question is not asked at all when the target is "all campaigns",
  since there is no one campaign whose enabled sources could answer it.
- **The copy clears `source_document_key`, `source_record_key` and
  `source_revision`, and keeps everything else about where the content came
  from.** `items`, `spells`, `monsters` and `species` each carry a
  `<table>_source_identity_unique` index on
  `(user_id, source_document_key, source_record_key)` that is **not** scoped by
  campaign, so carrying those onto a copy of an imported row raises 23505. The
  copy is a fork of the import, not the import; `source_title`, `source_url`,
  `source_license`, `provenance` and `ai_provenance` all travel, because it is
  the same content and carries the same attribution obligation.
- **No "(copy)" suffix.** The three same-scope duplicate actions beside it —
  `ItemDetail`'s `cloneItem()`, `MonsterDetail`'s `duplicate()`, `ClassList`'s
  `duplicate()` — each append one, and they are right to: their copy sits
  beside its original and needs telling apart. A cross-campaign copy lands
  where the original is not, so the name is free.
- **Art is referenced, not duplicated, and quota is the database's job.**
  `image_url` and friends travel unchanged: both campaigns belong to the same
  account, so the copy points at the same object and nothing is ever written
  under `srd/`. That is sound only while campaigns share an owner — if they
  ever become shareable across accounts a copy must duplicate the object, since
  the original owner deleting it would break the copy, and there is a comment
  saying so at the spread. Quota needs no client check: `enforce_quota` sits on
  `monsters` and `puzzle_rooms` (and no other of the eight), so an over-limit
  copy raises `quota_exceeded` and the caller's existing `PaywallModal` catches
  it through `isQuotaExceeded`.

Two departures from the ticket, both stated out loud. Its acceptance criteria
ask for the action "from the list row": no card in any of the eight lists has
an overflow menu, and `BulkSelectableCard` intercepts card clicks while
selecting, so eight new kebab menus would have been a bigger and riskier change
than the feature. The Select surface is the list-side route instead. And the
copy does **not** navigate afterwards — see the [Sanctioned
exception](#sanctioned-exceptions) below; the new rows are in another campaign, which neither the page nor its
list can show, so the toast naming the destination is the only confirmation
available.

**The backlog this exists for is smaller than it looks, and deliberately not
migrated.** Of 1,919 globally-scoped items, 1,644 are published-source
catalogue loaded in a single day in March 2026 (`vom`, `a5e`, `wotc-srd`,
`srd`, `toh`) — global is the right scope for those forever, and 441 of them
duplicate `library_items` rows outright (#876). Roughly 275 are authored. So
nothing mass-assigns existing rows, the selection is never defaulted to
"everything global" (that would pre-tick the entire SRD), and the DM sorts what
they actually wrote.

**View mode** (`/vault/:id` without `?edit=true`) — renders `ItemSheet`, a clean reading layout with tabbed identified/mundane art, a stat block panel (type, rarity, weight, cost, damage, armor class, attunement, charges, properties), linked spells list, and the rich text description.

**Armour and effects are data, not text (#911 wave 5b, #1305).** An item carries `armor` (the mundane suit or shield, structured) and `mechanics.passive` (what it does while held: the same effects a feature has); `armor_class` is gone. Nothing at run time reads an item's text, its name or a conceptual key to learn either. In the editor (`ItemDetail`): the **Defense** card (`ItemArmorBlock`) follows the item type (`armorKindOf`: armor is body armour, shield is a shield; `armorOfType` drops armour of the wrong kind on save), offers the standard armours as presets in one select (`ARMOR_PRESETS` in `itemArmorDraft.ts`: choosing one fills category, base, Dex, Strength and Stealth, which can then be changed; the stored value is the fields, never the preset's name) and a shield as one number; the **Effects** card (`ItemEffectsBlock`) reuses the feature editor's effect list (`PassiveListEditor`, extracted from `MechanicsEditor`) with item mode on, which adds "Needs attunement" (`when.attuned: true`) and "Works without being worn" (`when.equipped: false`) to each effect's conditions (`PassiveWhenFields`). Both are validated by `parseItemArmor` / `parseItemMechanics`; an item that does not parse cannot be saved (`canSave`) and the cards list why. Readers word the armour with `armorText` (cards, sheet, chat drop, inventory stat block, Scriptorium) and list effects with `describePassive` on the item sheet (`itemRulesText.ts`); a player's projection withholds `mechanics` of an unidentified item, so the sheet shows nothing when it is absent. A body armour with no `armor` says "Choose its armor type." to someone who can edit it, and a library row says "Pick a typed version, or customise it." (the customise copy, `useCustomizeLibraryItem`, carries both `armor` and `mechanics`).

**Library magic items carry their passive rule (#1305 wave 6a, 2 Dec 2026).** Migration `20261202164319` gave 125 worn or held library items `mechanics.passive` (resistances, condition immunities, senses, AC, save and spell attack bonuses, advantage, climb or swim speed equal to walking), every effect gated `when.attuned` or, for an item needing no attunement, `when.equipped`. It came from the feature rules pass with `--kinds item` (brief `scripts/features/READING-items.md`, readings in `scripts/data/itemPassives/`). Still prose: an ability score an item sets or raises (Amulet of Health, the belts), charges and spells cast from an item, and anything that holds only in a situation. Those need vocabulary the engine does not have yet (6b, 6c).

**Charges are data (#1403, 2 Dec 2026).** An item's maximum is `charges` (it also counts ammunition, untouched); what a carried copy has left is `party_inventory.current_charges` (null: full); when they come back is `recharge`, structured: `{ when: dawn | dusk | short_rest | long_rest, regain: "all" | a number | dice, destroy_on_last?: true }` (`parseItemRecharge`, `formatItemRecharge` in `rules/items/itemRules.ts`; the old free text was converted once by `20261202192839`, and `legacyItems.ts` converts it in old bundles). The spells an item casts are `mechanics.spells: [{ spell_id, cost, level? }]`, on library rows too (`items.spell_ids` is gone). A rest recharges what the character carries (`private.recharge_carried_items`, called by `take_spellcasting_rest`, which returns `items_recharged`): dawn, dusk and long-rest recharges on a long rest, short-rest ones on either, dice rolled on the server and capped at the maximum. Casting goes through `useCastFromItem`: it spends the spell's cost and casts at its level, and spending the last charge of an item that can be destroyed rolls a d20 and asks before removing it on a 1. 285 library items carry their charges from the two-reader pass (`--rule charges`, migration `20261202193553`). The item editor's Recharge and Spells blocks are `ItemRechargeBlock` and `ItemSpellsBlock`.

**A weapon's own magic is `mechanics.weapon` (#1359).** `{attack?, damage?, magical?: true, crit_from?, extra?: [{label, dice, type?, against?, not_against?, on?: "natural_20", choice?: true}]}`, read for the attacks made with that item and nothing else the bearer does (`weaponMagicOf` in `src/rules/items/weaponMagic.ts`; the rules are in its docstring and `WeaponMagic`). It is not a passive effect: a held-item bonus would bonus every attack. Authoring: `WeaponMagicBlock` in `ItemDetail`, shown for weapon and ammunition types only (a +N segment sets attack, damage and magical together; emptied keys are left out and an empty weapon leaves `weapon` out), and `mechanicsOfType` in `ItemDetail` drops it on save when the type is changed to anything else, as `armorOfType` does for armour; `ItemEffectsBlock` keeps `weapon` when the effects change. Read: `itemEffectLines` words it on the sheet ("+1 to attack and damage rolls", "Flames: 2d6 fire damage (when you choose)"). Import: `magicWeaponMechanics` writes "+N" from a magic weapon's name as attack, damage and magical (any other magic weapon: `{weapon: {magical: true}}`), `magicAmmunitionMechanics` only a "+N"; a re-import never overwrites a hand-filled `mechanics` or `tags` (`mergeImportedItem`, `ITEM_OWNED_FIELDS` in `importBaseline.ts`: kept unless it still equals what the import last wrote or is empty). Ammunition is told by its name (the 2024 SRD files it under a `Weapon` category), and `ammunitionTags` writes the kinds its name says ("Ammunition" fits every kind). A stack is matched to a weapon by its item's tags, one or several, so library ammunition whose name says no kind has its tags set as data. `against` and `not_against` take only the creature types in `MONSTER_TYPES`. Generated: the item prompt asks for `weapon`, vetted by `vetGeneratedItemRules` through `parseItemMechanics`, written by `generatedItemPayload` for weapon and ammunition only. MCP: `mechanics.weapon` is documented in `ITEM_MECHANICS_DESCRIPTION` and checked by `parseItemMechanics`. Inventions: `inventionWeaponMagic` maps a declared `attack_bonus` (attack and damage rolls) and `extra_damage` on a weapon or ammunition into the draft's `item.new.weapon`, which `materialise_crafting_invention` copies into `mechanics` beside `passive`. A draft declares each bonus kind once, since two entries would add past the rarity's limit.

**What a player is sent, and what a throw says.** `get_player_visible_items` blanks `mechanics` while a copy is unidentified, unless the character being read for carries an identified one; every reader of the rules still asks each row. A thrown weapon's chat drop (`thrownDropOf`) carries no rarity, picture or text while its row is unidentified (its "Show Details" says what a pack would), and records `is_identified`, which `claim_item_drop` and `deliver_item_drop` give the recovered row. A whispered roll goes public on a critical only when it is certain: a 19 inside a wider range (`critNeedsHit`) stays whispered. It also says who was attuned (`attuned_member_id`): that character, and only they, get it back attuned (#1372, `private.deliver_item_drop`, which a claim and a grab both go through).

**Connections replace Held By** (#1084). The DM-only "Held By" chips (`useItemHolders`, gone) are the item's Connections block (`ConnectionsSection`, subject kind `item`, see [npcs.md](npcs.md)). Who carries the item is still read from the inventories and stores, as Held By read it: an NPC's or character's pack is an `inventory` record ("carried by", with the dashed `inventory` marker) and a shop shelf is a `store` record ("sold at"); everything else (who seeks it, whose relic it is, where it is kept) is a link. The block shows for vault items only, since a shared library item has a text id and no row to tie to, and never in the player view. "Contained In" (loot tables) is unchanged.

**Header actions on existing items:**

- View mode — "Give to…" (`ItemSendMenu`, which adds the quality and base choice to `GiveToMenu`): free to grab, Roll Need or Greed (when the table uses the rule), the party stash, or one hero straight into their pack, plus how many (#1437 t7; it replaced "Hand out…" with "Add to Party Stash", "Assign to Player" and "Drop in Chat") — and "Edit", which enters edit mode. Not "Send to…" (#895): this menu puts the item in front of the table, while "Send to…" means sending the record elsewhere everywhere else in the app.
- Edit mode — "Send to…" dropdown (`EntitySendMenu`, shared with the NPC/monster/spell editors, #895) holding Scriptorium export and Copy to campaign, plus separate "Clone" and "Delete" actions.

**Filter state** — search, type, rarity, source, and the "show all scopes" toggle are persisted in `useItemsUiStore` (`vaultSearch`, `vaultFilterType`, `vaultFilterRarity`, `vaultFilterSource`, `vaultShowAllScopes`) so they survive navigation within a session.

---

**An entry on its bases (#1359).** One "Flame Tongue" that comes on a longsword, a greatsword and so on, instead of a row per base. `items.bases` and `library_items.bases` hold `{name?, items: [{item, image_url?, focal_point?}]}` (`ItemBases` in `src/types/itemRules.types.ts`): an explicit list of library items (a base is always a mundane library item that has no bases of its own; `private.validate_item_bases` refuses an unknown, duplicate or nested one), each with the entry's picture on it. An entry with bases has no damage, armor, properties, mastery, range or weight of its own: the editor saves them empty and the base held gives them. `bases.name` is a pattern with `{base}` ("{base} of Wounding"); without one the held item is "Flame Tongue (Longsword)". A row that holds the entry names one listed base in its own `base_library_item_id` (seven tables, see `src/lib/itemRef.ts`), and the held item is composed on read by `heldItem` (`src/rules/items/heldItem.ts`), never stored. Authoring: `ItemBasesBlock` in `ItemDetail` ("Comes on", offered for weapon, armor, shield and ammunition; `itemBasesDraft.ts` holds the edits). Its quick adds ("All swords", "All axes", "All melee", "All ranged", "All light/medium/heavy armor", "All shields") read the base rows' own data at the click and write each base out by id; a category is never stored, so a library row added later is not matched by an old entry. A sword and an axe are told apart by the row's name at that click only, because the library's subtype says "Martial Melee Weapons" and nothing finer. Each base has its own picture (`ImageUpload`, bucket `item-images`). Validation: `parseItemBases` (strict; also the MCP check, `itemBasesProblem`). Reading: `ItemSheet` shows `ItemComesOn` (the bases with their pictures; picking one previews the held item through `heldItem`), a held item (id `entry@base`) opened anywhere asks for its canon clues, connections and loot tables by `entryIdOf(id)`, and `ItemDetailView` reads the entry a held reference names. Card Forge (`useItemCardData`) and the Scriptorium item embed (`useEntityEmbedData`, `formatItemForScriptorium`) print "Comes on: ..." for an entry and the composed item for a held reference. A re-import never overwrites `bases` (`ITEM_OWNED_FIELDS` in `importBaseline.ts`). `supabase/checks/content_integrity.sql` checks that every listed base exists, and the base half of every `entry@base` held in an id list (`encounters.item_ids`, roll table refs, loot tables, downtime rewards, table question options). Deleting an own entry sets the referencing rows' `item_id` to null and their base goes with it (`private.enforce_item_base`); deleting a base that is held or listed is refused by the foreign key. The base pictures are in jsonb, so a deleted entry's pictures are removed with its other files (`deleteItem` in `useItems.ts`) only when nothing else references them.

**The library keeps one entry per magic item (#1359 part c, `20261201121717_fold_item_families`).** 88 families of repeated rows (one per base: 1,008 rows) became entries on bases; a row's picture is its base's in the entry's list, and `provenance.folded` names the source records the entry stands for, which is how a re-import leaves them out (`withoutFolded` in `src/lib/library/importBaseline.ts`). What an entry's magic does to the armour it is made from is `mechanics.armor` (`ArmorMagic`: mithral's no Stealth disadvantage and no Strength requirement, Agile Armor's extra Dexterity), applied by `heldItem`. A base's name inside another is written by `heldName` and, the same, `private.held_item_name` ("Crossbow, hand" makes a "Hand Crossbow (+1)"). Item pickers find an entry by every name it is held under: `useItemIndex` gives it a `match_text` (`heldNames`), which `EntityCombobox` searches, with the names that say the words themselves first. Words that came without a reference (an AI's loot or recipe, an import) find an entry the same way and are put on the base they name, else a random one (`src/rules/items/namedItem.ts`; `fetchRefsNamed` where the rows must be read first). A re-import protects `ITEM_OWNED_FIELDS`, which since this covers price, weight, damage, type and attunement as well as the rules. A backup or bundle from before the fold still names the old rows: `upgradeFoldedItems` (`src/lib/campaign/foldedItems.ts`, run when the file is parsed) turns them as the migration did, and gives a row that holds an entry which has gained bases since one of them at random. An invention that makes an existing entry names it on a base (`chooseBases`, `supabase/functions/_shared/invention/candidates.ts`).

### Document Items

Any item can carry `items.content` — the object's own in-world writing (a ledger's pages, a contract's clauses, a scroll's text), Tiptap JSON like every other rich text field. It is NULL for an ordinary item, and distinct from `description`, which is meta text *about* the item rather than words the item itself carries. The editor persists NULL rather than an empty Tiptap doc when the field is blank, so "has content" stays a real signal rather than a presence check on an empty string. Document-ness is also an explicit declaration, not a side effect of typing: the editor card is folded behind a "HAS WRITING" toggle, and unfolding it off persists `content: NULL` and `content_player_writable: false` (drafted text survives in the session until save, mirroring the Curse card). Unsaying "has writing" therefore also locks the player composer, since the `item_entries` INSERT policy gates on `content_player_writable`.

- **`content_player_writable`** — the "PLAYER WRITABLE" toggle in the editor. When on, campaign members may append their own writing to the item; the DM can always write regardless of the flag.
- **Identification gating** — `content` is masked by `get_player_visible_items()` exactly like `description`: hidden (returned NULL) while any of the player's copies of the item is unidentified. That projection is `returns setof items` with a hand-maintained positional column list, so widening `items` with these columns required recreating the function in the same migration (see `20260724000005` for the outage this pattern guards against).
- **`library_items` rows are never documents** — the shared catalog table has no document columns. `normalizeLibraryItem` (`src/lib/items/normalizeLibraryItem.ts`) patches `content`/`content_player_writable` to `null`/`false` at the fetch seam (`useItemsByIds`, `useResolvedItem`) for every shared row; leaving them `undefined` on the raw row would read as "has content" to a `!== null` check, putting the feather badge on every SRD item.

**Player writing (`item_entries` table)** — append-only, never a shared column, so entries survive concurrent writers without clobbering and carry their own authorship:

Entries belong to UUID-backed Vault items only: `item_entries.item_id` references
`items(id)`, while shared-library item ids are text slugs. The inventory and
item-detail surfaces therefore do not offer the composer for shared-library
items; copy one to the Vault before adding campaign writing.

- Each row carries `item_id`, `campaign_id`, `user_id` (author), `party_member_id` (the in-fiction hand — null for the DM, or for a departed character), and `content` (Tiptap JSON, capped at 50,000 characters — the app's first player-writable long-text column).
- **Soft ink** — authors may revise their own entries while still in the campaign (`item_entries_update` policy). Dropping that policy would make entries immutable ("hard ink") if that is ever wanted.
- **DM moderation** — the DM can delete any entry at their table regardless of authorship; an author can also delete their own. Nobody else can touch another author's entry — "nobody rewrites someone else's ink" is RLS structure, not an app-level rule.
- **The anchor guard trigger** (`guard_item_entry_anchors`) — `item_id`, `campaign_id` and `user_id` are immutable after insert, and `party_member_id` may only ever fall to `null`, never retarget to a different character. It exists because an `UPDATE ... WITH CHECK` policy cannot see the row's pre-update (`OLD`) values — only a trigger can — so without it an author could retarget their own already-`USING`-approved row onto a locked item (bypassing `content_player_writable`, which only the INSERT policy enforces) or into a different campaign they happen to belong to. The one legal transition — `party_member_id` falling to `null` — has to stay legal, because deleting a character (`ON DELETE SET NULL`) performs a real `UPDATE` that fires this same trigger.
- Reading follows campaign membership alone (`private.is_campaign_member`), deliberately with no item-visibility gate: entries are the table's own writing, not a DM secret. Anything players must not read yet belongs in `items.content` (masked by the projection until identified), never in an entry.
- Live: `item_entries` rings the campaign doorbell on every write, and `SIGNAL_KEYS` maps it to the `item-entries` key — the object is a prop passed around the table, so a new entry has to reach everyone, not just refetch for whoever wrote it.

**Rendering** — one shared component, `ItemDocumentSection`, mounts in the DM's `ItemSheet`, the DM's `ItemDetail` editor (with `hideContent`, thread-only, below the content editor box), the player's inventory `ItemDetailPanel`, and the player journal's `PlayerJournalTomeTab` (see `player-portal.md`). It renders `content` read-only (unless `hideContent`), then the `item_entries` thread with a composer only when `canWriteEntries`, a campaign is active and the id is a UUID-backed Vault item. A DM opening a library item is told to copy it into the Vault before adding writing. Every parent decides who can write, who can moderate, and which party member id to stamp via props — the component itself has no DM/player branching.

---

### Player Inventory (`/play/inventory`)

DMs can add gear by name during play and link it later in a character's item
details or from **Make catalogue item** in Party → Packs. The same panel can link
an allowed Vault or library entry, create a new campaign item with basic rules,
or generate one with the existing item AI. Linking changes only the reference
on the existing inventory row, so quantities, ownership, position and notes
survive. A failed link can be retried with the item already created.

The Player Inventory is the richest player-facing view in the portal. It is specific to the authenticated player's linked party member (or the played character when a DM plays one at the AI table).

#### Paper Doll

The character's own doll (7.5rem × 15rem, one 512×1024 cell) is shown on the left (#975). It is drawn from the character's portrait ("Make my doll", 79 credits, about 75 s; a player without credits taps "Ask my DM" and the DM draws it from their own credits, from the party page row or the character's inventory; see player-portal.md), else the species' doll, else a size template. The figure shows one outfit (underclothes, clothes, robes, light/medium/heavy armour) chosen from what is worn. Worn items are shown in labelled slot wells in a column either side of the figure (Head, Neck, Shoulders, Body, Clothes on the left; Gloves, Ring, Waist, Boots on the right), never drawn on the figure. The doll is three picture sets drawn once, then swapped by what is worn and carried: a garb sheet (underclothes, clothes, robes), an armour sheet (light, medium, heavy) and a burden sheet (encumbered, heavily encumbered, over encumbered). Each sheet is 1536x1024 with three 512x1024 cells, one figure per cell. "Make my doll" costs 79 credits and takes about 75 seconds: the `character_doll` base of 150 (three pictures' worth) times OpenAI's image multiplier times the 1536x1024 size multiplier, the same formula as every OpenAI picture (`useCharacterDollCost`, `generate-character-doll`), so it moves with the admin's rate. Layout is measured from the transparent alpha, not asked of the model: the anatomy (head, shoulders, soles, crown centre) comes from the underclothes cell, a per-outfit `figureShift` moves each outfit's figure into that frame (the model drifts figures sideways per cell), and the cuts between cells are found algorithmically in the empty transparent gap between figures (`sheetCuts`), not at a fixed 512 and 1024, because a laden figure's pile can spill into its neighbour's cell. A sheet whose figures touch has no gap to cut in, so it is redrawn once. A hairline runs from each well to its place on the measured body (`slotAnchors(art.layout.anatomy)`, geometry in `legendLine`, measured from the DOM by `useDollLegend`), not at fixed offsets:

| Slot      | Label     | Matching logic                          |
| --------- | --------- | --------------------------------------- |
| head      | Head      | tags: helmet, hat, hood, circlet, crown |
| neck      | Neck      | tags: amulet, necklace, pendant         |
| shoulders | Shoulders | tags: cloak, cape, mantle, pauldrons    |
| body      | Body      | item_type === "armor"; an unlinked free-text row can match an exact catalogue name and is linked when equipped |
| hands     | Gloves    | tags: gloves, gauntlets, bracers        |
| ring      | Ring      | item_type === "ring"                    |
| waist     | Waist     | tags: belt, girdle, sash                |
| clothes   | Clothes   | tags: clothes, clothing                 |
| feet      | Boots     | tags: boots, shoes, sandals, footwear   |
| main_hand | Main Hand | all items (no type restriction)         |
| off_hand  | Off Hand  | all items (no type restriction)         |

The "Clothes" slot has a warning state (amber outline) when empty and equippable. Clicking a slot that has an item opens `ItemDetailPanel`. Clicking an empty slot opens a modal listing inventory items eligible for that slot; selecting one equips it. Equipping a stacked item automatically splits off qty 1 into a new equipped row.

To the right of the silhouette, weapon slots (main hand / off hand) and an "Other" section for catch-all equipped items are shown as `EquipSlotRow` rows.

#### Attunement Tracker

Below the doll: three pip dots. Filled pips are colored `bg-primary`; empty pips are `bg-muted`. Counter shows `n/3`. Hovering a filled pip shows the item name.

#### Coin Purse

One row per coin of the campaign's currency (see **Currency** below), each editable inline via `CoinRow`. A "Drop Coins to Chat" button opens a form for selecting amounts to drop; confirmed drops deduct from the player's purse and post a campaign chat message.

#### Currency (#934)

A campaign's coins are its own config, not D&D's five. `campaigns.currency` holds `{ default_key, denominations: [{ key, name, abbr, value, color, makes_change }] }`, highest value first, `value` counted in the campaign's smallest coin (exactly one coin is worth 1, so every amount has exact change). Every campaign starts on the 5e set (`DND5E_CURRENCY`, `src/systems/dnd5e/currency/`; electrum does not make change) and the DM edits it in Canon, under "How the world works" (it was Campaign settings' Currency tab until #1226 story 5).

- **Everything that holds coins holds a coin map** `{ "<key>": count }`: `party_members.coins`, currency loot (`payload.coins`), currency drops and loot-chest atoms (`coins`), vendor and player offers (`price`), loot-table currency entries and encounter pools (`coins`), downtime gold effects (`gain` / `spend`). Migration `20261101161919` converted every old five-key shape and dropped the purse's five columns. `party_members_coins_valid` holds counts to whole and non-negative.
- **Prices stay text** ("50 gp", "1,500 gp", "2 gold") and are read with the campaign's abbreviations and names (`parsePrice`, `src/lib/currency/currency.ts`). A bare number is read in the **default coin** (the maintainer's call, 1 Nov 2026: "Any number that doesn't have an identifier gets treated as base"), so "50" is 50 gp in 5e and 50 dollars in a dollar campaign. Library prices are 5e text; in a campaign without that coin they show as text and are not offered for automatic purchase.
- **Paying makes change** (`private.pay_coins`): the coins needed are taken highest first without breaking any; a remainder breaks the smallest coin still held and the change comes back in coins that make change. Nothing else in the purse moves (the old sale re-packed both whole purses and wiped electrum). `claim_vendor_offer` (only offers a DM posted), `claim_player_offer` and `apply_downtime_effects` pay this way, in one transaction with the rest of their write; `give_coins` and drops hand coins over as they are.
- **A purse is written one coin at a time, never as a whole map.** `adjust_purse` (signed counts: the purse's +/-, a drop's debit, a claimed chest coin) and `set_purse_coin` (a typed count) each change only what they name in one UPDATE, under the caller's RLS. A client that sent the whole map would undo whatever changed since it last read it: a second click before the refetch, a drop claimed, coins given. Both refuse a coin the campaign does not have, so a removed coin cannot come back through a stale chest or table.
- **Removing a coin converts what it held** (`private.campaign_currency_changed`, after update of `campaigns.currency`): purses, unsent currency loot, loot tables, encounter pools, chat history and downtime effects re-express the removed coin by value in the remaining change-making coins. When the removed coin was the one worth 1, the others are recounted in the new smallest coin, and the conversion uses the rate between the two units read off the coins both currencies keep (5 cp become half a silver, never 5 silver). It refuses instead of rounding when an amount cannot be paid exactly in what is left, or when coins are removed and revalued unevenly in the same save. Renaming or revaluing a coin keeps every count; the key never changes, which is why the editor derives it once from the abbreviation.
- **Display and entry** go through `CoinAmount` and `CoinInput` (`src/components/currency/`), never a hand-rolled five-coin grid, and labels come from the denominations.
- **The AI** gets the campaign's coins with every loot, downtime and invention request (`supabase/functions/_shared/currency.ts`), and the stored prompts ask for coin maps. Invention values (`value_cp`) are counted in the smallest coin, whatever it is called.

#### Carry Weight Bar

A horizontal progress bar below the paper doll / coin purse row shows carry load:

- **Burden portrait** — 60×84px picture of the character's own doll: the outfit figure when unencumbered, otherwise the matching cell of the doll's burden sheet (`burdenPicture()` in `src/lib/paperDoll/dollStack.ts`, passed to `PlayerCarryWeight` as `burdenPicture`). Burden pictures stand alone and are never shifted.
- **Burden levels** — Unencumbered (≤STR×5 lb), Encumbered (≤STR×10 lb), Heavily Encumbered (≤STR×15 lb), Over Encumbered (>STR×15 lb). All thresholds scale by the species' size factor (Tiny ½, Small/Medium 1, Large 2); a species or subrace trait whose `mechanics.passive` carries a `size` effect with purpose `carry` (Powerful Build and its kin) moves the size up one step for this (Medium → ×2, Large → ×4), through the engine's `resolveCarrySize` (#911 wave 3a). The effect is read, never the trait's or the species' name (#1288; until wave 3a it was a `carries_as_larger` flag inside the trait, and `traitTextCarriesAsLarger` matched the words); a DM sets it per trait in the species editor's "Always in effect" section. Rules in `src/rules/carryCapacity.ts`.
- **Bar color** — primary (green) → amber/70 → amber-500 → destructive (red) as load increases.
- **Capacity override** — clicking the capacity figure opens an inline edit input. Accepts absolute values (`150`), multipliers (`*2`), or additions (`+30`). An amber color and override expression are shown when a custom value is active. A reset button restores STR×15.
- **Extradimensional containers** — items inside a container tagged `extradimensional` contribute 0 weight to the total.

#### Container Sections

All containers are rendered as `ContainerSection` components with drag-and-drop reordering (via `vue-draggable-plus`, persisted as `sort_order` integers):

1. **Backpack** — always present, default location for newly added items.
2. **Belt** — always present, a quick-access slot.
3. **Custom containers** — inventory items that have `is_container = true`. Created by promoting an existing inventory item via the "Add container" picker. Items tagged `container` in the Vault auto-set `is_container` on add. Each custom container section shows its label (item name) and a summary: the item count, the weight **including the container itself** (its own weight is in no row, so the header is the only place a player can read it), what it weighs empty once the contents add anything, "contents weigh nothing" for an extradimensional one, and where it sits when that is not the backpack ("on belt", "stored elsewhere", "in Pack"). Its `⋯` menu (`ItemRowMenu` with `asContainer`) moves it between backpack, belt and storage, removes it, or makes it **a plain item again**.

**The container switch goes both ways, at any time.** Auto-promotion on add is a guess, and sometimes a player just wants the sack in their pack. "Use as a plain item" (`makePlainItem`) tips whatever the container holds out into the place the container itself sits (the backpack, belt, storage, or the container it is nested in; a worn one empties into the backpack), asking first when it holds anything, then clears `is_container`. The plain row's menu offers "Use as a container" back for any carried item that can hold things (`holderItemIds`: tagged `container`, or a pack with bundle contents); the "Add container" picker still promotes anything else. A container is never offered the stash or another container as a destination: the first would strand its contents with the character, the second could make two containers hold each other.

Within each container, items are shown as `ItemRow` rows supporting:

- Quantity adjustment (+/− buttons)
- Move to another container or location via the row's `⋯` menu (shown at every width). Where drop, split, sell and remove are inline, the menu holds only the move targets and the container switch; on a phone those secondary actions all move into the one menu (`ItemRowMenu`, with "Move to"), so the name has room and moving does not depend on drag
- "Drop to chat" (a player) — removes from inventory and posts an item-drop chat message. The DM has "Give to…" beside the row's `⋯` instead (#1437 t7, `rowLoot.ts`), which also replaces the menu's list of heroes to give to
- Split stack (prompts for qty, creates a second row)
- Open detail panel
- Sell (opens detail panel pre-scrolled to sell form)

#### Stored Elsewhere

Items with `location === "stored"` (not on the character's person) are listed in a separate section. No carry-weight contribution.

#### Party Stash

Items with `carried_by === null` (shared party inventory) are shown in a read-only-ish section. "Show carrier" label is displayed. Party stash items can be moved to the character's own locations.

#### Add Item Form

A sticky form at the bottom of the page: a combobox searches the full Vault by name, a quantity field, and an "Add" button. If a Vault item has `bundle_items` (pack), adding it auto-creates the pack container and expands sub-items inside it. An item the player adds themselves arrives identified, whatever its rarity (a self-added Cloak of Protection otherwise read "Art Object / Mundane" with no way to attune it); only an item the DM hands out arrives unidentified (`is_identified = false`) when it is magic. Mundane items are always identified.

#### Item Detail Panel (`ItemDetailPanel`)

Slides in when any item row or slot button is clicked. It leads with what you can do with the item (#973): the art is a thumbnail that opens the lightbox, a one-line summary (`itemDetailSummary.ts`) says what the item is, then the applicable actions as touch-sized buttons (Equip or Unequip straight into its natural slot and asking only when there is a real choice, Attune or End attunement with the three-item limit said plainly, Spend a charge, Consume, and Drop to chat or, for the DM, Give to…); rules text, notes and selling follow. Shows the linked Vault item's full data (identified or unidentified depending on `is_identified` flag) plus inventory-instance data:

- Notes field (per-instance notes)
- Attunement toggle with 3-slot guard (disabled when 3 already attuned and item is not yet attuned)
- Charge tracker (optimistic local state, synced via watch on `[props.inv?.id, props.inv?.charges]`)
- Identification — DM-only "Identify" button (hidden while playing a character at the AI table)
- Equip / Unequip button
- Consume button (removes the item row)
- Sell form (posts a player offer to campaign chat)
- Written Contents section (document items only) — see "Document Items" above

#### Live Sync

The inventory subscribes to real-time Supabase changes via `useInventoryLive()`, so inventory updates from the DM (e.g. sending an item to a player) appear immediately without page refresh.

---

## Spellbook

### DM View (`/spells`)

The Spellbook is the DM's master spell compendium, holding both imported SRD spells and custom homebrew spells.

**List view** — paginated (50 per page, `keepPreviousData`), filterable by:

- Name search (debounced 400 ms)
- Level (0–9 button group; 0 = Cantrips labeled "C")
- School (all 8 schools)
- Class (Barbarian, Bard, Cleric, Druid, Fighter, Paladin, Ranger, Rogue, Sorcerer, Warlock, Wizard, etc.)
- Source (dynamically populated)

**Shared library spells** — the per-user "Sync from Open5e" button is gone. Spells use the same per-campaign Sources panel as items (`SourcesPickerPanel.vue`, backed by `get_library_spell_sources`) — `SpellsView.vue` gates its list through `campaign_enabled_sources`, exactly like the Vault and Monsters. Open5e imports living in the `spells` table are legacy; the shared catalogue now comes from `library_spells`, merged with the user's own rows by `browse_spells` (the Spellbook page) and the slim `useSpellIndex` (pickers); a spell opens in full through `useSpellsByIds`.

**A library picture is stored on the row it shows (#1292).** `library_monsters` (`image_url`, `cutout_url`, `portrait_focal_point`), `library_spells` and `library_items` (`image_url`, `image_focal_point`) hold the library's own art, and `focal_point_checked_at` says when an admin last looked at the focal point. Until #1292 the same art was held a second time in `library_monster_art_canonical`, `library_spell_art_canonical` and `library_art_defaults`, and three `sync_library_*_art()` functions copied it over. The files sit under `spell-images/srd/`, `monster-images/srd/` and `item-images/srd/`, admin-write-only. A spell that comes in without a picture takes a same-named spell's (the other ruleset's copy; the lowest id decides), in `scripts/seed-library-spells.ts` (`resolveSpellArt()`), and an item a same-named item's; a re-import never blanks a stored picture. A person's own picture over a library monster or spell is a `library_art_overrides` row (kind, entry id), theirs alone to read, merged per field over the row.

**An admin's spell art edit is the library's art (#965).** For any other DM, a picture or focal-point edit on a shared spell is a personal override in `library_art_overrides`. For the app admin it writes every `library_spells` row showing the same picture, namesakes included (found by `image_url`), and the upload goes under `spell-images/srd/` (`writeCanonicalLibraryArt`).

**Canonical art stays under `srd/` (#952, #978).** Library art never lives under a user uuid. `npm run library:move-art` moves what still does (`library_items`, `library_monsters` and `library_backgrounds` rows) to `srd/` of the kind's bucket (`item-images`, `monster-images`, `background-images`): dry run by default, `--write` to apply, old files and per-user rows left untouched, `--out` keeps the old-to-new URL record. `npm run check:images` scans every stored image URL and exits 1 when one no longer resolves, naming the bucket, the file and the columns that point at it; an original that is gone while its `_w600.webp` variant survives is reported apart as restorable.

**Regenerating canonical art.** `npm run library:art` (`scripts/generate-library-art.ts`) makes canonical art for a library spell or item with the app's own pipeline: the text model writes the subject, the image base prompt and the platform image model render it at the entity image size, and the result is stored as WebP with the AI mark in the original and every variant. `generate` writes candidates and a manifest to a folder and spends money only with `--yes-spend`; a person looks at them and marks the keepers `approved`; `publish` is a dry run unless given `--write` (and `--yes-production` for the hosted project), and then stores the files under the bucket's `srd/` folder, writes the canonical row or item default, updates the library rows and registers image provenance.

**How library item art is staged (#955).** Library art belongs to no campaign, so the tool supplies the setting the app would take from a campaign's `ai_setting_prompt` (`itemSetting`). Without it the model invented its own backdrops (sunlit castles, concept sheets with lettering, studio shots). Every item shares one thread (a painted still life in a cold northern world: frost, a cold palette, one warm light, no people or writing), but the scene varies with the item's type, so a thousand items do not share one backdrop. Long things (staffs, rods, polearms, bows, swords, a 10-foot pole) stand upright in a rack or against a wall or tree. Body armor goes on a stand. Wands stand in a small wand stand. Everything else rests on a surface that suits it. Each item keeps its scene from run to run. The subject writer is told the scene is fixed, because the prompt lets the subject override the setting, and a subject that adds "against a plain grey background" otherwise wins. A library row with no description gives the text model nothing to stage, so write that item's subject with `--subject`. Variants of one item share one picture through `--also` ("Holy Avenger (Dagger)" and the other 38 Holy Avenger rows show the Holy Avenger's). `--image-model gpt-image-2.6-sunburst` renders on the stronger model at the same token cost as the platform's flare. The OpenAI organization allows 5 images a minute (#962); the tool waits out a 429 itself.

**Focal points of library art (#965).** `publish` asks the platform text model where the new picture's focus is (the creature's face, the centre of the item, the heart of the spell; it is shown the 400px variant) and writes that point with `focal_point_checked_at` null, on the canonical or default row and every library row the picture lands on. A new picture always replaces the old point, because that point belonged to the picture it replaces; a failed guess clears it rather than keeping it. The admin focal-point queue lists every picture whose point no person has confirmed, in a fixed-height scroll window so the panels below it stay reachable. Species, backgrounds and classes are queued per name rather than per picture (their 2014 and 2024 rows share one picture), names without a picture included, and only for those three the review window adds or replaces the picture: it is uploaded under the kind's `srd/` prefix, written to every row of the name with the point cleared and unchecked, and the old file is left in place because a DM's copy may still use it. `library_species`, `library_backgrounds` and `system_classes` carry `focal_point_checked_at` for this (`20261011190104`). The same model filled every library picture that had no point on 4 Oct 2026 (1,882 pictures); image saliency (`sharp`'s attention crop) was tried first and put a magmin's point on its feet.

**A focal point is a percentage of the picture, never of a frame (#966).** From 28 Apr to 4 Oct 2026 `FocalPointPicker` showed the picture cropped into a 3:4 box and stored clicks relative to the box, so points set by hand in that window sat too close to the middle on any picture that is not 3:4. On 5 Oct 2026 `scripts/convert-box-focal-points.ts` converted the 160 user-owned points that this moved (median 1 percentage point, largest 15 on a 3:2 picture). Library art needed nothing, because every library point was written by a script or re-checked in the fixed queue. The script, and its `--restore` mode for undoing that run, were removed on 28 Oct 2026 once the conversion had settled (#1116).

**Reading one spell is the Bestiary's journey.** The maintainer asked for spells to "have the same UX journey feel as monsters and NPCs", so `/spells/:id` is a child route of `/spells` exactly like `/monsters/:id` (see [combat-encounters.md](combat-encounters.md), "Reading one monster"): `useDetailModal("/spells")` keeps the grid mounted under `SpellDetailModal` on md and up, and below md the route is a `fullscreenMobile` takeover drawn by `SpellSheetMobile` on the shared `EntitySheetMobile` shell (the monster and NPC phone sheets run on it too). The grid is art-led like the Bestiary's: `SpellGridCard` over `EntityGridCard`, the school colour as the accent bar and the level ordinal as the badge on the art. `browse_spells` returns each row's art (`20261008231958`), resolved the way the detail page resolves it (the caller's override, then canonical art, then the row's own); `useSpellWithArt` is that merge for the modal and the page. In the read sheet the description and higher levels sit in titled torn panels (`TraitList`'s free-text slot), the description with the drop cap. A custom spell the DM can edit carries the DM note (`DmNoteBox type="spell"`, a private `entity_notes` row, see [dm-notes.md](dm-notes.md)); a library spell never does. Saving returns to the bare `/spells` list at every width, like monsters and NPCs (see [Sanctioned exceptions in npcs.md](npcs.md#sanctioned-exceptions)). Editing on a phone keeps a slim bar (View · name) because the takeover hides the app's bars. The player portal's Spellbook keeps its own click behaviour (`EntityGridCard`'s `activates` mode emits instead of navigating). "At Higher Levels" stays a plain-text field: the Cardforge spell backs and the Scriptorium import print it as text.

**AI Generator** — the spell editor's own "Generate" (`SpellDetail`, behind the level advisor's Skip on a new spell) opens the **Fill the sheet** card (`spell_sheet`, #1270): the same inputs and price, written into the open form with nothing saved (`useAskFormFill`; `SpellGenerateDialog` is gone). The Spells list's "Generate" opens the spell's card in the Familiar (#1270): level as Cantrip to 9th, school as a list, the spell-effect picture (on). Stamps the active campaign onto the generated spell (#596) via the same fix as the item generator — `spellInsertFromAi()` is a pure AI-output adapter with no campaign awareness, so the generate step adds `campaign_id` itself rather than teaching the adapter about campaigns.

**Spell Detail editor** (`/spells/:id?edit=true`) — a three-column layout on wide screens:

- **Left column** — portrait upload with focal-point, source field (read-only link for Open5e imports, editable for custom spells).
- **Center column** — core mechanical fields:
  - Name
  - Level (Cantrip through 9th) + School (Abjuration, Conjuration, Divination, Enchantment, Evocation, Illusion, Necromancy, Transmutation)
  - Casting Time (standard options: Action, Bonus Action, Reaction, 1 Minute, 10 Minutes, 1 Hour, 8 Hours, Special) + optional custom text for Reaction/Special
  - Range (Touch, Self, 5/10/30/60/90/120/150/300/500 ft., 1 Mile, Sight, Unlimited, Special)
  - Duration (standard options including instantaneous, 1 round, up to 1/10 minutes, 1/8/24 hours, Special, Until Dispelled) + Concentration and Ritual toggles
  - Components (V/S/M checkboxes) + material component text field
  - **Mechanics block**: Attack/Targeting type (Melee Spell Attack, Ranged Spell Attack, Saving Throw, Utility/No Attack), save attribute and "effect on successful save" (for saving throws); damage rolls (multi-roll `DiceInput`); area of effect (shape + size)
  - Spell description — rich text editor
  - Higher level effects — rich text editor
  - **Scope** (`CampaignScopeField`, #596) — "General — all campaigns" (`campaign_id IS NULL`) vs "Campaign — *active campaign name*" (`campaign_id = active`). New spells default to the active campaign; editing an existing spell never moves it off its stored scope, even a general one. The spell index and `browse_spells` filter custom rows to `!campaign_id || campaign_id === activeCampaignId` — SRD/library spells are always general.
- **Right column** — class list (multi-select checkboxes for all spellcasting classes)
- **Spell level advisor** — the Familiar's Spell level card (#1449 round 5, see ask-grimoire.md "Advisors are cards"): opened by the spell editor's **Advise on level** button, and by itself on `/spells/new`. Asks school, effect type, intensity/damage dice, targeting and save, duration and riders; outputs a suggested spell level and, on Apply, writes it and the mechanical fields into the open form.
- **What the advisor goes by** (reviewed 18 Nov 2026, at the maintainer's ask: it was one of the first things in the codebase). Its purpose is unchanged: a DM builds a creative spell without breaking the game, and is told why a level fits. Damage follows the Dungeon Master's Guide (2014) "Creating a Spell" spell damage table, one column for one target and one for several, with its rule that a spell doing nothing on a save or a miss may deal a quarter more (`SPELL_DAMAGE_TABLE`, the same table the panel shows; the old benchmark table was invented and is gone). Healing keeps its own scale, fitted to published healing, which sits far below the damage table. Everything else is the app's own weighting, named in `ADVISOR_WEIGHTS`. The advisor starts from the spell's own fields (`advisorFieldsFromSpell`): dice, save, area (a radius counted by how far across it reaches), duration, and the "Besides damage" entry, whose conditions are graded by the share of a creature's turn they cost (`CONDITION_SHARES`, the fight rules' own measure) and whose endings count against it: a save every turn, ending when harmed, breaking free, humanoids only. Buffs, utility and puppet-style control stay a question the DM answers against published examples: such effects cannot be read off fields. **`npm run spells:advisor-check`** runs every SRD spell that can be read through the advisor and reports how often the book's level falls in the suggested range: 75% of 204 after this review, 69% before (control spells 51%, from 35%). Most of the misses left are spells whose damage or condition is incidental to what they are for (Teleport, Wish, the Dominate spells), spells whose area is not in their fields, and Fireball and Lightning Bolt, which the book prices above its own table. Run it before and after changing a weight. With no dice entered the advisor says it has no estimate, and Apply is off.

**View mode** (`SpellSheet`) — a clean stat-block style layout with all spell stats in a compact summary line (level, school, ritual, concentration), then the rich text description and higher-level text. Below the source line it renders two reverse-lookup sections (#168): **Known By** — party members with the spell in `character_spells` (prepared marker included, via `useSpellKnowers`) — and **Cast By** — NPC pills linking to `/npcs/:id` for every active-campaign NPC whose `stat_block.spellcasting.entries[].spell_ids` contains the spell (via `useNpcSpellCasters`, a JSONB containment query in `useNpcs.ts`).

**DM-only edit guard** — edit controls are hidden when `!auth.isDM || useTableUiStore().playingAs`.

**Actions on existing spells:**

- "Send to Scriptorium" — creates a formatted Scriptorium document.
- "Delete" — confirmation + image storage cleanup.

---

### Player Spells (`/play/spells`)

The player spell view adapts entirely to the character's caster type. The view resolves the current party member (or the character a DM is playing at the AI table).

**Caster types:**

- `spellbook` — Wizard-style: spells are learned into a spellbook then a subset prepared daily
- `prepared` — Cleric/Druid-style: all class spells are available to prepare, no separate spellbook
- `known` — Sorcerer/Bard/Warlock-style: a fixed number of spells known
- `none` — non-caster: only innate + browse tabs shown

**Tab layout per caster type:**

| Type      | Tabs                                        |
| --------- | ------------------------------------------- |
| spellbook | Prepared · Spellbook · Innate · All Spells  |
| prepared  | Prepared · Innate · All [Class] Spells      |
| known     | Known [Class] · Innate · All [Class] Spells |
| none      | Innate · All Spells                         |

Tab badges show counts (and max where applicable). "Known" badge shows `N/maxKnown + Nc/maxCantrips` for known-type casters. If counts exceed max, badge turns destructive red.

**Prepared tab / Known tab** — rendered by `PlayerMySpells`. Displays the character's prepared/known spells grouped by level. Each spell row shows name, school, components, and roll buttons for spell attack and damage. Spell slots are tracked per level (including multiclass-aware slot table) in one strip above the list (`PlayerSpellSlotStrip`, `spellSlotPips.ts`) that shows every slot level whether or not a prepared spell sits at it, labels Pact Magic and other pools apart, and counts filled as still available. The Prepared badge and the banner count the same thing, what the preparation limit counts (`preparedSpellCount.ts`), and the limit shows from the start ("4 / 10"). Badges say Ritual and Concentration in words, and a manual roll reads "Roll by hand". Clicking a spell opens a detail modal; on a phone the player's sheet (`SpellSheet` compact mode, DM pages unchanged) leads with casting time, range, components spelled out and duration, the art is a thumbnail, and Cast and Prepare sit in its footer. The upcast picker says how many slots of each level are left. Spells can be un-prepared/removed from this tab.

**Spellbook tab** (spellbook casters) — also `PlayerMySpells` in `view-mode="spellbook"`. Shows all spells learned into the character's spellbook. Spells can be prepared from here (up to the daily preparation limit).

**Innate tab** — rendered by `PlayerInnateSpells`. Shows racial, feat, and item-sourced spells (source_type != "class"). An "Add Innate Spell" button opens `AddInnateSpellDialog`, which searches the full Spellbook and adds a spell with a custom source label.

**Browse tab** — full paginated Spellbook with name search, level filter, school filter, and class filter (pre-filtered to the character's class). Spell rows show "Prepared", "Known", or an "Add to Spellbook / Prepare" button depending on caster type and current state. Clicking a spell row opens `PlayerSpellModal` (a slide-in detail view, not a navigation).

**Spell attack bonus and save DC** — computed per source class (proficiency bonus + that class's casting ability modifier) via the shared `computeSpellcastingByClass` helper (`src/rules/spellcastingByClass.ts`), consumed by both `PlayerSpellsView` and the encounter runner's `RunnerPcPanel`. Innate/item grants resolve their stats through `grantAttackBonus`/`grantSaveDc` (`src/rules/spellGrantStats.ts`): `casting_ability` first, then per-class stats, then the surface's fallback. There used to be a first-precedence `fixed_attack_bonus` / `fixed_save_dc` pair for a grant with a printed DC (e.g. a magic item), but nothing ever wrote either column — both were 100% NULL in production, so the override branch could never fire — and they were dropped in `20260730000009` (#589). If a printed-DC grant is wanted later, it needs a write path as well as a read path.

**Spell roll actions** (#460) — castable spell rows expose interactive `Atk +X` / `DC X` controls (in both `PlayerMySpells` and the encounter runner's `RunnerPcSpells`):

- **Attack spells** (`attack_type` = `ranged_spell`/`melee_spell`): the `Atk` badge is a button that rolls `d20 + spell attack bonus` and posts to chat. In the runner it emits the same `roll-d20` ask as every other d20 there (`src/composables/encounters/runnerD20.ts`); `spellAttackBonus = saveDc − 8` in `RunnerPcPanel`.
- **Save spells** (`attack_type` = `save`): the `DC` badge announces a `DC X {ability} saving throw` (with half/negates effect from `save_effect`) so the table can roll against it — a flavor message in the player view, a chat announcement (respecting chat/silent mode) in the runner via the `roll-spell-save` event.
- Damage/healing dice are still rolled by the **Cast** button (the upcast picker scales them); these buttons are slot-free, standalone rolls.

**Multiclass support** — `useCharacterClasses` returns per-class level rows; a character's slots are never worked out in the browser (#1323): the database derives them from the class rows (`public.spell_slots(party_members)`, served as the computed field `spell_slots`: `{level, max, used, pool, recovery}`, always complete), a class casting from its own table until a second class casts, then the PHB multiclass sum; Pact Magic (a class whose `slot_recovery` is `short`) is its own pool. Only what is spent (`spell_slots_used`, by `pool:level`) and the slots made by Flexible Casting (`temporary_spell_slots`, by level) are stored, so a ruleset switch or a level-up moves the maxima without anything rewriting them. The level-up wizard words its slot gain from `level_up_spell_slots` (`useLevelUpSlotChange`), and its pick limits still read the chosen class's own table. `getDefaultSpellSlots` (`src/types/spell.types.ts`) is only a template for the class editor and the class AI (`slotGridFor`).

### Dual-ruleset spellcasting engine (EPIC #550)

The campaign `ruleset` (`2014`/`2024`, campaign-wide, default 2014) drives every edition-sensitive spell rule. Support boundaries are documented in `docs/spellcasting-support-matrix.md`. Server-authoritative pieces (all SECURITY DEFINER RPCs authorize from `auth.uid()`; players cannot create illegal spell state via direct API):

- **Casting** — `cast_character_spell_v4` (folded into a single authoritative body in migration `20260720000044`; the former v1–v3 inner layers are dropped): one transaction spends the chosen slot/pool (Spellcasting, Pact, temporary, feature), records a `spell_cast_records` row (select-only RLS by design — clients must not forge cast records), enforces prepared/known/ritual eligibility (wizard spellbook rituals cast unprepared), turn-scoped rules via `private.active_turn_key()`, and metamagic eligibility/costs (Arcane Apotheosis free use at Sorcerer 18+). One row lock/auth check/ruleset/turn-key/grant lock/spell resolve per cast.
- **Rules data (#551)** — Metamagic identity/classification/cost lives in the `metamagic_options` table (per ruleset; `post_roll` marks Empowered/Seeking, `cost_scaling: spell_level` covers original Twinned) and per-class ritual eligibility in `class_ritual_policies` (`ritual_style`: none/prepared/known/spellbook/spellbook_or_prepared; unlisted classes default to `prepared` in 2024, `none` in 2014). Both are world-readable/admin-writable and consumed by the cast RPC server-side and by the client via `useMetamagicOptions()` (`src/composables/party/useMetamagic.ts`) and `useRitualStyles()` (`src/composables/rules/useRitualPolicies.ts`) — the old static `src/data/metamagic.ts` and the hardcoded `RITUAL_CASTERS_2014` set are gone; `canCastAsRitual` now takes a `ritualStyle`.
- **Slot pools** — the maxima are derived by the database (see Multiclass support); what is spent is stored in `party_members.spell_slots_used`. `set_spell_slot_used` and the spend RPCs write it and clamp to the derived maximum. An older backup or bundle carrying the stored `spell_slots` list is translated on import (`src/lib/campaign/legacySpellSlots.ts`). The same holds for the stored `class_resources` pools of an older file, which become `resources_used` (`src/lib/campaign/legacyResources.ts`).
- **Rests** — `take_spellcasting_rest` atomically restores only eligible pools (Pact on short rest; Sorcerous Restoration tracked separately) and reopens preparation windows. Rest/turn-state clearing is declarative (`20260720000045`): any `class_choices` key ending in `_turn` is removed on a long rest, and other resettable keys register in `class_choice_rest_resets` (`rest` + `remove`/`set_false`) — new class features never need another rest-function migration.
- **Preparation windows** (`spell_change_windows`) — opened at class creation/level-up (trigger) and each long rest via `open_spell_change_windows`; closed when a non-cantrip slot cast occurs (the post-rest preparation period ends). `set_character_spell_prepared` / `change_prepared_spell` gate 2024 preparation/replacement on an open window and `remaining_changes`.
- **Acquisition** — `validate_character_spell_source` checks class list/level/counts per pinned class definition (system or custom; legacy kind-NULL rows fall back to name-based custom class lookup). A spell passes the class-list gate when its `classes` hold the class **or** the character's subclass lists it in `expanded_spells` / `expanded_spell_variants[subclass_variant]` (a 2014 Warlock patron's pick-from list; see party-characters.md, "Subclass spells"). `browse_spells(p_extra_ids)` offers the same expanded ids under a class filter. `delete_character_spells` protects leveled 2024 class spells behind replacement windows but allows cantrip and spellbook-entry deletion; `p_source_class_id = null` matches only unassigned rows.
- **Level-up** — `required_level_up_spell_choices`/`apply_level_up` validate choice counts; the wizard no longer mirrors that logic: it reads the counts from `level_up_spell_requirements`, the function `apply_level_up` enforces with (#1287, `useLevelUpSpellRequirements`).
- **Content identity** — character classes/subclasses/spells pin an exact content version (`class_definition_id`/`kind`); ruleset switches remap safe counterparts and flag the rest for player review (acknowledge RPCs). World bundles (format v2) carry the source campaign's game system (`game_system`; an older file's `ruleset` edition is read as its 5e system by `upgradeLegacyGameSystem`); v1 bundles strip pins on import.

Mutation errors from these RPCs surface via toasts (`useCharacterSpells` mutations have `onError` handlers) — they are policy messages, not silent failures.

### Library spell automation and the mechanics check (#1123)

A library spell auto-rolls only when `library_spells.mechanics_reviewed` is true. Otherwise the player sees "Roll by hand" (`ROLL_BY_HAND_NOTICE` / `ROLL_BY_HAND_HINT` in `src/rules/spellcastingPolicy.ts`), the damage and heal buttons stay hidden, and the resolver shows a roll-it-yourself banner. Campaign spells have no such flag and always auto-roll from their own fields.

The flag is set by a deterministic check, not by hand: `checkSpellMechanics` (`src/lib/library/spellMechanicsCheck.ts`), applied by `npm run spells:check-mechanics` (local by default; `--production` reads, `--write --production --yes-production` writes; `--from-open5e` previews what a re-seed would approve without touching a database). The sentence templates live in `src/lib/library/spellTextMechanics.ts` and are shared: the importer derives a roll from the text with them when Open5e leaves one out (2014 Cure Wounds, Sacred Flame), and the checker approves a stored roll only through them, so what is read in and what is accepted cannot drift. Each approval has a basis:

- `automation`: the stored roll is proven by the spell's main sentence ("On a hit, the target takes 1d10 fire damage", "taking 8d6 fire damage on a failed save or half as much damage on a successful one", "regains hit points equal to 2d8 plus your spellcasting ability modifier"), with matching type, save rule, half rule and modifier; cantrip steps multiply the base die at every listed level; upcast dice match the "X for each slot level above" clause and Open5e's own per-slot table. This includes two parts in one sentence (Ice Storm, Meteor Swarm: one effect per part, only the part the upcast names scales, `higher_level_damage.type`), several rays, darts or beams (`instances`: Scorching Ray, Magic Missile, Eldritch Blast), and a type picked at cast (`damageTypeChoices`: Spirit Guardians, Dragon's Breath).
- `rider`: extra damage on a weapon hit (Hex, Hunter's Mark, Divine Favor, Shining Smite). No effects and no attack type, so nothing rolls at cast; the player rolls it from the spell row's damage button when a hit lands.
- `no_cast_roll`: the text's dice are added to a later roll by whoever the spell helps (Bless, Bane, Guidance, Resistance), so there is nothing for Grimoire to roll.
- `no_dice`: no dice anywhere.
- `curated`: the roll is plain in the text but in wording no template reads. `src/data/curatedSpellMechanics.json` (keyed by library row id) holds what two independent agent extractions agreed on, in the shape `CuratedSpellMechanics` (`src/lib/library/curatedSpellMechanics.ts`); `npm run spells:apply-curated` writes `storedMechanicsFor(entry)` onto the rows, and the checker approves only when the row holds exactly that and the entry's evidence sentence, dice, types, save ability and upcast dice all occur in the text. The template proof always runs first. An entry with verdict `not_one_roll` keeps the spell manual and names why (`not_one_roll_at_cast` with a category: summon, over turns, later bonus and so on), so the review never says just "nothing stored". To grow the file: extract with two independent passes, keep exact agreement, read the rolls against their text, then apply and check.

Everything else stays roll by hand, by design: a miss costs one manual roll, a wrong approval rolls wrong dice at someone's table. That covers summons, random tables, damage over several turns or on entering an area, two damage clauses that are not one sentence, and third-party wording no template proves. The check only ever sets the flag to true and records `provenance.mechanics_check`; the seed never overwrites an approved row (`planLibrarySpellImport`).

The third-party books (Deep Magic, Tome of Heroes, Warlock, Kobold Press, A5E) were imported from Open5e's v1 API with no structured mechanics and still carried its book keys (`dmag`, `toh`, `a5e`, ...) until #1124 moved them onto the v2 keys (A5E stays frozen, #934), so the normal seed cannot refresh them. #1123 copied Open5e v2 mechanics onto those rows once, by name and mechanics columns only (31 Oct 2026), with a one-shot script that was then deleted; moving these books onto their v2 keys so `seed-library-spells` maintains them like the SRD is #1124. Production order for a spell re-check: `seed-library-spells`, then `spells:check-mechanics --write`.

Builder rules the check depends on (`src/rules/spellEffects.ts`): Open5e's `slot_level_N`, `ritual` and `default` casting options are not effects (each used to become its own effect, so a 3rd-level Fireball rolled every row of the upcast table at once), and "can't regain hit points" is not healing (`describesHealing`, Chill Touch). The resolver rolls each distinct roll once and shares it across targets, a successful save taking half of the same roll (PHB "Damage Rolls"; `groupSpellRolls` in `src/rules/spellEffectRolls.ts`); each attack ray rolls on its own, darts share one roll, and a different damage type is a different roll.

### A spell says what it does while it lasts (`while_active`, #911 wave 10)

`spells.while_active` and `library_spells.while_active` (jsonb, `PassiveEffect[]`, default empty) are what the spell does to its target for as long as it lasts: a speed, a sense, a resistance, an AC floor, an `unlocks` capability. The editor's **While it lasts** section (`SpellWhileActiveSection`, a `PassiveListEditor` as a trait's effects have) edits it and `whileActiveError` refuses a save with an unfinished effect, as a rule's levels are; `SpellSheet` and `SpellSheetMobile` print it (`whileActiveLines`). After a cast the effect is put on a character (`useSpellEffectOffer`, `put_spell_effect`; see party-characters.md, "What lasts on a character"): from the spell lists, innate spells, the runner's PC spells and an item's cast. A backup, a bundle and "Copy to campaign" carry the column with the row. A re-import of the library never sends it (`planLibrarySpellImport` rows have no such key), and `scripts/seed-library-spells.ts` writes the seeds in `src/data/spellWhileActive.ts` after it. A spell with nothing here changes no sheet. Run `npm run manual:index` after editing the manual pages that describe it.

### A homebrew spell says what it does in a fight (`condition_effect`, #1021 row 5b)

A fight imposes the condition a spell carries from the jsonb column `condition_effect` (on `library_spells` and `spells`; shape `SpellConditionEffect`, documented in `src/lib/spells/curatedSpellConditions.ts`). A library spell gets its entry from the reviewed data pass; a campaign's own spell gets it two ways, and both end in the same column.

- **The editor** (`SpellConditionEffectFields`, in the Mechanics section, with `SpellConditionEndings` for the "how it ends" half) replaced the old free-text "Condition inflicted" box. It speaks in a DM's words ("Besides damage, this spell": does nothing a fight needs to know / imposes a condition / is too involved to state; not said yet is `null`). Two things are never asked because the spell already says them: the save ability is the spell's own save, and `duration.concentration` is the spell's own flag; both are copied in on every change and re-synced when the spell's save or concentration changes. A one-sentence summary (`src/lib/spells/conditionEffectText.ts`, also used by `SpellSheet`) sits at the top, and anything `conditionEffectFindings` reports against the spell's text is listed as advice under "Check against the spell's text", never a block. The editor stays a Save/Cancel form; `condition_effect` is saved with the rest through `useRecordDraft` (deep compare).
- **The generator** (`generate-entity-text`, generator `spell`) is told about the field by `SPELL_CONDITION_EFFECT_PROMPT` (`src/lib/spells/spellConditionPrompt.ts`), appended in code to the stored `spell` prompt by both the server and the browser-key path, so the stored row needs no migration to teach it. The answer is vetted twice through one function, `vetConditionEffect`: on the server (`_shared/spellGeneration.ts`) and again in `spellInsertFromAi`. An entry is kept only if `parseConditionEffect` accepts its shape and `findingsFor` (the first sentence of the description standing in for the evidence) finds nothing against the generated text; otherwise the spell is created with `null`, never a wrong entry. Credits are unchanged.

The free-text column `condition_inflicted` is retired: nothing in `src/` reads or writes it (the TypeScript field is optional until a migration drops the column). The stored `spell` prompt still lists it in its output schema; the appended instruction tells the model not to return it.

---

## Workshop (Crafting)

### DM View (`/crafting`)

The Workshop is where the DM creates crafting recipes and controls which players can see them.

**List view** — tabbed by crafting discipline. All recipes are shown in an "All" tab; individual discipline tabs filter the list. The grid is art-led (`EntityGridCard`, the discipline icon and name over the picture, reveal and delete as corner chips); the rows carry the picture as their thumbnail. The list is windowed through `VirtualGrid` (only the rows near the viewport are mounted) with `useScrollRestore` keyed `crafting-recipes`, so returning from `/crafting/:id` lands where you left off.

**Crafting disciplines** — defined in `src/lib/crafting/disciplines.ts`. Each discipline has:

- An id, label, icon
- The ability score used for the check (INT, WIS, DEX, etc.)
- The relevant tool(s) for proficiency checks
- A workspace bonus (standard modifier for having a proper workspace)
- A workspace label shown as a checkbox in the workbench ledger

Not every discipline maps to an artisan's tool. Herbalism, Poisoncraft and Forgery key off kits, which is deliberate: the point of a discipline is that *some* proficiency unlocks it, and a Charlatan's Forgery Kit is as real a qualification as a smith's hammer. Forgery currently reuses `IconCraftScribing` because `CRAFTING_GLYPHS` is generated from a 14-discipline art sheet and no forgery glyph exists yet — replace it by adding art and regenerating, never by hand-editing `craftingGlyphs.generated.ts`.

**Starter recipe data invariants** — `src/data/starterRecipes.test.ts` asserts four things, each because it shipped broken and nothing failed: no duplicate recipe names (the whole `painting` block was once duplicated, so every DM who imported got doubled cards); every output names an item that actually exists **in each edition**, as an SRD row from `WORKSHOP_LIBRARY_EQUIVALENTS` or a `gear.ts`/`provisions.ts`/`ammunition.ts` entry visible in that edition (`buildStarterRecipeChildRows` silently *drops* an output it cannot resolve, so the recipe imports fine and then crafts into nothing); every `discipline` is a real id; and no modifier repeats the discipline's workspace bonus (#1081: 119 starters carried "Full forge available" or its like beside the dialog's own workspace checkbox, so a player could take it twice, and migration `20261022091117` deleted the 353 copies campaigns had imported). Note the third list — ammunition was missing from the importer's lookup, which is why the two arrow/bolt recipes produced nothing.

**Reveal control** — `AudienceValueRevealControl` on each recipe card controls which player characters can see the recipe in their portal. This can be changed directly from the list without entering the editor, and `RecipeSheet` and `RecipeEditor` carry the same control (#741).

**Starter recipe import** — "Import Starter Recipes" button imports a built-in set of starter recipes (idempotent). The gear/provisions/ammunition items it mints as recipe outputs are deliberately left with `campaign_id: null` (#596 did not flip this one) — the existing-item lookup that keeps a second import idempotent is scoped by `user_id` alone, not by campaign, so if a second campaign's import stamped its own copy of "Torch" with that campaign's id, the crafting recipe in campaign two would resolve to an item invisible in campaign two's own Vault. Global is the correct scope for this basic universal gear, not an oversight.

**Workshop outputs the SRD defines craft the SRD item (#957)** — `src/data/workshopLibraryEquivalents.ts` maps each Workshop output the SRD already has (Shortbow, Dagger, Handaxe, Javelin, Spear, Light Hammer, Trident, Leather Armor, Shield, Net, five potions) to that edition's `library_items` row, and the starter import resolves those names through it *before* the vault: a vault copy by that name is almost always an old clone of the thin bundled copy (a Shortbow with no range), which is what crafting must stop producing. The bundled datasets keep their own copy only for an edition the SRD does not cover, stamped with that edition (`ruleset`), so no campaign lists an item twice: Shield is 2014-only (2014 Open5e has no plain Shield), Net and the two healing potions 2024-only. Names cannot do this matching (2014's armour is "Leather", 2024's "Leather Armor"), hence ids. `workshopLibraryEquivalents.test.ts` holds the table and the datasets in step; migration `20261003103927` moved existing references and deleted the superseded rows. Other names still resolve vault first, then a library row of the campaign's edition (or edition-neutral).

**A recipe's picture is the DM's own, else the art of what it makes.** `crafting_recipes.image_url` / `image_focal_point` hold a custom picture (uploaded to `item-images`, since it shows the thing crafted). When it is null, every surface shows the **primary output's** art, and the item placeholder when that has none. One rule, `resolveRecipeArt` (`src/lib/crafting/recipeArt.ts`), resolved at render time rather than copied onto the recipe, so a recipe follows its item when the item's art changes. Only the primary output counts: "a shortbow and 20 arrows" is a shortbow recipe. The DM's surfaces resolve through `useRecipeArt` (batched outputs, the primary items read by id). A player may not read a DM's vault item, so the player cards resolve through `get_craftable_output_items`, which returns each item's picture beside its name (`20261023222939`); the `items` ring refreshes it.

**Output and ingredient order is stored (`position`, `20261023222939`).** "The first output is the primary result" and "the first ingredient is PRIMARY" were true only by heap order until then: neither table had an order column. The replace helpers write the list index, every read is `order by position`, and the starter import numbers outputs after dropping the ones it could not resolve, so the first that resolved is the primary.

**Recipe editor** (`/crafting/:id`) — a focused form. An existing recipe saves itself (`useAutosave` over one `useRecordDraft` holding the row and its three child lists, which seeds once all four have loaded; the description editor mounts only then, because `RichTextEditor` reads its content once). Done flushes and leaves edit mode; it asks before dropping edits that could not be saved. Creating keeps one explicit Save and returns to `/crafting`.

- **Name** + proficiency toggle (lock icon: whether proficiency is required to attempt) + tools toggle (wrench icon: whether tools must be in inventory, or if lacking them only imposes disadvantage)
- **Player visibility toggle** — sets which party members can see this recipe
- **Discipline** dropdown
- **Crafting DC** (integer 1–30)
- **Crafting time** + unit (minutes, hours, days)
- **Description** — rich text editor
- **Picture** (`RecipePictureField`) — upload a custom picture with a focal point; without one it shows the primary output's art and says so.
- **Outputs** — searchable item picker; at least one output is required to save. Each output has a quantity. The first output is the "primary" result, and its art is the recipe's picture unless the DM sets one.
- **Ingredients** — searchable specific-item picker OR tag-based wildcards (e.g. `any "meat"` or `any ["glass", "container"]`). Each ingredient has a quantity. The first ingredient is the "PRIMARY" one (ruined on a critical fail). An ingredient is exactly one of an owned item (`item_id`), a library item (`library_item_id`) or a tag list; the `ingredient_item_or_tags` check holds that, and `supabase/tests/recipe_ingredient_references.test.sql` holds the check (it refused library items until `20261002112421`).
- **Conditional modifiers** — DM-defined bonus conditions (e.g. "Full forge available" → +4). Workshop bonus and poor-ingredient penalty are provided automatically by the workbench and not listed here.

**Read mode** (`RecipeSheet`) — the recipe's picture (omitted when there is none), then DC, time, ingredient list, and output list.

**AI recipe generator (#910).** `CraftingView.vue` has a **Generate** action (`useOpenGenerator().open("recipe")`) that opens the recipe's card in the Familiar (#1270; state in `src/ai/useRecipeGeneration.ts`, validation in `src/lib/crafting/recipeAi.ts`). The card's inputs: the concept, a Discipline list and an Output item picker (the campaign's items and the enabled library books', empty = "Let the AI invent one"). Generating shows a preview in the pane (difficulty, time, ingredients, what it makes) and only Create writes the output item, the recipe and its parts; Again re-generates at its price, Discard drops it. `generate-entity-text` with `generator: "recipe"`, ledger reason `recipe_generation`.

*Validation:* an unknown discipline, rarity or item type falls back to a default; DC is clamped to 5-30, ingredients capped at five (tags per ingredient at four, quantity at 99) and modifiers at two, crafting time at 999.

*Output resolution, then a confirm step.* The recipe's output is a name, and `resolveRecipeOutput` decides what it points at: an item the campaign already has wins, then the shared library, otherwise a new item is drafted. Matching is a case-insensitive **exact** name, so "Healing Potion" never silently adopts "Greater Healing Potion". Nothing is written yet: the panel shows the recipe and a line from `describeOutputResolution` ("Uses X" or "Creates a new item: X") and only **Create** writes. It then creates the item first when the output is new (`useCreateItem`, with provenance), then the recipe, then the `crafting_outputs`, ingredients and modifiers rows. If the recipe row exists but a child write fails, the DM is told it was created with a partial save and which parts to check, rather than the recipe being rolled back silently. Both rows carry `ai_provenance`. After create it navigates to `/crafting/:id`.

---

### Player Crafting (`/play/crafting`)

Players see only recipes the DM has shared with them (via `audience` / `audience_members`) via `usePlayerCraftingRecipes`, which calls `get_player_recipes` (member list withheld). A player never selects `crafting_recipes` itself (#1292 PR 6d: its select policy is the author, the DM and the library authors; a direct select returned `audience_members`, the other characters' ids). The recipe's ingredients, outputs and modifiers are still read straight from their tables: their select policies keep the parent's rule (`recipe_id in (select id from crafting_recipes)`) and add `private.recipe_shown_to_reader(recipe_id)`, a definer that answers only whether the recipe is in the reader's audience, so a player reads the children of a recipe shown to them and of no other.

**Discipline tabs** — only disciplines with at least one accessible recipe are shown. Tabs where the character lacks the required tool proficiency show a "NO PROF" badge and use dimmer styling.

**Windowing** — the grid renders through `VirtualGrid`, which mounts only the rows near the viewport (8 Oct 2026; it replaced paging 24 cards in on scroll, which still mounted every card the player had scrolled past). Why it matters here more than most: a recipe card is ~5ms of mount work, so a campaign with 184 shared recipes rendered as one unbroken ~980ms task in a production build on a fast desktop. On a low-end Chromebook that was several seconds during which the browser answers no input at all — not even a reload — and Chrome killed the renderer with an out-of-memory error, which is what the freeze was originally reported as. Do not render the full list "because it is only a few hundred": the cost is linear and there is no cap on recipes per campaign. The row estimate (`RECIPE_ROW_PX`) is the roughest in the app, since a card's height follows its ingredient count.

**Recipe cards** — each card shows:

- The recipe's picture as a banner (the item placeholder when there is none, so every card has the same top)
- Name and discipline badge (when viewing "All")
- DC and crafting time
- Output item names (inline summary, e.g. "→ 2× Iron Ingot")
- Lock/status badge: "LOCKED" if proficiency required and not met; "NO TOOLS" if tools required and not in inventory; "DISADV" if tools not in inventory (disadvantage penalty applies)
- Description (rendered from Tiptap JSON)
- Ingredients list — each line shows a green checkmark or red X, required quantity, and owned count (checked against `myInventory` including party stash). A player sees DM-made ingredients by name because `get_craftable_output_items` names the ingredients of the same visible recipes it names outputs for, under the same authorization (RLS hides the items themselves, which used to read "Unknown item")
- "Open workbench" button — always enabled: the workbench itself says what is missing or locked

**Discipline header** (when a specific discipline is active) — shows the discipline description, the ability score used (e.g. "Uses INT (+2) + Proficiency (+3)") or a note that no proficiency bonus applies.

**Ingredient matching** — specific-item ingredients matched by `item_id`; tag-based ingredients matched by checking ALL required tags against the vault item's tag array. Ruined, equipped and container rows are excluded from counts, because a craft never spends them (counting an equipped sword towards "Any metal" once let an attempt through that then spent less than the recipe needs). Party stash items are included. The list and the workbench count through the same `buildIngredientSlots` (`src/lib/crafting/ingredients.ts`), via `usePlayerCrafting`.

**Tool-proficiency matching goes through `src/rules/toolProficiency.ts` — never compare the strings directly.** `party_members.tool_proficiencies` is free text fed from three places (the sheet's picker, Open5e background prose, hand-written homebrew), and the exact `includes()` this replaced meant a background granted proficiencies that toggled nothing: production held four spellings of the herbalism kit (`"herbalism kit"`, `"Herbalism kit"`, `"Herbalism Kit"`, `"Herbalist kit"`), lowercase `"Alchemist's supplies"`, the fragment `"or Disguise Kit."`, and `"No additional tool proficiencies"` stored as though it were a proficiency. `canonicalToolName` resolves those against `TOOL_PROFICIENCY_GROUPS`, returns `null` for prose that names no tool, and passes homebrew and armour/weapon entries through untouched. Because it canonicalises on *read* as well as write, existing dirty rows started matching without a backfill.

### The workbench (`/play/crafting/:recipeId`, #1080)

A recipe opens on its discipline's **workbench**: an illustrated bench with one dish per ingredient and the material drawn inside it, and a **ledger** that states every rule. The picture never states a rule. The design is the Claude Design canvas "Crafting Workbench" (claude.ai artifact `UqWvTWXNLKzFCTNG3GoUsi`); the art contract and every asset are in `docs/plans/crafting-workbench/manifest.json`.

- **Layout.** From `lg` up the scene (`WorkbenchScene`) sits beside the ledger (`WorkbenchLedger`); below it a banner of the bench's apparatus, then the dishes as readable rows (`WorkbenchSlot` variant `row`, the dish standing on a crop of the bench top), then the ledger. Never a shrunken scene. On the bench: one dish, one row of two to four, two rows of five to eight (back row smaller), a scrolling strip of nine or more. `fullscreenMobile` hides the global phone bars.
- **Art.** Eleven benches cover the fifteen disciplines, six dishes, 34 material sprites, all in `public/assets/crafting/workbench/` behind `artUrl()`, described in `src/data/workbenchArt.ts`. A material's sprite comes from the item's tags through one ordered table (`spriteForItem`, `src/lib/crafting/workbench/materialSprite.ts`), then its type, then a neutral bundle, so a DM's homebrew ingredient never needs art; colour variants (gems, powders, liquids, dyes, silver) are CSS filters. The set is AI-made and carries one set-level `AiGeneratedBadge` on the scene.
- **Grounding is a contact line only** (the maintainer's pick, 24 Oct 2026): the object's own silhouette, darkened, nudged down and blurred behind it, for a material in a dish and for a dish on the bench (`slotGeometry`, `CONTACT_SHADOW`). An ellipse, halo or cast shadow under an object reads as it floating; do not add one. A dish's front lip is the dish picture itself masked to its front edge, drawn over the material.
- **Choosing an item.** Tapping a dish opens `WorkbenchSlotPicker` (an anchored slip on a desktop, a bottom sheet on a phone): the eligible stacks to use first, and the matching rows that are never used, with the reason (equipped, in a container, ruined). The choice is client-side only: the app already decides which rows `craft_apply` spends, so `planConsumption` takes the chosen row first, then the largest stacks, and tracks what each row has given across slots so two slots matching one stack never spend more than it holds.
- **The ledger** states DC, time, roll, tools and proficiency; locks block the attempt with a reason line. "Your situation" holds the workspace checkbox (`workspaceLabel`, never implied by the painted bench), the recipe's own modifiers, and a read-only quality line (#1102): the quality of the stacks the plan will spend (Poor −2, Fine +1, Masterwork +2), unit-weighted and rounded toward the worse (`ingredientQualityModifier`, `src/lib/items/quality.ts`; `qualityNote` in `src/lib/crafting/qualityRules.ts`), shown whenever a spent row is not standard, even at ±0. The "Poor ingredients" checkbox it replaced is gone. The workspace is the ledger's own checkbox, never a recipe modifier; nothing tries to spot and hide a modifier that repeats it, because that would paper over the data rather than fix it (#1081). Instead the check runs where a modifier is written: `repeatsWorkspaceBonus` (`src/lib/crafting/workspaceModifier.ts`) warns under the row in `RecipeEditor`, drops the modifier from AI recipe output in `normalizeRecipeAi` (whose prompt also says not to write one, `20261022172137`), and holds the starter recipes clean in their test (#1091). It matches the discipline's own workspace nouns plus generic ones ("workspace", "workshop"), never another discipline's.
- **The attempt** (`useCraftAttempt`, `src/composables/crafting/useCraftAttempt.ts`) rolls through `usePromptedRoll` on the client, as before, and writes through `craft_apply`; a second press while rolling does nothing. Outcomes: **success** (total ≥ DC) spends every ingredient, makes the outputs and lays the recipe's picture over the apparatus; **fail** (missing by less than 5) spends nothing and the dishes keep their materials under the cold overlay, but the primary ingredient's units drop one quality step (`craft_apply` with `p_degrade`, splitting the stack when the recipe uses only part of it; the maintainer, 26 Oct 2026, #1102), and the outcome says so ("Your Iron Ingot is now Poor."); **ruin** (a natural 1, or missing by 5 or more) spends only the primary ingredient (`planConsumption().primaryConsumption`, slot 0) via `craft_apply`, charring that dish and returning the wreckage as a row of the same name at quality `ruined`, while every other dish stays. A near miss costing a stack of materials was punishing (the maintainer's rule, 24 Oct 2026), which is why a failure costs one step on one material, not the materials. A **success** that beats the DC by 10 or more (`FINE_RESULT_MARGIN`, `isFineResult`) makes the outputs Fine; a roll never makes Masterwork, which comes from the DM or loot. After a fail or a ruin `reset()` clears the result so the player can "Try again". After the roll the bench shows the slots **as they were when the attempt was made**: the spent rows leave the inventory, so recomputing would name a different item than the one used. The chat message keeps its shape, with new fail and ruin lines (`craftChatMessage`, `src/lib/crafting/craftMessage.ts`); when the plan consumed nothing, both lines and the ledger say only that the time is lost (`primaryTouched`). "Done" returns to the Workshop list.

### Workbench sounds (#1100)

An attempt sounds like work: a work sound starts when the roll is made (with physical dice, when the player submits the number) and an outcome sting plays with the outcome effect (success, failure, critical failure). The sounds are `sound_library` rows chosen by the maintainer by ear (26 Oct 2026), in `src/data/workbenchSounds.ts`: one per bench, keyed like the bench art (`WORKBENCH_BENCH_FOR`), with painting overriding the desk it shares (`WORKBENCH_DISCIPLINE_SOUNDS`), and a short hit may repeat (`repeat`, `gapMs`: the forge strikes three times). Twelve were curated for this from OpenGameArt and Wikimedia Commons (CC0 and CC-BY), trimmed to about two seconds and normalised to the library standard, as the `crafting/` collection (`art-src/sounds/manifest.json`, credits in `art-src/sounds/CREDITS.md` and `sound_library.attribution`); `scripts/ingest-sound-library.ts --only crafting/ --cdn-base <cdn>` adds them without re-pushing the library. Playback is `src/lib/crafting/workbenchAudio.ts` (a plain `Audio`, never into the soundboard engine), behind the player's own "Workshop sounds" setting (on by default, `useWorkshopPrefs`). The library is Ogg Vorbis, which iOS Safari plays only from 18.4: `canPlayOggVorbis()` (`src/lib/audio/oggSupport.ts`) shows `AudioFormatNotice` under the setting and on the soundboard on a device that cannot; MP3 renditions are #1111.

### Experiment bench (`/play/crafting/experiment/:discipline`, #1103)

A player discovers a recipe by laying items on an empty bench. `crafting_recipes.discoverable` (default false, a toggle in `RecipeEditor`, a tag on `RecipeSheet` and the DM list) marks what can be found. `public.craft_experiment(p_party_member_id, p_discipline, p_row_ids)` (a definer; migration `20261024003407`) authorises that the caller is the character's seated owner (a #1059 caretaker is refused through `private.plays_for_another`: a reveal is permanent and the owner's to make) and that every row is theirs or the stash's and spendable (`ineligibility()`, and a non-empty stack), then matches the set EXACTLY against discoverable recipes of that discipline. `p_row_ids` holds one element per **dish**: a stack may fill several dishes, at most one per unit, because the craft lets one stack fill several ingredients (`planConsumption`); matching distinct rows made a recipe like "Iron Ingot + Any [metal]" undiscoverable. Each ingredient takes its own dish and every dish is used. It answers only `{result:"match", recipe_id, name}` (and adds the character to the recipe's audience through `audience_after_adding`), `{result:"near", hint:"missing"|"extra"}` or `{result:"none"}`, never a list; `42501` for a wrong caller, `CX001` for a row the caller does not hold or cannot spend (or lays in more dishes than it has units), `22023` for zero or more than eight dishes; `experimentErrorMessage` words each apart. Nothing is spent and no roll is made: a failed experiment costs stated time only. Near-miss hints are the optional rule `crafting_near_miss_hints` (`src/rules/optionalRules.ts`, dmOnly, on by default; the function reads `campaign_rules` with no row meaning on).

Client: `parseExperimentResult` / `experimentChatMessage` / `experimentPack` / `standingLayout` / `experimentPackEntries` (`src/lib/crafting/experiment.ts`; the bench re-runs `standingLayout` whenever the pack changes, so a row a live ring takes away leaves its dishes and the eight-dish cap counts only what shows), `useCraftExperiment` (one mutation whose pending state, answer and error are the bench's; the chat line on a match as a notice-not-error on failure, a recipes refresh; a refusal clears once the layout changes), `PlayerExperimentView` and `ExperimentBench` with `ExperimentSlot`, `ExperimentPack` and `ExperimentOutcomeModal` in `src/components/crafting/workbench/`. The bench frame (picture, outcome layers, dish rows by count, roving tabindex) is `WorkbenchBenchFrame`, shared with `WorkbenchScene`. Entry point: the "Experiment" button beside a discipline's description in `PlayerCraftingView`. "Attempt it now" opens the recipe's workbench. `craft_experiment`'s identity and row checks live in `private.craft_bench_guard` (migration `20261025221244`), shared with the invention context below so both read the bench by one rule.

### AI invention (`/play/crafting/invent/:discipline`, #1103 story 5)

A player asks what the materials on the bench could make ("Ask what these could make" in the experiment outcome, materials mode), or describes something they want to build in the inventor's notebook (idea mode). An AI drafts the item, its rules, its value and a recipe; nothing exists in the campaign until **the DM approves it**. The maintainer, 25 Oct 2026: "unless in solomode a DM always needs to approve any generated recipes to prevent the world from sliding away from them". There is no automatic mode; solo mode's AI DM (`docs/plans/SOLO_MODE_PLAN.md`) is story 6, waiting for solo mode. The epic body holds every decision.

**The rule that bounds both directions** is deterministic and server-side, in `supabase/functions/_shared/invention/` (`validate.ts` is the entry point; `budget.ts` holds the tables), never in the prompt: the result is no rarer than its rarest ingredient (common as the floor, never artifact); worth at most `value_multiple` (the optional rule `crafting_ai_invention`, dmOnly, on by default, config `value_multiple` default 2) times its ingredients, a new item's value also inside its rarity's DMG price band, an unpriced material valued by its rarity's floor (mundane 1 gp); in the discipline's lane (`LANES` in `budget.ts`; magic-only types need common or above); and its **declared** mechanics (typed entries: bonus, extra damage, healing, spell and level, charges, resistance, advantage, minor) inside a DMG-based budget per rarity. The AI may write rules, but only by declaring them; the prose (and every minor effect's text) is scanned for undeclared mechanics, and a finding is a warning on the DM's card, never a block. It prefers an existing campaign or library item when one fits (by name), mints a new one otherwise. In materials mode the ingredients are exactly the bench; in idea mode the AI names them from real materials, and may propose at most two new ones (the library's crafting materials are all mundane), which the DM accepts with the draft. A rejected draft gets one repair round with the validator's errors, then the credits are released.

**Skill**: a mundane result keeps the AI's DC for the work, held to 8 to 15, with proficiency at its discretion; a magic result gets a fixed DC by rarity (common 15 to legendary 27), requires proficiency, and has a minimum time (XGtE workweeks). Every invention requires the discipline's ordinary toolkit (`requires_tools`); specialised tools are deliberately not modelled (the maintainer: a rune carver uses a carver's or mason's kit). Special training is one line, "Also needs: …", in the recipe description, judged by the DM and never enforced.

**Data**: `crafting_inventions` (migration `20261025221244`): `draft` → `pending` → `approved`; sent back = `pending` → `draft` with `dm_note`, which the next revision reads and then clears (it has been answered; left on, every later revision would apply it again); discarded = deleted (the asker or the DM). Clients can only select (own, or the DM's campaign) and delete: `draft` is what the validator passed, so only the edge function (service role) inserts and revises it, and only `submit_crafting_invention` (the asker, seated owner, not a caretaker) and `decide_crafting_invention` (a DM; approve calls `private.materialise_crafting_invention`, which creates the recipe, any new item and new materials owned by the campaign owner with `ai_provenance`, and shares the recipe with the character) move it. `craft_invention_context` reads the seat, the bench and the setting under the caller's JWT for the edge function (`CX002` when the rule is off). Rings the doorbell (`crafting-inventions` keys); demo copies start with none.

**The edge function** `invent-recipe` (actions `materials`, `idea`, `revise`): server path only, platform keys only (the asking player pays, as for the character doll), one credit (`recipe_invention`), the shared `ai_generation` rate limit, and **no daily cap** (the maintainer: crafting time already bottlenecks it). Candidates come from the item retrieval RPCs, filtered to the lane and the ceiling, with a plain filtered query when retrieval fails.

**Client**: `src/lib/crafting/invention.ts` (`parseInvention`, mechanic lines, requirement line), `useCraftInventions` (the player's notebook and actions), `useInventionQueue` (the DM's), `InventionDraftCard` / `InventionRecipeBlock` (one card for both viewers), `InventorNotebook` (`PlayerInventView`), and `InventionApprovalQueue` at the top of the DM Workshop.

---

## Key Capabilities

- **Dual-image identification system** — magic items have both a mundane appearance (what unidentified players see) and an identified appearance. The DM can flip `is_identified` on a player's inventory item, changing what they see without changing the underlying vault item.
- **SRD + Open5e import pipelines** — spells sync selectively by sourcebook; items come from the shared `library_items` table (#303). All paths are upsert-safe and preserve user-customized data. The full per-entity re-import contract (what refreshes vs. what's DM-owned and never touched) is documented in [`docs/library-reimport.md`](../../docs/library-reimport.md).
- **Library seed pipeline (#560, #303)** — the shared `library_spells`/`library_monsters`/`library_items`/`library_species` tables are seeded by `scripts/seed-library-*.ts` (run via `npm run seed-library-<entity>` under `tsx`), reusing the exact same Open5e v2 mappers as the in-app import flows — one source of truth for the field mapping, only the transport differs. All seed both editions by default and upsert idempotently on `(source_document_key, source_record_key)`; the spell seed excludes rows already marked `mechanics_reviewed = true` from the upsert entirely (`planLibrarySpellImport` in `src/lib/library/open5eSpellImport.ts`), so admin-reviewed spell mechanics are never clobbered by a re-run. `library_spells` currently holds 319 `srd-2014` + 339 `srd-2024` rows; `library_items` 1717 rows (548 `srd-2014`, 808 `srd-2024`, 361 edition-neutral bundled); `library_species` the 9 core species per edition. The legacy `wotc-srd` identity set was retired by migration `20260722000002` (references remapped to the equivalent `srd-2014` rows; v1 class lists unioned into v2 rows where the v2 data had regressed). **The 2014 class lists are the SRD's own** (`src/data/srd2014ClassSpellLists.ts`, generated from the official SRD 5.1 PDF, migration `20261008165038`): Open5e tags a `srd-2014` spell with every class a subclass reaches it through, so the library let any Cleric take every domain's spells and any Druid every Land terrain's, and tagged no spell Paladin. The import takes those eight classes from the table. Subclass spells reach a character through the subclass instead. Two secondary datasets each disagreed with the PDF on a spell or more, which is why the PDF is the only source. The 2024 tags already match SRD 5.2 (its tables omit Phantasmal Force and Mind Spike from classes the spells' own entries list; the tags follow the entries).
- **Redistribution guard (#567)** — every seed script calls `assertRedistributableDocuments()` after resolving its document keys and before fetching any content, so an explicit `npm run seed-library-monsters <key>` is refused just as firmly as `--all` if that document's licence doesn't clear `REDISTRIBUTABLE_LICENSE_KEYS` (`ogl-10a`, `cc-by-40`, `cc0`, `orc`). A document listing **no** licence is refused too — unknown licensing is never a default-allow. All four mappers now populate `source_license`; because the embedded `document` ref on v2 records omits `licenses`, seed scripts build a `Map<string, Open5eDocumentRef>` from `fetchOpen5eDocumentRefs()` and thread it into the mapper. `scripts/seed-content-sources.ts` (`npm run seed-content-sources`, supports `--dry-run`) refreshes the `content_sources` attribution catalogue from `/v2/documents/`, writing machine-derived fields only and skipping `is_metadata_curated` rows wholesale. See the Reliquary Licences section in `publishing-tools.md`.
- **Weapon mastery (#557)** — 2024-only per-item mastery property (see Weapon section above) plus per-character tracking: `party_members.weapon_masteries` records which masteries a character has active, toggled from the equipped-weapon rows in the Character Sheet's Combat tab (`WeaponAttackCard` — see `party-characters.md`).
- **Tag-based slot matching** — the paper doll uses vault item tags and subtypes to determine which slots an item can fill, without requiring a dedicated "slot" field on the item. Unlinked free-text rows can resolve by exact case-insensitive catalogue name, and gain that catalogue reference when equipped; partial-name matches are never used. An identified row with no reference can show the details of a single matching mundane library entry when opened. The Light Crossbow and Crossbow, Light names are treated as equivalent. If the details cannot resolve, the dialog omits the stat box.
- **Extradimensional container weight exclusion** — items inside a container tagged `extradimensional` (e.g. a Bag of Holding) contribute 0 weight.
- **Pack expansion** — vault items with `bundle_items` auto-expand into individual container rows when added to inventory.
- **Per-character spell management** — spell view adapts to caster type (spellbook/prepared/known/none), shows multiclass-accurate slot tables, and tracks prepared vs known separately from innate spells.
- **Player-gated recipe visibility** — each recipe holds an audience (nobody, the party or named members); the DM controls visibility per recipe per party member without separate publish flows.
- **Crafting proficiency and tools matrix** — the workbench ledger separately handles the three states: proficiency (adds bonus), tools present (normal roll), tools absent (disadvantage). A recipe can hard-lock to require proficiency or tools.
- **Campaign chat integration** — item drops, coin drops, item-sell offers, and crafting outcomes all post messages to the campaign chat feed. Clicking a dropped vault item's name (or the "Show Details" toggle) expands its stat block/description inline — available whether or not the item has already been grabbed (`ChatItemDropMessage.vue` → `ChatItemDropDetails.vue`, RLS-gated so unclaimed players still see a "claim it to reveal" placeholder).
- **Give coins (#1437 t7, `GiveCoinsDialog`; DM only)**: from the Packs header or an encounter's coin pool. **Split** (`split_coins`) floors each coin over the living party, credits every purse at once and posts one `currency_drop` whose `metadata.split` holds the share, the remainder (never handed out: the DM has no purse), the recipients and `acks`; it is stamped claimed so nobody can claim it, and each player's "Got it" (`ack_coin_split`) adds their character to `acks`. A client insert cannot carry `split` (`private.strip_server_drop_keys`). **One pile** is the ordinary first-come drop; **one hero** is `give_coins_drop`, posted and claimed in one transaction.
- **Claims** are made in chat and on the player's Hearth through one set of handlers (`useLootClaims`), on the message row itself; there is no claim table.
- **Need or Greed (optional rule)**: with the `need_or_greed` campaign rule on (config `seconds`, default 30, 10 to 300), the DM chooses at each give how it goes: **Free to grab**, **Roll Need or Greed** or one hero, in the "Give to…" menu (`GiveToMenu`, #1437 t7; 20261117234419, the maintainer's direction of 13 Nov 2026 after a give looked rolled away). The answer is `metadata.roll_mode` (`roll` | `free` | `give`); `free` and `give` never roll, and a drop with no answer (a server function, an old client) rolls as before. A give goes through `give_item` (20261215092705). Free to grab and Need or Greed post the claim card; while the item will arrive unidentified (`dropIsIdentified`, the same rule `deliver_item_drop` applies) the card, the Hearth and a loot chest's items say no rarity to a player, and "Show Details" renders the entry as their pack would (masked type, `ItemStatBlock` unidentified, which leaves a magic item's cost out, `mundane_description`), a chest's item carries the mundane art (held on the rows by `private.mundane_chest_atoms`, a trigger on chat and prepared chests, since `20261216094524`, which also rewrote the chests rolled before; a chest stores no price); the DM's chat cards still say all of it; a give to the stash or one hero is **quiet** (the maintainer's ruling: no chat line), the item is moved or delivered in the same transaction and simply appears in the pack. Every catalogue id the message would name, `rolled_atoms` included (`private.message_item_ids`), must already be shown to the campaign. A drop made out of a pack row keeps what the row knew: the server writes `current_charges`, `curse_revealed`, attunement, a party row's `notes` (players read those already; an NPC row's notes are the DM's own and stay behind) and, for a container, the ids of its contents (`contents`, `contents_from`) into the metadata, which a client insert cannot forge, and `private.deliver_item_drop` puts them on a row of their own and re-parents the contents; `claim_item_drop` and `claim_currency_drop` let the DM claim for any character of the campaign, and a claim on a stacked drop now records itself in `claims`. Quest and room loot ask in a dialog (`LootDropChoiceDialog`, `useLootBatchChoice`), but only when the batch holds an item (coins never roll, a chest is never given): `dispatch_loot(ids, p_roll_mode, p_give_to)`; a move that carries loot (`transition_quest_runtime`, `mark_quest_move`) keeps rolling it, so for Free or Give the client sends the move without the loot and dispatches it afterwards. The prompt shows only to the DM, never when playing a character at the AI table and never while the rule is off. A roll window opens for the configured seconds. Each seated character picks Need, Greed or Pass once (`ChatLootRollPanel.vue`, inside `ChatItemDropMessage.vue`); Need and Greed get a server-rolled d100 that everyone sees at once. At the deadline, or when every seated character has picked, Need beats Greed, the highest roll wins, ties break at random, and a stack is shared round-robin among the winners in rank order. If nobody chose Need or Greed the drop becomes an ordinary first-come drop. The DM can end a roll early. Server contract: a BEFORE INSERT trigger stamps `metadata.roll` (`seconds`, `closes_at`, `entries`, `resolved_at`, `outcome`) and strips any client-supplied one; `choose_loot_roll` records a pick and may resolve inline; `resolve_loot_roll` is idempotent and a no-op for players before `closes_at`. Winners are appended to `claims` and `quantity_remaining` drops to 0, so the "All claimed by" rendering is unchanged; on `unclaimed` neither is touched. `grab_item_drop` and `claim_item_drop` refuse while a roll is open. An entry whose character or account is gone by the deadline is passed over, so it cannot jam the roll; the entry name is always the character's own. `claim_item_drop` hands over only what is left (`quantity_remaining`) and refuses an emptied drop, so a won or fully grabbed drop cannot be claimed a second time. Every open client calls `resolve_loot_roll` at the deadline through `useLootRollClock`, so the drop settles even when the DM is away. A player's own drops and thrown weapons never roll: the thrown-weapon path sets `metadata.thrown`.
- **Scriptorium export** — any item or spell can be sent to the Scriptorium as a formatted document.

---

## Data Fields

### Item (`items` table)

| Field                       | Type               | Notes                                                                                                  |
| --------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------ |
| `name`                      | string             |                                                                                                        |
| `item_type`                 | enum               | weapon, armor, shield, ring, wand, staff, scroll, potion, gear, ammunition, art_object, other          |
| `subtype`                   | string             | e.g. "longsword", "chain mail"                                                                         |
| `rarity`                    | enum               | mundane, common, uncommon, rare, very_rare, legendary                                                  |
| `weight`                    | string             | parsed by `parseWeightLb()`                                                                            |
| `cost`                      | string             | freeform, e.g. "50 gp"                                                                                 |
| `tags`                      | string[]           | drive slot matching, container detection, ingredient wildcards                                         |
| `image_url`                 | string             | identified portrait                                                                                    |
| `image_focal_point`         | object             | {x, y} for FocalImage                                                                                  |
| `mundane_image_url`         | string             | pre-identification portrait                                                                            |
| `mundane_image_focal_point` | object             |                                                                                                        |
| `requires_attunement`       | boolean            |                                                                                                        |
| `attunement_requirements`   | string             | "by a spellcaster", etc.                                                                               |
| `charges`                   | number             | max charges (staff/wand/rod) or quantity (ammunition)                                                  |
| `recharge`                  | string             | combined roll + trigger, e.g. "Regains 1d6+4 charges daily at dawn" — no separate roll/trigger columns |
| `is_arcane_focus`           | boolean            |                                                                                                        |
| `damage_rolls`              | DamageRoll[]       | JSONB array                                                                                            |
| `versatile_damage`          | string             | dice expression                                                                                        |
| `weapon_range`              | string             | "80/320 ft."                                                                                           |
| `properties`                | string[]           | finesse, light, thrown, etc.                                                                           |
| `mastery`                   | enum               | 2024 PHB weapon mastery property (weapons only) — Cleave, Graze, Nick, Push, Sap, Slow, Topple, Vex    |
| `armor`                     | jsonb              | the mundane armour or shield as data (#911 wave 5b): body `{kind, category, base, dex, strength?, stealth_disadvantage?}` or shield `{kind, bonus}`; null for anything else. Worded by `armorText`, validated by `parseItemArmor`. Replaces the dropped `armor_class` text |
| `bases`                     | jsonb              | `{name?, items: [{item, image_url?, focal_point?}]}`: the library items this entry comes on, null for an item that is its own thing (see "An entry on its bases") |
| `mechanics`                 | jsonb              | what the item does while held: `{ passive?: PassiveEffect[], weapon?: WeaponMagic }` (`weapon`: the item's own attack and damage magic, see above), the same effects a feature has, each with optional item `when.attuned` / `when.equipped`; `{}` for none. Validated by `parseItemMechanics` |
| `spell_ids`                 | string[]           | linked Vault spells                                                                                    |
| `bundle_items`              | {library_item_id, quantity}[] | pack expansion                                                                                         |
| `description`               | Tiptap JSON        | rich text, post-identification                                                                         |
| `mundane_description`       | Tiptap JSON        | rich text, pre-identification                                                                          |
| `content`                   | Tiptap JSON        | in-world text the item itself carries; NULL = not a document item. Distinct from `description`         |
| `content_player_writable`   | boolean            | when true, campaign members may append `item_entries`; the DM always can                               |
| `curse_description`         | Tiptap JSON        | non-null = cursed; no separate `is_cursed` boolean                                                     |
| `campaign_id`               | uuid               | null = general (all campaigns); set = scoped to that campaign                                          |
| `dm_notes`                  | Tiptap JSON        | DM-only, never shown to players                                                                        |
| `ai_provenance`             | jsonb              | AI generation/edit provenance for the Generator panel; null for hand-authored items                    |
| `source`                    | string             | slug                                                                                                   |
| `source_title`              | string             | display name                                                                                           |
| `source_url`                | string             | link to external source                                                                                |

### Spell (`spells` table)

| Field               | Type        | Notes                                                         |
| ------------------- | ----------- | ------------------------------------------------------------- |
| `name`              | string      |                                                               |
| `level`             | number      | 0 = cantrip                                                   |
| `school`            | string      | abjuration, conjuration, etc.                                 |
| `casting_time`      | string      |                                                               |
| `range`             | string      |                                                               |
| `duration`          | string      |                                                               |
| `concentration`     | boolean     |                                                               |
| `ritual`            | boolean     |                                                               |
| `components`        | string[]    | ["V","S","M"]                                                 |
| `material`          | string      | material component text                                       |
| `attack_type`       | string      | melee_spell_attack, ranged_spell_attack, save, utility        |
| `save_attribute`    | string      | STR, DEX, CON, INT, WIS, CHA                                  |
| `save_effect`       | string      | half, none, other                                             |
| `damage_rolls`      | DiceInput[] |                                                               |
| `area_of_effect`    | object      | shape + size                                                  |
| `classes`           | string[]    | class list                                                    |
| `description`       | Tiptap JSON |                                                               |
| `higher_level`      | Tiptap JSON |                                                               |
| `image_url`         | string      |                                                               |
| `image_focal_point` | object      |                                                               |
| `source`            | string      |                                                               |
| `source_title`      | string      |                                                               |
| `source_url`        | string      |                                                               |
| `open5e_import`     | boolean     | true for Open5e-sourced spells                                |
| `campaign_id`       | uuid        | null = general (all campaigns); set = scoped to that campaign |

### CraftingRecipe (`crafting_recipes` table)

| Field                  | Type               | Notes                               |
| ---------------------- | ------------------ | ----------------------------------- |
| `name`                 | string             |                                     |
| `discipline`           | CraftingDiscipline | id referencing CRAFTING_DISCIPLINES |
| `dc`                   | number             | 1–30                                |
| `crafting_time`        | number             |                                     |
| `crafting_time_unit`   | enum               | minutes, hours, days                |
| `description`          | Tiptap JSON        |                                     |
| `requires_proficiency` | boolean            | hard-lock on proficiency            |
| `requires_tools`       | boolean            | hard-lock on tools                  |
| `audience`             | enum               | nobody, party, members (#1292 6c; was `player_visible_to`) |
| `audience_members`     | string[]           | party member ids, only for `members` |
| `image_url`            | string             | DM's own picture; null = the primary output's art |
| `image_focal_point`    | object             | {x, y} for FocalImage               |

### CraftingIngredient (related table)

| Field       | Notes                          |
| ----------- | ------------------------------ |
| `recipe_id` | FK                             |
| `item_id`   | null for tag-based             |
| `tags`      | string[] for wildcard matching |
| `quantity`  |                                |
| `position`  | list order; 0 = PRIMARY        |

### CraftingOutput (related table)

| Field       | Notes         |
| ----------- | ------------- |
| `recipe_id` | FK            |
| `item_id`   | vault item FK |
| `quantity`  |               |
| `position`  | list order; 0 = primary, whose art the recipe shows |

### CraftingModifier (related table)

| Field         | Notes           |
| ------------- | --------------- |
| `recipe_id`   | FK              |
| `description` | condition label |
| `bonus`       | integer bonus   |

### PartyInventoryItem (`party_inventory` table)

**Quality (#1102) is a trait of the row, not of the item.** Five steps (ruined, poor, standard, fine, masterwork) in `party_inventory.quality`, replacing the old `is_ruined` boolean (a trigger-written mirror of `quality` for one release, for tabs still on the older bundle, then dropped by `20261027002130`, #1113), so two stacks of one item can differ. `ItemRow`, the party stash rows and `ItemDetailPanel` show a `QualityBadge` for anything but standard. The DM sets it from the item panel (a DM-only select, any row, not only magic items); players only see the badge. "Give to…" in `ItemSendMenu` carries a quality choice (default standard) into the stash or player row and the chat drop, whose card shows the badge, so loot arrives at a given quality. A grab or claim merges only into a stack of the same quality. Ruined rows give no AC and can never be spent on a craft; the rolls modifiers live in `src/lib/items/quality.ts`.

**A row references its catalogue entry through one of two columns, and nothing outside `src/lib/itemRef.ts` should read either directly.** `item_id` is a uuid FK to the owner's own `items` row; `library_item_id` is a text FK to shared `library_items`. A check constraint allows at most one, and both-null is legal — that is free-text loot with no catalogue entry at all.

The second column exists because `item_id` predates the shared library: `library_items.id` is text, so until #815 a player picking anything shared got `invalid input syntax for type uuid` and the entire catalogue was selectable but unaddable. The workaround that grew instead, cloning a picked library row into the caller's vault (`useEnsureOwnedItem`), was removed in #954 once every referrer could hold a library id. Most of the 618 name-twins #876 found on one account were older than the library itself; the importer's clones were the ones still being minted. Reference shared content; do not copy it. Use `inventoryItemRef(row)` to read and `itemRefColumns(pickedId)` to write, and remember that a row carrying a library reference must keep it through a stack split or an equip, or the link vanishes while the row still looks right.

| Field             | Notes                                                                             |
| ----------------- | --------------------------------------------------------------------------------- |
| `item_id`         | FK to the owner's vault item (uuid)                                               |
| `library_item_id` | FK to shared library content (text) — #815                                        |
| `base_library_item_id` | the base an entry with bases is held on (FK to `library_items`, set exactly when the entry has bases); `entry@base` is the one-string reference, `src/lib/itemRef.ts` |
| `name`            | display name                                                                      |
| `quantity`        |                                                                                   |
| `carried_by`      | party member id; null = party stash                                               |
| `location`        | equipped, backpack, belt, container, stored                                       |
| `slot`            | InventorySlot or null                                                             |
| `is_container`    | promotes item to a container section                                              |
| `container_id`    | FK to another party_inventory row                                                 |
| `is_equipped`     | boolean                                                                           |
| `is_attuned`      | boolean                                                                           |
| `is_identified`   | boolean                                                                           |
| `quality`         | ruined, poor, standard (default), fine, masterwork; replaced `is_ruined` (#1102)  |
| `notes`           | freeform per-instance text; player-editable from the item detail panel since #809 |
| `sort_order`      | integer for drag-and-drop ordering                                                |
| `charges`         | current charges (tracks against vault item's max)                                 |

## Sanctioned exceptions

*Moved verbatim from `CLAUDE.md` "Sanctioned Exceptions". They look like oversights and get "fixed", so they are written down here, next to the feature.*

- **Crafting has no toast, on purpose.** The workbench already surfaces errors inline via `useCraftAttempt`'s `attemptError` (shown in `WorkbenchLedger`); a toast would double up. An absence cannot self-document, hence this line.
- **"Copy to campaign…" does not navigate after it succeeds, and that is not a Post-Mutation Navigation violation.** The rule sends a create back to the list because the list *is* the confirmation. A copy-to-campaign (#598) creates its row in **another campaign**, which neither the page the DM is standing on nor its list can show — navigating to either would confirm nothing and would abandon the record they are still working on. The toast naming the destination ("Copied \"Ashen Warden\" to Curse of Strahd.") is the only confirmation available, which is why `CopyToCampaignDialog` emits the target's name alongside the count rather than just the count. The same-scope duplicate actions beside it — `ItemDetail`'s `cloneItem()`, `MonsterDetail`'s `duplicate()`, `ClassList`'s `duplicate()` — do land in this scope and keep their navigation exactly as the rule requires. The test is where the new row lands, not that a row was created.
