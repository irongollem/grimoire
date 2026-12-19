/*
 * The walls as a generated town has them: gate pins, and a gate for every road that crosses (#1456).
 */

import { describe, expect, it, vi } from "vitest";
import { generateTown, townOnGround } from "@/mapwright/lib/town/generate";
import { segmentHit } from "@/mapwright/lib/town/geom";
import { testGround } from "@/mapwright/lib/town/testGround";
import { type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

/** The pin's own gate on whichever wall of the model has it. */
function gateAt(model: TownModel, id: string) {
  return model.walls.flatMap((w) => w.gates).find((g) => g.pin === id);
}

describe("a gate pin", { timeout: 60_000 }, () => {
  const base: TownRecipe = {
    seed: 1456,
    strokes: [],
    pins: [],
    population: 20000,
    order: null,
    sprawl: 0.5,
    fortification: 0.5,
    greenery: 0.5,
    locks: [],
  };

  it.each([1456, 42])(
    "has the gate at the pin and the wall through it, in the ring it is near (seed %i)",
    (seed) => {
      // Bug: the gate left on the wall a long way off the pin, or only the outermost ring honoured.
      const plain = townOnGround({ ...base, seed }, testGround());
      const ring = plain.walls[0];
      // A point 60 m outside the inner ring, which is far from the outer one.
      const [x, y] = ring.runs[0][Math.floor(ring.runs[0].length / 3)];
      const length = Math.sqrt(
        (x - plain.centre[0]) ** 2 + (y - plain.centre[1]) ** 2,
      );
      const pin = {
        id: "g1",
        kind: "gate" as const,
        x: x + ((x - plain.centre[0]) / length) * 60,
        y: y + ((y - plain.centre[1]) / length) * 60,
      };
      const model = townOnGround({ ...base, seed, pins: [pin] }, testGround());
      const gate = gateAt(model, "g1");
      expect(gate?.at).toEqual([pin.x, pin.y]);
      const holder = model.walls.find((w) =>
        w.gates.some((g) => g.pin === "g1"),
      );
      expect(holder?.ring).toBe(0);
      expect(holder?.runs.flat()).toContainEqual([pin.x, pin.y]);
      expect(model.notes.filter((n) => n.kind === "gate-unmet")).toEqual([]);
    },
  );

  it("is noted when it stands in water, off the sheet, or in a town with no wall", () => {
    // Bug: a constraint that cannot be kept vanishing silently.
    const river = testGround({ river: { y: 0, halfWidth: 10 } });
    const inWater = townOnGround(
      { ...base, pins: [{ id: "w", kind: "gate", x: 0, y: 0 }] },
      river,
    );
    expect(inWater.notes).toContainEqual({ kind: "gate-unmet", ref: "w" });
    const off = townOnGround(
      { ...base, pins: [{ id: "o", kind: "gate", x: 5000, y: 0 }] },
      testGround(),
    );
    expect(off.notes).toContainEqual({ kind: "gate-unmet", ref: "o" });
    const bare = townOnGround(
      {
        ...base,
        fortification: 0,
        pins: [{ id: "n", kind: "gate", x: 150, y: 0 }],
      },
      testGround(),
    );
    expect(bare.notes).toContainEqual({ kind: "gate-unmet", ref: "n" });
    expect(bare.walls).toEqual([]);
  });
});

describe("the walls of a whole town", { timeout: 60_000 }, () => {
  const MODEL_SEEDS = [7, 31];
  const recipe = (seed: number): TownRecipe => ({
    seed,
    strokes: [],
    pins: [],
    population: 20000,
    order: null,
    sprawl: 0.5,
    fortification: 1,
    greenery: 0.5,
    locks: [],
  });
  const models = new Map<number, TownModel>();
  const modelOf = (seed: number) => {
    const known = models.get(seed);
    if (known) return known;
    const made = generateTown(recipe(seed));
    models.set(seed, made);
    return made;
  };

  it.each(MODEL_SEEDS)(
    "has a gate wherever a road but a bridge crosses a wall (seed %i)",
    (seed) => {
      // Bug: a spur or a street driving through a wall with no gate.
      const model = modelOf(seed);
      const bare: string[] = [];
      for (const wall of model.walls) {
        const segments = wall.runs.flatMap((run) =>
          run.slice(1).map((b, i): [Point, Point] => [run[i], b]),
        );
        for (const r of model.roads.filter((x) => x.kind !== "bridge")) {
          for (let i = 1; i < r.points.length; i++) {
            for (const [a, b] of segments) {
              const t = segmentHit(r.points[i - 1], r.points[i], a, b);
              if (t === null) continue;
              const at = [
                r.points[i - 1][0] + (r.points[i][0] - r.points[i - 1][0]) * t,
                r.points[i - 1][1] + (r.points[i][1] - r.points[i - 1][1]) * t,
              ];
              if (
                !wall.gates.some(
                  (g) => Math.hypot(g.at[0] - at[0], g.at[1] - at[1]) <= 12,
                )
              )
                bare.push(`${wall.id}:${r.id}`);
            }
          }
        }
      }
      expect(bare).toEqual([]);
    },
  );

  it.each(MODEL_SEEDS)(
    "runs round every landmark, never through one (seed %i)",
    (seed) => {
      // Bug: a wall cutting through a mill, a motte or a keep.
      const model = modelOf(seed);
      const inside: string[] = [];
      for (const wall of model.walls) {
        for (const run of wall.runs) {
          for (let i = 1; i < run.length; i++) {
            for (let k = 0; k <= 4; k++) {
              const p = [
                run[i - 1][0] + ((run[i][0] - run[i - 1][0]) * k) / 4,
                run[i - 1][1] + ((run[i][1] - run[i - 1][1]) * k) / 4,
              ];
              for (const mark of model.landmarks) {
                if (
                  Math.hypot(p[0] - mark.at[0], p[1] - mark.at[1]) < mark.radius
                )
                  inside.push(`${wall.id}:${mark.id}`);
              }
            }
          }
        }
      }
      expect(inside).toEqual([]);
    },
  );

  it.each(MODEL_SEEDS)(
    "ends a broken run at the water's edge (seed %i)",
    (seed) => {
      // Bug: a wall stopping 5 to 41 m short of the river or the sea.
      const model = modelOf(seed);
      const gaps: number[] = [];
      const wet = (x: number, y: number) =>
        Math.min(
          ...model.water.flatMap((w) =>
            w.banks.flatMap((bank) =>
              bank.map(([bx, by]) => Math.hypot(bx - x, by - y)),
            ),
          ),
        );
      for (const wall of model.walls) {
        for (const run of wall.runs) {
          if (
            run[0][0] === run[run.length - 1][0] &&
            run[0][1] === run[run.length - 1][1]
          )
            continue;
          for (const end of [run[0], run[run.length - 1]]) {
            const near = wet(end[0], end[1]);
            // A run that stops for a landmark on the bank is not stopping for the water.
            const byMark = model.landmarks.some(
              (m) =>
                Math.hypot(end[0] - m.at[0], end[1] - m.at[1]) < m.radius + 40,
            );
            if (near < 60 && !byMark) gaps.push(near);
          }
        }
      }
      // Bank points are a few metres apart, so the nearest one is within a couple of metres of the true edge.
      expect(gaps.filter((g) => g > 12)).toEqual([]);
    },
  );
});
