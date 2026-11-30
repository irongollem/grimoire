import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { chunkArray } from "@/lib/utils";
import { CANON_KEY, OPEN_BOOK_KEY } from "@/lib/campaignLiveSync/registry";
import { fieldsForFirstReveal } from "@/lib/npcDisplay";
import { wholePartyAudience } from "@/lib/reveal";
import type { Audience, AudienceValue } from "@/types/audience.types";
import type { OpenBookEntityType } from "@/types/openBook.types";

/** An `in (...)` id list rides the URL, so a share goes out in groups this size (as `ENTRY_DELETE_CHUNK`). */
export const SHARE_CHUNK = 100;

export interface PlaceVisibility {
  id: string;
  audience: Audience;
  audience_members: string[];
  is_npcs_shared: boolean;
}

/**
 * Who each place of the campaign is shown to, and whether it shares its residents. The Atlas's slim list
 * (`useAllLocations`) leaves both out, and the book's rules (a place, or an NPC living in one) need them, so this
 * reads just those columns. It sits under the `locations` root, so the doorbell's `locations` ring refreshes it with the rest.
 */
export function useLocationVisibility(campaignId: MaybeRefOrGetter<string | null | undefined>) {
  const id = computed(() => toValue(campaignId) ?? null);
  return useQuery({
    queryKey: computed(() => ["locations", id.value, "open-book-visibility"] as const),
    queryFn: async (): Promise<PlaceVisibility[]> => {
      if (id.value === null) throw new Error("useLocationVisibility fetched without a campaign");
      const { data, error } = await supabase
        .from("locations")
        .select("id, audience, audience_members, is_npcs_shared")
        .eq("campaign_id", id.value);
      if (error) throw error;
      return data as PlaceVisibility[];
    },
    enabled: computed(() => id.value !== null),
  });
}

export interface ShareTarget {
  type: OpenBookEntityType;
  ids: readonly string[];
}

/**
 * Shows entries to the whole party: a place, NPC, faction, pantheon, deity or note becomes `audience: 'party'` (the party
 * itself, so a character who joins later reads it too); a note too (#1292 PR 6c); a canon entry, which still holds a
 * list until PR 6d, gets every party member id. An NPC the DM
 * has never shared also gets the default field list, exactly as `npcShareUpdate` does for one NPC, or the party
 * would see a name-less shell; `seedNpcFields` names those.
 */
export function useShareWithParty() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      partyIds,
      targets,
      seedNpcFields,
    }: {
      partyIds: readonly string[];
      targets: readonly ShareTarget[];
      seedNpcFields: ReadonlySet<string>;
    }) => {
      // Only a canon entry or note still holds a list of characters; the rest take 'party' and need none.
      if (partyIds.length === 0 && targets.some(({ type }) => type === "canon" || type === "note")) {
        throw new Error("Sharing with the party needs at least one party member");
      }
      const visible = [...partyIds];
      const party = wholePartyAudience();
      for (const { type, ids } of targets) {
        const unique = [...new Set(ids)];
        if (type === "npc") {
          const seeded = unique.filter((id) => seedNpcFields.has(id));
          const rest = unique.filter((id) => !seedNpcFields.has(id));
          for (const group of chunkArray(seeded, SHARE_CHUNK)) {
            const { error } = await supabase
              .from("npcs")
              .update({ ...party, player_visible_fields: fieldsForFirstReveal([]) })
              .in("id", group);
            if (error) throw error;
          }
          for (const group of chunkArray(rest, SHARE_CHUNK)) {
            const { error } = await supabase.from("npcs").update(party).in("id", group);
            if (error) throw error;
          }
          continue;
        }
        for (const group of chunkArray(unique, SHARE_CHUNK)) {
          const { error } = await WRITERS[type](group, visible, party);
          if (error) throw error;
        }
      }
    },
    onSettled: () =>
      Promise.all(
        ["locations", "npcs", "factions", "pantheons", "deities", "notes", CANON_KEY].map((root) =>
          queryClient.invalidateQueries({ queryKey: [root] }),
        ),
      ).then(() => queryClient.invalidateQueries({ queryKey: [OPEN_BOOK_KEY, "preview"] })),
  });
}

type Write = (ids: string[], visible: string[], party: AudienceValue) => PromiseLike<{ error: unknown }>;

const WRITERS: Record<Exclude<OpenBookEntityType, "npc">, Write> = {
  location: (ids, _v, party) => supabase.from("locations").update(party).in("id", ids),
  faction: (ids, _v, party) => supabase.from("factions").update(party).in("id", ids),
  pantheon: (ids, _v, party) => supabase.from("pantheons").update(party).in("id", ids),
  deity: (ids, _v, party) => supabase.from("deities").update(party).in("id", ids),
  canon: (ids, v) => supabase.from("canon_entries").update({ player_visible_to: v }).in("id", ids),
  note: (ids, _v, party) => supabase.from("notes").update(party).in("id", ids),
};
