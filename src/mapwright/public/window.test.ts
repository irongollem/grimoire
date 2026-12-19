import { describe, expect, it } from "vitest";
import { defaultWindow, fitWindow, hostPins, landAbove, parseWindow, windowFrame,
  windowHost, windowPins, windowPointAt, windowScale } from "@/mapwright/public/window";
import { importableRecipe } from "@/mapwright/public/placeRecipe";
import type { WindowCandidate } from "@/mapwright/public/window";
import type { MapPin } from "@/types/location.types";

const hostView = { cx: 0, cy: 0, width: 1000 };
/** The middle fifth of the host, moved 200 m east. */
const win = { cx: 200, cy: 0, width: 200 };
const pin = (id: string, x: number, y: number): MapPin => ({ child_location_id: id, x, y, child_name: id, child_type: "district", child_image_url: null, visible_to_players: false });
const inside = pin("in", 0.7, 0.5);
const outside = pin("out", 0.2, 0.5);
const self = pin("self", 0.7, 0.5);

describe("a window's pins", () => {
  it("shows the ancestor's pins inside the window where the window draws that ground", () => {
    // Bug: pins carried over at the ancestor's fractions, or its own pin standing on itself.
    const shown = windowPins([inside, outside, self], hostView, win, "self");
    expect(shown.map((p) => p.child_location_id)).toEqual(["in"]);
    expect(shown[0].x).toBeCloseTo(0.5, 10);
    expect(shown[0].y).toBeCloseTo(0.5, 10);
  });

  it("writes an edit back to the ancestor and leaves every other pin as it was", () => {
    // Bug: saving the window's list over the ancestor's, losing every pin outside the window.
    const moved = [{ ...inside, x: 1, y: 0.5 }];
    const next = hostPins([inside, outside, self], moved, hostView, win, "self");
    expect(next.map((p) => p.child_location_id)).toEqual(["out", "self", "in"]);
    expect(next[2].x).toBeCloseTo(0.8, 10);
    expect(next.slice(0, 2)).toEqual([outside, self]);
  });

  it("takes off the ancestor only the pin taken off the window", () => {
    expect(hostPins([inside, outside], [], hostView, win, "self")).toEqual([outside]);
  });

  it("does not rewrite a pin nobody moved", () => {
    // Bug: every open nudging stored fractions by rounding, so a write fires with nothing changed.
    const awkward = pin("in", 0.6999999, 0.5000001);
    const shown = windowPins([awkward], hostView, win, "self");
    expect(hostPins([awkward], shown, hostView, win, "self")[0]).toBe(awkward);
  });
});

describe("a window's scale", () => {
  it("is the window's width in the screen's unit", () => {
    // Bug: metres stored as miles, so Travel is out by three orders of magnitude.
    expect(windowScale({ cx: 0, cy: 0, width: 16093.44 }, "mi")).toEqual({ unit: "mi", distance: 10, a: { x: 0, y: 0.5 }, b: { x: 1, y: 0.5 } });
    expect(windowScale({ cx: 0, cy: 0, width: 5000 }, "km").distance).toBe(5);
  });
});

describe("placing a window", () => {
  it("centres on the place's pin, and on the middle of the sheet without one", () => {
    expect(defaultWindow(hostView, "district", pin("a", 0.75, 0.5))).toMatchObject({ cx: 250, cy: 0 });
    expect(defaultWindow(hostView, "district", null)).toMatchObject({ cx: 0, cy: 0 });
  });

  it("never opens a region wider than the width that shows region detail", () => {
    // Bug: a land-wide window, which is the whole land again with nothing closer in it.
    expect(defaultWindow({ cx: 0, cy: 0, width: 1_000_000 }, "region", null).width).toBe(169_000);
  });

  it("stays on the sheet it looks at", () => {
    // Bug: dragging the window off the map, onto ground that was never drawn.
    expect(fitWindow({ cx: 900, cy: -900, width: 200 }, hostView)).toEqual({ cx: 400, cy: -(1000 * 1131) / 1600 / 2 + (200 * 1131) / 1600 / 2, width: 200 });
    expect(fitWindow({ cx: 0, cy: 0, width: 5000 }, hostView)).toEqual(hostView);
  });
});

describe("a stored window", () => {
  it("is read only when it is one that can be drawn", () => {
    expect(parseWindow({ maker: "window", window: win })).toEqual(win);
    expect(parseWindow({ maker: "window", window: { ...win, width: 0 } })).toBeNull();
    expect(parseWindow({ maker: "town", window: win })).toBeNull();
  });

  it("is read far out on a land (bug: held to a town's 20 km, so the window rolled a map of its own)", () => {
    const far = { cx: 88_064, cy: -131_072, width: 60_000 };
    expect(parseWindow({ maker: "window", window: far })).toEqual(far);
  });

  it("survives a campaign copy or restore", () => {
    // Bug: the importer dropping every window, as it drops a recipe it cannot read.
    expect(importableRecipe({ maker: "window", window: win }, () => null)).toEqual({ maker: "window", window: win });
  });
});

const rec = (id: string, parent_id: string | null, location_type: "region" | "town" | "district", map_recipe: unknown = null) => ({ id, parent_id, location_type, map_recipe: map_recipe as WindowCandidate["map_recipe"] });
const land = { maker: "land", hand: "surveyor", paint: "flat", land: { seed: 1 }, keptView: hostView };
const town = { maker: "town", hand: "surveyor", paint: "flat", town: { seed: 1 }, keptView: hostView };

describe("whose map a window looks at", () => {
  const byId = new Map([
    ["land", rec("land", null, "region", land)],
    ["mid", rec("mid", "land", "region", { maker: "window", window: win })],
    ["town", rec("town", "land", "town", town)],
    ["bare", rec("bare", null, "town", { ...town, keptView: undefined })],
  ]);
  const of = (parent: string, type: "region" | "town" | "district") => windowHost(rec("child", parent, type), byId)?.id ?? null;

  it("looks through other windows to the nearest map that was rolled", () => {
    expect(of("mid", "region")).toBe("land");
    expect(of("town", "district")).toBe("town");
  });

  it("refuses a map another maker drew, and one never kept", () => {
    // Bug: a town as a window on a land (decision 7: that is a handoff), or pins read through no view.
    expect(of("land", "town")).toBeNull();
    expect(of("land", "district")).toBeNull();
    expect(of("bare", "district")).toBeNull();
  });

  it("gives a town its land to follow, but none to a district of a town", () => {
    // Bug: a district shaped by the land over the head of its own town's map.
    const above = (parent: string, type: "region" | "town" | "district") => landAbove(rec("child", parent, type), byId)?.id ?? null;
    expect(above("mid", "town")).toBe("land");
    expect(above("town", "district")).toBeNull();
    expect(above("land", "region")).toBeNull();
  });

  it("does not loop on places that are each other's parent", () => {
    const ring = new Map([["a", rec("a", "b", "region")], ["b", rec("b", "a", "region")]]);
    expect(windowHost(rec("c", "a", "region"), ring)).toBeNull();
  });
});

describe("the frame on the ancestor's picture", () => {
  it("covers the window's share of the sheet", () => {
    // Bug: the frame drawn by its centre rather than its corner, so it shows other ground than is kept.
    const box = windowFrame(win, hostView);
    expect([box.left, box.width]).toEqual([0.6, 0.2]);
    expect(box.top).toBeCloseTo(0.4, 10);
    expect(windowPointAt({ x: 0.7, y: 0.5 }, hostView)[0]).toBeCloseTo(200, 10);
  });
});
