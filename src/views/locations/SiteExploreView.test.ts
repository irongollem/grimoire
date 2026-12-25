// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount, flushPromises, enableAutoUnmount } from "@vue/test-utils";
import { defineComponent, effectScope, ref } from "vue";
import { useHotkeys } from "@/composables/useHotkeys";
import { exploreToken } from "@/lib/locations/explore";
import type { GridCalibration } from "@/types/location.types";
import type { CellKey } from "@/types/dungeonMap.types";
import type { LocationMapRegion } from "@/types/locationMapRegion.types";

const h = await vi.hoisted(async () => {
  const { ref: vueRef } = await import("vue");
  return {
    site: vueRef<unknown>(null),
    surface: vueRef<unknown>(null),
    explored: new Set<string>(),
    tokens: vueRef<unknown[]>([]),
    moveParty: vi.fn(() => Promise.resolve(true)),
    place: vi.fn(),
    seatAt: vi.fn(),
    party: vueRef<{ id: string }[]>([]),
    push: vi.fn(),
    startFightAt: vi.fn(),
    open: vi.fn(),
    doors: vueRef<unknown[]>([]),
    prepared: vueRef<{ id: string; name: string }[]>([]),
    remember: vi.fn(),
    rememberArgs: [] as unknown[],
    memory: vueRef<Set<string>>(new Set()),
    mapDoors: vueRef<{ id: string; open: boolean }[]>([]),
    setDoor: vi.fn(() => Promise.resolve()),
    setTableShows: vi.fn(() => Promise.resolve("picture")),
    tableShows: vueRef<string | null>("map"),
    doorArgs: [] as unknown[],
  };
});

vi.mock("@/composables/party/useHpMax", async () => (await import("@/test/hpMaxFake")).hpMaxFake());
vi.mock("vue-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRoute: () => ({ params: { id: "s1" } }),
  useRouter: () => ({ push: h.push, replace: vi.fn() }),
}));
vi.mock("@/composables/locations/useLocations", () => ({
  useLocation: () => ({ data: h.site }),
  useLocations: () => ({
    data: ref([
      { id: "hall", name: "Hall", location_type: "room", sort_order: 1 },
      { id: "crypt", name: "Crypt", location_type: "room", sort_order: 2 },
    ]),
  }),
}));
vi.mock("@/composables/encounters/useEncounterRoom", () => ({
  useLocationBattleSurface: () => ({ surface: h.surface, zoneGround: ref({ difficult: new Set(), impassable: new Set() }), regions: ref(REGIONS) }),
}));
vi.mock("@/composables/locations/useLocationState", () => ({
  useLocationStateForRooms: () => ({ stateOf: (id: string, fact: string) => (fact === "explored" && h.explored.has(id) ? { value: true } : undefined) }),
  useDoorStateForSite: () => ({ stateOf: () => undefined }),
}));
vi.mock("@/composables/locations/useSiteDoors", () => ({ useSiteDoors: () => ({ data: h.doors }) }));
vi.mock("@/composables/locations/useMoveParty", () => ({ useMoveParty: () => ({ moveParty: h.moveParty }) }));
vi.mock("@/composables/locations/useExploreParty", () => ({ useExploreParty: () => ({ tokens: h.tokens, place: h.place, seatAt: h.seatAt }), usePartyTokenSizes: () => () => null }));
vi.mock("@/composables/encounters/useEncounterLive", () => ({
  useRunningEncounters: () => ({ isEncounterUnderway: () => false, runningLoaded: ref(true) }),
}));
vi.mock("@/composables/encounters/useStartFight", () => ({ useStartFight: () => ({ startFightAt: h.startFightAt, starting: ref(false) }) }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({ useCampaignSession: () => ({ session: ref(null) }) }));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: h.party }) }));
vi.mock("@/composables/quests/useBeatsStagedAt", () => ({ useBeatsStagedAt: () => ({ data: ref([]) }) }));
vi.mock("@/composables/quests/useQuestFlow", () => ({
  useLootPlacements: () => ({ data: ref([]) }),
  useQuestBeat: () => ({ data: ref(undefined) }),
}));
vi.mock("@/composables/encounters/usePreparedEncounters", () => ({ usePreparedEncounters: () => ({ prepared: h.prepared }) }));
vi.mock("@/composables/encounters/usePartySight", () => ({ usePartySight: () => ({ sight: ref(new Set(["1,1"])), viewers: ref([]) }) }));
vi.mock("@/composables/locations/useMapDoors", () => ({
  useMapDoors: (...args: unknown[]) => {
    h.doorArgs = args;
    return { doorStates: h.mapDoors, setDoor: h.setDoor };
  },
}));
vi.mock("@/composables/locations/useMapMemory", () => ({ useMapMemory: () => ({ memory: h.memory, isLoading: ref(false) }) }));
vi.mock("@/composables/locations/useRememberSight", () => ({
  useRememberSight: (opts: { enabled: boolean | (() => boolean) }) => h.rememberArgs.push(opts.enabled),
}));
vi.mock("@/composables/bookNook/useTableShows", () => ({
  useTableShows: () => ({ tableShows: h.tableShows, setTableShows: h.setTableShows, isSaving: ref(false) }),
}));
const healShape = vi.hoisted(() => vi.fn());
vi.mock("@/composables/locations/useHealPictureShape", () => ({ useHealPictureShape: healShape }));

import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import SiteExploreView from "./SiteExploreView.vue";

const calibration = { cells_per_image_width: 30, origin_x_pct: 0, origin_y_pct: 0, origin_cell_x: 10, origin_cell_y: 20 } as GridCalibration;
function region(roomId: string, cells: CellKey[]): LocationMapRegion {
  return { region_role: "space", space_location_id: roomId, cells } as LocationMapRegion;
}
const REGIONS = [region("hall", ["10,20", "11,20", "12,20"]), region("crypt", ["14,20", "15,20"])];

const MapStub = defineComponent({
  name: "ExploreMap",
  props: ["tokens", "enteringCells", "fogMask", "fogSeen", "doorStates"],
  emits: ["move", "select", "update:groupIds", "seat", "frame", "door"],
  template: "<div data-testid='map'><slot /></div>",
});
const PartyStub = defineComponent({ name: "ExplorePartyPanel", emits: ["go", "select-one", "select-party"], template: "<div />" });
const PlanStub = defineComponent({ name: "LocationMap", emits: ["move-party"], template: "<div data-testid='plan' />" });
const ShellStub = defineComponent({
  template: "<div><slot name='bar' /><slot name='left' /><slot name='map' /><slot name='right' /></div>",
});

function stand(memberId: string, x: number) {
  return exploreToken({ id: memberId, name: memberId, current_hp: 5, max_hp: 5, portrait_url: null, portrait_focal_point: null }, { x, y: 0 });
}

/** Mounts with the party standing in the hall, then walks the lead into the crypt: stepping in is a move, not a starting place. */
async function walkIntoCrypt(currentRoom = "hall") {
  h.tokens.value = [stand("a", 1), stand("b", 2)];
  const w = mountView(currentRoom);
  await flushPromises();
  h.tokens.value = [stand("a", 4), stand("b", 5)];
  await flushPromises();
  return w;
}

function mountView(currentRoom: string | null = "hall") {
  const campaign = useCampaignStore();
  campaign.activeCampaign = { id: "c1", current_location_id: currentRoom } as never;
  campaign.activeCampaignId = "c1";
  return mount(SiteExploreView, {
    global: {
      stubs: {
        PlayShell: ShellStub,
        ExploreMap: MapStub,
        LocationMap: PlanStub,
        ExplorePartyPanel: PartyStub,
        ExploreRoomCard: true,
        FightSetupDialog: true,
        TriggerBeatPrompt: true,
        PlayViewMenu: true,
        ManualHelpLink: true,
        LoadingSpinner: true,
        RouterLink: true,
      },
    },
  });
}

// A screen left mounted goes on reacting to the shared tokens of the next test.
enableAutoUnmount(afterEach);

describe("SiteExploreView", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    h.explored = new Set(["hall"]);
    h.site.value = { id: "s1", name: "The Barrow", location_type: "dungeon", map_url: null, map_layer_url: null, map_pins: [] };
    h.surface.value = { calibration };
    // The lead token stands at x=4, y=0: the crypt's first cell (region cell 14,20 less the origin 10,20).
    h.tokens.value = [stand("a", 4), stand("b", 5)];
    h.prepared.value = [];
    h.doors.value = [];
    h.party.value = [];
    h.memory.value = new Set();
    h.mapDoors.value = [];
    h.rememberArgs = [];
  });

  // The picture's shape is how the fight server knows where the map ends; only the DM opening the map records it.
  it("records the map's shape for the DM and never for a player", () => {
    const auth = useAuthStore();
    const enabled = () => {
      const options = healShape.mock.calls.at(-1)?.[0] as { enabled: () => boolean } | undefined;
      if (options === undefined) throw new Error("useHealPictureShape was not called");
      return options.enabled();
    };
    auth.$patch({ membership: { role: "dm" } as never });
    mountView();
    expect(enabled()).toBe(true);
    auth.$patch({ membership: { role: "player" } as never });
    expect(enabled()).toBe(false);
  });

  // #1134: a door opened while exploring is the map's, so it is written to the map and shown from it.
  it("writes a door the map asks for through the map's doors, and hands the map the doors it holds", async () => {
    h.mapDoors.value = [{ id: "3,2:N", open: true }];
    const w = mountView();
    await flushPromises();
    const map = w.findComponent({ name: "ExploreMap" });
    expect(map.props("doorStates")).toEqual([{ id: "3,2:N", open: true }]);
    map.vm.$emit("door", "5,5:E", true);
    expect(h.setDoor).toHaveBeenCalledWith("5,5:E", true);
    expect((h.doorArgs[1] as { value: string }).value).toBe("s1");
  });

  // Epic #1133 decision 7: entering a room is the exploring; nothing is asked.
  it("moves the party into a room the lead walks into, with no prompt and no reachability question", async () => {
    const w = await walkIntoCrypt();
    expect(w.find("[data-testid='explore-reveal-slip']").exists()).toBe(false);
    expect(h.moveParty).toHaveBeenCalledWith({ roomId: "crypt", roomName: "Crypt", currentRoomId: "hall", reachable: null });
  });

  // Bug (#1468): a Move on a way out left the tokens behind, and the screen read that as walking straight back in.
  it("takes the tokens along when the party is moved to another room off the map, and does not walk them back", async () => {
    h.party.value = [{ id: "a" }];
    h.tokens.value = [stand("a", 1)];
    mountView("hall");
    await flushPromises();
    useCampaignStore().activeCampaign = { id: "c1", current_location_id: "crypt" } as never;
    await flushPromises();
    expect(h.place).toHaveBeenLastCalledWith({ a: { x: 4, y: 0 } });
    expect(h.moveParty).not.toHaveBeenCalled();
  });

  it("stands the tokens just outside the street door when the party leaves a room for the site", async () => {
    h.party.value = [{ id: "a" }];
    // The hall's street door is on the south side of image cell 2,0.
    h.doors.value = [{ id: "d1", from_location_id: "hall", to_location_id: null, leads_out: true, edge_key: "12,21:N", segment: null }];
    h.tokens.value = [stand("a", 0)];
    const w = mountView("hall");
    w.findComponent({ name: "ExploreMap" }).vm.$emit("frame", { across: 10, down: 5 });
    await flushPromises();
    useCampaignStore().activeCampaign = { id: "c1", current_location_id: "s1" } as never;
    await flushPromises();
    expect(h.place).toHaveBeenLastCalledWith({ a: { x: 2, y: 1 } });
    expect(h.moveParty).not.toHaveBeenCalled();
  });

  // Bug (#1468): with a front and a back door, the party that left by the back one was stood at the front.
  it("stands the tokens outside the street door that was used, not the room's first", async () => {
    h.party.value = [{ id: "a" }];
    h.doors.value = [
      { id: "front", from_location_id: "hall", to_location_id: null, leads_out: true, edge_key: "10,21:N", segment: null },
      { id: "back", from_location_id: "hall", to_location_id: null, leads_out: true, edge_key: "12,21:N", segment: null },
    ];
    h.tokens.value = [stand("a", 0)];
    const w = mountView("hall");
    w.findComponent({ name: "ExploreMap" }).vm.$emit("frame", { across: 10, down: 5 });
    await flushPromises();
    w.findComponent({ name: "ExploreRoomCard" }).vm.$emit("moved", "back");
    useCampaignStore().activeCampaign = { id: "c1", current_location_id: "s1" } as never;
    await flushPromises();
    expect(h.place).toHaveBeenLastCalledWith({ a: { x: 2, y: 1 } });
  });

  it("still asks about reachability when the room is picked from the list", async () => {
    // A door out of the hall to a third room only: the crypt is not reachable from the hall.
    h.doors.value = [{ id: "d1", from_location_id: "hall", to_location_id: "vault" }];
    const w = mountView();
    await flushPromises();
    w.findComponent({ name: "ExplorePartyPanel" }).vm.$emit("go", "crypt");
    await flushPromises();
    expect(h.moveParty).toHaveBeenCalledWith(expect.objectContaining({ roomId: "crypt", reachable: expect.any(Set) }));
  });

  it("moves the party into an already explored room just the same", async () => {
    h.explored = new Set(["hall", "crypt"]);
    await walkIntoCrypt();
    expect(h.moveParty).toHaveBeenCalledWith(expect.objectContaining({ roomId: "crypt" }));
  });

  // #1437: the slip once pushed the runner with `?live=1`, skipping the question every other start asks.
  it("offers the encounter set in the party's room, started by the shared Start fight button", async () => {
    h.prepared.value = [{ id: "e1", name: "Ghouls" }];
    const w = mountView("crypt");
    await flushPromises();
    expect(w.get("[data-testid='explore-encounter-slip']").text()).toContain("Ghouls is set here.");
    const slip = w.get("[data-testid='explore-encounter-slip']");
    await slip.findAll("button").find((b) => b.text() === "Start fight")!.trigger("click", { shiftKey: true });
    await flushPromises();
    expect(h.push).toHaveBeenCalledExactlyOnceWith({ path: "/encounters/e1/run", query: { start: "players" } });
  });

  it("offers nothing when no encounter is prepared in the room", async () => {
    const w = mountView("crypt");
    await flushPromises();
    expect(w.find("[data-testid='explore-encounter-slip']").exists()).toBe(false);
  });

  it("says how many more are set in the room beyond the one offered", async () => {
    h.prepared.value = [{ id: "e1", name: "Ghouls" }, { id: "e2", name: "Bats" }];
    const w = mountView("crypt");
    await flushPromises();
    expect(w.get("[data-testid='explore-encounter-slip']").text()).toContain("+1 more");
  });

  it("Not now holds while the party stays in the room and offers again on coming back", async () => {
    h.prepared.value = [{ id: "e1", name: "Ghouls" }];
    const w = mountView("crypt");
    await flushPromises();
    await w.findAll("button").find((b) => b.text() === "Not now")!.trigger("click");
    expect(w.find("[data-testid='explore-encounter-slip']").exists()).toBe(false);
    expect(h.push).not.toHaveBeenCalled();
    const campaign = useCampaignStore();
    campaign.activeCampaign = { id: "c1", current_location_id: "hall" } as never;
    await flushPromises();
    campaign.activeCampaign = { id: "c1", current_location_id: "crypt" } as never;
    await flushPromises();
    expect(w.find("[data-testid='explore-encounter-slip']").exists()).toBe(true);
  });

  it("draws what the party sees and remembers as the map's fog, and is the window that writes the memory", async () => {
    h.memory.value = new Set(["5,5"]);
    const w = mountView();
    await flushPromises();
    const map = w.findComponent({ name: "ExploreMap" });
    expect([...(map.props("fogMask") as Set<string>)].sort()).toEqual(["1,1", "5,5"]);
    const enabled = h.rememberArgs as (boolean | (() => boolean))[];
    expect(enabled.map((e) => (typeof e === "function" ? e() : e))).toEqual([true]);
  });

  it("does not ask while the lead stays in the room the party is in", async () => {
    h.tokens.value = [stand("a", 4), stand("b", 5)];
    const w = mountView("crypt");
    await flushPromises();
    expect(w.find("[data-testid='explore-reveal-slip']").exists()).toBe(false);
  });

  // #1208: this Escape was always bound, so with the whole party already moving it swallowed the press that should
  // have closed the scratchpad.
  it("Escape goes back to the whole party while one is picked, and is left for whoever is beneath once it has", async () => {
    const beneath = vi.fn();
    const scope = effectScope();
    scope.run(() => useHotkeys([{ combo: "escape", description: "Beneath", dismiss: true, handler: beneath }]));
    const escape = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    const w = mountView();
    await flushPromises();
    const picked = () => [...(w.findComponent({ name: "ExplorePartyPanel" }).vm.$attrs.selection as Set<string>)].sort();

    w.findComponent({ name: "ExplorePartyPanel" }).vm.$emit("select-one", "p-b");
    await flushPromises();
    expect(picked()).toEqual(["p-b"]);

    escape();
    await flushPromises();
    expect(picked()).toEqual(["p-a", "p-b"]);
    expect(beneath).not.toHaveBeenCalled();

    escape();
    expect(beneath).toHaveBeenCalledTimes(1);
    w.unmount();
    scope.stop();
  });

  it("hands a move on the map to the party's saved squares", async () => {
    const w = mountView();
    await flushPromises();
    w.findComponent({ name: "ExploreMap" }).vm.$emit("move", { a: { x: 2, y: 0 } });
    expect(h.place).toHaveBeenCalledWith({ a: { x: 2, y: 0 } });
  });

  it("hands a click on a square with unplaced characters to the party's seating", async () => {
    const w = mountView();
    await flushPromises();
    w.findComponent({ name: "ExploreMap" }).vm.$emit("seat", ["a", "b"], { x: 3, y: 2 });
    expect(h.seatAt).toHaveBeenCalledWith(["a", "b"], { x: 3, y: 2 });
  });

  // A site whose grid is not lined up has no squares to walk: the plan moves the party room to room, as the old runner did.
  it("falls back to the plan, and a click on a room moves the party there", async () => {
    h.surface.value = null;
    h.site.value = { id: "s1", name: "The Barrow", location_type: "dungeon", map_url: "https://x/plan.webp", map_layer_url: null, map_pins: [] };
    const w = mountView();
    await flushPromises();
    expect(w.find("[data-testid='map']").exists()).toBe(false);
    w.findComponent({ name: "LocationMap" }).vm.$emit("move-party", "crypt");
    await flushPromises();
    expect(h.moveParty).toHaveBeenCalledWith(expect.objectContaining({ roomId: "crypt" }));
  });

  // Frame 13: the bar's Table screen opens the second window on the site's own table route.
  it("opens the table screen in a new window", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const w = mountView();
    await flushPromises();
    await w.get("[data-testid='explore-table-screen']").trigger("click");
    expect(open).toHaveBeenCalledWith("/locations/s1/table", "_blank", "noopener,noreferrer");
    open.mockRestore();
  });

  // Frame 08: the switch exists only for a place that shows a nook, and writes the campaign's table_shows.
  it("offers On the table only when the site shows a nook, and writes the choice", async () => {
    const without = mountView();
    await flushPromises();
    expect(without.find("[data-testid='explore-table-shows']").exists()).toBe(false);

    h.site.value = { ...(h.site.value as object), book_nook_id: "n1" };
    const w = mountView();
    await flushPromises();
    const picture = w.get("[data-testid='explore-table-shows']").findAll("button").find((b) => b.text() === "Picture");
    await picture?.trigger("click");
    expect(h.setTableShows).toHaveBeenCalledWith("picture");
  });

  // A fight starts where the party is: their room when they are in one, else the site itself.
  it("starts a fight in the room the party is in", async () => {
    const w = mountView("crypt");
    await flushPromises();
    await w.get("[data-testid='explore-start-fight']").trigger("click");
    expect(h.startFightAt).toHaveBeenCalledWith("crypt", "Crypt fight");
  });

  it("starts a fight at the site when the party is in no room", async () => {
    const w = mountView(null);
    await flushPromises();
    await w.get("[data-testid='explore-start-fight']").trigger("click");
    expect(h.startFightAt).toHaveBeenCalledWith("s1", "The Barrow fight");
  });

  // #1437: there is no lobby to land in; the new fight is set up over the map.
  it("sets the new fight up over the map instead of opening the runner", async () => {
    h.startFightAt.mockResolvedValue("enc-new");
    const w = mountView("crypt");
    await flushPromises();
    await w.get("[data-testid='explore-start-fight']").trigger("click");
    await flushPromises();
    expect(w.findComponent({ name: "FightSetupDialog" }).props("encounterId")).toBe("enc-new");
    expect(h.push).not.toHaveBeenCalled();
  });
});
