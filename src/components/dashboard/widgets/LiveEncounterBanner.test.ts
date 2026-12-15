// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter } from "vue-router";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import StartFightButton from "@/components/encounters/StartFightButton.vue";
import LiveEncounterBanner from "./LiveEncounterBanner.vue";

const h = await vi.hoisted(async () => {
  const { ref: vueRef, shallowRef } = await import("vue");
  return {
    running: vueRef<{ encounter_id: string; current_round: number } | null>(null),
    underway: new Set<string>(),
    runningLoaded: vueRef(true),
    failed: vueRef(false),
    retry: vi.fn(),
    quota: vueRef<{ unlimited: boolean; current: number; limit: number } | null>(null),
    encounters: shallowRef<{ id: string; name: string; created_at: string; is_finished: boolean }[]>([]),
  };
});

vi.mock("@/composables/encounters/useEncounters", async () => {
  const { ref: vueRef } = await import("vue");
  return { useEncounters: () => ({ data: h.encounters, isLoading: vueRef(false), isError: h.failed, refetch: h.retry }) };
});
vi.mock("@/composables/encounters/useEncounterLive", async () => {
  const { computed } = await import("vue");
  return {
    useRunningEncounters: () => ({
      anyRunning: computed(() => h.running.value !== null),
      firstRunning: h.running,
      isEncounterUnderway: (id: string) => h.underway.has(id),
      runningLoaded: h.runningLoaded,
    }),
  };
});
vi.mock("@/composables/billing/useQuota", () => ({ useQuota: () => ({ quota: h.quota }) }));

function encounter(id: string, month: string, finished = false) {
  return { id, name: id, created_at: `2026-${month}-01T00:00:00Z`, is_finished: finished };
}

enableAutoUnmount(afterEach);

beforeEach(() => {
  h.running.value = null;
  h.underway = new Set();
  h.runningLoaded.value = true;
  h.failed.value = false;
  h.retry.mockReset();
  h.quota.value = null;
  h.encounters.value = [encounter("ambush", "01"), encounter("done", "02", true), encounter("bandits", "03")];
});

async function mountBanner() {
  const blank = { template: "<div />" };
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:all(.*)*", component: blank }] });
  await router.push("/dashboard");
  const wrapper = mount(LiveEncounterBanner, {
    global: { plugins: [router], stubs: { StartFightButton: true } },
  });
  await vi.dynamicImportSettled(); // the combobox loads for an idle table
  return wrapper;
}

type Banner = Awaited<ReturnType<typeof mountBanner>>;

// The combobox is generic, so its props are not typed from the outside.
const offered = (wrapper: Banner) =>
  (wrapper.findComponent(EntityCombobox).vm.$props as { options: { id: string }[] }).options.map((o) => o.id);

async function pick(wrapper: Banner, id: string) {
  wrapper.findComponent(EntityCombobox).vm.$emit("update:modelValue", id);
  await nextTick();
  await vi.dynamicImportSettled(); // the Start button loads for the first pick
}

const starts = (wrapper: Banner) => wrapper.findAllComponents(StartFightButton).map((b) => b.attributes("encounter-id")); // attributes: a stub made before its load has no props

describe("LiveEncounterBanner with no fight running (#1437)", () => {
  it("offers to start the encounter that was picked, and nothing before a pick", async () => {
    const wrapper = await mountBanner();
    expect(wrapper.text()).toContain("No fight running");
    expect(starts(wrapper)).toEqual([]);
    await pick(wrapper, "bandits");
    expect(starts(wrapper)).toEqual(["bandits"]);
  });

  it("leaves finished encounters and those locked over the plan's limit out of the pick", async () => {
    expect(offered(await mountBanner())).toEqual(["ambush", "bandits"]);
    h.quota.value = { unlimited: false, current: 3, limit: 2 };
    expect(offered(await mountBanner())).toEqual(["ambush"]);
  });

  it("drops the start when the picked encounter finishes meanwhile", async () => {
    const wrapper = await mountBanner();
    await pick(wrapper, "bandits");
    h.encounters.value = [encounter("ambush", "01"), encounter("bandits", "03", true)];
    await nextTick();
    expect(starts(wrapper)).toEqual([]);
  });

  it("offers the way back, not a second start, for a fight under way that players don't see", async () => {
    h.underway = new Set(["ambush"]);
    const wrapper = await mountBanner();
    await pick(wrapper, "ambush");
    expect(starts(wrapper)).toEqual([]);
    expect(wrapper.find("a").attributes("href")).toBe("/encounters/ambush/run");
  });

  it("offers nothing before the running fights are read", async () => {
    h.runningLoaded.value = false;
    const wrapper = await mountBanner();
    expect(wrapper.findComponent(EntityCombobox).exists()).toBe(false);
    expect(wrapper.find("a").exists()).toBe(false);
    expect(wrapper.text()).not.toContain("No fight running");
  });

  it("links to a new encounter when there is none to start", async () => {
    h.encounters.value = [encounter("done", "02", true)];
    const wrapper = await mountBanner();
    expect(wrapper.findComponent(EntityCombobox).exists()).toBe(false);
    expect(wrapper.find("a").attributes("href")).toBe("/encounters/new");
  });
});

describe("LiveEncounterBanner with a fight running", () => {
  it("links back to it instead of offering another", async () => {
    h.running.value = { encounter_id: "ambush", current_round: 3 };
    const wrapper = await mountBanner();
    expect(wrapper.find("a").attributes("href")).toBe("/encounters/ambush/run");
    expect(wrapper.text()).toContain("Round 3");
    expect(wrapper.findComponent(EntityCombobox).exists()).toBe(false);
  });
});

describe("LiveEncounterBanner when the encounters could not be read (#1437)", () => {
  it("says so and offers a retry, not an invitation to build a first encounter", async () => {
    h.failed.value = true;
    h.encounters.value = [];
    const wrapper = await mountBanner();
    expect(wrapper.text()).not.toContain("No fight running");
    expect(wrapper.text()).not.toContain("Build an encounter");
    await wrapper.findAll("button").find((b) => b.text() === "Try again")!.trigger("click");
    expect(h.retry).toHaveBeenCalled();
  });
});
