/*
 * The DM's drawn roads (#1456, drawnRoads.ts): laid as given, joined by streets, fronted by houses, standing from
 * the founding at the class they were drawn as, and answering to nature only where it must.
 *
 * Bugs these fail on: the road is smoothed away from what was drawn; no street meets it; no house fronts it; it
 * appears only when the town grows to it; it takes the class the town would give it; a cliff's face cuts it.
 */
import { describe, expect, it, vi } from "vitest";
import { at, centreOf, distanceToLine, groundOf, recipeOf, roadsOf, townOf } from "@/mapwright/lib/town/drawnTestKit";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { lockBlock } from "@/mapwright/lib/town/locks";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { servedOf } from "@/mapwright/lib/town/served";
import { roadRunsAt, townAt } from "@/mapwright/lib/town/view";
import { NEVER } from "@/mapwright/public/town";
import { DRAWN_ROAD_CLASSES, type DrawnRoadClass, type Point } from "@/mapwright/public/types";

vi.setConfig({ testTimeout: 180_000 });

const SEED = 7;
/** A road with kinks of 15 m every hundred: a smoother would round every one of them. */
const ZIGZAG: Point[] = [[-300, -120], [-200, -105], [-100, -135], [0, -105], [100, -135], [200, -105], [300, -120]];

const roadOf = (cls: DrawnRoadClass = "lane", offsets: Point[] = ZIGZAG) =>
  recipeOf(SEED, [], { roads: [{ id: "a", class: cls, points: at(SEED, ...offsets) }] });
const modelOf = (cls: DrawnRoadClass = "lane") => townOf(roadOf(cls));
const drawnLine = (offsets: Point[] = ZIGZAG) => at(SEED, ...offsets);

describe("the drawn road is laid as given", () => {
  it("the zigzag is there: every kink within a metre and a half, and nothing laid off the line", () => {
    const road = roadsOf(modelOf(), "a")[0];
    expect(road).toBeDefined();
    const given = drawnLine();
    for (const p of given) expect(distanceToLine(road.points, p), `kink ${p}`).toBeLessThan(1.6);
    for (const p of road.points) expect(distanceToLine(given, p), `vertex ${p}`).toBeLessThan(0.05);
  });

  it("stands on dry ground the whole way, so the test below is about the road and not the river", () => {
    const ground = groundOf(roadOf());
    for (const [x, y] of drawnLine()) expect(ground.waterGap(x, y)).toBeGreaterThan(2);
  });
});

describe("streets join it and houses front it", () => {
  const model = modelOf();
  const road = () => roadsOf(model, "a")[0];

  it("side streets leave it, like a great road", () => {
    const own = road();
    const meeting = model.roads.filter(
      (other) =>
        other !== own &&
        !other.id.startsWith("drawn-") &&
        [other.points[0], other.points[other.points.length - 1]].some((p) => distanceToLine(own.points, p) < 0.6),
    );
    expect(meeting.length).toBeGreaterThanOrEqual(3);
  });

  it("houses stand along it, on lots that name it as their road", () => {
    const lots = model.lots.filter((lot) => lot.road === road().id);
    expect(lots.length).toBeGreaterThanOrEqual(8);
    expect(road().fronted?.some((born) => born < NEVER)).toBe(true);
  });
});

describe("it stands from the founding, at the class it was drawn as", () => {
  const inkAt = (model = modelOf("lane"), souls = 90) => townAt(model, bornForPopulation(souls));

  it.each(DRAWN_ROAD_CLASSES.map((cls, c) => [cls, c] as const))("a %s is class %i from the first date on, and no better", (cls, c) => {
    const road = roadsOf(modelOf(cls), "a")[0];
    road.since.forEach((dates, k) => {
      for (const when of dates) expect(when, `class ${k}`).toBe(k <= c ? 0 : NEVER);
    });
  });

  it("is drawn whole at 90 souls and still a lane at 50,000, wherever houses stand", () => {
    const model = modelOf("lane");
    const whole = roadsOf(model, "a")[0];
    for (const souls of [90, 600, 2800, 50000]) {
      const [seen] = inkAt(model, souls).roads.filter((r) => r.way === whole.way);
      const runs = roadRunsAt(seen, bornForPopulation(souls));
      expect(runs.map((r) => r.roadClass), `${souls} souls`).toEqual(["lane"]);
      expect(runs[0].points.length).toBe(whole.points.length);
    }
  });

  it("is served from the founding: no segment waits for a house", () => {
    const model = modelOf("lane");
    const road = roadsOf(model, "a")[0];
    const dates = servedOf(model).roads.get(road) as Float64Array;
    expect([...dates].every((date) => date === 0)).toBe(true);
  });
});

describe("nature answers to it only where it must", () => {
  it("a cliff's face does not cut it: it crosses, with the vertices on both sides", () => {
    const [x, y] = centreOf(SEED);
    const cliff = { id: "ridge", kind: "cliff" as const, radius: 20, paths: [at(SEED, [-30, -220], [-30, -20])] };
    const model = townOf(recipeOf(SEED, [cliff], { roads: [{ id: "a", class: "lane", points: at(SEED, [-300, -120], [300, -120]) }] }));
    const roads = roadsOf(model, "a");
    expect(roads).toHaveLength(1);
    const points = roads[0].points;
    expect(points[0][0]).toBeCloseTo(x - 300, 0);
    expect(points[points.length - 1][0]).toBeCloseTo(x + 300, 0);
    const ground = groundOf(recipeOf(SEED, [cliff]));
    expect(points.some(([px, py]) => ground.cliff(px, py)), "the road is on the face somewhere").toBe(true);
    for (let i = 1; i < points.length; i++) {
      expect(Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])).toBeLessThanOrEqual(13);
    }
    expect(y).toBeDefined();
  });
});

describe("locked ground wins over a road drawn through it", () => {
  it("the locked houses stand as they were, and no house the lock does not hold is inside its ring, and the drawn road does not run through it", () => {
    const plain = townOf(recipeOf(SEED));
    const block = plain.blocks
      .filter((b) => b.gone >= NEVER && plain.buildings.filter((h) => pointInRing(b.ring, ...ringCentroid(h.parts[0].ring))).length >= 3)
      .sort((a, b) => Math.hypot(...ringCentroid(a.ring)) - Math.hypot(...ringCentroid(b.ring)))[0];
    const lock = lockBlock(plain, block.id);
    const [mx, my] = ringCentroid(lock.ring);
    const through: Point[] = [[mx - 250, my - 6], [mx, my], [mx + 250, my + 6]];
    const model = townOf({ ...recipeOf(SEED, [], { roads: [{ id: "a", class: "street", points: through }] }), locks: [lock] });
    const houses = new Map(model.buildings.map((b) => [b.id, b]));
    for (const house of lock.buildings) expect(houses.get(house.id)).toEqual(house);
    const held = new Set(lock.buildings.map((b) => b.id));
    const strangers = model.buildings.filter((b) => !held.has(b.id) && pointInRing(lock.ring, ...ringCentroid(b.parts[0].ring)));
    expect(strangers.map((b) => b.id)).toEqual([]);
    // The road runs up to the block and no further: what the lock holds is the only street inside.
    const crossing = roadsOf(model, "a").filter((r) =>
      r.points.slice(1).some((p, i) => pointInRing(lock.ring, (p[0] + r.points[i][0]) / 2, (p[1] + r.points[i][1]) / 2)),
    );
    expect(crossing.map((r) => r.id)).toEqual([]);
  });
});
