---
title: Custom Rule Trackers
section: Reliquary
section_order: 12
order: 2
summary: Attach a tracker, such as corruption, sanity or honour, to a house rule so the table can see and adjust it.
keywords: tracker, track, sanity, corruption, hunger, madness, honour, counter, pool, buttons, dm buttons, tracks, tracker buttons, custom rule, level, points, pool, dc, saving throw, speed penalty, character sheet, player
---

A **Tracker** is an optional bolt-on for a custom rule that follows a value over time for each character: corruption, sanity, hunger, honour. Add it from the **Tracker** section of the rule editor (**Reliquary → Custom Rules**, then **New Rule**, or open a rule and press **Edit**). Click **Add Tracker** to attach one, or **Remove** to drop it, and press **Save Rule**. When you attach a tracker, it appears on each player's character sheet automatically: players interact with it directly, and the values are stored per-character.

## When to use a tracker

Use trackers for homebrew mechanics that require persistent tracking:

- **Corruption**: a 0–10 points pool that grows when characters use dark magic.
- **Exhaustion variant**: a named-level system with mechanical consequences at each tier.
- **Honour**: a named-level social standing mechanic.
- **Essence**: a numeric pool that fuels a homebrew class or faction ability.
- **Madness**: escalating tiers with different gameplay effects.

## Building a tracker

- **Track Label**: the name shown everywhere the tracker appears (e.g. "Corruption", "Sanity").
- **Type**: **Level** (named states) or **Points** (a numeric pool).
- **Min Value** / **Max Value**: the range the tracker's value is clamped to.
- **Starting Value**: where a character with no recorded value yet starts. Leave it blank to start at Min, or set it to anywhere within the range, e.g. a Lucidity track running 0 to 10 where every character starts at 8.

### Points

A numeric value within the min–max range. Examples: Corruption 0–100, Favour 0–20, Wounds 0–6. No further configuration beyond the range and its buttons (below).

### Level

A set of named states: the character is always in exactly one level, determined by where the current value falls. Examples: Sanity (Composed → Unsettled → Disturbed → Broken → Shattered) or Reputation (Unknown → Known → Respected → Renowned → Legendary).

Click **Add Level** for each state. Every level has:

- **VAL**: a number, or an ability code (STR/DEX/CON/INT/WIS/CHA) if you want the threshold to scale with the character's modifier in that ability.
- **Level name**.
- **Colour**: Green, Yellow, Orange, Red, Blue or Purple for the badge shown on the character sheet, or "no color".
- **Effects**: what the level does to the character, built with the same effect editor a feature uses. Press **Add an effect to this level** and pick what it does: advantage or disadvantage on checks, saves or attacks, a bonus or a penalty to a roll, a change to Speed or Armor Class or hit point maximum, a condition such as Exhaustion, a saving throw the character is asked for at a rest, or a **Note** for a reminder the rules cannot act on. A DC can add the tracker's own value (the **tracker** amount), so a save gets harder as the track rises.

### Rests

Under **Rests**, set how much a **long rest** or a **short rest** changes each character's value, for example -1 on a long rest for a Cold track that warms up overnight. Leave a field blank for no change. The value never leaves the min and max.

## Tracker Buttons

Click **Add Button** to give the tracker one-click adjustments. Each button has:

- **Label**: the button text (e.g. "Add Corruption", "Cleanse").
- **Mode**: **Δ** (change the current value by an amount) or **=** (snap to an exact value).
- A value field matching the chosen mode.
- **Players**: check this to also show the button in the player's own portal; leave it unchecked to keep the button DM-only.

## How trackers appear to players

Once you save a rule with a tracker, a **Tracks** widget appears on every player's character sheet. It shows the tracker's label, the current level badge (Level type) or a numeric bar (Points type), and what the level does as small lines of text underneath. Any button you marked **Players** appears there too, so the player can apply it themselves; buttons you left DM-only don't. You see the same tracker and its full button set on the dashboard, in the party widget and in a **Rule tracker** widget you can add for a single rule.

## What tracker effects do

A level's effects are real. While a character is at that level, its effects join the rest of what the character holds, so they reach every place the character is judged:

- **Rolls**: disadvantage or a bonus on the sheet's check, save and attack buttons, in the encounter runner, in the AI table and in fights the server plays. The roll prompt names the rule beside the change, as "Disadvantage: Cold: Frozen".
- **Numbers**: Speed, Armor Class and hit point maximum on the sheet, the party tracker and in fights.
- **Conditions**: an Exhaustion level a rule gives counts as that level of Exhaustion for the character's rolls, Speed and (2014) hit point maximum. It is not written on the character's condition list, so it goes away when the track falls.
- **Saves at a rest**: a saving throw effect set to a rest pops up **This rest calls for a save** after the rest. Each save shows its DC (a tracker amount included) and a **Roll** button that rolls it as the character's own save, with its modifiers and any advantage or disadvantage. It tells you if it passed. What a failure does is shown as text and is for you and the player to apply.

A rule you keep hidden from players still applies to their rolls. They see "A rule at this table" as the source, never its name or its notes.

The level a character stands at moves when a button is pressed or a rest changes the value, and every open screen follows within a moment.

## Combining trackers with rule text

A well-designed custom rule page pairs the tracker with descriptive rule text explaining what each level means, what causes the tracker to change, and what players should do about it. The rule body (rich text) is the narrative; the tracker is the mechanical implementation.

Example rule: "**Corruption**: Using necromancy outside a sanctioned ritual adds 1 Corruption point. At 5+ Corruption, the character is visibly marked. At 10, they undergo a dark transformation (see the Corruption table)." The tracker makes this trackable: the DM adds +1 Corruption via the button, the character sheet shows the current level and its reminder text, and the table applies the described effects from there.

## Related

- [Reliquary: Overview](#reliquary-overview)
- [Custom Rules (House Rules)](#custom-rules-house-rules)
