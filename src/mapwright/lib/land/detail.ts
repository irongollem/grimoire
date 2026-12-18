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
import { groundOf } from "@/mapwright/lib/land/grid";
import { landGround, type LandGround } from "@/mapwright/lib/land/ground";
import { placeName } from "@/mapwright/lib/land/names";
import { nodeOf, onRiver, riverFlowOf } from "@/mapwright/lib/land/nodes";
import { BASE_LOD, SHEET_H, SHEET_W } from "@/mapwright/lib/land/params";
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

/** The window's rect: the view at the sheet's aspect. */
function rectOf(view: View): Rect {
  return viewRect(view, SHEET_W / SHEET_H);
}

export function landDetail(model: LandModel, recipe: LandRecipe, view: View): LandDetail {
  if (!(view.width <= DETAIL_WIDTH)) return { lod: model.grid.lod, grid: model.grid, hamlets: [], tracks: [], fields: [], brooks: [] };
  const ground = landGround(recipe);
  const rect = rectOf(view);
  const lod = windowLod(view.width);
  const grid = groundOf(ground, rect, lod);
  borrowFromBase(model, grid);
  const riverFlow = riverFlowOf(model.grid, model.rivers);
  const hamlets = hamletsOf(model, ground, riverFlow, recipe.seed, view.width, rect);
  const tracks = tracksOf(model, ground, riverFlow, hamlets);
  const fields = fieldsOf(model, ground, hamlets, view.width, rect, recipe.seed);
  const brooks = brooksOf(model.grid, model.rivers, recipe.seed, view.width, rect);
  return { lod, grid, hamlets, tracks, fields, brooks };
}

/** The channels that are not the ground's own (shore, edge, realm) are the base grid's, so a window never disagrees. */
function borrowFromBase(model: LandModel, grid: LandDetail["grid"]): void {
  const base = model.grid;
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const from = nodeOf(base, (grid.ix0 + c) * grid.step, (grid.iy0 + r) * grid.step);
      const to = r * grid.cols + c;
      grid.shore[to] = base.shore[from];
      grid.edge[to] = base.edge[from];
      grid.realm[to] = base.realm[from];
    }
  }
}

function hamletsOf(
  model: LandModel,
  ground: LandGround,
  riverFlow: Float32Array,
  seed: number,
  width: number,
  rect: Rect,
): LandSettlement[] {
  const density = densityAt(width, DETAIL_WIDTH, HAMLET_FULL) * HAMLET_SHARE;
  if (density <= 0) return [];
  const names = new Set(model.settlements.map((s) => s.name));
  const out: LandSettlement[] = [];
  const room = HAMLET_SPACING * HAMLET_SPACING;
  for (let cy = Math.floor(rect.y0 / HAMLET_CELL); cy <= Math.floor(rect.y1 / HAMLET_CELL); cy++) {
    for (let cx = Math.floor(rect.x0 / HAMLET_CELL); cx <= Math.floor(rect.x1 / HAMLET_CELL); cx++) {
      const x = (cx + 0.1 + 0.8 * rand01(seed, SPOT, cx, cy, 0)) * HAMLET_CELL;
      const y = (cy + 0.1 + 0.8 * rand01(seed, SPOT, cx, cy, 1)) * HAMLET_CELL;
      if (x < rect.x0 || x > rect.x1 || y < rect.y0 || y > rect.y1) continue;
      if (x < LAND_SHEET.x0 + HAMLET_SPACING || x > LAND_SHEET.x1 - HAMLET_SPACING) continue;
      if (y < LAND_SHEET.y0 + HAMLET_SPACING || y > LAND_SHEET.y1 - HAMLET_SPACING) continue;
      const quality = hamletQuality(model.grid, ground, riverFlow, x, y);
      if (quality <= 0) continue;
      if (rand01(seed, THRESHOLD, cx, cy) >= density * quality) continue;
      if (model.settlements.some((s) => (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) < room)) continue;
      const node = nodeOf(model.grid, x, y);
      out.push({
        id: `h-${cx}-${cy}`,
        x,
        y,
        tier: 0,
        born: 0.3 + 0.65 * rand01(seed, BORN, cx, cy),
        site: onRiver(riverFlow, node) ? "river" : "plain",
        name: placeName(seed, cx, cy, false, new Set(names)),
        realm: model.grid.realm[node],
      });
    }
  }
  return out;
}
