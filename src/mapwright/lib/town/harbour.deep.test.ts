import { describe, expect, it, vi } from "vitest";
import { generateTown } from "@/mapwright/lib/town/generate";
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

/** Hills with the sea to the south-south-east, beyond the river this town is built on. */
const coast = grown(7, { form: "hills", sea: { bearing: 1.2, distance: 500 } });

describe("a town's harbour", () => {
  it("is on its own sea, even across the river from the market", () => {
    // Bug: the river's quay claimed because the shore is on the far bank, so a sea town has no harbour.
    expect(formsOf(coast)).toEqual(["landing", "quay", "harbour"]);
    expect(docksOf(coast).at[1]).toBeGreaterThan(200);
  });

  it("gives a village a landing, a town its quay and only a city the mole", () => {
    // Bug: a mole and five warehouses at a town of 2,800.
    const [landing, quay, harbour] = docksOf(coast).stages;
    expect(landing.born).toBeLessThan(bornForPopulation(600));
    expect(quay.born).toBeGreaterThanOrEqual(bornForPopulation(1000));
    expect(harbour.born).toBeGreaterThanOrEqual(bornForPopulation(5000));
  });

  it("builds the mole of convex lengths", () => {
    // Bug: one hollow ring, whose shadow is drawn right across the basin.
    const moles = docksOf(coast).stages[2].parts.filter((p) => p.role === "mole");
    expect(moles.length).toBeGreaterThan(0);
    for (const mole of moles) expect(isConvex(mole.ring)).toBe(true);
  });

  it("is named for what stands there in each form", () => {
    // Bug: a landing lettered "The Harbour", or the river's name for the quays kept.
    const label = coast.labels.find((l) => l.ref === docksOf(coast).id)!;
    expect(label.texts.map((t) => t.text)).toEqual(["The Landing", "Fish Quay", "The Harbour"]);
  });

  it("stops at a quay on a small lake", () => {
    // Bug: a breakwater against a pond's waves.
    expect(formsOf(grown(11, { sea: { bearing: 1.2, distance: 250, lake: "small" } }))).toEqual(["landing", "quay"]);
  });

  it("leaves a town with no shore its river docks", () => {
    // Bug: every river town changed into a port with landings.
    expect(formsOf(grown(7, { form: "hills" }))).not.toContain("landing");
  });
});
