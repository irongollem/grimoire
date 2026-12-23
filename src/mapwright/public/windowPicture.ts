/*
 * The picture of a window (#1456, decision 7): drawn on this device from the ancestor's recipe, never stored in the
 * database. Held by what it is drawn from, in memory and on the device, so reopening a place, zooming back to it or
 * reloading does not draw it again.
 */
import { inkPixelRatio } from "@/mapwright/composables/useInkPreview";
import { landOptions, townOptions } from "@/mapwright/lib/place/inkOptions";
import { keepPicture, keptPicture, pictureTicket } from "@/mapwright/lib/place/pictureStore";
import { createInkClient, type InkClient } from "@/mapwright/public/inkClient";
import { SHEET_HEIGHT, SHEET_WIDTH, type MapUnits } from "@/mapwright/public/ink";
import { storedRecipe, type MapRecipe } from "@/mapwright/public/placeRecipe";
import type { View } from "@/mapwright/public/types";

export interface WindowDrawing {
  /** The ancestor's recipe. */
  recipe: MapRecipe;
  window: View;
  /** The window's own place, on the title plate. */
  name: string;
  /** What it is a part of, under the name. */
  sentence: string;
  units: MapUnits;
  /** Names not to letter (`InkOptions.unlettered`): set for the players' picture, never for the DM's own. */
  unlettered?: string[];
}

/** Pictures held at once; each is a few megabytes. */
const HELD = 8;
/** The worker holds town models between drawings, so it is let go once nobody is looking. */
const IDLE_MS = 30_000;

const pictures = new Map<string, Promise<string>>();
let client: InkClient | null = null;
let busy = 0;
let idle: ReturnType<typeof setTimeout> | undefined;

/** What is kept about the host's picture (its name, view, lettered names, painting) is not on a window of the recipe. */
function keyOf({ recipe, window, name, sentence, units, unlettered }: WindowDrawing): string {
  const { keptView: _view, keptAs: _as, printed: _printed, painted: _painted, ...drawn } = storedRecipe(recipe) as MapRecipe & { keptAs?: string };
  return JSON.stringify([drawn, window, name, sentence, units, ...(unlettered ? [unlettered] : [])]);
}

/** Draws the window anew, and says which names the picture letters. */
export async function renderWindow({ recipe, window, name, sentence, units, unlettered }: WindowDrawing): Promise<{ png: Blob; printed: string[] }> {
  clearTimeout(idle);
  busy += 1;
  client ??= createInkClient();
  const sheet = {
    size: { width: SHEET_WIDTH, height: SHEET_HEIGHT },
    pixelRatio: inkPixelRatio("png", "final"),
    view: window,
    output: "png" as const,
  };
  try {
    const answer =
      recipe.maker === "land"
        ? // A window always looks at today.
          await client.renderLand({ ...sheet, recipe: { ...recipe.land, growth: 1 }, options: { ...landOptions(recipe, { units, name, sentence }), unlettered } })
        : await client.render({ ...sheet, recipe: { ...recipe.town, site: { ...recipe.town.site, name } }, options: { ...townOptions(recipe, { units, name, sentence }), unlettered } });
    if (!answer.png) throw new Error("The map could not be drawn.");
    return { png: answer.png, printed: answer.printed };
  } finally {
    busy -= 1;
    if (busy === 0) {
      idle = setTimeout(() => {
        client?.dispose();
        client = null;
      }, IDLE_MS);
    }
  }
}

/** Drawn here before, or drawn now and kept. */
async function pictureOf(drawing: WindowDrawing, key: string): Promise<string> {
  const kept = await keptPicture(key);
  if (kept) return URL.createObjectURL(kept);
  const ticket = pictureTicket();
  const { png } = await renderWindow(drawing);
  void keepPicture(key, png, ticket);
  return URL.createObjectURL(png);
}

/** An object URL of the window's picture; the same drawing is answered with the same URL. */
export function drawWindow(drawing: WindowDrawing): Promise<string> {
  const key = keyOf(drawing);
  const held = pictures.get(key);
  if (held) {
    // Most recently used last.
    pictures.delete(key);
    pictures.set(key, held);
    return held;
  }
  const made = pictureOf(drawing, key);
  pictures.set(key, made);
  // A failed drawing is asked for again, not remembered.
  made.catch(() => pictures.delete(key));
  for (const [oldest, url] of pictures) {
    if (pictures.size <= HELD) break;
    pictures.delete(oldest);
    void url.then(URL.revokeObjectURL, () => {});
  }
  return made;
}
