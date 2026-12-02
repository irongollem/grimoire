# Reading a magic item's passive rule (#1305 wave 6a)

Read `READING.md` first: everything there holds for items (the one rule, the shapes, `evidence`, `unsaid`, when in
doubt leave it out). This page adds only what is different about an item.

## The gate on every effect

An item works only while it is worn or held, and only while attuned when it asks for attunement. **Every effect you
write carries a `when` that says so**, or the check fails it:

- the row's `attunement` is `true`: `"when": { "attuned": true }` (plus any other part the text needs, such as
  `"armor": "none"`);
- the row's `attunement` is `false`: `"when": { "equipped": true }`.

Cloak of Protection, for example: `ac_bonus` `[{flat 1}]` and `d20_bonus` on `{ "roll": "save" }` `[{flat 1}]`, each
with `"when": { "attuned": true }`.

## Not for this wave: `unsaid`, and `none` when nothing else is left

- **An ability score set or raised** ("your Constitution score is 19 while you wear this amulet", "+2 to your Strength
  score"): there is no shape for it yet. Put it in `unsaid`.
- **Charges, and spells cast from the item** ("it has 7 charges", "you can expend 1 charge to cast fireball"): not
  passive. A row that does only that is `none`.
- **What happens when you use it** (an action, a command word, once per day): not passive.
- **A curse** that the wearer cannot know or end: `not_simple`.

## Things items often say

- "+1 bonus to AC" (`ac_bonus`), "+1 bonus to saving throws" (`d20_bonus` on `{ "roll": "save" }`), "+1 to attack
  rolls made with spells" (`d20_bonus` on `{ "roll": "attack", "with": "spell" }`; a spell save DC is not something
  these shapes say, so it goes in `unsaid`).
- "You have resistance to fire damage" (`defense`), "you can't be charmed" (`condition_immunity` `["Charmed"]`),
  "darkvision out to 60 feet" (`sense`), "your walking speed becomes 30 feet" is not an `add`: `unsaid` (no shape sets a
  speed), but "your walking speed increases by 10 feet" is `speed` `walk` `add` `[{flat 10}]`.
- "Advantage on Stealth checks" (`d20_mode` on `{ "roll": "check", "skills": ["stealth"] }`).
- An item's own name and type are in the row's `name` after the dash ("Cloak of Elvenkind — wondrous_item, uncommon").
