/*
 * The names lettered on a place's kept town map (#1460), so the DM can be told a hidden place is named on the picture
 * players see. A picture kept since the recipe records them (`printed`) answers from the record. An older one is laid
 * out again in the ink worker, as it was drawn, with nothing left off. Null when it cannot be told: not a rolled map,
 * or an older picture that is a land's or has no kept view.
 */
import { townOptions } from "@/mapwright/lib/place/inkOptions";
import { screenUnits } from "@/mapwright/lib/place/units";
import { createInkClient } from "@/mapwright/public/inkClient";
import { SHEET_HEIGHT, SHEET_WIDTH } from "@/mapwright/public/ink";
import { parseMapRecipe } from "@/mapwright/public/placeRecipe";
import type { Location } from "@/types/location.types";

export async function printedNames(place: Pick<Location, "name" | "map_recipe" | "map_scale">): Promise<string[] | null> {
  const recipe = parseMapRecipe(place.map_recipe);
  if (!recipe) return null;
  if (recipe.printed) return recipe.printed;
  if (recipe.maker !== "town" || !recipe.keptView) return null;
  const client = createInkClient();
  try {
    const answer = await client.render({
      recipe: { ...recipe.town, site: { ...recipe.town.site, name: place.name } },
      options: townOptions(recipe, { units: screenUnits(place.map_scale), name: place.name }),
      size: { width: SHEET_WIDTH, height: SHEET_HEIGHT },
      pixelRatio: 1,
      view: recipe.keptView,
      output: "names",
    });
    return answer.printed;
  } finally {
    client.dispose();
  }
}
