// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { computed, ref, toValue } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { buildAtlasIndex } from "@/lib/locations/tree";
import type { Location } from "@/types/location.types";

const m = vi.hoisted(() => ({
  npcs: [] as unknown[],
  boards: [] as unknown[],
  notes: [] as unknown[],
  connections: [] as unknown[],
  roads: [] as unknown[],
  places: [] as unknown[],
  plan: undefined as unknown,
  markRead: vi.fn(),
  favourite: vi.fn(),
}));
vi.mock("@/composables/locations/useLocations", () => ({ useSharedLocations: () => ({ data: ref(m.places) }) }));
vi.mock("@/composables/locations/usePlayerLocationRoads", () => ({ usePlayerLocationRoads: () => ({ data: ref(m.roads) }) }));
vi.mock("@/composables/locations/usePlayerVisibleSiteState", async (actual) => ({
  ...(await actual<typeof import("@/composables/locations/usePlayerVisibleSiteState")>()),
  usePlayerVisibleSiteState: () => ({ data: ref(m.plan) }),
}));
vi.mock("@/composables/npcs/useNpcs", () => ({
  useSharedNpcsByLocations: (ids: unknown) => ({ data: computed(() => ((toValue(ids) as string[]).length ? m.npcs : [])) }),
}));
vi.mock("@/composables/noticeBoards/usePlayerNoticeBoards", () => ({ usePlayerNoticeBoards: () => ({ data: ref(m.boards) }) }));
vi.mock("@/composables/notes/useEntityNotes", () => ({ useEntityNotes: () => ({ data: ref(m.notes) }) }));
vi.mock("@/composables/connections/usePlayerConnections", () => ({
  usePlayerConnections: () => ({ data: ref(m.connections), isError: ref(false) }),
}));
vi.mock("@/composables/bookNook/usePlaceNook", () => ({ usePlaceNook: () => ({ nook: ref(null) }) }));
vi.mock("@/composables/player/usePlayerFavourites", () => ({
  usePlayerFavourites: () => ({ favouriteIds: ref(new Set(["inn"])), toggleFavourite: m.favourite }),
}));
vi.mock("@/composables/player/useReadItems", () => ({ useMarkRead: () => ({ mutate: m.markRead }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ todayYear: ref(100), activeCampaignId: "c" }) }));

import PlayerAtlasDetails from "./PlayerAtlasDetails.vue";
import { useLocationsUiStore } from "@/stores/ui/locations";

const place = (id: string, location_type: string, parent_id: string | null, extra: Record<string, unknown> = {}) =>
  ({
    id,
    name: id,
    location_type,
    parent_id,
    tags: [],
    image_url: null,
    player_summary: null,
    description: null,
    era_start: null,
    era_end: null,
    ...extra,
  }) as unknown as Location;

function card(location: Location, others: Location[] = []) {
  return mount(PlayerAtlasDetails, {
    props: { location, loading: false, failed: false, inSheet: true, index: buildAtlasIndex([location, ...others]) },
    global: {
      stubs: {
        PlayerStoreWares: true,
        PlayerNotesWidget: true,
        PlayerConnectionsList: true,
        PlayerPlaceBoards: true,
        PlayerNpcLightbox: true,
        RichTextViewer: true,
        ImageLightbox: true,
        PlaceNookPicture: true,
        FocalImage: true,
      },
    },
  });
}
type Card = ReturnType<typeof card>;
const tabs = (w: Card) => w.findAll('[role="tab"]').map((t) => t.text().replace(/\s+/g, " "));
const button = (w: Card, label: string) => w.findAll("button").find((b) => b.text() === label)!;
const npc = { id: "n1", name: null, race: null, occupation: null, disguise_name: null, location_id: "inn", is_revealed: false };

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  Object.assign(m, { npcs: [], boards: [], notes: [], connections: [], roads: [], places: [], plan: undefined });
  m.markRead.mockClear();
  m.favourite.mockClear();
});

describe("player Atlas details card", () => {
  // Bug: empty tabs, or a note box, on a place with nothing shared (frames 21 and 22).
  it("offers no tab, picture or note box for a place with nothing on it", () => {
    const w = card(place("march", "region", null));
    expect(tabs(w)).toEqual([]);
    expect(w.find('[data-testid="picture-square"]').exists()).toBe(false);
    expect(w.findComponent({ name: "PlayerNotesWidget" }).exists()).toBe(false);
  });

  // Bug: the kept tab (Read) showing an empty body where only Here has something, and a picked row not travelling.
  it("opens the first tab the place has, and picks a place known to the player", async () => {
    const march = place("march", "region", null);
    const town = place("town", "town", "march", { is_map_shared: true, map_url: "https://cdn.test/t.webp" });
    const w = card(march, [town]);
    expect(tabs(w)).toEqual(["Here (1)"]);
    expect(w.text()).toContain("town · has a map");
    await button(w, "towntown · has a map").trigger("click");
    expect(w.emitted("select")).toEqual([["town"]]);
  });

  // Bug: the description, people or wares shown although the DM has not shared them.
  it("shows nothing the DM has not switched on", () => {
    m.npcs = [npc];
    const w = card(place("inn", "inn", null, { description: "<p>cellar</p>", is_description_shared: false, is_npcs_shared: false, is_inventory_shared: false }));
    expect(tabs(w)).toEqual([]);
  });

  it("shows the shared description, the people as ??? and the wares", async () => {
    m.npcs = [npc, { ...npc, id: "n2", location_id: "elsewhere" }];
    const w = card(place("inn", "inn", null, { description: "<p>cellar</p>", is_description_shared: true, is_npcs_shared: true, is_inventory_shared: true }));
    expect(tabs(w)).toEqual(["Read", "Here"]);
    expect(w.findComponent({ name: "RichTextViewer" }).exists()).toBe(true);
    await w.findAll('[role="tab"]')[1]!.trigger("click");
    expect(w.findAll('[data-here="people"] button')).toHaveLength(1);
    expect(w.text()).toContain("???");
    expect(w.find('[data-here="wares"]').exists()).toBe(true);
  });

  // Bug: wares offered for a place that is not a shop because the switch was left on.
  it("shows no wares for a place that is not a shop", () => {
    expect(tabs(card(place("town", "town", null, { is_inventory_shared: true })))).toEqual([]);
  });

  // Bug: a walked room listed twice, or walked rooms shown for a site whose map is not shared.
  it("lists walked rooms once, and only with the map shared", () => {
    m.plan = {
      spaces: [{ space_location_id: "hall", name: "Hall", cells: [], sort_order: 1, is_cleared: true, is_looted: false }],
      glimpsed: [],
      ways: [],
      zones: [],
    };
    const hall = place("hall", "room", "keep");
    const shared = card(place("keep", "dungeon", null, { is_map_shared: true }), [hall]);
    expect(tabs(shared)).toEqual(["Here (1)"]);
    expect(shared.find('[data-here="places"]').exists()).toBe(false);
    expect(shared.find('[data-here="rooms"]').text()).toContain("Hall");

    const kept = card(place("keep", "dungeon", null, { is_map_shared: false }));
    expect(tabs(kept)).toEqual([]);
  });

  // Bug: a Travel count that includes a road to a place the player cannot name.
  it("counts only the roads to places the player knows, and the connections", () => {
    const road = (id: string, to: string) => ({ id, from_location_id: "town", to_location_id: to, distance: 4, hours: null, unit: "mi", going: "road", terrain: "road", name: "" });
    m.places = [{ id: "mill", name: "Mill" }];
    m.roads = [road("r1", "mill"), road("r2", "unseen")];
    m.connections = [{ row_id: "c" }];
    expect(tabs(card(place("town", "town", null)))).toEqual(["Travel (2)"]);
  });

  // Bug: "My note" doing nothing on a place where nothing is written yet.
  it("opens the note box from My note, and keeps a written one in Read", async () => {
    const w = card(place("march", "region", null));
    await button(w, "My note").trigger("click");
    await flushPromises();
    expect(tabs(w)).toEqual(["Read"]);
    expect(w.findComponent({ name: "PlayerNotesWidget" }).exists()).toBe(true);

    m.notes = [{ id: "note" }];
    expect(card(place("march", "region", null)).findComponent({ name: "PlayerNotesWidget" }).exists()).toBe(true);
  });

  // Bug: a note box opened on one place following the player to the next.
  it("does not carry an opened note to another place", async () => {
    const w = card(place("march", "region", null));
    await button(w, "My note").trigger("click");
    await w.setProps({ location: place("other", "region", null) });
    expect(tabs(w)).toEqual([]);
  });

  it("marks the place read, favourites it and dims the type of a place out of its era", async () => {
    const w = card(place("inn", "inn", null, { era_end: 50 }));
    expect(m.markRead).toHaveBeenCalledWith({ entityType: "location", entityId: "inn" });
    expect(w.get('[data-testid="type-chip"]').classes()).toContain("opacity-50");
    expect(button(w, "Favourite").attributes("aria-pressed")).toBe("true");
    await button(w, "Favourite").trigger("click");
    expect(m.favourite).toHaveBeenCalledWith("inn");
    expect(card(place("inn", "inn", null)).get('[data-testid="type-chip"]').classes()).not.toContain("opacity-50");
  });

  it("has a picture square only where there is a picture", () => {
    const w = card(place("inn", "inn", null, { image_url: "https://cdn.test/sign.webp" }));
    expect(w.find('[data-testid="picture-square"]').exists()).toBe(true);
    expect(tabs(w)).toEqual(["Read"]);
  });

  it("keeps the tab the player chose across places that have it", () => {
    useLocationsUiStore().placeTab = "here";
    const w = card(place("march", "region", null, { player_summary: "Wet." }), [place("town", "town", "march")]);
    expect(w.find('[data-here="places"]').exists()).toBe(true);
  });
});
