import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";

import { TERRAIN_PRESETS, WAY_PRESETS, type WayOfTravel } from "@/rules/travelSpeed";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const given = vi.hoisted(() => ({
  places: [] as { id: string; name: string; parent_id: string | null }[],
  /** The place whose map both ends are pinned on, as the one-place read answers it. */
  map: null as Record<string, unknown> | null,
  party: [] as { id: string; current_location_id: string | null }[],
  countsFood: false,
  offRoad: false,
  /** Ways beyond the books' presets: a crewed ship that sails through the night. */
  extraWays: [] as WayOfTravel[],
  /** Below lg: the journey is frame 29's phone layout. */
  phone: false,
}));
vi.mock("@/composables/useBreakpoint", async (original) => ({
  ...(await original<typeof import("@/composables/useBreakpoint")>()),
  useBelow: () => ref(given.phone),
}));
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "dm" }) }));
// The places, the party and the picture's size are their own composables' to read; here they are simply given.
vi.mock("@/composables/locations/useLocations", () => ({
  useAllLocations: () => ({ data: ref(given.places), isPending: ref(false) }),
  LOCATIONS_QUERY_KEY: "locations",
  useUpdateLocation: () => ({ mutateAsync: vi.fn() }),
  useLocation: (id: () => string | null) => ({ data: computed(() => (id() === null ? undefined : given.map)) }),
}));
vi.mock("@/composables/locations/useMapPictureSize", () => ({ useMapPictureSize: () => ref({ width: 1000, height: 500 }) }));
vi.mock("@/mapwright/public/windowPicture", () => ({ drawWindow: async () => "blob:quay" }));
// The campaign's terrains and ways are their own composable's to read; here the books' presets are given, with open
// land as plain going so a line on a map is timed like a road unless a test says otherwise.
vi.mock("@/composables/locations/useTravel", () => ({
  useTravel: () => ({ terrains: computed(() => TERRAIN_PRESETS.map((t) => (t.key === "snow" ? { ...t, name: "Deep drift" } : t))), ways: computed(() => [...WAY_PRESETS, ...given.extraWays]), companionSpeed: () => null, openLand: ref("open") }),
}));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: computed(() => given.party) }) }));
vi.mock("@/composables/rules/useOptionalRules", () => ({
  useIsRuleEnabled: (key: string) => computed(() => (key === "off_road" ? given.offRoad : given.countsFood)),
  useOptionalRules: () => ({ data: ref(undefined) }),
  resolveRuleConfig: () => ({ factor: 1.5 }),
}));

import { useCampaignStore } from "@/stores/campaign";
import { quayWindow, windowTown } from "@/test/sharedWindowMap";
import type { Campaign } from "@/types/campaign.types";
import LocationJourney from "./LocationJourney.vue";
import SetOutDialog from "./SetOutDialog.vue";

const pin = (id: string, x: number) => ({ child_location_id: id, child_name: id === "brightwater" ? "Brightwater" : "Saltmarsh", child_type: "city", child_image_url: null, x, y: 0.5, visible_to_players: true });

async function mountAt(locationId: string) {
  const wrapper = mount(LocationJourney, {
    props: { locationId },
    global: {
      plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]],
      stubs: { EventModal: true, SetOutDialog: true },
    },
  });
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  fake.reset();
  setActivePinia(createPinia());
  const campaign = useCampaignStore();
  campaign.activeCampaignId = "c1";
  campaign.activeCampaign = { id: "c1", current_location_id: "brightwater" } as Campaign;
  given.party = [];
  given.countsFood = false;
  given.offRoad = false;
  given.extraWays = [];
  given.phone = false;
  given.places = [
    { id: "region", name: "The Coast", parent_id: null },
    { id: "brightwater", name: "Brightwater", parent_id: "region" },
    { id: "saltmarsh", name: "Saltmarsh", parent_id: "region" },
  ];
  // 0.4 of a 1000-pixel width whose whole width is 100 miles: 40 miles as the crow flies.
  given.map = { id: "region", name: "The Coast", map_url: "coast.webp", map_layer_url: null, map_pins: [pin("brightwater", 0.2), pin("saltmarsh", 0.6)], map_scale: { unit: "mi", distance: 100, a: { x: 0, y: 0.5 }, b: { x: 1, y: 0.5 } } };
});

describe("LocationJourney", () => {
  // Bug caught: with no road between two towns the entry says nothing, though the map both are pinned on has a scale.
  it("measures in a straight line on the shared map when no road joins the two, and says so", async () => {
    const wrapper = await mountAt("saltmarsh");
    const said = wrapper.get("[data-testid=location-journey]").text();
    expect(said).toContain("40 mi");
    expect(said).toContain("in a straight line on the map of The Coast");
  });

  // Bug caught: the ruler on the picture overruling the distance someone wrote down for the road.
  it("goes by the road when there is one, whatever the map would measure", async () => {
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 55, hours: null, unit: "mi", name: "", going: "road", terrain: "road" }]);
    const wrapper = await mountAt("saltmarsh");
    const said = wrapper.get("[data-testid=location-journey]").text();
    expect(said).toContain("55 mi");
    expect(said).not.toContain("straight line");
    // Frame 24: the journey is headed "From the party", so the Travel tab reads as three named blocks.
    expect(wrapper.get("[data-testid=location-journey] h3").text()).toBe("From the party");
    // 55 miles at 24 a day: nights after 24 and 48 miles, and no place between the two towns.
    expect(wrapper.get("[data-testid=location-journey-stops]").text()).toBe("On the way: Night 1, then night 2.");
  });

  // Bug caught: the road's own encounter table not offered on the journey that takes that road; or a roll that
  // shows nothing.
  it("offers a roll on the table of the road the journey takes, and shows what came up", async () => {
    useCampaignStore().activeCampaign = { id: "c1", user_id: "dm", current_location_id: "brightwater" } as Campaign;
    fake.seed("roll_tables", [{ id: "t1", user_id: "dm", campaign_id: "c1", name: "The coast road", dice: "1d4", tags: [], entries: [{ id: "e1", min: 1, max: 4, label: "Smugglers on the shingle" }] }]);
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 55, hours: null, unit: "mi", name: "", going: "road", terrain: "road", roll_table_id: "t1" }]);
    const wrapper = await mountAt("saltmarsh");
    const roll = wrapper.findAll("button").find((b) => b.text().includes("Roll on The coast road"));
    expect(roll).toBeDefined();
    await roll!.trigger("click");
    expect(wrapper.get("[data-testid=location-journey-tables]").text()).toContain("Smugglers on the shingle");
  });

  // Story 7: a stop also offers the tables placed on the places the journey touches; a place with none of its own
  // takes those of the place it lies inside. Bug caught: only a road's own table offered, so the DM who keeps
  // "Coast road encounters" on the Coast itself never sees it on a journey along the coast; or the Coast's table
  // offered for Saltmarsh although Saltmarsh keeps its own.
  it("offers the tables placed on the places the journey touches, the nearest place's own first", async () => {
    useCampaignStore().activeCampaign = { id: "c1", user_id: "dm", current_location_id: "brightwater" } as Campaign;
    const table = (id: string, name: string) => ({ id, user_id: "dm", campaign_id: "c1", name, dice: "1d4", tags: [], entries: [] });
    fake.seed("roll_tables", [table("coast", "Coast encounters"), table("marsh", "Marsh encounters"), table("elsewhere", "Mountain encounters")]);
    fake.seed("location_placements", [
      { id: "p1", user_id: "dm", location_id: "region", roll_table_id: "coast", sort_order: 0 },
      { id: "p2", user_id: "dm", location_id: "saltmarsh", roll_table_id: "marsh", sort_order: 0 },
      { id: "p3", user_id: "dm", location_id: "faraway", roll_table_id: "elsewhere", sort_order: 0 },
    ]);
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 55, hours: null, unit: "mi", name: "", going: "road", terrain: "road", roll_table_id: null }]);
    const wrapper = await mountAt("saltmarsh");
    const offered = wrapper.findAll("[data-testid=location-journey-tables] button").map((b) => b.text());
    expect(offered).toEqual(["Roll on Coast encounters", "Roll on Marsh encounters"]);
  });

  // PHB 2014 "Travel Pace": 24 miles a day, so 55 miles occupies three days; PHB "Food and Water": a ration a day each.
  // Bug caught: food counted for a table that never switched the rule on; or counted for the wrong number of days;
  // or a member following the party (no place of their own) not counted as setting out.
  it("says the food a journey takes only where the campaign counts food", async () => {
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 55, hours: null, unit: "mi", name: "", going: "road", terrain: "road", roll_table_id: null }]);
    given.party = [{ id: "p1", current_location_id: "brightwater" }, { id: "p2", current_location_id: null }, { id: "p3", current_location_id: "saltmarsh" }];
    const off = await mountAt("saltmarsh");
    expect(off.find("[data-testid=location-journey-food]").exists()).toBe(false);
    given.countsFood = true;
    const on = await mountAt("saltmarsh");
    expect(on.get("[data-testid=location-journey-food]").text()).toBe("Food for the road: 6 rations for 2 travellers (3 rations each).");
  });

  // Bug caught: a place with neither a road nor a shared scaled map shown a distance of nothing.
  it("says nothing when neither a road nor a map can say how far", async () => {
    given.map = { ...given.map, map_scale: null };
    const wrapper = await mountAt("saltmarsh");
    expect(wrapper.find("[data-testid=location-journey]").exists()).toBe(false);
  });

  // Bug caught: the Off the Road rule on yet the line still called straight and not lengthened.
  it("says the way is off the road, lengthened, when the rule is on", async () => {
    given.offRoad = true;
    const said = (await mountAt("saltmarsh")).get("[data-testid=location-journey]").text();
    expect(said).toContain("about 60 mi off the road");
    expect(said).not.toContain("straight line");
  });

  // Book numbers: 12 miles of difficult going at a normal pace on foot is half speed, 24 miles a day halved.
  // Bug caught: the ground left out of the sentence, or named by the preset's word when the campaign has its own.
  it("names the ground the road crosses, in the campaign's words", async () => {
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 12, hours: null, unit: "mi", name: "", going: "track", terrain: "difficult", roll_table_id: null }]);
    expect((await mountAt("saltmarsh")).get("[data-testid=location-journey]").text()).toContain("12 mi of difficult going");
    fake.reset();
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 30, hours: null, unit: "mi", name: "", going: "track", terrain: "snow", roll_table_id: null }]);
    expect((await mountAt("saltmarsh")).get("[data-testid=location-journey]").text()).toContain("30 mi of deep drift");
  });

  // Rime of the Frostmaiden: snow by dogsled is 1 mph, so 24 miles is three 8-hour days; on foot it is slower still.
  // Bug caught: the way of travelling picked but not reaching the time, or not said in the sentence.
  it("takes the way of travelling into the time and says it", async () => {
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 24, hours: null, unit: "mi", name: "", going: "track", terrain: "snow", roll_table_id: null }]);
    const wrapper = await mountAt("saltmarsh");
    expect(wrapper.get("[data-testid=location-journey]").text()).not.toContain("pace by");
    await wrapper.get("[data-testid=location-journey-way]").setValue("dogsled");
    await flushPromises();
    const said = wrapper.get("[data-testid=location-journey]").text();
    expect(said).toContain("3 days");
    // A book's way reads as a common noun; the DM's own keeps its capitals ("by Crewed galley", below).
    expect(said).toContain("at a normal pace by dogsled");
    await wrapper.get("[data-testid=location-journey-set-out]").trigger("click");
    expect(wrapper.getComponent(SetOutDialog).props("wayName")).toBe("dogsled");
    expect(wrapper.getComponent(SetOutDialog).props("description")).toContain("By dogsled.");
  });

  // PHB Waterborne Vehicles: a galley makes 4 mph, so 96 sea miles are 24 hours: three 8-hour days, or one day when
  // it sails through the night. On foot the same sea road is 4 days.
  // Bug caught: a ship crossing the sea at a walking pace.
  it("sails the sea road by the ship the DM picks", async () => {
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 96, hours: null, unit: "mi", name: "", going: "sea", terrain: "road", roll_table_id: null }]);
    given.extraWays = [{ ...WAY_PRESETS.find((w) => w.key === "galley")!, key: "crewed", name: "Crewed galley", throughTheNight: true, source: null }];
    const wrapper = await mountAt("saltmarsh");
    const picker = wrapper.get("[data-testid=location-journey-way]");
    expect(wrapper.get("[data-testid=location-journey]").text()).toContain("4 days");
    await picker.setValue("galley");
    await flushPromises();
    expect(wrapper.get("[data-testid=location-journey]").text()).toContain("3 days");
    await picker.setValue("crewed");
    await flushPromises();
    expect(wrapper.get("[data-testid=location-journey]").text()).toContain("1 day");
    expect(wrapper.get("[data-testid=location-journey]").text()).toContain("by Crewed galley");
  });

  // Decision 10. Bug caught (seen in the app, 21 Nov 2026): an airship following the roads for want of a map said
  // "20 mi of snow", as if the ground slowed it.
  it("does not name the ground under a flyer", async () => {
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 24, hours: null, unit: "mi", name: "", going: "track", terrain: "snow", roll_table_id: null }]);
    given.map = { ...given.map, map_scale: null };
    const wrapper = await mountAt("saltmarsh");
    expect(wrapper.get("[data-testid=location-journey]").text()).toContain("of deep drift");
    await wrapper.get("[data-testid=location-journey-way]").setValue("airship");
    await flushPromises();
    const said = wrapper.get("[data-testid=location-journey]").text();
    expect(said).toContain("3 hours");
    expect(said).not.toContain("of deep drift");
  });

  // Decision 10: a flyer ignores the ground. Roads join the two towns (55 mi) and the map says 40 as the crow flies.
  // Bug caught: the airship following the roads, or a flyer with no shared map left without any journey.
  it("takes a flyer straight over the shared map even where a road joins the two, and says so", async () => {
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 55, hours: null, unit: "mi", name: "", going: "road", terrain: "road", roll_table_id: null }]);
    given.offRoad = true;
    const wrapper = await mountAt("saltmarsh");
    expect(wrapper.get("[data-testid=location-journey]").text()).toContain("55 mi");
    await wrapper.get("[data-testid=location-journey-way]").setValue("airship");
    await flushPromises();
    const said = wrapper.get("[data-testid=location-journey]").text();
    // 40 miles, with no winding although "Off the Road" is on: the airship's 8 mph is 5 hours.
    expect(said).toContain("40 mi");
    expect(said).toContain("flying straight there over the map of The Coast");
    expect(said).not.toContain("off the road");
    await wrapper.get("[data-testid=location-journey-set-out]").trigger("click");
    expect(wrapper.getComponent(SetOutDialog).props("description")).toContain("Flying straight there over the map of The Coast.");
  });

  // Bug caught: a flyer whose two places share no scaled map left with no journey instead of the roads.
  it("takes a flyer by the roads where the map cannot measure", async () => {
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 55, hours: null, unit: "mi", name: "", going: "road", terrain: "road", roll_table_id: null }]);
    given.map = { ...given.map, map_scale: null };
    const wrapper = await mountAt("saltmarsh");
    await wrapper.get("[data-testid=location-journey-way]").setValue("airship");
    await flushPromises();
    expect(wrapper.get("[data-testid=location-journey]").text()).toContain("55 mi");
  });

  // Decision 4: "Travel to" is an act. Bug caught: the dialog handed the party's place as staying put though the
  // party stands in the town the road leaves, so the party is left behind; or handed the wrong destination.
  it("opens Set out for this place, moving the party when it stands where the journey starts", async () => {
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 55, hours: null, unit: "mi", name: "", going: "road", terrain: "road", roll_table_id: null }]);
    given.places = [...given.places, { id: "inn", name: "The Drowned Rat", parent_id: "brightwater" }];
    useCampaignStore().activeCampaign = { id: "c1", current_location_id: "inn" } as Campaign;
    const wrapper = await mountAt("saltmarsh");
    expect(wrapper.findComponent(SetOutDialog).exists()).toBe(false);
    await wrapper.get("[data-testid=location-journey-set-out]").trigger("click");
    const dialog = wrapper.getComponent(SetOutDialog);
    expect(dialog.props("movesParty")).toBe(true);
    expect(dialog.props("destination")).toEqual({ id: "saltmarsh", name: "Saltmarsh" });
    expect(dialog.props("description")).toContain("55 mi from Brightwater to Saltmarsh");
  });
  // Bug caught (seen in the app, 20 Nov 2026): setting out moves the party, which ends the journey and unmounts the
  // dialog before it can close; Undo brought the journey back and the dialog with it, by itself.
  it("does not open Set out again by itself when the journey ends and comes back", async () => {
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 55, hours: null, unit: "mi", name: "", going: "road", terrain: "road", roll_table_id: null }]);
    const campaign = useCampaignStore();
    const wrapper = await mountAt("saltmarsh");
    await wrapper.get("[data-testid=location-journey-set-out]").trigger("click");
    expect(wrapper.findComponent(SetOutDialog).exists()).toBe(true);

    campaign.activeCampaign = { id: "c1", current_location_id: "saltmarsh" } as Campaign;
    await flushPromises();
    expect(wrapper.find("[data-testid=location-journey]").exists()).toBe(false);

    campaign.activeCampaign = { id: "c1", current_location_id: "brightwater" } as Campaign;
    await flushPromises();
    expect(wrapper.find("[data-testid=location-journey]").exists()).toBe(true);
    expect(wrapper.findComponent(SetOutDialog).exists()).toBe(false);
  });
  // Bug caught: a gate shown as "0 mi ... at a normal pace: 0 hours", with its real time (10 days) and the way's pace
  // in the sentence, or the calendar's description naming a distance that is not there.
  it("says a portal takes its time and no distance, and describes the trip the same way", async () => {
    fake.seed("location_roads", [{ id: "g", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: null, hours: 240, unit: "mi", name: "", going: "portal", terrain: "open", roll_table_id: null }]);
    const wrapper = await mountAt("saltmarsh");
    const said = wrapper.get("[data-testid=location-journey-portal]").text();
    expect(said).toBe("By portal from Brightwater, where the party is: 10 days.");
    expect(wrapper.get("[data-testid=location-journey]").text()).not.toContain("0 mi");
    await wrapper.get("[data-testid=location-journey-set-out]").trigger("click");
    expect(wrapper.getComponent(SetOutDialog).props("description")).toBe("By portal from Brightwater to Saltmarsh: 10 days.");
  });

  // Bug caught: a gate stepped through at once reading "0 hours" as if the journey were missing.
  it("says a portal of no time is crossed at once", async () => {
    fake.seed("location_roads", [{ id: "g", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: null, hours: 0, unit: "mi", name: "", going: "portal", terrain: "open", roll_table_id: null }]);
    const wrapper = await mountAt("saltmarsh");
    expect(wrapper.get("[data-testid=location-journey-portal]").text()).toContain("at once");
  });

  // Bug caught: a party on foot offered a way across the void, or the entry vanishing (with its way picker) so the
  // DM can never pick the ship that would cross it.
  it("says only a spelljamming ship crosses wildspace, keeps the picker, and shows the way once the ship is picked", async () => {
    fake.seed("location_roads", [{ id: "v", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 100_000_000, hours: null, unit: "mi", name: "", going: "space", terrain: "open", roll_table_id: null }]);
    given.map = null;
    const wrapper = await mountAt("saltmarsh");
    expect(wrapper.get("[data-testid=location-journey-blocked]").text()).toContain("Only a spelljamming ship crosses wildspace");
    expect(wrapper.find("[data-testid=location-journey-set-out]").exists()).toBe(false);
    await wrapper.get("[data-testid=location-journey-way]").setValue("spelljamming_ship");
    await flushPromises();
    expect(wrapper.find("[data-testid=location-journey-blocked]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=location-journey]").text()).toContain("100,000,000 mi");
    expect(wrapper.get("[data-testid=location-journey]").text()).toContain("1 day");
  });

  // Bug caught: two places pinned on one map but joined only through wildspace measured across the map for a party
  // on foot, so Set out walked them to another world while the narrator said the way was blocked.
  it("keeps a way blocked by wildspace blocked, though both places are on one map", async () => {
    fake.seed("location_roads", [{ id: "v", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 100_000_000, hours: null, unit: "mi", name: "", going: "space", terrain: "open", roll_table_id: null }]);
    const wrapper = await mountAt("saltmarsh");
    expect(wrapper.get("[data-testid=location-journey-blocked]").text()).toContain("Only a spelljamming ship crosses wildspace");
    expect(wrapper.find("[data-testid=location-journey-set-out]").exists()).toBe(false);
  });

  // #1460: both ends pinned on a window of the town's map. Bug caught: the window's own columns read raw (no pins,
  // no scale), so a shared map that is on screen in the Atlas measures nothing.
  it("measures on a shared map that is a window on the map above it", async () => {
    fake.seed("locations", [windowTown]);
    given.places = [
      { id: "town", name: "Harmere", parent_id: null },
      { id: "quay", name: "Quay", parent_id: "town" },
      { id: "brightwater", name: "Brightwater", parent_id: "quay" },
      { id: "saltmarsh", name: "Saltmarsh", parent_id: "quay" },
    ];
    given.map = { ...quayWindow };
    const wrapper = await mountAt("saltmarsh");
    await vi.waitFor(() => expect(wrapper.get("[data-testid=location-journey]").text()).toContain("2.5 mi"));
  });
});

// Frame 29 (phone): "From the party" with where they stand at the right, the result once and big, Pace and By side
// by side, one row of buttons.
describe("LocationJourney on a phone (frame 29)", () => {
  beforeEach(() => {
    given.phone = true;
  });

  // Bug: the heading without where the party is, so a DM cannot tell what "from" means.
  it("says where the party is beside the heading and the distance and time as one figure", async () => {
    const wrapper = await mountAt("saltmarsh");
    expect(wrapper.get("[data-testid=location-journey-from]").text()).toBe("they are in Brightwater");
    expect(wrapper.get("[data-testid=location-journey-figure]").text()).toMatch(/^40 mi · .*\d/);
    // The sentence of the desk layout is not said a second time.
    expect(wrapper.get("[data-testid=location-journey]").text()).not.toContain("where the party is");
  });

  // Bug: dropping how the distance was found (the frame omits it; omission is not removal).
  it("keeps how the distance was found under the figure", async () => {
    const wrapper = await mountAt("saltmarsh");
    expect(wrapper.get("[data-testid=location-journey-how]").text()).toBe("in a straight line on the map of The Coast");
  });

  // Bug: a Pace picker that is drawn but not wired, so the figure never moves.
  it("times the journey at the pace picked in the Pace select", async () => {
    const wrapper = await mountAt("saltmarsh");
    const before = wrapper.get("[data-testid=location-journey-figure]").text();
    await wrapper.get("[data-testid=location-journey-pace]").setValue("fast");
    expect(wrapper.get("[data-testid=location-journey-figure]").text()).not.toBe(before);
  });

  it("opens Set out and Add to calendar from the phone's one row of buttons", async () => {
    const wrapper = await mountAt("saltmarsh");
    // Bug: Set out drawn as the outline Add to calendar is; frame 29 makes it the one gold button of the row.
    expect(wrapper.get("[data-testid=location-journey-set-out]").attributes("data-variant")).toBe("primary");
    expect(wrapper.get("[data-testid=location-journey-plan]").attributes("data-variant")).toBe("outline");
    await wrapper.get("[data-testid=location-journey-set-out]").trigger("click");
    expect(wrapper.findComponent(SetOutDialog).exists()).toBe(true);
  });

  // Bug: the road's roll button lost when the tables section is folded into the buttons row.
  it("offers a roll on the road's table in the same row as Set out", async () => {
    useCampaignStore().activeCampaign = { id: "c1", user_id: "dm", current_location_id: "brightwater" } as Campaign;
    fake.seed("roll_tables", [{ id: "t1", user_id: "dm", campaign_id: "c1", name: "River road", dice: "1d4", tags: [], entries: [{ id: "e1", min: 1, max: 4, label: "A toll" }] }]);
    fake.seed("location_roads", [{ id: "r1", campaign_id: "c1", user_id: "dm", from_location_id: "brightwater", to_location_id: "saltmarsh", distance: 55, hours: null, unit: "mi", name: "", going: "road", terrain: "road", roll_table_id: "t1" }]);
    const wrapper = await mountAt("saltmarsh");
    const roll = wrapper.findAll("button").find((b) => b.text().includes("Roll on River road"));
    expect(roll).toBeDefined();
    expect(roll!.element.parentElement).toBe(wrapper.get("[data-testid=location-journey-set-out]").element.parentElement);
  });
});
