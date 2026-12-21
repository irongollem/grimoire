import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, effectScope, ref, shallowRef } from "vue";
import { useResolvedMap } from "./useResolvedMap";
import { quayWindow, windowTown } from "@/test/sharedWindowMap";
import type { Location, MapPin } from "@/types/location.types";

const given = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], update: vi.fn() }));
const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "dm" }) }));
vi.mock("@/composables/locations/useLocations", async () => {
  const { computed, toValue } = await import("vue");
  return {
    LOCATIONS_QUERY_KEY: "locations",
    useAllLocations: () => ({ data: ref(given.rows), isPending: ref(false) }),
    useLocation: (id: () => string | null) => ({ data: computed(() => given.rows.find((r) => r.id === toValue(id))) }),
    useUpdateLocation: () => ({ mutateAsync: given.update }),
  };
});
vi.mock("@/mapwright/public/windowPicture", () => ({ drawWindow: async () => "blob:quay" }));

const pin = (id: string, x: number): MapPin => ({ child_location_id: id, child_name: id, child_type: "building", child_image_url: null, x, y: 0.5, visible_to_players: false });
const town = { id: "town", parent_id: null, location_type: "town", name: "Redbrook", map_url: "r.webp", map_scale: null, map_recipe: null, map_pins: [pin("mill", 0.2)] };
const inn = { id: "inn", parent_id: "town", location_type: "inn", name: "The Drowned Lantern", image_url: null, map_url: null, map_recipe: null, map_pins: [] };

function start(rows: Record<string, unknown>[], placeId: string) {
  given.rows = rows;
  fake.seed("locations", rows);
  const app = createApp({});
  app.use(VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) });
  const place = shallowRef(rows.find((r) => r.id === placeId) as unknown as Location);
  return app.runWithContext(() => effectScope().run(() => useResolvedMap(place))!);
}

async function use(rows: Record<string, unknown>[], placeId: string) {
  const found = start(rows, placeId);
  await vi.waitFor(() => expect(found.resolved.value).not.toBeNull());
  await flushPromises();
  return found;
}

beforeEach(() => {
  fake.reset();
  given.update.mockReset().mockResolvedValue({});
});

describe("useResolvedMap", () => {
  it("writes a new pin to the map being borrowed, beside the ones there", async () => {
    // Bug: the pin written to the place's own row, which no map reads.
    const found = await use([town, inn], "inn");
    await found.putPin({ x: 0.4, y: 0.6 });
    expect(given.update).toHaveBeenCalledWith({
      id: "town",
      update: { map_pins: [town.map_pins[0], expect.objectContaining({ child_location_id: "inn", child_name: "The Drowned Lantern", x: 0.4, y: 0.6 })] },
    });
  });

  it("moves the pin that is there, keeping who may see it", async () => {
    // Bug: a second pin for the same place, or a hidden pin shown to players by moving it.
    const found = await use([{ ...town, map_pins: [pin("inn", 0.1)] }, inn], "inn");
    await found.putPin({ x: 0.9, y: 0.9 });
    expect(given.update.mock.calls[0][0].update.map_pins).toEqual([expect.objectContaining({ x: 0.9, y: 0.9, visible_to_players: false })]);
  });

  it("writes nothing on the stand-in", async () => {
    const found = await use([{ ...town, map_url: null }, inn], "inn");
    expect(found.resolved.value).toEqual({ kind: "standin" });
    expect(found.stack.value.primary?.url).toContain("world-standin");
    await expect(found.putPin({ x: 0.5, y: 0.5 })).rejects.toThrow();
    expect(given.update).not.toHaveBeenCalled();
  });

  it("writes nothing for a room, which its site's plan places", async () => {
    const found = await use([town, { ...inn, id: "hall", location_type: "room" }], "hall");
    await expect(found.putPin({ x: 0.5, y: 0.5 })).rejects.toThrow();
    expect(given.update).not.toHaveBeenCalled();
  });

  it("lights and pins a windowed host through the map it looks at", async () => {
    // Bug: the window's own empty pins read, so the place shows as unpinned and the write lands on the window.
    const smith = { ...inn, id: "saltmarsh", parent_id: "quay", name: "Smithy" };
    const found = await use([windowTown, quayWindow, smith], "saltmarsh");
    await vi.waitFor(() => expect(found.stack.value.primary?.url).toBe("blob:quay"));
    expect(found.lit.value).toMatchObject({ kind: "pin", exact: true });
    await found.putPin({ x: 0.5, y: 0.5 });
    const written = given.update.mock.calls[0][0];
    expect(written.id).toBe("town");
    expect(written.update.map_pins.map((p: MapPin) => [p.child_location_id, Math.round(p.x * 1000) / 1000])).toEqual([
      ["brightwater", 0.375],
      ["saltmarsh", 0.5],
    ]);
  });

  it("writes no pin for a place on its own map", async () => {
    // Bug: a town pinned onto its own picture.
    const found = await use([town], "town");
    await expect(found.putPin({ x: 0.5, y: 0.5 })).rejects.toThrow();
    expect(given.update).not.toHaveBeenCalled();
  });

  it("answers nothing, not 'no map', when the places above could not be read", async () => {
    // Bug: a failed read shown as the stand-in, as though the town had no map.
    fake.failNext("locations", { message: "offline" });
    const found = start([town, inn], "inn");
    await vi.waitFor(() => expect(found.error.value).toBeTruthy());
    expect(found.resolved.value).toBeNull();
  });
});
