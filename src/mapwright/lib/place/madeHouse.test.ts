/*
 * "Make this a place" from the tap to the next Reroll (#1456): what the tap answers must give a pin the generator
 * holds. Bug: a made house was only a mark on the picture, so a Reroll left it on open ground.
 */
import { describe, expect, it, vi } from "vitest";
import { hitTown } from "@/mapwright/lib/ink/townHit";
import { madePin, type MadePlace } from "@/mapwright/lib/place/madePlace";
import { generateTown } from "@/mapwright/lib/town/generate";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { recipe } from "@/mapwright/lib/town/strokeKit";

vi.setConfig({ testTimeout: 180_000 });

describe("a house made a place", () => {
  const source = generateTown(recipe(1456));
  const building = source.buildings.find((b) => b.use === "house" && b.born === 0)!;
  const tapped = () => hitTown(source, 1, ringCentroid(building.parts[0].ring), 0)!;
  const made = (): MadePlace => ({ id: "place-1", name: "The Eel", location_type: "tavern", era_start: null, parent_id: "town", target: tapped() });
  const footprint = (parts: { ring: unknown }[] | undefined) => JSON.stringify(parts?.map((part) => part.ring));

  it("still stands there after a Reroll, and the tap then knows its pin", () => {
    const pin = madePin(made(), "h1")!;
    const rolled = generateTown({ ...recipe(7), pins: [pin] });
    const stood = rolled.buildings.find((b) => b.pinned === "h1");
    expect(footprint(stood?.parts)).toBe(footprint(building.parts));
    expect(hitTown(rolled, 1, ringCentroid(building.parts[0].ring), 0)).toMatchObject({ pinned: "h1" });
  });
});
