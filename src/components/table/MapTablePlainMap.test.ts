// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { quayWindow, windowTown } from "@/test/sharedWindowMap";

const h = vi.hoisted(() => ({ place: null as unknown, draw: vi.fn() }));
const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/composables/locations/useLocations", () => ({
  LOCATIONS_QUERY_KEY: "locations",
  useLocation: () => ({ data: ref(h.place) }),
  useAllLocations: () => ({
    data: ref([
      { id: "town", parent_id: null, name: "Harmere" },
      { id: "quay", parent_id: "town", name: "Quay" },
    ]),
    isPending: ref(false),
    isFetching: ref(false),
    isError: ref(false),
  }),
  useUpdateLocation: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/mapwright/public/windowPicture", () => ({ drawWindow: h.draw }));

import MapTablePlainMap from "./MapTablePlainMap.vue";

const pin = (id: string, name: string, visible: boolean, x = 0.25, y = 0.5) => ({
  child_location_id: id,
  child_name: name,
  child_type: "building",
  child_image_url: null,
  x,
  y,
  visible_to_players: visible,
});

/** The pinned places, and who has been shown each. */
const places = (audiences: Record<string, string>) =>
  fake.seed("locations", Object.entries(audiences).map(([id, audience]) => ({ id, audience })));
const names = (w: ReturnType<typeof mountPlace>) => w.findAll("[data-testid='plain-map-pin']").map((p) => p.text());

function mountMap() {
  places({ a: "party", b: "party" });
  h.place = {
    id: "s1",
    name: "Targos",
    parent_id: null,
    map_url: "https://cdn/targos.webp",
    grid_calibration: null,
    map_layer_url: null,
    map_layer_stand_url: null,
    map_layer_calibration: null,
    plan_size: null,
    map_pins: [pin("a", "The Harbour", true), pin("b", "Secret Lair", false)],
  };
  return mountPlace();
}

function mountPlace() {
  return mount(MapTablePlainMap, { props: { placeId: "s1" }, global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] } });
}

describe("MapTablePlainMap", () => {
  // Bug: a DM-only pin read out on the TV in front of the players.
  it("shows only the pins shared with players", async () => {
    const w = mountMap();
    await vi.waitFor(() => expect(names(w)).toEqual(["The Harbour"]));
  });

  // Bug: a pin switched on for players names a place the DM has not revealed, on the TV.
  it("leaves off a shared pin whose place the party has not been shown", async () => {
    h.place = { ...(mountMap(), h.place as object), map_pins: [pin("a", "The Harbour", true), pin("v", "Hidden Vault", true), pin("m", "Nessa's Room", true)] };
    places({ a: "party", v: "nobody", m: "members" });
    const w = mountPlace();
    await vi.waitFor(() => expect(names(w)).toEqual(["The Harbour"]));
  });

  // Bug: pins placed against the letterboxed screen drift off the image they mark.
  it("sizes the frame to the image's ratio and places pins inside it", async () => {
    const w = mountMap();
    const img = w.get("img");
    Object.defineProperty(img.element, "naturalWidth", { value: 2000 });
    Object.defineProperty(img.element, "naturalHeight", { value: 1000 });
    await img.trigger("load");
    await vi.waitFor(() => expect(names(w)).toEqual(["The Harbour"]));
    const frame = w.get("[data-testid='plain-map-frame']");
    expect(frame.attributes("style")).toContain("aspect-ratio: 2");
    const pinEl = frame.get("[data-testid='plain-map-pin']");
    expect(pinEl.attributes("style")).toContain("left: 25%");
    expect(pinEl.attributes("style")).toContain("top: 50%");
  });

  // Bug: a window has no columns of its own, so the TV stays black; or it shows the DM's drawing, hidden names and all.
  it("shows a window with the players' drawing and only their pins", async () => {
    fake.seed("locations", [{ ...windowTown, map_pins: [...windowTown.map_pins, { ...windowTown.map_pins[0], child_location_id: "den", child_name: "den", visible_to_players: false }] }]);
    fake.seed("locations", [...fake.rows("locations"), ...["brightwater", "saltmarsh", "den"].map((id) => ({ id, audience: "party" }))]);
    h.place = quayWindow;
    h.draw.mockResolvedValue("blob:quay");
    const w = mountPlace();
    await vi.waitFor(() => expect(w.find("img").attributes("src")).toBe("blob:quay"));
    expect(h.draw).toHaveBeenCalledTimes(1);
    expect(h.draw).toHaveBeenCalledWith(expect.objectContaining({ sentence: "District", unlettered: ["Harmere", "Quay"] }));
    await vi.waitFor(() => expect(names(w)).toEqual(["brightwater", "saltmarsh"]));
  });

  it("names the place as the party arrives", () => {
    expect(mountMap().get("[data-testid='arrival-name']").text()).toBe("Targos");
  });
});
