import { describe, expect, it, vi } from "vitest";
import { createInkClient, type InkWorkerLike } from "@/mapwright/lib/ink/inkClient";
import { createInkQueue, createInkRunner, type InkEnv, type InkReply, type InkRunner, type TownRenderJob } from "@/mapwright/lib/ink/inkJobs";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import type { CanvasLike } from "@/mapwright/lib/ink/render";
import { recordingCanvases } from "@/mapwright/lib/ink/testCanvas";
import { testTown } from "@/mapwright/lib/ink/testTown";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";

const recipe: TownRenderJob["recipe"] = { seed: 1456, strokes: [], pins: [], population: 2800, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5, locks: [] };
const job = (over: Partial<TownRenderJob> = {}): TownRenderJob => ({
  kind: "render",
  recipe,
  options: { hand: "quill", paint: "flat", mood: DEFAULT_MOOD, culture: "human", decline: "none", units: "feet", labels: true, furniture: true, pins: [], title: {} },
  size: { width: 400, height: 283 },
  pixelRatio: 1,
  view: null,
  output: "bitmap",
  ...over,
});
const frame = { cx: 0, cy: 0, squares: 24 };
const cutPin = { id: "c", kind: "cut" as const, x: 900, y: 0, locationId: "place-1" };

function harness() {
  const canvases = recordingCanvases();
  const composed: CanvasLike[] = [];
  const made: CanvasLike[] = [];
  const generate = vi.fn(testTown);
  const env: InkEnv = {
    makeCanvas: (w, h) => {
      const canvas = canvases.make(w, h);
      made.push(canvas);
      return canvas;
    },
    loadFonts: async () => [],
    measure: fakeMeasurer,
    generate,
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
  const layers = () => canvases.drawnOn(composed[composed.length - 1]);
  return { run: createInkRunner(env), generate, made, layers };
}

describe("the ink runner and a cut", () => {
  it("answers a cut from the town and draws nothing (bug: a cut paints over the sheet)", async () => {
    const { run, made } = harness();
    const answer = await run(job({ output: "cut", cut: frame }));
    expect(answer.cutting?.cut.size).toBe(24);
    expect(answer.cutting?.counts.buildings).toBeGreaterThan(0);
    expect(made).toHaveLength(0);
  });

  it("hands the cut the recipe's brushed cliffs (bug: a crest on the drawing and none on the battle map)", async () => {
    const { run } = harness();
    const strokes = [{ id: "c", kind: "cliff" as const, radius: 30, paths: [[[-12, 30], [12, 30]] as [number, number][]] }];
    const answer = await run(job({ output: "cut", cut: frame, recipe: { ...recipe, strokes } }));
    expect(answer.cutting?.cut.lines.filter((l) => l.type === "cliff")).not.toEqual([]);
  });

  it("neither regrows nor reframes the town for a cut's pin (bug: confirming a cut freezes the screen and shifts the map)", async () => {
    const { run, generate } = harness();
    const before = await run(job());
    const after = await run(job({ recipe: { ...recipe, pins: [cutPin] } }));
    expect(generate).toHaveBeenCalledTimes(1);
    expect(after.view).toEqual(before.view);
  });

  it("draws a close-up beside the sheet's layers (bug: every close-up throws the sheet's layers away)", async () => {
    const { run, layers } = harness();
    await run(job());
    const sheet = layers();
    await run(job({ output: "closeup", view: { cx: 0, cy: 0, width: 36 }, size: { width: 800, height: 800 } }));
    const close = layers();
    expect(close[0]).not.toBe(sheet[0]);
    await run(job());
    expect(layers()[0]).toBe(sheet[0]);
    expect(layers()[1]).toBe(sheet[1]);
    expect((close[0] as CanvasLike).width).toBe(0);
  });
});

describe("a close-up and the drawings around it", () => {
  it("are none of them skipped by the queue (bug: a close-up leaves the sheet undrawn, or never arrives)", async () => {
    const run: InkRunner = async () => ({}) as never;
    const replies: InkReply[] = [];
    const queue = createInkQueue(run, (reply) => replies.push(reply));
    queue({ id: 1, job: job() });
    queue({ id: 2, job: job({ output: "closeup" }) });
    queue({ id: 3, job: job({ output: "closeup" }) });
    await vi.waitFor(() => expect(replies).toHaveLength(3));
    expect(replies.every((reply) => "ok" in reply && reply.ok)).toBe(true);
  });

  it("are none of them rejected by the client (bug: the same, on the page's side)", async () => {
    const sent: number[] = [];
    let worker!: InkWorkerLike;
    const client = createInkClient(() => (worker = { onmessage: null, onerror: null, postMessage: (m) => sent.push(m.id), terminate: () => {} }));
    const asked = [client.render(job()), client.render(job({ output: "closeup" })), client.render(job({ output: "closeup" }))];
    for (const id of sent) worker.onmessage?.({ data: { id, ok: true, result: { souls: id } } } as unknown as MessageEvent<InkReply>);
    expect((await Promise.all(asked)).map((r) => r.souls)).toEqual([1, 2, 3]);
  });
});
