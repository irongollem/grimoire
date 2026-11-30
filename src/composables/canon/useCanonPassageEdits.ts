import { useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { toast } from "@/lib/toast";
import { queueCanonEmbedding } from "@/lib/canon/queueCanonEmbedding";
import { CANON_KEY } from "@/lib/campaignLiveSync/registry";
import { useCampaignSession } from "@/composables/campaign/useCampaignSession";
import { nobodyAudience, wholePartyAudience } from "@/lib/reveal";
import type { AudienceValue } from "@/types/audience.types";
import type { CanonLorePassage } from "@/types/canon.types";

/**
 * Changing one lore passage, and telling it to the party (#1226 story 5). Apart from the campaign-wide read in
 * `useCanonPassages` because the NPC, place and beat sheets tell a passage ("Canon here") without listing any:
 * kept together, the whole passages module rode onto every NPC sheet as a file of its own (#1222's gate, 20 Nov
 * 2026), one more request on a page whose budget counts them.
 */

/** A passage's own columns the DM changes. `ai_provenance` is never sent by an edit: the database marks it edited. */
export type CanonPassagePatch = Partial<
  Pick<CanonLorePassage, "title" | "body" | "sort_order" | "audience" | "audience_members" | "told_at" | "told_session_id" | "location_id" | "npc_id" | "quest_beat_id">
>;

export async function updateCanonPassage(id: string, patch: CanonPassagePatch): Promise<void> {
  // RLS answers a write it refuses with no error and no row; asking for the row back is how that is told from a save.
  const { data, error } = await supabase.from("canon_lore_passages").update(patch).eq("id", id).select("id, entry_id");
  if (error) throw error;
  if (data.length === 0) throw new Error("That passage is gone, or you may not change it.");
  // Only the heading and the text are embedded; telling it, placing it or reordering it leaves the vector as it was.
  if ("title" in patch || "body" in patch) for (const row of data) queueCanonEmbedding(row.entry_id);
}

export function useUpdateCanonPassage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: CanonPassagePatch }) => updateCanonPassage(id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: [CANON_KEY] }),
    onError: (e) => toast.error(toast.fromError(e)),
  });
}

/**
 * The patch Tell the party writes: the time, the session that is running (none when the DM has not started one) and
 * the audience: the party itself, or the `to` value (a backstory passage is told to its character). Taking it back
 * clears all of it, because a told session with no told time is refused.
 */
export function tellPatch(to: AudienceValue | undefined, sessionId: string | null, now: Date = new Date()): Pick<CanonLorePassage, "told_at" | "told_session_id" | "audience" | "audience_members"> {
  return { told_at: now.toISOString(), told_session_id: sessionId, ...(to ?? wholePartyAudience()) };
}

export const TAKE_BACK_PATCH: Pick<CanonLorePassage, "told_at" | "told_session_id" | "audience" | "audience_members"> = {
  told_at: null,
  told_session_id: null,
  ...nobodyAudience(),
};

/**
 * Tell the party and Take back, shared by the passage in the lore entry and every "here" block at the table. Telling the
 * party writes the party itself, so it needs no roster and a character who joins later hears it too.
 */
export function useTellPassage() {
  const { session } = useCampaignSession();
  const { mutate } = useUpdateCanonPassage();
  return {
    // `to` names who hears it (a backstory passage is told to its character); without it the party does.
    tell(passage: Pick<CanonLorePassage, "id">, to?: AudienceValue) {
      mutate({ id: passage.id, patch: tellPatch(to, session.value?.id ?? null) });
    },
    takeBack(passage: Pick<CanonLorePassage, "id">) {
      mutate({ id: passage.id, patch: TAKE_BACK_PATCH });
    },
  };
}
