import { describe, expect, it } from "vitest";
import { countOf, laid, optionsOf, spied, viewAt } from "@/mapwright/lib/ink/land/landDrawKit";
import { drawStamp, mountainBoxes, placeMountains } from "@/mapwright/lib/ink/land/landMountains";
import { WHOLE_LAND, digest } from "@/mapwright/lib/ink/land/landSceneKit";
import { nodeOf } from "@/mapwright/lib/land/nodes";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import { LAND_SHEET } from "@/mapwright/public/land";

const whole = () => spied().draw;
const stamps = (over: Parameters<typeof spied>[0] = {}) => placeMountains(spied(over).draw);

describe("the mountains of a land", () => {
  it("stand only on land where the ground is high", () => {
    // Bug: stamps scattered by a hash alone, so a range stands in a plain or out at sea.
    const draw = whole();
    const { grid } = draw.model;
    const list = placeMountains(draw);
    expect(list.length).toBeGreaterThan(60);
    for (const s of list) {
      const i = nodeOf(grid, s.mx, s.my);
      expect(grid.height[i]).toBeGreaterThan(0);
      expect(grid.ridge[i]).toBeGreaterThan(0.17);
      if (s.kind === "mountain") expect(grid.ridge[i]).toBeGreaterThan(0.34);
    }
  });

  it("do not overhang the water: every foot is on land", () => {
    // Bug: a stamp's centre on the shore, so half its foot is drawn out over the sea.
    const draw = whole();
    const { grid } = draw.model;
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
});
