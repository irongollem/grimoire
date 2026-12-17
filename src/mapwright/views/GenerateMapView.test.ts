import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import GenerateMapView from "@/mapwright/views/GenerateMapView.vue";

const env = vi.hoisted(() => ({
  place: {} as Record<string, unknown>,
  replies: [] as ((r: unknown) => void)[],
  replace: vi.fn(),
  keep: vi.fn(async () => true),
  leave: [] as ((to: unknown) => Promise<boolean>)[],
  confirm: vi.fn(async () => false),
}));

vi.mock("vue-router", () => ({
  useRoute: () => ({ params: { id: "p" } }),
  useRouter: () => ({ replace: env.replace }),
  onBeforeRouteLeave: (guard: (to: unknown) => Promise<boolean>) => env.leave.push(guard),
  onBeforeRouteUpdate: vi.fn(),
  RouterLink: { template: "<a><slot /></a>" },
}));
vi.mock("@/composables/locations/useLocations", () => ({
  useLocation: () => ({ data: ref(env.place), isPending: ref(false) }),
  useAllLocations: () => ({ data: ref([]), isPending: ref(false) }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaign: null }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: env.confirm }) }));
vi.mock("@/mapwright/composables/useKeepMap", () => ({
  useKeepMap: () => ({ keeping: ref(false), keep: env.keep }),
}));
vi.mock("@/mapwright/public/inkClient", () => ({
  InkSupersededError: class extends Error {},
  createInkClient: () => ({
    render: () => new Promise((resolve) => env.replies.push(resolve)),
    dispose: vi.fn(),
  }),
}));

const town = {
  id: "p",
  name: "Ashby",
  location_type: "town",
  parent_id: null,
  campaign_id: null,
  is_battle_map: false,
  map_layer_url: null,
  source_map_id: null,
  plan_size: null,
  map_url: null,
  map_scale: null,
  map_recipe: null,
};

const screen = () => mount(GenerateMapView, { global: { stubs: { BannerLoader: true } } });
const button = (wrapper: ReturnType<typeof screen>, label: string) =>
  wrapper.findAll("button").find((b) => b.text() === label)!;

async function land() {
  env.replies.at(-1)?.({ bitmap: { width: 4, height: 3, close: vi.fn() }, view: {}, band: "town", souls: 2800 });
  await flushPromises();
}

beforeEach(() => {
  setActivePinia(createPinia());
  env.place = { ...town };
  env.replies.length = 0;
  env.leave.length = 0;
  env.replace.mockClear();
  env.keep.mockClear();
  env.confirm.mockClear();
});

describe("GenerateMapView", () => {
  it("lets nothing be changed or kept before the first picture lands", async () => {
    const wrapper = screen();
    await flushPromises();
    expect(button(wrapper, "Keep this map").attributes("disabled")).toBeDefined();
    expect(button(wrapper, "Reroll").attributes("disabled")).toBeDefined();
    expect(wrapper.find('input[type="range"]').attributes("disabled")).toBeDefined();
    await land();
    expect(button(wrapper, "Keep this map").attributes("disabled")).toBeUndefined();
    expect(wrapper.find('input[type="range"]').attributes("disabled")).toBeUndefined();
    // The band only: a second count beside the slider's own would disagree with it by a few souls.
    expect(wrapper.find("header p:last-child").text()).toBe("Town");
  });

  it("goes back to the place after keeping, without the unsaved guard asking", async () => {
    const wrapper = screen();
    await flushPromises();
    await land();
    await button(wrapper, "Reroll").trigger("click");
    await land();
    expect(await env.leave[0]({})).toBe(false);
    env.confirm.mockClear();
    await button(wrapper, "Keep this map").trigger("click");
    await flushPromises();
    expect(env.replace).toHaveBeenCalledWith("/locations?at=p");
    expect(await env.leave[0]({})).toBe(true);
    expect(env.confirm).not.toHaveBeenCalled();
  });

  it("stays on the screen when keeping fails", async () => {
    env.keep.mockResolvedValueOnce(false);
    const wrapper = screen();
    await flushPromises();
    await land();
    await button(wrapper, "Keep this map").trigger("click");
    await flushPromises();
    expect(env.replace).not.toHaveBeenCalled();
  });

  it("draws nothing for a battle map reached by a deep link", async () => {
    env.place = { ...town, is_battle_map: true };
    const wrapper = screen();
    await flushPromises();
    expect(wrapper.text()).toContain("No generated map for this place");
    expect(env.replies).toHaveLength(0);
  });
});
