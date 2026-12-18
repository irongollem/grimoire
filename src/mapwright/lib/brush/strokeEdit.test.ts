import { describe, expect, it } from "vitest";
import { TOWN_BRUSH } from "@/mapwright/lib/brush/palettes";
import { addStroke, extendStroke, fitPath, removeStroke, strokeAt } from "@/mapwright/lib/brush/strokeEdit";
import { MAX_COORD } from "@/mapwright/public/lockShape";
import { parsePlaceRecipe } from "@/mapwright/public/placeRecipe";
import {
  MAX_PATHS,
  MAX_PATH_POINTS,
  MAX_RECIPE_STROKE_POINTS,
  MAX_STROKE_POINTS,
  MAX_STROKES,
} from "@/mapwright/public/strokeLimits";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

const line = (count: number): Point[] => Array.from({ length: count }, (_, i): Point => [i, 0]);
const stroke = (id: string, paths: Point[][], kind: TownStrokeKind = "water", radius = 30): Stroke<TownStrokeKind> => ({
  id,
  kind,
  radius,
  paths,
});
/** As the app reads a stored recipe back. */
const reread = (strokes: Stroke<TownStrokeKind>[]) => parsePlaceRecipe({ maker: "town", town: { seed: 1, strokes } })!.town.strokes;
/** `count` strokes of `each` points. */
const many = (count: number, each: number) => Array.from({ length: count }, (_, i) => stroke(`s${i}`, [line(each)]));

describe("fitPath", () => {
  it("rounds to 10 cm and drops points that round together", () => {
    // Bug: raw floats stored, or a zero-length segment left in the path.
    expect(fitPath(TOWN_BRUSH, [[0.04, 0.04], [0.02, 0.01], [100.26, 0]], "water", 0)).toEqual([
      [0, 0],
      [100.3, 0],
    ]);
  });

  it("simplifies within a quarter radius", () => {
    // Bug: every pointer sample kept, or a tolerance that flattens a real bend. Radius 40: 10 m tolerance.
    expect(fitPath(TOWN_BRUSH, [[0, 0], [50, 9], [100, 0]], "water", 40)).toEqual([[0, 0], [100, 0]]);
    expect(fitPath(TOWN_BRUSH, [[0, 0], [50, 11], [100, 0]], "water", 40)).toHaveLength(3);
  });

  it("loosens the tolerance until a path fits the parser's limit", () => {
    // Bug: a path over MAX_PATH_POINTS, which the parser drops with its whole stroke.
    const zigzag = Array.from({ length: MAX_PATH_POINTS * 3 }, (_, i): Point => [i * 3, i % 2 ? 4 : 0]);
    const path = fitPath(TOWN_BRUSH, zigzag, "water", 10)!;
    expect(path.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
    expect(path[0]).toEqual([0, 0]);
  });

  it("keeps coordinates inside what the parser accepts", () => {
    // Bug: a stroke dragged far off the sheet is dropped on the next read.
    expect(fitPath(TOWN_BRUSH, [[-30_000, 30_000]], "water", 60)).toEqual([[-MAX_COORD, MAX_COORD]]);
  });

  it.each([
    ["river", 12, 47.9, false],
    ["river", 12, 48, true],
    ["river", 4, 39.9, false],
    ["river", 4, 40, true],
    // A cliff's radius is depth, not width: a village-sized cliff must not need four of them.
    ["cliff", 80, 39.9, false],
    ["cliff", 80, 40, true],
    ["water", 80, 1, true],
  ] as const)("%s of radius %d and length %d: kept %s", (kind, radius, length, kept) => {
    // Bug: a slip of the finger becoming a river, or the minimum applied to an area.
    expect(fitPath(TOWN_BRUSH, [[0, 0], [length, 0]], kind, radius) !== null).toBe(kept);
  });

  it("makes a dab of one point for an area only", () => {
    // Bug: a one-point river, which draws nothing and cannot be seen to delete.
    expect(fitPath(TOWN_BRUSH, [[5, 5]], "forest", 80)).toEqual([[5, 5]]);
    expect(fitPath(TOWN_BRUSH, [[5, 5]], "river", 12)).toBeNull();
    expect(fitPath(TOWN_BRUSH, [], "forest", 80)).toBeNull();
  });
});

describe("addStroke", () => {
  const next = { id: "new", kind: "water", radius: 60, path: line(2) } as const;
  const add = (strokes: Stroke<TownStrokeKind>[], path: Point[] = next.path) => addStroke(strokes, { ...next, path });

  it("appends the stroke last and leaves the list given alone", () => {
    // Bug: mutating the list the undo history holds.
    const before = [stroke("a", [line(2)])];
    const after = add(before)!;
    expect(after.map((s) => s.id)).toEqual(["a", "new"]);
    expect(after[1]).toEqual({ id: "new", kind: "water", radius: 60, paths: [line(2)] });
    expect(before).toHaveLength(1);
  });

  it("refuses past MAX_STROKES, and what it allows the parser keeps", () => {
    // Bug: a 501st stroke painted on screen and silently gone after Keep.
    const full = add(many(MAX_STROKES - 1, 1))!;
    expect(reread(full)).toHaveLength(MAX_STROKES);
    expect(add(full)).toBeNull();
  });

  it("refuses past the recipe's point budget, and what it allows the parser keeps", () => {
    // Bug: the newest stroke dropped by the parser because earlier ones filled the budget.
    const nearly = many(MAX_RECIPE_STROKE_POINTS / MAX_PATH_POINTS - 1, MAX_PATH_POINTS);
    const full = add(nearly, line(MAX_PATH_POINTS))!;
    expect(reread(full)).toHaveLength(full.length);
    expect(add(full, line(1))).toBeNull();
    expect(add([], line(MAX_PATH_POINTS + 1))).toBeNull();
  });
});

describe("extendStroke", () => {
  it("adds a path to that stroke only", () => {
    // Bug: a new stroke, or the path added to another one.
    const after = extendStroke([stroke("a", [line(2)]), stroke("b", [line(3)])], "a", line(4))!;
    expect(after.map((s) => s.paths.map((p) => p.length))).toEqual([[2, 4], [3]]);
  });

  it("refuses an unknown stroke", () => {
    // Bug: a commit that changes nothing and pushes an undo step.
    expect(extendStroke([stroke("a", [line(2)])], "gone", line(2))).toBeNull();
  });

  it.each([
    ["paths", [stroke("a", Array.from({ length: MAX_PATHS }, () => line(1)))], 1],
    ["points in the stroke", [stroke("a", Array.from({ length: 4 }, () => line(MAX_STROKE_POINTS / 4)))], 1],
    ["points in one path", [stroke("a", [line(1)])], MAX_PATH_POINTS + 1],
    ["the recipe budget", [stroke("a", [line(1)]), ...many(40, MAX_PATH_POINTS)], 1],
  ] as const)("refuses past the limit of %s", (_limit, strokes, points) => {
    // Bug: the parser dropping the whole extended stroke on the next read.
    expect(extendStroke(strokes, "a", line(points))).toBeNull();
  });

  it.each([
    ["path", Array.from({ length: MAX_PATHS - 1 }, () => line(1)), 1],
    ["point", [...Array.from({ length: 3 }, () => line(MAX_PATH_POINTS)), line(MAX_PATH_POINTS - 1)], 1],
  ])("allows exactly the last %s, and the parser keeps it", (_limit, paths, points) => {
    // Bug: an off-by-one refusing the last allowed extension, or allowing one the parser drops.
    const after = extendStroke([stroke("a", paths)], "a", line(points))!;
    expect(reread(after)).toEqual(after);
    expect(extendStroke(after, "a", line(1))).toBeNull();
  });
});

describe("removeStroke", () => {
  it("removes only the one named", () => {
    // Bug: the filter inverted.
    expect(removeStroke([stroke("a", []), stroke("b", [])], "a").map((s) => s.id)).toEqual(["b"]);
  });
});

describe("strokeAt", () => {
  const flat = [stroke("under", [[[0, 0]]]), stroke("over", [[[0, 0], [100, 0]]])];

  it("takes the latest painted where two overlap", () => {
    // Bug: picking the stroke buried underneath.
    expect(strokeAt(TOWN_BRUSH, flat, 0, 0, 0)?.id).toBe("over");
  });

  it("reaches the radius plus the slop and no further", () => {
    // Bug: slop ignored, or the radius ignored so only the spine can be tapped.
    expect(strokeAt(TOWN_BRUSH, flat, 50, 35, 5)?.id).toBe("over");
    expect(strokeAt(TOWN_BRUSH, flat, 50, 35.1, 5)).toBeNull();
  });

  it("finds a cliff near its crest, not across its high ground", () => {
    // Bug: the radius (80 m of high ground) swallowing every tap beside a cliff. The face is 16 m.
    const cliff = [stroke("c", [[[0, 0], [100, 0]]], "cliff", 80)];
    expect(strokeAt(TOWN_BRUSH, cliff, 50, 21, 5)?.id).toBe("c");
    expect(strokeAt(TOWN_BRUSH, cliff, 50, 22, 5)).toBeNull();
  });
});
