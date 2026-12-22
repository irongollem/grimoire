import { describe, expect, it } from "vitest";
import { hasOwnMap, resolveMap, type ResolveRow } from "./resolveMap";
import type { LocationType, MapPin } from "@/types/location.types";

const pin = (id: string, x = 0.5): MapPin => ({ child_location_id: id, child_name: id, child_type: "building", child_image_url: null, x, y: 0.5, visible_to_players: true });

function row(id: string, location_type: LocationType, parent_id: string | null, over: Partial<ResolveRow> = {}): ResolveRow {
  return {
    id, name: id, location_type, parent_id, is_battle_map: false, map_recipe: null, map_pins: [],
    map_url: null, grid_calibration: null, map_layer_url: null, map_layer_stand_url: null, map_layer_calibration: null, plan_size: null,
    ...over,
  };
}

const townRecipe = { maker: "town", hand: "quill", paint: "flat", town: { seed: 1 }, keptView: { cx: 0, cy: 0, width: 1000 } } as unknown as ResolveRow["map_recipe"];
const windowRecipe: ResolveRow["map_recipe"] = { maker: "window", window: { cx: 0, cy: 0, width: 200 } };

describe("resolveMap", () => {
  it("borrows the nearest mapped ancestor, not a farther one", () => {
    const above = [row("town", "town", "land", { map_url: "t.webp" }), row("land", "region", null, { map_url: "l.webp" })];
    expect(resolveMap(row("inn", "inn", "town"), above)).toMatchObject({ kind: "borrowed", hostId: "town" });
  });

  it("shows the stand-in when nothing above has a map", () => {
    expect(resolveMap(row("inn", "inn", "town"), [row("town", "town", null)])).toEqual({ kind: "standin" });
  });

  it("counts a blank grid as a site's own map", () => {
    expect(resolveMap(row("cellar", "dungeon", null, { plan_size: { cols: 10, rows: 8 } }), [])).toEqual({ kind: "own", placeId: "cellar" });
  });

  it("never takes a battle map, as the place's own or as the one above", () => {
    const above = [row("arena", "building", "town", { map_url: "a.webp", is_battle_map: true }), row("town", "town", null, { map_url: "t.webp" })];
    expect(resolveMap(row("pit", "building", "arena"), above)).toMatchObject({ kind: "borrowed", hostId: "town" });
    expect(resolveMap(above[0], above.slice(1))).toMatchObject({ kind: "borrowed", hostId: "town" });
  });

  it("shows a room as its site's plan with the room lit, though a pin for it sits there (frame 27)", () => {
    const above = [row("keep", "dungeon", null, { map_url: "k.webp", map_pins: [pin("hall")] })];
    expect(resolveMap(row("hall", "room", "keep"), above)).toEqual({ kind: "plan", hostId: "keep", litRoomId: "hall" });
  });

  it("keeps a room of a site that has no plan of its own on the stand-in, not on a plan it lacks", () => {
    expect(resolveMap(row("hall", "room", "keep"), [row("keep", "dungeon", null)])).toEqual({ kind: "standin" });
  });

  it("still borrows for a place in a site that is not a room of it, and offers a pin", () => {
    // Bug caught: every child of a site counted as a room, so a town pinned on a dungeon's plan lost its offer.
    const above = [row("keep", "dungeon", null, { map_url: "k.webp" })];
    expect(resolveMap(row("camp", "other", "keep"), above)).toMatchObject({ kind: "borrowed", hostId: "keep", lit: null });
  });

  it("does not light a room of a town's map: only a site has regions", () => {
    const above = [row("town", "town", null, { map_url: "t.webp" })];
    expect(resolveMap(row("hall", "room", "town"), above)).toMatchObject({ kind: "borrowed" });
  });

  it("marks a place by the pin of what lies between, and still lets it be pinned", () => {
    const above = [row("north", "region", "world"), row("world", "world", null, { map_url: "w.webp", map_pins: [pin("north")] })];
    expect(resolveMap(row("inn", "town", "north"), above)).toMatchObject({ lit: { kind: "pin", exact: false, pin: { child_location_id: "north" } }, canPin: true });
  });

  it("has nothing left to pin once the place's own pin is on the map", () => {
    const above = [row("town", "town", null, { map_url: "t.webp", map_pins: [pin("inn")] })];
    expect(resolveMap(row("inn", "inn", "town"), above)).toMatchObject({ lit: { kind: "pin", exact: true }, canPin: false });
  });

  it("is a window's own map only while the map it looks at keeps its recipe", () => {
    const quay = row("quay", "district", "town", { map_recipe: windowRecipe });
    const town = row("town", "town", null, { map_url: "t.webp", map_recipe: townRecipe });
    expect(hasOwnMap(quay, [town])).toBe(true);
    expect(resolveMap(quay, [{ ...town, map_recipe: null }])).toMatchObject({ kind: "borrowed", hostId: "town" });
  });

  it("reads a window host's pins as the window shows them", () => {
    // Bug caught: the window's empty `map_pins` read, so a pinned place shows as not on the map.
    const above = [row("quay", "district", "town", { map_recipe: windowRecipe }), row("town", "town", null, { map_url: "t.webp", map_recipe: townRecipe, map_pins: [pin("inn", 0.55)] })];
    const found = resolveMap(row("inn", "inn", "quay"), above);
    expect(found).toMatchObject({ hostId: "quay", lit: { kind: "pin", exact: true } });
    // 0.55 of 1000 m is 50 m east of centre: three quarters across a 200 m window.
    expect(found.kind === "borrowed" && found.lit?.kind === "pin" ? found.lit.pin.x : null).toBeCloseTo(0.75);
  });

  it("reads the own pins of a window with a picture of its own", () => {
    // Bug caught: the ancestor's pins read onto the DM's own picture.
    const above = [row("quay", "district", "town", { map_url: "own.webp", map_recipe: windowRecipe, map_pins: [pin("inn", 0.2)] }), row("town", "town", null, { map_url: "t.webp", map_recipe: townRecipe, map_pins: [pin("inn", 0.55)] })];
    const found = resolveMap(row("inn", "inn", "quay"), above);
    expect(found.kind === "borrowed" && found.lit?.kind === "pin" ? found.lit.pin.x : null).toBe(0.2);
  });
});
