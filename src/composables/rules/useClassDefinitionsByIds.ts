import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { normaliseIds } from "@/composables/useRowsByIds";
import type { ClassRowRef } from "@/rules/features/classEngine";
import type { CustomClass, CustomSubclass, SystemClass } from "@/levelup/customTypes";

type DefinitionTable = "system_classes" | "custom_classes" | "custom_subclasses";

async function fetchRows<T>(table: DefinitionTable, ids: string[]): Promise<T[]> {
  const { data, error } = await supabase.from(table).select("*").in("id", ids);
  if (error) throw error;
  return (data ?? []) as T[];
}

/** One by-ids read: nothing is requested for no ids, and a changed id set has no data until its own rows are in. */
function useDefinitionRows<T>(table: DefinitionTable, root: string, ids: () => string[]) {
  const query = useQuery({
    queryKey: computed(() => [...(root === "system" ? ["system-classes-by-ids"] : [root, "by-ids"]), ids()] as const),
    queryFn: ({ queryKey }) => fetchRows<T>(table, queryKey[queryKey.length - 1] as string[]),
    enabled: () => ids().length > 0,
    staleTime: Infinity,
  });
  const loaded = () => ids().length === 0 || query.data.value !== undefined;
  const settled = async () => {
    if (!loaded()) await query.suspense();
  };
  return { rows: computed<T[]>(() => query.data.value ?? []), loaded, settled, error: () => query.error.value };
}

/**
 * The class and subclass definitions these `character_classes` rows point at, read by id and NOT filtered by edition
 * (a character whose class sits in another edition than the table's still resolves, epic #943; the lists
 * `useAllSystemClasses` etc. are what a picker offers). Full rows are read, so the feature
 * engine and the spellcasting derivation share one cache. `loaded` and `settled` speak for the CURRENT ids, never for an
 * older, smaller set.
 */
export function useClassDefinitionsByIds(rows: MaybeRefOrGetter<readonly ClassRowRef[] | undefined>) {
  const idsOf = (pick: (row: ClassRowRef) => string | null) => () =>
    normaliseIds((toValue(rows) ?? []).map(pick));
  const system = useDefinitionRows<SystemClass>("system_classes", "system", idsOf((r) => (r.class_definition_kind === "custom" ? null : r.class_definition_id)));
  const custom = useDefinitionRows<CustomClass>("custom_classes", "custom_classes", idsOf((r) => (r.class_definition_kind === "custom" ? r.class_definition_id : null)));
  const subclasses = useDefinitionRows<CustomSubclass>("custom_subclasses", "custom_subclasses", idsOf((r) => r.subclass_definition_id));

  const definitions = computed(() => ({
    system: system.rows.value,
    custom: custom.rows.value,
    subclasses: subclasses.rows.value,
  }));
  // Rows that have not loaded name no ids yet, which is not the same as a character with no classes.
  const loaded = computed(() => toValue(rows) !== undefined && system.loaded() && custom.loaded() && subclasses.loaded());
  /** True while the rows for the current ids are not in. A disabled query (no ids) is not pending. */
  const isPending = computed(() => !loaded.value);
  const error = computed(() => system.error() ?? custom.error() ?? subclasses.error() ?? null);
  async function settled(): Promise<void> {
    await Promise.all([system.settled(), custom.settled(), subclasses.settled()]);
  }
  return { definitions, loaded, isPending, error, settled };
}
