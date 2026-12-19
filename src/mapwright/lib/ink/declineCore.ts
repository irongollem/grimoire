/*
 * The town's heart for a decline with a cause (#1456 story 16): the keep's place if there is one, else the middle of
 * the houses; its radius reaches the farthest house. One answer per model, so every layer measures from the same place.
 */
import type { DeclineCore } from "@/mapwright/lib/ink/decline";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import type { TownModel } from "@/mapwright/public/town";

const cores = new WeakMap<TownModel, DeclineCore>();

export function coreOf(model: TownModel): DeclineCore {
  const known = cores.get(model);
  if (known) return known;
  const centres = model.buildings.map((b) => ringCentroid(b.parts[0].ring));
  const keep = model.landmarks.find((l) => l.kind === "keep");
  let x = model.centre[0];
  let y = model.centre[1];
  if (keep) [x, y] = keep.at;
  else if (centres.length) {
    x = centres.reduce((sum, c) => sum + c[0], 0) / centres.length;
    y = centres.reduce((sum, c) => sum + c[1], 0) / centres.length;
  }
  let far = 0;
  for (const [cx, cy] of centres) far = Math.max(far, (cx - x) * (cx - x) + (cy - y) * (cy - y));
  const r = Math.max(1, Math.sqrt(far));
  let sum = 0;
  for (const [cx, cy] of centres) sum += Math.min(1, Math.sqrt((cx - x) * (cx - x) + (cy - y) * (cy - y)) / r);
  const core = { x, y, r, mean: centres.length ? sum / centres.length : 0 };
  cores.set(model, core);
  return core;
}
