// A combatant's defenses as a fight asks for them (#911 wave 6): the stat block it fights with, and what the rule engine finds on
// the combatant as the fight holds it now. The browser's runner, the AI table's solo fight and the fight server each give their
// own context and lookup, and answer the same for the same combatant because every one of them goes through here.
import type { Defenses } from "../../../types/statBlock.types.ts";
import type { RunCombatant } from "../../../types/encounter.types.ts";
import { creatureDefenses, type CreatureDefenses } from "../creatureDefenses.ts";
import { defenseBlockOf, type DefenseLookup } from "../targeting.ts";
import { d20CreatureOf, type ResolutionContext } from "./context.ts";

/** What a combatant resists, is immune to and is vulnerable to, with where each came from. Asked of the live combatant: conditions put on it this fight count. */
export function combatantDefensesWithSources(ctx: ResolutionContext, c: RunCombatant, lookup: DefenseLookup): CreatureDefenses {
  const now = ctx.live(c);
  return creatureDefenses({
    block: defenseBlockOf(now, lookup),
    blockLabel: now.wildshape === undefined ? "Stat block" : "Wild Shape form",
    creature: d20CreatureOf(ctx, now),
    ruleset: ctx.ruleset,
  });
}

/** `ResolutionContext.defensesFor` for a context and the stat blocks its side has loaded. */
export function combatantDefenses(ctx: ResolutionContext, c: RunCombatant, lookup: DefenseLookup): Defenses {
  return combatantDefensesWithSources(ctx, c, lookup).defenses;
}
