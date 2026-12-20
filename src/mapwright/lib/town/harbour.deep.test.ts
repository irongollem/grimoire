import { describe, expect, it, vi } from "vitest";
import { generateTown } from "@/mapwright/lib/town/generate";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import type { Landmark, TownLand, TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 120_000 });

function grown(seed: number, land?: TownLand): TownModel {
  return generateTown({ seed, land, strokes: [], pins: [], locks: [], population: 20_000, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5 });
}

const docksOf = (town: TownModel): Landmark => town.landmarks.find((l) => l.kind === "docks")!;
const formsOf = (town: TownModel) => docksOf(town).stages.map((s) => s.form);

/** Whether every turn of the ring goes the same way. */
function isConvex(ring: readonly Point[]): boolean {
  const turns = ring.map(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    const [cx, cy] = ring[(i + 2) % ring.length];
    return Math.sign((bx - ax) * (cy - by) - (by - ay) * (cx - bx));
  });
  return new Set(turns).size === 1;
}

/** A village on a small lake, on the market's side of the river, with houses by the water from the founding. */
const lakeside = grown(11, { sea: { bearing: 1.2, distance: 250, lake: "small" } });

/** Hills with the sea to the south-south-east, beyond the river this town is built on. */
const coast = grown(7, { form: "hills", sea: { bearing: 1.2, distance: 500 } });

describe("a town's harbour", () => {
  it("is on its own sea, even across the river from the market", () => {
    // Bug: the river's quay claimed because the shore is on the far bank, so a sea town has no harbour.
    expect(formsOf(coast)).toEqual(["quay", "harbour"]);
    expect(docksOf(coast).at[1]).toBeGreaterThan(200);
  });

  it("gives a village a landing, a town its quay and only a city the mole", () => {
    // Bug: a mole and five warehouses at a town of 2,800.
    const [landing] = docksOf(lakeside).stages;
    const [quay, harbour] = docksOf(coast).stages;
    expect(landing.form).toBe("landing");
    expect(landing.born).toBeLessThan(bornForPopulation(600));
    expect(quay.born).toBeGreaterThanOrEqual(bornForPopulation(1000));
    expect(harbour.born).toBeGreaterThanOrEqual(bornForPopulation(5000));
  });

  it("builds the mole of convex lengths", () => {
    // Bug: one hollow ring, whose shadow is drawn right across the basin.
    const moles = docksOf(coast).stages.find((s) => s.form === "harbour")!.parts.filter((p) => p.role === "mole");
    expect(moles.length).toBeGreaterThan(0);
    for (const mole of moles) expect(isConvex(mole.ring)).toBe(true);
  });

  it("is named for what stands there in each form", () => {
    // Bug: a landing lettered "The Harbour", or the river's name for the quays kept.
    const names = (town: TownModel) => town.labels.find((l) => l.ref === docksOf(town).id)!.texts.map((t) => t.text);
    expect(names(lakeside)).toEqual(["The Landing", "Fish Quay"]);
    expect(names(coast)).toEqual(["Fish Quay", "The Harbour"]);
  });

  it("stops at a quay on a small lake", () => {
    // Bug: a breakwater against a pond's waves.
    expect(formsOf(lakeside)).toEqual(["landing", "quay"]);
  });

  it("makes no landing across the river from the market", () => {
    // Bug: a lone slip on the far bank, though houses stand near it early.
    expect(formsOf(grown(1, { sea: { distance: 350 } }))).not.toContain("landing");
  });

  it("makes no landing where nobody has built beside it", () => {
    // Bug: boats drawn up on an empty shore, on the market's own bank.
    expect(formsOf(grown(2, { sea: { distance: 350 } }))).not.toContain("landing");
  });

  it("draws up no boats before the first house stands by the shore", () => {
    // Bug: a landing from the founding, a hamlet's age before anyone lives near it.
    const town = grown(17, { sea: { distance: 300 } });
    const [landing] = docksOf(town).stages;
    const [x, y] = docksOf(town).at;
    const near = town.buildings.filter((b) => {
      const [cx, cy] = ringCentroid(b.parts[0].ring);
      return (cx - x) * (cx - x) + (cy - y) * (cy - y) <= 150 * 150;
    });
    expect(landing.form).toBe("landing");
    expect(landing.born).toBeGreaterThan(0);
    expect(landing.born).toBeGreaterThanOrEqual(Math.min(...near.map((b) => b.born)));
  });

  it("draws no harbour in any form before a house stands within 150 m of it", () => {
    // Bug (#1456, M2h): a Fish Quay alone on a far shore, a lane's length from any house.
    for (const town of [lakeside, coast, grown(7, { sea: { distance: 600 } }), grown(3, { sea: { distance: 700 } })]) {
      const docks = docksOf(town);
      const [x, y] = docks.at;
      const beside = town.buildings.filter((b) => {
        const [cx, cy] = ringCentroid(b.parts[0].ring);
        return (cx - x) * (cx - x) + (cy - y) * (cy - y) <= 150 * 150;
      });
      for (const stage of docks.stages) {
        if (stage.form === "docks") continue;
        expect(stage.born, stage.form).toBeGreaterThanOrEqual(Math.min(...beside.map((b) => b.born)));
      }
    }
  });

  // Seed 4's shore is never built on; seed 6's only by a city past 20,000.
  it.each([4, 6])("gives the docks back to the river when the shore goes unsettled (seed %i)", (seed) => {
    // Bug: a great city left with no docks, or a quay with nobody to work it.
    expect(formsOf(grown(seed, { sea: { distance: 700 } }))).toEqual(["docks"]);
  });

  it("leaves a town with no shore its river docks", () => {
    // Bug: every river town changed into a port with landings.
    expect(formsOf(grown(7, { form: "hills" }))).not.toContain("landing");
  });
});
