import { describe, expect, it } from "vitest";
import type { WindowHost } from "@/mapwright/public/window";
import { isCurrent, parseShared, wantedPublication, type PublishedWindow } from "@/mapwright/public/windowShare";
import type { Location } from "@/types/location.types";

type Place = Parameters<typeof wantedPublication>[0];
type Host = WindowHost<Pick<Location, "name" | "map_url" | "map_scale">>;

const window = { cx: 10, cy: -20, width: 300 };
const scale = (unit: "mi" | "km") => ({ unit, distance: 2, a: { x: 0, y: 0.5 }, b: { x: 1, y: 0.5 } });
const place = (more: Partial<Place> = {}): Place => ({
  id: "quay",
  name: "Quay",
  location_type: "district",
  map_recipe: { maker: "window", window },
  map_scale: null,
  ...more,
});
const host = (more: Partial<Host["place"]> = {}): Host => ({
  id: "ashby",
  place: { name: "Ashby", map_url: "https://cdn.example/u/ashby-1.png", map_scale: null, ...more },
  recipe: { maker: "town" } as Host["recipe"],
  view: { cx: 0, cy: 0, width: 1000 },
});
const places = [
  { id: "ashby", parent_id: null, name: "Ashby" },
  { id: "quay", parent_id: "ashby", name: "Quay" },
  { id: "den", parent_id: "quay", name: "Smugglers' Den" },
  { id: "vault", parent_id: "den", name: "Sunken Vault" },
  { id: "keep", parent_id: "ashby", name: "Black Keep" },
  { id: "far", parent_id: null, name: "Elsewhere" },
];
const wanted = (p = place(), h = host(), all = places) => wantedPublication(p, h, all)!;
const published = (more: Partial<PublishedWindow> = {}): PublishedWindow => ({
  url: "https://cdn.example/u/quay.png",
  ...wanted().stamp,
  printed: ["Fish Street"],
  ...more,
});

describe("wantedPublication", () => {
  it("leaves the ancestor and every place beneath it off the picture, at any depth (bug: a hidden place is named to players)", () => {
    expect(wanted().drawing.unlettered).toEqual(["Ashby", "Black Keep", "Quay", "Smugglers' Den", "Sunken Vault"]);
  });

  it("says only the window's own kind under its name (bug: the plate names an ancestor the players do not know)", () => {
    const { drawing, stamp } = wanted();
    expect([drawing.sentence, stamp.sentence]).toEqual(["District", "District"]);
    expect(JSON.stringify([stamp, drawing.name])).not.toContain("Ashby");
  });

  it("measures in the window's own unit, else the ancestor's (bug: the players' scale bar disagrees with the DM's)", () => {
    const units = (p: Place, h: Host) => [wanted(p, h).drawing.units, wanted(p, h).stamp.scale.unit];
    expect(units(place(), host())).toEqual(["feet", "mi"]);
    expect(units(place(), host({ map_scale: scale("km") }))).toEqual(["metres", "km"]);
    expect(units(place({ map_scale: scale("mi") }), host({ map_scale: scale("km") }))).toEqual(["feet", "mi"]);
  });

  it("is nothing without a window or an ancestor's picture (bug: a picture stamped against no host is published)", () => {
    expect(wantedPublication(place({ map_recipe: null }), host(), places)).toBeNull();
    expect(wantedPublication(place(), host({ map_url: null }), places)).toBeNull();
  });
});

describe("isCurrent", () => {
  it("holds for what was just drawn (bug: every visit uploads again)", () => {
    expect(isCurrent(published(), wanted())).toBe(true);
  });

  it.each<[string, () => ReturnType<typeof wanted>]>([
    ["the ancestor's picture", () => wanted(place(), host({ map_url: "https://cdn.example/u/ashby-2.png" }))],
    ["the frame's centre east", () => wanted(place({ map_recipe: { maker: "window", window: { ...window, cx: 11 } } }))],
    ["the frame's centre south", () => wanted(place({ map_recipe: { maker: "window", window: { ...window, cy: 0 } } }))],
    ["the frame's width", () => wanted(place({ map_recipe: { maker: "window", window: { ...window, width: 301 } } }))],
    ["the name", () => wanted(place({ name: "Old Quay" }))],
    ["the kind", () => wanted(place({ location_type: "town" }))],
    ["the unit", () => wanted(place({ map_scale: scale("km") }))],
  ])("is stale after a change of %s (bug: players keep seeing the old picture)", (_what, next) => {
    expect(isCurrent(published(), next())).toBe(false);
  });

  it("is stale once a printed name becomes a place, whatever its case (bug: a new hidden place stays named on the picture)", () => {
    const more = [...places, { id: "f", parent_id: "ashby", name: " fish street " }];
    expect(isCurrent(published(), wanted(place(), host(), more))).toBe(false);
  });

  it("stands when an unrelated place is added (bug: any new place under the ancestor uploads the picture again)", () => {
    const more = [...places, { id: "m", parent_id: "ashby", name: "Mill" }];
    expect(isCurrent(published(), wanted(place(), host(), more))).toBe(true);
  });
});

describe("parseShared", () => {
  const recipe = (shared: unknown) => ({ maker: "window", window, shared });

  it("reads what was stamped, and nothing that was not (bug: an unknown field travels on to the players' map)", () => {
    expect(parseShared(recipe({ ...published(), recipe: { seed: 1 } }))).toStrictEqual(published());
  });

  it.each<[string, object]>([
    ["no url", { url: "" }],
    ["no host", { host: 3 }],
    ["a bad frame", { window: { cx: 0, cy: 0, width: 0 } }],
    ["no name", { name: null }],
    ["no sentence", { sentence: undefined }],
    ["a bad scale", { scale: { unit: "ft", distance: 1 } }],
    ["no printed list", { printed: undefined }],
    ["a printed name that is not text", { printed: ["Fish Street", 4] }],
  ])("reads %s as not shared (bug: a broken stamp is shown to players or counted current)", (_name, broken) => {
    expect(parseShared(recipe({ ...published(), ...broken }))).toBeNull();
  });

  it("reads only a window's stamp (bug: a town recipe's stray field is taken for a players' picture)", () => {
    expect(parseShared({ maker: "town", window, shared: published() })).toBeNull();
    expect(parseShared(recipe(undefined))).toBeNull();
    expect(parseShared(null)).toBeNull();
  });
});
