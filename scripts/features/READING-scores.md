# Reading an item that sets or raises an ability score (#1305 wave 6b)

Read `READING.md` and `READING-items.md` first: the one rule, `evidence`, `unsaid` and the gate on every effect
(`"when": { "attuned": true }` when the row's `attunement` is true, else `"when": { "equipped": true }`) all hold. This
pass writes **only** `ability_score` effects; anything else the item does was read in wave 6a and stays out of this file.

## The shape

`{ "kind": "ability_score", "ability": "con", "op": "at_least", "value": 19, "when": { "attuned": true } }`

- `ability`: `"str"`, `"dex"`, `"con"`, `"int"`, `"wis"` or `"cha"`.
- `op`:
  - `"at_least"`: the score **is** N while the item works, and the item does nothing if the score is already N or
    higher ("Your Constitution score is 19 while you wear this amulet. It has no effect on you if your Constitution is
    already 19 or higher."). No `max`.
  - `"add"`: the score **rises** by N while the item works ("your Wisdom score increases by 2, to a maximum of 20").
    Give `max` when the text names one.
- `value`: the number the text gives, 1 to 30.

## `verdict`

- `effects`: the item sets or raises a score **while it is worn, held or attuned** (belts, Amulet of Health, Gauntlets
  of Ogre Power, Headband of Intellect, Ioun stones, a weapon "while you hold it").
- `none`:
  - **Once, when it is used**: a manual or tome that raises a score permanently when read ("your Strength score
    increases by 2, as does your maximum for that score"). That is not something the item does while held.
  - **For a while, once consumed**: a potion ("your Strength score changes to 21 for 1 hour"). It is not worn.
  - The text names a score only in passing (a requirement to use it, a check it calls for).
- `not_simple`: the score it gives depends on something these fields cannot say (a choice made later, a curse, a score
  that changes over time).

An Ioun stone orbits your head while attuned, and is never worn in a slot: `"when": { "attuned": true, "equipped": false }`
(without `"equipped": false` an effect counts only while the item is equipped, `gearEffects` in src/rules/armorClass.ts).

Write the file as valid JSON with every row of your batch present, nothing else in it.
