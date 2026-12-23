/*
 * A land at a year as a display list (#1456, story 10, design 12 frames 07 and 10). Pure, like `buildScene`: the
 * same model, year, view and options give the same ops, and the same `InkScene` shape plays on `renderScene`
 * unchanged. A hand, a paint, a mood and a zoning change the drawing and never the map. The painter's order is the
 * canvas's: paper, the ground and sea, the soundings and coast, what stands on the land, the rivers, the borders,
 * the roads, the settlements, then the lettering and the furniture.
 */
import { createBrush, nullBrush } from "@/mapwright/lib/ink/brush";
import { fontsFor } from "@/mapwright/lib/ink/fonts";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { fadeMask, grainTile, granulationTile, paperOps } from "@/mapwright/lib/ink/groundWash";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { fortOps, hatchOps } from "@/mapwright/lib/ink/land/landHistory";
import { landHarmOf } from "@/mapwright/lib/ink/land/landHarm";
import { ashGround, floodWater } from "@/mapwright/lib/ink/land/landHarmDraw";
import { dryDraw, lakeOps, lakesAsLand, outOfLakes } from "@/mapwright/lib/ink/land/landLakes";
import { LAND_CELL, landGroundWash } from "@/mapwright/lib/ink/land/landGroundWash";
import { landLabelOps } from "@/mapwright/lib/ink/land/landLabelKit";
import { landLabels, landRoads, landSettlements, landStamps } from "@/mapwright/lib/ink/land/landHooks";
import { placeForts, settlementBoxes } from "@/mapwright/lib/ink/land/landSettlements";
import { borderOps, coastOps, riverOps } from "@/mapwright/lib/ink/land/landLines";
import { drawSunkWoods } from "@/mapwright/lib/ink/land/landTrees";
import { looksBack, type LandDraw, type LandSceneInput } from "@/mapwright/lib/ink/land/landTypes";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { createOpList } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { createPen, nullPen } from "@/mapwright/lib/ink/pen";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { LAYERS } from "@/mapwright/lib/ink/types";
import type { Box, InkScene, OpSink } from "@/mapwright/lib/ink/types";
import { penModel } from "@/mapwright/lib/ink/land/penSpacing";
import { contourLines, smoothLine } from "@/mapwright/lib/land/coast";
import { drawnGrid } from "@/mapwright/lib/land/drawnGrid";
import { realmEra } from "@/mapwright/lib/land/eras";
import { regionModel } from "@/mapwright/lib/land/regionShape";
import type { LandGrid } from "@/mapwright/public/land";
import type { View } from "@/mapwright/public/types";

/** Metres of the sheet's own half height and half width that `view` shows. */
function halves(view: View, size: { width: number; height: number }): { x: number; y: number } {
  return { x: view.width / 2, y: (view.width * size.height) / size.width / 2 };
}

/** Whether `grid` holds every node the view needs: a window that stops short of an edge would paint sea there. */
function covers(grid: LandGrid, view: View, size: { width: number; height: number }): boolean {
  const half = halves(view, size);
  const x0 = grid.ix0 * grid.step;
  const y0 = grid.iy0 * grid.step;
  const x1 = (grid.ix0 + grid.cols - 1) * grid.step;
  const y1 = (grid.iy0 + grid.rows - 1) * grid.step;
  return view.cx - half.x >= x0 && view.cx + half.x <= x1 && view.cy - half.y >= y0 && view.cy + half.y <= y1;
}

/** Everything one part of the drawing is handed: the sheet, the ground it reads, the hand, the mood and the pens. */
export function landDrawOf(input: LandSceneInput): LandDraw {
  const { model, growth, view, size, seed, options, measure } = input;
  const parts = input.parts ?? { base: true, ink: true };
  const mood = moodSpec(options.mood, HAND_SPECS[options.hand]);
  const { hand } = mood;
  const sheet = makeSheet(view, size, seed);
  // Every view draws the base's lines shaped (lib/land/regionShape.ts) and cuts its coast from heights held to the
  // same shaping: a region's window (lib/land/detailCoast.ts) or the whole land's (lib/land/drawnGrid.ts). Ground,
  // coast, rivers and roads move as one, and the fill and the line that bounds it are read off one grid.
  const finer = input.detail && input.detail.grid !== model.grid && covers(input.detail.grid, view, size) ? input.detail.grid : null;
  const drawn = penModel(regionModel(model), sheet.k);
  const grid = finer ?? drawnGrid(model);
  const coast = contourLines(grid, grid.height, 0).map((line) => smoothLine(line, 2));
  return {
    model: drawn,
    grid,
    coast: outOfLakes(coast, drawn.lakes),
    shoals: drawn.shoals.map((lines) => outOfLakes(lines, drawn.lakes)),
    growth,
    era: realmEra(input.model, growth),
    detail: input.detail,
    view,
    sheet,
    hand,
    mood,
    paint: PAINT_SPECS[options.paint],
    options,
    harm: landHarmOf(input.model, options.decline, options.cause),
    fonts: fontsFor(options.hand, options.culture),
    measure,
    pen: parts.ink ? createPen(hand, sheet) : nullPen,
    brush: parts.base ? createBrush(PAINT_SPECS[options.paint], mood, sheet) : nullBrush,
    quality: input.quality,
  };
}

export function buildLandScene(input: LandSceneInput): InkScene {
  const { size, seed, options, measure } = input;
  const parts = input.parts ?? { base: true, ink: true };
  const draw = landDrawOf(input);
  const { model, sheet, mood, hand, paint, fonts, grid } = draw;

  const list = createOpList();
  const sink: OpSink = {
    push: (layer, op) => {
      if (!parts.ink && layer === "ink") return;
      if (!parts.base && (layer === "ground" || layer === "wash")) return;
      list.push(layer, op);
    },
  };

  // The lettering is laid first, though it is drawn last: the hatch keeps off the letters, and the forts give way to them.
  const obstacles: Box[] = [];
  let plan: unknown = null;
  if (options.furniture) {
    const name = options.title.name ?? model.name;
    const laid = proceduralFurniture.layout(sheet, { name, band: "land", souls: 0, decline: options.decline, cause: options.cause, dateLine: options.title.dateLine, sentence: options.title.sentence }, options.units, fonts, measure);
    obstacles.push(...laid.boxes);
    plan = laid.plan;
  }
  // Pins follow the furniture's layout, so a name plate can keep clear of the title, the scale bar and the compass.
  const placed = options.pins.map((pin) => ({ pin, x: sheet.x(pin.x), y: sheet.y(pin.y) }));
  const pinned: Parameters<OpSink["push"]>[] = [];
  obstacles.unshift(...proceduralFurniture.pins({ push: (layer, op) => pinned.push([layer, op]) }, placed, obstacles, size, fonts, measure, mood.tones));
  const lettering = options.labels ? landLabels(draw, obstacles) : { placed: [], dropped: [], forts: placeForts(draw, [...obstacles, ...settlementBoxes(draw)]) };

  paperOps(sink, sheet, mood);
  if (parts.base && paint.ground) {
    sink.push("ground", { t: "image", image: "ground", tile: false, alpha: 1 });
    if (paint.granulation) sink.push("ground", { t: "image", image: "granulation", tile: true, alpha: 1 });
  }
  lakeOps(draw, sink);
  coastOps(draw, sink);
  ashGround(draw, sink);
  landStamps(dryDraw(draw), sink);
  // A flood lies over the roads and borders, which ghost through it, and the rivers that feed it run on top.
  const flooded = draw.harm?.cause === "flood";
  if (!flooded) riverOps(draw, sink);
  // The hatch lies under the border's own line, and under a flood with it. It and the forts hold to the zoning themselves.
  hatchOps(draw, sink, lettering.placed.flatMap((label) => label.boxes));
  if (options.zoning !== "off") borderOps(draw, sink);
  landRoads(draw, sink);
  if (flooded) {
    floodWater(draw, sink);
    drawSunkWoods(draw, sink);
    riverOps(draw, sink);
  }
  landSettlements(draw, sink);
  fortOps(draw, sink, lettering.forts);

  for (const [layer, op] of pinned) sink.push(layer, op);
  // The halos cut the linework, so this follows everything else on the ink layer.
  const lettered = input.lettered !== false;
  if (lettered) landLabelOps(lettering.placed, sink, hand.paperRgb);
  if (options.furniture) proceduralFurniture.draw(sink, plan, hand, draw.pen, mood.tones.rubric, paint.ground ? mood.pigment("green") : null);

  const { era } = draw;
  const realms = new Set(era.realms.map((realm) => realm.id));
  const ground = parts.base ? landGroundWash({ cell: input.quality === "draft" ? LAND_CELL * 2 : LAND_CELL, grid: lakesAsLand(grid, model.lakes), base: model.grid, realm: era.realm, edge: era.edge, tone: era.tone, past: looksBack(draw), realms, zoning: options.zoning, sheet, paint, mood }) : null;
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
    counts: { buildings: 0, standing: 0, ops: LAYERS.reduce((count, layer) => count + list.layers[layer].length, 0) },
  };
}
