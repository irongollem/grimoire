import { describe, expect, it } from "vitest";
import { landAt, realmEra } from "@/mapwright/lib/land/eras";
import { generateLand } from "@/mapwright/lib/land/generate";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { nodeOf } from "@/mapwright/lib/land/nodes";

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

describe("who holds the ground in a year", () => {
  const model = landOf(rolledLand({ seed: 23, contested: 1 }));
  const history = model.history as NonNullable<typeof model.history>;

  const told = (year: number) => {
    const { borders, realms, settlements } = landAt(model, year);
    const era = realmEra(model, year);
    return { borders: borders.map((b) => b.id), realms, settlements: settlements.map((s) => s.realm), realm: era.realm.slice(), edge: era.edge.slice() };
  };

  it("answers by the year alone, whatever was asked before and however many states came between", () => {
    // Bug: the cache of states answering with another year's, or one year writing over another's arrays.
    expect(history.moments.length).toBeGreaterThan(8);
    const years = history.moments.slice(1);
    const fresh = new Map(years.map((year) => [year, told(year)]));
    for (const year of [...years].reverse().concat(years[1], years[5], years[1])) expect(told(year)).toEqual(fresh.get(year));
    // A second copy of the land has its own cache: the same answers from a cold start.
    const cold = generateLand(rolledLand({ seed: 23, contested: 1 }));
    expect(realmEra(cold, years[3]).realm).toEqual(fresh.get(years[3])?.realm);
  });

  it("reports the realm holding a settlement that year, and none where nobody does yet", () => {
    // Bug: `landAt` still reading today's realm for a march that has changed hands.
    // A take of a march that has a settlement standing in it before the year of the take, in any of three lands.
    const found = [7, 11, 23]
      .map((seed) => landOf(rolledLand({ seed, contested: 1 })))
      .flatMap((land) => {
        const past = land.history as NonNullable<typeof land.history>;
        return past.events.flatMap((e) => {
          if (e.kind !== "take") return [];
          const s = land.settlements.find((x) => past.cell[nodeOf(land.grid, x.x, x.y)] === e.cell && x.born < e.at - 1 / 128);
          return s ? [{ land, take: e, of: s.id }] : [];
        });
      })[0];
    if (!found) throw new Error("No take over a standing settlement.");
    const { land, take } = found;
    const realmOf = (year: number) => landAt(land, year).settlements.find((s) => s.id === found.of)?.realm;
    expect(realmOf(take.at - 1 / 128)).toBe(take.from);
    expect(realmOf(take.at)).toBe(take.to);
    expect(realmOf(1)).toBe(take.to);
    const founded = (of: string) => model.settlements.find((s) => s.id === of)?.born ?? 1;
    const unclaimed = history.cells.find((c) => c.held[0].from - 1 / 128 > Math.max(founded(c.of), 0.43));
    if (!unclaimed) throw new Error("Every march is claimed early.");
    const year = unclaimed.held[0].from - 1 / 128;
    expect(landAt(model, year).settlements.find((s) => s.id === unclaimed.of)?.realm).toBe(-1);
  });

  it("drops a border at the year it ends", () => {
    // Bug: a filter that reads only `born`, so every frontier of the past stays drawn.
    const ended = model.borders.find((b) => b.until !== undefined);
    if (!ended) throw new Error("No border ends.");
    const until = ended.until as number;
    expect(landAt(model, until - 1 / 128).borders).toContain(ended);
    expect(landAt(model, until).borders).not.toContain(ended);
    expect(landAt(model, 1).borders.every((b) => b.until === undefined)).toBe(true);
  });
});
