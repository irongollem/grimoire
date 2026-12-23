import { describe, expect, it } from "vitest";
import { countOf, laid, optionsOf, spied, viewAt } from "@/mapwright/lib/ink/land/landDrawKit";
import { drawStamp, mountainBoxes, placeMountains } from "@/mapwright/lib/ink/land/landMountains";
import { WHOLE_LAND, digest } from "@/mapwright/lib/ink/land/landSceneKit";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { Point } from "@/mapwright/public/types";
import { nodeOf } from "@/mapwright/lib/land/nodes";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import { LAND_SHEET } from "@/mapwright/public/land";

const whole = () => spied().draw;
// The land is grown once, here: inside the first test it took 4.6 of the 5 seconds a test gets on CI (23 Dec 2026).
whole();
const stamps = (over: Parameters<typeof spied>[0] = {}) => placeMountains(spied(over).draw);

describe("the mountains of a land", () => {
  it("stand only on land where the ground is high", () => {
    // Bug: stamps scattered by a hash alone, so a range stands in a plain or out at sea.
    const draw = whole();
    const { grid } = draw;
    const list = placeMountains(draw);
    expect(list.length).toBeGreaterThan(60);
    for (const s of list) {
      const i = nodeOf(grid, s.mx, s.my);
      expect(grid.height[i]).toBeGreaterThan(0);
      expect(grid.ridge[i]).toBeGreaterThan(0.14);
      if (s.kind === "mountain") expect(grid.ridge[i]).toBeGreaterThan(0.27);
    }
  });

  it("do not overhang the water: every foot is on land", () => {
    // Bug: a stamp's centre on the shore, so half its foot is drawn out over the sea.
    const draw = whole();
    const { grid } = draw;
    for (const s of placeMountains(draw)) {
      const reach = (0.8 * s.z) / draw.sheet.k;
      for (const [dx, dy] of [[reach, 0], [-reach, 0], [0, reach], [0, -reach]]) {
        expect(grid.height[nodeOf(grid, s.mx + dx, s.my + dy)]).toBeGreaterThan(0);
      }
    }
  });

  it("are none off the sheet, though the view looks past it", () => {
    // Bug: stamps laid in the margin the view shows beyond the land's own rectangle.
    const list = stamps({ view: viewAt(300_000, 0, 320_000) });
    expect(list.length).toBeGreaterThan(5);
    for (const s of list) {
      expect(s.mx).toBeLessThanOrEqual(LAND_SHEET.x1);
      expect(s.mx).toBeGreaterThanOrEqual(LAND_SHEET.x0);
    }
  });

  it("are laid far to near, so a near range covers a far one", () => {
    // Bug: stamps in lattice order, so a mountain behind is drawn over the one in front of it.
    const ys = placeMountains(whole()).map((s) => s.y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
  });

  it("stand where they stood when the view pans or the hand changes", () => {
    // Bug: a hand or a pan that reaches the placement: the same land would then be a different land.
    const at = (draw: ReturnType<typeof whole>) => new Set(placeMountains(draw).map((s) => `${s.mx}:${s.my}`));
    const base = at(spied({ options: optionsOf({ hand: "surveyor" }) }).draw);
    for (const hand of ["quill", "monk"] as const) {
      expect([...at(spied({ options: optionsOf({ hand }) }).draw)].sort()).toEqual([...base].sort());
    }
    const panned = placeMountains(spied({ view: viewAt(40_000, 0, WHOLE_LAND.width - 80_000) }).draw);
    expect(panned.length).toBeGreaterThan(30);
    for (const s of panned) expect(base.has(`${s.mx}:${s.my}`)).toBe(true);
  });

  it("are drawn differently in each hand, and a mountain is a few ops, not a hundred", () => {
    // Bug: the three hands sharing one drawing, or a stamp costing an op per stroke.
    const draw = whole();
    const inks = (hand: "surveyor" | "quill" | "monk") => {
      const d = spied({ options: optionsOf({ hand }) }).draw;
      return digest(laid((sink) => placeMountains(d).forEach((s) => drawStamp(d, sink, s))).ink);
    };
    expect(new Set([inks("surveyor"), inks("quill"), inks("monk")]).size).toBe(3);
    const layers = laid((sink) => placeMountains(draw).forEach((s) => drawStamp(draw, sink, s)));
    expect(layers.ink.length).toBeLessThan(placeMountains(draw).length * 3);
  });

  it("hatch the far flank out to the mountain's own outline, never stopping in the middle of the face", () => {
    // Bug (#1456, M2h): strokes placed by a fixed length, floating inside the right flank.
    const { draw, pen } = spied({ options: optionsOf({ hand: "quill" }) });
    laid((sink) => placeMountains(draw).forEach((s) => drawStamp(draw, sink, s)));
    const pairs = (pts: readonly number[]): Point[] => Array.from({ length: pts.length / 2 }, (_, i): Point => [pts[2 * i], pts[2 * i + 1]]);
    let outline: Point[] = [];
    let hatches = 0;
    for (const call of pen.calls) {
      if (call.stroke.id === "mountain") outline = pairs(call.pts);
      if (call.stroke.id !== "mountain:hatch") continue;
      const [start, end] = pairs(call.pts);
      hatches++;
      expect(nearestOnPolyline(outline, end[0], end[1]).distance).toBeLessThan(0.01);
      // It runs down and to the right, from inside the face.
      expect(start[0]).toBeLessThan(end[0]);
      expect(start[1]).toBeLessThan(end[1]);
    }
    expect(hatches).toBeGreaterThan(100);
  });

  it("are drawn heavier by a dwarf and lighter by an elf", () => {
    // Bug: a culture that changes nothing on the map's mountains.
    const heavy = (culture: "human" | "dwarven" | "elven") => {
      const { draw, pen } = spied({ options: optionsOf({ hand: "surveyor", culture }) });
      laid((sink) => placeMountains(draw).forEach((s) => drawStamp(draw, sink, s)));
      return pen.calls.filter((c) => c.stroke.id === "mountain").reduce((sum, c) => sum + c.stroke.weight, 0) / countOf(pen, "mountain");
    };
    expect(heavy("dwarven")).toBeGreaterThan(heavy("human"));
    expect(heavy("elven")).toBeLessThan(heavy("human"));
  });

  it("wear snow in a winter and on the highest cold ground, and none in a warm summer's low hills", () => {
    // Bug: a snowline read from nothing: caps on every peak in a summer, or none in a winter.
    const caps = (season: "summer" | "winter") => {
      const { draw, pen } = spied({ options: optionsOf({ mood: { ...DEFAULT_MOOD, season } }) });
      laid((sink) => placeMountains(draw).forEach((s) => drawStamp(draw, sink, s)));
      return countOf(pen, "mountain:cap");
    };
    expect(caps("winter")).toBeGreaterThan(caps("summer") + 10);
    expect(caps("summer")).toBeLessThan(placeMountains(whole()).length / 2);
  });

  it("keep the lettering a box to keep clear of, in sheet units", () => {
    // Bug: boxes in metres, which no label would ever meet.
    const draw = whole();
    const boxes = mountainBoxes(draw);
    expect(boxes).toHaveLength(placeMountains(draw).length);
    for (const b of boxes) {
      expect(b.x1).toBeGreaterThan(b.x0);
      expect(b.x1).toBeLessThan(draw.sheet.width + 60);
      expect(b.y0).toBeGreaterThan(-80);
    }
  });

  it("are packed along a ridge: a peak for every few cells of high ground, as the canvas's ranges were", () => {
    // Bug: one cone to a 10 km cell (the first cut: 0.036 a cell, a few lone cones): a ridge reads as a scatter of tents, not a range.
    const draw = whole();
    const { grid } = draw;
    let high = 0;
    for (let i = 0; i < grid.ridge.length; i++) if (grid.height[i] > 0 && grid.ridge[i] > 0.27) high++;
    const peaks = placeMountains(draw).filter((s) => s.kind === "mountain");
    expect(peaks.length / high).toBeGreaterThan(0.1);
  });

  it("overlap their neighbours, and the biggest stand where the ridge is highest", () => {
    // Bug: peaks spaced clear of each other (3 overlaps a peak at the first cut, 11 now), so no range occludes itself; or a ridge-blind size, so a range's edge is as big as its middle.
    const peaks = placeMountains(whole()).filter((s) => s.kind === "mountain");
    let overlaps = 0;
    for (const s of peaks) overlaps += peaks.filter((o) => o !== s && Math.hypot(o.x - s.x, o.y - s.y) < (s.z + o.z) * 0.82).length;
    expect(overlaps / peaks.length).toBeGreaterThan(6);
    const sizes = peaks.map((s) => s.z);
    expect(Math.max(...sizes)).toBeGreaterThan(2 * Math.min(...sizes));
    const byRidge = [...peaks].sort((a, b) => a.ridge - b.ridge);
    const mean = (list: typeof peaks) => list.reduce((sum, s) => sum + s.z, 0) / list.length;
    const third = Math.floor(peaks.length / 3);
    expect(mean(byRidge.slice(-third))).toBeGreaterThan(mean(byRidge.slice(0, third)));
  });

  it("have foothills around them: hills near a range, never on the sea", () => {
    // Bug: hills dropped from the placement (or scattered clear of every range), so a range stands on a bare plain.
    const draw = whole();
    const list = placeMountains(draw);
    const peaks = list.filter((s) => s.kind === "mountain");
    const hills = list.filter((s) => s.kind === "hill");
    expect(hills.length).toBeGreaterThan(peaks.length / 4);
    const near = hills.filter((h) => peaks.some((p) => Math.hypot(p.x - h.x, p.y - h.y) < 3 * p.z));
    expect(near.length / hills.length).toBeGreaterThan(0.7);
  });

  it("only add the smaller peaks of a finer level when the view is near: zooming out keeps the coarse ones where they stood", () => {
    // Bug: a finer level that re-rolls the coarse ones (or is on at every zoom): a zoom would move the mountains already placed.
    const near = new Set(placeMountains(whole()).map((s) => `${s.mx}:${s.my}`));
    const far = placeMountains(spied({ view: viewAt(0, 0, 1_280_000) }).draw);
    expect(far.length).toBeGreaterThan(20);
    expect(far.length).toBeLessThan(near.size / 2);
    for (const s of far) expect(near.has(`${s.mx}:${s.my}`)).toBe(true);
  });
});
