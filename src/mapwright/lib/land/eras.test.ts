import { describe, expect, it } from "vitest";
import { landAt } from "@/mapwright/lib/land/eras";
import { generateLand } from "@/mapwright/lib/land/generate";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";

const model = landOf(rolledLand({ seed: 7 }));
const YEARS = Array.from({ length: 21 }, (_, i) => i / 20);

describe("the land at a year", () => {
  it("only ever grows: nothing founded is taken back, no road falls to a lower class", () => {
    // Bug: a slider that unfounds a town, or a road that turns back into a track as the years pass.
    let before = landAt(model, 0);
    for (const year of YEARS.slice(1)) {
      const now = landAt(model, year);
      const ids = (xs: { id: string | number }[]) => new Set(xs.map((x) => x.id));
      for (const id of ids(before.settlements)) expect(ids(now.settlements).has(id)).toBe(true);
      for (const id of ids(before.borders)) expect(ids(now.borders).has(id)).toBe(true);
      for (const id of ids(before.realms)) expect(ids(now.realms).has(id)).toBe(true);
      const classes = new Map(now.roads.map((r) => [r.road.id, r.classes]));
      for (const old of before.roads) {
        const kept = classes.get(old.road.id);
        expect(kept).toBeDefined();
        old.classes.forEach((cls, v) => expect(kept?.[v] ?? -1).toBeGreaterThanOrEqual(cls));
      }
      expect(now.settlements.length).toBeGreaterThanOrEqual(before.settlements.length);
      before = now;
    }
    const full = landAt(model, 1);
    expect(full.settlements).toHaveLength(model.settlements.length);
    expect(full.roads).toHaveLength(model.roads.length);
    expect(full.borders).toHaveLength(model.borders.length);
    expect(full.realms).toHaveLength(model.realms.length);
    expect(landAt(model, 0).settlements.length).toBeLessThan(model.settlements.length / 2);
  });

  it("shows a road only once both its ends stand, and a realm only once its seat does", () => {
    // Bug: a road to a town not yet founded, a border between realms that do not exist.
    for (const year of YEARS) {
      const era = landAt(model, year);
      const standing = new Set(era.settlements.map((s) => s.id));
      for (const { road } of era.roads) {
        expect(standing.has(road.from) && standing.has(road.to), road.id).toBe(true);
      }
      for (const realm of era.realms) expect(standing.has(realm.seat)).toBe(true);
      const realms = new Set(era.realms.map((r) => r.id));
      for (const border of era.borders) expect(border.between.every((r) => realms.has(r))).toBe(true);
      for (const s of era.settlements) expect(s.realm === -1 || realms.has(s.realm)).toBe(true);
    }
  });

  it("turns tracks into roads as the years pass, along the one line", () => {
    // Bug: a year slider that never changes a road's class, or one that reroutes it.
    const early = landAt(model, 0.55);
    const late = landAt(model, 1);
    const raised = late.roads.filter((r) => r.classes.some((c) => c > 0));
    expect(raised.length).toBeGreaterThan(0);
    const lowerThen = early.roads.filter((r) => r.classes.some((c, v) => c < (late.roads.find((l) => l.road === r.road)?.classes[v] ?? 0)));
    expect(lowerThen.length).toBeGreaterThan(0);
    for (const r of early.roads) expect(r.road.points).toBe(model.roads.find((m) => m.id === r.road.id)?.points);
  });

  it("leaves the land itself alone: the same model at every growth, and landAt changes nothing", () => {
    // Bug: a generator that reads the year slider, so the coast and the roads move as it is dragged.
    const young = generateLand(rolledLand({ seed: 7, growth: 0.1 }));
    expect(young.grid.height).toEqual(model.grid.height);
    expect(young.rivers).toEqual(model.rivers);
    expect(young.settlements).toEqual(model.settlements);
    expect(young.roads).toEqual(model.roads);
    expect(young.borders).toEqual(model.borders);
    const copy = JSON.stringify([model.settlements, model.roads, model.borders, model.realms, model.coast, model.rivers]);
    for (const year of YEARS) landAt(model, year);
    expect(JSON.stringify([model.settlements, model.roads, model.borders, model.realms, model.coast, model.rivers])).toBe(copy);
  });
});

describe("when realms begin", () => {
  it("has no realm and no border before the year 0.42, and has them by 0.6", () => {
    // Bug: a realm born just after its seat (0.06), so a border is drawn over a land the canvas still shows unclaimed.
    for (const seed of [1, 3, 7]) {
      const land = landOf(rolledLand({ seed }));
      for (const r of land.realms) expect(r.born).toBeGreaterThanOrEqual(0.42);
      for (const year of [0, 0.1, 0.3, 0.41]) {
        const era = landAt(land, year);
        expect(era.realms).toHaveLength(0);
        expect(era.borders).toHaveLength(0);
        expect(era.settlements.every((s) => s.realm === -1)).toBe(true);
      }
      const later = landAt(land, 0.6);
      expect(later.realms.length).toBe(land.realms.length);
      expect(later.borders.length).toBeGreaterThan(0);
    }
  });
});
