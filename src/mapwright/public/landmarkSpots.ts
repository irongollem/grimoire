/*
 * Where the named landmarks of a kept town map stand on its picture (#1460, "Place all" matching by name): the
 * worker grows the town from the recipe, as it does for any drawing, and answers with the names it lettered on its
 * landmarks. The same fractions of the picture a pin holds, through the view the picture was kept with.
 */
import { townOptions } from "@/mapwright/lib/place/inkOptions";
import { fractionOfPoint } from "@/mapwright/lib/place/pins";
import { createInkClient } from "@/mapwright/public/inkClient";
import { SHEET_HEIGHT, SHEET_WIDTH } from "@/mapwright/public/ink";
import { parseMapRecipe } from "@/mapwright/public/placeRecipe";

export interface LandmarkSpot {
  name: string;
  /** Fractions of the picture, 0..1 from its top left, like a pin. */
  x: number;
  y: number;
}

/**
 * Empty for a map that is not a Mapwright town, or whose picture's view was not kept (a pin's fraction then means
 * nothing to the recipe).
 */
export async function landmarkSpots(mapRecipe: unknown): Promise<LandmarkSpot[]> {
  const recipe = parseMapRecipe(mapRecipe);
  if (recipe?.maker !== "town" || !recipe.keptView) return [];
  const view = recipe.keptView;
  const client = createInkClient();
  try {
    const answer = await client.render({
      recipe: recipe.town,
      options: townOptions(recipe, { units: "metres", name: "", sentence: "" }),
      size: { width: SHEET_WIDTH, height: SHEET_HEIGHT },
      pixelRatio: 1,
      view,
      output: "landmarks",
    });
    return (answer.landmarks ?? []).map(({ name, at }) => ({ name, ...fractionOfPoint(at, view) }));
  } finally {
    client.dispose();
  }
}
