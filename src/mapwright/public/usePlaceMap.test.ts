import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, effectScope, isRef, nextTick, ref, shallowRef, type Ref } from "vue";
import { peekWindow, usePlaceMap } from "@/mapwright/public/usePlaceMap";
import type { Location, MapPin } from "@/types/location.types";

const mocks = vi.hoisted(() => ({ update: vi.fn(), draw: vi.fn(), places: null as unknown as { data: { value: unknown }; isFetching: { value: boolean }; isError: { value: boolean } } }));
const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/composables/locations/useLocations", () => ({
  LOCATIONS_QUERY_KEY: "locations",
  useAllLocations: () => ({ ...mocks.places, isPending: ref(false) }),
  useUpdateLocation: () => ({ mutateAsync: mocks.update }),
}));
vi.mock("@/mapwright/public/windowPicture", () => ({ drawWindow: mocks.draw }));

const pin = (id: string, x: number): MapPin => ({ child_location_id: id, x, y: 0.5, child_name: id, child_type: "building", child_image_url: null, visible_to_players: false });
const keptView = { cx: 0, cy: 0, width: 1000 };
const town = {
  id: "town", parent_id: null, location_type: "town", name: "Harmere", map_url: "h.webp", map_scale: null,
  map_recipe: { maker: "town", hand: "quill", paint: "flat", town: { seed: 1 }, keptView },
  map_pins: [pin("inn", 0.5), pin("far", 0.05)],
};
const quay = {
  id: "quay", campaign_id: "c", parent_id: "town", location_type: "district", name: "Quay", map_url: null, map_scale: null, map_pins: [],
  map_recipe: { maker: "window", window: { cx: 0, cy: 0, width: 200 } },
} as unknown as Location;

function usePlaceMapIn(place: Location | Ref<Location>, options?: { audience: "players" }) {
  const app = createApp({});
  app.use(VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) });
  return app.runWithContext(() => effectScope().run(() => usePlaceMap(isRef(place) ? place : shallowRef(place), options))!);
}

async function use(place: Location) {
  const map = usePlaceMapIn(place);
  // A window has its ancestor read and then its picture drawn.
  if (map.window.value) await vi.waitFor(() => expect(map.host.value && map.picture.value).toBeTruthy());
  return map;
}

beforeEach(() => {
  fake.reset();
  fake.seed("locations", [town]);
  mocks.places = {
    data: ref([
      { id: "town", parent_id: null, name: "Harmere" },
      { id: "quay", parent_id: "town", name: "Quay" },
    ]),
    isFetching: ref(false),
    isError: ref(false),
  };
  mocks.update.mockReset().mockResolvedValue({});
  mocks.draw.mockReset().mockResolvedValue("blob:quay");
});

describe("usePlaceMap", () => {
  it("shows a window as its ancestor's ground, pins and width", async () => {
    // Bug: the window read from its own empty columns, so the Atlas shows a place with no map, pins or scale.
    const map = await use(quay);
    await vi.waitFor(() => expect(map.picture.value).toBe("blob:quay"));
    expect(map.shown.value).toMatchObject({ map_url: "blob:quay", map_scale: { unit: "mi" } });
    expect(map.shown.value?.map_pins.map((p) => p.child_location_id)).toEqual(["inn"]);
    expect(mocks.draw).toHaveBeenCalledWith(expect.objectContaining({ name: "Quay", sentence: "District of Harmere", window: { cx: 0, cy: 0, width: 200 } }));
  });

  it("writes a window's pins to the ancestor, keeping the ones outside it", async () => {
    // Bug: pins written to the window's row, which no other map ever reads.
    const map = await use(quay);
    await map.writePins([]);
    expect(mocks.update).toHaveBeenCalledWith({ id: "town", update: { map_pins: [town.map_pins[1]] } });
  });

  it("leaves a place with its own map as it is", async () => {
    const own = town as unknown as Location;
    const map = await use(own);
    expect(map.shown.value).toBe(own);
    await map.writePins([]);
    expect(mocks.update).toHaveBeenCalledWith({ id: "town", update: { map_pins: [] } });
    expect(mocks.draw).not.toHaveBeenCalled();
  });

  it("shows a window's own picture, pins and scale where it has one (bug: a drawing over the DM's own map)", async () => {
    const own = { ...quay, map_url: "https://cdn/own.webp", map_pins: [pin("own", 0.2)] };
    const map = await use(own);
    expect(map.shown.value).toEqual(own);
    expect(mocks.draw).not.toHaveBeenCalled();
  });

  it("is no window once the ancestor has no rolled map", async () => {
    // Bug: a map tab that spins for ever after the ancestor's picture was replaced.
    fake.reset();
    fake.seed("locations", [{ ...town, map_recipe: null }]);
    const map = usePlaceMapIn(quay);
    await vi.waitFor(() => expect(map.isWindow.value).toBe(false));
  });
});

describe("usePlaceMap for players", () => {
  const drawn = () => mocks.draw.mock.calls.map((call) => call[0]);

  it("draws a window without the ancestor's name or any place beneath it (bug: the TV names a hidden place)", async () => {
    const map = usePlaceMapIn(quay, { audience: "players" });
    await vi.waitFor(() => expect(map.picture.value).toBe("blob:quay"));
    expect(drawn()).toEqual([expect.objectContaining({ sentence: "District", unlettered: ["Harmere", "Quay"] })]);
  });

  it("draws nothing from an empty or refetching list of places (bug: a place made a moment ago is lettered)", async () => {
    const list = mocks.places.data.value;
    mocks.places.data.value = [];
    const map = usePlaceMapIn(quay, { audience: "players" });
    await vi.waitFor(() => expect(map.host.value).toBeTruthy());
    expect(drawn()).toEqual([]);
    mocks.places.isFetching.value = true;
    mocks.places.data.value = list;
    await nextTick();
    expect(drawn()).toEqual([]);
    mocks.places.isFetching.value = false;
    await vi.waitFor(() => expect(drawn()).toHaveLength(1));
  });

  it("draws nothing from a list whose read failed (bug: names left off by a stale list)", async () => {
    mocks.places.isError.value = true;
    const map = usePlaceMapIn(quay, { audience: "players" });
    await vi.waitFor(() => expect(map.host.value).toBeTruthy());
    await nextTick();
    expect(drawn()).toEqual([]);
  });

  it("never shows one window's drawing for another (bug: the TV keeps the last place up while the list is read)", async () => {
    const place = shallowRef(quay);
    const map = usePlaceMapIn(place, { audience: "players" });
    await vi.waitFor(() => expect(map.picture.value).toBe("blob:quay"));
    mocks.places.isFetching.value = true;
    place.value = { ...quay, id: "mill", name: "Mill" };
    await nextTick();
    expect(map.picture.value).toBeNull();
    expect(drawn()).toHaveLength(1);
  });
});

describe("peekWindow", () => {
  it("draws only a window on the map on screen", async () => {
    // Bug: a pinned place from further down zoomed to at coordinates that are another map's.
    const outer = town as unknown as Location;
    fake.seed("locations", [quay, { ...quay, id: "deep", parent_id: "quay" }]);
    expect(await peekWindow("quay", outer, null)).toMatchObject({ url: "blob:quay", scale: 5 });
    expect(await peekWindow("deep", outer, null)).toBeNull();
  });
});
