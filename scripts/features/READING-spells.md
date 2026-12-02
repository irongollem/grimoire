# Reading the spells a feature gives (#1305 wave 4)

Many library class features and species traits give a character named spells ("You know the *thaumaturgy* cantrip",
"Starting at 3rd level, you can cast *misty step* once with this trait"), but carry no `mechanics.grants.spells`, so the
character never gets them. This pass reads each row and lists the spells it gives outright.

**You do one reading.** It is used only where a second, independent reading agrees with it exactly, and where both pass
`scripts/features/curatedSpells.ts`. When in doubt, leave it out.

## The one rule

**The row's own `text` is the only authority.** Not what you remember of the feature, not another edition.

## What you write

One JSON object, row `id` to entry:

```json
{
  "0b1c…": {
    "verdict": "spells",
    "spells": [
      { "name": "Thaumaturgy" },
      { "name": "Hellish Rebuke", "level": 3, "free_cast": { "uses": 1, "resets_on": "long_rest" } }
    ],
    "evidence": "You know the thaumaturgy cantrip.",
    "unsaid": null
  }
}
```

- **`verdict`**
  - `spells`: the row gives one or more named spells outright, and `spells` lists every one.
  - `none`: it gives no named spell. That includes: a choice ("one cantrip of your choice from the wizard spell list",
    "choose one of the following spells"), a spellcasting feature or spell slots, a spell list the character prepares
    from (domain or oath spells tables), a feature that only changes how a spell works, and a spell a creature other than
    you casts.
  - `not_simple`: it gives named spells, but these fields cannot say how truthfully (the spell depends on a choice made
    elsewhere, such as a lineage or element picked with the feature; a spell cast only as part of another action).
- **`spells`**: only with `spells`. Each:
  - `name`: the spell's name as the text writes it ("Misty Step", "Speak with Animals"). It is matched to the library
    spell of the row's edition by name; a misspelt or invented name fails the check.
  - `level` (optional): the level from which the row gives this spell when the text says one ("Starting at 3rd level",
    "When you reach 5th level"). For a class feature it is the level in that class; for a species trait, the character's
    level. Leave it out when the spell comes with the feature itself.
  - `casting_ability` (optional): `"int"`, `"wis"` or `"cha"`, only when the text names the ability for these spells
    ("Charisma is your spellcasting ability for these spells"). When it names a choice ("Intelligence, Wisdom, or Charisma
    (choose when you select this race)"), leave it out and put the choice in `unsaid`.
  - `free_cast` (optional): `{ "uses": 1, "resets_on": "long_rest" }` when the text lets you cast the spell a number of
    times without a spell slot and says when that returns ("once with this trait and regain the ability to do so when you
    finish a long rest"). `"short_rest"` for "a short or long rest". A cantrip never has one.
- **`evidence`**: one sentence that gives the spells, copied **exactly, character for character** from `text`.
- **`unsaid`**: optional; what the text says about these spells that the fields cannot (a choice of ability, "you can
  also cast it using any spell slots you have", a component it needs no longer).

Write the file as valid JSON with every row of your batch present, nothing else in it.
