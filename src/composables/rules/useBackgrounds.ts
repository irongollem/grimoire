import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { computed, toValue, type MaybeRefOrGetter, type Ref } from "vue";
import { supabase, getCurrentUser } from "@/lib/supabase";
import type { Background, BackgroundInsert, BackgroundUpdate } from "@/types/background.types";
import { deleteFeatureRows, saveFeatureRows } from "@/composables/features/saveFeatureRows";
import { useFeaturesByIds } from "@/composables/rules/useFeatures";
import { featureMapOf, traitIdsOf } from "@/rules/speciesTraits";
import { backgroundFeatureOf, backgroundOriginFeatRow, backgroundRowIds } from "@/rules/backgroundFeatures";
import { deleteUnreferencedByPublicUrl } from "@/lib/storage";
import { useRuleset } from "@/composables/rules/useRuleset";
import { useLibrarySourceSlugs } from "@/composables/library/useEnabledSources";
import { isUuid } from "@/lib/library/contentIdentity";
// The split is by id shape, not by species: a uuid is a custom row, a slug is a library row.
import { indexById, splitSpeciesIds as splitIdsByStore } from "@/lib/library/speciesLookup";
import { mergeLibraryWithCustom } from "@/lib/library/libraryShadow";
import type { RulesetKey } from "@/types/ruleset.types";

const QUERY_KEY = "backgrounds";
const BY_IDS_KEY = "backgrounds-by-ids";
const LIBRARY_QUERY_KEY = "library-backgrounds";

/**
 * `party_members.background_id` is text and holds either a custom background uuid
 * or a shared `library_backgrounds` slug (epic #973). Library rows are read-only
 * everywhere: they are written only by an admin, through the seed script.
 */
export function isLibraryBackground(background: Pick<Background, "id">): boolean {
  return !isUuid(background.id);
}

/** What a background's source is called: its book's key, or what a DM typed on their own row. */
export function backgroundSourceKey(background: Background): string | null {
  return background.source_document_key ?? background.source;
}

/** The key of the book a library background belongs to, or null for the user's own. */
export function backgroundBookKey(background: Background): string | null {
  return isLibraryBackground(background) ? backgroundSourceKey(background) : null;
}

/** A `library_backgrounds` row in the shape the custom table's rows have. It has no owner. */
export function backgroundFromLibraryRow(row: Omit<Background, "user_id">): Background {
  return { ...row, user_id: "" };
}

async function fetchCustomBackgrounds(ruleset: RulesetKey): Promise<Background[]> {
  const { data, error } = await supabase
    .from("backgrounds")
    .select("*")
    .or(`ruleset.is.null,ruleset.eq.${ruleset}`)
    .order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []) as Background[];
}

async function fetchLibraryBackgrounds(enabledSlugs: string[], ruleset: RulesetKey): Promise<Background[]> {
  if (enabledSlugs.length === 0) return [];
  const { data, error } = await supabase
    .from("library_backgrounds")
    .select("*")
    .in("source", enabledSlugs)
    .eq("ruleset", ruleset)
    .order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => backgroundFromLibraryRow(row as Omit<Background, "user_id">));
}

async function fetchBackground(id: string): Promise<Background> {
  if (isUuid(id)) {
    const { data, error } = await supabase.from("backgrounds").select("*").eq("id", id).single();
    if (error) throw error;
    return data as Background;
  }
  const { data, error } = await supabase.from("library_backgrounds").select("*").eq("id", id).single();
  if (error) throw error;
  return backgroundFromLibraryRow(data as Omit<Background, "user_id">);
}

/**
 * A background write turns the draft `feature` into its feature row (updating the one the background lists, creating
 * one for a new feature, deleting one the draft no longer has), and a pick of an origin feat clears the notice that the
 * old one could not be found (a check holds the two apart).
 */
async function createBackground(bg: BackgroundInsert): Promise<Background> {
  const user = getCurrentUser();
  if (!user) throw new Error("Not authenticated");
  const { feature, ...columns } = bg;
  const created: string[] = [];
  const [ids] = await saveFeatureRows(
    "background_feature",
    [feature ? [feature] : []],
    {
      userId: user.id,
      campaignId: null,
      ruleset: columns.ruleset ?? null,
      source: columns.source ?? null,
      aiProvenance: columns.ai_provenance,
    },
    new Set(),
    { created },
  );
  const { data, error } = await supabase
    .from("backgrounds")
    .insert({
      ...columns,
      features: featureMapOf(ids!),
      origin_feat_unresolved: columns.origin_feat ? null : (columns.origin_feat_unresolved ?? null),
      user_id: user.id,
    })
    .select()
    .single();
  if (error) {
    // The feature row is nobody's without its background: take it back rather than leave it behind.
    await deleteFeatureRows(created).catch(() => undefined);
    throw error;
  }
  return data as Background;
}

async function updateBackground(id: string, update: BackgroundUpdate): Promise<Background> {
  const { feature, ...columns } = update;
  let features: Background["features"] | null = null;
  const created: string[] = [];
  let dropped: string[] = [];
  if (feature !== undefined) {
    const before = await fetchBackground(id);
    const ownIds = traitIdsOf(before.features);
    const [ids] = await saveFeatureRows(
      "background_feature",
      [feature ? [feature] : []],
      {
        userId: before.user_id,
        campaignId: null,
        ruleset: before.ruleset ?? null,
        source: columns.source === undefined ? before.source : columns.source,
        aiProvenance: columns.ai_provenance === undefined ? before.ai_provenance : columns.ai_provenance,
      },
      new Set(ownIds),
      // The old rows go only once the background no longer lists them.
      { deferDeletes: true, created },
    );
    features = featureMapOf(ids!);
    dropped = ownIds.filter((rowId) => !ids!.includes(rowId));
  }
  const { data, error } = await supabase
    .from("backgrounds")
    .update({
      ...columns,
      ...(features ? { features } : {}),
      ...(columns.origin_feat ? { origin_feat_unresolved: null } : {}),
    })
    .eq("id", id)
    .select()
    .single();
  if (error) {
    await deleteFeatureRows(created).catch(() => undefined);
    throw error;
  }
  await deleteFeatureRows(dropped);
  return data as Background;
}

async function deleteBackground(bg: Background): Promise<void> {
  const { error } = await supabase.from("backgrounds").delete().eq("id", bg.id);
  if (error) throw error;
  // By URL rather than by bucket: older art sits in asset-images, newer in
  // background-images (#978). And only when nothing else still points at it.
  await deleteUnreferencedByPublicUrl({ urls: [bg.image_url] });
}

/**
 * The backgrounds on offer: the library's entries from the books this scope reads
 * (in the scope's edition), plus the user's own. A custom row with the same book
 * identity as a library row shadows it, so a customised copy shows once.
 */
export function useBackgrounds() {
  const { ruleset } = useRuleset();
  const customQuery = useQuery({
    queryKey: computed(() => [QUERY_KEY, ruleset.value] as const),
    queryFn: ({ queryKey: [, rs] }) => fetchCustomBackgrounds(rs),
    staleTime: Infinity,
  });
  const { slugs: enabledSlugs, isLoading: sourcesLoading } = useLibrarySourceSlugs();
  const libraryQuery = useQuery({
    queryKey: computed(() => [LIBRARY_QUERY_KEY, enabledSlugs.value, ruleset.value] as const),
    queryFn: ({ queryKey: [, slugs, rs] }) => {
      if (slugs === null) throw new Error("useBackgrounds fetched without enabled sources");
      return fetchLibraryBackgrounds(slugs, rs);
    },
    enabled: () => enabledSlugs.value !== null,
    staleTime: Infinity,
  });

  const data = computed<Background[]>(() =>
    mergeLibraryWithCustom(libraryQuery.data.value ?? [], customQuery.data.value ?? []),
  );
  const isLoading = computed(
    () => customQuery.isLoading.value || sourcesLoading.value || libraryQuery.isLoading.value,
  );
  return { data, isLoading };
}

/** Background rows by id from both stores, whatever edition they belong to. */
async function fetchBackgroundsByIds(libraryIds: string[], customIds: string[]): Promise<Background[]> {
  const [library, custom] = await Promise.all([
    libraryIds.length === 0
      ? Promise.resolve<Background[]>([])
      : supabase
          .from("library_backgrounds")
          .select("*")
          .in("id", libraryIds)
          .then(({ data, error }) => {
            if (error) throw error;
            return (data ?? []).map((row) => backgroundFromLibraryRow(row as Omit<Background, "user_id">));
          }),
    customIds.length === 0
      ? Promise.resolve<Background[]>([])
      : supabase
          .from("backgrounds")
          .select("*")
          .in("id", customIds)
          .then(({ data, error }) => {
            if (error) throw error;
            return (data ?? []) as Background[];
          }),
  ]);
  return [...library, ...custom];
}

/**
 * The backgrounds these characters actually have, resolved by id and NOT filtered
 * by edition. `useBackgrounds` lists what is offered in the scope's edition, so a
 * lookup of what a character already has must not go through it (epic #943).
 */
export function useBackgroundsByIds(ids: MaybeRefOrGetter<readonly (string | null | undefined)[]>) {
  const split = computed(() => splitIdsByStore(toValue(ids)));
  const query = useQuery({
    queryKey: computed(() => [BY_IDS_KEY, split.value.libraryIds, split.value.customIds] as const),
    queryFn: ({ queryKey: [, libraryIds, customIds] }) => fetchBackgroundsByIds(libraryIds, customIds),
    enabled: () => split.value.libraryIds.length + split.value.customIds.length > 0,
    staleTime: Infinity,
  });
  const data = computed(() => indexById(query.data.value ?? []));
  const wanted = () => split.value.libraryIds.length + split.value.customIds.length > 0;
  /** Resolves once the background rows have loaded; at once when there are none to load. */
  async function settled(): Promise<void> {
    if (wanted() && query.data.value === undefined) await query.suspense();
  }
  return { data, isLoading: query.isLoading, error: query.error, settled };
}

/** Returns a Map<background_id, background_name> for the given characters' backgrounds. */
export function useBackgroundNameMap(ids: MaybeRefOrGetter<readonly (string | null | undefined)[]>) {
  const { data } = useBackgroundsByIds(ids);
  return computed(() => {
    const m = new Map<string, string>();
    for (const [id, bg] of data.value) m.set(id, bg.name);
    return m;
  });
}

/** Resolves against BOTH stores: the id may be a custom background uuid or a library slug. */
export function useBackground(id: Ref<string>) {
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, id.value] as const),
    queryFn: ({ queryKey: [, bgId] }) => fetchBackground(bgId),
    enabled: () => !!id.value,
  });
}

export function useCreateBackground() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createBackground,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: ["class_features"] });
    },
  });
}

export function useUpdateBackground() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: BackgroundUpdate }) =>
      updateBackground(id, update),
    onSuccess: (_d, { id }) => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, id] });
      queryClient.invalidateQueries({ queryKey: [BY_IDS_KEY] });
      // A character's row carries what its background grants (`origin_grants`).
      queryClient.invalidateQueries({ queryKey: ["party"] });
      queryClient.invalidateQueries({ queryKey: ["class_features"] });
    },
  });
}

export function useDeleteBackground() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteBackground,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: [BY_IDS_KEY] });
      // A character's row carries what its background grants (`origin_grants`).
      queryClient.invalidateQueries({ queryKey: ["party"] });
      queryClient.invalidateQueries({ queryKey: ["class_features"] });
    },
  });
}

/**
 * The rows backgrounds are made of, from one read: the feature each lists and the feat each grants. Rows are read by id
 * with no edition filter, as a character's own are. `featureOf` and `originFeatOf` answer for one background, null until
 * the rows have loaded (and for a background with none).
 */
export function useBackgroundFeatures(backgrounds: MaybeRefOrGetter<readonly Pick<Background, "features" | "origin_feat">[]>) {
  const ids = computed(() => [...new Set(toValue(backgrounds).flatMap((b) => backgroundRowIds(b)))]);
  const query = useFeaturesByIds(ids);
  const rowsById = computed(() => new Map((query.data.value ?? []).map((f) => [f.id, f])));
  return {
    rowsById,
    featureOf: (background: Pick<Background, "features"> | null | undefined) => backgroundFeatureOf(background, rowsById.value),
    originFeatOf: (background: Pick<Background, "origin_feat"> | null | undefined) => backgroundOriginFeatRow(background, rowsById.value),
    isPending: computed(() => ids.value.length > 0 && query.isPending.value),
    isError: computed(() => query.isError.value),
  };
}
