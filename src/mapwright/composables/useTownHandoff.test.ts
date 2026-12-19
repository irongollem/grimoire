import { VueQueryPlugin } from "@tanstack/vue-query";
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { useTownHandoff } from "@/mapwright/composables/useTownHandoff";
import type { Location } from "@/types/location.types";

vi.mock("@/mapwright/public/usePlaceMap", () => ({ useRowsAbove: () => ({ rows: ref([]), pending: ref(false), error: ref(null) }) }));
vi.mock("@/mapwright/public/window", () => ({
  landAbove: () => ({ id: "land", place: { name: "Oakmere", map_pins: [] }, view: { cx: 0, cy: 0, width: 800 }, recipe: { land: { seed: 1 } } }),
}));
vi.mock("@/mapwright/lib/place/inkOptions", () => ({ landOptions: () => ({}) }));
vi.mock("@/mapwright/public/inkClient", () => ({
  createInkClient: () => ({
    renderLand: async () => ({ handoff: { site: { roads: [{ bearing: 1 }] }, land: { form: "hills" }, greenery: 0.5 } }),
    dispose: vi.fn(),
  }),
}));

describe("useTownHandoff", () => {
  it("hands over plain data the ink worker can be posted (bug: a reactive proxy, and no map drawn)", async () => {
    let read!: ReturnType<typeof useTownHandoff>;
    const Host = defineComponent({
      setup() {
        read = useTownHandoff(() => ({ id: "p", name: "Yarford" }) as Location);
        return () => h("div");
      },
    });
    mount(Host, { global: { plugins: [VueQueryPlugin] } });
    await flushPromises();
    expect(structuredClone(read.handoff.value)).toMatchObject({ host: "Oakmere", site: { roads: [{ bearing: 1 }] } });
  });
});
