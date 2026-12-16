import { computed } from "vue";
import { useCampaignRollTables, useLibraryRollTables } from "@/composables/dungeon-features/useRollTables";
import type { LibraryRollTable, RollTable } from "@/types/rollTable.types";

/**
 * Every table an entry can name (#1449): the campaign's own and the switched-on
 * library ones. Pass `wanted` so nothing is read until a table on screen names
 * another (`referencesTables`).
 */
export function useTableResolver(wanted: () => boolean = () => true) {
  const own = useCampaignRollTables(wanted);
  const library = useLibraryRollTables(wanted);

  const tables = computed<(RollTable | LibraryRollTable)[]>(() => [
    ...(own.data.value ?? []),
    ...(library.data.value ?? []),
  ]);
  const byId = computed(() => new Map(tables.value.map((t) => [t.id, t])));

  const resolve = (id: string) => byId.value.get(id) ?? null;
  const nameOf = (id: string) => {
    const table = resolve(id);
    return table ? table.name : null;
  };
  /** A roll made while this is true would report tables still on their way as missing. */
  const isLoading = computed(() => own.isLoading.value || library.isLoading.value);

  /** A named table may be absent only because its list could not be read. */
  const isError = computed(() => own.isError.value || library.isError.value);

  return { tables, resolve, nameOf, isLoading, isError };
}
