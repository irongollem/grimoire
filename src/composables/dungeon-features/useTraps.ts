import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import type { LibraryTrap, Trap, TrapEntry, TrapInsert, TrapUpdate } from "@/types/trap.types";
import { deleteUnreferencedByPublicUrl } from "@/lib/storage";
import type { MaybeRefOrGetter, Ref } from "vue";
import { computed, isRef, ref, toValue } from "vue";
import { storeToRefs } from "pinia";
import { allowedCampaignScoped } from "@/lib/campaignContentGating";
import { useCampaignStore } from "@/stores/campaign";
import { useLibrarySourceSlugs } from "@/composables/library/useEnabledSources";
import { isLibraryId, shadowByName } from "@/lib/dungeon-features/library";
import { normaliseIds, useRowsByIds } from "@/composables/useRowsByIds";
import { libraryTrapToInsert } from "@/lib/dungeon-features/libraryCopy";

const QUERY_KEY = "traps";

async function fetchTraps(): Promise<Trap[]> {
  const { data, error } = await supabase
    .from("traps")
    .select("*")
    .order("name", { ascending: true })
    .overrideTypes<Trap[], { merge: false }>();
  if (error) throw error;
  return data;
}

async function fetchTrap(id: string): Promise<Trap | null> {
  const { data, error } = await supabase.from("traps").select("*").eq("id", id).maybeSingle()
    .overrideTypes<Trap, { merge: false }>();
  if (error) throw error;
  return data;
}

async function createTrap(trap: TrapInsert): Promise<Trap> {
  const user = getCurrentUser();
  const { data, error } = await supabase
    .from("traps")
    .insert({ ...trap, user_id: user!.id })
    .select()
    .single()
    .overrideTypes<Trap, { merge: false }>();
  if (error) throw error;
  return data;
}

async function updateTrap(id: string, update: TrapUpdate): Promise<Trap> {
  const { data, error } = await supabase.from("traps").update(update).eq("id", id).select().single()
    .overrideTypes<Trap, { merge: false }>();
  if (error) throw error;
  return data;
}

async function deleteTrap(trap: Trap): Promise<void> {
  const { error } = await supabase.from("traps").delete().eq("id", trap.id);
  if (error) throw error;
  // #917: a same-account campaign copy can point at this same image_url —
  // only remove the file if nothing else still references it.
  await deleteUnreferencedByPublicUrl({ urls: [trap.image_url] });
}

export interface UseTrapsOptions {
  /** When true, return every trap regardless of campaign scope. Required by
   *  any caller resolving an ALREADY-STORED trap id — `encounters.trap_ids`
   *  outlives the scoping decision, and a scoped-away trap must still resolve
   *  or it vanishes from an encounter that was built around it (#597).
   *  Default false: scoped to general + active campaign, for browsing. */
  includeAllScopes?: boolean;
}

export function useTraps(getOptions?: () => UseTrapsOptions) {
  const query = useQuery({ queryKey: [QUERY_KEY], queryFn: fetchTraps });
  const { activeCampaignId } = storeToRefs(useCampaignStore());
  const data = computed(() => {
    const traps = query.data.value;
    if (!traps || getOptions?.().includeAllScopes) return traps;
    return allowedCampaignScoped(traps, activeCampaignId.value);
  });
  return { ...query, data };
}

export function useTrap(id: string | Ref<string>) {
  const resolved = isRef(id) ? id : ref(id);
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, resolved.value] as const),
    queryFn: ({ queryKey: [, tid] }) => fetchTrap(tid),
    enabled: () => !!resolved.value,
  });
}

export function useCreateTrap() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createTrap,
    onSuccess: () => qc.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

export function useUpdateTrap() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: TrapUpdate }) => updateTrap(id, update),
    onSuccess: (_data, { id }) => {
      qc.invalidateQueries({ queryKey: [QUERY_KEY] });
      qc.invalidateQueries({ queryKey: [QUERY_KEY, id] });
    },
  });
}

export function useDeleteTrap() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: deleteTrap,
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: [QUERY_KEY, id] });
      qc.invalidateQueries({ queryKey: [QUERY_KEY] });
    },
  });
}

// ── Library (#1060) ─────────────────────────────────────────────────────────

const LIBRARY_KEY = "library-traps";
// Library rows change only by migration, so one fetch per hour is plenty.
const LIBRARY_STALE_MS = 60 * 60 * 1000;

const BY_IDS_CHUNK = 100;

/** Exactly these library traps, by id (chunked so a long list stays inside the URL limit). */
async function fetchLibraryTrapsByIds(ids: readonly string[]): Promise<Map<string, LibraryTrap>> {
  const rows = new Map<string, LibraryTrap>();
  for (let i = 0; i < ids.length; i += BY_IDS_CHUNK) {
    const { data, error } = await supabase.from("library_traps").select("*").in("id", ids.slice(i, i + BY_IDS_CHUNK));
    if (error) throw error;
    for (const row of data as LibraryTrap[]) rows.set(row.id, row);
  }
  return rows;
}

async function fetchLibraryTrap(id: string): Promise<LibraryTrap | null> {
  const { data, error } = await supabase.from("library_traps").select("*").eq("id", id).maybeSingle()
    .overrideTypes<LibraryTrap, { merge: false }>();
  if (error) throw error;
  return data;
}

async function fetchLibraryTrapsFrom(slugs: string[]): Promise<LibraryTrap[]> {
  const { data, error } = await supabase
    .from("library_traps")
    .select("*")
    .in("source", slugs)
    .order("name", { ascending: true })
    .overrideTypes<LibraryTrap[], { merge: false }>();
  if (error) throw error;
  return data;
}

/** The library traps of the sources this scope has enabled: what a list or picker
 *  OFFERS. Held until the enabled sources are known (`null`, see useLibrarySourceSlugs). */
export function useLibraryTraps() {
  const { slugs } = useLibrarySourceSlugs();
  const query = useQuery({
    queryKey: computed(() => [LIBRARY_KEY, "enabled", slugs.value] as const),
    queryFn: () => fetchLibraryTrapsFrom(slugs.value!),
    enabled: () => slugs.value !== null,
    staleTime: LIBRARY_STALE_MS,
  });
  // While the enabled sources are unknown the list is loading, not empty.
  return { ...query, isLoading: computed(() => query.isLoading.value || (slugs.value === null)) };
}

/** One library trap; held until `id` is a library id (a uuid is the DM's own). */
export function useLibraryTrap(id: MaybeRefOrGetter<string | null | undefined>) {
  return useQuery({
    queryKey: computed(() => [LIBRARY_KEY, toValue(id) ?? null] as const),
    queryFn: ({ queryKey: [, tid] }) => fetchLibraryTrap(tid!),
    enabled: () => {
      const v = toValue(id);
      return !!v && isLibraryId(v);
    },
    staleTime: LIBRARY_STALE_MS,
  });
}

/** Every trap a DM can pick: the library's, minus any the DM has an own copy
 *  of by name (see lib/dungeon-features/library.ts), plus all own traps. */
export function useTrapIndex(getOptions?: () => UseTrapsOptions) {
  const own = useTraps(getOptions);
  const library = useLibraryTraps();
  const data = computed<TrapEntry[] | undefined>(() => {
    if (!own.data.value || !library.data.value) return undefined;
    return shadowByName(library.data.value, own.data.value);
  });
  return {
    data,
    isLoading: computed(() => own.isLoading.value || library.isLoading.value),
    error: computed(() => own.error.value ?? library.error.value),
  };
}

/** Resolves STORED trap ids: all own traps, plus only the library rows `libraryIds`
 *  cites (uuids and blanks are ignored), enabled or not (#954). Never shadowed: an
 *  encounter or a room that cites the library row still means that row when the DM
 *  also owns one of the same name. Reads nothing from the library for no ids. */
export function useTrapResolver(
  getOptions: () => UseTrapsOptions,
  libraryIds: () => readonly (string | null | undefined)[],
) {
  const own = useTraps(getOptions);
  const cited = useRowsByIds<LibraryTrap>({
    keyRoot: [LIBRARY_KEY, "by-ids"],
    idLists: () => [normaliseIds(libraryIds()).filter(isLibraryId)],
    fetch: ([ids]) => fetchLibraryTrapsByIds(ids),
  });
  const byId = computed(() => {
    const map = new Map<string, TrapEntry>(cited.data.value);
    for (const row of own.data.value ?? []) map.set(row.id, row);
    return map;
  });
  return {
    byId,
    isLoading: computed(() => own.isLoading.value || cited.isLoading.value),
    error: own.error,
  };
}

/** Customize: copy a library trap into the DM's own traps, scoped to the active
 *  campaign. Returns the new Trap. */
export function useCloneLibraryTrap() {
  const qc = useQueryClient();
  const { activeCampaignId } = storeToRefs(useCampaignStore());
  return useMutation({
    mutationFn: (trap: LibraryTrap): Promise<Trap> =>
      createTrap(libraryTrapToInsert(trap, activeCampaignId.value)),
    onSuccess: () => qc.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}
