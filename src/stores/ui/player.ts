// Player-portal UI state: people, spell accordions, bestiary, factions, locations, spells browse, location quick-view, the encounter side panel.
import { defineStore } from "pinia";
import { ref, computed } from "vue";
import type { SortDir } from "@/lib/noteSort";
import type { PlayerNpcSortField } from "@/lib/npcs/playerNpcSort";
import type { NpcStatus, NpcRelationship } from "@/types/npc.types";

export const usePlayerUiStore = defineStore("ui:player", () => {
  // Player People (NPC) filter state
  const playerPeopleSearch = ref("");
  const playerPeopleFilterRelationship = ref<NpcRelationship | "all">("all");
  const playerPeopleFilterStatus = ref<NpcStatus | "all">("all");
  const playerPeopleFilterLocation = ref("");
  // Ordering, not a filter: like the journal, it stays out of the active-filters check and Clear.
  const playerPeopleSortBy = ref<PlayerNpcSortField>("rating");
  const playerPeopleSortDir = ref<SortDir>("desc");
  // A view of the same list, not a filter: stays out of the active-filters check and Clear.
  const playerPeopleView = ref<"ledger" | "portraits">("ledger");

  const playerPeopleHasActiveFilters = computed(() =>
    playerPeopleSearch.value !== "" ||
    playerPeopleFilterRelationship.value !== "all" ||
    playerPeopleFilterStatus.value !== "all" ||
    playerPeopleFilterLocation.value !== ""
  );

  function resetPlayerPeopleFilters() {
    playerPeopleSearch.value = "";
    playerPeopleFilterRelationship.value = "all";
    playerPeopleFilterStatus.value = "all";
    playerPeopleFilterLocation.value = "";
  }

  // Player spell accordion — which levels are expanded (cantrips = 0, open by default)
  const playerSpellOpenLevels = ref<number[]>([0]);

  function togglePlayerSpellLevel(level: number) {
    const idx = playerSpellOpenLevels.value.indexOf(level);
    if (idx >= 0) playerSpellOpenLevels.value.splice(idx, 1);
    else playerSpellOpenLevels.value.push(level);
  }

  function resetPlayerSpellOpenLevels() {
    playerSpellOpenLevels.value = [0];
  }

  // Player innate spell accordion — which source groups are expanded
  const playerInnateOpenSources = ref<string[]>([]);

  function togglePlayerInnateSource(label: string) {
    const idx = playerInnateOpenSources.value.indexOf(label);
    if (idx >= 0) playerInnateOpenSources.value.splice(idx, 1);
    else playerInnateOpenSources.value.push(label);
  }

  // Player location quick-view dialog — opened from @location chips in rich text
  // (journal, quests, etc.) so a player can peek at a location without leaving
  // the page they're reading. Null = closed.
  const playerLocationDialogId = ref<string | null>(null);
  function openPlayerLocationDialog(id: string) {
    playerLocationDialogId.value = id;
  }
  function closePlayerLocationDialog() {
    playerLocationDialogId.value = null;
  }

  // The encounter side panel (md and up). Not persisted; PlayerLayout opens it when a fight reaches the
  // player and shuts it when the portal is left.
  const encounterPanelOpen = ref(false);

  // Player Bestiary UI state
  const playerBestiarySearch = ref("");

  const playerBestiaryHasActiveFilters = computed(
    () => playerBestiarySearch.value !== "",
  );

  function resetPlayerBestiaryFilters() {
    playerBestiarySearch.value = "";
  }

  // Player Factions UI state
  const playerFactionsSearch = ref("");

  const playerFactionsHasActiveFilters = computed(
    () => playerFactionsSearch.value !== "",
  );

  function resetPlayerFactionsFilters() {
    playerFactionsSearch.value = "";
  }

  // Player Locations (Atlas) UI state
  const playerLocationsSearch = ref("");
  const playerLocationsFilterType = ref("all");

  const playerLocationsHasActiveFilters = computed(
    () =>
      playerLocationsSearch.value !== "" ||
      playerLocationsFilterType.value !== "all",
  );

  function resetPlayerLocationsFilters() {
    playerLocationsSearch.value = "";
    playerLocationsFilterType.value = "all";
  }

  // Player Spells (browse tab) UI state.
  // The class filter defaults to the player's own class (seeded by the view), so
  // it is intentionally excluded from hasActiveFilters / reset — Clear targets
  // the search/level/school filters and leaves the class selection intact. All
  // four still live here so they survive navigation within a session.
  const playerSpellsSearch = ref("");
  const playerSpellsLevelFilter = ref("");
  const playerSpellsSchoolFilter = ref("");
  const playerSpellsClassFilter = ref("");

  const playerSpellsHasActiveFilters = computed(
    () =>
      playerSpellsSearch.value !== "" ||
      playerSpellsLevelFilter.value !== "" ||
      playerSpellsSchoolFilter.value !== "",
  );

  function resetPlayerSpellsFilters() {
    playerSpellsSearch.value = "";
    playerSpellsLevelFilter.value = "";
    playerSpellsSchoolFilter.value = "";
  }

  return {
    playerPeopleSearch,
    playerPeopleFilterRelationship,
    playerPeopleFilterStatus,
    playerPeopleFilterLocation,
    playerPeopleSortBy,
    playerPeopleSortDir,
    playerPeopleView,
    playerPeopleHasActiveFilters,
    resetPlayerPeopleFilters,
    playerSpellOpenLevels,
    togglePlayerSpellLevel,
    resetPlayerSpellOpenLevels,
    playerInnateOpenSources,
    togglePlayerInnateSource,
    playerLocationDialogId,
    openPlayerLocationDialog,
    closePlayerLocationDialog,
    encounterPanelOpen,
    playerBestiarySearch,
    playerBestiaryHasActiveFilters,
    resetPlayerBestiaryFilters,
    playerFactionsSearch,
    playerFactionsHasActiveFilters,
    resetPlayerFactionsFilters,
    playerLocationsSearch,
    playerLocationsFilterType,
    playerLocationsHasActiveFilters,
    resetPlayerLocationsFilters,
    playerSpellsSearch,
    playerSpellsLevelFilter,
    playerSpellsSchoolFilter,
    playerSpellsClassFilter,
    playerSpellsHasActiveFilters,
    resetPlayerSpellsFilters,
  };
});
