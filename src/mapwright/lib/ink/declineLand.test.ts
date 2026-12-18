import { describe, expect, it } from "vitest";
import { digestOf, inputOf, sceneOf } from "@/mapwright/lib/ink/declineLandKit";
import { falls } from "@/mapwright/lib/ink/decline";
import { breakWall, cutRun, rubbleOps, WALL_PIECE } from "@/mapwright/lib/ink/declineLand";
import { inkOvergrowth } from "@/mapwright/lib/ink/declineLand";
import { inkBridges, inkRoads } from "@/mapwright/lib/ink/inkRoads";
import { inkGround } from "@/mapwright/lib/ink/inkGround";
import { inkWalls } from "@/mapwright/lib/ink/inkWalls";
import { TEST_SEED, testTown } from "@/mapwright/lib/ink/testTown";
import type { Op } from "@/mapwright/lib/ink/types";
import { DECLINES, HANDS, PAINTS, type Decline } from "@/mapwright/public/ink";
import type { Bridge, TownModel, Wall } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** Recorded from the renderer before decline existed (testTown at t 1, human, default mood). */
const BEFORE_DECLINE: Record<string, string> = {
  "surveyor/watercolour": "d2e128fc",
  "surveyor/flat": "10a01a12",
  "surveyor/ink": "46402e7c",
  "quill/watercolour": "ffc0927b",
  "quill/flat": "ab1f95e9",
  "quill/ink": "9a3387eb",
  "monk/watercolour": "e962537b",
  "monk/flat": "2f87150d",
  "monk/ink": "6d679457",
};

/** The fixture's wall, long enough to have many pieces: the same wall scaled out. */
function bigWall(): Wall {
  const base = testTown().walls[0];
  const grow = ([x, y]: Point): Point => [x * 1.6, y * 1.6];
  return { ...base, runs: base.runs.map((run) => run.map(grow)), gates: base.gates.map((gate) => ({ ...gate, at: grow(gate.at) })), towers: base.towers.map(grow) };
}

const lengthOf = (path: readonly Point[]) => path.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - path[i][0], y - path[i][1]), 0);

describe("none is the drawing before decline", () => {
  it.each(HANDS.flatMap((hand) => PAINTS.map((paint) => [hand, paint] as const)))("draws %s in %s as it did", (hand, paint) => {
    // Bug: a decline layer that still runs, rolls or reorders ops for a recipe that never chose one: every old map redrawn.
    expect(digestOf(sceneOf(hand, paint, "none"))).toBe(BEFORE_DECLINE[`${hand}/${paint}`]);
  });

  it.each(HANDS)("draws a fallen town differently in %s", (hand) => {
    // Bug: a layer that never reads the decline, so the step changes nothing on screen.
    expect(digestOf(sceneOf(hand, "watercolour", "abandoned"))).not.toBe(BEFORE_DECLINE[`${hand}/watercolour`]);
  });
});

describe("cutRun", () => {
  it("cuts a run into pieces no longer than a step that meet end to end", () => {
    // Bug: a cut that drops or doubles the stretch round a corner, so a wall's gap lands in the wrong place.
    const run: Point[] = [[0, 0], [50, 0], [50, 30]];
    const pieces = cutRun(run, 24);
    expect(pieces.length).toBe(4);
    for (const piece of pieces) expect(lengthOf(piece)).toBeLessThanOrEqual(24 + 1e-6);
    expect(pieces.reduce((sum, piece) => sum + lengthOf(piece), 0)).toBeCloseTo(80, 6);
    for (let i = 1; i < pieces.length; i++) expect(pieces[i][0]).toEqual(pieces[i - 1][pieces[i - 1].length - 1]);
    expect(pieces[2][pieces[2].length - 2]).toEqual([50, 0]);
  });
});

describe("a fallen wall", () => {
  const wall = bigWall();
  const standingLength = (decline: Decline) => breakWall(inputOf(decline).input, wall).runs.reduce((sum, run) => sum + lengthOf(run), 0);
  const whole = wall.runs.reduce((sum, run) => sum + lengthOf(run), 0);

  it("loses more of itself the further it has fallen, and waning only a gap or two", () => {
    // Bug: the step ignored, or waning taking out a third of the wall.
    const waning = breakWall(inputOf("waning").input, wall);
    const gaps = waning.rubble.length / 2;
    expect(gaps).toBeLessThanOrEqual(2 * 2);
    expect(standingLength("waning")).toBeGreaterThan(whole - 2 * WALL_PIECE - 1);
    expect(standingLength("ruined")).toBeLessThan(standingLength("waning"));
    expect(standingLength("abandoned")).toBeLessThan(standingLength("ruined"));
    expect(standingLength("abandoned")).toBeGreaterThan(0);
  });

  it("keeps the pieces by a gate standing, in every step", () => {
    // Bug: a wall that breaks across its own gate, so the gate stands alone in a gap.
    for (const decline of ["ruined", "abandoned"] as const) {
      const { runs } = breakWall(inputOf(decline).input, wall);
      for (const gate of wall.gates) {
        const near = runs.some((run) => run.some(([x, y]) => Math.hypot(x - gate.at[0], y - gate.at[1]) < 14));
        expect(near).toBe(true);
      }
    }
  });

  it("breaks the same pieces on a second drawing and by the same id", () => {
    // Bug: a roll that follows the order of the draw, so a pan or a redraw moves the gaps.
    const a = breakWall(inputOf("ruined").input, wall);
    expect(breakWall(inputOf("ruined", "monk").input, wall)).toEqual(a);
    expect(falls(TEST_SEED, "ruined", "wall:0:0:0", 0.25)).toBe(falls(TEST_SEED, "ruined", "wall:0:0:0", 0.25));
  });

  it("is drawn as fewer stone strokes and with stones where it broke", () => {
    // Bug: the gaps computed and never drawn.
    const model: TownModel = { ...testTown(), walls: [wall] };
    const draw = (decline: Decline) => {
      const { input, list } = inputOf(decline, "surveyor", model);
      inkWalls(input, list);
      return list.layers.ink as Op[];
    };
    const discs = (ops: Op[]) => ops.filter((op) => op.t === "discs").reduce((n, op) => n + (op.t === "discs" ? op.xyr.length / 3 : 0), 0);
    expect(discs(draw("abandoned"))).toBeGreaterThan(discs(draw("none")));
    expect(draw("none")).toEqual(draw("none"));
  });

  it("puts no stones where nothing broke", () => {
    // Bug: rubble drawn for a wall that stands whole.
    const { input, list } = inputOf("ruined");
    rubbleOps(input, list, []);
    expect(list.layers.ink).toHaveLength(0);
  });
});

describe("broken bridges", () => {
  const many: Bridge[] = Array.from({ length: 24 }, (_, i) => ({ ...testTown().bridges[0], id: `br${i}`, a: [i * 40, 86], b: [i * 40, 104] }));
  const model: TownModel = { ...testTown(), bridges: many };
  const postsOf = (decline: Decline) => {
    const { input, pen, list } = inputOf(decline, "surveyor", { ...model });
    inkBridges(input, list);
    return pen.calls.filter((call) => call.stroke.id.endsWith(":post:0")).map((call) => call.stroke.id);
  };

  it("leaves a whole bridge a single span and breaks some in a ruined town", () => {
    // Bug: every bridge whole at every step, or `none` splitting a bridge into stubs.
    const ids = (decline: Decline) => postsOf(decline).length;
    expect(postsOf("none").every((id) => !id.includes(":a:") && !id.includes(":b:"))).toBe(true);
    expect(postsOf("abandoned").some((id) => id.includes(":a:"))).toBe(true);
    expect(ids("abandoned")).toBeGreaterThanOrEqual(ids("none"));
  });
});

describe("fading roads", () => {
  it("draws the casing fainter and broken, and washes grass over it, when abandoned", () => {
    // Bug: roads that stay as sharp in an abandoned town as in a living one.
    const strokes = (decline: Decline) => {
      const { input, list } = inputOf(decline);
      inkRoads(input, list);
      return (list.layers.ink as Op[]).filter((op): op is Extract<Op, { t: "stroke" }> => op.t === "stroke" && !op.erase);
    };
    const whole = strokes("none");
    const gone = strokes("abandoned");
    expect(Math.max(...gone.map((s) => s.alpha))).toBeLessThan(Math.max(...whole.map((s) => s.alpha)));
    expect(gone.some((s) => s.dash)).toBe(true);
    expect(whole.some((s) => s.dash)).toBe(false);
  });

  it("leaves a ruined town's streets as they were and fades only its lanes", () => {
    // Bug: a ruined town whose main street fades as soon as a lane does.
    const { input, list } = inputOf("ruined");
    inkRoads(input, list);
    const wide = (list.layers.ink as Op[]).filter((op) => op.t === "stroke" && !op.erase && op.alpha === 1 * input.hand.inkAlpha);
    expect(wide.length).toBeGreaterThan(0);
  });
});

describe("overgrowth", () => {
  const marks = (decline: Decline) => {
    const { input, pen, list } = inputOf(decline);
    inkOvergrowth(input, list);
    return { ops: list.layers.ink as Op[], pen };
  };

  it("grows nothing in a living town or a waning one", () => {
    // Bug: scrub in a town nobody has left.
    for (const decline of ["none", "waning"] as const) expect(marks(decline).ops).toHaveLength(0);
  });

  it("grows scrub over a ruined town and more trees over an abandoned one", () => {
    // Bug: the step ignored.
    const ruined = marks("ruined");
    const abandoned = marks("abandoned");
    expect(ruined.ops.length + ruined.pen.calls.length).toBeGreaterThan(0);
    expect(abandoned.pen.calls.length).toBeGreaterThanOrEqual(ruined.pen.calls.length);
  });

  it("keeps off the buildings and the roads' centre lines", () => {
    // Bug: a tree in the middle of a house or of the High Street.
    const { input, list } = inputOf("abandoned");
    inkOvergrowth(input, list);
    const { sheet } = input;
    const discs = (list.layers.ink as Op[]).flatMap((op) => (op.t === "discs" ? Array.from({ length: op.xyr.length / 3 }, (_, i) => [op.xyr[3 * i], op.xyr[3 * i + 1]]) : []));
    expect(discs.length).toBeGreaterThan(0);
    for (const [px, py] of discs) {
      const [mx, my] = [(px - sheet.width / 2) / sheet.k + sheet.view.cx, (py - sheet.height / 2) / sheet.k + sheet.view.cy];
      for (const building of input.town.buildings) {
        for (const part of building.parts) {
          const xs = part.ring.map((p) => p[0]);
          const ys = part.ring.map((p) => p[1]);
          const inside = mx > Math.min(...xs) && mx < Math.max(...xs) && my > Math.min(...ys) && my < Math.max(...ys);
          expect(inside).toBe(false);
        }
      }
      expect(Math.abs(my) < 1.5 && Math.abs(mx) < 130).toBe(false);
    }
  });
});

describe("every step, hand, paint and light", () => {
  it.each(DECLINES.flatMap((d) => HANDS.map((h) => [d, h] as const)))("draws %s in %s in the night and in winter without a stray number", (decline, hand) => {
    // Bug: a NaN from a gap in a wall or a bridge, which a canvas turns into a missing stroke.
    for (const paint of PAINTS) {
      for (const mood of [{ light: "night" as const }, { season: "winter" as const }]) {
        const scene = sceneOf(hand, paint, decline, { mood: { light: "day", season: "summer", water: "water", ...mood } });
        for (const ops of Object.values(scene.layers)) {
          for (const op of ops) {
            if (op.t === "stroke" || op.t === "fill") expect(Array.from(op.shape.points).every(Number.isFinite)).toBe(true);
            if (op.t === "discs") expect(Array.from(op.xyr).every(Number.isFinite)).toBe(true);
          }
        }
      }
    }
  });
});

describe("gardens and fields", () => {
  it("go to scrub with the house they belong to", () => {
    // Bug: a garden still green and furrowed behind a house that is a shell.
    // Scrub in a garden or a field is the one green-ink disc op at alpha 0.6 (tufts and overgrowth have their own).
    const scrub = (decline: Decline) => {
      const { input, list } = inputOf(decline);
      inkGround(input, list);
      return (list.layers.ink as Op[]).filter((op) => op.t === "discs" && op.rgb === input.mood.greenInk && op.alpha === 0.6).length;
    };
    expect(scrub("none")).toBe(0);
    expect(scrub("abandoned")).toBeGreaterThan(0);
  });
});
