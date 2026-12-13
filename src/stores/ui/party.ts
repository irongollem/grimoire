// Party page filters (the Packs section's search and chips), and the search over one character's own pack.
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

  // One character's Inventory page (the player's /play inventory, and the DM's Inventory tab on the character):
  // a search over that pack. One query for both, since a person only ever has one of them open.
  const characterPackSearch = ref("");
  const characterPackHasActiveFilters = computed(() => characterPackSearch.value.trim() !== "");
  function resetCharacterPackFilters() {
    characterPackSearch.value = "";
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

  /**
   * Forgets kept keys that are no longer gaps (the row was shared, deleted or the character left), so the list does
   * not grow for ever. `current` is every character's gap keys as the server just returned them, for the campaign.
   */
  function pruneKeptGaps(campaignId: string | null, current: ReadonlyMap<string, readonly string[]>) {
    const prefix = `${campaignId ?? ""}:`;
    const next: Record<string, string[]> = {};
    let changed = false;
    for (const [key, kept] of Object.entries(newcomerKept.value)) {
      if (!key.startsWith(prefix)) {
        next[key] = kept;
        continue;
      }
      const live = new Set(current.get(key.slice(prefix.length)) ?? []);
      const still = kept.filter((gapKey) => live.has(gapKey));
      if (still.length !== kept.length) changed = true;
      if (still.length > 0) next[key] = still;
    }
    if (changed) newcomerKept.value = next;
  }

  return { newcomerKept, keptGapKeys, keepGaps, pruneKeptGaps, packsSearch, packsAttuned, packsMagic, packsCursed, packsHasActiveFilters, resetPacksFilters, characterPackSearch, characterPackHasActiveFilters, resetCharacterPackFilters };
});
