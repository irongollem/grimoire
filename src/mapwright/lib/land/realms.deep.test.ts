import { describe, expect, it } from "vitest";
import { heightAt, landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { nodeOf } from "@/mapwright/lib/land/nodes";
import { drain } from "@/mapwright/lib/land/rivers";
import { realmsOf } from "@/mapwright/lib/land/realms";
import type { LandModel, LandSettlement } from "@/mapwright/public/land";

const models: LandModel[] = [landOf(rolledLand({ seed: 7 })), landOf(rolledLand({ seed: 8 })), landOf(rolledLand({ seed: 9, broken: 0.9 }))];

describe("the realms of a land", () => {
  it("partition the land: every land node is held, the sea by none, each realm holds its seat", () => {
    // Bug: a flood that leaves a corner of land unheld, spills realms onto the sea, or loses a seat to its neighbour.
    for (const model of models) {
      const { grid } = model;
      const water = drain(grid, model.seed);
      expect(model.realms.length).toBeGreaterThanOrEqual(2);
      expect(model.realms.length).toBeLessThanOrEqual(3);
      for (let i = 0; i < grid.cols * grid.rows; i++) {
        // A lake is water to the people: no realm holds a node under one.
        const dry = grid.height[i] > 0 && water.basins.of[i] < 0;
        if (dry) expect(grid.realm[i]).toBeGreaterThanOrEqual(0);
        else expect(grid.realm[i]).toBe(-1);
      }
      for (const realm of model.realms) {
        const seat = model.settlements.find((s) => s.id === realm.seat);
        expect(seat).toBeDefined();
        expect(grid.realm[nodeOf(grid, seat?.x ?? 0, seat?.y ?? 0)]).toBe(realm.id);
      }
    }
  });

  it("seat the capital first and a city, never a village, at the others", () => {
    // Bug: a realm seated in a hamlet, or the capital not the first seat.
    for (const model of models) {
      const tiers = model.realms.map((r) => model.settlements.find((s) => s.id === r.seat)?.tier);
      expect(tiers[0]).toBe(3);
      for (const tier of tiers.slice(1)) expect(tier).toBe(2);
      expect(new Set(model.realms.map((r) => r.name)).size).toBe(model.realms.length);
    }
  });

  it("gives every settlement the realm that holds its ground", () => {
    // Bug: a settlement's realm read before the realms were laid, so the roll of realms and the map disagree.
    for (const model of models) {
      for (const s of model.settlements) {
        expect(s.realm).toBe(model.grid.realm[nodeOf(model.grid, s.x, s.y)]);
      }
    }
  });

  it("draw borders on land, between two realms that exist, with those realms either side", () => {
    // Bug: a border along the coast, or labelled with the wrong pair so the zoning colours the wrong side.
    for (const model of models) {
      const { grid } = model;
      expect(model.borders.length).toBeGreaterThan(0);
      for (const border of model.borders) {
        const [a, b] = border.between;
        expect(a).toBeLessThan(b);
        expect(model.realms.some((r) => r.id === a)).toBe(true);
        expect(model.realms.some((r) => r.id === b)).toBe(true);
        const middle = border.points[Math.floor(border.points.length / 2)];
        const around = new Set<number>();
        for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
          around.add(grid.realm[nodeOf(grid, middle[0] + dx * grid.step, middle[1] + dy * grid.step)]);
        }
        expect(around.has(a) && around.has(b)).toBe(true);
        const onLand = border.points.filter(([x, y]) => heightAt(grid, x, y) > 0).length;
        // A border ends where it meets the coast, so its last point or two may sit a hair over the water.
        expect(onLand / border.points.length).toBeGreaterThanOrEqual(0.8);
        expect(border.born).toBeLessThanOrEqual(1);
        expect(border.born).toBeGreaterThanOrEqual(Math.max(model.realms[a].born, model.realms[b].born));
      }
    }
  });

  it("run as smooth lines at region zoom, not as a staircase of the lattice", () => {
    // Bug: a border kept as the stair-step of the 2 km nodes, which a 60 km view shows as a saw.
    let measured = 0;
    for (const model of models) {
      for (const border of model.borders) {
        const p = border.points;
        let worst = 1;
        let bend = 0;
        let turns = 0;
        for (let i = 1; i < p.length - 1; i++) {
          const ax = p[i][0] - p[i - 1][0];
          const ay = p[i][1] - p[i - 1][1];
          const bx = p[i + 1][0] - p[i][0];
          const by = p[i + 1][1] - p[i][1];
          const along = Math.sqrt(ax * ax + ay * ay) * Math.sqrt(bx * bx + by * by);
          if (along === 0) continue;
          const cos = (ax * bx + ay * by) / along;
          worst = Math.min(worst, cos);
          bend += 1 - cos;
          turns++;
        }
        if (turns < 20) continue;
        measured++;
        expect(worst, border.id).toBeGreaterThan(0.9);
        expect(bend / turns, border.id).toBeLessThan(0.007);
      }
    }
    expect(measured).toBeGreaterThan(2);
  });

  it("still part the realms they claim: every point has both realms in the nodes round it", () => {
    // Bug: smoothing that drifts a border off the line where the realms meet, so it parts nothing.
    let checked = 0;
    for (const model of models) {
      const { grid } = model;
      for (const border of model.borders) {
        const [a, b] = border.between;
        // The last segments at each end are where it meets the coast or another border.
        for (const [x, y] of border.points.slice(8, -8)) {
          const seen = new Set<number>();
          for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
            seen.add(grid.realm[nodeOf(grid, x + dx * grid.step, y + dy * grid.step)]);
          }
          expect(seen.has(a) && seen.has(b), `${border.id} at ${x},${y}`).toBe(true);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(500);
  });

  it("measure the edge from the shore and from a border", () => {
    // Bug: an edge that knows only the shore, so a realm's colour ignores where it ends.
    const model = models[0];
    const { grid } = model;
    let atBorder = 0;
    for (let i = 0; i < grid.cols * grid.rows; i++) {
      if (grid.height[i] <= 0) expect(grid.edge[i]).toBe(0);
    }
    for (const border of model.borders) {
      const [x, y] = border.points[Math.floor(border.points.length / 2)];
      if (grid.edge[nodeOf(grid, x, y)] <= 1.5) atBorder++;
    }
    expect(atBorder).toBeGreaterThan(0);
    // Deep in a realm, away from every shore and border, the edge is large.
    expect(Math.max(...grid.edge)).toBeGreaterThan(8);
  });

  it("letter each realm inside itself, on land", () => {
    // Bug: a name lettered in the sea or in the neighbour's land.
    for (const model of models) {
      for (const realm of model.realms) {
        expect(model.grid.realm[nodeOf(model.grid, realm.label[0], realm.label[1])]).toBe(realm.id);
      }
    }
  });

  it("do not exist for a single settlement: no realms, no borders", () => {
    // Bug: a land of one village given a kingdom, with a border to nowhere.
    const base = landOf(rolledLand({ seed: 7 }));
    const grid = { ...base.grid, realm: new Int8Array(base.grid.realm.length).fill(-1), edge: new Float32Array(base.grid.edge.length) };
    const lone: LandSettlement = { ...base.settlements[0], realm: -1 };
    expect(realmsOf(grid, 7, [lone], new Float32Array(grid.height.length))).toEqual({ realms: [], borders: [] });
    expect(grid.realm.every((r) => r === -1)).toBe(true);
  });
});
