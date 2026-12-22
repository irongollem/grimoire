import { describe, expect, it, vi } from "vitest";
import { createInkQueue, createInkRunner, MAX_PIXELS, type InkEnv, type InkPhase, type InkReply } from "@/mapwright/lib/ink/inkJobs";
import type { LandRenderJob } from "@/mapwright/lib/ink/land/landJobs";
import { landOptions } from "@/mapwright/lib/ink/land/landSceneKit";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import type { CanvasLike } from "@/mapwright/lib/ink/render";
import { recordingCanvases } from "@/mapwright/lib/ink/testCanvas";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { regionModel } from "@/mapwright/lib/land/regionShape";
import { DETAIL_WIDTH } from "@/mapwright/lib/land/detailParams";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import type { LandDetail, LandModel, LandRecipe } from "@/mapwright/public/land";
import type { View } from "@/mapwright/public/types";
import { BASE_LOD } from "@/mapwright/lib/land/params";

const region: View = { cx: 10_000, cy: -20_000, width: DETAIL_WIDTH / 4 };

const job = (over: Partial<LandRenderJob> = {}, recipe: Partial<LandRecipe> = {}): LandRenderJob => ({
  kind: "render-land",
  recipe: rolledLand(recipe),
  options: landOptions(),
  size: { width: 400, height: 283 },
  pixelRatio: 2,
  view: null,
  output: "bitmap",
  ...over,
});

function harness() {
  const canvases = recordingCanvases();
  const composed: CanvasLike[] = [];
  const generateLand = vi.fn((recipe: LandRecipe): LandModel => landOf(rolledLand({ seed: 7, landmass: recipe.landmass })));
  const detailLand = vi.fn(
    (model: LandModel): LandDetail => ({ lod: 9, grid: model.grid, hamlets: [], tracks: [], fields: [], brooks: [] }),
  );
  const env: InkEnv = {
    makeCanvas: canvases.make,
    loadFonts: async () => [],
    measure: fakeMeasurer,
    generate: () => {
      throw new Error("a land test asked for a town");
    },
    generateLand,
    detailLand,
    toBitmap: async (canvas) => {
      composed.push(canvas);
      return { close: vi.fn() } as unknown as ImageBitmap;
    },
    toPng: async () => new Blob(["png"]),
  };
  const latest = () => {
    const out = composed[composed.length - 1];
    const [base, ink] = canvases.drawnOn(out);
    return { base, ink, width: out.width, height: out.height };
  };
  return { run: createInkRunner(env), env, generateLand, detailLand, latest };
}

describe("the land half of the ink runner", () => {
  it("makes the land once, whatever the year, the hand, the paint, the mood or the zoning", async () => {
    // Bug: the year (or a style) in the model's key, so every slider step regenerates a continent.
    const { run, generateLand } = harness();
    await run(job());
    await run(job({}, { growth: 0.3 }));
    await run(job({ options: landOptions({ hand: "monk" }) }));
    await run(job({ options: landOptions({ paint: "ink" }) }));
    await run(job({ options: landOptions({ mood: { ...DEFAULT_MOOD, light: "night" } }) }));
    await run(job({ options: landOptions({ zoning: "filled" }) }));
    await run(job({ options: landOptions({ culture: "dwarven" }) }));
    expect(generateLand).toHaveBeenCalledTimes(1);
  }, 30_000);

  it("redraws the ground when the cause becomes fire or flood, and not for frost", async () => {
    // Bug: Fire picked after the plain Ruined keeps the cached green ground and woods wash under black stakes.
    const { run, latest } = harness();
    const ruined = (cause?: "frost" | "fire" | "flood") => job({ options: landOptions({ decline: "ruined", cause }) });
    await run(ruined());
    const plain = latest().base;
    await run(ruined("frost"));
    expect(latest().base).toBe(plain);
    await run(ruined("fire"));
    const burned = latest().base;
    expect(burned).not.toBe(plain);
    await run(ruined("flood"));
    expect(latest().base).not.toBe(burned);
  });

  it("makes the land again for a new seed, landmass, brokenness, climate, stroke or pin", async () => {
    // Bug: a recipe field left out of the model's key, so the change draws the old land.
    const { run, generateLand } = harness();
    await run(job());
    const changes: Partial<LandRecipe>[] = [
      { seed: 8 },
      { landmass: 0.7 },
      { broken: 0.9 },
      { climate: { north: 0.1, south: 0.9 } },
      { strokes: [{ id: "s", kind: "sea", radius: 20_000, paths: [[[0, 0]]] }] },
      { pins: [{ id: "p", kind: "capital", x: 0, y: 0 }] },
    ];
    for (const [i, change] of changes.entries()) {
      await run(job({}, change));
      expect(generateLand).toHaveBeenCalledTimes(i + 2);
    }
  });

  it("keeps two lands and lets the oldest go", async () => {
    // Bug: every land ever drawn kept, which holds tens of megabytes a roll; or the newest evicted.
    const { run, generateLand } = harness();
    for (const seed of [1, 2, 3]) await run(job({}, { seed }));
    expect(generateLand).toHaveBeenCalledTimes(3);
    await run(job({}, { seed: 3 }));
    await run(job({}, { seed: 2 }));
    expect(generateLand).toHaveBeenCalledTimes(3);
    await run(job({}, { seed: 1 }));
    expect(generateLand).toHaveBeenCalledTimes(4);
    // 3 was the oldest when 1 came, so 2 is still held and 3 is not.
    await run(job({}, { seed: 2 }));
    expect(generateLand).toHaveBeenCalledTimes(4);
    await run(job({}, { seed: 3 }));
    expect(generateLand).toHaveBeenCalledTimes(5);
  });

  it("builds the closer window for a region view, and none for the whole land", async () => {
    // Bug: detail built for the whole sheet (slow, and hamlets drawn at 640 km), or never built for a region.
    const { run, detailLand } = harness();
    const whole = await run(job());
    expect(detailLand).not.toHaveBeenCalled();
    expect(whole.detail).toBeNull();
    const close = await run(job({ view: region }));
    expect(detailLand).toHaveBeenCalledTimes(1);
    expect(close.detail?.lod).toBe(9);
    // A view just wider than the detail limit is still the base land.
    await run(job({ view: { cx: 0, cy: 0, width: DETAIL_WIDTH * 1.01 } }));
    expect(detailLand).toHaveBeenCalledTimes(1);
  });

  it("keeps the window for a restyle and builds it again for another view or land", async () => {
    // Bug: the window rebuilt on every hand change, or kept for another view (the fields of the last place).
    const { run, detailLand } = harness();
    await run(job({ view: region }));
    await run(job({ view: region, options: landOptions({ hand: "monk" }) }));
    await run(job({ view: region }, { growth: 0.2 }));
    expect(detailLand).toHaveBeenCalledTimes(1);
    await run(job({ view: { ...region, cx: region.cx + 500 } }));
    expect(detailLand).toHaveBeenCalledTimes(2);
    await run(job({ view: { ...region, cx: region.cx + 500 } }, { landmass: 0.6 }));
    expect(detailLand).toHaveBeenCalledTimes(3);
  });

  it("frames the whole sheet when no view is given", async () => {
    // Bug: a null view framed on the origin at some default width, so a kept land shows a corner of itself.
    const answer = await harness().run(job());
    expect(answer.view).toEqual({ cx: 0, cy: 0, width: 640_000 });
  });

  it("redraws what the year changes, and only that", async () => {
    // Bug: the year missing from the layer keys, so the slider moves nothing; or a paint redrawing the ink.
    const { run, latest } = harness();
    await run(job());
    const first = latest();
    await run(job({}, { growth: 0.3 }));
    const younger = latest();
    expect(younger.base).not.toBe(first.base);
    expect(younger.ink).not.toBe(first.ink);
    await run(job({ options: landOptions({ paint: "ink" }) }, { growth: 0.3 }));
    const painted = latest();
    expect(painted.ink).toBe(younger.ink);
    expect(painted.base).not.toBe(younger.base);
    await run(job({ options: landOptions({ paint: "ink", labels: false }) }, { growth: 0.3 }));
    expect(latest().base).toBe(painted.base);
    expect(latest().ink).not.toBe(painted.ink);
    await run(job({ options: landOptions({ paint: "ink", labels: false, zoning: "filled" }) }, { growth: 0.3 }));
    expect(latest().base).not.toBe(painted.base);
  });

  it("reports its phases in order, and answers with what was made", async () => {
    // Bug: a phase stamped before its work, which times the wrong thing; or no counts for the bench.
    const phases: InkPhase[] = [];
    const answer = await harness().run(job(), (phase) => phases.push(phase));
    expect(phases).toEqual(["model", "scene", "base", "ink", "letters"]);
    expect(answer.land.settlements).toBeGreaterThan(0);
    expect(answer.growth).toBe(1);
    expect(answer.name.length).toBeGreaterThan(0);
  });

  it("gives a blob for a png and never past the canvas limit", async () => {
    // Bug: a png job answering with a bitmap; or a dense ratio asking for a canvas no browser gives.
    const { run, latest } = harness();
    const saved = await run(job({ output: "png" }));
    expect(saved.png).toBeInstanceOf(Blob);
    expect(saved.bitmap).toBeUndefined();
    await run(job({ pixelRatio: 100 }));
    const { width, height } = latest();
    expect(width * height).toBeLessThanOrEqual(MAX_PIXELS);
    await run(job({ quality: "draft" }));
    expect(latest().width).toBe(260);
  });

  it("draws a drag step on a coarser land with no names, and keeps the full lands through it", async () => {
    // Bug: a slider drag making the full land at every step (700 ms each), or its drafts pushing the kept land out.
    const { run, generateLand } = harness();
    await run(job());
    const draft = await run(job({ quality: "draft" }, { landmass: 0.7 }));
    expect(generateLand.mock.calls[1]).toEqual([expect.anything(), BASE_LOD + 1]);
    expect(draft.counts.ops).toBeGreaterThan(0);
    expect(draft.dropped).toEqual([]);
    await run(job({ quality: "draft" }, { landmass: 0.8 }));
    await run(job());
    await run(job({ quality: "draft" }, { growth: 0.3 }));
    expect(generateLand).toHaveBeenCalledTimes(3);
  });

  it("refuses a job after dispose, and frees its layers", async () => {
    // Bug: dispose leaving the land's canvases and models held, or a stopped renderer still drawing lands.
    const { run, latest, generateLand } = harness();
    await run(job());
    const kept = latest();
    run.dispose();
    expect(kept.base.width).toBe(0);
    await expect(run(job())).rejects.toThrow("stopped");
    expect(generateLand).toHaveBeenCalledTimes(1);
  });
});

describe("the land runner and held stretches", () => {
  /** A square of 12 km round the middle of a border of today. */
  function ringOnBorder(recipe: LandRecipe) {
    const model = landOf(recipe);
    const line = model.borders[0].points;
    const [x, y] = line[Math.floor(line.length / 2)];
    const ring: [number, number][] = [
      [x - 6000, y - 6000],
      [x + 6000, y - 6000],
      [x + 6000, y + 6000],
      [x - 6000, y + 6000],
    ];
    return { model, ring };
  }
  const contested = () => rolledLand({ seed: 7, contested: 0.5 });

  it("answers a hold job without drawing, found only where a border runs", async () => {
    // Bug: the hold drawn like a picture (a second per ring), or a ring in open sea accepted as a held stretch.
    const { run, generateLand, env } = harness();
    generateLand.mockImplementation((recipe: LandRecipe) => landOf(recipe));
    const drawn = vi.spyOn(env, "toBitmap");
    const recipe = contested();
    const { ring } = ringOnBorder(recipe);
    const ask = (of: [number, number][]) => run({ ...job({ output: "hold", hold: { id: "h", ring: of } }), recipe });
    const found = await ask(ring);
    expect(found).toMatchObject({ hold: { found: true } });
    const sea = await ask([
      [-319_000, -225_000],
      [-309_000, -225_000],
      [-309_000, -215_000],
    ]);
    expect(sea).toMatchObject({ hold: { found: false } });
    expect(drawn).not.toHaveBeenCalled();
    expect(found.bitmap).toBeUndefined();
  });

  it("makes the land again for a changed contested or hold, and not for a year on a land with a history", async () => {
    // Bug: a hold or the dial left out of the model's key, so the border still moves; or the year regenerating.
    const { run, generateLand } = harness();
    await run(job({}, { contested: 0.5 }));
    await run(job({}, { contested: 0.5, growth: 0.3 }));
    expect(generateLand).toHaveBeenCalledTimes(1);
    await run(job({}, { contested: 0.6 }));
    expect(generateLand).toHaveBeenCalledTimes(2);
    await run(job({}, { contested: 0.6, holds: [{ id: "h", ring: [[0, 0], [9000, 0], [9000, 9000]] }] }));
    expect(generateLand).toHaveBeenCalledTimes(3);
  });

  it("answers the stretches each hold holds, lying on the borders as drawn", async () => {
    // Bug: the highlight laid on the lattice's line and not the warped one, kilometres off the border on screen.
    const { run, generateLand } = harness();
    generateLand.mockImplementation((recipe: LandRecipe) => landOf(recipe));
    const recipe = contested();
    const { ring } = ringOnBorder(recipe);
    const held = { ...recipe, holds: [{ id: "h", ring }] };
    const answer = await run({ ...job(), recipe: held });
    expect(answer.held.map((h) => h.id)).toEqual(["h"]);
    const points = answer.held[0].lines.flat();
    expect(points.length).toBeGreaterThan(0);
    const drawn = regionModel(landOf(held)).borders;
    const off = points.map(([x, y]) => Math.min(...drawn.map((b) => nearestOnPolyline(b.points, x, y).distance)));
    const mean = off.reduce((a, b) => a + b, 0) / off.length;
    expect(mean).toBeLessThan(600);
    expect((await run({ ...job({ quality: "draft" }), recipe: held })).held).toEqual([]);
  });

  it("answers nothing held for a land with no history", async () => {
    // Bug: a hold on a quiet land throwing on a history that is not there.
    const { run, generateLand } = harness();
    generateLand.mockImplementation((recipe: LandRecipe) => landOf(recipe));
    const recipe = rolledLand({ seed: 7 });
    const { ring } = ringOnBorder(recipe);
    expect((await run({ ...job(), recipe: { ...recipe, holds: [{ id: "h", ring }] } })).held).toEqual([]);
  });
});

describe("the queue with lands", () => {
  it("answers a land bitmap a later one replaces with the supersede reply, and draws only the later", async () => {
    // Bug: a stale land bitmap drawn and posted after a newer one was asked for.
    const { run, env } = harness();
    const toBitmap = vi.spyOn(env, "toBitmap");
    const replies: InkReply[] = [];
    const send = createInkQueue(run, (reply) => replies.push(reply));
    send({ id: 1, job: job({}, { growth: 0.2 }) });
    send({ id: 2, job: job({}, { growth: 0.9 }) });
    await vi.waitFor(() => expect(replies.filter((reply) => "ok" in reply)).toHaveLength(2));
    const answers = replies.filter((reply) => "ok" in reply);
    expect(answers[0]).toMatchObject({ id: 1, ok: false, superseded: true });
    expect(answers[1]).toMatchObject({ id: 2, ok: true });
    expect(toBitmap).toHaveBeenCalledTimes(1);
    send.dispose();
  });
});

describe("the land runner and the names to leave off", () => {
  it("redraws the ink when they change (bug: Keep composes the lettering already drawn)", async () => {
    const { run, latest } = harness();
    await run(job());
    const before = latest().ink;
    await run(job({ options: { ...landOptions(), unlettered: ["Ashford"] } }));
    expect(latest().ink).not.toBe(before);
  });
});
