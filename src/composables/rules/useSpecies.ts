import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { computed, type MaybeRefOrGetter, toValue, type Ref } from "vue";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { deleteUnreferencedByPublicUrl } from "@/lib/storage";
import type { Species, SpeciesInsert, SpeciesSubrace, SpeciesSubraceDraft, SpeciesTraitDraft, SpeciesUpdate } from "@/types/species.types";
import { featureMapOf, speciesTraitIds, traitIdsOf, traitRowsOf } from "@/rules/speciesTraits";
import { fetchFeaturesByIds } from "@/composables/rules/useFeatures";
import { useLibrarySourceSlugs } from "@/composables/library/useEnabledSources";
import { isUuid } from "@/lib/library/contentIdentity";
import { indexById, splitSpeciesIds } from "@/lib/library/speciesLookup";
import { mergeLibraryWithCustom } from "@/lib/library/libraryShadow";
import { useRuleset } from "@/composables/rules/useRuleset";
import { useCampaignStore } from "@/stores/campaign";
import { allowedSpecies } from "@/lib/campaignContentGating";
import type { RulesetKey } from "@/types/ruleset.types";

const QUERY_KEY = "species";

/** A species write changes the species, the rows its traits are, and every read of either by id. */
function invalidateSpecies(queryClient: ReturnType<typeof useQueryClient>, id?: string) {
  queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
  if (id) queryClient.invalidateQueries({ queryKey: [QUERY_KEY, id] });
  queryClient.invalidateQueries({ queryKey: ["species-by-ids"] });
  queryClient.invalidateQueries({ queryKey: ["class_features"] });
}
const LIBRARY_QUERY_KEY = "library-species";

async function fetchAllSpecies(ruleset: RulesetKey): Promise<Species[]> {
  const { data, error } = await supabase
    .from("species")
    .select("*")
    .or(`ruleset.is.null,ruleset.eq.${ruleset}`)
    .order("name", { ascending: true });
  if (error) throw error;
  return data as Species[];
}

async function fetchSpecies(id: string): Promise<Species> {
  const { data, error } = await supabase.from("species").select("*").eq("id", id).single();
  if (error) throw error;
  return data as Species;
}

/** Who the trait rows of a species belong to: the species' own owner, campaign, edition and book. */
interface TraitScope {
  userId: string;
  campaignId: string | null;
  ruleset: string | null;
  source: string | null;
  aiProvenance: unknown;
}

/**
 * Saves a species' trait drafts as feature rows and returns their ids in order. A draft whose id the species already
 * lists (`ownIds`) is updated in place; any other is a new row, so a draft taken from a library species (whose rows
 * are nobody's to edit) becomes the writer's own copy. Rows the species listed and no draft keeps are deleted.
 */
async function saveTraitRows(
  groups: readonly (readonly SpeciesTraitDraft[])[],
  scope: TraitScope,
  ownIds: ReadonlySet<string>,
): Promise<{ result: string[][]; dropped: string[] }> {
  const kept = new Set<string>();
  const result: string[][] = [];
  for (const drafts of groups) {
    const ids: string[] = [];
    for (const draft of drafts) {
      if (draft.id && ownIds.has(draft.id)) {
        const { error } = await supabase
          .from("class_features")
          .update({ name: draft.name, description: draft.description, mechanics: draft.mechanics })
          .eq("id", draft.id);
        if (error) throw error;
        kept.add(draft.id);
        ids.push(draft.id);
        continue;
      }
      const { data, error } = await supabase
        .from("class_features")
        .insert({
          user_id: scope.userId,
          campaign_id: scope.campaignId,
          name: draft.name,
          description: draft.description,
          kind: "species_trait",
          ruleset: scope.ruleset,
          source: scope.source,
          mechanics: draft.mechanics,
          ai_provenance: scope.aiProvenance ?? null,
        })
        .select("id")
        .single();
      if (error) throw error;
      ids.push(data.id as string);
    }
    result.push(ids);
  }
  // The rows no draft kept are deleted by the caller once the species no longer lists them: a failed species write must
  // not leave a map naming rows that are gone.
  return { result, dropped: [...ownIds].filter((id) => !kept.has(id)) };
}

async function deleteTraitRows(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await supabase.from("class_features").delete().in("id", ids);
  if (error) throw error;
}

/** The species' own drafts, then each subrace's, saved; the `features` maps they come to. */
async function saveSpeciesTraits(
  traits: readonly SpeciesTraitDraft[],
  subraces: readonly SpeciesSubraceDraft[] | null | undefined,
  scope: TraitScope,
  ownIds: ReadonlySet<string>,
): Promise<{ features: Species["features"]; subraces: SpeciesSubrace[] | null; dropped: string[] }> {
  const { result, dropped } = await saveTraitRows([traits, ...(subraces ?? []).map((sub) => sub.traits)], scope, ownIds);
  const [own, ...perSubrace] = result;
  return {
    dropped,
    features: featureMapOf(own),
    subraces: subraces
      ? subraces.map(({ traits: _drafts, ...sub }, i) => ({ ...sub, features: featureMapOf(perSubrace[i]) }))
      : null,
  };
}

async function createSpecies(species: SpeciesInsert): Promise<Species> {
  const user = getCurrentUser();
  const { traits, subraces, ...columns } = species;
  const saved = await saveSpeciesTraits(
    traits,
    subraces,
    {
      userId: user!.id,
      campaignId: columns.campaign_id ?? null,
      ruleset: columns.ruleset ?? null,
      source: columns.source ?? null,
      aiProvenance: columns.ai_provenance,
    },
    new Set(),
  );
  const { data, error } = await supabase
    .from("species")
    .insert({ ...columns, features: saved.features, subraces: saved.subraces, user_id: user!.id })
    .select()
    .single();
  if (error) throw error;
  return data as Species;
}

async function updateSpecies(id: string, update: SpeciesUpdate): Promise<Species> {
  const { traits, subraces, ...columns } = update;
  if (subraces !== undefined && traits === undefined) {
    throw new Error("A species' subraces are written with its traits: their trait rows are saved together");
  }
  let features: Awaited<ReturnType<typeof saveSpeciesTraits>> | null = null;
  if (traits !== undefined) {
    const before = await fetchSpecies(id);
    // Without subraces in the update, only the species' own rows are the draft's to keep or drop.
    const ownIds = subraces === undefined ? traitIdsOf(before.features) : speciesTraitIds(before);
    features = await saveSpeciesTraits(
      traits,
      subraces === undefined ? [] : subraces,
      {
        userId: before.user_id,
        campaignId: before.campaign_id,
        ruleset: before.ruleset ?? null,
        source: columns.source === undefined ? before.source : columns.source,
        aiProvenance: before.ai_provenance,
      },
      new Set(ownIds),
    );
  }
  const { data, error } = await supabase
    .from("species")
    .update({
      ...columns,
      ...(features ? { features: features.features, ...(subraces === undefined ? {} : { subraces: features.subraces }) } : {}),
    })
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  await deleteTraitRows(features?.dropped ?? []);
  return data as Species;
}

async function deleteSpecies(species: Species): Promise<void> {
  const { error } = await supabase.from("species").delete().eq("id", species.id);
  if (error) throw error;
  await deleteUnreferencedByPublicUrl({ urls: [species.image_url] });
}

async function fetchLibrarySpecies(enabledSlugs: string[], ruleset: RulesetKey): Promise<Species[]> {
  if (enabledSlugs.length === 0) return [];
  const { data, error } = await supabase
    .from("library_species")
    .select("*")
    .in("source", enabledSlugs)
    .eq("ruleset", ruleset)
    .order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    ...row,
    user_id: "",
    campaign_id: null,
  })) as Species[];
}


/** Returns SRD species filtered by the campaign's enabled sources + the user's
 *  custom species, sorted by name. Dedupe: a custom row with matching source
 *  identity (or, for legacy rows, matching lowercase name) shadows the srd row. */
export function useAllSpecies() {
  const { ruleset } = useRuleset();
  const customQuery = useQuery({
    queryKey: computed(() => [QUERY_KEY, ruleset.value] as const),
    queryFn: ({ queryKey: [, rs] }) => fetchAllSpecies(rs),
    staleTime: Infinity,
  });
  const { slugs: enabledSlugs, isLoading: sourcesLoading } = useLibrarySourceSlugs();

  const libraryQuery = useQuery({
    queryKey: computed(() => [LIBRARY_QUERY_KEY, enabledSlugs.value, ruleset.value] as const),
    queryFn: ({ queryKey: [, slugs, rs] }) => {
      if (slugs === null) throw new Error("useAllSpecies fetched without enabled sources");
      return fetchLibrarySpecies(slugs, rs);
    },
    enabled: () => enabledSlugs.value !== null,
    staleTime: Infinity,
  });

  const data = computed<Species[]>(() =>
    mergeLibraryWithCustom(libraryQuery.data.value ?? [], customQuery.data.value ?? []),
  );

  const isLoading = computed(
    () => customQuery.isLoading.value || sourcesLoading.value || libraryQuery.isLoading.value,
  );

  return { data, isLoading };
}

/** {@link useAllSpecies} narrowed to what the active campaign permits: the DM's
 *  `disabled_species_ids` blocklist and species exclusive to another campaign
 *  are dropped. **Every species picker must use `data`** — DM and player alike;
 *  the blocklist is a table rule, not DM-UI decoration (#566).
 *
 *  `all` is the ungated list, for resolving a species a character already has:
 *  disabling a species hides it from the pickers, it does not erase it from the
 *  characters who picked it first. */
export function useCampaignSpecies() {
  const { data: all, isLoading } = useAllSpecies();
  const campaign = useCampaignStore();
  const data = computed(() =>
    allowedSpecies(all.value, {
      campaignId: campaign.activeCampaignId,
      disabledIds: campaign.activeCampaign?.disabled_species_ids,
    }),
  );
  return { data, all, isLoading };
}

/** Species rows by id from both stores, whatever edition they belong to. */
async function fetchSpeciesByIds(libraryIds: string[], customIds: string[]): Promise<Species[]> {
  const [library, custom] = await Promise.all([
    libraryIds.length === 0
      ? Promise.resolve<Species[]>([])
      : supabase
          .from("library_species")
          .select("*")
          .in("id", libraryIds)
          .then(({ data, error }) => {
            if (error) throw error;
            return (data ?? []).map((row) => ({ ...row, user_id: "", campaign_id: null })) as Species[];
          }),
    customIds.length === 0
      ? Promise.resolve<Species[]>([])
      : supabase
          .from("species")
          .select("*")
          .in("id", customIds)
          .then(({ data, error }) => {
            if (error) throw error;
            return (data ?? []) as Species[];
          }),
  ]);
  return [...library, ...custom];
}

/**
 * The species these characters actually have, resolved by id and NOT filtered by
 * edition. `useAllSpecies` lists what is offered in the scope's edition, so a
 * lookup of what a character already has must not go through it: a character of
 * the other edition would find nothing (epic #943). For callers with no
 * per-character scope to hang a lookup on (a flat list, a prompt builder).
 */
export function useSpeciesByIds(ids: MaybeRefOrGetter<readonly (string | null | undefined)[]>) {
  const split = computed(() => splitSpeciesIds(toValue(ids)));
  const query = useQuery({
    queryKey: computed(() => ["species-by-ids", split.value.libraryIds, split.value.customIds] as const),
    queryFn: ({ queryKey: [, libraryIds, customIds] }) => fetchSpeciesByIds(libraryIds, customIds),
    enabled: () => split.value.libraryIds.length + split.value.customIds.length > 0,
    staleTime: Infinity,
  });
  const data = computed(() => indexById(query.data.value ?? []));
  const wanted = () => split.value.libraryIds.length + split.value.customIds.length > 0;
  /** Resolves once the species rows have loaded; at once when there are none to load. */
  async function settled(): Promise<void> {
    if (wanted() && query.data.value === undefined) await query.suspense();
  }
  return { data, isLoading: query.isLoading, settled };
}

/**
 * Species names for a list of characters, looked up once for the whole list.
 * Returns a function from a member to the name of the species it has (or null
 * while loading / when it has none). Resolved by id, so a character of either
 * edition finds its own species whatever edition the campaign is in.
 */
export function useSpeciesNames(members: MaybeRefOrGetter<readonly { species_id: string | null }[]>) {
  const { data: speciesById } = useSpeciesByIds(() => toValue(members).map((m) => m.species_id));
  return (member: { species_id: string | null }): string | null =>
    member.species_id ? (speciesById.value.get(member.species_id)?.name ?? null) : null;
}

/** One species by id: a custom uuid from `species`, or a text id from the shared `library_species`. */
export async function fetchResolvedSpecies(id: string): Promise<Species> {
  if (!isUuid(id)) {
    const { data, error } = await supabase
      .from("library_species")
      .select("*")
      .eq("id", id)
      .single();
    if (error) throw error;
    return { ...data, user_id: "", campaign_id: null } as Species;
  }
  return fetchSpecies(id);
}

/** Resolves against BOTH stores — a text id may be a custom species uuid or a
 *  shared library_species slug (party_members.species_id / disguise_species_id
 *  hold either, migration 20260724000003). Consumers (SpeciesDetail, player
 *  views) get transparent resolution with no signature change. */
export function useSpecies(id: Ref<string>) {
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, id.value] as const),
    queryFn: ({ queryKey: [, sid] }) => fetchResolvedSpecies(sid),
    enabled: () => !!id.value,
  });
}

/** Trivial companion to {@link useSpecies}: whether `id` resolves against the
 *  shared library_species table rather than the user's custom species table. Lets
 *  UI gate a "Customize" affordance without a second query. */
export function useIsLibrarySpecies(id: Ref<string>) {
  return computed(() => !!id.value && !isUuid(id.value));
}

export function useCreateSpecies() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createSpecies,
    onSuccess: () => invalidateSpecies(queryClient),
  });
}

export function useUpdateSpecies() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: SpeciesUpdate }) =>
      updateSpecies(id, update),
    onSuccess: (_data, { id }) => invalidateSpecies(queryClient, id),
  });
}

export function useDeleteSpecies() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteSpecies,
    onSuccess: () => invalidateSpecies(queryClient),
  });
}

/** Clone an SRD species into the user's own collection, so a DM can enrich the
 *  Open5e-sourced defaults (subraces, granted spells, shapeshifting, art) with
 *  homebrew content. Mirrors {@link useCloneLibraryMonster}: the clone carries the
 *  same source identity, so it shadows the shared row in every merged
 *  {@link useAllSpecies} list afterwards. */
export function useCloneLibrarySpecies() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (librarySpecies: Species): Promise<Species> => {
      const {
        name, description, size, avg_height, avg_weight, speed,
        ability_score_increases, languages, tags, source, subraces,
        image_url, focal_point, is_shapeshifter, granted_spells,
        ruleset, conceptual_key, source_document_key, source_record_key,
        source_revision, source_license, provenance,
      } = librarySpecies;
      // The library's trait rows are nobody's to edit, so the clone gets rows of its own, copied.
      const rows = new Map((await fetchFeaturesByIds(speciesTraitIds(librarySpecies))).map((row) => [row.id, row]));
      const draftsOf = (map: Species["features"] | null | undefined): SpeciesTraitDraft[] =>
        traitRowsOf(map, rows).map((row) => ({ name: row.name, description: row.description ?? "", mechanics: row.mechanics }));
      return createSpecies({
        name,
        description,
        size,
        avg_height,
        avg_weight,
        speed,
        ability_score_increases,
        traits: draftsOf(librarySpecies.features),
        languages,
        tags,
        source,
        subraces: subraces?.map(({ features, ...sub }) => ({ ...sub, traits: draftsOf(features) })) ?? null,
        image_url,
        focal_point,
        is_shapeshifter,
        granted_spells,
        ruleset,
        conceptual_key,
        source_document_key,
        source_record_key,
        source_revision,
        source_license,
        provenance,
      });
    },
    onSuccess: () => invalidateSpecies(queryClient),
  });
}
