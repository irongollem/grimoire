import { useUpdatePartyMember } from "@/composables/party/useParty";
import { hasCondition, withCondition, withoutCondition } from "@/rules/conditions";
import { hiddenCondition } from "@/rules/fight/stances";
import type { PartyMember } from "@/types/party.types";

/** The Hidden condition as the player's own screens write it: the Hide action sets it, an attack or Reveal ends it. */
export function useHiddenCondition(member: () => PartyMember) {
  const { mutateAsync: updateMember } = useUpdatePartyMember();

  /** The Stealth total rides on the condition (#1021 row 13). `withCondition` replaces by name, so a second Hide swaps in the new total. */
  async function markHidden(stealth: number) {
    await updateMember({ id: member().id, update: { conditions: withCondition(member().conditions, hiddenCondition(stealth)) } });
  }

  async function clearHidden() {
    const conditions = member().conditions;
    if (!hasCondition(conditions, "Hidden")) return;
    await updateMember({ id: member().id, update: { conditions: withoutCondition(conditions, "Hidden") } });
  }

  return { markHidden, clearHidden };
}
