/*
 * A town at a moment as a display list (#1456). Pure: the same model, view and options give the same ops, so
 * everything here is tested without a canvas. `parts` leaves out what a caller already holds as pixels: the
 * base (ground and wash) or the ink. Letters, furniture and the sheet's own paper are always listed.
 */
import { createBrush, nullBrush } from "@/mapwright/lib/ink/brush";
import { fontsFor } from "@/mapwright/lib/ink/fonts";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { fadeMask, grainTile, granulationTile, groundOps, groundWash, paperOps } from "@/mapwright/lib/ink/groundWash";
import { HAND_SPECS, cityness } from "@/mapwright/lib/ink/hands";
import { inkGround } from "@/mapwright/lib/ink/inkGround";
import { inkLights } from "@/mapwright/lib/ink/inkLights";
import { inkStanding } from "@/mapwright/lib/ink/inkMonk";
import { inkRoofs } from "@/mapwright/lib/ink/inkRoofs";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { labelAvoid, labelCandidates, labelOps, placeLabels } from "@/mapwright/lib/ink/labels";
import { createOpList } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { createPen, nullPen } from "@/mapwright/lib/ink/pen";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { indexTown, momentAt, type TownIndex } from "@/mapwright/lib/ink/townIndex";
import { LAYERS } from "@/mapwright/lib/ink/types";
import type { Cliff } from "@/mapwright/lib/strokes";
import type { Box, InkScene, OpSink, Quality, TextMeasurer } from "@/mapwright/lib/ink/types";
import { bandOf } from "@/mapwright/lib/town/params";
import { soulsSaid } from "@/mapwright/lib/townYears";
import { populationAt, townAt } from "@/mapwright/lib/town/view";
import { causeOf } from "@/mapwright/lib/ink/decline";
import { coreOf } from "@/mapwright/lib/ink/declineCore";
import type { FireInput } from "@/mapwright/lib/ink/declineFire";
import { smokeOver } from "@/mapwright/lib/ink/declineSmoke";
import { harmOf } from "@/mapwright/lib/ink/harm";
import type { InkOptions } from "@/mapwright/public/ink";
import type { TownModel } from "@/mapwright/public/town";
import type { Seed, View } from "@/mapwright/public/types";
import { nameKey, nameKeys } from "@/mapwright/public/nameKey";

/** Metres beyond the sheet that a plan drawing still reads, for shadows, crowns and canopy that reach in. */
const CULL_MARGIN = 300;

export interface SceneInput {
  model: TownModel;
  t: number;
  view: View;
  size: { width: number; height: number };
  seed: Seed;
  options: InkOptions;
  measure: TextMeasurer;
  parts?: { base: boolean; ink: boolean };
  /**
   * False writes no name and cuts no halo for one. The names are still laid out, so what makes room for them
   * stands where it does on the lettered sheet.
   */
  lettered?: boolean;
  quality?: Quality;
  /** The recipe's brushed cliffs; the model does not hold them. */
  cliffs?: readonly Cliff[];
}

const indexes = new WeakMap<TownModel, TownIndex>();

/**
 * The town as drawn. A plan reads only what the sheet shows. A standing town is read whole, because which
 * houses a monk draws depends on all of them, and a pan must not change the choice.
 */
function momentFor(input: SceneInput, elevation: boolean): TownModel {
  const { model, t, view, size } = input;
  if (elevation) return townAt(model, t);
  let index = indexes.get(model);
  if (!index) {
    index = indexTown(model);
    indexes.set(model, index);
  }
  const halfWidth = view.width / 2 + CULL_MARGIN;
  const halfHeight = (view.width * size.height) / size.width / 2 + CULL_MARGIN;
  return momentAt(index, t, {
    x0: view.cx - halfWidth,
    y0: view.cy - halfHeight,
    x1: view.cx + halfWidth,
    y1: view.cy + halfHeight,
  });
}

export function buildScene(input: SceneInput): InkScene {
  const { model, t, view, size, seed, options, measure } = input;
  const parts = input.parts ?? { base: true, ink: true };
  const mood = moodSpec(options.mood, HAND_SPECS[options.hand]);
  // Everything draws from the mood's hand: the sheet's own with the light's paper and ink.
  const { hand } = mood;
  const paint = PAINT_SPECS[options.paint];
  const fonts = fontsFor(options.hand, options.culture);
  const sheet = makeSheet(view, size, seed);
  const elevation = hand.projection === "elevation";
  const town = momentFor(input, elevation);
  const cause = causeOf(options.decline, options.cause);
  // From the whole model, not the culled town: a pan must not move the fire.
  const harm = harmOf(model, t, options);

  const list = createOpList();
  const sink: OpSink = {
    push: (layer, op) => {
      if (!parts.ink && layer === "ink") return;
      if (!parts.base && (layer === "ground" || layer === "wash")) return;
      list.push(layer, op);
    },
  };
  const draw: FireInput = {
    town,
    t,
    sheet,
    hand,
    mood,
    culture: options.culture,
    decline: options.decline,
    ...(cause && { cause, core: coreOf(model) }),
    ...(harm && { harm, inkOnly: paint.fills === "knockout" }),
    pen: parts.ink ? createPen(hand, sheet) : nullPen,
    brush: parts.base ? createBrush(paint, mood, sheet) : nullBrush,
    furniture: proceduralFurniture,
    quality: input.quality,
    cliffs: input.cliffs,
  };

  paperOps(sink, sheet, mood);
  if (parts.base) groundOps(sink, town, sheet, mood, paint);
  inkGround(draw, sink);
  let standing = 0;
  if (elevation) standing = inkStanding(draw, sink).standing;
  else inkRoofs(draw, sink);
  if (parts.ink) smokeOver(draw, sink);
  if (parts.ink) inkLights(draw, sink);

  const obstacles: Box[] = [];
  let plan: unknown = null;
  if (options.furniture) {
    const souls = populationAt(model, t);
    const band = bandOf(souls);
    const [titled] = town.labels.find((label) => label.kind === "town")?.texts.slice(-1) ?? [];
    const name = options.title.name ?? titled?.text ?? band;
    // A waning town's plate counts the souls left; a ruined or abandoned one's says what stands.
    const title = { name, band, souls: soulsSaid(souls, options.decline, cause), decline: options.decline, cause, dateLine: options.title.dateLine, sentence: options.title.sentence };
    const laid = proceduralFurniture.layout(sheet, title, options.units, fonts, measure);
    obstacles.push(...laid.boxes);
    plan = laid.plan;
  }
  // Pins follow the furniture's layout, so a name plate can keep clear of the title, the scale bar and the compass.
  const placed = options.pins.map((pin) => ({ pin, x: sheet.x(pin.x), y: sheet.y(pin.y) }));
  obstacles.unshift(...proceduralFurniture.pins(sink, placed, obstacles, size, fonts, measure, mood.tones));

  // Districts are a town's way of speaking; a village is one place.
  const districts = bandOf(populationAt(model, t)) === "town" || bandOf(populationAt(model, t)) === "city";
  const unlettered = nameKeys(options.unlettered);
  const named = () => labelCandidates(town, t, sheet, fonts).filter((c) => (districts || c.kind !== "district") && !unlettered.has(nameKey(c.text)));
  const lettering = options.labels
    ? placeLabels(named(), obstacles, sheet, measure, hand, labelAvoid(town, t, sheet), mood.tones)
    : { placed: [], dropped: [] };
  // The halos cut the linework, so this follows everything else on the ink layer.
  const lettered = input.lettered !== false;
  if (lettered) labelOps(lettering.placed, sink, hand.paperRgb, cityness(sheet.k));
  if (options.furniture) proceduralFurniture.draw(sink, plan, hand, draw.pen, mood.tones.rubric, paint.ground ? mood.pigment("green") : null);

  const ground = parts.base ? groundWash(town, t, sheet, paint, mood) : null;
  return {
    width: size.width,
    height: size.height,
    layers: list.layers,
    images: {
      ground: ground ?? undefined,
      fade: fadeMask(sheet, mood),
      grain: grainTile(seed, mood),
      granulation: parts.base && paint.granulation ? granulationTile(seed, mood) : undefined,
    },
    placed: lettering.placed,
    paper: hand.paperRgb,
    water: mood.tones.water,
    dropped: lettering.dropped,
    printed: lettered ? lettering.placed.map((label) => label.text) : [],
    counts: {
      buildings: model.buildings.reduce((count, building) => count + (building.born <= t ? 1 : 0), 0),
      standing,
      ops: LAYERS.reduce((count, layer) => count + list.layers[layer].length, 0),
    },
  };
}
