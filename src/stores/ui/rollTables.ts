// Roll Tables list filters.
import { defineStore } from "pinia";
import { ref, computed } from "vue";

export const useRollTablesUiStore = defineStore("ui:rollTables", () => {
  const rollTablesSearch = ref("");
  const rollTablesDieFilter = ref("");

  const rollTablesHasActiveFilters = computed(
    () => rollTablesSearch.value !== "" || rollTablesDieFilter.value !== "",
  );

  function resetRollTableFilters() {
    rollTablesSearch.value = "";
    rollTablesDieFilter.value = "";
  }

  return { rollTablesSearch, rollTablesDieFilter, rollTablesHasActiveFilters, resetRollTableFilters };
});
