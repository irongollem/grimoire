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
  type TownRenderJob,
  type RenderResult,
} from "@/mapwright/lib/ink/inkJobs";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import type { CanvasLike } from "@/mapwright/lib/ink/render";
import * as sceneModule from "@/mapwright/lib/ink/scene";
import { recordingCanvases } from "@/mapwright/lib/ink/testCanvas";
import { testTown } from "@/mapwright/lib/ink/testTown";
import type { InkScene } from "@/mapwright/lib/ink/types";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import type { TownModel } from "@/mapwright/public/town";

const job = (over: Partial<TownRenderJob> = {}, options: Partial<TownRenderJob["options"]> = {}): TownRenderJob => ({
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
  options: { hand: "surveyor", paint: "flat", mood: DEFAULT_MOOD, culture: "human", decline: "none", units: "feet", labels: true, furniture: true, pins: [], title: {}, ...options },
  size: { width: 400, height: 283 },
  pixelRatio: 2,
  view: { cx: 0, cy: 0, width: 420 },
  output: "bitmap",
  ...over,
});

function harness(towns: () => TownModel = testTown, fonts: () => string[] = () => []) {
  const canvases = recordingCanvases();
  const composed: CanvasLike[] = [];
  const made: CanvasLike[] = [];
  const generate = vi.fn(towns);
  const loadFonts = vi.fn(async (_hand: string, _culture: string, _texts?: readonly string[]) => fonts());
  const env: InkEnv = {
    makeCanvas: (w, h) => {
      const canvas = canvases.make(w, h);
      made.push(canvas);
      return canvas;
    },
    loadFonts,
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
  /** The base and ink canvases the latest picture was made of, and its size. */
  const latest = () => {
    const out = composed[composed.length - 1];
    const [base, ink] = canvases.drawnOn(out);
    return { base, ink, width: out.width, height: out.height };
  };
  return { run: createInkRunner(env), generate, latest, env, made, loadFonts };
}

const grownTo = (population: number) => ({ recipe: { ...job().recipe, population } });

describe("the ink runner", () => {
  it("answers with the water on the sheet, for a picture and for a lock", async () => {
    // Bug: no water in the answer, so the screen refuses every bridge and marks every kept one as stranded.
    const { run } = harness();
    const areas = testTown().water.map((body) => body.area);
    expect(areas.flat().length).toBeGreaterThan(0);
    expect((await run(job())).water).toEqual(areas);
    expect((await run(job({ output: "lock", lock: { id: "l", ring: [[-50, -50], [50, -50], [50, 50]] } }))).water).toEqual(areas);
  });

  it("draws the recipe's brushed cliffs, which the model does not hold", async () => {
    // Bug: the strokes' crests never handed to the scene, so a painted cliff does not show.
    const { run } = harness();
    const bare = await run(job());
    const cliff = { id: "c", kind: "cliff" as const, radius: 60, paths: [[[-90, 40], [90, 40]] as [number, number][]] };
    const painted = await run(job({ recipe: { ...job().recipe, strokes: [cliff] } }));
    expect(painted.counts.ops).toBeGreaterThan(bare.counts.ops);
  });

  it("frames the sheet on the recipe's paint when no view is given", async () => {
    // Bug: the strokes never handed to sheetFor, so paint beside the town is cut off on a kept or reopened sheet.
    const { run } = harness();
    const bare = await run(job({ view: null }));
    const lake = { id: "l", kind: "water" as const, radius: 40, paths: [[[230, 0]] as [number, number][]] };
    const painted = await run(job({ view: null, recipe: { ...job().recipe, strokes: [lake] } }));
    expect(painted.view.cx + painted.view.width / 2).toBeGreaterThanOrEqual(230);
    expect(painted.view.width).toBeGreaterThan(bare.view.width);
  });

  it("frames the sheet on the recipe's pins and lock rings when no view is given", async () => {
    // Bug: pins and lock rings never handed to sheetFor, so after a Reroll a pin beside the town is cut off the
    // sheet and clamped to its edge on Keep.
    const { run } = harness();
    const bare = await run(job({ view: null }));
    const edge = bare.view.cx + bare.view.width / 2;
    const pin = { id: "p", kind: "place" as const, x: edge + 20, y: bare.view.cy };
    const pinned = await run(job({ view: null, recipe: { ...job().recipe, pins: [pin] } }));
    expect(pinned.view.cx + pinned.view.width / 2).toBeGreaterThanOrEqual(pin.x);
    const ring: [number, number][] = [[edge + 5, 0], [edge + 28, 0], [edge + 28, 20], [edge + 5, 20]];
    const lock = { id: "l", ring, roads: [], lots: [], buildings: [], landmarks: [], squares: [], trees: [], names: {}, walls: [] };
    const locked = await run(job({ view: null, recipe: { ...job().recipe, locks: [lock] } }));
    expect(locked.view.cx + locked.view.width / 2).toBeGreaterThanOrEqual(edge + 28);
  });

  it("takes a lock from the recipe's town and draws nothing", async () => {
    // Bug: the lock job painting a picture, or locking from a town other than the recipe's.
    const { run, made, generate } = harness();
    const ring: [number, number][] = [
      [-200, -200],
      [200, -200],
      [200, 200],
      [-200, 200],
    ];
    const answer = await run(job({ output: "lock", lock: { id: "l", ring } }));
    expect(answer.lock?.id).toBe("l");
    expect(answer.lock!.buildings.length).toBeGreaterThan(0);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(made).toHaveLength(0);
  });

  it("names the landmarks standing at the recipe's population, and draws nothing", async () => {
    // Bug: a landmarks job painting a picture, or naming landmarks of the fully grown town on a young one.
    const { run, made } = harness();
    const grown = (await run(job({ ...grownTo(2800), output: "landmarks" }))).landmarks!;
    expect(grown.length).toBeGreaterThan(0);
    expect(grown.every((l) => l.name.length > 0 && l.at.length === 2)).toBe(true);
    expect((await run(job({ ...grownTo(0), output: "landmarks" }))).landmarks!.length).toBeLessThan(grown.length);
    expect(made).toHaveLength(0);
  });

  it("says what stands under a point at the recipe's population, and draws nothing", async () => {
    // Bug: a hit job painting a picture, or looking at the fully grown town instead of the moment on screen.
    const { run, made } = harness();
    const temple = testTown().landmarks[0];
    const hit = { point: temple.at, slopMetres: 2 };
    expect((await run(job({ ...grownTo(2800), output: "hit", hit }))).hit?.id).toBe(temple.id);
    expect((await run(job({ ...grownTo(0), output: "hit", hit }))).hit).toBeNull();
    expect(made).toHaveLength(0);
  });

  it("does not letter a landmark that is a place, on screen or on the kept picture", async () => {
    // Bug: the names filtered out of neither or only one output, so players read an unrevealed place's name.
    const town = testTown();
    const temple = town.landmarks[0];
    const pinned: TownModel = { ...town, landmarks: [{ ...temple, pin: "p" }] };
    const label = town.labels.find((entry) => entry.ref === temple.id)!;
    /** Whether the drawing tried to letter the temple's name, with room found for it or not. */
    const lettered = async (locationId: string | undefined, output: "bitmap" | "png") => {
      const { run } = harness(() => pinned);
      const pin = { id: "p", kind: "temple" as const, x: temple.at[0], y: temple.at[1], locationId };
      const scene = vi.spyOn(sceneModule, "buildScene");
      await run(job({ output, recipe: { ...job().recipe, population: 2800, pins: [pin] } }));
      const { placed, dropped } = scene.mock.results[0].value as InkScene;
      scene.mockRestore();
      return [...placed.map((entry) => entry.id), ...dropped].includes(label.id);
    };
    expect(await lettered(undefined, "bitmap")).toBe(true);
    expect(await lettered("place-1", "bitmap")).toBe(false);
    expect(await lettered("place-1", "png")).toBe(false);
  });

  it("hands the fonts every name it will letter, so a script they cannot draw is reported", async () => {
    // Bug: loadFonts called with the hand only, so fontsMissing stays empty for a Cyrillic or CJK name.
    const { run, loadFonts } = harness();
    await run(
      job({}, {
        pins: [{ id: "a", x: 0, y: 0, label: "Крепость", state: "free" }],
        title: { name: "城", dateLine: "Day 3" },
      }),
    );
    expect(loadFonts.mock.calls[0][2]).toEqual(["城", "Day 3", "Крепость"]);
  });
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

  it("redraws both layers for a new mood, and never regrows the town (bug: a night picture served from the day's cache, or a mood rebuilding the model)", async () => {
    const { run, latest, generate } = harness();
    for (const mood of [
      { ...DEFAULT_MOOD, light: "night" as const },
      { ...DEFAULT_MOOD, season: "winter" as const },
      { ...DEFAULT_MOOD, water: "lava" as const },
    ]) {
      await run(job());
      const first = latest();
      await run(job({}, { mood }));
      expect(latest().base).not.toBe(first.base);
      expect(latest().ink).not.toBe(first.ink);
    }
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("redraws both layers for a new culture, and never regrows the town (bug: a dwarven picture served from the human cache, or a culture rebuilding the model)", async () => {
    const { run, latest, generate, loadFonts } = harness();
    for (const culture of ["dwarven", "elven", "halfling"] as const) {
      await run(job());
      const first = latest();
      await run(job({}, { culture }));
      expect(latest().base).not.toBe(first.base);
      expect(latest().ink).not.toBe(first.ink);
      expect(loadFonts.mock.calls[loadFonts.mock.calls.length - 1].slice(0, 2)).toEqual(["surveyor", culture]);
    }
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("redraws both layers for a new decline, and never regrows the town (bug: a ruin served from the whole town's cache)", async () => {
    const { run, latest, generate } = harness();
    for (const decline of ["waning", "ruined", "abandoned"] as const) {
      await run(job());
      const first = latest();
      await run(job({}, { decline }));
      expect(latest().base).not.toBe(first.base);
      expect(latest().ink).not.toBe(first.ink);
    }
    expect(generate).toHaveBeenCalledTimes(1);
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

describe("the ink runner's cache", () => {
  it("draws a failed job's layers afresh next time", async () => {
    // Bug: the catch block keeping a half-drawn layer, which the next picture then composes.
    const { run, latest, env } = harness();
    await run(job());
    const first = latest();
    const toBitmap = env.toBitmap;
    env.toBitmap = async () => {
      throw new Error("no memory");
    };
    await expect(run(job())).rejects.toThrow("no memory");
    env.toBitmap = toBitmap;
    await run(job());
    expect(latest().base).not.toBe(first.base);
    expect(latest().ink).not.toBe(first.ink);
  });

  it("redraws the ink when the pins change, and the base not", async () => {
    // Bug: options.pins left out of the ink key, so a moved pin keeps its old marker.
    const { run, latest } = harness();
    await run(job());
    const first = latest();
    await run(job({}, { pins: [{ id: "a", x: 1, y: 1, label: "Inn", state: "free" }] }));
    expect(latest().ink).not.toBe(first.ink);
    expect(latest().base).toBe(first.base);
  });

  it("redraws both layers when the fonts that were missing change", async () => {
    // Bug: fontsMissing left out of the keys, so a picture drawn in stand-in letters is kept after the fonts arrive.
    let missing = ["Fell"];
    const { run, latest } = harness(testTown, () => missing);
    await run(job());
    const first = latest();
    missing = [];
    await run(job());
    expect(latest().base).not.toBe(first.base);
    expect(latest().ink).not.toBe(first.ink);
  });

  it("keeps the two latest ordinary towns and lets a large one go when small ones follow", async () => {
    // Bug: `.slice(-keep)` missing, so every town ever drawn stays; and the budget read from the new model only,
    // so a 9,000-building town stays beside the small one that came after it (#1456 review, bug 10a).
    const grown = (n: number): TownModel => {
      const town = testTown();
      return { ...town, buildings: Array.from({ length: n }, () => town.buildings[0]) };
    };
    const sizes = [10, 10, 10, 10];
    let at = 0;
    const small = harness(() => grown(sizes[at++]));
    const withSeed = (seed: number) => job({ recipe: { ...job().recipe, seed } });
    await small.run(withSeed(1));
    await small.run(withSeed(2));
    await small.run(withSeed(3));
    expect(small.generate).toHaveBeenCalledTimes(3);
    await small.run(withSeed(3));
    await small.run(withSeed(2));
    expect(small.generate).toHaveBeenCalledTimes(3);
    await small.run(withSeed(1));
    expect(small.generate).toHaveBeenCalledTimes(4);

    const counts = [9000, 10];
    let n = 0;
    const mixed = harness(() => grown(counts[n++ % 2]));
    await mixed.run(withSeed(1));
    await mixed.run(withSeed(2));
    await mixed.run(withSeed(1));
    expect(mixed.generate).toHaveBeenCalledTimes(3);
  });

  it("frees what it holds when disposed, and refuses a job after", async () => {
    // Bug: dispose freeing nothing: the models and the kept canvases stay until the page is gone.
    const { run, latest, generate, made } = harness();
    await run(job());
    const kept = latest();
    expect(kept.base.width).toBeGreaterThan(0);
    run.dispose();
    expect(kept.base.width).toBe(0);
    expect(kept.base.height).toBe(0);
    expect(kept.ink.width).toBe(0);
    await expect(run(job())).rejects.toThrow("stopped");
    expect(generate).toHaveBeenCalledTimes(1);
    expect(made.length).toBeGreaterThan(0);
  });
});

describe("the ink queue", () => {
  const result = {} as RenderResult;

  async function serve(outputs: TownRenderJob["output"][]) {
    const replies: InkReply[] = [];
    const ran: Parameters<InkRunner>[0]["output"][] = [];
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

  it("drops what is queued when disposed, and answers a later request with a refusal", async () => {
    // Bug: a disposed page still drawing every queued job on the main thread.
    const replies: InkReply[] = [];
    const ran: number[] = [];
    const dispose = vi.fn();
    const run: InkRunner = Object.assign(
      async (asked: RenderJob) => {
        ran.push(asked.pixelRatio);
        return result;
      },
      { dispose },
    );
    const send = createInkQueue(run, (reply) => replies.push(reply));
    send({ id: 1, job: job({ output: "png", pixelRatio: 1 }) });
    send({ id: 2, job: job({ output: "png", pixelRatio: 2 }) });
    send.dispose();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(ran).toEqual([]);
    expect(dispose).toHaveBeenCalledOnce();
    send({ id: 3, job: job({ output: "png" }) });
    expect(replies).toEqual([{ id: 3, ok: false, message: "The renderer was stopped." }]);
  });
});
