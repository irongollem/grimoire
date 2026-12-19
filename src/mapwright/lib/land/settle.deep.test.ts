import { seaOf } from "@/mapwright/lib/land/ocean";
import { inLake } from "@/mapwright/lib/land/lakes";
import { describe, expect, it, vi } from "vitest";
import { heightAt, landOf, findNode, rolledLand } from "@/mapwright/lib/land/landKit";
import { latticeOf, nodeOf, onSheet, SHEET_INSET } from "@/mapwright/lib/land/nodes";
import { bornOf, TIERS } from "@/mapwright/lib/land/settle";
import type { LandPinKind } from "@/mapwright/public/land";
import type { Pin } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const model = landOf(rolledLand({ seed: 7 }));
const generated = model.settlements.filter((s) => s.pin === undefined && s.site !== "pass");

function pin(id: string, kind: LandPinKind, x: number, y: number, locationId?: string): Pin<LandPinKind> {
  return { id, kind, x, y, ...(locationId ? { locationId } : {}) };
}

/** Land on every land the pin tests roll, never under a lake of one (a pin on water is nudged ashore). */
const lands = [{ seed: 7 }, { seed: 11, landmass: 0.8, broken: 0.2 }].map((over) => landOf(rolledLand(over)));
function dry(i: number): boolean {
  const { grid } = model;
  const x = (grid.ix0 + (i % grid.cols)) * grid.step;
  const y = (grid.iy0 + Math.floor(i / grid.cols)) * grid.step;
  return grid.height[i] > 0 && lands.every((land) => heightAt(land.grid, x, y) > 0 && !inLake(land.lakes, x, y));
}

/** A land node well inside the default land, away from the coast and the mountains. */
const [inlandX, inlandY] = findNode(
  model.grid,
  (i) => dry(i) && model.grid.ridge[i] < 0.1 && model.grid.edge[i] > 6 && onSheet(model.grid, i, 12),
);

describe("the settlements of a land", () => {
  it("stand on land, off the sheet's edge, each with a name no other has", () => {
    // Bug: a place founded in the sea, on the rim where a town has no room, or two places with one name.
    expect(generated.length).toBeGreaterThan(40);
    for (const s of generated) {
      const node = nodeOf(model.grid, s.x, s.y);
      expect(model.grid.height[node]).toBeGreaterThan(0);
      expect(onSheet(model.grid, node, SHEET_INSET)).toBe(true);
      expect(model.grid.ridge[node]).toBeLessThanOrEqual(0.24);
    }
    expect(new Set(model.settlements.map((s) => s.name)).size).toBe(model.settlements.length);
    expect(new Set(model.settlements.map((s) => s.id)).size).toBe(model.settlements.length);
  });

  it("keep their distance: two of a tier at least the tier's spacing apart, a lower tier three quarters of it from a higher", () => {
    // Bug: a tier that ignores the places already founded, so a city sits on a town and the map is one smear.
    for (const a of generated) {
      for (const b of generated) {
        if (a === b || b.tier < a.tier) continue;
        const room = TIERS[3 - a.tier].apart * (a.tier === b.tier ? 1 : 0.75);
        // `a` is the one founded later (its tier is the lower or equal): it kept clear of `b`.
        if (a.tier === b.tier && a.id > b.id) continue;
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(room - 1);
      }
    }
  });

  it("have one capital, a few cities, more towns and many more villages, dated capital first", () => {
    // Bug: the tiers swapped, or every place founded at once so the year slider has nothing to show.
    const tiers = [0, 1, 2, 3].map((t) => generated.filter((s) => s.tier === t));
    expect(tiers[3]).toHaveLength(1);
    expect(tiers[2].length).toBeGreaterThanOrEqual(2);
    expect(tiers[1].length).toBeGreaterThan(tiers[2].length);
    expect(tiers[0].length).toBeGreaterThan(tiers[1].length);
    expect(tiers[3][0].born).toBeLessThan(Math.min(...tiers[2].map((s) => s.born)));
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(tiers[2].map((s) => s.born))).toBeLessThan(mean(tiers[1].map((s) => s.born)));
    expect(mean(tiers[1].map((s) => s.born))).toBeLessThan(mean(tiers[0].map((s) => s.born)));
    for (const s of generated) {
      expect(s.born).toBeGreaterThanOrEqual(0);
      expect(s.born).toBeLessThanOrEqual(1);
    }
    expect(bornOf(0, 1)).toBeLessThan(1);
  });

  it("choose water and river sites, not a plain at random", () => {
    // Bug: the site score is not applied (or its sign is wrong), so towns land where the hash puts them.
    const towns = generated.filter((s) => s.tier >= 1);
    const sited = towns.filter((s) => s.site !== "plain");
    expect(sited.length / towns.length).toBeGreaterThan(0.6);
    expect(towns.some((s) => s.site === "mouth" || s.site === "harbour")).toBe(true);
  });

  it("grow with the land: more land, more places", () => {
    // Bug: a fixed count, so a small island is as crowded as a continent.
    const small = landOf(rolledLand({ seed: 7, landmass: 0.3 }));
    const big = landOf(rolledLand({ seed: 7, landmass: 0.7 }));
    expect(big.settlements.length).toBeGreaterThan(small.settlements.length * 1.5);
    expect(small.settlements.length).toBeGreaterThan(0);
  });
});

describe("pins on a land", () => {
  it("a capital pin makes a capital exactly there whatever the seed, the sliders and the brush do", () => {
    // Bug: a pin the generator re-sites by its own score, or one the sliders and the strokes can move.
    const brush = [{ id: "s", kind: "range" as const, paths: [[[inlandX - 30_000, inlandY], [inlandX + 30_000, inlandY]]] as [number, number][][], radius: 9000 }];
    for (const over of [{ seed: 7 }, { seed: 11, landmass: 0.8, broken: 0.2 }, { seed: 7, strokes: brush }]) {
      const land = landOf(rolledLand({ ...over, pins: [pin("cap", "capital", inlandX, inlandY)] }));
      const capitals = land.settlements.filter((s) => s.tier === 3);
      const there = land.settlements.find((s) => s.pin === "cap");
      expect(there).toMatchObject({ x: inlandX, y: inlandY, tier: 3, site: "pinned" });
      // The generator's own capital gives way to the pinned one, and every other site keeps its distance from it.
      expect(capitals).toHaveLength(1);
      for (const s of land.settlements) {
        if (s === there || s.tier !== 2) continue;
        expect(Math.hypot(s.x - inlandX, s.y - inlandY)).toBeGreaterThanOrEqual(TIERS[1].apart * 0.75 - 1);
      }
    }
  });

  it("a city pin and a place pin become a city and a town, the place keeping its child", () => {
    // Bug: a pin that comes out the wrong tier, or a place pin that forgets the child place it stands for.
    const land = landOf(
      rolledLand({ pins: [pin("c", "city", inlandX, inlandY), pin("p", "place", inlandX + 20_000, inlandY, "loc-1")] }),
    );
    expect(land.settlements.find((s) => s.pin === "c")).toMatchObject({ tier: 2, x: inlandX, y: inlandY });
    expect(land.settlements.find((s) => s.pin === "p")).toMatchObject({ tier: 1, locationId: "loc-1" });
  });

  it("a pin is kept clear of by every generated place, of every tier", () => {
    // Bug: the generated sites ignoring the pins' spacing, so a town is founded on top of the city a DM pinned.
    const city = generated.find((s) => s.tier === 2);
    const town = generated.find((s) => s.tier === 1);
    const village = generated.find((s) => s.tier === 0);
    if (!city || !town || !village) throw new Error("The test land lacks a place of a tier.");
    // Each pin stands exactly where the generator would have put a place of that tier: nothing else may take its spot.
    for (const [kind, tier, at] of [["city", 2, city], ["place", 1, town], ["place", 1, village]] as const) {
      const land = landOf(rolledLand({ seed: 7, pins: [pin("held", kind, at.x, at.y)] }));
      const held = land.settlements.find((s) => s.pin === "held");
      expect(held).toMatchObject({ x: at.x, y: at.y, tier });
      for (const s of land.settlements) {
        // A fort at a pass keeps only the pass's own room from the places about it.
        if (s === held || s.site === "pass") continue;
        const room = TIERS[3 - s.tier].apart * (s.tier === tier ? 1 : 0.75);
        expect(Math.hypot(s.x - at.x, s.y - at.y), `${s.id} beside the ${kind} pin`).toBeGreaterThanOrEqual(room - 1);
      }
    }
  });

  it("never names a place a pin carries the name of, and still names the ones it does not", () => {
    // Bug: a child place pinned on a land lettered with an invented name on the kept picture, which players must not read.
    const land = landOf(
      rolledLand({ pins: [pin("kid", "capital", inlandX, inlandY, "loc-9"), pin("bare", "city", inlandX + 60_000, inlandY)] }),
    );
    expect(land.settlements.find((s) => s.pin === "kid")).toMatchObject({ locationId: "loc-9", name: "" });
    expect(land.settlements.find((s) => s.pin === "bare")?.name).not.toBe("");
    // The generator's own places are all named, so the empty name is the pin's alone.
    expect(land.settlements.filter((s) => s.name === "").map((s) => s.pin)).toEqual(["kid"]);
  });

  it("makes no settlement of a ruin or a pass pin, child or not", () => {
    // Bug: a cave or a ruin that is a child place conjured into a village with a name and a road.
    const land = landOf(
      rolledLand({ pins: [pin("r", "ruin", inlandX, inlandY, "loc-r"), pin("ps", "pass", inlandX + 20_000, inlandY, "loc-p")] }),
    );
    expect(land.settlements.some((s) => s.pin === "r" || s.pin === "ps" || s.locationId !== undefined)).toBe(false);
    expect(land.ruins).toEqual([{ x: inlandX, y: inlandY, pin: "r" }]);
  });

  it("a ruin pin is a ruin and never a settlement, and no road is built to it", () => {
    // Bug: a ruin treated as a place: given a name, a road, a realm.
    const land = landOf(rolledLand({ pins: [pin("r", "ruin", inlandX, inlandY)] }));
    expect(land.ruins).toEqual([{ x: inlandX, y: inlandY, pin: "r" }]);
    expect(land.settlements.some((s) => s.pin === "r" || (s.x === inlandX && s.y === inlandY))).toBe(false);
    for (const road of land.roads) {
      for (const end of [road.points[0], road.points[road.points.length - 1]]) {
        expect(Math.hypot(end[0] - inlandX, end[1] - inlandY)).toBeGreaterThan(model.grid.step);
      }
    }
  });

  it("a pass pin adds a pass exactly there", () => {
    // Bug: a pass pin dropped, or snapped to the generator's own pass.
    const land = landOf(rolledLand({ pins: [pin("ps", "pass", inlandX + 4000, inlandY + 4000)] }));
    expect(land.passes).toContainEqual({ x: inlandX + 4000, y: inlandY + 4000, pin: "ps" });
    expect(land.passes.length).toBeGreaterThan(1);
  });

  it("a pin on the water is nudged to the nearest land, or kept where it is and called isolated, never dropped", () => {
    // Bug: a pin in the sea silently dropped, or a settlement founded in the water without saying so.
    const sea = findNode(model.grid, (i) => model.grid.height[i] < -300 && model.grid.shore[i] > 12);
    // The sea's shore, not a lake's: a pin nudged onto an island in a lake is rightly isolated.
    const ocean = seaOf(model.grid);
    const shore = findNode(model.grid, (i) => ocean[i] === 1 && model.grid.shore[i] === 1);
    const land = landOf(rolledLand({ pins: [pin("deep", "city", sea[0], sea[1]), pin("edge", "city", shore[0], shore[1])] }));
    const deep = land.settlements.find((s) => s.pin === "deep");
    const edge = land.settlements.find((s) => s.pin === "edge");
    expect(deep).toMatchObject({ x: sea[0], y: sea[1], isolated: true });
    expect(edge?.isolated).toBeUndefined();
    expect(heightAt(land.grid, edge?.x ?? 0, edge?.y ?? 0)).toBeGreaterThan(0);
    expect(Math.hypot((edge?.x ?? 0) - shore[0], (edge?.y ?? 0) - shore[1])).toBeLessThanOrEqual(5 * land.grid.step);
    expect(land.roads.some((r) => r.from === deep?.id || r.to === deep?.id)).toBe(false);
  });
});

describe("a settlement's place on the lattice", () => {
  it("is where its name and its hash come from", () => {
    // Bug: a name keyed on the order of founding, so one pin more renames every town after it.
    const first = landOf(rolledLand({ seed: 7 })).settlements.find((s) => s.tier === 0);
    const withPin = landOf(rolledLand({ seed: 7, pins: [pin("x", "ruin", inlandX, inlandY)] })).settlements.find((s) => s.id === first?.id);
    expect(withPin?.name).toBe(first?.name);
    expect(latticeOf(model.grid, nodeOf(model.grid, first?.x ?? 0, first?.y ?? 0))).toHaveLength(2);
  });

  it("keeps a fort or a market town at the passes: at least one on every land that has a pass, off the crest", () => {
    // Bug: passes found and never settled, so every road crosses the mountains by a gap with nobody in it.
    for (const seed of [1, 3, 7]) {
      const land = landOf(rolledLand({ seed }));
      expect(land.passes.length).toBeGreaterThan(0);
      const forts = land.settlements.filter((s) => s.site === "pass");
      expect(forts.length).toBeGreaterThanOrEqual(1);
      expect(forts.length).toBeLessThanOrEqual(4);
      for (const fort of forts) {
        const node = nodeOf(land.grid, fort.x, fort.y);
        expect(land.grid.height[node]).toBeGreaterThan(0);
        expect(land.grid.ridge[node]).toBeLessThanOrEqual(0.24);
        const reach = 3.5 * land.grid.step;
        expect(land.passes.some((p) => Math.hypot(p.x - fort.x, p.y - fort.y) <= reach * 1.5)).toBe(true);
      }
      // The first the land founds at a pass is a town; a village that only chanced to stand at another's foot may come before it in the list.
      expect(forts.some((fort) => fort.tier === 1)).toBe(true);
    }
  });
});
