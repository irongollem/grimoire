---
title: Encounter Builder
section: Encounters & Bestiary
section_order: 5
order: 3
summary: Design encounters with combatants, factions, events, loot, traps, pre-placed tokens, and difficulty analysis.
keywords: encounter, builder, new encounter, combatant, roster, faction, event, loot, trap, difficulty, xp, cr, boss, legendary, lair, token, battlefield, setup, generator, ai, mark done, finished, reopen, start fight, done, autosave
---

Use the Encounter Builder to prepare a fight before you run it: who's in it, what happens automatically, what it's worth in loot, and how hard it actually is. Everything you set here carries straight into the live Encounter Runner. Find it at **Run → Encounters** in the sidebar (`/encounters`).

## Key ideas

| Term | Meaning |
| --- | --- |
| **Combatant** | A slot in the roster: a monster or an NPC, with a count and a faction. |
| **Faction** | A team. Combatants on hostile factions fight each other; the colour shows as a stripe in the runner. |
| **Event** | A trigger (when) plus one or more actions (what): pre-scripted automation for the runner. |
| **Battlefield Setup** | Pre-placing enemy/NPC tokens on the battle map before combat starts, so the fight opens already arranged. |
| **Difficulty** | The DMG XP-budget calculation, run live as you build the roster. |

## Creating an encounter

Click **New Encounter** on the Encounters list, or **Generate** for an AI-drafted one (see below). A new encounter opens straight into the editor; an existing one opens on its read-only sheet: click **Edit** to change it. The sheet's other buttons are **Start fight** (see [Encounter Runner](#encounter-runner); a fight under way (started and not yet ended) shows **Resume**, **Restart** and **Stop** instead), **Mark Done** (it becomes **Reopen** once finished) and **Delete**; **All Encounters** goes back to the list. On the list, each encounter shows who is in it on one line, with **Start fight** (**Resume** while the fight is under way) and **Edit**.

### Saving

A saved encounter saves itself as you edit; the top of the page says **Saving…** or **Saved**, and **Done** takes you back to the sheet. A new encounter is saved when you press **Create encounter**, or **Start fight**. **Mark Done** / **Reopen** and **Delete** are in the menu at the top right.

### Details

The name is the heading at the top of the page, and is required. The rest is in the **Details** section at the side. Like the other side sections (**Difficulty**, **Battlefield**, **Events**, **Traps**, **Loot**, **Battle music**, **Lair and legendary**, **Factions**) it starts folded, and its heading says what is set inside.

- **DESCRIPTION**: rich text for scene-setting, terrain, and objectives.
- **LOCATION**: link to an Atlas location. This also decides which battle map the encounter can use: see [Encounter Map](#encounter-map-battle-map-fog-of-war).
- A quest this encounter belongs to shows as a **Part of Quest** card and links straight to it, once you've linked the encounter from the quest side.

### Battle music

In the **Battle music** section, the field is what starting combat plays. The field opens a list of the labels on your music playlists and music sounds, each showing what it would play, with **Listen** (plays on your device only). You can also use a new label and tag something with it later, or choose **No battle music** to leave the audio as it is. See [Soundboard](#soundboard).

### Party Members and Companions

The party shows as one line above the creatures. Click **Choose who joins** to tick which party members are in this fight; their companions appear below a **Companions** divider. A brand-new encounter starts with every current party member and every companion already ticked: uncheck anyone who isn't present rather than building the roster from scratch. Each ticked member or companion gets its own faction dropdown, defaulting to **Players**.

### Combatants

Type in **Add creatures** to find one. It lists your campaign's creatures and NPCs, and once you type, the library books switched on for the campaign. Click a result, or press Enter, to add one; the list stays open so you can add more, and **Esc** closes it. Each row you get has:

- A count, with **+**/**−** buttons.
- A faction combobox.
- An optional custom name (placeholder "Custom name", optional): overrides the source name in the runner, e.g. "The Captain" instead of "Veteran".
- A remove button.

To keep a creature out of the search, use **Hide from search** on its result.

Add as many rows as you need: multiple rows can reference the same monster, useful for splitting one creature into different roles (e.g. one row of Goblins as archers, another as melee). An NPC without a stat block can be added too.

### Factions

Four factions exist by default:

| Faction | Colour |
| --- | --- |
| Players | Navy |
| Enemy | Red |
| Ally | Green |
| Neutral | Grey |

Click **Add Custom** to add your own, with a name and any colour. A faction's **Hostile to:** row lists which other factions it fights; a custom faction starts hostile to none until you say otherwise. Faction colour shows as a left-border stripe on every combatant row in the runner.

### Events

Click **Add** to script something that happens automatically or on demand. Each event needs a name, a **TRIGGER**, and an **ACTION**:

**Trigger** (exact dropdown options): **Round Start**, **HP Threshold**, **On Death**, **Manual Only**.

**Action** (exact dropdown options): **Spawn Combatants**, **Broadcast Message**, **Put rules on creatures**. A fourth action type (an environment hazard that stays "in play" once it fires) exists in the runner, but you can't author one here; it only comes from the mid-fight Complication/Reinforcement generator described on the [Encounter Runner](#encounter-runner) page.

**Put rules on creatures** is for a cave-in, poison gas or a cold snap: something that changes the rules for whoever it lands on until you end it or the fight ends. Pick who it is meant for (**Everyone**, **The party** or **The enemies**), optionally a save (**No save**, or an ability and a **DC**), and add the rules with **Add a rule**, the same rule editor the Codex uses. The event's name is what the players see on it, if you let them see it. The summary reads like "Cave-in: everyone, DC 13 Dexterity save, Prone". Firing it changes nothing by itself: it waits in the runner for you to apply or skip it (see the [Encounter Runner](#encounter-runner) page). Each rule is checked when you save, and an unfinished one stops the save with a message saying what is missing.

Two checkboxes per event:

- **Fire once**: the event won't repeat after it fires.
- **Show to players**: fired events appear as a narrative beat in the player's own encounter panel.

### Boss mechanics

- **Lair Actions**: toggle it on, then pick a **LAIR OWNER** from the combatant search (combatants whose stat block actually has lair actions are marked with a ★). Without an owner, the runner won't show the lair card. In the runner, the owner's lair actions appear at initiative 20 each round.
- **Legendary Actions**: no toggle needed. Any combatant whose monster entry has legendary actions automatically gets a pool the runner manages during the fight.

### Loot

- Linked vault items, each with quantity **+**/**−** and **Give to…** (free to grab, Need or Greed, the party stash or one hero).
- Currency pools: a label (placeholder "Label (e.g. Iron Chest)…") plus an amount for each of the campaign's coins, and **Give coins…** to split the pool between the party, leave it as one pile for the first to take, or give it to one hero (disabled while every coin value is 0).

Use **Add loot item…** or **Add currency pool** to add either.

### Traps & Hazards

Use **Add trap or hazard…** to link entries from your Dungeon Craft trap list. Each linked trap shows its quantity and can be removed; clicking a trap's name opens a preview of its trigger, save DC, and damage. Linked traps also count toward the Difficulty Analysis below and appear as chips above the runner's initiative list during the fight.

### Battlefield Setup

**Battlefield Setup** lets you place enemy and NPC tokens on the battle map before the fight starts, so it opens already arranged rather than as a pile of unplaced tokens. It only becomes usable once the encounter's location has a battle map Grimoire can draw: either its own calibrated map, or (for a room) a calibrated map on its parent site. If it isn't ready yet, the panel tells you why (e.g. "This room's map isn't calibrated yet: calibrate it to enable placement.") instead of showing the canvas.

Once ready: drag any combatant's token to a cell on the map. Positions are saved with the encounter and used to seed the runner's starting layout for that combatant when combat begins. Party member tokens aren't pre-placed here: they're placed automatically into the encounter's room when the fight starts.

### Difficulty Analysis

Calculated live as you add combatants, and shown again on the read-only sheet:

1. Raw XP summed from every enemy's CR.
2. A count multiplier (1×–4×) based on how many enemies there are, adjusted up if the party has fewer than 3 members or down if it has more than 5.
3. Ally XP subtracted, at its own multiplier.
4. Trap/hazard XP added flat.
5. Net XP compared against the party's per-level thresholds.

Labels: **Trivial / Easy / Medium / Hard / Deadly / Legendary**, with a threshold bar and an enemy-by-enemy XP breakdown.

**Advise on difficulty** (in the buttons at the top of the encounter, on a 5e campaign) opens the Familiar's difficulty card with this encounter's enemy creatures and the campaign's party. It shows the word, the XP working and a budget bar with the Easy, Medium, Hard and Deadly marks. Use it to try "what if": change the heroes' levels, add or remove heroes, add creatures or change their counts. It is free, asks no AI, and changes nothing in the party or the encounter. It counts creatures and heroes only; allies, companions and traps count in the **Difficulty** section of the encounter. Opened from the Familiar's shelf (**Advise**, then **Encounter difficulty**) it starts with no creatures.

## Generating an encounter with AI

Click **Generate** on the Encounters list (not inside the builder itself) to open the Familiar on the right with an encounter card. The button appears when your campaign is set to **Everything** in **Campaign Settings → AI**, and each generation needs enough credits to cover the cost. Below Everything the list shows **Roll** instead: it opens a Wilderness encounter card that rolls a situation from the habitat of the place the party is in (or one you pick on the card), free. When the roll names a creature from your Bestiary, **Start this as an encounter** makes the encounter with that creature and a How many you can change; otherwise **Copy** keeps the text.

1. Describe the fight in **What to make**: e.g. "Goblin ambush on the forest road, levels 3–5, a betrayal mid-fight".
2. Pick a **Difficulty**: **Auto**, **Easy**, **Medium**, **Hard**, or **Deadly**.
3. Click the gilt button. The card shows the price first.

Grimoire builds the encounter from your own campaign: your party's levels and classes, and a candidate list of monsters drawn from your homebrew and whichever sourcebooks you've enabled under Monster Sources (see [Bestiary: Overview](#bestiary-overview)), never from a payload you'd have to trust blind.

Some creature names exist in more than one of your enabled sourcebooks with different stat blocks. When that happens, the row gets its own **Version** picker so you can see and change which stat block will actually be used, with a note explaining why. A creature the AI named that isn't in your Bestiary at all is listed separately under "Not in your Bestiary: add these manually" rather than silently dropped or faked.

Click **Create Encounter** and then **Open Encounter →** to jump straight into the editor: a generated encounter is meant to be treated as a draft, not a finished, ready-to-run fight.

## What your players see

Nothing. The builder is entirely DM-side; nothing here reaches a player until you run the encounter live: see [Encounter Runner](#encounter-runner).

## Tips

> A monster or trap picker here only shows creatures/traps scoped to General or your active campaign: the same rule as the Bestiary list. A combatant already on the roster still resolves correctly even if you later re-scope its source monster elsewhere.

- The Encounters list has a **Search encounters…** box, a quest filter (**All quests**, **Unassigned**, or one quest) and an **Active**/**All** toggle that hides or shows encounters you marked done: use them if your list is getting long.
- The AI generator's Difficulty control doesn't offer "Legendary": that label can only appear on the calculated difficulty badge once the roster is actually built.

## Related

- [Bestiary: Overview](#bestiary-overview)
- [Creating Custom Monsters](#creating-custom-monsters)
- [Encounter Runner](#encounter-runner)
- [Encounter Map: Battle Map & Fog of War](#encounter-map-battle-map-fog-of-war)
