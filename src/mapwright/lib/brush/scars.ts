/*
 * A town's brush paints ground and harm as one list, and the recipe keeps them apart: ground in `town.strokes`,
 * which grows the town, and harm in `scars`, which only the ink reads (#1456 M3b).
 */
import type { PlaceRecipe } from "@/mapwright/public/placeRecipe";
import { TOWN_SCARS, type Scar, type ScarKind, type Stroke, type TownStrokeKind } from "@/mapwright/public/types";

export type TownPaint = Stroke<TownStrokeKind | ScarKind>;

const isScar = (stroke: TownPaint): stroke is Scar => (TOWN_SCARS as readonly string[]).includes(stroke.kind);

/** Everything painted on a town: the ground first, then the harm over it. */
export function paintOf(recipe: PlaceRecipe): TownPaint[] {
  return [...recipe.town.strokes, ...(recipe.scars ?? [])];
}

/** The painted list as the recipe stores it, each in the order it had. */
export function splitPaint(list: readonly TownPaint[]): { strokes: Stroke<TownStrokeKind>[]; scars: Scar[] } {
  return {
    strokes: list.filter((stroke): stroke is Stroke<TownStrokeKind> => !isScar(stroke)),
    scars: list.filter(isScar),
  };
}
