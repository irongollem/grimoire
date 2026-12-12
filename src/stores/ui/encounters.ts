// Encounter list filters, and how each campaign starts its fights.
import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { storagePerKey } from "./storagePerKey";
import { defaultStartFightPref, type StartFightPref } from "@/lib/encounters/startFight";

export const useEncountersUiStore = defineStore("ui:encounters", () => {
  // Encounter UI state
  const encountersSearch = ref("");
  const encountersHideFinished = ref(true);
  const encountersFilterQuestId = ref<"all" | "unassigned" | string>("all");

  const encountersHasActiveFilters = computed(
    () => encountersSearch.value !== "" || !encountersHideFinished.value || encountersFilterQuestId.value !== "all",
  );

  function resetEncountersFilters() {
    encountersSearch.value = "";
    encountersHideFinished.value = true;
    encountersFilterQuestId.value = "all";
  }

  // How the DM last started a fight (#1437), kept per campaign.
  const startFightPrefFor = storagePerKey<StartFightPref>("grimoire:encounters:start-fight", defaultStartFightPref);

  return {
    startFightPrefFor,
    encountersSearch,
    encountersHideFinished,
    encountersFilterQuestId,
    encountersHasActiveFilters,
    resetEncountersFilters,
  };
});
