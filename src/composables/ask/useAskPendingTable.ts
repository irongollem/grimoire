/**
 * A table something asked the Familiar to roll (`ui.openTable`: the shelf, a table's page, the list; #1449). Taken from
 * the store once, held until the tables are in, then rolled once into the thread.
 */
import { ref, watch } from "vue";
import { isCultureTable } from "@/lib/dungeon-features/cultureEditor";
import { rollOnTable, type RollTableRollResult } from "@/lib/rollTables/rollTableRoll";
import { useFamiliarTables } from "@/composables/ask/useFamiliarTables";
import { useAskUiStore } from "@/stores/ui/ask";

export interface AskPendingTableDeps {
  campaignId: () => string | null;
  /** A request has arrived: the thread is what to show, whatever the tables still need. */
  taken: () => void;
  /** The table is a name culture: parts are built from, never rolled, so it is a Name card with this culture picked. */
  names: (cultureId: string) => void;
  rolled: (table: { id: string; name: string; dice: string | null }, roll: RollTableRollResult) => void;
  failed: (message: string) => void;
}

export function useAskPendingTable(deps: AskPendingTableDeps) {
  const ui = useAskUiStore();
  const waiting = ref<string | null>(null);
  const tables = useFamiliarTables(() => waiting.value !== null);

  watch(
    () => ui.pendingTable,
    (pending) => {
      if (pending === null) return;
      waiting.value = ui.takePendingTable();
      deps.taken();
    },
    { immediate: true },
  );
  // A request belongs to the campaign it was made in.
  watch(deps.campaignId, () => { waiting.value = null; });

  watch(
    [waiting, tables.ready, tables.failed],
    ([id, ready, failed]) => {
      if (id === null || (!ready && !failed)) return;
      waiting.value = null;
      if (failed) return deps.failed("Your roll tables could not be read. Try again.");
      const table = tables.resolve(id);
      if (!table) return deps.failed("That roll table is not in this campaign.");
      if (isCultureTable(table)) return deps.names(table.id);
      deps.rolled(table, rollOnTable(table, tables.resolve));
    },
    { immediate: true },
  );
}
