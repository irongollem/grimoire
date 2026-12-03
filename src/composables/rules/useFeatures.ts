import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { computed, type Ref } from "vue";
import { supabase, getCurrentUser } from "@/lib/supabase";
import type { ClassFeature, ClassFeatureInsert, ClassFeatureUpdate } from "@/types/feature.types";
import { useRuleset } from "@/composables/rules/useRuleset";
import type { RulesetKey } from "@/types/ruleset.types";
import { parseMechanics } from "@/rules/features/mechanics";
import type { OptionSet } from "@/rules/features/mechanics.types";

const QUERY_KEY = "class_features";

/**
 * The kinds offered where features are picked freely. A species' trait and a background's feature are dedicated to
 * what grants them (#1292 PR 7): they are read by id through the species or background that lists them, never offered
 * to a class editor's picker or the Abilities list.
 */
const FREE_KINDS = ["feature", "feat"];

async function fetchAll(ruleset: RulesetKey): Promise<ClassFeature[]> {
  const { data, error } = await supabase
    .from("class_features")
    .select("*")
    .in("kind", FREE_KINDS)
    .or(`ruleset.is.null,ruleset.eq.${ruleset}`)
    .order("name", { ascending: true });
  if (error) throw error;
  return data as ClassFeature[];
}

/** Every feat the caller can read, in every edition: the Codex Feats tab filters by edition itself. */
async function fetchAllFeats(): Promise<ClassFeature[]> {
  const { data, error } = await supabase
    .from("class_features")
    .select("*")
    .eq("kind", "feat")
    .order("name", { ascending: true });
  if (error) throw error;
  return data as ClassFeature[];
}

async function fetchOne(id: string): Promise<ClassFeature> {
  const { data, error } = await supabase
    .from("class_features")
    .select("*")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data as ClassFeature;
}

async function createFeature(input: ClassFeatureInsert): Promise<ClassFeature> {
  const user = getCurrentUser();
  const { data, error } = await supabase
    .from("class_features")
    .insert({ ...input, user_id: user!.id })
    .select()
    .single();
  if (error) throw error;
  return data as ClassFeature;
}

async function updateFeature(id: string, update: ClassFeatureUpdate): Promise<ClassFeature> {
  const { data, error } = await supabase
    .from("class_features")
    .update(update)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data as ClassFeature;
}

async function deleteFeature(id: string): Promise<void> {
  const { error } = await supabase.from("class_features").delete().eq("id", id);
  if (error) throw error;
}

/** Full list — used for EntityCombobox in the archetypes editor. staleTime Infinity since features change rarely. */
export function useAllFeatures() {
  const { ruleset } = useRuleset();
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, ruleset.value] as const),
    queryFn: ({ queryKey: [, rs] }) => fetchAll(rs),
    staleTime: Infinity,
  });
}

/** The Codex Feats tab. Not scoped to the table's ruleset, so its edition filter has both to choose from. */
export function useAllFeats() {
  return useQuery({
    queryKey: [QUERY_KEY, "feats"] as const,
    queryFn: fetchAllFeats,
    staleTime: Infinity,
  });
}

/** Ids per request: a filter of every trait of every species in a list would outgrow a URL. */
const IDS_PER_REQUEST = 100;

/** Feature rows by id, in any order; an id with no readable row is absent. */
export async function fetchFeaturesByIds(ids: readonly string[]): Promise<ClassFeature[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += IDS_PER_REQUEST) chunks.push(ids.slice(i, i + IDS_PER_REQUEST));
  const pages = await Promise.all(
    chunks.map(async (chunk) => {
      const { data, error } = await supabase.from("class_features").select("*").in("id", chunk);
      if (error) throw error;
      return data as ClassFeature[];
    }),
  );
  return pages.flat();
}

/**
 * Features by STORED id, with no ruleset filter: a subclass or class table
 * references its features by id, and a reference outlives the edition scoping
 * of `useAllFeatures` (a legacy 2014 subclass levelled by a 2024 character
 * would otherwise resolve to nothing). Ids that match no readable row are
 * absent from the result.
 */
export function useFeaturesByIds(ids: Ref<readonly string[]>) {
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, "by-ids", [...ids.value].sort()] as const),
    queryFn: ({ queryKey: [, , wanted] }) => fetchFeaturesByIds(wanted),
    enabled: () => ids.value.length > 0,
    staleTime: Infinity,
  });
}

/** One option of a fixed option set (an Artificer infusion): its own row, offered from `min_level` of the class that asks. */
export interface OptionRow {
  feature: ClassFeature;
  min_level: number;
}

/** Every readable row that is an option of `set`: the official ones and the DM's own homebrew (RLS decides which). */
async function fetchOptionRows(set: OptionSet): Promise<OptionRow[]> {
  const { data, error } = await supabase
    .from("class_features")
    .select("*")
    .eq("mechanics->option_of->>set", set)
    .order("name", { ascending: true });
  if (error) throw error;
  const rows: OptionRow[] = [];
  for (const feature of data as ClassFeature[]) {
    const option_of = parseMechanics(feature.mechanics).mechanics.option_of;
    if (option_of !== undefined && option_of.set === set) rows.push({ feature, min_level: option_of.min_level });
  }
  return rows;
}

export function useOptionSetRows(set: OptionSet, options: { enabled?: () => boolean } = {}) {
  return useQuery({
    enabled: options.enabled,
    queryKey: [QUERY_KEY, "option-of", set] as const,
    queryFn: () => fetchOptionRows(set),
    staleTime: Infinity,
  });
}

export function useFeature(id: Ref<string>) {
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, id.value] as const),
    queryFn: ({ queryKey: [, fid] }) => fetchOne(fid),
    enabled: () => !!id.value,
  });
}

export function useCreateFeature() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createFeature,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

export function useUpdateFeature() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: ClassFeatureUpdate }) =>
      updateFeature(id, update),
    onSuccess: (_data, { id }) => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, id] });
    },
  });
}

export function useDeleteFeature() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteFeature,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}
