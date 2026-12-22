import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { defineComponent, h } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AtlasMapBar from "./AtlasMapBar.vue";
import AtlasTable from "./AtlasTable.vue";
import { NO_INSETS } from "@/lib/locations/mapPose";
import type { ResolvedMap } from "@/lib/locations/resolveMap";
import { buildAtlasIndex } from "@/lib/locations/tree";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { Location } from "@/types/location.types";

interface World {
  resolved: ResolvedMap;
  row: Location | null;
  lit?: { childId: string; exact: boolean };
}
const mocks = vi.hoisted(() => ({
  world: new Map<string, unknown>(),
  /** Ids whose full read has failed. */
  failed: null as unknown as { value: Set<string> },
  putPin: vi.fn(),
  peek: vi.fn(),
  push: vi.fn(),
  bring: vi.fn(),
  pins: [] as unknown[],
  roads: [] as unknown[],
  candidates: [] as unknown[],
  pinsRef: null as { value: { child_location_id: string; x: number; y: number }[] } | null,
  create: vi.fn(),
  spots: vi.fn(),
  regions: [] as unknown[],
  /** Below `lg`: the phone's layout. */
  phone: false,
}));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => {
  const { computed } = await import("vue");
  return { ...(await importOriginal<typeof import("@/composables/useBreakpoint")>()), useBelow: () => computed(() => mocks.phone) };
});
vi.mock("@/mapwright/public/landmarkSpots", () => ({ landmarkSpots: mocks.spots }));

vi.mock("@/composables/locations/useResolvedMap", async () => {
  const { computed, ref } = await import("vue");
  const { buildMapStack } = await import("@/lib/locations/mapStack");
  const { standInStack } = await import("@/lib/locations/standIn");
  return {
    useResolvedMap: (place: { value: Location | null }) => {
      const here = computed(() => (place.value ? (mocks.world.get(place.value.id) as World | undefined) : undefined));
      const row = computed(() => here.value?.row ?? null);
      return {
        resolved: computed(() => here.value?.resolved ?? null),
        mapPlace: row,
        map: { shown: row, isWindow: ref(false), host: ref(null), failure: ref(null), writePins: vi.fn() },
        stack: computed(() => (row.value ? buildMapStack(row.value) : standInStack())),
        lit: computed(() => {
          const lit = here.value?.lit;
          return lit ? { kind: "pin", pin: { child_location_id: lit.childId }, exact: lit.exact } : null;
        }),
        litRoomId: computed(() => {
          const at = here.value?.resolved;
          return at?.kind === "plan" ? at.litRoomId : null;
        }),
        putPin: mocks.putPin,
        error: ref(null),
      };
    },
  };
});
vi.mock("@/composables/locations/usePlaceMapPins", async () => {
  const { ref } = await import("vue");
  return {
    usePlaceMapPins: () => {
      const pins = ref(mocks.pins);
      mocks.pinsRef = pins as never;
      return { pins, candidates: ref(mocks.candidates) };
    },
  };
});
vi.mock("@/composables/locations/useLocationRoads", async () => {
  const { ref } = await import("vue");
  return { useLocationRoads: () => ({ data: ref(mocks.roads) }) };
});
vi.mock("@/composables/locations/useLocationMapRegions", async () => {
  const { ref } = await import("vue");
  return { useLocationMapRegions: () => ({ data: ref(mocks.regions) }) };
});
vi.mock("@/composables/locations/useSiteMapLayers", async () => {
  const { ref } = await import("vue");
  const counts = { trap: 0, feature: 0, secret_feature: 0, puzzle: 0, encounter: 0, loot: 0 };
  return {
    useSiteMapLayers: () => ({
      siteDoors: ref([]), preparedMarks: ref([]), preparedCounts: ref(counts), roomState: ref(new Map()),
      hasRoomFacts: ref(false), nestedSiteIds: ref(new Set()), layerCounts: ref({ spaces: 0, ways: 0, zones: 0, prepared: 0 }),
    }),
  };
});
vi.mock("@/composables/locations/useSiteStructure", async () => {
  const { ref } = await import("vue");
  return { useSiteStructure: () => ({ doors: ref([]) }) };
});
vi.mock("@/composables/locations/useLocations", async () => {
  const { computed, ref, shallowRef, toValue } = await import("vue");
  mocks.failed = shallowRef(new Set<string>());
  return {
    useLocation: (id: unknown) => ({ data: ref(null), isError: computed(() => mocks.failed.value.has(toValue(id as never))) }),
    useUpdateLocation: () => ({ mutateAsync: vi.fn() }),
    useCreateLocation: () => ({ mutateAsync: mocks.create, isPending: ref(false) }),
  };
});
vi.mock("@/composables/billing/useCreateGate", async () => {
  const { ref } = await import("vue");
  return { useCreateGate: () => ({ canCreate: ref(true), showPaywall: ref(false), gateQuotaError: () => false }) };
});
vi.mock("@/composables/locations/useNoMapActions", async () => {
  const { ref } = await import("vue");
  return {
    useNoMapActions: () => ({
      busy: ref(false), isSite: ref(false), offersRoll: ref(false), windowHost: ref(null), bring: mocks.bring,
    }),
  };
});
/** A measured width for the table, for the tests about narrow maps; unset, the DOM's own (unmeasured). */
const measured = vi.hoisted(() => ({ width: null as number | null }));
vi.mock("@vueuse/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@vueuse/core")>();
  const { ref } = await import("vue");
  return {
    ...actual,
    useElementSize: (...args: Parameters<typeof actual.useElementSize>) =>
      measured.width === null ? actual.useElementSize(...args) : { width: ref(measured.width), height: ref(600), stop: () => {} },
  };
});

vi.mock("vue-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: String }) }));
vi.mock("@/mapwright/public/usePlaceMap", () => ({
  peekWindow: mocks.peek,
  shownView: (of: { map_recipe?: unknown }) => (of.map_recipe ? {} : null),
  windowZoom: vi.fn(),
}));

const MapFrameStub = defineComponent({
  name: "MapFrame",
  props: { focus: { type: Object, default: null }, reveal: { type: Object, default: null }, rest: { type: String, default: "cover" } },
  emits: ["tap", "container-click"],
  setup(_p, { slots, expose }) {
    expose({
      // The picture covers 0..100 of the frame: a tap beyond it is beside the map.
      contentBox: () => ({ x: 0, y: 0, width: 100, height: 100 }),
      toImageFraction: (x: number, y: number) => ({ x: Math.min(1, x / 100), y: Math.min(1, y / 100) }),
      swallowClick: vi.fn(),
      imageNaturalWidth: 1000,
      imageNaturalHeight: 1000,
      scale: 1,
      tx: 0,
      ty: 0,
    });
    return () => h("div", slots.default?.());
  },
});
// A table left mounted keeps its Escape binding, and would answer for the next test's table.
enableAutoUnmount(afterEach);

const PinsStub = defineComponent({
  name: "MapPinsLayer",
  inheritAttrs: false,
  props: { mode: { type: String, default: "view" }, litId: { type: String, default: null } },
  emits: ["pin-select", "pin-go", "pin-click"],
  setup(_p, { expose }) {
    expose({ handleTap: () => false, clearPinned: vi.fn() });
    return () => h("div");
  },
});

function place(over: Partial<Location> & { id: string }): Location {
  return {
    campaign_id: "c", parent_id: null, name: over.id, location_type: "city", map_pins: [], map_url: null,
    grid_calibration: null, map_layer_url: null, map_layer_stand_url: null, map_layer_calibration: null,
    plan_size: null, is_level: false, is_battle_map: false, map_scale: null, map_recipe: null, ...over,
  } as Location;
}
const PIC = "https://x/p.png";
const town = place({ id: "town", map_url: PIC });
const inn = place({ id: "inn", name: "The Inn", location_type: "tavern", parent_id: "town" });
const mill = place({ id: "mill", location_type: "tavern", parent_id: "town", map_url: "https://x/m.png" });
const site = place({ id: "crypt", location_type: "dungeon", parent_id: "town", map_url: PIC });
const moon = place({ id: "moon", location_type: "plane" });
const quay = place({ id: "quay", location_type: "district", parent_id: "town" });
const all = [town, inn, mill, site, moon, quay];

const own = (row: Location): World => ({ resolved: { kind: "own", placeId: row.id }, row });
const borrowed = (row: Location, over: Partial<World> & { canPin?: boolean } = {}): World => ({
  resolved: { kind: "borrowed", hostId: row.id, lit: null, canPin: over.canPin ?? true },
  row,
  lit: over.lit,
});
const onPlan = (row: Location, litRoomId: string): World => ({ resolved: { kind: "plan", hostId: row.id, litRoomId }, row });
const standin: World = { resolved: { kind: "standin" }, row: null };

let wrapper: ReturnType<typeof mountTable> | null = null;
function mountTable(at: Location, over: { free?: typeof NO_INSETS; attach?: boolean } = {}) {
  const w = mount(AtlasTable, {
    attachTo: over.attach ? document.body : undefined,
    props: { place: at, index: buildAtlasIndex(all), free: over.free ?? NO_INSETS },
    global: {
      stubs: {
        MapFrame: MapFrameStub, MapPinsLayer: PinsStub, MapRegionsLayer: true, MapPreparedLayer: true,
        MapRoadsLayer: true, MapMeasureLayer: true, MapMeasureDmPanel: true, AtlasGridLineUp: true,
        AtlasMapZoom: true, AtlasMapMenu: true, PaywallModal: true, SiteRoomCard: true, SiteLevelsColumn: true,
      },
    },
  });
  wrapper = w;
  return w;
}
type Table = ReturnType<typeof mountTable>;
const bar = (w: Table) => w.findComponent(AtlasMapBar);
const tap = async (w: Table, x = 50, y = 50) => {
  w.findComponent(MapFrameStub).vm.$emit("tap", null, x, y);
  await flushPromises();
};
const offer = (w: Table) => w.findComponent({ name: "AtlasMapOffer" });
const chooseTool = async (w: Table, tool: string | null) => {
  bar(w).vm.$emit("update:tool", tool);
  await flushPromises();
};

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  mocks.world.clear();
  mocks.failed.value = new Set();
  mocks.world.set("town", own(town));
  mocks.world.set("mill", own(mill));
  mocks.world.set("crypt", own(site));
  mocks.world.set("inn", borrowed(town));
  mocks.world.set("moon", standin);
  mocks.world.set("quay", borrowed(town));
  mocks.putPin.mockReset().mockResolvedValue(undefined);
  mocks.push.mockReset();
  mocks.peek.mockReset();
  mocks.bring.mockReset();
  mocks.pins = [];
  mocks.candidates = [];
  mocks.create.mockReset();
  mocks.spots.mockReset().mockResolvedValue([]);
  mocks.roads = [];
  mocks.regions = [];
  mocks.phone = false;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
});

describe("the map bar by the map on screen", () => {
  const flags = (w: Table) => {
    const p = bar(w).props();
    return {
      editMap: p.editMap, explore: p.explore, measure: p.measure, grid: p.grid, pins: p.pins, menu: p.menuFor !== null,
    };
  };
  const none = { editMap: false, explore: false, measure: false, grid: false, pins: false, menu: false };

  it.each([
    // Bug: a town losing a tool, or gaining the editor button that only a site's plan has.
    ["a town's own map", town, { ...none, measure: true, grid: true, pins: true, menu: true }],
    // Bug: Pins, Grid or the Map menu offered on a borrowed map would write on the parent's picture as if the place's own.
    ["a borrowed map", quay, { ...none, measure: true }],
    // Bug: anything but zoom on the stand-in offers a write on a map that is nobody's.
    ["the stand-in", moon, none],
    // Bug: a site without Edit map has no way into its plan; with the four tools it would edit a plan in place.
    ["a site's own plan", site, { ...none, editMap: true, explore: true }],
  ])("%s", (_name, at, expected) => {
    expect(flags(mountTable(at))).toEqual(expected);
  });

  it("keeps Explore on a site whose map is borrowed (bug: a site with no plan could not be explored)", () => {
    mocks.world.set("crypt", borrowed(town));
    expect(flags(mountTable(site))).toEqual({ ...none, explore: true, measure: true });
  });

  it("offers no editor on a plan borrowed from the site above (bug: Edit map on a room opening its parent's plan)", () => {
    mocks.world.set("quay", borrowed(site));
    expect(flags(mountTable(quay))).toEqual(none);
  });

  it("opens a site's editor on the layer its plan is made of", () => {
    const w = mountTable(site);
    bar(w).vm.$emit("editMap");
    expect(mocks.push).toHaveBeenCalledWith("/locations/crypt/map?layer=base");
  });
});

describe("Show on a site's plan", () => {
  // Bug: a site with a picture but nothing traced having no way to toggle its layers or grid.
  it("is offered on a site with a map and nothing traced, with the grid drawn, and not on a town", () => {
    const w = mountTable(site);
    expect(bar(w).props("show")).toBe(true);
    expect(w.findComponent({ name: "MapRegionsLayer" }).exists()).toBe(true);
    const flat = mountTable(town);
    expect(bar(flat).props("show")).toBe(false);
    expect(flat.findComponent({ name: "MapRegionsLayer" }).exists()).toBe(false);
  });
});

describe("the offer on a borrowed map", () => {
  it("closes for this place only, and the bar brings it back (bug: the ✕ silencing the whole Atlas)", async () => {
    mocks.world.set("mill", borrowed(town));
    const w = mountTable(inn);
    expect(offer(w).exists()).toBe(true);
    offer(w).vm.$emit("close");
    await flushPromises();
    expect(offer(w).exists()).toBe(false);
    expect(bar(w).props("noOwnMap")).toBe(true);
    await w.setProps({ place: mill });
    expect(offer(w).exists()).toBe(true);
    await w.setProps({ place: inn });
    bar(w).vm.$emit("reopenOffer");
    await flushPromises();
    expect(offer(w).exists()).toBe(true);
  });

  it("Skip closes it the same way (bug: Skip silencing the whole Atlas)", async () => {
    mocks.world.set("mill", borrowed(town));
    const w = mountTable(inn);
    offer(w).vm.$emit("skip");
    await flushPromises();
    expect(offer(w).exists()).toBe(false);
    await w.setProps({ place: mill });
    expect(offer(w).exists()).toBe(true);
  });

  it("a tap on the map puts the unpinned place there", async () => {
    const w = mountTable(inn);
    await tap(w, 25, 75);
    expect(mocks.putPin).toHaveBeenCalledWith({ x: 0.25, y: 0.75 });
  });

  it.each([
    ["beside the picture (bug: a pin clamped to the edge of the map)", inn, 150, 50, null],
    ["on the stand-in (bug: a write on a map that is nobody's)", moon, 50, 50, null],
    ["while measuring (bug: a waypoint also pinning the place)", inn, 50, 50, "measure"],
  ])("does not pin on a tap %s", async (_name, at, x, y, tool) => {
    const w = mountTable(at);
    if (tool) await chooseTool(w, tool);
    await tap(w, x, y);
    expect(mocks.putPin).not.toHaveBeenCalled();
  });

  it("does not pin once the offer is closed (bug: a stray tap moving a pin nobody asked for)", async () => {
    const w = mountTable(inn);
    offer(w).vm.$emit("close");
    await tap(w);
    expect(mocks.putPin).not.toHaveBeenCalled();
  });

  it("shows the ghost pin under the pointer, and none while measuring (bug: a waypoint tap promising a pin)", async () => {
    const w = mountTable(inn);
    const move = () => w.get(".isolate").trigger("pointermove", { clientX: 10, clientY: 10 });
    await move();
    expect(w.find('[data-testid="ghost-pin"]').exists()).toBe(true);
    await chooseTool(w, "measure");
    await move();
    expect(w.find('[data-testid="ghost-pin"]').exists()).toBe(false);
  });

  it("an exactly pinned place moves only after Move the pin", async () => {
    mocks.world.set("inn", borrowed(town, { canPin: false, lit: { childId: "inn", exact: true } }));
    const w = mountTable(inn);
    expect(offer(w).props("form")).toBe("pinned");
    await tap(w);
    expect(mocks.putPin).not.toHaveBeenCalled();
    offer(w).vm.$emit("movePin");
    await tap(w);
    expect(mocks.putPin).toHaveBeenCalledTimes(1);
  });
});

describe("travel", () => {
  it("Go there on a place with no map of its own selects it, without a zoom", () => {
    const w = mountTable(town);
    w.findComponent(PinsStub).vm.$emit("pin-go", "inn");
    expect(w.emitted("select")).toEqual([["inn"]]);
  });

  it("zooms into a mapped place and selects it when the motion lands", async () => {
    const w = mountTable(town);
    w.findComponent(PinsStub).vm.$emit("pin-go", "mill");
    await flushPromises();
    expect(w.emitted("select")).toBeUndefined();
    w.findComponent({ name: "AtlasMapZoom" }).vm.$emit("done");
    expect(w.emitted("select")).toEqual([["mill"]]);
  });

  // Bug: Up into a parent the reader does not have (a player and an unrevealed place) strands them on nothing.
  it("does not go up to a place that is not among the reader's", async () => {
    const lost = place({ id: "lost", location_type: "tavern", parent_id: "ghost", map_url: PIC });
    mocks.world.set("lost", own(lost));
    const up = async (at: Location) => {
      const w = mountTable(at);
      w.findComponent({ name: "AtlasCrumbSlip" }).vm.$emit("up");
      await flushPromises();
      return w.emitted("select");
    };
    expect(await up(lost)).toBeUndefined();
    expect(await up(mill)).toEqual([["town"]]);
  });

  it("drops a zoom when the DM goes elsewhere mid-flight (bug: the overlay stuck over another place)", async () => {
    const w = mountTable(town);
    w.findComponent(PinsStub).vm.$emit("pin-go", "mill");
    await flushPromises();
    await w.setProps({ place: moon });
    expect(w.findComponent({ name: "AtlasMapZoom" }).exists()).toBe(false);
  });

  it("draws a window before zooming into it, at its own ground and ratio", async () => {
    // Bug: a window child, having no picture of its own, selected with no zoom, or zoomed at the pin ratio.
    mocks.peek.mockResolvedValue({ url: "blob:w", at: { x: 0.25, y: 0.5 }, scale: 3 });
    mocks.world.set("town", own({ ...town, map_recipe: { maker: "town" } }));
    const w = mountTable(town);
    w.findComponent(PinsStub).vm.$emit("pin-go", "inn");
    await flushPromises();
    expect(w.findComponent({ name: "AtlasMapZoom" }).props("plan")).toMatchObject({ origin: "25% 50%", scale: 3 });
  });

  it("a pin click while pins are edited neither travels nor selects (bug: a pin could not be dragged)", async () => {
    const w = mountTable(town);
    await chooseTool(w, "pins");
    expect(w.findComponent(PinsStub).props("mode")).toBe("edit");
    w.findComponent(PinsStub).vm.$emit("pin-click", "mill");
    await flushPromises();
    expect(w.emitted("select")).toBeUndefined();
  });

  it("drops the measure tool when the place changes (bug: a route carried to another map)", async () => {
    const w = mountTable(town);
    await chooseTool(w, "measure");
    expect(w.findComponent({ name: "MapMeasureDmPanel" }).exists()).toBe(true);
    await w.setProps({ place: mill });
    expect(w.findComponent({ name: "MapMeasureDmPanel" }).exists()).toBe(false);
    expect(bar(w).props("tool")).toBeNull();
  });

  it("gives the map back when the picture being lined up goes", async () => {
    const w = mountTable(town);
    await chooseTool(w, "grid");
    expect(w.findComponent({ name: "AtlasGridLineUp" }).exists()).toBe(true);
    // The same place, its picture removed from another tab.
    const drawn = { ...town, map_url: null, map_layer_url: "https://x/d.png" };
    mocks.world.set("town", own(drawn));
    await w.setProps({ place: drawn });
    expect(w.findComponent({ name: "AtlasGridLineUp" }).exists()).toBe(false);
    expect(bar(w).props("tool")).toBeNull();
  });
});

// Bug: a window's drawn picture offered to the grid tool, which would calibrate a picture the place does not store.
it("offers no grid on a window, whose picture is not the place's own", () => {
  mocks.world.set("town", own({ ...town, map_url: "blob:drawn" }));
  expect(bar(mountTable({ ...town, map_url: null })).props("grid")).toBe(false);
});

describe("measuring", () => {
  const pin = { child_location_id: "mill", child_name: "mill", child_type: "tavern", child_image_url: null, x: 0.2, y: 0.3, visible_to_players: true };
  const route = (w: Table) => w.findComponent({ name: "MapMeasureLayer" }).props("points");

  // Bug: a tap while measuring travelling, or a waypoint beside the pin it was meant for.
  it("lays a waypoint at the tapped spot, snapped to a pin's own spot and named", async () => {
    mocks.pins = [pin];
    const w = mountTable(town);
    await chooseTool(w, "measure");
    await tap(w, 50, 25);
    const onPin = document.createElement("div");
    onPin.dataset.pinId = "mill";
    w.findComponent(MapFrameStub).vm.$emit("tap", onPin, 90, 90);
    await flushPromises();
    expect(route(w)).toEqual([
      { x: 0.5, y: 0.25, pin: null },
      { x: 0.2, y: 0.3, pin: { id: "mill", name: "mill" } },
    ]);
  });

  it("leaves a tap on a button to the button (bug: a zoom press dropping a waypoint)", async () => {
    const w = mountTable(town);
    await chooseTool(w, "measure");
    w.findComponent(MapFrameStub).vm.$emit("tap", document.createElement("button"), 50, 50);
    await flushPromises();
    expect(route(w)).toEqual([]);
  });

  it("closes its panel when another tool is picked (bug: two tools on at once)", async () => {
    const w = mountTable(town);
    await chooseTool(w, "measure");
    await chooseTool(w, "pins");
    expect(w.findComponent({ name: "MapMeasureDmPanel" }).exists()).toBe(false);
  });
});

describe("beside the notice boards", () => {
  // Bug: the breadcrumb lying under the folded details slip.
  it("draws no breadcrumb when told not to", async () => {
    const w = mountTable(town);
    await flushPromises();
    expect(w.findComponent({ name: "AtlasCrumbSlip" }).exists()).toBe(true);
    await w.setProps({ crumb: false });
    expect(w.findComponent({ name: "AtlasCrumbSlip" }).exists()).toBe(false);
  });
});

describe("a free map too narrow for the breadcrumb", () => {
  afterEach(() => {
    measured.width = null;
  });
  // Bug: beside the writing card the breadcrumb was squeezed to a bare arrow over the Places slip.
  it("drops it", async () => {
    mocks.world.set("town", own(town));
    measured.width = 300;
    const w = mountTable(town);
    await flushPromises();
    expect(w.findComponent({ name: "AtlasCrumbSlip" }).exists()).toBe(false);
  });
});

describe("leaving the Pins tool", () => {
  it("is what Escape does (bug: no way out from the keyboard)", async () => {
    const w = mountTable(town);
    await chooseTool(w, "pins");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(bar(w).props("tool")).toBeNull();
    expect(w.findComponent(PinsStub).props("mode")).toBe("view");
  });
});

describe("a room on a site's plan", () => {
  const nave = place({ id: "nave", location_type: "room", parent_id: "crypt" });

  // Bug: a click on a room diving straight into it, or the card's "Open the room" doing nothing.
  it("opens its card on a click, and travels from the card", async () => {
    const w = mount(AtlasTable, {
      props: { place: site, index: buildAtlasIndex([...all, nave]), free: NO_INSETS },
      global: {
        stubs: {
          MapFrame: MapFrameStub, MapPinsLayer: PinsStub, MapRegionsLayer: true, MapPreparedLayer: true,
          MapRoadsLayer: true, MapMeasureLayer: true, AtlasMapZoom: true, SiteRoomCard: true, PaywallModal: true,
        },
      },
    });
    wrapper = w as unknown as Table;
    w.findComponent({ name: "MapRegionsLayer" }).vm.$emit("descend", "nave");
    await flushPromises();
    const card = w.findComponent({ name: "SiteRoomCard" });
    expect(card.props("room").id).toBe("nave");
    expect(w.emitted("select")).toBeUndefined();

    card.vm.$emit("open", "nave");
    await flushPromises();
    expect(w.findComponent({ name: "SiteRoomCard" }).exists()).toBe(false);
    expect(w.emitted("select")).toEqual([["nave"]]);
  });
});

describe("a room is its site's plan with the room lit (frame 27)", () => {
  const nave = place({ id: "nave", location_type: "room", parent_id: "crypt" });
  const hall = place({ id: "hall", location_type: "room", parent_id: "crypt" });
  const withRooms = [...all, nave, hall];
  function mountRoom(at: Location) {
    const w = mount(AtlasTable, {
      props: { place: at, index: buildAtlasIndex(withRooms), free: NO_INSETS },
      global: {
        stubs: {
          MapFrame: MapFrameStub, MapPinsLayer: PinsStub, MapRegionsLayer: true, MapPreparedLayer: true,
          MapRoadsLayer: true, MapMeasureLayer: true, AtlasMapZoom: true, SiteRoomCard: true, PaywallModal: true,
        },
      },
    });
    wrapper = w as unknown as Table;
    return w;
  }
  const regions = (w: ReturnType<typeof mountRoom>) => w.findComponent({ name: "MapRegionsLayer" });

  it("carries the site's tools and no 'no map of its own' offer (bug: a room read as a place borrowing a map)", () => {
    mocks.world.set("nave", onPlan(site, "nave"));
    const w = mountRoom(nave);
    expect(w.findComponent({ name: "AtlasMapOffer" }).exists()).toBe(false);
    expect(bar(w).props()).toMatchObject({ editMap: true, explore: true, measure: false, pins: false, grid: false });
  });

  it("lights the room it is, not another (bug: the lit region left unset, or the first one lit)", () => {
    mocks.world.set("nave", onPlan(site, "nave"));
    expect(regions(mountRoom(nave)).props("litRoomId")).toBe("nave");
  });

  it("explores and edits the site, not the room (bug: Explore opening the room's own route)", () => {
    mocks.world.set("nave", onPlan(site, "nave"));
    const w = mountRoom(nave);
    bar(w).vm.$emit("explore");
    bar(w).vm.$emit("editMap");
    expect(mocks.push.mock.calls.map(([to]) => to)).toEqual([expect.stringContaining("crypt"), "/locations/crypt/map?layer=base"]);
  });

  it("lights the room picked on its site's plan, and none on the site itself otherwise", async () => {
    const w = mountRoom(site);
    expect(regions(w).props("litRoomId")).toBeNull();
    useLocationsUiStore().atlasPinSelectedId = "hall";
    await flushPromises();
    expect(regions(w).props("litRoomId")).toBe("hall");
    // Bug: a pin picked that is no room of this plan (a stray id) lighting nothing real, or throwing.
    useLocationsUiStore().atlasPinSelectedId = "stranger";
    await flushPromises();
    expect(regions(w).props("litRoomId")).toBeNull();
  });

  it("lights the way picked in Travel, and lets go of it when the place changes (bug: a lit way left on the next plan)", async () => {
    mocks.world.set("nave", onPlan(site, "nave"));
    const w = mountRoom(nave);
    useLocationsUiStore().atlasLitWayId = "door-1";
    await flushPromises();
    expect(regions(w).props("litWayId")).toBe("door-1");
    await w.setProps({ place: site });
    expect(regions(w).props("litWayId")).toBeNull();
  });
});

describe("aiming", () => {
  const pin = { child_location_id: "mill", child_name: "mill", child_type: "tavern", child_image_url: null, x: 0.2, y: 0.3, visible_to_players: true };

  it("centres a picked pin only after the double tap window (bug: the second tap missing a pin that moved)", async () => {
    vi.useFakeTimers();
    mocks.pins = [pin];
    const w = mountTable(town);
    w.findComponent(PinsStub).vm.$emit("pin-select", "mill");
    await vi.advanceTimersByTimeAsync(300);
    expect(w.findComponent(MapFrameStub).props("focus")).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(w.findComponent(MapFrameStub).props("focus")).toEqual({ x: 0.2, y: 0.3 });
  });
});

// #1222: a town's map draws the roads it knows between its pins; a site has rooms, not towns.
describe("roads", () => {
  const pin = (id: string, x: number) => ({ child_location_id: id, child_name: id, child_type: "city", child_image_url: null, x, y: 0.5, visible_to_players: true });
  const road = { id: "r", from_location_id: "a", to_location_id: "b", distance: 40, hours: null, unit: "mi", name: "", going: "road", roll_table_id: null, terrain: "road" };

  it.each([["a town", town, 1], ["a site", site, 0]])("%s draws %s", (_name, at, count) => {
    mocks.pins = [pin("a", 0.1), pin("b", 0.9)];
    mocks.roads = [road];
    expect(mountTable(at).findComponent({ name: "MapRoadsLayer" }).props("lines")).toHaveLength(count);
  });
});

describe("dropping a file", () => {
  const drop = (w: Table) => w.get(".isolate").trigger("drop", { dataTransfer: { files: [new File(["x"], "a.png")] } });

  it("brings it for a place with no map of its own", async () => {
    await drop(mountTable(inn));
    expect(mocks.bring).toHaveBeenCalledTimes(1);
  });

  it("does nothing for a drop with no file in it", async () => {
    await mountTable(inn).get(".isolate").trigger("drop", { dataTransfer: { files: [] } });
    expect(mocks.bring).not.toHaveBeenCalled();
  });

  it("is ignored over a place's own map (bug: a drop replacing where the DM did not mean to)", async () => {
    await drop(mountTable(town));
    expect(mocks.bring).not.toHaveBeenCalled();
  });

  // Bug: a file dropped on a room's map (its site's plan) replacing the site's picture by accident (A3 round 2, #9).
  it("is ignored while the table shows a room on its site's plan", async () => {
    const nave = place({ id: "nave", location_type: "room", parent_id: "crypt" });
    mocks.world.set("nave", onPlan(site, "nave"));
    await drop(mountTable(nave));
    expect(mocks.bring).not.toHaveBeenCalled();
  });
});

it("keeps the last map up while the next place is being read (bug: an empty table between places)", async () => {
  const w = mountTable(town);
  // Nothing is known of this place yet.
  await w.setProps({ place: place({ id: "unread", parent_id: "town" }) });
  expect(w.findComponent(MapFrameStub).exists()).toBe(true);
});

// Bug (A4 review): a place this reader could no longer have stayed up. A refetch that fails on the place still
// selected keeps its data, and must not empty the table under the reader.
it("drops the held map when its read fails after the selection moved on, and not while it is still selected", async () => {
  const w = mountTable(town);
  mocks.failed.value = new Set(["town"]);
  await flushPromises();
  expect(w.findComponent(PinsStub).exists()).toBe(true);
  await w.setProps({ place: null });
  await flushPromises();
  expect(w.findComponent(PinsStub).exists()).toBe(false);
  expect(w.find('[data-testid="empty-slot"]').exists()).toBe(true);
});

describe("Place all (frame 11)", () => {
  const press = async (w: Table, label: string) => {
    await w.findAll("button").find((b) => b.text() === label)!.trigger("click");
    await flushPromises();
  };
  const inn1 = { id: "inn", name: "The Inn", location_type: "tavern", image_url: null, parent_id: "town", parent_chain: [] };

  // Bug (frame 30): on a phone the cover-fitted map fills a tall screen, so ghosts start off screen and cannot be dragged.
  it("shows the whole picture while Place all runs on a phone, the desk keeps its framing, and both go back after Cancel", async () => {
    mocks.candidates = [{ id: "inn", name: "The Inn", location_type: "tavern", image_url: null, parent_id: "town", parent_chain: [] }];
    for (const phone of [true, false]) {
      mocks.phone = phone;
      const w = mountTable(town);
      const framing = () => w.findComponent(MapFrameStub).props("rest");
      const before = framing();
      expect(before).toBe("cover");
      await chooseTool(w, "pins");
      await press(w, "Place all");
      expect(framing()).toBe(phone ? "contain" : before);
      await press(w, "Cancel");
      expect(framing()).toBe(before);
      w.unmount();
    }
  });

  // Bug (frame 11): the tray, the map bar and the open card staying over the ghosts on the desk, or not coming back as
  // the DM had them: a folded card opening, or an open one staying folded.
  it.each([
    ["open", true],
    ["folded", false],
  ])("takes the tray and the bar off the desk while placing, and leaves an %s card as it was", async (_name, open) => {
    mocks.candidates = [inn1];
    const ui = useLocationsUiStore();
    ui.atlasDetailsOpen = open;
    const w = mountTable(town);
    await press(w, "Place all");
    expect(w.find('[data-testid="unplaced-strip"]').exists()).toBe(false);
    expect(bar(w).exists()).toBe(false);
    expect(ui.atlasDetailsOpen).toBe(false);
    await press(w, "Cancel");
    expect(w.find('[data-testid="unplaced-strip"]').exists()).toBe(true);
    expect(bar(w).exists()).toBe(true);
    expect(ui.atlasDetailsOpen).toBe(open);
  });

  // Bug (frame 11): the places card left open over the ghosts, or not coming back as the DM had it.
  it.each([
    ["open", true],
    ["folded", false],
  ])("folds the places card while placing on the desk, and leaves an %s one as it was", async (_name, open) => {
    mocks.candidates = [inn1];
    const ui = useLocationsUiStore();
    ui.atlasPlacesOpen = open;
    const w = mountTable(town);
    await press(w, "Place all");
    expect([ui.atlasPlacesOpen, ui.atlasPlacing]).toEqual([false, true]);
    await press(w, "Cancel");
    expect([ui.atlasPlacesOpen, ui.atlasPlacing]).toEqual([open, false]);
  });

  // Bug: Measure in hand taking the slot of the placing slip, so with the bar gone there is no way to Accept.
  it("puts Measure down while placing, and picks it up again after", async () => {
    mocks.candidates = [inn1];
    const w = mountTable(town);
    await chooseTool(w, "measure");
    await press(w, "Place all");
    expect(w.text()).toContain("Placing 1 of 1.");
    await press(w, "Cancel");
    expect(bar(w).props("tool")).toBe("measure");
  });

  // Bug: ghosts written on the press (nothing may be written before Accept), or Accept not writing them.
  it("shows ghosts for the unplaced places, writes nothing, and writes them on Accept", async () => {
    mocks.candidates = [{ id: "inn", name: "The Inn", location_type: "tavern", image_url: null, parent_id: "town", parent_chain: [] }];
    const w = mountTable(town);
    await chooseTool(w, "pins");
    await press(w, "Place all");
    expect(w.findAll('[data-testid="placing-ghost"]')).toHaveLength(1);
    expect(w.text()).toContain("Placing 1 of 1.");
    expect(mocks.pinsRef!.value).toEqual([]);
    await press(w, "Accept 1");
    expect(mocks.pinsRef!.value.map((p) => p.child_location_id)).toEqual(["inn"]);
    expect(w.find('[data-testid="placing-ghost"]').exists()).toBe(false);
  });

  // Bug: Cancel leaving the pins written, or the ghosts up.
  it("writes nothing on Cancel", async () => {
    mocks.candidates = [{ id: "inn", name: "The Inn", location_type: "tavern", image_url: null, parent_id: "town", parent_chain: [] }];
    const w = mountTable(town);
    await chooseTool(w, "pins");
    await press(w, "Place all");
    await press(w, "Cancel");
    expect(mocks.pinsRef!.value).toEqual([]);
    expect(w.find('[data-testid="placing-ghost"]').exists()).toBe(false);
  });

  // Bug: Cancel (or Escape) on Place all also leaving the Pins tool (or turning it on), or dropping the strip of places
  // still to place, so the DM has to open things again after changing their mind.
  it.each([
    ["Cancel", "pins", (w: Table) => press(w, "Cancel")],
    ["Cancel", null, (w: Table) => press(w, "Cancel")],
    ["Escape", "pins", async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await flushPromises();
    }],
    ["Escape", null, async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await flushPromises();
    }],
  ])("%s with the Pins tool %s discards the ghosts and nothing else", async (_name, tool, leave) => {
    mocks.candidates = [inn1];
    const w = mountTable(town);
    if (tool) await chooseTool(w, tool);
    await press(w, "Place all");
    expect(w.find('[data-testid="placing-ghost"]').exists()).toBe(true);
    await leave(w);
    expect(w.find('[data-testid="placing-ghost"]').exists()).toBe(false);
    expect(bar(w).props("tool")).toBe(tool);
    expect(w.findComponent(PinsStub).props("mode")).toBe(tool ? "edit" : "view");
    expect(w.findAll("button").some((b) => b.text() === "Place all")).toBe(true);
  });

  // Bug: Place all needing the Pins tool, or the tool being switched on and off under the ghosts (which dropped them).
  it("works with the Pins tool off, and keeps its ghosts when the tool is turned on", async () => {
    mocks.phone = true;
    mocks.candidates = [inn1];
    const w = mountTable(town);
    await press(w, "Place all");
    expect(w.findAll('[data-testid="placing-ghost"]')).toHaveLength(1);
    await chooseTool(w, "pins");
    expect(w.findAll('[data-testid="placing-ghost"]')).toHaveLength(1);
    await press(w, "Accept 1");
    expect(mocks.pinsRef!.value.map((p) => p.child_location_id)).toEqual(["inn"]);
  });

  // Bug: a place named like a drawn landmark spread elsewhere, or the sentence still saying all are spread.
  it("puts a place on the drawn landmark of its name and says so", async () => {
    mocks.candidates = [inn1, { ...inn1, id: "cellar", name: "Cellar" }];
    mocks.spots.mockResolvedValue([{ name: "the inn", x: 0.25, y: 0.75 }]);
    const w = mountTable(town);
    await chooseTool(w, "pins");
    await press(w, "Place all");
    expect(w.text()).toContain("1 matched a drawn building by name");
    await press(w, "Accept 2");
    expect(mocks.pinsRef!.value.find((p) => p.child_location_id === "inn")).toMatchObject({ x: 0.25, y: 0.75 });
  });
});

describe("a new place inside the one on the table (frame 25)", () => {
  // Bug: "Place inside" skipping the click on a map that takes pins, or the pin lost on Create.
  it("asks for a click, then a name, and writes the place with its pin", async () => {
    mocks.create.mockResolvedValue({ id: "yard", name: "Tanner's yard", location_type: "tavern", image_url: null });
    const w = mountTable(town);
    useLocationsUiStore().atlasNewPlace = { parentId: "town" };
    await flushPromises();
    expect(w.text()).toContain("Click where it stands");
    await tap(w, 30, 70);
    expect(w.text()).toContain("New place inside town, here");
    await w.get("input").setValue("Tanner's yard");
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ name: "Tanner's yard", parent_id: "town" }));
    expect(mocks.pinsRef!.value).toEqual([expect.objectContaining({ child_location_id: "yard", x: 0.3, y: 0.7 })]);
    expect(w.emitted("select")).toEqual([["yard"]]);
  });

  // Bug: the slip naming the table's place while the new one goes inside the picked pin's, whose card was pressed.
  it("names the place it creates inside when that is not the one on the table", async () => {
    mocks.create.mockResolvedValue({ id: "cellar", name: "Cellar", location_type: "store", image_url: null });
    const w = mountTable(town);
    useLocationsUiStore().atlasNewPlace = { parentId: "inn", type: "store" };
    await flushPromises();
    expect(w.text()).toContain("New place inside The Inn");
    await w.get("input").setValue("Cellar");
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ parent_id: "inn" }));
  });

  // Bug: on a phone with the sheet raised, "add a store" doing nothing visible, the slips having no room.
  it.each([
    ["before the map mounts", true],
    ["with the map up", false],
  ])("lowers a raised sheet for a new place asked %s, and raises it again", async (_name, early) => {
    mocks.phone = true;
    const ui = useLocationsUiStore();
    ui.atlasSheetHeight = "raised";
    if (early) ui.atlasNewPlace = { parentId: "town", type: "store" };
    mountTable(town);
    if (!early) ui.atlasNewPlace = { parentId: "town", type: "store" };
    await flushPromises();
    expect(ui.atlasSheetHeight).toBe("handle");
    ui.atlasNewPlace = null;
    await flushPromises();
    expect(ui.atlasSheetHeight).toBe("raised");
  });

  // Bug: a borrowed map asking for a click there is nothing to click on.
  it("goes straight to the name on a borrowed map", async () => {
    const w = mountTable(inn);
    useLocationsUiStore().atlasNewPlace = { parentId: "inn" };
    await flushPromises();
    expect(w.text()).not.toContain("Click where it stands");
    expect(w.text()).toContain("New place inside The Inn");
  });
});

describe("the strip of places not on the map (frame 03, \"Always, as drawn\")", () => {
  const strip = (w: Table) => w.find('[data-testid="unplaced-strip"]');
  const inn1 = { id: "inn", name: "The Inn", location_type: "tavern", image_url: null, parent_id: "town", parent_chain: [] };

  // Bug: the strip only showing while the Pins tool is on, as before the maintainer's decision.
  it("shows on an own map with places not on it, with the Pins tool off", () => {
    mocks.candidates = [inn1];
    const w = mountTable(town);
    expect(bar(w).props("tool")).toBeNull();
    expect(strip(w).text()).toContain("1 not on the map");
  });

  // Bug: the strip drawn where there is nothing to pin on, or nothing to place.
  it.each([
    ["a stand-in", moon, standin, [inn1]],
    ["a borrowed map", inn, borrowed(town), [inn1]],
    ["a site's plan", site, own(site), [inn1]],
    ["an own map with every child pinned", town, own(town), []],
  ])("is hidden on %s", (_name, at, world, candidates) => {
    mocks.world.set(at.id, world);
    mocks.candidates = candidates;
    expect(strip(mountTable(at)).exists()).toBe(false);
  });

  // Bug: a picked chip needing the Pins tool before the click would place it, or turning the tool on to do it.
  it("arms the map's click for a picked chip without turning the Pins tool on, and disarms on Cancel", async () => {
    mocks.candidates = [inn1];
    const w = mountTable(town);
    expect(w.findComponent(PinsStub).props("mode")).toBe("view");
    await w.get('[data-testid="unplaced-chips"] button').trigger("click");
    expect(bar(w).props("tool")).toBeNull();
    expect(w.findComponent(PinsStub).props("mode")).toBe("edit");
    expect(strip(w).text()).toContain("Click the map to place");
    await w.findAll("button").find((b) => b.text() === "Cancel")!.trigger("click");
    expect(w.findComponent(PinsStub).props("mode")).toBe("view");
  });

  // Bug: a picked chip still arming clicks while the measure tool wants them for waypoints.
  it("drops a picked chip when another tool is chosen", async () => {
    mocks.candidates = [inn1];
    const w = mountTable(town);
    await w.get('[data-testid="unplaced-chips"] button').trigger("click");
    await chooseTool(w, "measure");
    expect(w.findComponent(PinsStub).props("mode")).toBe("view");
  });

  // Bug: the strip hidden under an exclusive slip (the measure panel) instead of coexisting under the bar.
  it("sits under the map bar, beside the measure panel", async () => {
    mocks.candidates = [inn1];
    const w = mountTable(town);
    await chooseTool(w, "measure");
    expect(strip(w).exists()).toBe(true);
    const html = w.html();
    expect(html.indexOf('data-testid="unplaced-strip"')).toBeGreaterThan(html.indexOf('aria-label="Map tools"'));
  });

  // Bug: the Here tab's button turning the Pins tool on (the old behaviour), or doing nothing visible.
  it("the Here tab's request lights the strip, and leaves the Pins tool off", async () => {
    mocks.candidates = [inn1];
    const w = mountTable(town);
    await w.vm.$nextTick();
    useLocationsUiStore().atlasStripFor = "town";
    await flushPromises();
    expect(bar(w).props("tool")).toBeNull();
    expect(strip(w).classes()).toContain("ring-2");
    expect(useLocationsUiStore().atlasStripFor).toBeNull();
  });
});

describe("the stand-in's compass (frame 23)", () => {
  const free = { top: 56, right: 12, bottom: 12 + 266, left: 12 };
  const compassOf = (phone: boolean) => {
    mocks.phone = phone;
    const w = mountTable(moon, { free });
    const style = (w.get('[data-testid="standin-compass"]').element as HTMLElement).style;
    w.unmount();
    return style;
  };

  // Bug: on a phone the compass sat in the desk's bottom-left spot, behind the offer slip with only an "N" showing.
  it("sits top left under the Places button on a phone, and bottom left of the free rect on a desk", () => {
    const phone = compassOf(true);
    expect([phone.left, phone.top, phone.bottom]).toEqual(["0.75rem", "4.25rem", ""]);
    const desk = compassOf(false);
    expect([desk.left, desk.bottom, desk.top]).toEqual(["12px", "278px", ""]);
  });
});

describe("the phone's layer over the map (frames 17, 28, 29 and 30)", () => {
  const free = { top: 56, right: 12, bottom: 12 + 266, left: 12 };
  const layerOf = (w: Table) => w.get('[data-testid="slip-layer"]').element as HTMLElement;
  const menuItems = () => [...document.body.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent!.trim());
  const openMore = async (w: Table) => {
    await w.get('button[aria-label="Map tools"][aria-haspopup="menu"]').trigger("click");
    await flushPromises();
  };
  afterEach(() => {
    document.body.innerHTML = "";
    measured.width = null;
  });

  // Bug: the bar under the sheet at rest, because the slips' layer kept to the free width only and ignored the sheet.
  it("keeps its slips inside the free rect on all four sides, above the sheet", () => {
    mocks.phone = true;
    const style = layerOf(mountTable(town, { free })).style;
    expect([style.left, style.right, style.bottom]).toEqual(["12px", "12px", "278px"]);
    expect(style.top).toBe("0.5rem");
  });

  // Bug: a row of slips and the tray piled onto the strip of map a raised sheet leaves (frame 18 draws none).
  it("draws no slips over the strip of map a raised sheet leaves", () => {
    mocks.phone = true;
    measured.width = 390;
    const raised = { top: 56, right: 12, bottom: 12 + 500, left: 12 };
    expect(mountTable(town, { free: raised }).find('[data-testid="slip-layer"]').exists()).toBe(false);
    expect(mountTable(town, { free }).find('[data-testid="slip-layer"]').exists()).toBe(true);
    measured.width = null;
  });

  // Bug: the Here tab's "N not on the map" doing nothing with the sheet raised, because the strip is off screen.
  it("brings a raised sheet down to rest when the Here tab asks for the strip", async () => {
    mocks.phone = true;
    measured.width = 390;
    mocks.candidates = [{ id: "inn", name: "The Inn", location_type: "tavern", image_url: null, parent_id: "town", parent_chain: [] }];
    const ui = useLocationsUiStore();
    ui.atlasSheetHeight = "raised";
    mountTable(town, { free: { top: 56, right: 12, bottom: 12 + 500, left: 12 } });
    ui.atlasStripFor = "town";
    await flushPromises();
    expect(ui.atlasSheetHeight).toBe("rest");
    measured.width = null;
  });

  // Bug: the desk's top row growing under a card because its layer stopped following the free rect's top.
  it("on the desk follows the free rect's top and bottom too, with no phone row", () => {
    const w = mountTable(town, { free: { top: 14, right: 400, bottom: 30, left: 300 } });
    expect(w.find('[data-testid="phone-top-row"]').exists()).toBe(false);
    expect(w.find('[data-testid="phone-zoom"]').exists()).toBe(false);
    const style = (w.get('[data-testid="slip-layer"]').element as HTMLElement).style;
    expect([style.top, style.bottom, style.left, style.right]).toEqual(["14px", "30px", "300px", "400px"]);
  });

  // Bug: the Places slip doubling with the screen's folded one, or not opening the full-screen list.
  it("opens the place list from its Places slip", async () => {
    mocks.phone = true;
    const w = mountTable(town, { free });
    expect(useLocationsUiStore().atlasPlacesOpen).toBe(false);
    await w.get('[data-testid="phone-places"]').trigger("click");
    expect(useLocationsUiStore().atlasPlacesOpen).toBe(true);
  });

  // Bug: "Up" going nowhere, or drawn at the top of the Atlas where there is no place above.
  it("names the place above and rises to it, and has no Up at a root", async () => {
    mocks.phone = true;
    const w = mountTable(mill, { free });
    expect(w.get('[data-testid="phone-up"]').attributes("aria-label")).toBe("Up to town");
    expect(mountTable(moon, { free }).find('[data-testid="phone-up"]').exists()).toBe(false);
  });

  // Bug: the crumb's "X's map" note lost on the phone, so a borrowed map reads as the place's own.
  it("keeps the borrowed map's note, under the row, and has none on a map of its own", () => {
    mocks.phone = true;
    expect(mountTable(quay, { free }).get('[data-testid="phone-top-row"]').text()).toContain("town's map");
    expect(mountTable(town, { free }).get('[data-testid="phone-top-row"]').text()).not.toContain("map");
  });

  // Bug: the full-view button doing nothing, or not coming back from the handle.
  it("lowers the sheet to its handle for the full view, and raises it again", async () => {
    mocks.phone = true;
    const ui = useLocationsUiStore();
    ui.atlasSheetHeight = "raised";
    const w = mountTable(town, { free });
    await w.get('[data-testid="phone-expand"]').trigger("click");
    expect(ui.atlasSheetHeight).toBe("handle");
    await w.get('[data-testid="phone-expand"]').trigger("click");
    expect(ui.atlasSheetHeight).toBe("rest");
  });

  // Bug: the phone's menu offering a tool its map has not (Pins on a borrowed map writes on the parent's picture).
  it.each([
    ["a town's own map", town, ["Measure", "Line up the grid", "Place pins", "Map image"]],
    ["a borrowed map", quay, ["Measure"]],
  ])("lists, behind the dots, exactly the tools of %s", async (_name, at, items) => {
    mocks.phone = true;
    const w = mountTable(at, { free, attach: true });
    await openMore(w);
    expect(menuItems()).toEqual(items);
  });

  // Bug: a dots button with an empty list behind it on the stand-in, or on a plan that keeps its tools in the bar.
  it.each([["the stand-in", moon], ["a site's plan", site]])("has no dots on %s", (_name, at) => {
    mocks.phone = true;
    const w = mountTable(at, { free });
    expect(w.find('button[aria-label="Map tools"][aria-haspopup="menu"]').exists()).toBe(false);
  });

  // Bug: a tool picked in the phone's menu not reaching the table, so Measure never starts.
  it("turns the picked tool on, and the menu closes", async () => {
    mocks.phone = true;
    const w = mountTable(town, { free, attach: true });
    await openMore(w);
    [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => b.textContent?.includes("Place pins"))!.click();
    await flushPromises();
    expect(w.findComponent(PinsStub).props("mode")).toBe("edit");
    expect(menuItems()).toEqual([]);
  });

  // Bug: zoom lost on the phone, where the bar that carried it is no longer drawn.
  it("keeps zoom on the screen's edge, and the desk's bar out of the phone", () => {
    mocks.phone = true;
    const w = mountTable(moon, { free });
    expect(w.get('[data-testid="phone-zoom"]').find('button[aria-label="Zoom in"]').exists()).toBe(true);
    expect(w.find('[role="toolbar"][aria-label="Map tools"]').exists()).toBe(false);
  });

  // Bug: a site's phone bar running past 390px with "Level 1 of 2" (frame 28 reads "Level 1").
  it("gives a site's bar the short level label", () => {
    mocks.phone = true;
    const w = mountTable(site, { free });
    expect(bar(w).props("phone")).toBe(true);
    expect(bar(w).props("levelLabel") ?? "").not.toContain(" of ");
  });

  // Bug: Place all's ghosts under the sheet, so half the map could not be dragged on.
  it("takes the sheet down to its handle while Place all shows its ghosts, and back after Cancel", async () => {
    mocks.phone = true;
    mocks.candidates = [{ id: "inn", name: "The Inn", location_type: "tavern", image_url: null, parent_id: "town", parent_chain: [] }];
    const ui = useLocationsUiStore();
    ui.atlasSheetHeight = "raised";
    const w = mountTable(town, { free });
    await w.findAll("button").find((b) => b.text() === "Place all")!.trigger("click");
    await flushPromises();
    expect(ui.atlasSheetHeight).toBe("handle");
    // Frame 30 draws the Placing slip alone: the tray under it would cover the ghosts being dragged.
    expect(w.find('[data-testid="unplaced-strip"]').exists()).toBe(false);
    await w.findAll("button").find((b) => b.text() === "Cancel")!.trigger("click");
    await flushPromises();
    expect(ui.atlasSheetHeight).toBe("raised");
    expect(w.find('[data-testid="unplaced-strip"]').exists()).toBe(true);
  });

  // Bug: a finger leaving a "click to put it here" ghost where it last touched, since a touch has no hover to follow.
  it("shows the placing ghost under a hovering mouse and not under a touch", async () => {
    mocks.phone = true;
    // A borrowed map with no pin for the place: the next tap puts it there (frame 08).
    const w = mountTable(quay, { free });
    const root = w.get(".isolate");
    await root.trigger("pointermove", { pointerType: "touch", clientX: 40, clientY: 40 });
    expect(w.find('[data-testid="ghost-pin"]').exists()).toBe(false);
    await root.trigger("pointermove", { pointerType: "mouse", clientX: 40, clientY: 40 });
    expect(w.find('[data-testid="ghost-pin"]').exists()).toBe(true);
  });

  // Bug: "Click the map" on a screen with no pointer.
  it("tells a finger to tap where the desk says click", async () => {
    mocks.phone = true;
    mocks.candidates = [{ id: "inn", name: "The Inn", location_type: "tavern", image_url: null, parent_id: "town", parent_chain: [] }];
    const w = mountTable(town, { free });
    await w.get('[data-testid="unplaced-chips"] button').trigger("click");
    expect(w.get('[data-testid="unplaced-strip"]').text()).toContain("Tap the map to place");
  });
});

describe("a room's card on the plan (frame 06)", () => {
  const nave = place({ id: "nave", location_type: "room", parent_id: "crypt" });
  const hall = place({ id: "hall", location_type: "room", parent_id: "crypt" });
  const cal = { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 };
  const planned = place({ id: "crypt", location_type: "dungeon", parent_id: "town", map_url: PIC, grid_calibration: cal });
  function mountPlan() {
    mocks.world.set("crypt", own(planned));
    const w = mount(AtlasTable, {
      props: { place: planned, index: buildAtlasIndex([...all.filter((p) => p.id !== "crypt"), planned, nave, hall]), free: NO_INSETS },
      global: {
        stubs: {
          MapFrame: MapFrameStub, MapPinsLayer: PinsStub, MapRegionsLayer: true, MapPreparedLayer: true,
          MapRoadsLayer: true, MapMeasureLayer: true, AtlasMapZoom: true, SiteRoomCard: true, PaywallModal: true,
        },
      },
    });
    wrapper = w as unknown as Table;
    return w;
  }
  const layer = (w: Table) => w.findComponent({ name: "MapRegionsLayer" });
  const click = async (w: Table, id: string) => {
    layer(w).vm.$emit("descend", id);
    await flushPromises();
  };

  // Bug: an ordinary room navigating straight in on its first click, because only a nested site was told to "descend".
  it("answers a click on every room, not only a nested site, with its card", () => {
    const ids = layer(mountPlan()).props("nestedSiteIds") as Set<string>;
    expect([...ids].sort()).toEqual(["hall", "nave"]);
  });

  // Bug: the card open and the room it is about left dark on the plan.
  it("lights the room whose card is open, and puts the light out with the card", async () => {
    const w = mountPlan();
    await click(w, "nave");
    expect(layer(w).props("litRoomId")).toBe("nave");
    w.findComponent({ name: "SiteRoomCard" }).vm.$emit("close");
    await flushPromises();
    expect(layer(w).props("litRoomId")).toBeNull();
  });

  // Bug: the second click doing nothing, so the only way in is the card's button.
  it("goes into the room on a second click on the same room, and not on a click on another", async () => {
    const w = mountPlan();
    await click(w, "nave");
    await click(w, "hall");
    expect(w.emitted("select")).toBeUndefined();
    expect(w.findComponent({ name: "SiteRoomCard" }).props("room").id).toBe("hall");
    await click(w, "hall");
    expect(w.emitted("select")).toEqual([["hall"]]);
  });

  // Bug (A3 round 2): the room's card left in the bottom stack on the desk, far from the room it is about.
  it("sits above the lit room on the desk, and in the slip stack on the phone", async () => {
    mocks.regions = [{ id: "r1", region_role: "space", space_location_id: "nave", cells: ["4,5", "5,5"] }];
    measured.width = 1000;
    try {
      const w = mountPlan();
      await click(w, "nave");
      // The room spans x 400..600, y 500..600 of the frame at scale 1; the stub's card is unmeasured (guess 280x130).
      expect(w.get('[data-testid="room-card-anchor"]').attributes("style")).toContain("top: 358px");
      expect(w.get('[data-testid="slip-layer"]').find('[data-testid="room-card-anchor"]').exists()).toBe(false);
      mocks.phone = true;
      const p = mountPlan();
      await click(p, "nave");
      expect(p.find('[data-testid="room-card-anchor"]').exists()).toBe(false);
      expect(p.get('[data-testid="slip-layer"]').findComponent({ name: "SiteRoomCard" }).exists()).toBe(true);
    } finally {
      measured.width = null;
    }
  });

  // Bug: a room with no traced region losing its card altogether now that the desk anchors it on the region.
  it("keeps a room with no traced region's card in the stack", async () => {
    const w = mountPlan();
    await click(w, "nave");
    expect(w.get('[data-testid="slip-layer"]').findComponent({ name: "SiteRoomCard" }).exists()).toBe(true);
  });

  // Bug: the map staying where it was while the card names a room off to one side.
  it("offers the lit room's centre to the map to bring into sight, and keeps the plan's rest otherwise", async () => {
    mocks.regions = [{ id: "r1", region_role: "space", space_location_id: "nave", cells: ["2,0"] }];
    const w = mountPlan();
    expect(w.findComponent(MapFrameStub).props("reveal")).toBeNull();
    await click(w, "nave");
    // 10 cells across a 1000 x 1000 picture: cell 2,0 spans x 0.2..0.3, y 0..0.1.
    expect(w.findComponent(MapFrameStub).props("reveal")).toEqual({ x: 0.25, y: 0.05 });
    // A pin's aim is a recentre; a room that is already in sight must not shove the plan off its rest.
    expect(w.findComponent(MapFrameStub).props("focus")).toBeNull();
  });
});
