/*
 * The helpers the culture tests share: a town of a few houses, the plan drawn over it with a spy pen, and the
 * outlines the pen was given. Test only; nothing in the renderer imports this.
 */
import { createOpList, spyPen, type SpyPen } from "@/mapwright/lib/ink/opList";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { inkRoofs } from "@/mapwright/lib/ink/inkRoofs";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { nullBrush } from "@/mapwright/lib/ink/brush";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { Furniture } from "@/mapwright/lib/ink/types";
import { DEFAULT_MOOD, type Culture, type Hand, type Mood } from "@/mapwright/public/ink";
import type { Building, TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

export const SIZE = { width: 1600, height: 1131 };

export interface Run {
  view: typeof TEST_VIEW;
  culture: Culture;
  hand: Hand;
  town: TownModel;
  t: number;
  furniture: Furniture;
  quality: "draft" | "final";
  mood: Mood;
}

export function plan(culture: Culture, over: Partial<Run> = {}) {
  const o: Run = { view: TEST_VIEW, culture, hand: "surveyor", town: testTown(), t: 1, furniture: proceduralFurniture, quality: "final", mood: DEFAULT_MOOD, ...over };
  const sheet = makeSheet(o.view, SIZE, TEST_SEED);
  const hand = HAND_SPECS[o.hand];
  const spy = spyPen();
  const list = createOpList();
  inkRoofs({ town: o.town, t: o.t, sheet, hand, mood: moodSpec(o.mood, hand), culture, decline: "none", pen: spy, brush: nullBrush, furniture: o.furniture, quality: o.quality }, list);
  return { spy, list, sheet };
}

/** The outlines of the houses, as sheet units, one polygon each. */
export const outlines = (spy: SpyPen): number[][] => spy.calls.filter((c) => c.kind === "edges" && c.closed && c.stroke.id === "building").map((c) => c.pts);

export function house(id: string, ring: Point[], born = 0): Building {
  const [a, b] = [ring[0], ring[1]];
  return {
    id,
    born,
    lot: `lot-${id}`,
    use: "house",
    zone: "core",
    shade: 0.5,
    parts: [{ born, role: "house", ring, ridge: [[(a[0] + ring[3][0]) / 2, (a[1] + ring[3][1]) / 2], [(b[0] + ring[2][0]) / 2, (b[1] + ring[2][1]) / 2]] }],
  };
}

/** A town of the fixture's ground with only these houses and the fixture's roads. */
export function townWith(...houses: Building[]): TownModel {
  const town = testTown();
  town.buildings = houses;
  town.lots = [];
  town.landmarks = [];
  town.walls = [];
  town.outskirts.trees = [];
  return town;
}

export const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

