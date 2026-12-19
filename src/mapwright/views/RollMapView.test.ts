import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive, ref, type Ref } from "vue";
import RollMapView from "@/mapwright/views/RollMapView.vue";

const env = vi.hoisted(() => ({
  place: null as unknown as { value: Record<string, unknown> | undefined },
  pending: null as unknown as { value: boolean },
  route: null as unknown as { params: { id: string }; query: Record<string, string> },
  host: null as unknown as { value: { id: string; recipe: { maker: string } } | null },
}));
vi.mock("vue-router", () => ({ useRoute: () => env.route }));
vi.mock("@/composables/locations/useLocations", () => ({
  useLocation: () => ({ data: env.place, isPending: env.pending }),
}));
vi.mock("@/mapwright/public/usePlaceMap", () => ({ useWindowHost: () => ({ host: env.host, pending: { value: false } }) }));
vi.mock("@/mapwright/views/GenerateMapView.vue", () => ({
  default: {
    name: "Town",
    props: ["through"],
    emits: ["maker"],
    template: `<button @click="$emit('maker', 'land')">town screen{{ through ? " through " + through.hostId + " for " + through.placeId : "" }}</button>`,
  },
}));
vi.mock("@/mapwright/views/LandMapView.vue", () => ({
  default: { name: "Land", emits: ["maker"], template: `<button @click="$emit('maker', 'town')">land screen</button>` },
}));

const landRecipe = { maker: "land", land: { seed: 1 } };
const townRecipe = { maker: "town", town: { seed: 1 } };
const place = (location_type: string, map_recipe: unknown = null, id = "p") => ({ id, location_type, map_recipe });

async function screen() {
  const wrapper = mount(RollMapView);
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  setActivePinia(createPinia());
  env.route = reactive({ params: { id: "p" }, query: {} });
  env.host = ref(null);
  env.pending = ref(false);
  env.place = ref(place("town"));
});

describe("RollMapView", () => {
  it.each([
    ["a town", place("town"), "town screen"],
    ["a country", place("country"), "land screen"],
    ["a town kept as a land map", place("town", landRecipe), "land screen"],
    ["a country kept as a town map", place("country", townRecipe), "town screen"],
    ["a place that takes no map", place("tavern"), "town screen"],
    ["a place that is not there", undefined, "town screen"],
  ])("shows %s its screen", async (_what, of, shown) => {
    // Bug: a kept map reopened in the other maker, which would overwrite it with a fresh roll.
    env.place = ref(of);
    expect((await screen()).text()).toBe(shown);
  });

  it("chooses no screen until the place is in", async () => {
    // Bug: a land opened on the town screen, which then rolls a town for it.
    env.pending = ref(true);
    env.place = ref(undefined);
    const wrapper = await screen();
    expect(wrapper.text()).not.toContain("screen");
    env.place.value = place("country");
    env.pending.value = false;
    await flushPromises();
    expect(wrapper.text()).toBe("land screen");
  });

  it("takes the DM's switch and holds it over a refetch, then decides afresh for another place", async () => {
    // Bug: a background refetch throwing away the maker the DM chose, or one place's choice on the next.
    const wrapper = await screen();
    await wrapper.get("button").trigger("click");
    expect(wrapper.text()).toBe("land screen");
    (env.place as Ref<unknown>).value = place("town", townRecipe);
    await flushPromises();
    expect(wrapper.text()).toBe("land screen");
    env.route.params.id = "q";
    await flushPromises();
    // The last place's row is still in hand: nothing is decided from it.
    expect(wrapper.text()).not.toContain("screen");
    env.place.value = place("town", null, "q");
    await flushPromises();
    expect(wrapper.text()).toBe("town screen");
  });

  const windowPlace = place("district", { maker: "window", window: { cx: 0, cy: 0, width: 300 } });

  it("opens a window on its ancestor's map", async () => {
    // Bug: a window opened as an unrolled place, so Keep writes a new map over it and the ancestor never changes.
    env.place = ref(windowPlace);
    env.host = ref({ id: "town1", recipe: { maker: "town" }, place: { name: "Harmere" } });
    expect((await screen()).text()).toBe("town screen through town1 for p");
  });

  it("opens a map of its own when the DM asked for one", async () => {
    env.place = ref(windowPlace);
    env.host = ref({ id: "town1", recipe: { maker: "town" }, place: { name: "Harmere" } });
    const wrapper = await screen();
    env.route.query = { own: "1" };
    await flushPromises();
    expect(wrapper.text()).toBe("town screen");
  });
});
