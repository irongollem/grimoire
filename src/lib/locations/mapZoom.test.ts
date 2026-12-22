import { describe, it, expect, vi } from "vitest";
import {
  ZOOM_CHILD_SCALE,
  ZOOM_PARENT_SCALE,
  ZOOM_CROSSFADE_AT,
  canZoomBetween,
  pinOrigin,
  planAscent,
  planDescent,
  preloadStack,
  regionCentroid,
  regionOrigin,
} from "./mapZoom";
import { buildMapStack } from "./mapStack";
import type { Location, GridCalibration } from "@/types/location.types";

function place(over: Partial<Location> = {}): Location {
  return {
    id: "id",
    user_id: "u",
    campaign_id: null,
    parent_id: null,
    name: "place",
    location_type: "region",
    climate: null,
    terrain: null,
    description: null,
    notes: null,
    tags: [],
    image_url: null,
    map_url: "/map.webp",
    map_pins: [],
    is_map_shared: false,
    audience: "nobody", audience_members: [],
    player_summary: null,
    is_description_shared: false,
    is_npcs_shared: false,
    is_inventory_shared: false,
    npc_owner_id: null,
    related_location_ids: [],
    source_map_id: null,
    book_nook_id: null,
    is_battle_map: false,
    grid_calibration: null,
    map_layer_url: null,
    map_layer_stand_url: null,
    map_layer_stand_live_url: null,
    map_layer_calibration: null,
    map_live: null,
    map_motion: null,
    map_scale: null,
    map_recipe: null,
    plan_size: null,
    era_start: null,
    era_end: null,
    audio_theme: null,
    sort_order: null,
    map_published_rev: null,
    is_level: false,
    created_at: "",
    updated_at: "",
    ...over,
  };
}

describe("canZoomBetween", () => {
  it("allows a descent when both ends have a map layer", () => {
    expect(canZoomBetween(place(), place())).toBe(true);
  });

  it("refuses when either end has no map layer at all — there is nothing to zoom into", () => {
    expect(canZoomBetween(place({ map_url: null }), place())).toBe(false);
    expect(canZoomBetween(place(), place({ map_url: null }))).toBe(false);
  });

  it("allows a descent off a Drawing or a blank grid alone — any map stack layer counts (#884)", () => {
    const drawingOnly = place({ map_url: null, map_layer_url: "/drawing.webp", map_layer_calibration: { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 } });
    expect(canZoomBetween(drawingOnly, place())).toBe(true);
    const blankOnly = place({ map_url: null, plan_size: { cols: 10, rows: 10 } });
    expect(canZoomBetween(blankOnly, place())).toBe(true);
  });

  it("refuses battle maps at either end", () => {
    // Tactical encounter art, not geography; the Atlas does not show them.
    expect(canZoomBetween(place({ is_battle_map: true }), place())).toBe(false);
    expect(canZoomBetween(place(), place({ is_battle_map: true }))).toBe(false);
  });

  it("refuses a missing location rather than throwing", () => {
    expect(canZoomBetween(null, place())).toBe(false);
    expect(canZoomBetween(place(), undefined)).toBe(false);
  });
});

describe("pinOrigin", () => {
  it("converts stored fractions to a transform-origin", () => {
    expect(pinOrigin({ x: 0.42, y: 0.68 })).toBe("42% 68%");
  });

  it("handles the corners", () => {
    expect(pinOrigin({ x: 0, y: 0 })).toBe("0% 0%");
    expect(pinOrigin({ x: 1, y: 1 })).toBe("100% 100%");
  });

  it("clamps a pin that was stored outside the image", () => {
    expect(pinOrigin({ x: -0.5, y: 2 })).toBe("0% 100%");
  });

  it("falls back to centre for a non-finite coordinate", () => {
    expect(pinOrigin({ x: Number.NaN, y: 0.5 })).toBe("50% 50%");
  });
});

describe("planDescent / planAscent", () => {
  const parent = place({
    id: "parent",
    map_url: "/parent.webp",
    map_pins: [
      {
        child_location_id: "child",
        child_name: "Child",
        child_type: "town",
        child_image_url: null,
        x: 0.25,
        y: 0.75,
        visible_to_players: true,
      },
    ],
  });
  const child = place({ id: "child", map_url: "/child.webp" });

  it("describes a descent anchored on the child's pin, carrying each end's own map stack", () => {
    expect(planDescent(parent, child)).toEqual({
      direction: "in",
      from: buildMapStack(parent),
      to: buildMapStack(child),
      origin: "25% 75%",
      anchor: { x: 0.25, y: 0.75 },
      targetId: "child",
    });
  });

  it("describes the ascent as the same anchor, reversed", () => {
    // Going back must retrace the way in — same origin, swapped endpoints —
    // or returning reads as a different mechanism from arriving.
    const down = planDescent(parent, child)!;
    const up = planAscent(child, parent)!;
    expect(up.origin).toBe(down.origin);
    expect(up.from).toEqual(down.to);
    expect(up.to).toEqual(down.from);
    expect(up.direction).toBe("out");
    expect(up.targetId).toBe("parent");
  });

  it("falls back to centre when the parent has no pin for the child", () => {
    const unpinned = place({ id: "parent", map_url: "/parent.webp", map_pins: [] });
    expect(planDescent(unpinned, child)?.origin).toBe("50% 50%");
    expect(planAscent(child, unpinned)?.origin).toBe("50% 50%");
  });

  it("returns null when either end cannot be animated", () => {
    expect(planDescent(parent, place({ map_url: null }))).toBeNull();
    expect(planAscent(child, place({ map_url: null }))).toBeNull();
    expect(planDescent(null, child)).toBeNull();
    expect(planAscent(child, null)).toBeNull();
  });

  it("carries the anchor as fractions of the image, from a pin, an override or neither, held inside it", () => {
    // The filled table places the zoom from these numbers: an ascent without them, or a
    // region centroid off the image, would fly from somewhere that is not on the map.
    expect(planAscent(child, parent)?.anchor).toEqual({ x: 0.25, y: 0.75 });
    expect(planDescent(parent, child, "10% 20%")?.anchor).toEqual({ x: 0.1, y: 0.2 });
    expect(planDescent(parent, child, "-40% 250%")?.anchor).toEqual({ x: 0, y: 1 });
    expect(planDescent(place({ id: "parent", map_pins: [] }), child)?.anchor).toEqual({ x: 0.5, y: 0.5 });
  });

  it("accepts an origin override, for descending into a traced region", () => {
    expect(planDescent(parent, child, "10% 20%")?.origin).toBe("10% 20%");
  });
});

describe("preloadStack", () => {
  it("measures the layer the frame sizes itself to, not the picture under it", async () => {
    vi.stubGlobal("Image", class {
      complete = false;
      naturalWidth = 0;
      naturalHeight = 0;
      onload: (() => void) | null = null;
      set src(url: string) {
        [this.naturalWidth, this.naturalHeight] = url === "/drawing.webp" ? [800, 600] : [300, 200];
        queueMicrotask(() => this.onload?.());
      }
    });
    const stack = buildMapStack(place({ map_url: "/picture.webp", map_layer_url: "/drawing.webp" }));
    expect(await preloadStack(stack)).toEqual({ width: 800, height: 600 });
    vi.unstubAllGlobals();
  });
});

describe("regionOrigin", () => {
  const calibration: GridCalibration = { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 };

  it("centres on a single cell", () => {
    const origin = regionOrigin(["0,0"], calibration, 1000, 1000);
    expect(origin).toBe("5% 5%");
  });

  it("averages cell-by-cell rather than by bounding box, so an L-shape anchors inside itself", () => {
    // An L of (0,0), (1,0), (0,1) has a bounding-box centre at (1,1) — outside
    // the shape entirely. The cell-average anchors inside it instead.
    const origin = regionOrigin(["0,0", "1,0", "0,1"], calibration, 1000, 1000);
    const [x, y] = origin.replace(/%/g, "").split(" ").map(Number);
    expect(x).toBeCloseTo((5 + 15 + 5) / 3, 5);
    expect(y).toBeCloseTo((5 + 5 + 15) / 3, 5);
  });

  it("keeps x and y apart on a wide image", () => {
    // 1000x500, 10 cells across: cell (2,0) spans x 0.2..0.3 and y 0..0.2, so its centre is 25% 10%.
    expect(regionOrigin(["2,0"], calibration, 1000, 500)).toBe("25% 10%");
  });

  it("falls back to centre for an empty region", () => {
    expect(regionOrigin([], calibration, 1000, 1000)).toBe("50% 50%");
  });
});

describe("timing constants", () => {
  it("overlaps the crossfade with the parent's motion", () => {
    // A crossfade at or after 1 would finish the zoom, pause, then swap — two
    // shots instead of one continuous move. This is the illusion's load-bearing
    // constant, so it is asserted rather than left to a code review.
    expect(ZOOM_CROSSFADE_AT).toBeGreaterThan(0);
    expect(ZOOM_CROSSFADE_AT).toBeLessThan(1);
  });

  it("derives the child's scale from the magnification, keeping the two locked", () => {
    // The child's map is the parent's pin region, so a parent at scale s shows
    // what the child shows at s/7. Hard-coding an overshoot instead (1.25 → 1)
    // looked fine descending — the parent's explosion masked it — but reversed
    // it made the departing map *grow*, so rising visibly began by zooming in.
    expect(ZOOM_CHILD_SCALE).toBe(1 / ZOOM_PARENT_SCALE);
    expect(ZOOM_CHILD_SCALE).toBeLessThan(1);
  });
});

describe("regionCentroid", () => {
  const calibration: GridCalibration = { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 };

  // Bug: aiming at a room's bounding-box middle, which for an L-shaped room is in the empty corner.
  it("is the cell average as a fraction of the image, so a room's aim stays inside it", () => {
    const at = regionCentroid(["0,0", "1,0", "0,1"], calibration, 1000, 1000);
    expect(at?.x).toBeCloseTo((0.05 + 0.15 + 0.05) / 3, 9);
    expect(at?.y).toBeCloseTo((0.05 + 0.05 + 0.15) / 3, 9);
  });

  it("has no centre for a region with no cells, so the map is left where it is", () => {
    expect(regionCentroid([], calibration, 1000, 1000)).toBeNull();
  });
});
