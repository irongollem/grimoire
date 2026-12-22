import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { useAtlasPlayerTable } from "./useAtlasPlayerTable";
import type { AtlasTableOptions } from "./useAtlasTable";
import { buildAtlasIndex } from "@/lib/locations/tree";
import type { Location, MapPin } from "@/types/location.types";

vi.mock("@/composables/locations/useAtlasTable", () => ({ useAtlasTable: (options: unknown) => options }));
vi.mock("@/composables/locations/usePlayerVisibleSiteState", () => ({ usePlayerVisibleSiteState: vi.fn() }));

const pin: MapPin = { child_location_id: "inn", child_name: "Old name", child_type: "tavern", child_image_url: null, x: 0.1, y: 0.1, visible_to_players: true };
const town = { id: "town", location_type: "city", name: "Town", parent_id: null, map_pins: [pin] } as unknown as Location;
const crypt = { ...town, id: "crypt", location_type: "dungeon" } as Location;
const inn = { id: "inn", location_type: "tavern", name: "The Inn", parent_id: "town", image_url: null } as unknown as Location;

const options = useAtlasPlayerTable({ index: () => buildAtlasIndex([town, inn]) } as never) as unknown as AtlasTableOptions;
const pinsOn = (row: Location) => options.usePins(ref(row), {} as never, ref(row)).value;

describe("useAtlasPlayerTable", () => {
  // Bug: a zoom into a site draws the DM's drawing whole for the length of the motion.
  it("never zooms into or out of a site", () => {
    expect(options.canZoom?.(town, crypt)).toBe(false);
    expect(options.canZoom?.(crypt, town)).toBe(false);
    expect(options.canZoom?.(town, { location_type: "district" })).toBe(true);
  });

  // Bug: pins placed on the DM's drawing standing on the composed plan, anywhere.
  it("puts no pins on a site, and current names on the others", () => {
    expect(pinsOn(crypt)).toEqual([]);
    expect(pinsOn(town).map((p) => p.child_name)).toEqual(["The Inn"]);
  });
});
