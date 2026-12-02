# Reading a magic item's charges (#1403)

Read `READING.md` first: the one rule (the row's `text` is the only authority), `evidence` copied word for word, `unsaid`,
and "when in doubt, leave it out" all hold. This pass writes what an item's **charges** are: how many it holds, when they
come back, and which spells it casts for how many.

## What you write

```json
{
  "srd_srd_wand_of_fireballs": {
    "verdict": "charges",
    "charges": {
      "max": 7,
      "recharge": { "when": "dawn", "regain": "1d6+1", "destroy_on_last": true },
      "spells": [{ "name": "Fireball", "cost": 1, "level": 3 }]
    },
    "evidence": "This wand has 7 charges.",
    "unsaid": "Each charge beyond the first raises the spell's level by one."
  }
}
```

- **`verdict`**
  - `charges`: the item has a number of charges of its own, stated in the text.
  - `none`: it has none. "Charges" in another sense (a creature charges, a "charge" attack), ammunition, or a number of
    uses that is not called charges ("once per day") is `none`.
  - `not_simple`: it has charges, but their number depends on something these fields cannot say ("charges equal to your
    level", a number rolled when the item is found that the text does not fix).
- **`charges.max`**: the number the text gives ("This staff has 10 charges"). A whole number.
- **`charges.recharge`** (leave out if the text says they never return):
  - `when`: `"dawn"` ("daily at dawn"), `"dusk"`, `"short_rest"` ("when you finish a short or long rest"), `"long_rest"`
    ("when you finish a long rest"). "Daily" or "each day" with no time named is `"dawn"`.
  - `regain`: the dice or number the text gives ("1d6 + 1" is `"1d6+1"`, "1d3" is `"1d3"`, "3" is `"3"`), or `"all"`
    ("regains all expended charges").
  - `destroy_on_last: true` only when the text says that expending the last charge can destroy the item ("If you expend
    the wand's last charge, roll a d20. On a 1, the wand crumbles into ashes").
- **`charges.spells`** (leave out if it casts none): each spell the item lets you cast **by spending charges**:
  - `name`: the spell's name as the text writes it. It is matched to the library spell of the item's edition; a
    misspelt or invented name fails the check.
  - `cost`: how many charges one casting spends. "Expend 1 or more of its charges to cast fireball (3rd level) ... the
    spell's level increases by 1 for each charge beyond the first" is `cost: 1, level: 3`, with the extra charges in
    `unsaid`.
  - `upcast`: write `"upcast": true` when the text says each extra charge raises the level ("you can increase the spell
    slot level by one for each additional charge you expend", "the spell's level increases by 1 for each charge beyond the
    first"). Leave it out otherwise.
  - `level`: the level it is cast at when the text names one ("cure wounds (5th level)"), else leave it out.
  - A spell cast **without** spending a charge ("you can cast light from the staff at will") is not listed here; put it
    in `unsaid`.
- **`evidence`**: the sentence that gives the number of charges, copied **exactly** from `text`.

Write the file as valid JSON with every row of your batch present, nothing else in it.
