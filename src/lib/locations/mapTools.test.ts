import { describe, expect, it } from "vitest";
import { mapToolsFor } from "./mapTools";

describe("mapToolsFor", () => {
  // README: an own map has Measure, Grid, Pins; a borrowed one Measure only; a plan and the stand-in none.
  it.each([
    ["an own map", { measure: true, grid: true, pins: true }, ["measure", "grid", "pins"]],
    ["a borrowed map", { measure: true, grid: false, pins: false }, ["measure"]],
    ["a site plan or the stand-in", { measure: false, grid: false, pins: false }, []],
  ])("lists exactly the tools of %s, in bar order", (_name, has, ids) => {
    expect(mapToolsFor(has).map((t) => t.id)).toEqual(ids);
  });

  // Bug: a tool whose flag is off still offered (Grid on a map with no picture to line up).
  it("leaves out a tool whose flag is off while the others stay", () => {
    expect(mapToolsFor({ measure: true, grid: false, pins: true }).map((t) => t.id)).toEqual(["measure", "pins"]);
  });
});
