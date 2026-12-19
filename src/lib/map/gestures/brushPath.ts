// The material brush's disc spacing, shared by the Cartographer's dungeon brush, the Atlas region brush and the
// Mapwright brush: a stroke is discs along the pointer path, at most a third of a radius apart, so a fast drag is
// one smooth stroke rather than a string of dots.

import type { GridPoint } from "@/types/locationMapRegion.types";

/** How long the pointer must rest before the fitted shape is computed and shown. */
export const BRUSH_FIT_PAUSE_MS = 150;

/**
 * The disc centres to stamp when the pointer moves from `from` to `to` (fractional cells). The first point of a
 * stroke (`from` null) is just `to`. Otherwise at least one step is returned, ending exactly on `to`: a pointer
 * that has not moved gives one disc on top of the last, never a run of them.
 */
export function brushSteps(from: GridPoint | null, to: GridPoint, radius: number): GridPoint[] {
  if (!from) return [[to[0], to[1]]];
  const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const n = Math.max(1, Math.ceil(dist / (radius / 3)));
  const out: GridPoint[] = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    out.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
  }
  return out;
}
