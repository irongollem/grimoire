import type { RulesetKey } from "@/types/ruleset.types";
import type { ActiveEffect } from "@/types/party.types";
import { has } from "@/systems/dnd5e/engine/resolve";
import type { Unlock } from "@/systems/dnd5e/engine/effects.types";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";
import type { WornGear } from "../armorClass";
import { subjectOf } from "./classEngine";

/**
 * Whether anything a character holds unlocks a capability (#911 waves 9 and 10): a feature it holds says `{kind: "unlocks", system}`,
 * a spell on it does (`active`, from `member.active_effects`), or an item it wears does (`gear`, attuned where the effect asks for that).
 * The one question behind Wild Shape and the disguise, asked of whatever a surface has; the server asks it with
 * `private.holds_unlock`, and the three sources here are exactly its three.
 */
export function holdsUnlock(
  features: readonly EngineFeature[],
  system: Unlock,
  ruleset: RulesetKey,
  held: { active?: readonly ActiveEffect[]; gear?: readonly WornGear[] } = {},
): boolean {
  if (has(system, subjectOf(features, 0), { ruleset }).value) return true;
  if (held.active !== undefined && held.active.some((entry) => unlocksIn(entry.effects, system))) return true;
  return held.gear !== undefined && held.gear.some((g) => g.equipped && (g.item.mechanics.passive ?? []).some((e) => e.kind === "unlocks" && e.system === system && (g.attuned || e.when?.attuned !== true)));
}

/** A list of effects as the database holds it: some entry of it unlocks `system`. */
function unlocksIn(effects: unknown, system: Unlock): boolean {
  return Array.isArray(effects) && effects.some((e) => typeof e === "object" && e !== null && "kind" in e && e.kind === "unlocks" && "system" in e && e.system === system);
}
