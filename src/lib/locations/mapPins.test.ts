import { describe, expect, it, vi } from "vitest";
import { getPinnableDescendants, type PinnableFields } from "@/composables/locations/useLocations";
import { canPinOn, refreshPinMetadata } from "./mapPins";
import type { LocationType, MapPin } from "@/types/location.types";

// Only the walk itself is wanted from the composable.
vi.mock("@/lib/supabase", () => ({ supabase: {}, getCurrentUser: () => null }));

function pin(over: Partial<MapPin> = {}): MapPin {
  return {
    child_location_id: "a",
    child_name: "Old name",
    child_type: "village",
    child_image_url: null,
    x: 0.25,
    y: 0.5,
    visible_to_players: false,
    ...over,
  };
}

describe("refreshPinMetadata", () => {
  it("copies name, type and image from the live place and keeps position and visibility", () => {
    const [out] = refreshPinMetadata(
      [pin()],
      [{ id: "a", name: "Newname", location_type: "city", image_url: "https://x/y.webp" }],
    );
    expect(out).toEqual({
      child_location_id: "a",
      child_name: "Newname",
      child_type: "city",
      child_image_url: "https://x/y.webp",
      x: 0.25,
      y: 0.5,
      visible_to_players: false,
    });
  });

  it("keeps a pin whose place is not in the list rather than dropping the placement", () => {
    const original = pin({ child_location_id: "gone" });
    expect(refreshPinMetadata([original], [{ id: "a", name: "A", location_type: "city", image_url: null }])).toEqual([original]);
  });

  it("returns a copy, never the input array, when there is nothing to refresh", () => {
    const pins = [pin()];
    const out = refreshPinMetadata(pins, []);
    expect(out).toEqual(pins);
    expect(out).not.toBe(pins);
  });

  it("does not mutate the input pins", () => {
    const original = pin();
    refreshPinMetadata([original], [{ id: "a", name: "New", location_type: "city", image_url: null }]);
    expect(original.child_name).toBe("Old name");
  });
});

/** A chain under "host": each type lies inside the one before it, and the last is the place asked about. */
function chainOfTypes(types: LocationType[]) {
  return types.map(
    (location_type, i): PinnableFields => ({ id: `p${i}`, name: `p${i}`, location_type, parent_id: i === 0 ? "host" : `p${i - 1}`, image_url: null }),
  );
}

describe("canPinOn", () => {
  // Bug caught: the Atlas offering "click to put it here" for a pin the Pins tool never offers, or refusing one it
  // does. The expected answer is the list itself.
  it.each<[string, LocationType[], boolean]>([
    ["a building straight inside", ["building"], true],
    ["a room straight inside", ["room"], false],
    ["a town through a region", ["region", "town"], true],
    ["a building through a town", ["town", "building"], false],
    ["a town three vague places down", ["continent", "country", "region", "town"], true],
    ["a town four vague places down", ["plane", "continent", "country", "region", "town"], false],
  ])("agrees with the pinnable list for %s", (_, types, allowed) => {
    const places = chainOfTypes(types);
    const place = places[places.length - 1];
    expect(getPinnableDescendants("host", places).some((found) => found.id === place.id)).toBe(allowed);
    expect(canPinOn(place, { id: "host" }, places.slice(0, -1).reverse())).toBe(allowed);
  });

  // Bug caught: the offer saying "Click where it stands" for a region the Pins tool would not list (it lists the
  // region's own places instead), so the DM pinned a region the picker never shows.
  it.each<[string, LocationType[], boolean]>([
    ["a region with places inside", ["region"], false],
    ["a region with places inside, through a country", ["country", "region"], false],
    ["a region with places inside, too deep to go on", ["plane", "continent", "country", "region"], true],
    ["a town with places inside", ["town"], true],
  ])("agrees with the pinnable list for %s", (_, types, allowed) => {
    const places = [...chainOfTypes(types)];
    const place = places[places.length - 1];
    places.push({ id: "inside", name: "inside", location_type: "building", parent_id: place.id, image_url: null });
    expect(getPinnableDescendants("host", places).some((found) => found.id === place.id)).toBe(allowed);
    expect(canPinOn(place, { id: "host" }, places.slice(0, types.length - 1).reverse(), true)).toBe(allowed);
  });

  it("never pins a place on itself", () => {
    expect(canPinOn({ id: "a", location_type: "town" }, { id: "a" }, [])).toBe(false);
  });
});
