// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";

vi.mock("@/composables/dungeon-features/useRollTables", () => ({
  useRollTables: () => ({
    data: ref([
      { id: "t1", name: "Rumours", dice: "1d6", entries: [{}], name_patterns: null },
      { id: "c1", name: "Coastal", dice: null, entries: [{}, {}], name_patterns: ["family"] },
    ]),
    isLoading: ref(false),
  }),
}));

import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import RollTableCardSettings from "./RollTableCardSettings.vue";

describe("RollTableCardSettings", () => {
  // Bug caught: a name culture offered as the table a dashboard card rolls, so the card would roll a syllable.
  it("offers no name culture to roll", () => {
    const w = mount(RollTableCardSettings);
    const options = (w.findComponent(EntityCombobox).props() as unknown as { options: { id: string }[] }).options;
    expect(options.map((o) => o.id)).toEqual(["t1"]);
  });
});
