import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { chunkArray } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";
import { writeCanonicalLibraryArt, MONSTER_CANONICAL_ART, SPELL_CANONICAL_ART, type CanonicalArtEdit } from "./writeCanonicalLibraryArt";
import {
  ART_OVERRIDE_COLUMNS,
  overridesByEntry,
  type LibraryArtEntry,
  type LibraryArtMap,
  type LibraryArtRow,
} from "@/lib/library/monsterArtLayers";

/** The two kinds of library entry a person can lay their own picture over. */
export type LibraryArtKind = "monster" | "spell";

/** One prefix for every override read, so one invalidation reaches both kinds. */
export const LIBRARY_ART_OVERRIDES_KEY = "library-art-overrides";
/** Exported so a second query on the same keys (useEntityEmbedData.ts) applies the same staleness window. */
export const LIBRARY_ART_STALE_TIME = 1000 * 60 * 30; // 30 minutes: art changes rarely

/**
 * One entry's own override. A detail page reads one row, so it must not download every override. The read names the
 * caller AND the kind explicitly: RLS bounds it, it does not filter it, and a spell can share an id with a monster.
 */
export async function fetchArtOverrideEntry(kind: LibraryArtKind, entryId: string): Promise<LibraryArtEntry | null> {
  return (await fetchArtOverrideEntries(kind, [entryId]))[entryId] ?? null;
}

/** The ids travel in the URL: past a few hundred the server refuses the request. */
const ENTRIES_PER_READ = 100;

/** Several entries' own overrides, for a screen that shows stored entries: one request per hundred of them. */
export async function fetchArtOverrideEntries(kind: LibraryArtKind, entryIds: readonly string[]): Promise<LibraryArtMap> {
  if (entryIds.length === 0) return {};
  const user = getCurrentUser();
  if (!user) return {};
  const read = async (ids: string[]): Promise<LibraryArtRow[]> => {
    const { data, error } = await supabase
      .from("library_art_overrides")
      .select(ART_OVERRIDE_COLUMNS)
      .eq("kind", kind)
      .eq("user_id", user.id)
      .in("entry_id", ids)
      .overrideTypes<LibraryArtRow[], { merge: false }>();
    if (error) throw error;
    return data;
  };
  const rows = await Promise.all(chunkArray(entryIds, ENTRIES_PER_READ).map(read));
  return overridesByEntry(rows.flat());
}

/** Every cache that holds an entry's art or the library row it sits on. */
function invalidateArtReaders(queryClient: QueryClient, kind: LibraryArtKind): Promise<unknown> {
  const readers =
    kind === "monster"
      ? [["library-monster-index"], ["monsters", "browse"], ["monsters", "by-ids"], ["resolved-monster"]]
      : [["library-spell-index"], ["library-spells"], ["spells", "browse"], ["spells", "by-ids"]];
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: [LIBRARY_ART_OVERRIDES_KEY] }),
    ...readers.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  ]);
}

async function upsertOwnOverride(kind: LibraryArtKind, entry: CanonicalArtEdit): Promise<void> {
  const user = getCurrentUser();
  if (!user) throw new Error("Not authenticated");
  const { error } = await supabase
    .from("library_art_overrides")
    .upsert({ ...entry, kind, user_id: user.id }, { onConflict: "user_id,kind,entry_id" });
  if (error) throw error;
}

/** One entry's own override, keyed under the shared prefix so the invalidation after an art write reaches it. */
export function useLibraryArtOverrideEntry(
  kind: LibraryArtKind,
  entryId: MaybeRefOrGetter<string>,
  enabled: MaybeRefOrGetter<boolean> = true,
) {
  return useQuery({
    queryKey: computed(() => [LIBRARY_ART_OVERRIDES_KEY, kind, "entry", toValue(entryId)] as const),
    queryFn: ({ queryKey: [, , , id] }) => fetchArtOverrideEntry(kind, id),
    staleTime: LIBRARY_ART_STALE_TIME,
    enabled: () => !!toValue(entryId) && toValue(enabled),
  });
}

/** An admin's edit is the library's own picture; anyone else's is their own override. */
export function useUpsertLibraryArtOverride(kind: LibraryArtKind) {
  const queryClient = useQueryClient();
  const auth = useAuthStore();
  return useMutation({
    mutationFn: async (entry: CanonicalArtEdit): Promise<void> => {
      if (auth.isAppAdmin) await writeCanonicalLibraryArt(kind === "monster" ? MONSTER_CANONICAL_ART : SPELL_CANONICAL_ART, entry);
      else await upsertOwnOverride(kind, entry);
    },
    // An admin write also changes library rows, which the index and the server browse carry art on.
    onSuccess: () => invalidateArtReaders(queryClient, kind),
  });
}
