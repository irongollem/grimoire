import { getExhaustionLevel, setExhaustionLevel } from "@/rules/conditions";
import type { WildShapeRules } from "@/rules/wildshape";
import type { PartyMember, PartyMemberUpdate } from "@/types/party.types";

/**
 * What a rest changes on the character's own row. The hit points are not here (they come from the maximum the rest leaves), and
 * neither are the hit dice, spell slots and class resources, which `take_spellcasting_rest` restores in the database.
 */
export function restSheetUpdate(
  member: Pick<PartyMember, "conditions" | "wildshapes_used">,
  rest: "short" | "long",
  wildShape: Pick<WildShapeRules, "shortRestRegain">,
): PartyMemberUpdate {
  if (rest === "short") {
    // Wild Shape on a short rest: every use back under 2014, one under 2024.
    const used = member.wildshapes_used ?? 0;
    return { wildshapes_used: wildShape.shortRestRegain === "all" ? 0 : Math.max(0, used - wildShape.shortRestRegain) };
  }
  const update: PartyMemberUpdate = {
    temp_hp: 0,
    death_save_successes: 0,
    death_save_failures: 0,
    // A long rest reverts an active form and gives every use back.
    wildshapes_used: 0,
    wildshape_state: null,
  };
  // A long rest lowers Exhaustion by one level (SRD 5e).
  const exhaustion = getExhaustionLevel(member.conditions);
  if (exhaustion > 0) update.conditions = setExhaustionLevel(member.conditions, exhaustion - 1);
  return update;
}
