import { defineComponent, h, ref } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";
import { safeSessionStorage } from "@/lib/safeLocalStorage";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";
import type { MonsterIndexEntry } from "@/types/monster.types";

const mocks = vi.hoisted(() => ({
  indexOptions: [] as { enabled?: boolean; sides?: string }[],
  index: [] as MonsterIndexEntry[],
  projection: [] as Record<string, unknown>[],
  projectionCalls: 0,
}));

vi.mock("@/composables/monsters/useMonsterIndex", () => ({
  useMonsterIndex: (getOptions?: () => { enabled?: boolean; sides?: string }) => {
    mocks.indexOptions.push(getOptions?.() ?? {});
    return { data: ref(mocks.index), isLoading: ref(false) };
  },
}));
vi.mock("@/composables/monsters/useMonsters", () => ({
  fetchPlayerVisibleMonsters: () => {
    mocks.projectionCalls += 1;
    return Promise.resolve(mocks.projection);
  },
}));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2024") }) }));

import { useWildShapeCandidates } from "./useWildShapeCandidates";
import { wildShapeRules } from "@/rules/wildshape";
import { useTableUiStore } from "@/aiTable/public/table";
import { useCampaignStore } from "@/stores/campaign";

const rules = wildShapeRules({ edition: "2024", druidLevel: 4, circleForms: false, combatWildShape: false, elementalWildShape: false, wisMod: 0 });

const entry = (id: string, name: string, over: Partial<MonsterIndexEntry> = {}): MonsterIndexEntry => ({
  id, name, monster_type: "beast", size: "medium", challenge_rating: "1/4", speed: "40 ft.", source: "x",
  source_title: null, image_url: null, portrait_focal_point: null, cutout_url: null, is_shared: true, campaign_id: null, user_id: null,
  ...over,
});

function run<T>(setup: () => T): T {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const pinia = createPinia();
  setActivePinia(pinia);
  let out!: T;
  mount(
    defineComponent({
      setup() {
        out = setup();
        return () => h("div");
      },
    }),
    { global: { plugins: [pinia, [VueQueryPlugin, { queryClient }]] } },
  );
  return out;
}

beforeEach(() => {
  mocks.indexOptions.length = 0;
  mocks.projectionCalls = 0;
  mocks.index = [
    entry("srd_wolf", "Wolf", { challenge_rating: "1/4" }),
    entry("srd_bear", "Brown Bear", { challenge_rating: "1" }),
    entry("srd_dragon", "Dragon", { monster_type: "dragon" }),
    entry("srd_crow", "Raven", { speed: "10 ft., fly 50 ft." }),
  ];
  mocks.projection = [
    { id: "u-1", name: "Homebrew Cat", monster_type: "beast", stat_block: { challenge_rating: "0", speed: "40 ft." } },
    { id: "u-2", name: "Hidden Beast", monster_type: "beast", stat_block: null },
  ];
});

// Playing a character is kept for the tab in session storage; a test must not hand it to the next one.
afterEach(() => safeSessionStorage().clear());

describe("useWildShapeCandidates", () => {
  it("a player gets the library half of the index plus the revealed custom beasts, lowest CR first", async () => {
    const { data } = run(() => {
      useCampaignStore().activeCampaignId = "camp-1";
      return useWildShapeCandidates(() => rules, () => ({ enabled: true }));
    });
    await flushPromises();
    expect(mocks.indexOptions.at(-1)).toEqual({ enabled: true, sides: "library" });
    // Level 4: CR 1/2 cap, no flying. The bear (CR 1), dragon and raven drop out; the unrevealed custom row has no stat block.
    expect(data.value.map((c) => c.name)).toEqual(["Homebrew Cat", "Wolf"]);
    expect(data.value[0]).toEqual({ id: "u-1", name: "Homebrew Cat", challenge_rating: "0", is_shared: false });
  });

  it("leaves out revealed custom beasts from another ruleset and legacy open5e imports, and keeps ruleset-less ones", async () => {
    const beast = { monster_type: "beast", stat_block: { challenge_rating: "0", speed: "40 ft." } };
    mocks.projection = [
      { id: "u-2024", name: "Table Cat", ruleset: "2024", ...beast },
      { id: "u-none", name: "Old Cat", ruleset: null, ...beast },
      { id: "u-2014", name: "Other Edition Cat", ruleset: "2014", ...beast },
      { id: "u-5e", name: "Imported Cat", ruleset: "2024", open5e_import: true, ...beast },
    ];
    const { data } = run(() => {
      useCampaignStore().activeCampaignId = "camp-1";
      return useWildShapeCandidates(() => rules, () => ({ enabled: true }));
    });
    await flushPromises();
    expect(data.value.map((c) => c.id).filter((id) => id.startsWith("u-")).sort()).toEqual(["u-2024", "u-none"]);
  });

  it("a DM playing a character reads what that character's player reads: the library half and the projection", async () => {
    const { data } = run(() => {
      useTableUiStore().enterTablePlay("m1");
      useCampaignStore().activeCampaignId = "camp-1";
      return useWildShapeCandidates(() => rules, () => ({ enabled: true }));
    });
    await flushPromises();
    // Fails if playing a character reads the DM's whole index again.
    expect(mocks.indexOptions.at(-1)).toEqual({ enabled: true, sides: "library" });
    expect(mocks.projectionCalls).toBe(1);
    expect(data.value.map((c) => c.name)).toEqual(["Homebrew Cat", "Wolf"]);
  });

  it("reads nothing while disabled", async () => {
    run(() => {
      useCampaignStore().activeCampaignId = "camp-1";
      return useWildShapeCandidates(() => rules, () => ({ enabled: false }));
    });
    await flushPromises();
    expect(mocks.indexOptions.at(-1)?.enabled).toBe(false);
    expect(mocks.projectionCalls).toBe(0);
  });
});
