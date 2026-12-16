import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const rows = vi.hoisted(() => ({ value: [] as { id: string; name: string; name_patterns: string[] | null }[] }));
const askedIds = vi.hoisted(() => ({ value: [] as string[] }));
vi.mock("@/composables/dungeon-features/useRollTables", () => ({
  useRollTables: () => ({ data: ref(rows.value), isError: ref(false) }),
}));
vi.mock("@/composables/locations/useLocationPlacements", async () => {
  const { computed } = await import("vue");
  return {
    useEntityPlacementsFor: (_kind: string, ids: { value: string[] }) => {
      askedIds.value = ids.value;
      return { data: computed(() => ids.value.map((id) => ({ roll_table_id: id, location_id: `place-${id}` }))), isError: ref(false) };
    },
  };
});

import { usePlacedTables } from "./usePlacedTables";

describe("usePlacedTables", () => {
  // Bug caught: a name culture placed on a place read as a table the place can roll (an encounter table, a habitat).
  it("leaves name cultures out, in the placements asked for and in the list", () => {
    rows.value = [
      { id: "t1", name: "Wandering folk", name_patterns: null },
      { id: "c1", name: "Coastal", name_patterns: ["family"] },
    ];
    expect(usePlacedTables().value).toEqual([{ id: "t1", name: "Wandering folk", placeId: "place-t1" }]);
    expect(askedIds.value).toEqual(["t1"]);
  });
});
