import { describe, expect, it } from "vitest";
import { laid, optionsOf, spied, viewAt } from "@/mapwright/lib/ink/land/landDrawKit";
import { digest } from "@/mapwright/lib/ink/land/landSceneKit";
import { CLEARING, CANVAS_UNIT, tierAt } from "@/mapwright/lib/ink/land/landStampKit";
import { drawTreeRow, placeTrees } from "@/mapwright/lib/ink/land/landTrees";
import { landAt } from "@/mapwright/lib/land/eras";
import { nodeOf } from "@/mapwright/lib/land/nodes";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";

const whole = () => spied().draw;
const trees = (draw = whole()) => placeTrees(draw).flatMap((row) => row.trees);

describe("the woods of a land", () => {
  it("stand where the cover says wood, and the lone trees only in the open", () => {
    // Bug: crowns scattered over the whole land, or a wood grown on a plain.
    const draw = whole();
    const { grid } = draw.model;
    const list = trees(draw);
    expect(list.length).toBeGreaterThan(500);
    for (const t of list) {
      const i = nodeOf(grid, t.mx, t.my);
      expect(grid.height[i]).toBeGreaterThan(0);
      if (t.lone) expect(grid.cover[i]).toBe(0);
      else expect(grid.cover[i]).toBeGreaterThan(0);
    }
    expect(list.some((t) => t.lone)).toBe(false);
  });

  it("come with the near view: lone trees stand in the open only when the view is close", () => {
    // Bug: lone trees at the whole land, where each would be a speck and the count a thousand.
    const near = spied({ view: viewAt(-120_000, 20_000, 60_000) }).draw;
    expect(trees(near).some((t) => t.lone)).toBe(true);
    expect(trees(near).some((t) => !t.lone)).toBe(true);
    // Lone trees are the few: only the finest level's spots are let stand alone, never a crowd of them.
    const lone = trees(near).filter((t) => t.lone);
    expect(lone.length).toBeLessThan(trees(near).length / 4);
  });

  it("keep clear of the ground round a place that exists at the year", () => {
    // Bug: a wood grown over a city's own fields and streets.
    const draw = whole();
    const era = landAt(draw.model, draw.growth);
    for (const t of trees(draw)) {
      for (const s of era.settlements) {
        const reach = CLEARING[tierAt(s, draw.growth)] * CANVAS_UNIT;
        expect(Math.hypot(t.mx - s.x, t.my - s.y)).toBeGreaterThanOrEqual(reach);
      }
    }
  });

  it("are not drawn round a place that is not yet founded", () => {
    // Bug: a clearing from the fullest land, so a young land is cleared where nothing stands.
    const early = trees(spied({ growth: 0.02 }).draw).length;
    const late = trees(spied({ growth: 1 }).draw).length;
    expect(early).toBeGreaterThan(late);
  });

  it("are laid in rows far to near, and a row is a few ops however many crowns it has", () => {
    // Bug: an op per crown (the land's whole forest as thousands of ops), or rows out of order.
    const draw = whole();
    const rows = placeTrees(draw);
    const rowIds = rows.map((r) => r.row);
    expect(rowIds).toEqual([...rowIds].sort((a, b) => a - b));
    const layers = laid((sink) => rows.forEach((row) => drawTreeRow(draw, sink, row)));
    expect(layers.ink.length + layers.wash.length).toBeLessThan(trees(draw).length / 3);
  });

  it("are the same ink under every paint, and only their wash differs", () => {
    // Bug: a crown whose fill is laid in the ink layer, so a paint change redraws (or loses) the lines.
    const inks = (paint: "watercolour" | "flat" | "ink") => {
      const d = spied({ options: optionsOf({ paint }) }).draw;
      const layers = laid((sink) => placeTrees(d).forEach((row) => drawTreeRow(d, sink, row)));
      return { ink: digest(layers.ink), washes: layers.wash.length };
    };
    expect(inks("watercolour").ink).toBe(inks("flat").ink);
    expect(inks("flat").ink).toBe(inks("ink").ink);
    expect(inks("flat").washes).toBeGreaterThan(0);
    expect(inks("ink").washes).toBe(0);
  });

  it("go pale in a winter and keep their lines", () => {
    // Bug: a season that does not reach the woods.
    const fills = (season: "summer" | "winter") => {
      const d = spied({ options: optionsOf({ mood: { ...DEFAULT_MOOD, season } }) }).draw;
      const layers = laid((sink) => placeTrees(d).forEach((row) => drawTreeRow(d, sink, row)));
      const lit = layers.wash.flatMap((op) => (op.t === "fill" ? [op.rgb[0] + op.rgb[1] + op.rgb[2]] : []));
      return lit.reduce((a, b) => a + b, 0) / lit.length;
    };
    expect(fills("winter")).toBeGreaterThan(fills("summer") + 30);
  });
});
