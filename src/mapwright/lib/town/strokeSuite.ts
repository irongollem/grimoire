/*
 * The promises every painted town keeps (#1456, baseline.ts), declared for the cases a test file lists: nothing
 * beyond the strokes' reach moves, and the seam between the painted run and the plain town is clean. Each case costs a
 * painted generation, so a file lists only as many as stay under half a minute.
 *
 * Bug: the generator is a chain of searches, queues and whole-sheet counts, so a pond on the edge re-routed a
 * road, rippled the streets and moved the outer wall ring a kilometre away, at the sizes the slider reaches later.
 */
import { describe, expect, it } from "vitest";
import { farChanges, housesUnderRoads, overlappingHouses, town, wallClashes } from "@/mapwright/lib/town/strokeKit";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import type { Stroke, TownStrokeKind } from "@/mapwright/public/types";

const POPULATIONS = [2600, 7200, 50000];

export interface StrokeCase {
  name: string;
  seed: number;
  marks: () => Stroke<TownStrokeKind>[];
}

export function changesAt(seed: number, marks: Stroke<TownStrokeKind>[]): string[] {
  const painted = town(seed, marks);
  expect(painted).not.toEqual(town(seed));
  return POPULATIONS.flatMap((population) =>
    farChanges(town(seed), painted, marks, bornForPopulation(population)).map((line) => `at ${population}: ${line}`),
  );
}

export function strokePromises(cases: StrokeCase[]): void {
  describe("a painted town", { timeout: 60_000 }, () => {
    it.each(cases)("$name: leaves everything beyond its reach alone, from the village to the city of 50,000", ({ seed, marks }) => {
      expect(changesAt(seed, marks())).toEqual([]);
    });

    it.each(cases)("$name: no two houses overlap and no road runs through one", ({ seed, marks }) => {
      // Bug: the baseline's houses and the painted run's meeting at the seam, built over one another or across a street
      // (two ponds beside one great road: the woven road ran through 15 houses on seed 7 and 10 on seed 99).
      const painted = town(seed, marks());
      expect({ overlapping: overlappingHouses(painted), under: housesUnderRoads(painted) }).toEqual({ overlapping: [], under: [] });
    });

    it.each(cases)("$name: no wall step longer than the plain town's, no wall through a house or across another", ({ seed, marks }) => {
      // Bug: woven walls spliced with no join: a 113 to 118 m step where the plain town's longest is 87 (seeds 1456 and 7),
      // a wall through a house (seed 13) and a wall across another (seed 1456).
      const plain = wallClashes(town(seed));
      const painted = wallClashes(town(seed, marks()));
      expect({ longest: Math.round(painted.longest) <= Math.round(plain.longest), crossings: painted.crossings, throughHouses: painted.throughHouses }).toEqual({
        longest: true,
        crossings: plain.crossings,
        throughHouses: plain.throughHouses,
      });
    });
  });
}
