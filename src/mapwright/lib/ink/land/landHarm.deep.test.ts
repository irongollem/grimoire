import { describe, expect, it } from "vitest";
import { fallenShare } from "@/mapwright/lib/ink/decline";
import { countOf, laid, optionsOf, spied, viewAt } from "@/mapwright/lib/ink/land/landDrawKit";
import { HOLDS, landHarmOf, type LandHarm } from "@/mapwright/lib/ink/land/landHarm";
import { ashGround, floodWater } from "@/mapwright/lib/ink/land/landHarmDraw";
import { drawFields } from "@/mapwright/lib/ink/land/landRegion";
import { buildLandScene } from "@/mapwright/lib/ink/land/landScene";
import { landInput, landOptions, sceneDigest, testLand, withRealms } from "@/mapwright/lib/ink/land/landSceneKit";
import { drawSettlements } from "@/mapwright/lib/ink/land/landSettlements";
import { drawSunkWoods, drawTreeRow, placeTrees } from "@/mapwright/lib/ink/land/landTrees";
import { drawnGrid } from "@/mapwright/lib/land/drawnGrid";
import { nodeOf } from "@/mapwright/lib/land/nodes";
import { regionModel } from "@/mapwright/lib/land/regionShape";
import { DEFAULT_MOOD, type Decline, type DeclineCause } from "@/mapwright/public/ink";

const model = testLand();
const drawn = regionModel(model);
const grid = drawnGrid(model);
const STEPS = ["waning", "ruined", "abandoned"] as const;
const CAUSES = ["fire", "flood"] as const;

const seats = new Set(drawn.settlements.filter((s) => s.tier === 3 || drawn.realms.some((r) => r.seat === s.id)).map((s) => s.id));
const holdsOf = (s: (typeof drawn.settlements)[number]): number => (seats.has(s.id) ? HOLDS.seat : s.tier === 2 ? HOLDS.city : HOLDS.other);

function harmAt(decline: Decline, cause: "fire" | "flood"): LandHarm {
  const harm = landHarmOf(model, decline, cause);
  if (!harm) throw new Error("no harm");
  return harm;
}

const fallen = (harm: LandHarm) => drawn.settlements.filter((s) => harm.fate(s, holdsOf(s)) !== undefined);
const heightAt = (x: number, y: number): number => grid.height[nodeOf(grid, x, y)];

const spy = (cause: DeclineCause, decline: Decline, over: Parameters<typeof optionsOf>[0] = {}, view?: ReturnType<typeof viewAt>) =>
  spied({ options: optionsOf({ hand: "quill", decline, cause, ...over }), ...(view && { view }) });

describe("a land under fire or flood", () => {
  it("draws frost and the plain decline exactly as before fire and flood existed", () => {
    // Bug: harm, its plate line or a changed hamlet rule leaking into a land with no cause or with frost. The
    // numbers are the drawing as it was before #1456 M3b, but for the four under frost, whose plate now names it.
    const realmed = withRealms(model);
    const digests = (
      [
        ["none", undefined],
        ["ruined", undefined],
        ["abandoned", undefined],
        ["waning", "frost"],
        ["ruined", "frost"],
      ] as const
    ).flatMap(([decline, cause]) =>
      (["surveyor", "quill"] as const).map((hand) => sceneDigest(buildLandScene(landInput({ model: realmed, options: landOptions({ hand, decline, cause }) })))),
    );
    expect(digests).toEqual([4220100960, 2603786967, 3820207899, 3071113768, 1026455935, 1382121782, 4167823700, 727648675, 2686041, 3092270801]);
  }, 120_000);

  it("takes about the step's share of the ordinary places, and more at each step, never giving one back", () => {
    // Bug: a flood that falls short leaving the rest standing (or falling them twice over), and a step that restores a place.
    const ordinary = drawn.settlements.length - seats.size;
    for (const cause of CAUSES) {
      let before = new Set<string>();
      for (const decline of STEPS) {
        const now = new Set(fallen(harmAt(decline, cause)).map((s) => s.id));
        expect(Math.abs(now.size / ordinary - fallenShare(decline)), `${cause} ${decline}`).toBeLessThan(0.14);
        for (const id of before) expect(now.has(id), `${cause} ${decline} gave ${id} back`).toBe(true);
        before = now;
      }
    }
  });

  it("never burns or drowns a seat", () => {
    // Bug: a realm's seat counted among the places the fire or water takes.
    expect(seats.size).toBeGreaterThan(1);
    for (const cause of CAUSES) for (const s of fallen(harmAt("abandoned", cause))) expect(seats.has(s.id), `${cause} took a seat`).toBe(false);
  });

  it("drowns the low places and leaves the hill towns, and never wets high ground", () => {
    // Bug: a flood that picks by id (hill towns drown) or spills from every mountain brook (water up a hill).
    const harm = harmAt("abandoned", "flood");
    const drowned = drawn.settlements.filter((s) => harm.fate(s, holdsOf(s)) === "drowned");
    expect(drowned.length).toBeGreaterThan(5);
    const heights = [...grid.height].filter((h) => h > 0).sort((a, b) => a - b);
    const low = heights[Math.floor(0.6 * (heights.length - 1))];
    const ceiling = low + 0.06 * heights[Math.floor(0.9 * (heights.length - 1))];
    for (const s of drowned) expect(heightAt(s.x, s.y)).toBeLessThanOrEqual(ceiling);
    let wet = 0;
    for (let i = 0; i < grid.height.length; i += 7) {
      const x = (grid.ix0 + (i % grid.cols)) * grid.step;
      const y = (grid.iy0 + Math.floor(i / grid.cols)) * grid.step;
      if (grid.height[i] <= 0 || harm.depth(x, y) <= 0) continue;
      wet++;
      expect(grid.height[i]).toBeLessThanOrEqual(ceiling);
    }
    expect(wet).toBeGreaterThan(100);
  });

  it("draws a burned wood as black stakes, with no green crown, and burned fields as stubble", () => {
    // Bug: a wash and a crown under or over a burned tree; a field still furrowed in straw after the fire.
    const d = spy("fire", "ruined");
    const harm = harmAt("ruined", "fire");
    const rows = placeTrees(d.draw);
    const burnt = rows.flatMap((r) => r.trees).filter((t) => harm.burned(t.mx, t.my));
    expect(burnt.length).toBeGreaterThan(200);
    for (const t of burnt) expect(t.burnt).toBe(true);
    const row = rows.find((r) => r.trees.every((t) => t.burnt));
    if (!row) throw new Error("no burned row");
    const ops = laid((sink) => drawTreeRow(d.draw, sink, row));
    expect(ops.wash.filter((op) => op.t === "fill")).toHaveLength(0);
    expect(countOf(d.pen, "tree")).toBe(0);

    const at = burnt[0];
    const ring: [number, number][] = [
      [at.mx - 400, at.my - 400],
      [at.mx + 400, at.my - 400],
      [at.mx + 400, at.my + 400],
      [at.mx - 400, at.my + 400],
    ];
    const near = spy("fire", "ruined", {}, viewAt(at.mx, at.my, 40_000));
    laid((sink) => drawFields({ ...near.draw, detail: { grid: near.draw.grid, fields: [{ kind: "tilled", ring, born: 0, of: "none" }] } }, sink));
    expect(countOf(near.pen, "stubble")).toBeGreaterThan(0);
    expect(countOf(near.pen, "furrow")).toBe(0);
  });

  it("stands woods in the shallow flood, draws them over the water, and leaves none standing in the deep", () => {
    // Bug: woods drawn over the flood as dry forest, or every wood wiped so a flooded valley reads as bare river.
    const d = spy("flood", "abandoned");
    const harm = harmAt("abandoned", "flood");
    const rows = placeTrees(d.draw);
    const wet = rows.flatMap((r) => r.trees).filter((t) => harm.depth(t.mx, t.my) > 0);
    expect(wet.length).toBeGreaterThan(100);
    for (const t of wet) expect(t.sunk).toBe(true);
    for (const t of wet) expect(harm.depth(t.mx, t.my)).toBeLessThan(0.75 * harm.level);
    laid((sink) => rows.forEach((row) => drawTreeRow(d.draw, sink, row)));
    const dry = rows.flatMap((r) => r.trees).length - wet.length;
    expect(countOf(d.pen, "tree")).toBe(dry);
    laid((sink) => drawSunkWoods(d.draw, sink));
    expect(countOf(d.pen, "tree:sunk")).toBe(wet.length);
  });

  it("floods broadly, over the coast too, and far more at each step", () => {
    // Bug: a "ruined" land that looks like one with a few extra rivers, and three steps that look alike.
    const land: number[] = [];
    const coast: number[] = [];
    for (let i = 0; i < grid.height.length; i++) {
      const h = grid.height[i];
      if (h <= 0) continue;
      land.push(i);
      const sea = [i - 1, i + 1, i - grid.cols, i + grid.cols].some((to) => grid.height[to] <= 0);
      // Plains well above the level itself: only a surge off the sea reaches them.
      if (sea && h > 45 && h < 85) coast.push(i);
    }
    const share = (nodes: number[], harm: LandHarm) =>
      nodes.filter((i) => harm.depth((grid.ix0 + (i % grid.cols)) * grid.step, (grid.iy0 + Math.floor(i / grid.cols)) * grid.step) > 0).length / nodes.length;
    const [waning, ruined, abandoned] = STEPS.map((decline) => share(land, harmAt(decline, "flood")));
    expect(ruined).toBeGreaterThan(0.25);
    expect(ruined).toBeGreaterThan(1.4 * waning);
    expect(abandoned).toBeGreaterThan(1.3 * ruined);
    expect(coast.length).toBeGreaterThan(20);
    expect(share(coast, harmAt("ruined", "flood"))).toBeGreaterThan(0.6);
  });

  it("shows the drowned fields through the shallow water", () => {
    // Bug: a flood that is one flat sheet, with nothing to say it lies over farmland.
    const d = spy("flood", "ruined", { hand: "surveyor" });
    laid((sink) => floodWater(d.draw, sink));
    expect(countOf(d.pen, "flood:furrow")).toBeGreaterThan(20);
  });

  it("says both in the pen's own marks under the ink paint", () => {
    // Bug: fire or flood laid as a wash only, so a sheet with no colour looks untouched.
    const fire = spy("fire", "ruined", { paint: "ink" });
    const ash = laid((sink) => ashGround(fire.draw, sink));
    expect(countOf(fire.pen, "ash:edge")).toBeGreaterThan(0);
    expect(ash.ink.some((op) => op.t === "discs")).toBe(true);
    const flood = spy("flood", "ruined", { paint: "ink" });
    laid((sink) => floodWater(flood.draw, sink));
    expect(countOf(flood.pen, "flood:edge")).toBeGreaterThan(0);
    expect(countOf(flood.pen, "flood:ripple")).toBeGreaterThan(0);
  });

  it("runs the waterline over land only, and ripples no ice", () => {
    // Bug: the flood's outline doubling the whole coast out at sea; waves drawn on a frozen flood.
    const d = spy("flood", "ruined", { hand: "surveyor" });
    laid((sink) => floodWater(d.draw, sink));
    const edges = d.pen.calls.filter((c) => c.stroke.id === "flood:edge");
    let points = 0;
    let atSea = 0;
    for (const c of edges) {
      for (let i = 0; i < c.pts.length; i += 2) {
        const x = d.draw.view.cx + (c.pts[i] - d.draw.sheet.width / 2) / d.draw.sheet.k;
        const y = d.draw.view.cy + (c.pts[i + 1] - d.draw.sheet.height / 2) / d.draw.sheet.k;
        points++;
        if (heightAt(x, y) <= 0) atSea++;
      }
    }
    expect(points).toBeGreaterThan(500);
    // The hand's stray and the fraying put a few points a node off their ground.
    expect(atSea / points).toBeLessThan(0.1);
    const ice = spy("flood", "ruined", { mood: { ...DEFAULT_MOOD, water: "ice" } });
    laid((sink) => floodWater(ice.draw, sink));
    expect(countOf(ice.pen, "flood:ripple")).toBe(0);
  });

  it("smokes only while the fire is fresh", () => {
    // Bug: smoke still rising from a town burned long ago.
    const smoke = (decline: Decline) => {
      const d = spy("fire", decline);
      laid((sink) => drawSettlements(d.draw, sink));
      return countOf(d.pen, "smoke");
    };
    expect(smoke("waning")).toBeGreaterThan(0);
    expect(smoke("ruined")).toBe(0);
  });

  it("names the cause on the title plate", () => {
    // Bug: a burned or flooded land still titled "its realms, roads and rivers".
    const text = (cause: DeclineCause) =>
      buildLandScene(landInput({ options: landOptions({ decline: "ruined", cause }) }))
        .layers.furniture.map((op) => (op.t === "glyph" ? op.text : ""))
        .join("");
    expect(text("fire")).toContain("SCARREDBYFIRE");
    expect(text("flood")).toContain("ITSVALLEYSINFLOOD");
  }, 30_000);
});
