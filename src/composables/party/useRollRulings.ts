import { useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import type { RulingMode } from "@/rules/dmRulings";
import type { ActiveEffectEnds } from "@/types/party.types";

import { MY_CHARS_KEY } from "@/composables/party/useParty";


export interface GrantRollRuling {
  memberId: string;
  mode: RulingMode;
  /** `next_roll`: the character's next d20 roll; `dismissed`: until the DM removes it. */
  until: Extract<ActiveEffectEnds, "next_roll" | "dismissed">;
  /** Why, in the DM's words; blank is none. */
  reason: string;
}

/**
 * The DM grants a character advantage or disadvantage (#1437 t11). One ruling per character: a new grant replaces the old. The database
 * refuses anyone but the campaign's DM (`grant_roll_ruling`); taking one back is `useEndActiveEffect`.
 */
export function useGrantRollRuling() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ memberId, mode, until, reason }: GrantRollRuling) => {
      const trimmed = reason.trim();
      const { error } = await supabase.rpc("grant_roll_ruling", {
        p_member_id: memberId,
        p_mode: mode,
        p_until: until,
        ...(trimmed === "" ? {} : { p_reason: trimmed }),
      });
      if (error) throw error;
    },
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: ["party"] }), queryClient.invalidateQueries({ queryKey: [MY_CHARS_KEY] })]),
  });
}
