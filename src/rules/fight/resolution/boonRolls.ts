/** The dice a boon (#1021) or a d20 effect adds to an attack roll, a saving throw or a check, rolled after the d20 for the same creature. See `../boons.ts` for what a boon is. */
import type { RunCombatant } from "../../../types/encounter.types.ts";
import { labelledDice } from "../../../systems/dnd5e/engine/reasons.ts";
import type { D20Answer } from "../../../systems/dnd5e/engine/resolve.ts";
import { boonDice, boonDie, type BoonDie } from "../boons.ts";
import type { ResolutionContext, RollOptions } from "./context.ts";

export interface BoonRolls {
  /** What every boon added (or took away) altogether. */
  total: number;
  parts: { name: string; total: number }[];
}

/**
 * Roll the dice this roll adds after the d20, one place for every source of them, each labelled by where it came from: the
 * creature's boons for this kind of roll (`AppliedCondition.grants`) and the dice its d20 answer adds (a feature's Bless-like
 * `d20_bonus` with `dice`, `answer`). RULE bless (PHB "Bless"): the d4 is rolled and added to the attack roll or saving throw,
 * so it goes on the total and never on the natural d20. The creature is read through `ctx.live`, so a boon that has just ended
 * is not rolled; an answer is the roll's own and is read as given. A check has no boon, only what its answer adds.
 */
export async function rollBoons(
  ctx: ResolutionContext,
  roller: RunCombatant,
  roll: "attack" | "save" | "check",
  opts: RollOptions,
  answer?: Pick<D20Answer, "reasons">,
): Promise<BoonRolls> {
  const live = ctx.live(roller);
  const parts: { name: string; total: number }[] = [];
  const dice: BoonDie[] = roll === "check" ? [] : boonDice(live.conditions, roll);
  for (const added of answer === undefined ? [] : labelledDice(answer.reasons)) {
    const die = boonDie(added.name, added.dice);
    if (die !== null) dice.push(die);
  }
  for (const boon of dice) {
    const rolled = await ctx.dice({
      counts: boon.counts,
      modifier: 0,
      label: `${boon.name} (${roll})`,
      senderName: live.name,
      rollerId: live.instance_id,
      silent: opts.silent,
    });
    // App convention: nobody rolled it (the DM closed the prompt), so the die was not rolled and adds nothing.
    parts.push({ name: boon.name, total: rolled === null ? 0 : boon.sign * rolled.result.total + boon.flat });
  }
  return { total: parts.reduce((sum, p) => sum + p.total, 0), parts };
}
