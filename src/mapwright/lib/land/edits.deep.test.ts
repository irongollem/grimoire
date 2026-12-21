/*
 * The DM's edits on a rolled land (#1456, M2b): removed, renamed, moved, appended and demoted, each leaving the
 * generator's own choice of places as it was.
 */
import { describe, expect, it, vi } from "vitest";
import { applyEdits, inventedMarks, passId } from "@/mapwright/lib/land/edits";
import { findNode, heightAt, landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { isLand, latticeOf, nodeOf, nodeX, nodeY, onSheet } from "@/mapwright/lib/land/nodes";
import type { LandEdit } from "@/mapwright/public/land";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 120_000 });

const base = landOf(rolledLand({ seed: 7 }));
const { grid } = base;
const land = (edits: LandEdit[], over = {}) => landOf(rolledLand({ seed: 7, edits, ...over }));
const village = base.settlements.find((s) => s.tier === 0 && s.site !== "pass" && s.pin === undefined)!;
const city = base.settlements.find((s) => s.tier === 2)!;
const ids = (m: typeof base) => m.settlements.map((s) => s.id).sort();

/** A land node well inside the land with no settlement of the base land within 20 nodes. */
const [freeX, freeY] = findNode(
  grid,
  (i) =>
    isLand(grid, i) &&
    onSheet(grid, i, 12) &&
    grid.ridge[i] < 0.1 &&
    grid.edge[i] > 6 &&
    base.settlements.every((s) => (s.x - nodeX(grid, i)) ** 2 + (s.y - nodeY(grid, i)) ** 2 > (20 * grid.step) ** 2),
);
const [freeIx, freeIy] = latticeOf(grid, nodeOf(grid, freeX, freeY));

describe("edits", () => {
  it("none: the very arrays come back (bug: an empty list copies, and a digest-pinned land moves)", () => {
    const parts = { settlements: base.settlements, passes: base.passes, ruins: base.ruins };
    expect(applyEdits(grid, 7, parts, [])).toBe(parts);
  });

  it("gone: removes the place and nothing grows back beside it (bug: the generator is told, and picks another site)", () => {
    const m = land([{ of: village.id, gone: true }]);
    expect(ids(m)).toEqual(ids(base).filter((id) => id !== village.id));
    const [ix, iy] = latticeOf(grid, nodeOf(grid, village.x, village.y));
    expect(m.settlements.some((s) => Math.abs(s.x - village.x) <= grid.step && Math.abs(s.y - village.y) <= grid.step)).toBe(false);
    expect(ix).toBeDefined();
    expect(iy).toBeDefined();
  });

  it("gone: takes the same kind one node off the id too (bug: a slider moved the site by a node and the place regrew)", () => {
    const [, ix, iy] = (/^s-(-?\d+)-(-?\d+)$/.exec(village.id) as RegExpExecArray).map(Number);
    const m = land([{ of: `s-${ix - 1}-${iy}`, gone: true }]);
    expect(m.settlements.some((s) => s.id === village.id)).toBe(false);
  });

  it("name: renames and keeps the id, the age and the site (bug: a rename re-founds the place)", () => {
    const m = land([{ of: city.id, name: "Hollowmere", tier: city.tier }]);
    const same = m.settlements.find((s) => s.id === city.id)!;
    expect(same).toMatchObject({ name: "Hollowmere", born: city.born, site: city.site, x: city.x, y: city.y, tier: 2 });
    expect(ids(m)).toEqual(ids(base));
  });

  it("move: relocates the place and its roads follow (bug: roads were laid before the edit and still end at the old spot)", () => {
    const m = land([{ of: city.id, name: city.name, tier: 2, at: [freeX, freeY] }]);
    const moved = m.settlements.find((s) => s.id === city.id)!;
    expect([moved.x, moved.y]).toEqual([freeX, freeY]);
    // A road is laid in runs, so a road's `from` is not always its end: some road ends at the new spot, none at the old.
    const ends = m.roads.flatMap((r) => [r.points[0], r.points[r.points.length - 1]]);
    expect(ends.some(([x, y]) => Math.abs(x - freeX) < 1e-6 && Math.abs(y - freeY) < 1e-6)).toBe(true);
    expect(ends.some(([x, y]) => Math.abs(x - city.x) < 1e-6 && Math.abs(y - city.y) < 1e-6)).toBe(false);
  });

  it("absent: a place the roll did not make is appended from its snapshot (bug: a reroll loses what the DM kept)", () => {
    const id = `s-${freeIx}-${freeIy}`;
    const m = land([{ of: id, name: "Kept", tier: 1 }]);
    const made = m.settlements.find((s) => s.id === id)!;
    expect(made).toMatchObject({ name: "Kept", tier: 1 });
    expect(heightAt(m.grid, made.x, made.y)).toBeGreaterThan(0);
    expect(m.settlements).toHaveLength(base.settlements.length + 1);
  });

  it("reroll: a seed's edits survive another seed as snapshots (bug: edits are matched by a seed-bound index)", () => {
    const kept = land([{ of: city.id, name: "Kept City", tier: 2, at: [freeX, freeY] }], { seed: 11 });
    const found = kept.settlements.find((s) => s.name === "Kept City")!;
    expect(found).toBeDefined();
    expect([found.x, found.y]).toEqual([freeX, freeY]);
  });

  it("a move onto the water is nudged ashore; far from any land the place stays where it stood (bug: a place stands in the sea, or vanishes)", () => {
    let sea = -1;
    for (let i = 0; i < grid.cols * grid.rows && sea < 0; i++) {
      if (grid.height[i] > 0 || (i % grid.cols) > grid.cols - 6) continue;
      if (isLand(grid, i + 2) && isLand(grid, i + 3)) sea = i;
    }
    expect(sea).toBeGreaterThanOrEqual(0);
    const at: [number, number] = [nodeX(grid, sea), nodeY(grid, sea)];
    const nudged = land([{ of: village.id, name: village.name, tier: 0, at }]).settlements.find((s) => s.id === village.id)!;
    expect(heightAt(grid, nudged.x, nudged.y)).toBeGreaterThan(0);
    expect(Math.abs(nudged.x - at[0])).toBeLessThanOrEqual(5 * grid.step);
    const lost = land([{ of: village.id, name: village.name, tier: 0, at: [nodeX(grid, 0), nodeY(grid, 0)] }]);
    const stayed = lost.settlements.find((s) => s.id === village.id);
    expect(stayed).toBeDefined();
    expect([stayed!.x, stayed!.y]).toEqual([village.x, village.y]);
  });

  it("a held capital is a city while another stands, and the capital when none does (bug: two capitals, or none)", () => {
    const id = `s-${freeIx}-${freeIy}`;
    const demoted = land([{ of: id, name: "Throne", tier: 3 }]);
    expect(demoted.settlements.find((s) => s.id === id)!.tier).toBe(2);
    expect(demoted.settlements.filter((s) => s.tier === 3)).toHaveLength(1);
    const capital = base.settlements.find((s) => s.tier === 3 && s.pin === undefined)!;
    const swapped = land([{ of: capital.id, gone: true }, { of: id, name: "Throne", tier: 3 }]);
    expect(swapped.settlements.find((s) => s.id === id)!.tier).toBe(3);
    expect(swapped.realms.length).toBeGreaterThan(0);
  });

  it("a land with its capital and cities gone has no realm and does not fall over (bug: realmsOf reads a missing seat)", () => {
    const edits = base.settlements.filter((s) => s.tier >= 2 && s.pin === undefined).map((s): LandEdit => ({ of: s.id, gone: true }));
    const m = land(edits);
    expect(m.realms).toEqual([]);
    expect(m.borders).toEqual([]);
  });

  it("Settled afterwards keeps a moved place where it was put (bug: the edit is applied before the count, and a crowded land drops it)", () => {
    const edits: LandEdit[] = [{ of: city.id, name: "Moved", tier: 2, at: [freeX, freeY] }];
    for (const settled of [0.2, 0.9]) {
      const m = land(edits, { settled });
      const moved = m.settlements.filter((s) => s.name === "Moved");
      expect(moved, `settled ${settled}`).toHaveLength(1);
      expect([moved[0].x, moved[0].y]).toEqual([freeX, freeY]);
    }
  });

  it("passes: gone removes, a rename carries its id, and only an edited pass has `of` (bug: every pass grows a field and the digests move)", () => {
    const pass = base.passes.find((p) => p.pin === undefined)!;
    const id = passId(grid, pass);
    expect(base.passes.every((p) => p.of === undefined)).toBe(true);
    const gone = land([{ of: id, gone: true }]);
    expect(gone.passes).toHaveLength(base.passes.length - 1);
    const named = land([{ of: id, name: "Hollow Gap" }]);
    expect(named.passes.find((p) => p.of === id)).toMatchObject({ name: "Hollow Gap", x: pass.x, y: pass.y });
    expect(named.passes.filter((p) => p.of !== undefined)).toHaveLength(1);
  });

  it("a ruin the roll did not make is appended and listed under its id (bug: a kept ruin is dropped)", () => {
    const id = `r-${freeIx}-${freeIy}`;
    const m = land([{ of: id, name: "Old Watch" }]);
    expect(m.ruins).toHaveLength(base.ruins.length + 1);
    expect(inventedMarks(m).find((x) => x.id === id)).toMatchObject({ kind: "ruin", name: "Old Watch" });
  });

  it("inventedMarks lists every generated place, pass and ruin by the id an edit names it by, and no pin (bug: the Places tool edits a pin or the wrong id)", () => {
    const marks = inventedMarks(base);
    expect(marks.filter((x) => x.kind === "settlement")).toHaveLength(base.settlements.filter((s) => s.pin === undefined).length);
    expect(marks.find((x) => x.kind === "pass")!.id).toMatch(/^p-/);
    const moved = land([{ of: city.id, name: "Moved", tier: 2, at: [freeX, freeY] }]);
    expect(inventedMarks(moved).find((x) => x.id === city.id)).toMatchObject({ at: [freeX, freeY], name: "Moved" });
  });
});
