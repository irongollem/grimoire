/*
 * The same land seen closer (frame 08). One rule of the view's width, never a second generation: the base fields are
 * refined to a finer lod (the noise guarantees every coarse node keeps its value), and what only a close view can hold
 * appears as the view narrows: hamlets, the tracks to them, and the fields round every small settlement. Every one of
 * them is decided by its own position and a density that only grows as the width falls, so what is shown at a width is
 * shown at every narrower one, and nothing the base model drew moves.
 */
import { lodForStep, viewRect } from "@/mapwright/lib/lattice";
import { rand01, stage } from "@/mapwright/lib/hash";
import {
  DETAIL_WIDTH,
  densityAt,
  FINEST_LOD,
  HAMLET_CELL,
  HAMLET_FULL,
  HAMLET_SHARE,
  HAMLET_SPACING,
  WINDOW_NODES,
} from "@/mapwright/lib/land/detailParams";
import { brooksOf } from "@/mapwright/lib/land/detailBrooks";
import { fieldsOf } from "@/mapwright/lib/land/detailFields";
import { inLake } from "@/mapwright/lib/land/lakes";
import { groundOf } from "@/mapwright/lib/land/grid";
import { landGround, type LandGround } from "@/mapwright/lib/land/ground";
import { hamletName } from "@/mapwright/lib/land/detailNames";
import { lockToBase } from "@/mapwright/lib/land/detailCoast";
import { regionModel } from "@/mapwright/lib/land/regionShape";
import { nodeOf, onRiver, riverFlowOf } from "@/mapwright/lib/land/nodes";
import { BASE_LOD, dialsOf, NEUTRAL_DIALS, SHEET_H, SHEET_W, type Dials } from "@/mapwright/lib/land/params";
import { tracksOf } from "@/mapwright/lib/land/detailTracks";
import { hamletQuality } from "@/mapwright/lib/land/detailHamlets";
import { LAND_SHEET, type LandDetail, type LandModel, type LandRecipe, type LandSettlement } from "@/mapwright/public/land";

import type { Rect, View } from "@/mapwright/public/types";

export { BROOKS_FULL, BROOKS_WIDTH, DETAIL_LOD, DETAIL_WIDTH, FIELDS_FULL, FIELDS_WIDTH, HAMLET_CELL, HAMLET_FULL, HAMLET_SPACING } from "@/mapwright/lib/land/detailParams";

const SPOT = stage("land.hamlet.spot");
const THRESHOLD = stage("land.hamlet.threshold");
const BORN = stage("land.hamlet.born");

function windowLod(width: number): number {
  return Math.max(FINEST_LOD, Math.min(BASE_LOD, lodForStep(width / WINDOW_NODES)));
}

/** The share of the view's width a window reaches beyond it on every side: a drawing a little taller than the sheet's aspect still sits inside. */
const WINDOW_PAD = 0.01;

/** The window's rect: the view at the sheet's aspect, and a margin. */
function rectOf(view: View): Rect {
  const rect = viewRect(view, SHEET_W / SHEET_H);
  const pad = view.width * WINDOW_PAD;
  return { x0: rect.x0 - pad, y0: rect.y0 - pad, x1: rect.x1 + pad, y1: rect.y1 + pad };
}

export function landDetail(model: LandModel, recipe: LandRecipe, view: View): LandDetail {
  if (!(view.width <= DETAIL_WIDTH)) return { lod: model.grid.lod, grid: model.grid, hamlets: [], tracks: [], fields: [], brooks: [] };
  const ground = landGround(recipe);
  const rect = rectOf(view);
  const lod = windowLod(view.width);
  const grid = groundOf(ground, rect, lod);
  lockToBase(grid, model);
  // What the close view adds stands on the land as the close view draws it: its rivers, lakes, roads and coast.
  const drawn = regionModel(model);
  const riverFlow = riverFlowOf(model.grid, drawn.rivers);
  const hamlets = hamletsOf(drawn, ground, riverFlow, recipe.seed, view.width, rect, dialsOf(recipe));
  const tracks = tracksOf(drawn, ground, riverFlow, hamlets);
  const fields = fieldsOf(drawn, ground, hamlets, view.width, rect, recipe.seed);
  const brooks = brooksOf(model, drawn, recipe.seed, view.width, rect, dialsOf(recipe));
  return { lod, grid, hamlets, tracks, fields, brooks };
}

function hamletsOf(
  model: LandModel,
  ground: LandGround,
  riverFlow: Float32Array,
  seed: number,
  width: number,
  rect: Rect,
  dials: Dials = NEUTRAL_DIALS,
): LandSettlement[] {
  // Settled thins or crowds the hamlets as it does the towns; the draw below never passes more than every spot.
  const density = Math.min(1, densityAt(width, DETAIL_WIDTH, HAMLET_FULL) * HAMLET_SHARE * dials.people);
  if (density <= 0) return [];
  const taken = new Set(model.settlements.map((s) => s.name));
  const out: LandSettlement[] = [];
  const room = HAMLET_SPACING * HAMLET_SPACING;
  for (let cy = Math.floor(rect.y0 / HAMLET_CELL); cy <= Math.floor(rect.y1 / HAMLET_CELL); cy++) {
    for (let cx = Math.floor(rect.x0 / HAMLET_CELL); cx <= Math.floor(rect.x1 / HAMLET_CELL); cx++) {
      const x = (cx + 0.1 + 0.8 * rand01(seed, SPOT, cx, cy, 0)) * HAMLET_CELL;
      const y = (cy + 0.1 + 0.8 * rand01(seed, SPOT, cx, cy, 1)) * HAMLET_CELL;
      if (x < rect.x0 || x > rect.x1 || y < rect.y0 || y > rect.y1) continue;
      if (x < LAND_SHEET.x0 + HAMLET_SPACING || x > LAND_SHEET.x1 - HAMLET_SPACING) continue;
      if (y < LAND_SHEET.y0 + HAMLET_SPACING || y > LAND_SHEET.y1 - HAMLET_SPACING) continue;
      if (inLake(model.lakes, x, y)) continue;
      // The cheap draw first: the quality is at most 1, so a draw beyond the density can never pass.
      const draw = rand01(seed, THRESHOLD, cx, cy);
      if (draw >= density) continue;
      const quality = hamletQuality(model, ground, riverFlow, x, y);
      if (quality <= 0 || draw >= density * quality) continue;
      if (model.settlements.some((s) => (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) < room)) continue;
      const node = nodeOf(model.grid, x, y);
      out.push({
        id: `h-${cx}-${cy}`,
        x,
        y,
        tier: 0,
        born: 0.3 + 0.65 * rand01(seed, BORN, cx, cy),
        site: onRiver(riverFlow, node) ? "river" : "plain",
        name: hamletName(seed, cx, cy, taken),
        realm: model.grid.realm[node],
      });
    }
  }
  return out;
}
