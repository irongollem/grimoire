import { mount, enableAutoUnmount, flushPromises, DOMWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useVirtualGridViewport } from "@/components/common/list/virtualGridTestViewport";
import EncounterList from "./EncounterList.vue";
import { useListLayout, type ListLayout } from "@/composables/useListLayout";
import { useEncountersUiStore } from "@/stores/ui/encounters";
import type { EncounterListRow } from "@/types/encounter.types";

const h = vi.hoisted(() => ({
  encounters: [] as object[],
  running: new Set<string>(),
  unshared: new Set<string>(),
  quota: null as { unlimited: boolean; current: number; limit: number } | null,
}));

vi.mock("@/composables/encounters/useEncounters", () => ({ useEncounters: () => ({ data: ref(h.encounters), isLoading: ref(false) }) }));
vi.mock("@/composables/encounters/useEncounterLive", () => ({ useRunningEncounters: () => ({
    isEncounterRunning: (id: string) => h.running.has(id),
    underwayRound: (id: string) => (h.running.has(id) || h.unshared.has(id) ? 3 : null),
    isEncounterTestRun: () => false,
    firstRunning: ref([...h.running][0] === undefined ? null : { encounter_id: [...h.running][0] }),
  }),
}));
vi.mock("@/composables/billing/useQuota", () => ({ useQuota: () => ({ canCreate: ref(true), quota: ref(h.quota) }) }));
vi.mock("@/composables/npcs/useNpcs", () => ({ useNpcs: () => ({ data: ref([]), isLoading: ref(false) }) }));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: ref([]) }) }));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useAllCampaignCharacterClasses: () => ({ data: ref([]) }) }));
vi.mock("@/composables/encounters/useCompanions", () => ({ useCompanions: () => ({ data: ref([]) }) }));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({
  useMonstersByIds: () => ({
    data: ref(new Map([["hob", { id: "hob", name: "Working Hobnock", stat_block: { challenge_rating: "1" } }]])),
    isLoading: ref(false),
  }),
}));
vi.mock("@/composables/dungeon-features/useTraps", () => ({ useTrapResolver: () => ({ byId: ref(new Map()) }) }));
vi.mock("@/composables/quests/useQuests", () => ({ useEncounterQuestLinks: () => ({ data: ref([]) }) }));
vi.mock("@/composables/dungeon-features/useRollTables", () => ({ useEncountersInRollTables: () => ref([]) }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({ useCampaignSession: () => ({ session: ref(null) }) }));
vi.mock("@/components/common/overlays/PaywallModal.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/composables/usePrefetchOnIntent", () => ({ usePrefetchOnIntent: () => ({}) }));

useVirtualGridViewport();
enableAutoUnmount(afterEach);

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  h.running.clear();
  h.unshared.clear();
  h.quota = null;
  h.encounters.length = 0;
});

function encounter(overrides: Partial<EncounterListRow> = {}): EncounterListRow {
  return {
    id: "enc-1",
    name: "Ambush at the ford",
    created_at: "2026-01-01T00:00:00Z",
    is_finished: false,
    party_member_ids: ["a", "b"],
    companion_ids: [],
    combatants: [{ id: "s1", monster_id: "hob", npc_id: null, count: 3, faction_id: "enemy", custom_name: null }],
    factions: [],
    trap_ids: [],
    library_trap_ids: [],
    ...overrides,
  } as EncounterListRow;
}

async function list(layout: ListLayout, ...rows: EncounterListRow[]) {
  h.encounters.push(...rows);
  useListLayout("encounters", "grid").value = layout;
  const stub = { template: "<div />" };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ["/encounters", "/encounters/:id", "/encounters/:id/run", "/billing"].map((path) => ({ path, component: stub })),
  });
  await router.push("/encounters");
  const wrapper = mount(EncounterList, { global: { plugins: [router] }, attachTo: document.body });
  await flushPromises();
  const find = (label: string) => wrapper.findAll("a, button").find((el) => el.text() === label || el.attributes("aria-label") === label);
  return { wrapper, router, find };
}
const sheetOpen = () => new DOMWrapper(document.body).findAll("button").some((b) => b.text() === "Start round 1");

describe.each(["grid", "rows"] as const)("EncounterList actions, %s layout", (layout) => {
  it("names who is in the fight", async () => {
    const { wrapper } = await list(layout, encounter());
    expect(wrapper.text()).toContain("Working Hobnock ×3 · 2 heroes");
  });

  it("Start fight asks without also opening the encounter", async () => {
    const { router, find } = await list(layout, encounter());
    await find("Start fight")!.trigger("click");
    await flushPromises();
    expect(sheetOpen()).toBe(true);
    expect(router.currentRoute.value.fullPath).toBe("/encounters");
  });

  it("Edit opens the editor, not the read-only sheet", async () => {
    const { router, find } = await list(layout, encounter());
    await find("Edit")!.trigger("click");
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe("/encounters/enc-1?edit=true");
  });

  // Bug caught: the live fight said "Resume" like every paused one, so two fights looked like they ran at once.
  it("opens the live fight, and calls it live", async () => {
    h.running.add("enc-1");
    const { wrapper, find } = await list(layout, encounter());
    expect(find("Start fight")).toBeUndefined();
    expect(find("Resume")).toBeUndefined();
    expect(find("Open")!.attributes("href")).toBe("/encounters/enc-1/run");
    expect(wrapper.text()).toContain("Live");
  });

  it("calls an unfinished fight that is not live paused, with its round, and offers Resume", async () => {
    h.unshared.add("enc-1");
    const { wrapper, find } = await list(layout, encounter());
    expect(find("Start fight")).toBeUndefined();
    expect(find("Open")).toBeUndefined();
    expect(find("Resume")).toBeDefined();
    expect(wrapper.text()).toContain("Paused · round 3");
    expect(wrapper.text()).not.toContain("Live");
  });

  it("cannot start or resume a finished fight, even one still marked running", async () => {
    h.running.add("enc-1");
    useEncountersUiStore().encountersHideFinished = false;
    const { find } = await list(layout, encounter({ is_finished: true }));
    expect(find("Start fight")).toBeUndefined();
    expect(find("Resume")).toBeUndefined();
    expect(find("Edit")).toBeDefined();
  });

  it("gives an over-quota encounter no actions at all", async () => {
    h.quota = { unlimited: false, current: 2, limit: 1 };
    const { wrapper, find } = await list(layout, encounter(), encounter({ id: "enc-2", name: "Newest", created_at: "2026-02-01T00:00:00Z" }));
    expect(wrapper.text()).toContain("Locked");
    expect(wrapper.findAll("button").filter((b) => b.text() === "Start fight")).toHaveLength(1);
    expect(find("Edit")!.attributes("href")).toBe("/encounters/enc-1?edit=true");
  });
});
