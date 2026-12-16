// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { useAskUiStore } from "@/stores/ui/ask";

const canOpen = ref(true);
const standalone = ref(false);
vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanOpenPlayerFamiliar: () => canOpen }));
vi.mock("@/composables/rules/useRuleset", () => ({ useContentScope: () => ({ standalone }) }));

import CharacterNameDie from "./CharacterNameDie.vue";

describe("CharacterNameDie", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    canOpen.value = true;
    standalone.value = false;
  });

  it("opens the Familiar on a Name card", async () => {
    await mount(CharacterNameDie).get('[data-testid="character-name-die"]').trigger("click");
    expect(useAskUiStore().pendingNames).toEqual({ cultureId: null });
  });

  // Bug caught: a die for someone with no player's Familiar, or for a character with no table's books, opening nothing.
  it.each([
    { why: "outside the player rule", open: false, alone: false },
    { why: "for a character with no table", open: true, alone: true },
  ])("is not drawn $why", ({ open, alone }) => {
    canOpen.value = open;
    standalone.value = alone;
    expect(mount(CharacterNameDie).find('[data-testid="character-name-die"]').exists()).toBe(false);
  });
});
