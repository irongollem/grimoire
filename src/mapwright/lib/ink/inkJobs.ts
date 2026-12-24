/*
 * One drawing job, from recipe to picture (#1456): what the worker does, and what the main thread does where
 * there is no worker. It owns the town models, in memory and on the device, so they never cross threads, and the two
 * kept layers.
 */
import { createLandHalf, type LandRenderJob, type LandRenderResult } from "@/mapwright/lib/ink/land/landJobs";
import { MAX_PIXELS } from "@/mapwright/lib/ink/pixels";
import { cutTown, type CutAnswer } from "@/mapwright/lib/cut/cutTown";
import type { CutFrame } from "@/mapwright/lib/cut/frame";
import { createFontLoader } from "@/mapwright/lib/ink/fontFiles";
import { cssFont } from "@/mapwright/lib/ink/raster";
import { nameLight, platedScene, type NameLight } from "@/mapwright/lib/ink/nameLight";
import { renderScene, type CanvasLike, type LayerCache, type MakeCanvas, type Plate, type RenderCtx } from "@/mapwright/lib/ink/render";
import { buildScene } from "@/mapwright/lib/ink/scene";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { hitTown } from "@/mapwright/lib/ink/townHit";
import { unnamedPlaces } from "@/mapwright/lib/ink/unnamedPlaces";
import type { PlaceTarget } from "@/mapwright/lib/place/madePlace";
import { keepTown, readTown, townTicket } from "@/mapwright/lib/place/townStore";
import type { GrowthWatcher, TownSnapshot } from "@/mapwright/lib/town/growth";
import { namedLandmarks, type NamedLandmark } from "@/mapwright/lib/town/landmarkNames";
import { lockRing } from "@/mapwright/lib/town/locks";
import { relabelTown } from "@/mapwright/lib/town/names";
import type { InkScene, Quality, TextMeasurer } from "@/mapwright/lib/ink/types";
import { cliffEdges } from "@/mapwright/lib/strokes";
import { landDetail } from "@/mapwright/lib/land/detail";
import { generateLand } from "@/mapwright/lib/land/generate";
import { stableJson } from "@/mapwright/lib/stableJson";
import { generateTown } from "@/mapwright/lib/town/generate";
import { bandOf, bornForPopulation } from "@/mapwright/lib/town/params";
import { populationAt, sheetFor } from "@/mapwright/lib/town/view";
import type { Culture, Hand, InkOptions } from "@/mapwright/public/ink";
import type { TownBand, TownLock, TownModel, TownNote, TownRecipe } from "@/mapwright/public/town";
import type { LandDetail, LandModel, LandRecipe } from "@/mapwright/public/land";
import type { Point, View } from "@/mapwright/public/types";

export { MAX_PIXELS };
/** Buildings the kept town models may hold between them: two ordinary towns, or one large one alone. */
const MODEL_BUDGET = 8000;
/** Models kept at most. */
const MODELS_KEPT = 2;

export interface TownRenderJob {
  kind: "render";
  recipe: TownRecipe;
  options: InkOptions;
  /** The sheet in sheet units. */
  size: { width: number; height: number };
  pixelRatio: number;
  /** Null frames the town at the recipe's population. */
  view: View | null;
  /**
   * "lock", "hit", "cut", "landmarks" and "names" draw nothing: they take `lock`, what stands at `hit`, the square `cut`,
   * the named landmarks standing, or the names the picture would letter, from the town the job's recipe makes. "closeup" is a picture of `view` that supersedes no drawing and is superseded by none,
   * drawn on layers of its own.
   */
  output: "bitmap" | "png" | "closeup" | "lock" | "hit" | "cut" | "landmarks" | "names";
  /** With "png" only: one half of the picture instead of the whole of it, on layers of its own. */
  plate?: Plate;
  /** With the lettering plate only: false leaves the street names off it. */
  smallNames?: boolean;
  lock?: { id: string; ring: Point[] };
  hit?: { point: Point; slopMetres: number };
  cut?: CutFrame;
  /** "draft" while a slider moves: ratio 1 and without the finest strokes. */
  quality?: Quality;
  /** Tell how the town grows while it is generated. Nothing is told for a town already held. */
  watch?: boolean;
}

/** A town or a land: told apart by `kind`. */
export type RenderJob = TownRenderJob | LandRenderJob;
export type AnyRenderResult = RenderResult | LandRenderResult;
export type { LandRenderJob, LandRenderResult };

export type InkPhase = "model" | "scene" | "base" | "ink" | "letters";

export interface InkEvent {
  id: number;
  phase: InkPhase;
}

export interface InkGrowth {
  id: number;
  snapshot: TownSnapshot;
}

export interface RenderResult {
  bitmap?: ImageBitmap;
  png?: Blob;
  lock?: TownLock;
  /** A "hit" job's answer: null where nothing stands. */
  hit?: PlaceTarget | null;
  /** A "cut" job's answer. */
  cutting?: CutAnswer;
  /** A "landmarks" job's answer: the named landmarks standing at the recipe's population. */
  landmarks?: NamedLandmark[];
  view: View;
  t: number;
  souls: number;
  band: TownBand;
  dropped: string[];
  /** The names lettered on the picture (`InkScene.printed`); empty for a job that draws none. */
  printed: string[];
  /** A lettering plate's: the names `smallNames` took off it, and how to light the painting under the rest. */
  left?: string[];
  light?: NameLight;
  counts: InkScene["counts"];
  notes: TownNote[];
  /** The water on the sheet, one set of closed rings a body, so the screen can tell where a bridge may stand. */
  water: Point[][][];
  fontsMissing: string[];
}

export interface InkRequest {
  id: number;
  job: RenderJob;
}

export type InkReply =
  | InkEvent
  | InkGrowth
  | { id: number; ok: true; result: AnyRenderResult }
  | { id: number; ok: false; message: string; superseded?: true; unsupported?: true };

/** What differs between a worker, a page and a test. */
export interface InkEnv {
  makeCanvas: MakeCanvas;
  loadFonts(hand: Hand, culture: Culture, texts?: readonly string[]): Promise<string[]>;
  measure: TextMeasurer;
  generate(recipe: TownRecipe, watch?: GrowthWatcher): TownModel;
  generateLand(recipe: LandRecipe, lod?: number): LandModel;
  detailLand(model: LandModel, recipe: LandRecipe, view: View): LandDetail;
  toBitmap(canvas: CanvasLike): Promise<ImageBitmap>;
  toPng(canvas: CanvasLike): Promise<Blob>;
  /** Grown towns kept on the device; absent keeps none. */
  towns?: {
    /** Taken before a town is read or grown, so that one outlived by a sign-out is not kept. */
    ticket(): Promise<number | null>;
    read(key: string): Promise<TownModel | null>;
    keep(key: string, model: TownModel, ticket: number | null): Promise<void>;
  };
}

export function browserEnv(makeCanvas: MakeCanvas): InkEnv {
  let ctx: (RenderCtx & Pick<CanvasRenderingContext2D, "measureText">) | null = null;
  return {
    makeCanvas,
    loadFonts: createFontLoader(),
    measure: {
      width: (text, font) => {
        ctx ??= makeCanvas(1, 1).getContext("2d") as RenderCtx & Pick<CanvasRenderingContext2D, "measureText">;
        ctx.font = cssFont(font);
        return ctx.measureText(text).width;
      },
    },
    generate: generateTown,
    towns: { ticket: townTicket, read: readTown, keep: keepTown },
    generateLand,
    detailLand: landDetail,
    toBitmap: async (canvas) =>
      "transferToImageBitmap" in canvas
        ? (canvas as unknown as OffscreenCanvas).transferToImageBitmap()
        : createImageBitmap(canvas as unknown as HTMLCanvasElement),
    toPng: (canvas) => {
      if ("convertToBlob" in canvas) return (canvas as unknown as OffscreenCanvas).convertToBlob({ type: "image/png" });
      return new Promise((resolve, reject) => {
        (canvas as unknown as HTMLCanvasElement).toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error("The picture could not be saved."))),
          "image/png",
        );
      });
    },
  };
}

/** What the queue takes: a job of either kind, answered with the result of its kind. */
export type InkRunner = ((job: RenderJob, onPhase?: (phase: InkPhase) => void, onGrowth?: GrowthWatcher) => Promise<AnyRenderResult>) & {
  /** Drops the kept models and layers; a job asked for afterwards is refused. */
  dispose?(): void;
  /** Called once a job's reply is on its way: what must not delay the picture is done here. */
  replied?(): void;
};

/** What `createInkRunner` makes: the same, with each kind of job answered with its own result. */
export interface TypedInkRunner extends InkRunner {
  (job: TownRenderJob, onPhase?: (phase: InkPhase) => void, onGrowth?: GrowthWatcher): Promise<RenderResult>;
  (job: LandRenderJob, onPhase?: (phase: InkPhase) => void): Promise<LandRenderResult>;
  (job: RenderJob, onPhase?: (phase: InkPhase) => void, onGrowth?: GrowthWatcher): Promise<AnyRenderResult>;
  dispose(): void;
  replied(): void;
}

export function createInkRunner(env: InkEnv): TypedInkRunner {
  let disposed = false;
  const land = createLandHalf(env, () => disposed);
  /** Most recently used last. */
  let models: { key: string; model: TownModel }[] = [];
  const cache: LayerCache = { base: null, ink: null };
  let keys = { base: "", ink: "" };

  /** Towns grown by the job in hand, not yet on the device. */
  let unkept: (() => Promise<void>)[] = [];

  async function grownOrKept(key: string, recipe: TownRecipe, watch?: GrowthWatcher): Promise<TownModel> {
    const ticket = (await env.towns?.ticket()) ?? null;
    // A store that fails costs the growing and never the picture.
    const stored = await env.towns?.read(key).catch(() => null);
    if (disposed) throw new Error("The renderer was stopped.");
    if (stored) return stored;
    const model = env.generate({ ...recipe, population: 0 }, watch);
    const towns = env.towns;
    if (towns) unkept.push(() => towns.keep(key, model, ticket));
    return model;
  }

  async function modelFor(key: string, recipe: TownRecipe, watch?: GrowthWatcher): Promise<TownModel> {
    const held = models.find((entry) => entry.key === key);
    // One town answers for every name it goes by.
    const model = relabelTown(held?.model ?? (await grownOrKept(key, recipe, watch)), recipe);
    // The budget follows what is held, whichever model is new: the oldest go until the rest fit (the newest stays).
    const kept = [...models.filter((entry) => entry.key !== key), { key, model }].slice(-MODELS_KEPT);
    let from = 0;
    let total = kept.reduce((sum, entry) => sum + entry.model.buildings.length, 0);
    while (from < kept.length - 1 && total > MODEL_BUDGET) total -= kept[from++].model.buildings.length;
    models = kept.slice(from);
    return model;
  }

  function release() {
    for (const layer of [cache.base, cache.ink]) {
      if (layer) layer.width = layer.height = 0;
    }
    cache.base = null;
    cache.ink = null;
    keys = { base: "", ink: "" };
  }

  async function runTown(job: TownRenderJob, onPhase?: (phase: InkPhase) => void, onGrowth?: GrowthWatcher): Promise<RenderResult> {
    const { recipe, options, size } = job;
    if (disposed) throw new Error("The renderer was stopped.");
    const fontsMissing = await env.loadFonts(options.hand, options.culture, [
      options.title.name,
      options.title.sentence,
      options.title.dateLine,
      ...options.pins.map((pin) => pin.label),
    ].filter((text): text is string => typeof text === "string"));
    if (disposed) throw new Error("The renderer was stopped.");
    // A cut's pin only says where a battle map was taken from: it neither regrows the town nor widens the sheet.
    const pins = recipe.pins.filter((pin) => pin.kind !== "cut");
    const grown = { ...recipe, pins };
    const { name: siteName, ...site } = recipe.site ?? {};
    const modelKey = stableJson({ ...grown, population: 0, site: Object.keys(site).length > 0 ? site : undefined });
    const model = await modelFor(modelKey, grown, job.watch ? onGrowth : undefined);
    onPhase?.("model");

    const t = bornForPopulation(recipe.population);
    const view = job.view ?? sheetFor(model, t, size.width / size.height, recipe.strokes, {
        pins,
        rings: recipe.locks.map((lock) => lock.ring),
      });
    const asked = job.lock
      ? { lock: lockRing(model, job.lock.id, job.lock.ring) }
      : job.hit
        ? { hit: hitTown(model, t, job.hit.point, job.hit.slopMetres) }
        : job.cut
          ? {
              cutting: cutTown(model, t, job.cut, {
                seed: recipe.seed,
                cornerJitter: HAND_SPECS[options.hand].cornerJitter,
                pins: recipe.pins,
                decline: options.decline,
                cause: options.cause,
                scars: options.scars,
                unlettered: options.unlettered,
                cliffs: [...cliffEdges(recipe.strokes), ...model.crags],
              }),
            }
          : job.output === "landmarks"
            ? { landmarks: namedLandmarks(model, t) }
            : null;
    if (asked) {
      const souls = populationAt(model, t);
      return {
        ...asked,
        view,
        t,
        souls,
        band: bandOf(souls),
        dropped: [],
        printed: [],
        counts: { buildings: model.buildings.length, standing: 0, ops: 0 },
        notes: model.notes,
        water: model.water.map((body) => body.area),
        fontsMissing,
      };
    }
    const plate = job.output === "png" ? job.plate : undefined;
    const scene = (parts: { base: boolean; ink: boolean }) =>
      buildScene({
        model: unnamedPlaces(model, recipe.pins),
        t,
        view,
        size,
        seed: recipe.seed,
        options,
        measure: env.measure,
        quality: job.quality,
        cliffs: [...cliffEdges(recipe.strokes), ...model.crags],
        parts,
        lettered: plate !== "bare",
      });
    if (job.output === "names") {
      const souls = populationAt(model, t);
      const laid = scene({ base: false, ink: false });
      return {
        view,
        t,
        souls,
        band: bandOf(souls),
        dropped: laid.dropped,
        printed: laid.printed,
        counts: laid.counts,
        notes: model.notes,
        water: model.water.map((body) => body.area),
        fontsMissing,
      };
    }
    const wanted = job.quality === "draft" ? 1 : job.pixelRatio;
    const ratio = Math.min(wanted, Math.sqrt(MAX_PIXELS / (size.width * size.height)));

    // Hand and mood change every layer; paint colours the base only; what is lettered or pinned cuts the ink only.
    const drawn = [modelKey, siteName, t, view, size, ratio, job.quality ?? "final", options.hand, options.mood, options.culture, options.decline, options.cause, options.scars, fontsMissing];
    const next = {
      base: JSON.stringify([drawn, options.paint]),
      ink: JSON.stringify([drawn, options.labels, options.furniture, options.units, options.pins, options.title, options.unlettered]),
    };
    // A close-up or a plate is drawn beside the sheet's kept layers, which are still the sheet's afterwards.
    const aside = job.output === "closeup" || plate !== undefined;
    const layers: LayerCache = aside ? { base: null, ink: null } : cache;
    if (!aside && next.base !== keys.base) cache.base = null;
    if (!aside && next.ink !== keys.ink) cache.ink = null;

    try {
      // The lettering plate composes neither kept layer, so neither is built.
      const whole = plate !== "lettering";
      const laid = scene({ base: whole && !layers.base, ink: whole && !layers.ink });
      const lettered = plate === "lettering" ? platedScene(laid, job.smallNames ?? true) : null;
      const drawnScene = lettered?.scene ?? laid;
      onPhase?.("scene");
      const picture = renderScene(drawnScene, layers, env.makeCanvas, ratio, onPhase, plate);
      const light = lettered ? await nameLight(drawnScene, "town", ratio, env) : undefined;
      if (!aside) keys = next;
      const souls = populationAt(model, t);
      const made = job.output === "png" ? { png: await env.toPng(picture) } : { bitmap: await env.toBitmap(picture) };
      if (aside) for (const layer of [layers.base, layers.ink]) if (layer) layer.width = layer.height = 0;
      if (disposed) {
        made.bitmap?.close();
        throw new Error("The renderer was stopped.");
      }
      return {
        ...made,
        view,
        t,
        souls,
        band: bandOf(souls),
        dropped: drawnScene.dropped,
        printed: drawnScene.printed,
        ...(lettered && { left: lettered.left, light }),
        counts: drawnScene.counts,
        notes: model.notes,
        water: model.water.map((body) => body.area),
        fontsMissing,
      };
    } catch (error) {
      // A half-drawn layer must not be composed into the next picture.
      if (!aside) release();
      throw error;
    }
  }

  function run(job: TownRenderJob, onPhase?: (phase: InkPhase) => void, onGrowth?: GrowthWatcher): Promise<RenderResult>;
  function run(job: LandRenderJob, onPhase?: (phase: InkPhase) => void): Promise<LandRenderResult>;
  function run(job: RenderJob, onPhase?: (phase: InkPhase) => void, onGrowth?: GrowthWatcher): Promise<AnyRenderResult>;
  function run(job: RenderJob, onPhase?: (phase: InkPhase) => void, onGrowth?: GrowthWatcher): Promise<AnyRenderResult> {
    if (disposed) return Promise.reject(new Error("The renderer was stopped."));
    return job.kind === "render-land" ? land.run(job, onPhase) : runTown(job, onPhase, onGrowth);
  }
  return Object.assign(run, {
    replied() {
      for (const keep of unkept.splice(0)) void keep().catch(() => {});
    },
    dispose() {
      disposed = true;
      models = [];
      unkept = [];
      land.drop();
      release();
    },
  });
}

/** Lets messages that have arrived be read before the next job starts. */
const yieldToMessages = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * One job at a time, in order. A bitmap is for the screen, so one overtaken by a later bitmap is skipped; a PNG
 * was asked for and is always drawn.
 */
export type InkQueue = ((request: InkRequest) => void) & {
  /** Forgets what is queued, stops the runner, and ignores what is sent after. */
  dispose(): void;
};

export function createInkQueue(run: InkRunner, post: (reply: InkReply) => void): InkQueue {
  const queue: InkRequest[] = [];
  let draining = false;
  let disposed = false;

  async function drain() {
    for (;;) {
      await yieldToMessages();
      const next = queue.shift();
      if (!next) break;
      const { id, job } = next;
      if (job.output === "bitmap" && queue.some((later) => later.job.output === "bitmap")) {
        post({ id, ok: false, superseded: true, message: "A later drawing replaced this one." });
        continue;
      }
      try {
        const result = await run(
          job,
          (phase) => post({ id, phase }),
          (snapshot) => post({ id, snapshot }),
        );
        post({ id, ok: true, result });
      } catch (error) {
        post({ id, ok: false, message: error instanceof Error ? error.message : String(error) });
      }
      run.replied?.();
    }
    draining = false;
  }

  const send = (request: InkRequest) => {
    if (disposed) {
      post({ id: request.id, ok: false, message: "The renderer was stopped." });
      return;
    }
    queue.push(request);
    if (draining) return;
    draining = true;
    void drain();
  };
  return Object.assign(send, {
    dispose() {
      disposed = true;
      queue.length = 0;
      run.dispose?.();
    },
  });
}
