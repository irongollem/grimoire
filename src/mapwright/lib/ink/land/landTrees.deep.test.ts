import { describe, expect, it } from "vitest";
import { laid, optionsOf, spied, viewAt } from "@/mapwright/lib/ink/land/landDrawKit";
import { digest } from "@/mapwright/lib/ink/land/landSceneKit";
import { CLEARING, CANVAS_UNIT, tierAt } from "@/mapwright/lib/ink/land/landStampKit";
import { CROWNS, drawTreeRow, placeTrees } from "@/mapwright/lib/ink/land/landTrees";
import { landAt } from "@/mapwright/lib/land/eras";
import { nodeOf } from "@/mapwright/lib/land/nodes";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";

const whole = () => spied().draw;
const trees = (draw = whole()) => placeTrees(draw).flatMap((row) => row.trees);

describe("the woods of a land", () => {
  it("stand where the cover says wood, and the lone trees only in the open", () => {
    // Bug: crowns scattered over the whole land, or a wood grown on a plain.
    const draw = whole();
    const { grid } = draw;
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

  it("have crowns of five to seven lobes, no two alike", () => {
    // Bug: plain circles for crowns, or one flower shape stamped over a whole wood.
    for (const crown of CROWNS) {
      const reach = Array.from({ length: crown.length / 2 }, (_, i) => Math.sqrt(crown[2 * i] * crown[2 * i] + crown[2 * i + 1] * crown[2 * i + 1]));
      const notches = reach.filter((r) => r < 0.85).length;
      expect(notches).toBeGreaterThanOrEqual(5);
      expect(notches).toBeLessThanOrEqual(7);
    }
    expect(new Set(CROWNS.map((c) => c.map((v) => v.toFixed(3)).join())).size).toBe(CROWNS.length);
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

  it("are thick: a wood of many small crowns, not a few blotches, and a finer level only adds", () => {
    // Bug: one crown to a 4.6 km cell (2,031 of them on this land, the thin first cut): a wood reads as scattered dots.
    const list = trees();
    expect(list.length).toBeGreaterThan(5_000);
    const far = new Set(trees(spied({ view: viewAt(0, 0, 1_280_000) }).draw).map((t) => `${t.mx}:${t.my}`));
    const here = new Set(list.map((t) => `${t.mx}:${t.my}`));
    expect(far.size).toBeGreaterThan(100);
    for (const key of far) expect(here.has(key)).toBe(true);
  });

  it("leave a region's hamlets and fields their ground, and only the ones the year has reached", () => {
    // Bug: trees clear only round the base land's places, so a forest sea at region zoom buries every hamlet's fields.
    const view = viewAt(-120_000, 20_000, 60_000);
    const open = trees(spied({ view }).draw);
    const wood = open.filter((t) => !t.lone);
    expect(wood.length).toBeGreaterThan(300);
    const [a, b] = [wood[40], wood[200]];
    const hamlet = { id: "h", x: a.mx, y: a.my, tier: 0, born: 0.2, site: "plain", name: "H", realm: -1 } as const;
    const corner = (x: number, y: number): [number, number] => [x, y];
    const plot = { of: "h", kind: "tilled" as const, born: 0.2, ring: [corner(b.mx - 600, b.my - 400), corner(b.mx + 600, b.my - 400), corner(b.mx + 600, b.my + 400), corner(b.mx - 600, b.my + 400)] };
    const model = spied().draw.model;
    const detail = { grid: model.grid, hamlets: [hamlet], tracks: [], fields: [plot] };
    const clear = trees(spied({ view, detail: { ...detail, hamlets: [{ ...hamlet }], fields: [{ ...plot, ring: [...plot.ring] }] } }).draw);
    const reach = 1_500;
    expect(clear.length).toBeLessThan(open.length);
    expect(clear.some((t) => Math.hypot(t.mx - a.mx, t.my - a.my) < reach)).toBe(false);
    expect(clear.some((t) => Math.abs(t.mx - b.mx) < 600 && Math.abs(t.my - b.my) < 400)).toBe(false);
    expect(open.some((t) => Math.abs(t.mx - b.mx) < 600 && Math.abs(t.my - b.my) < 400)).toBe(true);
    // A hamlet founded after the year has not cleared anything yet.
    const early = trees(spied({ view, growth: 0.1, detail: { ...detail, hamlets: [{ ...hamlet }], fields: [{ ...plot, ring: [...plot.ring] }] } }).draw);
    expect(early.some((t) => Math.hypot(t.mx - a.mx, t.my - a.my) < reach)).toBe(true);
  });
});
