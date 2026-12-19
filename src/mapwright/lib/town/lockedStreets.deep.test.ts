/*
 * A locked block keeps its streets and their names when it is carried under other land (#1456).
 */

import { describe, expect, it, vi } from "vitest";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { lockBlock } from "@/mapwright/lib/town/locks";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { townAt } from "@/mapwright/lib/town/view";
import { NEVER, type TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";
import { recipe } from "@/mapwright/lib/town/lockTestKit";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

describe("a lock keeps the streets it was drawn with", { timeout: 60_000 }, () => {
  // Bug: served.ts dated a locked street from the way back to a great road and from the houses outside the
  // ring, so a lock carried under another land drew its streets late, early or never, and lost the street's name.
  const POPULATIONS = [90, 600, 2800, 20000];
  const key = (a: Point, b: Point) => [a.join(), b.join()].sort().join(" ");

  /** The segments drawn at a moment whose middle is inside the ring, not on its edge, which belongs to the town. */
  function drawnIn(model: TownModel, t: number, ring: Point[]): string[] {
    const out: string[] = [];
    for (const road of townAt(model, t).roads) {
      for (let i = 0; i + 1 < road.points.length; i++) {
        const [a, b] = [road.points[i], road.points[i + 1]];
        const [x, y] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (pointInRing(ring, x, y) && nearestOnPolyline([...ring, ring[0]], x, y).distance > 1) out.push(key(a, b));
      }
    }
    return out.sort();
  }

  /** The street names shown at a moment, for the streets the lock names. */
  const streetsShown = (model: TownModel, t: number, ids: string[]) =>
    townAt(model, t)
      .labels.filter((l) => ids.includes(l.id))
      .map((l) => `${l.id}=${l.texts.map((x) => x.text).join("/")}`)
      .sort();

  const SEA = { sea: { bearing: 0, distance: 150 } };
  const FAR_SEA = { sea: { bearing: 2, distance: 400 } };
  // Each case was found failing by sweeping seeds, land and the blocks locked: the lock is the `at`th share of
  // the model's blocks, in the order the model lists them.
  it.each([
    ["seed 5, a sea to the west: a street that goes missing", 5, FAR_SEA, 0.95, "all"],
    ["seed 6, the sea at 150 m: a whole stretch missing at a city", 6, SEA, 0.33, "lasting"],
  ] as const)("draws a locked block's streets and street names as the source did (%s)", (_name, seed, land, at, which) => {
    const source = townFor(recipe({ seed, population: 2800 }));
    const list = which === "all" ? source.blocks : source.blocks.filter((b) => b.gone >= NEVER);
    const lock = lockBlock(source, list[Math.floor(list.length * at)].id);
    const model = townFor(recipe({ seed, population: 2800, land, locks: [lock] }));
    const streets = Object.keys(lock.names).filter((id) => id.startsWith("street:"));
    for (const souls of POPULATIONS) {
      const t = bornForPopulation(souls);
      expect({ souls, drawn: drawnIn(model, t, lock.ring) }).toEqual({ souls, drawn: drawnIn(source, t, lock.ring) });
      expect({ souls, names: streetsShown(model, t, streets) }).toEqual({ souls, names: streetsShown(source, t, streets) });
    }
  });
});
