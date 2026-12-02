# Reading a feature's passive rule (#1305 wave 2)

Library class features and species traits state their rules in prose. The rule engine can only apply a rule that is
data: `mechanics.passive`, a list of effects in the shapes of `src/systems/dnd5e/engine/effects.types.ts`. This pass
reads each row and writes down what the row does to a number **simply by being held**.

**You do one reading.** It is used only where a second, independent reading agrees with it exactly, and where both
pass `scripts/features/curatedPassives.ts`. A wrong effect changes someone's character sheet; leaving a rule out costs
nothing that is not already the case. When in doubt, leave it out.

## The one rule

**The row's own `text` is the only authority.** Not what you remember of the feature, not another edition, not a
wiki. Two rows with the same name in different books can say different things; read each on its own.

## What you write

One JSON object, row `id` to entry:

```json
{
  "0b1c…": {
    "verdict": "effects",
    "passive": [{ "kind": "sense", "sense": "darkvision", "feet": 60 }],
    "evidence": "You can see in dim light within 60 feet of you as if it were bright light",
    "unsaid": null
  }
}
```

- **`verdict`**
  - `effects`: the row does at least one thing below to a number while held, and `passive` lists every such thing
    the shapes can say.
  - `none`: it does nothing of the kind. Flavour, an action or bonus action or reaction you choose to take, uses per
    rest, a spell, a choice, a proficiency, a language, an ability score increase, a damage die added to a hit.
  - `not_simple`: it does change a number while held, but none of it fits the shapes truthfully.
- **`passive`**: only with `effects`. Omit (or `[]`) otherwise.
- **`evidence`**: one sentence copied **exactly, character for character** from `text`, the one the effects rest
  on. The check fails an entry whose evidence is not found in the text.
- **`unsaid`**: optional. A passive rule the text states that you could not say (no magical sleep, sunlight
  sensitivity, "can't be surprised"). It stays prose; it is not compared.

## The shapes you may use

Only these kinds. Every field name and word below is exact; anything else fails the check.

| kind | shape | example |
| --- | --- | --- |
| `sense` | `{ "kind": "sense", "sense": "darkvision" \| "blindsight" \| "tremorsense" \| "truesight", "feet": N }` | Darkvision 60 ft |
| `speed` | `{ "kind": "speed", "mode": "walk" \| "fly" \| "swim" \| "climb" \| "burrow" \| "all", "op": "add" \| "multiply" \| "cap" \| "as_walk", "value": [Amount] }` | +10 ft walking: `op add, value [{flat 10}]`; "climb speed equal to your walking speed": `mode climb, op as_walk, value []` |
| `armor_speed_exempt` | `{ "kind": "armor_speed_exempt" }` | "Your speed is not reduced by wearing heavy armor" |
| `size` | `{ "kind": "size", "purpose": "carry", "steps": 1 }` | Powerful Build |
| `defense` | `{ "kind": "defense", "level": "resistance" \| "immunity" \| "vulnerability", "damage_types": ["fire"], "unless"?: ["magical"], "except"?: [...] }` | resistance to all damage but psychic: `damage_types ["all"], except ["psychic"]` |
| `condition_immunity` | `{ "kind": "condition_immunity", "conditions": ["Poisoned"] }` | immune to the poisoned condition |
| `d20_mode` | `{ "kind": "d20_mode", "test": D20Test, "mode": "advantage" \| "disadvantage" }` | advantage on saves against being Frightened |
| `d20_bonus` | `{ "kind": "d20_bonus", "test": D20Test, "add": [Amount] }` | +1 to saving throws |
| `d20_floor` | `{ "kind": "d20_floor", "test": D20Test, "min_die": 10 }` | treat a d20 roll of 9 or lower as a 10 |
| `ac_base` | `{ "kind": "ac_base", "label": "<row name>", "base": 13, "add": [Amount], "allows_shield": true }` + `when` | "While you aren't wearing armor, your AC equals 13 + your Dexterity modifier" with `"when": { "armor": "none" }` |
| `ac_bonus` | `{ "kind": "ac_bonus", "add": [Amount] }` | +1 AC while wearing armour: `"when": { "armor": "any" }` |
| `ac_floor` | `{ "kind": "ac_floor", "value": 16 }` | "your AC can't be less than 16" |
| `armor_restriction` | `{ "kind": "armor_restriction", "forbids": ["light", "medium", "heavy", "shield"] }` | "you can't wear armor" |
| `hp_max` | `{ "kind": "hp_max", "add": [Amount] }` | +1 per level: `[{ "kind": "level", "of": "character" }]` |
| `attacks_per_action` | `{ "kind": "attacks_per_action", "count": { "5": 2 } }` | Extra Attack (two attacks from the level that grants it) |
| `crit_range` | `{ "kind": "crit_range", "from": 19, "with"?: ["weapon"] }` | "Your weapon attacks score a critical hit on a roll of 19 or 20" |

**Amount** (a list is summed): `{ "kind": "flat", "value": 2 }`, `{ "kind": "ability", "ability": "dex" }`,
`{ "kind": "proficiency" }` (`"multiplier": 0.5` for half), `{ "kind": "level", "of": "class" | "character", "per"?: 1 }`.
"Per level in this class" is `of: "class"`; "per level" with no class named, on a species trait, is `of: "character"`.

**D20Test** (a part left out means any):
- `{ "roll": "any" }`
- `{ "roll": "attack", "delivery"?: "melee" | "ranged", "with"?: "weapon" | "spell" | "unarmed" }`
- `{ "roll": "check", "abilities"?: ["str"], "skills"?: ["perception"] }` (skill keys are snake_case:
  `sleight_of_hand`, `animal_handling`)
- `{ "roll": "save", "abilities"?: ["wis"], "against"?: [...] }`. `against` names what the save resists, in exactly these words: a
  condition (`"Charmed"`, `"Frightened"`, `"Poisoned"`, `"Paralyzed"`, `"Stunned"`, `"Blinded"`, `"Deafened"`,
  `"Grappled"`, `"Incapacitated"`, `"Invisible"`, `"Petrified"`, `"Prone"`, `"Restrained"`, `"Unconscious"`,
  `"Exhaustion"`), a damage type (`"poison"`, `"fire"`, …) or `"magic"` (spells and other magical effects).
  "Saving throws against poison" is `["poison", "Poisoned"]`.
- `{ "roll": "initiative" }`, `{ "roll": "death_save" }`, `{ "roll": "concentration" }`

**`when`** (optional, on any effect; every part must hold): `"armor": "none" | "light" | "medium" | "heavy" |
"not_heavy" | "light_or_none" | "any"`, `"shield": true | false`, `"condition": "Prone"` (on the bearer),
`"toggle": "<key>"` for a state switched on by a feature. Only the toggle keys listed with your batch exist (Rage is
`"rage"`): "while raging you have resistance to …" is `"when": { "toggle": "rage" }`. A state with no toggle key
(in sunlight, while wild shaped, while concentrating, "while you are not incapacitated") cannot be said: put it in
`unsaid`.

## Rules that are easy to get wrong

1. **Held, not used.** "As an action / bonus action / reaction you can…", "once per long rest", "you can choose to…"
   are not passive. A feature whose whole rule is an action is `none`. Rage itself is a toggle someone switches; its
   effects "while raging" are passive with `when.toggle`.
2. **Only what holding the feature does to the bearer's own numbers** (and, with `"side": "against"`, rolls made
   against the bearer: "attack rolls against you have disadvantage" is `d20_mode` on `{ "roll": "attack" }` with
   `"side": "against"`). What it does to someone else is not passive.
3. **The species row already holds its speeds and size** (`species.speed`, `species.size` in your batch). A trait that
   only states the base speed ("Your base walking speed is 30 feet", "You have a flying speed of 30 feet") restates
   them: `none`. A trait that changes a speed by an amount, or limits one ("you can't fly while wearing medium or heavy
   armor": two effects, `speed` `fly` `cap` `[{flat 0}]` with `when.armor` `"medium"` and again `"heavy"`), is written.
4. **Proficiencies are not passive effects here.** "You have proficiency in X" is `none`. "Add double your proficiency
   bonus" (expertise) is `none`. "Add half your proficiency bonus to checks you are not proficient in" is
   `d20_bonus` on `{ "roll": "check", "unproficient_only": true }` with `[{ "kind": "proficiency", "multiplier": 0.5 }]`.
5. **A feature gained at a level gives its effect from that level**; you do not need to say the level, the feature
   row is only held from then on. Write a scaling number with `by_level` only if the text gives a table of levels
   (`{ "kind": "by_level", "values": { "3": 10, "9": 15 } }`, levels in the granting class).
6. **Advantage on "saving throws against spells"** is `against: ["magic"]`. "Against being charmed" is
   `["Charmed"]`. "Against disease" names no condition or damage type: `unsaid`.
7. **Do not invent precision.** "Resistant to damage from traps" has no damage type: `unsaid`.

Write the file as valid JSON with every row of your batch present, nothing else in it.
