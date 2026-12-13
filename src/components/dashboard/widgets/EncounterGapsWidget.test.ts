// @vitest-environment jsdom
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EncounterGapsWidget from "./EncounterGapsWidget.vue";

const h = await vi.hoisted(async () => {
  const { ref: vueRef } = await import("vue");
  return {
    underway: new Set<string>(),
    live: new Set<string>(),
    runningLoaded: vueRef(true),
    quota: vueRef<{ unlimited: boolean; current: number; limit: number } | null>(null),
  };
});

function row(id: string, name: string, created: string) {
  return { id, name, created_at: created, is_finished: false, combatants: [], location_id: null, item_ids: [], reward_currency_pools: [] };
}

vi.mock("@/composables/encounters/useEncounters", () => ({
  useEncounters: () => ({
    data: ref([row("old", "Ambush", "2026-01-01T00:00:00Z"), row("new", "Bandits", "2026-02-01T00:00:00Z")]),
    isLoading: ref(false),
  }),
}));
vi.mock("@/composables/encounters/useEncounterLive", () => ({
  useRunningEncounters: () => ({ isEncounterUnderway: (id: string) => h.underway.has(id), isEncounterRunning: (id: string) => h.live.has(id), runningLoaded: h.runningLoaded }),
}));
vi.mock("@/composables/billing/useQuota", () => ({ useQuota: () => ({ quota: h.quota }) }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({ useCampaignSession: () => ({ session: ref(null) }) }));

enableAutoUnmount(afterEach);

beforeEach(() => {
  setActivePinia(createPinia());
  h.underway = new Set();
  h.live = new Set();
  h.runningLoaded.value = true;
  h.quota.value = null;
});

async function mountWidget() {
  const blank = { template: "<div />" };
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:all(.*)*", component: blank }] });
  await router.push("/dashboard");
  const wrapper = mount(EncounterGapsWidget, { global: { plugins: [router] }, attachTo: document.body });
  return { wrapper, router };
}

/** The encounters that offer a start, by the name in the same row. */
async function startable() {
  const { wrapper } = await mountWidget();
  return wrapper
    .findAll("button")
    .filter((b) => b.text() === "Start fight")
    .map((b) => b.element.closest(".divide-y > div")?.querySelector("p")?.textContent?.trim());
}

describe("EncounterGapsWidget Start fight", () => {
  it("asks about the start instead of following the row to the encounter", async () => {
    const { wrapper, router } = await mountWidget();
    const button = wrapper.findAll("button").find((b) => b.text() === "Start fight")!;
    await button.trigger("click");
    await flushPromises();
    expect(router.currentRoute.value.path).toBe("/dashboard");
    expect(new DOMWrapper(document.body).text()).toContain("Start round 1");
  });

  it("offers a start on every idle encounter", async () => {
    expect(await startable()).toEqual(["Ambush", "Bandits"]);
  });

  it("offers the way back, not a start, on a fight that is under way", async () => {
    h.underway = new Set(["old"]);
    expect(await startable()).toEqual(["Bandits"]);
    const { wrapper } = await mountWidget();
    expect(wrapper.findAll("a").filter((a) => a.text() === "Resume").map((a) => a.attributes("href"))).toEqual(["/encounters/old/run"]);
  });

  it("calls the live fight Open, never Resume, since only a paused one is resumed", async () => {
    h.underway = new Set(["old"]);
    h.live = new Set(["old"]);
    const { wrapper } = await mountWidget();
    expect(wrapper.findAll("a").filter((a) => a.text() === "Open").map((a) => a.attributes("href"))).toEqual(["/encounters/old/run"]);
    expect(wrapper.text()).not.toContain("Resume");
  });

  it("offers none before the running fights are read", async () => {
    h.runningLoaded.value = false;
    h.underway = new Set(["old"]);
    expect(await startable()).toEqual([]);
    expect((await mountWidget()).wrapper.text()).not.toContain("Resume");
  });

  it("offers none on an encounter locked over the plan's limit", async () => {
    h.quota.value = { unlimited: false, current: 2, limit: 1 };
    expect(await startable()).toEqual(["Ambush"]);
    h.underway = new Set(["new"]);
    expect((await mountWidget()).wrapper.text()).not.toContain("Resume");
  });
});
