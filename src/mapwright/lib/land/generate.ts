/*
 * A land at its fullest, as data (#1456, story 10). The pipeline is a row of stages, each reading what the ones before
 * it made: the ground (`groundOf`, the base grid), the coast and soundings, the drainage and rivers, the names the
 * land letters on itself, then its people: the passes and the pins, the settlements, the roads between them, and the
 * realms that hold the land. The people never change the ground. The year slider is not read here (see eras.ts).
 */
import { landGround } from "@/mapwright/lib/land/ground";
import { featuresOf } from "@/mapwright/lib/land/features";
import { groundOf } from "@/mapwright/lib/land/grid";
import { landName } from "@/mapwright/lib/land/names";
import { riverFlowOf } from "@/mapwright/lib/land/nodes";
import { coastOf, shoalsOf } from "@/mapwright/lib/land/coast";
import { passesOf } from "@/mapwright/lib/land/passes";
import { pinnedPlaces } from "@/mapwright/lib/land/pins";
import { BASE_LOD, LAND_GRID_RECT } from "@/mapwright/lib/land/params";
import { realmsOf } from "@/mapwright/lib/land/realms";
import { drain, riversOf } from "@/mapwright/lib/land/rivers";
import { roadsOf } from "@/mapwright/lib/land/roads";
import { landScale, settle } from "@/mapwright/lib/land/settle";
import type { LandModel, LandRecipe } from "@/mapwright/public/land";

/** Passes a land of the reference size has by itself. */
const PASSES_AT_REFERENCE = 10;

export function generateLand(recipe: LandRecipe): LandModel {
  const ground = landGround(recipe);
  const grid = groundOf(ground, LAND_GRID_RECT, BASE_LOD);
  const rivers = riversOf(grid, drain(grid, recipe.seed), recipe.seed);
  const riverFlow = riverFlowOf(grid, rivers);
  const pinned = pinnedPlaces(grid, recipe.pins);
  const passes = [...passesOf(grid, Math.round(PASSES_AT_REFERENCE * landScale(grid))), ...pinned.passes];
  const settlements = settle(grid, recipe.seed, riverFlow, passes, pinned.settlements);
  const roads = roadsOf(grid, recipe.seed, settlements, riverFlow, passes);
  const { realms, borders } = realmsOf(grid, recipe.seed, settlements, riverFlow);
  return {
    seed: recipe.seed,
    name: landName(recipe.seed),
    grid,
    coast: coastOf(grid),
    shoals: shoalsOf(grid),
    rivers,
    settlements,
    roads,
    borders,
    realms,
    features: featuresOf(grid, recipe.seed),
    passes,
    ruins: pinned.ruins,
  };
}
