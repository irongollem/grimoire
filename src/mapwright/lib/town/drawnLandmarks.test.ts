/*
 * A drawn road meets the town's landmarks (#1456, drawnRoads.ts): it goes round them, and they stay where they are.
 *
 * Bugs these fail on: the road runs through a keep or a temple; the landmark is moved or shrunk to make room; going
 * round loses the road's far end.
 */
import { describe, expect, it, vi } from "vitest";
import { recipeOf, roadsOf, townOf } from "@/mapwright/lib/town/drawnTestKit";
import { pointInRing, segmentHit } from "@/mapwright/lib/town/geom";
import type { Landmark } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

vi.setConfig({ testTimeout: 180_000 });

const rings = (mark: Landmark): Point[][] => mark.stages.flatMap((s) => s.parts.map((p) => p.ring));
const crosses = (line: readonly Point[], ring: readonly Point[]): boolean => {
  for (let i = 1; i < line.length; i++) {
    if (pointInRing(ring, line[i][0], line[i][1])) return true;
    for (let k = 0; k < ring.length; k++) if (segmentHit(line[i - 1], line[i], ring[k], ring[(k + 1) % ring.length]) !== null) return true;
  }
  return false;
};

describe.each([7, 21])("seed %i: a road drawn straight across a landmark", (seed) => {
  const plain = townOf(recipeOf(seed));
  const marks = plain.landmarks.filter((m) => m.kind === "keep" || m.kind === "temple");

  it("the plain town has a keep or a temple to draw across", () => {
    expect(marks.length).toBeGreaterThan(0);
  });

  it.each(["keep", "temple"] as const)("%s: no ring of it is crossed, it has not moved, and the road still joins both ends", (kind) => {
    const mark = marks.find((m) => m.kind === kind);
    if (!mark) return;
    const [x, y] = mark.at;
    const from: Point = [Math.round(x - 120), Math.round(y)];
    const to: Point = [Math.round(x + 120), Math.round(y)];
    expect(rings(mark).some((ring) => crosses([from, to], ring)), "the line was drawn through the landmark").toBe(true);
    const model = townOf(recipeOf(seed, [], { roads: [{ id: "r", class: "street", points: [from, to] }] }));
    const laid = model.landmarks.find((m) => m.id === mark.id);
    expect(laid?.at).toEqual(mark.at);
    expect(laid ? rings(laid) : null).toEqual(rings(mark));
    const roads = roadsOf(model, "r");
    expect(roads).toHaveLength(1);
    const line = roads[0].points;
    for (const ring of rings(mark)) expect(crosses(line, ring), `ring of ${kind}`).toBe(false);
    expect(Math.abs(line[0][0] - from[0]) + Math.abs(line[0][1] - from[1])).toBeLessThan(1);
    const last = line[line.length - 1];
    expect(Math.abs(last[0] - to[0]) + Math.abs(last[1] - to[1])).toBeLessThan(1);
  });
});
