/*
 * A land at its fullest, as data (#1456, story 10). The pipeline is a row of stages, each reading what the ones before
 * it made: the ground (`groundOf`, the base grid), the coast and soundings, the drainage and rivers, the names the
 * land letters on itself, then its people: the passes and the pins, the settlements, the roads between them, and the
 * realms that hold the land. The people never change the ground (the drainage does, once: breach.ts). The year slider is not read here (see eras.ts).
 */
import { breach } from "@/mapwright/lib/land/breach";
import { breakStraights } from "@/mapwright/lib/land/straight";
import { landGround } from "@/mapwright/lib/land/ground";
import { featuresOf } from "@/mapwright/lib/land/features";
import { groundOf } from "@/mapwright/lib/land/grid";
import { landName } from "@/mapwright/lib/land/names";
import { inLake, lakesAsWater, lakesOf } from "@/mapwright/lib/land/lakes";
import { riverFlowOf } from "@/mapwright/lib/land/nodes";
import { coastOf, shoalsOf } from "@/mapwright/lib/land/coast";
import { passesOf } from "@/mapwright/lib/land/passes";
import { pinnedPlaces } from "@/mapwright/lib/land/pins";
import { applyEdits } from "@/mapwright/lib/land/edits";
import { BASE_LOD, dialsOf, LAND_GRID_RECT } from "@/mapwright/lib/land/params";
import { cellsOf } from "@/mapwright/lib/land/cells";
import { historyOf } from "@/mapwright/lib/land/history";
import { heldBy } from "@/mapwright/lib/land/holds";
import { realmsOf } from "@/mapwright/lib/land/realms";
import { drain, riversOf } from "@/mapwright/lib/land/rivers";
import { roadsOf } from "@/mapwright/lib/land/roads";
import { landScale, settle } from "@/mapwright/lib/land/settle";
import type { LandModel, LandRecipe } from "@/mapwright/public/land";

/** Passes a land of the reference size has by itself. */
const PASSES_AT_REFERENCE = 10;

/** `lod` is the grid's: a draft, drawn while a slider moves, asks for a coarser one than the land is kept at. */
export function generateLand(recipe: LandRecipe, lod = BASE_LOD): LandModel {
  const ground = landGround(recipe);
  const grid = groundOf(ground, LAND_GRID_RECT, lod);
  breakStraights(grid, recipe.seed, recipe.strokes);
  // The bowls with no lake are cut through before anything reads a height.
  // A draft drains once and cuts nothing: the picture is gone at the next step.
  const dials = dialsOf(recipe);
  const drainage = lod > BASE_LOD ? drain(grid, recipe.seed, dials) : breach(grid, recipe.seed, dials);
  const rivers = riversOf(grid, drainage, recipe.seed, dials);
  const lakes = lakesOf(grid, drainage.basins, recipe.seed, dials).sort((a, b) => b.nodes - a.nodes || (a.id < b.id ? -1 : 1));
  const riverFlow = riverFlowOf(grid, rivers);
  // The people see the lakes as water: nobody settles, builds a road or holds a border on one. The ground itself is untouched.
  const dry = lakesAsWater(grid, drainage.basins);
  const pinned = pinnedPlaces(dry, recipe.pins);
  const passes = [...passesOf(dry, Math.round(PASSES_AT_REFERENCE * landScale(grid))), ...pinned.passes];
  const settled = settle(dry, recipe.seed, riverFlow, passes, pinned.settlements, dials);
  // The DM's edits come after the selection, which never hears of them, and before the roads and realms read the result.
  const { settlements, passes: edited, ruins } = applyEdits(dry, recipe.seed, { settlements: settled, passes, ruins: pinned.ruins }, recipe.edits);
  const roads = roadsOf(dry, recipe.seed, settlements, riverFlow, edited);
  const { realms, borders, reach } = realmsOf(dry, recipe.seed, settlements, riverFlow, dials);
  // Borders with a history (contested above 0): a draft is a coarser land, and nothing reads its past.
  let past: ReturnType<typeof historyOf> | undefined;
  if (dials.contest > 0 && lod === BASE_LOD && reach) {
    const cells = cellsOf(dry, realms, settlements, reach, riverFlow, edited);
    const held = heldBy(dry, cells.cell, recipe.holds.map((hold) => hold.ring));
    past = historyOf({ grid: dry, seed: recipe.seed, contest: dials.contest, cells, held, realms, borders, settlements, roads, riverFlow, passes: edited, ruins });
  }
  return {
    seed: recipe.seed,
    name: landName(recipe.seed),
    grid,
    coast: coastOf(grid),
    shoals: shoalsOf(grid),
    rivers,
    lakes,
    settlements,
    roads,
    borders: past?.borders ?? borders,
    realms,
    // A name is not lettered on the water of a lake (a wood's name where the wood is under water).
    features: featuresOf(grid, recipe.seed).filter((feature) => !inLake(lakes, feature.x, feature.y)),
    passes: edited,
    ruins,
    ...(past && { history: past.history }),
  };
}
