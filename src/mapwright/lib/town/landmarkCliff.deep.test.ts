/*
 * A keep and the cliff the DM paints (#1456): the keep stands on the crest it is painted across, and paint that does not
 * touch it moves nothing.
 */

import { describe, expect, it, vi } from "vitest";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { cliffEdges } from "@/mapwright/lib/strokes";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const recipe = (over: Partial<TownRecipe> = {}): TownRecipe => ({
  seed: 1456,
  strokes: [],
  pins: [],
  population: 1000,
  order: null,
  sprawl: 0.5,
  fortification: 0,
  greenery: 0.5,
  locks: [],
  ...over,
});

describe("a keep on a painted cliff", { timeout: 60_000 }, () => {
  const whole = (seed: number, strokes: Stroke<TownStrokeKind>[] = []) => townFor(recipe({ seed, strokes, population: 2600, fortification: 0.5 }));
  /** A straight cliff 140 m long across the spot where the unpainted town's keep stands, turned `turn` quarters, its crest line, and the model. */
  function cliffTown(seed: number, turn: number) {
    const keep = whole(seed).landmarks.find((l) => l.kind === "keep");
    if (!keep) throw new Error("no keep to paint a cliff over");
    const [kx, ky] = keep.at;
    const [dx, dy] = [[70, 0], [0, 70], [-70, 0], [0, -70]][turn];
    const mark: Stroke<TownStrokeKind> = {
      id: "c",
      kind: "cliff",
      radius: 40,
      paths: [[[Math.round(kx - dx), Math.round(ky - dy)], [Math.round(kx + dx), Math.round(ky + dy)]]],
    };
    return { mark, model: whole(seed, [mark]), crest: cliffEdges([mark])[0].points as Point[] };
  }

  it("stands within 35 m of the crest, on its high side, with its buildings off the face", () => {
    // Bug: the keep picking the highest of forty random spots and never noticing the cliff the DM painted over it,
    // so the castle sits on a plain beside it (measured 51 to 450 m from the crest); or standing on the face.
    // A keep stands where the unpainted town put it unless the paint reaches it (#1456: a stroke moves nothing beyond its
    // reach), so the cliff is painted across that spot. It also clears the ground round it, which a full 50 m disc cannot fit beside.
    const bad: string[] = [];
    let tried = 0;
    for (const seed of [7, 13]) {
      for (const turn of [0, 2]) {
        const { model, crest } = cliffTown(seed, turn);
        const keep = model.landmarks.find((l) => l.kind === "keep");
        if (!keep) {
          bad.push(`${seed}: no keep`);
          continue;
        }
        tried++;
        const gap = nearestOnPolyline(crest, keep.at[0], keep.at[1]).distance;
        if (gap > 35) bad.push(`${seed} turn ${turn}: ${gap.toFixed(0)} m from the crest`);
        // The crest is straight here: one side of its chord is the face, and the donjon stays off it.
        const [a, b] = [crest[0], crest[crest.length - 1]];
        const side = ([x, y]: Point) => Math.sign((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]));
        const donjon = keep.stages[keep.stages.length - 1].parts.find((p) => p.role === "donjon");
        for (const p of donjon?.ring ?? []) if (side(p) !== side(keep.at)) bad.push(`${seed} turn ${turn}: donjon over the crest`);
      }
    }
    expect(bad).toEqual([]);
    expect(tried).toBe(4);
  });

  // Only the cases that fail with the footprint guard removed: water at any gap and clear at 50 m passed either way.
  it.each([
    ["clear", 20],
    ["cliff", 20],
  ] as const)("keeps the keep exactly where it stands when a %s stroke stops %i m short of it", (kind, gap) => {
    // Bug: the keep re-sited, or gone, because it lay in the seam band (stroke radius + 100 m, a cliff's 3r + 100) round
    // a stroke that does not cover it. Maintainer rule: paint moves nothing it does not touch.
    const bad: string[] = [];
    for (const seed of [13]) {
      const keep = whole(seed).landmarks.find((l) => l.kind === "keep");
      if (!keep) throw new Error("no keep");
      const [kx, ky] = keep.at;
      // The stroke's edge stands `gap` metres off the keep's whole footprint (buildings and curtain), on its +y side.
      const reach = Math.max(...keep.stages.flatMap((st) => [...st.parts.flatMap((part) => part.ring), ...(st.enclosure?.ring ?? [])].map((q) => q[1] - ky)));
      const d = Math.max(0, reach) + 40 + gap;
      const mark: Stroke<TownStrokeKind> = { id: "s", kind, radius: 40, paths: [[[Math.round(kx - 70), Math.round(ky + d)], [Math.round(kx + 70), Math.round(ky + d)]]] };
      const painted = whole(seed, [mark]).landmarks.find((l) => l.kind === "keep");
      if (!painted) bad.push(`${seed}: keep gone`);
      else if (JSON.stringify([painted.at, painted.stages]) !== JSON.stringify([keep.at, keep.stages])) bad.push(`${seed}: keep moved`);
    }
    expect(bad).toEqual([]);
  });

});
