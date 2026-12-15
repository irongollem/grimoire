// Dungeon Craft (Dungeon Features) filters. Loot-table, notice-board and roll-table filters live with their pages.
import { defineStore } from "pinia";
import { ref, computed } from "vue";

export const useDungeonFeaturesUiStore = defineStore("ui:dungeonFeatures", () => {
  const dungeonFeaturesSearch = ref("");
  const dungeonFeaturesFilterType = ref("");

  const dungeonFeaturesHasActiveFilters = computed(
    () => dungeonFeaturesSearch.value !== "" || dungeonFeaturesFilterType.value !== "",
  );

  function resetDungeonFeaturesFilters() {
    dungeonFeaturesSearch.value = "";
    dungeonFeaturesFilterType.value = "";
  }

  return {
    dungeonFeaturesSearch,
    dungeonFeaturesFilterType,
    dungeonFeaturesHasActiveFilters,
    resetDungeonFeaturesFilters,
  };
});
