---
title: Creating Custom Monsters
section: Encounters & Bestiary
section_order: 5
order: 1
summary: Build a full D&D 5e stat block by hand, or generate one with AI.
keywords: monster, create, new monster, stat block, builder, custom, customize, edit, cr, hp, ac, actions, legendary, lair, spellcasting, generator, ai, scope, duplicate, copy, portrait, cutout, tags, scriptorium, how it fights, tactics
---

Use the Monster Builder to write your own creature, or to tweak an existing one. It is a full D&D 5e stat block editor, from ability scores to legendary actions, with roll buttons wired up for the Encounter Runner. Open it by clicking **New Monster** in the Bestiary toolbar (**Compendium → Bestiary**), or by opening any custom monster and clicking **Edit**.

## How do I start from an existing monster?

Open a shared (SRD or sourcebook) monster and click **Customize** to get your own editable copy. For one of your own monsters, use **Duplicate** (see below). Either way you can then change anything.

## Key ideas

| Term | Meaning |
| --- | --- |
| **Scope** | Whether this monster is available in every campaign you run, or only the active one. |
| **Legendary action pool** | A budget of actions (5e default: 3) the runner automatically gives a legendary creature each round, spent by cost parsed from the action's name. |
| **Lair actions** | A list on the stat block that only does anything once you also enable lair actions on an *encounter* (see [Encounter Builder](#encounter-builder)). |
| **Frequency groups** | How a monster's spell list is organized: At Will, 3/Day, 2/Day, 1/Day, or a standard spell-slot level. |

## Basic identity

- **Name**: required.
- **Type**: the standard D&D creature type.
- **Size**: Tiny through Gargantuan.
- **Alignment**.
- **Source**: freeform attribution text.
- **Scope**: a two-option control: **General · all campaigns**, or **Campaign · *{campaign name}***.
- **Habitat**: freeform text describing where the creature lives.
- **Lair Location**: an optional link to an Atlas location; pick it from the combobox to mark that place as this monster's lair.
- **Portrait**: upload an image and set its focal point. A **Picture** / **Cutout** switch lets you also keep a transparent cutout of the creature (used for tokens and minis).
- **Tags**: free tags under the portrait, handy for finding monsters later.
- **Description**: rich-text lore, habitat and flavour at the bottom of the page.

## Combat statistics

- **Challenge Rating (CR)**: supports fractional values (1/8, 1/4, 1/2) as well as whole numbers.
- **Armor Class**.
- **Hit Points**: a fixed number or a dice expression (e.g. `12d8 + 36`).
- **Proficiency Bonus**.
- **Initiative**: leave blank to use the creature's DEX modifier; set a number here only to override it with a fixed 2024-style initiative bonus.
- **Speed**: walk, fly, swim, burrow, and climb, each independently.

**Advise on CR** (a button in the editor, near the top on a computer and beside the Stat Block heading on a phone) opens the Monster CR card in the Familiar. It starts from this monster's armor class and hit points; you add the damage it deals in a round (every attack of its turn landing) and either its attack bonus or its save DC. The card shows a challenge rating with its working, the XP and the proficiency bonus that rating carries, and **Apply to monster** puts the rating in the Challenge Rating field. It is an estimate, not a ruling: traits such as resistances, regeneration or legendary actions are not counted, so real monsters often land a rating higher. It costs nothing and does not use AI. The same card is in the Familiar's Advise shelf for a creature you have not built yet.

## Ability scores

Enter STR, DEX, CON, INT, WIS, and CHA. Modifiers are computed automatically.

## Proficiencies, senses & damage

- **Saving Throws** and **Skills**: proficiencies with their own bonus.
- **Damage Vulnerabilities**, **Damage Resistances**, **Damage Immunities**: per damage type.
- **Condition Immunities**.
- **Senses**: darkvision, tremorsense, blindsight, and so on.
- **Languages**.

## Traits, actions & reactions

Special Abilities, Actions, Bonus Actions, and Reactions are each a list of named entries: a **Name** and a rich-text **Description**.

Write attack and damage text in standard 5e notation, e.g. `+5 to hit, reach 5 ft., one target. Hit: 7 (1d8+3) piercing damage`. The Encounter Runner parses this to produce clickable attack and damage roll buttons during combat. Free-form phrasing won't parse.

## Legendary and lair mechanics

- **Legendary Resistance**: how many uses per day this creature has.
- **Legendary Actions**: a list of named entries. Give an action a name like "Costs 2 Actions" and the runner reads that cost automatically. As soon as a monster has any legendary actions, the runner gives it a pool of 3 each round (5e default) with no separate toggle, and refills the pool at the start of its turn.
- **Lair Actions**: a list of named entries. They only fire in the runner once an *encounter* has lair actions enabled and this monster is set as the lair owner there, see [Encounter Builder](#encounter-builder).

## How it fights

The **How it fights** section tells the app how this creature plays its turn when the app runs it for you (for example in a solo or AI-run fight). Every field starts on **Automatic**, which reads the stat block, and you only change what you disagree with.

- **Role**: Brute, Skirmisher, Artillery, Controller, Leader or Lurker. Automatic picks from the stat block (ranged attacks only, spellcasting or saving-throw actions, a Stealth skill, a speed of 40 ft. or more). Leader is never picked automatically.
- **Goes for**: who it attacks first (the nearest, the most wounded, spellcasters, or the lowest armor).
- **Cover**: whether it ignores cover, takes it when it is cheap, or fights from it.
- **When it is losing**: when it breaks and what it does then (fights to the death, flees, or surrenders at a quarter or half of its hit points). On Automatic, undead, constructs, oozes and plants never break, and neither does a mindless creature (Intelligence 2 or less) unless it is a beast or a monstrosity: an animal runs when it is badly hurt.
- **Its note**: one line in your own words, such as "Guards the door and never leaves it". Unless the campaign is set to **No AI**, the app will not pick a turn that goes against it.

How clever a creature is comes from its Intelligence: 3 or less acts on instinct, 4 to 7 is simple, 8 to 11 is trained (it can also Dodge and Disengage), and 12 or more is tactical (it can also Hide). The section names the tier under the fields and follows the stat block as you edit it. NPCs with a stat block have the same section.

## Spellcasting

Enable the Spellcasting section to set a spellcasting ability (INT, WIS, or CHA), a Spell Save DC, a Spell Attack Bonus, and a spell list organized by frequency group (At Will, 3/Day, 2/Day, 1/Day, or a standard slot level).

## Generating a monster with AI

1. Click **Generate**, in the Bestiary toolbar or inside the Monster Builder itself.
2. The Familiar opens on the right with a monster card. Describe the creature in **What to make**. Optionally set a **Challenge Rating**, **Monster Type** and **Size**. Leave the portrait art switch on if you want a picture too.
3. Grimoire returns a full stat block you can save as-is or keep editing.

This needs the active campaign set to **Everything** in **Campaign Settings → AI** and enough credits to cover the cost. Otherwise only **New Blank Monster** is offered.

When it's available, the card shows its cost in credits before you confirm.

## Duplicating and copying a monster

- **Duplicate** (on the monster's own page) makes an independent copy in the same campaign.
- **Send to…** on a monster's page opens a small menu with **Send to Scriptorium** (turns the stat block into a book page you can print) and **Copy to campaign…** (copies the monster into another campaign you DM). You can also copy several at once: click **Select** in the Bestiary toolbar, tick monsters, and use the bulk action bar.

## Tips

> Shared monsters (SRD or library) can't be edited directly; their Edit button doesn't appear at all. Duplicate one, or start fresh, to make your own version.

- Roll buttons in the Encounter Runner depend entirely on the standard-notation text described above: a description that doesn't follow that pattern still displays fine, it just won't get a roll button.
- Re-scoping a monster only changes who can find it in pickers from then on; encounters, loot tables and quests that already reference it keep working.

## Related

- [Bestiary: Overview](#bestiary-overview)
- [Monster Discovery](#monster-discovery)
- [Encounter Builder](#encounter-builder)
- [AI Generation & Credits](#ai-generation-credits)
