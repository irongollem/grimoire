import { ref } from "vue";
import { supabase } from "@/lib/supabase";
import { rollDie } from "@/lib/dice/dice";
import type { RollModeKey } from "@/lib/dice/diceRules";
import { rescore } from "@/lib/dice/rescore";
import { activeDiceRules } from "@/systems/registry";
import { useToast } from "@/composables/useToast";
import type { Json } from "@/types/database.generated";
import type { RollMetadata } from "@/types/chat.types";

/**
 * The DM's correction of a d20 roll card after the fact (#1437 t11). The score
 * is worked out here from the faces the card kept (`rescore`); `correct_roll`
 * checks the DM, the append-only faces and that a server roll gets no new die.
 * A correction reaches every client through the campaign doorbell, so nothing
 * here refetches.
 */
export function useRollCorrection() {
  const toast = useToast();
  const busy = ref(false);

  /** `typedFace` is the new die a manual card needs, typed in by the DM. */
  async function correctRoll(
    message: { id: string; metadata: RollMetadata },
    applies: RollModeKey,
    typedFace?: number,
  ): Promise<boolean> {
    const roll = message.metadata;
    if (!roll.thrown) return false;
    busy.value = true;
    try {
      const rescored = rescore(
        activeDiceRules(),
        roll.thrown,
        roll.modifier,
        roll.label,
        applies,
        (sides) => (typedFace !== undefined ? typedFace : rollDie(sides)),
      );
      const { error } = await supabase.rpc("correct_roll", {
        p_message_id: message.id,
        p_applies: applies,
        p_roll: rescored as unknown as Json,
      });
      if (error) throw error;
      return true;
    } catch (e) {
      toast.error(toast.fromError(e, "Could not correct that roll."));
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function undoRollCorrection(messageId: string): Promise<boolean> {
    busy.value = true;
    try {
      const { error } = await supabase.rpc("undo_roll_correction", { p_message_id: messageId });
      if (error) throw error;
      return true;
    } catch (e) {
      toast.error(toast.fromError(e, "Could not undo that correction."));
      return false;
    } finally {
      busy.value = false;
    }
  }

  return { busy, correctRoll, undoRollCorrection };
}
