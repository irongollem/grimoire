import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePlayerBattleSurface } from "./usePlayerBattleSurface";

type Read = { data: unknown; isError?: boolean; isLoading?: boolean };

const h = vi.hoisted(() => ({
  state: null as { value: unknown } | null,
  /** What a read of each place id answers, by id; an id absent here is a withheld place (null). */
  reads: {} as Record<string, Read>,
  asked: [] as string[],
}));

vi.mock("@/composables/encounters/useEncounterLive", async () => {
  const { ref: vueRef } = await import("vue");
  h.state = vueRef(null);
  return { liveState: h.state };
});
vi.mock("@/composables/locations/useLocations", async () => {
  const { computed } = await import("vue");
  return {
    usePlayerVisibleLocation: (id: { value: string }) => {
      const read = computed(() => {
        if (id.value) h.asked.push(id.value);
        return h.reads[id.value] ?? { data: null };
      });
      return {
        data: computed(() => (id.value ? read.value.data : undefined)),
        isError: computed(() => !!id.value && !!read.value.isError),
        isLoading: computed(() => !!id.value && !!read.value.isLoading),
      };
    },
  };
});

const calibration = { cells_per_image_width: 20, origin_x_pct: 0, origin_y_pct: 0 };
function place(over: Record<string, unknown>) {
  return {
    id: "p", location_type: "dungeon", parent_id: null, map_url: null, grid_calibration: null, map_layer_url: null,
    map_layer_stand_url: null, map_layer_stand_live_url: null, map_layer_calibration: null, plan_size: null, map_live: null,
    ...over,
  };
}
const site = (over: Record<string, unknown> = {}) =>
  place({ id: "site", map_url: "keep.webp", grid_calibration: calibration, ...over });

function setState(over: Record<string, unknown> = {}) {
  (h.state as { value: unknown }).value = {
    id: "s", is_running: true, location_id: "room", location_type: "room", location_parent_id: "site", combatants_live: [],
    ...over,
  };
}

beforeEach(() => {
  h.reads = {};
  h.asked = [];
  (h.state as { value: unknown }).value = null;
});

describe("the player's battle surface", () => {
  it("draws a withheld room on its site's map, from the structure the state carries (#1383)", () => {
    setState(); // the room's own read answers nothing: it is not listed for this player
    h.reads.site = { data: site() };
    const { surface, status, message } = usePlayerBattleSurface();
    expect(status.value).toBe("ready");
    expect(message.value).toBeNull();
    expect(surface.value?.imageUrl).toBe("keep.webp");
    expect(surface.value?.mapLocation.id).toBe("site");
    expect(surface.value?.focusRoomId).toBe("room");
  });

  it("draws a listed room on the same site map, reading its parent from the row", () => {
    setState({ location_type: null, location_parent_id: null }); // an old projection: only the row knows
    h.reads.room = { data: place({ id: "room", location_type: "room", parent_id: "site" }) };
    h.reads.site = { data: site() };
    const { surface, status } = usePlayerBattleSurface();
    expect(status.value).toBe("ready");
    expect(surface.value?.mapLocation.id).toBe("site");
  });

  it("keeps a room's own calibrated map and never reads the site for it", () => {
    setState();
    h.reads.room = { data: place({ id: "room", location_type: "room", parent_id: "site", map_url: "own.webp", grid_calibration: calibration }) };
    h.reads.site = { data: site() };
    const { surface } = usePlayerBattleSurface();
    expect(surface.value?.imageUrl).toBe("own.webp");
    expect(surface.value?.focusRoomId).toBeNull();
  });

  it("says the map is not shared, never 'Loading', when nothing readable is left (#1383)", () => {
    setState(); // the room is withheld and the site's map is not shared with this player
    const { status, message } = usePlayerBattleSurface();
    expect(status.value).toBe("unreadable");
    expect(message.value).toBe("The DM hasn't shared this map yet.");
  });

  it("keeps the calibrated message for a readable map with no grid", () => {
    setState();
    h.reads.site = { data: site({ grid_calibration: null }) };
    const { status, message } = usePlayerBattleSurface();
    expect(status.value).toBe("uncalibrated");
    expect(message.value).toBe("The DM hasn't calibrated this map yet.");
  });

  it("says Loading only while a read is pending", () => {
    setState();
    h.reads.site = { data: undefined, isLoading: true };
    expect(usePlayerBattleSurface().message.value).toBe("Loading location…");
  });

  it("does not read as loading when a read has failed", () => {
    setState();
    h.reads.site = { data: undefined, isError: true };
    const { status, message } = usePlayerBattleSurface();
    expect(status.value).toBe("failed");
    expect(message.value).toBe("The map could not be loaded. Try again in a moment.");
  });

  it("names a fight with no place, and no fight", () => {
    expect(usePlayerBattleSurface().message.value).toBe("No live encounter right now.");
    setState({ location_id: null, location_type: null, location_parent_id: null });
    expect(usePlayerBattleSurface().message.value).toBe("This encounter has no battle map.");
  });

  it("does not read a parent for a place that is not an interior", () => {
    setState({ location_id: "keep", location_type: "dungeon", location_parent_id: "region" });
    h.reads.keep = { data: place({ id: "keep", map_url: "keep.webp", grid_calibration: calibration }) };
    expect(usePlayerBattleSurface().status.value).toBe("ready");
    expect(h.asked).toEqual(["keep"]);
  });
});
