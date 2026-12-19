import { describe, expect, it } from "vitest";
import { landmarkFalls, landmarkLit, towerFalls } from "@/mapwright/lib/ink/decline";
import { draw, townOf, NIGHT } from "@/mapwright/lib/ink/declineKit";
import { inputOf } from "@/mapwright/lib/ink/declineLandKit";
import { breakWall, towerFell } from "@/mapwright/lib/ink/declineLand";
import { inkRoofs } from "@/mapwright/lib/ink/inkRoofs";
import { standingLayout } from "@/mapwright/lib/ink/inkMonk";
import { testTown } from "@/mapwright/lib/ink/testTown";
import { quantise } from "@/mapwright/lib/town/params";
import type { Decline } from "@/mapwright/public/ink";
import type { Point } from "@/mapwright/public/types";
import type { TownModel, Wall } from "@/mapwright/public/town";

/** Decline is a choice about the thing, so a reroll of the seed with a house locked must not change it (#1456 review of R6d). */
describe("what falls does not follow the recipe's seed", () => {
  it("leaves the same houses as shells under another seed", () => {
    // Bug: the fall hash keyed by the recipe's seed, so rerolling a map with locked houses ruined 66 other ones.
    const ids = Array.from({ length: 48 }, (_, i) => `h${i}`);
    const shells = (seed: number) => draw("surveyor", "human", townOf(ids), "ruined", undefined, undefined, seed).spy.calls.filter((c) => c.stroke.id === "building-inner").length;
    const counts = [7, 8, 9, 10, 11].map(shells);
    expect(counts.every((n) => n === counts[0])).toBe(true);
    expect(counts[0]).toBeGreaterThan(10);
  });

  it("breaks the same stretches of wall and fells the same towers under another seed", () => {
    // Bug: wall pieces and towers hashed with the sheet's seed.
    const wall = bigWall();
    const at = (seed: number) => inputOf("ruined", "surveyor", testTown(), seed).input;
    expect(breakWall(at(7), wall)).toEqual(breakWall(at(8), wall));
    expect(wall.towers.map((t) => towerFell(at(7), t))).toEqual(wall.towers.map((t) => towerFell(at(8), t)));
  });
});

function bigWall(): Wall {
  const base = testTown().walls[0];
  const grow = ([x, y]: Point): Point => [x * 1.6, y * 1.6];
  return { ...base, runs: base.runs.map((run) => run.map(grow)), gates: base.gates.map((gate) => ({ ...gate, at: grow(gate.at) })), towers: base.towers.map(grow) };
}

describe("one decision per tower, read by every hand", () => {
  const wall = bigWall();
  const model: TownModel = { ...testTown(), walls: [wall], landmarks: [] };
  const towerIds = (decline: Decline, hand: "monk" | "surveyor") => {
    const { input } = inputOf(decline, hand, model);
    return standingLayout({ ...input, hand: input.hand }).filter((s) => s.id.startsWith("tower:")).map((s) => s.id);
  };
  const idOf = ([x, y]: Point) => `tower:${wall.id}:${quantise(x)}_${quantise(y)}`;

  it("draws in the monk exactly the towers the plan hands leave standing", () => {
    // Bug: the monk and the plan hands hashing a tower by different names, so a stump in the plan was a standing tower in the monk.
    const before = towerIds("none", "monk");
    const after = towerIds("abandoned", "monk");
    const fell = new Set(wall.towers.filter(([x, y]) => towerFalls("abandoned", x, y)).map(idOf));
    const planStumps = new Set(wall.towers.filter((t) => towerFell(inputOf("abandoned").input, t)).map(idOf));
    expect([...fell].sort()).toEqual([...planStumps].sort());
    const gone = before.filter((id) => !after.includes(id));
    expect(gone.length).toBeGreaterThan(0);
    expect(gone.every((id) => fell.has(id))).toBe(true);
    expect(after.every((id) => !fell.has(id))).toBe(true);
  });
});

describe("a landmark in the monk's hand at night", () => {
  const idWhere = (decline: Decline, want: (id: string) => boolean): string => {
    for (let i = 0; i < 4000; i++) if (want(`L${i}`)) return `L${i}`;
    throw new Error(`no landmark id for ${decline}`);
  };
  const litWindows = (decline: Decline, id: string, seed: number) => {
    const base = testTown();
    const model: TownModel = { ...base, buildings: [], lots: [], landmarks: base.landmarks.map((l) => ({ ...l, id })) };
    const { ops } = draw("monk", "human", model, decline, NIGHT, undefined, seed);
    return ops.filter((op) => op.t === "fill" && op.alpha === 0.95).length;
  };

  it("lights no window once it has fallen, and dims a standing one by the rule the houses follow", () => {
    // Bug: `dark` set on a copy of the spec that the drawing closure never read, so a breached church kept its lights;
    // and a standing landmark in an abandoned town stayed fully lit among dark houses.
    const fallen = idWhere("abandoned", (id) => landmarkFalls("abandoned", id));
    const dim = idWhere("abandoned", (id) => !landmarkFalls("abandoned", id) && !landmarkLit("abandoned", id));
    const bright = idWhere("abandoned", (id) => landmarkLit("abandoned", id));
    // A window is lit by a roll of the sheet's seed over the building's place; take a seed whose roll lights this one.
    const seed = Array.from({ length: 60 }, (_, i) => i + 1).find((n) => litWindows("none", bright, n) > 0);
    expect(seed).toBeDefined();
    const at = seed ?? 1;
    expect(litWindows("abandoned", fallen, at)).toBe(0);
    expect(litWindows("abandoned", dim, at)).toBe(0);
    expect(litWindows("abandoned", bright, at)).toBeGreaterThan(0);
  });
});

describe("a keep's curtain towers", () => {
  const ring: Point[] = [[20, -60], [60, -60], [60, -20], [20, -20]];
  const towers: Point[] = Array.from({ length: 24 }, (_, i): Point => [20 + (i % 6) * 8, i < 12 ? -60 + Math.floor(i / 6) * 40 : -20]);
  const base = testTown();
  const keep: TownModel = {
    ...base,
    buildings: [],
    lots: [],
    walls: [],
    landmarks: base.landmarks.map((l) => ({ ...l, id: "keep1", kind: "keep" as const, stages: l.stages.map((st) => ({ ...st, enclosure: { ring, kind: "curtain" as const, towers } })) })),
  };

  it("stand in every hand at abandoned, as they do at none", () => {
    // Bug: the monk's tower pass applied to a keep's curtain, felling towers the plan hands never touch.
    expect(towers.some(([x, y]) => towerFalls("abandoned", x, y))).toBe(true);
    const monk = (decline: Decline) => standingLayout(inputOf(decline, "monk", keep).input).filter((s) => s.id.startsWith("tower:keep1")).length;
    expect(monk("none")).toBeGreaterThan(0);
    expect(monk("abandoned")).toBe(monk("none"));
    for (const hand of ["surveyor", "quill"] as const) {
      const strokes = (decline: Decline) => {
        const { input, pen, list } = inputOf(decline, hand, keep);
        inkRoofs(input, list);
        return pen.calls.filter((c) => c.stroke.id.includes("keep1:tower")).length;
      };
      expect(strokes("none")).toBeGreaterThan(0);
      expect(strokes("abandoned")).toBe(strokes("none"));
    }
  });
});
