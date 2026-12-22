import { describe, expect, it, vi } from "vitest";
import { createInkQueue, createInkRunner, type InkEnv, type InkReply, type TownRenderJob } from "@/mapwright/lib/ink/inkJobs";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import * as sceneModule from "@/mapwright/lib/ink/scene";
import { recordingCanvases } from "@/mapwright/lib/ink/testCanvas";
import { testTown } from "@/mapwright/lib/ink/testTown";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import type { TownModel, TownRecipe } from "@/mapwright/public/town";

const recipe: TownRecipe = { seed: 1456, strokes: [], pins: [], population: 2800, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5, locks: [] };
const named = (name: string): TownRecipe => ({ ...recipe, site: { name } });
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

const townName = (model: TownModel) => model.labels.find((label) => label.id === "town")?.texts[0].text;

/** A device store shared by the runners made over it, as one device is by two visits. */
function device() {
  const kept = new Map<string, TownModel>();
  return {
    kept,
    ticket: vi.fn(async () => 0),
    read: vi.fn(async (key: string) => kept.get(key) ?? null),
    keep: vi.fn(async (key: string, model: TownModel) => void kept.set(key, model)),
  };
}

function visit(towns: InkEnv["towns"]) {
  const canvases = recordingCanvases();
  const generate = vi.fn((_grown: TownRecipe) => testTown());
  const env: InkEnv = {
    makeCanvas: canvases.make,
    loadFonts: async () => [],
    measure: fakeMeasurer,
    generate,
    towns,
    generateLand: () => {
      throw new Error("a town test asked for a land");
    },
    detailLand: () => {
      throw new Error("a town test asked for a land");
    },
    toBitmap: async () => ({}) as ImageBitmap,
    toPng: async () => new Blob(),
  };
  return { run: createInkRunner(env), generate };
}

describe("the ink runner and the towns it keeps", () => {
  it("grows once for two windows of one town with different names (bug: every district regrows its town)", async () => {
    const { run, generate } = visit(device());
    await run(job({ recipe: named("Docks") }));
    await run(job({ recipe: named("Old Ward") }));
    await run(job());
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("draws the name each job asks for on a held town (bug: one district's title stays on another)", async () => {
    const built = vi.spyOn(sceneModule, "buildScene");
    const { run } = visit(device());
    await run(job({ recipe: named("Docks") }));
    await run(job({ recipe: named("Old Ward") }));
    // The ink layer is cut again, and from a town that goes by the new name.
    expect(built).toHaveBeenCalledTimes(2);
    expect(built.mock.calls.map(([input]) => townName(input.model))).toEqual(["Docks", "Old Ward"]);
    expect(built.mock.calls[1][0].parts).toMatchObject({ ink: true });
    built.mockRestore();
  });

  it("reads a town grown on an earlier visit instead of growing it (bug: a reopen waits for the growing again)", async () => {
    const towns = device();
    const before = visit(towns);
    await before.run(job({ recipe: named("Docks") }));
    before.run.replied();
    const after = visit(towns);
    const built = vi.spyOn(sceneModule, "buildScene");
    await after.run(job({ recipe: named("Old Ward") }));
    expect(after.generate).not.toHaveBeenCalled();
    expect(townName(built.mock.calls[0][0].model)).toBe("Old Ward");
    built.mockRestore();
  });

  it("stores a grown town only after the reply is posted (bug: storing delays the picture)", async () => {
    const towns = device();
    const { run } = visit(towns);
    const order: string[] = [];
    towns.keep.mockImplementation(async () => void order.push("keep"));
    await new Promise<void>((done) => {
      const queue = createInkQueue(run, (reply: InkReply) => {
        if (!("ok" in reply)) return;
        order.push("reply");
        setTimeout(done, 0);
      });
      queue({ id: 1, job: job() });
    });
    expect(order).toEqual(["reply", "keep"]);
  });

  it("takes the ticket before it grows (bug: a town being grown at sign-out is stored for the next account)", async () => {
    let signOuts = 0;
    const towns = device();
    towns.ticket.mockImplementation(async () => signOuts);
    const { run, generate } = visit(towns);
    generate.mockImplementation(() => {
      signOuts += 1;
      return testTown();
    });
    await run(job());
    run.replied();
    expect(towns.keep.mock.calls[0]).toEqual([expect.any(String), expect.anything(), 0]);
  });

  it("still draws over a store that throws (bug: blocked storage fails the map)", async () => {
    const towns = device();
    towns.read.mockRejectedValue(new Error("SecurityError"));
    towns.keep.mockRejectedValue(new Error("QuotaExceededError"));
    const { run, generate } = visit(towns);
    await expect(run(job())).resolves.toMatchObject({ bitmap: expect.anything() });
    run.replied();
    expect(generate).toHaveBeenCalledTimes(1);
  });
});
