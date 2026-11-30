// Party page filters: the Packs section's search and chips.
import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { useStorage } from "@vueuse/core";
import { safeLocalStorage } from "@/lib/safeLocalStorage";

export const usePartyUiStore = defineStore("ui:party", () => {
  const packsSearch = ref("");
  const packsAttuned = ref(false);
  const packsMagic = ref(false);
  const packsCursed = ref(false);

  const packsHasActiveFilters = computed(
    () => packsSearch.value.trim() !== "" || packsAttuned.value || packsMagic.value || packsCursed.value,
  );

  function resetPacksFilters() {
    packsSearch.value = "";
    packsAttuned.value = false;
    packsMagic.value = false;
    packsCursed.value = false;
  }

  // What the DM chose to keep from a character (#1292 6e), per campaign and character, on this device only: the
  // notice that a newcomer does not know what the party knows is computed on demand and nothing is stored in the
  // database, so "keep" is not a fact about the story. Not a filter over a list: persisted so a reload does not
  // ask again. The value is the set of gap keys (`kind:id`); a gap not in it brings the character back.
  const newcomerKept = useStorage<Record<string, string[]>>("grimoire:newcomer-kept", {}, safeLocalStorage());

  function newcomerKeptKey(campaignId: string | null, memberId: string): string {
    return `${campaignId ?? ""}:${memberId}`;
  }

  function keptGapKeys(campaignId: string | null, memberId: string): ReadonlySet<string> {
    return new Set(newcomerKept.value[newcomerKeptKey(campaignId, memberId)] ?? []);
  }

  function keepGaps(campaignId: string | null, memberId: string, gapKeys: readonly string[]) {
    const key = newcomerKeptKey(campaignId, memberId);
    newcomerKept.value = { ...newcomerKept.value, [key]: [...new Set([...(newcomerKept.value[key] ?? []), ...gapKeys])] };
  }

  return { newcomerKept, keptGapKeys, keepGaps, packsSearch, packsAttuned, packsMagic, packsCursed, packsHasActiveFilters, resetPacksFilters };
});
