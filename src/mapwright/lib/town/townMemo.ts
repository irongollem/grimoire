/*
 * One town per recipe per test file. A generation costs seconds and always builds the whole 50,000 history: the
 * generator never reads `population` (generate.ts), so it is left out of the key. Models are shared, so a test
 * must not edit one; a test about two builds being equal calls the generator itself.
 */
import { generateTown, townOnGround } from "@/mapwright/lib/town/generate";
import type { Ground } from "@/mapwright/lib/town/stageTypes";
import type { TownModel, TownRecipe } from "@/mapwright/public/town";

const own = new Map<string, TownModel>();
const given = new WeakMap<Ground, Map<string, TownModel>>();

function held(made: Map<string, TownModel>, recipe: TownRecipe, make: () => TownModel): TownModel {
  const key = JSON.stringify({ ...recipe, population: 0 });
  let model = made.get(key);
  if (!model) made.set(key, (model = make()));
  return model;
}

/** `generateTown`, once per recipe. */
export const townFor = (recipe: TownRecipe): TownModel => held(own, recipe, () => generateTown(recipe));

/** `townOnGround`, once per recipe and ground (the ground is told apart by identity). */
export function townOnFor(recipe: TownRecipe, ground: Ground): TownModel {
  let made = given.get(ground);
  if (!made) given.set(ground, (made = new Map()));
  return held(made, recipe, () => townOnGround(recipe, ground));
}
