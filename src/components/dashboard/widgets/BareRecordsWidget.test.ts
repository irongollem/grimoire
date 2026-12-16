// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter } from "vue-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BareRecordsWidget from "./BareRecordsWidget.vue";

const h = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  const query = () => ({
    data: ref<unknown[] | undefined>([]),
    isLoading: ref(false),
    isError: ref(false),
    refetch: vi.fn<() => void>(),
  });
  return { npcs: query(), places: query() };
});
vi.mock("@/composables/npcs/useBareNpcs", () => ({ useBareNpcCandidates: () => h.npcs }));
vi.mock("@/composables/locations/useBareLocations", () => ({ useBareLocationCandidates: () => h.places }));

const EMPTY = "Every NPC and place has something written down.";

const npc = (id: string, name: string) => ({ id, name, created_at: "2026-02-01", appearance: null, personality: null, backstory: null });
const place = (id: string, name: string) => ({
  id,
  name,
  created_at: "2026-01-01",
  description: null,
  player_summary: null,
  image_url: null,
  map_url: null,
  map_layer_url: null,
});

enableAutoUnmount(afterEach);

beforeEach(() => {
  for (const q of [h.npcs, h.places]) {
    q.data.value = [];
    q.isLoading.value = false;
    q.isError.value = false;
    q.refetch.mockClear();
  }
});

async function mountWidget() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:all(.*)*", component: { template: "<div />" } }] });
  await router.push("/dashboard");
  return mount(BareRecordsWidget, { global: { plugins: [router] } });
}

describe("BareRecordsWidget", () => {
  it("sends an NPC row or a place row to the wrong page", async () => {
    h.npcs.data.value = [npc("n1", "Mira")];
    h.places.data.value = [place("l1", "The Sunken Cask")];
    const links = (await mountWidget()).findAll("a");
    expect(links.map((a) => [a.attributes("href"), a.text()])).toEqual([
      ["/npcs/n1", "MiraNPC"],
      ["/locations/l1", "The Sunken CaskPlace"],
    ]);
  });

  it("shows the capped row count instead of the total", async () => {
    h.npcs.data.value = Array.from({ length: 11 }, (_, i) => npc(`n${i}`, `N${i}`));
    const wrapper = await mountWidget();
    expect(wrapper.findAll("a")).toHaveLength(8);
    expect(wrapper.find("h2").text()).toContain("11");
  });

  it("claims everything is written while still loading", async () => {
    h.places.data.value = undefined;
    h.places.isLoading.value = true;
    expect((await mountWidget()).text()).not.toContain(EMPTY);
  });

  it("claims everything is written after a failed read, or offers no retry", async () => {
    h.places.data.value = undefined;
    h.places.isError.value = true;
    const wrapper = await mountWidget();
    expect(wrapper.text()).not.toContain(EMPTY);
    await wrapper.find("button").trigger("click");
    expect(h.places.refetch).toHaveBeenCalled();
  });

  it.each(["npcs", "places"] as const)("hides what is cached behind an error when the %s refetch fails", async (kind) => {
    h[kind].isError.value = true;
    const text = (await mountWidget()).text();
    expect(text).toContain(EMPTY);
    expect(text).not.toContain("could not be loaded");
  });

  it.each(["npcs", "places"] as const)("lists and counts one kind alone while the %s read has failed", async (missing) => {
    h.npcs.data.value = [npc("n1", "Mira")];
    h.places.data.value = [place("l1", "The Sunken Cask")];
    h[missing].data.value = undefined;
    h[missing].isError.value = true;
    const wrapper = await mountWidget();
    expect(wrapper.findAll("a")).toHaveLength(0);
    expect(wrapper.find("h2").text()).toBe("To flesh out");
  });
});
