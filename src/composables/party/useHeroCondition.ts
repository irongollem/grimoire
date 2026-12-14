import { CONCENTRATION_BREAKING_CONDITIONS, useConcentration } from "@/composables/party/useConcentration";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { EXHAUSTION, getExhaustionLevel, hasCondition, setExhaustionLevel, withCondition } from "@/rules/conditions";
import type { PartyMember } from "@/types/party.types";

/** Putting a condition on a character's sheet, from their own card or from the party-wide bar. */
export function useHeroCondition() {
  const { mutateAsync: updateMember } = useUpdatePartyMember();
  const { endConcentration } = useConcentration();

  /**
   * Adds the named condition. One the character already has is left as it is (its source and end stay), except Exhaustion,
   * which gains a level. A new concentration-breaking condition ends their concentration.
   */
  async function addHeroCondition(member: PartyMember, name: string): Promise<void> {
    const exhaustion = name === EXHAUSTION;
    if (!exhaustion && hasCondition(member.conditions, name)) return;
    const conditions = exhaustion
      ? setExhaustionLevel(member.conditions, getExhaustionLevel(member.conditions) + 1)
      : withCondition(member.conditions, { name });
    await updateMember({ id: member.id, update: { conditions } });
    if (CONCENTRATION_BREAKING_CONDITIONS.includes(name)) await endConcentration(member, { reason: name.toLowerCase() });
  }

  return { addHeroCondition };
}
