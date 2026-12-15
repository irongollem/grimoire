# Party Tracker & Character Management

## Overview

Party & character management in Grimoire spans three interconnected feature areas:

1. **Party Tracker** (`/party`) — the DM's live combat dashboard for all party members
2. **Character Codex** (`/codex/*`) — the DM's compendium of character options (species, backgrounds, classes, archetypes, abilities, feats)
3. **Hall of Heroes** (`/hall-of-heroes`) — a cross-campaign library of reusable iconic characters
4. **Player Portal** (`/play/*`) — players' own interface for creating, editing, levelling, and viewing their characters and party

All party data is stored in the `party_members` Supabase table, scoped to the active campaign. Real-time sync via Supabase Postgres changes means DM edits (e.g. HP damage) appear instantly on a player's sheet without a page refresh.

---

## Party Tracker (DM)

**Route:** `/party` — `PartyView.vue` + `PartyTracker.vue`

The Party Tracker is the DM's primary combat dashboard. It lists every party member sorted by initiative (when all members have rolled) or by manual `sort_order`, in one of two layouts (`PartyTracker`'s `layout` prop, #1437):

- **Cards** (`PartyTrackerRow`), the default for prep: portrait, location, journal, every passive score, saves, conditions and companions.
- **Compact rows** (`PartyCompactRow`), the default while a session runs: one row per hero with HP, its −/+ and Temp controls, AC, passive Perception (with the awareness button when that rule is on), conditions, and death saves under the row at 0 HP. A phone wraps a hero to two lines. Companions, journal, inspiration and location are on the cards only; unassigned companions, the party bar and packs show under both.

`PartyView` keeps two remembered choices (`useListLayout("party", "grid")` for prep, `useListLayout("party-session", "rows")` while `sessionRunning`), so starting a session never overwrites the prep choice.

Hit points are shared by both layouts and meant for reuse: `useHeroHp(member)` (the dying rules, wild-shape beast pool, refusal while the maximum is unknown), `HeroHpReadout` and `HeroHpControls` (`member`, `density: "card" | "compact"`; key them by member, the typed amount is theirs). Damage puts `concentrationAfterDamage` (`useConcentration`, the sheet's own rule) to a concentrating hero; in the compact form − and + with nothing typed step one point. A readout alone takes `useHeroHpShown`.

### Party-wide actions

`components/party/PartyBar.vue` (#1437) is a fixed block with **Long rest**, **Short rest** and **Award XP** (XP only with `xp_levelling`), plus the waiting line. It sits above the roster on `/party` and, on the dashboard, under `CampaignLensNotice` on the session surface only (not a widget). Each action opens a dialog with a hero checklist (`PartyHeroChecklist`), ticked from the roster's Select pick, else everyone. The logic is `usePartyRest` (`composables/party/`); every rest goes through `useTakeRest`, the sheet's own path, one hero after another, and one toast names who could not rest (safe to retry) and whose sheet was not saved (rest taken, never retry). Rest saves are asked afterwards, one hero at a time. The dead (0 HP, three failed saves; `isDeadHero` in `rules/heroHp.ts`) take no rest anywhere: `useTakeRest` refuses them, on the sheet too, and they get no rest notice, waiting line or tick. **Award XP** shows them unticked and marked dead, and after a failed write keeps only the unpaid ticked, each owed the same share.

The roster's **Select** mode puts `GroupActionBar` above the list: damage (tick who saved for half), healing and a condition on several heroes at once (`usePartyGroupActions`). Bulk damage has no critical hits or resistances, ends at the same dying rules and then asks each concentrating hero's save in turn; healing skips the dead; a concentration-breaking condition ends concentration (`useHeroCondition`, shared with the card's condition panel).

### Rest call

`party_members.rest_called` (`'short' | 'long' | null`) is a rest the DM called that the hero has not taken. A short rest is only ever called (the dialog also offers **Take it now, no dice**), and under `slow_natural_healing` a long rest is called too, because it spends dice; otherwise a party long rest applies at once. A call runs no RPC, so a hero is never rested twice; `take_spellcasting_rest` clears the column (a short rest does not clear a long call, and a short call does not replace a long one). A rest that answers a call (the notice, the sheet's dialog opened while that call is pending, or **Take it for them**) passes `p_only_if_called`, which the function checks under its row lock, so of the player and the DM the second is refused; the sheet's open dialog also closes when the call clears. A character copy, a backup restore and a bundle import carry no pending call. The hero's sheet shows `components/player/RestCallNotice.vue`, which opens the ordinary rest dialog, and their Hearth shows `HearthRestCard` (#1437 y3: what comes back from `restComesBack`, Spend a hit die, Done resting). The DM's waiting line lists every pending hero, with **Take it for them** (the same `RestDialog`, hit dice and all, then `useTakeRest`) and **Cancel** (sets null); there is no presence detection, so both are offered for every pending hero.

### Experience Points (XP levelling)

When the optional house-rule `xp_levelling` is enabled for the campaign (Campaign Settings → Rules; registered in `src/rules/optionalRules.ts`, stored in `campaign_rules`), the party bar offers **Award XP** (`PartyXpAward.vue`, a dialog). The DM enters an amount, chooses **Each** or **Split** (`xpShare` in `rules/fight/fightXp.ts`, the fraction dropped) and ticks the heroes; **Award** adds it (clamped at 0) to each one's `party_members.experience_points`, toasting when an award pushes a character past a level threshold. XP is milestone-by-default: with the rule off, no XP UI appears anywhere. With it on, a won fight gives its XP by itself when the DM ends it (combat-encounters.md, `end_combat`), and a quest gives its `quests.xp_reward` when it is completed (`20261119192723`): `private.award_quest_xp`, a definer BEFORE UPDATE OF status trigger, shares it equally (rounded down) among the characters at the table: those of the campaign not on the Hall of the Fallen wall (no unrestored `character_memorials` row), read once so the divisor and the recipients are the same set. A share below one point gives nothing and is not used up. It stamps `quests.xp_awarded_at` with the same write so a quest reopened and completed again gives nothing, and posts a ⭐ chat line. The mark is the database's alone: `private.guard_quest_xp_awarded` refuses a client write to it and clears it on insert (a copied quest starts unpaid), and the award trigger is named `quests_zz_award_xp` so it runs after that guard. Milestones are not counted while the campaign levels by experience, and counting is serialised per campaign (`pg_advisory_xact_lock`) so two quests completed at once cannot each miss the other. A campaign without the rule keeps the number and gives nothing. The field is **Worth** in the quest's Details (`QuestDetailsSection`, parsed by `xpRewardOf` in `src/lib/quests/xpReward.ts`), shown only with the rule on.

On the player side, `PlayerCharacterHeader` reads `useIsRuleEnabled("xp_levelling")` and, when on, renders an XP progress bar (current / next-level threshold from `LEVEL_XP_THRESHOLDS` in `party.types.ts`) plus a **Level up** link while the character holds a level to spend. Helpers: `levelForXp`, `xpForNextLevel`, `xpForLevel`.

### Level milestones (#1021 row 27)

With `xp_levelling` off, the party levels by milestone, and the DM says when (migration `20261119184525_level_milestones`). A **level milestone** (`level_milestones`: `level` 2-20, one per campaign and level; `needs`; `note`; `reached_at`) lists its items in `level_milestone_steps`, each a whole quest (`quest_id`, done when `completed`) or one objective (`objective_id`, done when `complete`), exactly one. It is reached when any `needs` of its items are done, in whatever order: the maintainer's case is "when 3 large quests are completed ... as players get to pick their own sequence". `private.reach_level_milestones(campaign)` counts and reaches, from definer triggers on a quest's or objective's status and on a milestone or item being added (one made after its quests are done is reached at once). Reaching sets `reached_at`, raises `campaigns.party_level` to the level (never lowers it; `greatest`), and posts a ⭐ system line in chat. The DM may set `party_level` by hand (a starting level, or a correction). Both tables are **DM-only** (a milestone names quests the players may not have found yet); players read only `campaigns.party_level`. The editor saves through `save_level_milestone` (invoker), which drops removed items, then writes the level and count, then adds items, so no state in between counts more done items than the saved milestone and an edit never reaches a milestone on the way (`supabase/tests/level_milestones.test.sql`).

Client: `useLevelMilestones` / `useSaveLevelMilestone` / `useDeleteLevelMilestone` / `useCampaignObjectives` (`src/composables/party/useLevelMilestones.ts`, key `LEVEL_MILESTONES_KEY`, refreshed by the milestone, step, quest and objective rings), `LevelMilestonesPanel` + `LevelMilestoneEditor` on the party page (DM only, milestone mode only). A character is ready only while it holds a level the DM gave (`readyToLevelUp`, #1298); XP and the party level are reasons to give one (`levelEarned`). Who presses Level Up is `src/rules/levelReadiness.ts` too: the **player** presses it; the DM only for a character nobody plays, one with no owner or one the DM owns (`dmLevelsUp`, deliberately not `is_dm_managed`, which marks a character the DM offered and stays set after a player claims it). A level granted while the player is in the app opens the level moment (`MomentsHost`, #1299: full screen on a phone, a dialog on a tablet or laptop, "Later" stores nothing), and one granted while they were away shows on the Hearth as "A level to spend"; both lead to the same wizard (`player-portal.md`, "Moments"). `PlayerCharacterHeader` shows **Level up** through `levelUpAction`, and through `levelGrantAction` the DM's **Give a level** or the player's line that one is earned. The DM hands levels out in `LevelGrantTool` (the `level-up` dashboard widget and the Party page's **Level up** dialog).

The records that were called milestones (`party_milestones`, the `award_milestone` payoff) are **Deeds** on screen since then, so that "milestone" means a level; the data keeps its names.

### Awareness rolls

When the optional house-rule `awareness_rolls` is enabled (DM only, registered in `src/rules/optionalRules.ts`), each active character has a secret pair of Perception d20s in `awareness_rolls` (one row per `party_member_id`; DM-only RLS for all four commands, so players read nothing). `start_campaign_session` rolls one for every active character; `use_awareness_rolls(p_campaign_id, p_party_member_ids)` uses the waiting pair, keeps it as `last_used_d20`/`last_used_d20_second`, rolls the next pair and returns `{ member_id, used_d20, used_d20_second, new_d20, new_d20_second }`. The database rolls the d20; the client never sends a number. Migration `20261105100354_awareness_rolls`. Only dice are stored: `readAwareness` in `src/rules/awareness.ts` reads them the way the sheet rolls Perception, at the moment of use (the check bonus with features, worn gear and custom rules in it, the lower die under disadvantage from Frightened, Poisoned or 2014 Exhaustion, the 2024 Exhaustion penalty), which is why there are two dice: whether a check has disadvantage is known only when it is made. Its bonus comes from the one skill derivation (`standingCheck`, see "Passive scores" above), Jack of All Trades included. Client: `useAwarenessRolls` (query key `awareness-rolls`, refreshed by the `awareness_rolls` doorbell signal) and `AwarenessRollButton` on the Dashboard Party widget, the Party page card list ("Use all awareness") and each `PartyTrackerRow`. The toast after a use carries the used values and stays about 15 seconds.

### Combat Flow

**Initiative:**

- The Party Tracker itself has no roll or clear control — `current_initiative` is set from the live encounter, not from here.
- Each player rolls their own initiative (DEX mod + `initiative_bonus`, via `usePromptedRoll`) from `PlayerEncounterPanel` when an encounter starts (#504); the write lands on their own `party_members` row (RLS lets a player update their own character), and the DM's runner ingests the value live rather than writing it itself — see "Encounter Runner" in combat-encounters.md.
- `current_initiative` does not outlive the fight. Starting a shared fight, ending and abandoning one all clear it (a test run leaves it alone), and the runner ingests a roll only while the fight is shared. Before this a PC's roll from last week was pulled into this week's fight on the first resync.
- Cards automatically re-sort highest to lowest once every member has a value; anyone still unrolled falls back to `sort_order`.

**HP Tracking:**

- Each card has a numeric input, then three action buttons: **Damage**, **Heal**, **+Temp**.
- Damage applies to temporary HP first; overflow flows to current HP, which stops at 0 (there is no negative floor any more: death is explicit, see Death Saves).
- Healing above 0 HP resets death save counters and clears Unconscious. It never revives the dead.
- Temp HP takes the higher of existing and new value (does not stack by default).
- A colour-coded HP bar provides instant visual triage (green → yellow → orange → red → destructive red at 0).

**Death Saves:**

- Appear automatically when `current_hp <= 0`.
- Three success pips (green) and three failure pips (red), clickable to increment. Cycling past 3 resets to 0.
- Dying and death follow the book, identically in 2014 and 2024, and live in `src/rules/dying.ts` on top of the pool arithmetic in `hitPoints.ts`: dropping to 0 HP makes you Unconscious; damage left over after reaching 0 that is at least your HP maximum kills outright; damage at 0 HP is a death save failure (two from a critical hit); three successes make you stable, three failures make you dead; a stable creature that is hurt is dying again; healing never revives the dead.
- **There is no dead or stable column.** `dyingStatus(currentHp, saves)` derives `alive | dying | stable | dead` from HP and the two save counters, and it is the only place that says so. The player sheet, the DM tracker, the encounter runner (`encounterRun` store, `useRunnerCombatant`) and the dashboard all ask it, so they cannot disagree.
- Wherever damage meets a character at 0 HP (the tracker row, the player's HP controls, the runner's quick damage) a critical-hit toggle appears. The death panel shows Stable and Dead states, and only the DM can revive a dead character (`reviveOutcome`: 1 HP, saves cleared, as Revivify does). The runner picks up death saves a player rolls on their own sheet.

**Conditions & Curses:**

- A "+" Condition button opens a dropdown of all D&D 5e conditions not already applied.
- Exhaustion is handled by `ExhaustionChip` with pip-level controls (1–6).
- Curses are a separate tracked list displayed as violet-coloured chips. Adding a curse also automatically adds the "Cursed" condition tag. When all curses are removed, the "Cursed" condition clears.
- Each condition/curse chip has an inline × button to remove it.

**Inspiration:** A sparkle toggle per character. Toggling sets `inspiration: true/false`.

**Passive Skills (read-only, auto-calculated):**
Each card displays a grid of computed passives: Passive Perception, Insight, Investigation, Arcana, History, Nature, Religion. All are 10 + the skill's check bonus, plus 5 with advantage on that check or minus 5 with disadvantage (PHB 2014 "Passive Checks"), from `passiveScore` (`src/rules/skillCheck.ts`). The bonus is the ability modifier, plus the proficiency bonus (doubled for expertise), or Jack of All Trades for a skill without proficiency, plus what features, worn gear and custom rules add to that check. No die and no DM's ruling for the next roll. A score shown live or watched in a fight is read under the character's conditions; a printed sheet's is not. `skillCheckBonus` is the same derivation without the 10, the mode and the conditions, and both stand on `standingCheck`: it is the one way a skill number is worked out (#1439). Screens read it through `useSkillNumbers` (`useCampaignSkills` for a roster, `useMemberSkills` for one character or an edit form), a printed sheet through `sheetNumbers` (`skills`, `passivePerception`), and the fight server through `playerPassiveScore` and `playerSkillCheck` (`src/rules/fight/playerSheet.ts`; the server's roll takes its effects from the engine, so `playerSkillCheck` gives the number before effects and what the roll is). `src/components/party/skillBonusSurfaces.test.ts` holds every one of them to one item's bonus.

Saving throws follow the same rule. A shown save is `savesShown` (`src/rules/characterChecks.ts`): the entry from `savingThrowEntries` plus what features, worn gear and custom rules add to that save, judged by `saveRollMode`. The printed and illustrated sheets read it through `sheetNumbers` (`saves`), the Proficiencies tab and the creation form through `useMemberSkills(...).saves`, neither under conditions. A roll is still handed the entry alone, because the engine adds the bonus when the die is thrown. The same test holds the saves and the ability check labels to an item's bonus.

**Wild Shape numbers (#1439).** `sheetInForm` (`src/rules/wildshapeSheet.ts`) is the one derivation of a shaped character's scores, save and skill proficiencies and save and skill numbers, read by the player's sheet, Hearth, the runner's two PC panels, the party passives, the rolls made with no sheet open (concentration, rests), the AI table and the fight server. STR, DEX and CON are the form's, INT, WIS and CHA the character's, and the character keeps its proficiencies and gains the ones the beast's stat block lists, scored with its own Proficiency Bonus. A printed number can beat the character's own: in 2014 only where both have the proficiency (PHB 2014 "Wild Shape"); in 2024 for any listed skill and any save (SRD 5.2 "Wild Shape"). The edition is the character's. It reaches the numbers as `form_floors`, which `savingThrowEntries` and `checkAnswer` read, so item, feature and rule bonuses still add on top. Weapon attacks and spells still read the character's own scores, and the printed sheet and the edit forms show the character out of the form. Until this, the runner's Wild Shape table used the beast's six scores and nobody gained a proficiency.

**Checks and Jack of All Trades (#1147).** Every check bonus is scored in `src/rules/skillCheck.ts` (`standingCheck` under `skillCheckBonus` and `passiveScore`; `checkAnswer` with no skill for a plain ability check) and `src/rules/initiative.ts`; no screen keeps its own formula (the runner's PC panel, the printable sheet, the DM's form and the creation form each had one, all missing it). Jack of All Trades is an effect on a feature row, not a flag on the class (#911 wave 2b; until `20261130154036` it was the `jack_of_all_trades` capability of the class definition, copied onto `character_classes` by trigger, with the level 2 hard-coded): the Bard's feature row carries `mechanics.passive: [{ kind: "d20_bonus", test: { roll: "check", unproficient_only: true }, add: [{ kind: "proficiency", multiplier: 0.5 }] }]` (2014; the 2024 test adds `skill_only: true`) (the catalogue entry `JACK_OF_ALL_TRADES_EFFECT` writes it on import, and a homebrew class gets it from the mechanics editor's "Always in effect" section on any feature, at the level its table lists it). Half the proficiency bonus, rounded down, then comes from the engine's d20 resolver for an unproficient check; the edition decides where: 2014 (PHB, SRD 5.1) on any ability check without proficiency, so an unproficient skill, a plain ability check and initiative; 2024 (SRD 5.2) only on a skill check whose proficiency the character lacks, so not a plain check or initiative (that limit is data: the 2024 effect, `JACK_OF_ALL_TRADES_2024_EFFECT`, carries `skill_only: true` on its check, which the engine's matching honours; the code has no edition logic). `jackOfAllTrades(engineFeaturesOf(granted), member.ruleset)` reads it from the features the character's classes grant, through `useJackOfAllTrades(member)` on a sheet and `useCampaignJackOfAllTrades()` on a roster (a shared composable over `useMemberGrants` / `useCampaignGrants` in `composables/features/useGrantedClassFeatures.ts`, so a page of rows asks once, and no definition, species or background is read: a class row carries its feature maps and a member row its `origin_grants`, computed fields a select must name; the printable sheet takes it as a `jack` prop like `ac`). Both read `NO_JACK` for display until the grants load, and every roll awaits them first (`settledJack()`, `settled()`), because a total sent to chat or the Awareness notice is never corrected. The ability boxes keep showing the ability modifier, which attacks and damage use too; `AbilityScoreTable`'s `checkExtras` (from `abilityCheckExtras`) names the check's total on the button and everything the engine adds to it, Jack of All Trades, an item or a rule, dice included ("check +4 with Jack of All Trades +1"); the engine adds it again when the roll is made. Initiative has one rule wherever it is rolled; see "Initiative" below.

**Initiative (#1149).** One rule, `src/rules/initiative.ts`, scores every initiative roll and display: the sheet header, Hearth, the player's encounter panel, the DM runner's roll buttons, Start fight, Roll initiative again, the Random Initiative Each Round re-roll and the turn order's tie-break. They used to be three formulas, so the same character rolled a different number depending on who pressed the button. Initiative is a Dexterity check, so `initiativeModifier` is the DEX modifier (a Wild Shape form's, from the form's `beast_dex`, in both editions) plus what the character adds to it, `initiative_extra`: `party_members.initiative_bonus` (Alert and similar) and a 2014 Bard's Jack of All Trades (`characterInitiativeExtra`). A 2024 stat block's printed initiative replaces all of that for a monster or NPC. `initiativeRoll` then applies the check's conditions: the 2024 Exhaustion penalty, and disadvantage from Poisoned, Frightened or 2014 Exhaustion, for monsters too. A character on their sheet becomes an `InitiativeSource` through `characterInitiativeSource`; in a fight their combatant carries the same fields, `initiative_extra` set when they join (`buildRunCombatants`, which waits for the campaign's class rows so a Bard's snapshot is never short), so the panel and the runner read the very number the sheet does. The form remembers the beast's DEX (`WildshapeState.beast_dex`, written by `wildshapeStateFor`, backfilled by `20261105223923`) because the turn reducer re-rolls initiative each round with no monster list to hand. The printable sheet prints the character's own initiative: own DEX, no form, no conditions.

### Companions

Each party member card has a **Companions** sub-section. The DM can add named companions (familiars, mounts, summoned creatures, NPC allies, etc.) via `CompanionForm`. Companions have their own HP, AC, and condition tracking. They can be linked to a specific monster or NPC entry as their "source". Unowned companions (no specific owner) appear in a separate "Unassigned Companions" block below the party list.

`CompanionForm` is a viewport-bound dialog with its own scroll area, a wider desktop layout and stacked fields on phones. Editing an existing companion offers a confirm-guarded Delete action in the dialog footer; the same form is used by the DM and by an owner managing their own companion.

`CompanionCard` is laid out like the hero row above it (16 Nov 2026): the portrait runs the card's full height on the left as a framed plate (it was a 2rem token, too small to see the art), and the stats sit in the hero's key-stats grid. With a stat block the grid adds passive Perception, Insight and Investigation, scored by `statBlockPassive` (`src/rules/skillCheck.ts`): 10 plus the bonus the block lists for the skill, else 10 plus the ability modifier. A companion without a stat block shows only AC and Speed.

A **Pet** (the Sothery kind: a small loved creature that lives with a character) is a companion type with fitting stats, like a wizard's familiar, so the DM can answer what happens to it, but it ignores combat and nobody commands it. A pet is never offered for an encounter, never counts toward difficulty, never becomes a combatant, and has no With Party / Elsewhere state; the form hides Status and always stores `combat_ready = false`, which the database enforces (`companions_pet_never_fights`). One predicate, `takesPartInCombat` (`src/lib/encounters/companionCombat.ts`), is used at every site (#1115).

A `combat_ready` boolean (default true) toggles per companion via a "With Party" / "Elsewhere" chip on `CompanionCard.vue` (#569) — controls whether the companion auto-joins new encounters (see combat-encounters.md); benched companions render the whole card at reduced opacity with an "· Elsewhere" label. Players can now manage their own companions from `/play/party` too — create, edit, HP/condition tracking, and the same `combat_ready` toggle, not just the DM (see player-portal.md). RLS (migration `20260725000002`) was reworked accordingly: insert still requires `auth.uid() = user_id` but now also campaign membership; update/delete allow the creator, the campaign DM (`private.is_campaign_dm`), or the player whose character owns the companion (`private.my_party_member_id`) — the same grant that lets End Combat write companion HP back and lets a DM manage player-created companions. `CompanionForm` also role-gates its NPC-source picker: DMs browse the raw `npcs` table, non-DM callers get the player-safe `useSharedNpcs()` projection so a disguised NPC's true identity and DM-only columns never reach a player's client.

**The DM's private note on a party member** is an `entity_notes` private row shown in the always-open `DmNoteBox`, separate from the character's own "Notes" (which players can see, unchanged); see [dm-notes.md](dm-notes.md).

**Companion notes live in `entity_notes`** (`entity_type = 'companion'`), like every other entity's. The DM's note is the always-open `DmNoteBox` on the companion editor (and in the docked scratchpad, see [dm-notes.md](dm-notes.md)); the old `EntityNotesPanel`, whose "party notes" the party could read, is gone and those notes were folded into the DM's private note (6 Oct 2026). Players keep theirs in the lightbox's `PlayerNotesWidget`. A private note is private by RLS on `entity_notes`, which is why this is the only place for a DM secret about a companion: every campaign member can select the full `companions` row. The table used to carry `notes` and `party_notes` columns that no screen showed; migration `20260926155338` moved their content into `entity_notes` and dropped them, along with the unused RPC `update_companion_party_notes`.

### Inventory tab on the member page

`/party/:id` mounts `PlayerCharacterView` with `show-inventory`, which adds an Inventory tab (between Combat and Lore) drawing `CharacterInventory` for that character: paper doll, purse, carry weight, belt, backpack and containers, with the DM's identify and curse-reveal controls. The tab is kept in `?tab=`, so `/party/<id>?tab=inventory` deep-links (the cursed-items widget uses it). The party stash is not repeated there. The carry-weight card shows the weight and the capacity always; the burden (its name, the paper doll's burden picture, the one-third and two-thirds bands and the colour of the bar) only at a table that plays with the Encumbrance variant (#911 wave 10b), whose effects on speed and rolls are described in combat-encounters.md "Flanking and Encumbrance in a fight".

### Packs

The Party page ends with a **Packs** section (`PartyPacks`), every pack in the campaign side by side: the party stash first (rows with no carrier), then one column per character in the party's order. Six or fewer columns share the width; more scroll sideways inside the section. Below the `sm` breakpoint the columns stack into collapsible packs, the stash open and the rest closed.

- **Column head**: portrait or initials, name and one line, "47.5 / 120 lb · ✦ 2/3 · 41 gp" (carried weight over capacity, attuned of 3, gold). The head links to `/party/<id>?tab=inventory`. The stash head reads "carried by nobody · N things".
- **Column body**: in the character's own order, under small sub-heads: Worn, Belt, Backpack, each container by name, Stored elsewhere (`packSections` in `src/lib/inventory/pack.ts`). A row shows a rarity dot, name, `×N`, `✦` when attuned, and a dashed "DM" mark when the party does not know it (unidentified, or cursed and not revealed). The DM always sees the true name.
- **Search and chips**: the box matches item name and notes (tiptap notes read as plain text) across every location, case-insensitive substring; the chips Attuned, Magic (catalogue rarity above common) and Cursed narrow further. Filters live in `usePartyUiStore`. While one is active an "answer" strip lists one line per distinct name with the total and where each one is, columns keep their places, a pack with no match fades and says "N things hidden", and a matching pack shows its matches plus "N more hidden". The logic is pure, in `src/lib/inventory/packSearch.ts`. The cursed test is `isCursedItem` in `src/lib/dashboard/cursedItems.ts`, shared with the Cursed items widget.
- **Row menu**: Count − / +, Attune, Open in the carrier's pack, Remove. Beside it the DM has "Give to…" (`GiveToMenu`, #1437 t7: free to grab, Need or Greed, the stash or one hero, and how many); a player's menu has "Give to" (the stash and every member but the carrier; a stack asks how many) and "Drop in chat" instead. Dragging a row onto another column gives it whole, with no chat line (off on phones).
- **Giving** by drag or by a player goes through `give_inventory_item` (`useGiveInventoryItem`) and lands in the receiver's backpack, unequipped and unattuned, a container's contents following it. The DM may write every row, so count, attune and remove are plain updates. Players give from their own Inventory through the same function; they can write only their own pack and the stash.
- **Add item** (header button): a vault search or custom name, quantity, notes, "Who gets it" (stash first, then each member), "Give to…" for the DM or "Drop in Chat" for a player, and a "Create in Vault" link.
- **Give coins…** (header button, DM only): `GiveCoinsDialog`.

Nothing here polls: the inventory, party and gold refresh from the campaign doorbell.

### Shapeshifter Disguise Badge

When a party member with `disguise_species_id` set is in disguise, the DM sees a `◈ disguised` badge in amber on their identity card. The DM always sees the true species. See the Shapeshifter section below for full details.

### Member Locations

Each member card shows their **effective** location, linked to `/locations/:id`.

**Position is derived, not stored** ([#786](https://github.com/irongollem/grimoire/issues/786), migration `20260904133304`). `campaigns.current_location_id` is where the party is and is authoritative; `party_members.current_location_id` is an **override**, and **NULL means "with the party"** rather than "unknown". A member's position is `effectiveLocationId(member, campaignLocation)` — their override if they have one, otherwise the campaign's — exported from `src/lib/partyPosition.ts` and used by every reader.

Consequences worth not undoing:

- **Moving the party is one write** to the campaign, and everyone without an override comes along. Nothing propagates to member rows, so nothing can drift. The old "Sync to party" button on the dashboard's Session widget is gone: it existed only because nothing propagated, and a DM who forgot it left the whole party pinned to last session's location.
- **An override is visually distinct at rest**, not on hover — a member who stayed behind or scouted ahead is the exception worth seeing at a glance.
- **Clearing an override is "rejoin the party"**, not "clear location". That is what it means, and the wording matters because null is now a real state rather than missing data.
- Backup, restore and world-bundle export carry the raw column through unchanged rather than deriving it — an override is data, and resolving it on export would lose it.

### DM Member Detail

Clicking a member's name navigates to `/party/:id` (`PartyMemberView.vue`), which renders the full `PlayerCharacterView` in read-only mode (`hide-player-actions` prop). An "Edit" button in the top bar opens `PartyMemberForm` as a right-anchored side-sheet without navigating away.

---

## The Backstory field is a backstory's opening (#1226 story 10)

The character's private opening (`party_member_backstories.opening`, rich text, #1290) is the first part,
**Before play**, of the character's backstory in the campaign's canon, not a copy of it: it stays on the character, readable
only by its owner, the player seated at it and the campaign's DM (no other member reads it; the print sheet's Backstory box
is blank for them), and the player and the DM both edit it there, `usePartyMemberBackstory.ts` reads and saves it. The
public **About** (`party_members.player_description`) is a separate field every member may read: the player writes it on their character's Lore tab
(`PlayerLoreTab`), and the People lightbox shows it. Before play itself is edited on the Canon page (Backstories)
and in the player's journal (My story). What grows from it during a campaign (the player's later passages,
the DM's own, the people the past brings in) lives on the campaign's backstory entry. See "Backstories, written together" in
[canon.md](canon.md).

## Character Sheet (DM View via PartyMemberForm)

**Route:** Slide-in panel triggered from `/party/:id`

`PartyMemberForm` is a tabbed side-sheet with exactly four tabs: Identity, Stats, Proficiencies, Persona.

### Identity Tab

- **Portrait** upload with focal-point control (stored in `npc-portraits` bucket)
- **Player assignment** — links the character to a `campaign_members` row (the player sees this character on their `/play` portal)
- **Species** — entity combobox sourced from the species compendium; shows **Variant** (subrace) selector if the species has subraces
- **Disguise** fields (shown only while the hero holds a feature that unlocks a disguise: a trait of the species the form has picked, or anything from its classes and feats) — "Appears as" species + variant
- **Class** — if the character was built using the Level Up wizard, class/subclass/level are shown read-only with a "Level Up →" link; otherwise editable dropdowns/inputs
- **Level** (editable if no builder data, else derived from `CharacterClasses` table)
- **Proficiency Bonus** auto-calculated from level
- **Notes** — rich-text (Tiptap) field for background, personality, goals

### Stats Tab

- **Ability Scores** (STR, DEX, CON, INT, WIS, CHA) with live modifier display
- **Combat stats**: Max HP from hit dice (`party_members.max_hp`: only the hit dice and Constitution part; what features and gear add is composed on top, never stored: see "Hit point maximum" under the sheet header), Current HP, Temp HP, Armor Class (not a field: the live, read-only breakdown, see below), Speed (ft: the walking base; what every screen shows is the rules' answer, see the sheet header), Initiative Bonus, Carry Capacity Override (`*2`, `+30`, `150`, or blank for STR×15), Other senses (`party_members.senses`, free text such as "darkvision 60 ft., blindsight 10 ft." for class features, feats, items and spells; the species' own darkvision is shown beneath it and is not typed again)
- **Computed passives** (read-only): Passive Perception, Insight, Investigation
- **Spell Slots (Max per Level)** — 9-level grid with a "Reset to class defaults" action

**Armor Class is calculated, never stored (#973).** `calculateAc()` in `src/rules/armorClass.ts` works it out for both editions from the character, what is on the paper doll, the features the character holds and its conditions, and every screen reads it through `useArmorClass().acFor(member, conditions?)` / `acBreakdownFor(member, conditions?)` (`src/composables/party/useArmorClass.ts`, a `createSharedComposable` so N tracker/runner rows share one inventory scan; it replaced `useShieldAc`, `armorAc.ts` and `shieldAc.ts`). What counts:

- Body armour counts only in the Body slot, and is the item's structured `armor` (#911 wave 5b): its category, base and how much Dex it lets through (light all of it, medium a cap, heavy none), never the item's text or name. A magic "+N" is an `ac_bonus` effect in the item's `mechanics`, not part of the armour. A body armour with no `armor` adds nothing and the breakdown says so. A Strength below the armour's `strength` adds a note (speed drops 10 ft.).
- A shield counts only in the Off hand slot, and only one: an item of type shield whose `armor` is a shield, its `bonus`. (The old bolt-on counted a shield in any slot.)
- With no body armour the base is the best unarmoured calculation the character qualifies for: 10 + Dex, Barbarian and Monk Unarmored Defense (the Monk gives up the shield), natural armour, Draconic Resilience by edition. These are `ac_base` effects on features, and the engine (`src/systems/dnd5e/engine`) puts the number together; the sheet holds no formula. A character uses one calculation, so the highest wins. A rule that gear does not count (a tortle's shell: no armour) is an `armor_restriction` effect, authored in the effects editor as "Can't use armour".
- **Mage Armor is a condition**, not a formula: the picker offers it under "Spell effects" (`SPELL_EFFECT_CONDITIONS`, on the sheet, the DM's party card and the runner for a hero), and the engine reads the record like any condition (13 + Dex, no armour, a shield is fine). A combatant's conditions are passed in (`acFor(member, combatant.conditions)`), so the fight's own Mage Armor or Shield of Faith counts, once.
- What an item does is its `mechanics.passive` (effects in the engine's vocabulary), collected by `gearEffects` in `armorClass.ts`: an effect holds only while the item is equipped unless its `when.equipped` is `false` (an Ioun stone orbits you from the pack), and asks for attunement when its `when.attuned` is `true`; both are decided there and taken off the effect, so the engine never meets them. An item the carrier has not identified gives its armour (it is seen) and none of its `mechanics`. A Ring of Protection is an `ac_bonus` and a `d20_bonus` on saves, both attuned; Bracers of Defense an `ac_bonus` with `when.armor: none`; the Robe of the Archmagi an `ac_base`. The Defense fighting style counts in armour.
- **One list of gear effects serves every d20.** `gearEffects(...).effects` and `wearingOf(...)` reach a roll as `D20Creature.items` and `.wearing`, built in one place for the browser (`d20GearOf`, `composables/party/d20Gear.ts`): the sheet and Hearth (`useCharacterRolls`), a roll made where no sheet is mounted (`useRollsAtTheRoll`: concentration saves), the runner (`memberD20Extras`) and the AI table (`useTableD20Extras`, `useTableCheck`). A Wild Shape form wears nothing, so none of it counts then; until the inventory loads `wearing` is `"unknown"`, so an effect that asks what is worn is offered, not applied. A save is shown as `savingThrowShown(entry, answer)` (entry + the engine's flat bonus) and rolled as the same entry plus the same answer, so a Ring of Protection counts once; a sheet's `rollSave` ignores the number the table emits and reads the entry itself (`saves` is the shown number, `saveEntries` the base).
- **Hit point maximum is composed, never stored (#911 wave 6c).** `party_members.max_hp` is the hit dice and Constitution part only (level-up and `apply_level_up` keep writing that, `hp_gained` in the level record is that part). The maximum every screen shows is `characterHpMax` (`src/rules/hpMax.ts`): the stored number, plus every `hp_max` effect the features and worn gear give (Dwarven Toughness, Draconic Resilience, Tough, an item), then every `hp_max_multiply` (2014 Exhaustion 4 and up halves it, after the adds), rounded down, never below 1; `hpMaxTip` words it for a title ("45 (hit dice 40, Dwarven Toughness +5)"). Current hit points are shown no higher than it (`shownHp`) and no reader writes that clamp back. A heal, hit, rest or downtime effect does cap what it saves to the maximum, so it first asks whether the features and gear are both loaded (`MemberHp.known`, `readyToWrite()`) and writes nothing when they are not: until then the maximum is only the stored part, and saving from it took hit points away for good. A screen of one character reads `useMemberHpMax(member)` (the character's own grants: the sheet header and strip, the controls, Hearth, the rest dialog, the Wild Shape tab); a roster reads `useHpMax()` (the campaign's shared grants: the tracker, the dashboard, the lightbox, the company strip, the explore party, the runner, downtime); the printed sheets get it with the speed from `useSheetNumbers` (no conditions: paper does not change). A Wild Shape form's own pool (2014) is untouched and a 2024 form uses the character's composed maximum. The editors label the stored field "Max HP from hit dice". A level-up raises current hit points by what the level's features add to the composed maximum as well as by the hit dice gain (`hpMaxRise`, composed before and after in `useLevelUpFeatures`), and never writes that rise into `max_hp`. Companions, monsters and NPCs keep their stored maximum. The server composes it from the sheet loader (`loadPlayerSheets`, `playerHpMax`): the AI turn's character line (`characterIo.ts`) and the MCP `campaign_overview` party list (one batched read for the party). Fight readers that judge who is hurt or broken read each combatant through `atTheirMaximum` (the maximum with its own conditions), never the raw seeded `max_hp`.
- **Hit dice are per class row, never one count (#1292, #1323).** A class row's dice are its `levels` less `character_classes.hit_dice_used` (`hitDicePools` in `src/rules/hitDicePools.ts`: per row {die, total, left}, never below 0; the die is the row's own definition's, null until it loads); `party_members.hit_dice_remaining` is gone, and a level-up only adds a die by raising `levels`. `RestDialog` rolls one die per class row ("Roll d10 Fighter" for a multiclass) and emits `(hitDice, healing)` with the dice rolled by row id and what they healed ("full" on a long rest, except under Slow Natural Healing, #911 wave 10b: `useIsRuleEnabled("slow_natural_healing")` makes a long rest show the short rest's dice roll, say "You regain no hit points from the rest itself", emit the dice rolled and a number healing (0 for none), so `healedHp` heals only what the dice gave; the dice are spent before the edition gives its share back, `take_spellcasting_rest` reads the same rule), never a hit point number; the hero's own rest (`useCharacterRest`, behind the sheet's `RestButtons` and the Hearth's `HearthRestCard`) calls `take_spellcasting_rest(…, p_hit_dice)` FIRST (`useTakeRest`) and works out and writes the hit points only once it succeeded: a refused die must not still heal, and a rest can move a tracker that changes the maximum. What fails after the rest says the rest is done, since taking it again would tick every tracker again. The server refuses a spend of dice a row does not have; a long rest returns them by itself (2024 all, 2014 half the total, min 1, largest dice first), and the dialog's sentence (`longRestHitDice`) uses the character's own `ruleset`. An older file's `hit_dice_remaining` is cut by `onlyExistingColumns` and its rows arrive with `hit_dice_used` 0, so the character is rested.
- **Defenses are asked of the same creature (#911 wave 6).** A character's resistances, immunities, vulnerabilities and condition immunities are `defense` and `condition_immunity` effects on its features, worn gear and conditions, answered by `creatureDefenses` (`src/rules/fight/creatureDefenses.ts`) for the creature the d20s are judged by (`rolls.creature()` on the sheet, the same `memberD20Extras` in the runner). The sheet header and the runner's character panel draw one "Defenses" line (`CharacterDefenses.vue`), each item titled with what gives it; a character with none shows nothing. While Wild Shaped the form's stat block adds its own. An effect that asks what is worn (Rage needs no heavy armor) is not applied until the inventory has loaded.
- **What lasts on a character (#911 wave 10, 2 Dec 2026).** `party_members.active_effects` (`ActiveEffect[]`: `{id, label, spell_id, by_member, ends, effects, source?, reason?}`, `ends` one of concentration / short_rest / long_rest / dismissed / next_roll; no clock) holds what a spell cast on the character does, and the DM's rulings (below), copied from the spell's `while_active` (`spells` and `library_spells`, `PassiveEffect[]`) when it was cast: a snapshot, so editing the spell later changes nothing already on somebody. The database serves it through `member.rule_effects` after the custom rules' own rows (label the spell's name, no tracker value), so every reader of the rules (`ruleExtrasOf`, `memberD20Extras`, `creatureSpeeds`, `calculateAc`, `creatureDefenses`, the fight server's sheet) already applies it; `characterSenses` takes `rules` for the same reason (a sense is read from features and the senses text, so the four sheet callers hand it `ruleExtrasOf(member.rule_effects).rules`). Written only by definers (since #1437 a trigger, `party_members_guard_active_effects`, keeps the old value on any write made as `authenticated` or `anon`): `put_spell_effect(caster, spell_id, target)` (one of a spell at a time; a concentration spell is refused unless the caster's `concentration.spellId` is that spell; the target is at the caster's table, or, for a caster in no campaign, a character the caller plays; how long it lasts reads the spell's `duration_custom` before its `duration`, and more than eight hours is `dismissed`) and `end_active_effect(member, effect)` (the character's player, the caster's player, or the DM; a DM's ruling only the DM); never with the row (`PartyMemberInsert` omits it). It ends with the caster's concentration (trigger: the spell changing, or the same spell cast again, which `prepareConcentration` stamps with a new `castAt`), at a rest long enough (`take_spellcasting_rest`, whose long rest also ends the caster's concentration), when the fight drops the caster to 0 (`downed` in `encounterTurn.ts` writes `concentration: null` to the sheet), or by hand. A new, copied or restored character starts with none (trigger; the backup restore and the bundle export and import drop the field, `by_member` names the old table's characters). Client: `useSpellEffectOffer` (`composables/party/`) runs "Put it on" after a cast of a spell whose `while_active` parses to something (`putsSomethingOn`): range Self goes on the caster without asking (`putsOnCasterOnly`), otherwise `PutItOnDialog` lists the table's characters, the caster first, and `afterCast` returns once the asking is settled (so a scroll is not used up under the question). It is called after the cast commits, so concentration is already set: `PlayerMySpells`, `PlayerInnateSpells`, the runner's `RunnerPcSpells` and `ItemDetailPanel` (an item's cast sets concentration itself first, through `startConcentration`, for a concentration spell that has effects). The sheet shows one `ActiveEffectChips` per entry beside the conditions (`PlayerConditions`): mode `end` (sheet, DM's member view, the party screen's conditions panel) has the End button and the tooltip ("Until you stop concentrating" / "Until a rest" / "Until a long rest" / "Until ended", then `describePassive` lines), `detail` (Hearth) the tooltip, `name` names alone; the Hearth card and the DM dashboard's party widget list the names. The sheet's chips load lazily (`defineAsyncComponent`) so a cold start pays nothing for a character with nothing on it. The first 16 library seeds (Longstrider, Darkvision, Barkskin, Fly, Spider Climb, Protection from Poison, Disguise Self, Alter Self, both editions) live in `src/data/spellWhileActive.ts`, held equal to the migration `20261201225743_active_effects.sql` by `spellWhileActive.test.ts` (which also proves each does what it says through the sheet's readers); `scripts/seed-library-spells.ts` puts them back after an import, and the import never carries `while_active`, so a re-seed does not blank them. The Hat of Disguise's unlock lives in its `mechanics`, which `importBaseline`'s owned fields protect.
- **A DM's ruling on a roll (#1437 t11, 12 Dec 2026).** The DM grants a character advantage or disadvantage, on the next d20 roll or until removed, as an `active_effects` entry with `source: 'dm'`, an optional `reason` (120 characters) and `ends` `next_roll` or `dismissed`: one d20_mode effect on any roll, one ruling per character (a new grant replaces it). `grant_roll_ruling(member, mode, until, reason)` is the campaign DM's only; the entry leaves with the character's campaign (the same trigger, on any `campaign_id` change, the campaign's deletion included, after it has put back a signed-in write so the two cannot undo each other). `member_rule_effects` emits `source`, `reason` and `once_for` (the member when it ends at the next roll); `parseRuleEffects` makes it `source.kind = "dm"`, label "DM's ruling (reason)", so the roll's reasons name it. A next-roll ruling is read only by a caller that claims it (`ruleExtrasOf(rows, { nextRoll: true })`: `characterRolls`, the runner's PC rolls and the DM's fight resolution, the AI table's cards, and the fight server); `rollPromptArgs` puts it in `oneShots`, which `promptRoll` shows as if it held and claims once the prompt is answered through `take_next_roll_effects(member, ids)` (row lock; returns the ids it took, so a second tab gets none and rolls without it, the first die standing). A failed claim rolls without it, leaves it waiting and says so; when the faces typed for a physical roll no longer fit (a feature's advantage the lost ruling had cancelled), `fitFaces` throws the missing die for the player (it sits with the claim in `useNextRollEffects`, which a roll loads only when it carries a ruling). An answer without faces claims nothing. Damage never claims. The AI table's card claims before it throws, because how many faces it throws depends on the mode (`SoloRollAsk`), and checks the bonus and a typed face first, so a roll it would refuse claims nothing; the fight server takes it up per attempt and spends it after the save (combat-encounters.md → What lasts on a character in a fight). A standing ruling applies everywhere a rule does. The lines that decided the mode (standing sources, the rulings a roll won, the player's pick, a ticked offer) are stored on the roll (`RollResult.reasons`) and shown on its chat card. A player can spend their own next-roll ruling by calling the claim without rolling: accepted, the table is not policed. Surfaces: `DmRulingControl` ("Ruling" on each hero of the dashboard's party widget and in the runner's PC panel; an anchored popover, a `MobileSheet` on a phone, both through `AnchoredPanel`, which loads on first open with the body) with a live line from `rulingPreview` (`src/rules/dmRulingPreview.ts`, apart from `dmRulings.ts` because it asks the engine and the dashboard reads the rulings on every hero: "With Poisoned's disadvantage, Nessa's next check rolls normal"), chips that read "Advantage · next roll" (`rulingChipLabel`), and the player's Roll with row (below).
- The result carries a breakdown that sums to the total, with plain notes ("Attune to Cloak of Protection to use its +1 AC"), shown by `AcBreakdownPopover` / `AcBreakdownList` on the sheet's AC shield, the DM tracker and the dashboard.
- Wild Shape stays outside it: callers keep `wildshape_state?.beast_ac ?? acFor(member)`, and a shaped character gets the beast's AC with nothing added.
- Two sources, one rule function (`calculateAc`). A roster (the dashboard, the party page, the runner) uses `useArmorClass()`, whose features come from the campaign's shared grants (`useCampaignGrants`, one instance with Jack of All Trades). A screen of one character (the Hearth, the sheet header and export, `useMemberVitals`, the character editor, the party lightbox) uses `useMemberArmorClass(member)`, whose features come from that character's own `useMemberGrants`, the queries its Jack of All Trades already makes, so it asks for nothing more (`useMemberArmorClass.test.ts` counts the requests). The gear is shared by both (`useWornGear`, which the paper doll and the rolls read as well). A character not yet created passes the traits of the species it has picked (`features`), already loaded by its form. `useArmorClass` exposes `isReady` and `settled()`: until the gear and the grants have loaded every character looks unarmoured, so anything that rolls or writes against the calculation (an attack roll, the sheet PDF) awaits `settled()`; a display shows the number it shows while the inventory loads.
- **The engine counts levels spent, not `level`.** `calculateAc` and `memberD20Extras` build their subject with `levelsSpentOf(member)` (`src/rules/levelsSpent.ts`: `level` less the computed `unspent_levels`), the number the server gives as `levels_spent`, so the sheet and the fight agree for a hero holding an unspent level. A roster bakes `RunCombatant.ac` through `rosterArmorClass`, which leaves out the conditions' boons (Shield of Faith `grants.ac`): `attackedArmorClass` adds those from the live conditions, so they count once and drop with the condition.
- In a fight `armorClassFor` is `attackedArmorClass(live combatant, sheet)` (`rules/fight/targeting.ts`): a hero's sheet AC worked out with that combatant's conditions, a printed AC with the boons on top, so a boon is never counted twice.
- **Extra features (#911).** A feature given to this one character outside its classes (a blessing, a bespoke armour rule) is an id in `class_choices.granted_features`, shown on the Features tab as "Extra features" (`SheetExtraFeatures`, for the owner and the DM, writing only that key; "New feature" opens the ability editor with `?returnTo=` and `?ruleset=`; saving it returns with the new id is handed to the waiting sheet in memory (`featureHandoff.ts`, consumed once, never in the address), Cancel hands nothing). It is not a feat and has no level; `grantedFeatures` reads it like any other feature, so its effects reach every resolver.

**There is no stored AC on a party member.** The pre-calculation `party_members.ac` and its one-time "now worked out from your gear" notice were dropped on 1 Nov 2026 (`20261101122842`, #979), by date rather than at zero: the 18 rows still holding a value were mostly dormant characters, who lose only the notice. Armour Class is only ever `calculateAc` over the character and their worn gear. The DM form and the player editor show the live breakdown (`AcBreakdownField`) instead of a raw field, the runner snapshots the calculated value (`buildRunCombatants`), the PDF prints it, and the MCP overview drops a gear-blind number rather than contradict the sheet. `party_members.ac_formula` (an extra calculation chosen by hand) is gone with its form field: its calculations are effects of the character's features and conditions now (#911 wave 5a). Until it was dropped, `ac_formula = 'armor'` meant "derive from equipped armour", which is the only behaviour, so `20261005085834` nulled it.

### Proficiencies Tab

- **Saving Throw Proficiencies** checkboxes (6 stats) with live bonus display
- **Skills** grid: None / Proficient / Expertise per skill, with live bonus display
- **Tool Proficiencies** — tag picker (`TagPickerInput`)
- **Languages** — tag picker (`TagPickerInput`)

### Persona Tab

- **Alignment** dropdown (9-alignment list, blank for none) + **Deity** free-text field with an autocomplete dropdown against the deities compendium
- **Born** (`CalendarDateInput`: year, optional month and day in the campaign calendar) and **Age (description)**, **Gender**, **Pronouns** fields. `party_members.born_year/month/day` (#1086) give a computed age via `src/lib/calendar/age.ts` (`displayAge`), which wins over the free-text age wherever a character's age is shown (the player's lore tab); the free text stays for "ancient". The player character wizard and the player's own lore tab edit the same three columns
- **Physical Description**, **Personality Traits**, **Ideals**, **Bonds**, **Flaws** — rich-text (Tiptap) fields

There is no Location tab or free-text equipment fields on this form. A member's position is set via `LocationResidents` on the location itself, calendar travel events, or "Rejoin the party" (see "Member Locations" above) — never edited directly in `PartyMemberForm`.

---

## Character Codex

**Route:** `/codex/:tab` — `CharacterCodexView.vue`

The Character Codex is the DM-facing compendium for all character creation options. It uses a tabbed layout at `/codex/species`, `/codex/backgrounds`, `/codex/classes`, `/codex/archetypes`, `/codex/abilities` and `/codex/feats`. Tab state is stored in `useCodexUiStore.codexActiveTab` and synced to the URL so deep links work. DMs see create/import buttons; players (if they access this route) see read-only lists.

### Species Tab

Filterable by text search and size (Tiny / Small / Medium / Large). Each species entry can be viewed as a detail sheet or edited. The list shows general species and the active campaign's own; a species scoped to another campaign belongs to that campaign and is listed there (the demo template keeps its own copies of the species it uses, which used to show up beside their originals). Browsing ignores the campaign's blocklist on purpose, so a DM can still open a species they switched off.

**Species fields (from `SpeciesDetail` form):**

- Name, size, source attribution
- The disguise is a trait's effect, not a flag on the species (`species.is_shapeshifter` and `library_species.is_shapeshifter` are gone, #911 wave 9): a trait whose effects include "Unlocks a capability: disguise" lets every character that has it take another species' appearance
- A disguise is also unlocked by a spell on the character (Disguise Self, Alter Self) or a worn item (the Hat of Disguise, attuned), #911 wave 10: `holdsUnlock(features, "disguise", ruleset, { active: member.active_effects, gear: wornGearFor(member.id) })` (`src/rules/features/unlocks.ts`) answers it from the same three sources as `private.holds_unlock` (a feature's `mechanics.passive`, an `active_effects` entry's `effects`, an equipped item's `mechanics.passive`, attuned where its `when.attuned` asks), on the sheet (`PlayerCharacterView`) and the DM's form (`PartyMemberForm`). When the source ends the server clears `disguise_species_id` and `disguise_subrace`; the client clears nothing
- Subraces (list) — drives the Variant dropdown in character creation
- Traits — rich-text descriptions
- **Scope** (`CampaignScopeField`, #596) — "General — all campaigns" (`campaign_id IS NULL`) vs "Campaign — *active campaign name*". New species default to the active campaign; editing an existing species — including one that's already general — never moves it, no matter which campaign happens to be active. Before #596 every new species defaulted to general regardless of the DM's intent, which is what the per-campaign gating in the paragraph below was built to filter down from.

**Copying to another campaign (#598).** Re-scoping *moves* the row; copying makes a second, independent one in a campaign the account DMs, reachable from the Select surface's bar and from the detail editor's own actions. The rules — which cross-entity references travel, which are dropped and named, which are reported rather than dropped, and why the copy neither suffixes its name nor navigates afterwards — are written once in `items-spells-crafting.md` ("Copying to another campaign"). Species-specific note: a species' spells are on its trait rows (`mechanics.grants.spells`, #911 wave 10), which the copy remakes under new ids (`copySpeciesTraits`); a grant whose spell the target campaign cannot see is **removed** from the copied trait's list, not blanked, and named. A grant naming a shared-library spell travels, and is reported when the target has not enabled that source.

**Shared SRD species (#303):** the core species per edition come from the shared `library_species` table (public read, admin write; seeded by `npm run seed-library-species`; mapper in `src/lib/library/open5eSpeciesImport.ts`). `useAllSpecies()` merges shared rows (slug ids) with the user's own; a per-user row shadows its shared counterpart by source identity (or lowercase name for pre-versioning imports). Species references (`party_members.species_id`/`disguise_species_id`, `campaigns.disabled_species_ids`) are **text** since migration `20260724000003` and hold either a custom uuid or an `library_species` slug — players can pick shared species directly in character creation without any cloning.

**A species' traits are feature rows (#911 wave 3a, #1292 PR 7, 30 Nov 2026).** `library_species.traits`, `species.traits`, each subrace's `traits`, the `carries_as_larger` flag and `natural_armor_ac` are gone. A trait is a `class_features` row of kind `species_trait` (a dedicated kind: `useAllFeatures`, the Abilities list and the feat pickers never offer it), carrying its words (name, description) and what it does in `mechanics.passive` (Powerful Build a `size` effect with purpose carry, natural armour an `ac_base` labelled "Natural Armor", darkvision a `sense` effect). The species lists its rows by id in `features` (character level to ids, `system_classes.features`' shape, level 1 for every trait); a subrace holds its own `features`. Library rows are official (no owner), identified `(source_document_key, <species record key>_<trait slug>, ruleset)` (`libraryTraitKeys`, `src/lib/library/speciesTraitKeys.ts`); a homebrew species' rows belong to its owner and campaign. `grantedFeatures` takes the character's species and subrace as a grantor (`originInputsOf` from the member row's `origin_grants` in the browser, `speciesInputOf` from the species row on the fight server, `src/rules/features/classEngine.ts`; grant kinds `species` / `subrace`), so a trait reaches the engine the way a class feature does: carry size is `resolveCarrySize` (`src/rules/carryCapacity.ts`), darkvision and every other sense `resolveSenses` (`darkvisionFeet`, `characterSenses`), the natural armour is an `ac_base` effect `resolveAc` picks like any other. Nothing is stored on the character. The editor (`SpeciesTraitSection`) edits each trait as a draft with the feature editor's `MechanicsEditor`, and `useCreateSpecies` / `useUpdateSpecies` save the drafts as rows and write the maps (a row the species no longer lists is deleted; deleting a species deletes its own rows, `cleanup_species_references`). Readers go through `useSpeciesTraits` (rows for display), `useSpeciesGrants` / `useMemberSpeciesGrants` (what the engine reads) and `useMembersSpeciesFeatures` (a roster), and the fight edge reads the same rows in `fightRoster.ts`. Prose becomes data once, where a row is made: the migration set `sense` effects from words that state a range ("Darkvision with a range of 60 feet"; also blindsight, tremorsense, truesight), by the text and never the trait's name, and `sensesStatedIn` / `withStatedSenses` (`src/lib/library/traitSenses.ts`) does the same for the Open5e importer, the library seed and the species AI (the AI's `natural_armor_ac` becomes an `ac_base` trait); every other rule only stated in prose is left for #1305's audit. Runtime code never reads a trait's words. A world bundle carries the rows (`species_traits`); a bundle from before carries `traits` and `natural_armor_ac` on the species, which `upgradeBundleSpecies` (`src/lib/library/retiredSpeciesTraits.ts`, at parse) turns into trait rows with the same carry, natural armour and sense effects (a campaign backup carries no species).

**Subraces carry size, speed and languages; every species walks (12 Oct 2026).** A subrace (`SpeciesSubrace`) may set `size` (replaces the species'), `speed` (replaces it mode by mode: a morel's walk 35, a Bhain Kwai's added swim 25) and `languages` (known on top of the species'). Absent means "as the species". Everything that shows or copies a character's size, speed or languages goes through `src/rules/speciesStats.ts` with the character's subrace; reading the species alone is wrong for Tome of Heroes' darakhul and gearforged, whose size and speed are wholly the heritage's or chassis'. A species must have a walking speed, its own or one on every subrace: the editor refuses to save without one, character creation and the player species picker set speed and subrace languages from the chosen subrace (and require one when the walk is the subrace's), and the database holds `species` and `library_species` to it (`*_walk_speed_present`, migration `20261012105028`, `supabase/tests/species_walk_speed.test.sql`). A custom species starts at 30 ft (`species.speed` defaults to it; the AI sanitizer, the Open5e panel and a world-bundle import supply it when missing). Open5e's Tome of Heroes conversion dropped the heritage, chassis, malkin and mushroomfolk Size/Speed/Languages lines and left the shade empty; the book's values live in `src/data/open5eSpeciesGaps.ts`, which the import fills from only where a record has nothing, and the seed keeps a stored row whose upstream record is empty rather than wiping it.

**Per-campaign gating (#566):** what a *picker* may offer is decided in one place — `src/lib/campaignContentGating.ts`, surfaced as `useCampaignSpecies()` / `useCampaignSystemClasses()` / `useCampaignCustomClasses()` / `useCampaignCustomSubclasses()`. Each returns `{ data, all, isLoading }`: **`data` is the gated list every picker must use** (DM's `campaigns.disabled_species_ids` / `disabled_class_names` blocklist, minus content marked exclusive to another campaign), **`all` is the ungated list for resolving what a character already has** — disabling a species/class hides it from the pickers, it never erases it from the characters who picked it first, and an existing barbarian still levels. Custom classes/subclasses are never blocklisted (ClassesTab only toggles SRD classes) but are still campaign-scoped. The gate is a table rule, not a security boundary: it is enforced client-side only.

**A character made onto a table is built from everything that table offers** (maintainer, 6 Oct 2026). The creation wizard writes the class row while the character is still in its player's pool and attaches it afterwards, so the table's review sees every choice at once; the database therefore has to accept a table's homebrew for a character not yet seated there. `private.character_may_take_definition` (migration `20261006112320`) is the one rule both definition triggers on `character_classes` read: a class or subclass scoped to the character's own campaign; an official row, or one owned by the character's creator, its owner or the writer; global homebrew of a DM of a table the writer sits at; or homebrew a DM of a table the writer sits at keeps for that table. A DM's homebrew kept for one of their *other* tables stays out. What the table then accepts is still `private.assess_content`'s call at attach. On the client, `creationSubclassOptions` offers the level-1 subclass from the universal rows plus the landing table's (`landingCampaign`, never another table's, and none for a character landing nowhere). It was the only picker that held a table's homebrew back: a 2014 cleric at a table with its own Arcana Domain was offered official domains only, and because a set domain is never asked again at level-up, could never take it.

**Player-claims-a-DM-managed-character (rejected alternative):** when a player links to a character the DM already set up, UPDATE is extended to the linked member rather than the seemingly safer "read-only plus a force-assume action". Assume deep-copies the character, which breaks the DM-managed link the DM deliberately created — so the safe-looking option silently destroys the thing being protected. Migration `20260711000005` carries the escalation analysis for the write path itself.

**Open5e import panel:** Searches the Open5e API and imports individual species into the user's own table, deduplicating by source identity; each trait becomes a feature row, and a re-import rewrites the words of a trait of the same name and keeps what the row does. (The "seed core PHB species" bulk button was retired in #303.)

**Species Detail view** (`SpeciesDetailView.vue`): Toggles between a read-only `SpeciesSheet` and editable `SpeciesDetail` based on `?edit=true` query param. `DetailActions` (save/delete) live in the PageHeader `#actions` slot. Shared SRD species render read-only with a "Clone to customize" action — the clone shadows the shared row and can then be enriched (subraces, traits and the spells they give, art). Species art has its own bucket, `species-images` (#978), with each user's folder and the admin-only `srd/` prefix for `library_species` art (none carried art when it was added); older art stays in `asset-images`, and a delete finds the bucket from the URL.

### Backgrounds Tab

Filterable by search and source (Custom / Library). **Backgrounds live in the shared library** (epic #973, migration `library_backgrounds`), the same move species made: `library_backgrounds` (text slug id from `stableSrdId`, `ruleset` NOT NULL, `(source_document_key, source_record_key)` unique, select for everyone, writes for `private.is_app_admin()`) holds the books' backgrounds, `source` and `source_document_key` are the Open5e v2 document key, which is also the `content_sources.key` (`tdcs`, `open5e`, `srd-2014`, ...) so enabling a book gates its backgrounds, and a user's own backgrounds stay in `backgrounds` with a uuid id. `useBackgrounds()` merges the library rows of the scope's enabled books (and edition) with the user's own through `mergeLibraryWithCustom`; `useBackground(id)` and `useBackgroundsByIds(ids)` resolve a uuid or a slug against the right table whatever the edition. Library rows are read-only everywhere (no Edit, no Delete; `?edit=true` on one opens the sheet), and there is no per-user Open5e import or runtime seeding any more: `scripts/seed-library-backgrounds.ts` (`npm run seed-library-backgrounds`, admin, `--dry-run` first) refreshes the library from Open5e v2 for every redistributable 5e-2014 or 5e-2024 document (A5E is frozen) and never writes art. Background art has its own bucket, `background-images` (#978), with each user's folder and the admin-only `srd/` prefix; before it, portraits went into `asset-images`, the Scriptorium's embed bucket, and a user's older art still sits there (deleting a background removes its file by URL, and only when nothing else refers to it). Library background art lives under `background-images/srd/`: the art carried over from the imported rows sat in the admin's own folder of `asset-images` and is moved by `npm run library:move-art`, which re-points `library_backgrounds.image_url` and leaves the old files and every per-user `backgrounds` row alone.

**Grimoire Backgrounds** (migration `20261011221138`, 12 Oct 2026; titled "Grimoire Backgrounds (homebrew)" until `20261014100306`): 22 backgrounds written from scratch, each with a 2014 and a 2024 row sharing a `conceptual_key` (ids `grimoire_<key>` and `grimoire_2024_<key>`), under their own source `grimoire-backgrounds`, opt-in per campaign like Grimoire Species. They exist because a 2024 table read only the four SRD 5.2.1 backgrounds and the common concepts outside the open books (Archaeologist, Knight, Spy, Far Traveller...) existed nowhere. Text, feature names and characteristic tables are original; the mechanics follow each edition's construction rules. A 2024 row's Origin feat is one the library holds (Alert, Magic Initiate, Savage Attacker, Skilled), because the builder resolves `origin_feat` against `class_features`; do not pair one with a feat the library lacks. The Codex backgrounds tab has a DM sources picker (`get_library_background_sources`, security invoker like its four siblings), without which a backgrounds-only source could never be enabled, and a table-less player's books include background sources. Art: `npm run library:art -- generate --background <id>` renders one picture and publishes it to every `library_backgrounds` row of that name.

**Grimoire Options** (#1296 wave 1, migration `20261202214733`, 2 Dec 2026): feats written from scratch for character concepts the open books lack, under their own source `grimoire-options` (opt-in per campaign, publisher Dungeon Grimoire). Fifteen feats: Artificer Initiate, Eldritch Adept, Fighting Initiate, Gunner and Metamagic Adept in 2014 only (they hang off a 2014 option list or class), and Chef, Crusher, Fey Touched, Piercer, Poisoner, Shadow Touched, Skill Expert, Slasher, Telekinetic and Telepathic in both editions; a 2024 row is a General feat with the level 4 prerequisite. The words are original and name no other publisher's characters, places or books (`scripts/grimoire-options/feats.test.ts` holds that, and that every row's mechanics parse). The rows are built in `scripts/grimoire-options/feats.ts`, whose output is the migration's body; the insert skips a row the library already holds by `(source_document_key, source_record_key)`. Each row's rules are data: spells granted with a free cast a long rest (each edition's own spell ids), spell picks, uses, tool proficiencies and the ability increase. Fey Touched and Shadow Touched need a spell pick limited by school from any class's list, so a spell pick may now leave `lists` empty (any list) and name `schools` (`SpellChoicePick.schools`, offered by `spellOptions`, edited as a checkbox grid in `ChoiceFields`, and checked on the server as above). Art is a follow-up through `npm run library:art`.

Wave 2 (migration `20261202231137`) adds the alternative class features a 2014 character may take with the `alternative_class_features` rule on: Deft Explorer, Favored Foe, Primal Awareness and Nature's Veil for the Ranger, and Blessed Strikes for the Cleric (two rows, one replacing `divine_strike` and one `potent_spellcasting`, since a domain has one or the other). They are built in `scripts/grimoire-options/swaps.ts`. A swap stands at every level of the feature it replaces, so what a later level adds is a level-keyed amount (Deft Explorer's speed and Tireless uses, Primal Awareness's spells by `level`) and a one-off pick is a `known` count of 1. Deft Explorer's climbing and swimming speeds and two languages (no pick chooses a language) and Primal Awareness's beast sense (no open book carries the spell) stay in the words. Favored Foe rides on a weapon, an unarmed strike and a spell. A pool whose uses are 0 at the character's level (Tireless before 10th) is left out of `resourcePools`, so the sheet shows nothing rather than `0 / 0`. Only replacements ship: an alternative that adds a feature without taking one away has no shape in the engine. `src/test/othersNames.ts` is the list of other publishers' books and names that the Grimoire Options content tests and the optional rules registry's test keep out; `supabase/checks/content_integrity.sql` holds every official alternative to a feature an official row of its edition has (it runs against production at deploy, because CI's fresh database has no library to match), beside its existing check that every granted spell is a library spell.

**Background fields:**

- Name, source/source_title
- The feature, a `class_features` row of kind `background_feature` listed at level 1 in the background's `features` map (#911 wave 3b; the row carries its rules in `mechanics.passive`, and a homebrew background's row is owned like the background)
- Skill/tool/language proficiencies
- Starting equipment notes and up to two loadouts of shared item references, quantities and coins
- Personality traits, ideals, bonds, flaws (rich text or freeform lists)
- **2024 mechanics (#558)** — `asi_ability_trio` (the three abilities the background's ASI can be spent on) and `origin_feat` (jsonb `{ feature_id, variant }`: the id of the origin feat's `class_features` row and the variant baked into the background). Added by migration `20260722000003` as a name and variant; since #911 wave 3b (`20261130162336`) it is the feat row's id, resolved once at import (the seed script, `resolveOriginFeatAtImport`) or when the AI writes it, never found by a name's slug at read time. A feat no row matches is cleared and its old wording kept in the nullable `origin_feat_unresolved` (a check keeps the two apart), which the editor shows as "pick the feat again" and a pick clears. `feature_name`, `feature_description`, `feat_grant_name` and `feat_grant_description` are gone: the feature is its row and the feat's words are the feat row's. 2014 backgrounds simply have these columns null.

**Background Detail view** (`BackgroundDetailView.vue`): Same edit/view toggle pattern as Species, for the user's own backgrounds; a library background only ever shows the read-only sheet.

**`party_members.background_id` is text** and holds either a custom background uuid or a library slug (the species pattern). The old FK is replaced by `backgrounds_cleanup_references`, an AFTER DELETE trigger on `backgrounds` that clears the reference; `supabase/checks/content_integrity.sql` checks both shapes. The approval predicate (`assess_content`), `get_character_content_item`, `repoint_party_member_content`, `convert_party_member_ruleset` and `transfer_campaign_ownership` all handle a slug (a library background is shared, so an ownership transfer leaves it alone).

### Classes Tab

Lists both the official classes (`system_classes` plus the official non-SRD rows in `custom_classes`, read-only for everyone but the admin) and custom classes (`custom_classes`, editable). Filtered by text search with filter state in `useCodexUiStore`.

**Class pictures.** `custom_classes` and `system_classes` carry `image_url` and `focal_point` (`system_classes` also `focal_point_checked_at`), kept in the `class-images` bucket. A custom class's picture is set in the editor's Identity section (`EntityImageBlock`, no AI generation) and is released with the row (`deleteCustomClass` deletes the row; the server releases the file once no row names it, #1422). Library classes keep canonical art under `srd/`, and the admin sets it and its focal point from Admin → Content's focal point queue. The picture shows as a thumbnail on the list rows, a portrait on the class sheet and a strip on the creation wizard's class cards; a class without one shows its initial letter. The picture is not rules content, so changing it does not mark an AI class as edited. Duplicating a library class copies its picture reference.

There is no per-account "Import from Open5e" button on this tab any more. Official classes, subclasses, features and feats are one shared set that the admin writes from **Admin → Content → Import from Open5e** (see [Class features, subclass features and feats (#976)](#class-features-subclass-features-and-feats-976)).

**Custom Class Editor** (`CustomClassEditorView.vue`): the class designer. A class is its identity, proficiencies, spellcasting and a list of features per level. Everything a class *does* (uses, scaling, choices, Ability Score Improvement) lives on those features, not on the class:

1. **Identity** — class name, hit die (d6/d8/d10/d12), primary ability, subclass-granting level, campaign scope (a dropdown of the DM's own campaigns, plus "All my campaigns") — new classes default to the active campaign rather than "all my campaigns" (#596); editing an existing class keeps whatever scope it already has
2. **Proficiencies** — saving throw checkboxes (STR/DEX/CON/INT/WIS/CHA), armor proficiency tags, weapon proficiency tags
3. **Features per Level**: assign any ability from the Abilities compendium to any level 1–20 via entity combobox chips. The Ability Score Improvement is just the official "Ability Score Improvement" feature placed at levels 4, 8, 12, 16 and 19 (the AI generator does this for you); a resource pool is a feature whose mechanics have `uses`; a prompted choice (Fighting Style, Expertise) is a feature whose mechanics have a `choices` entry
4. **Spellcasting** — toggle on/off; if on: caster type (prepared/spellbook/known), slot recovery (long/short rest), spells-known table toggle, cantrips-known table toggle, prepared ability (WIS/INT/CHA), prepared spell scaling (full level or half level), and a full 20×9 spell slot grid

The old "Ability Score Increase Levels", "Wizard Steps" and "Resource Pools" sections are gone, and so are the `asi_levels`, `steps` and `resources` columns (migration `20261005181021`). Migration `20261005181019` turned every homebrew resource and step into a feature of its own, owned like the definition it came from.

### Archetypes Tab

Filterable by text search and by class name. Lists both official and custom subclasses. Class name filter dropdown is built from the union of `system_classes` and `custom_classes`. Official subclasses (`user_id` null) are read-only except for the admin; like the official classes they are written by the admin import, not by a per-account button.

**Archetype pictures.** `custom_subclasses` carries `image_url` and `focal_point` in the same `class-images` bucket, set in the custom archetype editor's Identity section (`EntityImageBlock`), shown as a thumbnail on the list rows and a portrait on the archetype sheet, and released with the row (`deleteCustomSubclass` deletes the row; the server releases the file, #1422). Not rules content, so changing it does not mark an AI archetype as edited; the Open5e import never writes it.

**Archetype spellcasting.** `custom_subclasses.spellcasting` (jsonb, nullable) gives a subclass casting of its own, for the third casters: Eldritch Knight, Arcane Trickster, Tome of Heroes' Soulspy. It carries `ability`, `list` (a class spell-list name like "Wizard"), `caster_type`, and `spell_slots`, `spells_known`, `cantrips_known` indexed by CLASS level - 1. A class row casts from its class when the class casts, otherwise from its subclass's `spellcasting` (client and server agree). The editor's Spellcasting section (`SubclassSpellcastingFields`) is empty until "Add spellcasting" fills the third-caster preset (`thirdCasterPreset`, the PHB tables); it warns when the base class already casts, since the archetype's casting would never be read. It is rules content, so editing it marks an AI archetype edited. The sheet shows ability, list and the slot table. The AI generator, the Open5e import and "Load example" write `null`, and the import never overwrites it; copy-to-campaign carries it because it spreads the row.

**Custom Archetype Editor** (`CustomSubclassEditorView.vue`) — same structure as Custom Class Editor but scoped to a base class:

- Base class selector (all known class names, official + custom)
- Description (plain text flavour)
- Features per Level, and the granted spells per level
- Campaign scope — same default-to-active-campaign flip as the Custom Class Editor (#596)

Resources and wizard steps are not part of an archetype any more either: give a subclass feature `uses` or `choices` in its mechanics.

### Abilities Tab

The Abilities compendium is the shared library of named class and subclass features (`class_features` rows with `kind = 'feature'`), used by both classes and archetypes. Filterable by search. It lists the official features every account reads (marked as official, read-only unless you are the admin) and the DM's own.

A feature no longer has a `feature_type`. What it is and how it is used is in `mechanics` (activation, uses, scaling, damage riders, toggle, sub-actions, choices, replaces). `FeatureDetail` and `FeatureSheet` show it through `MechanicsSummary`, and the editor gains a **Mechanics** section (`MechanicsEditor.vue` in `src/components/features/mechanics/`, with sub-forms for uses, riders, toggle, sub-actions and choices). It is the same shape the SRD catalogue writes onto official rows, and every write goes through the `parseMechanics` validator, so a DM edits homebrew mechanics with the same fields the official rows use. The old "Feature types" list (class feature, species trait, fighting style, metamagic, ...) and `FEATURE_TYPES` no longer exist.

**A feature can grant a proficiency and teach spells from a class list (#994).** Two more parts of `mechanics`:

- `grants: { skills?, tools?, languages? }` gives proficiencies outright when the feature is gained (2014 Arcana Domain's Arcane Initiate: Arcana). Only what the character does not already hold is added, and the level's `level_choices` entry keeps exactly what was added (skills in `skills`, tools and languages in `granted_profs`), so a de-level takes back that and nothing else. `apply_level_up` writes `languages` for it (`20261006160034`), and a de-level takes back the ones the level's `granted_profs` names. Armour and weapon proficiencies are not grantable, because the character tracks neither.
- A choice whose pick is `{ kind: "spell", lists, level, free_cast }` asks for spells of one level (0 is cantrips) from the named class spell lists, through the same `ChoicePicker` as every other choice. With several `lists`, the character's origin feat variant picks one ("Magic Initiate (Wizard)"); with no variant the pick draws from them all (`resolveSpellLists`). The picks are stored like any choice in `class_choices[key]`, and become `character_spells` rows by who granted them (`featureSpellRows` in `src/levelup/featureGrants.ts`): a feat's are `feat` rows labelled with the feat; a class feature's are always-prepared rows of that class when it casts spells, which is what "counts as a cleric spell" means (its DC and attack, no limit, never part of the level's required spell count); and a class feature on a class that casts nothing gets `other` rows, because the database refuses a class spell on a class with no spellcasting. `free_cast` gives a levelled pick one use per long rest. The level's entry keeps the ids in `feature_spells` for a de-level.
- **The database decides whether an always-prepared row was earned** (#1027, migration `20261008225424`). The flag skips the class list and every limit, so it is not taken on the writer's word, whether the writer is a client insert (creation) or `apply_level_up`'s client-built `p_spell_rows`. An always-prepared class row that is not a subclass grant passes `validate_character_spell_source` only when one of the class row's own features (class and subclass `features` maps, reached by its level) has a spell choice at that spell level whose lists the spell is on (a choice with no lists takes any class's list, and one with `schools` takes only spells of those schools: #1296, `20261202215406`), and `validate_character_spell_limits` allows no more such rows per spell level than those choices grant (`private.feature_spell_picks`, which mirrors `choicePicksDue`). A copy or a ruleset conversion, which suspend the limits, carry rows as they stand.

The official 2024 **Magic Initiate** carries these picks (`srd2024.ts`; production rows by the backfill in `20261006160034`, which, like the official mechanics backfill, leaves an admin's edit alone).

There is no "Sync from Open5e" button here. The admin import is the only writer of official features.

Features are linked to classes/archetypes by UUID reference stored in the `features` JSONB column of `custom_classes` / `custom_subclasses` and `system_classes`: a map of class level to feature ids, and one feature id may appear at several levels.

A custom feature (`FeatureDetail`) carries the same campaign-scope dropdown as classes/archetypes, with the same #596 default: a new feature defaults to the active campaign rather than "all my campaigns"; editing an existing one leaves its stored scope alone. `ArchetypeList`'s "Load example" seed features are the one deliberate exception — those three sample features are meant to be usable from every campaign and pass `campaign_id: null` explicitly, same as `ClassList`'s "Duplicate" fork of a system class.

### Feats Tab

Feats are `class_features` rows with `kind = 'feat'` (`FeatList` in `src/components/feats/`, editor `FeatFields`, filters by category and edition kept in `useCodexUiStore` as `featsSearch`, `featsFilterCategory`, `featsFilterEdition`). The feat editor has the Abilities fields plus **category** (2024 Origin, General, Fighting Style, Epic Boon; 2014 feats have none), **prerequisites** (structured and enforced at level-up, with the book's wording kept in `prerequisite`), **repeatable** and **ability increase** (the half-feat's +1, or the 2024 Ability Score Improvement feat's +2 that may split). New feats are created at `/feats/new`.

---

### AI generators in the Codex (#910)

Five generators plus the shared helpers (species, background, class, archetype, ability), each opened from a button on its Codex tab (`CharacterCodexView.vue`: all five open their card in the Familiar through `useOpenGenerator().open(...)` (#1270). The class card has Hit die chips and an Add spellcasting row (None, Full, Half, Third, Pact); the archetype card has a required Parent class, a searchable pick of the classes the campaign can use, by name; both show a preview in the pane (class: die, saves, subclass level, spellcasting and abilities by level band; archetype: abilities by level) and only Create writes the abilities and then the class or archetype that points at them), singleton state in `src/ai/use{Species,Background,CustomClass,CustomSubclass,ClassFeature}Generation.ts`. All go through `generate-entity-text` (generator keys `species`, `background`, `custom_class`, `custom_subclass`, `class_feature`; ledger reasons `<key>_generation`; a class costs 2 credits because it is a twenty-level progression). The rules edition of the table (`useTableRuleset`) travels with every call and the pure modules in `src/lib/codex/` shape the model's answer to it. **The model proposes; the edition's book decides.** Every row is stored with `source: "Grimoire:AI"` and `ai_provenance`.

**Species** (`speciesAi.ts`, `speciesInsertFromAi`): 2024 species get **no ability score increases and no subraces**, nulled however the model answered, because the 2024 rules moved ASIs to backgrounds and express lineages as traits. 2014 species keep a +2/+1 style map (a free-choice rider is kept as a description, a shape the editor already understands) and up to three subraces. Size is one of tiny to large, speeds are multiples of 5 clamped to 0-120. The portrait is optional (purpose `species`).

**Background** (`backgroundAi.ts`, `backgroundInsertFromAi`): 2014 gets two skills, two proficiencies from tools and languages **combined** (a tool and a language, two languages, two tools) and a named feature, with no feat and no ability trio. 2024 gets two skills, **one tool and no languages** (the 2024 rules choose languages at character creation), an origin feat (`parseOriginFeatText` splits the model's wording and `originFeatByName` resolves it to the feat row's id at this boundary; a feat no row matches is left empty and recorded in `origin_feat_unresolved`) and a three-ability trio (`sanitizeAbilityTrio`: exactly three distinct abilities, else null), with no feature. Both editions get **starting gear as grants** (#1443): `BACKGROUND_EQUIPMENT_PROMPT` (`src/ai/backgroundEquipmentPrompt.ts`, appended by `generate-entity-text`) asks for `equipment_items` in standard item names and `equipment_coins` beside the `equipment` prose, and `gearGrantsFromAi` resolves each name to a library row of the table's edition once, at this boundary (exact name, the core books first, repeats summed), into `equipment_grants`. A name no row has stays in the prose only; a 2024 background also gets the book's second choice of 50 GP.

**Class** (`classAi.ts`, `classDraftFromAi`): structurally valid by construction. Hit die snaps to d6-d12; the official Ability Score Improvement feature is granted at the book's levels `4, 8, 12, 16, 19` (`asiFeature.ts`; there is no `asi_levels` list); the 2024 subclass level is always 3 and 2014 accepts 1-3. **Spell slots are computed, never taken from the model**: the caster progression (none, full, half, third, pact) selects a published class (Wizard, Paladin, Eldritch Knight, Warlock) and `slotGridFor` reads its 20x9 table through `getDefaultSpellSlots` for the edition. Known and prepared tables are accepted only as 20-entry non-decreasing whole numbers, a model-written resource is not stored as a resource but becomes the `mechanics.uses` of a feature of its own (`resourceFeatures.ts`), and if the model left the subclass level empty a plain grant feature is added so that level is never bare. `validateClassProgression` is the structural check (two distinct saves, increasing ASI levels, a level 1 feature, something at the subclass level, a 20x9 slot grid that agrees with the caster type).

**Archetype** (`subclassAi.ts`, `src/rules/subclassFeatureLevels.ts`): the parent class is chosen from the existing classes. A Player's Handbook class gets the **book's own subclass feature levels per edition** (for example 2014 fighter 3/7/10/15/18, rogue 3/9/13/17, cleric 1/2/6/8/17; 2024 moves every grant to level 3 and keeps most later steps, cleric 3/6/17). A homebrew parent has no book, so it gets its grant level then 6, 10 and 14. `levelledFeaturesFromAi` (`featureAi.ts`) drops features outside the allowed levels or repeated at a level and orders the rest.

**Ability** (`featureAi.ts`, `featureInsertFromAi`): one `class_features` row; an unknown `activation` reads as passive (the model no longer writes a `feature_type`), the model may also propose `mechanics`, which are kept only as far as `parseMechanics` accepts them, no usable name and rules text yields null. Created directly, then the panel navigates to `/features/:id`.

**Class and archetype are a confirm step, not a straight write.** A class is one class row plus all its feature rows, so the panel shows what will be created first (`featureCountsByBand`, features counted by level band) and **Create** runs `createWithFeatures` (`featureBatch.ts`): feature rows first, then the parent row holding their ids (`classWithFeatureIds`, `subclassWithFeatureIds`); if any write fails, the feature rows already created are deleted and the original error is rethrown, so nothing is orphaned. Nothing is written before the DM confirms. After create the panel goes to `/levelup/classes/:id` or `/levelup/custom/:id`.

## Hall of Heroes

**Route:** `/hall-of-heroes` — `HallOfHeroesView.vue`

The Hall of Heroes is a cross-campaign library of pre-built reusable characters — iconic NPCs or player characters that can be imported into any active campaign. It is owned at the application level (requires `isAppAdmin` to create/edit) rather than per-campaign.

### List View

Cards displayed in a responsive grid. Each card shows:

- Portrait (focal-point aware) or initial placeholder
- Setting badge (e.g. "Faerûn", "Eberron")
- `✦` marker if the hero's setting matches the active campaign's calendar/setting — these float to the top of the list
- Name, species, occupation
- Up to 3 tags (with overflow count)
- **"Add to Campaign"** button (disabled without an active campaign) — imports the hero as an NPC into the campaign's NPC list and navigates to `/npcs`
- Edit and Delete buttons (app admin only)

**Filters:** Text search (name, species, occupation, tags) and setting filter dropdown. Filter state lives in `useHallUiStore.hallOfHeroesSearch` and `.hallOfHeroesFilterSetting`.

**"Sync All Settings"** (app admin) — runs `usePopulateAllSettingHeroes`, a bulk seeding operation.

### Hero Detail View (`HeroDetailView.vue`)

Two-column layout:

- **Left:** Portrait, identity fields (Species, Alignment, Occupation, Age, Status with colour coding — green/red/amber/gray, Setting), tags
- **Right:** Rich-text sections — Appearance, Personality, Backstory, then the viewing DM's own `DmNoteBox` (`type="hero"`). The hero is shared, the note is each DM's private `entity_notes` row; importing the hero as an NPC carries the importing DM's note into the NPC's `notes`. The old admin-only `hall_of_heroes.notes` column was readable by every signed-in account and went in `20261006093359` (#989); see [dm-notes.md](dm-notes.md).

### Hero Editor View (`HeroEditorView.vue`)

Accessible only to app admins. Fields:

- Portrait + focal-point upload
- Setting selector (from `DND_SETTINGS`)
- Name (required), Species, Alignment (full 9-alignment list + Unaligned), Occupation, Age
- Status (alive/dead/missing/unknown)
- Tags (`TagInput`)
- Rich text: Appearance, Personality, Backstory

Also stores: `card_art_url`, `disguise_name`, `disguise_portrait_url`, `disguise_portrait_focal_point`, `is_revealed`, `relationship`, `stat_block` — the full NPC type shape so the hero becomes a proper NPC on import.

**AI badge.** The hall grid and the hero detail page show the small `AI` chip on a portrait that was AI-generated (`AiImageBadge`, fed the portrait URL). Neither `hall_of_heroes` nor `party_members` has a provenance column: provenance is recorded per stored image in `image_provenance`, written at upload from the mark in the file, so a hero imported into a campaign as an NPC keeps its badge because it keeps its image. See `context/compliance/provenance-architecture.md` §6a.

---

## Player Portal — Character Management

**Routes:** `/play/*` — the player-facing portal

### Durable Characters & the Pool (#730, migration `20260814221409`)

A character is OF a player, not of a campaign. `party_members.campaign_id` is
nullable (it always was — the squash-point schema shipped it that way) and a
character with `campaign_id = null` is an **unattached** character resting in
its owner's pool: readable and editable by `owner_user_id` alone, invisible to
everyone else. Linking to a campaign is 1:1 — one character, at most one
campaign at a time — because progression (level, XP, HP, inventory, gold)
lives on the character row. Wanting the same character at two tables means
**cloning** it; the clones diverge, on purpose.

The `campaign_id` transitions are RPC-only (a `BEFORE UPDATE OF campaign_id`
guard trigger rejects client writes; the FK's `ON DELETE SET NULL` referential
action is exempted):

- `attach_party_member_to_campaign(p_party_member_id, p_campaign_id, p_set_active)` —
  owner (or DM for unclaimed rows) brings an unattached character into a
  campaign they are a member of. `p_set_active` fills `campaign_members.party_member_id`
  only when it is empty; switching an already-active character stays the
  Champions view's client-side concern.
- `detach_party_member_from_campaign(p_party_member_id)` — owner or campaign DM
  returns the character to the pool. Clears `current_location_id` /
  `current_initiative`; progression travels. Idempotent.
- `join_campaign_via_invite(p_token, p_party_member_id default null)` — joining
  can bind a pool character in the same transaction (see collaboration.md).
- `clone_party_member(p_party_member_id)` — copies the sheet (jsonb round-trip,
  future columns included), `character_classes` and `character_spells` (with
  `source_class_id` remapped to the cloned class rows) into the caller's pool,
  unattached. Campaign-bound satellites (inventory, companions, tracker state,
  pinned wild forms, notes, downtime) deliberately do not travel.

**Detach, never delete.** Removing a member (MembersTab, or the
`campaign_members` cascade when a campaign dies) fires an `AFTER DELETE`
trigger that detaches the removed player's owned characters; campaign deletion
detaches via the FK. A claimed character (`owner_user_id` set) can be deleted
by nobody but its owner — the creator-`ALL` policy was split into per-command
policies to carve that out, and the DM's delete affordances became Detach.
Before an account deletion, migration `20260815000001` re-stamps characters
that account created but another player owns to the surviving `owner_user_id`.
This prevents the creator FK cascade from erasing another player's claimed
character (#735); unclaimed and creator-owned characters retain the normal
account-deletion cascade.

**Pool UI:** `/play/home` (`PlayerHomeView.vue` + `CharacterPoolCard.vue`,
route `play-home`, "Adventurer's Rest") lists every owned character with
Continue/Detach/Clone (attached) or Join a campaign/Edit/Clone/Delete (unattached),
the player's campaigns that have no character of theirs yet (one row each, "Make a character"; a seat whose character the DM keeps is a row under the characters instead), a join-by-code box, a one-line books summary and, once a character has fallen, a link to the Hall of the Fallen. A player with no campaign sees the invite box first (#1437 y6). It is a
`playerStandalone` route — reachable with no membership at all, which is the
point (#729). Champions gained **Leave campaign** (detach) and **Clone** per
card. Standalone character creation inserts with `campaign_id: null`, skips
the equipment seeding (`party_inventory.campaign_id` is NOT NULL) and the
membership link, and lands back on the pool; the species picker falls back to
the `wotc-srd` baseline when no campaign is active (`useSpecies.ts`), since
`campaign_enabled_sources` has no row to read. Data layer:
`src/composables/party/useCharacterPool.ts` (query key `character-pool` — NOT
`my-characters`, which useParty.ts owns for the campaign-scoped champions
list).

**A character's ruleset is its own (#943, migration `20261003105146`).**
`party_members.ruleset` is NOT NULL with no default, and every insert states
it, inside a campaign or not; one that omits it is refused. That is why the
creation wizard asks for the edition first. It is written
by nothing but `convert_party_member_ruleset()`: a guard trigger refuses a bare
column write, because changing the edition without re-pinning classes and spells
leaves the sheet on two editions at once. `private.party_member_ruleset(id)` is
the only function that resolves it, and the fifteen class and spell functions
all read through it. Until `20261001220509` they each joined the member to its
campaign instead, a join that returns no row for an unattached character, so
the class trigger raised `P0002` and standalone creation could not finish.

**The table decides who sits down.** `campaigns.allows_mixed_rulesets` (default
false) gates `attach_party_member_to_campaign`, `join_campaign_via_invite` and a
direct insert, all through `private.assert_ruleset_admissible()`. A refusal
raises SQLSTATE `RS001` with both rulesets in `detail` as JSON; the client's
bounce dialog keys on that code and offers a converted copy
(`convert_party_member_copy`, which leaves the original untouched) or another
character. Admission that runs later (a parent's approval) never raises: the
joiner is admitted and a character the table no longer takes stays in the pool.

**A campaign plays a game system, and the edition comes from it (#934,
`20261106093841`).** `campaigns.game_system` is `dnd5e-2014`, `dnd5e-2024` or
`generic`, chosen when the campaign is created; `campaigns.ruleset` is gone.
Every system is its own: the two 5e systems are separate systems that declare
each other compatible, exactly as a later Pathfinder or Level Up would declare
its own. Compatibility, held in `src/systems/registry.ts` and mirrored in
`private.game_systems_compatible` (`gameSystemsMirror.test.ts` holds them
equal), decides three things: which systems a campaign may switch to (a trigger
refuses the rest, so Generic and 5e never swap), whether mixed seating may be on
(`campaigns_mixed_needs_compatible_system`), and which characters a table seats
(`private.campaign_seats_edition`). A Generic table seats no 5e character and
its RS001 bounce offers no conversion. A character's edition is still its own
5e edition; `private.game_system_edition()` derives a table's, and raises for
a system with none rather than quietly playing 2014.

**A campaign switching edition changes no character.** The trigger that rewrote
every seated character is gone. Characters keep their edition and their seat;
the mismatch is derivable (`party_members.ruleset` against
`private.game_system_edition(campaigns.game_system)`) and has no table of its own. The owner converts in place when they choose to; the DM can
convert only a character nobody owns. A seated character converts only to an
edition its table takes, so conversion cannot be used to walk round the door.

**What follows the character and what follows the table.** Build rules (classes,
subclasses, features, spells and their preparation, slots, feats, background,
species, metamagic, weapon mastery) follow the character. Table rules
(conditions and exhaustion, monsters, items, house rules, AI generators) follow
the campaign while the character is seated there, and the character when it is
not. On the client that is `useRuleset()` and `useTableRuleset()` in
`src/composables/rules/useRuleset.ts`, which resolve the nearest ruleset scope:
a surface showing one character calls `provideCharacterRuleset(member)`, and
with no scope both fall back to the active campaign. A list that shows several
characters resolves each one's own things per character: `CharacterSpeciesName`
provides the row's scope and hands the name down a slot, and `useSpeciesByIds`
looks species up by id with no edition filter for the two callers that have no
per-character component (the token forge's party list, the group portrait).

**Where the edition is asked and shown.**

- *Wizard*: `CharacterCreateEditionStep` is the first step in create mode.
  Nothing is preselected for a character with no table; a character that will
  land at a table starts on that table's edition, with a note under each option
  saying what the table takes. Changing it later clears species, background and
  class. The rules are pure functions in `characterCreationEdition.ts`.
- *New Campaign* asks the edition first and starts unchosen; *Rules* in campaign
  settings holds the edition, "Allow both editions", and a list of seated
  characters built with the other edition (`RulesEditionMismatchList`).
  `RulesetPicker` is the one control all three use.
- *The bounce*: `RulesetBounceDialog` opens from the pool's Join a campaign menu (for a
  table marked as not taking the character, or on an `RS001` that arrives
  anyway) and from the join page. It converts a copy and brings the copy.
- *A seated mismatch*: `CharacterEditionNotice` on the champions list and the
  character sheet, informational at a table that takes both editions, otherwise
  offering "Convert" to whoever the database will let convert.

**The door is for a character arriving, not for the table's own DM.** Attach,
join and a player's direct insert are refused with `RS001` at a table that does
not take the character's edition. A DM placing a roster character at their own
table is not: a table that switched edition already holds characters of the
other one, and a backup restore or a world import has to be able to put that
state back. Both importers (`useCampaignBackup`, `useWorldBundle`) therefore
carry each character's own edition and its class pins. They used to drop the
edition when the destination would not admit it, so the database stamped the
table's on a character whose classes and spells were still the other's: a
label that lied, and one the Rules tab's mismatch list could not see. A
character imported that way shows in that list and is converted from there.

**Every insert states the edition.** There is no "take the campaign's" default
in the database: that was the old model surviving as a convenience. The wizard
asks first, the MCP tool requires `ruleset`, and a file that does not carry a
character's edition is refused when it is read. There is no compatibility code
for older export files (the maintainer's ruling, 2 Oct 2026: nobody holds one):
both importers accept only what the app writes today.

**Claiming transfers ownership, and only one thing is a claim.** A seat
(`campaign_members.party_member_id`) pointing at a character nobody owns hands
that character to the seat's member when **the DM assigned it** (Members tab,
which confirms first: "Give X to Y?") or when the member made the character
themselves. A trigger sets `owner_user_id`; before #943 nothing did, so a player
could play a DM-made character for months and lose it to a detach or to the DM
deleting their account. Three things are deliberately not a claim:

- A player linking their own seat to a roster character the DM made. The link
  still gives them the sheet to edit, as it always has; it does not make the
  character theirs to keep or delete.
- An **offered** character (`is_dm_managed`). It stays the DM's, and a player
  takes their own copy through `assume_character()`, which is idempotent per
  player: the copy records where it came from in `party_members.assumed_from_id`
  and a second call by the same player returns their existing copy instead of
  minting another (a double tap on a slow phone used to). The original is read
  `for update`, so two taps arriving as concurrent calls queue rather than both
  passing the "already assumed" check. Another player still
  gets their own. The UI says "Play this character", confirms what will happen,
  and drops an original you already play from your list.
- A character in another campaign. A DM's seat write used to skip every check on
  the character it named, which was harmless only while a link granted nothing.
  `guard_campaign_member_self_update` now holds the DM to "same campaign" too.

An owned character is never re-owned; the seat link moves freely between a
player's own characters. And `owner_user_id` is not client-writable at all:
`guard_party_member_owner` refuses a direct update, and an insert for anyone but
the caller. The same trigger pins `user_id`: a character is created in its
creator's own name and its creator never changes. A DM's insert policy would
otherwise let them make a roster character "created by" any account, which was
harmless until "whose content is this" started to be answered from the
character. It is `SECURITY INVOKER` on purpose, so a direct client write runs as
`authenticated` and is refused, while the definer paths (claim, clone, assume,
admission) and the owner foreign key's `ON DELETE SET NULL` run as the owner and
pass without a flag. This closed a hole that predated #943 (a creator could
write themselves back in as owner) and mattered once ownership decided who may
convert, clone and delete a character.

**A creator's hold ends with the claim.** `party_members_creator_select` and
`_update` asked only "did you make this row", so the DM who made a roster
character kept reading and writing it after its player had claimed it and taken
it to their pool. Both now carry the condition delete already had (nobody owns
it, or the creator does). At the DM's own table nothing changes: the DM reads
and writes a seated character as the DM.

**A campaign's deity stays with the campaign.** A clone drops `deity_id` (a pool copy pointing at a deity in a campaign it is not in is refused by the same trigger, and the player saw only "Failed to clone"), attach keeps it only for the table the character came from, and detach leaves it so leaving and rejoining one table keeps it (`20261005013855`).

**`assumed_from_id` stays inside its campaign.** It is a foreign key between
campaign-scoped rows, so it joins `zz_same_campaign_refs` (as `deity_id` did,
`20261005013855`: a clone that kept a deity from the DM's campaign was refused).
A copy that leaves the campaign, by detach or by clone into the pool, drops the
link (`20261005090012`); otherwise it would point across campaigns and block the
move. The link only has a job while copy and original share a table.

### Subclass spells (#1025)

A subclass touches a character's spells three ways, by the rules of both editions, and the data for each lives on the subclass (`custom_subclasses`):

- **Granted, always prepared** (`granted_spells`, keyed by class level): Cleric domain, Paladin oath, Druid circle, 2024 Warlock patron. They never count toward prepared or known limits.
- **Granted through a choice** (`spell_variants`, option, then class level; the choice is `spell_variant_label`, the character's pick `character_classes.subclass_variant`): Circle of the Land's terrain (2014) or land type (2024).
- **Added to the list the class picks from** (`expanded_spells`, keyed by SPELL level, and `expanded_spell_variants` for the part that depends on the same choice): a 2014 Warlock patron. The player still chooses them and they count as known.

**The server is the only writer of granted spells.** `private.sync_subclass_spells` (migration `20261008165034`) reconciles one class row: the spells owed for its subclass, variant and level arrive, the ones no longer owed leave, and a spell the player had already picked is converted to always prepared, which frees the slot it was taking. A converted row remembers how it stood as a pick (`pick_was_prepared`, `pick_was_always_prepared`), and when the grant is no longer owed it is handed back as that pick instead of deleted (`private.restore_subclass_picks`, migration `20261008195336`), with the spell limits suspended for that row as a de-level would leave them: the player may have filled the freed slot meanwhile, and a sheet over its allowance is visible where a lost spell is not. Only a row the sync created itself is deleted. Triggers run it on every `character_classes` change to level, subclass or variant, and for every character on a subclass when that subclass's grants are edited or the subclass is deleted. Removing a class row cascades to all of that class's spells (`character_spells.source_class_id` is `ON DELETE CASCADE`; it was `SET NULL`, which the spell-source trigger always refused, so a class holding any pick could not be removed). Rows it owns carry `character_spells.granted_by_subclass`. That column and `pick_was_*` are the server's: a client write of any of them, or a client changing `always_prepared` on a granted row, is refused by `private.guard_character_spell_server_columns` (SECURITY INVOKER, so every definer path passes). `apply_level_up` carries `subclass_variant` in its class op, so a level and the choice it asks for land in one call. The client only asks for the variant (level-up wizard, creation, a select under the class line on the sheet) and shows what will arrive.

**The library subclasses carry their data** (`src/data/librarySubclassSpells.ts`, generated by `scripts/library-subclass-spells.ts`, migration `20261008165036`): the SRD subclasses from the official SRD 5.1 / 5.2 PDFs (cross-checked equal to Open5e's tables), and the Tome of Heroes, Open5e and Tal'Dorei subclasses from their Open5e tables. Spells the library lacks are skipped, never filled from the other edition; prose-only grants (Circle of the Many and a few others) are not modelled. The import fills these fields for a new subclass and never overwrites them on a re-import, so a hand edit in the Codex survives. Anyone authoring a subclass sets the same three in the subclass editor (`SpellsByLevelGrid`, `SubclassSpellVariants`).

Characters on a table do not yet see another client's change to these rows live (#1026).

**A copy is a whole copy.** `clone_party_member()` and `assume_character()` both
go through `private.copy_party_member()`, which copies the sheet through jsonb
so a new column comes along without anyone remembering. Each used to carry its
own hand-written column lists, frozen on the day they were written: a clone lost
its class and subclass definition pins and its always-prepared grants; an
assumed character lost those too, its class spells still pointed at the
original's class rows (which the spell-source trigger refuses, so an offered
spellcaster could not be assumed at all), and its containers at the original's
items.
The copy also carries `subclass_variant` and the grant columns, and replaces the
grants the sync writes for the new class rows with the original's own (which
remember a converted pick); copying them on top used to hit the per-class unique
key, so a character holding any subclass grant could not be copied (#1027).

`supabase/tests/character_ruleset.test.sql` holds all of the above, each refusal
beside a control.

#### One class model (#943 wave 5, migration `20261003105148`)

A character's class had three shapes, all still being written: typed text on
the character (`party_members.class` / `.subclass`), a `character_classes` row
carrying only a name, and a row pinned to a definition. A review of the pull
request for legacy found them, and the maintainer ruled the consolidation into
the same change (he also wants art and more on custom classes, which need a
definition to live on). There is now one:

- **A character's classes are its `character_classes` rows, each pinned to a
  definition.** `class_definition_id` and `class_definition_kind` are NOT NULL;
  `subclass_name` and `subclass_definition_id` are set together or not at all.
  An official class is a `system_classes` row; a table's or a player's own is a
  `custom_classes` / `custom_subclasses` row. Nothing resolves a class by name
  against "whatever the viewer can read" any more.
- **A character's class lives nowhere else.** `party_members` has no class or
  subclass column (they were a mirror of the primary row, dropped in #1291
  because some thirty screens read the primary class alone for a multiclass
  character). Every label goes through `classLabel` (`src/lib/party/classLabel.ts`):
  "Fighter" for one class, "Fighter 4 / Wizard 3" for several.
- **A character's level is derived, never stored.** Levels spent are the sum of
  the class rows (`levelsSpent`). Levels held and not yet given to a class are
  its unspent `level_grants` (#1298: a level is a row of that table, given by the
  DM, by arrival or, in no campaign, by the owner; a de-level and a removed
  class give theirs back unspent), counted by the computed field
  `unspent_levels`. The character's level is the two together, served by
  `public.level(party_members)` as the PostgREST computed field `level`; so
  are `unspent_levels` and `level_choices` (what each spent level gave, from
  the grants' records): a query gets them by naming them
  (`select("*, level, unspent_levels, level_choices")`), never from `*`, and
  neither is ever written (`partyMemberLevelSelect.test.ts` holds every
  whole-row read to the list). Display reads `member.level`; what a character has gained (proficiency
  bonus, hit dice, spell slots and prepared counts, class features, cantrip
  scaling, feat prerequisites, encounter difficulty) follows levels spent, so a
  level not yet given to a class earns nothing.
- **Classless is a valid state.** A character with no class rows has no class,
  and its level is all unspent. Levelling up spends one unspent level (the
  level stays, a class gains one) and needs one: with none held the wizard
  says "No level to spend. Your DM hands out levels." (`LevelUpNoLevel`), and
  a character in no campaign has a "Take a level" button there instead (the
  Level Up links on the champions page and the DM's identity tab show only
  while `unspent_levels` is above 0). A character holding several levels (it
  joined a table above level 1) is sent from one pass to the next until none is
  left; there is no target level to ask for. Every class
  starts at level one, the first included, so a classless level 3 spends its
  levels one pass at a time, each with that level's choices (the maintainer,
  29 Nov 2026). `apply_level_up` takes the one level's entry as `level_record` in the member update and files it on the grant it spends (`level_choices` is the computed object of those records, keyed by the spent ordinal).
- **A class is made and changed in three places only**: the creation wizard
  (a pinned row for the class picked, at level 1; with none picked the
  character holds the one level the database gave it), level-up (add a class, or a subclass
  from the table's definitions, asked again at every level until one is
  chosen) and de-level, which takes a class level away and gives it back
  unspent, to put into a class again (the character's level stays). `PartyMemberForm` shows the classes read-only; the MCP tool's
  `class` on create resolves the name to a definition and inserts the row at
  the given level, and refuses a name that resolves to nothing; without a
  class the level is held unspent (the database grants it).
- **A definition that is deleted** leaves a pin pointing at nothing, flagged
  `missing`. Removing it (`remove_missing_character_content`) undoes levels
  from the top, down to and including the level that opened that class (or
  chose that subclass): levels are ordered, so later levels built on it come
  off too. Each comes off from its record (`private.undo_top_level`: HP,
  ability increases, picks, feats, skills, masteries, tools, languages,
  saving throws, spells, subclass) and becomes unspent, so the character
  keeps its level and spends them again. Wizard, Fighter, Wizard, Fighter,
  Wizard with the Fighter removed is Wizard 1 holding four levels. A level
  with no record (an old character) stops the walk: the class's remaining
  levels are refunded and its row goes, and what no record names stays for
  the DM. The origin feat and starting equipment belong to creation, so no
  undo touches them. With no class left, spell slots and class resources are
  cleared; otherwise the sheet rebuilds them.

The migration moved the old shapes rather than tolerating them. A typed class
became a row pinned to the official class of that name in the character's own
edition, else to a class of that name its table or its makers have, else to a
new, empty class of that name in the table's content. Subclasses the same way.
Nothing anyone typed was lost. Read-only against production on 2 Oct 2026: 28
characters, 4 typed classes (all official), 8 subclasses known only by name (5
matched, 3 got an empty definition), no disagreement between text and rows.

**The demo template is the trap.** `copy_demo_template` copies, live, only what
belongs to the template campaign. A template character pinned to one of its
author's general (unscoped) definitions makes the copy fail for every new user
("Subclass definition is unavailable"). The first version of the migration did
exactly that and a real `load_demo_campaign()` on the local stack failed; the
migration now brings a matched general definition into the template campaign
first, and `demo_campaign.test.sql` holds a template character with a pinned
class and subclass. `publish_demo_version()` dry-runs the copy, so a template
that drifts that way later is refused at publish time.

The older spell and level functions carried their own tolerance for an unpinned
row (`coalesce(class_definition_kind, 'system')`, `class_definition_id is null
or`, a name-based fallback in `validate_character_spell_source`). That went
when they were re-declared for the owner rule below.

`supabase/tests/one_class_model.test.sql` holds the constraints, the mirror and
the classless state.

#### The owner acts for a character (migration `20261003105149`)

A character has a creator (`user_id`) and an owner (`owner_user_id`). They
differ once a DM-made character is handed to a player. Eighteen functions (the
level, spell and Wild Shape RPCs) and eight policies were written before that mattered and
admitted "creator or owner", so the account that made a character kept its
rights after handing it over. A security audit of the one class model did it
for real: as the creator of a character someone else owned, and which the creator
could no longer even read, `apply_de_level` rewrote its hit points.

The rule, everywhere: **the owner, or the creator while nobody owns it**, plus
(where it was already so) the DM of the character's table and the member seated
on it.

```sql
owner_user_id = auth.uid() or (owner_user_id is null and user_id = auth.uid())
```

- The functions were re-declared from their production bodies (checked by hash)
  with that one clause replaced. Copy the clause from a sibling and it is now
  the right one; `character_owner_acts.test.sql` fails if "creator or owner" is
  written again in any function or policy.
- **Class rows are read by whoever may read the character.** The old read
  policy admitted creator and owner only. A DM is neither for a character its
  player made, so the DM read no class rows for most characters at the table.
  Nobody noticed, because every screen fell back to the typed class text; once
  that fallback was removed (the one class model), the DM would have seen no
  class at all. Class rows are written directly only by the owner (or the
  creator of an unowned character); the DM changes a class through the level
  RPCs.
- `crafting_recipe_grants_select` asked for the creator alone, so the owner of
  a DM-made character could not read the recipes granted to their own character. (The table
  itself was later dropped as unread, `20261008233451`: recipes reach a character
  through `crafting_recipes.audience` / `audience_members`.)

#### Look after my character (#1059, migration `20261014214947`)

"I can't make it tonight, can someone play my character?" The character's
owner, or a DM of the table, hands it to another member for a session
(`character_caretakers`). The caretaker plays it at the table and it stays the
owner's: nobody shares a login and nothing about who owns it changes. The
player-side counterpart of co-DM (collaboration.md).

**Minding is a seat.** Everything a player does as their character keys on the
seat, `campaign_members.party_member_id`: the play RPCs, loot claims, the
`party_members` update policy, every read of what a character has been shown
(`audience` + `audience_members`, the reveal tables, the projection RPCs), and the client's
`auth.linkedPartyMemberId`. So a caretaker gets no parallel set of checks:
while a hand-over is active their seat may point at the minded character,
beside the owner's seat, which never moves, and switching between their own
character and the minded one is the ordinary set-active write
(`useSetActiveCharacter`). They read what the character knows and nothing of
the owner's own, because journal entries and entity notes key on the user, not
the seat. The alternative, a `may_play_character` helper threaded through
every RPC, ~40 visibility policies and ~25 client call sites, was weighed and
dropped (maintainer, 14 Oct 2026).

That makes "seated on a character another player owns" mean exactly "minding
it" (production had no such seat when this shipped), and the seat guard now
refuses one, a DM's write included, without an active hand-over. Two things
hold it there:

- **A caretaker plays, never rebuilds.** Class rows, level up, retire and detach
  already admitted only the owner or the DM. The rest is held by two guards:
  `private.guard_caretaker_party_member_update` lets a caretaker change only an
  allow-list of play columns (hit points, conditions, death saves, coins, slots,
  resources, hit dice, concentration, Wild Shape, weapon masteries, infusions,
  disguise) and, in `class_choices`, only `<key>_active` toggles;
  `private.guard_caretaker_character_spells` lets them spend `uses_remaining`
  and nothing else. An allow-list, so a new column is the owner's until someone
  decides otherwise. Both key on `private.plays_for_another(pm)`: someone else
  owns it and the caller is not its DM. Preparing the day's spells is play, so
  `set_character_spell_prepared` now admits the seat like cast and rest do.
- **The seat goes home.** `private.settle_caretaker_seats(campaign)` moves every
  seat that sits on another player's character without an active hand-over back
  to its member's own character (the one they left for it, recorded in
  `return_member_id` when they took it up, else the one they played most
  recently), after a hand-over is ended or deleted, a session ends, or the
  character leaves the table. The client hears it as a `campaign_members` ring.

**Lapse is derived, not stored.** A hand-over is active while it is not revoked
and its session has not ended (`private.minds_character`; the client's mirror is
`src/lib/player/caretaking.ts`, over the open session from
`get_player_session_state`). One granted between sessions has no session yet and
is active until the next one ends: starting or continuing a session files it
under that session, as start files what was shared during prep. Continuing an
ended session (#1058) makes its hand-overs active again with no write of their
own. `session_id` is a session link like the learned moments, so
`merge_campaign_sessions` moves it.

**Who does what.** The owner or a DM hands a character over (one at a time: a
new hand-over ends the last); the owner, a DM or the caretaker ends it, once,
and the server stamps when and by whom (`revoked_at`, `revoked_by`; clients
hold `update (revoked_at)` only). Every member reads the table's hand-overs,
because rolls and chat say "Tomas, for Mira" and the party tracker shows who
is minding whom. Rings `character_caretakers`. `supabase/tests/character_caretakers.test.sql`
holds the model.

A security review before it shipped found three more places the seat reached
that are the player's rather than the table's, now held the same way: a
caretaker plays a companion (hit points, conditions, in the fight) but does
not rename or delete one they did not bring (`private.guard_caretaker_companions`),
does not refill a level-up spell swap (`open_spell_change_windows` refuses
`level_up` for them; a long rest still opens its windows), and does not spend
the character's downtime (`spend_downtime_draw`).

**Client.** `src/lib/player/caretaking.ts` (the active rule) and
`useCharacterCaretakers` (`src/composables/party/`) are the one read of the
table's hand-overs. The switcher (`CharacterSwitcher`, in `PlayerLayout`'s
header, shown only to someone minding a character) is round portraits, the one
being played ringed and in colour; a tap or `mod+shift+u` switches through
`usePlayableCharacters`, which is the seat write above. On the sheet
(`PlayerCharacterView`) `isSeated` is the old "seat points here" and `isOwner`
is now "seated and not minding": a caretaker keeps every play control, loses
lore, level up, edit, export and the owner's menu, and sees "You're looking
after Mira for Pia" with **Hand back** (`CaretakingNotice`); level up and edit
show `MindedCharacterGate` instead. The owner's menu offers "Ask someone to look
after Mira" (`HandOverDialog`, shared with the DM's **Hand over…** in
`MembersTab`) and, while one is active, **Take back**. One speaker rule
(`src/lib/player/speaker.ts`, `useSpeaker`) names a line sent for a minded
character "Tomas, for Mira" and tags it `metadata.for_party_member_id`, which
the owner's Hearth reads (player-hearth.md). The party tracker shows "with
Tomas". A seat the server moves home reaches the caretaker through
`usePlayerRemovalGuard`, which re-reads the member's own row on every
`campaign_members` ring. Manual: `src/manual/player-portal-look-after.md`.

#### What a table approves (#943 wave 4, migration `20261003105147`)

Content works the way the edition does: a player builds what they like, and the
table decides what sits down.

**A player's own books.** `user_enabled_sources` holds the books a player reads
from when a character has no table (own-row RLS; the two SRDs are always on and
are not stored). `useLibrarySourceSlugs()` follows the character in scope
(`useContentScope().standalone`): a character with no table reads its player's
books, a seated one its table's. The player chooses on the pool page
(`PlayerBooksPanel`) and from the wizard's edition step; `SourcesPickerPanel`
takes `scope="player"`. Backgrounds are library content like species and spells:
a campaign-less player reads the SRDs plus their books from `library_backgrounds`,
and nothing is copied into their own rows.

**The predicate.** `private.assess_content()` is the one function that says what
a table takes: library content from a book the DM enabled and has not blocked,
the official classes the DM has not blocked, and content a DM of that table
owns. Everything a seated character points at is checked: species, background,
class, subclass, spells and feats (feats are ids inside `class_choices.feats`,
the 2024 origin feat among them, and `level_choices[n].asi.feat_id`). Not checked: a disguise species and items.

**Who owns a row decides everything; what a row says about itself decides
nothing.** Provenance keys (`source_document_key`, `source_record_key`) are
client-writable, so "this is the SRD Acolyte" is a claim. The first version of
this migration trusted it and a security audit turned that into four working
attacks before it shipped: a forged book entry copied into the DM's content with
no approval, that copy replacing the genuine entry for the next player, a
stranger's private row read through a flag, and a stranger's spell copied
through a species that "granted" it. So:

| Reason | What it is | How the flag clears |
|---|---|---|
| `source` | A library entry from a book the table has not enabled | DM allows it for this character, or enables the book; or the player changes it |
| `blocked` | The table blocked this species or class | DM allows it for this character, or lifts the block; or the player changes it |
| `homebrew` | The player's own row, whatever book it names | DM approves, which copies it into the table; or the player changes it |
| `foreign` | Somebody else's row (another table's DM made it) | Only by changing it. Never named in the flag, never shown, never copied |
| `missing` | A uuid that points at nothing | Only by removing it (`remove_missing_character_content`), by its owner or the DM |

"The character's owner" in that table is `owner_user_id` and nothing else. A
character nobody owns has no homebrew: every row it points at that is not the
table's is `foreign`. Falling back to the row's creator was the second audit's
finding (a DM naming a stranger as creator, then reading and copying their
content through a flag). A player bringing a character they made that nobody
owns becomes its owner in `attach_party_member_to_campaign`, so their own
content is still theirs to have approved.

Ids are read the way Postgres reads them (`private.try_uuid`, null for anything
that is not one), so an id written without hyphens or in capitals is the row it
names, and blocked class names compare without case (blocking and unblocking
both).

The one thing that needs no asking: when the table already has **its own** copy
of the same book entry (a row a DM of the table made, never one adopted from a
player), the character is pointed at that. The result is the DM's row, so
nothing is trusted.

**The bench.** A character with a pending flag still joins. It is at the table
(`campaign_id` set) so the DM can see it and the player can change a choice
from the table's lists, but it cannot be made anyone's active character:
`guard_campaign_member_self_update` raises SQLSTATE `CR001`, for the DM too,
whose way to seat it is to approve what is waiting. Attach, join and admission
fill the seat only when nothing is pending; when the last flag clears, the
character takes the seat it was kept from. The wizard writes the class row and
spells before it attaches, so the review sees the whole character.

One review raises at most 100 new flags (`c_max_flags`), so a character built to
flood the DM's queue cannot. The cap counts only what is newly raised: a flag
the DM already approved is kept without counting, because counting those let a
character padded with a hundred approvable choices sit down with the next one
never shown to anyone. While anything is unapproved, something is pending.

Pointing a character at the table's own copy is best effort. If another rule
refuses the change (a spell limit, a class-source trigger), or the change moves
nothing, the flag stays and the statement the review ran in carries on. It runs inside the DM enabling a
book, among other things, and one character must not be able to fail that.

**Approval copies.** `approve_character_content(review_id, scope)` is the DM's
only way to clear a flag. For the player's own content it calls
`private.adopt_content()`: a deep copy into the campaign owner's content (a
class takes its features, a subclass its features and granted spells, a species
its granted spells), with the character re-pointed at the copy and the original
untouched. It copies only rows the character's owner owns, at every depth; a
nested reference to anyone else's row is dropped from the copy. The copy does
not keep anything the player's row said about where it came from (book keys,
source and licence fields): they are a claim only a row the DM made can stand
behind, and an account holds one row per pair of keys. What was said is kept
for the record under `provenance.adopted_claims`.
`get_character_content_item(review_id)` is how the DM reads a player's content
before approving, since RLS would refuse; it returns nothing for `foreign` and
`missing`. A class is its features and a subclass its features and spells, so
those come with the row (`nested_features`, `nested_spells`) and
`CharacterContentItemDialog` lists them by level; a species shows its ability
bonuses and variants ahead of its prose, and its trait rows (its
own and its subraces') under Traits as `nested_features`, read by `content_nested_refs`
beside a class's features (so natural armour is the `ac_base` effect on one of them). Turning
the stored row into labelled rows is `characterContentRows.ts`, pure and tested
on its own, so the dialog only renders.

A player's row stays theirs to edit while it waits, so an approval made after
looking carries what the DM saw: the dialog passes the item's `seen_at` (the
newest change to the row or to any feature or spell an approval would copy with
it) as `p_seen_updated_at`, and anything edited since is refused with SQLSTATE
`CR002` ("changed after you opened it"), after which the queue reloads the
item. The approval locks those rows before it compares, so nothing changes
between the comparison and the copy.
Approving from the queue without opening it passes null, which is the DM's call
to make. Inside the dialog, Approve stays off until the item is on screen: an
approval from there says the DM looked, and with nothing loaded there is
nothing that was looked at.

**Stay, flagged.** A DM turning a book off or blocking a species later, or a
seated player picking something unapproved, flags the character and moves
nobody. A hand-over reviews the character again too, because whose content is "its
own" turns on its owner. An approval the DM gave for one character survives the table changing
its mind and back; an approval whose reason has changed waits again. Characters
seated when this shipped were recorded as approved (a dry run against
production on 2 Oct 2026 found none with anything to record).

**Where it shows.** The player: `CharacterApprovalNotice` on the champions list
and the sheet, with what is waiting, why, and where to change it. A class
cannot be changed once a character is made, and the notice says so rather than
offering a link that does nothing. The DM: `CharacterApprovalQueue` on the Party
page and the Members tab, grouped by character, with what each approval does
written under its button and a view of homebrew before approving. Both read
`useCharacterContentReviews.ts`, which also holds the sentences, so the two
sides cannot describe one flag differently. `character_content_reviews` is a
subscribed live-sync table.

**What a newcomer does not know (#1292 6e).** A share kept from one character is
not handed to their replacement. Instead `NewcomerGapsNotice` (DM only, on the
Party page under the approval queue, renders nothing when empty) says per
character "Brakka doesn't know 3 things the rest of the party does". It opens
to the rows (each tagged by kind and linked to its page where it has one, see
`lib/party/newcomerGaps.ts`), each with Share and Keep, and Share all / Keep
all. The list is `get_newcomer_gaps`, computed on demand, and Share calls
`share_with_newcomer`, which makes the row the party's (so later joiners see it
too). Nothing is stored for the prompt itself (decision 1 of #1292): **Keep is
remembered on this device only**, in `usePartyUiStore().newcomerKept` (a
`useStorage` set of `kind:id` per campaign and character), and a gap that was
not kept brings the character back, which is why Keep is not a database flag.
The 17 tables the function reads ring `NEWCOMER_GAPS_KEY` through
`NEWCOMER_GAP_SIGNALS` in the live-sync registry.

One thing is known and left: a DM may write a seated character's choices, so a
DM who knows the id of one of that player's private rows can point the
character at it and read it through the flag. Nothing in the app discloses such
an id (a player's content is theirs alone until they bring it to a table), and
the migration records why the fix was weighed and not taken.

`supabase/tests/character_content_approval.test.sql` holds the predicate, the
bench, the approvals and each of the audits' attacks as a refusal. Three audits
ran against this migration on 2 Oct 2026; the third found the first two rounds
closed and nothing above low severity. The pull request's review (CodeRabbit,
PR #948) then found seven more, among them the bare-name rule above and the
importers' relabelling.

### Champions List (`/play/champions` — `PlayerChampionsView.vue`)

A player may have multiple characters in a campaign (e.g. a backup character). The Champions view lists all their owned characters with:

- Portrait, name, species + class + level summary
- **"Set Active"** button — updates `campaign_members.party_member_id`, changing which character is linked and visible to the DM
- **"Edit"** link — navigates to `play-character-edit`
- **"Level Up"** link (active character only, while it holds a level to spend: `unspent_levels` above 0)
- Active indicator bar (primary-colour bottom border)

### Character Create / Edit (`/play/character/create` — `PlayerCharacterCreateView.vue`)

This view switches between two modes based on whether a `memberId` query param is present (or the player already has a linked character):

- **Create mode:** `CharacterCreateWizard` — a multi-step wizard that walks the player through name, species, background, class selection, ability score allocation, and equipment. Leaving with progress (bottom nav, back gesture, Cancel) asks first instead of throwing the wizard away. Creating stays one explicit first save followed by the usual navigation.
- **Edit mode:** `CharacterEditTabs` — a tabbed form for updating an existing character (same data as the DM's `PartyMemberForm` but in the player's own portal). It **autosaves** (`useAutosave` + `AutosaveStatus`) and Done flushes and leaves; there is no Save/Cancel. It writes only the columns the player changed against the server copy (`changedColumns` from `useRecordDraft`), and fresh server values reach the fields the player has not touched (`mergeDraft`), because the DM and the encounter change HP, conditions and slots while the sheet is open and a whole-form save would write them back. A free species spell pick is an inline link rather than a forced navigation. Armor Class is not an editable field here, it shows the live breakdown.

**Level-1 subclasses.** A subclass chosen at level 1 is asked by the level-up wizard that gives the character its first class (a 2014 Cleric, Sorcerer or Warlock chooses at level 1), with its options; otherwise the wizard says when the choice comes. `system_classes` holds the subclass level, and in the 2024 book every class chooses at level 3. A level-1 subclass brings its granted spells the same way every level does: the server grants them when the class row lands (`private.sync_subclass_spells`, see "Subclass spells"), so a 2014 Life Domain cleric gets Bless and Cure Wounds.

**Starting equipment is granted when the character joins.** Inventory rows need a campaign (`party_inventory.campaign_id` is NOT NULL) and a character resting in the pool has none, so the loadout the wizard chose is kept on the character as `class_choices.starting_grants` (class bundle choice and background gear) and the Done step says it is added on joining a table. Attaching or joining with the character replays it once (`useCharacterEquipmentSeeding`): the marker is claimed (removed) with a filter before anything is written, so a second caller finds nothing, and it is restored if the write fails. Class gear, background gear and pack contents use shared library references for the character's edition. The grant reads the stored IDs directly, regardless of enabled books. A broken reference fails the grant and restores the marker for retry.

**The background's gear is chosen on the Background step**, because that step's save records it; the Equipment step only shows what was chosen. Both background tables keep the loadouts in `equipment_grants` as A and optional B, each with `items` (library ID and quantity) and `coins`. The original `equipment` is display text, including keepsakes and choices the catalogue cannot supply. The editor uses the same item picker as packs. The save credits the selected coins in the campaign's currency once, even for a coins-only loadout. Class bundles select explicit IDs for the character's edition. The manual Grant action sends items only. Parsing prose at grant time used to lose equipment when names differed or rich text contained markup (DUNGEON-GRIMOIRE-1G).

**Owners insert their own spells.** Writing those spell rows needed `character_spells_insert_owner` (`20261005083915`): a player could previously add spell rows only to the character active at their seat, so a pool character or a second character at a table could not be given its own. The owner of a character may insert for it, and the source, limit and review triggers still check every row; `character_spells_owner_insert.test.sql` refuses a stranger and admits the owner.

Both are provided the shared `useCharacterCreationForm` composable via `provide(CHARACTER_FORM_KEY, form)`.

**2024 background step (#558)** — for a background with `asi_ability_trio` set, `CharacterCreateBackgroundStep.vue` renders `BackgroundAsiPicker.vue`: the player picks either +2/+1 split across two of the trio's abilities or +1/+1/+1 across all three. The choice is stored in `class_choices.background_asi` (via the `backgroundAsiChoice` computed in `useCharacterCreationForm`) and applied to the character's ability scores the same way species ASI is — once, at the point the choice is made. If the background also grants an `origin_feat` (a reference to a `kind = 'feat'` row by id, `resolveOriginFeat`, which finds the row among the readable feats and reads no name), the origin feat is a real row: the wizard stores its id in `class_choices.origin_feat_id` (and in `class_choices.feats`, like any other feat) and, for a feat with a variant such as Magic Initiate (Wizard), the variant in `class_choices.origin_feat_variant`. `class_choices.background_feat` (the old raw name) is retired; migration `20261005181020` converted the existing ones. `src/rules/backgroundAsi.ts` (`ORIGIN_FEAT_KEYS`) owns reading and swapping those keys when the background changes. The feat's own choices (2024 Skilled) are asked at creation.

**Conversion reviews** — converting a character to the other edition (`convert_party_member_ruleset`, or the converted copy a bounce offers) can invalidate or newly require a choice: a background ASI/Origin-feat pick, a class or subclass with no counterpart, or a spell with no safe counterpart. Each case is a row in `ruleset_reviews` (`flag_type`: `'class' | 'subclass' | 'spell' | 'background'`, plus `character_class_id`/`character_spell_id` when applicable), written by the conversion and keyed on the character alone: the table has no `campaign_id` since #943, so a campaign-less copy can carry reviews. Clients read it via `useRulesetReviews(memberId)`. `PlayerFeaturesTab` (background) and `PlayerSpellsView` (class/subclass and spell) show the shared `RulesetReviewBanner` when a matching row exists. Acknowledging calls `acknowledge_ruleset_reviews(p_party_member_id, p_flag_types)` via `useAcknowledgeRulesetReviews()`, which deletes the matching rows. A conversion suspends the spell count limit for its own statement: it keeps every choice the player made, and the other edition's limit may be lower, so the limit applies again at the next spell change rather than refusing the conversion.

### Character Sheet (`/play` — `PlayerCharacterView.vue`)

The primary player-facing character sheet. Also used by the DM via `PartyMemberView` (with `hide-player-actions` prop) and when playing a character at the AI table.

**Header section** (`PlayerCharacterHeader`):

- Portrait as a plate inset in the paper, name, class/level, species, inspiration star
- Armor Class (in a shield, calculated, with a breakdown popover), Initiative, Speed (the walk the rules work out: Fast Movement, Unarmored Movement, heavy armor's penalty and conditions in it, a Wild Shape form's own speeds while shaped; the title names what moved it, and a species' fly, swim, climb or burrow speed has a line of its own under the boxes), Proficiency, Hit Dice, boxed as on the 2024 sheet, with a Senses line beneath when the character has any (the `sense` effects of the species' trait rows and the senses field, the better of each)
- Current HP / Max HP with temp HP, a colour-coded meter (green → amber → red → grey at 0, and Stable / Dead states from `dyingStatus`) and the damage/heal/temp controls
- Rest, conditions (slotted in from `PlayerConditions`) and the add-condition picker
- The in-game date under the class line
- The parent card closes with `AbilityScoreTable layout="sheet"`; there is no separate HP bar on any width

**The sheet is built for a thumb at the table (#973).** The HP amount and Damage / Heal / Temp are the DM tracker's size on a phone, and so are skill and save rows, the condition button and the combat actions; the condition remove button, exhaustion pips and death-save pips get a 44px touch area without changing how they look. Once the header scrolls out of view a **sticky HP strip** (`PlayerHpStrip`) keeps HP and the damage and heal controls at the top of the sheet; the controls are one component (`PlayerHpControls`) used in both places, so they cannot drift.

**Roll with: Normal / Advantage / Disadvantage** (`PlayerRollModeControl`, on the Skills and Combat tabs, and in the `RollWithChip` of the player header and the phone map's nav, so every player page reaches it; on a phone the chip reads just "Roll" while the mode is Normal, to leave the bar room for the page's name; its panel, `AnchoredPanel` with `RollWithBody`, loads on first open) sets the mode of the next roll only. It is taken by any d20 the character makes (`ownRoll`, set by the character's roll builder `rolls.args` and the craft's own args: a death save and a craft too, silent or not; `rollPromptArgs` does not set it, so a roll in the DM's runner, which brings the DM's own mode, leaves the device's pick alone) and by the AI table's cards, whose mode control is the same pick; a bestiary roll, an item's charge die and the dice tray leave it alone. The pick lives in one module-level value (`useNextRollMode`); `usePromptedRoll` decides it together with every other source of the roll through the system rules' `combine` (5e: `decideMode`) and puts it back to Normal, so it never lingers. Disadvantage a condition imposes is said as a sentence ("Poisoned: disadvantage on attack rolls and ability checks", `src/rules/rollModeNotes.ts`) rather than as "Dis" badges players missed, a DM's ruling as another ("Your DM gave you advantage on your next roll (High ground on the cart).", `rulingNote`), and when any advantage meets any disadvantage, picked, ruled or imposed, "They cancel out: those rolls will be normal." (`modesCancelOut`). Long-press stays, with a one-time tip. The sheet's tab row sticks as a band the width of the page in the page's colour, so the Roll with row scrolls wholly under it rather than half beside it (#1437 y9).

**Hide by edition** (`src/rules/hide.ts`): 2024 makes Hide a DC 15 Dexterity (Stealth) check and marks you Hidden only on a success; 2014 marks you Hidden and shows the Stealth total for the DM to compare against Perception, because that contest is the DM's to judge.

**Lore on a phone:** each field's toolbar shows only while you type in it, as one sideways-scrolling row (`RichTextEditor toolbar="focus"`; the default toolbar is unchanged for every other caller), and the identity fields are drawn to look editable.

**Ability Scores** (`AbilityScoreTable`):

- Two layouts. `statblock` (default): two groups of three rows, score / mod / save, as in the 2024 Monster Manual, for creature panels. `sheet`: the 2024 character sheet's six ability boxes, for a character's own sheet
- Saving throw bonuses (modifier + proficiency if applicable), with the same proficiency pip as the skill rows
- Each ability is exactly two roll targets, the check (name, score and modifier together) and the save, and both answer a hover the same way: the ability's own colour tint deepens and the rolled number turns gold. Clicking prompts a d20 roll (with advantage/disadvantage applied automatically if a condition requires it); result displayed in `RollToast`

**Conditions** (`PlayerConditions`):

- Active conditions shown as chips with context-aware effect descriptions
- Players can view conditions but typically cannot add/remove them (DM-controlled)

**Custom Trackers** (`PlayerTracksSection`):

- Campaign-specific rule-based trackers (from `useRules`) rendered as progress pips or counters
- A DM playing a character at the AI table sees all rules; players see only `player_visible` rules

**Shapeshifter appearance controls** (`PlayerAppearanceSection`):

- Shown only if the character holds a feature that unlocks a disguise (`holdsUnlock(..., "disguise", ...)` over its granted features: a species trait, a class feature or a feat)
- Lets the player pick a disguise species (see Shapeshifter section)

**Tabs:**

| Tab        | Component           | Contents                                                                                                                                                                                                                                                                          |
| ---------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Skills     | `PlayerSkillsTab`   | Full skill list with proficiency/expertise indicators, passive scores, clickable roll buttons                                                                                                                                                                                     |
| Features   | `PlayerFeaturesTab` | Class and subclass features from `CharacterFeaturesPanel` (one card per feature, see below), the feats section, and species traits; `PlayerProficienciesCard` and `PlayerChoicesCard` are extracted sub-cards. |
| Combat     | `PlayerCombatTab`   | Attack lines from the shared rows (`usePcAttackRows`, the same list the DM's runner and the fight server use) with damage riders, the Actions card, spell slots; attack rolls with advantage/disadvantage from conditions                                                                                                                                                                             |
| Wild Shape | inline              | Classes that grant a Wild Shape feature (`unlocks: wild_shape`); usage pips (2/day at level 2+), CR limit display, Circle of Moon label; beast picker showing discovered + DM-pinned beasts filtered by CR/level/type restrictions                                                                                                     |

Wild Shape tab is only shown for characters with a class that grants a feature carrying the `unlocks: wild_shape` effect (#911 wave 2b; before `20261130154036` a `wild_shape` capability on the class definition, set in the class editor and copied onto `character_classes` by trigger), so a homebrew shapeshifter qualifies and a class merely named like a druid does not, or when a wildshape is already active.

**Features tab (#976).** `CharacterFeaturesPanel` (`src/components/features/`) lists each feature **once**, grouped under the class or subclass that granted it (`CharacterFeatureGroup`, headed "Rogue 5" with the subclass beneath). A card (`CharacterFeatureCard`) shows the level the feature was gained (and a list of levels when the table grants it again, as an Ability Score Improvement is), its current scaling value in the title ("Sneak Attack · 3d6"), the full text, an activation badge (Action, Bonus Action, Reaction, Special) and its uses inline (`FeatureUsesControl`: pips for a count, an amount box for a pool such as Lay on Hands, and the toggle for Rage). Feats get their own section (`CharacterFeatsCard`) and say where they came from ("Level 4", "Origin", with the variant for an origin feat). `useCharacterFeatures` fetches and derives; `useFeatureUses` is the single place that spends and restores uses and switches toggles. Wild Shape, the 2024 Sorcerer cards, Artificer infusions, the maneuver list and the Ki/Focus list stay as their own cards; their dice and points are the feature's uses. `PlayerBarbarianRage`, `PlayerDivineSmiteCard` and the `lay_on_hands` special case are gone: the generic pieces replace them.

**Combat tab Actions and damage riders (#976).** `FeatureActionsCard` lists what the character can do, grouped Action / Bonus Action / Reaction (plus Special), built from the same granted features, including sub-actions such as Cunning Action's Dash, Disengage and Hide. A **Use** button spends the feature's cost from its pool and says "No Ki left" when the pool is empty; a toggle (Rage) switches on, paying its cost, and off. The same card is shown in the encounter runner's PC panel (`RunnerPcPanel`), which replaces the old hard-coded Sneak Attack. A weapon's damage roll opens `DamageRiderPicker`, which offers the riders that apply to that attack as checkboxes ("+ Sneak Attack 3d6", "+ Rage 2"); ticking one adds its dice (a flat scaling value such as Rage damage is added as a modifier) and spends its cost (a use, or a spell slot for 2014 Divine Smite, whose dice grow with the slot). A rider starts ticked only when nothing in it waits on the table: it rides a switched-on toggle (Rage), or it is `auto` with no cost, no once-per-turn limit and no condition (Dueling's +2, Potent Spellcasting); every other one is the player's call, since the player knows the target and the app does not. A critical hit doubles every die, riders' dice included, and a feature's damage is marked as damage (`src/rules/features/damageRoll.ts`). Both the player's attack rows (`PlayerAttackList`) and `RunnerPcAttacks` use the picker. The choice itself (what is offered, ticked, unavailable, and what it costs, paid after the roll) is `useRiderChoice` (`src/composables/features/`), shown by `RiderChecklist`.

**Spell riders (#1409).** A rider whose `applies_to` is `spell` or `cantrip` is offered on spell damage through the spell's shape, `spellShape(spell.level)`: the spell's own level, never the slot it was cast with. Where a spell's damage is rolled and the caster holds a rider for it, `SpellDamagePicker` opens instead of the roll: the Spells and Innate tabs (`PlayerMySpells`, `PlayerInnateSpells`), the runner's PC spells (`RunnerPcSpells`) and a cast from an item (`useCastFromItem`'s `pendingDamage`, shown by `ItemDetailPanel`); a structured-effect spell's `SpellEffectResolver` shows the checklist above Resolve. With no rider offered every path rolls at once, as before. The ticked riders join the spell's first damage roll, the "one damage roll" most of these features name; every path rolls its lines through `useSpellDamageRoll`. Once per turn stays the player's call in the browser, which keeps no turn; the fight's server path enforces it (see combat-encounters.md, spell riders).

**Rolls, own uses and the Open5e archetypes (13 Oct 2026).** A feature or sub-action can carry an `effect` (`FeatureEffect`): an attack, a save it forces, healing, temporary hit points (`temp_hp`) or plain damage, with dice by class level and flat `add`s (an ability modifier, the proficiency bonus, the class level) floored by `min` ("Charisma modifier, minimum of +1"). Numbers come from the character at roll time (`src/rules/features/effect.ts`; a "spell" DC or attack is the granting class's), and `FeatureActionsCard` shows them ("DC 15 Dex save, half on success · 2d8") with an Attack / Damage / Heal / Temp HP button: an attack roll spends the cost and its damage is free; a save, damage or healing roll spends on the first roll of a use and then offers a free "Roll again" (a second target, a mistake) until "New use"; a toggle pays when it is switched on, never on a roll, and its rolls wait until it is on. A rider may be flat (`dice.kind: "flat"`, a modifier never doubled on a crit), may require another feature's toggle (a Path of Hellfire rider names the barbarian's `rage`), and `wild_shape` is the reserved cost key for "expend a use of Wild Shape", spent from `party_members.wildshapes_used`. A feature with uses of its own (not a pool) and no sub-actions spends one each time it is used unless it names another cost, which Action Surge, Second Wind and Divine Sense had silently lacked (`actionsByActivation`); a sub-action costs only what it names, because many are follow-ups (a damage tick, ending the effect, commanding a summon) rather than new uses. The library's 98 Open5e archetypes (Tome of Heroes, Tal'Dorei, Open5e Originals, Black Flag) had imported with empty mechanics; `src/rules/features/catalogue/open5e2014/` now encodes them (365 of 529 features; the rest are passive), the import reads it beside the SRD catalogue, and migration `20261013065039` (generated by `scripts/archetype-mechanics-sql.ts`) wrote it into existing rows. `20261013000729` restored the features Open5e's v2 data had lost (all of Path of Hellfire; Covered in Ash, Fiery Smite, Elemental Strike, Sleight of Mage Hand) and the SRD 5.1 archetype introductions; `20261013000555` repointed subclass spell grants at the `srd-2014` spell ids, since most had named retired `wotc-srd` ids and granted nothing.

**Rage and rests.** Rage is a toggle, so it lives in `class_choices.rage_active` like every other toggle (the `party_members.rage_active` column is gone), and the rest function ends any `<toggle>_active` key on **every** rest, short or long. The header's rest buttons used to leave Rage on because only a dead inline button cleared it.

**Weapon mastery (#557, 2024 campaigns only)** — an equipped weapon row (`WeaponAttackCard`, full density only) shows its mastery property (from `items.mastery`, definitions in `src/data/weaponMastery.ts` — see `items-spells-crafting.md`) when the item has one, and the player toggles whether that mastery is currently active for their character; active masteries are tracked in `party_members.weapon_masteries`.

**Custom attacks (#568)** — `PlayerAttackList` (`components/player/attacks/`, the Combat tab's rows and, compact, the Hearth's) also renders a **Custom Attacks** card (between equipped weapons and the always-available melee attacks) for anything not derived from equipment: companion attacks, save-based features, improvised setups. Each entry is a `CustomAttack` (`id`, `name`, `attack_bonus: number | null`, `damage` dice expression, `damage_type`) stored in `party_members.custom_attacks` JSONB; `attack_bonus: null` marks an auto-hit/save-based attack, rendering only the Damage button. Players add/edit/delete entries inline (`src/rules/customAttack.ts`, vitest-covered) with the same local-optimistic persistence pattern as weapon masteries. The DM sees the identical list in the encounter runner — see combat-encounters.md.

**Artificer infusions (#1296 wave 3)** — `PlayerArtificerInfusions` (rendered by `PlayerFeaturesTab` for whoever holds the `infusion_slots` pool, at that class's level) drives learn/apply/remove from `useArtificerState`. Each infusion is one `class_features` row (kind `feature`, ruleset 2014, official rows `user_id is null`, source `grimoire-system`, in the Grimoire Classes book) whose `mechanics.option_of = { set: "artificer_infusion", min_level }` makes it an option of that set; the row's own `description` (TipTap JSON) is the effect text, shown read-only in the infusion row. A DM's own row (their `user_id`) with `option_of` is a homebrew infusion and is offered too; the mechanics editor's "Make it an Artificer infusion" sets it on a class feature (never a feat). The text and level gates are built in `scripts/grimoire-classes/infusions.ts` (migration `20261203145401`, which also moved stored names to ids and dropped `class_option_texts`). Infusions are not gated by an enabled book, as the Artificer is not: an Artificer with nothing to infuse is a broken class. The rows are read by `useOptionSetRows("artificer_infusion")` (`composables/rules/useFeatures.ts`) and reach the level-up picker as `OptionContext.infusions`. Picks are stored as row ids: `class_choices.infusions_known` is `string[]` of ids and `active_infusions` is `{ feature_id, inv_item_id }[]`. History: until #1296 wave 3 the names lived in `src/data/artificerInfusions.ts`, the text in a per-campaign `class_option_texts` table that members transcribed by hand, and picks were stored by name; the table and the file are gone.

**Wild Shape mechanics:**

- Beast forms come from the monster bestiary filtered to: discovered by the player OR pinned by DM, type = "beast", CR ≤ level-appropriate cap, and fly/swim speed gated to level 8+
- Clicking a beast opens a lightbox with full stat block (special abilities, actions, bonus actions, reactions)
- Confirming replaces the member's `wildshape_state` JSONB with beast name, HP, AC, and monster ID
- Beast HP/AC appear on the sheet header while transformed; scores, saves and skills are worked out as under "Wild Shape numbers"
- "Revert" clears `wildshape_state`

### Level Up (`/play/levelup` — `PlayerLevelUpView.vue`)

Wraps `LevelUpWizard` for the player's linked member (or `?memberId=`); a character holding several levels is sent back here after each one until none is left. Also includes `DeLevelPanel` for correcting level mistakes if character classes are present. De-level reverses the top level exactly from the record that level kept in `level_choices[n]`, and the database does it: `apply_de_level(member, expected spent level)` locks the character and runs `private.undo_top_level` (HP, ability increases, picks, feats, swaps, skills, masteries, tools, languages, saving throws, learned spells, proficiency bonus, hit dice, the class row and its subclass), the same undo a class removal runs, without the refund. It finds the class by its definition id, not by name. It refuses a character's last class level and a top level with no record (the DM edits that character by hand). The level comes back unspent (`apply_de_level` gives its grant back), to spend again. The panel lists what it will undo before confirming, from the same record, but writes none of it: the browser sends only the level it was shown (so a character that moved on since is refused). Nothing is cached: the spell slots follow from the class rows left (#1323, see items-spells-crafting.md "Multiclass support") and the feature pool maxima from the features still held, so a spent count above a lowered maximum just reads none left. `useDeLevel` keeps only the entry, its class row and the names of the feats it took.

The `LevelUpWizard` (at `src/levelup/LevelUpWizard.vue`) asks for every choice the book grants at the new level, then commits the result to the `character_classes` table. A choice belongs to the feature that grants it (`mechanics.choices`), so the wizard asks what the character's granted features say is due (`choicesDue` in `src/rules/features/levelUpChoices.ts`): the Ability Score Improvement (2014: +2/+1/+1 or, behind the `feats_2014` rule, a feat; 2024: a General feat, with an Epic Boon at 19), Expertise, Fighting Style, invocations, maneuvers, metamagic, Weapon Mastery, Favored Enemy and the rest, picked in `ChoicePicker` and gathered by `LevelUpChoices`. The class and subclass feature lists are merged, so a class's own features still show at a level where the subclass grants one. Features unlocked at the new level are displayed with expandable descriptions. There are no per-class `steps` any more. See [Class features, subclass features and feats (#976)](#class-features-subclass-features-and-feats-976) for how choices, swaps and de-level fit together.

Spell and cantrip choices come from `useLevelUpSpellCandidates`, which reads the merged Spellbook library — see [player-portal.md](player-portal.md) § "Where the spell pickers get their spells" for why it must not query the `spells` table, and for the three guards that keep an empty picker from producing a level-up that can never be confirmed (#736).

How many spells and cantrips the wizard asks for comes from `level_up_spell_requirements`, the function `apply_level_up` enforces the level with (#1287). `useLevelUpSpellRequirements` (`src/levelup/`) reads it with the arguments the server derives from the payload's class op (`spellRequirementArgsFor`) and never caches it; Confirm stays disabled until the server has answered, and a failed read shows its error. The class definition's `spells_known` / `cantrips_known` tables and the 2024 policy tables supply display totals only, so a data fix to them can no longer leave an open tab disagreeing with the server. If `apply_level_up` still refuses on the pick count, the wizard re-reads the requirement and says the spell picks changed (`levelUpErrorMessage`). For a 2014 Cleric the table gives three cantrips through level 3, four from level 4 and five from level 10 (migrations `20261127195331` and `20261127202009`).

---

## Class features, subclass features and feats (#976)

Epic #976 gave class features, subclass features and feats one design. Before it, official Open5e content was a private per-account copy, a feature could say nothing about what it did, and the sheet, the roller and level-up each hard-coded Rage, Sneak Attack, Divine Smite and the rest by name. Now a feature is a row that says what it does, and every surface reads that one description.

### Official and homebrew rows

`class_features`, `custom_subclasses` and `custom_classes` hold two kinds of row:

- **Official** rows have `user_id` null. Every account reads them, and only the admin writes them (the import is the only writer). They carry their book in `source_document_key` / `source_record_key`.
- **Homebrew** rows belong to an account and, optionally, a campaign, as before.

Approval follows the book, like library content: an official row is approved when the table has its book enabled and benched with reason `source` when it has not (`private.assess_content`, migration `20261005181018`). Grimoire's own chassis rows (`grimoire-system`) belong to no book a table can switch off, so they are always approved. There is no per-account "Sync from Open5e" for classes, subclasses, features or feats any more.

`class_features.kind` says what a row is: `feature` (granted by a class or subclass at a level) or `feat` (chosen, at level-up or from a background). They share one table because a feat is a feature obtained a different way, with the same text, provenance, scoping, approval and mechanics. Feat-only columns, which a `feature` must leave empty (a check constraint holds this): `feat_category` (`origin`, `general`, `fighting_style`, `epic_boon`; 2014 feats have none), `prerequisites` (structured jsonb, enforced; `prerequisite` stays as the book's wording), `repeatable` and `ability_increase` (the half-feat's +1, or the 2024 Ability Score Improvement feat's +2).

### `mechanics`

`class_features.mechanics` is one jsonb object, shaped by `src/rules/features/mechanics.types.ts` and validated by `parseMechanics` in `mechanics.ts` (the jsonb is untrusted, so every reader goes through it). Text never lives here: the rules wording is the row's `description`. Absent means "does not do that". The parts:

- `activation`: `action`, `bonus_action`, `reaction` or `special`. Absent is a passive feature. It replaces the old `feature_type` (the column and `FEATURE_TYPES` are gone; `legendary` was a monster concept).
- `uses`: a count or a **pool**. `key` (the name the spent count is stored under), `label`, `amount` (fixed, proficiency bonus, ability modifier plus a bonus with a minimum, class level times n, by-level, or unlimited from a level), `recharge` (`short`, `long`, `turn`, `dawn`; it can change from a level, as a 2014 Bard's Bardic Inspiration does at 5), `short_rest_regain` (uses a short rest gives back to a long-rest pool, as 2024 Rage does) and `pool` (spent in chosen amounts, such as Lay on Hands, Ki or Sorcery Points).
- `spends`: what using the feature itself costs from a pool (Cutting Words spends Bardic Inspiration). A key the character has no pool for makes the thing unusable, never free.
- `scaling`: a labelled value by level (Sneak Attack "3d6", Rage Damage "+2", Martial Arts "d8"). `use: "unarmed_die"` marks the die a creature's bare hands deal (Martial Arts): the fight and the sheet read that, never the label.
- `riders`: damage the player may add to a damage roll. Dice are the feature's scaling value, a fixed expression, or dice that grow with the spell slot spent. Each says what it applies to (weapon, melee weapon, melee Strength attack, finesse or ranged, unarmed, spell, or `cantrip` for a spell of level 0 only: Potent Spellcasting and Blessed Strikes, `20261203005807`; a spell's `AttackShape` carries the spell's own level for it), whether it is once per turn, an optional `requires_toggle` (Rage damage needs Rage) and an optional cost (a use, or a spell slot).
  Targets also read the grip of the attack (`AttackShape.hands`, `otherWeapon`, set by `pcAttackRowsOf`): `one_handed_alone` (a melee weapon in one hand, no other weapon held, a shield is fine: Dueling) and `melee_two_hands` (a two-handed or versatile melee weapon in both hands: Great Weapon Fighting). A rider marked `auto` with no cost, not once per turn, no `against`, `needs` or `with` starts ticked in the damage picker (it applies by itself; the player may clear it).
- `weapon_dice`: rules about the weapon's own damage dice, `{ applies_to, which: "weapon" | "all", reroll_up_to?, treat_below_as? }` (2014 Great Weapon Fighting rerolls a 1 or 2 on the weapon's dice once; 2024 treats a 1 or 2 on any damage die as a 3). Resolved by `weaponDiceFor` (`resolve.ts`) and turned into neutral die rules (`lib/dice/dieRules.ts`, `dieRulesFor` in `damageRoll.ts`) that `promptRoll` applies: a rerolled die shows its first face struck out; a typed physical roll takes only the floor (the player rerolls by hand). The fight server applies them to the damage of a player-held hit it resolves (`ResolutionContext.weaponDiceFor` → `rollDamageParts` → `DiceAsk.dieRules` → `rollWithRules` with the CSPRNG die; `allyWeaponDice`): `which: "weapon"` covers the hit's first damage part, `"all"` every part. The tactics' average is not adjusted for them.
- Archery is `{ roll: "attack", weapon: "ranged", with: "weapon" }`: `weapon` on a d20 test says what the weapon is (a thrown dagger or javelin is a melee weapon delivered at range, a bow or a dart a ranged one), stated by every roll site (`AttackFacts.weapon`, `AttackStructure.weapon.ranged`, `entryWeapon`); unstated, the bonus is only offered.
- Weapon mastery is by kind of weapon: `hasWeaponMastery` / `withWeaponMastery` (`rules/items/weaponMastery.ts`) read and write `weapon_masteries`, an entry on a base counting under its base.
- Passive `offhand_damage` (Two-Weapon Fighting): the off-hand attack adds its ability modifier to damage (`resolveOffhandAbilityDamage`); without it the row adds the modifier only when negative. The off-hand attack is its own row (`melee:<inv id>:offhand`, a Bonus Action; Nick, 2024, makes it part of the Attack action) and a versatile weapon with a free hand has a second row (`melee:<inv id>:two`).
- `toggle`: a state that ends by itself on a rest (Rage), with an optional cost to switch on. `condition` is the condition switching it on puts on the creature in a fight ("Raging").
- `actions`: named sub-actions listed under their own activation (Cunning Action's Dash, Disengage, Hide).
- Fight rules, read by a creature the app plays (an ally, #911 wave 8; see combat-encounters.md "Class features"): a rider's `needs` (`advantage_or_adjacent_ally`, Sneak Attack's condition), `against` (creature types) and `with` (the label of the rider it rides with: the smite's extra die); `uses.free_spell` (a spell id a use casts without a slot; it pays for a smite only when the slot rider's `cost.spell` names the same id); an `effect` of kind `extra_action` (one more action this turn: Action Surge) or `unarmed_strikes` (`count` by level: Flurry of Blows, Martial Arts' bonus strike); a Bonus Action `effect` of kind `heal` (Second Wind); and, in `passive`, `attacks_per_action` (Extra Attack, with `only: "pact_weapon"` for Thirsting Blade), `crit_range` (with an optional `with` of weapon, unarmed or spell) and `unlocks: "pact_weapon"` (Pact of the Blade, from `src/data/pactBoons.ts`; picked invocations that carry `passive` are granted as synthetic features like fighting styles)
- `choices`: what the feature asks the player to pick (see Choices below).
- `grants`: proficiencies and fixed spells given outright. A spell may name its casting ability and limited free casts; grants are recorded in `character_spells` when gained and removed by de-leveling.
- `replaces` and `replaces_class`: an alternative class feature that may be taken instead of another, named by the other feature's `conceptual_key` and its class. The class is needed because one key exists on several classes (`fighting_style`).

**Levels are levels in the class that grants the feature**, not the character's total level, because that is how every class table in both editions is written. A feat has no granting class, so its levels are the character's total level. A level between two listed values reads the nearest listed level at or below it (`ByLevel` in the types, `valueAtLevel` in `resolve.ts`).

### The SRD catalogues and the admin import

Official mechanics come from code, not from Open5e: `src/rules/features/catalogue/srd2014.ts` (SRD 5.1) and `srd2024.ts` (SRD 5.2) map Open5e **record keys** to a `FeatureMechanics`. They hold mechanics only, never rules text. A purely passive feature (Evasion, Extra Attack) is absent on purpose. Each file's header lists what the contract cannot say yet: Magical Secrets and Mystic Arcanum (spell choices), Colossus Slayer's "target below its maximum" and Divine Smite's extra die against fiends (the player ticks the rider), Brutal Strike and Cunning Strike options, Frenzy's extra dice, Skilled's tool choice, and the Battle Master's superiority dice and maneuvers (not in the SRD).

The **admin import** applies them. `planOfficialClassContent` in `src/lib/library/officialClassContent.ts` is pure: given what Open5e served and what the database holds, it plans the inserts and updates, and `useOfficialClassContentImport` carries them out, driven by `OfficialClassContentPanel` in Admin → Content ("Import from Open5e"). It reads every open-licensed, redistributable book, writes each feature at **every** level it is gained (the old importer kept one), turns the class-table columns into `scaling`, parses feat category and prerequisites, applies the catalogue for the row's record key, and writes each class's per-level feature map onto its `system_classes` row. It is safe to re-run: rows are matched by book and record, and it never deletes.

**After the migrations apply, the admin presses "Import from Open5e" once.** The migrations adopted the existing import in place (its rows became official and kept their ids, so no character or class reference moved) but they cannot write multi-level grant maps, scaling or mechanics, which come from Open5e and the catalogues. Until the button is pressed the adopted rows have the old single-level maps and empty mechanics.

### How a character's features are derived

Nothing about a character's features is stored on the character except its picks. `grantedFeatures` (`characterFeatures.ts`) derives them: for each of the character's classes it reads the class and subclass per-level maps up to the character's level in that class, and emits **one `GrantedFeature` per feature per granting class**, with every class level at which the table lists it (`levelsGained`). The species' and chosen subrace's trait rows are granted beside the classes' (kinds `species` and `subrace`), and so is the background's feature row (kind `background`, #911 wave 3b; `useCharacterFeatures`, `useMemberGrants` and `useCampaignGrants` read the background by id). Then it adds the feats from `class_choices.feats` (the first occurrence of `class_choices.origin_feat_id` is marked as the background's origin feat, the rest are placed at the level whose `level_choices` entry mentions them). A feature that `replaces` another is never granted by default; it arrives only through a swap (below). `useCharacterFeatures` fetches the rows (`featureIdsNeeded` lists the ids, swap replacements included) and hands the result to the Features tab, the Actions card and the runner.

### Pools

A character's `resources_used` is what is spent of each feature pool, keyed by `FeatureUses.key` (`{ used, rest, short_rest_regain? }`; no entry is none spent, and it is not writable with the row). The pools and their maxima come from the features the character has, never from a class-level list and never from the row. `resourcePools` makes one pool per key; a key two features share (Channel Divinity from Cleric and Paladin) is **one pool at the larger maximum**, which is the multiclassing rule that gaining the feature again gives no extra uses. Nothing reconciles a stored copy any more: `remainingUses` is the pool's maximum less `used` (never below 0, so a maximum lowered by a de-level shows none left), and an unlimited pool is never stored (the sheet says "Unlimited"). `useFeatureUses` writes spends, restores and toggles through `use_resource` (`useResource` in `useParty.ts`: the server adds to the count under a row lock and refuses a spend past the maximum it is sent; a toggle with a paid cost is one call that pays and switches), and the rest RPC does the resetting (long-rest pools refill on a long rest, `short_rest_regain` returns some on a short one, any `<toggle>_active` choice ends on every rest).

### Choices

A choice is owned by the feature that grants it (`mechanics.choices`). Each names where the picks are stored (`class_choices[key]`), a heading, what is picked, how many, and whether one earlier pick may be swapped at a level that grants it (`replace_on_level_up`: invocations, maneuvers, 2024 Weapon Mastery).

- **What is picked** (`ChoicePick`): a feat (by 2024 category, or any feat in 2014), the 2014 `asi_or_feat`, Expertise (with Thieves' Tools where the book says so), skills, a fixed option set (Fighting Style, Eldritch Invocation, Maneuver, Metamagic, Pact Boon, Favored Enemy, Favored Terrain, Weapon Mastery, Wild Shape form, Artificer infusion), or a homebrew list of names.
- **How many** (`ChoiceCount`): `per_grant` asks for `amount` more at every level that grants the feature (ASI at 4, 8, 12; Expertise at 1 and 6). `known` gives the **total** known at a level and level-up asks for the difference (invocations, metamagic, Weapon Mastery).
- **Recording.** Each level's picks are stored on its grant (`level_choices[n].record`, read through the computed field): the added and removed picks per key, the feats taken, the ability increases (already capped, so reverting subtracts exactly what was added) and the swaps. `applyLevelChoices` writes them into `class_choices`; the undo is the database's alone (`private.revert_level_choices`), the browser has no copy of it. `apply_level_up` also checks that a chosen feat is a readable feat of the character's edition.
- **A level records everything it gave, so taking it back is reading the record (#1309).** Beside `record`, each entry holds the class and its definition, whether it opened the class, `hp_gained` (the level's whole change to max HP, a CON increase's retroactive hit points included, so a de-level subtracts exactly that and never recomputes from today's scores), the subclass and the subclass option (`subclass_variant`) chosen at that level, the spells learned, the spells its features, feats and Eldritch Invocations added (`feature_spells`), the tools and languages its features granted, a new class's tools, its skill changes and its weapon masteries. A de-level clears the subclass option the level chose. A level's record is what the database reads back, so a level without one cannot be taken back.
- **Creation.** Leaving Background saves the character as a classless character with 8 hit points; the database gives it its first level when the save commits (and, at a table, the table's party level), so the form reads the character back before the class step, which finds that level unspent; the Class step is then the level-up wizard's first-class flow for that saved character (`LevelUpWizard` with `creation`), so Expertise, a Fighting Style and the class's other level-1 choices are asked, and the first class recorded on level 1's grant, exactly as at every later level. The origin feat comes with the character, not with a class level: creation applies it, with its own choices, when it saves the classless character, and no level records it, so no level-up grants it (`featsTakenNow` keyed on `creation`) and undoing levels never takes it back. Starting equipment is a creation grant, written after the class (`recordStartingGrants`) and never part of a level's record.
- **Fixed spell grants.** `mechanics.grants.spells` lists spells a feature or feat grants outright, with an optional casting ability (including the ability increased by that feat) and limited free casts with a rest reset. **A feat's** are written by character creation and level-up, with the feat as their source (its casting ability can be the one the player raised with it, chosen there), and the spell history makes level-down remove them. **Every other held feature's are the database's (#1305 wave 4, migration `20261202123330`):** a class or subclass feature's, a species trait's, a background feature's or one the DM gave, given and taken by `private.sync_feature_spells` as the holder gains or loses the feature or a level, has a class or subclass set on a class row, or as a class's or subclass's feature list is edited (`private.class_definition_resyncs_feature_spells`). A library class feature's grant names its class's spellcasting ability, so a multiclass character's attack and DC come from the right class; with none, the sheet falls back to the character's single-class figures. A grant may carry a `level` ("from level N"): the granting class's level for a class feature, the character's for anything else (`character_features.holder_level`). Rows the wizard had written for a class feature before were adopted by that migration. **One spell, one row:** a grant with no limited use (a cantrip, or a spell always prepared) does all a class pick of the same spell does, so a grant that arrives after the pick takes its place and frees the pick's slot, a class pick of a spell such a grant gives is refused (`private.refuse_granted_class_pick`; the Browse tab shows it as "Granted", `grantedOutright` in `src/rules/spellGrantStats.ts`), and a grant meeting a spell the class already has always prepared adds no row. A grant that is only a limited free cast leaves a class pick alone, since the pick casts with slots (a tiefling warlock who also learned Darkness). Two innate sources of one spell (a feat's free cast and a trait's) stay two rows, each with its own use. **A species' (or subrace's) spells are on its trait rows the same way (#911 wave 10, no `species.granted_spells` any more):** a trait is gained at the level of the `features` map it is listed under (the species editor's "Gained at level" field per trait, `SpeciesTraitDraft.level`, written by `featureMapOfDrafts`), and a database trigger gives the spells to, and takes them from, whoever holds the trait, marking each row `character_spells.granted_by_feature`. The client writes none: after a species or subrace change it only invalidates `characterSpells`. A spell with `granted_by_feature` has no remove button on the Innate tab (the server would give it back); the Innate tab's manual add stays, and "a spell of your choice" is words in the trait's description. A backup or bundle restore leaves such rows out (the trigger makes them) and keeps the database's row when an older file's racial row is the same spell; an older bundle's `granted_spells` become trait rows on the way in (`retiredSpeciesTraits.ts`). The mechanics editor searches the spell library and lets DMs set the casting ability and free-cast uses.
- **Alternative class features.** The `alternative_class_features` optional rule (until `20261202231137` keyed `tashas_optional_features`; a backup carrying the old key is translated on restore by `upgradeRuleKey`, `src/lib/campaign/legacyRuleKeys.ts`) is for 2014 characters only (`swapsOffered`, `swapsAvailableOnSheet` and the sheet block all return nothing for a 2024 one). A Codex ability whose `mechanics.replaces` and `mechanics.replaces_class` name another class's feature is an optional feature, offered only to that class; the DM authors it in the ability editor's Replaces section (`ReplacesField`: the class, then one of that class's features of the same edition; only abilities, never feats). With the rule on it is offered at level up in place of a feature the class gains at that level (`swapsOffered`), and from the character's sheet at any later time (`SheetOptionalFeatures` on the Features tab, shown to whoever may edit the character: "Take X instead of Y" and, once taken, "Back to Y"; `swapsAvailableOnSheet`, `swapsTakenOnSheet`, `withSwap`), so a level 3 Ranger can take Primal Awareness for the Primeval Awareness it already has. Both write `class_choices.feature_swaps` (`swapKey(class, replaced conceptual_key)`, "Ranger:favored_enemy", to the replacement id) through `useUpdatePartyMember`; the sheet reads `class_choices` fresh before it writes and changes only that key, so a pick made meanwhile in another tab survives. `grantedFeatures` puts the replacement where the replaced feature stood, in that class only, at the same levels. A swap whose rows cannot be read is still listed on the sheet so it can be undone, and the editor shows a stored replacement even when its class is not found. The old `class_feature_options` table is gone; its one row became a feature that `replaces` another. Official alternatives ship in Grimoire Options (see that book's paragraph) and are offered only while the table has that book enabled; a DM's own is an ability they make in the Codex, offered whenever the rule is on. Both surfaces read their candidates through `useSwapCandidates` (`swapCandidates` in `levelUpChoices.ts`); the sheet still reads every row for the swaps already taken, so one from a book since switched off can be undone.
- **The `feats_2014` rule.** The 2014 Player's Handbook makes feats optional. The `feats_2014` optional rule (on by default, in `src/rules/optionalRules.ts`) lets a 2014 character take a feat instead of a 2014 Ability Score Improvement. It only affects 2014: in 2024 the Ability Score Improvement is itself the General feat of that name, with an Epic Boon at level 19.
- **Prerequisites** (`prerequisites.ts`) are checked for every feat offered: character level, an ability score, spellcasting, armour training or the Fighting Style feature. Repeatable feats can be taken again. A feat's ability increase is applied (and capped at 20, or 30 for an Epic Boon).

### Not expressible yet

The catalogue headers list each gap. In short: spell choices and spell lists (Magical Secrets, Mystic Arcanum), per-attack options (Brutal Strike, Cunning Strike), conditions on the target (Colossus Slayer, Divine Smite against fiends) which are left to the player to tick, one feature's effect on another's numbers (Frenzy and Rage Damage, Rage's link to Intimidating Presence), a feat's tool choice, and the 2014 Battle Master and Artificer, which are in no SRD and keep their own cards or campaign-supplied text.

## Player Portal — Party View

**Route:** `/play/party` — `PlayerPartyView.vue`

### The Party Section

An **Add companion** "+" at the end of the *Your company* rubric (`PeopleCompanyStrip`'s `canAdd`) opens `CompanionForm` as a side-sheet with the owner locked to the viewer's own character (#569) — see the Companions note above for the RLS/role-gating changes that made this safe.

A responsive grid of character cards for all party members plus companions. Each card shows:

- Portrait (3:4 aspect) with hover zoom
- "You" badge on the player's own card
- Display name, species (respecting shapeshifter disguise), class, level
- HP bar — numeric HP shown for the player's own character and when campaign `health_visibility = "strategic"`; for other members in "immersive" mode, a text label is used instead (Healthy / Hurt / Wounded / Bloodied / Dead)
- AC and up to 2 active conditions
- Companion type badge (e.g. "Familiar") for companion cards

**Health visibility modes** (controlled by campaign settings):

- `strategic` — all players see numeric HP for all party members
- `immersive` — players see only text labels for others' HP; their own HP is always numeric

Companions are interleaved under their owner's card; unowned group companions appear last. Clicking any card opens a **lightbox** with HP, AC, conditions, and a personal notes widget.

**Party member lightbox** (`PartyMemberLightbox`): Full character sheet preview within an overlay.

### People Section (shared NPCs)

Displays NPCs that the DM has made player-visible to this specific character (`npc.audience` is `party`, or `members` with the viewer's `party_member_id` in `audience_members`; the projection returns `audience` and an empty `audience_members`, #1292 PR 6b).

Each NPC card (`PlayerNpcCard`) shows only the fields the DM has flagged as visible per-NPC (`player_visible_fields` array): name, portrait, race, occupation, relationship badge (colour-coded), status badge.

On opening an NPC lightbox the player sees:

- Visible fields only
- Their per-NPC relationship rating (1–5 stars, editable locally)
- "Your Connection" — the DM-authored PC-specific note for this NPC (the `told` line of the `world_links` row between this NPC and the character, #1084)
- Personal player notes widget (write your own observations)

NPC filter controls:

- Text search (name, race, occupation — only visible fields)
- Relationship filter (Ally / Neutral / Enemy / Unknown)
- Status filter (Alive / Dead / Missing / Unknown)
- Location filter (populated from visible NPCs that have `location` in `player_visible_fields`)
- NPC list is sorted: higher star rating first, then by location name, then alphabetically

### Companion Lightbox

Clicking a companion card opens a lightbox with HP bar, AC, active conditions, and personal notes. For the owning player (`companion.owner_party_member_id` matches the viewer's linked character), the lightbox becomes a full management panel (#569): HP damage/heal steppers, a `combat_ready` "Joining / Elsewhere" status toggle, condition add/remove (with an `ExhaustionChip` for pip-level Exhaustion), and footer **Edit** (opens `CompanionForm` prefilled) / confirm-guarded **Delete** actions. Non-owners see the read-only view unchanged. For a **pet** the owner gets no HP steppers, status toggle or condition controls (nobody drives it), only the read-only stats plus Edit / Delete.

---

## Hall of the Fallen (#982)

A memorial wall for every champion who fell or retired. A death is a goodbye and an honour to the character, so the wall is a vigil, not a list page. The design is the spec: canvas <https://claude.ai/artifact/2Vizcxj57abayVXeCus9yG>, decisions on #982.

### The model

- **A death is a deliberate act, never inferred.** Three failed death saves only *offer* "Mark as fallen…", in the encounter runner and beside Revive on the Party Tracker's Dead banner; revivify, resurrection and DM fiat all exist. The DM marks a character fallen; the DM or the owning player retires one. Both undo ("Restore to life", "Return to the party").
- **`character_memorials`** (one row per character, ever). `restored_at IS NULL` means the character is on the wall. Undo sets `restored_at` and keeps every word, so a raise-dead or a misclick loses nothing and a second fall starts from what was written.
- **The memorial snapshots what its card shows** (name, portrait and focal point, species, class, level, campaign, the player tag) at the moment of the event. A player who later leaves the campaign can no longer read the `party_members` row, but still sees the companions who fell beside them. The player tag is the seat name (else username) *at that moment* and never follows a rename: the issue's answer was "if the player picks a different username they stay desynched".
- **Account erasure** clears `player_name` and `last_words` on every memorial owned by the erased user (including restored characters), before the auth deletion clears `owner_user_id`. The preparation keeps the memorial and its other story fields intact.
- **`survived_by`** is the rest of the active party at the moment of a fall, frozen the same way.
- **`memorial_mourners`**: one row per person at the table when the character fell (seeded by `set_character_down`), or who later lit a candle. It grants visibility after leaving, and carries that person's gestures: `candle_lit_at`, `tolled_at` (has seen the death notice), `kept_at` / `let_go_at` (the answer to "keep this card?" once they are no longer in the campaign).
- **Writes go through four definer RPCs**, because three people write different parts of one memorial and the owner can already update every column of their own `party_members` row: `set_character_down` (fallen: DM; retired: DM or owner; account and last blow: DM; last words: owner), `restore_character`, `edit_memorial_account` (DM), `write_last_words` (owner, also after leaving). Mourner rows are written directly under RLS (own row only, only for a memorial you can see). Refusals are proven in `supabase/tests/hall_of_the_fallen.test.sql`.
- **Who sees a memorial** is `private.can_see_memorial(id)`: the campaign's DM and members, the owner, and any mourner.

### Leaving the active lists

`useParty()` stays unfiltered on purpose: a fallen character's sheet, mentions, journal links and pickers must still resolve it. Every surface that means "who is playing at this table" (tracker, encounter roster and auto-fill, run combatants, rests, XP and loot awards, dashboard vitals, the player's People and Hearth, Champions) reads `useActiveParty()` instead, which drops characters with a memorial in effect.

### Surfaces

- **The wall**: `/play/fallen` (player portal; `playerStandalone`, because it outlives a membership; nav entry "Hall of the Fallen" with the shrine glyph) and `/party/fallen` (DM, linked from the Party Tracker header). One component, `HallOfTheFallen.vue`, with a `scope` prop. Player scope splits "Your champions" from "Who stood beside you".
- **Always dark**: the wall renders in the dark twin of the campaign's theme family (`darkTwinStyle()` in `useTheme.ts`) on a stone ground (`public/assets/memorial/stone.jpg`), lit by flickering candles (off under reduced motion). The route carries `meta.darkChrome`, so both layouts put the dark twin on their shell and the top bar and bottom nav go dark with the wall; on the DM layout the wall also runs into `<main>`'s bottom padding, so no light ground shows beneath it. The card keeps its own ink: its rich text inherits the card's colour rather than the theme's foreground. The maintainer's words: "indeed always darkmode this page".
- **The account and last words are Tiptap documents** (stored as JSON by `RichTextEditor`), rendered by `RichTextViewer` on the card and the death notice; `writtenOrNull()` (`lib/memorials/writing.ts`) treats an emptied editor as unwritten.
- **The card** (`MemorialCard.vue`) is a Victorian mourning card, not an entity card, and keeps a fixed palette because it is an artefact. Fallen: black border and corner sash, IN MEMORIAM, oval cameo in grisaille, black ribbon, † before the in-game date. Retired: gilt border, IN HONOUR, full colour, laurel wreath; honoured, not mourned. The back is an obituary: a lead line composed from the snapshot, the DM's account with a drop cap (deliberately once per card), "Struck down by…", "Survived by…", and the last words. It turns over with Card Forge's flip, shared as `CardFlip.vue`.
- **The cameo** frames the face with `FocalImage`'s `zoom` on the stored focal point.
- **The death notice** ("the tolling"): after the DM marks a fall, each mourner sees it once, full screen, on their next open of the portal (never during a live encounter). The owner is offered to write the last words; the others to light a candle.
- **Keep or let go**: a player who is no longer in the campaign gets one prompt per card of their own on the wall. Ignoring it keeps the card; letting go hides it from their wall only.

## Rules belong to whoever holds the feature (#911 wave 9)

A rule is gated by a feature the character holds, never by what a class is called. Where the feature row holds a resource pool (`mechanics.uses.key`), holding that pool IS the gate: `sorcery_points` / `innate_sorcery` (the Innate Sorcery card, sorcery points, the spells Innate Sorcery boosts), `ki_points` (the ki list, titled by the pool's own label: "Ki", "Focus Points"), `superiority_dice` (maneuvers) and `infusion_slots` (infusions). The level the rule counts at is `poolLevel(granted, keys)` in `src/rules/features/characterFeatures.ts`: the highest class level among a class's or subclass's grants of such a feature; a feat's grant is no class level, so a feat that carries a few sorcery points makes nobody a sorcerer. A custom class counts like an official one. Where no pool exists, the row says `{kind: "unlocks", system}` (`UNLOCK_SYSTEMS`: `wild_shape`, `disguise`, `pact_weapon`, `spellbook`); `holdsUnlock` (`src/rules/features/unlocks.ts`) asks it of any set of features, and the server's `private.holds_unlock` answers it for RPCs. The old unlock names `sorcery`, `infusions`, `ki`, `maneuvers` and `favored_foe` left the vocabulary: nothing held or read them.

- **Innate Sorcery** boosts the spells of the class row that holds the pool, by `character_classes.id` (`innateSorceryBoosts`, `PlayerMySpells` `sorceryClassId`), so a multiclass character's other spells are not boosted.
- **A spellbook** is a class whose feature map grants an `unlocks: spellbook` row by the level (the Wizard's Spellcasting row in both editions; `mapsUnlock`). The level-up wizard no longer counts it by the name "Wizard": the picks owed come from `required_level_up_spell_choices` (6 at level 1, 2 a level after), and a spellbook shows no "spells known" total.
- **Nothing is recognised by its name any more (#1305 wave 1, 2 Dec 2026).** Circle of the Moon is three unlocks on its features (`circle_forms`, `combat_wild_shape`, `elemental_wild_shape`, read by `druidProfile`), so a homebrew circle gets the same rules by carrying them; the Spellcasting and Pact Magic features carry `unlocks: spellcasting`, which is what links their card to the spells page (the name match also caught Potent Spellcasting); the Wild Forms tab no longer opens for every Ranger (the companion templates it was for were never built; pinned forms still open it).
- **Library features and traits carry their passive rule as data (#1305 wave 2, 2 Dec 2026).** Migration `20261202100231` gave 54 library rows `mechanics.passive` (advantage against Charmed or Frightened or magic, initiative advantage, resistances, blindsight, toggled forms such as Full Metal and Avatar of the Wood). It came from the feature passives pass: `npm run features:rules -- worklist --rule passive` lists the library rows with no passive effects whose text names something an effect can say, two readers follow `scripts/features/READING.md` independently, `check` holds both to each row's text and to each other (`scripts/features/curatedPassives.ts`), and `sql` writes only what they agree on or what `scripts/data/featurePassives/settled.json` rules. The readings are kept there. Of 527 rows read, most are actions, choices, proficiencies or situational advantage the vocabulary cannot state, and stay prose. The two Rage rows carry only the Strength advantage, because the Raging condition their toggle imposes gives the resistance (`conditionEffects.ts`); Aura of Protection stays prose ("a minimum bonus of +1" is not the Charisma modifier).
- **Library features and traits carry their limited uses as data (#1305 wave 3, 2 Dec 2026).** Migration `20261202104436` gave 43 library rows `mechanics.uses` (Relentless Endurance, Breath Weapon, Adrenaline Rush, Large Form, Stonecunning, the Grimoire species' traits), from the same pass with `--rule uses` (brief `scripts/features/READING-uses.md`, readings in `scripts/data/featureUses/`). A pool's key is the row's name (`usesKeyOf`), so the same feature in both editions shares one. Species and subrace traits are drawn as feature cards in `CharacterFeaturesPanel` ("Species traits", "Subrace traits"), so a trait's uses can be spent and come back on a rest like a class feature's; the plain `PlayerRacialTraits` list they replace is gone.
- **Library features and traits give the spells they name (#1305 wave 4, 2 Dec 2026).** Migration `20261202123849` gave 53 library rows `grants.spells` (Infernal Legacy, Druidic, Words of Creation, Faithful Steed, Contact Patron, Anti-Magician, the Grimoire species' spell traits), from the same pass with `--rule spells` (brief `scripts/features/READING-spells.md`, readings in `scripts/data/featureSpells/`). Readers name the spells; `resolveSpell` takes the library spell of the row's edition (the SRD's where books share a name, and nothing where two other books do), so a misspelt name fails the check. Paladin's Smite carries none on purpose: its free Divine Smite is the feature's own uses (`uses.free_spell`).
- **Library feats and backgrounds' features carry their rules too (#1305 wave 5, 2 Dec 2026).** The same three passes with `--kinds feat,background_feature` (readings in each pass's `feats/` folder) read the 32 library feat and background rows whose text names something they can write. Migration `20261202134341` gives Alert 2024, Boon of Truesight and Diehard their passive effects, and Elemental Harmony and Friend of the Forest their spells. The rest are actions, choices or advantage that hangs on a situation, and stay prose.
- **Ability scores have one path, and what you wear counts (#1305 wave 6b, 2 Dec 2026).** An effect of kind `ability_score` sets a score ("at_least" N: Amulet of Health, the Belts of Giant Strength) or raises one ("add" N up to a maximum: the Ioun stones); 36 library items carry one (migration `20261202164320`). Each add stops at its own maximum, never another item's (an Ioun stone's "to a maximum of 20" does not hold back an uncapped +2), and the largest `at_least` then wins over the result (`composeAbilityScore`). An Ioun stone orbits rather than being worn, so its effects carry `"equipped": false` and count from the pack while attuned. `characterScores(member, { worn, features, form })` (`rules/armorClass.ts`) is the only way to the scores in effect: stored, then what worn gear and held features set or raise, then a Wild Shape form's Str, Dex and Con. AC, initiative, saves, checks, attacks, spell save DC and attack, carrying, the sheet and its PDF (`SheetNumbers.scores`), the fight's server sheet and roster and the AI table all read it; components use `useMemberScores`. The hit point maximum follows Constitution: `constitutionHpEffects` adds (effective − stored modifier) × level. **The stored columns stay the read for what edits or levels a character**: level-up, multiclass prerequisites, the editing and creation forms, and the prepared-spell count (`getMaxPrepared`), which `validate_character_spell_limits` checks on the server from the stored scores.

## Shapeshifter Disguise Feature

The shapeshifter disguise feature lets one party member appear to be a different species to all other players — while the DM and the shapeshifter themselves always see the true form.

### How It Works

**Setup (DM or player in their character form):**

1. The character must hold a feature that unlocks a disguise: a species trait whose effects include "Unlocks a capability: disguise" (the Changeling's Face Loom, or a trait the DM adds to a homebrew species in the trait editor), a class feature or a feat. The server asks the same question with `private.holds_unlock(member, 'disguise')`.
2. In `PartyMemberForm` (Identity tab), a "Disguise" section appears when the species the form has picked (or the hero's classes and feats) grants such a feature.
3. The DM (or player via their edit form) picks a disguise species and optionally a subrace/variant.
4. This sets `disguise_species_id` and `disguise_subrace` on the `party_members` row. The disguise's name is its species' name; nothing stores a copy of it.

**Player control (`PlayerAppearanceSection`):**
The player can toggle their own disguise on/off using DB functions `set_disguise(member_id, target_species)` and `clear_disguise(member_id)` (`useSetDisguise` / `useClearDisguise`; formerly `set_shapeshifter_appearance` and `clear_shapeshifter_appearance`). They run as the caller (`SECURITY INVOKER` since #936), so `party_members_creator_update` and `party_members_player_update` decide who may write; the functions add their own check on top.

**Display logic (`src/lib/partyMemberDisplay.ts`):**

`shouldSeeDisguise(member, viewerMemberId, viewerIsDm)`:

- Returns `false` (show true form) if:
  - `viewerIsDm = true` (DM not playing a character)
  - `viewerMemberId === member.id` (the shapeshifter viewing themselves)
- Returns `true` (show disguise) in all other cases when `disguise_species_id` is set

`getDisplaySpeciesId()` returns either `species_id` or `disguise_species_id` based on this logic. The name shown is that species row's own name: the lightbox and `PlayerAppearanceSection` load it by id, so a species disabled after the fact still reads.
`getDisplaySubrace()` returns either true subrace or `disguise_subrace`.

**What each viewer sees:**

| Viewer                                        | Species shown                 | Portrait                   |
| --------------------------------------------- | ----------------------------- | -------------------------- |
| DM (not playing a character)                           | True species                  | True portrait              |
| The shapeshifter themselves                   | True species                  | True portrait              |
| Other players                                 | Disguise species + race label | Disguise portrait (if set) |
| DM when playing a character (acting as another player) | Disguise species              | Disguise portrait          |

**DM Party Tracker badge:** The `◈ disguised` label (amber) appears under the member's name when `disguise_species_id` is non-null.

**Party lightbox for other players:** Uses `getDisplaySpeciesId` to load the full disguise species entry and `getDisplayRace` for the race label, so other players see a completely convincing alternate species sheet.

---

## Printable Character Sheet Export (PDF)

Both the DM (`/party/:partyMemberId/sheet` → `views/publishing/CharacterSheetView.vue`) and players (`/play` → `views/player/PlayerCharacterSheetView.vue`, own character only) can export a printable PDF. Both views are thin wrappers around the shared **`CharacterSheetExportPanel.vue`** (toolbar + live preview + export), which persists the export-screen prefs per character in `localStorage` (`cs-mode-*`, `cs-theme-*`, `cs-illus-theme-*`).

The pipeline is `composables/party/useCharacterSheetPdf.ts` → off-screen `createApp()` → `lib/party/sheetPdf.ts`, which draws each page with `modern-screenshot` (JPEG, scale 2, quality 0.92, line clamps cut by hand as in Card Forge's `lineClamp.ts`) and places it full-bleed on a `pdf-lib` page sized in points (A4 595.28 × 841.89, Letter 612 × 792). html2canvas + jsPDF did this until 2 Dec 2026; they were dropped because both libraries were already in the app for Card Forge and the Scriptorium, html2canvas was unmaintained, and jsPDF was the only thing pulling core-js and canvg into the build. It iterates every `.cs-page` element the renderer emits, so adding pages requires no pipeline changes.

**Two export modes:**

- **Clean** (`CharacterSheetRenderer.vue`, one page) — the original CSS-themed sheet. Themes: `default · horror · fairy · adventure · sumie` (`SHEET_THEMES`), applied as `theme-<id>` classes over `assets/character-sheet.css`.
- **Illustrated** (`components/character-sheet/illustrated/`, **front + back**, two pages) — fully-illustrated baked WebP "plates" with live data laid over them as absolutely-positioned, `overflow:hidden` value-only overlay fields (the labels are painted into the plate). Themes: `classic · adventure · gothic · fairy · sumie` (`ILLUSTRATED_THEMES`).

**Illustrated module layout** (`components/character-sheet/illustrated/`):

- `IllustratedSheet.vue` — renders one side; resolves its plate from `assets/sheets/{a4,letter}/` via `import.meta.glob`, lays out fields from the active config.
- `IllustratedSheetDocument.vue` — stacks front + back (the two `.cs-page`s). Also the live preview component.
- `sheetConfig.a4.ts` / `sheetConfig.letter.ts` — **independent** coordinate configs per page size; each `(theme, side)` owns its own `box: [left%, top%, width%, height%]` array, so nudging one never affects another. **All 20 (theme × side × size) sets are calibrated by eye against their plates.** Despite the design handoff's claim of a shared front grid, the AI-generated plates each have their **own geometry** (gothic sits ~5% lower than classic, fairy/sumi-e paint section headings mid-panel, letter plates are re-rendered — not squashed — A4), so every set is bespoke; treat any plate regeneration as a recalibration trigger.
- `sheetData.ts` — maps `PartyMember` (+ inventory + vault `items`) to each section's values; ability/save/skill/spell/hit-die math mirrors `CharacterSheetRenderer`; attack bonus/damage math comes from the shared `src/rules/weaponAttack.ts` (extracted from `PlayerCombatTab`, 25 tests). The `items` catalog is supplied per context — views pass what `useStoredItemRefs` returns for the items the member holds (vault rows from the DM or player projection, library rows by id); without it equipped weapons degrade to improvised 1d4. Back narrative fields use existing columns where present (`physical_description`→appearance, the private opening (`party_member_backstories`, a read of its own passed in as `backstoryOpening`; the PDF export fetches it before mounting)→backstory, `notes`→general notes, PIBF) and fall back to blank boxes otherwise (no migration).
- `sheetTypes.ts` — config + section types + page-px + per-theme typography/ink tokens.

**Calibration:** the panel's **Boxes** toggle (illustrated mode, preview only — never exported) outlines every overlay box (`.illustrated.dbg .fld`) so coordinates can be nudged by eye against the plate art. For serious calibration work use the DEV-only route **`/dev/sheet-calibration?theme=<t>&side=<front|back>&size=<a4|letter>&debug=1`** (`views/dev/SheetCalibrationView.vue`) — a rich fixture at 100% scale, URL-driven for headless screenshot loops.

**CSS gotchas learned the hard way** (all in `IllustratedSheet.vue` comments): the base `.fld` rule must stay at the same specificity (0,2,0) as the per-section rules — a `.cs-page.illustrated .fld` selector silently overrides every section's `flex-direction`; percentage `padding` on a field resolves against the **page**, not the field, so per-field spacing is px; per-theme art quirks (heart position, skull glyphs instead of blank slots, arch vs rectangular portrait frames) are handled by `.t-<theme>` / `.s-<size>` scoped overrides.

Fonts: the illustrated themes need EB Garamond + Shippori Mincho (added to the `main.css` Google Fonts `@import`); Cinzel + Cormorant Garamond were already loaded.

---

## Key Capabilities / USPs

- **Real-time sync:** `party_members` rings the campaign doorbell on every write, and `SIGNAL_KEYS` refreshes `party`, `my-characters` and `offered-characters`, so a DM's HP edit reaches the player's sheet (and the reverse) without a page refresh. The encounter runner hears the same ring through `onCampaignRing` (`useFightCommands`), which asks the `encounter-command` function to ingest the rows (`sync_party`).
- **Multiclass support:** `character_classes` table tracks multiple class/level rows per character; `classLabel()` builds display strings like "Fighter 4 / Wizard 3"; levels spent from `levelsSpent()`, the character's level from the `level` computed field.
- **Wild Shape as a first-class feature:** Full CR/level/type filtering, stat block preview lightbox, beast HP tracking separate from character HP, ability score override (STR/DEX/CON from beast), automatic tab visibility for Druids only.
- **Custom class/archetype system:** DMs can build fully custom classes with per-level feature tables and custom spell slot grids. Resource pools, scaling, damage riders, Ability Score Improvements and player-facing choices are all features with `mechanics`, and surface automatically in the level-up wizard and the character sheet.
- **Open5e integration:** One-click import for species from the Black Flag SRD; official classes, subclasses, features and feats come from the admin's Open5e import (#976). Incremental (upsert-based) so re-importing is safe and reports changes. Re-importing a species rewrites the publisher's words and keeps each trait row's effects and level, and every trait the publisher does not name (`refreshedTraitDrafts`, `src/rules/speciesTraits.ts`; a library re-seed keeps the same through `refreshedFeatureMap`). Backgrounds are not imported per user: they come from the shared library, which an admin refreshes with `seed-library-backgrounds`.
- **Re-import clobber protection (#560):** for species, classes, and subclasses, the update path on a re-import is narrowed to fields Open5e actually supplies (name/description/mechanics/source metadata); anything a DM only fills in by hand — notes, custom art, hand-tuned class mechanics like `spell_slots` — is never touched by a re-run. Full per-field breakdown per entity type in [`docs/library-reimport.md`](../../docs/library-reimport.md).
- **Shapeshifter disguise:** Cryptographic-grade privacy — other players see a completely different species entry with no tells. The shapeshifter and DM are the only ones who see the true form.
- **Hall of Heroes as a template library:** App-admin-managed iconic characters that any DM can import into their campaign in one click, complete with stat block and lore.
- **Health visibility modes:** Strategic (numeric) vs. immersive (prose labels) per campaign, preserving narrative tension.
- **Player NPC relationship system:** Per-character NPC visibility, per-character PC notes, and a personal star rating system for tracking which NPCs the player finds relevant.

---

## Data Fields

### `party_members` table (key fields)

| Field                           | Type   | Description                                            |
| ------------------------------- | ------ | ------------------------------------------------------ |
| `name`                          | text   | Character name                                         |
| `player_name`                   | text   | Real player name (optional)                            |
| `species_id`                    | uuid   | FK → species table                                     |
| `subrace`                       | text   | Species variant                                        |
| `class`                         | text   | Legacy single-class field                              |
| `subclass`                      | text   | Legacy subclass field                                  |
| `level`                         | int    | Level (legacy; superseded by `character_classes` rows) |
| `str/dex/con/int/wis/cha`       | int    | Ability scores                                         |
| `max_hp/current_hp/temp_hp`     | int    | Hit points. `max_hp` is the STORED part (hit dice and Con per level, from level-up); the maximum every screen shows is `characterHpMax` (`rules/hpMax.ts`). `current_hp` is stored as is and shown no higher than the maximum |
| `ac`                            | int?   | Legacy: the AC a player saw before it was calculated; nullable, nothing writes it, dropped once all null (see Armor Class above) |
| `speed`                         | int    | Speed in feet                                          |
| `senses`                        | text   | Senses beyond the species', max 200 chars, nullable; effective senses are `characterSenses` in `src/rules/characterSenses.ts` |
| `initiative_bonus`              | int    | Custom initiative modifier                             |
| ~~`proficiency_bonus`~~         | (none) | No column since #911 (20261130010359): the computed field `public.proficiency_bonus(party_members)`, 2 + (levels spent - 1) / 4; select it by name beside `level`. One TS table, `proficiencyBonusAt` in `src/rules/proficiencyBonus.ts` |
| `saving_throw_proficiencies`    | text[] | Ability keys (`["str","con"]`), never names such as "Wisdom" |
| `skill_proficiencies`           | jsonb  | `Record<skill, "none"\|"proficient"\|"expertise">`     |
| `conditions`                    | jsonb  | `AppliedCondition[]` records (#1018): name, Exhaustion `level`, source, what ends it, ongoing damage |
| `curses`                        | text[] | Named curses                                           |
| `death_save_successes/failures` | int    | 0–3                                                    |
| `inspiration`                   | bool   | Inspiration token                                      |
| `current_initiative`            | int    | Current combat initiative (null when not rolled)       |
| `sort_order`                    | int    | Manual display order                                   |
| `portrait_url`                  | text   | Storage URL                                            |
| `portrait_focal_point`          | jsonb  | `{x,y}` 0–1 normalised                                 |
| `carry_capacity_override`       | text   | Expression or fixed number                             |
| `notes`                         | jsonb  | Tiptap rich text                                       |
| `current_location_id`           | uuid   | FK → locations. **Override**: NULL = with the party (#786) |
| `disguise_species_id`           | text   | A `species` or `library_species` id (shapeshifter disguise) |
| `disguise_subrace`              | text   | Display subrace string for disguise                    |
| `wildshape_state`               | jsonb  | `WildshapeState \| null`                               |
| `wildshapes_used`               | int    | Uses consumed today                                    |
| `owner_user_id`                 | uuid   | User who created/owns this character                   |

### `custom_classes` table (key fields)

| Field                  | Type   | Description                                |
| ---------------------- | ------ | ------------------------------------------ |
| `class_name`           | text   | Display name                               |
| `hit_die`              | int    | 6/8/10/12                                  |
| `primary_ability`      | text   | Description string                         |
| `saving_throws`        | text[] | Proficient saves                           |
| `armor_proficiencies`  | text[] | Tags                                       |
| `weapon_proficiencies` | text[] | Tags                                       |
| `subclass_level`       | int    | Level subclass is granted                  |
| `features`             | jsonb  | `Record<levelStr, featureId[]>`; a feature id may appear at several levels. `user_id` null = official (admin-written) |
| `spell_slots`          | jsonb  | `number[][]` 20×9 grid or null             |
| `spells_known`         | int[]  | Per-level known count or null              |
| `cantrips_known`       | int[]  | Per-level cantrip count or null            |
| `slot_recovery`        | text   | `"short"\|"long"`                          |
| `caster_type`          | text   | `"prepared"\|"spellbook"\|"known"\|"none"` |
| `prepared_ability`     | text   | `"wis"\|"int"\|"cha"`                      |
| `prepared_divisor`     | int    | 1 (full) or 2 (half)                       |
| `campaign_id`          | uuid   | null = all campaigns, set = scoped         |
| `source`               | text   | `"open5e"` or null for custom              |

### `class_features` table (key fields, #976)

| Field                 | Type    | Description                                                                                                  |
| --------------------- | ------- | ------------------------------------------------------------------------------------------------------------ |
| `user_id`             | uuid    | null = official (admin-written, everyone reads)                                                              |
| `kind`                | text    | `feature` or `feat`                                                                                          |
| `mechanics`           | jsonb   | What the row does (`FeatureMechanics`), including fixed spell grants and free-cast/reset data; `{}` is passive and unlimited |
| `feat_category`       | text    | Feats only: `origin`, `general`, `fighting_style`, `epic_boon`                                               |
| `prerequisites`       | jsonb   | Feats only: structured, enforced; `prerequisite` keeps the book's wording                                    |
| `repeatable`          | boolean | Feats only                                                                                                   |
| `ability_increase`    | jsonb   | Feats only: the half-feat's +1 or the ASI feat's +2                                                          |
| `conceptual_key`      | text    | Stable key a swap (`mechanics.replaces`) and the origin feat lookup name                                     |
| `source_document_key` / `source_record_key` | text | The book and Open5e record the catalogue and the import match on                       |

### `hall_of_heroes` table (key fields)

| Field                  | Type   | Description                                  |
| ---------------------- | ------ | -------------------------------------------- |
| `name`                 | text   | Hero name (required)                         |
| `setting`              | text   | DnD setting slug (e.g. `"faerun"`)           |
| `race`                 | text   | Species string                               |
| `alignment`            | text   | One of 9 alignments or Unaligned             |
| `occupation`           | text   | Character role/profession                    |
| `age`                  | text   | Age string                                   |
| `status`               | text   | `"alive"\|"dead"\|"missing"\|"unknown"`      |
| `relationship`         | text   | Default relationship when imported as NPC    |
| `tags`                 | text[] | Search/filter tags                           |
| `appearance`           | jsonb  | Tiptap rich text                             |
| `personality`          | jsonb  | Tiptap rich text                             |
| `backstory`            | jsonb  | Tiptap rich text                             |
| `notes`                | jsonb  | DM-only rich text                            |
| `portrait_url`         | text   | Storage URL                                  |
| `portrait_focal_point` | jsonb  | Focal point                                  |
| `card_art_url`         | text   | Card Forge art                               |
| `disguise_*`           | —      | NPC disguise fields (mirrored from NPC type) |
| `is_revealed`          | bool   | NPC reveal flag                              |
| `stat_block`           | jsonb  | Full stat block JSONB (mirrored from NPC)    |
