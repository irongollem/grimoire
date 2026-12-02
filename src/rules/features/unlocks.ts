import type { RulesetKey } from "@/types/ruleset.types";
import { has } from "@/systems/dnd5e/engine/resolve";
import type { Unlock } from "@/systems/dnd5e/engine/effects.types";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";
import { subjectOf } from "./classEngine";

/**
 * Whether a creature that holds `features` has a capability switched on (#911 wave 9): a feature it holds says
 * `{kind: "unlocks", system}`. The one question behind Wild Shape and the disguise, asked of whatever features a surface
 * has (a class row's, a character's, a species' own); the server asks it with `private.holds_unlock`.
 */
export function holdsUnlock(features: readonly EngineFeature[], system: Unlock, ruleset: RulesetKey): boolean {
  return has(system, subjectOf(features, 0), { ruleset }).value;
}
