import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";
import { TERRAIN_PRESETS, WAY_PRESETS } from "@/rules/travelSpeed";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const given = vi.hoisted(() => ({
  places: [] as { id: string; name: string; parent_id: string | null }[],
  map: null as Record<string, unknown> | null,
}));
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "dm" }) }));
vi.mock("@/composables/locations/useLocations", () => ({
  useAllLocations: () => ({ data: ref(given.places), isPending: ref(false) }),
  LOCATIONS_QUERY_KEY: "locations",
  useUpdateLocation: () => ({ mutateAsync: vi.fn() }),
  useLocation: (id: () => string | null) => ({ data: computed(() => (id() === null ? undefined : given.map)) }),
}));
vi.mock("@/composables/locations/useMapPictureSize", () => ({ useMapPictureSize: () => ref({ width: 1000, height: 500 }) }));
vi.mock("@/mapwright/public/windowPicture", () => ({ drawWindow: async () => "blob:quay" }));
vi.mock("@/composables/locations/useTravel", () => ({
  useTravel: () => ({ terrains: computed(() => TERRAIN_PRESETS), ways: computed(() => WAY_PRESETS), companionSpeed: () => null, openLand: ref("open") }),
}));
vi.mock("@/composables/rules/useOptionalRules", () => ({
  useIsRuleEnabled: () => computed(() => false),
  useOptionalRules: () => ({ data: ref(undefined) }),
  resolveRuleConfig: () => ({ factor: 1.5 }),
}));

import { useCampaignStore } from "@/stores/campaign";
import { useLocationJourney } from "./useLocationJourney";

const pin = (id: string, x: number) => ({ child_location_id: id, child_name: id, child_type: "city", child_image_url: null, x, y: 0.5, visible_to_players: true });

async function run(destinationId: string, partyAtId: string | null) {
  let result!: ReturnType<typeof useLocationJourney>;
  const Probe = defineComponent({
    setup() {
      result = useLocationJourney({ destinationId: () => destinationId, partyAtId: () => partyAtId });
      return () => null;
    },
  });
  mount(Probe, { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]] } });
  await flushPromises();
  return result;
}

beforeEach(() => {
  fake.reset();
  setActivePinia(createPinia());
  useCampaignStore().activeCampaignId = "c1";
  given.places = [
    { id: "region", name: "The Coast", parent_id: null },
    { id: "brightwater", name: "Brightwater", parent_id: "region" },
    { id: "saltmarsh", name: "Saltmarsh", parent_id: "region" },
  ];
  given.map = { id: "region", name: "The Coast", map_url: "coast.webp", map_layer_url: null, map_pins: [pin("brightwater", 0.2), pin("saltmarsh", 0.6)], map_scale: { unit: "mi", distance: 100, a: { x: 0, y: 0.5 }, b: { x: 1, y: 0.5 } } };
});

describe("useLocationJourney", () => {
  // Bug caught: the map's line overruling a road someone wrote down, or the source reported wrongly so the Travel
  // tab and the map disagree about where a number came from.
  it("takes the road's distance when a road joins the two, else the map's straight line", async () => {
    const straight = await run("saltmarsh", "brightwater");
    expect(straight.source.value).toBe("map");
    expect(straight.distance.value).toEqual({ value: 40, unit: "mi" });
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 55, hours: null, unit: "mi", name: "", going: "road", terrain: "road" }]);
    const byRoad = await run("saltmarsh", "brightwater");
    expect(byRoad.source.value).toBe("road");
    expect(byRoad.distance.value).toEqual({ value: 55, unit: "mi" });
  });

  // Bug caught: a journey invented when the party has no place, or when the destination is the party's own place.
  it("has no journey with no party place, or when the party is already there", async () => {
    expect((await run("saltmarsh", null)).source.value).toBe("none");
    expect((await run("brightwater", "brightwater")).distance.value).toBeNull();
  });

  // PHB 2014 "Travel Pace": fast 30 mi a day, slow 18. Bug caught: the pace picker not feeding the hours.
  it("takes longer at a slow pace than a fast one", async () => {
    const j = await run("saltmarsh", "brightwater");
    j.paceId.value = "fast";
    const fast = j.time.value?.totalHours ?? 0;
    j.paceId.value = "slow";
    expect(j.time.value?.totalHours ?? 0).toBeGreaterThan(fast);
  });
});
