import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { CHARACTER_NAME_FORM, useAskFormFillStore } from "@/stores/ui/askFormFill";

const role = ref<"dm" | "player">("player");
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ get isPlayer() { return role.value === "player"; } }) }));
vi.mock("vue-router", () => ({ useRoute: () => ({ path: "/play/character", query: {} }) }));

// Each DM read as it is when a lens change left its rows in the cache: whether it may run, and data either way.
const { enabled, read } = vi.hoisted(() => {
  const enabled: Record<string, (() => boolean) | undefined> = {};
  const read = (name: string, rows: object[]) => (may?: () => boolean) => {
    enabled[name] = may;
    // Vue is not imported yet where the mocks are built: plain getters stand in for refs.
    return { data: { value: rows }, isPending: { get value() { return may?.() === false; } }, isError: { value: false } };
  };
  return { enabled, read };
});
vi.mock("@/composables/locations/useLocations", () => ({ useAllLocations: read("places", [{ id: "p", name: "Saltmere", parent_id: null }]) }));
vi.mock("@/composables/npcs/useNpcs", () => ({ useNpcs: read("npcs", [{ id: "n", name: "Mara" }]) }));
vi.mock("@/composables/factions/useFactions", () => ({
  useAllFactions: read("factions", [{ id: "f", name: "The Lantern" }]),
  useFactionNpcs: () => ({ data: ref(undefined), isPending: ref(true) }),
}));
vi.mock("@/composables/rules/useSpecies", () => ({
  useCampaignSpecies: () => ({
    data: ref([{ id: "own-elf", name: "Elf", campaign_id: "c1" }]),
    all: ref([{ id: "own-elf", name: "Elf", campaign_id: "c1" }, { id: "lib-elf", name: "elf", campaign_id: null }]),
    isLoading: ref(false),
  }),
}));

import { useNameContext } from "./useNameContext";

describe("useNameContext for a player", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    role.value = "player";
  });

  // Bugs caught: a player's card reading the DM's places, people or factions, using ones left in the cache, or waiting
  // for good on a read that never starts.
  it("starts none of the DM's reads and uses none of their rows", () => {
    const context = useNameContext();
    expect([enabled.places?.(), enabled.npcs?.(), enabled.factions?.()]).toEqual([false, false, false]);
    expect([...context.avoid.value]).toEqual([]);
    expect(context.wholeScope.value.names).toEqual([]);
    expect(context.loading.value).toBe(false);
  });

  // Bug caught: the card opening on Human beside a form that says Elf, or missing it because the form holds the other of
  // two rows of that name.
  it("starts on the species chosen in the open character form", () => {
    const context = useNameContext();
    expect(context.defaultSpecies.value).toBe("human");
    useAskFormFillStore().register(CHARACTER_NAME_FORM, { context: () => ({ speciesId: "lib-elf" }), apply: () => {} });
    expect(context.defaultSpecies.value).toBe("own-elf");
  });

  it("still reads all of it for the DM", () => {
    role.value = "dm";
    const context = useNameContext();
    expect([enabled.places?.(), enabled.npcs?.(), enabled.factions?.()]).toEqual([true, true, true]);
    expect(context.avoid.value.has("mara")).toBe(true);
  });
});
