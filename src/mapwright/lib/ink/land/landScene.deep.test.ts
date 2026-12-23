import { describe, expect, it } from "vitest";
import { buildLandScene, landDrawOf } from "@/mapwright/lib/ink/land/landScene";
import { LAND_SIZE, WHOLE_LAND, digest, landInput, landOptions, sceneDigest, testLand, withRealms } from "@/mapwright/lib/ink/land/landSceneKit";
import { landCandidates } from "@/mapwright/lib/ink/land/landLabelCandidates";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { subpathsOf } from "@/mapwright/lib/ink/opList";
import type { InkScene, Op } from "@/mapwright/lib/ink/types";
import { DEFAULT_MOOD, HANDS, PAINTS } from "@/mapwright/public/ink";

const realmed = withRealms(testLand());
const scene = (over: Parameters<typeof landInput>[0] = {}): InkScene => buildLandScene(landInput({ model: realmed, ...over }));
const luma = (scene: InkScene): number => {
  const { rgba } = scene.images.ground ?? { rgba: new Uint8ClampedArray(4) };
  let sum = 0;
  let weight = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    sum += (0.3 * rgba[i] + 0.59 * rgba[i + 1] + 0.11 * rgba[i + 2]) * a;
    weight += a;
  }
  return sum / weight;
};
/** One number for a ground raster: a failed comparison of two megabyte buffers takes the reporter minutes to print. */
const pixels = (built: InkScene): number => {
  let h = 0x811c9dc5;
  for (const byte of built.images.ground?.rgba ?? []) h = Math.imul(h ^ byte, 0x01000193);
  return h >>> 0;
};
/** The realm border's soft bands: the only strokes the wash layer carries (the stamps' colour is fills and discs). */
const bands = (built: InkScene) => built.layers.wash.filter((op) => op.t === "stroke");
const withoutGranulation = (ops: Op[]) => ops.filter((op) => !(op.t === "image" && op.image === "granulation"));

describe("a land as a display list", () => {
  it("draws the same ops from the same input", () => {
    // Bug: a draw that reads a clock, a counter or an unseeded random, so a redraw changes the map.
    expect(sceneDigest(scene())).toBe(sceneDigest(scene()));
    // Bug: a digest that folds nothing, which would pass the line above for any scene.
    expect(sceneDigest(scene())).not.toBe(sceneDigest(scene({ seed: 8 })));
  });

  it("lists every layer of the town's scene, in the same shape", () => {
    // Bug: a scene whose layers or images are named differently from the town's, which renderScene cannot play.
    const built = scene();
    expect(Object.keys(built.layers)).toEqual(["paper", "ground", "wash", "ink", "fade", "letters", "furniture", "overlay"]);
    expect(built.images.ground?.cols).toBeGreaterThan(100);
    expect(built.width).toBe(LAND_SIZE.width);
    expect(built.layers.ink.length).toBeGreaterThan(0);
  });

  it("changes the drawing with the hand and never the map", () => {
    // Bug: a hand that reaches into the model (a wobble written back into the coast), so a redraw in another hand
    // redraws a different land.
    const before = digest(realmed);
    const digests = HANDS.map((hand) => sceneDigest(scene({ options: landOptions({ hand }) })));
    expect(digest(realmed)).toBe(before);
    // The surveyor's ruled pen and the quill's are not the same line, and the sheet's paper is not the same either.
    expect(digests[HANDS.indexOf("surveyor")]).not.toBe(digests[HANDS.indexOf("quill")]);
  });

  it("changes the washes with the paint and never the linework", () => {
    // Bug: a paint that draws a line of its own (a coast stroked in watercolour only), so ink-only and flat
    // sheets of the same land disagree about where it is.
    const [watercolour, flat] = (["watercolour", "flat"] as const).map((paint) => scene({ options: landOptions({ paint }) }));
    expect(digest(watercolour.layers.ink)).toBe(digest(flat.layers.ink));
    expect(digest(withoutGranulation(watercolour.layers.ground))).toBe(digest(flat.layers.ground));
    expect(watercolour.layers.ground.length).toBeGreaterThan(flat.layers.ground.length);
    expect(sceneDigest(watercolour)).not.toBe(sceneDigest(flat));
    const ink = scene({ options: landOptions({ paint: "ink" }) });
    expect(digest(ink.layers.ink)).toBe(digest(flat.layers.ink));
    expect(ink.images.ground).toBeUndefined();
    expect(PAINTS).toContain("ink");
  });

  it("draws no border and no realm colour when the zoning is off", () => {
    // Bug: a zoning switch that only hides the names, so the border lines and washes stay on a sheet that asked for none.
    const off = scene({ options: landOptions({ zoning: "off" }) });
    const edges = scene({ options: landOptions({ zoning: "edges" }) });
    expect(off.layers.ink.length).toBeLessThan(edges.layers.ink.length);
    expect(bands(off)).toHaveLength(0);
    expect(bands(edges).length).toBeGreaterThan(0);
    expect(pixels(off)).not.toBe(pixels(edges));
    // The off sheet is the same ground as a land with no realms at all.
    const bare = buildLandScene(landInput({ options: landOptions({ zoning: "off" }) }));
    expect(pixels(off)).toEqual(pixels(bare));
  });

  it("draws the border lines and no zone wash when the zoning is lines", () => {
    // Bug: "lines" that also washes each realm, so the three zonings cannot be told apart.
    const lines = scene({ options: landOptions({ zoning: "lines" }) });
    const off = scene({ options: landOptions({ zoning: "off" }) });
    const edges = scene({ options: landOptions({ zoning: "edges" }) });
    expect(lines.layers.ink.length).toBeGreaterThan(off.layers.ink.length);
    expect(pixels(lines)).toEqual(pixels(off));
    expect(pixels(lines)).not.toEqual(pixels(edges));
  });

  it("washes the whole realm when the zoning is filled, and only its edges otherwise", () => {
    // Bug: "filled" that colours like "edges", or "edges" that fills, so the choice does nothing.
    const edges = scene({ options: landOptions({ zoning: "edges" }) });
    const filled = scene({ options: landOptions({ zoning: "filled" }) });
    const off = scene({ options: landOptions({ zoning: "off" }) });
    const touched = (s: InkScene) => {
      const a = s.images.ground?.rgba ?? new Uint8ClampedArray();
      const b = off.images.ground?.rgba ?? new Uint8ClampedArray();
      let count = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) > 6) count++;
      return count;
    };
    expect(touched(filled)).toBeGreaterThan(touched(edges) * 1.5);
    expect(touched(edges)).toBeGreaterThan(200);
  });

  it("leaves out a border, and a realm's colour, that is born after the year", () => {
    // Bug: borders drawn from the fullest model at every year, so a young land already has its frontiers.
    const early = scene({ growth: 0.3 });
    const late = scene({ growth: 1 });
    const none = scene({ growth: 0.1 });
    // At .3 realm 0 exists (born .2) and the border (born .5) does not; at .1 nothing does.
    expect(bands(early)).toHaveLength(0);
    expect(bands(late).length).toBeGreaterThan(0);
    expect(early.layers.ink.length).toBeLessThan(late.layers.ink.length);
    expect(pixels(none)).not.toEqual(pixels(early));
    expect(pixels(early)).not.toEqual(pixels(late));
  });

  it("is darker at night and paler in winter", () => {
    // Bug: a mood that recolours the furniture and not the land.
    const day = luma(scene());
    expect(luma(scene({ options: landOptions({ mood: { ...DEFAULT_MOOD, light: "night" } }) }))).toBeLessThan(day - 15);
    expect(luma(scene({ options: landOptions({ mood: { ...DEFAULT_MOOD, season: "winter" } }) }))).toBeGreaterThan(day + 8);
  });

  it("recolours the sea for ice and for lava", () => {
    // Bug: a water kind read only by the town's rivers, so a frozen land keeps a blue sea.
    const sea = (water: "water" | "ice" | "lava") => {
      const built = scene({ options: landOptions({ mood: { ...DEFAULT_MOOD, water } }) });
      const { cols, rows, rgba } = built.images.ground ?? { cols: 1, rows: 1, rgba: new Uint8ClampedArray(4) };
      // The sheet's lower right is open sea in this land.
      const at = 4 * (Math.floor(rows * 0.85) * cols + Math.floor(cols * 0.92));
      return [rgba[at], rgba[at + 1], rgba[at + 2]];
    };
    expect(sea("ice")).not.toEqual(sea("water"));
    expect(sea("lava")[0]).toBeGreaterThan(sea("lava")[2]);
  });

  it("covers the whole land: the coast lies inside the frame", () => {
    // Bug: a sheet that shows the land off-centre, cutting a coast at the frame.
    const built = scene();
    const model = realmed;
    const half = { x: WHOLE_LAND.width / 2, y: (WHOLE_LAND.width * LAND_SIZE.height) / LAND_SIZE.width / 2 };
    for (const line of model.coast) {
      for (const [x, y] of line) {
        if (Math.abs(x) < 320_000 && Math.abs(y) < 226_000) {
          expect(Math.abs(x)).toBeLessThanOrEqual(half.x);
          expect(Math.abs(y)).toBeLessThanOrEqual(half.y);
        }
      }
    }
    // The pen's own lines are inside the sheet too.
    const xs = built.layers.ink.flatMap((op) => (op.t === "fill" || op.t === "stroke" ? subpathsOf(op.shape).flatMap((p) => [...p].filter((_, i) => i % 2 === 0)) : []));
    // (A loop, not Math.min(...xs): the denser stamps make xs longer than an argument list may be.)
    let low = Infinity;
    let high = -Infinity;
    for (const x of xs) {
      if (x < low) low = x;
      if (x > high) high = x;
    }
    expect(low).toBeGreaterThan(-20);
    expect(high).toBeLessThan(LAND_SIZE.width + 20);
  });

  it("leaves out the ink, or the base, when asked", () => {
    // Bug: a parts switch the land ignores, so a slider that only moves the paint redraws every line.
    const inkless = scene({ parts: { base: true, ink: false } });
    const baseless = scene({ parts: { base: false, ink: true } });
    expect(inkless.layers.ink).toHaveLength(0);
    expect(inkless.layers.ground.length).toBeGreaterThan(0);
    expect(baseless.layers.ground).toHaveLength(0);
    expect(baseless.images.ground).toBeUndefined();
    expect(baseless.layers.ink.length).toBeGreaterThan(0);
  });

  it("titles the sheet with the land's name and a land's own bar", () => {
    // Bug: a land titled "Hamlet of 0 souls", with a bar counting feet.
    const built = scene();
    const text = built.layers.furniture.flatMap((op) => (op.t === "glyph" ? [op.text] : []));
    expect(text.join("")).toContain(testLand().name.toUpperCase());
    expect(text.join("")).not.toContain("souls");
    const named = scene({ options: landOptions({ title: { name: "Eldermere" } }) });
    expect(named.layers.furniture.flatMap((op) => (op.t === "glyph" ? [op.text] : [])).join("")).toContain("ELDERMERE");
    expect(text.join("")).toContain("miles");
    const metric = scene({ options: landOptions({ units: "metres" }) });
    expect(metric.layers.furniture.flatMap((op) => (op.t === "glyph" ? [op.text] : [])).join("")).toContain("kilometres");
  });
});

describe("a land whose borders have a history", () => {
  const contested = () => landOf(rolledLand({ contested: 0.5 }));
  const drawn = (model = contested(), growth = 1, zoning: "off" | "edges" = "edges") =>
    buildLandScene(landInput({ model, growth, options: landOptions({ hand: "quill", zoning }) }));
  const history = () => {
    const made = contested().history;
    if (!made) throw new Error("a contested land has a history");
    return made;
  };
  /** The same land with nothing of its history to draw: no strips, forts or earlier lines. */
  const quiet = () => ({
    ...contested(),
    borders: contested().borders.filter((b) => b.until === undefined),
    history: { ...history(), strips: [], forts: [] },
  });

  it("has what the drawing is tested on", () => {
    // Bug: tests below passing on a land that never disputed anything.
    expect(history().strips.length).toBeGreaterThan(0);
    expect(history().forts.length).toBeGreaterThan(0);
    expect(contested().borders.some((b) => b.until !== undefined)).toBe(true);
  });

  it("shows no hatch, fort or earlier line with the zoning off", () => {
    // Bug: Off leaking a hatch, a fort or a fort's name.
    const year = Math.max(...history().strips.map((s) => s.from));
    expect(sceneDigest(drawn(contested(), year, "off"))).toBe(sceneDigest(drawn(quiet(), year, "off")));
    expect(sceneDigest(drawn(contested(), year))).not.toBe(sceneDigest(drawn(quiet(), year)));
  });

  it("hatches a strip from its year and not before", () => {
    // Bug: a hatch outside its years.
    const from = Math.min(...history().strips.map((s) => s.from));
    const unhatched = { ...contested(), history: { ...history(), strips: [] } };
    expect(sceneDigest(drawn(contested(), from))).not.toBe(sceneDigest(drawn(unhatched, from)));
    expect(sceneDigest(drawn(contested(), from - 0.001))).toBe(sceneDigest(drawn(unhatched, from - 0.001)));
  });

  it("draws today the same whatever years were drawn before it", () => {
    // Bug: a cache keyed on the land alone, so an earlier year's realms stay on today's sheet.
    const first = sceneDigest(drawn(contested(), 1));
    drawn(contested(), 0.5);
    drawn(contested(), 0.7);
    expect(sceneDigest(drawn(contested(), 1))).toBe(first);
    expect(sceneDigest(drawn({ ...contested() }, 1))).toBe(first);
  });

  it("names a realm that is gone, in its own years only", () => {
    // Bug: names read from today's realms, so a fallen realm is never lettered in the years it lived.
    const gone = history().realms.find((r) => r.until !== undefined);
    if (!gone?.until) throw new Error("this land has a realm that fell");
    const names = (growth: number) => {
      const draw = landDrawOf(landInput({ model: contested(), growth }));
      return landCandidates(draw, new Map()).list.filter((c) => c.kind === "realm").map((c) => c.text);
    };
    expect(names(gone.until - 0.01)).toContain(gone.name);
    expect(names(1)).not.toContain(gone.name);
  });
});
