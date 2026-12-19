/*
 * What a window keeps (#1456, decision 7): where it looks, and nothing else. `window.ts` has what is done with it.
 */
import { isLandCoord } from "@/mapwright/public/landRecipe";
import { isNumber } from "@/mapwright/public/lockShape";
import type { View } from "@/mapwright/public/types";

export interface WindowRecipe {
  maker: "window";
  window: View;
}

export function parseWindow(raw: unknown): View | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { maker, window } = raw as { maker?: unknown; window?: unknown };
  if (maker !== "window" || typeof window !== "object" || window === null) return null;
  const { cx, cy, width } = window as Record<string, unknown>;
  return isLandCoord(cx) && isLandCoord(cy) && isNumber(width) && width > 0 ? { cx, cy, width } : null;
}
