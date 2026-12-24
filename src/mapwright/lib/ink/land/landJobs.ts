/*
 * The land half of a drawing job (#1456, story 10): what `createInkRunner` does for a job of kind "render-land".
 * It generates the land once per recipe (the year slider, the hand, the paint, the mood and the zoning never
 * regenerate it), keeps at most two, builds a closer window when the view is narrow, and keeps its own two layers.
 */
import { buildLandScene } from "@/mapwright/lib/ink/land/landScene";
import { MAX_PIXELS } from "@/mapwright/lib/ink/pixels";
import { inventedMarks, type InventedMark } from "@/mapwright/lib/land/edits";
import { landHandoff, type HandoffSpot, type TownHandoff } from "@/mapwright/lib/land/handoff";
import { MAX_CELLS } from "@/mapwright/lib/land/cells";
import { catchesBorder, heldBy } from "@/mapwright/lib/land/holds";
import { borderChains, borderLine } from "@/mapwright/lib/land/realms";
import { regionShape } from "@/mapwright/lib/land/regionShape";
import { nameLight, platedScene, type NameLight } from "@/mapwright/lib/ink/nameLight";
import { renderScene, type LayerCache, type Plate } from "@/mapwright/lib/ink/render";
import type { InkEnv, InkPhase } from "@/mapwright/lib/ink/inkJobs";
import type { InkScene, Quality } from "@/mapwright/lib/ink/types";
import { DETAIL_WIDTH } from "@/mapwright/lib/land/detailParams";
import type { LandInkOptions } from "@/mapwright/public/ink";
import { BASE_LOD } from "@/mapwright/lib/land/params";
import { LAND_SHEET, type LandDetail, type LandHold, type LandModel, type LandRecipe } from "@/mapwright/public/land";
import type { Point, View } from "@/mapwright/public/types";
import { resample } from "@/mapwright/lib/polyline";

/** Pixels per sheet unit while a slider moves: softer, and a step is in hand sooner. */
const DRAFT_RATIO = 0.65;

/** Lands kept at most: a land is tens of thousands of nodes in several channels, and its lists. */
export const LANDS_KEPT = 2;

/** Metres between the points of a held stretch before it is warped, as the drawn borders are cut (regionShape.ts). */
const HELD_SPACING = 200;

export interface LandRenderJob {
  kind: "render-land";
  recipe: LandRecipe;
  options: LandInkOptions;
  /** The sheet in sheet units. */
  size: { width: number; height: number };
  pixelRatio: number;
  /** Null frames the whole sheet. */
  view: View | null;
  /**
   * "handoff" draws nothing: it answers what the land knows at `spot`, for a town there. "hold" draws nothing either:
   * it answers whether a border of today runs through `hold`'s ring.
   */
  output: "bitmap" | "png" | "handoff" | "hold";
  /** With "png" only: one half of the picture instead of the whole of it, on layers of its own. */
  plate?: Plate;
  /** With the lettering plate only: false leaves the village, hamlet and watch tower names off it. */
  smallNames?: boolean;
  spot?: HandoffSpot;
  hold?: LandHold;
  /** "draft" while a slider moves: fewer pixels, a coarser grid where the land is new, no lettering and the plainer strokes. */
  quality?: Quality;
}

export interface LandRenderResult {
  bitmap?: ImageBitmap;
  png?: Blob;
  /** A "handoff" job's answer: null where the place is nowhere on the land. */
  handoff?: TownHandoff | null;
  /** A "hold" job's answer: whether there is any border in the ring to hold. */
  hold?: { found: boolean };
  /** Per hold of the recipe, the stretches of border it holds, as drawn. Empty for a draft or a land with no history. */
  held: { id: string; lines: Point[][] }[];
  view: View;
  /** The year the picture shows. */
  growth: number;
  name: string;
  dropped: string[];
  /** The names lettered on the picture (`InkScene.printed`). */
  printed: string[];
  /** A lettering plate's: the names `smallNames` took off it, and how to light the painting under the rest. */
  left?: string[];
  light?: NameLight;
  counts: InkScene["counts"];
  /** What the generator made, for the bench. */
  land: { settlements: number; roads: number; rivers: number; realms: number };
  /**
   * The settlements, passes and ruins the generator invented, by the id an edit names them by, for the Places tool to
   * hit-test. Empty for a draft, whose coarser land has other ids. Plain data: it crosses the worker.
   */
  marks: InventedMark[];
  /** What the closer window holds; null when the view is the whole land. */
  detail: { lod: number; hamlets: number; tracks: number; fields: number; brooks: number } | null;
  fontsMissing: string[];
}

/** What the land half takes from the runner's environment. */
export type LandEnv = Pick<InkEnv, "makeCanvas" | "loadFonts" | "measure" | "toBitmap" | "toPng" | "generateLand" | "detailLand">;

export interface LandHalf {
  run(job: LandRenderJob, onPhase?: (phase: InkPhase) => void): Promise<LandRenderResult>;
  /** Drops the kept lands and layers. */
  drop(): void;
}

/** A mark is named to be edited by name: a pass or a ruin the generator left unlettered is not offered. */
function namedMarks(model: LandModel): InventedMark[] {
  return inventedMarks(model).filter((mark) => mark.name !== "");
}

/**
 * What each hold holds, for the Lock tool to show: the whole line between the two cells of every segment its ring
 * catches, relaxed and warped as the drawn borders are. The model is keyed on the holds, so it is worked out once.
 */
const heldOf = new WeakMap<LandModel, LandRenderResult["held"]>();

function heldLines(model: LandModel, holds: readonly LandHold[]): LandRenderResult["held"] {
  const cell = model.history?.cell;
  if (!cell) return [];
  let held = heldOf.get(model);
  if (held) return held;
  const { grid } = model;
  const shape = regionShape(model);
  held = holds.map(({ id, ring }) => {
    const lines: Point[][] = [];
    for (const pair of heldBy(grid, cell, [ring]).pairs) {
      const a = Math.floor(pair / MAX_CELLS);
      const b = pair % MAX_CELLS;
      // `borderChains` takes realm ids below 16, so the two cells stand in as realms 0 and 1.
      const two = Int8Array.from(cell, (k) => (k === a ? 0 : k === b ? 1 : -1));
      for (const chain of borderChains(grid, two)) {
        lines.push(resample(borderLine(grid, chain), HELD_SPACING).map(([x, y]) => shape.warp(x, y)));
      }
    }
    return { id, lines };
  });
  heldOf.set(model, held);
  return held;
}

const STOPPED = "The renderer was stopped.";

/** The answer of a job that draws nothing. */
function undrawn(model: LandModel, recipe: LandRecipe): LandRenderResult {
  return {
    view: WHOLE_LAND,
    growth: recipe.growth,
    name: model.name,
    dropped: [],
    printed: [],
    counts: { buildings: 0, standing: 0, ops: 0 },
    land: { settlements: model.settlements.length, roads: model.roads.length, rivers: model.rivers.length, realms: model.realms.length },
    detail: null,
    marks: [],
    held: [],
    fontsMissing: [],
  };
}

/** The whole sheet, at the width the sheet is. */
const WHOLE_LAND: View = { cx: 0, cy: 0, width: LAND_SHEET.x1 - LAND_SHEET.x0 };

export function createLandHalf(env: LandEnv, stopped: () => boolean): LandHalf {
  /** Most recently used last. */
  let lands: { key: string; model: LandModel }[] = [];
  let closer: { key: string; detail: LandDetail } | null = null;
  /** The coarse land of the last drag step; kept apart, so a drag never pushes a full land out. */
  let coarse: { key: string; model: LandModel } | null = null;
  const cache: LayerCache = { base: null, ink: null };
  let keys = { base: "", ink: "" };

  function landFor(key: string, recipe: LandRecipe): LandModel {
    const model = lands.find((entry) => entry.key === key)?.model ?? env.generateLand(recipe);
    lands = [...lands.filter((entry) => entry.key !== key), { key, model }].slice(-LANDS_KEPT);
    return model;
  }

  /** The land a draft draws: the full one when it is already made, else one on the next coarser grid. */
  function draftFor(key: string, recipe: LandRecipe): { model: LandModel; full: boolean } {
    const kept = lands.find((entry) => entry.key === key)?.model;
    if (kept) return { model: kept, full: true };
    if (coarse?.key !== key) coarse = { key, model: env.generateLand(recipe, BASE_LOD + 1) };
    return { model: coarse.model, full: false };
  }

  function detailFor(key: string, model: LandModel, recipe: LandRecipe, view: View): LandDetail {
    const wanted = JSON.stringify([key, view]);
    if (closer?.key !== wanted) closer = { key: wanted, detail: env.detailLand(model, recipe, view) };
    return closer.detail;
  }

  function release() {
    for (const layer of [cache.base, cache.ink]) {
      if (layer) layer.width = layer.height = 0;
    }
    cache.base = null;
    cache.ink = null;
    keys = { base: "", ink: "" };
  }

  async function run(job: LandRenderJob, onPhase?: (phase: InkPhase) => void): Promise<LandRenderResult> {
    const { recipe, size } = job;
    if (job.output === "handoff" || job.output === "hold") {
      if (stopped()) throw new Error(STOPPED);
      const model = landFor(JSON.stringify({ ...recipe, growth: 0 }), recipe);
      const answer = undrawn(model, recipe);
      if (job.output === "handoff") return { ...answer, handoff: job.spot ? landHandoff(model, job.spot, recipe.growth) : null };
      return { ...answer, hold: { found: !!job.hold && catchesBorder(model.grid, job.hold.ring) } };
    }
    const draft = job.quality === "draft";
    const options = draft ? { ...job.options, labels: false } : job.options;
    const fontsMissing = await env.loadFonts(
      options.hand,
      options.culture,
      [options.title.name, options.title.sentence, options.title.dateLine, ...options.pins.map((pin) => pin.label)].filter(
        (text): text is string => typeof text === "string",
      ),
    );
    if (stopped()) throw new Error(STOPPED);
    // The year is the one thing in the recipe the land is not made of.
    const modelKey = JSON.stringify({ ...recipe, growth: 0 });
    const { model, full } = draft ? draftFor(modelKey, recipe) : { model: landFor(modelKey, recipe), full: true };
    const view = job.view ?? WHOLE_LAND;
    const detail = full && view.width <= DETAIL_WIDTH ? detailFor(modelKey, model, recipe, view) : null;
    onPhase?.("model");

    const wanted = draft ? DRAFT_RATIO : job.pixelRatio;
    const ratio = Math.min(wanted, Math.sqrt(MAX_PIXELS / (size.width * size.height)));

    // The year, the hand, the mood and the zoning change every layer; paint colours the base only; what is lettered,
    // pinned or fallen cuts the ink only.
    const drawn = [modelKey, full, recipe.growth, view, size, ratio, job.quality ?? "final", options.hand, options.mood, options.culture, options.zoning, fontsMissing];
    const next = {
      // Fire and flood alone change the ground's own colours and woods; no other decline redraws them.
      base: JSON.stringify([drawn, options.paint, ...(options.cause === "fire" || options.cause === "flood" ? [options.decline, options.cause] : [])]),
      ink: JSON.stringify([drawn, options.labels, options.furniture, options.units, options.pins, options.title, options.decline, options.cause, options.unlettered]),
    };
    // A plate is drawn beside the sheet's kept layers, which are still the sheet's afterwards.
    const plate = job.output === "png" ? job.plate : undefined;
    const layers: LayerCache = plate ? { base: null, ink: null } : cache;
    if (!plate && next.base !== keys.base) cache.base = null;
    if (!plate && next.ink !== keys.ink) cache.ink = null;

    try {
      const laid = buildLandScene({
        model,
        detail: detail ?? undefined,
        growth: recipe.growth,
        view,
        size,
        seed: recipe.seed,
        options,
        measure: env.measure,
        quality: job.quality,
        // The lettering plate composes neither kept layer, so neither is built.
        parts: { base: plate !== "lettering" && !layers.base, ink: plate !== "lettering" && !layers.ink },
        lettered: plate !== "bare",
      });
      const lettered = plate === "lettering" ? platedScene(laid, job.smallNames ?? true) : null;
      const scene = lettered?.scene ?? laid;
      onPhase?.("scene");
      const picture = renderScene(scene, layers, env.makeCanvas, ratio, onPhase, plate);
      const light = lettered ? await nameLight(scene, "land", ratio, env) : undefined;
      if (!plate) keys = next;
      const made = job.output === "png" ? { png: await env.toPng(picture) } : { bitmap: await env.toBitmap(picture) };
      if (plate) for (const layer of [layers.base, layers.ink]) if (layer) layer.width = layer.height = 0;
      if (stopped()) {
        made.bitmap?.close();
        throw new Error(STOPPED);
      }
      return {
        ...made,
        view,
        growth: recipe.growth,
        name: model.name,
        dropped: scene.dropped,
        printed: scene.printed,
        ...(lettered && { left: lettered.left, light }),
        counts: scene.counts,
        land: {
          settlements: model.settlements.length,
          roads: model.roads.length,
          rivers: model.rivers.length,
          realms: model.realms.length,
        },
        detail: detail && {
          lod: detail.lod,
          hamlets: detail.hamlets.length,
          tracks: detail.tracks.length,
          fields: detail.fields.length,
          brooks: detail.brooks.length,
        },
        marks: full ? namedMarks(model) : [],
        held: full && !draft ? heldLines(model, recipe.holds) : [],
        fontsMissing,
      };
    } catch (error) {
      // A half-drawn layer must not be composed into the next picture.
      if (!plate) release();
      throw error;
    }
  }

  return {
    run,
    drop() {
      lands = [];
      closer = null;
      coarse = null;
      release();
    },
  };
}
