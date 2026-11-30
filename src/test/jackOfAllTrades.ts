import { JACK_OF_ALL_TRADES_2024_EFFECT, JACK_OF_ALL_TRADES_EFFECT } from "@/rules/features/catalogue/passives";
import { jackOfAllTrades, NO_JACK, type JackOfAllTrades } from "@/rules/skillCheck";
import type { RulesetKey } from "@/types/ruleset.types";

/** A character who holds a Jack of All Trades feature (the effect the Bard's row carries in that edition), at the given class level. */
export function jackOf(ruleset: RulesetKey, classLevel = 2): JackOfAllTrades {
  return jackOfAllTrades(
    [{ feature: { id: "joat", name: "Jack of All Trades" }, classLevel, mechanics: { passive: [ruleset === "2024" ? JACK_OF_ALL_TRADES_2024_EFFECT : JACK_OF_ALL_TRADES_EFFECT] } }],
    ruleset,
  );
}

/** The 2014 reading: every check without the proficiency bonus. */
export const ANY_CHECK: JackOfAllTrades = jackOf("2014");
/** The SRD 5.2 reading: a skill check only. */
export const SKILL_CHECK: JackOfAllTrades = jackOf("2024");
export { NO_JACK };

/** For a mock that switches the reading by name: `"none"`, `"any_check"` (2014) or `"skill_check"` (2024). */
export function jackByMode(mode: "none" | "any_check" | "skill_check"): JackOfAllTrades {
  return mode === "any_check" ? ANY_CHECK : mode === "skill_check" ? SKILL_CHECK : NO_JACK;
}
