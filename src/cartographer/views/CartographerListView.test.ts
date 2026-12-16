import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { computed } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ push: vi.fn(), maps: [] as unknown[] }));

vi.mock("vue-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRouter: () => ({ push: m.push }),
}));
vi.mock("@/cartographer/public/composables/useDungeonMaps", () => ({
  useDungeonMaps: () => ({ data: computed(() => m.maps), isLoading: computed(() => false) }),
}));

import CartographerListView from "./CartographerListView.vue";

const linkRouter = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:rest(.*)*", component: { template: "<div />" } }] });

const map = (id: string, name: string) => ({ id, name, description: null, tags: [], layers: { floor: {}, terrain: {}, solidBlock: {}, object: {} }, default_pack_id: null });

// A phone: no min-width query matches. A width gate on the list (a `desktopOnly` page, a v-if on a breakpoint)
// would hide the maps or New Map here, and the DM would have no way into a map from the phone.
beforeEach(() => {
  setActivePinia(createPinia());
  m.push.mockReset();
  m.maps = [map("a", "Crypt of Ash"), map("b", "Goblin Warren")];
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(), onchange: null, dispatchEvent: vi.fn(),
  }));
});

describe("CartographerListView on a phone", () => {
  it("lists every map as a link to it and keeps New Map and Tile Packs", async () => {
    const w = mount(CartographerListView, {
      global: {
        plugins: [linkRouter],
        // The real one is virtual and renders no rows without layout in jsdom.
        stubs: { EntityCollection: { props: ["items"], template: '<div><slot name="card" v-for="item in items" :item="item" /></div>' } },
      },
    });
    await flushPromises();
    expect(w.text()).toContain("Crypt of Ash");
    expect(w.text()).toContain("Goblin Warren");
    expect(w.findAll("a").map((a) => a.attributes("href"))).toEqual(expect.arrayContaining(["/cartographer/a", "/cartographer/b"]));
    const labels = w.findAll("button").map((b) => b.text() + (b.attributes("aria-label") ?? ""));
    expect(labels.some((l) => /Map/.test(l))).toBe(true);
    expect(labels.some((l) => /Tile Packs/.test(l))).toBe(true);
  });
});
