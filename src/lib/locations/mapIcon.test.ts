import { describe, expect, it } from "vitest";
import { showsMapIcon } from "./mapIcon";
import type { LocationSummary } from "@/types/location.types";

const row = (over: Partial<LocationSummary>): LocationSummary =>
  ({ id: "p", is_battle_map: false, map_url: null, map_layer_url: null, grid_calibration: null, plan_size: null, ...over }) as unknown as LocationSummary;

describe("showsMapIcon", () => {
  // Bug: a window keeps no picture, so a row that asked only about layers left it without the icon.
  it("shows for a window place, which has no picture of its own", () => {
    expect(showsMapIcon(row({ id: "w" }), new Set(["w"]))).toBe(true);
  });

  // Bug: a place that merely borrows its parent's map (no layers, not a window) showing the icon.
  it("does not show for a place that only borrows its parent's map", () => {
    expect(showsMapIcon(row({ id: "b" }), new Set(["w"]))).toBe(false);
  });

  // Bug: the window rule replacing the layer rule instead of adding to it.
  it("still shows for a place with an uploaded map", () => {
    expect(showsMapIcon(row({ map_url: "a.webp" }), new Set())).toBe(true);
  });

  // Bug: a battle map counted as a place map (the resolver never does).
  it("does not show for a battle map, window or not", () => {
    expect(showsMapIcon(row({ id: "w", is_battle_map: true }), new Set(["w"]))).toBe(false);
  });
});
