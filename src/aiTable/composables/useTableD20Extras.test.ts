import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: ref([{ levels: 3 }]) }) }));
vi.mock("@/composables/party/useJackOfAllTrades", () => ({ useJackOfAllTrades: () => ({ jack: ref({ features: [] }) }) }));

import { useTableD20Extras } from "./useTableD20Extras";

const member = { id: "m", proficiency_bonus: 2, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };

describe("useTableD20Extras toggles", () => {
  // Bug caught: the played character's switched-on toggles (Draw In) never reaching the solo table's d20, so a feature that waits on one never applied.
  it("carries the toggles the character has switched on, and none when nothing is on", () => {
    expect(useTableD20Extras(() => ({ ...member, class_choices: { draw_in_active: true } }) as never).value?.toggles).toEqual(["draw_in"]);
    expect(useTableD20Extras(() => ({ ...member, class_choices: {} }) as never).value?.toggles).toEqual([]);
  });
});
