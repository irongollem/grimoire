import { describe, expect, it } from "vitest";
import { fortRuined, hatchOps, hatchStrokes, fortOps, type HatchStroke } from "@/mapwright/lib/ink/land/landHistory";
import { landLabels, symbolsOf } from "@/mapwright/lib/ink/land/landLabels";
import { fortCandidates, landCandidates } from "@/mapwright/lib/ink/land/landLabelCandidates";
import { borderOps } from "@/mapwright/lib/ink/land/landLines";
import { realmShapes } from "@/mapwright/lib/ink/land/landRealmShape";
import { landDrawOf } from "@/mapwright/lib/ink/land/landScene";
import { WHOLE_LAND, landInput, landOptions, testLand } from "@/mapwright/lib/ink/land/landSceneKit";
import { fortBox, fortsShown, placeForts } from "@/mapwright/lib/ink/land/landSettlements";
import type { LandSceneInput } from "@/mapwright/lib/ink/land/landTypes";
import { createOpList } from "@/mapwright/lib/ink/opList";
import { nodeOf, nodeX, nodeY } from "@/mapwright/lib/land/nodes";
import type { LandBorder, LandFort, LandModel } from "@/mapwright/public/land";

/** The test land with a history of two cells, west and east of the middle: the west one hatched from .5 to .9. */
function withHistory(forts: LandFort[] = [], base: LandModel = testLand()): LandModel {
  const { grid } = base;
  const cell = new Int16Array(grid.height.length).fill(-1);
  const line: number[] = [];
  for (let i = 0; i < cell.length; i++) {
    if (grid.height[i] <= 0) continue;
    cell[i] = nodeX(grid, i) < 0 ? 0 : 1;
    if (cell[i] === 0 && nodeX(grid, i) >= -grid.step) line.push(i);
  }
  return {
    ...base,
    history: {
      cell,
      cells: [],
      realms: [],
      moments: [0],
      owners: [Int8Array.from([0, 1])],
      strips: [{ cell: 0, from: 0.5, until: 0.9, between: [0, 1], line }],
      forts,
      events: [],
    },
  };
}

const model = withHistory();
const drawOf = (over: Partial<LandSceneInput> = {}) => landDrawOf(landInput({ model, growth: 0.7, options: landOptions({ hand: "quill" }), ...over }));
const strokes = (over: Partial<LandSceneInput> = {}): HatchStroke[] => hatchStrokes(drawOf(over));
/** How far a stroke's middle point stands off the line from its first to its last. */
const bow = ({ points: p }: HatchStroke): number =>
  Math.abs((p[4] - p[0]) * (p[3] - p[1]) - (p[5] - p[1]) * (p[2] - p[0])) / Math.sqrt((p[4] - p[0]) * (p[4] - p[0]) + (p[5] - p[1]) * (p[5] - p[1]));

describe("the hatch over a disputed strip", () => {
  it("lays every stroke in its cell, on land", () => {
    // Bug: a pattern fill laid over the cell's box, or over the sea, that knows nothing of the land.
    const all = strokes();
    expect(all.length).toBeGreaterThan(120);
    for (const s of all) {
      const i = nodeOf(model.grid, s.x, s.y);
      expect(model.history?.cell[i]).toBe(0);
      expect(model.grid.height[i]).toBeGreaterThan(0);
    }
  });

  it("lies in a strip along the line that was fought over, thinning away from it", () => {
    // Bug: the whole march hatched, a region where a DM should read a strip, with nothing to say where the fighting was.
    const all = strokes();
    const cellNodes = (from: number, to: number) => Array.from(model.history?.cell ?? []).filter((c, i) => c === 0 && -nodeX(model.grid, i) >= from && -nodeX(model.grid, i) < to).length;
    const per = (from: number, to: number) => all.filter((s) => -s.x >= from && -s.x < to).length / cellNodes(from, to);
    expect(per(17_000, 26_000)).toBeLessThan(per(0, 12_000) * 0.75);
    expect(all.filter((st) => -st.x > 28_000)).toEqual([]);
  });

  it("keeps its strokes where they are as the view narrows", () => {
    // Bug: spots keyed by the sheet or the view's box, so the hatch swims when the DM zooms.
    const view = { cx: -60_000, cy: 0, width: 170_000 };
    const near = new Set(strokes({ view }).map((s) => `${s.x},${s.y}`));
    const half = { x: view.width / 2 - 8_000, y: (view.width * 1131) / 1600 / 2 - 8_000 };
    const inside = strokes({ view: WHOLE_LAND }).filter((s) => Math.abs(s.x - view.cx) < half.x && Math.abs(s.y - view.cy) < half.y);
    expect(inside.length).toBeGreaterThan(50);
    for (const s of inside) expect(near).toContain(`${s.x},${s.y}`);
  });

  it("runs along the contour of a slope", () => {
    // Bug: every stroke at one lean, a ruled pattern that ignores how the ground lies.
    const grid = testLand().grid;
    const height = Float32Array.from(grid.height, (h, i) => (h > 0 ? 10_000 + nodeX(grid, i) * 0.03 : h));
    const sloped = withHistory([], { ...testLand(), lakes: [], grid: { ...grid, height, ridge: new Float32Array(height.length), cover: new Uint8Array(height.length) } });
    // Away from the shore, where the heights read six kilometres either side are on the ramp.
    const around = [-8_000, -6_000, -4_000, -2_000, 0, 2_000, 4_000, 6_000, 8_000];
    // The ramp is handed as the view's own window too, or the coast's shaping of heights is read instead.
    const inland = strokes({ model: sloped, detail: { grid: { ...sloped.grid } } }).filter((s) => around.every((d) => around.every((e) => height[nodeOf(grid, s.x + d, s.y + e)] > 0)));
    expect(inland.length).toBeGreaterThan(30);
    for (const s of inland) expect(Math.abs(s.points[4] - s.points[0])).toBeLessThan(Math.abs(s.points[5] - s.points[1]) * 0.3);
  });

  it("shows only in the strip's years, and never with the zoning off", () => {
    // Bug: a strip hatched before it was fought over or after it cooled, or a hatch leaking onto a plain sheet.
    expect(strokes({ growth: 0.49 })).toHaveLength(0);
    expect(strokes({ growth: 0.5 }).length).toBeGreaterThan(0);
    expect(strokes({ growth: 0.9 })).toHaveLength(0);
    expect(strokes({ options: landOptions({ hand: "quill", zoning: "off" }) })).toHaveLength(0);
  });

  it("keeps off the letters of the names (bug: hatching scratched through a village's name)", () => {
    const draw = drawOf();
    const inked = (names: { x0: number; y0: number; x1: number; y1: number }[]) => {
      const list = createOpList();
      hatchOps(draw, list, names);
      return JSON.stringify(list.layers.ink).length;
    };
    const all = strokes();
    const [x, y] = [all[0].points[2], all[0].points[3]];
    expect(inked([{ x0: x - 4, y0: y - 4, x1: x + 4, y1: y + 4 }])).toBeLessThan(inked([]));
    expect(inked([{ x0: -10, y0: -10, x1: draw.sheet.width + 10, y1: draw.sheet.height + 10 }])).toBe(2);
  });

  it("is each hand's own: the monk's sparser, the surveyor's ruled straight", () => {
    // Bug: one hatch for all three hands.
    const quill = strokes();
    const monk = strokes({ options: landOptions({ hand: "monk" }) });
    expect(monk.length).toBeLessThan(quill.length * 0.8);
    expect(quill.some((s) => bow(s) > 0.05)).toBe(true);
    for (const s of strokes({ options: landOptions({ hand: "surveyor" }) })) expect(bow(s)).toBeLessThan(1e-9);
  });
});

const spot = model.settlements.find((s) => s.tier === 0) as { x: number; y: number };
const fort: LandFort = { id: "f-1-1", x: spot.x + 12_000, y: spot.y, name: "Fort Test", born: 0.6, ruined: 0.8 };
const forted = withHistory([fort]);
const inkOfForts = (over: Partial<LandSceneInput> = {}) => {
  const draw = drawOf({ model: forted, ...over });
  const list = createOpList();
  fortOps(draw, list, placeForts(draw, []));
  return list.layers.ink;
};

describe("the border forts", () => {
  it("stand from the year they were built, and fall to ruin in theirs", () => {
    // Bug: a fort before its take, or one that never ruins, or one that vanishes when it should fall.
    expect(fortsShown(drawOf({ model: forted, growth: 0.59 }))).toHaveLength(0);
    expect(fortsShown(drawOf({ model: forted, growth: 0.6 }))).toEqual([fort]);
    expect(fortRuined(drawOf({ model: forted, growth: 0.79 }), fort)).toBe(false);
    expect(fortRuined(drawOf({ model: forted, growth: 0.8 }), fort)).toBe(true);
    expect(fortsShown(drawOf({ model: forted, growth: 1 }))).toHaveLength(1);
    const surveyor = (growth: number) => inkOfForts({ growth, options: landOptions({ hand: "surveyor" }) });
    expect(surveyor(0.7).some((op) => op.t === "discs")).toBe(true);
    expect(surveyor(0.7).some((op) => op.t === "stroke" && op.dash)).toBe(false);
    expect(surveyor(0.9).some((op) => op.t === "stroke" && op.dash)).toBe(true);
    expect(surveyor(0.9).some((op) => op.t === "discs")).toBe(false);
  });

  it("are left to ruin by a land that has fallen", () => {
    // Bug: a fort standing crenellated over a land in ruins.
    const at = (decline: "none" | "ruined") => drawOf({ model: forted, growth: 0.7, options: landOptions({ hand: "quill", decline }) });
    const ids = Array.from({ length: 40 }, (_, i) => `f-${i}-1`);
    expect(ids.some((id) => fortRuined(at("ruined"), { ...fort, id }))).toBe(true);
    expect(ids.some((id) => fortRuined(at("none"), { ...fort, id }))).toBe(false);
  });

  it("is named as its own mark, and its name is not refused beside it", () => {
    // Bug: a fort with no name, or its name refused beside its own symbol.
    const draw = drawOf({ model: forted });
    const [spot] = placeForts(draw, []);
    const marks = [{ box: fortBox(draw, spot), owner: "fort:f-1-1" }];
    expect(fortCandidates(draw, marks)).toMatchObject([{ kind: "mark", text: "Fort Test", weight: 28, owner: "fort:f-1-1" }]);
    expect(landLabels(draw, []).placed.map((l) => l.text)).toContain("Fort Test");
  });

  it("never costs another name its room (bug: a village unnamed once the dial is up)", () => {
    const view = { cx: spot.x, cy: spot.y, width: 120_000 };
    const lettered = (of: LandModel) => {
      const draw = drawOf({ model: of, view, growth: 1 });
      return { draw, ...landLabels(draw, []) };
    };
    const plain = lettered(withHistory());
    // A fort built where a place's name stands: it is the fort that moves or is left out.
    const name = plain.placed.find((l) => l.kind === "place");
    expect(name).toBeDefined();
    const { sheet } = plain.draw;
    const mid = name!.glyphs[Math.floor(name!.glyphs.length / 2)];
    const on: LandFort = { ...fort, x: view.cx + (mid.x - sheet.width / 2) / sheet.k, y: view.cy + (mid.y - sheet.height / 2) / sheet.k };
    const forts = lettered(withHistory([on]));
    // Every name is where it was without the fort: none is dropped or pushed aside to make room for it.
    const kept = new Map(forts.placed.map((l) => [l.id, l.glyphs]));
    for (const label of plain.placed) expect(kept.get(label.id)).toEqual(label.glyphs);
    // Its mark stands clear of every letter.
    for (const at of forts.forts) {
      const box = fortBox(forts.draw, at);
      for (const label of plain.placed) for (const b of label.boxes) expect(b.x0 < box.x1 && b.x1 > box.x0 && b.y0 < box.y1 && b.y1 > box.y0).toBe(false);
    }
  });

  it("moves off what stands in its way, and is left out where there is no room", () => {
    // Bug: a tower drawn across a name because its spot was taken.
    const draw = drawOf({ model: forted });
    const [free] = placeForts(draw, []);
    const home = { x0: free.x - 1, y0: free.y - 1, x1: free.x + 1, y1: free.y + 1 };
    const [moved] = placeForts(draw, [home]);
    expect([moved.x, moved.y]).not.toEqual([free.x, free.y]);
    expect(placeForts(draw, [{ x0: free.x - 500, y0: free.y - 500, x1: free.x + 500, y1: free.y + 500 }])).toEqual([]);
  });

  it("leave nothing on a sheet with the zoning off", () => {
    // Bug: the forts, their boxes or their names left on a sheet that asked for no realms.
    const options = landOptions({ hand: "quill", zoning: "off" });
    const draw = drawOf({ model: forted, options });
    expect(inkOfForts({ options })).toHaveLength(0);
    expect(inkOfForts().length).toBeGreaterThan(0);
    expect(fortsShown(draw)).toHaveLength(0);
    expect(landCandidates(draw, new Map(symbolsOf(draw).map((s) => [s.owner, s.box]))).list.filter((c) => c.id.includes("fort"))).toHaveLength(0);
  });
});

describe("the lines of a border with a history", () => {
  const points = [
    [-50_000, 0],
    [50_000, 0],
  ] as [number, number][];
  const laid = (border: Partial<LandBorder>, growth: number) => {
    const draw = drawOf({ model: { ...testLand(), borders: [{ id: "b", points, born: 0.2, between: [0, 1], ...border }] }, growth });
    const list = createOpList();
    borderOps(draw, list);
    return list.layers;
  };

  it("are gone from the year they end", () => {
    // Bug: every earlier frontier still drawn on today's map.
    expect(laid({ until: 0.6 }, 0.59).ink.length).toBeGreaterThan(0);
    expect(laid({ until: 0.6 }, 0.6).ink).toHaveLength(0);
    expect(laid({ until: 0.6 }, 1).wash).toHaveLength(0);
  });

  it("are drawn stronger in a year with other holders (bug: the story too faint to follow)", () => {
    const at = (past: boolean) => {
      const draw = drawOf({ model: { ...testLand(), borders: [{ id: "b", points, born: 0.2, between: [0, 1] }] }, growth: 1 });
      if (past) draw.era = { ...draw.era, realm: draw.era.realm.slice() };
      const list = createOpList();
      borderOps(draw, list);
      return Math.max(...list.layers.wash.map((op) => (op.t === "stroke" ? op.alpha : 0)));
    };
    expect(at(true)).toBeGreaterThan(at(false));
  });

  it("are a fainter line with no band where they face land nobody holds", () => {
    // Bug: a frontier with the wild drawn as a border with a neighbour.
    const frontier = laid({ between: [0, -1] }, 1);
    expect(frontier.wash).toHaveLength(0);
    const alpha = (layers: ReturnType<typeof laid>) => Math.max(...layers.ink.map((op) => (op.t === "discs" || op.t === "fill" || op.t === "stroke" ? op.alpha : 0)));
    expect(frontier.ink.length).toBeGreaterThan(0);
    expect(alpha(frontier)).toBeLessThan(alpha(laid({}, 1)) * 0.8);
    expect(laid({}, 1).wash.length).toBeGreaterThan(0);
  });
});

describe("a realm's shape in another year", () => {
  it("is read from that year's holders, not from today's", () => {
    // Bug: shapes kept by grid, so an old year's name is sized and leaned as today's realm.
    const { grid } = testLand();
    const then = new Int8Array(grid.realm.length).fill(-1);
    for (let i = 0; i < then.length; i++) if (grid.height[i] > 0 && nodeY(grid, i) < 0) then[i] = 0;
    const now = realmShapes(grid);
    expect(realmShapes(grid, then).get(0)).not.toEqual(now.get(0));
    expect(realmShapes(grid)).toEqual(now);
  });
});
