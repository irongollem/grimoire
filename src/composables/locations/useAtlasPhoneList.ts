import { computed, ref, watch, type Ref } from "vue";
import { cutRows, levelRows, levelTrail, openingLevel, parentLevel } from "@/lib/locations/phoneList";
import type { AtlasIndex } from "@/lib/locations/tree";

/**
 * Where the phone's place list stands (#1460, design 13 frame 19): one level at a time. Until the DM drills or goes
 * up it follows the place on the table (the list opens beside what they are looking at); a pick, a travel or a new
 * place on the table sets it back. Kept here, not in the UI store, because it is only the list's own position and
 * should not outlive the table's place.
 */
export function useAtlasPhoneList(index: Readonly<Ref<AtlasIndex>>, placeId: Readonly<Ref<string | null>>) {
  /** `undefined`: not moved by the DM, follow the place on the table. */
  const chosen = ref<string | null | undefined>(undefined);
  const showAll = ref(false);

  const level = computed<string | null>(() => {
    const picked = chosen.value;
    if (picked === undefined) return openingLevel(index.value, placeId.value);
    // A level whose place has since gone is not one the DM can leave from; fall back to the table.
    return picked === null || index.value.byId.has(picked) ? picked : openingLevel(index.value, placeId.value);
  });

  watch(placeId, () => {
    chosen.value = undefined;
  });
  watch(level, () => {
    showAll.value = false;
  });

  const rows = computed(() => levelRows(index.value, level.value));
  const cut = computed(() => (showAll.value ? { shown: rows.value, more: 0 } : cutRows(rows.value)));
  const trail = computed(() => levelTrail(index.value, level.value));
  const levelPlace = computed(() => (level.value === null ? null : (index.value.byId.get(level.value) ?? null)));
  /** The place "Up" leads to; null when Up leads to the top level, or there is nowhere up. */
  const parent = computed(() => {
    if (level.value === null) return null;
    const parentId = parentLevel(index.value, level.value);
    return parentId === null ? null : (index.value.byId.get(parentId) ?? null);
  });
  const canGoUp = computed(() => level.value !== null);

  function drill(id: string) {
    chosen.value = id;
  }
  function up() {
    if (level.value !== null) chosen.value = parentLevel(index.value, level.value);
  }

  return { level, levelPlace, parent, canGoUp, trail, rows, shown: computed(() => cut.value.shown), more: computed(() => cut.value.more), showAll: () => { showAll.value = true; }, drill, up };
}
