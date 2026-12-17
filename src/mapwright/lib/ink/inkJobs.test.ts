import { describe, expect, it, vi } from "vitest";
import {
  createInkQueue,
  createInkRunner,
  MAX_PIXELS,
  type InkEnv,
  type InkPhase,
  type InkReply,
  type InkRunner,
  type RenderJob,
  type RenderResult,
} from "@/mapwright/lib/ink/inkJobs";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import type { CanvasLike } from "@/mapwright/lib/ink/render";
import { recordingCanvases } from "@/mapwright/lib/ink/testCanvas";
import { testTown } from "@/mapwright/lib/ink/testTown";

const job = (over: Partial<RenderJob> = {}, options: Partial<RenderJob["options"]> = {}): RenderJob => ({
  kind: "render",
  recipe: {
    seed: 1456,
    strokes: [],
    pins: [],
    population: 90,
    order: null,
    sprawl: 0.5,
    fortification: 0.5,
    greenery: 0.5,
    locks: [],
  },
  options: { hand: "surveyor", paint: "flat", units: "feet", labels: true, furniture: true, pins: [], title: {}, ...options },
  size: { width: 400, height: 283 },
  pixelRatio: 2,
  view: { cx: 0, cy: 0, width: 420 },
  output: "bitmap",
  ...over,
});

function harness() {
  const canvases = recordingCanvases();
  const composed: CanvasLike[] = [];
  const generate = vi.fn(() => testTown());
  const env: InkEnv = {
    makeCanvas: canvases.make,
    loadFonts: async () => [],
    measure: fakeMeasurer,
    generate,
    toBitmap: async (canvas) => {
      composed.push(canvas);
      return {} as ImageBitmap;
    },
    toPng: async () => new Blob(),
  };
  /** The base and ink canvases the latest picture was made of, and its size. */
  const latest = () => {
    const out = composed[composed.length - 1];
    const [base, ink] = canvases.drawnOn(out);
    return { base, ink, width: out.width, height: out.height };
  };
  return { run: createInkRunner(env), generate, latest };
}

const grownTo = (population: number) => ({ recipe: { ...job().recipe, population } });

describe("the ink runner", () => {
  it("generates a town once, whatever population is asked of it", async () => {
    // Bug: the population in the model's cache key, so the slider regrows the town at every step.
    const { run, generate } = harness();
    await run(job(grownTo(90)));
    await run(job(grownTo(40)));
    expect(generate).toHaveBeenCalledTimes(1);
    await run(job({ recipe: { ...job().recipe, seed: 2 } }));
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("reports its phases in order", async () => {
    // Bug: a phase stamped before its work, which times the wrong thing.
    const phases: InkPhase[] = [];
    await harness().run(job(), (phase) => phases.push(phase));
    expect(phases).toEqual(["model", "scene", "base", "ink", "letters"]);
  });

  it("repaints only the base for a new paint, and only the ink for new lettering", async () => {
    // Bug: a paint change redrawing the linework, or names switched off leaving their halos cut.
    const { run, latest } = harness();
    await run(job());
    const first = latest();
    await run(job({}, { paint: "watercolour" }));
    const painted = latest();
    expect(painted.ink).toBe(first.ink);
    expect(painted.base).not.toBe(first.base);
    await run(job({}, { paint: "watercolour", labels: false }));
    expect(latest().base).toBe(painted.base);
    expect(latest().ink).not.toBe(painted.ink);
  });

  it("redraws both layers when the town has grown", async () => {
    // Bug: yesterday's houses composed under today's names.
    const { run, latest } = harness();
    await run(job(grownTo(40)));
    const first = latest();
    await run(job(grownTo(90)));
    expect(latest().base).not.toBe(first.base);
    expect(latest().ink).not.toBe(first.ink);
  });

  it("draws a draft at one pixel to the unit, and never past the canvas limit", async () => {
    // Bug: a dense phone drawing full size while the slider moves, or asking for a canvas no browser gives.
    const { run, latest } = harness();
    await run(job({ quality: "draft" }));
    expect(latest().width).toBe(400);
    await run(job({ pixelRatio: 100 }));
    const { width, height } = latest();
    expect(width * height).toBeLessThanOrEqual(MAX_PIXELS);
    expect(width * height).toBeGreaterThan(MAX_PIXELS * 0.99);
  });
});

describe("the ink queue", () => {
  const result = {} as RenderResult;

  async function serve(outputs: RenderJob["output"][]) {
    const replies: InkReply[] = [];
    const ran: RenderJob["output"][] = [];
    const run: InkRunner = async (asked) => {
      ran.push(asked.output);
      return result;
    };
    const send = createInkQueue(run, (reply) => replies.push(reply));
    outputs.forEach((output, i) => send({ id: i + 1, job: job({ output }) }));
    await vi.waitFor(() => expect(replies).toHaveLength(outputs.length));
    return { replies, ran };
  }

  it("skips a picture for the screen that a later one replaces, and says so", async () => {
    // Bug: every slider position drawn in turn, or a skipped job never answered.
    const { replies, ran } = await serve(["bitmap", "bitmap", "bitmap"]);
    expect(ran).toEqual(["bitmap"]);
    expect(replies.map((r) => ("ok" in r ? [r.id, r.ok] : r))).toEqual([[1, false], [2, false], [3, true]]);
  });

  it("never skips a saved picture", async () => {
    // Bug: a download lost because the slider moved after it.
    const { ran } = await serve(["png", "bitmap", "png"]);
    expect(ran).toEqual(["png", "bitmap", "png"]);
  });

  it("answers with the message of a failed job and carries on", async () => {
    // Bug: one throw leaving the queue draining for ever.
    const replies: InkReply[] = [];
    const run: InkRunner = async (asked) => {
      if (asked.pixelRatio === 2) throw new Error("too large");
      return result;
    };
    const send = createInkQueue(run, (reply) => replies.push(reply));
    send({ id: 1, job: job({ output: "png" }) });
    send({ id: 2, job: job({ output: "png", pixelRatio: 1 }) });
    await vi.waitFor(() => expect(replies).toHaveLength(2));
    expect(replies[0]).toEqual({ id: 1, ok: false, message: "too large" });
    expect(replies[1]).toEqual({ id: 2, ok: true, result });
  });
});
