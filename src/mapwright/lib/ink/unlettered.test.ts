/*
 * The kept picture is what players see, so it letters no child place of its map (#1460): a place they have not been
 * shown must not be named on it, pinned or not.
 */
import { describe, expect, it } from "vitest";
import { createInkRunner, type InkEnv, type TownRenderJob } from "@/mapwright/lib/ink/inkJobs";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import type { CanvasLike } from "@/mapwright/lib/ink/render";
import { recordingCanvases } from "@/mapwright/lib/ink/testCanvas";
import { testTown } from "@/mapwright/lib/ink/testTown";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";

const job = (over: Partial<TownRenderJob> = {}, unlettered?: string[]): TownRenderJob => ({
  kind: "render",
  recipe: { seed: 1456, strokes: [], pins: [], population: 2800, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5, locks: [] },
  options: { hand: "quill", paint: "flat", mood: DEFAULT_MOOD, culture: "human", decline: "none", units: "feet", labels: true, furniture: true, pins: [], title: {}, unlettered },
  size: { width: 1600, height: 1131 },
  pixelRatio: 1,
  view: null,
  output: "names",
  ...over,
});

function harness() {
  const canvases = recordingCanvases();
  const composed: CanvasLike[] = [];
  const made: CanvasLike[] = [];
  const env: InkEnv = {
    makeCanvas: (w, h) => {
      const canvas = canvases.make(w, h);
      made.push(canvas);
      return canvas;
    },
    loadFonts: async () => [],
    measure: fakeMeasurer,
    generate: testTown,
    generateLand: () => {
      throw new Error("a town test asked for a land");
    },
    detailLand: () => {
      throw new Error("a town test asked for a land");
    },
    toBitmap: async (canvas) => {
      composed.push(canvas);
      return {} as ImageBitmap;
    },
    toPng: async () => new Blob(),
  };
  const inkLayer = () => canvases.drawnOn(composed[composed.length - 1])[1];
  return { run: createInkRunner(env), made, inkLayer };
}

describe("names left off a town", () => {
  it("letters none of them, whatever the case or spacing, and every other name", async () => {
    const { run, made } = harness();
    const all = (await run(job())).printed.map((name) => name.toLowerCase());
    expect(all).toEqual(expect.arrayContaining(["temple of the ford", "corn market"]));
    const left = (await run(job({}, [" temple OF the ford "]))).printed.map((name) => name.toLowerCase());
    expect(left).toEqual(all.filter((name) => name !== "temple of the ford"));
    // Asking what would be lettered paints nothing.
    expect(made).toHaveLength(0);
  });

  it("redraws the ink when the names to leave off change (bug: Keep composes the lettering already drawn)", async () => {
    const { run, inkLayer } = harness();
    await run(job({ output: "bitmap" }));
    const before = inkLayer();
    await run(job({ output: "bitmap" }, ["Temple of the Ford"]));
    expect(inkLayer()).not.toBe(before);
  });

  it("letters none of them on a battle map cut from the town (bug: the hidden place named in the fight)", async () => {
    const { run } = harness();
    const cut = { cx: 15, cy: -17, squares: 80 };
    const labels = async (names?: string[]) => (await run(job({ output: "cut", cut }, names))).cutting!.cut.labels.map((label) => label.text);
    expect(await labels()).toContain("Temple of the Ford");
    expect(await labels(["temple of the ford"])).not.toContain("Temple of the Ford");
  });
});
