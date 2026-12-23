/*
 * What a window keeps (#1456, decision 7): where it looks and, once shared, the stamp of the picture players see.
 * `window.ts` has what is done with the first, `windowShare.ts` with the second.
 */
import { isLandCoord } from "@/mapwright/public/landRecipe";
import { isNumber } from "@/mapwright/public/lockShape";
import type { View } from "@/mapwright/public/types";
import type { MapScale } from "@/types/location.types";

/** The player-safe picture of a shared window: players get no recipe, so this is all their map is made of. */
export interface PublishedWindow {
  url: string;
  /** The file name of the ancestor's picture it was drawn from. */
  host: string;
  window: View;
  name: string;
  sentence: string;
  scale: MapScale;
  /** The names the picture does letter. */
  printed: string[];
}

export interface WindowRecipe {
  maker: "window";
  window: View;
  shared?: PublishedWindow;
}

export function parseWindow(raw: unknown): View | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { maker, window } = raw as { maker?: unknown; window?: unknown };
  if (maker !== "window" || typeof window !== "object" || window === null) return null;
  const { cx, cy, width } = window as Record<string, unknown>;
  return isLandCoord(cx) && isLandCoord(cy) && isNumber(width) && width > 0 ? { cx, cy, width } : null;
}
