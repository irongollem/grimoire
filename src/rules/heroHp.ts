// What a hit or a heal writes to a character's sheet: the dying rules (`dying.ts`) over the character's pools, beast form
// included, turned into the columns that change. One hero's controls and the party-wide bar both write through here.

import { sameConditions } from "./conditions.ts";
import { damageOutcome, dyingStatus, healingOutcome, type DyingInput, type DyingOutcome } from "./dying.ts";
import { formHpPools } from "./hitPoints.ts";
import { ownPools } from "./hpMax.ts";
import type { PartyMember, PartyMemberUpdate } from "../types/party.types.ts";

/** A dead character takes no rest and no experience: only Revive brings it back. */
export const isDeadHero = (member: Pick<PartyMember, "current_hp" | "death_save_successes" | "death_save_failures">): boolean =>
  dyingStatus(member.current_hp, { successes: member.death_save_successes, failures: member.death_save_failures }) === "dead";

/** `maxHp` is the worked-out maximum (`useHpMax`), never the stored column, and must be known before anything is written. */
function dyingInput(member: PartyMember, maxHp: number): DyingInput {
  return {
    // The pools as the shared arithmetic sees them, beast form included.
    pools: formHpPools(ownPools(member, maxHp), member.wildshape_state),
    saves: { successes: member.death_save_successes, failures: member.death_save_failures },
    conditions: member.conditions,
  };
}

/**
 * Damage through the dying rules: temp HP first, a beast form's pool, and at 0 HP a failed death save (two on a critical
 * hit) instead of further loss. `hpLeft` is the character's own hit points afterwards.
 */
export function heroDamage(
  member: PartyMember,
  maxHp: number,
  hit: { amount: number; critical?: boolean },
): { update: PartyMemberUpdate; outcome: DyingOutcome; hpLeft: number } {
  const out = damageOutcome(dyingInput(member, maxHp), hit);
  const update: PartyMemberUpdate = { current_hp: out.current_hp, temp_hp: out.temp_hp };
  if (member.wildshape_state) {
    // A 2024 form has no beast pool: it stays until the character drops to 0.
    if (out.reverted) update.wildshape_state = null;
    else if (out.beast_hp !== null) update.wildshape_state = { ...member.wildshape_state, beast_hp: out.beast_hp };
  }
  if (out.saves.successes !== member.death_save_successes) update.death_save_successes = out.saves.successes;
  if (out.saves.failures !== member.death_save_failures) update.death_save_failures = out.saves.failures;
  if (!sameConditions(out.conditions, member.conditions)) update.conditions = out.conditions;
  return { update, outcome: out.outcome, hpLeft: out.current_hp };
}

/** Healing through the same rules. `update` is null when there is nothing to write: healing does not reach the dead. */
export function heroHealing(
  member: PartyMember,
  maxHp: number,
  amount: number,
): { update: PartyMemberUpdate | null; outcome: DyingOutcome } {
  const out = healingOutcome(dyingInput(member, maxHp), amount);
  if (out.outcome === "healing-refused-dead") return { update: null, outcome: out.outcome };
  if (member.wildshape_state && out.beast_hp !== null) {
    return { update: { wildshape_state: { ...member.wildshape_state, beast_hp: out.beast_hp } }, outcome: out.outcome };
  }
  const update: PartyMemberUpdate = { current_hp: out.current_hp };
  // Only healing from 0 ends the dying state; healing a standing character leaves the saves alone.
  if (out.outcome === "revived-by-healing") {
    update.death_save_successes = 0;
    update.death_save_failures = 0;
    update.conditions = out.conditions;
  }
  return { update, outcome: out.outcome };
}
