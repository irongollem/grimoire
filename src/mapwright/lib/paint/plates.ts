/*
 * The two plates a painting is made from and laid back under (#1456, M3d), and the plain drawn sheet "back to the
 * drawn map" stores again. All are drawn from the stored recipe at its kept view, never from the screen, with the
 * options Keep draws with, so the layout is the kept picture's.
 */
import type { NameLight } from "@/mapwright/lib/ink/nameLight";
import { landOptions, townOptions } from "@/mapwright/lib/place/inkOptions";
import { SHEET_HEIGHT, SHEET_WIDTH, type MapUnits } from "@/mapwright/public/ink";
import { createInkClient, type InkClient, type TownRenderJob } from "@/mapwright/public/inkClient";
import type { MapRecipe } from "@/mapwright/public/placeRecipe";
import type { View } from "@/mapwright/public/types";

export interface PlateInputs {
  recipe: MapRecipe;
  view: View;
  units: MapUnits;
  name: string;
  /** Names of the places beneath this one, which no drawing letters. */
  unlettered: readonly string[];
  /** The one Keep renders at, so a painting is the drawn map's size. */
  pixelRatio: number;
}

interface Drawn {
  png: Blob;
  printed: string[];
}

async function draw(client: InkClient, of: PlateInputs, plate?: TownRenderJob["plate"], smallNames = true): Promise<Drawn & { left?: string[]; light?: NameLight }> {
  const { recipe, view, units, name, unlettered, pixelRatio } = of;
  const sheet = {
    size: { width: SHEET_WIDTH, height: SHEET_HEIGHT },
    pixelRatio,
    view,
    output: "png" as const,
    ...(plate && { plate, smallNames }),
  };
  const answer =
    recipe.maker === "land"
      ? // A kept sheet always shows today.
        await client.renderLand({ ...sheet, recipe: { ...recipe.land, growth: 1 }, options: { ...landOptions(recipe, { units, name }), unlettered } })
      : await client.render({ ...sheet, recipe: { ...recipe.town, site: { ...recipe.town.site, name } }, options: { ...townOptions(recipe, { units, name }), unlettered } });
  if (!answer.png) throw new Error("The map could not be drawn.");
  return { png: answer.png, printed: answer.printed, left: answer.left, light: answer.light };
}

/** A client of its own, so the screen's drawing and these never supersede or cache over each other. */
async function withClient<T>(work: (client: InkClient) => Promise<T>): Promise<T> {
  const client = createInkClient();
  try {
    return await work(client);
  } finally {
    client.dispose();
  }
}

/**
 * `bare` is what the model repaints; `lettering` is what is laid back over it, with `light` under its names. It says
 * which names it prints and which `left` off: with `smallNames` false, the villages' or the streets'.
 */
export function renderPlates(of: PlateInputs, smallNames: boolean): Promise<{ bare: Blob; lettering: Blob; light: NameLight; printed: string[]; left: string[] }> {
  return withClient(async (client) => {
    const bare = await draw(client, of, "bare");
    const lettering = await draw(client, of, "lettering", smallNames);
    const { light, left } = lettering;
    if (!light || !left) throw new Error("The map could not be drawn.");
    return { bare: bare.png, lettering: lettering.png, light, printed: lettering.printed, left };
  });
}

/** The sheet as Keep would store it. */
export function renderDrawn(of: PlateInputs): Promise<Drawn> {
  return withClient((client) => draw(client, of));
}
