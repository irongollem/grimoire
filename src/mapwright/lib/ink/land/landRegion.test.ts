import { describe, expect, it } from "vitest";
import { countOf, laid, optionsOf, spied, viewAt } from "@/mapwright/lib/ink/land/landDrawKit";
import { drawSettlements } from "@/mapwright/lib/ink/land/landSettlements";
import { drawFields, drawHamlets, drawTracks, hamletBoxes, hamletFalls } from "@/mapwright/lib/ink/land/landRegion";
import { testLand } from "@/mapwright/lib/ink/land/landSceneKit";
import type { LandSceneDetail } from "@/mapwright/lib/ink/land/landTypes";
import { landDetail } from "@/mapwright/lib/land/detail";
import { FRAME_WIDTH } from "@/mapwright/lib/land/detailParams";
import { rolledLand } from "@/mapwright/lib/land/landKit";
import type { LandField, LandRoad, LandSettlement } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

const model = testLand();
/** A point of dry flat land near the middle: found by reading the grid, so the test does not guess the world. */
const dry = ((): Point => {
  const { grid } = model;
  for (let r = Math.floor(grid.rows / 2); r < grid.rows; r++) {
    for (let c = Math.floor(grid.cols / 2); c < grid.cols - 20; c++) {
      const ok = [0, 6, 12].every((d) => grid.height[r * grid.cols + c + d] > 50 && grid.ridge[r * grid.cols + c + d] < 0.1);
      if (ok) return [(grid.ix0 + c) * grid.step, (grid.iy0 + r) * grid.step];
    }
  }
  throw new Error("no dry land");
})();
const [hx, hy] = dry;

const hamlet = (born: number): LandSettlement => ({ id: "h", x: hx, y: hy, tier: 0, born, site: "plain", name: "Hamlet", realm: -1 });
const detailOf = (over: Partial<LandSceneDetail>): LandSceneDetail => ({ grid: model.grid, hamlets: [], tracks: [], fields: [], ...over });
const near = (width: number) => viewAt(hx, hy, width);
const field = (kind: LandField["kind"], born = 0.2, [x, y] = dry): LandField => ({ of: "h", kind, born, ring: [[x - 400, y - 250], [x + 400, y - 250], [x + 400, y + 250], [x - 400, y + 250]] });

describe("the region's hamlets", () => {
  it("are drawn only when the region has them, and only from the year they are founded", () => {
    // Bug: hamlets invented on a land the region made none for, or shown before they are founded.
    const calls = (detail: LandSceneDetail | undefined, growth: number) => {
      const d = spied({ view: near(40_000), detail, growth });
      laid((sink) => drawHamlets(d.draw, sink));
      return countOf(d.pen, "house");
    };
    expect(calls(undefined, 1)).toBe(0);
    expect(calls(detailOf({}), 1)).toBe(0);
    expect(calls(detailOf({ hamlets: [hamlet(0.5)] }), 0.4)).toBe(0);
    expect(calls(detailOf({ hamlets: [hamlet(0.5)] }), 0.5)).toBeGreaterThanOrEqual(2);
    expect(calls(detailOf({ hamlets: [hamlet(0.5)] }), 1)).toBeLessThanOrEqual(4);
  });

  it("grow as the view narrows, so none arrives at full size", () => {
    // Bug: a hamlet at full size the moment the region lists it, which pops at every zoom.
    const width = (view: number) => {
      const [box] = hamletBoxes(spied({ view: near(view), detail: detailOf({ hamlets: [hamlet(0.2)] }) }).draw);
      return box.x1 - box.x0;
    };
    expect(width(150_000)).toBeLessThan(width(90_000));
    expect(width(90_000)).toBeLessThan(width(50_000));
    expect(width(30_000)).toBe(width(20_000));
  });
});

describe("the region's hamlets under decline", () => {
  const many = Array.from({ length: 24 }, (_, i): LandSettlement => ({ ...hamlet(0.2), id: `h${i}`, x: hx + i * 90, y: hy + (i % 3) * 70 }));
  const lay = (decline: "none" | "waning" | "abandoned", cause?: "frost") => {
    const bare = { ...model, settlements: [], passes: [], ruins: [] };
    const d = spied({ model: bare, view: near(30_000), detail: detailOf({ hamlets: many }), options: optionsOf({ decline, cause }) });
    const ops = laid((sink) => drawSettlements(d.draw, sink));
    return { d, ops };
  };

  it("fall by their id: more of them at each step, none standing as houses and ruin at once", () => {
    // Bug: a decline that ruins the towns and leaves every hamlet of a close region standing and lit.
    const none = lay("none").d;
    const waning = lay("waning").d;
    const gone = lay("abandoned").d;
    expect(countOf(none.pen, "ruin")).toBe(0);
    expect(countOf(gone.pen, "ruin")).toBeGreaterThan(countOf(waning.pen, "ruin"));
    expect(countOf(gone.pen, "ruin")).toBe(many.filter((h) => hamletFalls(gone.draw, h)).length);
    expect(countOf(gone.pen, "ruin")).toBeGreaterThan(12);
    expect(countOf(gone.pen, "house")).toBeLessThan(countOf(none.pen, "house"));
    for (const h of many) if (hamletFalls(waning.draw, h)) expect(hamletFalls(gone.draw, h)).toBe(true);
  });

  it("are drifted over under frost, and only under frost", () => {
    // Bug: snow laid on a plain decline's ruins, or none on a frost one's.
    const discs = (cause?: "frost") => lay("abandoned", cause).ops.ink?.filter((op) => op.t === "discs").length ?? 0;
    expect(discs("frost")).toBeGreaterThan(discs());
  });
});

describe("the region's fields", () => {
  const fields = (kind: LandField["kind"], view: number, extra: LandField[] = []) => {
    const d = spied({ view: near(view), detail: detailOf({ fields: [field(kind), ...extra] }) });
    const layers = laid((sink) => drawFields(d.draw, sink));
    return { ...d, layers };
  };

  it("are tilled with furrows and pasture without, each outlined", () => {
    // Bug: tilled and pasture drawn alike, so a field says nothing about what it is.
    const tilled = fields("tilled", 20_000);
    expect(countOf(tilled.pen, "field")).toBe(1);
    expect(countOf(tilled.pen, "furrow")).toBe(4);
    const pasture = fields("pasture", 20_000);
    expect(countOf(pasture.pen, "furrow")).toBe(0);
    expect(pasture.layers.ink.some((op) => op.t === "discs")).toBe(true);
  });

  it("are left out whole when they would run into the sea", () => {
    // Bug: a field half in the water, drawn as a patch of crops on the waves. The coast is one with open sea beyond it:
    // a strait a node wide has land on its far side, which the field's corners would reach.
    const coast = (() => {
      const { grid } = model;
      for (let i = 0; i < grid.cols * grid.rows; i++) {
        if (grid.height[i] > 0 && [1, 2, 3, 4, 5].every((d) => grid.height[i + d] <= 0) && (i % grid.cols) > 5 && (i % grid.cols) < grid.cols - 8) return [(grid.ix0 + (i % grid.cols)) * grid.step, (grid.iy0 + Math.floor(i / grid.cols)) * grid.step] as Point;
      }
      throw new Error("no coast");
    })();
    const out = spied({ view: viewAt(coast[0], coast[1], 20_000), detail: detailOf({ fields: [{ ...field("tilled", 0.2, coast), ring: [[coast[0] - 3000, coast[1] - 250], [coast[0] + 9000, coast[1] - 250], [coast[0] + 9000, coast[1] + 250], [coast[0] - 3000, coast[1] + 250]] }] }) });
    laid((sink) => drawFields(out.draw, sink));
    expect(countOf(out.pen, "field")).toBe(0);
  });

  it("are drawn big enough to read on the widest view that has them, about the place that works them", () => {
    // Bug: a patch of 500 metres drawn at its true size on a view 169 km across: a three pixel speck, so frame 08's
    // tilled land is not on the sheet at all.
    const across = (view: number) => {
      const pts = fields("tilled", view).pen.calls.find((c) => c.stroke.id === "field")?.pts ?? [];
      const xs = pts.filter((_, i) => i % 2 === 0);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(across(FRAME_WIDTH)).toBeGreaterThan(15);
    // The ring is moved away from its place along with its size, so it does not bury the houses it belongs to.
    expect(across(FRAME_WIDTH)).toBeLessThan(120);
    // Closer in, the patch is as big as it truly is, and no bigger: it grows with the zoom from there.
    expect(across(20_000)).toBeGreaterThan(across(30_000));
  });

  it("are shown only from the year they are first worked, and thin in as the view narrows", () => {
    // Bug: tilled land before its village, or a field at full ink at the widest view that lists one.
    const early = spied({ view: near(20_000), growth: 0.1, detail: detailOf({ fields: [field("tilled", 0.4)] }) });
    laid((sink) => drawFields(early.draw, sink));
    expect(countOf(early.pen, "field")).toBe(0);
    const alpha = (view: number) => fields("tilled", view).pen.calls.find((c) => c.stroke.id === "field")?.stroke.alpha ?? 0;
    expect(alpha(175_000)).toBeLessThan(alpha(172_000));
    expect(alpha(172_000)).toBeLessThan(alpha(FRAME_WIDTH));
    expect(alpha(FRAME_WIDTH)).toBeCloseTo(alpha(20_000), 6);
  });
});

describe("the region's tracks", () => {
  const track = (born: number): LandRoad => ({ id: "t", points: [[hx, hy], [hx + 3000, hy + 500], [hx + 6000, hy]], cls: 0, born, since: [born, born, born], from: "h", to: "s" });
  const alphaAt = (view: number, growth = 1) => {
    const d = spied({ view: near(view), growth, detail: detailOf({ tracks: [track(0.3)] }) });
    laid((sink) => drawTracks(d.draw, sink));
    return d.pen.calls.find((c) => c.stroke.id === "track")?.stroke.alpha ?? 0;
  };

  it("are dotted lines that come in with the view and exist from their year", () => {
    // Bug: a track at full ink where the region first lists it, or one drawn before it is founded.
    expect(alphaAt(175_000)).toBeLessThan(alphaAt(172_000));
    expect(alphaAt(172_000)).toBeLessThan(alphaAt(FRAME_WIDTH));
    expect(alphaAt(FRAME_WIDTH)).toBeCloseTo(alphaAt(100_000), 6);
    expect(alphaAt(FRAME_WIDTH)).toBeGreaterThan(0);
    expect(alphaAt(40_000, 0.2)).toBe(0);
    expect(alphaAt(40_000, 0.3)).toBeGreaterThan(0);
  });
});

describe("a region made by the generator", () => {
  it("draws its hamlets, tracks and fields, and the same land at the whole view draws none", () => {
    // Bug: the drawing and the region's lists disagreeing about what they pass each other.
    const recipe = rolledLand();
    const view = viewAt(hx, hy, 50_000);
    const detail = landDetail(model, recipe, view);
    expect(detail.hamlets.length + detail.fields.length).toBeGreaterThan(0);
    const d = spied({ view, detail });
    laid((sink) => {
      drawFields(d.draw, sink);
      drawTracks(d.draw, sink);
      drawHamlets(d.draw, sink);
    });
    expect(countOf(d.pen, "house") + countOf(d.pen, "field") + countOf(d.pen, "track")).toBeGreaterThan(0);
    const all = spied({ detail: landDetail(model, recipe, viewAt(0, 0, 640_000)) });
    laid((sink) => {
      drawFields(all.draw, sink);
      drawTracks(all.draw, sink);
      drawHamlets(all.draw, sink);
    });
    expect(all.pen.calls).toHaveLength(0);
  });
});
