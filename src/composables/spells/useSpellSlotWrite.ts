import { useSetSpellSlotUsed } from "@/composables/party/useParty";
import { useToast } from "@/composables/useToast";
import type { SpellSlotEntry } from "@/types/party.types";

/**
 * The one place a spell slot's `used` count is written, shared by the player
 * spell list, the Hearth and the table sheet so all save the same way and report
 * the same error. One call per pip, naming the pool and level, so a pact slot
 * and a spellcasting slot of the same level are never confused.
 */
export function useSpellSlotWrite() {
  const { mutateAsync: setUsed } = useSetSpellSlotUsed();
  const toast = useToast();

  async function setSlotUsed(member: { id: string }, slot: SpellSlotEntry, used: number): Promise<void> {
    try {
      await setUsed({ partyMemberId: member.id, pool: slot.pool, level: slot.level, used });
    } catch (error) {
      toast.error(toast.fromError(error, "Couldn't update your spell slots."));
    }
  }

  return { setSlotUsed };
}
