import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import type { LibraryPuzzle, PuzzleRoom, PuzzleInsert, PuzzleUpdate } from "@/types/puzzle.types";
import { deleteUnreferencedByPublicUrl } from "@/lib/storage";
import type { MaybeRefOrGetter, Ref } from "vue";
import { computed, isRef, ref, toValue } from "vue";
import { storeToRefs } from "pinia";
import { useCampaignStore } from "@/stores/campaign";
import { useLibrarySourceSlugs } from "@/composables/library/useEnabledSources";
import { useTableUiStore } from "@/aiTable/public/table";
import { isLibraryId } from "@/lib/dungeon-features/library";
import { libraryPuzzleToInsert } from "@/lib/dungeon-features/libraryCopy";
import { allowedCampaignScoped } from "@/lib/campaignContentGating";

const QUERY_KEY = "puzzle_rooms";

async function fetchPuzzles(): Promise<PuzzleRoom[]> {
  const { data, error } = await supabase
    .from("puzzle_rooms")
    .select("*")
    .order("name", { ascending: true })
    .overrideTypes<PuzzleRoom[], { merge: false }>();
  if (error) throw error;
  return data;
}

async function fetchPuzzle(id: string): Promise<PuzzleRoom | null> {
  const { data, error } = await supabase
    .from("puzzle_rooms")
    .select("*")
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<PuzzleRoom, { merge: false }>();
  if (error) throw error;
  return data;
}

async function createPuzzle(puzzle: PuzzleInsert): Promise<PuzzleRoom> {
  const user = getCurrentUser();
  const { data, error } = await supabase
    .from("puzzle_rooms")
    .insert({ ...puzzle, user_id: user!.id })
    .select()
    .single()
    .overrideTypes<PuzzleRoom, { merge: false }>();
  if (error) throw error;
  return data;
}

async function updatePuzzle(id: string, update: PuzzleUpdate): Promise<PuzzleRoom> {
  const { data, error } = await supabase
    .from("puzzle_rooms")
    .update(update)
    .eq("id", id)
    .select()
    .single()
    .overrideTypes<PuzzleRoom, { merge: false }>();
  if (error) throw error;
  return data;
}

async function deletePuzzle(puzzle: PuzzleRoom): Promise<void> {
  const { error } = await supabase.from("puzzle_rooms").delete().eq("id", puzzle.id);
  if (error) throw error;
  await deleteUnreferencedByPublicUrl({ urls: [puzzle.image_url] });
}

export interface UsePuzzlesOptions {
  /** When true, return every puzzle regardless of campaign scope. Default
   *  false: scoped to general + active campaign, for browsing (#597). */
  includeAllScopes?: boolean;
}

/** The DM's puzzles, scoped to general + the active campaign.
 *
 *  `campaign_id` carries one meaning here, not two: the campaign this puzzle
 *  belongs to. Sharing sets it (a puzzle cannot be shown to players without a
 *  campaign to show it in) and the Scope control sets it directly — so a
 *  shared puzzle is a scoped puzzle, and stops appearing in the DM's other
 *  campaigns. Whether its players can see it is `audience`. */
export function usePuzzles(getOptions?: () => UsePuzzlesOptions) {
  const query = useQuery({ queryKey: [QUERY_KEY], queryFn: fetchPuzzles });
  const { activeCampaignId } = storeToRefs(useCampaignStore());
  const data = computed(() => {
    const puzzles = query.data.value;
    if (!puzzles || getOptions?.().includeAllScopes) return puzzles;
    return allowedCampaignScoped(puzzles, activeCampaignId.value);
  });
  return { ...query, data };
}

export function usePuzzle(id: string | Ref<string>) {
  const resolved = isRef(id) ? id : ref(id);
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, resolved.value] as const),
    queryFn: ({ queryKey: [, pid] }) => fetchPuzzle(pid),
    enabled: () => !!resolved.value,
  });
}

export function useCreatePuzzle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createPuzzle,
    onSuccess: () => qc.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

export function useUpdatePuzzle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: PuzzleUpdate }) => updatePuzzle(id, update),
    onSuccess: (_data, { id }) => {
      qc.invalidateQueries({ queryKey: [QUERY_KEY] });
      qc.invalidateQueries({ queryKey: [QUERY_KEY, id] });
    },
  });
}

export function useDeletePuzzle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: deletePuzzle,
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: [QUERY_KEY, id] });
      qc.invalidateQueries({ queryKey: [QUERY_KEY] });
    },
  });
}

/**
 * Player-visible puzzles shared into the active campaign. Routes through the
 * get_player_visible_puzzles SECURITY DEFINER projection (migration
 * 20260711000009) — NOT a base-table `select *` — so DM-only columns
 * (solution, success/failure outcomes, notes) and unrevealed hints never reach
 * the client. Players have no direct base-table read path (RLS is owner-only).
 */
export function usePlayerVisiblePuzzles() {
  const campaign = useCampaignStore();
  const tableUi = useTableUiStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  const previewPartyMemberId = computed(() =>
    tableUi.playingAsMemberId,
  );
  return useQuery({
    queryKey: computed(() => [
      QUERY_KEY,
      "player",
      campaignId.value,
      previewPartyMemberId.value,
    ] as const),
    queryFn: async ({ queryKey: [, , cid, previewId] }) => {
      if (cid === null) throw new Error("usePlayerVisiblePuzzles fetched without a campaign");
      const { data, error } = await supabase.rpc("get_player_visible_puzzles", {
        p_campaign_id: cid,
        p_play_as_member_id: previewId ?? undefined,
      }).overrideTypes<PuzzleRoom[], { merge: false }>();
      if (error) throw error;
      return (data ?? []).sort((a, b) => a.name.localeCompare(b.name));
    },
    enabled: () => !!campaignId.value,
  });
}

/**
 * A single player-visible puzzle by id, via the same projection. Used by the
 * player detail view instead of usePuzzle (which does a base-table `select *`
 * and would leak DM secrets to any player who opened devtools). The central
 * campaign realtime registry invalidates this projection after a puzzle event;
 * raw puzzle rows must never be written into this cache.
 */
export function usePlayerVisiblePuzzle(id: string | Ref<string>) {
  const resolved = isRef(id) ? id : ref(id);
  const campaign = useCampaignStore();
  const tableUi = useTableUiStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  const previewPartyMemberId = computed(() =>
    tableUi.playingAsMemberId,
  );
  return useQuery({
    queryKey: computed(() => [
      QUERY_KEY,
      "player-one",
      campaignId.value,
      resolved.value,
      previewPartyMemberId.value,
    ] as const),
    queryFn: async ({ queryKey: [, , cid, pid, previewId] }) => {
      if (cid === null) throw new Error("usePlayerVisiblePuzzle fetched without a campaign");
      const { data, error } = await supabase.rpc("get_player_visible_puzzles", {
        p_campaign_id: cid,
        p_puzzle_id: pid,
        p_play_as_member_id: previewId ?? undefined,
      }).overrideTypes<PuzzleRoom[], { merge: false }>();
      if (error) throw error;
      return (data ?? [])[0] ?? null;
    },
    enabled: () => !!campaignId.value && !!resolved.value,
  });
}

// ── Library (#1060) ─────────────────────────────────────────────────────────
// Puzzles are copied on use, so there is no merged index: the Enigmarium lists
// own and library puzzles side by side.

const LIBRARY_KEY = "library-puzzles";
const LIBRARY_STALE_MS = 60 * 60 * 1000;

async function fetchLibraryPuzzle(id: string): Promise<LibraryPuzzle | null> {
  const { data, error } = await supabase.from("library_puzzles").select("*").eq("id", id).maybeSingle()
    .overrideTypes<LibraryPuzzle, { merge: false }>();
  if (error) throw error;
  return data;
}

/** The library puzzles of the sources this scope has enabled. Puzzles are copied on
 *  use, so there is no resolving reader: a detail route reads `useLibraryPuzzle`. */
export function useLibraryPuzzles() {
  const { slugs } = useLibrarySourceSlugs();
  const query = useQuery({
    queryKey: computed(() => [LIBRARY_KEY, "enabled", slugs.value] as const),
    queryFn: async (): Promise<LibraryPuzzle[]> => {
      const { data, error } = await supabase
        .from("library_puzzles")
        .select("*")
        .in("source", slugs.value!)
        .order("name", { ascending: true })
    .overrideTypes<LibraryPuzzle[], { merge: false }>();
      if (error) throw error;
      return data;
    },
    enabled: () => slugs.value !== null,
    staleTime: LIBRARY_STALE_MS,
  });
  // While the enabled sources are unknown the list is loading, not empty.
  return { ...query, isLoading: computed(() => query.isLoading.value || (slugs.value === null)) };
}

export function useLibraryPuzzle(id: MaybeRefOrGetter<string | null | undefined>) {
  return useQuery({
    queryKey: computed(() => [LIBRARY_KEY, toValue(id) ?? null] as const),
    queryFn: ({ queryKey: [, pid] }) => fetchLibraryPuzzle(pid!),
    enabled: () => {
      const v = toValue(id);
      return !!v && isLibraryId(v);
    },
    staleTime: LIBRARY_STALE_MS,
  });
}

/** "Use in campaign": copy a library puzzle into the active campaign as the DM's own. */
export function useCopyLibraryPuzzleToCampaign() {
  const qc = useQueryClient();
  const { activeCampaignId } = storeToRefs(useCampaignStore());
  return useMutation({
    mutationFn: (puzzle: LibraryPuzzle): Promise<PuzzleRoom> => {
      if (!activeCampaignId.value) throw new Error("Pick a campaign to use this puzzle in.");
      return createPuzzle(libraryPuzzleToInsert(puzzle, activeCampaignId.value));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}
