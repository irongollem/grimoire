import { describe, expect, it } from "vitest";
import { classAt } from "@/mapwright/lib/land/eras";
import { loopClass, routeClass, SERVES_HIGHWAY, SERVES_ROAD } from "@/mapwright/lib/land/roads";
import { heightAt, landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { LandModel, LandRoad } from "@/mapwright/public/land";

const archipelago = landOf(rolledLand({ seed: 12, broken: 0.95, landmass: 0.45 }));
const models: LandModel[] = [landOf(rolledLand({ seed: 7 })), landOf(rolledLand({ seed: 10 })), archipelago];

function ends(road: LandRoad): [number, number][] {
  return [road.points[0], road.points[road.points.length - 1]];
}

function touches(model: LandModel, id: string): boolean {
  const s = model.settlements.find((o) => o.id === id);
  if (!s) throw new Error(`No settlement ${id}.`);
  // A road may pass through a place that another route reached first, so touching is lying on the line, not ending on it.
  return model.roads.some((road) => nearestOnPolyline(road.points, s.x, s.y).distance <= model.grid.step * 0.75);
}

describe("the roads of a land", () => {
  it("run over land and never through the sea", () => {
    // Bug: a cost field that lets a road cross water, or a smoothing that cuts a corner across a bay.
    for (const model of models) {
      expect(model.roads.length).toBeGreaterThan(20);
      for (const road of model.roads) {
        // Where the shore drops steeply the ground between nodes can read deep a few hundred metres off the land, so a
        // road hugging it counts as on land while its nearest node is.
        const g = model.grid;
        for (const [x, y] of road.points) {
          const nearest = g.height[(Math.round(y / g.step) - g.iy0) * g.cols + Math.round(x / g.step) - g.ix0];
          if (nearest <= 0) expect(heightAt(g, x, y), `${road.id} at ${x},${y}`).toBeGreaterThan(-400);
        }
      }
    }
  });

  it("join both ends: every settlement a road serves has a road at it, every road ends on a settlement or a road", () => {
    // Bug: a route that stops short of the place it was laid for, or a branch that ends in open country.
    for (const model of models) {
      for (const s of model.settlements) if (!s.isolated) expect(touches(model, s.id), s.id).toBe(true);
      for (const road of model.roads) {
        for (const [x, y] of ends(road)) {
          const atPlace = model.settlements.some((s) => Math.hypot(s.x - x, s.y - y) <= model.grid.step);
          const onRoad = model.roads.some(
            (other) => other !== road && nearestOnPolyline(other.points, x, y).distance <= model.grid.step,
          );
          expect(atPlace || onRoad, road.id).toBe(true);
        }
      }
    }
  });

  it("leave a settlement isolated exactly when no road reaches it, and an island with two places is joined", () => {
    // Bug: a lone island place given a road across the sea, or a place left isolated that a road does reach.
    for (const model of models) {
      for (const s of model.settlements) expect(s.isolated === true, s.id).toBe(!touches(model, s.id));
    }
    expect(archipelago.settlements.some((s) => s.isolated)).toBe(true);
  });

  it("are founded after both their ends, and keep to their time", () => {
    // Bug: a road drawn before the places it joins exist, or a class raised before the road was built.
    for (const model of models) {
      const born = new Map(model.settlements.map((s) => [s.id, s.born]));
      for (const road of model.roads) {
        expect(road.born).toBeGreaterThanOrEqual(Math.max(born.get(road.from) ?? 1, born.get(road.to) ?? 1));
        expect(road.born).toBeLessThanOrEqual(1);
        expect(road.since).toHaveLength(road.points.length);
        for (const t of road.since) {
          expect(t).toBeGreaterThanOrEqual(road.born);
          expect(t).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("are tracks to villages, roads to towns, highways to cities, and a trunk climbs a class", () => {
    // Bug: every road the same class, or the class read off the wrong end so a village road is a highway.
    const model = models[0];
    const tier = new Map(model.settlements.map((s) => [s.id, s.tier]));
    const classes = new Set(model.roads.map((r) => r.cls));
    expect([...classes].sort()).toEqual([0, 1, 2]);
    for (const road of model.roads) {
      const own = tier.get(road.from) ?? 0;
      expect(road.cls).toBeGreaterThanOrEqual(own >= 2 ? 1 : own);
    }
    const spurs = model.roads.filter((r) => tier.get(r.from) === 0);
    expect(spurs.filter((r) => r.cls === 0).length / spurs.length).toBeGreaterThan(0.5);
  });

  it("do not lie on top of each other: a new road runs only where an old one is not", () => {
    // Bug: every route drawn whole, so a trunk is painted again by each village that joins it.
    const model = models[0];
    let shared = 0;
    let total = 0;
    for (const road of model.roads) {
      for (const [x, y] of road.points.slice(2, -2)) {
        total++;
        if (model.roads.some((o) => o !== road && nearestOnPolyline(o.points, x, y).distance < model.grid.step * 0.15)) shared++;
      }
    }
    expect(shared / total).toBeLessThan(0.05);
  });

  it("keep their line when their class climbs: a track is a track until its time, then the road", () => {
    // Bug: a class that changes the route, or one that falls back as the year goes on.
    const road: LandRoad = { id: "r", points: [[0, 0], [1, 0], [2, 0]], cls: 2, born: 0.2, since: [0.5, 0.6, 0.7], from: "a", to: "b" };
    expect([0, 1, 2].map((v) => classAt(road, 0.55, v))).toEqual([2, 0, 0]);
    expect([0, 1, 2].map((v) => classAt(road, 0.65, v))).toEqual([2, 2, 0]);
    expect([0, 1, 2].map((v) => classAt(road, 1, v))).toEqual([2, 2, 2]);
    const raised = models[0].roads.filter((r) => r.cls > 0);
    expect(raised.some((r) => new Set(r.since).size > 1)).toBe(true);
  });

  it("grades a loop by the two places it joins: capital to capital a highway, city to city a road, hamlet to hamlet a track", () => {
    // Bug: every loop a highway whatever it joins, so a loop between two hamlets is drawn as wide as the king's road.
    expect(loopClass({ tier: 3 }, { tier: 3 })).toBe(2);
    expect(loopClass({ tier: 3 }, { tier: 2 })).toBe(2);
    expect(loopClass({ tier: 2 }, { tier: 2 })).toBe(1);
    expect(loopClass({ tier: 1 }, { tier: 1 })).toBe(1);
    expect(loopClass({ tier: 1 }, { tier: 0 })).toBe(0);
    expect(loopClass({ tier: 0 }, { tier: 0 })).toBe(0);
  });

  it("lays a loop at the class of the two places it joins, a trunk road at the class of what it serves", () => {
    // Bug: the loop's class ignored when the road is laid (every loop a highway), though `loopClass` alone is right.
    expect(routeClass(true, { tier: 2 }, { tier: 2 }, 100)).toBe(1);
    expect(routeClass(true, { tier: 2 }, { tier: 3 }, 1)).toBe(2);
    expect(routeClass(true, { tier: 0 }, { tier: 2 }, 100)).toBe(0);
    // Bug: a trunk road laid at the class of its two ends, which would drop the places it serves.
    expect(routeClass(false, { tier: 0 }, { tier: 3 }, 1)).toBe(0);
    expect(routeClass(false, { tier: 0 }, { tier: 3 }, SERVES_ROAD)).toBe(1);
    expect(routeClass(false, { tier: 0 }, { tier: 0 }, SERVES_HIGHWAY)).toBe(2);
    expect(routeClass(false, { tier: 2 }, { tier: 0 }, 1)).toBe(2);
  });
});
