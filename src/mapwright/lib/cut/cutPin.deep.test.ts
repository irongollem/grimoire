import { describe, expect, it } from "vitest";
import { generateTown } from "@/mapwright/lib/town/generate";
import { recipe } from "@/mapwright/lib/town/strokeKit";

describe("a cut pin", () => {
  it("moves nothing of the town (bug: confirming a cut rearranges the map it was cut from)", () => {
    const base = recipe(1456);
    const pinned = { ...base, pins: [...base.pins, { id: "c", kind: "cut" as const, x: 31.2345, y: -18.7654, locationId: "place-1" }] };
    expect(generateTown(pinned)).toEqual(generateTown(base));
  }, 120_000);
});
