import { describe, expect, it } from "vitest";
import type { MapPin, MapScale } from "@/types/location.types";
import { sharedMapOf, straightLineOnMap } from "./sharedMap";

// A region holding two towns; an inn stands inside the first town.
const PARENTS: Record<string, string | null> = { region: null, brightwater: "region", saltmarsh: "region", inn: "brightwater", elsewhere: null };
const parentOf = (id: string): string | null => PARENTS[id] ?? null;

const pin = (id: string, x: number, y: number): MapPin => ({ child_location_id: id, child_name: `Name of ${id}`, child_type: "city", child_image_url: null, x, y, visible_to_players: true });
// The reference crosses the whole width for 100 miles; the picture is 1000 by 500 pixels.
const scale: MapScale = { unit: "mi", distance: 100, a: { x: 0, y: 0.5 }, b: { x: 1, y: 0.5 } };
const size = { width: 1000, height: 500 };
const shared = { mapId: "region", fromBranch: ["inn", "brightwater"], toBranch: ["saltmarsh"] };

describe("sharedMapOf", () => {
  it("is the nearest place both lie inside, with each end's own branch below it", () => {
    expect(sharedMapOf("inn", "saltmarsh", parentOf)).toEqual({ mapId: "region", fromBranch: ["inn", "brightwater"], toBranch: ["saltmarsh"] });
  });

  // Bug caught: a room measured against the town it stands in, as if the party had a journey to make to where it is.
  it("is nothing when one place lies inside the other", () => {
    expect(sharedMapOf("inn", "brightwater", parentOf)).toBeNull();
    expect(sharedMapOf("brightwater", "inn", parentOf)).toBeNull();
  });

  it("is nothing for places that share no place", () => {
    expect(sharedMapOf("inn", "elsewhere", parentOf)).toBeNull();
  });
});

describe("straightLineOnMap", () => {
  // Bug caught: a room measured from nowhere because it has no pin of its own on the region's map.
  it("a room stands under its town's pin", () => {
    const line = straightLineOnMap({ shared, pins: [pin("brightwater", 0.2, 0.5), pin("saltmarsh", 0.6, 0.5)], scale, size });
    expect(line?.distance).toBeCloseTo(40, 6);
    expect(line?.unit).toBe("mi");
  });

  // Bug caught: the width's fraction and the height's fraction read as equal lengths on a map that is not square.
  it("measures over natural pixels, not fractions", () => {
    const line = straightLineOnMap({ shared, pins: [pin("brightwater", 0.2, 0.1), pin("saltmarsh", 0.2, 0.5)], scale, size });
    expect(line?.distance).toBeCloseTo(20, 6);
  });

  // Bug caught: a distance invented for a map nobody gave a scale, or before its picture's size is known.
  it("a map with no scale or no size measures nothing", () => {
    const pins = [pin("brightwater", 0.2, 0.5), pin("saltmarsh", 0.6, 0.5)];
    expect(straightLineOnMap({ shared, pins, scale: null, size })).toBeNull();
    expect(straightLineOnMap({ shared, pins, scale, size: null })).toBeNull();
  });

  // Bug caught: a missing pin read as the map's corner, and two ends under one pin as a journey of nothing.
  it("measures nothing when an end has no pin, or both ends stand under one", () => {
    expect(straightLineOnMap({ shared, pins: [pin("brightwater", 0.2, 0.5)], scale, size })).toBeNull();
    expect(straightLineOnMap({ shared: { mapId: "region", fromBranch: ["inn", "brightwater"], toBranch: ["brightwater"] }, pins: [pin("brightwater", 0.2, 0.5)], scale, size })).toBeNull();
  });
});
