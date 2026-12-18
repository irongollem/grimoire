/*
 * A land at its fullest, as data (#1456, story 10). The pipeline is a row of stages, each reading what the ones before
 * it made: the ground (`groundOf`, the base grid), the coast and soundings, the drainage and rivers, the names the
 * land letters on itself. Settlements, roads, realms and the rest are added after them and never change them.
 */
import { landGround } from "@/mapwright/lib/land/ground";
import { featuresOf } from "@/mapwright/lib/land/features";
import { groundOf } from "@/mapwright/lib/land/grid";
import { landName } from "@/mapwright/lib/land/names";
import { coastOf, shoalsOf } from "@/mapwright/lib/land/coast";
import { BASE_LOD, LAND_GRID_RECT } from "@/mapwright/lib/land/params";
import { drain, riversOf } from "@/mapwright/lib/land/rivers";
import type { LandModel, LandRecipe } from "@/mapwright/public/land";

export function generateLand(recipe: LandRecipe): LandModel {
  const ground = landGround(recipe);
  const grid = groundOf(ground, LAND_GRID_RECT, BASE_LOD);
  return {
    seed: recipe.seed,
    name: landName(recipe.seed),
    grid,
    coast: coastOf(grid),
    shoals: shoalsOf(grid),
    rivers: riversOf(grid, drain(grid, recipe.seed), recipe.seed),
    settlements: [],
    roads: [],
    borders: [],
    realms: [],
    features: featuresOf(grid, recipe.seed),
    passes: [],
    ruins: [],
  };
}
