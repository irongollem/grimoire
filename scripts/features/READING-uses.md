# Reading a feature's limited uses (#1305 wave 3)

Many library class features and species traits say how often they can be used ("once per long rest", "a number of
times equal to your proficiency bonus"), but carry no `mechanics.uses`, so the sheet shows no pips to spend and a rest
restores nothing. This pass reads each row and writes down its limit.

**You do one reading.** It is used only where a second, independent reading agrees with it exactly, and where both
pass `scripts/features/curatedUses.ts`. When in doubt, leave it out: a missing limit is what the sheet has today.

## The one rule

**The row's own `text` is the only authority.** Not what you remember of the feature, not another edition.

## What you write

One JSON object, row `id` to entry:

```json
{
  "0b1c…": {
    "verdict": "uses",
    "uses": { "amount": { "kind": "fixed", "value": 1 }, "recharge": "long", "pool": false },
    "activation": "action",
    "evidence": "Once you use this trait, you can't use it again until you finish a long rest.",
    "unsaid": null
  }
}
```

- **`verdict`**
  - `uses`: the row itself can be used a limited number of times, and `uses` says how many and when they return.
  - `none`: it has no limit of its own. That includes everything in "Not a limit of the row's own" below.
  - `not_simple`: it has a limit the shapes cannot say truthfully.
- **`uses`**: only with `uses`. You do **not** write a `key` or `label`: they come from the row's name.
- **`activation`**: optional; how the row is used when the text says so: `"action"`, `"bonus_action"`, `"reaction"`,
  or `"special"` (anything else: no action, part of another action, on a trigger that is not a reaction). Your batch
  shows `activation` where the row already has one; then leave yours out, it is ignored.
- **`evidence`**: the sentence that states the limit, copied **exactly, character for character** from `text`.
- **`unsaid`**: optional, what the limit's wording says that the shapes cannot (a choice of recharge, a cost).

## The `uses` shape

```
{ "amount": Amount, "recharge": "short" | "long" | "dawn", "pool": false,
  "short_rest_regain"?: N, "recharge_from"?: { "level": N, "recharge": "short" } }
```

- **`amount`**, one of:
  - `{ "kind": "fixed", "value": 1 }`: "once per long rest" is 1; "twice" is 2.
  - `{ "kind": "proficiency" }`: "a number of times equal to your proficiency bonus".
  - `{ "kind": "ability_mod", "ability": "wis", "min": 1 }`: "a number of times equal to your Wisdom modifier
    (minimum of once)". Write `"min": 1` only when the text says minimum once; otherwise `"min": 0`. `"bonus": 1` for
    "1 + your Charisma modifier".
  - `{ "kind": "class_level", "multiplier": 1 }`: a pool equal to your level in this class.
  - `{ "kind": "by_level", "values": { "1": 2, "6": 3 } }`: a table of counts by level in the granting class.
- **`recharge`**: when spent uses come back. "Until you finish a long rest" is `"long"`; "a short or long rest" is
  `"short"` (a long rest restores short-rest uses too); "at dawn" is `"dawn"`. **"Once per day", "N times per day",
  "once a day" with no rest named is `"long"`**: an adventuring day ends with a long rest, and that is how a table plays
  it (the maintainer, 2 Dec 2026).
- **`pool`**: `true` only when the row is a pool of points spent in chosen amounts ("a pool of healing power", "you
  have 5 points"). A count of uses is `false`.
- **`short_rest_regain`**: a long-rest limit that also gives back some uses on a short rest ("you regain one expended
  use when you finish a short rest").
- **`recharge_from`**: the recharge changes at a later level ("Beginning at 5th level, you regain all expended uses
  when you finish a short or long rest").

## Not a limit of the row's own: `none`

1. **A spell the row lets you cast** ("You can cast *misty step* once per long rest", "you know the *thaumaturgy*
   cantrip, and at 3rd level you can cast *hellish rebuke* once"). Granted spells are their own wave. `none`, even
   when that is the whole row.
2. **"Once per turn" or "once on each of your turns"**: a damage rider (Sneak Attack) or a turn limit, not uses that
   rest restores. `none`.
3. **It changes or refills another feature's pool** (Font of Inspiration, Sorcerous Restoration, Persistent Rage,
   "you regain one use of Channel Divinity", "spend one use of your Wild Shape"). `none`.
4. **Wild Shape itself**: its uses are kept elsewhere. `none`.
5. **Unlimited** ("you can use it an unlimited number of times", Archdruid). `none`.
6. **The limit is on a target, not on you** ("a creature can't benefit from this again until it finishes a long
   rest"): `not_simple`.
7. **A choice between two recharges** ("until you finish a long rest, or you spend a spell slot to use it again"): write
   the rest-based limit as `uses` and put the slot alternative in `unsaid`.

Write the file as valid JSON with every row of your batch present, nothing else in it.
