// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";

vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));
vi.mock("@/composables/locations/useLocationPlacements", () => ({ useCreateLocationPlacement: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }) }));
vi.mock("@/composables/dungeon-features/useTraps", () => ({ useTrapIndex: () => ({ data: ref([]) }) }));
vi.mock("@/composables/dungeon-features/useDungeonFeatures", () => ({ useDungeonFeatureIndex: () => ({ data: ref([]) }) }));
vi.mock("@/composables/dungeon-features/useLootTables", () => ({ useLootTables: () => ({ data: ref([]) }) }));
vi.mock("@/composables/noticeBoards/useNoticeBoards", () => ({ useNoticeBoards: () => ({ data: ref([]) }) }));
vi.mock("@/composables/dungeon-features/useRollTables", () => ({
  useRollTables: () => ({
    data: ref([
      { id: "t1", name: "Rumours", name_patterns: null },
      { id: "c1", name: "Coastal", name_patterns: ["family"] },
    ]),
  }),
}));

import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import LocationPlacementAdd from "./LocationPlacementAdd.vue";

describe("LocationPlacementAdd", () => {
  // Bug caught: a name culture offered as a roll table to place on a place, where it could only be read as an encounter table.
  it("offers no name culture to place as a roll table", async () => {
    const w = mount(LocationPlacementAdd, { props: { locationId: "p1", placements: [] } });
    const kind = w.findAll("button").find((b) => b.text().includes("Roll Table"));
    await kind!.trigger("click");
    const options = (w.findComponent(EntityCombobox).props() as unknown as { options: { id: string }[] }).options;
    expect(options.map((o) => o.id)).toEqual(["t1"]);
  });
});
